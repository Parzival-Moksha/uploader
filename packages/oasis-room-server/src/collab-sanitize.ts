/**
 * The Collab Room's allowlist for shared world content (Hacker's MUSTs, 18 Dec): primitives, text, catalog ids and
 * transforms. No address leaves this filter unless it is a plain path to a static asset of this Oasis (/models/...,
 * /avatars/...): never http(s), file:, data:, javascript:, localhost or a private address, never an /api route, and
 * no field that a page turns into a frame, a request, a tool call or an agent (windows, behaviours' actions, spatial
 * web objects, portals, sessions, model names, prompts).
 *
 * One module, two users: the collab server (packages/oasis-room-server/src/collab-server.ts) cleans everything it
 * stores or relays, and every page (the host's local Oasis and the guest's page) cleans everything it applies or sends.
 * Pure: no imports, so the page can take it too.
 */

/** Mutation kinds that may cross the Collab Room. Agent windows and avatars, spatial web, portals and behaviours never. */
export const COLLAB_MUTATION_KINDS: ReadonlySet<string> = new Set([
  'object_added', 'object_updated', 'object_removed', 'object_transformed', 'object_grab',
  'crafted_scene_added', 'crafted_scene_updated',
  'sky_changed', 'ground_changed', 'ground_painted', 'ground_tile_erased', 'ground_tiles_cleared',
  'terrain_brushed', 'terrain_reset',
  'light_added', 'light_removed', 'light_updated',
  'stroke_started', 'stroke_pointed', 'stroke_ended', 'stroke_updated', 'stroke_removed',
  'text3d_added', 'text3d_updated', 'text3d_removed',
  'placement_vfx', 'march_order_vfx',
])

/** World snapshot fields that may cross. Everything else (agents, windows, portals, spatial web, behaviours, ambience,
 *  custom ground presets, conjured asset ids) stays home. */
export const COLLAB_WORLD_KEYS: readonly string[] = [
  'terrain', 'groundPresetId', 'groundTiles', 'terrainHeights', 'craftedScenes', 'catalogPlacements', 'transforms',
  'lights', 'skyBackgroundId', 'spawn', 'zoneStarts', 'paintStrokes', 'text3dObjects', 'savedAt',
]

/** Fields dropped wherever they appear: they open frames, call out, name agents, sessions or models, or carry prompts. */
const DROP_KEYS: ReadonlySet<string> = new Set([
  '__proto__', 'constructor', 'prototype',
  'html', 'srcdoc', 'srcDoc', 'url', 'href', 'src', 'uri', 'link', 'endpoint', 'webhookUrl', 'formUrl', 'responseUrl',
  'returnUrl', 'surfaceUrl', 'generatedWorldUrl', 'generatedQrUrl', 'destination',
  'action', 'actions', 'interaction', 'behavior', 'behaviors', 'tool', 'args',
  'sessionId', 'initialSessionId', 'ownerId', 'agentType', 'agentId', 'npcId', 'captureSourceId', 'captureSourceName',
  'model', 'provider', 'prompt', 'systemPrompt', 'instructions', 'apiKey', 'key', 'token', 'secret',
  'linkedWindowId', 'linkedAvatarIds', 'reviewControls',
  'slideCompanion', // Personal gallery attachments belong to local decks.
])

/** Display text: may hold any characters (shown as text, never loaded). */
const TEXT_KEYS: ReadonlySet<string> = new Set(['text', 'name', 'label', 'title', 'description', 'caption'])

const STATIC_PREFIXES = [
  'models', 'avatars', 'animations', 'audio', 'ground', 'hdri', 'skies', 'sky-thumbs', 'thumbs', 'portal-thumbs',
  'images', 'icons', 'ui', 'fonts', 'media-library', 'crafted-starter', 'crafted-thumbs', 'studio-pack', 'cats',
  'generated-images', 'generated-videos', 'generated-voices', 'conjured',
]
const STATIC_EXTENSIONS = ['glb', 'gltf', 'vrm', 'fbx', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'mp3', 'ogg', 'wav', 'm4a', 'mp4', 'webm', 'hdr', 'exr', 'ktx2']
const STATIC_PATH = new RegExp(`^/(?:${STATIC_PREFIXES.join('|').replace(/-/g, '\\-')})/[A-Za-z0-9_\\-./ ]{1,300}\\.(?:${STATIC_EXTENSIONS.join('|')})$`, 'i')
/** Any scheme at all (special schemes even without slashes: "http:evil.example" is a full address to a browser). */
const SCHEME = /^\s*[a-z][a-z0-9+.\-]*:/i
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/
const ID_LIKE = /^[A-Za-z0-9_.\-:]{1,200}$/

