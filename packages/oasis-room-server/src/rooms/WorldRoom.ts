import { Room, ServerError, matchMaker, type AuthContext, type Client } from '@colyseus/core'
import { acceptPulse, beamHit, LIGHTNING, validBeamStart } from '../lightning.js'
import { ActiveBolt, PlayerState, WorldRoomState } from '../schema/RoomSchema.js'
import {
  fallbackRoomAccess,
  isHostedRoomServer,
  shouldRequireRoomJoinClaim,
  verifyRoomJoinClaim,
  type RoomAccess,
} from '../room-join-claim.js'
import {
  recordWorldCommand,
  recordWorldMutation,
  recordWorldRoomCreated,
  rosterDropRoom,
  rosterRemove,
  rosterUpsert,
} from '../world-roster.js'
import { applyRoomWorldCommand, sanitizeWorldSpawn } from '../world-reducer.js'
import { joinerNeedsSnapshot } from '../join-snapshot.js'
import { HeldSeats } from '../held-seats.js'
import { WORLD_DELETED, WORLD_DELETED_CODE, markWorldDeleted, worldWasDeleted } from '../deleted-worlds.js'
import { freeRoomNumber, takeRoomNumber } from '../room-numbers.js'
import { COPY_FULL, COPY_FULL_CODE, claimCopyRoom, copyNumberOf, maxClientsForWorld, readCommonsCopies, readCommonsMaxClients, releaseCopyRoom } from '../commons-copies.js'
import { freeSeatNumber } from '../seat-number.js'
import { RoomMinuteStats, minuteStartOf, statsWorldName, writeRoomMinute } from '../room-stats.js'
import { seatReservationSeconds } from '../seat-reservation.js'
import { PendingSeats, TOO_MANY_PENDING, TOO_MANY_PENDING_CODE, matchmakeAddress } from '../pending-seats.js'
import { GrabLeaseTable, lightUpdateTouchesPosition, sanitizeGrabPayload, type ReleasedGrab } from '../grab-leases.js'

const COMMONS_COPIES = readCommonsCopies()
const COMMONS_MAX_CLIENTS = readCommonsMaxClients()
const SEAT_RESERVATION_S = seatReservationSeconds(process.env.OASIS_ROOM_SEAT_RESERVATION_S)
/** Matchmade seats not yet taken, per visitor and address (pending-seats.ts). */
const PENDING_SEATS = new PendingSeats(SEAT_RESERVATION_S * 1000)

/** Who is matchmaking: the signed claim's user on the hosted Oasis (no valid claim: refused before any seat is held). */
function matchmakingVisitor(options: JoinOptions): string {
  const worldId = sanitizeWorldId(options?.worldId)
  if (shouldRequireRoomJoinClaim()) return verifyRoomJoinClaim(options?.joinClaim, worldId).userId
  if (options?.joinClaim) {
    try { return verifyRoomJoinClaim(options.joinClaim, worldId).userId } catch { /* the room ignores it too */ }
  }
  return fallbackRoomAccess({ userId: options?.userId }).userId
}

interface JoinOptions {
  /** Set by onAuth only (whatever a client sends is overwritten): the matchmake's pending entry (pending-seats.ts). */
  pendingSeat?: string
  worldId?: string
  playerId?: string
  userId?: string
  joinClaim?: string
  displayName?: string
  avatarUrl?: string
  profileAvatarUrl?: string
  color?: string
  // PvP join params — client passes its own progression-computed max values.
  // First join seeds pvpEnabled, and later true joins can promote it if the
  // browser joined before the world registry finished hydrating.
  pvpEnabled?: boolean
  maxHp?: number
  mana?: number
  maxMana?: number
  /** The world revision the page loaded over HTTP (join-snapshot.ts): equal or newer, it needs no snapshot. */
  knownRevision?: number
}

interface CastMessage {
  spell?: string         // 'firebolt' | 'lightning-bolt' | 'ice-bolt'
  design?: string        // 'A' | 'B' | 'C' | 'D'
  ox?: number; oy?: number; oz?: number
  /** VR controller tip. All three present, or none. */
  hx?: number; hy?: number; hz?: number
  dx?: number; dy?: number; dz?: number
  speed?: number
  damage?: number
  seed?: number
  /** Client-generated id; server reuses it as the bolt id so no roundtrip needed. */
  clientPredictionId?: string
}

interface ReportHitMessage {
  /** boltId == casting client's clientPredictionId. */
  boltId?: string
  /** Victim's Colyseus sessionId (not playerId). */
  victimSessionId?: string
  /** Where it struck (world), for the gore; checked against the victim's position. */
  x?: number; y?: number; z?: number
}

/** A machine-gun round that hit a player (party rules only: hitscan, no bolt to check against). */
interface ShotMessage {
  victimSessionId?: string
  x?: number; y?: number; z?: number
}

interface InputMessage {
  x?: number
  y?: number
  z?: number
  yaw?: number
  vx?: number
  vz?: number
  animState?: string
}

interface ProfileMessage {
  avatarUrl?: string
  profileAvatarUrl?: string
  displayName?: string
  color?: string
}

interface VitalsMessage {
  hp?: number
  maxHp?: number
  mana?: number
  maxMana?: number
}

interface ChatMessage {
  id?: unknown
  text?: unknown
}

const DEFAULT_MAX_PLAYERS_PER_WORLD = 64
const MAX_CONFIGURABLE_PLAYERS_PER_WORLD = 256
const SIM_HZ = 30
/** A dropped connection's seat and avatar are held this long for its page to come back to the same room. */
const RECONNECT_SECONDS = 20
// Patches to the room's people (Hacker's 100-visitor run on the deployed Oasis, 28 Nov: about 2,600 messages per
// visitor a minute with everyone standing still, the box's 4 cores saturated). 15 a second is plenty under the
// page's 120 ms render delay; OASIS_ROOM_PATCH_HZ changes it (5 to 30).
const PATCH_HZ = clampPatchHz(process.env.OASIS_ROOM_PATCH_HZ)

/** One visitor alone: their own server-made changes (respawn, stand-up) still arrive within a second. */
const LONE_PATCH_MS = 1000

function clampPatchHz(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) && n >= 5 && n <= 30 ? Math.round(n) : 15
}

/** Did a moved value really change? Positions and turns within a hair count as the same. */
function differs(a: number, b: number, epsilon: number): boolean {
  return Math.abs(a - b) > epsilon
}
// Mutation passthrough is unauthenticated by design (no auth yet) — bound
// the abuse surface explicitly. A malicious WS client could otherwise flood
// every peer with megabyte-sized payloads.
const MUTATION_MAX_BYTES = 16 * 1024  // 16 KiB per mutation envelope
const MUTATION_TOKENS_PER_SEC = 30    // 30 mutation broadcasts/sec sustained
const MUTATION_BURST = 60             // allow short bursts for drag streams
const WORLD_COMMAND_MAX_BYTES = 16 * 1024
const CHAT_MAX_TEXT_CHARS = 280
const CHAT_MAX_BYTES = 1024
const COMMAND_EVENT_RING_MAX = 256
const CHECKPOINT_INTERVAL_MS = 5_000
const CHECKPOINT_EVENT_THRESHOLD = 100
const INTERNAL_CHECKPOINT_TIMEOUT_MS = 15_000
const WORLD_MUTATION_KINDS = new Set([
  'object_added',
  'object_updated',
  'object_removed',
  'object_transformed',
  'object_grab',
  'crafted_scene_added',
  'crafted_scene_updated',
  'portal_added',
  'spatial_web_added',
  'spatial_web_updated',
  'spatial_web_value_set',
  'agent_window_added',
  'agent_avatar_added',
  'placement_vfx',
  'sky_changed',
  'spawn_changed',
  'ground_changed',
  'ground_painted',
  'ground_tile_erased',
  'ground_tiles_cleared',
  'terrain_brushed',
  'terrain_reset',
  'behavior_updated',
  'light_added',
  'light_removed',
  'light_updated',
  'stroke_started',
  'stroke_pointed',
  'stroke_ended',
  'stroke_updated',
  'stroke_removed',
  'text3d_added',
  'text3d_removed',
  'text3d_updated',
])
const WORLD_COMMAND_KINDS = new Set([
  'object.add',
  'object.update',
  'object.remove',
  'object.transform',
  'object.behavior.update',
  'crafted.add',
  'crafted.update',
  'crafted.remove',
  'portal.add',
  'portal.update',
  'portal.remove',
  'spatial.add',
  'spatial.update',
  'spatial.remove',
  'spatial.value.set',
  'ground.setPreset',
  'ground.paint',
  'ground.tile.erase',
  'ground.tiles.clear',
  'terrain.brush',
  'terrain.reset',
  'light.add',
  'light.update',
  'light.remove',
  'sky.set',
  'spawn.set',
  'stroke.start',
  'stroke.point',
  'stroke.end',
  'stroke.update',
  'stroke.remove',
  'text3d.add',
  'text3d.update',
  'text3d.remove',
  'agent.window.add',
  'agent.window.update',
  'agent.window.remove',
  'agent.avatar.add',
  'agent.avatar.update',
  'agent.avatar.remove',
  'media.playback.set',
  'placement.vfx',
  'object.grab',
])
const WORLD_LIGHT_TYPES = new Set(['point', 'spot', 'directional', 'ambient', 'hemisphere', 'environment'])
const TRANSIENT_WORLD_COMMAND_KINDS = new Set([
  'placement.vfx',
  'object.grab',
  'stroke.start',
  'stroke.point',
])

// PvP combat constants
const RESPAWN_DELAY_MS = 5000
/**
 * Party rules (OASIS_ROOM_PARTY_COMBAT=1, set by scripts/party-server.mjs; off everywhere else):
 * combat is on in every world of the room, casts cost no mana here (the page keeps its own), every
 * landed hit is broadcast to the whole room ('hit': gore and the flinch on every screen), a lethal
 * hit knocks the player down for PARTY_DOWN_MS and they get up where they fell with full HP (no
 * death screen, no teleport), and machine-gun rounds arrive as 'shot'.
 */
const PARTY_COMBAT = process.env.OASIS_ROOM_PARTY_COMBAT === '1'
const PARTY_DOWN_MS = 6000
/** The soonest a knocked-down player may get up on their own key (party rules). */
const STAND_UP_AFTER_MS = 1000
const SHOT_DAMAGE = 8
const SHOT_TOKENS_PER_SEC = 14
const SHOT_BURST = 8
const SHOT_MAX_DISTANCE_M = 95
/** A claimed hit point further than this from the victim's chest is replaced by the chest. */
const HIT_POINT_SLACK_M = 2
/** Chest height above a player's feet (the page's hit sphere centre). */
const CHEST_HEIGHT_M = 0.7
/** How long the room keeps an ActiveBolt around for reportHit reference.
 *  Matches client-side BOLT_DEFAULT_TTL_S (~2.5s) plus a network-jitter pad.
 *  After this, the bolt is retired and any reportHit referencing it is rejected. */
