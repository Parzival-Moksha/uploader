// ░▒▓ SOLID THINGS: bumping, sliding, standing on them ▓▒░
// The owner, 27 Nov: "I can walk through the ASI pill podium... and walk through everything... could we do physics?...
// take the component of the vector that's pointing left or right and have the character drift"; and 6 Dec, with his
// first guest: "these dunes off on the horizon... I kinda wanna climb them... Give all of the objects rigid bodies."
// The plan he agreed (7c docs/missions/physics.md, Perf's note of 27 Nov): no physics engine. The player is an upright
// cylinder; every solid thing has a shape on the ground plan with a top. Each step is tried against the shapes near it:
//   - a top within STEP of the feet is a floor: the feet step up onto it (a step, a crate after a jump, a dune's slope);
//   - a top higher than that whose bottom is below the head is a wall: the part of the step into it is dropped and the
//     part along it kept (collide and slide), so a palm trunk is slid round and a straight run into a wall stops;
//   - anything whose bottom is above the head is walked under (a crown, an arch's top, a roof's eaves).
// Moving bodies use blockingOnly cylinders: their sides block but their heads are never floors.
// A mover that starts inside a wall can walk out or along it, never deeper (a spawn or an agent's desk placed in one).
// Shapes come from the world's data (crafted primitives: box, sphere, cylinder, cone, capsule; tilted ones as their
// upright box), never from triangles. A dune is a flattened sphere: its top rises steeply at the rim (a jump gets you
// onto it) and gently after that, so you walk up it.

import * as THREE from 'three'
import type { RoomWalls } from './room-camera'
import { visibleStationPieces } from '../studio/station-decor'
import { hasPaintedGroundTiles, TERRAIN_WORLD_SIZE, terrainCarries } from './terrain-brush'

/** The highest a top can be above the feet and still be stepped onto, metres. */
export const STEP = 0.35
/** A bottom this far above the feet or more is walked under. */
export const HEAD = 1.7
/** The player's radius, metres. */
export const RADIUS = 0.25
/** The longest piece a step is tried in: a fast run can't pass through a thin wall. */
export const SUBSTEP = 0.1
/** Grid cell, metres (Perf's note: each mover checks its own and the neighbouring cells, usually 0-20 shapes). */
export const CELL = 4

export type SolidShape = 'box' | 'ellipsoid' | 'cylinder' | 'cone'

/** An upright shape: centre, half sizes along its own axes, its turn about the vertical (cos, sin). */
export interface Solid {
  shape: SolidShape
  cx: number; cy: number; cz: number
  hx: number; hy: number; hz: number
  cos: number; sin: number
  /** Moving bodies block at their sides but never support feet or allow a step onto their head. */
  blockingOnly?: boolean
}

/** Static grid and the small per-frame body list share the same collision query. */
export interface ModelSurfaces {
  cameraContact?(from: THREE.Vector3, to: THREE.Vector3, skip?: ReadonlySet<string>): number
  floor(x: number, z: number, limit: number, above?: boolean): number | null
  blocker(x: number, z: number, nx: number, nz: number, feetY: number, radius: number): [number, number] | null
  /** True when a stationary body at `(x, feetY, z)` hits an overhead surface below `HEAD` or overlaps a wall within `radius`. */
  obstructed?(x: number, z: number, feetY: number, radius: number): boolean
}
export interface SolidQuery {
  at(x: number, z: number): readonly Solid[]
  surfaces?: ModelSurfaces
  groundless?: boolean
  loading?: boolean
  /** True when the world has authored floor-bearing geometry (even if pending or past PENDING_GIVE_UP_MS). */
  hasAuthoredFloors?: boolean
  /** Painted ground tiles on groundless worlds (same shared store map; O(1) WeakMap bitmap lookup). */
  groundTiles?: Readonly<Record<string, string>>
  /** True when the world's terrain height map has sculpted relief (`hasTerrainRelief`). */
  terrainRelief?: boolean
  /** Preset IDs actually rendered by GroundPlane (built-in + custom with texture URL/assetName). */
  renderedGroundPresets?: ReadonlySet<string>
}

const bottomOf = (s: Solid) => s.cy - s.hy

