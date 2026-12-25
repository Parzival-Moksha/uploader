// ░▒▓ CARBON, SERVER SIDE — the questions folder, its board, and telling an agent through the engine ▓▒░
// Shared by /api/village/questions (his answers) and the work book (his own missions, work-vow-server.ts).

import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { missionsDir } from '../oasis-settings'
import { ownerMissionStem } from './ledger-stats-server'
import { engineHttpBase } from '../agent-engine-http'
import { askingAgent, formatAnswerForAsker, formatAnswerNote, resolveAsker, type CarbonMission } from './carbon-missions'

/** OASIS_QUESTIONS_DIR, else `questions` next to the missions folder. */
export function questionsDir(): string {
  // A test run without its own redirect fails here instead of reaching his list (src/test-utils/data-fence.ts).
  if (!process.env.OASIS_QUESTIONS_DIR && (process.env.VITEST || process.env.VITEST_WORKER_ID || process.env.NODE_ENV === 'test')) throw new Error('a test run must set OASIS_QUESTIONS_DIR (the data fence does)')
  return process.env.OASIS_QUESTIONS_DIR || path.join(path.dirname(missionsDir()), 'questions')
}

/**
 * open.md is written from these files by the questions board script. It refuses to overwrite an
 * open.md someone typed into below its end marker; that is fine: the answer is in the file either way.
 */
export function rewriteBoard(): Promise<string> {
  const script = path.join(path.dirname(path.dirname(questionsDir())), 'scripts', 'questions_board.py')
  return new Promise(resolve => {
    fs.access(script).then(() => {
      execFile(process.env.OASIS_PYTHON || 'python', [script], { timeout: 15_000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }, (error, _out, stderr) => {
        resolve(error ? `board not rewritten: ${(stderr || error.message).trim().split(/\r?\n/).pop()}` : 'board rewritten')
      })
    }, () => resolve('no board script'))
  })
}

export type EngineAgent = { id: string; name: string; identity?: string }
export type Engine = { base: string; headers: Record<string, string>; agents: EngineAgent[]; error?: string }

/** The engine's address, its key, and who is in the village now. Never throws: no engine is an empty village. */
export async function engine(): Promise<Engine> {
  const base = engineHttpBase('local')
  if (!base) return { base: '', headers: {}, agents: [], error: 'Agent engine offline' }
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  try {
    const tokenFile = process.env.OASIS_TOKEN_FILE || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'token')
    const token = (await fs.readFile(tokenFile, 'utf8').catch(() => '')).trim()
    if (token) headers['x-oasis-token'] = token
    // Mindcraft is a named sender (engine origin.js): its messages arrive as "[Oasis from: Mindcraft]", not unverified.
    const dataDir = process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis')
    const senderSecret = (await fs.readFile(path.join(process.env.OASIS_SENDERS_DIR || path.join(dataDir, 'senders'), 'Mindcraft.secret'), 'utf8').catch(() => '')).trim()
    if (senderSecret) headers['x-oasis-sender-secret'] = senderSecret
    type Snapshot = { id: string; name?: string; identity?: string; sessionId?: string }
    const list = await (await fetch(`${base}/api/agents`, { redirect: 'error', headers, signal: AbortSignal.timeout(4000) })).json() as Snapshot[] | { agents?: Snapshot[] }
    return { base, headers, agents: (Array.isArray(list) ? list : list.agents || []).map(a => ({ id: a.id, name: a.name || '', identity: a.identity || a.sessionId || a.id })) }
  } catch (error) {
    return { base, headers, agents: [], error: `engine not reached: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Only carry the basename validated by the mission writer. The engine trims and removes .md
 * at dispatch and again when taking the message. An alias must never charge a different file. */
export async function send(e: Engine, agent: EngineAgent, text: string, file: string | null): Promise<boolean> {
  if (!e.base) return false
  const stem = ownerMissionStem(file)
  const mission = stem && file?.replace(/\.md$/i, '') === stem && !/\.md$/i.test(stem) ? file : 'none'
  try {
    const body = JSON.stringify({ cmd: 'send', agentId: agent.id, text, mission, priority: 'later', source: 'Mindcraft' })
    const response = await fetch(`${e.base}/api/cmd`, { redirect: 'error', method: 'POST', headers: e.headers, body, signal: AbortSignal.timeout(6000) })
    return response.ok
  } catch {
    return false
  }
}

/** Tell the agent named `by` (else Anorak) through the agent engine. Never throws. */
export async function tellAgent(by: string, text: string, file: string | null): Promise<string> {
  const e = await engine()
  if (e.error) return e.error
  const target = askingAgent(by, e.agents)
  if (!target) return 'no such agent, and no Anorak in the village'
  return (await send(e, target, text, file)) ? `sent to ${target.name}` : 'the engine did not take it'
}

/**
 * His answer lands in one place (the owner, 7 Dec 23:18: his answer to Elon's mission also landed in Anorak's thread,
 * where he was talking; mission-answer-routing.md): the agent that asked, once ("act on it"). Anorak hears it only
 * when the mission is his or a helper's, the asker has left the village, or the asker could not be reached. The
 * books (hit, decisions) are kept by the mission keeper, whom the questions watch tells when a file turns answered.
 */
export async function tellAnswer(mission: Pick<CarbonMission, 'file' | 'title' | 'by' | 'recommend' | 'predict'>, answer: string, state: 'answered' | 'parked', took: number | null): Promise<string> {
  const e = await engine()
  if (e.error) return e.error
  const asker = resolveAsker(mission.by, e.agents)
  const anorak = askingAgent('Anorak', e.agents)
  let toldAsker = ''
  if (asker.agent && !asker.isAnorak && (await send(e, asker.agent, formatAnswerForAsker(mission, answer, state), mission.file))) toldAsker = asker.agent.name
  const toldAnorak = !toldAsker && anorak ? await send(e, anorak, formatAnswerNote(mission, answer, state, took), mission.file) : false
  return [toldAsker && `sent to ${toldAsker}`, toldAnorak && anorak && `sent to ${anorak.name}`].filter(Boolean).join(', ') || 'nobody in the village to tell'
}
