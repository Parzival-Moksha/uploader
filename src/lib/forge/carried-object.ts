// What the player carries between worlds (components/forge/CarryObject.tsx, Marc's PR 12): kept in this browser's
// localStorage, so anything read back is untrusted (another tab, an older build, a hand edit). It is rebuilt piece by
// piece through the craft validator (Merge Goat, 19 Dec): finite numbers within bounds, a capped count and overall
// size, and never a thumbnail URL or a model name from storage. Out-of-bounds values refuse the whole thing rather than
// being clamped, so a carried thing is never quietly reshaped.

import type { CraftedPrimitive, CraftedScene } from '../conjure/types'
import { validatePrimitive } from '../craft-stream'

export const CARRY_STORAGE_KEY = 'oasis-carried-object'
/** Things wider than this (metres, any side, after their scale) are part of the world, not something to carry. */
export const CARRY_MAX_SIZE = 3.2
/** At most this many pieces in a carried thing. */
export const CARRY_MAX_OBJECTS = 200

export type Vec3 = [number, number, number]

export interface CarriedObject {
  scene: CraftedScene
  rotation: Vec3
  scale: number | Vec3
  /** His yaw when he picked it up: set down, it turns with him by as much as he turned since. */
  pickupYaw: number
  fromWorldId: string
  /**
   * A set-down or pick-up sent to a world and not yet acknowledged (Merge Goat on PR 12): written before the save goes
   * out, so a G after a refusal, a lost answer or a reload checks that world before it places or takes again.
   */
  pending?: CarryPending
}

export interface CarryPending {
  kind: 'placing' | 'taking'
  /** The crafted scene's id in that world: the copy set down, or the thing taken. */
  sceneId: string
  worldId: string
  /** When it was sent (ms): another tab's fresh marker is still waiting for its answer. */
  at: number
}

/** A world id's shape (world-1734..., world-welcome-hub-system): the marker's id goes into an /api/worlds/ path, so no dots or slashes (Hacker). */
const WORLD_ID_SHAPE = /^[A-Za-z0-9_-]{1,200}$/

function carryPending(raw: unknown): CarryPending | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const p = raw as Record<string, unknown>
  if (p.kind !== 'placing' && p.kind !== 'taking') return undefined
  const sceneId = text(p.sceneId, 200, '')
  const worldId = typeof p.worldId === 'string' && WORLD_ID_SHAPE.test(p.worldId) ? p.worldId : ''
  if (!sceneId || !worldId || !finite(p.at)) return undefined
  return { kind: p.kind, sceneId, worldId, at: p.at }
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Three finite numbers, each within ±limit; anything else is null. */
function vec3(raw: unknown, limit: number): Vec3 | null {
  if (!Array.isArray(raw) || raw.length !== 3 || !raw.every(finite)) return null
  if (raw.some(n => Math.abs(n) > limit)) return null
  return [raw[0], raw[1], raw[2]]
}

/** Bounds for one piece, in the thing's own space (the overall size cap below is the real limit). */
export const CARRY_POSITION_LIMIT = 10000
export const CARRY_PIECE_SCALE_LIMIT = 1000
export const CARRY_ROTATION_LIMIT = 1000

function text(raw: unknown, max: number, fallback: string): string {
  return typeof raw === 'string' && raw.trim() ? raw.slice(0, max) : fallback
}

/** A number field as stored: absent, or finite numbers only (the craft validator maps with Number: null becomes 0, NaN passes). */
function rawNumbers(value: unknown, allowSingle: boolean): boolean {
  if (value === undefined) return true
  if (allowSingle && finite(value)) return true
  return Array.isArray(value) && value.length === 3 && value.every(finite)
}

/** One piece: its stored numbers checked as they are, then the craft validator, then bounds. */
function piece(raw: unknown): CraftedPrimitive | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!rawNumbers(r.position, false) || !rawNumbers(r.rotation, false) || !rawNumbers(r.scale, true)) return null
  const p = validatePrimitive(raw)
  if (!p) return null
  const position = vec3(p.position, CARRY_POSITION_LIMIT)
  const scale = vec3(p.scale, CARRY_PIECE_SCALE_LIMIT)
  if (!position || !scale) return null
  const rotation = p.rotation === undefined ? undefined : vec3(p.rotation, CARRY_ROTATION_LIMIT)
  if (rotation === null) return null
  return { ...p, position, scale, ...(rotation ? { rotation } : {}) }
}

