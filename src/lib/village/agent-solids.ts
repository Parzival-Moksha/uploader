// ░▒▓ AGENT SOLIDS — agents stand on, walk over, and stop at the world's real triangles ▓▒░
// Uses Wizard's shared worldSolidIndex / moveWithSolids / walkSurfaceAt contract (solids.ts,
// world-solids.ts) so village agents and placed avatars share the exact same physical world as
// PlayerAvatar and OasisVR: real stairs, pillars, balconies, roofs, and groundless single-model
// worlds like The Kintsugi Moon (without hand-placed walk boxes).

import { createContext, useContext } from 'react'
import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import { effectiveWorldSceneKey, useCollabSession } from '../collab/collab-session'
import { geometryVersion } from '../forge/ground-guard'
import { bodyStep } from '../forge/jump'
import { PlacementRaycaster, placementSurfacePoint } from '../forge/placement-surface'
import { floorAt, hasCarryingBaseTerrain, moveWithSolids, RADIUS, solidsOn, standingClear, STEP, supportFloorAt, walkSurfaceAt, type SolidIndex, type SolidQuery } from '../forge/solids'
import { hasTerrainRelief, sampleTerrainHeightAt } from '../forge/terrain-brush'
import { renderedGroundPresetIds } from '../forge/ground-textures'
import { worldSolidIndex } from '../forge/world-solids'
import { groundPointOnTerrain, type Ray } from './agent-selection'

/** Seconds an agent may push into an impassable wall with no horizontal progress before settling. */
export const AGENT_WALL_PIN_SETTLE_S = 0.45
/** Seconds a returning agent may stay pinned against an impassable wall before snapping home. */
export const AGENT_RETURN_PIN_S = 2.0
/** Horizontal jump larger than this is a teleport / portal exit (land directly, don't sweep walls). */
const TELEPORT_STEP_M = 2.0
/** Maximum distance (metres) for right-click "walk to a place" surface picks. */
export const AGENT_DEST_MAX_DISTANCE = 120

export interface VillageSolidsContextValue {
  /** Shared once-per-frame SolidIndex updated by VillageWorld (never allocates or walks per agent). */
  solidsRef: { current: SolidIndex | null }
  /** Increments only when the SolidIndex reference changes (world switch, load, BVH ready, transform edit). */
  version: number
}

const DEFAULT_SOLIDS_REF: { current: SolidIndex | null } = { current: null }

let liveVillageSolids: SolidIndex | null = null
const solidsSnapshotListeners = new Set<() => void>()

/** Updated by VillageWorld whenever the active world's SolidIndex changes, for imperative callers like summon arrival. */
export function setVillageSolidsSnapshot(solids: SolidIndex | null): void {
  if (liveVillageSolids === solids) return
  liveVillageSolids = solids
  solidsSnapshotListeners.forEach(listener => listener())
}

/** Subscribe to updates to the active world's SolidIndex snapshot (used by summon loading recheck). */
export function subscribeVillageSolidsSnapshot(listener: () => void): () => void {
  solidsSnapshotListeners.add(listener)
  return () => { solidsSnapshotListeners.delete(listener) }
}

/** Latest SolidIndex for the active world (null if village not mounted or solids disabled). */
export function getVillageSolidsSnapshot(): SolidIndex | null {
  return liveVillageSolids
}

export const VillageSolidsContext = createContext<VillageSolidsContextValue>({
  solidsRef: DEFAULT_SOLIDS_REF,
  version: 0,
})

export function useVillageSolids(): VillageSolidsContextValue {
  return useContext(VillageSolidsContext)
}

/**
 * Query the shared cached world solid index using the exact same key shape as PlayerAvatar and
 * OasisVR so all callers hit worldSolidIndex's O(1) cache in the same frame.
 * No body cylinder list for the agent itself.
 */
export function queryAgentWorldSolids(scene: THREE.Object3D, now = Date.now()): SolidIndex | null {
  if (!solidsOn()) return null
  const s = useOasisStore.getState()
  return worldSolidIndex({
    world: effectiveWorldSceneKey(s.activeWorldId, useCollabSession.getState()),
    scene,
    groundPresetId: s.groundPresetId,
    groundTiles: s.groundTiles,
    terrainRelief: hasTerrainRelief(s.terrainHeights),
    renderedGroundPresets: renderedGroundPresetIds(s.customGroundPresets),
    craftedScenes: s.craftedScenes,
    placedCatalogAssets: s.placedCatalogAssets,
    worldConjuredAssetIds: s.worldConjuredAssetIds,
    transforms: s.transforms,
    version: geometryVersion,
  }, now)
}

/**
 * Initial height estimate for placing an agent in a world:
 * - On groundless worlds (`groundPresetId === 'none'`), use `worldSpawn.position[1]` when finite
 *   so agents don't start buried at lowered terrain (e.g. -12 in The Kintsugi Moon).
 * - On ordinary ground worlds (grass, sand, stone, etc.), always use `terrainY` so a high spawn
 *   never hangs agents in the air while loading or seats them onto a roof over their desk.
 */
export function initialAgentHintY(
  worldSpawn: { position?: readonly [number, number, number] } | null | undefined,
  terrainY: number,
  groundPresetId?: string | null,
): number {
  if (groundPresetId !== 'none') return terrainY
  const sy = worldSpawn?.position?.[1]
  return typeof sy === 'number' && Number.isFinite(sy) ? sy : terrainY
}

