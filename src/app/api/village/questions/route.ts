// /api/village/questions — Mindcraft's Carbon tab: what the Oasis needs from the owner, one file each.
// The folder: OASIS_QUESTIONS_DIR, else `questions` next to the missions folder.
//   GET   every mission, open first, highest priority first (the page sorts again as he likes)
//   POST  { file, answer, state?: 'answered' | 'parked', took?, expected }  his answer, written into the file's
//         header (state, answered or parked, answer, took). `expected` is the text he was looking at: a file that
//         changed underneath is not overwritten (409). Then Anorakdev gets a message with the file and the answer.
// Local requests only; automated pages may read but never answer. A POST speaks as the owner (his answer, his score), so
// only his page may make one. What he answered in a talk, `me.mjs answered` writes into the file: his words, and who heard them.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { ensureWelcomeMissionsIfFresh } from '@/lib/first-quests/welcome-missions-server'
import { questionsDir, rewriteBoard, tellAgent, tellAnswer } from '@/lib/village/carbon-server'
import { ANSWER_MAX, setCarbonScore, nowMissions, answerCarbonMission, askingAgent, formatAnswerForAsker, formatAnswerNote, resolveAsker, formatUnclearNote, formatAttachmentFailedNote, noteAttachmentFailed, isCarbonFile, markUnclear, parseCarbonMission, sortCarbon } from '@/lib/village/carbon-missions'
import { fromOasisPage } from '@/lib/village/own-mission'
import { isAutomationRequest } from '@/lib/village/work-vow'
import { withMissionMedia } from '@/lib/village/mission-media'
import { withCarbonCoverPreviews } from '@/lib/village/carbon-cover-server'
import { compareDoneNewestFirst, DONE_PAGE_SIZE, missionDoneStampInFile, paginateDone, resolveMissionDoneStamp } from '@/lib/village/mission-done'
import { doneListVersion, readGitDoneDates, readMissionHeaderSnippet } from '@/lib/village/mission-done-server'
import { MissionBusyError, withMissionLock } from '../../../../../packages/oasis-agent-engine/src/mission-file-lock.js'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function questionPath(file: unknown): string | null {
  if (typeof file !== 'string' || !isCarbonFile(file) || file !== path.basename(file) || /[\\/:*?"<>|]/.test(file)) return null
  return path.join(questionsDir(), file)
}

const normalize = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

function localDate(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/**
 * Read the file, check it is what he was looking at, write `compute`'s text: under the mission file lock
 * (mission-file-lock.js), so a thread entry written at the same moment (his Send, an agent's me.mjs) is not lost.
 */
async function rewrite(file: string, expected: string, compute: (text: string) => string | null): Promise<{ next: string } | { response: Response }> {
  try {
    return await withMissionLock(file, async () => {
      let text: string
      try {
        text = normalize(await fs.readFile(file, 'utf8'))
      } catch {
        return { response: NextResponse.json({ error: 'mission not found' }, { status: 404 }) }
      }
      if (text !== normalize(expected)) return { response: NextResponse.json({ error: 'the mission changed while you had it open: look at it again' }, { status: 409 }) }
      const next = compute(text)
      if (next === null) return { response: NextResponse.json({ error: 'the score must be whole numbers 1 to 5 and the mission needs a full score' }, { status: 400 }) }
      await fs.writeFile(file, next, 'utf8')
      return { next }
    })
  } catch (error) {
    if (error instanceof MissionBusyError) return { response: NextResponse.json({ error: error.message }, { status: 503 }) }
    throw error
  }
}

/** Fast header-only check matching parseCarbonMission's `readHeader` state rule. */
function carbonHeaderIsAnswered(text: string): boolean {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')
  let state = ''
  for (const line of lines) {
    if (!line.trim()) break
    const colon = line.indexOf(':')
    if (colon < 0 || line.startsWith('#')) break
    if (line.slice(0, colon).trim().toLowerCase() === 'state') {
      state = line.slice(colon + 1).trim()
    }
  }
  return state === 'answered'
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  await ensureWelcomeMissionsIfFresh().catch(() => {})
  const dir = questionsDir()
  const params = new URL(request.url).searchParams

  // Single-file deep-link lookup (O(1) read when opening a DONE mission from an agent thread before scrolling).
  const singleFile = params.get('file')
  if (singleFile !== null) {
    const target = questionPath(singleFile)
    if (!target) return NextResponse.json({ error: 'invalid question file' }, { status: 400 })
    try {
      const parsed = parseCarbonMission(singleFile, await fs.readFile(target, 'utf8'))
      const needsGit = parsed.state === 'answered' && !missionDoneStampInFile(parsed.markdown)
      const gitDates = needsGit ? await readGitDoneDates(dir) : new Map()
      const stamp = parsed.state === 'answered'
        ? resolveMissionDoneStamp(parsed.markdown, gitDates.get(singleFile) ?? null)
        : null
      const mission = {
        ...parsed,
        body: withMissionMedia(parsed.body),
        ...(stamp ? { doneAt: stamp.at, doneSource: stamp.source } : { doneAt: null, doneSource: null }),
      }
      const [withCover] = await withCarbonCoverPreviews([mission], { includeAnswered: true })
      return NextResponse.json({ dir, mission: withCover })
    } catch {
      return NextResponse.json({ error: 'mission not found' }, { status: 404 })
    }
  }

  let names: string[]
  try {
    names = (await fs.readdir(dir)).filter(isCarbonFile)
  } catch {
    return NextResponse.json({ dir, missions: [], error: 'questions folder not found' })
  }

  const scope = params.get('scope')
  const wantDone = params.get('done') === '1'

  // ?scope=open: fast initial Mindcraft load — read headers first so answered files are counted without reading/parsing bodies.
  if (scope === 'open') {
    let doneCount = 0
    const openMissions = (await Promise.all(names.map(async name => {
      try {
        const fullPath = path.join(dir, name)
        const { snippet, fullText, headerComplete } = await readMissionHeaderSnippet(fullPath)
        const headerText = headerComplete ? snippet : await fs.readFile(fullPath, 'utf8')
        if (carbonHeaderIsAnswered(headerText)) {
          doneCount += 1
          return null
        }
        const raw = fullText ?? (headerComplete ? await fs.readFile(fullPath, 'utf8') : headerText)
        const mission = parseCarbonMission(name, raw)
        return { ...mission, body: withMissionMedia(mission.body) }
      } catch {
        return null
      }
    }))).filter((m): m is NonNullable<typeof m> => m !== null)
    return NextResponse.json({ dir, missions: sortCarbon(openMissions), doneCount })
  }

  // ?done=1&offset=0&limit=35: lazy-loaded DONE section, ordered by real completion time (newest first by default).
  if (wantDone) {
    const answered = (await Promise.all(names.map(async name => {
      try {
        const fullPath = path.join(dir, name)
        const { snippet, fullText, headerComplete } = await readMissionHeaderSnippet(fullPath)
        const headerText = headerComplete ? snippet : await fs.readFile(fullPath, 'utf8')
        if (!carbonHeaderIsAnswered(headerText)) return null
        const raw = fullText ?? (headerComplete ? await fs.readFile(fullPath, 'utf8') : headerText)
        const mission = parseCarbonMission(name, raw)
        return { ...mission, body: withMissionMedia(mission.body) }
      } catch {
        return null
      }
    }))).filter((m): m is NonNullable<typeof m> => m !== null)
    const needsGit = answered.some(m => !missionDoneStampInFile(m.markdown))
    const gitDates = needsGit ? await readGitDoneDates(dir) : new Map()
    const stamped = answered.map(m => {
      const s = resolveMissionDoneStamp(m.markdown, gitDates.get(m.file) ?? null)
      return { ...m, doneAt: s?.at ?? null, doneSource: s?.source ?? null }
    })
    const oldest = params.get('order') === 'oldest'
    stamped.sort((a, b) => {
      if (!oldest) return compareDoneNewestFirst(a, b)
      if (!a.doneAt && !b.doneAt) return a.file.localeCompare(b.file)
      if (!a.doneAt) return 1
      if (!b.doneAt) return -1
      return compareDoneNewestFirst(b, a)
    })
    const page = paginateDone(stamped, params.get('offset'), params.get('limit') ?? DONE_PAGE_SIZE)
    const withCovers = await withCarbonCoverPreviews(page.items, { includeAnswered: true })
    return NextResponse.json({
      dir,
      missions: withCovers,
      total: page.total,
      offset: page.offset,
      limit: page.limit,
      hasMore: page.hasMore,
      version: doneListVersion(stamped),
    })
  }

  const missions = (await Promise.all(names.map(async name => {
    try {
      const mission = parseCarbonMission(name, await fs.readFile(path.join(dir, name), 'utf8'))
      // ../media/<name> embeds point at the media route (the page has no such path; 28 Nov, the MP3 listening page).
      return { ...mission, body: withMissionMedia(mission.body) }
    } catch {
      return null
    }
  }))).filter((m): m is NonNullable<typeof m> => m !== null)

  // ?now=1: only Now, the open ones Anorak marked 1 to 3, in his order (the counter shows the first).
  if (params.get('now')) return NextResponse.json({ now: nowMissions(missions) })

  const sorted = sortCarbon(missions)
  return NextResponse.json({
    dir,
    missions: params.get('covers') === '1' ? await withCarbonCoverPreviews(sorted) : sorted,
  })
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  if (!fromOasisPage(request.headers.get('origin'), request.headers.get('host'))) return NextResponse.json({ error: 'Only the Oasis page can answer or score a mission here. If the owner answered you in a talk: node me.mjs answered <file> "<their words>".' }, { status: 403 })
  const body = await request.json().catch(() => null) as { file?: unknown; answer?: unknown; state?: unknown; took?: unknown; expected?: unknown; unclear?: unknown; score?: unknown; attachmentFailed?: unknown } | null
  if (isAutomationRequest(request.headers.get('user-agent'), body)) return NextResponse.json({ error: 'automated pages cannot answer missions' }, { status: 403 })
  const file = questionPath(body?.file)
  // He changes urgency, impact or ease in the expanded mission (7 Dec): only the score line is rewritten.
  if (body?.score && typeof body.score === 'object') {
    if (!file || typeof body.expected !== 'string') return NextResponse.json({ error: 'file and expected are required' }, { status: 400 })
    const edit = body.score as { ease?: unknown; impact?: unknown; urgency?: unknown }
    const done = await rewrite(file, body.expected, text => setCarbonScore(text, { ease: edit.ease as number | undefined, impact: edit.impact as number | undefined, urgency: edit.urgency as number | undefined }))
    if ('response' in done) return done.response
    const next = done.next
    const mission = parseCarbonMission(path.basename(file), next)
    const board = await rewriteBoard()
    return NextResponse.json({ ok: true, mission, board })
  }
  // "Not enough to decide": mark the file (it sinks until its body changes) and tell whoever asked.
  if (body?.unclear === true) {
    if (!file || typeof body.expected !== 'string') return NextResponse.json({ error: 'file and expected are required' }, { status: 400 })
    const done = await rewrite(file, body.expected, text => markUnclear(text, localDate()))
    if ('response' in done) return done.response
    const next = done.next
    const mission = parseCarbonMission(path.basename(file), next)
    const [told, board] = await Promise.all([tellAgent(mission.by, formatUnclearNote(mission), mission.file), rewriteBoard()])
    return NextResponse.json({ ok: true, mission, told, board })
  }
  if (!file || typeof body?.answer !== 'string' || !body.answer.trim() || typeof body.expected !== 'string') {
    return NextResponse.json({ error: 'file, answer and expected are required' }, { status: 400 })
  }
  // Something the card embeds did not load (28 Nov, the MP3 listening page): his words are kept as a note in the file
  // and passed to the asker, and the question stays open; it is not counted as answered.
  const failed = Array.isArray(body.attachmentFailed) ? body.attachmentFailed.filter((n): n is string => typeof n === 'string' && n.trim().length > 0).map(n => n.slice(0, 200)).slice(0, 10) : []
  if (failed.length) {
    if (body.answer.length > ANSWER_MAX) return NextResponse.json({ error: `the answer is ${body.answer.length.toLocaleString('en-GB')} characters; the most is ${ANSWER_MAX.toLocaleString('en-GB')}` }, { status: 413 })
    const words = body.answer
    const done = await rewrite(file, body.expected, text => noteAttachmentFailed(text, words, failed, localDate()))
    if ('response' in done) return done.response
    const next = done.next
    const mission = parseCarbonMission(path.basename(file), next)
    const [told, board] = await Promise.all([tellAgent(mission.by, formatAttachmentFailedNote(mission, body.answer, failed), mission.file), rewriteBoard()])
    return NextResponse.json({ ok: true, counted: false, mission, told, board })
  }
  if (body.answer.length > ANSWER_MAX) return NextResponse.json({ error: `the answer is ${body.answer.length.toLocaleString('en-GB')} characters; the most is ${ANSWER_MAX.toLocaleString('en-GB')}` }, { status: 413 })
  const state = body.state === 'parked' ? 'parked' : 'answered'
  const took = typeof body.took === 'number' && Number.isFinite(body.took) ? Math.max(0, Math.round(body.took)) : null
  const answer = body.answer
  const done = await rewrite(file, body.expected, current => answerCarbonMission(current, { answer, state, took, date: localDate(), time: new Date().toTimeString().slice(0, 5) }))
  if ('response' in done) return done.response
  const next = done.next
  const mission = parseCarbonMission(path.basename(file), next)
  const [told, board] = await Promise.all([tellAnswer(mission, body.answer, state, took), rewriteBoard()])
  return NextResponse.json({ ok: true, mission, told, board })
}
