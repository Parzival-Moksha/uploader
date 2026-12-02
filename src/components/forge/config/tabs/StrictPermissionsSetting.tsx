'use client'

// Settings > Agents > Strict permissions (the owner, 1 Dec: "The Oasis should be maximally permissive"; Anorak: keep
// the work as one setting, off by default, that nothing prompts anyone to turn on). Off: one click on a card, as
// always. On: 'Always allow', always-allowed command lists and switching an agent up to accept edits or bypass take
// your yes on Telegram (or a window the Oasis opens), and another program can't answer a card. The engine keeps it.

import { useEffect, useState } from 'react'
import { getAgentEngineClient } from '@/lib/agent-engine-client'

export function StrictPermissionsSetting() {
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
  return (
    <section data-strict-permissions>
      <div className="text-[10px] text-gray-500 uppercase tracking-wider mb-1.5 font-mono">Strict permissions</div>
      <label className="flex items-center justify-between gap-3 py-1.5">
        <span className="text-sm text-gray-300">Cards only you can answer</span>
        <input type="checkbox" checked={on} onChange={event => change(event.target.checked)} aria-label="Strict permissions" data-strict-on />
      </label>
      <div className="text-[10px] text-gray-500 -mt-1 mb-1">
        Off (the default): the Oasis trusts your agents, and a card is one click. On: &quot;Always allow&quot;, always-allowed
        commands and switching an agent to accept edits or bypass wait for your yes on Telegram (or a window the Oasis
        opens), and another program on your computer can&apos;t answer a card for you. Switching it off again asks for
        that yes too.
      </div>
      {note && <div className="text-[11px] text-amber-300">{note}</div>}
    </section>
  )
}
