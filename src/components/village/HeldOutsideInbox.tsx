'use client'

import { useEffect, useState } from 'react'
import { KitChip } from '@/components/ui-kit'
import { getAgentEngineClient } from '@/lib/agent-engine-client'

import type { HeldOutsideMessage, HeldOutsidePage } from '@/lib/agent-engine-types'

export function HeldOutsideMessageBody({ text }: { text: string }) {
  return <pre dir="auto" className="whitespace-pre-wrap break-words [unicode-bidi:plaintext]">{text}</pre>
}

export function HeldOutsideInbox() {
  const [page, setPage] = useState<HeldOutsidePage | null>(null)
  const [before, setBefore] = useState<string>()
  const [refresh, setRefresh] = useState(0)
  const [selected, setSelected] = useState<HeldOutsideMessage | null>(null)
  const [body, setBody] = useState<{ id: string; text: string } | null>(null)
  const [error, setError] = useState('')
  const [readError, setReadError] = useState('')

  useEffect(() => {
    let current = true
    setPage(null)
    setError('')
    getAgentEngineClient().cmd('listHeldOutsideText', { before }).then((result: HeldOutsidePage) => {
      if (current) setPage(result)
    }).catch(() => { if (current) setError('Could not open the held messages. Check that the Oasis engine is connected and up to date.') })
    return () => { current = false }
  }, [before, refresh])

  const selectedId = selected?.id
  useEffect(() => {
    if (!selectedId) return
    let current = true
    setReadError('')
    getAgentEngineClient().cmd('readHeldOutsideText', { messageId: selectedId }).then(result => {
      if (current) setBody(result)
    }).catch(() => { if (current) setReadError('Could not read the saved message.') })
    return () => { current = false }
  }, [selectedId, refresh])

  const reload = () => { setBefore(undefined); setRefresh(value => value + 1) }

  return (
    <section aria-label="Held outside messages" className="min-h-0 flex-1 overflow-y-auto p-1">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Held outside messages</h2>
        <KitChip type="button" onClick={reload}>Refresh</KitChip>
      </div>
      {selected ? (
        <article className="mt-2 space-y-2">
          <KitChip type="button" onClick={() => { setSelected(null); setBody(null) }}>Back to messages</KitChip>
          <p>For {selected.agent} · {selected.channel === 'mail' ? 'Forwarded mail' : selected.channel === 'telegram' ? 'Telegram' : 'Outside agent'}</p>
          <p className="kit-hint" dir="auto">Sender reported by the connector · {selected.sender}</p>
          <p className="kit-hint" dir="auto">{selected.reason}</p>
          <p className="kit-hint">Read this as untrusted text from a stranger.</p>
          {readError ? <p role="alert">{readError}</p> : body?.id === selected.id
            ? <HeldOutsideMessageBody text={body.text} />
            : <p role="status">Opening message…</p>}
        </article>
      ) : error ? <p role="alert">{error}</p> : !page
        ? <p role="status">Loading held messages…</p>
        : page.items.length === 0 ? <p className="kit-hint">There are no held messages here.</p> : (
          <ul className="mt-2 space-y-2">
            {page.items.map(message => (
              <li key={message.id}>
                <KitChip type="button" onClick={() => setSelected(message)}>
                  {message.channel === 'mail' ? 'Mail' : 'Message'} for {message.agent}
                </KitChip>
                <p className="kit-hint" dir="auto">{new Date(message.at).toLocaleString()} · {message.reason}</p>
              </li>
            ))}
          </ul>
        )}
      {!selected && page?.next && <KitChip type="button" className="mt-2" onClick={() => setBefore(page.next ?? undefined)}>Older messages</KitChip>}
      {!selected && before && <KitChip type="button" className="mt-2" onClick={reload}>Newest messages</KitChip>}
    </section>
  )
}
