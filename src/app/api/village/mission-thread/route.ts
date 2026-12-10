// /api/village/mission-thread — the owner talks to a mission (Mindcraft items 10-12, Anorak's night order, 9 Dec).
//   GET   ?lane=carbon|silicon&file=<name>.md   -> { lane, file, title, thread, holder }
//   POST  { lane, file, text }   his words, added to the file's "## Thread" (mission-thread.js). Never marks the
//         mission answered or done. The move goes to the agents (header `holder: silicon`), and his words go to the
//         agent who works it: a Carbon mission's asker (`by:`, else Anorak), a Silicon mission's first agent in `who:`
//         that is in the village (else Morrow, the mission keeper). That agent answers in the thread with
//         `node me.mjs thread <lane> <file> "<answer>"`.
//         -> { ok, lane, file, title, thread, holder, told }
// Carbon = docs/questions (questionsDir), Silicon = docs/missions (missionsDir). Local requests only; automated pages
// may read but never write.

import { promises as fs } from 'node:fs'
import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'

import { guardAgentRoute } from '@/lib/local-request-guard'
import { missionsDir } from '@/lib/oasis-settings'
import { isCarbonFile, parseCarbonMission, type MissionHolder, type ThreadEntry } from '@/lib/village/carbon-missions'
import { engine, questionsDir, rewriteBoard, send, tellAgent } from '@/lib/village/carbon-server'
import { isMissionFile, parseMission } from '@/lib/village/village-missions'
import { isAutomationRequest } from '@/lib/village/work-vow'
import { MissionBusyError, withMissionLock } from '../../../../../packages/oasis-agent-engine/src/mission-file-lock.js'
import { THREAD_TEXT_MAX, formatOwnerNote, holderOf, missionAgent, ownerWrites, parseThread, threadStamp } from '../../../../../packages/oasis-agent-engine/src/mission-thread.js'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type Lane = 'carbon' | 'silicon'

function missionPath(lane: unknown, file: unknown): { lane: Lane; file: string; full: string } | null {
  if (lane !== 'carbon' && lane !== 'silicon') return null
  if (typeof file !== 'string' || file !== path.basename(file) || /[\\/:*?"<>|]/.test(file)) return null
  if (lane === 'carbon' ? !isCarbonFile(file) : (!isMissionFile(file) || file.startsWith('.') || file.startsWith('_'))) return null
  return { lane, file, full: path.join(lane === 'carbon' ? questionsDir() : missionsDir(), file) }
}

const titleOf = (lane: Lane, file: string, text: string) => (lane === 'carbon' ? parseCarbonMission(file, text).title : parseMission(file, text).title)

function view(lane: Lane, file: string, text: string) {
  return { lane, file, title: titleOf(lane, file, text), thread: parseThread(text) as ThreadEntry[], holder: holderOf(text, lane) as MissionHolder }
}

export async function GET(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const params = new URL(request.url).searchParams
  const where = missionPath(params.get('lane'), params.get('file'))
  if (!where) return NextResponse.json({ error: 'lane (carbon or silicon) and a mission file name are required' }, { status: 400 })
  try {
    return NextResponse.json(view(where.lane, where.file, await fs.readFile(where.full, 'utf8')))
  } catch {
    return NextResponse.json({ error: 'mission not found' }, { status: 404 })
  }
}

/** A Silicon mission's agent: the first one in `who:` who is here, else Morrow. */
async function tellSilicon(who: string, note: string): Promise<string> {
  const e = await engine()
  if (e.error) return e.error
  const target = missionAgent(who, e.agents) || e.agents.find(a => a.name.toLowerCase() === 'morrow') || null
  if (!target) return 'nobody in the village works this mission, and no Morrow'
  return (await send(e, target, note)) ? `sent to ${target.name}` : 'the engine did not take it'
}

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as { lane?: unknown; file?: unknown; text?: unknown } | null
  if (isAutomationRequest(request.headers.get('user-agent'), body)) return NextResponse.json({ error: 'automated pages cannot write to missions' }, { status: 403 })
  const where = missionPath(body?.lane, body?.file)
  if (!where || typeof body?.text !== 'string' || !body.text.trim()) return NextResponse.json({ error: 'lane (carbon or silicon), file and text are required' }, { status: 400 })
  if (body.text.length > THREAD_TEXT_MAX) return NextResponse.json({ error: `the message is ${body.text.length.toLocaleString('en-GB')} characters; the most is ${THREAD_TEXT_MAX.toLocaleString('en-GB')}` }, { status: 413 })
  // One writer at a time (mission-file-lock.js): an agent's me.mjs thread / answered may write the same file now.
  const text = body.text
  let next: string | null
  try {
    next = await withMissionLock(where.full, async () => {
      let current: string
      try {
        current = await fs.readFile(where.full, 'utf8')
      } catch {
        return null
      }
      const written = ownerWrites(current, { text, at: threadStamp() })
      await fs.writeFile(where.full, written, 'utf8')
      return written
    })
  } catch (error) {
    if (error instanceof MissionBusyError) return NextResponse.json({ error: error.message }, { status: 503 })
    throw error
  }
  if (next === null) return NextResponse.json({ error: 'mission not found' }, { status: 404 })
  const shown = view(where.lane, where.file, next)
  const note = formatOwnerNote({ lane: where.lane, file: where.file, title: shown.title, text: body.text })
  let told: string
  let board = ''
  if (where.lane === 'carbon') {
    ;[told, board] = await Promise.all([tellAgent(parseCarbonMission(where.file, next).by, note), rewriteBoard()])
  } else {
    told = await tellSilicon(parseMission(where.file, next).who, note)
  }
  return NextResponse.json({ ok: true, ...shown, told, ...(board ? { board } : {}) })
}
