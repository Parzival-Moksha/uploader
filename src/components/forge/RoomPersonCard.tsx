'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { KitButton, KitCloseButton, useKitStyle } from '@/components/ui-kit'
import { DIRECT_REFUSALS } from '@/lib/collab/collab-client'
import { useCollabSession } from '@/lib/collab/collab-session'
import { actOnPerson, canWriteFirst, seatLabel, selectPerson, useRoomPeople, type PersonAction, type SelectedRemoteAgent } from '@/lib/collab/room-people'
import { sanitizeChatDisplayName, sanitizeChatDisplayText, useWorldChat } from '@/lib/world-chat'

/** Only a name in the collapsed chat. A private line is read inside its own conversation. */
export function PrivateNotice() {
  const threads = useRoomPeople(s => s.threads)
  const seats = useCollabSession(s => s.seats)
  const unread = seats.filter(seat => !seat.ghost && threads.get(seat.sid)?.unread)
  const first = unread[0]
  if (!first) return null
  const t = threads.get(first.sid)!
  const label = t.request ? 'Message request' : t.lines.length ? 'Private message' : 'Messages allowed'
  return (
    <KitButton className="pointer-events-auto max-w-full" data-ui-panel data-private-notice=""
      onClick={() => selectPerson(first.sid)}>
      <span className="block truncate">{label} · <bdi>{sanitizeChatDisplayName(first.name) || 'Player'}</bdi>{unread.length > 1 && ' +' + (unread.length - 1)}</span>
    </KitButton>
  )
}

/** Read-only card shown when clicking another player's agent: name and whose it is, nothing to press. */
export function RoomAgentCard({ agent, style }: { agent: SelectedRemoteAgent; style?: CSSProperties }) {
  const kit = useKitStyle()
  const close = () => useWorldChat.getState().setOpen(false)
  const name = sanitizeChatDisplayName(agent.name) || 'Agent'
  const ownerName = agent.ownerName ? sanitizeChatDisplayName(agent.ownerName) : ''
  const subtitle = ownerName ? `Agent of ${ownerName}` : 'Agent'
  return (
    <section data-ui-panel data-world-chat-form="" data-room-agent="" data-kit-style={kit}
      aria-label={ownerName ? `${name} · Agent of ${ownerName}` : name} style={style}
      className="fixed bottom-4 right-4 z-[calc(var(--z-hud)_+_40)] flex w-[min(320px,calc(100vw-2rem))] flex-col gap-2 p-4 shadow-2xl">
      <header className="flex shrink-0 items-center gap-3">
        <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full border text-xl font-bold"
          style={{ borderColor: agent.color, background: agent.color + '25' }}>{Array.from(name)[0]}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-bold leading-tight" title={name}><bdi>{name}</bdi></h3>
          <div className="truncate text-[11px] font-semibold uppercase tracking-widest opacity-80" title={subtitle}><bdi>{subtitle}</bdi></div>
        </div>
        <KitCloseButton title="Close agent card" onClick={close} />
      </header>
    </section>
  )
}