const BOLT_TTL_MS = 3500
/** Max casts/sec per player; the casting client also rate-limits via cooldown
 *  but we double-check server-side to deny modified clients spamming. */
const CAST_TOKENS_PER_SEC = 4
const CAST_BURST = 6
/** Tolerance window for reportHit timestamp vs server-side bolt age. Casual
 *  PvP standard is 50-100ms; we pick 150ms to favour cooperative clients on
 *  shaky home wifi over strict anti-cheat. */
const HIT_REPORT_TOLERANCE_MS = 150
/** Max distance from caster origin a hit can claim; rejects "I hit you from
 *  across the map" lies that survive timestamp validation. */
const MAX_HIT_DISTANCE_M = 80

function resolveInternalOasisBaseUrl(): string {
  return (process.env.OASIS_WEB_INTERNAL_URL || process.env.OASIS_INTERNAL_URL || 'http://127.0.0.1:4516').replace(/\/+$/, '')
}

export function resolveInternalCommandSecret(): string {
  const secret = process.env.OASIS_ROOM_INTERNAL_SECRET || process.env.OASIS_ROOM_SIGNING_KEY || process.env.RELAY_SIGNING_KEY
  if (secret) return secret
  if (isHostedRoomServer()) throw new Error('OASIS_ROOM_INTERNAL_SECRET or RELAY_SIGNING_KEY is required in hosted mode')
  return 'oasis-room-dev-key-do-not-use-in-production'
}

function sanitizeWorldId(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.trim().replace(/[^a-zA-Z0-9_:.-]/g, '').slice(0, 96)
}

function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.floor(n)))
}

function resolveMaxClients(): number {
  return clampInteger(
    process.env.OASIS_ROOM_MAX_CLIENTS,
    DEFAULT_MAX_PLAYERS_PER_WORLD,
    1,
    MAX_CONFIGURABLE_PLAYERS_PER_WORLD,
  )
}

function sanitizePlayerId(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  return value.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96) || fallback
}

function sanitizeText(value: unknown, fallback: string, max = 32): string {
  if (typeof value !== 'string') return fallback
  return value.replace(/\s+/g, ' ').trim().slice(0, max) || fallback
}

function clampPos(value: unknown, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(-500, Math.min(500, n))
}

/** A VR tip counts only within 1 m of the bolt's start. The lead is 0.75 m at most. Further away, or not a point: no hand. */
export function vrHandBesideStart(hx: unknown, hy: unknown, hz: unknown, ox: number, oy: number, oz: number): [number, number, number] | null {
  if (typeof hx !== 'number' || typeof hy !== 'number' || typeof hz !== 'number') return null
  if (!Number.isFinite(hx) || !Number.isFinite(hy) || !Number.isFinite(hz)) return null
  if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz)) return null
  const dx = hx - ox, dy = hy - oy, dz = hz - oz
  if (dx * dx + dy * dy + dz * dz > 1) return null
  return [clampPos(hx, ox), clampPos(hy, oy), clampPos(hz, oz)]
}

function clampVel(value: unknown, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(-50, Math.min(50, n))
}

// Wrapped into -PI..PI, never clamped: a walker's facing keeps adding turns (circling with W held), and a clamp at
// +-4 PI froze every other screen's copy of them facing one way, running backwards (the owner and Yuri, 16 Dec).
function clampYaw(value: unknown, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.atan2(Math.sin(n), Math.cos(n))
}

function clampHp(value: unknown, fallback: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(1, Math.min(10_000, Math.floor(n)))
}

function clampResource(value: unknown, fallback: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(0, Math.min(max, Math.floor(n)))
}

function clampSpell(value: unknown): string | null {
  if (typeof value !== 'string') return null
  if (value === 'firebolt' || value === 'lightning-bolt' || value === 'ice-bolt') return value
  return null
}

function clampDesignLetter(value: unknown): string {
  if (typeof value !== 'string') return 'A'
  const upper = value.toUpperCase()
  if (upper === 'A' || upper === 'B' || upper === 'C' || upper === 'D') return upper
  return 'A'
}

function clampId(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function hasString(record: Record<string, unknown>, key: string): boolean {
  return typeof record[key] === 'string' && (record[key] as string).trim().length > 0
}

function hasNumber(record: Record<string, unknown>, key: string): boolean {
  return Number.isFinite(Number(record[key]))
}

function isVec3(value: unknown): value is [number, number, number] {
  return Array.isArray(value)
    && value.length === 3
    && value.every(item => Number.isFinite(Number(item)))
}

function isSpatialValue(value: unknown): boolean {
  return value === null
    || typeof value === 'string'
    || typeof value === 'number'
    || typeof value === 'boolean'
    || (Array.isArray(value) && value.every(item => typeof item === 'string'))
}

function isPositiveScale(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0
  return isVec3(value) && value.every(item => Number(item) > 0)
}

function validateCatalogPlacement(value: unknown): string | null {
  if (!isRecord(value)) return 'object.add missing object'
  if (!hasString(value, 'id')) return 'object.add missing object.id'
  if (!hasString(value, 'catalogId')) return 'object.add missing object.catalogId'
  if (!hasString(value, 'name')) return 'object.add missing object.name'
  if (!isVec3(value.position)) return 'object.add invalid object.position'
  return isPositiveScale(value.scale) ? null : 'object.add invalid object.scale'
}

function validateWorldLight(value: unknown): string | null {
  if (!isRecord(value)) return 'light.add missing light'
  if (!hasString(value, 'id')) return 'light.add missing light.id'
  if (typeof value.type !== 'string' || !WORLD_LIGHT_TYPES.has(value.type)) return 'light.add invalid light.type'
  if (!hasNumber(value, 'intensity')) return 'light.add invalid light.intensity'
  if (!isVec3(value.position)) return 'light.add invalid light.position'
  if (value.target !== undefined && !isVec3(value.target)) return 'light.add invalid light.target'
  return null
}

function validateCommandPayloadShape(kind: string, payload: unknown): string | null {
  if (!isRecord(payload)) return 'command payload must be an object'

  if (kind.endsWith('.remove')) {
    return hasString(payload, 'id') ? null : 'remove command missing id'
  }
  if (kind.endsWith('.update')) {
    if (!hasString(payload, 'id')) return 'update command missing id'
    return isRecord(payload.updates) ? null : 'update command missing updates object'
  }

  switch (kind) {
    case 'object.add':
      return validateCatalogPlacement(payload.object)
    case 'object.transform':
      if (!hasString(payload, 'id')) return 'object.transform missing id'
      if (payload.position !== undefined && !isVec3(payload.position)) return 'object.transform invalid position'
      if (payload.rotation !== undefined && !isVec3(payload.rotation)) return 'object.transform invalid rotation'
      if (payload.scale !== undefined && !isPositiveScale(payload.scale)) return 'object.transform invalid scale'
      return null
    case 'object.behavior.update':
      if (!hasString(payload, 'id')) return 'object.behavior.update missing id'
      return isRecord(payload.updates) ? null : 'object.behavior.update missing updates object'
    case 'crafted.add':
      return isRecord(payload.scene) && hasString(payload.scene, 'id') ? null : 'crafted.add missing scene.id'
    case 'portal.add':
      return isRecord(payload.gate) && hasString(payload.gate, 'id') ? null : 'portal.add missing gate.id'
    case 'spatial.add':
      return isRecord(payload.object) && hasString(payload.object, 'id') ? null : 'spatial.add missing object.id'
    case 'spatial.value.set':
      if (!hasString(payload, 'id')) return 'spatial.value.set missing id'
      return isSpatialValue(payload.value) ? null : 'spatial.value.set invalid value'
    case 'ground.setPreset':
      return hasString(payload, 'groundPresetId') ? null : 'ground.setPreset missing groundPresetId'
    case 'ground.paint':
      if (!hasNumber(payload, 'cx') || !hasNumber(payload, 'cz')) return 'ground.paint missing coordinates'
      if (payload.size !== undefined && !Number.isFinite(Number((payload as Record<string, unknown>).size))) return 'ground.paint invalid size'
      if (payload.stretch !== undefined && !Number.isFinite(Number((payload as Record<string, unknown>).stretch))) return 'ground.paint invalid stretch'
      return hasString(payload, 'presetId') ? null : 'ground.paint missing presetId'
    case 'ground.tile.erase':
      return hasNumber(payload, 'x') && hasNumber(payload, 'z') ? null : 'ground.tile.erase missing coordinates'
    case 'ground.tiles.clear':
    case 'terrain.reset':
      return null
    case 'terrain.brush':
      if (!hasNumber(payload, 'x') || !hasNumber(payload, 'z')) return 'terrain.brush missing coordinates'
      if (!hasNumber(payload, 'radius') || !hasNumber(payload, 'intensity') || !hasNumber(payload, 'deltaSeconds')) return 'terrain.brush missing numeric brush params'
      return payload.direction === 'up' || payload.direction === 'down' ? null : 'terrain.brush invalid direction'
    case 'light.add':
      return validateWorldLight(payload.light)
    case 'sky.set':
      return hasString(payload, 'skyBackgroundId') ? null : 'sky.set missing skyBackgroundId'
    case 'spawn.set':
      if (!('spawn' in payload)) return 'spawn.set missing spawn'
      return payload.spawn === null || sanitizeWorldSpawn(payload.spawn) !== null ? null : 'spawn.set invalid spawn'
    case 'stroke.start':
      if (!hasString(payload, 'strokeId') || !hasString(payload, 'authorId')) return 'stroke.start missing id/author'
      return isRecord(payload.style) ? null : 'stroke.start missing style'
    case 'stroke.point':
      if (!hasString(payload, 'strokeId')) return 'stroke.point missing strokeId'
      return isVec3(payload.point) ? null : 'stroke.point invalid point'
    case 'stroke.end':
      if (!hasString(payload, 'strokeId')) return 'stroke.end missing strokeId'
      return isRecord(payload.finalStroke) && hasString(payload.finalStroke, 'id') ? null : 'stroke.end missing finalStroke.id'
    case 'text3d.add':
      return isRecord(payload.object) && hasString(payload.object, 'id') ? null : 'text3d.add missing object.id'
    case 'agent.window.add':
      return isRecord(payload.window) && hasString(payload.window, 'id') ? null : 'agent.window.add missing window.id'
    case 'agent.avatar.add':
      return isRecord(payload.avatar) && hasString(payload.avatar, 'id') ? null : 'agent.avatar.add missing avatar.id'
    case 'media.playback.set':
      if (!hasString(payload, 'objectId')) return 'media.playback.set missing objectId'
      if (payload.playbackScope !== 'shared' && payload.playbackScope !== 'local') return 'media.playback.set invalid playbackScope'
      return payload.state === 'playing' || payload.state === 'paused' || payload.state === 'stopped' ? null : 'media.playback.set invalid state'
    case 'placement.vfx':
      return isVec3(payload.position) ? null : 'placement.vfx invalid position'
    case 'object.grab':
      return sanitizeGrabPayload(payload) ? null : 'object.grab invalid payload'
    default:
      return null
  }
}

function validateRoomScopedCommand(kind: string, payload: unknown): string | null {
  if (!isRecord(payload)) return null
  if (kind === 'spatial.value.set') {
    const scope = payload.stateScope
    if (scope === 'session' || scope === 'actor') {
      return 'spatial.value.set is not room-scoped'
    }
  }
  if (kind === 'media.playback.set' && payload.playbackScope === 'local') {
    return 'media.playback.set local playback is not room-scoped'
  }
  return null
}

interface MutationBucket {
  tokens: number
  lastRefillAt: number
}

interface CastBucket {
  tokens: number
  lastRefillAt: number
}

const ROOM_NO_AGENTS = process.env.OASIS_ROOM_NO_AGENTS === '1'

/** On the deployed Oasis, an address a visitor's browser would fetch must point at this site (or be a data: image,
 *  which fetches nothing). Merge Goat, 28 Nov: no outside body, model or picture loaded into everyone's browser. */
function staysOnThisSite(raw: string): boolean {
  const s = raw.trim()
  if (!s) return true
  if (/^data:image\//i.test(s)) return true
  // A value that starts with a scheme is never this site: "http:evil.example/x" resolves as a relative path here,
  // but a browser on https reads it as another host (Merge Goat, 28 Nov).
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return false
  try {
    return new URL(s, 'http://oasis.invalid/').origin === 'http://oasis.invalid'
  } catch {
    return false
  }
}
const ADDRESS_KEY = /(Url|Path|url)$|^(model|avatar)$/
/** An avatar address from a visitor: kept when it stays on this site; otherwise empty (the default body). */
function siteAddress(raw: string): string {
  const s = raw.trim().slice(0, 500)
  return !ROOM_NO_AGENTS || staysOnThisSite(s) ? s : ''
}
/** In a deployment with no agents: a world change that carries a page address, a script, or an object action that
 *  runs on F (HTML overlay, API call) never enters a world through the room (Merge Goat, 28 Nov). */
function carriesUnsafeWorldContent(payload: unknown): boolean {
  let text = ''
  try { text = JSON.stringify(payload) } catch { return true }
  if (/"surfaceUrl"\s*:|javascript\s*:|"type"\s*:\s*"(html_overlay|api_call|external_url)"/i.test(text)) return true
  // Nothing may send a visitor or what they type somewhere else: no outside portal, no webhook or Google Form, and a
  // form posts only to /api/spatial-web/ (Anorak, 28 Nov).
  if (/"(webhookUrl|responseUrl|formUrl|returnUrl)"\s*:\s*"[^"]/.test(text)) return true
  if (/"destination"\s*:\s*\{[^}]*"type"\s*:\s*"(?!local")/.test(text)) return true
  return endpointLeaves(payload, 0)
}

