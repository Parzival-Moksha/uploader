// Academy reads the selected agent's actual thread: its Claude log, or the engine's thread for other runtimes.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clientToken } from '../../packages/oasis-agent-engine/src/token.js'
import { isLoopbackHost } from './local-token'
import { engineHttpBase } from './agent-engine-http'
import { claudeTranscriptPath, isProfTraineeKey } from './village/academy-prof'

export interface ProfAgent { id: string; identity?: string; sessionId?: string; cwd?: string; runtime?: string }
export function findProfAgent(agents: ProfAgent[], trainee: string): ProfAgent | null {
  return agents.find(agent => agent.id === trainee || agent.identity === trainee || agent.sessionId === trainee) || null
}

/** An engine history response must belong wholly to the selected agent, and contain conversation evidence. */
export function profHistoryText(raw: unknown, agentId: string): string {
  if (!Array.isArray(raw) || !raw.length || raw.some(event => !event || event.agentId !== agentId)) throw new Error('Academy could not read this agent\'s conversation.')
  const evidence = raw.filter(event => ['user', 'user.sent', 'text', 'text.delta', 'tool.start', 'tool.end', 'turn.end'].includes(event.kind))
  if (!evidence.length) throw new Error('This agent has no conversation evidence for Academy yet.')
  const lines: string[] = []
  let bytes = 0
  for (const event of evidence.slice(-400).reverse()) {
    const line = JSON.stringify(event)
    const size = Buffer.byteLength(line) + 1
    if (bytes + size > 1_000_000) break
    lines.unshift(line)
    bytes += size
  }
  if (!lines.length) throw new Error('This conversation is too large for Academy to read. Show a shorter proof in the thread.')
  return lines.join('\n') + '\n'
}

export async function prepareProfEvidence(agent: ProfAgent, folder: string | null, home = os.homedir()): Promise<{ transcript: string; cleanup: () => void }> {
  if (!isProfTraineeKey(agent.id)) throw new Error('Academy cannot identify this agent\'s conversation.')
  if (folder && (!agent.runtime || agent.runtime === 'claude') && agent.sessionId && isProfTraineeKey(agent.sessionId)) {
    const native = claudeTranscriptPath(home, folder, agent.sessionId)
    if (fs.existsSync(native)) return { transcript: native, cleanup: () => {} }
  }
  const address = engineHttpBase()
  if (!address) throw new Error('Agent engine offline')
  const base = new URL(address)
  if (base.username || base.password || !isLoopbackHost(base.host) || !['http:', 'https:'].includes(base.protocol)) throw new Error('Academy needs this machine\'s agent engine to read the conversation.')
  const token = clientToken()
  const response = await fetch(new URL('/api/cmd', base), {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-oasis-token': token } : {}) },
    body: JSON.stringify({ cmd: 'history', agentId: agent.id }), signal: AbortSignal.timeout(5000), redirect: 'error',
  })
  if (!response.ok) throw new Error(`Academy could not read this agent's conversation (engine ${response.status}).`)
  const body = await response.json() as { ok?: boolean; data?: unknown }
  if (body.ok !== true) throw new Error('Academy could not read this agent\'s conversation.')
  const text = profHistoryText(body.data, agent.id)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-prof-thread-'))
  const transcript = path.join(dir, 'conversation.jsonl')
  fs.writeFileSync(transcript, text, { mode: 0o600 })
  return { transcript, cleanup: () => { try { fs.unlinkSync(transcript); fs.rmdirSync(dir) } catch { /* do not delete any unexpected files */ } } }
}
