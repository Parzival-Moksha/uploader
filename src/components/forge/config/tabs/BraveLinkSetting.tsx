'use client'

// Settings > Agents > Advanced / Security > "Claude may reach my Brave (the wallets' browser)" (Anorak, 4 Dec 2026;
// engine brave-link.js). ON by default. OFF (only from this page): Brave's link to Claude is removed, so no Claude
// session on this PC can reach Brave; Chrome and all publishing stay as they are.

import { useEffect, useState } from 'react'
import { KitChip, KitToggle, useKitStyle } from '@/components/ui-kit'
import { getAgentEngineClient } from '@/lib/agent-engine-client'

type BraveState = { on: boolean; restored?: boolean }

export function BraveLinkSetting({
  embedded = false,
  onRestoredChange,
}: {
  embedded?: boolean
  onRestoredChange?: (restored: boolean) => void
}) {
  const kit = useKitStyle()
  const [state, setState] = useState<BraveState | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    getAgentEngineClient().cmd('braveLink', {})
      .then(reply => {
        const next = ((reply as { data?: BraveState })?.data) ?? null
        setState(next)
        onRestoredChange?.(Boolean(next && !next.on && next.restored))
      })
      .catch(() => setState(null))
  }, [onRestoredChange])

  const send = (args: { on?: boolean; again?: boolean }) => {
    setNote(null)
    getAgentEngineClient().cmd('braveLink', args)
      .then(reply => {
        const next = ((reply as { data?: BraveState })?.data) ?? null
        setState(next)
        onRestoredChange?.(Boolean(next && !next.on && next.restored))
      })
      .catch(e => setNote(e instanceof Error ? e.message : String(e)))
  }

  if (state === null) return null
  const warnClass = kit === 'parchment' ? 'text-[#8b2500] font-semibold' : 'text-amber-300'

  const content = (
    <div data-brave-link className="space-y-1.5">
      {!embedded && <div className="kit-label">Your Brave</div>}
      <KitToggle
        checked={state.on}
        onChange={checked => send({ on: checked })}
        label="Claude may reach my Brave (the wallets' browser)"
        hint="Affects every Claude session on this PC (including desktop) and only Brave — Chrome and publishing stay untouched. Off removes Brave's link to Claude; On restores it."
        data-brave-link-on={state.on ? 'on' : 'off'}
      />
      {!state.on && state.restored && (
        <div className={`flex flex-wrap items-center gap-2 text-[11px] ${warnClass}`} data-brave-link-restored>
          <span>Claude Code restored the link to Brave on an update.</span>
          <KitChip onClick={() => send({ again: true })} data-brave-link-again>Off again</KitChip>
        </div>
      )}
      {note && <div className={`text-[11px] ${warnClass}`}>{note}</div>}
    </div>
  )

  if (embedded) return content
  return <section>{content}</section>
}
