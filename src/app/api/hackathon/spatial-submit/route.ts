import { appendFile, mkdir, stat } from 'fs/promises'
import { join } from 'path'

import { NextRequest, NextResponse } from 'next/server'

import { isFormHop } from '@/lib/google-form-fetch'
import { SHOWCASE_SEND_MESSAGE, isShowcaseResponseUrl } from '@/lib/forms-showcase'
import { buildGoogleFormParams } from '@/lib/google-form-params'
import { clientKeyFromRequest, consumeRateLimit } from '@/lib/relay/rate-limit'
import { getOasisMode } from '@/lib/session'
import type { SpatialWebSubmissionPayload, SpatialWebSubmitDestination } from '@/lib/spatial-web'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const MAX_BODY_BYTES = 64 * 1024
const SUBMIT_LIMIT = { limit: 30, windowMs: 10 * 60_000 }
const SUBMISSION_LOG_MAX_BYTES = 5 * 1024 * 1024

function submissionDir(): string {
  return process.env.OASIS_DATA_DIR ? process.env.OASIS_DATA_DIR : join(process.cwd(), 'data')
}

/** Local runs keep a small log of plain submissions. The hosted Oasis never writes it (it would sit inside the release folder), and a local one stops growing at 5 MB. */
async function logLocalSubmission(payload: SpatialWebSubmissionPayload): Promise<void> {
  if (getOasisMode() === 'hosted') return
  const dir = submissionDir()
  const file = join(dir, 'spatial-web-submissions.local.jsonl')
  await mkdir(dir, { recursive: true })
  const size = await stat(file).then(info => info.size, () => 0)
  if (size >= SUBMISSION_LOG_MAX_BYTES) return
  await appendFile(file, `${JSON.stringify(payload)}\n`, 'utf8')
}

/** Reads the request body but never more than `max` bytes, whether or not the sender declared a length. Null = too large. */
async function readBodyCapped(request: Request, max: number): Promise<string | null> {
  const reader = request.body?.getReader?.()
  if (!reader) {
    const text = await request.text()
    return Buffer.byteLength(text, 'utf8') > max ? null : text
  }
  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
    if (received > max) { await reader.cancel().catch(() => {}); return null }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map(chunk => Buffer.from(chunk))).toString('utf8')
}

type GradeDetail = {
  id: string
  label: string
  value: unknown
  expected: string | string[]
  correct: boolean
}

function normalizeAnswerKey(value: unknown): Record<string, string | string[]> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const entries = Object.entries(value as Record<string, unknown>)
    .filter((entry): entry is [string, string | string[]] => {
      const answer = entry[1]
      return typeof entry[0] === 'string'
        && entry[0].trim().length > 0
        && (typeof answer === 'string' || (Array.isArray(answer) && answer.every(item => typeof item === 'string')))
    })
    .map(([key, answer]) => [key.trim(), Array.isArray(answer) ? answer.map(item => item.trim()).filter(Boolean) : answer.trim()] as const)
    .filter(([, answer]) => Array.isArray(answer) ? answer.length > 0 : answer.length > 0)
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

function sanitizeDestination(value: unknown): SpatialWebSubmitDestination | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const type = typeof record.type === 'string' ? record.type : ''
  if (!['local', 'google_form', 'webhook'].includes(type)) return undefined

  const fieldMapSource = record.fieldMap && typeof record.fieldMap === 'object' && !Array.isArray(record.fieldMap)
    ? record.fieldMap as Record<string, unknown>
    : {}
  const fieldMap = Object.fromEntries(
    Object.entries(fieldMapSource)
      .filter((entry): entry is [string, string] => typeof entry[0] === 'string' && typeof entry[1] === 'string' && entry[1].trim().length > 0)
      .map(([key, entry]) => [key.trim(), entry.trim()]),
  )

  return {
    type: type as SpatialWebSubmitDestination['type'],
    ...(typeof record.formUrl === 'string' && record.formUrl.trim() ? { formUrl: record.formUrl.trim() } : {}),
    ...(typeof record.responseUrl === 'string' && record.responseUrl.trim() ? { responseUrl: record.responseUrl.trim() } : {}),
    ...(Object.keys(fieldMap).length > 0 ? { fieldMap } : {}),
    ...(typeof record.webhookUrl === 'string' && record.webhookUrl.trim() ? { webhookUrl: record.webhookUrl.trim() } : {}),
    ...(record.testMode === true ? { testMode: true } : {}),
    ...(record.geminiReview === true ? { geminiReview: true } : {}),
    ...(normalizeAnswerKey(record.answerKey) ? { answerKey: normalizeAnswerKey(record.answerKey) } : {}),
  }
}