function local(s: Solid, x: number, z: number): [number, number] {
  const dx = x - s.cx, dz = z - s.cz
  return [dx * s.cos - dz * s.sin, dx * s.sin + dz * s.cos]
}

/** The shape's top over (x, z), or null when (x, z) is not over it. `r` widens boxes and cylinders by a mover's radius. */
export function topAt(s: Solid, x: number, z: number, r = 0): number | null {
  let [lx, lz] = local(s, x, z)
  // A round shape (a rock, a dune, a cone) approached from outside: the body's edge meets it a radius sooner, so it
  // stops at its face instead of sinking in (Merge Goat). Over it, the top under the centre counts, so slopes climb as before.
  if (r > 0 && (s.shape === 'ellipsoid' || s.shape === 'cone') && (lx / s.hx) ** 2 + (lz / s.hz) ** 2 >= 1) {
    const l = Math.hypot(lx, lz)
    const k = Math.max(0, l - r) / l
    lx *= k; lz *= k
  }
  switch (s.shape) {
    case 'box':
      return Math.abs(lx) <= s.hx + r && Math.abs(lz) <= s.hz + r ? s.cy + s.hy : null
    case 'cylinder': {
      const q = (lx / (s.hx + r)) ** 2 + (lz / (s.hz + r)) ** 2
      return q <= 1 ? s.cy + s.hy : null
    }
    case 'cone': {
      const q = (lx / s.hx) ** 2 + (lz / s.hz) ** 2
      return q <= 1 ? s.cy - s.hy + 2 * s.hy * (1 - Math.sqrt(q)) : null
    }
    case 'ellipsoid': {
      const q = (lx / s.hx) ** 2 + (lz / s.hz) ** 2
      return q < 1 ? s.cy + s.hy * Math.sqrt(1 - q) : null
    }
  }
}

/** Which way out of the shape is from (x, z), flat (unit). */
function normalAt(s: Solid, x: number, z: number): [number, number] {
  const [lx, lz] = local(s, x, z)
  let nx: number, nz: number
  if (s.shape === 'box') {
    if (Math.abs(lx) / s.hx >= Math.abs(lz) / s.hz) { nx = Math.sign(lx) || 1; nz = 0 } else { nx = 0; nz = Math.sign(lz) || 1 }
  } else {
    nx = lx / (s.hx * s.hx); nz = lz / (s.hz * s.hz)
    const l = Math.hypot(nx, nz)
    if (l < 1e-9) { nx = 1; nz = 0 } else { nx /= l; nz /= l }
  }
  // local -> world: the inverse turn
  return [nx * s.cos + nz * s.sin, -nx * s.sin + nz * s.cos]
}

/** The unit shape each crafted primitive is drawn with (CraftedSceneRenderer's PrimitiveGeometry): half sizes. */
const UNIT: Record<string, { shape: SolidShape; h: [number, number, number] }> = {
  box: { shape: 'box', h: [0.5, 0.5, 0.5] },
  sphere: { shape: 'ellipsoid', h: [0.5, 0.5, 0.5] },
  cylinder: { shape: 'cylinder', h: [0.5, 0.5, 0.5] },
  cone: { shape: 'cone', h: [0.5, 0.5, 0.5] },
  capsule: { shape: 'cylinder', h: [0.3, 0.55, 0.3] },
  torus: { shape: 'box', h: [0.55, 0.55, 0.15] },
  plane: { shape: 'box', h: [0.5, 0.5, 0.005] },
}

const _e = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
const _c = new THREE.Vector3()

/** The solid a primitive of `type` makes under world matrix `m`; null for things that are never solid. */
export function solidFromMatrix(type: string, m: THREE.Matrix4): Solid | null {
  const unit = UNIT[type]
  if (!unit) return null
  const el = m.elements
  _c.set(el[12], el[13], el[14])
  for (let i = 0; i < 3; i++) _e[i].set(el[i * 4], el[i * 4 + 1], el[i * 4 + 2]).multiplyScalar(unit.h[i])
  const [ex, ey, ez] = _e
  const hx = ex.length(), hy = ey.length(), hz = ez.length()
  if (!(hx > 1e-4 && hz > 1e-4)) return null
  const upright = hy > 1e-4 && ey.y / hy > 0.98 && Math.abs(ex.y) / hx < 0.05 && Math.abs(ez.y) / hz < 0.05
  if (upright) return { shape: unit.shape, cx: _c.x, cy: _c.y, cz: _c.z, hx, hy, hz, cos: ex.x / hx, sin: -ex.z / hx }
  // Tilted (a plane laid flat, a leaning beam): the upright box around it.
  return {
    shape: 'box', cx: _c.x, cy: _c.y, cz: _c.z,
    hx: Math.abs(ex.x) + Math.abs(ey.x) + Math.abs(ez.x),
    hy: Math.max(0.005, Math.abs(ex.y) + Math.abs(ey.y) + Math.abs(ez.y)),
    hz: Math.abs(ex.z) + Math.abs(ey.z) + Math.abs(ez.z),
    cos: 1, sin: 0,
  }
}

