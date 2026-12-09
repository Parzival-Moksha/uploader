// /api/studio/rules — the Studio's rules file, <studio>/RULES.md (lib/studio/studio-rules.ts has the format). This machine only.
//   GET                      -> { ok, file, text, rules }   the Rules panel shows text; rules is what Make Video will read from it
//   PUT  { text }            -> { ok, file, rules }         the Rules panel saves what he typed or voice-typed (64 KB at most)
//   POST { recording: path } -> { ok, recording, rules }    the shrine: point at a video on this PC; the file is never copied
// The owner, 8 Dec 12:00 (through Anorak): "only point at it, of course". Make Video reads the file at every press (make/route.ts).
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { STUDIO_RULES_MAX_BYTES, pointAtRecording, readStudioRules, writeStudioRules } from '@/lib/studio/studio-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status })

async function jsonBody(request: NextRequest, max: number): Promise<Record<string, unknown> | string> {
  const raw = await request.text().catch(() => '')
  if (Buffer.byteLength(raw, 'utf8') > max) return 'Too long for the rules file (64 KB at most).'
  try {
    const body = JSON.parse(raw || '{}') as unknown
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : 'Not a JSON object.'
  } catch { return 'Not JSON.' }
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const { file, text, rules } = readStudioRules()
  return NextResponse.json({ ok: true, file, text, rules })
}

export async function PUT(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const body = await jsonBody(request, STUDIO_RULES_MAX_BYTES + 1024)
  if (typeof body === 'string') return fail(body.startsWith('Too long') ? 413 : 400, body)
  if (typeof body.text !== 'string') return fail(400, 'Send { text }.')
  if (Buffer.byteLength(body.text, 'utf8') > STUDIO_RULES_MAX_BYTES) return fail(413, 'Too long for the rules file (64 KB at most).')
  try { writeStudioRules(body.text) } catch { return fail(500, 'Could not save the rules file.') }
  const { file, rules } = readStudioRules()
  return NextResponse.json({ ok: true, file, rules })
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const body = await jsonBody(request, 4096)
  if (typeof body === 'string') return fail(400, body)
  let pointed: ReturnType<typeof pointAtRecording>
  try { pointed = pointAtRecording(body.recording) } catch { return fail(500, 'Could not save the rules file.') }
  if (!pointed.ok) return fail(400, pointed.error)
  return NextResponse.json({ ok: true, recording: pointed.recording, rules: readStudioRules().rules })
}
