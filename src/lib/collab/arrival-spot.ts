/**
 * Two people who enter an Online World landed on the very same point and stood inside each other (the owner's trial,
 * 23 Dec). Everybody still lands on the world's own spawn, at once. Only when somebody stands there already, and only
 * once the world's shapes are known, does the one who came step aside: to a place with a floor at the same height, room
 * to stand and nothing in between. When no such place is known, they stay on the spawn (Merge Kid 4825).
 *
 * The demo's rooms (Anorakdev, 24 Dec: ten people who came together stood in each other) go further: the room gives
 * everybody a seat number, and each seat has its own place beside the landing. So people who arrive in the same moment
 * stand apart without knowing of each other. Side by side and not behind: the walking camera hangs 3.3 m back, and
 * whoever stands behind the landing stands in the picture of the one in front.
 */
import type { WorldSpawn } from '../world-spawn'
import { bodyCylinder, withBodySolids } from '../forge/body-solids'
import { HEAD, STEP, standingClear, supportFloorAt, walkSurfaceAt, type SolidQuery } from '../forge/solids'

type Place = readonly [number, number, number]

/** Two bodies nearer than this look like one. */
const CLEAR = 1
const SIDE = 1.4
const ROW = 1.6
/** The way to the new place is looked at this often: less than a body's width, so no wall is stepped through. */
const LOOK = 0.2
/** How long the one who came waits for the world's shapes once the room has said who stands where; after that they stay. The
 *  room itself may come as late as it likes (27 Dec: two whose room came after half a minute stayed inside each other). */
const WAIT_MS = 30_000
/** Farther from the landing than this, they walked, or something else put them there. */
const MOVED = 0.2

export interface ArrivalGround {
  /** The world's shapes, without bodies. */
  shapes: SolidQuery
  /** The same with everybody's bodies, the agents' too. */
  withBodies: SolidQuery
  terrainYAt: (x: number, z: number) => number
  /** The world's portal gates. A seat's place keeps clear of them: a step into one, or past one, would be a trip. */
  gates?: readonly Place[]
}

/** From a gate's middle: half its width (1.2) and a body's room. */
const GATE_CLEAR = 1.8
const nearGate = (gates: readonly Place[] | undefined, x: number, y: number, z: number) =>
  Boolean(gates?.some(([gx, gy, gz]) => Math.abs(gy - y) < 4 && Math.hypot(gx - x, gz - z) < GATE_CLEAR))

/** The height to stand at (x, z) from feet at `feetY`, or null: no floor within a step, or no room. */
function standAt({ shapes, withBodies, terrainYAt }: ArrivalGround, x: number, z: number, feetY: number): number | null {
  // A world without a ground still has a terrain, lowered or at 0: only painted tiles or sculpted relief carry there.
  const terrainY = terrainYAt(x, z)
  if (shapes.groundless && supportFloorAt(shapes, x, z, feetY, terrainY) === null) return null
  const y = walkSurfaceAt(shapes, x, z, feetY, terrainY)
  return Math.abs(y - feetY) <= STEP && standingClear(withBodies, x, z, y) ? y : null
}

/** Whether these feet are on the ground, not still on the way down to it or waiting for a floor to load. */
const stands = ({ shapes, terrainYAt }: ArrivalGround, [x, y, z]: Place) => {
  const terrainY = terrainYAt(x, z)
  return (!shapes.groundless || supportFloorAt(shapes, x, z, y, terrainY) !== null) && Math.abs(walkSurfaceAt(shapes, x, z, y, terrainY) - y) <= STEP
}

const isFree = (others: readonly Place[], [px, py, pz]: Place) => others.every(([ox, oy, oz]) => Math.abs(oy - py) >= HEAD || Math.hypot(ox - px, oz - pz) >= CLEAR)

/** The place `side` steps to the right (or left, below 0) of the landing and `row` steps behind it; null: no floor, no room, or something in between. */
function placeBeside([x, y, z]: Place, yaw: number, row: number, side: number, ground: ArrivalGround, allowed: (place: Place) => boolean = () => true): [number, number, number] | null {
  const fx = Math.sin(yaw), fz = Math.cos(yaw)
  const dx = -fx * row * ROW - fz * side * SIDE
  const dz = -fz * row * ROW + fx * side * SIDE
  const py = standAt(ground, x + dx, z + dz, y)
  if (py === null || !allowed([x + dx, py, z + dz])) return null
  const looks = Math.ceil(Math.hypot(dx, dz) / LOOK)
  for (let i = 1; i <= looks; i++) {
    if (nearGate(ground.gates, x + dx * i / looks, y, z + dz * i / looks)) return null
    if (i < looks && !standingClear(ground.shapes, x + dx * i / looks, z + dz * i / looks, y)) return null
  }
  return [x + dx, py, z + dz]
}

