'use client'

import { Client, Room } from 'colyseus.js'
import type { WorldState } from './forge/world-persistence'
import { loadedWorldRevision } from './forge/world-persistence'
import type { WorldCommandEnvelope, WorldEventEnvelope } from './world-commands'
import {
  notifyDeath,
  notifyHitAward,
  notifyPlayerState,
  notifyRemoteBolt,
  notifyRespawn,
  setPvpSender,
  notifyPlayerHit,
  type PvpPlayerHitEvent,
  type PvpDeathEvent,
  type PvpHitAwardEvent,
  type PvpPlayerSnapshot,
  type PvpRemoteBolt,
  type PvpRespawnEvent,
  type PvpVitalsPayload,
} from './pvp-bridge'

export interface MultiplayerRoomPlayer {
  sessionId: string
  userId?: string
  playerId: string
  displayName: string
  avatarUrl?: string
  profileAvatarUrl?: string
  /** Collab 4B: the id of this seat's own GLB on the room server (fetched from this page's own room server only). */
  collabGlb?: string
  color: string
  position: [number, number, number]
  yaw: number
  animState: string
  updatedAt: number
  /** In an Online World, from the server: came by a link, or with their own Oasis. */
  role?: 'visitor' | 'installed'
  /** Remote agent body relayed by a Collab Room (not a human player). */
  isAgent?: boolean
  /** Server-verified seat id of the human who owns this remote agent. */
  agentOwnerSid?: string
  /** Server-verified display name of the human who owns this remote agent. */
  agentOwnerName?: string
}

export interface MultiplayerRoomJoinOptions {
  worldId: string
  playerId: string
  userId?: string
  displayName: string
  avatarUrl?: string
  profileAvatarUrl?: string
  color?: string
  // PvP join params — passed straight to the Colyseus room.
  pvpEnabled?: boolean
  maxHp?: number
  mana?: number
  maxMana?: number
}

interface RoomJoinClaimResponse {
  claim?: string
  userId?: string
  canWrite?: boolean
  pvpEnabled?: boolean
}

export interface MultiplayerRoomWorldSnapshot {
  worldId: string
  revision: number
  savedAt?: string
  loadedAt: number
  reason: 'join' | 'refresh' | 'command'
  state: WorldState
}

export interface MultiplayerRoomInput {
  x?: number
  y?: number
  z?: number
  yaw?: number
  vx?: number
  vz?: number
  animState?: string
}

export interface MultiplayerRoomChatMessage {
  id: string
  worldId: string
  sessionId: string
  userId?: string
  playerId?: string
  displayName: string
  color: string
  text: string
  createdAt: number
}

export interface MultiplayerRoomChatInput {
  id?: string
  text: string
}

interface RoomPlayerSchema {
  userId?: string
  playerId: string
  displayName: string
  avatarUrl: string
  profileAvatarUrl: string
  color: string
  x: number
  y: number
  z: number
  yaw: number
  animState: string
  updatedAt: number
  /** The demo's rooms number their seats from 1; 0 or absent everywhere else. */
  seat?: number
  // PvP fields — present once the server schema is updated.
  hp?: number
  maxHp?: number
  mana?: number
  maxMana?: number
  alive?: boolean
  respawnAt?: number
  lastKilledBy?: string
}

interface RoomBoltSchema {
  id: string
  casterSessionId: string
  spell: string
  design: string
  ox: number; oy: number; oz: number
  hasHand?: boolean
  hx?: number; hy?: number; hz?: number
  dx: number; dy: number; dz: number
  speed: number
  damage: number
  spawnedAt: number
  seed: number
}

type RoomBoltPayload = RoomBoltSchema

interface RoomStateSchema {
  players: {
    forEach(callback: (value: RoomPlayerSchema, key: string) => void): void
    size: number
  }
  bolts?: {
    onAdd?: (callback: (bolt: RoomBoltSchema, key: number) => void) => void
    forEach?: (callback: (value: RoomBoltSchema, key: number) => void) => void
  }
  pvpEnabled?: boolean
}

