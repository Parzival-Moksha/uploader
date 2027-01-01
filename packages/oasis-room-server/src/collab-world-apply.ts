/**
 * Online Oasis v1: the server's own copy of an open Online World (contract 4; Hacker's spec 2 and 4).
 *
 * The room holds the world as plain data and applies each allowed mut to it, so the store gets the truth and a seat that
 * enters later gets the world as it is now. Muts arrive already cleaned (sanitizeCollabMutation); they only ever touch
 * the keys a snapshot may carry (COLLAB_WORLD_KEYS), with the same helpers as world-reducer.ts.
 *
 * A mut is refused, and the copy left as it was, when it would take the world past 1.5 MiB, or a record past the
 * cleaner's 400 keys or a list past its 20,000 items (the cleaner would drop that whole field on the next save).
 * The size is kept as a running figure from each changed item's own size, and measured exactly on every save.
 */
import { COLLAB_LIMITS, sanitizeCollabWorld, type CollabMutation } from './collab-sanitize.js'
import { ONLINE_LIMITS } from './collab-online-types.js'
import {
  applyTerrainBrush, createFlatTerrainHeights, deleteRecordKey, paintGroundTiles, patchById, patchTransform,
  removeById, removeGroundTileContaining, upsertById,
} from './world-reducer.js'

type AnyRecord = Record<string, any>
export type ApplyResult = 'changed' | 'relay' | 'too big' | 'bad'

/** Kinds the pages show as they happen but that leave nothing in the world. */
const RELAY_ONLY: ReadonlySet<string> = new Set(['placement_vfx', 'march_order_vfx', 'stroke_started', 'stroke_pointed', 'object_grab'])
const LISTS = ['catalogPlacements', 'craftedScenes', 'lights', 'paintStrokes', 'text3dObjects'] as const
const BAD_IDS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype'])
/** A little room for the commas and keys a running figure does not count. */
const SLOP = 32

const size = (value: unknown): number => value === undefined ? 0 : Buffer.byteLength(JSON.stringify(value))
const idOf = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= 200 && !BAD_IDS.has(value) ? value : null
const listOf = (value: unknown): AnyRecord[] => Array.isArray(value) ? value as AnyRecord[] : []
const recordOf = (value: unknown): AnyRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as AnyRecord : {}
const itemOf = (list: unknown, id: string): AnyRecord | undefined => listOf(list).find(item => item?.id === id)

/** Changes to the world's top-level keys, and how many bytes they add (may be negative). */
interface Change { set: AnyRecord; delta: number }

export class OnlineWorldCopy {
  private state: AnyRecord = {}
  /** Bytes of the world's JSON: exact after each save or reset, a running figure between. */
  private bytesNow = 0
  private text: string | null = null
  /** A change not yet in the store. */
  dirty = false
  /** Goes up with every change: the snapshot version the pages see. */
  version = 0

  constructor(
    snapshot: string | null,
    private readonly maxBytes = ONLINE_LIMITS.snapshotBytes,
    private readonly canonicalize?: (worldObj: Record<string, unknown>) => void,
  ) {
    this.reset(snapshot)
  }

  /** Replace the whole world (load, a revision restored). Cleaned again on the way in (Hacker 2: reads clean too). */
  reset(snapshot: string | null): void {
    let parsed: unknown = {}
    try { parsed = snapshot ? JSON.parse(snapshot) : {} } catch { parsed = {} }
    this.state = sanitizeCollabWorld(parsed) || {}
    this.canonicalize?.(this.state)
    this.text = JSON.stringify(this.state)
    this.bytesNow = Buffer.byteLength(this.text)
    this.dirty = false
    this.version += 1
  }

  get bytes(): number { return this.bytesNow }

  /** Current catalog placement by id, or undefined (for canonicalizing merged object_updated results). */
  placementById(id: string): Record<string, unknown> | undefined {
    const found = itemOf(this.state.catalogPlacements, id)
    return found ? { ...found } : undefined
  }

  /** The world as JSON for the pages (cached until the next change). */
  json(): string {
    if (this.text === null) this.text = JSON.stringify(this.state)
    return this.text
  }

  /**
   * The world as it goes into the store: cleaned again, measured exactly. null when it is somehow past the cap (the
   * caller logs it and keeps the last good save).
   */
  forStore(): string | null {
    const cleaned = sanitizeCollabWorld(this.state) || {}
    this.canonicalize?.(cleaned)
    const text = JSON.stringify(cleaned)
    const bytes = Buffer.byteLength(text)
    if (bytes > this.maxBytes) return null
    this.bytesNow = bytes
    return text
  }