function googleFormResponseUrl(destination: SpatialWebSubmitDestination): string | null {
  const raw = destination.responseUrl || destination.formUrl
  if (!raw) return null
  try {
    const url = new URL(raw)
    // Only the Google Forms host: not any *.google.com (script.google.com and others can serve other things).
    if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com' || url.username || url.password || (url.port !== '' && url.port !== '443')) return null
    if (!url.pathname.startsWith('/forms/')) return null
    url.pathname = url.pathname
      .replace(/\/viewform\/?$/, '/formResponse')
      .replace(/\/edit\/?$/, '/formResponse')
    url.search = ''
    return url.toString()
  } catch {
    return null
  }
}

function normalizeAnswerValue(value: unknown): string {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function compareAnswer(value: unknown, expected: string | string[]): boolean {
  if (Array.isArray(expected)) {
    const actual = Array.isArray(value) ? value : [value]
    const actualSet = actual.map(normalizeAnswerValue).filter(Boolean).sort()
    const expectedSet = expected.map(normalizeAnswerValue).filter(Boolean).sort()
    return actualSet.length === expectedSet.length && actualSet.every((entry, index) => entry === expectedSet[index])
  }
  return normalizeAnswerValue(value) === normalizeAnswerValue(expected)
}

function gradeSubmission(payload: SpatialWebSubmissionPayload, destination?: SpatialWebSubmitDestination) {
  const answerKey = destination?.answerKey
  if (!answerKey || Object.keys(answerKey).length === 0) return null

  const details: GradeDetail[] = []
  for (const field of payload.fields) {
    const expected = answerKey[field.id]
      || answerKey[field.label]
      || answerKey[field.label.toLowerCase()]
    if (expected === undefined) continue
    details.push({
      id: field.id,
      label: field.label,
      value: field.value,
      expected,
      correct: compareAnswer(field.value, expected),
    })
  }

  if (details.length === 0) return null
  const correctCount = details.filter(detail => detail.correct).length
  const totalCount = details.length
  const percent = Math.round((correctCount / totalCount) * 100)
  return { correctCount, totalCount, percent, details }
}

function buildGeminiReviewPrompt(payload: SpatialWebSubmissionPayload, grade: ReturnType<typeof gradeSubmission>) {
  if (!grade) return ''
  const lines = grade.details.map(detail => {
    const submitted = Array.isArray(detail.value) ? detail.value.join(', ') : String(detail.value ?? '')
    const expected = Array.isArray(detail.expected) ? detail.expected.join(', ') : detail.expected
    return `- ${detail.label}: ${detail.correct ? 'correct' : 'wrong'}; student answered "${submitted}"; expected "${expected}".`
  }).join('\n')
  return [
    'You are the Gemini tutor in this Oasis test world.',
    `The student just submitted the test. Score: ${grade.correctCount}/${grade.totalCount} (${grade.percent}%).`,
    'Start speaking proactively now. Be warm, concise, and specific. First celebrate what went well, then explain the misses without shaming the student, and invite one retry or follow-up question.',
    '',
    'Answer breakdown:',
    lines,
    '',
    `Raw submission:\n${payload.fields.map(field => `- ${field.label}: ${Array.isArray(field.value) ? field.value.join(', ') : field.value ?? 'blank'}`).join('\n')}`,
  ].join('\n')
}

async function forwardToGoogleForm(payload: SpatialWebSubmissionPayload, destination: SpatialWebSubmitDestination) {
  // The built-in showcase form (Forms front door): there is no Google Form behind it. Nothing is sent, nothing is kept.
  if (isShowcaseResponseUrl(destination.responseUrl)) return { ok: true, message: SHOWCASE_SEND_MESSAGE, mappedCount: 0 }
  const responseUrl = googleFormResponseUrl(destination)
  const fieldMap = destination.fieldMap || {}
  if (!responseUrl) {
    return { ok: false, message: 'Google Forms destination needs a public Google Form URL or formResponse URL.' }
  }
  if (Object.keys(fieldMap).length === 0) {
    return { ok: false, message: 'Google Forms destination needs fieldMap entries like {"Name":"entry.123"}.' }
  }

  const { params, mappedCount } = buildGoogleFormParams(payload.fields, fieldMap)

  if (mappedCount === 0) {
    return { ok: false, message: 'No submitted spatial fields matched the Google Forms field map.' }
  }

  const response = await fetch(responseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: params.toString(),
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  })

  // Redirects are not followed: Google answers an accepted response with 200, or a redirect on to the Forms confirmation page.
  // A redirect anywhere else (a sign-in page, another host) is not an accepted answer.
  const location = response.headers.get('location')
  const accepted = response.ok || (response.status >= 300 && response.status < 400 && Boolean(location) && isFormHop(new URL(location as string, responseUrl).toString()))
  return {
    ok: accepted,
    message: accepted
      ? `Submitted ${mappedCount} mapped field${mappedCount === 1 ? '' : 's'} to Google Forms.`
      : `Google Forms submit failed: HTTP ${response.status}.`,
    status: response.status,
    mappedCount,
  }
}