/**
 * Hint height and landing flag for a placed world avatar receiving an `initialPosition` prop:
 * 1. On a later write where the saved `[x, y, z]` is identical to the previous saved `[x, y, z]`,
 *    or already matches where the avatar stands (e.g. it just walked there and wrote its pose),
 *    keep `currentY` with `landing = false`.
 * 2. Otherwise (first placement in a world, or any real move to a different saved pose), treat it
 *    as a fresh landing (`landing = true`), consulting `initialAgentHintY` when `storedY ≈ 0`
 *    (spawn height on groundless worlds so `[1,0,1] -> [2,0,1]` stays at 14.5; terrain height on
 *    ordinary ground so `[1,3.1,0] -> [1,0,0]` drops cleanly to 0).
 */
export function resolvePlacedAvatarHintY(args: {
  storedPosition: readonly [number, number, number]
  previousStoredPosition?: readonly [number, number, number] | null
  currentPosition: readonly [number, number, number]
  firstPlacement: boolean
  worldSpawn: { position?: readonly [number, number, number] } | null | undefined
  terrainY: number
  groundPresetId?: string | null
}): { hintY: number; landing: boolean } {
  const { storedPosition, previousStoredPosition, currentPosition, firstPlacement, worldSpawn, terrainY, groundPresetId } = args
  const [x, storedY, z] = storedPosition
  const [curX, curY, curZ] = currentPosition
  if (!firstPlacement) {
    const sameStoredPos = previousStoredPosition != null
      && Math.abs(previousStoredPosition[0] - x) <= 1e-4
      && Math.abs(previousStoredPosition[1] - storedY) <= 1e-4
      && Math.abs(previousStoredPosition[2] - z) <= 1e-4
    const alreadyStandingThere = Number.isFinite(curX)
      && Number.isFinite(curY)
      && Number.isFinite(curZ)
      && Math.abs(curX - x) <= 1e-2
      && Math.abs(curY - storedY) <= 1e-2
      && Math.abs(curZ - z) <= 1e-2
    if (sameStoredPos || alreadyStandingThere) {
      const hintY = Number.isFinite(curY) ? curY : storedY
      return { hintY, landing: false }
    }
  }
  const hintY = Math.abs(storedY) <= 1e-4
    ? initialAgentHintY(worldSpawn, terrainY, groundPresetId)
    : storedY
  return { hintY, landing: true }
}

/** Standing floor height at (x, z) from previous/hint height `prevY`. */
export function resolveAgentSurfaceY(
  solids: SolidQuery | null,
  x: number,
  z: number,
  prevY: number,
  terrainY: number,
  landing = false,
  groundlessFallback = false,
): number {
  if (!solids) return groundlessFallback ? prevY : terrainY
  return walkSurfaceAt(solids, x, z, prevY, terrainY, landing)
}

export interface AgentFloorLandingState {
  awaitingMesh: boolean
  settledWorld: string | null
  elevated?: boolean
}

export function createAgentFloorLandingState(): AgentFloorLandingState {
  return { awaitingMesh: false, settledWorld: null, elevated: undefined }
}

/**
 * Tracks when an agent should pass `landing = true` to `walkSurfaceAt`:
 * - Only for the initial arrival in a world (once a groundless world first receives real model
 *   surfaces and stops loading, even after a long wait; or when a non-groundless world first finishes loading).
 * - Classifies `elevated` once before any downhill step so terrain walkers follow downhill slopes
 *   immediately even while a distant model is still loading, while elevated spawns hold their height.
 * - Retires early as soon as real support arrives under the agent (even if another model is still pending).
 * - Once settled in `worldKey`, later asset loads (e.g. placing a new crate/model under `ground=none`)
 *   never re-arm `landing = true`, so agents standing or walking under roofs/trees never snap upward.
 */
export function takeAgentFloorLanding(
  state: AgentFloorLandingState,
  solids: SolidQuery | null,
  worldKey: string,
  x: number,
  z: number,
  feetY: number,
  terrainY: number,
): { landing: boolean; holdLoading: boolean } {
  if (!solids) {
    state.awaitingMesh = false
    state.settledWorld = null
    state.elevated = undefined
    return { landing: false, holdLoading: false }
  }
  if (state.settledWorld === worldKey) {
    state.awaitingMesh = false
    return { landing: false, holdLoading: false }
  }
  const floorReady = (Boolean(solids.surfaces) || hasCarryingBaseTerrain(solids)) && !solids.loading
  state.awaitingMesh = Boolean(solids.groundless) && !floorReady

  if (solids.loading) {
    state.elevated ??= feetY > terrainY + STEP
    const support = supportFloorAt(solids, x, z, feetY, terrainY)
    if (support !== null && support >= feetY - STEP) {
      state.settledWorld = worldKey
      state.awaitingMesh = false
      state.elevated = undefined
      return { landing: false, holdLoading: false }
    }
    return { landing: false, holdLoading: state.elevated }
  }
  if (solids.groundless && !floorReady) {
    return { landing: false, holdLoading: false }
  }
  state.settledWorld = worldKey
  state.elevated = undefined
  return { landing: true, holdLoading: false }
}

export interface AgentSolidStepInput {
  solids: SolidQuery | null
  fromX: number
  fromZ: number
  toX: number
  toZ: number
  feetY: number
  vy: number
  dt: number
  terrainYAt: (x: number, z: number) => number
  radius?: number
  /** True on initial placement, teleport, portal exit, or index.loading -> ready recovery. */
  landing?: boolean
}

export interface AgentSolidStepResult {
  x: number
  z: number
  y: number
  vy: number
  blocked: boolean
  moved: boolean
}

/**
 * Advance an agent from (fromX, fromZ, feetY) toward (toX, toZ) against the world's real solids:
 * - Collides and slides along real walls and pillars (moveWithSolids, STEP=0.35, HEAD=1.7)
 * - Climbs real stairs and ramps up to STEP per substep
 * - Steps smoothly down stairs (<= SNAP_DOWN) and falls cleanly off taller ledges (bodyStep)
 * - On groundless worlds (groundPresetId === 'none'), refuses to walk off solid floors into empty void
 * - On teleports / portal exits / loading->ready recovery (`landing = true`), lands directly on the floor
 */
