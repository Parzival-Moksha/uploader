// ░▒▓ CARBON, SERVER SIDE — the questions folder, its board, and telling an agent through the engine ▓▒░
// Shared by /api/village/questions (his answers) and the work book (his own missions, work-vow-server.ts).

import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { missionsDir } from '../oasis-settings'
import { ownerMissionStem } from './ledger-stats-server'
import { engineHttpBase } from '../agent-engine-http'
import { issueSender } from '../../../packages/oasis-agent-engine/src/origin.js'
import { askingAgent, formatAnswerForAsker, formatAnswerNote, formatTimerClosed, resolveAsker, type CarbonMission } from './carbon-missions'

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
export type Engine = { base: string; headers: Record<string, string>; agents: EngineAgent[]; source?: string; error?: string }

/** A note the page hands to the engine itself (mindcraft-deliver.ts), so the engine sees that it is the owner's. */
export type PageNote = { agentId: string; agentName: string; text: string; mission: string }

/**
 * The engine's address, its key, and who is in the village now. Never throws: no engine is an empty village.
 * as: who the engine is to name. 'Mindcraft' counts as the owner's word, so only his own page's request may have it.
 * MINDCRAFT_TIMER: what the clock did, with nobody pressing. An agent's secret, as its request brought it: that agent.
 * null: a script, which arrives as an unverified sender.
 */
export const MINDCRAFT_TIMER = 'the Mindcraft timer'
export type SendsAs = 'Mindcraft' | typeof MINDCRAFT_TIMER | { agentSecret: string } | null

/** Whose name a request to a Mindcraft route may carry: his page, else the agent whose secret it brings, else nobody's. */
export const sendsAs = (his: boolean, headers: Headers): SendsAs => {
  const agentSecret = headers.get('x-oasis-agent-secret')?.trim()
  return his ? 'Mindcraft' : agentSecret ? { agentSecret } : null
}

