'use client'

import { createContext, useContext } from 'react'
import { runtimeWord } from '../../lib/agent-engine-types'
import type { AgentEngineState } from '../../store/slices/agentEngineSlice'
import { useOasisStore } from '../../store/oasisStore'
import { focusVillageAgent, setVillageScreen } from './village-actions'

/** Close the small Stats window only after the agent panel has taken focus. */
export const StatsAgentOpened = createContext<(() => void) | null>(null)

export function StatsHarness({ runtime }: { runtime?: string | null }) {
  if (!runtime) return null
  return (
    <span className="ml-1.5 min-w-0 shrink-[100] truncate text-[10.5px] font-normal text-white/45 [text-shadow:none]" data-agent-harness="1">
      {runtimeWord(runtime)}
    </span>
  )
}

/** A running agent can change harness before the next ledger entry arrives. */
export function LiveStatsHarness({ id }: { id: string }) {
  const runtime = useOasisStore(s => s.agentEngine.agents[id]?.runtime)
  return <StatsHarness runtime={runtime} />
}

/** Ledger and live rows carry engine ids. Daily's book may instead carry a persistent
 * identity or a session id. Never follow a recycled display name. */
export function statsAgentId(engine: AgentEngineState, id?: string, bookKey?: string): string | null {
  if (id) return engine.agents[id]?.id === id && !engine.agents[id].buildOf ? id : null
  if (!bookKey) return null
  let match: string | null = null
  for (const key of engine.order) {
    const agent = engine.agents[key]
    if (!agent || (agent.identity !== bookKey && agent.sessionId !== bookKey && key !== bookKey)) continue
    if (match) return null
    match = key
  }
  return match
}

export function StatsAgentName({ name, id, bookKey }: { name: string; id?: string; bookKey?: string }) {
  const onOpened = useContext(StatsAgentOpened)
  const agentId = useOasisStore(s => statsAgentId(s.agentEngine, id, bookKey))
  if (!agentId) return <span data-stats-agent="absent" className="min-w-0 cursor-default truncate font-normal text-white/45 [text-shadow:none]" title={name}>{name}</span>
  return (
    <button
      type="button"
      data-stats-agent="open"
      aria-label={`Open panel for ${name}`}
      title={`Open panel for ${name}`}
      className="min-h-6 min-w-0 max-w-full cursor-pointer touch-manipulation truncate rounded-sm text-left font-bold underline-offset-2 hover:underline focus-visible:underline focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-200"
      onClick={() => {
        if (statsAgentId(useOasisStore.getState().agentEngine, id, bookKey) !== agentId) return
        if (!focusVillageAgent(agentId)) return
        setVillageScreen(null)
        onOpened?.()
      }}
    >
      {name}
    </button>
  )
}