function resolveRoomEndpoint(): string | null {
  const explicit = process.env.NEXT_PUBLIC_OASIS_ROOM_URL?.trim()
  if (explicit) return explicit
  if (typeof window !== 'undefined') {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const host = window.location.hostname || 'localhost'
    const isLocal = host === 'localhost' || host === '127.0.0.1'
    // ░▒▓ Local dev: skip the multiplayer room server unless explicitly opted
    // in via NEXT_PUBLIC_OASIS_ROOM_URL. Without this guard the client tries
    // ws://localhost:4519 (the colyseus-style room server that doesn't run
    // in standard `pnpm dev`), failing with `joinOrCreate failed` on every
    // reconnect tick and flooding the console.
    if (isLocal) return null
    // With the port: a LAN party serves on 4600 (hosted sits on 443, where host has none, so nothing changes there).
    return `${protocol}//${window.location.host || host}/rooms`
  }
  return null
}

/** The room server's HTTP address (the room list), from its WebSocket one: wss://host/rooms -> https://host/rooms. */
export function roomHttpBase(): string | null {
  const endpoint = resolveRoomEndpoint()
  return endpoint ? endpoint.replace(/^ws(s?):/, 'http$1:').replace(/\/+$/, '') : null
}

export function isMultiplayerRoomConfigured(): boolean {
  return resolveRoomEndpoint() !== null
}

function snapshotPlayer(sessionId: string, raw: RoomPlayerSchema): MultiplayerRoomPlayer {
  return {
    sessionId,
    userId: raw.userId || undefined,
    playerId: raw.playerId,
    displayName: raw.displayName,
    avatarUrl: raw.avatarUrl || undefined,
    profileAvatarUrl: raw.profileAvatarUrl || undefined,
    color: raw.color || '#38bdf8',
    position: [raw.x, raw.y, raw.z],
    yaw: raw.yaw,
    animState: raw.animState || 'idle',
    updatedAt: raw.updatedAt,
  }
}

