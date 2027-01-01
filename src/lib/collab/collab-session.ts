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
 *
 * Visitor by link (23 Dec): `#world=`, `#code=` or `#invite=` on the collab site. The page is a guest's page in every way
 * (the save fence, no local worlds, no tools) with `visitor` set: it enters an Online World with a pass (visitor-pass.ts)
 * instead of joining a shared room. What the link says stays in this module's memory until the pass is given.
 */
import { create } from 'zustand'
import type { CollabSeat } from './collab-client'
import type { OnlineWorldMeta } from './collab-online-types'
import { parseVisitLink, visitorPass, type VisitLink } from './visitor-pass'
import type { VisitQuestion } from './visit-lines'
import { takeStartChoice } from './start-page'
import { COLLAB_SWITCHES_DEFAULT, sanitizeCollabSwitches, type CollabSwitches, type CollabTalk } from '../../../packages/oasis-room-server/src/collab-sanitize'

export type CollabRole = 'host' | 'guest' | 'peer' | 'online'
export type CollabStatus = 'idle' | 'connecting' | 'live' | 'ended' | 'error'
/** 8B voice for this seat: off (also before it is offered), asking/joining, in the room's voice, or it failed. */
export type CollabVoiceStatus = 'off' | 'joining' | 'on' | 'error'
/** Shown after a room ends or drops while voice was on, so the person knows the mic is closed. */
export const COLLAB_VOICE_STOPPED_LINE = 'Voice stopped with the connection.'

const HOST_KEY = 'oasis-collab-host'
const GUEST_KEY = 'oasis-collab-join'
/** This tab's 6A switches (Ghost, who can talk, cards) for legacy Collab Rooms. Online World talk stays in its own slot. */
const SWITCH_KEY = 'oasis-collab-switches'
/** Online World visit-scoped talk choice: survives reload/drop for the same world; cleared on Go Local, kick, or a different world. */
const ONLINE_VISIT_TALK_KEY = 'oasis-collab-online-talk'
/** A guest's rejoin token for this tab, with the room id it was given under. */
const RESUME_KEY = 'oasis-collab-resume'
const ROOM_ID = /^[A-Za-z0-9_-]{22}$/
const TOKEN = /^[A-Za-z0-9_-]{22}$/
const JOIN_CODE = /^[A-Za-z0-9]{6}$/

