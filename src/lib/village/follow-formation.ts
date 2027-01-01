import { floorAt, groundCarriesAt, HEAD, RADIUS, standingClear, STEP, supportFloorAt, type SolidQuery } from '../forge/solids'
import { chaseSpeed, FOLLOW, followerGoes, makesRoom, segmentGap, settleFollower, startAside, stepAside, trackOwner, turnToward, VISIT, type FollowState, type FollowTarget, type VisitSpot } from './village-follow'

const PITCH = 1.6
/** The two inner lanes run this far to either side: the camera, 4 m behind him, looks at him between them. */
const INNER = 1.4
/** The outer lanes run beside them, a little further up. */
const LEAD = 1
/** Moving about within this of where he came to rest is not leaving: the places stay where they are. */
const MARK = 1
const BACK = FOLLOW.stopDistance + 0.3
export const BODY_GAP = VISIT.clearance
/** While it makes room for him: past the others with their bodies just clear, or in a crowd there is no way out. */
export const SQUEEZE_GAP = 0.65

/** Match crowdStep's vertical clearance for live feet and reserved destinations. */
export function sharesFloor(y: number | undefined, otherY: number | undefined) {
  return y === undefined || otherY === undefined || Math.abs(y - otherY) <= HEAD
}

export function deckNeighbors(id: string, y: number | undefined, anchors: Record<string, Anchor>,
  reservations: readonly (VisitSpot & { y?: number })[]): VisitSpot[] {
  const peers: VisitSpot[] = reservations.filter(p => sharesFloor(y, p.y))
  for (const other in anchors) {
    const [x, feet, z] = anchors[other]
    if (other !== id && sharesFloor(y, feet)) peers.push({ x, z })
  }
  return peers
}

/** A checked teleport is already a safe stop. A glance must not send a follower
 * back across a narrow deck. Compare against the original owner position so
 * many small steps also release the hold. */
export function holdLanding(landed: VisitSpot & { y: number }, owner: VisitSpot, y: number, feet: VisitSpot) {
  if (Math.hypot(owner.x - landed.x, owner.z - landed.z) > 0.02 || Math.abs(y - landed.y) > STEP) return null
  return { goal: feet, ownerGap: BODY_GAP }
}

/** On a shared deck, visitors already around the player should not have to
 * cross one another to form a queue. Keep each on its side of the player. */
export function deckVisitTarget(owner: VisitSpot, visitor: VisitSpot, peers: readonly VisitSpot[], queue: VisitSpot, gap: number) {
  const dx = visitor.x - owner.x, dz = visitor.z - owner.z
  const d = Math.hypot(dx, dz)
  const nearby = FOLLOW.stopDistance + VISIT.comeAlong
  if (d < BODY_GAP || d > nearby || !peers.some(p => Math.hypot(p.x - owner.x, p.z - owner.z) <= nearby)) return queue
  // Leave a little rounding room for the hard clearance check on diagonal rays.
  const scale = (gap + 1e-5) / d
  return { x: owner.x + dx * scale, z: owner.z + dz * scale }
}

/** Search inwards only when the previous ring has no supported, clear place.
 * The owner gap belongs to that goal. The gap between agents never shrinks. */
export function chooseVisitPlace<T extends { found: boolean }>(search: (ownerGap: number) => T) {
  for (const ownerGap of [FOLLOW.stopDistance, 2, 1.5]) {
    const place = search(ownerGap)
    if (place.found) return { place, ownerGap }
  }
  return { place: search(BODY_GAP), ownerGap: BODY_GAP }
}

/** A raised deck with terrain far below it is an edge too. Never treat a lower floor as a step. */
function supported(solids: SolidQuery, x: number, z: number, y: number, terrain: (x: number, z: number) => number) {
  const floor = floorAt(solids, x, z, y)
  const terrainY = terrain(x, z)
  const ground = groundCarriesAt(solids, x, z, terrainY) ? terrainY : -Infinity
  const h = Math.max(floor ?? -Infinity, ground)
  return Math.abs(y - h) <= STEP + 0.15 && standingClear(solids, x, z, h)
}

/** Stable per agent, including after a change of lane. No random motion at rest. */
function personalPlace(id: string) {
  let seed = 2166136261
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619) >>> 0
  const angle = (seed % 360) * Math.PI / 180
  const radius = 0.1 + ((seed >>> 8) % 101) / 1000
  return { x: 0, z: 0, side: radius * Math.cos(angle), back: radius * Math.sin(angle), lag: 0.02 + (seed % 111) / 1000 }
}

