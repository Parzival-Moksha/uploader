// Crafted shapes use their existing grid. GLBs use one worker-built triangle
// tree per file, transformed for each placement. Keep the lower box for
// unsupported models, failed workers and the explicit compatibility switch.
import * as THREE from 'three'
import { craftedGeometrySettled } from './ground-guard'
import { CameraPlacements, cameraWrapperRevision, RoomWalls } from './room-camera'
import { WalkSurfaces } from './model-surfaces'
import { walkModel, walkRevision } from './walk-model'
import { SolidIndex, craftedSolids, type Solid } from './solids'
import { boardSlabs } from '../studio/board-surfaces'
import { hasPaintedGroundTiles } from './terrain-brush'

/** How far up from a model's base its footprint reaches, metres. */
export const LOWER_PART = 1.8
/** Vertices read per model at most (larger meshes are sampled evenly). */
const MAX_VERTICES = 200_000
/** While only transforms change (a drag), rebuilt at most this often; the last change always lands (Perf, 6 Dec). */
export const DRAG_REBUILD_MS = 250
/** Models placed but not loaded yet are looked for again after 1, 2, 4, 8, 8... s, and no more after a minute (a dead
 *  URL or a deleted conjured asset never loads; a scene walk every second all evening would be a hitch each time; Perf).
 *  A model that loads after that (a slow first load on the deployed Oasis) is walk-through until the next world, list
 *  or drag rebuild. */
export const PENDING_FIRST_MS = 1000
export const PENDING_MAX_MS = 8000
export const PENDING_GIVE_UP_MS = 60_000

const _v = new THREE.Vector3(), _inv = new THREE.Matrix4(), _m = new THREE.Matrix4(), _box = new THREE.Box3()

/**
 * The model's own meshes under its wrapper group: not the selection and hover rings (any ring geometry), not the
 * click proxy (a box round the whole model, crown and all), nothing tagged notSolid. `placeholder`: the loading box
 * (WorldObjects' PlaceholderBox) is still there, so the model is not loaded yet (Merge Goat on 8d59cfd3).
 */
export function modelMeshes(group: THREE.Object3D, solidModel = false): { meshes: THREE.Mesh[]; skinned: boolean; placeholder: boolean } {
  const meshes: THREE.Mesh[] = []
  let skinned = false, placeholder = false
  group.traverse(o => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || mesh.userData?.notSolid || mesh.userData?.oasisSelectionProxy) return
    if (mesh.userData?.oasisPlaceholder) { placeholder = true; return }
    if (!solidModel && (mesh as THREE.SkinnedMesh).isSkinnedMesh) { skinned = true; return }
    if ((mesh.geometry as THREE.BufferGeometry & { type?: string })?.type === 'RingGeometry') return
    if (mesh.geometry?.attributes?.position) meshes.push(mesh)
  })
  return { meshes, skinned, placeholder }
}

/** What a model's box was made from: its meshes (count and first geometry), so a finished load replaces a cached box. */
export function meshSetKey(meshes: readonly THREE.Mesh[]): string {
  return `${meshes.length}:${meshes[0]?.geometry?.uuid ?? ''}`
}

