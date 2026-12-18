'use client'

/**
 * Go Online: the World Menu's switch that shares this local world to a Collab Room. The owner pastes the room secret
 * (held in memory only, never saved), presses Go Online, and gets an invite link plus a QR drawn here on the page
 * (never an outside QR service: the room id is the key to the room). Guests walk, wave and chat; nothing they do
 * changes this world. A guest sees the room's state and a Leave button.
 * Join room (Peer-Join, 18 Dec): paste an invite link or a room id and this Oasis joins that room as a peer. It stays
 * in its own world; the room sees this player and up to 4 of its agents' bodies, and nothing of the room reaches this
 * village's agents (Hacker: the box says so).
 */

import { useMemo, useState } from 'react'
import { collabInviteLink, collabVisitId, isCollabGuest, parseCollabJoinInput, useCollabSession } from '@/lib/collab/collab-session'
import { endCollabRoom } from '@/lib/collab/collab-presence'
import { encodeQr, qrSvgPath } from '@/lib/collab/qr'
import { useCollabStats } from '@/lib/collab/collab-stats'
import { isVillageProfileClient } from '@/lib/oasis-profile'
import { useOasisStore } from '@/store/oasisStore'
import { isGoogleFormWorldObjects } from '@/lib/spatial-web'

const BUTTON = 'rounded-md border px-3 py-2 text-[10px] font-black uppercase tracking-[0.14em] transition disabled:cursor-not-allowed disabled:opacity-40'

/**
 * Off by default (Hacker's spec f, 18 Dec): the host turns it on here. While on, the room gets today's Company Mindcraft
 * as names and numbers only (collab-stats.ts), at most once every 10 s, and the guests see it as plain text.
 */
function ShareStatsSwitch() {
  const share = useCollabStats(s => s.share)
  const setShare = useCollabStats(s => s.setShare)
  return (
    <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-md border border-white/10 bg-black/20 p-2" data-collab-share-stats={share ? 'on' : 'off'}>
      <input
        type="checkbox"
        checked={share}
        onChange={event => setShare(event.target.checked)}
        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-emerald-400"
      />
      <span className="min-w-0">
        <span className="block text-[10px] font-black uppercase tracking-[0.12em] text-white/80">Share today&apos;s Mindcraft with the room</span>
        <span className="block text-[9px] leading-3 text-white/45">Everyone in the room sees your teammates&apos; names and times, and each agent with its owner. Off when you reload.</span>
      </span>
    </label>
  )
}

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
      className={large ? 'h-[min(80vw,80vh)] w-[min(80vw,80vh)]' : 'h-full w-full'}
      shapeRendering="crispEdges"
      role="img"
      aria-label="Invite QR code"
    >
      <rect width={drawn.box} height={drawn.box} fill="#fff" />
      <path d={drawn.path} fill="#000" />
    </svg>
  )
}

const PEER_NOTE = 'Agents in this village can’t see the room. You stay in your own world; the room sees you and up to 4 of your agents.'

/** Join someone's room from this Oasis, staying in this world. */
function JoinRoomBox() {
  const [text, setText] = useState('')
  const [bad, setBad] = useState(false)
  // The people layer dials no room from a form world (or with no world): Join is not offered there.
  const formWorld = useOasisStore(s => isGoogleFormWorldObjects(s.spatialWebObjects))
  const hasWorld = useOasisStore(s => Boolean(s.viewingWorldId || s.activeWorldId))
  if (formWorld || !hasWorld) return null
  const join = () => {
    const room = parseCollabJoinInput(text)
    if (!room) { setBad(true); return }
    setBad(false)
    setText('')
    useCollabSession.getState().startJoining(room)
  }
  return (
    <div className="mt-2 rounded-md border border-sky-300/20 bg-sky-300/5 p-2" data-collab-join>
      <div className="text-[10px] font-black uppercase tracking-[0.14em] text-sky-100">Join room</div>
      <form className="mt-1 flex gap-2" onSubmit={event => { event.preventDefault(); join() }}>
        <input
          type="text"
          value={text}
          onChange={event => { setText(event.target.value); setBad(false) }}
          placeholder="Invite link or room id"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-white outline-none focus:border-sky-300/40"
          data-collab-join-input
        />
        <button type="submit" disabled={!text.trim()} className={`${BUTTON} border-sky-300/25 bg-sky-300/10 text-sky-100 hover:bg-sky-300/20`}>
          Join
        </button>
      </form>
      {bad && <div className="mt-1 text-[10px] text-amber-100/80">That is not an invite link or a room id.</div>}
      <div className="mt-1 text-[9px] leading-3 text-sky-50/55" data-collab-peer-note>{PEER_NOTE}</div>
    </div>
  )
}

