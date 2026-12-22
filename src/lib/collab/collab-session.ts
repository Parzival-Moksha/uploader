/**
 * "Go Online" (IMPLOA hackathon, 18 Dec): this page's place in a Collab Room, as host or guest.
 *
 * Hacker's page MUSTs kept here:
 * - The creation secret lives in this module's memory only (pasted by the owner), never in storage, a NEXT_PUBLIC
 *   variable or the bundle; it is taken once by the connect and forgotten.
 * - The host token is kept for this tab in sessionStorage under `oasis-collab-host` (no other code reads that key),
 *   never in the invite link or the QR.
 * - The invite link carries only the room id, in the #fragment (`#join=<room>`), which never reaches a server. The page
 *   reads it at boot, keeps it for this tab and strips it from the address bar.
 *
 * Peer-Join (18 Dec): a local Oasis can join a room as a 'peer' (Join room in the World menu, an invite link or a room
 * id pasted). It stays in its own world: it shows where it stands and its agents' bodies, sees the others and their
 * agents, and nothing else of the room comes in (see collab-client). Nothing is kept: a reload leaves the room.
 *
 * Rejoin token (the hold of d899ce30): a guest's or peer's welcome carries a single-use token for its own seat; a
 * dropped link (and, for a guest, a reload) comes back on it, not on a newer room id (guests never learn one). A guest
 * keeps it for the tab in sessionStorage under `oasis-collab-resume` with the room id it belongs to; a peer in memory.
 */
import { create } from 'zustand'
import type { CollabSeat } from './collab-client'
import type { OnlineWorldMeta } from './collab-online-types'
import { COLLAB_SWITCHES_DEFAULT, sanitizeCollabSwitches, type CollabSwitches } from '../../../packages/oasis-room-server/src/collab-sanitize'

export type CollabRole = 'host' | 'guest' | 'peer' | 'online'
export type CollabStatus = 'idle' | 'connecting' | 'live' | 'ended' | 'error'
/** 8B voice for this seat: off (also before it is offered), asking/joining, in the room's voice, or it failed. */
export type CollabVoiceStatus = 'off' | 'joining' | 'on' | 'error'
/** Shown after a room ends or drops while voice was on, so the person knows the mic is closed. */
export const COLLAB_VOICE_STOPPED_LINE = 'Voice stopped with the connection.'

const HOST_KEY = 'oasis-collab-host'
const GUEST_KEY = 'oasis-collab-join'
/** This tab's 6A switches (Ghost, who can talk, cards): kept for the tab so a reload does not show a ghost. */
const SWITCH_KEY = 'oasis-collab-switches'
/** A guest's rejoin token for this tab, with the room id it was given under. */
const RESUME_KEY = 'oasis-collab-resume'
const ROOM_ID = /^[A-Za-z0-9_-]{22}$/
const TOKEN = /^[A-Za-z0-9_-]{22}$/
const JOIN_CODE = /^[A-Za-z0-9]{6}$/

/** What a person pastes into Online Join: an invite link (`…#join=<room>`), a bare 22-char invite token, or a 6-char room code. */
export function parseOnlineJoinInput(text: string): { code: string } | { invite: string } | null {
  const value = String(text || '').trim()
  if (!value) return null
  const fromInvite = parseCollabJoinInput(value)
  if (fromInvite) return { invite: fromInvite }
  const normalizedCode = value.replace(/[\s-]+/g, '').toUpperCase()
  if (JOIN_CODE.test(normalizedCode)) return { code: normalizedCode }
  return null
}

/** The public collab site guests open. */
export const COLLAB_PUBLIC_ORIGIN = (process.env.NEXT_PUBLIC_OASIS_COLLAB_ORIGIN || 'https://collab.04515.xyz').replace(/\/+$/, '')

export function isCollabRoomId(value: unknown): value is string {
  return typeof value === 'string' && ROOM_ID.test(value)
}

/** The invite: the room id in the fragment only. */
export function collabInviteLink(room: string): string {
  return `${COLLAB_PUBLIC_ORIGIN}/#join=${room}`
}