/** The box around a placed model's lower part; null: nothing solid in it; undefined: its meshes are not loaded yet. */
export function modelSolid(group: THREE.Object3D, found = modelMeshes(group)): Solid | null | undefined {
  group.updateWorldMatrix(true, true)
  const { meshes, skinned, placeholder } = found
  if (skinned) return null
  if (placeholder || !meshes.length) return undefined
  let base = Infinity, highest = -Infinity
  for (const mesh of meshes) {
    const g = mesh.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    _box.copy(g.boundingBox!).applyMatrix4(mesh.matrixWorld)
    base = Math.min(base, _box.min.y)
    highest = Math.max(highest, _box.max.y)
  }
  if (!Number.isFinite(base)) return null
  const total = meshes.reduce((n, m) => n + m.geometry.attributes.position.count, 0)
  const stride = Math.max(1, Math.ceil(total / MAX_VERTICES))
  _inv.copy(group.matrixWorld).invert()
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  // Its top: the model's own, or LOWER_PART up from its base (a tall box has vertices only at its corners, so the
  // lower part's own vertices may all sit at the base).
  const top = Math.min(highest, base + LOWER_PART)
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position
    _m.multiplyMatrices(_inv, mesh.matrixWorld) // mesh -> the model's own frame
    for (let i = 0; i < pos.count; i += stride) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
      if (_v.y > base + LOWER_PART) continue
      _v.fromBufferAttribute(pos, i).applyMatrix4(_m)
      if (_v.x < minX) minX = _v.x; if (_v.x > maxX) maxX = _v.x
      if (_v.z < minZ) minZ = _v.z; if (_v.z > maxZ) maxZ = _v.z
    }
  }
  if (!(maxX > minX && maxZ > minZ && top > base)) return null
  const e = group.matrixWorld.elements
  const sx = Math.hypot(e[0], e[1], e[2]), sz = Math.hypot(e[8], e[9], e[10])
  const hx = ((maxX - minX) / 2) * sx, hz = ((maxZ - minZ) / 2) * sz
  if (hx < 0.05 || hz < 0.05) return null
  _v.set((minX + maxX) / 2, 0, (minZ + maxZ) / 2).applyMatrix4(group.matrixWorld)
  const ax = e[0] / (sx || 1), az = e[2] / (sx || 1), al = Math.hypot(ax, az) || 1
  return { shape: 'box', cx: _v.x, cy: (base + top) / 2, cz: _v.z, hx, hy: (top - base) / 2, hz, cos: ax / al, sin: -az / al }
}

interface PlacementLike { id: string; solid?: boolean; catalogId?: string; imageUrl?: string; videoUrl?: string }
type TransformLike = { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }
export interface WorldSolidsInput {
  groundPresetId?: string | null
  groundTiles?: Readonly<Record<string, string>>
  terrainRelief?: boolean
  renderedGroundPresets?: ReadonlySet<string>
  world: string
  scene: THREE.Object3D
  craftedScenes: readonly Parameters<typeof craftedSolids>[0][number][]
  placedCatalogAssets: readonly PlacementLike[]
  worldConjuredAssetIds: readonly string[]
  transforms: Readonly<Record<string, TransformLike | undefined>>
  version: (...parts: object[]) => string
}

/** Placements that are models (not pictures, videos or portals). */
export function isModelPlacement(p: PlacementLike): boolean {
  return p.solid !== false && !p.imageUrl && !p.videoUrl && !/portal/i.test(p.catalogId || '')
}

interface RebuildState { structure: string; transforms: string; at: number; pending: boolean; tries: number; since: number }

/** When to rebuild: `structure` (world, lists) at once; `transforms` alone at most every DRAG_REBUILD_MS; models still
 *  loading after a doubling wait (PENDING_*), never after PENDING_GIVE_UP_MS. */
export function shouldRebuild(prev: RebuildState | null, structure: string, transforms: string, now: number): boolean {
  if (!prev || prev.structure !== structure) return true
  if (prev.transforms !== transforms) return now - prev.at >= DRAG_REBUILD_MS
  if (!prev.pending || now - prev.since >= PENDING_GIVE_UP_MS) return false
  return now - prev.at >= Math.min(PENDING_MAX_MS, PENDING_FIRST_MS * 2 ** prev.tries)
}

/** Each model's box, kept while its group and its transform entry are the same objects. */
const perModel = new WeakMap<THREE.Object3D, { t: TransformLike | undefined; meshes: string; solid: Solid | null }>()

function walkModelsOn() {
  try { return typeof window === 'undefined' || window.localStorage?.getItem('oasis-model-solids') !== 'boxes' }
  catch { return true }
}

interface WorldIndex extends RebuildState {
  craftedKey: string
  crafted: { id: string; solids: Solid[] }[]
  authoredWalls: RoomWalls
  rendered: Set<string>
  hidden: Set<string>
  walls: RoomWalls
  viewTransforms: WorldSolidsInput['transforms']
  viewKey: string
  terrainKey: string
  placements: CameraPlacements
  index: SolidIndex
}
// A player inside a newly arrived piece temporarily has a different grid from the rest of the world.
export interface WorldSolidCache { current: WorldIndex | null }
const shared: WorldSolidCache = { current: null }

