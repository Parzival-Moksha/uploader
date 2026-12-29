// Done is deliberately separate from Send. An old server must never turn a finish into a message.
import { NextRequest, NextResponse } from 'next/server'
import { MissionBusyError } from '../../../../../packages/oasis-agent-engine/src/mission-file-lock.js'
import { THREAD_TEXT_MAX } from '../../../../../packages/oasis-agent-engine/src/mission-thread.js'
import { guardAgentRoute } from '@/lib/local-request-guard'
import { engine, pageNote, rewriteBoard, send } from '@/lib/village/carbon-server'
import { isCarbonFile } from '@/lib/village/carbon-missions'
import { isMissionFile } from '@/lib/village/village-missions'
import { missionWords, type FinishRequest } from '@/lib/village/mission-completion'
import { fromOasisPage } from '@/lib/village/own-mission'
import { isAutomationRequest } from '@/lib/village/work-vow'
import { completeWorkMission, confirmCompletion } from '@/lib/work-vow-server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const fail = (status: number, error: string) => NextResponse.json({ error }, { status })

export async function POST(request: NextRequest) {
  const denied = guardAgentRoute(request)
  if (denied) return denied
  const body = await request.json().catch(() => null) as Record<string, unknown> | null
  if (!fromOasisPage(request.headers.get('origin'), request.headers.get('host')) || isAutomationRequest(request.headers.get('user-agent'), body)) {
    return fail(403, 'Only the Oasis page can finish a mission.')
  }
  const { lane, file, expected, text, startedAt, runNote, deliver, delivered } = body || {}
  if ((lane !== 'carbon' && lane !== 'silicon') || typeof file !== 'string'
      || /^[._]|[\\/:*?"<>|\x00-\x1f]/.test(file) || !(lane === 'carbon' ? isCarbonFile(file) : isMissionFile(file))) {
    return fail(400, 'A mission is required.')
  }
  // The page handed the notes to the engine itself and the engine took them all: the file's receipt says so.
  if (typeof delivered === 'string') {
    await confirmCompletion({ lane, file, expected: '', text: '' }, delivered).catch(() => {})
    return NextResponse.json({ ok: true })
  }
  if (typeof text !== 'string' || typeof expected !== 'string'
      || (startedAt !== undefined && (typeof startedAt !== 'number' || !Number.isSafeInteger(startedAt) || startedAt < 0))
      || (runNote !== undefined && (typeof runNote !== 'string' || startedAt === undefined || lane !== 'carbon'))) {
    return fail(400, 'A mission, its current revision and a text draft are required.')
  }
  if (text.length > THREAD_TEXT_MAX || (typeof runNote === 'string' && runNote.length > THREAD_TEXT_MAX)) {
    return fail(413, 'Keep each message within 50,000 characters. Your words are still here.')
  }
  try {
    const village = await engine()
    const input: FinishRequest = {
      lane, file, expected: expected.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), text: missionWords(text),
      ...(typeof startedAt === 'number' ? { startedAt } : {}),
      ...(typeof runNote === 'string' ? { runNote: missionWords(runNote) } : {}),
    }
    const result = await completeWorkMission(input, village.agents)
    if (!result.ok) return fail(result.status, result.error)
    const { snapshot, duplicate, messages } = result
    // deliver: 'page' (the page's engine socket is open): the page sends them itself, as his own chat goes, so the engine
    // knows they are the owner's. Then it says so here (delivered).
    const byPage = deliver === 'page' && messages.length > 0
    const sent = byPage ? [] : await Promise.all(messages.map(({ agent, text }) => send(village, agent, text, input.file)))
    if (sent.length && sent.every(Boolean)) await confirmCompletion(input, result.receipt).catch(() => {})
    const warning = sent.includes(false) || result.unconfirmed ? 'Done saved. Agent delivery could not be confirmed.' : ''
    const board = !duplicate && lane === 'carbon' ? await rewriteBoard() : ''
    return NextResponse.json({ ok: true, snapshot, duplicate, warning, board, ...(byPage ? { deliver: messages.map(({ agent, text }) => pageNote(agent, text, input.file)), receipt: result.receipt } : {}) })
  } catch (error) {
    if (error instanceof MissionBusyError) return fail(503, error.message)
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fail(404, 'mission not found')
    return fail(500, 'Could not save Done. Your draft is still here.')
  }
}
