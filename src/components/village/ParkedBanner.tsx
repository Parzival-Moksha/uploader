'use client'

// The banner of an agent that waits because every Claude account is out of usage (engine accounts.js: `parked`).
// For someone with one account this is the whole story, so it is large and plain, at the top of the agent's panel,
// desk window and screen: why it waits, when it goes on, and that it does so by itself. The owner read the small
// line under the name as "failed" (19 Nov, the packaged Oasis's walk-through, 35:50).

import { isClaudeParked, type EngineAgentState } from '../../store/slices/agentEngineSlice'
import { runtimeWord } from '../../lib/agent-engine-types'

const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 5)

/** "at 13:20", "tomorrow at 08:00", "on Sat at 08:00". */
export function whenText(until: number, now = Date.now()): string {
  const d = new Date(until)
  const n = new Date(now)
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(d) - day(n)) / 86_400_000)
  if (days <= 0) return `at ${clock(until)}`
  if (days === 1) return `tomorrow at ${clock(until)}`
  return `on ${d.toLocaleDateString('en', { weekday: 'short' })} at ${clock(until)}`
}

export function ParkedBanner({ agent, compact = false }: { agent: Pick<EngineAgentState, 'parked' | 'name'> & { offline?: EngineAgentState['offline']; runtime?: EngineAgentState['runtime'] }; compact?: boolean }) {
  // No internet (engine network.js): said the same way, with since when.
  if (agent.offline) {
    return (
      <div role="status" data-agent-offline className={`shrink-0 rounded-lg border border-amber-300/50 bg-amber-400/15 ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2.5'} text-amber-50`}>
        <div className={`${compact ? 'text-[13px]' : 'text-[16px]'} font-bold leading-snug`}>
          Waiting: this PC has no internet since {new Date(agent.offline.since).toTimeString().slice(0, 5)}.
        </div>
        <div className={`${compact ? 'text-[11.5px]' : 'text-[13px]'} mt-0.5 leading-snug text-amber-50/90`}>
          It carries on by itself when the line is back. Nothing is lost: messages you send now wait and go out then.
        </div>
      </div>
    )
  }
  if (!isClaudeParked(agent) || !agent.parked) return null
  const { until, movingTo } = agent.parked
  return (
    <div
      role="status"
      data-agent-parked
      className={`shrink-0 rounded-lg border border-amber-300/50 bg-amber-400/15 ${compact ? 'px-2.5 py-1.5' : 'px-3 py-2.5'} text-amber-50`}
    >
      <div className={`${compact ? 'text-[13px]' : 'text-[16px]'} font-bold leading-snug`}>
        {movingTo ? `Moving ${agent.name} to ${runtimeWord(movingTo)}` : 'Claude is out of usage for this agent.'}
      </div>
      <div className={`${compact ? 'text-[11.5px]' : 'text-[13px]'} mt-0.5 leading-snug text-amber-50/90`}>
        {movingTo
          ? 'Your messages go with the agent. You don’t need to send them again.'
          : <>Messages stay queued. Another runtime can take over{until ? ` before Claude refills ${whenText(until)}` : ''}. You can choose one in Settings.</>}
      </div>
    </div>
  )
}
