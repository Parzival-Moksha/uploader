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
 */
import { create } from 'zustand'

export type CollabRole = 'host' | 'guest' | 'peer'
export type CollabStatus = 'idle' | 'connecting' | 'live' | 'ended' | 'error'

const HOST_KEY = 'oasis-collab-host'
const GUEST_KEY = 'oasis-collab-join'
const ROOM_ID = /^[A-Za-z0-9_-]{22}$/
const TOKEN = /^[A-Za-z0-9_-]{22}$/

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
  /** Bumped on every start, so the connect effect runs again. */
  epoch: number
  /** Guest: the host's world is in this page (the joining screen leaves). */
  guestWorldIn: boolean
  hostToken: () => string | null
  /** The owner pasted the secret and pressed Go Online in this world. */
  startHosting: (secret: string, worldId: string) => void
  /** A local Oasis joins a room as a peer: it stays in its own world (nothing kept for the tab). */
  startJoining: (room: string) => void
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
  epoch: 0,
  guestWorldIn: false,
  hostToken: () => {
    const stored = readStoredHost()
    return stored && stored.room === get().room ? stored.hostToken : null
  },
  startHosting: (secret, worldId) => {
    if (isCollabSite() || !worldId) return
    pendingSecret = secret
    storage(HOST_KEY, null)
    set(state => ({ role: 'host', room: null, hostWorldId: worldId, status: 'connecting', message: null, people: 0, epoch: state.epoch + 1 }))
  },
  startJoining: room => {
    if (isCollabSite() || !isCollabRoomId(room) || get().role) return
    set(state => ({ role: 'peer', room, hostWorldId: null, status: 'connecting', message: null, people: 0, epoch: state.epoch + 1 }))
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
    const role = get().role
    if (role === 'guest') storage(GUEST_KEY, null)
    else if (role === 'host') storage(HOST_KEY, null)
    set(state => ({ role: null, room: null, hostWorldId: null, status: message ? 'ended' : 'idle', message, people: 0, epoch: state.epoch + 1 }))
  },
}))

let roomBodiesInScene = 0
/** The presence layer reports, after each commit, how many of the room's people and agents it has in the scene. */
export function setCollabBodiesInScene(count: number): void {
  roomBodiesInScene = Math.max(0, Math.floor(count) || 0)
}
/** True while this page is in a room (any role) or the room's bodies are still mounted (the commit after Leave):
 *  then no picture of the scene goes to an agent here (Merge Kid's page hold, 18 Dec). */
export function collabRoomInView(): boolean {
  return useCollabSession.getState().role !== null || roomBodiesInScene > 0
}

/** The connect effect's key: changes whenever this page should (re)connect or leave. */
export function collabSessionKey(state: Pick<CollabSessionState, 'role' | 'room' | 'epoch'>): string | null {
  if (!state.role) return null
  return `${state.role}:${state.epoch}`
}
