'use client'

// Live controls only. Room entry and returning from an online visit belong to WorldScopes.
import { useMemo, useState } from 'react'
import { KitButton, KitCard, KitChip, KitToggle } from '@/components/ui-kit'
import { Roll } from '@/components/ui-kit/Roll'
import { COLLAB_PUBLIC_ORIGIN, collabInviteLink, isCollabGuest, useCollabSession, COLLAB_VOICE_STOPPED_LINE } from '@/lib/collab/collab-session'
import { endCollabRoom, kickCollabSeat, rotateCollabInvite, setCollabVoice } from '@/lib/collab/collab-presence'
import { encodeQr, qrSvgPath } from '@/lib/collab/qr'
import { cleanText, normalInvite } from '../online/online-forms'
import type { OnlineUI } from '../online/online-ui'
import { ONLINE_CSS } from '../online/OnlineScope'

function InviteQr({ link, large }: { link: string; large?: boolean }) {
  const drawn = useMemo(() => {
    try {
      const code = encodeQr(link)
      return { path: qrSvgPath(code), box: code.size + 8 }
    } catch { return null }
  }, [link])
  if (!drawn) return null
  return (
    <svg
      viewBox={`0 0 ${drawn.box} ${drawn.box}`}
      className={large ? 'mx-auto w-full max-w-[360px]' : 'h-full w-full'}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Invite QR code"
    >
      <rect width={drawn.box} height={drawn.box} fill="#fff" />
      <path d={drawn.path} fill="#000" />
    </svg>
  )
}

function RoomVoice() {
  const offered = useCollabSession(s => s.voiceOffered)
  const voice = useCollabSession(s => s.voice)
  const line = useCollabSession(s => s.voiceLine)
  if (!offered && !line) return null
  return (
    <div data-collab-voice={voice}>
      {offered && <KitToggle name="Room voice" label={voice === 'joining' ? 'Joining voice…' : voice === 'on' ? 'Voice on · Mic live' : 'Voice off'}
        checked={voice === 'on' || voice === 'joining'} onChange={setCollabVoice} />}
      {line && <div role="status" className="kit-hint">{line}</div>}
    </div>
  )
}

export function CardVisibility() {
  const hidden = useCollabSession(s => s.switches.cards === 'hidden')
  const change = useCollabSession(s => s.setSwitches)
  return (
    <KitToggle data-collab-cards={hidden ? 'hidden' : 'shown'} checked={hidden}
      onChange={hide => change({ cards: hide ? 'hidden' : 'shown' })}
      name="Hide my agents" label="Hide my agents"
      hint={hidden ? 'Your agent cards stay private.' : 'People in the room can see up to four of your agent cards.'} />
  )
}

function RoomSwitches({ host }: { host: boolean }) {
  const sw = useCollabSession(s => s.switches)
  const change = useCollabSession(s => s.setSwitches)
  return (
    <div data-collab-switches="">
      <div className="online-pair">
        <RoomVoice />
        <KitToggle data-collab-ghost={sw.ghost ? 'on' : 'off'} checked={sw.ghost} onChange={ghost => change({ ghost })}
          name="Ghost" label="Ghost" hint={host ? 'Hide from guests.' : 'Only the host can see you.'} />
        <CardVisibility />
      </div>
      <div className="online-actions mt-2" role="group" aria-label="Who can talk to me" data-collab-talk={sw.talk}>
        <span className="kit-label">Who can talk to me</span>
        <KitChip pressed={sw.talk === 'all'} onClick={() => change({ talk: 'all' })}>Everyone</KitChip>
        {!host && <KitChip pressed={sw.talk === 'host'} onClick={() => change({ talk: 'host' })}>Host only</KitChip>}
        <KitChip pressed={sw.talk === 'none'} onClick={() => change({ talk: 'none' })}>Nobody</KitChip>
      </div>
    </div>
  )
}

function RoomSeats() {
  const seats = useCollabSession(s => s.seats)
  const guests = seats.filter(seat => !seat.host)
  if (!guests.length) return null
  return (
    <KitCard title="Guests" className="space-y-2" data-collab-seats="">
      {guests.map(seat => (
        <div key={seat.sid} className="flex items-center gap-2" data-collab-seat={seat.sid} data-collab-seat-ghost={seat.ghost ? 'on' : 'off'}>
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: seat.color }} />
          <span className="min-w-0 flex-1 truncate" title={cleanText(seat.name, 32)}>{cleanText(seat.name, 32)}</span>
          {seat.ghost && <span className="kit-hint">Ghost</span>}
          <KitChip tone="danger" data-collab-kick="" aria-label={'Remove ' + cleanText(seat.name, 32)}
            title="Remove from the room and replace the old invite for everyone else."
            onClick={() => kickCollabSeat(seat.sid)}>Remove</KitChip>
        </div>
      ))}
    </KitCard>
  )
}

