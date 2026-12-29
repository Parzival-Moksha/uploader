'use client'

import type { EngineAgentState } from '../../store/slices/agentEngineSlice'

/**
 * In place of the text box, in the side panel and on the full screen: a saved agent the engine could not build at its
 * start takes no message, so the page says why instead of offering a box and a mic. large: the full screen, where the
 * orbs lie over the window's lower edge.
 */
export function AgentUnbuiltNote({ agent, large = false }: { agent: Pick<EngineAgentState, 'statusReason'>; large?: boolean }) {
  return (
    <div data-agent-unbuilt className={`shrink-0 border-t border-white/10 pt-2 text-rose-100/90 ${large ? 'pb-14 text-[14px]' : 'text-[12px]'}`}>
      This agent {agent.statusReason || 'could not start'}. What was saved of it is kept as it is: once that is repaired, it is back at the engine&apos;s next start.
    </div>
  )
}
