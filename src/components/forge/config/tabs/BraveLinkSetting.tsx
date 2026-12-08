'use client'

// Settings > Agents > "Claude may reach my Brave (the wallets' browser)" (Anorak, 4 Dec 2026; engine brave-link.js).
// ON by default: everything as before. OFF (only from this page): Brave's link to Claude is removed, so no Claude
// session on this PC can reach Brave; Chrome and all publishing stay as they are. On again puts back exactly what was
// there. If an update of Claude Code restores the link while it is off, this row says so and offers to switch it off
// again; nothing does that by itself.

import { useEffect, useState } from 'react'
import { getAgentEngineClient } from '@/lib/agent-engine-client'

type BraveState = { on: boolean; restored?: boolean }

export function BraveLinkSetting() {
  const [state, setState] = useState<BraveState | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    getAgentEngineClient().cmd('braveLink', {})
      .then(reply => setState(((reply as { data?: BraveState })?.data) ?? null))
      .catch(() => setState(null))
  }, [])

  const send = (args: { on?: boolean; again?: boolean }) => {
    setNote(null)
    getAgentEngineClient().cmd('braveLink', args)
      .then(reply => setState(((reply as { data?: BraveState })?.data) ?? null))
      .catch(e => setNote(e instanceof Error ? e.message : String(e)))
  }

  if (state === null) return null
  return (
    <section data-brave-link>
      <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Your Brave</div>
      <label className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-sm text-gray-300">Claude may reach my Brave (the wallets&apos; browser)</span>
        <input type="checkbox" checked={state.on} onChange={event => send({ on: event.target.checked })} aria-label="Claude may reach my Brave" data-brave-link-on />
      </label>
      <div className="text-[10px] text-gray-500 -mt-1 mb-1">
        This affects every Claude session on this computer, your own desktop sessions included, and only Brave:
        Chrome and all publishing stay as they are. Off: Claude can&apos;t reach Brave at all. On again puts back exactly
        what was there.
      </div>
      {!state.on && state.restored && (
        <div className="text-[11px] text-amber-300 flex items-center gap-2">
          Claude Code restored the link to Brave on an update.
          <button type="button" className="underline" onClick={() => send({ again: true })} data-brave-link-again>Off again?</button>
        </div>
      )}
      {note && <div className="text-[11px] text-amber-300">{note}</div>}
    </section>
  )
}
