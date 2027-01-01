// ░▒▓ A FOLLOWER WITH SOMETHING IN ITS WAY ▓▒░
// The follow rules walk straight at him. At the rim of a pool that ends in standing there, or in sliding to and fro
// along it, while he is 20 m away (Citizens, 27 Dec: up to two minutes at the pool of Oasis Dusk). Nothing counted it:
// crowdStep refuses the step before the walls are asked, so the body is not even "pinned". So this counts what matters,
// how much nearer it gets, and helps in two stages:
//   1. it goes round: both ways along the edge are felt out, a little each frame, and it takes the one that is open first;
//   2. LAND_AFTER seconds without getting nearer and still too far off: the caller puts it down beside him (the checked
//      landing of a teleport).
// And it ends: one that walks to and fro without ever getting nearer than it has been stops where it is (Companion,
// 27 Dec: with others in front of them two went round, came back and set off again for as long as he stood there).
// Only for one that is on its way (state.going): one that is planted, or that he is coming towards, is left alone.
// Pure, no three.js.

import { floorAt, groundCarriesAt, standingClear, STEP, type SolidQuery } from '../forge/solids'
import { BODY_GAP, sharesFloor } from './follow-formation'
import { FOLLOW, segmentGap, settleHere, type FollowState, type VisitSpot } from './village-follow'

export const BLOCKED = {
  /** Slower than this towards him (m/s, smoothed) is not getting nearer. The slowest walk is 1.6. */
  progress: 0.5,
  smooth: 0.25,
  /** Not getting nearer for this long: it looks for a way round. Longer than it takes to turn and gather speed. */
  scoutAfter: 0.5,
  landAfter: 3,
  /** No free place beside him: once more after this. */
  retry: 2.2,
  /** While it really walks its way round, the clock runs this much slower. */
  roundPace: 0.4,
  /** A way round: steps of this length, and no longer than this many. */
  stride: 0.5,
  strides: 60,
  /** Steps felt out per side and frame. */
  perFrame: 2,
  /** A way round keeps this much more than the gap from those who stand there. */
  aroundBody: 0.1,
  /** He has moved this far since: the way round was made for somewhere else. */
  moved: 4,
  /**
   * On its way to where he stands, and for this long (s) never `gain` metres nearer than it has been: it stops there,
   * or beyond FOLLOW.leashMax, where a way round may lead away from him for longer, it is put down beside him.
   */
  giveUpNear: 5,
  giveUpFar: 10,
  gain: 0.3,
  /** He has moved this far: it counts anew. */
  atRest: 1,
} as const

const TURN = Math.PI / 12
type Ground = (x: number, z: number) => number
interface Feeler { x: number; z: number; y: number; side: 1 | -1; turn: number; open: number; path: VisitSpot[]; lost: boolean }

export interface BlockedWalk {
  /** Seconds without getting nearer. */
  time: number
  /** Metres a second towards him, smoothed. */
  nearing: number
  feelers: Feeler[] | null
  /** Where he was when the way was sought. */
  forX: number
  forZ: number
  route: VisitSpot[] | null
  leg: number
  /** No way was found: it does not look again before this much time has passed. */
  rest: number
  /** The nearest it has been to him where he stands (atX, atZ), and the seconds since. */
  best: number
  since: number
  atX: number
  atZ: number
}

export function createBlockedWalk(): BlockedWalk {
  return { time: 0, nearing: 0, feelers: null, forX: 0, forZ: 0, route: null, leg: 0, rest: 0, best: Infinity, since: 0, atX: 0, atZ: 0 }
}

export function resetBlockedWalk(walk: BlockedWalk): void {
  walk.time = walk.nearing = walk.rest = walk.leg = walk.since = 0
  walk.best = Infinity
  walk.feelers = walk.route = null
}

