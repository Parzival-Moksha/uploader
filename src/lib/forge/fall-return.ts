import { effectiveWorldSceneKey } from '../collab/collab-session'
import type { WorldSpawn, ZoneStart } from '../world-spawn'
import { isAirborne, type Body } from './jump'
import { guardStep } from './ground-guard'
import { floorAt, moveWithSolids, standingClear, RADIUS, STEP, type SolidMove, type SolidQuery } from './solids'
import { sampleTerrainHeightAt, TERRAIN_MIN_HEIGHT, TERRAIN_WORLD_SIZE } from './terrain-brush'

/** Enough time to finish a jump or use Sky Leap. A real lower floor always wins, however far down. */
const FALL_DISTANCE = 5
const SAFE_SECONDS = 1

// A portal can still be active while the walking controls are available.
const activePortals = new Set<symbol>()
export function suspendFallReturn() {
  const token = Symbol()
  activePortals.add(token)
  return () => { activePortals.delete(token) }
}

export function canReturnAfterFall(enabled: boolean | undefined, walking: boolean, xr: boolean, travelling: boolean) {
  return enabled !== false && walking && !xr && !travelling && activePortals.size === 0
}

/** Block walking into the void, never the take-off step or the flight. */
export function guardWalkingEdge(body: Body, ground: number, jump: boolean) {
  return !jump && !isAirborne(body, ground)
}

// XZ moves before bodyStep. Pressing jump on the lip still launches from the
// previous stance even over a lower deck, independently of automatic returns.
export function launchFloor(body: Body, from: number, ground: number, pressed: boolean) {
  return pressed && body.vy === 0 && Math.abs(body.y - from) <= STEP && ground < body.y - STEP
    ? body.y : ground
}

const FOOTPRINT = [[0, 0], [RADIUS, 0], [-RADIUS, 0], [0, RADIUS], [0, -RADIUS]]

/** Read-only previews have their own id and deliberately never enable saves. */
export function fallWorldId(state: {
  _worldReady: boolean
  activeWorldId: string | null
  isViewMode: boolean
  viewingWorldId: string | null
  viewingWorldMeta: { id?: string } | null
}) {
  if (state.isViewMode) {
    return state.viewingWorldMeta?.id === state.viewingWorldId ? state.viewingWorldId : null
  }
  return state._worldReady ? state.activeWorldId : null
}

type Visit = Parameters<typeof effectiveWorldSceneKey>[1] & { onlineWorldIn?: boolean; guestWorldIn?: boolean }

/** Whose floors to remember: the world on screen. The home id under an Online World can change during the visit
 * (its home was deleted), and that must not cost the last safe floor. Until the visited world has arrived, home is
 * still on screen and keeps its own. Followers go on using the home id (requestCompanionReturn). */
export function fallHistoryKey(home: string, visit: Visit): string {
  return visit.onlineWorldIn || (visit.visitor && visit.guestWorldIn) ? effectiveWorldSceneKey(home, visit) : home
}

interface Course {
  worldSpawn: WorldSpawn | null
  worldZoneStarts?: ZoneStart[]
  groundTiles: Record<string, string>
  terrainHeights: number[]
}

interface ReturnContext {
  world: string
  course: Course
  relief: boolean
  solids: SolidQuery
}

interface Step extends ReturnContext {
  x: number
  z: number
  yaw: number
  body: Body
  dt: number
  ground: number
  terrainY: number
  waiting: boolean
  /** The walker came on foot over the open base (ground-guard.ts): it holds them still. */
  openFloor?: boolean
}

// In a world with no base, neither the flat default height map nor its buried
// minimum is a landing pad. Keep painted tiles and exposed sculpted relief.
export function terrainCarries(groundTiles: Record<string, string>, relief: boolean, x: number, z: number, y: number): boolean {
  return Boolean(groundTiles[`${Math.floor(x)},${Math.floor(z)}`]) ||
    (relief && y > TERRAIN_MIN_HEIGHT && Math.max(Math.abs(x), Math.abs(z)) <= TERRAIN_WORLD_SIZE / 2)
}

const terrainHere = (s: ReturnContext, x: number, z: number, y: number) => terrainCarries(s.course.groundTiles, s.relief, x, z, y)

function surface(s: ReturnContext, x: number, z: number, y: number) {
  const floor = floorAt(s.solids, x, z, y)
  if (floor !== null) return floor
  const terrain = sampleTerrainHeightAt(s.course.terrainHeights, x, z)
  return terrainHere(s, x, z, terrain) ? terrain : null
}

// Recheck the whole footprint at return time. A platform may have moved,
// or a wall may have been built between take-off and landing.
function safeAt(s: ReturnContext, at: WorldSpawn): WorldSpawn | null {
  const [x, y, z] = at.position
  const feet = surface(s, x, z, y)
  if (feet === null || Math.abs(feet - y) > STEP || !standingClear(s.solids, x, z, feet)) return null
  for (const [dx, dz] of FOOTPRINT) {
    const h = surface(s, x + dx, z + dz, feet)
    if (h === null || Math.abs(h - feet) > STEP) return null
  }
  return { position: [x, feet, z], yaw: at.yaw }
}

/** Per walking rig, in memory only. Never infer progress from being near a
 * later checkpoint in midair, or from the nearest point after a fall. */
export class FallReturn {
  private world = ''
  private entry?: WorldSpawn
  private safe?: WorldSpawn
  private older?: WorldSpawn
  private zone?: ZoneStart
  private rest?: WorldSpawn
  private seconds = 0
  private lastFloor?: number
  private lost = false
  private shade = 0
  private returnedAt = -Infinity