/** Null: stay. Else the nearest free place: right of the landing, left, then the rows behind it. */
export function freeArrival(at: Place, yaw: number, others: readonly Place[], ground: ArrivalGround): [number, number, number] | null {
  if (isFree(others, at)) return null
  for (let row = 0; row < 4; row++) {
    for (const side of [0, 1, -1]) {
      if (!row && !side) continue
      const place = placeBeside(at, yaw, row, side, ground, p => isFree(others, p))
      if (place) return place
    }
  }
  return null
}

/** Places beside the landing on each hand: with the landing itself enough for a room of 16. */
const ABREAST = 8
/**
 * Where a landing is too narrow for that, the line goes on 4.8 m behind it: behind the cameras of the first one (3.3 m),
 * so out of their picture. The rows between only where nothing else is left (the Moon has a wall behind its landing).
 */
const LINES = [0, 3, 1, 2]

/**
 * Null: stay. Seat 1 has the landing; the others have the places beside it, nearest first, right before left, then the
 * lines behind. Everybody in the room counts the same places, so no two seats share one while there are places enough. A
 * place somebody has walked to is passed over. Where every place is taken, the rule above decides.
 */
export function seatArrival(at: Place, yaw: number, seat: number, others: readonly Place[], ground: ArrivalGround): [number, number, number] | null {
  if (seat <= 1) return null // whoever is seen on the landing now is on the way to their own place
  const places: [number, number, number][] = []
  for (const row of LINES) {
    for (let side = 0; side <= ABREAST; side++) {
      for (const hand of side ? [side, -side] : row ? [0] : []) {
        const place = placeBeside(at, yaw, row, hand, ground)
        if (place) places.push(place)
      }
    }
  }
  for (let i = 0; i < places.length; i++) {
    const place = places[(seat - 2 + i) % places.length]
    if (isFree(others, place)) return place
  }
  return freeArrival(at, yaw, others, ground)
}

/** Where the others in this room stand, once the room has said so; null before. */
let places: readonly Place[] | null = null
let solidPlaces: readonly Place[] = []
/** `solid`: those whose body is solid. A visitor by link has none: strangers can neither wall somebody in nor cost them a deck. */
export function noteRoomPlaces(list: readonly Place[] | null, solid: readonly Place[] | null = list): void { places = list; solidPlaces = solid ?? [] }
export function roomPlaces(): readonly Place[] | null { return places }

/** This page's seat in a world's own room, and where the others in it stand. Only the demo's rooms number their seats. */
export interface WorldRoomSeat { worldId: string; seat: number; others: readonly Place[] }
let worldRoom: WorldRoomSeat | null = null
export function noteWorldRoomSeat(room: WorldRoomSeat | null): void { worldRoom = room && room.seat > 0 ? room : null }
export function worldRoomSeat(worldId: string | null): WorldRoomSeat | null { return worldRoom && worldRoom.worldId === worldId ? worldRoom : null }

/** The shapes with every solid body of the room in them, for a return after a missed jump: a visitor's page draws the others
 *  but registers no bodies, and two who fell stood inside each other on the same deck (Merge Kid 4886). */
export function withRoomBodies(shapes: SolidQuery): SolidQuery {
  return withBodySolids(shapes, solidPlaces.filter(at => at.every(Number.isFinite)).map(bodyCylinder))
}

/** One landing in an Online World or in the demo, until it is settled: stepped aside once, or stayed. */
export class ArrivalStep {
  private from: WorldSpawn | null = null
  /** Null until the room has spoken. */
  private until: number | null = null

  begin(spawn: WorldSpawn) { this.from = spawn; this.until = null }
  end() { this.from = null }
  get waiting() { return this.from !== null }

  /** Each frame while waiting: where to step, once; null while it is not known yet, and when they stay. `ground`: null when solid things are switched off. `seat`: this page's number in a room that has them. */
  next(at: Place, others: readonly Place[] | null, ground: ArrivalGround | null, now = performance.now(), seat = 0): [number, number, number] | null {
    if (!this.from) return null
    const [sx, , sz] = this.from.position
    if (others) this.until ??= now + WAIT_MS
    if ((this.until !== null && now >= this.until) || !ground || Math.hypot(at[0] - sx, at[2] - sz) > MOVED) { this.end(); return null }
    if (!others || ground.shapes.loading || !stands(ground, at)) return null
    const { yaw } = this.from
    this.end()
    // From the floor, not from the feet: they can still be inside a deck that loaded after they came (Upfall's top is at 0.3).
    const y = walkSurfaceAt(ground.shapes, at[0], at[2], at[1], ground.terrainYAt(at[0], at[2]))
    return seat ? seatArrival([at[0], y, at[2]], yaw, seat, others, ground) : freeArrival([at[0], y, at[2]], yaw, others, ground)
  }
}