/** A form endpoint is judged where it really points (./, ../ and %2e worked out): only /api/spatial-web/ here. */
function endpointLeaves(value: unknown, depth: number): boolean {
  if (depth > 64) return true
  if (Array.isArray(value)) return value.some((v) => endpointLeaves(v, depth + 1))
  if (!value || typeof value !== 'object') return false
  // Every address a browser would fetch comes from this site only (Merge Goat, 28 Nov): pictures, videos, sounds,
  // models (glbPath), thumbnails, bodies, QR codes; any key ending in Url, Path or url, or named model or avatar.
  for (const [key, field] of Object.entries(value as Record<string, unknown>)) {
    if (typeof field === 'string' && ADDRESS_KEY.test(key) && !staysOnThisSite(field)) return true
  }
  const endpoint = (value as { endpoint?: unknown }).endpoint
  if (typeof endpoint === 'string' && endpoint.trim()) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(endpoint.trim())) return true // a scheme is never this site
    try {
      const url = new URL(endpoint.trim(), 'http://oasis.invalid/')
      if (url.origin !== 'http://oasis.invalid' || /%2e|%2f|%5c/i.test(url.pathname) || !url.pathname.startsWith('/api/spatial-web/')) return true
    } catch {
      return true
    }
  }
  return Object.values(value as Record<string, unknown>).some((v) => endpointLeaves(v, depth + 1))
}

interface WorldCommandMessage {
  id?: unknown
  kind?: unknown
  worldId?: unknown
  actorId?: unknown
  actorDisplayName?: unknown
  clientId?: unknown
  createdAt?: unknown
  payload?: unknown
}

interface WorldEventMessage {
  id: string
  kind: 'command.accepted' | 'command.rejected'
  worldId: string
  commandId?: string
  actorId?: string
  acceptedAt: string
  revision: number
  error?: string
  command?: unknown
  source?: 'room' | 'http'
  durable?: boolean
}

interface WorldSnapshotMessage {
  worldId: string
  revision: number
  savedAt?: string
  loadedAt: number
  reason: 'join' | 'refresh' | 'command'
  state: unknown
}

export class WorldRoom extends Room<WorldRoomState> {
  override maxClients = resolveMaxClients()
  private readonly playerAccess = new Map<string, RoomAccess>()
  private readonly mutationBuckets = new Map<string, MutationBucket>()
  private readonly beamClocks = new Map<string, { next: number }>()
  private readonly beamHits = new WeakSet<ActiveBolt>()
  private readonly castBuckets = new Map<string, CastBucket>()
  private readonly shotBuckets = new Map<string, CastBucket>()
  private readonly commandEvents = new Map<string, WorldEventMessage>()
  private readonly commandEventRing: WorldEventMessage[] = []
  private worldSnapshot: WorldSnapshotMessage | null = null
  private worldSnapshotPromise: Promise<WorldSnapshotMessage | null> | null = null
  private checkpointTimer: ReturnType<typeof setTimeout> | null = null
  private checkpointInFlightPromise: Promise<void> | null = null
  private checkpointDirtyEvents: WorldEventMessage[] = []
  private checkpointActorUserId = 'local-user'
  private checkpointBaseSavedAt: string | null = null
  private commandQueue: Promise<void> = Promise.resolve()
  private worldRevision = 0
  /** The world of this room was deleted: nothing is taken in or saved any more, everybody is on the way out. */
  private worldDeleted = false
  /** Tracks which (boltId, victimSessionId) pairs have already been
   *  consumed so a hostile client can't repeatedly report the same hit. */
  private readonly consumedHits = new Set<string>()
  /** What each joiner said it loaded (sendWorldSnapshot). */
  private readonly knownRevisions = new Map<string, unknown>()
  /** Server-authoritative grab leases: connection sessionId owns the held object. */
  private readonly grabLeases = new GrabLeaseTable()
  private lastGrabSweepAt = 0

