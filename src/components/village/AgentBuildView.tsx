'use client'

// ░▒▓ A FOREMAN'S BUILD, READ-ONLY — Anorak, 2 Dec 08:33 (the owner: "it's working right now and I'm not seeing it
// anywhere... it would help me visualize all work") ▓▒░
// A foreman villager (Moonshots, Innermost Loop, Daily Pill) starts a bodiless build and watches its status; the build's
// own session runs on no body. The engine follows that session with a hidden observer (build.observerId; it moves with
// the Daily Pill's steps) and this page shows it, for his eyes only: no composer, marked as the build, the foreman's own
// thread one tab away. Nothing here is sent anywhere, and the foreman's model never gets it.

import type { EngineAgentState } from '../../store/slices/agentEngineSlice'
import { AgentSessionView } from './AgentSessionView'
import { ThreadFontScale, setAgentBuildPick, useAgentBuildPick } from './AgentPanelTabs'
import { buildFigureWords, buildForView } from '../../lib/village/village-build-figures'
export { hasBuildView } from '../../lib/village/village-build-figures'
import { KitChip } from '@/components/ui-kit'

const ENDED: Record<string, string> = { done: 'finished', failed: 'stopped', ended: 'gone (its process ended)' }

export function AgentBuildView({ agent }: { agent: EngineAgentState }) {
  const picked = useAgentBuildPick(agent.id)
  const build = buildForView(agent.builds, agent.build, picked)
  if (!build) return <div className="kit-hint p-2">No build to show right now.</div>
  const where = build.state === 'building' ? (build.step ? `now: ${build.step}` : 'running') : ENDED[build.state] || build.state
  const others = (agent.builds || []).filter(item => item.observerId)
  return (
    <div data-agent-build-view className="flex min-h-0 flex-1 flex-col gap-1.5">
      {/* Several builds at once (a small figure each behind it): pick which one to read. */}
      {others.length > 1 && (
        <div data-agent-build-picker className="flex shrink-0 flex-wrap gap-1">
          {others.map(item => (
            <KitChip key={item.id} type="button" pressed={item.id === build.id} onClick={() => setAgentBuildPick(agent.id, item.id)} className="text-[11px]">
              {buildFigureWords(item)}{item.state === 'building' ? <span className="text-emerald-300"> ●</span> : null}
            </KitChip>
          ))}
        </div>
      )}
      <div data-agent-build-banner className="shrink-0 rounded-md border border-emerald-300/30 bg-emerald-950/40 px-2 py-1 text-[11px] leading-snug text-emerald-50/90">
        <span className="font-semibold">The build, read-only</span>
        {build.label ? <> · {build.label}</> : null} · {where}
        <div className="text-emerald-100/60">{agent.name} started it and watches it; you read along. Nothing typed here reaches it.</div>
      </div>
      <div className="min-h-0 flex-1">
        <ThreadFontScale><AgentSessionView agentId={build.observerId} variant="2d" /></ThreadFontScale>
      </div>
    </div>
  )
}
