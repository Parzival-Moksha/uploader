// ░▒▓ AGENT PHASE — is a working agent thinking, or waiting on a tool? (the owner, 7 Dec 2026) ▓▒░
// "Total time is what counts for agents (waiting on a tool or a render is work, as for a human employee), but show the
// difference": a working agent in inference stays purple and pulsing; one waiting on a tool, a render or a helper gets
// its own colour. One definition for the timer button and the books (the credit ledger), so they never disagree.
//   waiting = working, with a tool call still running, or a helper (subagent) still running, or a detached job alive
//   thinking = working with none of those
//   idle = not working
// Works for every runtime that sends tool.start / tool.end (Claude, Codex, Grok do). The colour is Hipster's.

import type { AgentLogEntry } from '../../store/slices/agentEngineSlice'

export type AgentPhase = 'thinking' | 'waiting' | 'idle'

interface PhaseInput {
  status: string
  log: ReadonlyArray<AgentLogEntry>
  subagents?: ReadonlyArray<{ status?: string }>
  /** Detached jobs (renders) the agent started and that are still alive, if the page knows them. */
  liveJobs?: number
}

const isRunningSubagent = (s: { status?: string }) => s.status === 'running' || s.status === 'working' || s.status === 'started'

export function agentPhase(agent: PhaseInput): AgentPhase {
  if (agent.status !== 'working') return 'idle'
  if ((agent.liveJobs ?? 0) > 0) return 'waiting'
  if ((agent.subagents || []).some(isRunningSubagent)) return 'waiting'
  // The newest entries first: a tool still "running" in the current turn means the agent waits on it.
  for (let i = agent.log.length - 1; i >= 0; i--) {
    const entry = agent.log[i]
    if (entry.type === 'turn') break
    if (entry.type === 'tool' && entry.status === 'running' && !entry.history) return 'waiting'
  }
  return 'thinking'
}

/** How many of these agents think and how many wait (for the timer button's tooltip and the stats). */
export function phaseCounts(agents: ReadonlyArray<PhaseInput>): { thinking: number; waiting: number } {
  let thinking = 0
  let waiting = 0
  for (const agent of agents) {
    const phase = agentPhase(agent)
    if (phase === 'thinking') thinking += 1
    else if (phase === 'waiting') waiting += 1
  }
  return { thinking, waiting }
}