  apply(m: CollabMutation): ApplyResult {
    if (RELAY_ONLY.has(m.kind)) return 'relay'
    const change = this.changeFor(m.kind, m.payload)
    if (!change) return 'bad'
    if (change === 'too big') return 'too big'
    // Nothing of it is in the world (an update of a thing already gone): the pages may still show it.
    if (Object.keys(change.set).length === 0) return 'relay'
    for (const [key, value] of Object.entries(change.set)) {
      if (Array.isArray(value) ? value.length > COLLAB_LIMITS.arrayItems : value && typeof value === 'object' && Object.keys(value).length > COLLAB_LIMITS.keysPerObject) return 'too big'
    }
    if (this.bytesNow + change.delta > this.maxBytes) return 'too big'
    Object.assign(this.state, change.set)
    this.bytesNow = Math.max(0, this.bytesNow + change.delta)
    this.text = null
    this.dirty = true
    this.version += 1
    return 'changed'
  }

  private changeFor(kind: string, p: AnyRecord): Change | 'too big' | null {
    const s = this.state
    const upsert = (key: string, item: unknown): Change | null => {
      const id = idOf((item as AnyRecord | null)?.id)
      if (!id || !item || typeof item !== 'object' || Array.isArray(item)) return null
      const before = itemOf(s[key], id)
      return { set: { [key]: upsertById(s[key], item as AnyRecord) }, delta: size(item) - size(before) + SLOP }
    }
    const patch = (key: string): Change | 'too big' | null => {
      const id = idOf(p.id)
      if (!id) return null
      const before = itemOf(s[key], id)
      if (!before) return { set: {}, delta: 0 }
      const updates = recordOf(p.updates)
      if ('id' in updates && updates.id !== id) return null
      const after = { ...before, ...updates }
      if (Object.keys(after).length > COLLAB_LIMITS.keysPerObject) return 'too big'
      return { set: { [key]: patchById(s[key], id, updates) }, delta: size(after) - size(before) + SLOP }
    }
    const remove = (key: string): Change | null => {
      const id = idOf(p.id)
      if (!id) return null
      return { set: { [key]: removeById(s[key], id) }, delta: -size(itemOf(s[key], id)) }
    }
    const whole = (key: string, value: unknown): Change => ({ set: { [key]: value }, delta: size(value) - size(s[key]) + SLOP })

    switch (kind) {
      case 'object_added': return upsert('catalogPlacements', p)
      case 'object_updated': return patch('catalogPlacements')
      case 'object_transformed': {
        const id = idOf(p.id)
        if (!id || !Array.isArray(p.position)) return null
        const transforms = recordOf(s.transforms)
        const next = patchTransform(transforms, id, p)
        return { set: { transforms: next }, delta: size(next[id]) - size(transforms[id]) + id.length + SLOP }
      }
      case 'object_removed': {
        const id = idOf(p.id)
        if (!id) return null
        const set: AnyRecord = {}
        let delta = 0
        for (const key of LISTS) {
          const gone = itemOf(s[key], id)
          if (!gone) continue
          set[key] = removeById(s[key], id)
          delta -= size(gone)
        }
        const transforms = recordOf(s.transforms)
        if (transforms[id] !== undefined) {
          set.transforms = deleteRecordKey(transforms, id)
          delta -= size(transforms[id])
        }
        return { set, delta }
      }
      case 'crafted_scene_added': return upsert('craftedScenes', p)
      case 'crafted_scene_updated': return patch('craftedScenes')
      case 'sky_changed':
        return typeof p.skyBackgroundId === 'string' ? whole('skyBackgroundId', p.skyBackgroundId) : null
      case 'ground_changed':
        return typeof p.groundPresetId === 'string' ? whole('groundPresetId', p.groundPresetId) : null
      case 'ground_painted': {
        if (![p.cx, p.cz].every(n => typeof n === 'number') || typeof p.presetId !== 'string') return null
        return whole('groundTiles', paintGroundTiles(s.groundTiles, p.cx, p.cz, p.presetId, Number(p.size || 1), Number(p.stretch || 1)))
      }
      case 'ground_tile_erased':
        if (typeof p.x !== 'number' || typeof p.z !== 'number') return null
        return whole('groundTiles', removeGroundTileContaining(s.groundTiles, p.x, p.z))
      case 'ground_tiles_cleared': return whole('groundTiles', {})
      case 'terrain_brushed':
        if (typeof p.x !== 'number' || typeof p.z !== 'number') return null
        return whole('terrainHeights', applyTerrainBrush(s.terrainHeights, p.x, p.z, p))
      case 'terrain_reset': return whole('terrainHeights', createFlatTerrainHeights())
      case 'light_added': return upsert('lights', p.light)
      case 'light_updated': return patch('lights')
      case 'light_removed': return remove('lights')
      case 'stroke_ended': return upsert('paintStrokes', p.finalStroke)
      case 'stroke_updated': return patch('paintStrokes')
      case 'stroke_removed': return remove('paintStrokes')
      case 'text3d_added': return upsert('text3dObjects', p)
      case 'text3d_updated': return patch('text3dObjects')
      case 'text3d_removed': return remove('text3dObjects')
      default: return null
    }
  }
}