async function fetchRoomJoinClaim(worldId: string): Promise<RoomJoinClaimResponse | null> {
  if (typeof window === 'undefined') return null
  const response = await fetch(`/api/rooms/join-claim?worldId=${encodeURIComponent(worldId)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  })
  if (!response.ok) {
    const said = response.status === 404 ? await response.json().catch(() => null) as { code?: unknown } | null : null
    throw Object.assign(new Error(`room join claim failed: HTTP ${response.status}`), said?.code === 'world_not_found' ? { code: WORLD_DELETED_CODE } : {})
  }
  return response.json() as Promise<RoomJoinClaimResponse>
}

function remoteBoltFromRoomBolt(bolt: RoomBoltPayload, localSessionId: string): PvpRemoteBolt | null {
  if (!bolt || bolt.casterSessionId === localSessionId) return null
  const spell = (bolt.spell === 'firebolt' || bolt.spell === 'lightning-bolt' || bolt.spell === 'ice-bolt')
    ? bolt.spell
    : null
  if (!spell || !bolt.id) return null
  return {
    id: bolt.id,
    casterSessionId: bolt.casterSessionId,
    spell,
    design: bolt.design,
    origin: [bolt.ox, bolt.oy, bolt.oz],
    ...(bolt.hasHand && Number.isFinite(bolt.hx) && Number.isFinite(bolt.hy) && Number.isFinite(bolt.hz)
      ? { hand: [bolt.hx, bolt.hy, bolt.hz] as [number, number, number] }
      : {}),
    direction: [bolt.dx, bolt.dy, bolt.dz],
    speed: bolt.speed,
    damage: bolt.damage,
    seed: bolt.seed,
  }
}

export interface MultiplayerRoomProfile {
  avatarUrl?: string
  profileAvatarUrl?: string
  displayName?: string
  color?: string
}

export interface MultiplayerRoomConnection {
  sendInput(input: MultiplayerRoomInput): void
  sendChat(input: MultiplayerRoomChatInput): void
  sendMutation(payload: unknown): void
  sendCommand(command: WorldCommandEnvelope): Promise<WorldEventEnvelope>
  sendProfile(profile: MultiplayerRoomProfile): void
  sendVitals(vitals: PvpVitalsPayload): void
  dispose(): Promise<void>
  readonly sessionId: string
  /** The room this connection is in (the room chip finds its number in the world's room list). */
  readonly roomId: string
  readonly userId?: string
  readonly canWrite: boolean
}

export interface MultiplayerRoomConnectArgs extends MultiplayerRoomJoinOptions {
  /** The others in the room, and this page's own seat number (0: this room has none). */
  onPlayersChanged: (players: MultiplayerRoomPlayer[], seat: number) => void
  onConnectionState?: (state: 'connecting' | 'connected' | 'closed' | 'error', detail?: string) => void
  onMutation?: (payload: unknown) => void
  onChat?: (message: MultiplayerRoomChatMessage) => void
  onWorldEvent?: (event: WorldEventEnvelope) => void
  onWorldSnapshot?: (snapshot: MultiplayerRoomWorldSnapshot) => void
  /** This world has a full room and this page landed in another one (WorldRoom.tellIfOverflow). */
  onRoomOverflow?: (info: { fullRoomPlayers: number; othersHere: number }) => void
  /** This world was deleted by its maker: there is no room to come back to (WorldRoom.endDeleted). Said once. */
  onWorldDeleted?: () => void
}

/** The room server's code for a deleted world, on a refused join and on a closed seat (deleted-worlds.ts there). */
const WORLD_DELETED_CODE = 4410
export function isWorldDeletedError(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === WORLD_DELETED_CODE
}

const DEBUG = typeof window !== 'undefined' && /\bmultiplayer=debug\b/.test(window.location.search)
const COMMAND_ACK_TIMEOUT_MS = 15000
const log = (...args: unknown[]) => {
  if (DEBUG) console.debug('[oasis-room]', ...args)
  else console.info('[oasis-room]', ...args)
}

// ─── the same room again after a drop ───────────────────────────────────────────────────────────────────────
// A page remembers, per world and for this tab, the room it was in and that room's reconnection token. A rejoin tries
// the token first (the room holds a dropped seat for 20 s), then that same room by id, then the normal join: friends in
// one world stay in one room instead of the rejoiner landing in another one (codex1 / the Innkeeper, 28 Nov).
const ROOM_MEMORY_PREFIX = 'oasis-room:'

interface RememberedRoom { roomId: string; token?: string }

export function rememberedRoom(worldId: string): RememberedRoom | null {
  try {
    const raw = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(ROOM_MEMORY_PREFIX + worldId)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed.roomId === 'string' ? { roomId: parsed.roomId, ...(typeof parsed.token === 'string' ? { token: parsed.token } : {}) } : null
  } catch {
    return null
  }
}

// ── the room's message size limit ─────────────────────────────────────────────────────────────────────────────
// The room server takes messages up to 32 KiB (packages/oasis-room-server/src/server.ts maxPayload) and closes the
// socket of a page that sends a bigger one (the owner's demo, 3 Dec 05:49 and 05:52: 'Max payload size exceeded'
// after a large craft; the page then reloaded the world without the craft and the screen went grey). A message that
// would not fit is never sent through the room: the send throws instead, which every sender here already catches; a
// world command's rejection says 'too big for the room', and the presence layer then keeps the change through the
// HTTP save as it does for any send error.
export const ROOM_MESSAGE_MAX_BYTES = 30 * 1024

/**
 * A ceiling for the message's size as the room gets it (msgpack), or Infinity. Not the JSON alone (Merge Goat, on
 * c0ed23fd: msgpack writes each decimal as a 9-byte float where JSON writes 1.5 in 3, so number-heavy payloads such as
 * paint strokes come out bigger): the JSON's bytes plus what msgpack can add on top: 8 for a decimal (a float64 is 9
 * bytes, its JSON at least 1), 4 for a whole number past 127 (up to 5 bytes; 0-127 take 1), and 3 for a string of 32
 * characters or more and for an array or object of 16 entries or more (their headers grow to 5 bytes; shorter ones
 * take 1, no more than JSON's quotes or brackets).
 */
export function roomMessageBytes(type: string, payload: unknown): number {
  try {
    const value = payload === undefined ? [type] : [type, payload]
    let extra = 0
    const seen = new Set<unknown>()
    const walk = (v: unknown): void => {
      if (typeof v === 'number') { extra += !Number.isInteger(v) ? 8 : Math.abs(v) > 127 ? 4 : 0; return }
      if (typeof v === 'string') { if (v.length >= 32) extra += 3; return }
      if (!v || typeof v !== 'object') return
      if (seen.has(v)) throw new Error('cycle')
      seen.add(v)
      const entries = Array.isArray(v) ? v : Object.entries(v).map(([k, x]) => { if (k.length >= 32) extra += 3; return x })
      if (entries.length >= 16) extra += 3
      for (const x of entries) walk(x)
      seen.delete(v)
    }
    walk(value)
    return new TextEncoder().encode(JSON.stringify(value)).length + extra
  } catch {
    return Infinity
  }
}

export class RoomMessageTooBig extends Error {
  constructor(type: string, bytes: number) {
    super(`too big for the room: a '${type}' of ${Number.isFinite(bytes) ? Math.ceil(bytes / 1024) : '?'} KiB (the room takes ${ROOM_MESSAGE_MAX_BYTES / 1024} KiB)`)
    this.name = 'RoomMessageTooBig'
  }
}

/** Every send of this room is checked first: one that would not fit throws instead of costing the page its room. */
export function guardRoomSend(room: { send: (type: string, payload?: unknown) => void }): void {
  const raw = room.send.bind(room)
  room.send = (type: string, payload?: unknown) => {
    const bytes = roomMessageBytes(type, payload)
    if (bytes > ROOM_MESSAGE_MAX_BYTES) {
      console.warn('[oasis-room] not sent through the room:', type, `${Math.ceil(bytes / 1024)} KiB`)
      throw new RoomMessageTooBig(type, bytes)
    }
    return raw(type, payload)
  }
}

export function rememberRoom(worldId: string, room: { roomId: string; reconnectionToken?: string } | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return
    if (!room) sessionStorage.removeItem(ROOM_MEMORY_PREFIX + worldId)
    else sessionStorage.setItem(ROOM_MEMORY_PREFIX + worldId, JSON.stringify({ roomId: room.roomId, token: room.reconnectionToken }))
  } catch { /* private mode: the normal join still works */ }
}

/** Token, then the same room by id, then any room of the world: the first that answers. */
/**
 * The doorman (or the room) said 'too often' (HTTP 429 or the room's 4429): the next step would only be refused too.
 * One connect could send three join requests in a row, so a refused socket used up the doorman's 8-per-45-s join cap in
 * about three retries (the Innkeeper, 30 Nov: 195 'Joining too often' in Hacker's 500 run).
 */
export function isJoinRateLimited(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null
  if (!e) return false
  if (e.code === 429 || e.code === 4429) return true
  return typeof e.message === 'string' && /joining too often|too many (open tabs|room connections)|too many requests/i.test(e.message)
}

export async function joinSameRoomFirst<T>(steps: {
  remembered: RememberedRoom | null
  reconnect: (token: string) => Promise<T>
  joinById: (roomId: string) => Promise<T>
  joinOrCreate: () => Promise<T>
}): Promise<T> {
  const { remembered } = steps
  if (remembered?.token) {
    try { return await steps.reconnect(remembered.token) } catch (error) { if (isJoinRateLimited(error)) throw error /* else the hold ran out */ }
  }
  if (remembered?.roomId) {
    try { return await steps.joinById(remembered.roomId) } catch (error) { if (isJoinRateLimited(error)) throw error /* else gone or full */ }
  }
  return steps.joinOrCreate()
}

export async function connectToWorldRoom(args: MultiplayerRoomConnectArgs): Promise<MultiplayerRoomConnection> {
  const endpoint = resolveRoomEndpoint()
  if (!endpoint) {
    throw new Error('Multiplayer room not configured (set NEXT_PUBLIC_OASIS_ROOM_URL to enable)')
  }
  log('connecting to', endpoint, 'worldId=', args.worldId)
  let toldDeleted = false
  const worldDeleted = () => {
    if (toldDeleted) return
    toldDeleted = true
    args.onWorldDeleted?.()
  }
  const client = new Client(endpoint)

  args.onConnectionState?.('connecting')

  let room: Room<RoomStateSchema>
  let joinClaim: RoomJoinClaimResponse | null = null
  const seenRemoteBoltIds = new Set<string>()
  const handleRemoteBolt = (bolt: RoomBoltPayload) => {
    const remoteBolt = remoteBoltFromRoomBolt(bolt, room.sessionId)
    if (!remoteBolt || seenRemoteBoltIds.has(remoteBolt.id)) return
    seenRemoteBoltIds.add(remoteBolt.id)
    notifyRemoteBolt(remoteBolt)
  }
  try {
    joinClaim = await fetchRoomJoinClaim(args.worldId)
    const joinOptions = {
      worldId: args.worldId,
      playerId: args.playerId,
      userId: joinClaim?.userId || args.userId,
      joinClaim: joinClaim?.claim,
      displayName: args.displayName,
      avatarUrl: args.avatarUrl,
      profileAvatarUrl: args.profileAvatarUrl,
      color: args.color,
      pvpEnabled: joinClaim?.pvpEnabled === true || args.pvpEnabled === true,
      maxHp: typeof args.maxHp === 'number' ? args.maxHp : undefined,
      mana: typeof args.mana === 'number' ? args.mana : undefined,
      maxMana: typeof args.maxMana === 'number' ? args.maxMana : undefined,
      // The revision this page loaded the world at: the room sends no second copy of it (join-snapshot.ts).
      knownRevision: loadedWorldRevision(args.worldId),
    }
    room = await joinSameRoomFirst<Room<RoomStateSchema>>({
      remembered: rememberedRoom(args.worldId),
      reconnect: token => client.reconnect<RoomStateSchema>(token),
      joinById: roomId => client.joinById<RoomStateSchema>(roomId, joinOptions),
      joinOrCreate: () => client.joinOrCreate<RoomStateSchema>('world', joinOptions),
    })
    rememberRoom(args.worldId, room)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (isWorldDeletedError(error)) { worldDeleted(); throw error }
    console.error('[oasis-room] joinOrCreate failed', message)
    args.onConnectionState?.('error', message)
    throw error
  }

  log('joined room', room.roomId, 'sessionId=', room.sessionId)
  guardRoomSend(room)
  args.onConnectionState?.('connected')

  const emit = () => {
    const state = room.state as RoomStateSchema | undefined
    if (!state?.players) {
      args.onPlayersChanged([], 0)
      return
    }
    const players: MultiplayerRoomPlayer[] = []
    // Also build a PvP snapshot that includes the local player (HUD needs
    // its own HP/mana/alive flags from the room when in a PvP world).
    const pvpPlayers: PvpPlayerSnapshot[] = []
    let seat = 0
    state.players.forEach((player: RoomPlayerSchema, sessionId: string) => {
      if (sessionId !== room.sessionId) {
        players.push(snapshotPlayer(sessionId, player))
      } else {
        seat = player.seat || 0
      }
      pvpPlayers.push({
        sessionId,
        playerId: player.playerId,
        displayName: player.displayName,
        hp: typeof player.hp === 'number' ? player.hp : 100,
        maxHp: typeof player.maxHp === 'number' ? player.maxHp : 100,
        mana: typeof player.mana === 'number' ? player.mana : 20,
        maxMana: typeof player.maxMana === 'number' ? player.maxMana : 20,
        alive: player.alive !== false,
        respawnAt: typeof player.respawnAt === 'number' ? player.respawnAt : 0,
        lastKilledBy: typeof player.lastKilledBy === 'string' ? player.lastKilledBy : '',
        position: [player.x, player.y, player.z],
      })
    })
    log('state change, peers=', players.length, 'total=', state.players.size)
    args.onPlayersChanged(players, seat)
    notifyPlayerState(pvpPlayers)
  }

  room.onStateChange((_state) => {
    emit()
  })

  emit()

  // ─═̷─ PvP wiring ─═̷─
  room.onMessage('cast', (payload: RoomBoltPayload) => {
    try { handleRemoteBolt(payload) } catch (err) {
      if (DEBUG) console.warn('[oasis-room] cast handler threw', err)
    }
  })

  // Hook the colyseus.js bolts array so peers see remote casts. The onAdd
  // callback is wrapped in a try because schema-callbacks expose different
  // shapes between colyseus.js versions; we tolerate either.
  try {
    const stateForBolts = room.state as RoomStateSchema | undefined
    const bolts = stateForBolts?.bolts
    if (bolts && typeof bolts.onAdd === 'function') {
      bolts.onAdd((bolt: RoomBoltSchema) => {
        handleRemoteBolt(bolt)
      })
    }
  } catch (err) {
    if (DEBUG) console.warn('[oasis-room] bolts.onAdd hookup failed', err)
  }

  room.onMessage('death', (payload: PvpDeathEvent) => {
    try { notifyDeath(payload) } catch (err) {
      if (DEBUG) console.warn('[oasis-room] death handler threw', err)
    }
  })
  room.onMessage('respawn', (payload: PvpRespawnEvent) => {
    try { notifyRespawn(payload) } catch (err) {
      if (DEBUG) console.warn('[oasis-room] respawn handler threw', err)
    }
  })
  room.onMessage('hit', (payload: PvpPlayerHitEvent) => {
    try { notifyPlayerHit(payload) } catch (err) {
      if (DEBUG) console.warn('[oasis-room] hit handler threw', err)
    }
  })
  room.onMessage('hitAward', (payload: PvpHitAwardEvent) => {
    try { notifyHitAward(payload) } catch (err) {
      if (DEBUG) console.warn('[oasis-room] hitAward handler threw', err)
    }
  })

  setPvpSender({
    localSessionId: room.sessionId,
    // Read live: the room's flag can arrive with a later state patch than the join.
    get pvpEnabled() {
      return args.pvpEnabled === true || (room.state as RoomStateSchema | undefined)?.pvpEnabled === true
    },
    sendStandUp: () => {
      try { room.send('standUp') } catch (err) {
        if (DEBUG) console.warn('[oasis-room] sendStandUp failed', err)
      }
    },
    sendShot: payload => {
      try { room.send('shot', payload) } catch (err) {
        if (DEBUG) console.warn('[oasis-room] sendShot failed', err)
      }
    },
    sendCast: payload => {
      try { room.send('cast', payload) } catch (err) {
        if (DEBUG) console.warn('[oasis-room] sendCast failed', err)
      }
    },
    sendReportHit: payload => {
      try { room.send('reportHit', payload) } catch (err) {
        if (DEBUG) console.warn('[oasis-room] sendReportHit failed', err)
      }
    },
    sendVitals: payload => {
      try { room.send('vitals', payload) } catch (err) {
        if (DEBUG) console.warn('[oasis-room] sendVitals failed', err)
      }
    },
  })

  if (args.onMutation) {
    room.onMessage('mutation', (payload: unknown) => {
      try {
        args.onMutation?.(payload)
      } catch (error) {
        if (DEBUG) console.warn('[oasis-room] onMutation handler threw', error)
      }
    })
  }

  room.onMessage('roomOverflow', (payload: unknown) => {
    const info = payload as { fullRoomPlayers?: unknown; othersHere?: unknown }
    if (typeof info?.fullRoomPlayers !== 'number' || typeof info.othersHere !== 'number') return
    try { args.onRoomOverflow?.({ fullRoomPlayers: info.fullRoomPlayers, othersHere: info.othersHere }) } catch { /* the notice is a courtesy */ }
  })

  room.onMessage('worldDeleted', worldDeleted)

  room.onMessage('chat', (payload: unknown) => {
    const message = payload as MultiplayerRoomChatMessage
    if (!message || typeof message.text !== 'string' || message.worldId !== args.worldId) return
    try {
      args.onChat?.(message)
    } catch (error) {
      if (DEBUG) console.warn('[oasis-room] onChat handler threw', error)
    }
  })

  const pendingCommands = new Map<string, {
    resolve: (event: WorldEventEnvelope) => void
    reject: (error: Error) => void
    timeout: ReturnType<typeof setTimeout>
  }>()

  const rejectPendingCommands = (message: string) => {
    for (const [commandId, pending] of pendingCommands.entries()) {
      clearTimeout(pending.timeout)
      pending.reject(new Error(`${message}: ${commandId}`))
    }
    pendingCommands.clear()
  }

  const settleCommand = (event: WorldEventEnvelope) => {
    const commandId = event.commandId
    if (!commandId) return
    const pending = pendingCommands.get(commandId)
    if (!pending) return
    clearTimeout(pending.timeout)
    pendingCommands.delete(commandId)
    pending.resolve(event)
  }

  room.onMessage('worldEvent', (payload: unknown) => {
    const event = payload as WorldEventEnvelope
    settleCommand(event)
    try {
      args.onWorldEvent?.(event)
    } catch (error) {
      if (DEBUG) console.warn('[oasis-room] onWorldEvent handler threw', error)
    }
  })

  room.onMessage('worldSnapshot', (payload: unknown) => {
    const snapshot = payload as MultiplayerRoomWorldSnapshot
    if (!snapshot || snapshot.worldId !== args.worldId || !snapshot.state) return
    try {
      args.onWorldSnapshot?.(snapshot)
    } catch (error) {
      if (DEBUG) console.warn('[oasis-room] onWorldSnapshot handler threw', error)
    }
  })

  room.onLeave((code: number) => {
    log('room left, code=', code)
    rejectPendingCommands(`room left (${code})`)
    if (code === WORLD_DELETED_CODE) worldDeleted()
    args.onConnectionState?.('closed', String(code))
  })

  // colyseus.js Room.onError signature varies by version; use unknown to stay portable.
  ;(room.onError as unknown as (cb: (...errArgs: unknown[]) => void) => void)((...errArgs: unknown[]) => {
    const detail = errArgs.map(item => (typeof item === 'string' ? item : JSON.stringify(item))).join(':')
    console.error('[oasis-room] room error', detail)
    rejectPendingCommands(`room error ${detail}`)
    args.onConnectionState?.('error', detail)
  })

  return {
    sessionId: room.sessionId,
    roomId: room.roomId,
    userId: joinClaim?.userId || args.userId,
    canWrite: joinClaim ? joinClaim.canWrite === true : true,
    sendInput(input: MultiplayerRoomInput): void {
      try {
        room.send('input', input)
      } catch (error) {
        if (DEBUG) console.warn('[oasis-room] sendInput failed', error)
      }
    },
    sendChat(input: MultiplayerRoomChatInput): void {
      try {
        room.send('chat', input)
      } catch (error) {
        if (DEBUG) console.warn('[oasis-room] sendChat failed', error)
      }
    },
    sendMutation(payload: unknown): void {
      try {
        room.send('mutation', payload)
      } catch (error) {
        if (DEBUG) console.warn('[oasis-room] sendMutation failed', error)
      }
    },
    sendCommand(command: WorldCommandEnvelope): Promise<WorldEventEnvelope> {
      return new Promise((resolve, reject) => {
        const commandId = command.id
        if (!commandId) {
          reject(new Error('command id required'))
          return
        }
        const previous = pendingCommands.get(commandId)
        if (previous) {
          clearTimeout(previous.timeout)
          previous.reject(new Error(`superseded pending command: ${commandId}`))
        }
        const timeout = setTimeout(() => {
          pendingCommands.delete(commandId)
          reject(new Error(`command ack timeout: ${commandId}`))
        }, COMMAND_ACK_TIMEOUT_MS)
        pendingCommands.set(commandId, { resolve, reject, timeout })
        try {
          room.send('command', command)
        } catch (error) {
          clearTimeout(timeout)
          pendingCommands.delete(commandId)
          reject(error instanceof Error ? error : new Error(String(error)))
          if (DEBUG) console.warn('[oasis-room] sendCommand failed', error)
        }
      })
    },
    sendProfile(profile: MultiplayerRoomProfile): void {
      try {
        room.send('profile', profile)
      } catch (error) {
        if (DEBUG) console.warn('[oasis-room] sendProfile failed', error)
      }
    },
    sendVitals(vitals: PvpVitalsPayload): void {
      try {
        room.send('vitals', vitals)
      } catch (error) {
        if (DEBUG) console.warn('[oasis-room] sendVitals failed', error)
      }
    },
    async dispose(): Promise<void> {
      log('disposing room connection')
      setPvpSender(null)
      rejectPendingCommands('room disposed')
      try {
        await room.leave(true)
      } catch {
        // already closed
      }
    },
  }
}