export const COLLAB_LIMITS = {
  depth: 12,
  keysPerObject: 400,
  arrayItems: 20_000,
  stringChars: 4_000,
}

/** A plain path to a static asset of this Oasis, or not. */
export function isSafeStaticPath(value: string): boolean {
  if (typeof value !== 'string' || !STATIC_PATH.test(value)) return false
  if (value.includes('..') || value.includes('//') || value.includes('/.') || value.includes('/ ') || value.includes(' /') || value.includes('  ')) return false
  return true
}

/** A string that would be read as an address (has a scheme, starts with // or \\). */
function looksLikeRemoteAddress(value: string): boolean {
  if (/^\s*(?:\/\/|\\\\)/.test(value)) return true
  if (!SCHEME.test(value)) return false
  // "light:abc" style ids and ISO dates are not addresses; "http:x", "javascript:x", "data:x", "file:x" are.
  if (ISO_DATE.test(value)) return false
  const scheme = value.trim().split(':', 1)[0].toLowerCase()
  if (['http', 'https', 'ws', 'wss', 'ftp', 'file', 'javascript', 'vbscript', 'data', 'blob', 'filesystem', 'about',
    'chrome', 'chrome-extension', 'intent', 'mailto', 'tel', 'sms', 'view-source', 'jar', 'smb', 'ms-settings'].includes(scheme)) return true
  // Anything else with a scheme is allowed only when it is id-like (no slashes, spaces or brackets).
  return !ID_LIKE.test(value.trim())
}

function cleanString(key: string, value: string): string | undefined {
  if (value.length > COLLAB_LIMITS.stringChars) return undefined
  if (TEXT_KEYS.has(key)) return value
  if (looksLikeRemoteAddress(value)) return undefined
  if (value.includes('/') || value.includes('\\')) return isSafeStaticPath(value) ? value : undefined
  return value
}

/** Deep copy keeping only plain data: numbers that are finite, short strings that are not addresses (or are safe static
 *  paths), booleans, null, arrays and plain objects within the limits. Dropped keys and unsafe values vanish. */
export function cleanCollabValue(value: unknown, key = '', depth = 0): unknown {
  if (value === null) return null
  switch (typeof value) {
    case 'number': return Number.isFinite(value) ? value : undefined
    case 'boolean': return value
    case 'string': return cleanString(key, value)
    case 'object': break
    default: return undefined
  }
  if (depth >= COLLAB_LIMITS.depth) return undefined
  if (Array.isArray(value)) {
    if (value.length > COLLAB_LIMITS.arrayItems) return undefined
    const out: unknown[] = []
    for (const item of value) {
      const cleaned = cleanCollabValue(item, key, depth + 1)
      if (cleaned !== undefined) out.push(cleaned)
    }
    return out
  }
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return undefined
  const entries = Object.keys(value as Record<string, unknown>)
  if (entries.length > COLLAB_LIMITS.keysPerObject) return undefined
  const out: Record<string, unknown> = {}
  for (const k of entries) {
    if (DROP_KEYS.has(k) || k.length > 200) continue
    const cleaned = cleanCollabValue((value as Record<string, unknown>)[k], k, depth + 1)
    if (cleaned !== undefined) out[k] = cleaned
  }
  return out
}

export interface CollabMutation { kind: string; payload: Record<string, unknown> }

/** A mutation that may cross, cleaned; null when its kind may not cross or it is not a mutation at all. */
export function sanitizeCollabMutation(raw: unknown): CollabMutation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const kind = (raw as { kind?: unknown }).kind
  if (typeof kind !== 'string' || !COLLAB_MUTATION_KINDS.has(kind)) return null
  const payload = cleanCollabValue((raw as { payload?: unknown }).payload, 'payload')
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  return { kind, payload: payload as Record<string, unknown> }
}

/** Match readZoneStarts in the page. A valid checkpoint changes walking at edges, so check the
 * original triple before cleaning (dropping a bad coordinate must never make a valid triple). */