export function GoOnlinePanel({ canHost }: { canHost: boolean }) {
  const role = useCollabSession(s => s.role)
  const room = useCollabSession(s => s.room)
  const status = useCollabSession(s => s.status)
  const message = useCollabSession(s => s.message)
  const people = useCollabSession(s => s.people)
  const [secret, setSecret] = useState('')
  const [copied, setCopied] = useState(false)
  const [qrBig, setQrBig] = useState(false)

  if (role === 'guest') {
    return (
      <div className="mt-3 rounded-md border border-emerald-300/20 bg-emerald-300/5 p-2" data-collab-panel="guest">
        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-100">Visiting a shared world</div>
        <div className="mt-1 text-[10px] text-emerald-50/70">
          {status === 'live' ? 'You are in. Walk, wave and chat.' : message || 'Joining the room...'}
        </div>
        <button type="button" onClick={() => endCollabRoom()} className={`${BUTTON} mt-2 w-full border-white/10 bg-white/5 text-white/75 hover:bg-white/10`}>
          Leave
        </button>
      </div>
    )
  }

  if (role === 'peer') {
    return (
      <div className="mt-3 rounded-md border border-sky-300/25 bg-sky-300/5 p-2" data-collab-panel="peer" data-collab-status={status}>
        <div className="flex items-center justify-between">
          <div className="text-[10px] font-black uppercase tracking-[0.14em] text-sky-100">{status === 'live' ? 'In a room' : 'Joining...'}</div>
          <div className="text-[10px] text-sky-50/70">{status === 'live' ? (people === 1 ? '1 other' : `${people} others`) : ''}</div>
        </div>
        {message && <div className="mt-1 text-[10px] text-amber-100/80">{message}</div>}
        <div className="mt-1 text-[9px] leading-3 text-sky-50/55" data-collab-peer-note>{PEER_NOTE}</div>
        <button type="button" onClick={() => endCollabRoom()} className={`${BUTTON} mt-2 w-full border-white/10 bg-white/5 text-white/75 hover:bg-white/10`}>
          Leave
        </button>
      </div>
    )
  }

  // A guest whose room ended still shows the host's world until the page goes back to its own.
  if (!role && isCollabGuest()) {
    return (
      <div className="mt-3 rounded-md border border-white/10 bg-white/5 p-2" data-collab-panel="ended">
        <div className="text-[10px] text-white/65">{message || 'The shared world has closed.'}</div>
        <button type="button" onClick={() => window.location.replace(window.location.pathname || '/')} className={`${BUTTON} mt-2 w-full border-white/10 bg-white/5 text-white/75 hover:bg-white/10`}>
          Back
        </button>
      </div>
    )
  }

  // The village profile does not mount the people layer that carries a room: it points to a local-profile tab instead.
  if (canHost && isVillageProfileClient()) {
    return (
      <div className="mt-3 rounded-md border border-emerald-300/20 bg-emerald-300/5 p-2" data-collab-panel="village">
        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-100">Go Online</div>
        <div className="mt-1 text-[10px] text-emerald-50/70">Sharing a world runs in a local-profile tab. Open one, load the world there, then Go Online.</div>
        <button
          type="button"
          onClick={() => window.open(`${window.location.origin}${window.location.pathname || '/'}?profile=local`, '_blank', 'noopener')}
          className={`${BUTTON} mt-2 w-full border-emerald-300/25 bg-emerald-300/10 text-emerald-100 hover:bg-emerald-300/20`}
        >
          Open local-profile tab
        </button>
        {message && <div className="mt-1 text-[10px] text-amber-100/80">{message}</div>}
        <JoinRoomBox />
      </div>
    )
  }
  if (!canHost) {
    return message ? <div className="mt-3 rounded-md border border-white/10 bg-white/5 p-2 text-[10px] text-white/65">{message}</div> : null
  }

  const link = room ? collabInviteLink(room) : null
  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch { /* clipboard refused: the link is on screen to select */ }
  }
  const goOnline = () => {
    const value = secret.trim()
    if (!value) return
    setSecret('')
    const worldId = collabVisitId(useOasisStore.getState())
    if (!worldId) return
    useCollabSession.getState().startHosting(value, worldId)
  }

  if (role === 'host') {
    return (
      <div className="mt-3 rounded-md border border-emerald-300/25 bg-emerald-300/5 p-2" data-collab-panel="host" data-collab-status={status}>
        <div className="flex items-center justify-between">
          <div className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-100">
            {status === 'live' ? 'Online' : 'Going online...'}
          </div>
          <div className="text-[10px] text-emerald-50/70">
            {status === 'live' ? (people === 1 ? '1 guest' : `${people} guests`) : ''}
          </div>
        </div>
        {link && (
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => setQrBig(true)}
              className="h-20 w-20 shrink-0 rounded-md border border-white/10 bg-white p-1 transition hover:scale-[1.02]"
              title="Fullscreen QR"
            >
              <InviteQr link={link} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="break-all text-[10px] text-emerald-50/75" data-collab-invite>{link}</div>
              <div className="mt-1 text-[9px] leading-3 text-emerald-100/45">Anyone with this link can walk in this world, wave and chat. They cannot change it.</div>
            </div>
          </div>
        )}
        {message && <div className="mt-1 text-[10px] text-amber-100/80">{message}</div>}
        <ShareStatsSwitch />
        <div className="mt-2 flex gap-2">
          <button type="button" onClick={() => { void copy() }} disabled={!link} className={`${BUTTON} flex-1 border-emerald-300/25 bg-emerald-300/10 text-emerald-100 hover:bg-emerald-300/20`}>
            {copied ? 'Copied' : 'Copy invite'}
          </button>
          <button type="button" onClick={() => endCollabRoom()} className={`${BUTTON} border-red-300/25 bg-red-300/10 text-red-100 hover:bg-red-300/20`}>
            Stop
          </button>
        </div>
        {qrBig && link && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80" onClick={() => setQrBig(false)}>
            <div className="rounded-lg bg-white p-4"><InviteQr link={link} large /></div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="mt-3 rounded-md border border-white/10 bg-white/5 p-2" data-collab-panel="idle">
      <div className="text-[10px] font-black uppercase tracking-[0.14em] text-white/80">Go online</div>
      <div className="mt-1 text-[9px] leading-3 text-white/45">Share this world in a Collab Room. Guests walk, wave and chat; they cannot change anything.</div>
      {message && <div className="mt-1 text-[10px] text-amber-100/80">{message}</div>}
      <form
        className="mt-2 flex gap-2"
        onSubmit={event => { event.preventDefault(); goOnline() }}
      >
        <input
          type="password"
          value={secret}
          onChange={event => setSecret(event.target.value)}
          placeholder="Room secret"
          autoComplete="off"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-[11px] text-white outline-none focus:border-emerald-300/40"
          data-collab-secret
        />
        <button type="submit" disabled={!secret.trim()} className={`${BUTTON} border-emerald-300/25 bg-emerald-300/10 text-emerald-100 hover:bg-emerald-300/20`}>
          Go online
        </button>
      </form>
      <ShareStatsSwitch />
      <JoinRoomBox />
    </div>
  )
}