/** A carried scale: one finite number or three, each between 0.01 and 50. */
function carriedScale(raw: unknown): number | Vec3 | null {
  const ok = (n: number) => n >= 0.01 && n <= 50
  if (finite(raw)) return ok(raw) ? raw : null
  const v = vec3(raw, 50)
  return v && v.every(ok) ? v : null
}

/** Largest side of a scene in its own space (a rotated piece can reach as far as its longest side any way). */
export function carriedSceneSize(objects: CraftedPrimitive[]): number {
  if (!objects.length) return 0
  let lo: Vec3 = [Infinity, Infinity, Infinity]
  let hi: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const o of objects) {
    const s = Array.isArray(o.scale) ? o.scale : [1, 1, 1]
    const r = Math.max(Math.abs(s[0]), Math.abs(s[1]), Math.abs(s[2])) / 2
    lo = [Math.min(lo[0], o.position[0] - r), Math.min(lo[1], o.position[1] - r), Math.min(lo[2], o.position[2] - r)]
    hi = [Math.max(hi[0], o.position[0] + r), Math.max(hi[1], o.position[1] + r), Math.max(hi[2], o.position[2] + r)]
  }
  return Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
}

export function scaleFactor(scale: number | Vec3 | undefined): number {
  if (typeof scale === 'number') return scale
  if (Array.isArray(scale)) return Math.max(scale[0], scale[1], scale[2])
  return 1
}

/** Rebuilds a carried thing from anything (parsed storage, or a scene taken from the world). Null when it is not one. */
export function sanitizeCarried(raw: unknown): CarriedObject | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const s = o.scene as Record<string, unknown> | undefined
  if (!s || typeof s !== 'object' || !Array.isArray(s.objects)) return null
  if (s.objects.length === 0 || s.objects.length > CARRY_MAX_OBJECTS) return null
  const objects: CraftedPrimitive[] = []
  for (const each of s.objects) {
    const p = piece(each)
    if (!p) return null
    objects.push(p)
  }
  const scale = carriedScale(o.scale ?? 1)
  if (scale === null) return null
  // Still something small enough to hold: storage cannot hand back a building.
  if (carriedSceneSize(objects) * scaleFactor(scale) > CARRY_MAX_SIZE) return null
  const rotation = o.rotation === undefined ? [0, 0, 0] as Vec3 : vec3(o.rotation, CARRY_ROTATION_LIMIT)
  if (!rotation) return null
  const scene: CraftedScene = {
    // No thumbnailUrl and no model: a stored path or name is never trusted.
    id: text(s.id, 120, 'crafted-carried'),
    name: text(s.name, 120, 'Carried thing'),
    prompt: typeof s.prompt === 'string' ? s.prompt.slice(0, 2000) : '',
    objects,
    position: [0, 0, 0],
    createdAt: text(s.createdAt, 64, new Date(0).toISOString()),
  }
  return {
    scene,
    rotation,
    scale,
    pickupYaw: finite(o.pickupYaw) ? o.pickupYaw : 0,
    fromWorldId: text(o.fromWorldId, 200, ''),
    ...(carryPending(o.pending) ? { pending: carryPending(o.pending) } : {}),
  }
}

/** Storage as the carry code sees it; injectable for tests. */
export interface CarryStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** What is held right now, read fresh from storage every time (another tab may have picked up or set down). */
export function readCarried(storage: CarryStorage | null): { held: CarriedObject | null; occupied: boolean } {
  if (!storage) return { held: null, occupied: false }
  let raw: string | null
  try { raw = storage.getItem(CARRY_STORAGE_KEY) } catch { return { held: null, occupied: false } }
  if (raw === null) return { held: null, occupied: false }
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { parsed = null }
  const held = sanitizeCarried(parsed)
  // A broken entry is not something held, and does not block a pick-up.
  return { held, occupied: held !== null }
}

/** Writes what is held, and reads it back: true only when storage really holds it now. */
export function writeCarried(storage: CarryStorage | null, next: CarriedObject): boolean {
  if (!storage) return false
  const value = JSON.stringify(next)
  try {
    storage.setItem(CARRY_STORAGE_KEY, value)
    return storage.getItem(CARRY_STORAGE_KEY) === value
  } catch {
    return false
  }
}

export function clearCarried(storage: CarryStorage | null): boolean {
  if (!storage) return false
  try {
    storage.removeItem(CARRY_STORAGE_KEY)
    return storage.getItem(CARRY_STORAGE_KEY) === null
  } catch {
    return false
  }
}