function cleanZoneStarts(raw: unknown) {
  if (!Array.isArray(raw)) return
  const starts = []
  for (const entry of raw.slice(0, 256)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const { position, yaw, zone, name } = entry as Record<string, unknown>
    if (!Array.isArray(position) || position.length !== 3) continue
    const point = [position[0], position[1], position[2]]
    if (!point.every(n => Number.isFinite(n) && Math.abs(n) <= 10_000)) continue
    const label = typeof name === 'string' ? cleanString('name', name)?.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 64) : undefined
    starts.push({
      position: point, yaw: Number.isFinite(yaw) ? yaw : 0,
      ...(Number.isSafeInteger(zone) ? { zone } : {}),
      ...(label ? { name: label } : {}),
    })
  }
  return starts.length ? starts : undefined
}

/** A world snapshot cut down to what may cross, cleaned; null when it is not an object. */
export function sanitizeCollabWorld(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: Record<string, unknown> = {}
  for (const key of COLLAB_WORLD_KEYS) {
    const value = (raw as Record<string, unknown>)[key]
    if (value === undefined) continue
    const cleaned = key === 'zoneStarts' ? cleanZoneStarts(value) : cleanCollabValue(value, key)
    if (cleaned !== undefined) out[key] = cleaned
  }
  return out
}

/** A player's or shown agent's public card: a name, a colour, a body that is a static path, a short status line. */
export interface CollabPersona { name: string; color: string; avatar: string; status?: string }

export function sanitizePersona(raw: unknown, fallbackName = 'Guest'): CollabPersona {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const name = typeof r.name === 'string' ? r.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : ''
  const color = typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#38bdf8'
  const avatar = typeof r.avatar === 'string' && isSafeStaticPath(r.avatar) ? r.avatar : ''
  const status = typeof r.status === 'string' ? r.status.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) : ''
  return { name: name || fallbackName, color, avatar, ...(status ? { status } : {}) }
}

/**
 * The host's Company Mindcraft numbers for the room (Hacker's spec, 18 Dec): people, agents with their owners and the
 * day's leaderboard, names and whole numbers only. Rebuilt from scratch: unknown keys never pass, the host's object is
 * never relayed as it came. A row with a bad name or number is dropped, not mended. Null when nothing is left.
 */
export interface CollabStats {
  users: { user: string; carbonMin: number; siliconNetMin: number }[]
  agents: { name: string; owner: string; netSec: number }[]
  leaderboard: { rank: number; user: string; score: number }[]
}
export const COLLAB_STATS_LIMITS = { users: 16, agents: 32, leaderboard: 16, maxBytes: 4096, number: 10_000_000, rank: 64 }
const STATS_NAME = /^[A-Za-z0-9 ._-]{1,32}$/

function statsName(value: unknown): string | null {
  return typeof value === 'string' && STATS_NAME.test(value) ? value : null
}
function statsNumber(value: unknown, min = 0, max = COLLAB_STATS_LIMITS.number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null
}
function statsRows<T>(raw: unknown, cap: number, row: (r: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(raw)) return []
  const out: T[] = []
  for (const entry of raw) {
    if (out.length >= cap) break
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const clean = row(entry as Record<string, unknown>)
    if (clean) out.push(clean)
  }
  return out
}

export function sanitizeCollabStats(raw: unknown): CollabStats | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const L = COLLAB_STATS_LIMITS
  const users = statsRows(r.users, L.users, row => {
    const user = statsName(row.user), carbonMin = statsNumber(row.carbonMin), siliconNetMin = statsNumber(row.siliconNetMin)
    return user !== null && carbonMin !== null && siliconNetMin !== null ? { user, carbonMin, siliconNetMin } : null
  })
  const agents = statsRows(r.agents, L.agents, row => {
    const name = statsName(row.name), owner = statsName(row.owner), netSec = statsNumber(row.netSec)
    return name !== null && owner !== null && netSec !== null ? { name, owner, netSec } : null
  })
  const leaderboard = statsRows(r.leaderboard, L.leaderboard, row => {
    const rank = statsNumber(row.rank, 1, L.rank), user = statsName(row.user), score = statsNumber(row.score)
    return rank !== null && user !== null && score !== null ? { rank, user, score } : null
  })
  if (!users.length && !agents.length && !leaderboard.length) return null
  const stats: CollabStats = { users, agents, leaderboard }
  // The whole message stays under 4 KB: the last agents go first, then the last people.
  while (JSON.stringify(stats).length > L.maxBytes - 64 && (stats.agents.length || stats.users.length)) {
    if (stats.agents.length) stats.agents.pop()
    else stats.users.pop()
  }
  return JSON.stringify(stats).length <= L.maxBytes - 64 ? stats : null
}

