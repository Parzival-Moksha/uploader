/**
 * What the host's page shares with a Collab Room, built from its own store: the world (cut down and cleaned by the
 * same allowlist the collab server uses) and the agents shown as bodies (a name, a static body path, a place; no
 * status, model, session or window). Pure, so it is tested without a page.
 */
import { isSafeStaticPath, sanitizeCollabWorld } from '../../../packages/oasis-room-server/src/collab-sanitize'

/** The collab server's caps (packages/oasis-room-server/src/collab-hub.ts COLLAB_DEFAULTS). */
export const COLLAB_SNAPSHOT_MAX_CHARS = 1536 * 1024
/** Host upload chunks: at most 24K chars (the server takes up to 48K) and at most 60 KB once JSON-escaped and
 *  UTF-8 encoded, so a whole snap frame stays under the server's 64 KB message cap for any letters. */
export const COLLAB_SNAPSHOT_CHUNK_CHARS = 24 * 1024
export const COLLAB_SNAPSHOT_CHUNK_BYTES = 60 * 1024
export const COLLAB_SNAPSHOT_MAX_CHUNKS = 80
export const COLLAB_MAX_AGENTS = 12

type Vec3 = [number, number, number]

export interface CollabWorldSource {
  terrainParams: unknown
  terrainHeights: unknown
  groundPresetId: unknown
  groundTiles: unknown
  craftedScenes: unknown
  placedCatalogAssets: unknown
  transforms: Record<string, { position?: Vec3; rotation?: Vec3; scale?: Vec3 | number }>
  worldLights: unknown
  worldSkyBackground: unknown
  worldSpawn: unknown
  worldZoneStarts?: unknown
  paintStrokes: unknown
  text3dObjects: unknown
  placedAgentAvatars: Array<{ id: string; agentType?: string; label?: string; avatar3dUrl?: string; position?: Vec3; rotation?: Vec3 }>
}

/** The shared world as text (cleaned), or null when it would not fit the room's cap. */
export function collabWorldText(state: CollabWorldSource): string | null {
  const world = sanitizeCollabWorld({
    terrain: state.terrainParams,
    terrainHeights: state.terrainHeights,
    groundPresetId: state.groundPresetId,
    groundTiles: state.groundTiles,
    craftedScenes: state.craftedScenes,
    catalogPlacements: state.placedCatalogAssets,
    transforms: state.transforms,
    lights: state.worldLights,
    skyBackgroundId: state.worldSkyBackground,
    spawn: state.worldSpawn,
    zoneStarts: state.worldZoneStarts,
    paintStrokes: state.paintStrokes,
    text3dObjects: state.text3dObjects,
  })
  if (!world) return null
  const text = JSON.stringify(world)
  // The server counts the world in chars; the page also holds it to the same number in sent bytes.
  if (text.length > COLLAB_SNAPSHOT_MAX_CHARS) return null
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) bytes += sentBytes(text, i)
  if (bytes > COLLAB_SNAPSHOT_MAX_CHARS) return null
  if (chunkCollabText(text).length > COLLAB_SNAPSHOT_MAX_CHUNKS) return null
  return text
}

/** What the code unit at i costs once it sits in a JSON string and goes out as UTF-8 (a surrogate pair is counted
 *  on its first half, 4 bytes; its second half costs 0). */
function sentBytes(text: string, i: number): number {
  const c = text.charCodeAt(i)
  if (c === 0x22 || c === 0x5c) return 2
  if (c < 0x20) return c === 0x08 || c === 0x0c || c === 0x0a || c === 0x0d || c === 0x09 ? 2 : 6
  if (c < 0x80) return 1
  if (c < 0x800) return 2
  if (c >= 0xd800 && c <= 0xdbff) {
    const next = text.charCodeAt(i + 1)
    return next >= 0xdc00 && next <= 0xdfff ? 4 : 6
  }
  if (c >= 0xdc00 && c <= 0xdfff) {
    const prev = i > 0 ? text.charCodeAt(i - 1) : 0
    return prev >= 0xd800 && prev <= 0xdbff ? 0 : 6
  }
  return 3
}

/** Cuts the world into upload chunks by chars and by sent bytes; never between the halves of a surrogate pair. */
export function chunkCollabText(text: string, maxChars = COLLAB_SNAPSHOT_CHUNK_CHARS, maxBytes = COLLAB_SNAPSHOT_CHUNK_BYTES): string[] {
  const parts: string[] = []
  let start = 0
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i)
    const pair = c >= 0xd800 && c <= 0xdbff && i + 1 < text.length
      && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff
    const width = pair ? 2 : 1
    const cost = sentBytes(text, i)
    if (i > start && (i + width - start > maxChars || bytes + cost > maxBytes)) {
      parts.push(text.slice(start, i))
      start = i
      bytes = 0
    }
    bytes += cost
    if (pair) i += 1
  }
  if (start < text.length) parts.push(text.slice(start))
  return parts.length ? parts : ['']
}

export interface CollabAgentCard { name: string; avatar: string; p: Vec3; yaw: number }

function shortName(value: string): string {
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return clean.slice(0, 40)
}

/** The agents standing in the world, as bodies only: name, a static body path, where they stand. */
export function collabAgentCards(state: Pick<CollabWorldSource, 'placedAgentAvatars' | 'transforms'>): CollabAgentCard[] {
  const cards: CollabAgentCard[] = []
  for (const avatar of state.placedAgentAvatars || []) {
    if (cards.length >= COLLAB_MAX_AGENTS) break
    if (!avatar || typeof avatar.id !== 'string') continue
    const override = state.transforms?.[avatar.id]
    const p = override?.position || avatar.position || [0, 0, 0]
    const r = override?.rotation || avatar.rotation || [0, 0, 0]
    const name = shortName(avatar.label || avatar.agentType || '') || `Agent ${cards.length + 1}`
    const body = typeof avatar.avatar3dUrl === 'string' && isSafeStaticPath(avatar.avatar3dUrl) ? avatar.avatar3dUrl : ''
    cards.push({
      name,
      avatar: body,
      p: [Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0],
      yaw: Number(r[1]) || 0,
    })
  }
  return cards
}