/**
 * Where the group's places are measured from: not him, but his mark. While he travels the mark goes with him and
 * faces the way he walks; when he comes to rest it stays, so that looking round or a few steps move nobody
 * (Half-Life 2's followers wait for "the leader left his mark" the same way).
 */
class OwnerMark {
  readonly at = { x: 0, z: 0, forwardX: 0, forwardZ: 1 }
  private readonly track = { lastX: NaN, lastZ: NaN, ownerVx: 0, ownerVz: 0 }
  private travelling = false
  private rest = 0

  clear() { this.track.lastX = NaN }

  /** True when the places have to be dealt again: he set off, or he jumped. */
  update(owner: FollowTarget, dt: number): boolean {
    const jumped = !(Math.hypot(owner.x - this.track.lastX, owner.z - this.track.lastZ) < 3)
    const speed = dt > 0 || jumped ? trackOwner(this.track, owner, Math.min(Math.max(dt, 1e-3), 0.1)) : 0
    if (jumped) {
      this.at.x = owner.x
      this.at.z = owner.z
      this.at.forwardX = owner.forwardX ?? 0
      this.at.forwardZ = owner.forwardZ ?? 0
      this.travelling = false
      return true
    }
    const left = !this.travelling && Math.hypot(owner.x - this.at.x, owner.z - this.at.z) > MARK
    if (left) {
      this.travelling = true
      this.rest = 0
    }
    if (this.travelling) {
      this.at.x = owner.x
      this.at.z = owner.z
      if (speed > FOLLOW.movingSpeed) {
        this.at.forwardX = this.track.ownerVx / speed
        this.at.forwardZ = this.track.ownerVz / speed
      }
      this.rest = speed < FOLLOW.restSpeed ? this.rest + dt : 0
      if (this.rest > 0.3) this.travelling = false
    }
    return left
  }
}

/** A single plan per scene frame, shared by every follower. Keep the same places through turns.
 * On joining, leaving or changing lane count, fill front to back from the nearest available feet. */
export class FollowFormation {
  private frame = -1
  private time = 0
  private readonly trail: Array<VisitSpot & { t: number }> = []
  private yaw = NaN
  private columns = 0
  private flanking = false
  private visitors = false
  private readonly mark = new OwnerMark()
  private readonly spots = new Map<FollowState, ReturnType<typeof personalPlace>>()

  get singleFile() { return this.columns === 1 }
  get hasVisitors() { return this.visitors }

  /** Its own reaction time, so that a group sets off one after the other. */
  delay(self: FollowState) { return (this.spots.get(self)?.lag ?? 0) * 6 }

