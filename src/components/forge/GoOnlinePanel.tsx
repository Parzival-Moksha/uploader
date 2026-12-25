'use client'

// Live controls only. Room entry and returning from an online visit belong to WorldScopes.
import { seatLabel, selectPerson, useRoomPeople } from '@/lib/collab/room-people'
import { useWorldChat } from '@/lib/world-chat'
import { useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { KitButton, KitCard, KitChip, KitSlider, KitToggle } from '@/components/ui-kit'
import { useLayer } from '@/lib/ui-kit/layers'
import { COLLAB_PUBLIC_ORIGIN, collabInviteLink, isCollabGuest, useCollabSession, COLLAB_VOICE_STOPPED_LINE } from '@/lib/collab/collab-session'
import { endCollabRoom, kickCollabSeat, rotateCollabInvite } from '@/lib/collab/collab-presence'
import { roomVolume, changeRoomVolume, subscribeRoomVolume } from '@/lib/collab/room-voice-volume'
import { encodeQr, qrSvgPath } from '@/lib/collab/qr'
import { cleanText, normalInvite } from '../online/online-forms'
import type { OnlineUI } from '../online/online-ui'
import { OWN_OASIS_LINE } from '@/lib/collab/visit-lines'
import { ONLINE_CSS } from '../online/OnlineScope'

function InviteQr({ link, large }: { link: string; large?: string }) {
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
      className={large ?? 'h-full w-full'}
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
      {offered && voice === 'on' && <span className="kit-hint">Listening</span>}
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
      hint={hidden ? 'Your agents stay private.' : 'Others can see your agents here.'} />
  )
}

function VoiceVolume() {
  const offered = useCollabSession(s => s.voiceOffered)
  const volume = useSyncExternalStore(subscribeRoomVolume, roomVolume, () => 100)
  if (!offered) return null
  if (typeof navigator !== 'undefined' && /iPhone|iPod/.test(navigator.userAgent)) {
    return <p className="kit-hint">Use the volume buttons on your iPhone. You can still mute individual people.</p>
  }
  return (
    <div className="online-voice-volume" data-voice-volume="">
      <KitSlider label="Voice volume" value={volume} min={0} max={100} format={n => n + '%'} width={160} onChange={changeRoomVolume} />
      <p className="kit-hint">Mute someone in People to stop hearing them. They can still hear you.</p>
    </div>
  )
}

function RoomSwitches({ host }: { host: boolean }) {
  const visitor = useCollabSession(s => s.visitor)
  const sw = useCollabSession(s => s.switches)
  const change = useCollabSession(s => s.setSwitches)
  return (
    <section className="online-section" data-collab-switches="">
      <h3 className="kit-label">Your presence</h3>
      <VoiceVolume />
      {!visitor && <div className="online-pair">
        <RoomVoice />
        <KitToggle data-collab-ghost={sw.ghost ? 'on' : 'off'} checked={sw.ghost} onChange={ghost => change({ ghost })}
          name="Ghost" label="Ghost" hint={host ? 'Hide from guests.' : 'Only the host can see you.'} />
        <CardVisibility />
      </div>}
      <div className="online-actions online-talk" role="group" aria-label="Chat and voice" data-collab-talk={sw.talk}>
        <span className="online-description">Chat and voice</span>
        <KitChip pressed={sw.talk === 'all'} onClick={() => change({ talk: 'all' })}>Everyone</KitChip>
        {/* A guest can become host with this choice still saved. Show it until they choose again. */}
        {(!host || sw.talk === 'host') && <KitChip pressed={sw.talk === 'host'} disabled={host}
          onClick={() => change({ talk: 'host' })}>Host only</KitChip>}
        <KitChip pressed={sw.talk === 'none'} onClick={() => change({ talk: 'none' })}>Nobody</KitChip>
      </div>
    </section>
  )
}

function RoomSeats() {
  const threads = useRoomPeople(s => s.threads)
  const seats = useCollabSession(s => s.seats)
  const guests = seats.filter(seat => !seat.host)
  if (!guests.length) return null
  return (
    <section className="online-section space-y-2" data-collab-seats="">
      <h3 className="kit-label">Guests</h3>
      {guests.map(seat => {
        const name = cleanText(seat.name, 32)
        const muted = threads.get(seat.sid)?.muted === true
        return (
          <div key={seat.sid} className="flex items-center gap-2" data-collab-seat={seat.sid} data-collab-seat-ghost={seat.ghost ? 'on' : 'off'}>
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: seat.color }} />
            {seat.role && !seat.ghost ? (
              <button type="button" className="min-w-0 flex-1 truncate text-left underline decoration-current/35 underline-offset-2 hover:decoration-current"
                title={name} onClick={() => selectPerson(seat.sid)}>{name}</button>
            ) : (
              <span className="min-w-0 flex-1 truncate" title={name}>{name}</span>
            )}
            {seat.role && <span className="kit-hint">{seatLabel(seat)}</span>}
            {muted && <span className="kit-hint">Muted</span>}
            {seat.ghost && <span className="kit-hint">Ghost</span>}
            <KitChip tone="danger" data-collab-kick="" aria-label={'Remove ' + name}
              title="Remove from the room and replace the old invite for everyone else."
              onClick={() => kickCollabSeat(seat.sid)}>Remove</KitChip>
          </div>
        )
      })}
    </section>
  )
}

