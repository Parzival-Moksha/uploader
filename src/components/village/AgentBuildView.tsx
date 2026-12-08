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
import { useState } from 'react'
import { getAgentEngineClient } from '../../lib/agent-engine-client'
import { showNotice } from '../forge/GlobalNotice'

const ENDED: Record<string, string> = { done: 'finished', failed: 'stopped', ended: 'gone (its process ended)' }

/** A show agent's past builds (one agent per video): each opens read-only (openBuild), newest first. */
function PastBuilds({ agent, onOpen }: { agent: EngineAgentState; onOpen: (observerId: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null)
  if (!agent.pastBuilds.length) return null
  return (
    <div data-agent-past-builds className="flex shrink-0 flex-wrap items-center gap-1 text-[11px]">
      <span className="kit-hint">Past builds:</span>
      {[...agent.pastBuilds].reverse().map(past => (
        <KitChip key={past.sessionId} type="button" disabled={busy !== null} onClick={() => {
          setBusy(past.sessionId)
          getAgentEngineClient().cmd('openBuild', { agentId: agent.id, sessionId: past.sessionId })
            .then(result => { const id = result?.observerId || result?.agentId || result?.id; if (id) onOpen(id) })
            .catch(error => showNotice(`That build could not be opened: ${error instanceof Error ? error.message : String(error)}`, 'error'))
            .finally(() => setBusy(null))
        }} className="text-[11px]">{busy === past.sessionId ? '…' : past.name}</KitChip>
      ))}
    </div>
  )
}

export function AgentBuildView({ agent }: { agent: EngineAgentState }) {
  const picked = useAgentBuildPick(agent.id)
  const [pastObserver, setPastObserver] = useState<string | null>(null)
  const live = buildForView(agent.builds, agent.build, picked)
  // A past build he opened: its thread, read-only, in place of the live one.
  const build = pastObserver ? { id: `past:${pastObserver}`, label: 'a past build', state: 'done', step: null, observerId: pastObserver } : live
  if (!build) return <div className="flex flex-col gap-2 p-2"><PastBuilds agent={agent} onOpen={setPastObserver} /><div className="kit-hint">No build running now.</div></div>
  const where = build.state === 'building' ? (build.step ? `now: ${build.step}` : 'running') : ENDED[build.state] || build.state
  const others = (agent.builds || []).filter(item => item.observerId)
  return (
    <div data-agent-build-view className="flex min-h-0 flex-1 flex-col gap-1.5">
      <PastBuilds agent={agent} onOpen={setPastObserver} />
      {pastObserver && <KitChip type="button" className="self-start text-[11px]" onClick={() => setPastObserver(null)}>Back to the live build</KitChip>}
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