  private broadcastServerGrabReleases(released: readonly ReleasedGrab[]): void {
    const nowIso = new Date().toISOString()
    for (const rel of released) {
      const cmdId = `grab-release-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const releaseCmd: WorldCommandMessage = {
        id: cmdId,
        kind: 'object.grab',
        worldId: this.state.worldId,
        actorId: 'server',
        clientId: '',
        createdAt: nowIso,
        payload: { id: rel.id, holder: rel.holder, active: false },
      }
      this.broadcast('worldEvent', this.makeCommandEvent('command.accepted', releaseCmd, cmdId))
    }
  }

  private resolveJoinAccess(options: JoinOptions, expectedWorldId = this.state.worldId): RoomAccess {
    if (shouldRequireRoomJoinClaim()) {
      return verifyRoomJoinClaim(options.joinClaim, expectedWorldId)
    }
    if (options.joinClaim) {
      try {
        return verifyRoomJoinClaim(options.joinClaim, expectedWorldId)
      } catch (error) {
        console.warn(`[room ${this.roomId}] ignoring invalid optional join claim:`, error instanceof Error ? error.message : String(error))
      }
    }
    return fallbackRoomAccess({ userId: options.userId, pvpEnabled: options.pvpEnabled })
  }

  private async fetchWorldSnapshot(actorUserId: string, reason: WorldSnapshotMessage['reason']): Promise<WorldSnapshotMessage | null> {
    const response = await fetch(`${resolveInternalOasisBaseUrl()}/api/worlds/${encodeURIComponent(this.state.worldId)}`, {
      headers: {
        'x-oasis-room-secret': resolveInternalCommandSecret(),
        'x-oasis-actor-user-id': actorUserId || 'local-user',
      },
    })
    if (!response.ok) return null
    const latestRevision = Number(response.headers.get('x-oasis-world-revision') || 0)
    if (Number.isFinite(latestRevision)) {
      this.worldRevision = Math.max(this.worldRevision, Math.floor(latestRevision))
    }
    const state = await response.json().catch(() => null)
    if (!state || typeof state !== 'object') return null
    const savedAt = typeof (state as { savedAt?: unknown }).savedAt === 'string'
      ? (state as { savedAt: string }).savedAt
      : null
    this.checkpointBaseSavedAt = savedAt
    return this.setWorldSnapshot(state, reason)
  }

  private ensureWorldSnapshot(actorUserId: string, reason: WorldSnapshotMessage['reason']): Promise<WorldSnapshotMessage | null> {
    if (this.worldSnapshot) return Promise.resolve(this.worldSnapshot)
    if (!this.worldSnapshotPromise) {
      this.worldSnapshotPromise = this.fetchWorldSnapshot(actorUserId, reason)
        .catch(error => {
          console.warn(`[room ${this.roomId}] snapshot load failed:`, error instanceof Error ? error.message : String(error))
          return null
        })
        .finally(() => {
          this.worldSnapshotPromise = null
        })
    }
    return this.worldSnapshotPromise
  }

  private setWorldSnapshot(state: unknown, reason: WorldSnapshotMessage['reason']): WorldSnapshotMessage {
    const savedAt = state && typeof state === 'object' && typeof (state as { savedAt?: unknown }).savedAt === 'string'
      ? (state as { savedAt: string }).savedAt
      : undefined
    const snapshot: WorldSnapshotMessage = {
      worldId: this.state.worldId,
      revision: this.worldRevision,
      ...(savedAt ? { savedAt } : {}),
      loadedAt: Date.now(),
      reason,
      state,
    }
    this.worldSnapshot = snapshot
    return snapshot
  }

  private sendWorldSnapshot(client: Client, actorUserId: string, reason: WorldSnapshotMessage['reason']): void {
    // OASIS_ROOM_FRESH_JOIN_SNAPSHOT=1 (off by default; the LAN party server turns it on): a joiner gets the world
    // as saved now, not the copy this room loaded when it started, so changes made beside the room (an agent's MCP
    // tools write the world directly) are not hidden from people who join or reload later. Only when the room has
    // nothing unsaved of its own; otherwise the checkpoint's conflict rebase brings those changes in.
    // The page already has this world (it loaded it over HTTP at this revision or newer, and the room holds nothing
    // unsaved): no snapshot and no fresh read for it (join-snapshot.ts; Perf, 28 Nov).
    if (reason === 'join' && !joinerNeedsSnapshot({
      knownRevision: this.knownRevisions.get(client.sessionId),
      roomRevision: this.worldRevision,
      unsavedEvents: this.checkpointDirtyEvents.length,
      savingNow: Boolean(this.checkpointInFlightPromise),
    })) {
      return
    }
    if (
      reason === 'join'
      && process.env.OASIS_ROOM_FRESH_JOIN_SNAPSHOT === '1'
      && this.worldSnapshot
      && this.checkpointDirtyEvents.length === 0
      && !this.checkpointInFlightPromise
    ) {
      this.worldSnapshot = null
    }
    void this.ensureWorldSnapshot(actorUserId, reason).then(snapshot => {
      if (!snapshot) return
      client.send('worldSnapshot', snapshot)
    })
  }

  /**
   * The world is gone for good: its maker deleted it. Told by the page server (server.ts /world-deleted), or found out
   * by a save or by the question at the start; only ever on the code 'world_not_found', because a world made private
   * answers 'not found' to a reader too. Never from a visitor's message.
   */
  endDeleted(): void {
    if (this.worldDeleted) return
    this.worldDeleted = true
    markWorldDeleted(this.state.worldId)
    if (this.checkpointTimer) clearTimeout(this.checkpointTimer)
    this.checkpointTimer = null
    this.checkpointDirtyEvents = []
    this.worldSnapshot = null
    console.log(`[room ${this.roomId}] its world was deleted: ${this.state.players.size} people sent on, nothing saved`)
    this.broadcast(WORLD_DELETED, { worldId: this.state.worldId })
    // Held seats of dropped connections go with it. A room already closing by itself ignores this.
    void this.disconnect(WORLD_DELETED_CODE)
  }

  /** A pass is only given for a world that stands, so a new room without one was opened with an old pass. */
  private async endIfWorldIsGone(): Promise<void> {
    if (!isHostedRoomServer()) return
    try {
      const response = await fetch(`${resolveInternalOasisBaseUrl()}/api/worlds/${encodeURIComponent(this.state.worldId)}`, {
        headers: { 'x-oasis-room-secret': resolveInternalCommandSecret(), 'x-oasis-room-asks': 'stands' },
        signal: AbortSignal.timeout(INTERNAL_CHECKPOINT_TIMEOUT_MS),
      })
      const body = await response.json().catch(() => null) as { code?: unknown } | null
      if (response.status === 404 && body?.code === 'world_not_found') this.endDeleted()
    } catch { /* not answered: the next save finds it out */ }
  }

  private scheduleCheckpoint(actorUserId: string, event: WorldEventMessage): void {
    if (this.worldDeleted) return
    this.checkpointActorUserId = actorUserId || this.checkpointActorUserId
    this.checkpointDirtyEvents.push(event)
    if (this.checkpointDirtyEvents.length >= CHECKPOINT_EVENT_THRESHOLD) {
      void this.flushCheckpoint('threshold')
      return
    }
    if (this.checkpointTimer) return
    this.checkpointTimer = setTimeout(() => {
      this.checkpointTimer = null
      void this.flushCheckpoint('timer')
    }, CHECKPOINT_INTERVAL_MS)
  }

  private async flushCheckpoint(reason: 'timer' | 'threshold' | 'dispose'): Promise<void> {
    if (this.checkpointInFlightPromise) {
      await this.checkpointInFlightPromise
      if (reason === 'dispose' && this.checkpointDirtyEvents.length > 0) {
        return this.flushCheckpoint(reason)
      }
      return
    }
    this.checkpointInFlightPromise = this.doFlushCheckpoint(reason)
    try {
      await this.checkpointInFlightPromise
    } finally {
      this.checkpointInFlightPromise = null
    }
  }

  private async doFlushCheckpoint(reason: 'timer' | 'threshold' | 'dispose'): Promise<void> {
    const snapshot = this.worldSnapshot
    if (this.worldDeleted || !snapshot || this.checkpointDirtyEvents.length === 0) return
    if (this.checkpointTimer) {
      clearTimeout(this.checkpointTimer)
      this.checkpointTimer = null
    }

    const events = this.checkpointDirtyEvents.splice(0)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), INTERNAL_CHECKPOINT_TIMEOUT_MS)
    try {
      const response = await fetch(`${resolveInternalOasisBaseUrl()}/api/worlds/${encodeURIComponent(this.state.worldId)}`, {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          'x-oasis-room-secret': resolveInternalCommandSecret(),
          'x-oasis-actor-user-id': this.checkpointActorUserId || 'local-user',
          'x-oasis-room-checkpoint': reason,
          ...(this.checkpointBaseSavedAt ? { 'x-oasis-client-loaded-at': this.checkpointBaseSavedAt } : {}),
        },
        body: JSON.stringify({
          state: snapshot.state,
          events,
          baseSavedAt: this.checkpointBaseSavedAt,
          revision: this.worldRevision,
        }),
        signal: controller.signal,
      })
      const body = await response.json().catch(() => null) as {
        ok?: boolean
        savedAt?: string
        serverUpdatedAt?: string
        conflict?: boolean
        eventsSaved?: number
        eventsSkipped?: number
        error?: string
        code?: string
      } | null
      if (response.status === 404 && body?.code === 'world_not_found') this.endDeleted()
      if (this.worldDeleted) return
      if (!response.ok || body?.ok === false) {
        this.checkpointDirtyEvents.unshift(...events)
        if (body?.conflict) {
          await this.rebaseDirtyCommandsAfterCheckpointConflict(this.checkpointActorUserId || 'local-user', body.serverUpdatedAt)
        }
        console.warn(`[room ${this.roomId}] checkpoint failed:`, body?.error || `HTTP ${response.status}`)
        return
      }
      if (body?.savedAt && this.worldSnapshot?.state && typeof this.worldSnapshot.state === 'object') {
        ;(this.worldSnapshot.state as { savedAt?: string }).savedAt = body.savedAt
        this.worldSnapshot.savedAt = body.savedAt
        this.checkpointBaseSavedAt = body.savedAt
      }
      console.log(`[room ${this.roomId}] checkpoint ok reason=${reason} events=${events.length} saved=${body?.eventsSaved ?? '?'} skipped=${body?.eventsSkipped ?? '?'} rev=${this.worldRevision}`)
    } catch (error) {
      if (this.worldDeleted) return
      this.checkpointDirtyEvents.unshift(...events)
      console.warn(`[room ${this.roomId}] checkpoint failed:`, error instanceof Error ? error.message : String(error))
    } finally {
      clearTimeout(timeout)
      if (this.checkpointDirtyEvents.length > 0 && !this.checkpointTimer && reason !== 'dispose') {
        this.checkpointTimer = setTimeout(() => {
          this.checkpointTimer = null
          void this.flushCheckpoint('timer')
        }, CHECKPOINT_INTERVAL_MS)
      }
    }
  }

  private async rebaseDirtyCommandsAfterCheckpointConflict(actorUserId: string, serverUpdatedAt?: string): Promise<void> {
    const dirtyEvents = this.checkpointDirtyEvents.slice()
    if (dirtyEvents.length === 0) return
    this.worldSnapshot = null
    this.worldSnapshotPromise = null
    const snapshot = await this.fetchWorldSnapshot(actorUserId, 'refresh')
    if (!snapshot) return
    let current = snapshot.state
    let changed = false
    for (const event of dirtyEvents) {
      const command = event.command
      if (!command || typeof command !== 'object') continue
      const applied = applyRoomWorldCommand(current, command)
      current = applied.state
      changed = changed || applied.changed
    }
    if (changed) {
      this.setWorldSnapshot(current, 'command')
      console.warn(`[room ${this.roomId}] rebased ${dirtyEvents.length} dirty events after checkpoint conflict${serverUpdatedAt ? ` serverUpdatedAt=${serverUpdatedAt}` : ''}`)
    }
  }

  private enqueueDurableCommandApply<T>(task: () => Promise<T>): Promise<T> {
    const run = this.commandQueue.then(task, task)
    this.commandQueue = run.then(() => undefined, () => undefined)
    return run
  }

  private async applyDurableCommandInOrder(
    commandId: string,
    command: WorldCommandMessage,
    actorUserId: string,
  ): Promise<WorldEventMessage> {
    return this.enqueueDurableCommandApply(async () => {
      if (this.worldDeleted) throw new Error('this world was deleted')
      const duplicate = this.commandEvents.get(commandId)
      if (duplicate) return duplicate

      const snapshot = await this.ensureWorldSnapshot(actorUserId, 'refresh')
      if (this.worldDeleted) throw new Error('this world was deleted')
      if (!snapshot) {
        throw new Error('world snapshot unavailable')
      }

      const applied = applyRoomWorldCommand(snapshot.state, command)
      if (applied.changed) {
        this.worldRevision += 1
        this.setWorldSnapshot(applied.state, 'command')
      }
      const event = this.makeCommandEvent('command.accepted', command, commandId)
      event.revision = this.worldRevision
      event.durable = applied.changed
      if (applied.changed) this.scheduleCheckpoint(actorUserId, event)
      this.rememberCommandEvent(commandId, event)
      return event
    })
  }

  private consumeMutationToken(sessionId: string, now: number): boolean {
    let bucket = this.mutationBuckets.get(sessionId)
    if (!bucket) {
      bucket = { tokens: MUTATION_BURST, lastRefillAt: now }
      this.mutationBuckets.set(sessionId, bucket)
    } else {
      const elapsedSec = (now - bucket.lastRefillAt) / 1000
      if (elapsedSec > 0) {
        bucket.tokens = Math.min(MUTATION_BURST, bucket.tokens + elapsedSec * MUTATION_TOKENS_PER_SEC)
        bucket.lastRefillAt = now
      }
    }
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1
      return true
    }
    return false
  }

  private consumeShotToken(sessionId: string, now: number): boolean {
    let bucket = this.shotBuckets.get(sessionId)
    if (!bucket) {
      bucket = { tokens: SHOT_BURST, lastRefillAt: now }
      this.shotBuckets.set(sessionId, bucket)
    } else {
      const elapsedSec = (now - bucket.lastRefillAt) / 1000
      if (elapsedSec > 0) {
        bucket.tokens = Math.min(SHOT_BURST, bucket.tokens + elapsedSec * SHOT_TOKENS_PER_SEC)
        bucket.lastRefillAt = now
      }
    }
    if (bucket.tokens < 1) return false
    bucket.tokens -= 1
    return true
  }

  /** Damage a player (bolt or round), tell the shooter, and under party rules show it to everyone. */
  private applyPlayerHit(
    client: Client,
    victimSessionId: string,
    victim: PlayerState,
    damage: number,
    weapon: string,
    claimed: { x?: number; y?: number; z?: number },
  ): void {
    const now = Date.now()
    const previousHp = victim.hp
    const damageApplied = Math.min(previousHp, damage)
    victim.hp = Math.max(0, victim.hp - damage)
    const lethal = victim.hp <= 0
    const caster = this.state.players.get(client.sessionId)

    if (damageApplied > 0) {
      client.send('hitAward', {
        victimId: victimSessionId,
        victimName: victim.displayName,
        damage: damageApplied,
        xp: damageApplied,
        position: [victim.x, victim.y, victim.z],
        spell: weapon,
      })
    }

    if (PARTY_COMBAT) {
      const chest: [number, number, number] = [victim.x, victim.y + CHEST_HEIGHT_M, victim.z]
      const cx = Number(claimed?.x)
      const cy = Number(claimed?.y)
      const cz = Number(claimed?.z)
      const claimedOk = Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(cz)
        && Math.hypot(cx - chest[0], cy - chest[1], cz - chest[2]) <= HIT_POINT_SLACK_M
      this.broadcast('hit', {
        victimId: victimSessionId,
        casterId: client.sessionId,
        at: claimedOk ? [cx, cy, cz] : chest,
        from: caster ? [caster.x, caster.y + CHEST_HEIGHT_M, caster.z] : null,
        damage: damageApplied,
        hp: victim.hp,
        lethal,
        weapon,
        downMs: PARTY_DOWN_MS,
      })
    }

    if (lethal) {
      victim.alive = false
      victim.respawnAt = now + (PARTY_COMBAT ? PARTY_DOWN_MS : RESPAWN_DELAY_MS)
      victim.lastKilledBy = caster ? caster.displayName : 'Unknown'
      this.broadcast('death', {
        casterId: client.sessionId,
        casterName: caster?.displayName ?? 'Unknown',
        victimId: victimSessionId,
        victimName: victim.displayName,
        spell: weapon,
        soft: PARTY_COMBAT,
      })
    }
  }

  private consumeCastToken(sessionId: string, now: number): boolean {
    let bucket = this.castBuckets.get(sessionId)
    if (!bucket) {
      bucket = { tokens: CAST_BURST, lastRefillAt: now }
      this.castBuckets.set(sessionId, bucket)
    } else {
      const elapsedSec = (now - bucket.lastRefillAt) / 1000
      if (elapsedSec > 0) {
        bucket.tokens = Math.min(CAST_BURST, bucket.tokens + elapsedSec * CAST_TOKENS_PER_SEC)
        bucket.lastRefillAt = now
      }
    }
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1
      return true
    }
    return false
  }

  override onCreate(options: JoinOptions): void {
    const worldId = sanitizeWorldId(options.worldId)
    if (!worldId) {
      throw new Error('worldId is required to create a WorldRoom')
    }
    if (worldWasDeleted(worldId)) {
      PENDING_SEATS.release(options.pendingSeat)
      throw new ServerError(WORLD_DELETED_CODE, WORLD_DELETED)
    }
    this.maxClients = maxClientsForWorld(worldId, resolveMaxClients(), COMMONS_COPIES, COMMONS_MAX_CLIENTS)
    // A commons copy holds one room (commons-copies.ts): its room is full, so this join goes to another copy.
    if (!claimCopyRoom(worldId, COMMONS_COPIES)) {
      PENDING_SEATS.release(options.pendingSeat)
      throw new ServerError(COPY_FULL_CODE, COPY_FULL)
    }
    this.copyClaimed = worldId
    // Slow phones on hall Wi-Fi reach the room after Colyseus's 15 s (seat-reservation.ts).
    this.setSeatReservationTime(SEAT_RESERVATION_S)

    const state = new WorldRoomState()
    state.worldId = worldId
    const firstJoinAccess = this.resolveJoinAccess(options, worldId)
    // First-joiner sets PvP for the room lifetime. Subsequent joiners can
    // NOT flip this — they pass their own value, we just ignore it. The
    // Next.js side is the source of truth via World.pvpEnabled; clients
    // read it before joining and pass it through. v2 will sign this with
    // a server-issued token so clients can't lie.
    state.pvpEnabled = PARTY_COMBAT || firstJoinAccess.pvpEnabled
    this.setState(state)
    void this.endIfWorldIsGone()

    // A slow patch while one person is alone here (refreshPatchRate on join and leave): nobody else to tell, but the
    // server's own changes to them (a respawn, standing up) must still reach their screen (Merge Goat, 28 Nov).
    this.setPatchRate(LONE_PATCH_MS)
    this.setSimulationInterval(deltaMs => this.simulate(deltaMs), 1000 / SIM_HZ)
    // One counts-only line per room-minute (room-stats.ts; Anorak 29 Nov, demo-first-minute).
    this.clock.setInterval(() => this.flushMinuteStats(false), 5_000)

    this.roomNumber = takeRoomNumber(worldId)
    this.state.roomNumber = this.roomNumber
    this.setMetadata({ worldId, maxClients: this.maxClients, roomNumber: this.roomNumber }).catch(() => {})
    recordWorldRoomCreated(worldId, this.maxClients)
    void this.ensureWorldSnapshot(firstJoinAccess.userId, 'refresh')
    console.log(`[room ${this.roomId}] created worldId=${worldId} maxClients=${this.maxClients}`)

    this.onMessage('input', (client, payload: InputMessage) => {
      const player = this.state.players.get(client.sessionId)
      if (!player) return
      // Only what really changed is written: an unchanged field sends nothing, and a heartbeat from someone standing
      // still (the page sends one every 2 s) changes nothing at all, so it costs the room no patch.
      let changed = false
      const set = (key: 'x' | 'y' | 'z' | 'yaw' | 'vx' | 'vz', next: number, epsilon: number) => {
        if (differs(player[key], next, epsilon)) { player[key] = next; changed = true }
      }
      if (payload.x !== undefined) set('x', clampPos(payload.x, player.x), 0.001)
      if (payload.y !== undefined) set('y', clampPos(payload.y, player.y), 0.001)
      if (payload.z !== undefined) set('z', clampPos(payload.z, player.z), 0.001)
      if (payload.yaw !== undefined) set('yaw', clampYaw(payload.yaw, player.yaw), 0.001)
      if (payload.vx !== undefined) set('vx', clampVel(payload.vx, player.vx), 0.01)
      if (payload.vz !== undefined) set('vz', clampVel(payload.vz, player.vz), 0.01)
      this.minuteStats.at(client.sessionId, player)
      if (payload.animState !== undefined) {
        const anim = sanitizeText(payload.animState, player.animState, 24)
        if (anim !== player.animState) { player.animState = anim; changed = true }
      }
      if (!changed) return
      player.updatedAt = Date.now()
      rosterUpsert(this.state.worldId, client.sessionId, {
        playerId: player.playerId,
        userId: player.userId,
        sessionId: client.sessionId,
        displayName: player.displayName,
        avatarUrl: player.avatarUrl,
        profileAvatarUrl: player.profileAvatarUrl,
        color: player.color,
        position: [player.x, player.y, player.z],
        yaw: player.yaw,
        animState: player.animState,
        updatedAt: player.updatedAt,
      })
    })

    this.onMessage('profile', (client, payload: ProfileMessage) => {
      // Mutates a connected player's avatarUrl/displayName/color in-place.
      // Previously the layer had to disconnect+reconnect to swap avatars
      // mid-session; this lets it just send a small update.
      const player = this.state.players.get(client.sessionId)
      if (!player || !payload || typeof payload !== 'object') return
      if (typeof payload.avatarUrl === 'string') {
        // Don't run sanitizeText on URLs — its whitespace-collapse corrupts
        // valid encoded URLs. Just length-cap and trim leading/trailing space.
        player.avatarUrl = siteAddress(payload.avatarUrl)
      }
      if (typeof payload.profileAvatarUrl === 'string') {
        player.profileAvatarUrl = siteAddress(payload.profileAvatarUrl)
      }
      if (typeof payload.displayName === 'string') {
        player.displayName = sanitizeText(payload.displayName, player.displayName)
      }
      if (typeof payload.color === 'string') {
        player.color = sanitizeText(payload.color, player.color, 7)
      }
      player.updatedAt = Date.now()
      rosterUpsert(this.state.worldId, client.sessionId, {
        playerId: player.playerId,
        userId: player.userId,
        sessionId: client.sessionId,
        displayName: player.displayName,
        avatarUrl: player.avatarUrl,
        profileAvatarUrl: player.profileAvatarUrl,
        color: player.color,
        position: [player.x, player.y, player.z],
        yaw: player.yaw,
        animState: player.animState,
        updatedAt: player.updatedAt,
      })
    })

    this.onMessage('vitals', (client, payload: VitalsMessage) => {
      // The profile DB remains the durable progression source, but clients can
      // recover/recharge there while the room is already live. Mirror that
      // fresh local state into the room so PvP HUDs do not stick at stale zero.
      const player = this.state.players.get(client.sessionId)
      if (!player || !payload || typeof payload !== 'object') return

      if (payload.maxHp !== undefined) {
        player.maxHp = clampHp(payload.maxHp, player.maxHp)
        player.hp = clampResource(player.hp, player.hp, player.maxHp)
      }
      if (payload.maxMana !== undefined) {
        player.maxMana = clampHp(payload.maxMana, player.maxMana)
        player.mana = clampResource(player.mana, player.mana, player.maxMana)
      }
      if (payload.hp !== undefined) {
        player.hp = clampResource(payload.hp, player.hp, player.maxHp)
      }
      if (payload.mana !== undefined) {
        player.mana = clampResource(payload.mana, player.mana, player.maxMana)
      }
      if (player.hp > 0 && !player.alive && player.respawnAt === 0) {
        player.alive = true
      }
      player.updatedAt = Date.now()
    })

    this.onMessage('chat', (client, payload: ChatMessage) => {
      const player = this.state.players.get(client.sessionId)
      const access = this.playerAccess.get(client.sessionId)
      if (!player || !access?.canRead) return
      if (!payload || typeof payload !== 'object') return

      const text = sanitizeText(payload.text, '', CHAT_MAX_TEXT_CHARS)
      if (!text) return
      const id = typeof payload.id === 'string'
        ? sanitizeText(payload.id, '', 96)
        : `chat-${Date.now()}-${client.sessionId}`

      let serializedSize: number
      try {
        serializedSize = JSON.stringify({ id, text }).length
      } catch {
        return
      }
      if (serializedSize > CHAT_MAX_BYTES) return
      if (!this.consumeMutationToken(client.sessionId, Date.now())) return

      this.broadcast('chat', {
        id: id || `chat-${Date.now()}-${client.sessionId}`,
        worldId: this.state.worldId,
        sessionId: client.sessionId,
        userId: player.userId || access.userId,
        playerId: player.playerId,
        displayName: player.displayName,
        color: player.color,
        text,
        createdAt: Date.now(),
      })
    })

    this.onMessage('cast', (client, payload: CastMessage) => {
      // PvP cast → broadcast to peers via state.bolts diff. Server validates
      // alive + mana + rate. Damage applied later via reportHit, not here —
      // bolts are deterministic geometry; the killing shot is whichever one
      // the caster reports landing, validated against the bolt's recorded
      // origin/direction at the claimed timestamp.
      const player = this.state.players.get(client.sessionId)
      if (!player) return
      if (!this.state.pvpEnabled) return
      if (!player.alive) return
      if (!payload || typeof payload !== 'object') return

      const spell = clampSpell(payload.spell)
      if (!spell) return

      // Mana cost — same as PvE (1 per cast for now). Server-deducted so a
      // modified client can't cast at zero mana.
      const beam = spell === 'lightning-bolt'
      const cost = PARTY_COMBAT ? 0 : beam ? LIGHTNING.mana : 1
      if (player.mana < cost) return

      if (!beam && !this.consumeCastToken(client.sessionId, Date.now())) return

      const id = clampId(payload.clientPredictionId) || `b${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      // Idempotency: refuse duplicate ids (lossy retransmit / replay).
      for (const existing of this.state.bolts) {
        if (existing.id === id) return
      }

      const bolt = new ActiveBolt()
      bolt.id = id
      bolt.casterSessionId = client.sessionId
      bolt.spell = spell
      bolt.design = clampDesignLetter(payload.design)
      bolt.ox = clampPos(payload.ox, player.x)
      bolt.oy = clampPos(payload.oy, player.y + 1.5)
      bolt.oz = clampPos(payload.oz, player.z)
      const hand = vrHandBesideStart(payload.hx, payload.hy, payload.hz, bolt.ox, bolt.oy, bolt.oz)
      bolt.hasHand = hand !== null
      if (hand) {
        bolt.hx = hand[0]
        bolt.hy = hand[1]
        bolt.hz = hand[2]
      }
      // Direction is a unit vector. We don't normalize server-side; clients
      // are expected to send normalized. We clamp components to [-1, 1] to
      // keep the geometry sane even if a client lies.
      bolt.dx = Math.max(-1, Math.min(1, Number(payload.dx) || 0))
      bolt.dy = Math.max(-1, Math.min(1, Number(payload.dy) || 0))
      bolt.dz = Math.max(-1, Math.min(1, Number(payload.dz) || 1))
      bolt.speed = Math.max(1, Math.min(100, Number(payload.speed) || 24))
      bolt.damage = Math.max(1, Math.min(100, Number(payload.damage) || 14))
      if (beam) {
        const { ox, oy, oz, dx, dy, dz } = payload
        if (![ox, oy, oz, dx, dy, dz].every(Number.isFinite)) return
        if (!validBeamStart([ox!, oy!, oz!], [dx!, dy!, dz!], [player.x, player.y, player.z])) return
        const clock = this.beamClocks.get(client.sessionId) ?? { next: 0 }
        if (!acceptPulse(clock, Date.now())) return
        this.beamClocks.set(client.sessionId, clock)
        bolt.dz = dz! // Zero is a valid component for a sideways pulse.
        bolt.damage = LIGHTNING.damage
      }
      bolt.spawnedAt = Date.now()
      bolt.seed = Math.floor(Math.abs(Number(payload.seed)) || (Math.random() * 0xffffffff)) & 0xffffffff

      player.mana = Math.max(0, player.mana - cost)
      this.state.bolts.push(bolt)
      this.minuteStats.cast(spell)
      this.broadcast('cast', {
        id: bolt.id,
        casterSessionId: bolt.casterSessionId,
        spell: bolt.spell,
        design: bolt.design,
        ox: bolt.ox,
        oy: bolt.oy,
        oz: bolt.oz,
        hasHand: bolt.hasHand,
        hx: bolt.hx,
        hy: bolt.hy,
        hz: bolt.hz,
        dx: bolt.dx,
        dy: bolt.dy,
        dz: bolt.dz,
        speed: bolt.speed,
        damage: bolt.damage,
        spawnedAt: bolt.spawnedAt,
        seed: bolt.seed,
      }, { except: client })
    })

    this.onMessage('reportHit', (client, payload: ReportHitMessage) => {
      // PvP-only: hit reports against player victims. Hits on NPCs/objects
      // are still authoritative on the local client (existing PvE flow); we
      // only validate player-vs-player damage here.
      if (!this.state.pvpEnabled) return
      if (!payload || typeof payload !== 'object') return
      const boltId = clampId(payload.boltId)
      const victimSessionId = clampId(payload.victimSessionId)
      if (!boltId || !victimSessionId) return
      if (victimSessionId === client.sessionId) return  // can't friendly-fire self

      const hitKey = `${boltId}:${victimSessionId}`
      if (this.consumedHits.has(hitKey)) return
      this.consumedHits.add(hitKey)

      let bolt: ActiveBolt | null = null
      for (const b of this.state.bolts) {
        if (b.id === boltId) { bolt = b; break }
      }
      if (!bolt) return  // bolt retired or never existed
      if (bolt.casterSessionId !== client.sessionId) return  // only caster can report their hits
      const victim = this.state.players.get(victimSessionId)
      if (!victim) return
      if (!victim.alive) return

      const now = Date.now()
      const boltAgeMs = now - bolt.spawnedAt
      if (boltAgeMs < 0 || boltAgeMs > BOLT_TTL_MS + HIT_REPORT_TOLERANCE_MS) return

      if (bolt.spell === 'lightning-bolt') {
        if (!this.state.players.get(client.sessionId)?.alive || this.beamHits.has(bolt)) return
        if (!beamHit([bolt.ox, bolt.oy, bolt.oz], [bolt.dx, bolt.dy, bolt.dz],
          [victim.x, victim.y, victim.z], boltAgeMs, this.state.players.keys(), id => {
            if (id === client.sessionId || id === victimSessionId) return null
            const other = this.state.players.get(id)
            return other?.alive ? [other.x, other.y, other.z] : null
          })) return
        this.beamHits.add(bolt)
        this.applyPlayerHit(client, victimSessionId, victim, LIGHTNING.damage, bolt.spell, payload)
        return
      }

      // Distance gate. Hit can't land further than the bolt could plausibly
      // have travelled in boltAgeMs (with tolerance), and can't exceed the
      // hard cap. Victim position is server-stored from input messages.
      const maxPlausibleDistance = (bolt.speed * boltAgeMs / 1000) + 2
      const dx = victim.x - bolt.ox
      const dy = victim.y - bolt.oy
      const dz = victim.z - bolt.oz
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (distance > maxPlausibleDistance || distance > MAX_HIT_DISTANCE_M) return

      this.applyPlayerHit(client, victimSessionId, victim, bolt.damage, bolt.spell, payload)
    })

    // Party rules: a knocked-down player may get up before the six seconds are over (a key, or the phone's
    // button), once a second has passed: the respawn pass below stands them up where they fell, full HP.
    this.onMessage('standUp', (client) => {
      if (!PARTY_COMBAT) return
      const player = this.state.players.get(client.sessionId)
      if (!player || player.alive || player.respawnAt <= 0) return
      const now = Date.now()
      const downSince = player.respawnAt - PARTY_DOWN_MS
      if (now - downSince < STAND_UP_AFTER_MS) return
      player.respawnAt = now
    })

    this.onMessage('shot', (client, payload: ShotMessage) => {
      if (!PARTY_COMBAT || !this.state.pvpEnabled) return
      if (!payload || typeof payload !== 'object') return
      const shooter = this.state.players.get(client.sessionId)
      if (!shooter || !shooter.alive) return
      const victimSessionId = clampId(payload.victimSessionId)
      if (!victimSessionId || victimSessionId === client.sessionId) return
      const victim = this.state.players.get(victimSessionId)
      if (!victim || !victim.alive) return
      if (!this.consumeShotToken(client.sessionId, Date.now())) return
      const distance = Math.hypot(victim.x - shooter.x, victim.y - shooter.y, victim.z - shooter.z)
      if (distance > SHOT_MAX_DISTANCE_M) return
      this.minuteStats.cast('machine-gun')
      this.applyPlayerHit(client, victimSessionId, victim, SHOT_DAMAGE, 'machine-gun', payload)
    })

    this.onMessage('mutation', (client, payload: unknown) => {
      // Legacy lane: still exists for old clients, but it must respect the
      // same room-issued write claim as the command rail.
      const access = this.playerAccess.get(client.sessionId)
      if (!access?.canWrite) return

      // Defensive caps: shape, payload size, per-client rate.
      if (!payload || typeof payload !== 'object') return
      const env = payload as { kind?: unknown; payload?: unknown }
      if (typeof env.kind !== 'string' || env.kind.length > 64) return
      if (!WORLD_MUTATION_KINDS.has(env.kind)) return
      if (env.kind === 'spawn_changed' && !access.canEditSettings) return
      // A deployment with no agents (the deployed Oasis): no agent window or avatar ever enters a world through
      // the room (a window can carry a page address; Merge Goat, 28 Nov).
      if (ROOM_NO_AGENTS && (env.kind.startsWith('agent.') || carriesUnsafeWorldContent(env.payload))) return

      // Serialized-size cap. JSON.stringify is the cheapest realistic proxy
      // for the wire size of an arbitrary unknown payload here; perfectly
      // synced with the actual broadcast cost given Colyseus uses msgpack
      // for everything that isn't schema-typed.
      let serializedSize: number
      try {
        serializedSize = JSON.stringify(env).length
      } catch {
        return  // unserializable payload
      }
      if (serializedSize > MUTATION_MAX_BYTES) return

      // Token-bucket rate limit per session.
      if (!this.consumeMutationToken(client.sessionId, Date.now())) return

      const now = Date.now()
      let outboundPayload: unknown = payload
      if (env.kind === 'object_grab') {
        const grab = sanitizeGrabPayload(env.payload)
        if (!grab) return
        const res = grab.active
          ? this.grabLeases.claimOrMove(grab.id, client.sessionId, now)
          : this.grabLeases.release(grab.id, client.sessionId, now)
        if (res.released.length) this.broadcastServerGrabReleases(res.released)
        if (!res.ok) return
        outboundPayload = { kind: 'object_grab', payload: { ...grab, holder: client.sessionId } }
      } else if (env.kind === 'object_transformed') {
        const targetId = typeof (env.payload as { id?: unknown } | null)?.id === 'string' ? (env.payload as { id: string }).id : ''
        if (targetId) {
          const check = this.grabLeases.canMutate(targetId, client.sessionId, now)
          if (check.released.length) this.broadcastServerGrabReleases(check.released)
          if (!check.ok) return
        }
      } else if (env.kind === 'light_updated') {
        const lp = env.payload as { id?: unknown; updates?: unknown } | null
        if (typeof lp?.id === 'string' && lp.id && lightUpdateTouchesPosition(lp.updates)) {
          const check = this.grabLeases.canMutate(lp.id, client.sessionId, now)
          if (check.released.length) this.broadcastServerGrabReleases(check.released)
          if (!check.ok) return
        }
      } else if (env.kind === 'object_removed' || env.kind === 'light_removed') {
        const removedId = typeof (env.payload as { id?: unknown } | null)?.id === 'string' ? (env.payload as { id: string }).id : ''
        if (removedId) {
          const rel = this.grabLeases.onObjectRemoved(removedId, now)
          if (rel.length) this.broadcastServerGrabReleases(rel)
        }
      }

      recordWorldMutation(this.state.worldId)
      this.minuteStats.change(env.kind)
      this.broadcast('mutation', outboundPayload, { except: client })
    })

    this.onMessage('command', async (client, payload: WorldCommandMessage) => {
      const rejected = (commandId: string | undefined, error: string) => {
        recordWorldCommand(this.state.worldId, false, payload?.createdAt)
        const player = this.state.players.get(client.sessionId)
        const access = this.playerAccess.get(client.sessionId)
        const rejectionCommand = payload && typeof payload === 'object'
          ? {
              ...payload,
              worldId: this.state.worldId,
              actorId: access?.userId || client.sessionId,
              actorDisplayName: player?.displayName,
              clientId: client.sessionId,
            }
          : payload
        client.send('worldEvent', this.makeCommandEvent('command.rejected', rejectionCommand, commandId, error))
      }

      if (!payload || typeof payload !== 'object') return
      const commandId = typeof payload.id === 'string' ? sanitizeText(payload.id, '', 160) : ''
      if (!commandId) {
        rejected(undefined, 'missing command id')
        return
      }

      const existingEvent = this.commandEvents.get(commandId)
      if (existingEvent) {
        client.send('worldEvent', existingEvent)
        return
      }

      if (typeof payload.kind !== 'string' || !WORLD_COMMAND_KINDS.has(payload.kind)) {
        rejected(commandId, 'unsupported command kind')
        return
      }
      if (ROOM_NO_AGENTS && payload.kind.startsWith('agent.')) {
        rejected(commandId, 'agents are not available in this Oasis')
        return
      }
      if (ROOM_NO_AGENTS && carriesUnsafeWorldContent(payload.payload)) {
        rejected(commandId, 'this change is not allowed in this Oasis')
        return
      }
      if (typeof payload.worldId !== 'string' || sanitizeWorldId(payload.worldId) !== this.state.worldId) {
        rejected(commandId, 'world id mismatch')
        return
      }
      const player = this.state.players.get(client.sessionId)
      if (!player) {
        rejected(commandId, 'missing room player')
        return
      }
      const access = this.playerAccess.get(client.sessionId)
      if (!access?.canRead) {
        rejected(commandId, 'missing room access claim')
        return
      }
      if (payload.payload === undefined) {
        rejected(commandId, 'missing command payload')
        return
      }

      let serializedSize = 0
      try {
        serializedSize = JSON.stringify(payload).length
      } catch {
        rejected(commandId, 'unserializable command')
        return
      }
      if (serializedSize > WORLD_COMMAND_MAX_BYTES) {
        rejected(commandId, 'command too large')
        return
      }
      const payloadError = validateCommandPayloadShape(payload.kind, payload.payload)
      if (payloadError) {
        rejected(commandId, payloadError)
        return
      }
      const scopeError = validateRoomScopedCommand(payload.kind, payload.payload)
      if (scopeError) {
        rejected(commandId, scopeError)
        return
      }
      if (!this.consumeMutationToken(client.sessionId, Date.now())) {
        rejected(commandId, 'command rate limited')
        return
      }

      const transient = TRANSIENT_WORLD_COMMAND_KINDS.has(payload.kind)
      if ((!transient || payload.kind === 'object.grab') && !access.canWrite) {
        rejected(commandId, 'world write forbidden')
        return
      }
      if (payload.kind === 'spawn.set' && !access.canEditSettings) {
        rejected(commandId, 'world settings forbidden')
        return
      }
      const now = Date.now()
      let canonicalPayload: unknown = payload.payload
      if (payload.kind === 'spawn.set') {
        const sp = (payload.payload as { spawn?: unknown } | null)?.spawn
        const sanitized = sp === null ? null : sanitizeWorldSpawn(sp)
        if (sp !== null && !sanitized) {
          rejected(commandId, 'spawn.set invalid spawn')
          return
        }
        canonicalPayload = { spawn: sanitized }
      } else if (payload.kind === 'object.grab') {
        const grab = sanitizeGrabPayload(payload.payload)
        if (!grab) {
          rejected(commandId, 'object.grab invalid payload')
          return
        }
        const res = grab.active
          ? this.grabLeases.claimOrMove(grab.id, client.sessionId, now)
          : this.grabLeases.release(grab.id, client.sessionId, now)
        if (res.released.length) this.broadcastServerGrabReleases(res.released)
        if (!res.ok) {
          rejected(commandId, res.reason)
          return
        }
        canonicalPayload = { ...grab, holder: client.sessionId }
      } else if (payload.kind === 'object.transform') {
        const targetId = typeof (payload.payload as { id?: unknown } | null)?.id === 'string' ? (payload.payload as { id: string }).id : ''
        if (targetId) {
          const check = this.grabLeases.canMutate(targetId, client.sessionId, now)
          if (check.released.length) this.broadcastServerGrabReleases(check.released)
          if (!check.ok) {
            rejected(commandId, 'object is held by another visitor')
            return
          }
        }
      } else if (payload.kind === 'light.update') {
        const lp = payload.payload as { id?: unknown; updates?: unknown } | null
        if (typeof lp?.id === 'string' && lp.id && lightUpdateTouchesPosition(lp.updates)) {
          const check = this.grabLeases.canMutate(lp.id, client.sessionId, now)
          if (check.released.length) this.broadcastServerGrabReleases(check.released)
          if (!check.ok) {
            rejected(commandId, 'light is held by another visitor')
            return
          }
        }
      }

      const canonicalCommand: WorldCommandMessage = {
        ...payload,
        id: commandId,
        kind: payload.kind,
        worldId: this.state.worldId,
        actorId: access.userId,
        actorDisplayName: player.displayName,
        clientId: client.sessionId,
        createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : new Date().toISOString(),
        payload: canonicalPayload,
      }
      try {
        let event: WorldEventMessage
        if (transient) {
          event = this.makeCommandEvent('command.accepted', canonicalCommand, commandId)
        } else {
          event = await this.applyDurableCommandInOrder(commandId, canonicalCommand, access.userId)
        }
        if (event.kind === 'command.rejected') {
          recordWorldCommand(this.state.worldId, false, canonicalCommand.createdAt)
          client.send('worldEvent', event)
          return
        }
        recordWorldCommand(this.state.worldId, true, canonicalCommand.createdAt)
        this.minuteStats.change(String(canonicalCommand.kind))
        if (!this.commandEvents.has(commandId)) this.rememberCommandEvent(commandId, event)
        this.broadcast('worldEvent', event)
        if (payload.kind === 'object.remove' || payload.kind === 'light.remove') {
          const removedId = typeof (payload.payload as { id?: unknown } | null)?.id === 'string' ? (payload.payload as { id: string }).id : ''
          if (removedId) {
            const rel = this.grabLeases.onObjectRemoved(removedId, Date.now())
            if (rel.length) this.broadcastServerGrabReleases(rel)
          }
        }
      } catch (error) {
        rejected(commandId, error instanceof Error ? error.message : String(error))
      }
    })
  }