  place(self: FollowState, group: ReadonlyMap<string, FollowState>, him: FollowTarget,
    solids: SolidQuery | null, y: number, terrain: (x: number, z: number) => number, dt: number, frame: number) {
    if (frame !== this.frame || !this.spots.has(self)) {
      this.frame = frame
      const active = [...group.values()]
      this.visitors = active.some(state => state.mode === 'visit')
      const members = active.filter(state => state.mode === 'follow')
      if (members.length < 2) {
        this.spots.clear()
        this.yaw = NaN
        this.mark.clear()
        return null
      }
      const left = this.mark.update(him, dt)
      const owner = this.mark.at
      const changed = left || members.length !== this.spots.size || members.some(state => !this.spots.has(state))
      const facing = Math.atan2(owner.forwardX || 0, owner.forwardZ || 0)
      // On a bridge don't rotate a long line out over the void for a glance.
      // Face back down the deck at once on a U-turn so the lead agent can yield.
      const keepAxis = solids && this.singleFile && !changed && Math.abs(Math.sin(facing - this.yaw)) > 0.5
        && !supported(solids, owner.x - BACK * Math.sin(facing), owner.z - BACK * Math.cos(facing), y, terrain)
      const behindX = owner.x - BACK * Math.sin(facing)
      const behindZ = owner.z - BACK * Math.cos(facing)
      const behindMissing = !!solids?.groundless
        && supportFloorAt(solids, behindX, behindZ, y + 1, terrain(behindX, behindZ)) === null
      const turned = Math.cos(facing - this.yaw) < (this.singleFile ? -0.85 : -0.3)
      if (changed || turned || (behindMissing && !keepAxis)) this.yaw = facing
      else if (!keepAxis) this.yaw = turnToward(this.yaw, facing, 1.15 * Math.min(dt, 0.1))
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
      // Compare both shoulders to the centre of the same tread, not the owner's higher step.
      let columns = members.length > 2 ? 4 : 2
      if (solids) {
        for (const back of [0, BACK]) {
          const x = owner.x - back * fx, z = owner.z - back * fz
          const terrainY = terrain(x, z)
          const h = floorAt(solids, x, z, y + back * 0.4) ?? (groundCarriesAt(solids, x, z, terrainY) ? terrainY : y)
          for (const sign of [-1, 1]) {
            while (columns > 1) {
              const offset = sign * ((columns > 2 ? INNER + PITCH : INNER) + RADIUS)
              if (supported(solids, x + offset * fz, z - offset * fx, h, terrain)) break
              columns /= 2
            }
          }
        }
      }
      // At the end of a platform there may be no deck behind the player. Keep
      // the middle clear with a queue on either shoulder if both are supported.
      const flank = !!solids && behindMissing && !keepAxis
        && [-BACK, BACK].every(side => supported(solids, owner.x + side * fz, owner.z - side * fx, y, terrain))
      if (flank) columns = 2
      const assign = changed || turned || columns !== this.columns || flank !== this.flanking
      this.flanking = flank
      this.columns = columns
      const ids = assign ? new Map([...group].map(([id, state]) => [state, id] as const)) : null
      if (assign) this.spots.clear()
      // Each agent follows the same short trail a fraction of a second apart.
      // Reset on a new formation or a teleport. Narrow lines yield immediately.
      const last = this.trail[this.trail.length - 1]
      if (assign || columns === 1 || (last && Math.hypot(last.x - owner.x, last.z - owner.z) > FOLLOW.teleportDistance)) this.trail.length = 0
      this.time += Math.max(dt, 0)
      this.trail.push({ t: this.time, x: owner.x, z: owner.z })
      while (this.trail.length > 1 && this.trail[1].t < this.time - 0.15) this.trail.shift()
      const ordered = this.spots.values()
      for (let i = 0, n = members.length; i < n; i++) {
        const lane = i % columns
        const offset = flank ? BACK : lane < 2 ? INNER : INNER + PITCH
        const side = columns === 1 ? 0 : (lane % 2 ? 1 : -1) * offset
        const row = Math.floor(i / columns)
        const back = flank ? -row * PITCH : BACK + row * PITCH - (lane < 2 ? 0 : LEAD)
        let spot
        if (ids) {
          const x = owner.x - back * fx + side * fz, z = owner.z - back * fz - side * fx
          const distance = (p: VisitSpot) => (p.x - x) ** 2 + (p.z - z) ** 2
          const nearest = members.reduce((a, b) => distance(a) <= distance(b) ? a : b)
          spot = personalPlace(ids.get(nearest)!)
          this.spots.set(nearest, spot)
          members.splice(members.indexOf(nearest), 1)
        } else spot = ordered.next().value!
        const lateral = columns === 1 ? 0 : spot.side
        // Interpolate across uneven frames so a change of frame rate cannot skip a stride.
        const t = this.time - spot.lag
        const index = this.trail.findIndex(sample => sample.t >= t)
        const a = this.trail[Math.max(0, index - 1)], b = this.trail[index]
        const u = a === b ? 0 : (t - a.t) / (b.t - a.t)
        spot.x = a.x + (b.x - a.x) * u - (back + spot.back) * fx + (side + lateral) * fz
        spot.z = a.z + (b.z - a.z) * u - (back + spot.back) * fz - (side + lateral) * fx
      }
    }
    return this.spots.get(self) ?? null
  }
}

/**
 * One frame of a follower in a group: planted, or on its way to its place `goal` (followerGoes decides).
 * `delay`: its own reaction time (FollowFormation.delay).
 */