/** Render the QR locally. Only the host sees a link explicitly supplied for this room. */
function Invite({ link, code }: { link: string | null; code: string | null }) {
  const [big, expand] = useState(false)
  const [copied, mark] = useState('')
  async function copy(value: string) {
    try { await navigator.clipboard.writeText(value); mark('Copied') }
    catch { mark('Select the text above to copy it.') }
  }
  return (
    <KitCard data-room-invite="">
      <div className="flex items-center gap-3">
        {link && <div className="w-20 shrink-0"><InviteQr link={link} /></div>}
        <div className="min-w-0 flex-1">
          <div className="kit-label">Invite guests</div>
          {code && <strong className="select-text text-xl tracking-widest">{code}</strong>}
          {link && <div className="online-description select-text break-all" data-collab-invite="">{link}</div>}
        </div>
      </div>
      <div className="online-actions mt-2">
        {code && <KitChip onClick={() => void copy(code)}>Copy code</KitChip>}
        {link && <KitChip onClick={() => void copy(link)}>Copy invite</KitChip>}
        {link && <KitChip aria-expanded={big} onClick={() => expand(!big)}>{big ? 'Hide QR' : 'Show QR'}</KitChip>}
        <KitChip data-collab-rotate="" onClick={() => rotateCollabInvite()} title="Replace the invite. Everyone already in the room stays.">New link</KitChip>
        <span role="status" className="kit-hint">{copied}</span>
      </div>
      <Roll open={big}>{() => link && <div className="pt-3"><InviteQr link={link} large /></div>}</Roll>
    </KitCard>
  )
}

export function GoOnlinePanel({ onlineRoom }: { onlineRoom?: OnlineUI['room'] }) {
  const role = useCollabSession(s => s.role)
  // v1 gives host and visitor the same online role. Only the server's seat flag allows host controls.
  const onlineHost = useCollabSession(s => 'onlineIsHost' in s && s.onlineIsHost === true)
  const room = useCollabSession(s => s.room)
  const status = useCollabSession(s => s.status)
  const message = useCollabSession(s => s.message)
  const voiceLine = useCollabSession(s => s.voiceLine)
  const people = useCollabSession(s => s.people)
  const hidden = useCollabSession(s => s.hiddenSeats)
  if (!role) {
    if (!isCollabGuest()) return null
    return (
      <KitCard className="mt-3 space-y-2" data-collab-panel="ended">
        <div>{message || 'The shared world has closed.'}</div>
        {voiceLine === COLLAB_VOICE_STOPPED_LINE && <div className="kit-hint" data-collab-voice-line="">{voiceLine}</div>}
        <KitButton onClick={() => window.location.replace(window.location.pathname || '/')}>Back</KitButton>
      </KitCard>
    )
  }
  const host = role === 'host' || (!!onlineRoom && onlineHost)
  const live = status === 'live'
  const managed = onlineRoom !== undefined
  const link = host && live ? (managed ? onlineRoom?.inviteLink : room && collabInviteLink(room)) : null
  const code = host && live && onlineRoom?.code ? normalInvite(onlineRoom.code, COLLAB_PUBLIC_ORIGIN) : null
  return (
    <div className="online-area mt-3 space-y-2" data-collab-panel={role} data-collab-status={status}>
      {!managed && <style>{ONLINE_CSS}</style>}
      <KitCard>
        <div className="online-row">
          <div>
            <strong className="online-heading">{host ? 'Hosting' : role === 'guest' ? 'Visiting a shared world' : 'In a room'}</strong>
            <div className="kit-hint" role="status">{live
              ? people + (people === 1 ? ' other person' : ' other people') + (hidden ? ' · ' + hidden + ' hidden' : '')
              : status === 'connecting' ? 'Connecting…' : 'Disconnected'}</div>
          </div>
          {!managed && <KitButton onClick={() => endCollabRoom()}>{host ? 'Stop' : 'Leave'}</KitButton>}
        </div>
        {message && <div className="kit-hint">{message}</div>}
        {!managed && role === 'peer' && <div className="kit-hint" data-collab-peer-note="">You stay in your world.</div>}
        <RoomSwitches host={host} />
      </KitCard>
      {host && live && <>
        <Invite key={link || code} link={link && link.length > 6 && normalInvite(link, COLLAB_PUBLIC_ORIGIN) || null}
          code={code?.length === 6 ? code : null} />
        <RoomSeats />
      </>}
    </div>
  )
}