  /** Every matchmake (join or create, never a reconnect): a visitor or address holding too many untaken seats waits. */
  static override async onAuth(_token: string, options: JoinOptions, context: AuthContext): Promise<{ pendingSeat: string }> {
    if (worldWasDeleted(sanitizeWorldId(options?.worldId))) throw new ServerError(WORLD_DELETED_CODE, WORLD_DELETED)
    let visitor: string
    try {
      visitor = matchmakingVisitor(options)
    } catch (error) {
      throw new ServerError(4001, error instanceof Error ? error.message : 'Join claim refused.')
    }
    const address = matchmakeAddress(context?.headers?.['x-forwarded-for'] ?? context?.ip)
    const pendingSeat = PENDING_SEATS.take(visitor, address)
    if (!pendingSeat) {
      const why = PENDING_SEATS.whyRefused(visitor, address)
      // Which cap, and how full, never the address (Hacker's 500 run, 29 Nov: 195 refusals, cause unknown).
      console.log(`[pending-seats] refused: ${why.cap} cap (visitor holds ${why.visitorHeld}, address holds ${why.addressHeld}, visitor id ${why.visitorKnown ? 'known' : 'none'})`)
      throw new ServerError(TOO_MANY_PENDING_CODE, TOO_MANY_PENDING)
    }
    // onCreate sees the options (a refused create ends the entry); the seat's auth carries it to onJoin.
    if (options && typeof options === 'object') options.pendingSeat = pendingSeat
    return { pendingSeat }
  }