/** The floor under a body at (x, z), a step up or down from `y`; null: a wall, an edge or no room. */
export function footing(solids: SolidQuery, x: number, z: number, y: number, terrain: Ground): number | null {
  const terrainY = terrain(x, z)
  const h = Math.max(floorAt(solids, x, z, y) ?? -Infinity, groundCarriesAt(solids, x, z, terrainY) ? terrainY : -Infinity)
  return Math.abs(y - h) <= STEP + 0.15 && standingClear(solids, x, z, h) ? h : null
}

/** One step of a feeler: straight at him where it can, else turned to its own side until there is room. */
function feel(f: Feeler, goal: VisitSpot, solids: SolidQuery, terrain: Ground, bodies: readonly VisitSpot[]): void {
  const straight = Math.atan2(goal.x - f.x, goal.z - f.z)
  for (let turn = Math.max(0, f.turn - 2); turn <= 11; turn++) {
    const angle = straight + f.side * turn * TURN
    const dx = Math.sin(angle) * BLOCKED.stride
    const dz = Math.cos(angle) * BLOCKED.stride
    const half = footing(solids, f.x + dx / 2, f.z + dz / 2, f.y, terrain)
    const y = half === null ? null : footing(solids, f.x + dx, f.z + dz, half, terrain)
    if (y === null) continue
    // Somebody stands there: past them with room to spare, and never nearer to one it already touches.
    if (bodies.some(b => segmentGap(f.x, f.z, f.x + dx, f.z + dz, b.x, b.z) < Math.min(BODY_GAP + BLOCKED.aroundBody, Math.hypot(f.x - b.x, f.z - b.z)) - 1e-6)) continue
    f.x += dx
    f.z += dz
    f.y = y
    f.turn = turn
    f.open = turn ? 0 : f.open + 1
    f.path.push({ x: f.x, z: f.z })
    return
  }
  f.lost = true
}

/** Feel out both ways round, a little per frame. The first that can walk straight at him again is the shorter one. */
function scout(walk: BlockedWalk, state: FollowState, owner: VisitSpot, y: number, solids: SolidQuery, terrain: Ground, bodies: readonly VisitSpot[]): void {
  if (!walk.feelers) {
    const feeler = (side: 1 | -1): Feeler => ({ x: state.x, z: state.z, y, side, turn: 0, open: 0, path: [], lost: false })
    walk.feelers = [feeler(1), feeler(-1)]
    walk.forX = owner.x
    walk.forZ = owner.z
  }
  const goal = { x: walk.forX, z: walk.forZ }
  const start = Math.hypot(state.x - goal.x, state.z - goal.z)
  for (let i = 0; i < BLOCKED.perFrame; i++) for (const f of walk.feelers) {
    if (f.lost) continue
    feel(f, goal, solids, terrain, bodies)
    const left = Math.hypot(f.x - goal.x, f.z - goal.z)
    if (!f.lost && (left < FOLLOW.stopDistance || (f.open >= 4 && left < start - 1))) {
      walk.route = f.path
      walk.leg = 0
      walk.feelers = null
      return
    }
    if (f.path.length >= BLOCKED.strides) f.lost = true
  }
  if (walk.feelers.every(f => f.lost)) {
    walk.feelers = null
    walk.rest = 1
  }
}

/** Right after the follow rule: while it has a way round, the step the rule just made goes along that way instead. */
export function stepRound(walk: BlockedWalk, state: FollowState, from: VisitSpot): void {
  if (!walk.route || state.act !== 'walk') return
  const reach = Math.hypot(state.x - from.x, state.z - from.z)
  // A teleport is not a step.
  if (reach > 2) return
  const { route } = walk
  const off = (leg: number) => Math.hypot(route[leg].x - from.x, route[leg].z - from.z)
  // It joins the way where it is: never back to a point it has passed.
  while (walk.leg < route.length && (off(walk.leg) < BLOCKED.stride * 1.2 || (walk.leg + 1 < route.length && off(walk.leg + 1) < off(walk.leg)))) walk.leg++
  if (walk.leg >= route.length) {
    walk.route = null
    walk.time = 0
    return
  }
  const to = route[walk.leg]
  const left = off(walk.leg)
  state.x = from.x + (to.x - from.x) / left * reach
  state.z = from.z + (to.z - from.z) / left * reach
}