function RoomPeopleList() {
  const mySid = useWorldChat(s => s.localSessionId)
  const threads = useRoomPeople(s => s.threads)
  const seats = useCollabSession(s => s.seats)
  const others = seats.filter(seat => !seat.ghost && seat.sid !== mySid)
  if (!others.length) return null
  return (
    <section className="online-section space-y-2" data-collab-people="">
      <h3 className="kit-label">People</h3>
      {others.map(seat => {
        const name = cleanText(seat.name, 32)
        const muted = threads.get(seat.sid)?.muted === true
        return (
          <div key={seat.sid} className="flex items-center gap-2" data-collab-person={seat.sid}>
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: seat.color }} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold" title={name}>{name}</div>
              {(seat.role || muted) && (
                <div className="kit-hint">{[seat.role ? seatLabel(seat) : '', muted ? 'Muted' : ''].filter(Boolean).join(' · ')}</div>
              )}
            </div>
            {seat.role && (
              <KitChip data-collab-person-open={seat.sid} aria-label={'Open ' + name}
                onClick={() => selectPerson(seat.sid)}>Open</KitChip>
            )}
          </div>
        )
      })}
    </section>
  )
}

/**
 * Render the QR locally. Only the host sees a link explicitly supplied for this room.
 * browser: the one link that opens the world in a browser and, pasted under Join, in an installed Oasis. Without it
 * (the server has browser visits off) the link and the code are for installed ones only.
 * typed: the code for whoever has no camera, under the enlarged QR beside the bare address, never inside it.
 */
function Invite({ link, code, browser, worldName, typed }: { link: string | null; code: string | null; browser: boolean; worldName: string; typed?: string | null }) {
  const [big, expand] = useState(false)
  const projector = useRef<HTMLDialogElement>(null)
  // The native top layer covers the HUD and escapes the menu's scrolling frame.
  // Register above World so its capture-phase Escape closes just the code.
  useLayer('world-invite-qr', 'dialog', big, () => projector.current?.close())
  const [copied, mark] = useState('')
  const [manual, reveal] = useState(false)
  const speak = useCollabSession(s => s.onlineWorld?.speak)
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      mark(value === code ? 'Code copied' : 'Link copied')
    } catch {
      if (value === link) reveal(true)
      mark(value === code ? 'Select the code to copy it.' : 'Select the link to copy it.')
    }
  }
  // A new link is a new room id: a link by world or by code stays the same, so there the button would promise too much.
  const canReplace = !browser || !!link?.includes('#invite=')
  return (
    <section className="online-section" data-room-invite={browser ? 'browser' : 'installed'}>
      <div className="online-invite">
        <div className="min-w-0">
          <h3 className="kit-label">{code ? 'Invite code' : 'Invite guests'}</h3>
          {code && <strong className="online-code select-all" dir="ltr">{code}</strong>}
          <div className="online-actions">
            {code && <KitButton variant="primary" onClick={() => void copy(code)}>Copy code</KitButton>}
            {link && <KitButton variant={code ? 'plain' : 'primary'} onClick={() => void copy(link)}>{browser ? 'Copy link' : 'Copy invite'}</KitButton>}
            {!browser && <span className="kit-hint">For friends with their own Oasis.</span>}
          </div>
          {browser && <div className="kit-hint">{!speak || speak === 'everyone' ? 'In a browser they walk, look and write.' : 'In a browser they walk and look.'} Pasted into their own Oasis under Join, they come with their own body and can build too, if you allow it. Anybody who gets this link can use it: a password and your choice of who may write count for them too.
            {canReplace && ' The link works while somebody is here.'}</div>}
          <div className="online-actions">
            {link && <KitChip className="online-link" aria-expanded={manual} onClick={() => reveal(!manual)}>{manual ? 'Hide link' : 'Show link'}</KitChip>}
            {canReplace && <KitChip className="online-link" data-collab-rotate="" onClick={() => rotateCollabInvite()} title="Replace the invite. Everyone already in the room stays.">New link</KitChip>}
            <span role="status" className="kit-hint">{copied}</span>
          </div>
        </div>
        {link && <button type="button" className="online-qr" aria-haspopup="dialog" aria-expanded={big} aria-label="Enlarge QR code"
          onClick={() => { projector.current?.showModal(); expand(true) }}>
          <InviteQr link={link} />
          <span className="kit-label">Enlarge</span>
        </button>}
      </div>
      {link && <div hidden={!manual} className="online-description select-all break-all" data-collab-invite="">{link}</div>}
      {link && <dialog ref={projector} aria-label="World invitation" onClose={() => expand(false)}
        onKeyDown={event => event.stopPropagation()}
        className="pointer-events-auto fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-white p-0 text-black backdrop:bg-white">
        <button type="button" aria-label="Close enlarged QR code" onClick={() => projector.current?.close()}
          className="flex h-full w-full cursor-zoom-out touch-manipulation flex-col items-center justify-center gap-[1dvh] bg-white font-sans text-black">
          {big && <InviteQr link={link} large={typed ? 'size-[min(90vw,62dvh)] shrink-0' : 'size-[min(90vw,90dvh)] shrink-0'} />}
          {typed && <span className="text-center leading-tight" data-qr-typed="">
            <span className="block text-[clamp(18px,5vmin,48px)]">Or open <strong>{new URL(COLLAB_PUBLIC_ORIGIN).host}</strong> and type</span>
            <strong className="block font-mono text-[clamp(40px,13vmin,150px)] tracking-[.12em]" dir="ltr">{typed.slice(0, 3)} {typed.slice(3)}</strong>
          </span>}
          <span dir="auto" className="max-w-[94vw] truncate text-[clamp(12px,2.4vmin,22px)] leading-tight">{cleanText(worldName, 64)}</span>
        </button>
      </dialog>}
    </section>
  )
}

