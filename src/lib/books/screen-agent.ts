import { villageAgentKey } from '@/lib/village/village-layout'

type KeyedAgent = { id: string; sessionId?: string | null; identity?: string | null }

/** Everybody the engine has, in its order. */
export const engineAgents = <A,>(engine: { order: string[]; agents: Record<string, A | undefined> }): A[] =>
  engine.order.flatMap(id => engine.agents[id] ?? [])

/**
 * The agent the big screen was put beside. A freshly summoned agent goes by its id, and by its session as soon as it has
 * one: a screen put beside it in between still finds it. `key` is the name it goes by now, the one to keep.
 */
export function screenAgent(agents: KeyedAgent[], kept: string | null): { id: string; key: string } | null {
  if (!kept) return null
  const agent = agents.find(a => villageAgentKey(a) === kept) ?? agents.find(a => a.id === kept || a.sessionId === kept)
  return agent ? { id: agent.id, key: villageAgentKey(agent) } : null
}
