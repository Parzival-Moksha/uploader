/**
 * Two people who enter an Online World landed on the very same point and stood inside each other (the owner's trial,
 * 23 Dec). Everybody still lands on the world's own spawn, at once. Only when somebody stands there already, and only
 * once the world's shapes are known, does the one who came step aside: to a place with a floor at the same height, room
 * to stand and nothing in between. When no such place is known, they stay on the spawn (Merge Kid 4825).
 */
import type { WorldSpawn } from '../world-spawn'
import { bodyCylinder, withBodySolids } from '../forge/body-solids'
import { HEAD, STEP, floorAt, standingClear, walkSurfaceAt, type SolidQuery } from '../forge/solids'

type Place = readonly [number, number, number]

/** Two bodies nearer than this look like one. */
const CLEAR = 1
const SIDE = 1.4
const ROW = 1.6
/** The way to the new place is looked at this often: less than a body's width, so no wall is stepped through. */
const LOOK = 0.2
/** How long the one who came waits for the world's shapes; after that they stay where they are. */
const WAIT_MS = 30_000
/** Farther from the landing than this, they walked, or something else put them there. */
const MOVED = 0.2

export interface ArrivalGround {
  /** The world's shapes, without bodies. */
  shapes: SolidQuery
  /** The same with everybody's bodies, the agents' too. */
  withBodies: SolidQuery
  terrainYAt: (x: number, z: number) => number
}

/** The height to stand at (x, z) from feet at `feetY`, or null: no floor within a step, or no room. */
function standAt({ shapes, withBodies, terrainYAt }: ArrivalGround, x: number, z: number, feetY: number): number | null {
  // A world without a ground still has a terrain, lowered or at 0: it is no floor there.
  if (shapes.groundless && floorAt(shapes, x, z, feetY) === null) return null
  const y = walkSurfaceAt(shapes, x, z, feetY, terrainYAt(x, z))
  return Math.abs(y - feetY) <= STEP && standingClear(withBodies, x, z, y) ? y : null
}

/** Whether these feet are on the ground, not still on the way down to it or waiting for a floor to load. */
const stands = ({ shapes, terrainYAt }: ArrivalGround, [x, y, z]: Place) =>
  (!shapes.groundless || floorAt(shapes, x, z, y) !== null) && Math.abs(walkSurfaceAt(shapes, x, z, y, terrainYAt(x, z)) - y) <= STEP

/** Null: stay. Else the nearest free place: right of the landing, left, then the rows behind it. */
export function freeArrival(at: Place, yaw: number, others: readonly Place[], ground: ArrivalGround): [number, number, number] | null {
  const [x, y, z] = at
  const free = (px: number, py: number, pz: number) => others.every(([ox, oy, oz]) => Math.abs(oy - py) >= HEAD || Math.hypot(ox - px, oz - pz) >= CLEAR)
  if (free(x, y, z)) return null
  const fx = Math.sin(yaw), fz = Math.cos(yaw)
  for (let row = 0; row < 4; row++) {
    for (const side of [0, 1, -1]) {
      if (!row && !side) continue
      const dx = -fx * row * ROW - fz * side * SIDE
      const dz = -fz * row * ROW + fx * side * SIDE
      const py = standAt(ground, x + dx, z + dz, y)
      if (py === null || !free(x + dx, py, z + dz)) continue
      const looks = Math.ceil(Math.hypot(dx, dz) / LOOK)
      let open = true
      for (let i = 1; i < looks && open; i++) open = standingClear(ground.shapes, x + dx * i / looks, z + dz * i / looks, y)
      if (open) return [x + dx, py, z + dz]
    }
  }
  return null
}

/** Where the others in this room stand, once the room has said so; null before. */
let places: readonly Place[] | null = null
let solidPlaces: readonly Place[] = []
/** `solid`: those whose body is solid. A visitor by link has none: strangers can neither wall somebody in nor cost them a deck. */
export function noteRoomPlaces(list: readonly Place[] | null, solid: readonly Place[] | null = list): void { places = list; solidPlaces = solid ?? [] }
export function roomPlaces(): readonly Place[] | null { return places }

/** The shapes with every solid body of the room in them, for a return after a missed jump: a visitor's page draws the others
 *  but registers no bodies, and two who fell stood inside each other on the same deck (Merge Kid 4886). */
export function withRoomBodies(shapes: SolidQuery): SolidQuery {
  return withBodySolids(shapes, solidPlaces.filter(at => at.every(Number.isFinite)).map(bodyCylinder))
}

/** One landing in an Online World, until it is settled: stepped aside once, or stayed. */
export class ArrivalStep {
  private from: WorldSpawn | null = null
  private until = 0

  begin(spawn: WorldSpawn, now = performance.now()) { this.from = spawn; this.until = now + WAIT_MS }
  end() { this.from = null }
  get waiting() { return this.from !== null }

  /** Each frame while waiting: where to step, once; null while it is not known yet, and when they stay. `ground`: null when solid things are switched off. */
  next(at: Place, others: readonly Place[] | null, ground: ArrivalGround | null, now = performance.now()): [number, number, number] | null {
    if (!this.from) return null
    const [sx, , sz] = this.from.position
    if (now >= this.until || !ground || Math.hypot(at[0] - sx, at[2] - sz) > MOVED) { this.end(); return null }
    if (!others || ground.shapes.loading || !stands(ground, at)) return null
    const { yaw } = this.from
    this.end()
    // From the floor, not from the feet: they can still be inside a deck that loaded after they came (Upfall's top is at 0.3).
    const y = walkSurfaceAt(ground.shapes, at[0], at[2], at[1], ground.terrainYAt(at[0], at[2]))
    return freeArrival([at[0], y, at[2]], yaw, others, ground)
  }
}