export function GoOnlinePanel({ onlineRoom, settingsOpen = false, worldName }: { onlineRoom?: OnlineUI['room']; settingsOpen?: boolean; worldName?: string }) {
  const role = useCollabSession(s => s.role)
  // v1 gives host and visitor the same online role. Only the server's seat flag allows host controls.
  const onlineHost = useCollabSession(s => 'onlineIsHost' in s && s.onlineIsHost === true)
  const room = useCollabSession(s => s.room)
  const status = useCollabSession(s => s.status)
  const message = useCollabSession(s => s.message)
  const voiceLine = useCollabSession(s => s.voiceLine)
  const people = useCollabSession(s => s.people)
  const hidden = useCollabSession(s => s.hiddenSeats)
  const onlineName = useCollabSession(s => s.onlineWorld?.name)
  const visiting = useCollabSession(s => s.visitor) ? onlineName ?? null : null
  const inviteName = onlineRoom?.name || onlineName || worldName || 'Current world'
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
  const visitorLink = host && live && onlineRoom?.visitorLink && normalInvite(onlineRoom.visitorLink, COLLAB_PUBLIC_ORIGIN) || null
  const code = host && live && onlineRoom?.code ? normalInvite(onlineRoom.code, COLLAB_PUBLIC_ORIGIN) : null
  return (
    <div className="online-area online-room" data-collab-panel={role} data-collab-status={status}>
      {!managed && <style>{ONLINE_CSS}</style>}
      <div className="online-row">
        <div className="online-actions">
          <strong className="online-heading">{host ? 'Hosting' : visiting !== null ? 'Visiting ' + cleanText(visiting, 64) : role === 'guest' ? 'Visiting a shared world' : 'In a room'}</strong>
          <div className="kit-hint" role="status">{live
            ? (people || hidden ? people + (people === 1 ? ' other person' : ' other people') : 'Just you') + (hidden ? ' · ' + hidden + ' hidden' : '')
            : status === 'connecting' ? 'Connecting…' : 'Disconnected'}</div>
        </div>
        {!managed && <KitButton onClick={() => endCollabRoom()}>{host ? 'Stop' : 'Leave'}</KitButton>}
      </div>
      {message && <div className="kit-hint">{message}</div>}
      {live && !host && (managed || visiting !== null) && <div className="kit-hint" data-link-note="">Strangers may come in here by link. The owner of this world decides about a password and about who may write.</div>}
      {!managed && role === 'peer' && <div className="kit-hint" data-collab-peer-note="">You stay in your world.</div>}
      {/* Keep connection and microphone state visible while the owner adjusts the world. */}
      {settingsOpen ? <RoomVoice /> : <>
        {/* One link for everybody where browser visits are on. The code is in Settings then. */}
        {visitorLink ? <Invite browser worldName={inviteName} key={visitorLink} link={visitorLink} code={null} typed={code?.length === 6 ? code : null} />
          : host && live && <Invite browser={false} worldName={inviteName} key={JSON.stringify([link, code])} link={link && link.length > 6 && normalInvite(link, COLLAB_PUBLIC_ORIGIN) || null}
            code={code?.length === 6 ? code : null} />}
        {visiting !== null && live && <div className="kit-hint" data-own-oasis="">{OWN_OASIS_LINE}</div>}
        <RoomSwitches host={host} />
        {host && live && <RoomSeats />}
        {!host && live && <RoomPeopleList />}
      </>}
    </div>
  )
}