/** A shown agent: its name, colour, static body path, place and heading (never status/work). Online rooms also attach server-verified ownerSid and ownerName. */
export interface CollabAgent {
  id: string
  name: string
  color: string
  avatar: string
  p: [number, number, number]
  yaw: number
  ownerSid?: string
  ownerName?: string
}

function clampFinite(value: unknown, limit: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0
  return Math.max(-limit, Math.min(limit, n))
}

/**
 * Agents' bodies as a room shows them, rebuilt from scratch: a name, a colour, a body that is a static path, a place
 * and a heading. Status / work text and client-claimed owner fields never pass. `idPrefix` is the server's own key for
 * whoever sent them (never a value the sender chose), so nobody can replace another member's agents. Null when it is
 * not a list.
 */
export function sanitizeCollabAgents(raw: unknown, max: number, idPrefix: string): CollabAgent[] | null {
  if (!Array.isArray(raw)) return null
  return raw.slice(0, Math.max(0, max)).map((entry, index) => {
    const r = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry as Record<string, unknown> : {}
    const persona = sanitizePersona(r, `Agent ${index + 1}`)
    const p = Array.isArray(r.p) ? r.p : []
    return {
      id: `${idPrefix}${index}`,
      name: persona.name,
      color: persona.color,
      avatar: persona.avatar,
      p: [clampFinite(p[0], 5000), clampFinite(p[1], 5000), clampFinite(p[2], 5000)] as [number, number, number],
      yaw: clampFinite(r.yaw, 1000),
    }
  })
}

/** A seat's three switches (Hacker's 6A, 19 Dec): who sees me, who can talk to me, my agent cards. */
export type CollabTalk = 'all' | 'host' | 'none'
export interface CollabSwitches { ghost: boolean; talk: CollabTalk; cards: 'shown' | 'hidden' }
export const COLLAB_SWITCHES_DEFAULT: Readonly<CollabSwitches> = Object.freeze({ ghost: false, talk: 'all', cards: 'shown' })
const TALK: ReadonlySet<string> = new Set(['all', 'host', 'none'])

/** Only the three known fields with their known values; anything else is dropped. Null when nothing valid is left. */
export function sanitizeCollabSwitches(raw: unknown): Partial<CollabSwitches> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  // Own fields only: nothing inherited (a __proto__ in the message) is read as a switch.
  const own = (key: string) => Object.prototype.hasOwnProperty.call(raw, key) ? (raw as Record<string, unknown>)[key] : undefined
  const r = { ghost: own('ghost'), talk: own('talk'), cards: own('cards') }
  const out: Partial<CollabSwitches> = {}
  if (typeof r.ghost === 'boolean') out.ghost = r.ghost
  if (typeof r.talk === 'string' && TALK.has(r.talk)) out.talk = r.talk as CollabTalk
  if (r.cards === 'shown' || r.cards === 'hidden') out.cards = r.cards
  return Object.keys(out).length ? out : null
}

/** 8B voice: the room server's LiveKit token for this seat, as the page takes it (every field checked again). */
export interface CollabVoiceToken { url: string; room: string; token: string; exp: number; speak: boolean }
export type CollabVoiceOffWhy = 'ghost' | 'unavailable' | 'off' | 'quiet' | 'used-up' | 'day-used'
export type CollabVoiceRefusedWhy = 'listen-only' | 'ghost' | 'used-up' | 'day-used'
export type CollabVoiceRequest = { t: 'voice-wake' } | { t: 'voice-ready' } | { t: 'voice'; on: boolean }
export type CollabVoiceResponse =
  | { t: 'voice-wake' }
  | ({ t: 'voice' } & CollabVoiceToken)
  | { t: 'voice-allow'; sids: string[] }
  | { t: 'voice-off'; why: CollabVoiceOffWhy }
  | { t: 'voice-refused'; why: CollabVoiceRefusedWhy }