/** `#join=<room>` (alone or among other fragment parts) -> the room id, or null. */
export function parseCollabJoinFragment(hash: string): string | null {
  const body = hash.replace(/^#/, '')
  for (const part of body.split('&')) {
    const [key, value] = part.split('=')
    if (key === 'join' && isCollabRoomId(value)) return value
  }
  return null
}

/** What a person pastes into Join room: an invite link (`…#join=<room>`) or a bare room id -> the room id, or null. */
export function parseCollabJoinInput(text: string): string | null {
  const value = String(text || '').trim()
  if (ROOM_ID.test(value)) return value
  const at = value.indexOf('#')
  return at >= 0 ? parseCollabJoinFragment(value.slice(at)) : null
}

/** The collab site itself (guests land there). It has no other room server: a page there never dials /rooms. Only
 *  there does an invite make this page a guest: an owner's own Oasis never takes a room's world into its store. */
export function isCollabSite(): boolean {
  if (typeof window === 'undefined') return false
  return /^collab\./i.test(window.location.hostname) || window.location.origin === COLLAB_PUBLIC_ORIGIN
}

/** Where the host's page dials: the public collab site (from the owner's localhost; its Origin is allowed there). */
export function collabHostEndpoint(): string {
  const explicit = process.env.NEXT_PUBLIC_OASIS_COLLAB_URL?.trim()
  if (explicit) return explicit
  return `${COLLAB_PUBLIC_ORIGIN.replace(/^http/, 'ws')}/rooms/collab`
}

/** Where a guest's page dials: its own origin (the collab site's doorman passes /rooms/collab to the collab server). */
export function collabGuestEndpoint(): string {
  if (typeof window === 'undefined') return ''
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/rooms/collab`
}

let pendingSecret: string | null = null
let guestActive = false
let guestSnapshotApplied = false

/** One-shot Online World enter payload held in module memory ONLY (passwords & invites never touch Zustand or storage). */
export interface OnlineEnterPayload {
  session: string
  world?: string
  code?: string
  invite?: string
  password?: string
}
let pendingOnlineEnter: OnlineEnterPayload | null = null

export function takeOnlineEnterPayload(): OnlineEnterPayload | null {
  const payload = pendingOnlineEnter
  pendingOnlineEnter = null
  return payload
}

/** True while a local Oasis is inside an Online World OR restoring its local world afterward. */
export function isCollabOnlineWorld(): boolean {
  const s = useCollabSession.getState()
  return s.role === 'online' || s.restoringLocal
}

/** True whenever local world saves to oasis.db MUST be refused (guest OR Online World OR restoring local world). */
export function isCollabWorldFenced(): boolean {
  return isCollabGuest() || isCollabOnlineWorld()
}

/** True when a local Oasis in an Online World is permitted to emit live `mut` edits (still fenced from local saves). */
export function collabOnlineWorldCanEdit(): boolean {
  const s = useCollabSession.getState()
  return s.role === 'online' && !s.restoringLocal && s.onlineCanEdit
}

/**
 * True from the moment this page is a guest until it reloads (Leave reloads it): no save of any kind leaves the page
 * (world-persistence.saveWorld refuses), and once the host's world is in, no local load or travel replaces it.
 * One way on purpose: clearing it would let the host's world, still in the store, be saved as this page's own.
 */
export function isCollabGuest(): boolean {
  return guestActive
}
function latchCollabGuest(): void {
  guestActive = true
}
/** The host's world is in this guest's store: local loads and travel are fenced from now on. */
export function markCollabGuestSnapshot(): void {
  if (!guestActive) return
  guestSnapshotApplied = true
  if (!useCollabSession.getState().guestWorldIn) useCollabSession.setState({ guestWorldIn: true })
}
export function collabGuestHoldsWorld(): boolean {
  return guestActive && guestSnapshotApplied
}

/** A world visit's id, as the presence layer keys it (the world on screen). */
export function collabVisitId(state: { viewingWorldId?: string | null; activeWorldId?: string | null }): string {
  return state.viewingWorldId || state.activeWorldId || ''
}

/** The creation secret, once: the connect takes it and it is gone. */
export function takeCollabSecret(): string | null {
  const secret = pendingSecret
  pendingSecret = null
  return secret
}

interface StoredHost { room: string; hostToken: string; worldId: string }

let resumeInMemory: { room: string; resume: string } | null = null

/** The rejoin token this page holds for that room id (a guest's survives a reload of the tab), or null. */
export function collabResumeFor(room: string | null): string | null {
  if (!room) return null
  if (resumeInMemory?.room === room) return resumeInMemory.resume
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(RESUME_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { room?: unknown; resume?: unknown }
    return parsed.room === room && typeof parsed.resume === 'string' && TOKEN.test(parsed.resume) ? parsed.resume : null
  } catch { return null }
}

/** The welcome's new token (the old one is spent): kept for the next drop; a guest's for the tab too. */
export function keepCollabResume(room: string, resume: string | undefined, role: CollabRole | null): void {
  if (!resume || !TOKEN.test(resume) || !isCollabRoomId(room) || (role !== 'guest' && role !== 'peer')) { forgetCollabResume(); return }
  resumeInMemory = { room, resume }
  storage(RESUME_KEY, role === 'guest' ? JSON.stringify({ room, resume }) : null)
}

export function forgetCollabResume(): void {
  resumeInMemory = null
  storage(RESUME_KEY, null)
}

function readStoredHost(): StoredHost | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(HOST_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredHost>
    return isCollabRoomId(parsed.room) && typeof parsed.hostToken === 'string' && TOKEN.test(parsed.hostToken)
      && typeof parsed.worldId === 'string' && parsed.worldId
      ? { room: parsed.room, hostToken: parsed.hostToken, worldId: parsed.worldId }
      : null
  } catch { return null }
}

function readStoredGuest(): string | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(GUEST_KEY)
    return isCollabRoomId(raw) ? raw : null
  } catch { return null }
}

function readStoredSwitches(): CollabSwitches {
  if (typeof window === 'undefined') return { ...COLLAB_SWITCHES_DEFAULT }
  try {
    const raw = window.sessionStorage.getItem(SWITCH_KEY)
    return { ...COLLAB_SWITCHES_DEFAULT, ...(raw ? sanitizeCollabSwitches(JSON.parse(raw)) || {} : {}) }
  } catch { return { ...COLLAB_SWITCHES_DEFAULT } }
}

function storage(key: string, value: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (value === null) window.sessionStorage.removeItem(key)
    else window.sessionStorage.setItem(key, value)
  } catch { /* private mode: this tab only forgets on reload */ }
}

interface CollabSessionState {
  role: CollabRole | null
  room: string | null
  status: CollabStatus
  /** A plain line for the panel (why it stopped, what to do). */
  message: string | null
  /** The host's shared visit: the world on screen when Go Online was pressed. Leaving it ends the room. */
  hostWorldId: string | null
  /** People in the room besides this page (guests for the host). */
  people: number
  /** The room's other seats (the host's list carries ghosts, flagged) and how many are hidden from this page. */
  seats: CollabSeat[]
  hiddenSeats: number
  setSeats: (seats: CollabSeat[], hidden: number) => void
  /** Bumped on every start, so the connect effect runs again. */
  epoch: number
  /** Guest: the host's world is in this page (the joining screen leaves). */
  guestWorldIn: boolean
  /** Online World (v1): active world metadata from server, live edit permission, and whether this install owns it. */
  onlineWorld: OnlineWorldMeta | null
  onlineCanEdit: boolean
  onlineIsHost: boolean
  /** Local world id stashed before entering an Online World; restored before unlatching the save fence. */
  returnLocalWorldId: string | null
  /** True between disconnecting an Online World and finishing local world load (zero-window save fence). */
  restoringLocal: boolean
  /** True while the Online Missions UI is visible on screen (Hacker sec 5: latches perception & mic fence). */
  missionsVisible: boolean
  setMissionsVisible: (visible: boolean) => void
  /** This seat's 6A switches; the room server enforces them. */
  switches: CollabSwitches
  setSwitches: (change: Partial<CollabSwitches>) => void
  /** 8B: the room server offers voice to this seat (host or guest, the server has a LiveKit project). Voice is off
   *  until the person presses it, every time: nothing opens the mic on its own. */
  voiceOffered: boolean
  voice: CollabVoiceStatus
  voiceLine: string | null
  setVoice: (voice: CollabVoiceStatus, line?: string | null) => void
  /** The host rotated the invite: the room's new id, kept where the old one was. */
  rotated: (room: string) => void
  hostToken: () => string | null
  /** The owner pasted the secret and pressed Go Online in this world. */
  startHosting: (secret: string, worldId: string) => void
  /** A local Oasis joins a room as a peer: it stays in its own world (nothing kept for the tab). */
  startJoining: (room: string) => void
  /** Online Oasis v1: enter an Online World by id, 6-char code, or host invite (payload kept in module memory only). */
  startEnteringOnline: (payload: OnlineEnterPayload, returnLocalWorldId: string | null) => void
  /** Online Oasis v1: server welcome received for an Online World visit. */
  onlineWelcomed: (world: OnlineWorldMeta, canEdit: boolean, host: boolean, inviteRoom?: string | null) => void
  /** Online Oasis v1: server pushed updated world settings or edit permission mid-visit. */
  setOnlineWorldMeta: (world: OnlineWorldMeta, canEdit: boolean) => void
  /** Online Oasis v1: hold save fence while local world reloads after leaving an Online World. */
  beginRestoreLocal: (message?: string | null) => void
  /** Online Oasis v1: local world finished reloading — safe to unlatch save fence. */
  finishRestoreLocal: () => void
  /** The connect learned the room (and, for the host, its token). */
  welcomed: (room: string, hostToken?: string) => void
  setStatus: (status: CollabStatus, message?: string | null) => void
  setPeople: (people: number) => void
  /** Stop sharing / leave: forget the room for this tab. */
  stop: (message?: string | null) => void
}

type InitialState = Pick<CollabSessionState, 'role' | 'room' | 'status' | 'message' | 'hostWorldId'>

function initialState(): InitialState {
  const none: InitialState = { role: null, room: null, status: 'idle', message: null, hostWorldId: null }
  if (typeof window === 'undefined') return none
  if (isCollabSite()) {
    // A guest's invite: read once at boot, kept for this tab, stripped from the address bar. The guest fence is up
    // before the page loads any world.
    const fromHash = parseCollabJoinFragment(window.location.hash)
    if (fromHash) {
      storage(GUEST_KEY, fromHash)
      try { window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search) } catch { /* ignore */ }
    }
    const guest = fromHash || readStoredGuest()
    if (guest) {
      latchCollabGuest()
      return { ...none, role: 'guest', room: guest, status: 'connecting' }
    }
    return { ...none, message: 'Open the invite link you were sent to join a room.' }
  }
  // The host reloaded this tab while sharing: back into the same room with the host token, for the same world only.
  const host = readStoredHost()
  if (host) return { ...none, role: 'host', room: host.room, status: 'connecting', hostWorldId: host.worldId }
  return none
}

export const useCollabSession = create<CollabSessionState>((set, get) => ({
  ...initialState(),
  people: 0,
  seats: [],
  hiddenSeats: 0,
  setSeats: (seats, hidden) => set({ seats, hiddenSeats: hidden }),
  epoch: 0,
  guestWorldIn: false,
  onlineWorld: null,
  onlineCanEdit: false,
  onlineIsHost: false,
  returnLocalWorldId: null,
  restoringLocal: false,
  missionsVisible: false,
  setMissionsVisible: visible => set({ missionsVisible: Boolean(visible) }),
  switches: readStoredSwitches(),
  voiceOffered: false,
  voice: 'off',
  voiceLine: null,
  setVoice: (voice, line = null) => set({ voice, voiceLine: line }),
  setSwitches: change => {
    const clean = sanitizeCollabSwitches(change)
    if (!clean) return
    const next = { ...get().switches, ...clean }
    storage(SWITCH_KEY, JSON.stringify(next))
    set({ switches: next })
  },
  rotated: room => {
    const { role } = get()
    if (!role || !isCollabRoomId(room)) return
    if (role === 'host') {
      const stored = readStoredHost()
      if (stored && stored.room === get().room) storage(HOST_KEY, JSON.stringify({ ...stored, room }))
    } else if (role === 'guest') storage(GUEST_KEY, room)
    set({ room })
  },
  hostToken: () => {
    const stored = readStoredHost()
    return stored && stored.room === get().room ? stored.hostToken : null
  },
  startHosting: (secret, worldId) => {
    if (isCollabSite() || !worldId) return
    pendingSecret = secret
    storage(HOST_KEY, null)
    forgetCollabResume()
    set(state => ({ role: 'host', room: null, hostWorldId: worldId, status: 'connecting', message: null, people: 0, epoch: state.epoch + 1 }))
  },
  startJoining: room => {
    if (isCollabSite() || !isCollabRoomId(room) || get().role) return
    forgetCollabResume()
    set(state => ({ role: 'peer', room, hostWorldId: null, status: 'connecting', message: null, people: 0, epoch: state.epoch + 1 }))
  },
  startEnteringOnline: (payload, returnLocalWorldId) => {
    if (isCollabSite()) return
    pendingOnlineEnter = { ...payload }
    forgetCollabResume()
    set(state => ({
      role: 'online',
      room: null,
      hostWorldId: null,
      onlineWorld: null,
      onlineCanEdit: false,
      onlineIsHost: false,
      returnLocalWorldId: state.returnLocalWorldId || returnLocalWorldId,
      restoringLocal: false,
      status: 'connecting',
      message: null,
      people: 0,
      seats: [],
      hiddenSeats: 0,
      voiceOffered: false,
      voice: 'off',
      voiceLine: null,
      epoch: state.epoch + 1,
    }))
  },
  onlineWelcomed: (world, canEdit, host, inviteRoom = null) => {
    set({
      onlineWorld: world,
      onlineCanEdit: canEdit,
      onlineIsHost: host,
      room: inviteRoom && isCollabRoomId(inviteRoom) ? inviteRoom : null,
      status: 'live',
      message: null,
    })
  },
  setOnlineWorldMeta: (world, canEdit) => {
    set({ onlineWorld: world, onlineCanEdit: canEdit })
  },
  beginRestoreLocal: (message = null) => {
    pendingOnlineEnter = null
    forgetCollabResume()
    set(state => ({
      role: null,
      room: null,
      hostWorldId: null,
      onlineWorld: null,
      onlineCanEdit: false,
      onlineIsHost: false,
      restoringLocal: Boolean(state.returnLocalWorldId),
      status: message ? 'ended' : 'idle',
      message,
      people: 0,
      seats: [],
      hiddenSeats: 0,
      voiceOffered: false,
      voice: 'off',
      voiceLine: state.voice !== 'off' || state.voiceLine === COLLAB_VOICE_STOPPED_LINE ? COLLAB_VOICE_STOPPED_LINE : null,
      epoch: state.epoch + 1,
    }))
  },
  finishRestoreLocal: () => {
    set({ restoringLocal: false, returnLocalWorldId: null })
  },
  welcomed: (room, hostToken) => {
    const { role, hostWorldId } = get()
    if (role === 'host' && hostToken && hostWorldId) storage(HOST_KEY, JSON.stringify({ room, hostToken, worldId: hostWorldId }))
    set({ room, status: 'live', message: null })
  },
  setStatus: (status, message = null) => set({ status, message }),
  setPeople: people => set({ people }),
  stop: (message = null) => {
    pendingSecret = null
    pendingOnlineEnter = null
    forgetCollabResume()
    const role = get().role
    if (role === 'guest') storage(GUEST_KEY, null)
    else if (role === 'host') storage(HOST_KEY, null)
    // Voice that was on (or already stopped by the connection's end) keeps its stopped line for the ended panel.
    set(state => ({
      role: null,
      room: null,
      hostWorldId: null,
      onlineWorld: null,
      onlineCanEdit: false,
      onlineIsHost: false,
      restoringLocal: role === 'online' ? Boolean(state.returnLocalWorldId) : state.restoringLocal,
      status: message ? 'ended' : 'idle',
      message,
      people: 0,
      seats: [],
      hiddenSeats: 0,
      voiceOffered: false,
      voice: 'off',
      voiceLine: state.voice !== 'off' || state.voiceLine === COLLAB_VOICE_STOPPED_LINE ? COLLAB_VOICE_STOPPED_LINE : null,
      epoch: state.epoch + 1,
    }))
  },
}))

let roomBodiesInScene = 0
/** The presence layer reports, after each commit, how many of the room's people and agents it has in the scene. */
export function setCollabBodiesInScene(count: number): void {
  roomBodiesInScene = Math.max(0, Math.floor(count) || 0)
}
/** Set by the Online Missions UI mount/unmount effect so strangers' text never reaches an agent via eyes/screenshots/mic. */
export function setCollabMissionsVisible(visible: boolean): void {
  useCollabSession.getState().setMissionsVisible(visible)
}
/** True while this page is in a room (any role), restoring local, showing Online Missions, or room bodies are still mounted:
 *  then no picture of the scene or mic capture goes to an agent here. */
export function collabRoomInView(): boolean {
  const s = useCollabSession.getState()
  return s.role !== null || roomBodiesInScene > 0 || s.missionsVisible || s.restoringLocal
}

/** The connect effect's key: changes whenever this page should (re)connect or leave. */
export function collabSessionKey(state: Pick<CollabSessionState, 'role' | 'room' | 'epoch'>): string | null {
  if (!state.role) return null
  return `${state.role}:${state.epoch}`
}
