'use client'

// Settings > Agents > Plans & Failover > "Claude runs on" (Anorak 6 Dec; engine api-key.js).
// Automatic (the key only when there is no Claude login at all), API key, or Subscription. Only this page may choose
// (the key spends the owner's money); the engine says whether a key is there, never the key.

import { useEffect, useState } from 'react'
import { KitTabs, useKitStyle } from '@/components/ui-kit'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import type { ClaudePaysChoice, ClaudePaysView } from '@/lib/agent-engine-types'

const OPTIONS: Array<{ id: ClaudePaysChoice; label: string }> = [
  { id: 'auto', label: 'Automatic' },
  { id: 'subscription', label: 'Subscription' },
  { id: 'key', label: 'API key' },
]

export function ClaudePaysSetting({ embedded = false }: { embedded?: boolean }) {
  const kit = useKitStyle()
  const [view, setView] = useState<ClaudePaysView | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    getAgentEngineClient().cmd('claudePays', {})
      .then(reply => setView(((reply as { data?: ClaudePaysView })?.data) ?? null))
      .catch(() => setView(null)) // an engine older than this row: no row
  }, [])

  const choose = (choice: ClaudePaysChoice) => {
    if (view && view.choice === choice) return
    setNote(null)
    getAgentEngineClient().cmd('claudePays', { choice })
      .then(reply => setView(((reply as { data?: ClaudePaysView })?.data) ?? null))
      .catch(e => setNote(e instanceof Error ? e.message : String(e)))
  }

  if (view === null) return null
  const warnClass = kit === 'parchment' ? 'text-[#8b2500] font-semibold' : 'text-amber-300'

  const content = (
    <div data-claude-pays className="space-y-1.5">
      <div className="kit-label">Claude runs on</div>
      <div data-claude-pays-choice={view.choice}>
        <KitTabs<ClaudePaysChoice>
          tabs={OPTIONS}
          active={view.choice}
          onChange={choose}
        />
      </div>
      <div className="text-[11.5px] font-medium" data-claude-pays-line>{view.line}</div>
      <div className="kit-hint">
        Automatic uses your API key only when Claude has no login on this computer. API key bills every Claude agent to your
        key{view.key ? '' : ' (none is set where the Oasis started, so this changes nothing yet)'}. Running agents switch on restart.
      </div>
      {view.forged && <div className={`text-[11px] ${warnClass}`}>A choice written outside this page was ignored: choose here.</div>}
      {note && <div className={`text-[11px] ${warnClass}`}>{note}</div>}
    </div>
  )

  if (embedded) return content
  return <section>{content}</section>
}