export function stepAgentWithSolids(input: AgentSolidStepInput): AgentSolidStepResult {
  const {
    solids,
    fromX,
    fromZ,
    toX,
    toZ,
    feetY,
    vy,
    dt,
    terrainYAt,
    radius = RADIUS,
    landing = false,
  } = input

  if (!solids) {
    const y = terrainYAt(toX, toZ)
    const moved = Math.hypot(toX - fromX, toZ - fromZ) > 1e-5 || Math.abs(y - feetY) > 1e-5
    return { x: toX, z: toZ, y, vy: 0, blocked: false, moved }
  }

  const horizDist = Math.hypot(toX - fromX, toZ - fromZ)
  if (landing && horizDist > TELEPORT_STEP_M) {
    const terrainY = terrainYAt(toX, toZ)
    const y = walkSurfaceAt(solids, toX, toZ, feetY, terrainY, true)
    return { x: toX, z: toZ, y, vy: 0, blocked: false, moved: true }
  }

  const move = moveWithSolids(solids, fromX, fromZ, toX, toZ, feetY, radius)
  let x = move.x
  let z = move.z
  let nextFeetY = move.feetY
  let blocked = move.blocked

  // Groundless world edge guard: an agent currently standing on solid geometry or painted/sculpted
  // carrying ground never walks off into empty void or unpainted holes, even while an unrelated model loads.
  // Slide along the edge along X or Z if possible.
  if (
    solids.groundless
    && !landing
    && horizDist > 1e-6
    && supportFloorAt(solids, fromX, fromZ, feetY, terrainYAt(fromX, fromZ)) !== null
    && supportFloorAt(solids, x, z, nextFeetY, terrainYAt(x, z)) === null
  ) {
    blocked = true
    const tryX = Math.abs(x - fromX) > 1e-5 && supportFloorAt(solids, x, fromZ, feetY, terrainYAt(x, fromZ)) !== null
    const tryZ = Math.abs(z - fromZ) > 1e-5 && supportFloorAt(solids, fromX, z, feetY, terrainYAt(fromX, z)) !== null
    if (tryX && (!tryZ || Math.abs(x - fromX) >= Math.abs(z - fromZ))) {
      const m = moveWithSolids(solids, fromX, fromZ, x, fromZ, feetY, radius)
      if (supportFloorAt(solids, m.x, m.z, m.feetY, terrainYAt(m.x, m.z)) !== null) {
        x = m.x
        z = m.z
        nextFeetY = m.feetY
      } else {
        x = fromX
        z = fromZ
        nextFeetY = feetY
      }
    } else if (tryZ) {
      const m = moveWithSolids(solids, fromX, fromZ, fromX, z, feetY, radius)
      if (supportFloorAt(solids, m.x, m.z, m.feetY, terrainYAt(m.x, m.z)) !== null) {
        x = m.x
        z = m.z
        nextFeetY = m.feetY
      } else {
        x = fromX
        z = fromZ
        nextFeetY = feetY
      }
    } else {
      x = fromX
      z = fromZ
      nextFeetY = feetY
    }
  }

  const terrainY = terrainYAt(x, z)
  const groundY = walkSurfaceAt(solids, x, z, nextFeetY, terrainY, landing)

  let y: number
  let nextVy: number
  if (landing || groundY >= nextFeetY) {
    y = groundY
    nextVy = 0
  } else {
    const stepped = bodyStep({ y: nextFeetY, vy }, groundY, dt, false)
    y = stepped.body.y
    nextVy = stepped.body.vy
  }

  const moved = Math.hypot(x - fromX, z - fromZ) > 1e-5 || Math.abs(y - feetY) > 1e-5
  return { x, z, y, vy: nextVy, blocked, moved }
}

/** Default clearance kept between two agents' standing spots (metres). */
export const AGENT_SPOT_MIN_GAP = 1.05
/** Maximum upward step allowed when rescuing/placing an agent near a reference height (never climbs roofs). */
export const AGENT_SPOT_MAX_RISE = 1.15
/** Maximum downward drop allowed when placing/rescuing an agent near a reference height. */
export const AGENT_SPOT_MAX_DROP = 1.5

export interface OccupiedSpot {
  x: number
  z: number
  minGap?: number
  /** When true, relaxed and tiny-platform passes never shrink `minGap` below this floor (e.g. visit's FOLLOW.asideDistance). */
  hard?: boolean
  /** Horizontal body half-width (metres) of an agent/person standing here, used to avoid sightline occlusion. */
  bodyRadius?: number
}

export interface FreeStandingSpotInput {
  solids: SolidQuery | null
  /** Preferred horizontal target. */
  x: number
  z: number
  /** Reference height (player's Y when brought/summoned/followed, or seat/home hint Y). */
  refY: number
  terrainYAt: (x: number, z: number) => number
  /** Optional anchor to stay near and level with (e.g. the player when bringing/following/summoning). */
  anchor?: { x: number; z: number; y?: number } | null
  /** Last-resort anchor on groundless worlds when the target is far beyond an island edge (e.g. worldSpawn). */
  fallbackAnchor?: { x: number; z: number; y?: number } | null
  /** Other avatars/agents (and owner) that must not be overlapped. */
  occupied?: readonly OccupiedSpot[]
  /** Default minimum horizontal separation from `occupied` entries. */
  minGap?: number
  /** Maximum horizontal search radius in metres. */
  maxRadius?: number
  /** Maximum height above `refY` allowed (prevents climbing onto roofs). */
  maxRise?: number
  /** Maximum height below `refY` allowed (prevents dropping into pits/lower tiers). */
  maxDrop?: number
  /** Deterministic angle offset in radians so simultaneous arrivals fan out cleanly. */
  angleBias?: number
  /** Agent body radius for wall/masonry clearance checks. */
  radius?: number
  /** Optional horizontal facing `[fx, fz]` from `anchor` (summoning): prefer free spots in front and in view. */
  forward?: readonly [number, number] | null
  /** When true (with `anchor`), reject spots separated from `anchor` by a blocking wall (never behind a wall/house). */
  requireClearPath?: boolean
  /** Horizontal half-width (metres) of the incoming body, used for sightline anti-occlusion during summoning. */
  incomingRadius?: number
}