async function forwardToWebhook(payload: SpatialWebSubmissionPayload, destination: SpatialWebSubmitDestination) {
  if (!destination.webhookUrl) return { ok: false, message: 'Webhook destination needs webhookUrl.' }
  // A visitor chooses this URL; on the hosted Oasis the server must not post to addresses of the visitor's choosing.
  if (getOasisMode() === 'hosted') return { ok: false, message: 'Webhook destinations are turned off on the hosted Oasis.' }
  const response = await fetch(destination.webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return {
    ok: response.ok,
    message: response.ok ? `Submitted ${payload.fields.length} fields to webhook.` : `Webhook submit failed: HTTP ${response.status}.`,
    status: response.status,
  }
}

function sanitizePayload(value: unknown): SpatialWebSubmissionPayload | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<SpatialWebSubmissionPayload>
  if (typeof record.formId !== 'string' || !record.formId.trim()) return null
  if (!Array.isArray(record.fields)) return null
  return {
    formId: record.formId.trim(),
    submittedAt: typeof record.submittedAt === 'string' ? record.submittedAt : new Date().toISOString(),
    destination: sanitizeDestination(record.destination),
    fields: record.fields
      .filter(field => field && typeof field === 'object')
      .map(field => {
        const item = field as unknown as Record<string, unknown>
        return {
          id: typeof item.id === 'string' ? item.id : '',
          label: typeof item.label === 'string' ? item.label : 'Field',
          type: typeof item.type === 'string' ? item.type as SpatialWebSubmissionPayload['fields'][number]['type'] : 'text',
          value: typeof item.value === 'string'
            || typeof item.value === 'number'
            || typeof item.value === 'boolean'
            || item.value === null
            || (Array.isArray(item.value) && item.value.every(entry => typeof entry === 'string'))
            ? item.value
            : null,
          ...(item.inputKind === 'date' || item.inputKind === 'time' || item.inputKind === 'short' || item.inputKind === 'paragraph' ? { inputKind: item.inputKind } : {}),
        }
      }),
  }
}