  override onJoin(client: Client, options: JoinOptions): void {
    PENDING_SEATS.release((client.auth as { pendingSeat?: unknown } | undefined)?.pendingSeat)
    // The seat was given before the delete, the connection comes after everybody was sent on (Hacker, 28 Dec): nobody
    // says goodbye a second time, so they must not get in.
    if (this.worldDeleted) throw new ServerError(WORLD_DELETED_CODE, WORLD_DELETED)
    this.knownRevisions.set(client.sessionId, options?.knownRevision)
    let access: RoomAccess
    try {
      access = this.resolveJoinAccess(options)
    } catch (error) {
      console.warn(`[room ${this.roomId}] rejected join ${client.sessionId}:`, error instanceof Error ? error.message : String(error))
      client.leave(4001)
      return
    }
    this.playerAccess.set(client.sessionId, access)
    const player = new PlayerState()
    player.userId = access.userId
    // The same person joining afresh (not through the held seat): their held seat goes, its avatar with it.
    if (access.userId) this.heldSeats.release(access.userId)
    player.playerId = sanitizePlayerId(options.playerId, client.sessionId)
    player.displayName = sanitizeText(options.displayName, `Player ${player.playerId.slice(0, 4)}`)
    player.avatarUrl = siteAddress(typeof options.avatarUrl === 'string' ? options.avatarUrl : '')
    player.profileAvatarUrl = siteAddress(typeof options.profileAvatarUrl === 'string' ? options.profileAvatarUrl : '')
    player.color = sanitizeText(options.color, '#38bdf8', 7)
    player.updatedAt = Date.now()
    // PvP stats — client passes its own max values (computed from skills).
    // V1 trusts the client; v2 will verify via signed API callback.
    player.maxHp = clampHp(options.maxHp, 100)
    player.maxMana = clampHp(options.maxMana, 20)
    player.hp = player.maxHp
    player.mana = clampResource(options.mana, player.maxMana, player.maxMana)
    player.alive = true
    player.respawnAt = 0
    if (COMMONS_COPIES) player.seat = freeSeatNumber(this.state.players.values())
    this.state.players.set(client.sessionId, player)
    this.minuteStats.seen(client.sessionId, player)
    this.minuteStats.players(this.state.players.size)
    rosterUpsert(this.state.worldId, client.sessionId, {
      playerId: player.playerId,
      userId: player.userId,
      sessionId: client.sessionId,
      displayName: player.displayName,
      avatarUrl: player.avatarUrl,
      profileAvatarUrl: player.profileAvatarUrl,
      color: player.color,
      position: [player.x, player.y, player.z],
      yaw: player.yaw,
      animState: player.animState,
      updatedAt: player.updatedAt,
    })
    this.sendWorldSnapshot(client, access.userId, 'join')
    this.refreshPatchRate()
    void this.tellIfOverflow(client)
    console.log(`[room ${this.roomId}] join ${client.sessionId} (${player.displayName}) total=${this.state.players.size}`)
  }

