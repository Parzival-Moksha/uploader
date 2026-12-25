'use client'

// Settings > Agents > Advanced / Security > Strict permissions (the owner, 1 Dec: "The Oasis should be maximally
// permissive"; Anorak: keep the work as one setting, off by default, that nothing prompts anyone to turn on).

import { useEffect, useState } from 'react'
import { KitToggle, useKitStyle } from '@/components/ui-kit'
import { getAgentEngineClient } from '@/lib/agent-engine-client'

export function StrictPermissionsSetting({ embedded = false }: { embedded?: boolean }) {
  const kit = useKitStyle()
  const [on, setOn] = useState<boolean | null>(null)
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    getAgentEngineClient().cmd('strictPermissions', {})
      .then(reply => setOn(Boolean((reply as { data?: { on?: boolean } })?.data?.on)))
      .catch(() => setOn(null))
  }, [])

  const change = (next: boolean) => {
    getAgentEngineClient().cmd('strictPermissions', { on: next })
      .then(reply => {
        const data = (reply as { data?: { on?: boolean; pending?: boolean; via?: string } })?.data
        setOn(Boolean(data?.on))
        setNote(data?.pending ? (data.via === 'telegram' ? 'Waiting for your YES on Telegram.' : 'Answer the window the Oasis opened.') : null)
      })
      .catch(e => setNote(e instanceof Error ? e.message : String(e)))
  }

  if (on === null) return null
  const warnClass = kit === 'parchment' ? 'text-[#8b2500] font-semibold' : 'text-amber-300'

  const content = (
    <div data-strict-permissions className="space-y-1">
      {!embedded && <div className="kit-label">Strict permissions</div>}
      <KitToggle
        checked={on}
        onChange={change}
        label="Strict permissions (cards only you can answer)"
        hint='Off (default): the Oasis trusts your agents, and a card is one click. On: "Always allow" and switching an agent to accept edits or bypass wait for your YES on Telegram (or a local window), and other programs cannot answer cards.'
        data-strict-on={on ? 'on' : 'off'}
      />
      {note && <div className={`text-[11px] ${warnClass}`}>{note}</div>}
    </div>
  )

  if (embedded) return content
  return <section>{content}</section>
}
