'use client'

// Settings > Agents > Move summary. When an agent moves to another runtime and its old thread is long (over 20 messages),
// a small model writes a short summary into the brief the new runtime reads. On by default; the engine keeps the switch.

import { useEffect, useState } from 'react'
import { useOasisStore } from '@/store/oasisStore'
import { getAgentEngineClient } from '@/lib/agent-engine-client'

export function MoveSummarySetting() {
  const [on, setOn] = useState<boolean | null>(null)
  const [envOff, setEnvOff] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const apply = (reply: unknown) => {
    const data = (reply as { data?: { on?: boolean; envOff?: boolean } })?.data
    setOn(Boolean(data?.on))
    setEnvOff(Boolean(data?.envOff))
    setNote(null)
  }

  // Read again at every (re)connection: the engine may have been offline when this opened, or restarted with another env.
  const connectedAt = useOasisStore(s => s.agentEngine.connection.connectedAt)
  useEffect(() => {
    if (!connectedAt) return
    let live = true
    getAgentEngineClient().cmd('moveSummary', {}).then(reply => { if (live) apply(reply) }).catch(() => { if (live) setOn(null) })
    return () => { live = false }
  }, [connectedAt])

  const change = (next: boolean) => {
    getAgentEngineClient().cmd('moveSummary', { on: next }).then(apply).catch(e => setNote(e instanceof Error ? e.message : String(e)))
  }

  if (on === null) return null
  return (
    <section data-move-summary>
      <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Moving an agent</div>
      <label className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-sm text-gray-300">Summarize a long thread for the new runtime</span>
        <input type="checkbox" checked={on} disabled={envOff} onChange={event => change(event.target.checked)} aria-label="Move summary" data-move-summary-on />
      </label>
      <div className="text-[10px] text-gray-500 -mt-1 mb-1">
        On (the default): when you move an agent whose thread is over 20 messages, a small model writes a short summary
        of it for the new runtime (it can be wrong, and says so). Off: the brief still carries what it was told, its open
        missions and the hashes it named, just without the summary.{envOff ? ' The engine was started with the summary switched off, so this stays off.' : ''}
      </div>
      {note && <div className="text-[11px] text-amber-300">{note}</div>}
    </section>
  )
}
