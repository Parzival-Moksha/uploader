import { create } from 'zustand'
import { useWorldChat } from '../world-chat'
import type { CollabConnection, CollabSeat, DirectEvent, DirectMode, DIRECT_REFUSALS } from './collab-client'
import { useCollabSession } from './collab-session'

interface Conversation {
  allowed: boolean
  asked: boolean
  request: boolean
  muted: boolean
  unread: boolean
  reason: keyof typeof DIRECT_REFUSALS | null
  lines: readonly { mine: boolean; text: string }[]
}
const empty: Conversation = { allowed: false, asked: false, request: false, muted: false, unread: false, reason: null, lines: [] }

export interface SelectedRemoteAgent {
  id: string
  name: string
  ownerName: string
  color: string
}

interface People {
  mode?: DirectMode
  selected: string | null
  selectedAgent: SelectedRemoteAgent | null
  threads: ReadonlyMap<string, Conversation>
}
export const useRoomPeople = create<People>(() => ({ selected: null, selectedAgent: null, threads: new Map() }))

// One in-memory inbox per connection. Never put the socket, a draft or a line into the world store.
let current: CollabConnection | null = null
let epoch = -1
let unsubscribe: (() => void) | undefined

export function seatLabel(seat: Pick<CollabSeat, 'role' | 'host'>): string {
  if (!seat.role) return ''
  return (seat.host ? 'Owner · ' : '') + (seat.role === 'visitor' ? 'Visitor' : 'Installed')
}

export function canWriteFirst(mode: People['mode'], owner: boolean, seat: CollabSeat, thread?: Conversation) {
  return !!mode && !!seat.dm && (!!thread?.allowed || (mode === 'free' && (owner || seat.invited === true)))
}

function liveSeat(sid: string) {
  const s = useCollabSession.getState()
  if (!current || s.epoch !== epoch || s.status !== 'live' || s.restoringLocal || current.sessionId === sid
    || !(s.role === 'online' || (s.role === 'guest' && s.visitor))) return
  return s.seats.find(p => p.sid === sid && !!p.role && !p.ghost)
}

function patch(sid: string, changes: Partial<Conversation>) {
  const threads = new Map(useRoomPeople.getState().threads)
  threads.set(sid, { ...(threads.get(sid) ?? empty), ...changes })
  useRoomPeople.setState({ threads })
}

export function isMuted(sid: string) {
  return useRoomPeople.getState().threads.get(sid)?.muted === true
}

export function startRoomPeople(room: CollabConnection) {
  stopRoomPeople()
  if (!room.online) return
  current = room
  epoch = useCollabSession.getState().epoch
  useRoomPeople.setState({ mode: room.dm })
  unsubscribe = useWorldChat.subscribe(s => {
    const cur = useRoomPeople.getState()
    if (!s.open && (cur.selected || cur.selectedAgent)) useRoomPeople.setState({ selected: null, selectedAgent: null })
  })
}

export function stopRoomPeople(room?: CollabConnection) {
  if (!current || (room && current !== room)) return
  current = null
  unsubscribe?.()
  unsubscribe = undefined
  const cur = useRoomPeople.getState()
  if (cur.selected || cur.selectedAgent) useWorldChat.getState().setOpen(false)
  useRoomPeople.setState({ selected: null, selectedAgent: null, mode: undefined, threads: new Map() })
}

export function syncRoomPeople(room: CollabConnection) {
  if (current !== room) return
  const { mode, selected, threads } = useRoomPeople.getState()
  if (selected && !liveSeat(selected)) useWorldChat.getState().setOpen(false)
  if (mode !== room.dm) useRoomPeople.setState({ mode: room.dm })
  // Keep the mute and ask-once bits if a person briefly disappears. Discard text and notifications.
  for (const [sid, t] of threads) {
    if ((t.unread || t.request || t.lines.length || t.reason) && (!room.dm || !liveSeat(sid)))
      patch(sid, { lines: [], request: false, unread: false, reason: null })
  }
}

export function selectPerson(sid: string): boolean {
  if (!liveSeat(sid)) return false
  useRoomPeople.setState({ selected: sid, selectedAgent: null })
  if (useRoomPeople.getState().threads.get(sid)?.unread) patch(sid, { unread: false })
  useWorldChat.getState().setOpen(true)
  return true
}

/** Clicking another player's agent in an Online World opens a read-only card (name and whose it is, nothing to press). */
export function selectRemoteAgent(agent: SelectedRemoteAgent): boolean {
  const s = useCollabSession.getState()
  if (!current || s.epoch !== epoch || s.status !== 'live' || s.restoringLocal
    || !(s.role === 'online' || (s.role === 'guest' && s.visitor))) return false
  if (!agent.id) return false
  useRoomPeople.setState({ selected: null, selectedAgent: agent })
  useWorldChat.getState().setOpen(true)
  return true
}

