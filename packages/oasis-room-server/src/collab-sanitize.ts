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
  'object_added', 'object_updated', 'object_removed', 'object_transformed',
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
  'lights', 'skyBackgroundId', 'spawn', 'paintStrokes', 'text3dObjects', 'savedAt',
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
])

/** Display text: may hold any characters (shown as text, never loaded). */
const TEXT_KEYS: ReadonlySet<string> = new Set(['text', 'name', 'label', 'title', 'description', 'caption'])

const STATIC_PREFIXES = [
  'models', 'avatars', 'animations', 'audio', 'ground', 'hdri', 'skies', 'sky-thumbs', 'thumbs', 'portal-thumbs',
  'images', 'icons', 'ui', 'fonts', 'media-library', 'crafted-starter', 'crafted-thumbs', 'studio-pack', 'cats',
  'generated-images', 'generated-videos', 'generated-voices', 'conjured',
]
const STATIC_EXTENSIONS = ['glb', 'gltf', 'vrm', 'fbx', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'mp3', 'ogg', 'wav', 'm4a', 'mp4', 'webm', 'hdr', 'exr', 'ktx2']
const STATIC_PATH = new RegExp(`^/(?:${STATIC_PREFIXES.join('|').replace(/-/g, '\\-')})/[A-Za-z0-9_\\-./]{1,300}\\.(?:${STATIC_EXTENSIONS.join('|')})$`, 'i')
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
  if (value.includes('..') || value.includes('//') || value.includes('/.')) return false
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

/** A world snapshot cut down to what may cross, cleaned; null when it is not an object. */
export function sanitizeCollabWorld(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: Record<string, unknown> = {}
  for (const key of COLLAB_WORLD_KEYS) {
    const value = (raw as Record<string, unknown>)[key]
    if (value === undefined) continue
    const cleaned = cleanCollabValue(value, key)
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