export async function POST(request: NextRequest) {
  const limited = consumeRateLimit({ key: `spatial-submit:${clientKeyFromRequest(request.headers)}`, ...SUBMIT_LIMIT })
  if (!limited.allowed) {
    return NextResponse.json({ ok: false, error: 'Too many submissions. Try again in a few minutes.' }, { status: 429, headers: { 'Retry-After': String(Math.max(1, limited.retryAfterSeconds)) } })
  }
  const declared = Number(request.headers.get('content-length') || 0)
  if (declared > MAX_BODY_BYTES) {
    return NextResponse.json({ ok: false, error: 'Submission too large.' }, { status: 413 })
  }
  let body: unknown
  try {
    // Counted in bytes while reading, so a body without a content-length cannot be larger than the cap either.
    const raw = await readBodyCapped(request, MAX_BODY_BYTES)
    if (raw === null) return NextResponse.json({ ok: false, error: 'Submission too large.' }, { status: 413 })
    body = JSON.parse(raw)
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON.' }, { status: 400 })
  }

  const payload = sanitizePayload(body)
  if (!payload) {
    return NextResponse.json({ ok: false, error: 'Invalid spatial web submission.' }, { status: 400 })
  }

  let forwardResult: { ok: boolean; message: string; status?: number; mappedCount?: number } | undefined
  try {
    if (payload.destination?.type === 'google_form') {
      forwardResult = await forwardToGoogleForm(payload, payload.destination)
    } else if (payload.destination?.type === 'webhook') {
      forwardResult = await forwardToWebhook(payload, payload.destination)
    }
  } catch {
    forwardResult = { ok: false, message: 'Could not reach the destination.' }
  }

  // Privacy (Architect, 13 Dec 2026): a Google Form answer goes to Google and nowhere else; the /forms page promises
  // that no copy is kept. When Google refuses it (or cannot be reached) the answer is NOT saved here either: the
  // visitor gets a failure and can press Send again. Anything that is not a Google Form is still logged.
  if (payload.destination?.type === 'google_form') {
    if (forwardResult?.ok !== true) {
      return NextResponse.json({
        ok: false,
        error: `Your answer did not reach the Google Form, and nothing was kept here. Press Send to try again. (${forwardResult?.message || 'No reply.'})`,
      }, { status: 502 })
    }
  } else {
    await logLocalSubmission(payload)
  }

  const grade = gradeSubmission(payload, payload.destination)
  // The sample templates (lib/forms-templates.ts) are scored by the comparison above and nothing else: no Gemini prompt,
  // whatever the page asks for, and the answer says which questions were missed.
  const sample = payload.destination?.type === 'google_form' && isShowcaseResponseUrl(payload.destination.responseUrl)
  const geminiPrompt = payload.destination?.geminiReview && !sample ? buildGeminiReviewPrompt(payload, grade) : ''
  const missed = sample && grade ? grade.details.filter(detail => !detail.correct).map(detail => detail.label.length > 48 ? `${detail.label.slice(0, 45).trimEnd()}...` : detail.label) : []
  const scoreMessage = grade
    ? ` Score: ${grade.correctCount}/${grade.totalCount} (${grade.percent}%).${missed.length ? ` Missed: ${missed.join('; ')}.` : sample ? ' Every answer right.' : ''}`
    : ''
  const forwardWarning = forwardResult && !forwardResult.ok ? forwardResult.message : ''
  const baseMessage = forwardResult?.ok
    ? forwardResult.message
    : `${getOasisMode() === 'hosted' ? 'Received' : 'Saved'} ${payload.fields.length} spatial web fields.`

  return NextResponse.json({
    ok: true,
    message: `${baseMessage}${forwardWarning ? ` Google Forms warning: ${forwardWarning}` : ''}${scoreMessage}`,
    data: {
      formId: payload.formId,
      submittedAt: payload.submittedAt,
      fieldCount: payload.fields.length,
      forwardStatus: forwardResult?.status,
      forwardWarning,
      mappedCount: forwardResult?.mappedCount,
      grade,
      geminiPrompt,
    },
  })
}