/** Replaces the public composer. Its own input, draft, submit handler and lifetime never cross into chat. */
export function RoomPersonCard({ sid, style }: { sid: string; style?: CSSProperties }) {
  const seat = useCollabSession(s => s.seats.find(p => p.sid === sid && !p.ghost && p.role))
  const owner = useCollabSession(s => s.role === 'online' && s.onlineIsHost)
  const ghost = useCollabSession(s => s.switches.ghost)
  const talk = useCollabSession(s => s.switches.talk)
  const canSpeak = useCollabSession(s => s.canSpeak)
  const mode = useRoomPeople(s => s.mode)
  const thread = useRoomPeople(s => s.threads.get(sid))
  const [composing, compose] = useState(false)
  const [removing, confirmRemove] = useState(false)
  const [failed, setFailed] = useState(false)
  const [draft, setDraft] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const history = useRef<HTMLDivElement>(null)
  const kit = useKitStyle()
  const close = () => useWorldChat.getState().setOpen(false)
  const direct = !!mode && !!seat?.dm
  const canSend = direct && canSpeak && !ghost && !thread?.muted
  const write = canSend && !!seat && canWriteFirst(mode, owner, seat, thread)
  const typing = write && composing && !removing
  useEffect(() => { if (typing) field.current?.focus() }, [typing])
  useEffect(() => {
    if (thread?.muted || !direct) { setDraft(''); compose(false) }
  }, [thread?.muted, direct])
  useEffect(() => {
    const log = history.current
    if (log) log.scrollTop = log.scrollHeight
  }, [thread?.lines, typing])
  if (!seat) return null

  const name = sanitizeChatDisplayName(seat.name) || 'Player'
  const remove = owner && !seat.host
  function act(action: PersonAction) {
    const ok = actOnPerson(sid, action, draft)
    setFailed(!ok)
    if (!ok) return
    if (action === 'send' || action === 'mute') setDraft('')
    if (action === 'mute') compose(false)
    if (action === 'remove') close()
  }
  const note = thread?.muted ? 'Muted. Unmuting shows their chat and lets them send you private messages.'
    : failed ? 'Could not send. Check the connection and try again.'
    : thread?.reason ? DIRECT_REFUSALS[thread.reason]
    : !direct ? 'Private messages are unavailable here.'
    : !canSpeak ? DIRECT_REFUSALS.world
    : ghost ? DIRECT_REFUSALS.hidden
    : talk === 'none' || (talk === 'host' && !seat.host) ? 'Your Chat and voice setting blocks replies from this person.'
    : !write && thread?.asked ? 'Request sent. They can choose to reply.'
    : null
  return (
    <section data-ui-panel data-world-chat-form="" data-room-person="" data-kit-style={kit}
      aria-label={'Player · ' + name} style={style}
      className="fixed bottom-4 right-4 z-[calc(var(--z-hud)_+_40)] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto p-4 shadow-2xl">
      <header className="flex shrink-0 items-center gap-3">
        <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full border text-xl font-bold"
          style={{ borderColor: seat.color, background: seat.color + '25' }}>{Array.from(name)[0]}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-bold leading-tight" title={name}><bdi>{name}</bdi></h3>
          <div className="text-[11px] font-semibold uppercase tracking-widest opacity-80">{seatLabel(seat)}</div>
        </div>
        <KitCloseButton title="Close player card" onClick={close} />
      </header>
      {removing && remove ? (
        <>
          <p className="text-sm">Remove <bdi>{name}</bdi> from this world?</p>
          <div className="flex gap-2">
            <KitButton variant="danger" onClick={() => act('remove')}>Remove now</KitButton>
            <KitButton onClick={() => confirmRemove(false)}>Cancel</KitButton>
          </div>
        </>
      ) : (
        <>
          {direct && !thread?.muted && (typing || !!thread?.lines.length) && (
            <div className="flex min-h-[22px] flex-col">
              <div className="mb-1 shrink-0 text-[11px] font-bold uppercase tracking-widest opacity-80">Private · Just you two</div>
              {!!thread?.lines.length && (
                <div ref={history} role="log" aria-label="Private messages" className="min-h-0 max-h-[min(24dvh,176px)] space-y-1 overflow-y-auto overscroll-contain text-sm">
                  {thread.lines.map((line, i) => (
                    <div key={i} className={'rounded px-2 py-1 [overflow-wrap:anywhere] ' + (line.mine ? 'bg-amber-500/15 text-right' : 'bg-sky-400/10')}>
                      <bdi className="font-bold">{line.mine ? 'You' : name}</bdi> · <bdi>{line.text}</bdi>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {note && <p role="status" className="text-xs leading-snug">{note}</p>}
          {direct && thread?.request && !thread.muted && <p className="text-sm"><bdi>{name}</bdi> would like to write to you.</p>}
          {typing && (
            <form className="flex shrink-0 items-center gap-2" onSubmit={e => { e.preventDefault(); act('send') }}>
              <input aria-label={'Private message to ' + name} placeholder="Private message" enterKeyHint="send"
                ref={field} autoComplete="off" maxLength={280} value={draft} onChange={e => setDraft(e.target.value)}
                onPaste={e => { if (e.clipboardData.files.length) e.preventDefault() }} />
              <KitButton type="submit" variant="primary" disabled={!sanitizeChatDisplayText(draft)}>Send</KitButton>
            </form>
          )}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {direct && thread?.request && !thread.muted && <KitButton variant="primary" onClick={() => act('allow')}>Allow</KitButton>}
            {write && !typing && !thread?.request && <KitButton className="flex-1" variant="primary" onClick={() => compose(true)}>Message</KitButton>}
            {canSend && !write && !thread?.asked && !thread?.request && (
              <KitButton variant="primary" className="flex-1" onClick={() => act('ask')}>Ask to message</KitButton>
            )}
            {mode && <KitButton onClick={() => act(thread?.muted ? 'allow' : 'mute')}>{thread?.muted ? 'Unmute and allow' : 'Mute'}</KitButton>}
            {remove && <KitButton variant="danger" onClick={() => confirmRemove(true)}>Remove</KitButton>}
          </div>
        </>
      )}
    </section>
  )
}