interface SceneLike { id: string; name?: string; position: [number, number, number]; objects: Array<{ type: string; position: [number, number, number]; rotation?: [number, number, number]; scale: [number, number, number]; opacity?: number }> }
type TransformLike = { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }

const _sm = new THREE.Matrix4(), _pm = new THREE.Matrix4(), _wm = new THREE.Matrix4()
const _q = new THREE.Quaternion(), _eu = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3()

function compose(out: THREE.Matrix4, position: [number, number, number], rotation: [number, number, number] | undefined, scale: [number, number, number] | number | undefined) {
  _p.set(position[0], position[1], position[2])
  _q.setFromEuler(_eu.set(rotation?.[0] ?? 0, rotation?.[1] ?? 0, rotation?.[2] ?? 0))
  if (typeof scale === 'number') _s.setScalar(scale)
  else if (scale) _s.set(scale[0], scale[1], scale[2])
  else _s.setScalar(1)
  return out.compose(_p, _q, _s)
}

/** Every crafted primitive's solid, placed as WorldObjects draws it (the scene's transform override, then the piece's). */
export function craftedSolids(scenes: readonly SceneLike[], transforms: Readonly<Record<string, TransformLike | undefined>>, walls?: RoomWalls): Solid[] {
  const out: Solid[] = []
  for (const scene of scenes) {
    const t = transforms[scene.id]
    compose(_sm, t?.position || scene.position, t?.rotation, t?.scale)
    for (const o of visibleStationPieces(scene)) {
      if (o.type !== 'flag' && (!UNIT[o.type] || (typeof o.opacity === 'number' && o.opacity < 0.05))) continue
      if (!Array.isArray(o.position) || !Array.isArray(o.scale)) continue
      compose(_pm, o.position, o.rotation, o.scale)
      _wm.multiplyMatrices(_sm, _pm)
      walls?.add(scene.id, o.type, _wm, o.opacity)
      const s = solidFromMatrix(o.type, _wm)
      if (s) out.push(s)
    }
  }
  return out
}