export function stepFormation(state: FollowState, owner: FollowTarget, goal: VisitSpot, dt: number, singleFile: boolean, delay: number = FOLLOW.startDelay) {
  const step = Math.min(dt, 0.1)
  const fromX = state.x, fromZ = state.z, yaw = state.yaw
  // goalX / goalZ: where its last step started from. The caller may have shortened that step since.
  const movedBy = Math.hypot(fromX - state.goalX, fromZ - state.goalZ)
  state.goalX = fromX
  state.goalZ = fromZ
  const dx = goal.x - fromX, dz = goal.z - fromZ
  const left = Math.hypot(dx, dz)
  const distance = Math.hypot(fromX - owner.x, fromZ - owner.z)
  const speed = trackOwner(state, owner, step)
  let face = Math.atan2(owner.x - fromX, owner.z - fromZ)
  const room = state.act === 'aside' ? 0 : makesRoom(state, owner, distance, step)
  // There is no passing lane on a narrow deck. When he stays pressed against it on his way through, yield via the
  // checked teleport landing path, never by walking through him or off the deck.
  const yieldOnBridge = room === FOLLOW.asideStep && singleFile && left > 2
    && (fromX - owner.x) * (goal.x - owner.x) + (fromZ - owner.z) * (goal.z - owner.z) < 0
  if (distance > FOLLOW.teleportDistance || yieldOnBridge) {
    state.x = goal.x
    state.z = goal.z
    state.pressed = 0
    state.going = true
    settleFollower(state, Math.hypot(goal.x - owner.x, goal.z - owner.z), 0, true, Infinity, step)
  } else {
    if (room) startAside(state, owner, room)
    if (state.act === 'aside') {
      if (stepAside(state, owner, distance, step)) face = Math.atan2(state.asideX, state.asideZ)
    } else if (followerGoes(state, owner, distance, speed, step, delay) && !settleFollower(state, distance, speed, left < 0.3, movedBy, step)) {
      const reach = Math.min(chaseSpeed(left, speed) * step, left)
      if (reach > 1e-6) {
        state.x += dx / left * reach
        state.z += dz / left * reach
        face = Math.atan2(dx, dz)
      }
      state.act = reach > 1e-6 || speed > FOLLOW.movingSpeed ? 'walk' : 'stand'
    } else state.act = 'stand'
  }
  state.yaw = turnToward(yaw, face, FOLLOW.turnRate * step)
  return { moved: state.x !== fromX || state.z !== fromZ, turned: yaw !== state.yaw, arrivedHome: false }
}

type Anchor = readonly [number, number, number]

/** Test the proposed step against the last published feet of all neighbours, walking or still.
 * Already overlapping bodies may separate. Never move a neighbour to make room. */
export function crowdStep(from: VisitSpot, to: VisitSpot, owner: FollowTarget, peers: readonly Anchor[],
  y: number, solids: SolidQuery | null, terrain: (x: number, z: number) => number, dt: number, goal?: VisitSpot | null,
  ownerGap: number = FOLLOW.stopDistance, gap: number = BODY_GAP) {
  const dx = to.x - from.x, dz = to.z - from.z
  const ox = from.x - owner.x, oz = from.z - owner.z
  const distance = Math.hypot(ox, oz)
  const retreat = distance < ownerGap - 1e-6
  const stride = Math.hypot(dx, dz)
  const reach = retreat
    ? Math.max(stride, Math.min(ownerGap - distance + 0.01, FOLLOW.runSpeed * Math.min(dt, 0.1)))
    : stride
  if (reach < 1e-6) return from
  const heading = retreat ? Math.atan2(oz, ox) : Math.atan2(dz, dx)
  // Prefer the direct step. Try glancing past a body on either side before waiting.
  let maxTurn = distance > ownerGap + reach ? 10 : 12
  for (let i = 0; i <= maxTurn; i++) {
    // At an occupied mark, wait for the other body to leave instead of shuffling left and right.
    if (i === 1 && !retreat && goal && Math.hypot(goal.x - from.x, goal.z - from.z) < BODY_GAP + reach
      && peers.some(p => Math.abs(p[1] - y) <= HEAD && Math.hypot(p[0] - goal.x, p[2] - goal.z) < BODY_GAP)) return from
    const angle = heading + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 12
    const direct = i === 0 && !retreat
    const x = direct ? to.x : from.x + reach * Math.cos(angle)
    const z = direct ? to.z : from.z + reach * Math.sin(angle)
    if (segmentGap(from.x, from.z, x, z, owner.x, owner.z) < Math.min(ownerGap, distance) - 1e-6) continue
    if (peers.some(p => {
      if (Math.abs(p[1] - y) > HEAD) return false
      const now = Math.hypot(from.x - p[0], from.z - p[2])
      return now >= gap ? segmentGap(from.x, from.z, x, z, p[0], p[2]) < gap
        : gap < BODY_GAP && Math.hypot(x - p[0], z - p[2]) < now
    })) continue
    // Let the tail of a line continue along a bridge while the front fans out.
    // A perpendicular step over an edge must stop, not drift along it.
    if (solids && !supported(solids, x, z, y, terrain)) {
      if (direct) maxTurn = 8 // Require at least half the stride towards the goal along the edge.
      continue
    }
    return { x, z }
  }
  return from
}