/** What a person pastes into Online Join: an invite link (`…#join=<room>`), a visitor link, a bare 22-char invite token, or a 6-char room code. */
export function parseOnlineJoinInput(text: string): VisitLink | null {
  const value = String(text || '').trim()
  if (!value) return null
  const visit = value.includes('#') ? parseVisitLink(value.slice(value.indexOf('#'))) : null
  if (visit) return visit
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

/** What the world's owner gives somebody without an Oasis: a public world by its id, an unlisted one by its code, a private
 *  one by the invite of the room that is open now. Null when there is nothing to give. */
export function collabVisitorLink(world: Pick<OnlineWorldMeta, 'id' | 'visibility' | 'code'>, room: string | null): string | null {
  const what = world.visibility === 'public' ? `world=${world.id}`
    : world.visibility === 'unlisted' ? world.code && `code=${world.code}`
      : room && `invite=${room}`
  return what ? `${COLLAB_PUBLIC_ORIGIN}/#${what}` : null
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

let visitLink: VisitLink | null = null
let visitPassword: string | undefined

/** Where this visitor is going: the link they opened, the one this tab's visit came by, or the world it was in. */
export function visitTarget(): VisitLink | null {
  const worldId = visitorPass.worldId()
  return visitLink ?? visitorPass.link() ?? (worldId ? { world: worldId } : null)
}
/** The typed password, once. */
export function takeVisitPassword(): string | undefined {
  const password = visitPassword
  visitPassword = undefined
  return password
}
/** That try never reached the room server: the next one says it again. */
export function keepVisitPassword(password: string | undefined): void {
  visitPassword = password
}
/** The link is kept beside the pass from here on, for this visit only. */
export function visitAdmitted(): void {
  visitLink = null
}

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

// Who has a room's features. Always on the deployed Oasis; on a local page only while a Collab Room is joined (One Oasis
// grill 1A, 19 Dec).
/** Other players: their bodies, party combat, PvP. */
export function roomPlayOn(localPage: boolean, role: CollabRole | null): boolean {
  return !localPage || Boolean(role)
}
/** World chat, for the roles whose hub carries it: a peer stays in its own world and the hub sends it none. */
export function roomChatOn(localPage: boolean, role: CollabRole | null): boolean {
  return !localPage || role === 'host' || role === 'guest' || role === 'online'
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
/** An Online World's initial snapshot has been applied into this page's store (safe for spawn/village placement). */
export function markCollabOnlineSnapshot(): void {
  const s = useCollabSession.getState()
  if (s.role !== 'online' || s.restoringLocal) return
  if (!s.onlineWorldIn) useCollabSession.setState({ onlineWorldIn: true })
}
/** Distinct scene/solids/village cache key: separates every Online World visit from the underlying local activeWorldId. */
export function effectiveWorldSceneKey(
  activeWorldId: string | null | undefined,
  session: Pick<CollabSessionState, 'role' | 'onlineWorld' | 'epoch'> & { visitor?: boolean } = useCollabSession.getState(),
): string {
  if ((session.role === 'online' || (session.role === 'guest' && session.visitor)) && session.onlineWorld?.id) {
    return `online:${session.onlineWorld.id}:${session.epoch}`
  }
  return String(activeWorldId || '')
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

interface OnlineVisitTalk {
  keys: string[]
  talk: CollabTalk
}

let memoryOnlineVisitTalk: OnlineVisitTalk | null = null
let activeOnlineVisitKeys: string[] = []
let pendingOnlineEnterKey: string | null = null
let pendingOnlineMatched = false
let pendingOnlineProvisionalRestriction = false
let pendingOnlineTalkTouched = false

function onlinePayloadKey(payload: OnlineEnterPayload): string | null {
  if (typeof payload.world === 'string' && payload.world.trim()) return `w:${payload.world.trim()}`
  if (typeof payload.code === 'string' && payload.code.trim()) return `c:${payload.code.trim().toUpperCase()}`
  if (typeof payload.invite === 'string' && payload.invite.trim()) return `i:${payload.invite.trim()}`
  return null
}

function isCollabTalk(value: unknown): value is CollabTalk {
  return value === 'all' || value === 'host' || value === 'none'
}

function readOnlineVisitTalk(): OnlineVisitTalk | null {
  if (typeof window === 'undefined') return memoryOnlineVisitTalk
  try {
    const raw = window.sessionStorage.getItem(ONLINE_VISIT_TALK_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<OnlineVisitTalk>
    if (!isCollabTalk(parsed.talk) || !Array.isArray(parsed.keys)) return null
    const keys = parsed.keys.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= 128).slice(0, 8)
    return keys.length ? { keys, talk: parsed.talk } : null
  } catch {
    return memoryOnlineVisitTalk
  }
}

function writeOnlineVisitTalk(keys: string[], talk: CollabTalk): void {
  const unique = Array.from(new Set(keys.filter(Boolean)))
  // Keep w:<worldId> plus the newest aliases so 7+ code rotations never crowd out the newest code (Merge Goat #4).
  const worldKeys = unique.filter(k => k.startsWith('w:'))
  const otherKeys = unique.filter(k => !k.startsWith('w:'))
  const kept = [...worldKeys, ...otherKeys.slice(-Math.max(0, 8 - worldKeys.length))].slice(0, 8)
  const record: OnlineVisitTalk = { keys: kept, talk }
  memoryOnlineVisitTalk = record
  if (kept.length === 0) { storage(ONLINE_VISIT_TALK_KEY, null); return }
  storage(ONLINE_VISIT_TALK_KEY, JSON.stringify(record))
}

/** Keeps the current Online World visit's aliases (id, active 6-char code, active invite room) up to date across welcome and rotations.
 *  When a visitor's world card omits `code` (mine:false, code:null), existing `c:` aliases are KEPT so reload with the same code preserves Nobody. */
function mergeOnlineVisitAliases(
  world: Pick<OnlineWorldMeta, 'id' | 'code'> | null,
  inviteRoom: string | null | undefined,
  talk: CollabTalk,
  baseKeys: string[] = activeOnlineVisitKeys,
): void {
  const hasNewCode = typeof world?.code === 'string' && world.code.trim().length > 0
  const hasNewInvite = Boolean(inviteRoom && isCollabRoomId(inviteRoom))
  const nextKeys = baseKeys.filter(k => {
    if (hasNewCode && k.startsWith('c:')) return false
    if (hasNewInvite && k.startsWith('i:')) return false
    return true
  })
  if (world?.id) nextKeys.push(`w:${world.id}`)
  if (hasNewCode && world?.code) nextKeys.push(`c:${world.code.trim().toUpperCase()}`)
  if (hasNewInvite && inviteRoom) nextKeys.push(`i:${inviteRoom}`)
  activeOnlineVisitKeys = Array.from(new Set(nextKeys))
  writeOnlineVisitTalk(activeOnlineVisitKeys, talk)
}

function clearOnlineVisitTalk(): void {
  memoryOnlineVisitTalk = null
  activeOnlineVisitKeys = []
  pendingOnlineEnterKey = null
  pendingOnlineMatched = false
  pendingOnlineProvisionalRestriction = false
  pendingOnlineTalkTouched = false
  storage(ONLINE_VISIT_TALK_KEY, null)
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
  /** This page came through a visitor link; true until it reloads. */
  visitor: boolean
  /** A visitor's open question on the joining screen. */
  visitQuestion: VisitQuestion | null
  /** Seconds the server asked to wait, when it said so. */
  visitWaitSec: number | null
  /** Their answer: a password, or just try again. */
  answerVisit: (password?: string) => void
  /** Online World: the owner's rule lets this person write (an older server has no such rule). */
  canSpeak: boolean
  /** Online World (v1): initial snapshot from server is in this page (guards spawn/village until snapshot arrives). */
  onlineWorldIn: boolean
  /** Online World (v1): active world metadata from server, live edit permission, and whether this install owns it. */
  onlineWorld: OnlineWorldMeta | null
  onlineCanEdit: boolean
  onlineIsHost: boolean
  /** When the 24-body room cap trims this seat below its 8/4 limit, the server tells us the current room allowance. */
  onlineAgentsRoomCap: number | null
  setOnlineAgentsRoomCap: (cap: number | null) => void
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
  onlineWelcomed: (world: OnlineWorldMeta, canEdit: boolean, host: boolean, inviteRoom?: string | null, canSpeak?: boolean) => void
  /** Online Oasis v1: server pushed updated world settings or edit permission mid-visit. */
  setOnlineWorldMeta: (world: OnlineWorldMeta, canEdit: boolean, canSpeak?: boolean) => void
  /** Online Oasis v1: hold save fence while local world reloads after leaving an Online World.
   *  Pass keepOnlineVisitTalk=true on a dropped connection so re-entering the same world keeps Nobody. */
  beginRestoreLocal: (message?: string | null, options?: { keepOnlineVisitTalk?: boolean }) => void
  /** Online Oasis v1: local world finished reloading — safe to unlatch save fence. */
  finishRestoreLocal: () => void
  /** The connect learned the room (and, for the host, its token). */
  welcomed: (room: string, hostToken?: string) => void
  setStatus: (status: CollabStatus, message?: string | null) => void
  setPeople: (people: number) => void
  /** Stop sharing / leave: forget the room for this tab. */
  stop: (message?: string | null) => void
}

type InitialState = Pick<CollabSessionState, 'role' | 'room' | 'status' | 'message' | 'hostWorldId' | 'visitor'>

/** Takes an invite or a visitor link off the address bar. */
export function stripCollabLink(): void {
  const { hash, pathname, search } = window.location
  if (!parseVisitLink(hash) && !parseCollabJoinFragment(hash)) return
  try { window.history.replaceState(window.history.state, '', pathname + search) } catch { /* ignore */ }
}

function initialState(): InitialState {
  const none: InitialState = { role: null, room: null, status: 'idle', message: null, hostWorldId: null, visitor: false }
  if (typeof window === 'undefined') return none
  if (isCollabSite()) {
    // A guest's invite: read once at boot, kept for this tab, stripped from the address bar. The guest fence is up
    // before the page loads any world.
    visitLink = parseVisitLink(window.location.hash) ?? takeStartChoice()
    const fromHash = visitLink ? null : parseCollabJoinFragment(window.location.hash)
    // A new link takes the place of whatever this tab was in.
    if (visitLink) storage(GUEST_KEY, null)
    if (visitLink || fromHash) visitorPass.forget()
    if (visitLink) forgetCollabResume()
    if (fromHash) storage(GUEST_KEY, fromHash)
    stripCollabLink()
    if (visitTarget()) {
      latchCollabGuest()
      return { ...none, role: 'guest', room: visitorPass.worldId(), status: 'connecting', visitor: true }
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
  visitQuestion: null,
  visitWaitSec: null,
  answerVisit: password => {
    if (!get().visitor || !get().visitQuestion) return
    visitPassword = password || undefined
    set(state => ({ visitQuestion: null, visitWaitSec: null, status: 'connecting', message: null, epoch: state.epoch + 1 }))
  },
  canSpeak: true,
  onlineWorldIn: false,
  onlineWorld: null,
  onlineCanEdit: false,
  onlineIsHost: false,
  onlineAgentsRoomCap: null,
  setOnlineAgentsRoomCap: cap => set({ onlineAgentsRoomCap: typeof cap === 'number' && Number.isFinite(cap) && cap >= 0 ? Math.floor(cap) : null }),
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
    const state = get()
    const next = { ...state.switches, ...clean }
    if (state.role === 'online') {
      // Online visits NEVER overwrite the legacy Collab Room talk switch in SWITCH_KEY (Hacker + Merge Goat + Merge Kid).
      if (clean.ghost !== undefined || clean.cards !== undefined) {
        const legacy = readStoredSwitches()
        storage(SWITCH_KEY, JSON.stringify({
          ghost: clean.ghost !== undefined ? next.ghost : legacy.ghost,
          talk: legacy.talk,
          cards: clean.cards !== undefined ? next.cards : legacy.cards,
        }))
      }
      if (clean.talk !== undefined) {
        pendingOnlineProvisionalRestriction = false
        if (!state.onlineWorld) pendingOnlineTalkTouched = true
        else writeOnlineVisitTalk(activeOnlineVisitKeys, next.talk)
      }
    } else {
      storage(SWITCH_KEY, JSON.stringify(next))
    }
    set({ switches: next })
  },
  rotated: room => {
    const { role } = get()
    if (!role || !isCollabRoomId(room)) return
    if (role === 'host') {
      const stored = readStoredHost()
      if (stored && stored.room === get().room) storage(HOST_KEY, JSON.stringify({ ...stored, room }))
    } else if (role === 'guest') storage(GUEST_KEY, room)
    else if (role === 'online') mergeOnlineVisitAliases(null, room, get().switches.talk)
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
    set(state => ({ role: 'host', room: null, hostWorldId: worldId, switches: readStoredSwitches(), status: 'connecting', message: null, people: 0, epoch: state.epoch + 1 }))
  },
  startJoining: room => {
    if (isCollabSite() || !isCollabRoomId(room) || get().role) return
    forgetCollabResume()
    set(state => ({ role: 'peer', room, hostWorldId: null, switches: readStoredSwitches(), status: 'connecting', message: null, people: 0, epoch: state.epoch + 1 }))
  },
  startEnteringOnline: (payload, returnLocalWorldId) => {
    if (isCollabSite()) return
    pendingOnlineEnter = { ...payload }
    forgetCollabResume()
    const enterKey = onlinePayloadKey(payload)
    const stored = readOnlineVisitTalk()
    const sameVisit = Boolean(stored && enterKey && stored.keys.includes(enterKey))
    // Unknown code/invite after a dropped restricted visit (e.g. host rotated code while disconnected):
    // start frame 1 with the retained restriction until welcome identifies the world, then relax if it is a different visit.
    const unknownTarget = Boolean(enterKey && !enterKey.startsWith('w:') && !sameVisit)
    const provisionalRestriction = Boolean(unknownTarget && stored && stored.talk !== 'all')
    const visitTalk: CollabTalk = (sameVisit || provisionalRestriction) && stored ? stored.talk : 'all'
    // Do NOT overwrite the stored Online visit talk slot before welcome (Hacker B + Anorakdev): a failed attempt
    // (busy/denied/wrong code/server down) must never wipe the kept Nobody of the world the player was just in.
    pendingOnlineEnterKey = enterKey
    pendingOnlineMatched = sameVisit
    pendingOnlineProvisionalRestriction = provisionalRestriction
    pendingOnlineTalkTouched = false
    activeOnlineVisitKeys = sameVisit && stored ? [...stored.keys] : (enterKey ? [enterKey] : [])
    const legacy = readStoredSwitches()
    set(state => ({
      role: 'online',
      room: null,
      hostWorldId: null,
      onlineWorldIn: false,
      onlineWorld: null,
      onlineCanEdit: false,
      canSpeak: true,
      onlineIsHost: false,
      onlineAgentsRoomCap: null,
      returnLocalWorldId: state.returnLocalWorldId || returnLocalWorldId,
      restoringLocal: false,
      // Update switches.talk in the SAME set() as role so helloSwitches carries the exact kept choice on frame 1
      // without ever touching the legacy Collab Room talk choice in SWITCH_KEY.
      switches: { ghost: legacy.ghost, cards: legacy.cards, talk: visitTalk },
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
  onlineWelcomed: (world, canEdit, host, inviteRoom = null, canSpeak = true) => {
    const stored = readOnlineVisitTalk()
    const worldKey = `w:${world.id}`
    const sameWorld = Boolean(
      stored && (stored.keys.includes(worldKey) || (pendingOnlineEnterKey && stored.keys.includes(pendingOnlineEnterKey))),
    )
    const currentSwitches = get().switches
    // An explicit talk change clicked while connecting always wins over stored visit talk or provisional relaxation (Hacker rd-fb55).
    // Otherwise: same world keeps stored talk; different world after provisional unknown-code restriction relaxes to 'all'.
    const effectiveTalk: CollabTalk = pendingOnlineTalkTouched
      ? currentSwitches.talk
      : sameWorld && stored && !pendingOnlineMatched
        ? stored.talk
        : !sameWorld && pendingOnlineProvisionalRestriction
          ? 'all'
          : currentSwitches.talk
    const baseKeys = sameWorld && stored ? [...stored.keys] : []
    if (pendingOnlineEnterKey && !baseKeys.includes(pendingOnlineEnterKey)) baseKeys.push(pendingOnlineEnterKey)
    mergeOnlineVisitAliases(world, inviteRoom, effectiveTalk, baseKeys)
    pendingOnlineEnterKey = null
    pendingOnlineMatched = false
    pendingOnlineProvisionalRestriction = false
    pendingOnlineTalkTouched = false
    set({
      onlineWorld: world,
      onlineCanEdit: canEdit,
      onlineIsHost: host,
      onlineAgentsRoomCap: null,
      canSpeak,
      room: inviteRoom && isCollabRoomId(inviteRoom) ? inviteRoom : null,
      ...(effectiveTalk !== currentSwitches.talk ? { switches: { ...currentSwitches, talk: effectiveTalk } } : {}),
      status: 'live',
      message: null,
    })
  },
  setOnlineWorldMeta: (world, canEdit, canSpeak = true) => {
    if (get().role === 'online') mergeOnlineVisitAliases(world, null, get().switches.talk)
    set({ onlineWorld: world, onlineCanEdit: canEdit, canSpeak })
  },
  beginRestoreLocal: (message = null, options = {}) => {
    pendingOnlineEnter = null
    pendingOnlineEnterKey = null
    pendingOnlineMatched = false
    pendingOnlineProvisionalRestriction = false
    pendingOnlineTalkTouched = false
    forgetCollabResume()
    if (!options.keepOnlineVisitTalk) clearOnlineVisitTalk()
    const legacy = readStoredSwitches()
    set(state => ({
      role: null,
      room: null,
      hostWorldId: null,
      onlineWorldIn: false,
      onlineWorld: null,
      onlineCanEdit: false,
      canSpeak: true,
      onlineIsHost: false,
      onlineAgentsRoomCap: null,
      restoringLocal: Boolean(state.returnLocalWorldId),
      switches: legacy,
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
    if (get().visitor) { visitorPass.forget(); visitLink = null; visitPassword = undefined }
    if (role === 'guest') storage(GUEST_KEY, null)
    else if (role === 'host') storage(HOST_KEY, null)
    else if (role === 'online' || role === null) clearOnlineVisitTalk()
    const legacy = readStoredSwitches()
    // Voice that was on (or already stopped by the connection's end) keeps its stopped line for the ended panel.
    set(state => ({
      role: null,
      room: null,
      hostWorldId: null,
      visitQuestion: null,
      visitWaitSec: null,
      onlineWorldIn: false,
      onlineWorld: null,
      onlineCanEdit: false,
      canSpeak: true,
      onlineIsHost: false,
      onlineAgentsRoomCap: null,
      restoringLocal: role === 'online' ? Boolean(state.returnLocalWorldId) : state.restoringLocal,
      switches: legacy,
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

// A link pasted into this tab's address bar changes only the fragment: the page starts over with it.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && isCollabSite()) {
  window.addEventListener('hashchange', () => {
    if (parseVisitLink(window.location.hash) || parseCollabJoinFragment(window.location.hash)) window.location.reload()
  })
}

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

/** True only while standing inside an Online World whose Fighting (PvP) switch is off. */
export function isOnlineCombatDisabled(): boolean {
  const s = useCollabSession.getState()
  return s.role === 'online' && s.onlineWorld !== null && s.onlineWorld.pvp !== true
}

/** The connect effect's key: changes whenever this page should (re)connect or leave. */
export function collabSessionKey(state: Pick<CollabSessionState, 'role' | 'room' | 'epoch'>): string | null {
  if (!state.role) return null
  return `${state.role}:${state.epoch}`
}