  override async onLeave(client: Client, consented?: boolean): Promise<void> {
    // Free any held object immediately on leave or connection drop (before waiting on reconnection).
    const releasedOnLeave = this.grabLeases.releaseHolder(client.sessionId, Date.now())
    if (releasedOnLeave.length) this.broadcastServerGrabReleases(releasedOnLeave)
    // A connection that drops (not a goodbye): the seat and the avatar are held for a moment, and the page rejoins this
    // same room with its reconnection token, so friends in one world stay together (codex1 / the Innkeeper, 28 Nov: a
    // rejoin after the room filled landed in another room, and a friend vanished).
    if (!consented && !this.worldDeleted) {
      // One held seat per person (Merge Goat, 28 Nov: joining and dropping again and again could fill a room with frozen
      // ghosts): a newer drop by the same user releases their older held seat.
      const userId = this.state.players.get(client.sessionId)?.userId || ''
      const hold = this.allowReconnection(client, RECONNECT_SECONDS)
      if (userId) this.heldSeats.hold(userId, client.sessionId, () => hold.reject(new Error('released')))
      try {
        await hold
        console.log(`[room ${this.roomId}] back ${client.sessionId}`)
        return
      } catch { /* not back in time, or released: leave below */ } finally {
        if (userId) this.heldSeats.done(userId, client.sessionId)
      }
    }
    // try/finally guards against a roster leak if state.players.delete or
    // mutationBuckets.delete were to throw mid-cleanup — the roster must
    // drop the session regardless so /world-players doesn't keep reporting
    // ghosts.
    try {
      this.state.players.delete(client.sessionId)
      this.playerAccess.delete(client.sessionId)
      this.mutationBuckets.delete(client.sessionId)
      this.beamClocks.delete(client.sessionId)
      this.castBuckets.delete(client.sessionId)
      this.knownRevisions.delete(client.sessionId)
      this.shotBuckets.delete(client.sessionId)
      // Drop any bolts the leaving player owned — they can't be referenced
      // for hit reports anymore and would otherwise leak until TTL.
      for (let i = this.state.bolts.length - 1; i >= 0; i -= 1) {
        if (this.state.bolts[i]?.casterSessionId === client.sessionId) {
          this.state.bolts.splice(i, 1)
        }
      }
    } finally {
      rosterRemove(this.state.worldId, client.sessionId)
      this.refreshPatchRate()
      console.log(`[room ${this.roomId}] leave ${client.sessionId} total=${this.state.players.size}`)
    }
  }