/** The shapes, filed by grid cell. */
export class SolidIndex {
  readonly solids: Solid[]
  private cells = new Map<string, number[]>()
  private seen: Uint32Array
  private stamp = 0
  constructor(
    solids: Solid[],
    readonly surfaces?: ModelSurfaces,
    readonly groundless = false,
    readonly loading = false,
    readonly hasAuthoredFloors = false,
    readonly walls?: RoomWalls,
    readonly groundTiles?: Readonly<Record<string, string>>,
    readonly terrainRelief = false,
    readonly renderedGroundPresets?: ReadonlySet<string>,
  ) {
    this.solids = solids
    this.seen = new Uint32Array(solids.length)
    solids.forEach((s, i) => {
      const ex = Math.abs(s.cos) * s.hx + Math.abs(s.sin) * s.hz + RADIUS
      const ez = Math.abs(s.sin) * s.hx + Math.abs(s.cos) * s.hz + RADIUS
      for (let gx = Math.floor((s.cx - ex) / CELL); gx <= Math.floor((s.cx + ex) / CELL); gx++) {
        for (let gz = Math.floor((s.cz - ez) / CELL); gz <= Math.floor((s.cz + ez) / CELL); gz++) {
          const key = `${gx},${gz}`
          const list = this.cells.get(key)
          if (list) list.push(i); else this.cells.set(key, [i])
        }
      }
    })
  }
  /** The shapes filed in the cell of (x, z) (each filed in every cell it reaches, widened by RADIUS). */
  at(x: number, z: number): Solid[] {
    const list = this.cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`)
    if (!list) return []
    this.stamp = (this.stamp + 1) >>> 0 || 1
    const out: Solid[] = []
    for (const i of list) { if (this.seen[i] !== this.stamp) { this.seen[i] = this.stamp; out.push(this.solids[i]) } }
    return out
  }
  /** Shallow view sharing the spatial grid, model surfaces, and walls while swapping only painted tiles / relief. */
  withTerrain(
    groundTiles: Readonly<Record<string, string>> | undefined,
    terrainRelief: boolean,
    renderedGroundPresets?: ReadonlySet<string>,
  ): SolidIndex {
    const clone = Object.create(SolidIndex.prototype) as SolidIndex
    Object.assign(clone, {
      solids: this.solids,
      cells: this.cells,
      seen: new Uint32Array(this.solids.length),
      stamp: 0,
      surfaces: this.surfaces,
      groundless: this.groundless,
      loading: this.loading,
      hasAuthoredFloors: this.hasAuthoredFloors,
      walls: this.walls,
      groundTiles,
      terrainRelief,
      renderedGroundPresets,
    })
    return clone
  }
}

/** The highest top under (x, z) that can be stood on from feet at `feetY` (within STEP above them), or null. */
export function floorAt(index: SolidQuery, x: number, z: number, feetY: number): number | null {
  let best = index.surfaces?.floor(x, z, feetY + STEP) ?? null
  for (const s of index.at(x, z)) {
    if (s.blockingOnly) continue
    const top = topAt(s, x, z)
    if (top === null || top > feetY + STEP) continue
    if (best === null || top > best) best = top
  }
  return best
}

/**
 * Resolve an arrival once. A step cancels the search above the head but
 * preserves an elevated spawn until its floor arrives. A later model load
 * elsewhere is never a new arrival. The timeout also bounds a changing
 * queue of files whose individual loading deadlines keep restarting.
 */
export class WalkArrival {
  private until = 0
  private x = 0
  private z = 0
  private stationary = false
  private elevated?: boolean

  begin(x: number, z: number, now = performance.now()) {
    this.x = x
    this.z = z
    this.stationary = true
    this.elevated = undefined
    this.until = now + 60_000
  }

  get waiting() { return this.until !== 0 }
  end() { this.until = 0 }

  /**
   * Somebody stands, and the floor under that very spot is gone while a model is still loading: the model they stand on
   * is being loaded again (a line that broke, another version of the file). They are held as after an arrival. Who walks
   * off an edge still falls: the spot they came from has its floor. (x, z): where they stood in the frame before.
   * `carries`: does the terrain hold anybody there (terrainCarries in fall-return.ts)? With a ground it always does.
   */
  holdLostFloor(index: SolidQuery | null, x: number, z: number, feetY: number, terrainY: number, standing: boolean, carries: boolean, now = performance.now()) {
    if (this.waiting || !standing || !index?.loading) return
    // On the terrain. Without a ground only a painted tile or a sculpted hill carries, and only who stands right on it.
    if (index.groundless ? carries && Math.abs(feetY - terrainY) < 0.05 : feetY <= terrainY + STEP) return
    const support = floorAt(index, x, z, feetY)
    if (support !== null && support >= feetY - STEP) return
    this.begin(x, z, now)
    if (index.groundless) this.elevated = true // a deck hardly above (or below) the terrain's zero too
  }

  floor(index: SolidQuery | null, x: number, z: number, feetY: number, terrainY: number, vy: number, now = performance.now()) {
    if (!index || vy !== 0 || now >= this.until) this.end()
    if (!index) return terrainY
    if (!this.waiting) return walkSurfaceAt(index, x, z, feetY, terrainY)
    if (Math.abs(x - this.x) > .001 || Math.abs(z - this.z) > .001) this.stationary = false
    if (index.loading) {
      // Classify once, before a downhill step can open a gap. Terrain is
      // already available even when a distant model has yet to load.
      this.elevated ??= feetY > terrainY + STEP
      // Retire the hold as soon as the surface under us arrives, even if a
      // different file is still pending. Walking off its edge must then fall.
      const support = floorAt(index, x, z, feetY)
      if (support === null || support < feetY - STEP) {
        if (!this.elevated) return terrainY
        return index.groundless ? feetY : Math.max(feetY, terrainY)
      }
    }
    this.end()
    return walkSurfaceAt(index, x, z, feetY, terrainY, this.stationary)
  }
}

/** True when a groundless world has painted ground tiles or sculpted terrain relief that can carry feet. */
export function hasCarryingBaseTerrain(index: SolidQuery | null | undefined): boolean {
  return Boolean(index && (hasPaintedGroundTiles(index.groundTiles, index.renderedGroundPresets) || index.terrainRelief))
}

/** True when the base ground carries at `(x, z, terrainY)`: always on preset grounds; on
 *  `groundPresetId === 'none'` only on rendered painted tiles or exposed sculpted relief (`terrainCarries`). */
export function groundCarriesAt(
  index: SolidQuery | null | undefined,
  x: number,
  z: number,
  terrainY: number,
): boolean {
  if (!index || !index.groundless) return true
  return terrainCarries(index.groundTiles, index.terrainRelief, x, z, terrainY, index.renderedGroundPresets)
}

/** Highest walkable support at `(x, z)` from feet at `feetY`: solid geometry (`floorAt`) or carrying ground
 *  (`groundCarriesAt`). Returns null over empty void or unpainted holes on a groundless world. */
export function supportFloorAt(
  index: SolidQuery,
  x: number,
  z: number,
  feetY: number,
  terrainY: number,
): number | null {
  const solid = floorAt(index, x, z, feetY)
  if (!groundCarriesAt(index, x, z, terrainY)) return solid
  const terrainSupport = terrainY <= feetY + STEP ? terrainY : null
  if (solid === null) return terrainSupport
  if (terrainSupport === null) return solid
  return Math.max(solid, terrainSupport)
}

/** Shared by the player, XR and agents. With no base preset, zero is empty
 * space unless a painted tile or exposed sculpted relief carries there. */
export function walkSurfaceAt(index: SolidQuery, x: number, z: number, feetY: number, terrainY: number, landing = false): number {
  const support = floorAt(index, x, z, feetY)
  const carries = groundCarriesAt(index, x, z, terrainY)
  if (landing && index.loading && (support === null || support < feetY - STEP)) {
    return index.groundless && !carries ? feetY : Math.max(feetY, terrainY)
  }
  if (!index.groundless) return Math.max(terrainY, support ?? -Infinity)
  if (support !== null) {
    if ((!carries && terrainY <= 0) || terrainY <= support || Math.max(Math.abs(x), Math.abs(z)) > TERRAIN_WORLD_SIZE / 2) return support
    if (terrainY <= feetY + STEP) return terrainY
    // The brush can rise under a stationary visitor by more than one step.
    // Only lift from ground level, never through an intervening storey.
    if (Math.abs(support) > STEP) return support
    const above = floorAt(index, x, z, terrainY - STEP)
    return above !== null && above > support + STEP ? support : terrainY
  }
  if (carries && feetY >= terrainY - STEP) return terrainY
  if (landing && index.surfaces && !index.loading) {
    let above = index.surfaces.floor(x, z, feetY, true)
    // Recover a below-grade start (the lowered Moon), or feet embedded
    // in the first slab. A clear canopy over a normal spawn stays overhead.
    if (above !== null && (feetY < -HEAD || above < feetY + HEAD)) {
      for (let i = 0; i < 8; i++) {
        const next: number | null = index.surfaces.floor(x, z, above + HEAD - 1e-4)
        if (next === null || next <= above + 1e-5) break
        above = next
      }
      return above
    }
  }
  return terrainY
}

/** A shape in the way at (x, z) for feet at `feetY`, or null. */
export function wallAt(index: SolidQuery, x: number, z: number, feetY: number, r = RADIUS, ignore?: ReadonlySet<Solid>): Solid | null {
  for (const s of index.at(x, z)) {
    if (ignore?.has(s) || bottomOf(s) >= feetY + HEAD) continue
    const top = topAt(s, x, z, r)
    if (top !== null && top > feetY + (s.blockingOnly ? 0 : STEP)) return s
  }
  return null
}

/** True when a stationary body at `(x, feetY, z)` has headroom up to `HEAD` and no wall overlap within `radius`. */
export function standingClear(index: SolidQuery, x: number, z: number, feetY: number, radius = RADIUS): boolean {
  if (wallAt(index, x, z, feetY, radius) !== null) return false
  return !(index.surfaces?.obstructed?.(x, z, feetY, radius))
}

export interface SolidMove { x: number; z: number; feetY: number; blocked: boolean }

/**
 * A step from (fromX, fromZ) toward (toX, toZ) for feet at `feetY`, in pieces of at most SUBSTEP: free pieces are
 * taken (stepping up onto any top within STEP), a piece into a wall keeps only its part along the wall. `feetY` comes
 * back raised by what was stepped onto; coming down (off a ledge, down a slope) is the caller's gravity.
 */
export function moveWithSolids(index: SolidQuery, fromX: number, fromZ: number, toX: number, toZ: number, feetY: number, r = RADIUS): SolidMove {
  const dx = toX - fromX, dz = toZ - fromZ
  const dist = Math.hypot(dx, dz)
  if (dist < 1e-6) return { x: fromX, z: fromZ, feetY, blocked: false }
  // Walls it already overlaps (a spawn or a desk placed in one, a landing within its radius of a face) block only a
  // piece that goes deeper into them: it can always walk out, never further in (Merge Goat).
  let inside: Set<Solid> | undefined
  for (let s = wallAt(index, fromX, fromZ, feetY, r); s; s = wallAt(index, fromX, fromZ, feetY, r, inside)) (inside ??= new Set()).add(s)
  const n = Math.ceil(dist / SUBSTEP)
  const sx = dx / n, sz = dz / n
  let x = fromX, z = fromZ, f = feetY, blocked = false
  /** What stops a piece to (nx, nz): a wall there, or an overlapped wall it would go deeper into. */
  const blocker = (nx: number, nz: number): Solid | null => {
    let wall = wallAt(index, nx, nz, f, r, inside)
    // At a curved rim the radius sample suddenly looks back uphill, even though
    // the centre stepped downhill. Let the body leave its own support. Keep the
    // usual inward test below and check for other walls at the very same point.
    while (wall && !wall.blockingOnly && (wall.shape === 'ellipsoid' || wall.shape === 'cone')) {
      const support = topAt(wall, x, z)
      if (support === null || support > f + STEP || (topAt(wall, nx, nz) ?? -Infinity) > f + STEP) break
      ;(inside ??= new Set()).add(wall)
      wall = wallAt(index, nx, nz, f, r, inside)
    }
    if (wall || !inside) return wall
    for (const w of inside) {
      if (topAt(w, nx, nz, r) === null) continue
      const [ox, oz] = normalAt(w, x, z)
      if ((nx - x) * ox + (nz - z) * oz < -1e-9) return w
    }
    return null
  }
  let normal: [number, number] | null = null
  const stepTo = (nx: number, nz: number): boolean => {
    const wall = blocker(nx, nz)
    normal = wall ? normalAt(wall, x, z) : index.surfaces?.blocker(x, z, nx, nz, f, r) ?? null
    if (normal) return false
    x = nx; z = nz
    const floor = floorAt(index, x, z, f)
    if (floor !== null && floor > f) f = floor
    return true
  }
  for (let i = 0; i < n; i++) {
    if (stepTo(x + sx, z + sz)) continue
    blocked = true
    // The way out at where it stands now (on a curve, the blocked point's normal would aim the slide back in).
    const [nx, nz] = normal!
    const into = sx * nx + sz * nz
    const tx = sx - into * nx, tz = sz - into * nz
    if (Math.hypot(tx, tz) > 1e-5 && stepTo(x + tx, z + tz)) continue
    // A corner: try each axis alone, the larger one first.
    const axes: Array<[number, number]> = Math.abs(sx) >= Math.abs(sz) ? [[sx, 0], [0, sz]] : [[0, sz], [sx, 0]]
    if (!axes.some(([ax, az]) => Math.hypot(ax, az) > 1e-5 && stepTo(x + ax, z + az))) break
  }
  return { x, z, feetY: f, blocked }
}

/** Off by hand (localStorage 'oasis-solids' = 'off'): walking through everything again, as before 6 Dec. */
export function solidsOn(): boolean {
  try { return typeof window === 'undefined' || window.localStorage?.getItem('oasis-solids') !== 'off' } catch { return true }
}
