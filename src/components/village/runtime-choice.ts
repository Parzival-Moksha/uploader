// The Runtime menu (AgentSessionPanel). A finished turn is status "waiting":
// agent.js recomputeStatus sets that when the last outcome was not an error and not a decision.
// That is between turns. Treating "waiting" as mid-turn disabled the menu, so a click did nothing.

export type RuntimeMenuAgent = {
  status?: string
  pendingUser?: number
  decisions?: readonly unknown[]
  remoteHost?: string | null
}

/** Why the menu cannot move this agent, or null when a click may. */
export function runtimeMenuBlocked(agent: RuntimeMenuAgent): 'remote' | 'mid-turn' | null {
  if (agent.remoteHost) return 'remote'
  const queued = agent.pendingUser ?? 0
  const decisions = agent.decisions?.length ?? 0
  if (agent.status === 'working' || agent.status === 'needs-decision' || queued > 0 || decisions > 0) return 'mid-turn'
  return null
}