function voiceField(raw: unknown, key: string): unknown {
  return raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, key)
    ? (raw as Record<string, unknown>)[key] : undefined
}

export function sanitizeCollabVoiceRequest(raw: unknown): CollabVoiceRequest | null {
  const t = voiceField(raw, 't')
  if (t === 'voice-wake' || t === 'voice-ready') return { t }
  const on = voiceField(raw, 'on')
  return t === 'voice' && typeof on === 'boolean' ? { t, on } : null
}

export function sanitizeCollabCanTalk(raw: unknown): boolean {
  return voiceField(raw, 'canTalk') === true
}

export interface CollabVoiceSeatFields { voiceIdentity?: string | null; voiceReady?: true; listenOnly?: true }
export function sanitizeCollabVoiceSeat(raw: unknown, sid: string): CollabVoiceSeatFields {
  const id = voiceField(raw, 'voiceIdentity')
  const valid = typeof id === 'string' && VOICE_IDENTITY.test(id) && id.split('.')[0] === sid
  const restricted = voiceField(raw, 'listenOnly')
  return {
    voiceIdentity: valid ? id : null,
    ...(valid && voiceField(raw, 'voiceReady') === true ? { voiceReady: true } : {}),
    ...(restricted !== undefined && restricted !== false ? { listenOnly: true } : {}),
  }
}

export function sanitizeCollabVoiceRefused(raw: unknown): CollabVoiceRefusedWhy | null {
  const why = voiceField(raw, 'why')
  return why === 'listen-only' || why === 'ghost' || why === 'used-up' || why === 'day-used' ? why : null
}
const VOICE_ROOM_ID = /^collab-[A-Za-z0-9_-]{22}$/
const VOICE_JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const VOICE_IDENTITY = /^[A-Za-z0-9_-]{8}(?:\.[A-Za-z0-9_-]{1,32})?$/
const VOICE_TOKEN_MAX = 2048
/** A room has at most 16 people, so a seat's voice-allow names at most 15 others. */
const VOICE_ALLOW_MAX = 16

/** A LiveKit address: wss:// with no user, password, query or fragment (ws:// only on this machine). */
export function collabVoiceUrlOk(url: string): boolean {
  let u: URL
  try { u = new URL(url) } catch { return false }
  if (u.username || u.password || u.search || u.hash) return false
  if (u.protocol === 'wss:') return true
  return u.protocol === 'ws:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
}

/** {t:'voice'} from the room server -> the token, or null when any field is off. */
export function sanitizeCollabVoice(raw: unknown): CollabVoiceToken | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const own = (key: string) => Object.prototype.hasOwnProperty.call(raw, key) ? (raw as Record<string, unknown>)[key] : undefined
  const url = own('url'), room = own('room'), token = own('token'), exp = own('exp')
  if (typeof url !== 'string' || url.length > 256 || !collabVoiceUrlOk(url)) return null
  if (typeof room !== 'string' || !VOICE_ROOM_ID.test(room)) return null
  if (typeof token !== 'string' || token.length > VOICE_TOKEN_MAX || !VOICE_JWT.test(token)) return null
  if (typeof exp !== 'number' || !Number.isSafeInteger(exp) || exp <= 0) return null
  return { url, room, token, exp, speak: own('speak') === true }
}

/** {t:'voice-allow'} -> the seat ids that may hear this seat's mic (seat-shaped, each once, at most 16). */
export function sanitizeCollabVoiceAllow(raw: unknown): string[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const sids = Object.prototype.hasOwnProperty.call(raw, 'sids') ? (raw as Record<string, unknown>).sids : undefined
  if (!Array.isArray(sids) || sids.length > VOICE_ALLOW_MAX) return null
  const out: string[] = []
  for (const sid of sids) {
    if (typeof sid !== 'string' || !VOICE_IDENTITY.test(sid)) return null
    if (!out.includes(sid)) out.push(sid)
  }
  return out
}

/** {t:'voice-off'} -> why (anything else is a plain off). */
export function sanitizeCollabVoiceOff(raw: unknown): CollabVoiceOffWhy {
  const why = voiceField(raw, 'why')
  return why === 'ghost' || why === 'unavailable' || why === 'quiet' || why === 'used-up' || why === 'day-used' ? why : 'off'
}