// Match SelectableWrapper's local position, Euler angles and scale. On
// rebuild the gizmo can already be mid-drag or back at its starting point.
function matchesAuthored(o: THREE.Object3D, scene: WorldSolidsInput['craftedScenes'][number], t?: TransformLike) {
  const [x, y, z] = t?.position ?? scene.position
  const [rx, ry, rz] = t?.rotation ?? [0, 0, 0]
  const s = t?.scale ?? 1
  return o.position.x === x && o.position.y === y && o.position.z === z &&
    o.rotation.x === rx && o.rotation.y === ry && o.rotation.z === rz &&
    (typeof s === 'number' ? o.scale.x === s && o.scale.y === s && o.scale.z === s
      : o.scale.x === s[0] && o.scale.y === s[1] && o.scale.z === s[2])
}

/** The world's solids now: crafted pieces plus placed models, rebuilt as shouldRebuild says. */
export function worldSolidIndex(input: WorldSolidsInput, now = Date.now(), cache = shared): SolidIndex {
  const state = cache.current
  const { world, craftedScenes, placedCatalogAssets, worldConjuredAssetIds, transforms, version } = input
  const models = new Set<string>(worldConjuredAssetIds)
  // Explicit solidity keeps a fallback footprint even for glass or a moving rig.
  const explicit = new Set(placedCatalogAssets.filter(p => p.solid === true).map(p => p.id))
  for (const p of placedCatalogAssets) if (isModelPlacement(p)) models.add(p.id)
  const own = [...craftedScenes.map(s => transforms[s.id]), ...[...models].map(id => transforms[id])].filter((t): t is TransformLike => !!t)
  const exact = walkModelsOn()
  const groundless = input.groundPresetId === 'none'
  const renderedGroundPresets = groundless ? input.renderedGroundPresets : undefined
  const groundTiles = groundless && hasPaintedGroundTiles(input.groundTiles, renderedGroundPresets) ? input.groundTiles : undefined
  const terrainRelief = groundless && Boolean(input.terrainRelief)
  const terrainKey = `${groundTiles ? version(groundTiles as object) : ''}|${renderedGroundPresets ? version(renderedGroundPresets) : ''}|${terrainRelief}`
  const structure = `${world}|${input.scene.uuid}|${cameraWrapperRevision(input.scene)}|${groundless}|${exact ? walkRevision() : 'box'}|${version(craftedScenes as object, placedCatalogAssets as object, worldConjuredAssetIds as object)}`
  const transformKey = own.length ? version(...own) : ''
  const expired = state?.index.loading && now - state.since >= PENDING_GIVE_UP_MS
  if (state && !expired && !shouldRebuild(state, structure, transformKey, now)) {
    // Movement deliberately throttles drag rebuilds. Refresh just the moved
    // camera blockers now so even the first frame uses their new transforms.
    if (state.viewKey !== transformKey) {
      for (const s of craftedScenes) {
        if (state.rendered.has(s.id) || state.viewTransforms[s.id] === transforms[s.id]) continue
        state.walls.remove(s.id)
        craftedSolids([s], transforms, state.walls)
      }
      state.viewKey = transformKey
      state.viewTransforms = transforms
    }
    if (state.placements.refresh(now)) {
      if (state.terrainKey !== terrainKey) {
        state.terrainKey = terrainKey
        state.index = state.index.withTerrain(groundTiles, terrainRelief, renderedGroundPresets)
      }
      return state.index
    }
  }
  const craftedOwn = craftedScenes.map(s => transforms[s.id]).filter((t): t is TransformLike => !!t)
  const craftedKey = `${world}|${version(craftedScenes as object, ...craftedOwn)}`
  const cached = state?.craftedKey === craftedKey ? state : null
  const authoredWalls = cached?.authoredWalls ?? new RoomWalls()
  // Keep the authored shapes for Show. Visibility belongs to the mounted
  // wrapper and can change without a new scene list or transform.
  const crafted = cached?.crafted ?? craftedScenes.map(room => ({
    id: room.id, solids: craftedSolids([room], transforms, authoredWalls),
  }))
  const walls = authoredWalls.forView()
  const rendered = new Set<string>()
  const hidden = new Set<string>()
  const modelBoxes: Solid[] = []
  let pending = false
  const placements = new CameraPlacements(walls.moving)
  let surfaces: WalkSurfaces | undefined
  if (models.size || craftedScenes.length) {
    const rooms = new Map(craftedScenes.map(s => [s.id, s]))
    input.scene.traverse(o => {
      const id = o.userData?.oasisObjectId as string | undefined
      if (!id) return
      const room = rooms.get(id)
      if (room) {
        rendered.add(id)
        if (!o.visible) hidden.add(id)
        const sync = () => {
          walls.remove(id)
          if (!o.visible) return
          craftedSolids([room], { [id]: { position: o.position.toArray(),
            rotation: [o.rotation.x, o.rotation.y, o.rotation.z], scale: o.scale.toArray() } }, walls)
        }
        if (!o.visible || !matchesAuthored(o, room, transforms[id])) sync()
        placements.watch(o, sync)
        return
      }
      if (!models.has(id)) return
      models.delete(id)
      if (!o.visible) {
        placements.watch(o, () => {}) // recheck on Show
        return
      }
      const model = exact && walkModel(o)
      if (model) {
        if (model.pending) { pending = true; return }
        if (model.tree) {
          surfaces ??= new WalkSurfaces()
          surfaces.add(model.tree, model.matrix, id)
          placements.watch(o, () => {
            model.instance.updateWorldMatrix(true, false)
            surfaces?.moveCameraModel(id, model.matrix)
          })
          return
        }
        // A registered model with no static surfaces intentionally passes
        // through unless the placement specifically requests a solid object.
        if (!explicit.has(id)) return
      }
      const found = modelMeshes(o, explicit.has(id))
      const meshes = meshSetKey(found.meshes)
      const kept = perModel.get(o)
      const fresh = !!kept && kept.t === transforms[id] && kept.meshes === meshes && !found.placeholder
      const s: Solid | null | undefined = fresh ? kept!.solid : modelSolid(o, found)
      if (s !== undefined && !fresh) perModel.set(o, { t: transforms[id], meshes, solid: s })
      if (s === undefined) pending = true
      else if (s) modelBoxes.push(s)
    })
    if (models.size) pending = true // placed, not in the scene yet
  }
  // The waiting for unloaded models starts over with a new structure; a retry that still finds some waits twice as long.
  const again = !!state && state.structure === structure && state.pending
  const tries = again && pending ? state!.tries + 1 : 0
  const since = again ? state!.since : now
  // Hide/Show changes neither the authored list nor the transform key. Drop
  // both cached step and height answers, even on an unrelated rebuild.
  const previous = state?.hidden
  if ((previous?.size ?? 0) !== hidden.size || (previous && [...hidden].some(id => !previous.has(id)))) {
    craftedGeometrySettled()
  }
  // Include unmounted rooms until their wrappers arrive, preserving spawn
  // support. Keep the existing collision order, crafted pieces before models.
  const solids: Solid[] = []
  for (const room of crafted) {
    if (hidden.has(room.id)) continue
    for (const piece of room.solids) solids.push(piece)
  }
  for (const box of modelBoxes) solids.push(box)
  solids.push(...boardSlabs(input.scene))
  // Hiding the last authored pad does not turn a void into the starter grid.
  const hasAuthoredFloors = pending || Boolean(surfaces) || modelBoxes.some(s => !s.blockingOnly)
    || crafted.some(room => room.solids.some(s => !s.blockingOnly))
  const index = new SolidIndex(solids, surfaces, groundless, pending && now - since < PENDING_GIVE_UP_MS, hasAuthoredFloors, walls, groundTiles, terrainRelief, renderedGroundPresets)
  cache.current = { structure, transforms: transformKey, at: now, pending, tries, since, craftedKey, crafted, walls, index,
    authoredWalls, rendered, hidden, placements, viewTransforms: transforms, viewKey: transformKey, terrainKey }
  return index
}
