'use client'

// Settings > Agents > "Claude runs on" (Anorak 6 Dec; engine api-key.js). A guest's Claude ran on an API key in his
// terminal while the Oasis stripped it and fell back to his expired login. Now: Automatic (the key only when there is
// no Claude login at all), API key, or Subscription. Only this page may choose (the key spends his money); the engine
// says whether a key is there, never the key. The page server's own Claude processes follow the same choice.

import { useEffect, useState } from 'react'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import type { ClaudePaysChoice, ClaudePaysView } from '@/lib/agent-engine-types'

const OPTIONS: Array<{ value: ClaudePaysChoice; label: string }> = [
  { value: 'auto', label: 'Automatic' },
  { value: 'subscription', label: 'Subscription' },
  { value: 'key', label: 'API key' },
]

export function ClaudePaysSetting() {
  const [view, setView] = useState<ClaudePaysView | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    getAgentEngineClient().cmd('claudePays', {})
      .then(reply => setView(((reply as { data?: ClaudePaysView })?.data) ?? null))
      .catch(() => setView(null)) // an engine older than this row: no row
  }, [])

  const choose = (choice: ClaudePaysChoice) => {
    setNote(null)
    getAgentEngineClient().cmd('claudePays', { choice })
      .then(reply => setView(((reply as { data?: ClaudePaysView })?.data) ?? null))
      .catch(e => setNote(e instanceof Error ? e.message : String(e)))
  }

  if (view === null) return null
  return (
    <section data-claude-pays>
      <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Claude runs on</div>
      <div className="flex gap-1.5" role="radiogroup" aria-label="Claude runs on">
        {OPTIONS.map(option => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={view.choice === option.value}
            onClick={() => { if (view.choice !== option.value) choose(option.value) }}
            data-claude-pays-choice={option.value}
            className={`rounded-md border px-2.5 py-1 text-[12px] ${view.choice === option.value ? 'border-sky-300/70 bg-sky-400/20 text-sky-50' : 'border-white/15 bg-white/5 text-gray-300 hover:bg-white/10'}`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="text-[11px] text-gray-200 mt-1.5" data-claude-pays-line>{view.line}</div>
      <div className="text-[10px] text-gray-500 mt-0.5">
        Automatic uses your API key only when Claude has no login on this computer. API key: every Claude agent is billed
        to your key{view.key ? '' : ' (none is set where the Oasis started, so this changes nothing yet)'}. Agents already
        running switch when they restart.
      </div>
      {view.forged && <div className="text-[11px] text-amber-300">A choice written outside this page was ignored: choose here.</div>}
      {note && <div className="text-[11px] text-amber-300">{note}</div>}
    </section>
  )
}