export async function engine({ as = 'Mindcraft' }: { as?: SendsAs } = {}): Promise<Engine> {
  const base = engineHttpBase('local')
  if (!base) return { base: '', headers: {}, agents: [], error: 'Agent engine offline' }
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  const source = typeof as === 'string' ? as : 'a script'
  try {
    const tokenFile = process.env.OASIS_TOKEN_FILE || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'token')
    const token = (await fs.readFile(tokenFile, 'utf8').catch(() => '')).trim()
    if (token) headers['x-oasis-token'] = token
    // Mindcraft is a named sender (engine origin.js): its messages arrive as "[Oasis from: Mindcraft]", not unverified.
    const dataDir = process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis')
    const senders = process.env.OASIS_SENDERS_DIR || path.join(dataDir, 'senders')
    // The timer's own name, made once on this computer like any named sender's (sender-secret.mjs).
    if (as === MINDCRAFT_TIMER) { try { issueSender(as, senders) } catch { /* then it arrives unverified */ } }
    const senderSecret = typeof as !== 'string' ? '' : (await fs.readFile(path.join(senders, `${as}.secret`), 'utf8').catch(() => '')).trim()
    if (as && typeof as === 'object') headers['x-oasis-agent-secret'] = as.agentSecret
    if (senderSecret) headers['x-oasis-sender-secret'] = senderSecret
    type Snapshot = { id: string; name?: string; identity?: string; sessionId?: string }
    const list = await (await fetch(`${base}/api/agents`, { redirect: 'error', headers, signal: AbortSignal.timeout(4000) })).json() as Snapshot[] | { agents?: Snapshot[] }
    return { base, headers, source, agents: (Array.isArray(list) ? list : list.agents || []).map(a => ({ id: a.id, name: a.name || '', identity: a.identity || a.sessionId || a.id })) }
  } catch (error) {
    return { base, headers, source, agents: [], error: `engine not reached: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Only carry the basename validated by the mission writer. The engine trims and removes .md
 * at dispatch and again when taking the message. An alias must never charge a different file. */
function missionLink(file: string | null): string {
  const stem = ownerMissionStem(file)
  return file && stem && file.replace(/\.md$/i, '') === stem && !/\.md$/i.test(stem) ? file : 'none'
}

export const pageNote = (agent: EngineAgent, text: string, file: string | null): PageNote => ({ agentId: agent.id, agentName: agent.name, text, mission: missionLink(file) })

export async function send(e: Engine, agent: EngineAgent, text: string, file: string | null): Promise<boolean> {
  if (!e.base) return false
  try {
    const body = JSON.stringify({ cmd: 'send', agentId: agent.id, text, mission: missionLink(file), priority: 'later', source: e.source || 'Mindcraft' })
    const response = await fetch(`${e.base}/api/cmd`, { redirect: 'error', method: 'POST', headers: e.headers, body, signal: AbortSignal.timeout(6000) })
    return response.ok
  } catch {
    return false
  }
}

/** The agent whose secret this request brought, by the engine's word; null for a script, a wrong secret or no engine. */
export async function callerName(e: Engine): Promise<string | null> {
  if (!e.base || !e.headers['x-oasis-agent-secret']) return null
  try {
    const response = await fetch(`${e.base}/api/cmd`, { redirect: 'error', method: 'POST', headers: e.headers, body: JSON.stringify({ cmd: 'whoAmI' }), signal: AbortSignal.timeout(4000) })
    const who = (await response.json() as { data?: { kind?: string; name?: string } }).data
    return response.ok && who?.kind === 'agent' && who.name ? who.name : null
  } catch { return null }
}

/** hold: nothing is sent; the note goes in there for the page to hand over (deliver: 'page'), and counts as taken. */
const hand = async (e: Engine, agent: EngineAgent, text: string, file: string | null, hold?: PageNote[]) => (hold ? hold.push(pageNote(agent, text, file)) > 0 : send(e, agent, text, file))

/** Tell the agent named `by` (else Anorak) through the agent engine. Never throws. */
export async function tellAgent(by: string, text: string, file: string | null, as: SendsAs = 'Mindcraft', hold?: PageNote[]): Promise<string> {
  const e = await engine({ as })
  if (e.error) return e.error
  const target = askingAgent(by, e.agents)
  if (!target) return 'no such agent, and no Anorak in the village'
  return (await hand(e, target, text, file, hold)) ? `sent to ${target.name}` : 'the engine did not take it'
}

/**
 * His answer lands in one place (the owner, 7 Dec 23:18: his answer to Elon's mission also landed in Anorak's thread,
 * where he was talking; mission-answer-routing.md): the agent that asked, once ("act on it"). Anorak hears it only
 * when the mission is his or a helper's, the asker has left the village, or the asker could not be reached. The
 * books (hit, decisions) are kept by the mission keeper, whom the questions watch tells when a file turns answered.
 */
export async function tellAnswer(mission: Pick<CarbonMission, 'file' | 'title' | 'by' | 'recommend' | 'predict'>, answer: string, state: 'answered' | 'parked', took: number | null, as: SendsAs = 'Mindcraft', hold?: PageNote[]): Promise<string> {
  const e = await engine({ as })
  if (e.error) return e.error
  const asker = resolveAsker(mission.by, e.agents)
  const anorak = askingAgent('Anorak', e.agents)
  let toldAsker = ''
  if (asker.agent && !asker.isAnorak && (await hand(e, asker.agent, as === MINDCRAFT_TIMER ? formatTimerClosed(mission, answer) : formatAnswerForAsker(mission, answer, state), mission.file, hold))) toldAsker = asker.agent.name
  const toldAnorak = !toldAsker && anorak ? await hand(e, anorak, as === MINDCRAFT_TIMER ? formatTimerClosed(mission, answer) : formatAnswerNote(mission, answer, state, took), mission.file, hold) : false
  return [toldAsker && `sent to ${toldAsker}`, toldAnorak && anorak && `sent to ${anorak.name}`].filter(Boolean).join(', ') || 'nobody in the village to tell'
}