  reset() {
    this.world = ''
    this.entry = this.safe = this.older = this.zone = this.rest = undefined
    this.seconds = this.shade = 0
    this.lastFloor = undefined
    this.lost = false
    this.returnedAt = -Infinity
  }

  pause() {
    this.shade = 0
    this.rest = undefined
  }

  /** About 100 ms out as the feet fall, 240 ms back in after the move. */
  opacity(now = performance.now()) {
    return Math.max(this.shade, 0, 1 - (now - this.returnedAt) / 240)
  }

  private remember(s: Step) {
    const { x, z, ground, yaw } = s
    this.lastFloor = ground
    this.lost = false
    if (!this.entry) this.entry = { position: [x, ground, z], yaw }
    // A zone begins on its start platform. The shipped courses use
    // 6.8 m or wider landings. Stay on the same vertical level too.
    for (const start of s.course.worldZoneStarts ?? []) {
      const [cx, cy, cz] = start.position
      if (Math.abs(ground - cy) <= STEP && Math.hypot(x - cx, z - cz) <= 3.5) {
        this.zone = start
        break
      }
    }
    const p = this.rest?.position
    if (!p || Math.hypot(x - p[0], ground - p[1], z - p[2]) > RADIUS) {
      this.rest = { position: [x, ground, z], yaw }
      this.seconds = 0
    }
    if (this.seconds >= SAFE_SECONDS) return
    this.seconds = Math.min(SAFE_SECONDS, this.seconds + Math.min(s.dt, 0.1) + 1e-10)
    if (this.seconds >= SAFE_SECONDS) {
      const checked = safeAt(s, { position: [x, ground, z], yaw })
      if (!checked) return
      // Pausing, turning or landing on the same spot does not consume the backup.
      const last = this.safe?.position
      if (last && Math.hypot(x - last[0], ground - last[1], z - last[2]) > 2 * RADIUS) {
        this.older = this.safe
      }
      this.safe = checked
    }
  }

  /** Only a step from a floor into empty air needs a return search. Never
   * trap someone already off the floor, e.g. after a jump on a deleted course. */
  guardCourseStep(s: ReturnContext, fromX: number, fromZ: number, feetY: number, moved: SolidMove, walls = s.solids): SolidMove {
    if (surface(s, moved.x, moved.z, moved.feetY) !== null || surface(s, fromX, fromZ, feetY) === null) return moved
    if (this.world === s.world && !this.lost && this.returnSpot(s)) return moved

    // Keep a supported component along the lip. This is a different move, so
    // check it against the walking walls and recheck where they deflect it.
    if (moved.x !== fromX && moved.z !== fromZ) {
      const slide = guardStep(fromX, fromZ, moved.x, moved.z, (x, z) => surface(s, x, z, feetY) !== null)
      if (slide.blocked && (slide.x !== fromX || slide.z !== fromZ)) {
        const checked = moveWithSolids(walls, fromX, fromZ, slide.x, slide.z, feetY)
        if (surface(s, checked.x, checked.z, checked.feetY) !== null) return { ...checked, blocked: true }
      }
    }
    return { x: fromX, z: fromZ, feetY, blocked: true }
  }

  // Read only. Check again at the end of the fall, since floors and people can move.
  private returnSpot(s: ReturnContext): WorldSpawn | null {
    for (const point of [this.safe, this.zone, this.older, s.course.worldSpawn, this.entry, s.course.worldZoneStarts?.[0]]) {
      if (!point) continue
      let back = safeAt(s, point)
      // Another walker may now occupy the checkpoint. Keep the same
      // level and prefer a clear place nearby before losing progress.
      for (let i = 0; !back && i < 16; i++) {
        const a = i * Math.PI / 4
        const r = i < 8 ? 0.75 : 1.5
        const [px, py, pz] = point.position
        back = safeAt(s, { position: [px + r * Math.cos(a), py, pz + r * Math.sin(a)], yaw: point.yaw })
      }
      if (back) return back
    }
    return null
  }

  step(s: Step, now = performance.now()): { ground: number; back?: WorldSpawn } {
    if (s.world !== this.world) {
      this.reset()
      this.world = s.world
    }
    const { ground, body, x, z } = s
    this.shade = 0
    if (!s.solids.groundless || s.waiting) {
      this.pause()
      return { ground }
    }

    // Reuse WalkArrival's answer on model floors. Only its terrain fallback
    // can disguise a gap, including an actual platform level with y = 0.
    // Except for who walked over that fallback: off a doorstep back onto it is no fall.
    const carried = s.openFloor === true && ground === s.terrainY && body.y > s.terrainY - STEP
    const supported = carried || ground !== s.terrainY || terrainHere(s, x, z, s.terrainY) ||
      floorAt(s.solids, x, z, body.y) !== null
    if (supported && body.vy === 0 && Math.abs(body.y - ground) <= STEP) {
      this.remember(s)
      return { ground }
    }
    this.rest = undefined
    if (supported || this.lost) return { ground }
    // A resumed pose can already be in the air. Without any known way
    // back, retain the world's existing fallback rather than falling forever.
    if (this.lastFloor === undefined) {
      if (!s.course.worldSpawn && !s.course.worldZoneStarts?.length) return { ground }
      this.lastFloor = body.y
    }

    const drop = this.lastFloor - body.y
    if (drop >= FALL_DISTANCE && body.vy < 0) {
      const back = this.returnSpot(s)
      if (back) {
        this.returnedAt = now
        this.lastFloor = back.position[1]
        return { ground: this.lastFloor, back }
      }
      // Never strand a player behind black if every known floor was deleted.
      this.pause()
      this.lost = true
      return { ground }
    }
    this.shade = Math.min(1, Math.max(0, (drop - FALL_DISTANCE + 1.6) / 1.6))
    return { ground: body.y - FALL_DISTANCE }
  }
}