/**
 * At the end of its frame: how much nearer did the body really get? True when it is time to put it down beside him.
 * One that is near him and gets no nearer is planted here (settleHere).
 * `y`: its feet. `may`: false while the world loads, while it talks or is held. `bodies`: those who stand on its floor.
 */
export function noteBlocked(walk: BlockedWalk, state: FollowState, from: VisitSpot, owner: VisitSpot, y: number,
  solids: SolidQuery | null, terrain: Ground, dt: number, may: boolean, bodies: readonly VisitSpot[] = []): boolean {
  if (!may || !solids || solids.loading || state.mode !== 'follow' || state.act === 'aside' || !state.going) {
    if (walk.time || walk.route || walk.feelers || walk.nearing || walk.since || walk.best < Infinity) resetBlockedWalk(walk)
    return false
  }
  if (!(dt > 0)) return false
  const step = Math.min(dt, 0.1)
  const far = Math.hypot(owner.x - from.x, owner.z - from.z)
  const mx = state.x - from.x
  const mz = state.z - from.z
  // Its own step, measured along the line to him: he may be walking away at the same time.
  const made = far > 1e-3 ? (mx * (owner.x - from.x) + mz * (owner.z - from.z)) / far : 0
  walk.nearing += (made / step - walk.nearing) * (1 - Math.exp(-step / BLOCKED.smooth))
  walk.rest = Math.max(0, walk.rest - step)
  // Near enough: the rule plants it by itself (settleFollower), and beside a walking owner nobody has to get nearer.
  if (walk.nearing >= BLOCKED.progress || far <= FOLLOW.startDistance) walk.time = Math.max(0, walk.time - 2 * step)
  else walk.time += walk.route && Math.hypot(mx, mz) / step > BLOCKED.progress ? step * BLOCKED.roundPace : step
  if (Math.hypot(owner.x - walk.atX, owner.z - walk.atZ) > BLOCKED.atRest) {
    walk.atX = owner.x
    walk.atZ = owner.z
    walk.best = Infinity
  }
  if (far < walk.best - BLOCKED.gain) {
    walk.best = far
    walk.since = 0
  } else walk.since += step
  if (far <= FOLLOW.leashMax) {
    // Not one that is coming nearer right now: it may be round the corner of a long wall (Merge Goat). One that paces
    // is caught on the half that leads away.
    if (walk.since >= BLOCKED.giveUpNear && walk.nearing < BLOCKED.progress) {
      settleHere(state, far)
      resetBlockedWalk(walk)
      return false
    }
  } else if (walk.since >= BLOCKED.giveUpFar) walk.time = BLOCKED.landAfter
  if ((walk.route || walk.feelers) && Math.hypot(owner.x - walk.forX, owner.z - walk.forZ) > BLOCKED.moved) walk.route = walk.feelers = null
  if (walk.feelers || (!walk.route && !walk.rest && walk.nearing < BLOCKED.progress && walk.time >= BLOCKED.scoutAfter)) scout(walk, state, owner, y, solids, terrain, bodies)
  if (walk.time < BLOCKED.landAfter || far <= FOLLOW.leashMax) return false
  // Asked again a while later, should there be no free place.
  walk.time = BLOCKED.landAfter - BLOCKED.retry
  walk.since = Math.min(walk.since, BLOCKED.giveUpFar - BLOCKED.retry)
  walk.route = walk.feelers = null
  return true
}

/**
 * Where to look for a place to put it down, best first: behind his camera (there he does not see it come), then behind
 * him and at his sides. None when he looks straight down (then the landing of a teleport chooses alone).
 */