export interface FreeStandingSpotResult {
  x: number
  y: number
  z: number
  relocated: boolean
  found: boolean
}

function isClearOfOccupied(
  x: number,
  z: number,
  occupied: readonly OccupiedSpot[] | undefined,
  defaultGap: number,
  capGap = Infinity,
): boolean {
  if (!occupied || occupied.length === 0) return true
  for (let i = 0; i < occupied.length; i++) {
    const o = occupied[i]
    const baseGap = o.minGap ?? defaultGap
    const gap = o.hard ? baseGap : Math.min(baseGap, capGap)
    if (gap <= 0) continue
    const dx = x - o.x
    const dz = z - o.z
    if (dx * dx + dz * dz < gap * gap) return false
  }
  return true
}

/**
 * Maximum deviation from the bare y = 0 starter grid plane for an empty groundless world.
 * Hidden lowered terrain (e.g. y = -12 under The Kintsugi Moon) is never a starter grid floor.
 */
const STARTER_PLANE_EPS = 1e-3

function isEmptyGroundlessIndex(solids: SolidQuery | null | undefined): boolean {
  if (!solids || !solids.groundless || solids.loading || solids.surfaces || solids.hasAuthoredFloors || hasCarryingBaseTerrain(solids)) return false
  if ('solids' in solids && Array.isArray((solids as SolidIndex).solids)) {
    return (solids as SolidIndex).solids.every(s => Boolean(s.blockingOnly))
  }
  return false
}

/**
 * True when a `groundPresetId === 'none'` world has finished loading, contains no walkable
 * solid geometry at all, AND the candidate terrain height is the bare y = 0 starter grid plane
 * within the normal vertical step/drop of `refY`. Hidden lowered terrain (e.g. y = -12) and
 * elevated sky-world references (e.g. saved at y = 3 or y = 14.5) return false.
 */
export function isEmptyGroundlessStarterPlane(
  solids: SolidQuery | null | undefined,
  terrainY: number,
  refY?: number,
  maxRise = AGENT_SPOT_MAX_RISE,
  maxDrop = AGENT_SPOT_MAX_DROP,
): boolean {
  if (!isEmptyGroundlessIndex(solids)) return false
  if (!Number.isFinite(terrainY) || Math.abs(terrainY) > STARTER_PLANE_EPS) return false
  if (refY !== undefined) {
    if (!Number.isFinite(refY)) return false
    const allowedDrop = Math.min(maxDrop, AGENT_SPOT_MAX_DROP)
    if (terrainY > refY + maxRise || terrainY < refY - allowedDrop) return false
  }
  return true
}

/**
 * True when a groundless standing/arrival/destination check must require an indexed solid floor
 * under the agent (always true when `solids.groundless` unless the spot is on an eligible empty
 * y = 0 starter plane within the vertical allowance of `refY`).
 */
export function requiresGroundlessSolidFloor(
  solids: SolidQuery | null | undefined,
  terrainY: number,
  refY?: number,
  maxRise = AGENT_SPOT_MAX_RISE,
  maxDrop = AGENT_SPOT_MAX_DROP,
): boolean {
  return Boolean(solids?.groundless) && !isEmptyGroundlessStarterPlane(solids, terrainY, refY, maxRise, maxDrop)
}

/**
 * Evaluate whether `(x, z)` has an unobstructed, supported standing height within
 * `[refY - maxDrop, refY + maxRise]`. Never climbs onto roofs (> refY + maxRise or
 * > terrainY + maxRise on ground worlds when refY is at ground level).
 * Returns `{ y, lifted }` where `lifted` is true if the lower surface at `refY` was
 * obstructed (e.g. embedded inside a raised stone walkway) and we resolved to its clear top.
 */
export function evaluateStandingFloor(
  solids: SolidQuery,
  x: number,
  z: number,
  refY: number,
  terrainY: number,
  maxRise = AGENT_SPOT_MAX_RISE,
  maxDrop = AGENT_SPOT_MAX_DROP,
  radius = RADIUS,
): { y: number; lifted: boolean } | null {
  const groundRoofCap = !solids.groundless && refY <= terrainY + 0.5 ? terrainY + maxRise : Infinity
  const needSolidFloor = requiresGroundlessSolidFloor(solids, terrainY, refY, maxRise, maxDrop)

  const accept = (candY: number): number | null => {
    if (!Number.isFinite(candY)) return null
    if (candY > refY + maxRise || candY < refY - maxDrop) return null
    if (candY > groundRoofCap) return null
    if (needSolidFloor) {
      const sup = supportFloorAt(solids, x, z, candY, terrainY)
      if (sup === null || Math.abs(sup - candY) > 0.25) return null
    }
    if (!standingClear(solids, x, z, candY, radius)) return null
    return candY
  }

  const baseY = walkSurfaceAt(solids, x, z, refY, terrainY, true)
  const direct = accept(baseY)
  if (direct !== null) return { y: direct, lifted: false }

  // If the lower surface was obstructed (e.g. embedded inside a 0.55–0.9 m raised stone path
  // whose top paving lies right above the feet), check whether the exposed top within maxRise
  // is a clear, walkable surface (never a roof, because maxRise <= 1.15 m).
  const above = solids.surfaces?.floor(x, z, baseY + 0.08, true) ?? null
  if (above !== null && above > baseY + 0.05) {
    const lifted = accept(above)
    if (lifted !== null) return { y: lifted, lifted: true }
  }
  const nearTop = floorAt(solids, x, z, refY + maxRise)
  if (nearTop !== null && nearTop > baseY + 0.05) {
    const lifted = accept(nearTop)
    if (lifted !== null) return { y: lifted, lifted: true }
  }
  return null
}