export interface LiveRemoteAgent {
  name: string
  ownerName?: string
  color?: string
}

export function syncRoomAgents(liveAgents: ReadonlyMap<string, LiveRemoteAgent>): void {
  const currentAgent = useRoomPeople.getState().selectedAgent
  if (!currentAgent) return
  const live = liveAgents.get(currentAgent.id)
  // Dismiss if the agent left OR if its server slot id was reused for a different agent (Merge Kid 5173).
  if (!live || live.name !== currentAgent.name) {
    useRoomPeople.setState({ selectedAgent: null })
    if (!useRoomPeople.getState().selected) useWorldChat.getState().setOpen(false)
    return
  }
  const nextOwner = live.ownerName !== undefined ? live.ownerName : currentAgent.ownerName
  const nextColor = live.color || currentAgent.color
  if (nextOwner !== currentAgent.ownerName || nextColor !== currentAgent.color) {
    useRoomPeople.setState({ selectedAgent: { ...currentAgent, ownerName: nextOwner, color: nextColor } })
  }
}

export function receiveDirect(room: CollabConnection, event: DirectEvent) {
  if (current !== room || !room.dm) return
  if (event.t === 'dm-muted') {
    // Mutes follow identities on the server. It tells this page only the current seat ids.
    const muted = new Set(event.list)
    // On rejoin the new sid can arrive before players. Apply the whole set
    // atomically so a voice subscriber never observes a partially updated list.
    const threads = new Map(useRoomPeople.getState().threads)
    for (const sid of new Set([...threads.keys(), ...muted])) {
      const t = threads.get(sid) ?? empty
      if (t.muted === muted.has(sid)) continue
      threads.set(sid, { ...t, muted: muted.has(sid), request: false, unread: false, reason: null, lines: [] })
    }
    useRoomPeople.setState({ threads })
    return
  }
  const mine = event.t === 'dm' && event.from === room.sessionId
  const sid = event.t === 'dm-open' ? event.with
    : event.t === 'dm-refused' || (event.t === 'dm' && mine) ? event.to : event.from
  const seat = liveSeat(sid)
  const { selected, threads } = useRoomPeople.getState()
  const t = threads.get(sid) ?? empty
  if (!seat?.dm || t.muted) return
  const { talk } = useCollabSession.getState().switches
  if (event.t === 'dm-refused') {
    patch(sid, { reason: event.why, asked: false, ...(event.why === 'ask' ? { allowed: false } : {}) })
    return
  }
  if (!mine && (talk === 'none' || (talk === 'host' && !seat.host))) return
  if (event.t === 'dm-ask') patch(sid, { request: true, unread: selected !== sid })
  else if (event.t === 'dm-open') patch(sid, { allowed: true, asked: false, reason: null, unread: selected !== sid })
  else if (mine || event.to === room.sessionId) {
    patch(sid, {
      allowed: t.allowed || !mine, unread: (!mine && selected !== sid) || t.unread,
      reason: null, lines: [...t.lines.slice(-39), { mine, text: event.text }],
    })
  }
}

export type PersonAction = 'send' | 'ask' | 'mute' | 'allow' | 'remove'
export function actOnPerson(sid: string, action: PersonAction, text = ''): boolean {
  const { selected, threads } = useRoomPeople.getState()
  if (sid !== selected || !current || !useWorldChat.getState().open) return false
  const seat = liveSeat(sid)
  if (!seat) return false
  const session = useCollabSession.getState()
  if (action === 'remove') {
    if (!current.host || !session.onlineIsHost || session.role !== 'online' || seat.host) return false
    current.kick(sid)
    return true
  }
  const t = threads.get(sid) ?? empty
  if (!current.dm || !current.sendDirect) return false
  if (action === 'mute' || action === 'allow') {
    const allow = action === 'allow'
    if (!current.sendDirect({ t: 'dm-allow', who: sid, allow })) return false
    patch(sid, { muted: !allow, request: false, unread: false, reason: null, ...(!allow ? { lines: [] } : {}) })
    return true
  }
  if (!seat.dm || !session.canSpeak || session.switches.ghost || t.muted) return false
  const writable = canWriteFirst(current.dm, current.host, seat, t)
  if (action === 'ask') {
    if (writable || t.asked || !current.sendDirect({ t: 'dm-ask', to: sid })) return false
    patch(sid, { asked: true, reason: null })
    return true
  }
  if (!writable || !current.sendDirect({ t: 'dm', to: sid, text })) return false
  patch(sid, { reason: null })
  return true
}