export function landingHints(owner: VisitSpot, camera: VisitSpot, lookX: number, lookZ: number): VisitSpot[] {
  const length = Math.hypot(lookX, lookZ)
  if (length < 0.3) return []
  const ux = lookX / length
  const uz = lookZ / length
  const near = FOLLOW.stopDistance + 0.3
  const hidden = [[1.2, 0], [1.2, 1.8], [1.2, -1.8], [3, 0], [1.2, 3.6], [1.2, -3.6]]
    .map(([back, side]) => ({ x: camera.x - ux * back + uz * side, z: camera.z - uz * back - ux * side }))
  return [
    ...hidden.filter(h => {
      const off = Math.hypot(h.x - owner.x, h.z - owner.z)
      return off >= near && off <= FOLLOW.leashMax - 2.5
    }),
    { x: owner.x - ux * near, z: owner.z - uz * near },
    { x: owner.x + uz * near, z: owner.z - ux * near },
    { x: owner.x - uz * near, z: owner.z + ux * near },
  ]
}

/**
 * A whole body there is outside his picture: all corners of its box beyond one and the same edge of the view.
 * `view` and `projection`: the elements of the camera's matrixWorldInverse and projectionMatrix. Looking steeply down,
 * the camera sees the ground behind itself too, so "behind the camera" alone is not enough.
 */
export function unseen(place: VisitSpot & { y: number }, view: ArrayLike<number>, projection: ArrayLike<number>): boolean {
  const beyond = [0, 0, 0, 0, 0]
  for (let i = 0; i < 8; i++) {
    const x = place.x + (i & 1 ? 0.6 : -0.6)
    const y = place.y + (i & 2 ? 2.2 : 0)
    const z = place.z + (i & 4 ? 0.6 : -0.6)
    const at = (row: number) => view[row] * x + view[row + 4] * y + view[row + 8] * z + view[row + 12]
    const cx = at(0), cy = at(1), cz = at(2)
    const clip = (row: number) => projection[row] * cx + projection[row + 4] * cy + projection[row + 8] * cz + projection[row + 12]
    const w = clip(3), px = clip(0), py = clip(1)
    if (px < -w) beyond[0]++
    if (px > w) beyond[1]++
    if (py < -w) beyond[2]++
    if (py > w) beyond[3]++
    if (w < 0) beyond[4]++
  }
  return beyond.includes(8)
}

/**
 * The place it comes down on: the first with room that he does not see (`hidden`), else the first with room, else
 * wherever the landing of a teleport finds room (`around`); and only where it can walk to him (`reaches`).
 * Null: it stays, and asks again.
 */
export function chooseLanding<T extends { found: boolean }>(hints: readonly VisitSpot[], at: (hint: VisitSpot) => T, around: () => T,
  reaches: (place: T) => boolean, hidden: (place: T) => boolean): T | null {
  let seen: T | null = null
  for (const hint of hints) {
    const place = at(hint)
    if (!place.found || !reaches(place)) continue
    if (hidden(place)) return place
    seen ??= place
  }
  if (seen) return seen
  const place = around()
  return place.found && reaches(place) ? place : null
}

/** Could it walk from there straight to him, on his floor? Behind the next wall or under his deck it is stranded again. */
export function walksTo(solids: SolidQuery | null, from: VisitSpot & { y: number }, owner: VisitSpot & { y: number }, terrain: Ground): boolean {
  if (!solids) return true
  const way = Math.hypot(owner.x - from.x, owner.z - from.z) - FOLLOW.asideDistance
  let y: number | null = from.y
  for (let at = BLOCKED.stride / 2; at < way && y !== null; at += BLOCKED.stride / 2) {
    const u = at / (way + FOLLOW.asideDistance)
    y = footing(solids, from.x + (owner.x - from.x) * u, from.z + (owner.z - from.z) * u, y, terrain)
  }
  return y !== null && sharesFloor(y, owner.y)
}