const SEARCH_RINGS = [0.65, 1.35, 2.2, 3.2, 4.5, 6.2, 8.2]
const ANCHOR_SEARCH_RINGS = [0.65, 1.35, 2.2, 3.2]
const ANCHOR_RINGS = [1.45, 2.2, 3.0, 4.2, 5.8, 7.4]
/** Hard cap on new solid-surface evaluations per search so even worst-case failures inside dense meshes stay fast. */
const MAX_SPOT_EVALS = 108

/**
 * Find the nearest free standing place (floor under it, headroom up to HEAD, zero wall/masonry
 * overlap within RADIUS, clear of `occupied` spots, near `refY`, and never on a roof).
 * - Fast O(1) pass-through when `(x, z)` is already clear, supported, and unoccupied.
 * - While a world's solids are still loading with no geometry yet, returns the target unmoved.
 */
export function findFreeStandingSpot(input: FreeStandingSpotInput): FreeStandingSpotResult {
  const {
    solids,
    x,
    z,
    refY,
    terrainYAt,
    anchor = null,
    fallbackAnchor = null,
    occupied,
    minGap = AGENT_SPOT_MIN_GAP,
    maxRadius = 9.0,
    maxRise = AGENT_SPOT_MAX_RISE,
    maxDrop = AGENT_SPOT_MAX_DROP,
    angleBias = 0,
    radius = RADIUS,
    forward = null,
    requireClearPath = false,
    incomingRadius = 0.38,
  } = input

  const targetTerrainY = terrainYAt(x, z)
  if (!solids) {
    return { x, y: targetTerrainY, z, relocated: false, found: true }
  }
  // Don't relocate away before the world's real geometry has loaded at all.
  const hasGeometry = !solids.loading || Boolean(solids.surfaces) || solids.at(x, z).length > 0 || hasCarryingBaseTerrain(solids)
  if (!hasGeometry) {
    const y = walkSurfaceAt(solids, x, z, refY, targetTerrainY, true)
    return { x, y, z, relocated: false, found: false }
  }

  const effMaxDrop = anchor ? maxDrop : Math.max(maxDrop, 2.5)
  const needSolidFloor = requiresGroundlessSolidFloor(solids, targetTerrainY, refY, maxRise, effMaxDrop)
  const baseTargetY = walkSurfaceAt(solids, x, z, refY, targetTerrainY, true)
  const targetSupport = needSolidFloor ? supportFloorAt(solids, x, z, baseTargetY, targetTerrainY) : null
  const targetHasSupport = !needSolidFloor || (
    targetSupport !== null
    && Math.abs(targetSupport - baseTargetY) <= 0.25
  )
  // When anchored to the player (bringing/following/summoning), hold near the player's height.
  // When unanchored (stationary seat/home/load rescue), allow valid lower terraces (e.g. Moon stepwell
  // at y=6.5 under spawn y=14.5) while still capping upward rise (never climbing onto a roof).
  const prefY = anchor && typeof anchor.y === 'number' && Number.isFinite(anchor.y)
    ? anchor.y
    : (targetHasSupport ? baseTargetY : refY)

  const fwdLen = forward ? Math.hypot(forward[0], forward[1]) : 0
  const hasForward = Boolean(anchor && forward && fwdLen > 1e-4)
  const fwdAngle = hasForward ? Math.atan2(forward![1], forward![0]) : 0
  const pathCache = new Map<string, boolean>()
  const pathClear = (cx: number, cz: number): boolean => {
    if (!requireClearPath || !anchor) return true
    const pk = `${Math.round(cx * 20)},${Math.round(cz * 20)}`
    const hit = pathCache.get(pk)
    if (hit !== undefined) return hit
    const step = moveWithSolids(solids, anchor.x, anchor.z, cx, cz, prefY, radius)
    const ok = !step.blocked && Math.hypot(step.x - cx, step.z - cz) <= 0.1
    pathCache.set(pk, ok)
    return ok
  }

  const isSightlineBlocked = (cx: number, cz: number): boolean => {
    if (!hasForward || !anchor || !occupied || occupied.length === 0) return false
    const dcx = cx - anchor.x
    const dcz = cz - anchor.z
    const dC = Math.hypot(dcx, dcz)
    if (dC < 1e-4) return false
    const ucx = dcx / dC
    const ucz = dcz / dC
    for (let i = 0; i < occupied.length; i++) {
      const o = occupied[i]
      if (!o.bodyRadius || o.bodyRadius <= 0) continue
      const dox = o.x - anchor.x
      const doz = o.z - anchor.z
      const dO = Math.hypot(dox, doz)
      // Only guard sightlines against nearby bodies in the front group, not distant village desks across the plaza.
      if (dO < 0.3 || dO > 7.5) continue
      const uox = dox / dO
      const uoz = doz / dO
      if (ucx * uox + ucz * uoz <= 0.5) continue
      if (dC < dO) {
        // New body stands closer than existing body `o`: reject if it would hide `o`.
        const perp = Math.abs(uox * dcz - uoz * dcx)
        if (perp < incomingRadius + o.bodyRadius * (dC / dO) * 0.75 + 0.12) return true
      } else {
        // Existing body `o` stands closer than candidate: reject if `o` would hide the new body.
        const perp = Math.abs(ucx * doz - ucz * dox)
        if (perp < o.bodyRadius + incomingRadius * (dO / dC) * 0.75 + 0.12) return true
      }
    }
    return false
  }

  // Fast path: preferred spot is already clear, supported, un-lifted, unoccupied, on the player's side of any wall, and unoccluded.
  const targetUnoccupied = isClearOfOccupied(x, z, occupied, minGap)
  const targetEval = targetUnoccupied
    ? evaluateStandingFloor(solids, x, z, prefY, targetTerrainY, maxRise, effMaxDrop, radius)
    : null
  if (targetEval && !targetEval.lifted && pathClear(x, z) && !isSightlineBlocked(x, z)) {
    return { x, y: targetEval.y, z, relocated: false, found: true }
  }

  let best: { x: number; y: number; z: number; score: number } | null = null
  const scoreSpot = (cx: number, cz: number, cy: number): number => {
    const dt = Math.hypot(cx - x, cz - z)
    const dh = Math.abs(cy - prefY)
    if (anchor) {
      const da = Math.hypot(cx - anchor.x, cz - anchor.z)
      if (hasForward) {
        const cos = da > 1e-4 ? ((cx - anchor.x) * forward![0] + (cz - anchor.z) * forward![1]) / (da * fwdLen) : 1
        return dt * 0.85 + Math.abs(da - 2.2) * 0.45 + (1 - cos) * 0.5 + dh * 1.8
      }
      return Math.abs(da - 2.2) * 0.9 + dt * 0.35 + dh * 1.8
    }
    return dt + dh * 1.5
  }

  if (targetEval && targetEval.lifted && pathClear(x, z) && !isSightlineBlocked(x, z)) {
    best = { x, y: targetEval.y, z, score: scoreSpot(x, z, targetEval.y) }
  }

  let evals = 0
  let anyClearSpot = false
  let skippedByOccupied = false
  // Cache terrain + solid floor evaluations by (5 cm XZ cell, drop) within this search so
  // relaxed-gap passes never retrace the same geometry or re-sample terrainYAt.
  const terrainCache = new Map<string, number>()
  const floorCache = new Map<string, { y: number; lifted: boolean } | null>()
  const sampleTerrainCached = (cx: number, cz: number): number => {
    const tk = `${Math.round(cx * 20)},${Math.round(cz * 20)}`
    const hit = terrainCache.get(tk)
    if (hit !== undefined) return hit
    const ty = terrainYAt(cx, cz)
    terrainCache.set(tk, ty)
    return ty
  }
  const evalSpotCached = (cx: number, cz: number, rise: number, drop: number, limit = MAX_SPOT_EVALS): { y: number; lifted: boolean } | null => {
    const fk = `${Math.round(cx * 20)},${Math.round(cz * 20)}|${rise.toFixed(2)}|${drop.toFixed(2)}`
    if (floorCache.has(fk)) return floorCache.get(fk) ?? null
    if (evals >= limit) return null
    evals++
    const ty = sampleTerrainCached(cx, cz)
    const ev = evaluateStandingFloor(solids, cx, cz, prefY, ty, rise, drop, radius)
    floorCache.set(fk, ev)
    return ev
  }

  const tryCandidate = (cx: number, cz: number, gap: number, capGap: number, rise: number, drop: number, requireUnoccluded = false) => {
    if (!isClearOfOccupied(cx, cz, occupied, gap, capGap)) {
      skippedByOccupied = true
      return
    }
    const blockedSight = hasForward && isSightlineBlocked(cx, cz)
    if (requireUnoccluded && blockedSight) return
    const ev = evalSpotCached(cx, cz, rise, drop)
    if (!ev) return
    if (!pathClear(cx, cz)) return
    anyClearSpot = true
    const score = scoreSpot(cx, cz, ev.y) + (blockedSight ? 3.5 : 0)
    if (!best || score < best.score) {
      best = { x: cx, y: ev.y, z: cz, score }
    }
  }

  // Forward-in-view pass for summoning: prefer the natural 2.2 m arc and further-out rings
  // (2.9 / 3.7 / 4.6 m) with clear sightlines BEFORE ever stepping inward toward the player
  // (1.65 / 1.25 m, only used when a close wall/house blocks the outer rings).
  const runForwardSearch = (gap: number, capGap: number, rise: number, drop: number) => {
    if (!hasForward || !anchor) return
    const sideSign = Math.round(angleBias / (Math.PI / 8)) % 2 === 0 ? 1 : -1
    const outerRings = [2.2, 2.9, 3.7, 4.6]
    const innerRings = [1.65, 1.25]
    const frontAngles = [0, 0.28, -0.28, 0.55, -0.55, 0.80, -0.80, 1.02, -1.02, 1.20, -1.20]
    const scanBand = (rings: readonly number[], requireUnoccluded: boolean) => {
      for (let ri = 0; ri < rings.length; ri++) {
        const r = rings[ri]
        if (r > maxRadius) break
        for (let i = 0; i < frontAngles.length; i++) {
          const a = fwdAngle + frontAngles[i] * sideSign
          tryCandidate(anchor.x + Math.cos(a) * r, anchor.z + Math.sin(a) * r, gap, capGap, rise, drop, requireUnoccluded)
        }
        if (best && Math.abs(best.y - prefY) <= 0.25) return
      }
    }
    scanBand(outerRings, true)
    if (best) return
    scanBand(outerRings, false)
    if (best) return
    scanBand(innerRings, true)
    if (best) return
    scanBand(innerRings, false)
  }

  const runSearch = (gap: number, capGap: number, rise: number, drop: number) => {
    if (hasForward) {
      runForwardSearch(gap, capGap, rise, drop)
      if (best) return
    }
    // 1. When anchored to the player (bringing/summoning/following), search rings around the player
    // FIRST (at most 66 evals) so a blocked target can never exhaust MAX_SPOT_EVALS before the
    // player's own walkable neighborhood is checked, while still leaving full budget for target rings.
    if (anchor) {
      for (let ri = 0; ri < ANCHOR_RINGS.length; ri++) {
        const r = ANCHOR_RINGS[ri]
        if (r > maxRadius) break
        const steps = r <= 1.5 ? 8 : (r <= 2.3 ? 10 : 12)
        const halfShift = (ri % 2) * 0.5
        for (let i = 0; i < steps; i++) {
          const a = angleBias + ((i + halfShift) * Math.PI * 2) / steps
          tryCandidate(anchor.x + Math.cos(a) * r, anchor.z + Math.sin(a) * r, gap, capGap, rise, drop)
        }
        if (best && Math.hypot(best.x - anchor.x, best.z - anchor.z) <= 2.8 && Math.abs(best.y - prefY) <= 0.25) {
          return
        }
      }
    }
    // 2. Concentric rings around the preferred target (x, z)
    const targetRings = anchor ? ANCHOR_SEARCH_RINGS : SEARCH_RINGS
    for (let ri = 0; ri < targetRings.length; ri++) {
      const r = targetRings[ri]
      if (r > maxRadius) break
      const steps = r <= 1.5 ? 8 : (anchor ? 10 : 12)
      const halfShift = (ri % 2) * 0.5
      for (let i = 0; i < steps; i++) {
        const a = angleBias + ((i + halfShift) * Math.PI * 2) / steps
        tryCandidate(x + Math.cos(a) * r, z + Math.sin(a) * r, gap, capGap, rise, drop)
      }
      // Early exit when we already found a great nearby level spot (no anchor pull needed)
      if (best && !anchor && Math.hypot(best.x - x, best.z - z) <= r + 0.1 && Math.abs(best.y - prefY) <= 0.25) {
        return
      }
    }
  }

  runSearch(minGap, Infinity, maxRise, effMaxDrop)

  // Relaxed pass (tight balcony/bridge): reuses floorCache at zero BVH cost if occupancy blocked candidates.
  if (!best && skippedByOccupied && minGap > 0.65) {
    runSearch(0.65, 0.65, maxRise, effMaxDrop)
  }

  const runTinyPlatformPass = () => {
    if (!anchor || !solids.groundless) return
    const tightGap = Math.max(radius * 2, 0.5)
    const tinyLimit = evals + 36
    for (let ri = 0; ri < 3; ri++) {
      const r = ri === 0 ? 0.65 : ri === 1 ? 0.9 : 1.15
      const halfShift = (ri % 2) * 0.5
      for (let i = 0; i < 12; i++) {
        const a = angleBias + ((i + halfShift) * Math.PI * 2) / 12
        const cx = anchor.x + Math.cos(a) * r
        const cz = anchor.z + Math.sin(a) * r
        if (!isClearOfOccupied(cx, cz, occupied, tightGap, tightGap)) continue
        const ev = evalSpotCached(cx, cz, maxRise, effMaxDrop, tinyLimit)
        if (!ev || !pathClear(cx, cz)) continue
        const score = scoreSpot(cx, cz, ev.y)
        if (!best || score < best.score) best = { x: cx, y: ev.y, z: cz, score }
      }
      if (best) break
    }
  }

  // If the entire neighborhood beyond 1.45 m is empty void (e.g. a tiny 0.8 m radius floating disc),
  // try the non-overlapping tiny-platform rings right beside the anchor BEFORE a dense outer scan.
  let triedTinyPlatform = false
  if (!best && !anyClearSpot && anchor && solids.groundless) {
    triedTinyPlatform = true
    runTinyPlatformPass()
  }

  // Dense anchor pass (narrow spiral stairs / curved ledges where 30-degree spokes step over clear
  // pockets, or multiple followers share an angleBias): only runs when the main rings found nothing.
  if (!best && anchor) {
    const denseLimit = evals + 80
    const denseRings = [1.8, 3.0, 4.5, 6.0, 7.5]
    for (let ri = 0; ri < denseRings.length; ri++) {
      const r = denseRings[ri]
      if (r > maxRadius) break
      const steps = 16
      const shift = ((ri % 2) * 0.5 + 0.25)
      for (let i = 0; i < steps; i++) {
        const a = angleBias + ((i + shift) * Math.PI * 2) / steps
        const cx = anchor.x + Math.cos(a) * r
        const cz = anchor.z + Math.sin(a) * r
        if (!isClearOfOccupied(cx, cz, occupied, minGap)) {
          skippedByOccupied = true
          continue
        }
        const ev = evalSpotCached(cx, cz, maxRise, effMaxDrop, denseLimit)
        if (!ev || !pathClear(cx, cz)) continue
        anyClearSpot = true
        const score = scoreSpot(cx, cz, ev.y)
        if (!best || score < best.score) best = { x: cx, y: ev.y, z: cz, score }
      }
      if (best) break
    }
    if (!best && skippedByOccupied && minGap > 0.65) {
      for (let ri = 0; ri < denseRings.length; ri++) {
        const r = denseRings[ri]
        if (r > maxRadius) break
        const steps = 16
        const shift = ((ri % 2) * 0.5 + 0.25)
        for (let i = 0; i < steps; i++) {
          const a = angleBias + ((i + shift) * Math.PI * 2) / steps
          const cx = anchor.x + Math.cos(a) * r
          const cz = anchor.z + Math.sin(a) * r
          if (!isClearOfOccupied(cx, cz, occupied, 0.65, 0.65)) continue
          const ev = evalSpotCached(cx, cz, maxRise, effMaxDrop, denseLimit + 16)
          if (!ev || !pathClear(cx, cz)) continue
          anyClearSpot = true
          const score = scoreSpot(cx, cz, ev.y)
          if (!best || score < best.score) best = { x: cx, y: ev.y, z: cz, score }
        }
        if (best) break
      }
    }
  }

  // Tiny-platform fallback if outer rings had occupied spots but no remaining room.
  if (!best && !triedTinyPlatform) {
    runTinyPlatformPass()
  }

  // Last-resort pass: allow a slightly wider downward drop (e.g. terraced slope) while STILL
  // enforcing maxRise (never a roof) and full standingClear (never inside stone).
  if (!best && !anyClearSpot && evals < MAX_SPOT_EVALS) {
    runSearch(Math.min(minGap, 0.65), Math.min(minGap, 0.65), maxRise, Math.max(effMaxDrop, 3.5))
  }

  // Island-edge rescue: on a groundless world, if an unanchored target lies far beyond the island's
  // edge (no floor within maxRadius), pull onto a free standing spot around fallbackAnchor (e.g. spawn)
  // rather than hanging at spawn height over nothing. Never stack onto an occupied anchor; if a tiny
  // platform is genuinely full, return found: false so the caller can keep its last safe position.
  if (!best && solids.groundless && anchor && isClearOfOccupied(anchor.x, anchor.z, occupied, Math.max(radius * 2, 0.5), Math.max(radius * 2, 0.5))) {
    const anchorEv = evalSpotCached(anchor.x, anchor.z, maxRise, Math.max(effMaxDrop, 2.5))
    if (anchorEv) best = { x: anchor.x, y: anchorEv.y, z: anchor.z, score: 0 }
  }
  if (!best && solids.groundless && !isEmptyGroundlessIndex(solids) && fallbackAnchor) {
    const fbY = typeof fallbackAnchor.y === 'number' && Number.isFinite(fallbackAnchor.y) ? fallbackAnchor.y : refY
    for (const r of [0, ...ANCHOR_RINGS]) {
      const steps = r === 0 ? 1 : 12
      for (let i = 0; i < steps; i++) {
        const a = angleBias + (i * Math.PI * 2) / steps
        const cx = fallbackAnchor.x + Math.cos(a) * r
        const cz = fallbackAnchor.z + Math.sin(a) * r
        if (!isClearOfOccupied(cx, cz, occupied, Math.min(minGap, 0.65))) continue
        const ev = evaluateStandingFloor(solids, cx, cz, fbY, sampleTerrainCached(cx, cz), maxRise, Math.max(maxDrop, 2.5), radius)
        if (!ev) continue
        const score = Math.hypot(cx - fallbackAnchor.x, cz - fallbackAnchor.z) + Math.abs(ev.y - fbY) * 1.5
        if (!best || score < best.score) best = { x: cx, y: ev.y, z: cz, score }
      }
      if (best) break
    }
  }

  if (best) {
    const relocated = Math.hypot(best.x - x, best.z - z) > 1e-4 || Math.abs(best.y - baseTargetY) > 1e-4
    return { x: best.x, y: best.y, z: best.z, relocated, found: true }
  }

  return { x, y: baseTargetY, z, relocated: false, found: false }
}