  /** A joiner who lands here while another room of this world is full is told so, plainly (the Innkeeper, 28 Nov:
   *  "This world is full (40 here). You're in a second room with N others."). */
  private async tellIfOverflow(client: Client): Promise<void> {
    try {
      const rooms = await matchMaker.query({ name: 'world' })
      const full = rooms.find(listing => listing.roomId !== this.roomId
        && (listing.metadata as { worldId?: string } | undefined)?.worldId === this.state.worldId
        && listing.clients >= listing.maxClients)
      if (!full) return
      client.send('roomOverflow', { fullRoomPlayers: full.clients, othersHere: Math.max(0, this.clients.length - 1) })
    } catch { /* the notice is a courtesy */ }
  }

  /** A held (dropped) seat per user (held-seats.ts). */
  private readonly heldSeats = new HeldSeats()

  private roomNumber = 0
  /** This minute's counts (room-stats.ts) and the minute they belong to. */
  private readonly minuteStats = new RoomMinuteStats()
  private statsMinute = minuteStartOf(Date.now())

  /** At a new minute (or when the room closes), the last minute's counts become one line. */
  private flushMinuteStats(closing: boolean): void {
    const now = minuteStartOf(Date.now())
    if (!closing && now.getTime() === this.statsMinute.getTime()) return
    const present: Array<{ sessionId: string; x: number; z: number }> = []
    this.state?.players?.forEach((player, sessionId) => present.push({ sessionId, x: player.x, z: player.z }))
    const line = this.minuteStats.flush(this.statsMinute, statsWorldName(copyNumberOf(this.state?.worldId || '', COMMONS_COPIES)), this.roomNumber, present)
    this.statsMinute = now
    if (line) writeRoomMinute(line)
  }
  /** The commons copy whose one room this is ('' when not a copy or not claimed). */
  private copyClaimed = ''
  private simTicks = 0
  private patching = false

  /** Full rate while two or more people share the room, once a second for one alone; an empty patch sends nothing. */
  private refreshPatchRate(): void {
    const shared = this.clients.length > 1
    if (shared === this.patching) return
    this.patching = shared
    this.setPatchRate(shared ? 1000 / PATCH_HZ : LONE_PATCH_MS)
  }

  override async onDispose(): Promise<void> {
    this.grabLeases.clear()
    if (this.copyClaimed) releaseCopyRoom(this.copyClaimed)
    this.flushMinuteStats(true)
    freeRoomNumber(this.state.worldId, this.roomNumber)
    await this.flushCheckpoint('dispose')
    rosterDropRoom(this.state.worldId, this.state.players.keys())
  }

  private simulate(_deltaMs: number): void {
    // A private count: the synced state.tick changed 30 times a second, so every visitor got a patch every tick even
    // when nobody moved (28 Nov). Nothing on the page reads it.
    this.simTicks += 1

    // ─═̷─ Retire expired bolts (and their consumedHits entries) ─═̷─
    const now = Date.now()
    if (this.grabLeases.size > 0 && now - this.lastGrabSweepAt >= 250) {
      this.lastGrabSweepAt = now
      const expired = this.grabLeases.sweepExpired(now)
      if (expired.length) this.broadcastServerGrabReleases(expired)
    }
    if (this.state.bolts.length > 0) {
      for (let i = this.state.bolts.length - 1; i >= 0; i -= 1) {
        const bolt = this.state.bolts[i]
        if (!bolt) continue
        if (now - bolt.spawnedAt > BOLT_TTL_MS) {
          this.state.bolts.splice(i, 1)
        }
      }
      // GC consumedHits whose bolt is gone — keep memory bounded. The set
      // never holds more than a few seconds of pairs so this is cheap.
      if (this.consumedHits.size > 256) {
        const liveIds = new Set<string>()
        for (const bolt of this.state.bolts) liveIds.add(bolt.id)
        for (const key of this.consumedHits) {
          const boltId = key.split(':')[0]
          if (!liveIds.has(boltId)) this.consumedHits.delete(key)
        }
      }
    }

    // ─═̷─ Respawn pass ─═̷─
    this.state.players.forEach(player => {
      if (!player.alive && player.respawnAt > 0 && now >= player.respawnAt) {
        player.hp = player.maxHp
        player.mana = player.maxMana
        player.alive = true
        player.respawnAt = 0
        player.lastKilledBy = ''
        // V1 spawn point: origin. The Next-side client can override via the
        // 'respawn' broadcast if World.spawnPoint is set — but the room
        // doesn't have DB access so we send origin and let the client
        // teleport to its locally known spawnPoint.
        // Party rules: up where they fell. Otherwise V1 spawn point, origin.
        if (!PARTY_COMBAT) {
          player.x = 0
          player.y = 1
          player.z = 0
        }
        this.broadcast('respawn', {
          playerId: player.playerId,
          sessionId: this.findSessionIdForPlayer(player),
          displayName: player.displayName,
          soft: PARTY_COMBAT,
        })
      }
    })
  }

  private findSessionIdForPlayer(target: PlayerState): string {
    let found = ''
    this.state.players.forEach((player, sessionId) => {
      if (player === target) found = sessionId
    })
    return found
  }

  private makeCommandEvent(
    kind: 'command.accepted' | 'command.rejected',
    command: WorldCommandMessage,
    commandId: string | undefined,
    error?: string,
  ): WorldEventMessage {
    const suffix = commandId || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const actorId = typeof command.actorId === 'string' ? sanitizeText(command.actorId, '', 96) : undefined
    return {
      id: `world-event-${kind.replace('.', '-')}-${suffix}`,
      kind,
      worldId: this.state.worldId,
      commandId,
      actorId,
      acceptedAt: new Date().toISOString(),
      revision: this.worldRevision,
      source: 'room',
      durable: false,
      ...(error ? { error } : {}),
      ...(kind === 'command.accepted' ? { command } : {}),
    }
  }

  private rememberCommandEvent(commandId: string, event: WorldEventMessage): void {
    this.commandEvents.set(commandId, event)
    this.commandEventRing.push(event)
    while (this.commandEventRing.length > COMMAND_EVENT_RING_MAX) {
      const removed = this.commandEventRing.shift()
      if (removed?.commandId) this.commandEvents.delete(removed.commandId)
    }
  }
}