const destRaycaster = new PlacementRaycaster()

/**
 * Resolve a right-click "walk to a place" ray into a walkable 3D point:
 * 1. Raycasts real world surfaces (placed GLBs, crafted floors, terrain) via PlacementRaycaster,
 *    then settles the hit point onto the solid walk surface at that XZ.
 * 2. Falls back to groundPointOnTerrain when no surface mesh was hit (unless on a loaded groundless
 *    world where the ray pointed into empty void off the island).
 */
export function resolveAgentDestinationOnRay(args: {
  ndc: THREE.Vector2
  camera: THREE.Camera
  scene: THREE.Object3D
  solids: SolidQuery | null
  startY: number
  terrainHeights: number[] | null | undefined
  maxDistance?: number
}): { x: number; y: number; z: number } | null {
  const { ndc, camera, scene, solids, startY, terrainHeights, maxDistance = AGENT_DEST_MAX_DISTANCE } = args
  destRaycaster.setFromCamera(ndc, camera)
  const { origin, direction } = destRaycaster.ray

  const sampleTerrain = (x: number, z: number) => (
    terrainHeights && terrainHeights.length > 0 ? sampleTerrainHeightAt(terrainHeights, x, z) : 0
  )

  const surfaceHit = placementSurfacePoint(destRaycaster, scene)
  if (surfaceHit) {
    const [hx, hy, hz] = surfaceHit
    const dist = Math.hypot(hx - origin.x, hy - origin.y, hz - origin.z)
    if (dist <= maxDistance) {
      const terrainY = sampleTerrain(hx, hz)
      if (solids) {
        // Confirm the hit sits over indexed solid support or painted/sculpted carrying ground on
        // groundless worlds (skipping non-solid leaves, water, or inverted reflections).
        const y = walkSurfaceAt(solids, hx, hz, hy, terrainY, true)
        if (!solids.groundless || supportFloorAt(solids, hx, hz, y, terrainY) !== null) {
          return { x: hx, y, z: hz }
        }
      } else {
        return { x: hx, y: hy, z: hz }
      }
    }
  }

  const ray: Ray = {
    ox: origin.x,
    oy: origin.y,
    oz: origin.z,
    dx: direction.x,
    dy: direction.y,
    dz: direction.z,
  }
  const hit = groundPointOnTerrain(
    ray,
    startY,
    (x, z) => resolveAgentSurfaceY(solids, x, z, startY, sampleTerrain(x, z), true),
    maxDistance,
  )
  if (!hit) return null
  const hitTerrainY = sampleTerrain(hit.x, hit.z)
  if (solids && requiresGroundlessSolidFloor(solids, hitTerrainY, startY) && supportFloorAt(solids, hit.x, hit.z, hit.y, hitTerrainY) === null) {
    return null
  }
  return hit
}
