// ░▒▓ VILLAGE FOLLOW — an agent that leaves its desk and walks beside the owner ▓▒░
// Pure math, no three.js. One call per frame per follower (stepFollow), no allocations: the state
// object is changed in place. Distances are on the ground plane; the caller adds terrain height.
//
// The rule (the owner, 26 Dec: "you guys are like running away from me... if I just move away 1 meter, maybe you
// guys should not start following me yet. But if I go two x further than the target distance, then yes"):
//   - planted: it arrives about 2.5 m away and then stays on that spot of the ground, whatever he does nearby. It
//     only turns to him. It sets off again when he is twice as far as that (state.leash).
//   - he comes first: whoever he walks towards, or looks at from close by, stands still at once (ownerAttends).
//   - it was there first: it does not back away when he comes near. Only when he stays pressed against it does it
//     make room (Naughty Dog's rule for Ellie, Game AI Pro 2, chapter 35, which also has "stay on the same side of
//     the leader", "no short moves" and "close enough to the place is there").
//   - on the way it keeps going while he walks, at his shoulder and out of the line from the camera to him, and is
//     planted again when he has come to rest.

import { rigForward } from './owner-stand'

export const FOLLOW = {
  /** Further than this from the owner: start walking after them. Twice stopDistance. */
  startDistance: 5,
  /** One that came to rest further out (a back row) waits until he is this much further off than that... */
  leashSlack: 2.5,
  /** ...and never longer than this. */
  leashMax: 9,
  /** Walking stops this far from the owner. */
  stopDistance: 2.5,
  /** An agent on its way to a spot goes no nearer past him than this. */
  asideDistance: 1,
  /** Nobody makes room for him who is this far away already. */
  asideClear: 1.8,
  /**
   * Walking speed near the owner, who walks at 1.4 m/s by default (locomotion-set.ts; 3 with the old jog pace). A
   * brisk walk: the steps match the speed (stride-speed.ts), and a gap still closes, faster the bigger it is.
   */
  walkSpeed: 1.6,
  /** Catching up: the speed grows with the gap up to this (the owner sprints at 12 m/s). */
  runSpeed: 9,
  /** The gap (meters past stopDistance) at which it runs flat out. */
  runGap: 12,
  /** Further than this (a teleport, a portal): appear next to the owner instead of running a marathon. */
  teleportDistance: 45,
  /** Radians per second it turns at. */
  turnRate: 7,
  /** Close enough to the desk to count as back home. */
  arriveDistance: 0.12,
  /** Standing still, it only turns once the owner is this far off its nose (radians). */
  turnDeadband: 0.06,
  /**
   * Making room: only while he walks (keys or stick) and stays this near (bodies touch at 0.55 m) for pressDelay
   * seconds. Then it is one step of asideStep metres. When he has come up and stands, nobody steps away, however near;
   * two bodies inside each other (nearer than overlap) part by leanStep at most.
   */
  pressDistance: 0.7,
  pressDelay: 0.8,
  asideStep: 0.8,
  overlap: 0.35,
  leanStep: 0.4,
  /** He walks (m/s, smoothed over a few frames), and he has come to rest. */
  movingSpeed: 0.4,
  restSpeed: 0.25,
  /** He heads for it: his walk points at it within this angle, nearer than this. */
  headingAngle: Math.PI / 6,
  headingReach: 14,
  /** He looks at one that is still walking up to him: within this angle and this near it stops where it is. */
  lookAngle: Math.PI / 6,
  lookReach: 2.8,
  /** The place beside a walking owner: this far back and aside, so the camera behind him keeps its view. */
  shoulderBack: 2,
  shoulderSide: 1.5,
  /** Reaction time before it sets off (each agent of a group has its own), skipped when he is far beyond the leash. */
  startDelay: 0.2,
  startNow: 3,
  /** He stands, and it gets no further for this long: where it is will do, if it is within leashMax. */
  stuckDelay: 1,
} as const

/** home: at its desk. follow: beside the owner. visit: it came to the owner because it needs them. stage: it stands where a scene puts it (the Council). return: walking back to the desk. */
export type FollowMode = 'home' | 'follow' | 'visit' | 'stage' | 'return'
export type FollowAct = 'stand' | 'walk' | 'aside'

export interface FollowState {
  mode: FollowMode
  act: FollowAct
  /** Where the avatar stands (ground plane). */
  x: number
  z: number
  /** Facing: 0 = +Z, like a station's rotationY. */
  yaw: number
  /** Direction of the step aside, set when it starts. */
  asideX: number
  asideZ: number
  /** Where that step began, how long it is, and how long it has taken (a wall may stop it). */
  asideFromX: number
  asideFromZ: number
  asideReach: number
  asideTime: number
  /** Standing and turning toward the owner (a turn, once begun, is finished). */
  turning: boolean
  /** A visit's spot in front of the owner (stepVisit), once it has one, and whether it is the held-back one. */
  hasGoal: boolean
  goalX: number
  goalZ: number
  /** Distance from the owner when the current visit spot was picked (outer queue spots stay planted until the owner walks further away). */
  goalDistance: number
  /** Whether the agent has already finished arriving at the current visit spot (false while walking or frozen mid-approach). */
  goalArrived: boolean
  goalHold: boolean
  /** On its way after him (mode 'follow'); false: planted where it stands. */
  going: boolean
  /** Planted: he may go this far from it before it sets off. */
  leash: number
  /** Seconds he has been beyond the leash, pressed against it, and in which it got no further. */
  waited: number
  pressed: number
  stuck: number
  /** A wall or an edge held it up on its last step (the village sets it while it is going): planted then, it has not reached him. */
  walled: boolean
  /** Where he was at the last step (NaN before the first), and his smoothed velocity. */
  lastX: number
  lastZ: number
  ownerVx: number
  ownerVz: number
}

export interface FollowTarget {
  x: number
  z: number
  /** The owner's facing (unit, ground plane), if known: the step aside goes off their path. */
  forwardX?: number
  forwardZ?: number
  /** He is trying to walk (keys or stick), also while a body stops him. Unknown: his speed says it. */
  walks?: boolean
  /** In XR the head and the selection ray can face away from the rig. Undefined on desktop. */
  xrAttended?: boolean
}

export interface FollowHome {
  x: number
  z: number
  yaw: number
}

export interface FollowStepResult {
  /** Position changed this step. */
  moved: boolean
  /** Facing changed this step. */
  turned: boolean
  /** It reached its desk this step (mode is now 'home'). */
  arrivedHome: boolean
}

export function createFollowState(home: FollowHome): FollowState {
  return { mode: 'home', act: 'stand', x: home.x, z: home.z, yaw: home.yaw, asideX: 0, asideZ: 0, asideFromX: 0, asideFromZ: 0, asideReach: 0, asideTime: 0, turning: false, hasGoal: false, goalX: 0, goalZ: 0, goalDistance: 0, goalArrived: false, goalHold: false, going: false, leash: FOLLOW.startDistance, waited: 0, pressed: 0, stuck: 0, walled: false, lastX: NaN, lastZ: NaN, ownerVx: 0, ownerVz: 0 }
}

function wrapAngle(angle: number): number {
  let a = angle % (Math.PI * 2)
  if (a > Math.PI) a -= Math.PI * 2
  else if (a < -Math.PI) a += Math.PI * 2
  return a
}

/** Turn `yaw` toward `target` by at most `maxStep` radians. */
export function turnToward(yaw: number, target: number, maxStep: number): number {
  const diff = wrapAngle(target - yaw)
  if (Math.abs(diff) <= maxStep) return wrapAngle(target)
  return wrapAngle(yaw + Math.sign(diff) * maxStep)
}

/** How fast it walks with `distance` between it and the owner: a walk nearby, a run to catch up. */
export function followSpeed(distance: number): number {
  const gap = Math.max(0, distance - FOLLOW.stopDistance)
  const t = Math.min(1, gap / FOLLOW.runGap)
  return FOLLOW.walkSpeed + (FOLLOW.runSpeed - FOLLOW.walkSpeed) * t * t
}

/** Its pace with `left` metres to its place: a walk that keeps up with his, a run when it is far behind. */
export function chaseSpeed(left: number, ownerSpeed: number): number {
  return Math.min(FOLLOW.runSpeed, Math.max(followSpeed(left + FOLLOW.stopDistance), ownerSpeed * 1.15))
}

/** A step longer than this between two frames is a jump (a teleport, a world change), not a walk. */
const JUMP = 3
/** Seconds over which his velocity is smoothed: a headset's sway and uneven frames are not a walk. */
const SMOOTH = 0.15

/** Follow his movement from one step to the next. Returns his speed (m/s, smoothed). */
export function trackOwner(state: Pick<FollowState, 'lastX' | 'lastZ' | 'ownerVx' | 'ownerVz'>, owner: FollowTarget, step: number): number {
  const mx = owner.x - state.lastX
  const mz = owner.z - state.lastZ
  state.lastX = owner.x
  state.lastZ = owner.z
  // A tracked lean moves the point we must avoid, but doesn't start a walk toward a shoulder.
  if ((owner.xrAttended !== undefined && owner.walks === false) || !(Math.hypot(mx, mz) < JUMP)) {
    state.ownerVx = state.ownerVz = 0
    return 0
  }
  const k = 1 - Math.exp(-step / SMOOTH)
  state.ownerVx += (mx / step - state.ownerVx) * k
  state.ownerVz += (mz / step - state.ownerVz) * k
  return Math.hypot(state.ownerVx, state.ownerVz)
}

/** Does he want this one: he walks towards it, or it is close by and he looks at it. Then it stands still for him. */
export function ownerAttends(state: Pick<FollowState, 'x' | 'z' | 'ownerVx' | 'ownerVz'>, owner: FollowTarget, distance: number, speed: number): boolean {
  if (distance < 1e-3) return false
  if (owner.xrAttended) return true
  const ux = (state.x - owner.x) / distance
  const uz = (state.z - owner.z) / distance
  if (speed > FOLLOW.movingSpeed) {
    return distance < FOLLOW.headingReach && (state.ownerVx * ux + state.ownerVz * uz) / speed > Math.cos(FOLLOW.headingAngle)
  }
  return owner.xrAttended === undefined && distance < FOLLOW.lookReach && looksAt(state, owner, distance)
}

/** It stands here now, until he is `leash` away. `far`: however far that is (it could not get any nearer). */
function plant(state: FollowState, distance: number, far = false): void {
  state.going = false
  state.act = 'stand'
  state.waited = state.stuck = 0
  const leash = Math.max(FOLLOW.startDistance, distance + FOLLOW.leashSlack)
  state.leash = far ? leash : Math.min(leash, FOLLOW.leashMax)
}

/** It gets no nearer to him than this (follow-blocked.ts): where it stands will do. */
export function settleHere(state: FollowState, distance: number): void {
  plant(state, distance, true)
}

/** It was put down beside him (a landing): it stays there until he leaves. */
export function landFollower(state: FollowState, distance: number): void {
  plant(state, distance)
  state.pressed = 0
  state.walled = false
}

/** It starts to follow, or was put somewhere: planted right here, with nothing left of what it did before. */
export function resetFollower(state: FollowState): void {
  state.going = state.walled = false
  state.act = 'stand'
  state.leash = FOLLOW.startDistance
  state.waited = state.pressed = state.stuck = 0
  state.lastX = NaN
}

/** Is it in the middle of his view (within FOLLOW.lookAngle of where he faces)? */
function looksAt(state: Pick<FollowState, 'x' | 'z'>, owner: FollowTarget, distance: number): boolean {
  const fx = owner.forwardX ?? 0
  const fz = owner.forwardZ ?? 0
  const length = Math.hypot(fx, fz)
  return length > 1e-4 && distance > 1e-3
    && (fx * (state.x - owner.x) + fz * (state.z - owner.z)) / (length * distance) > Math.cos(FOLLOW.lookAngle)
}

/** How far it has to step to make room for him: 0 while he stands before it, one step when he walks on into it. */
export function makesRoom(state: Pick<FollowState, 'pressed' | 'ownerVx' | 'ownerVz'>, owner: FollowTarget, distance: number, step: number): number {
  if (!(owner.walks ?? Math.hypot(state.ownerVx, state.ownerVz) > FOLLOW.movingSpeed)) {
    state.pressed = 0
    return distance < FOLLOW.overlap ? FOLLOW.leanStep : 0
  }
  state.pressed = distance >= FOLLOW.pressDistance ? 0 : state.pressed + step
  return distance < FOLLOW.overlap || state.pressed >= FOLLOW.pressDelay ? FOLLOW.asideStep : 0
}

/**
 * Whether a follower is on its way this step (state.going): the calm zone and "he comes first", the same for one
 * follower and for a group. `delay`: its reaction time. Call once per step, after trackOwner.
 */
export function followerGoes(state: FollowState, owner: FollowTarget, distance: number, speed: number, step: number, delay: number = FOLLOW.startDelay): boolean {
  // A distant selection pauses the approach without moving its leash. Release resumes it.
  if (owner.xrAttended && distance > FOLLOW.lookReach) return false
  if (state.going) {
    if (ownerAttends(state, owner, distance, speed)) plant(state, distance)
    return state.going
  }
  // He came nearer than it was planted for: the calm zone is counted from there.
  state.leash = Math.min(state.leash, Math.max(FOLLOW.startDistance, distance + FOLLOW.leashSlack))
  if (distance <= state.leash || ownerAttends(state, owner, distance, speed)) {
    state.waited = 0
    return false
  }
  state.waited += step
  if (state.waited < delay && distance < state.leash + FOLLOW.startNow) return false
  state.going = true
  state.stuck = 0
  return true
}

/** On its way with him at rest: planted once it is `there`, or once it gets no further. */
export function settleFollower(state: FollowState, distance: number, speed: number, there: boolean, movedBy: number, step: number): boolean {
  if (speed > FOLLOW.restSpeed) {
    state.stuck = 0
    return false
  }
  // Far away it never gives up: it may only be turning, or the world is still loading. A wall in between is the
  // caller's to solve (follow-blocked.ts: round it, or down beside him).
  state.stuck = movedBy < 0.2 * step && distance <= FOLLOW.leashMax ? state.stuck + step : 0
  const stuck = state.stuck >= FOLLOW.stuckDelay
  if (there || stuck) plant(state, distance, stuck)
  return !state.going
}

/** Making room for him: one step of `reach` metres, off his path. */
export function startAside(state: FollowState, owner: FollowTarget, reach: number): void {
  const aside = asideDirection(state, owner)
  state.asideFromX = state.x
  state.asideFromZ = state.z
  state.asideReach = reach
  state.asideTime = 0
  state.asideX = aside.x
  state.asideZ = aside.z
  state.act = 'aside'
}

/** Metres still to go of the step aside. */
export function asideLeft(state: Pick<FollowState, 'x' | 'z' | 'asideFromX' | 'asideFromZ' | 'asideReach'>): number {
  return Math.max(0, state.asideReach - Math.hypot(state.x - state.asideFromX, state.z - state.asideFromZ))
}

/** One frame of making room; false once the step is done, or he no longer walks. */
export function stepAside(state: FollowState, owner: FollowTarget, distance: number, step: number): boolean {
  const left = asideLeft(state)
  state.asideTime += step
  const stands = owner.walks === false && state.asideReach > FOLLOW.leanStep
  if (stands || left < 0.02 || distance >= FOLLOW.asideClear || state.asideTime > 1.5) {
    state.pressed = 0
    plant(state, distance)
    return false
  }
  const reach = Math.min(FOLLOW.walkSpeed * step, left)
  state.x += state.asideX * reach
  state.z += state.asideZ * reach
  return true
}

/**
 * Which way to step aside: off the owner's path (to the side it is already on), leaning away from them.
 * Without the owner's facing, or standing exactly on them: straight away, or to +X.
 */
export function asideDirection(state: Pick<FollowState, 'x' | 'z' | 'yaw'>, target: FollowTarget): { x: number; z: number } {
  let awayX = state.x - target.x
  let awayZ = state.z - target.z
  const awayLength = Math.hypot(awayX, awayZ)
  if (awayLength > 1e-4) {
    awayX /= awayLength
    awayZ /= awayLength
  } else {
    // Exactly on top of the owner: back off along the rig facing (behind its own nose).
    const back = rigForward(state.yaw)
    awayX = back.x
    awayZ = back.z
  }
  const fx = target.forwardX ?? 0
  const fz = target.forwardZ ?? 0
  const forwardLength = Math.hypot(fx, fz)
  if (forwardLength < 1e-4) return { x: awayX, z: awayZ }
  // The owner's right-hand side (forward rotated -90° around Y), signed toward where the agent already is.
  let sideX = fz / forwardLength
  let sideZ = -fx / forwardLength
  if (sideX * awayX + sideZ * awayZ < 0) {
    sideX = -sideX
    sideZ = -sideZ
  }
  const x = sideX + awayX * 0.5
  const z = sideZ + awayZ * 0.5
  const length = Math.hypot(x, z) || 1
  return { x: x / length, z: z / length }
}

/** How near the segment (ax, az) → (bx, bz) comes to (ox, oz). */
export function segmentGap(ax: number, az: number, bx: number, bz: number, ox: number, oz: number): number {
  const dx = bx - ax
  const dz = bz - az
  const len2 = dx * dx + dz * dz
  if (len2 < 1e-8) return Math.hypot(ax - ox, az - oz)
  let t = ((ox - ax) * dx + (oz - az) * dz) / len2
  if (t < 0) t = 0
  else if (t > 1) t = 1
  return Math.hypot(ax + dx * t - ox, az + dz * t - oz)
}

/**
 * One step toward the spot that stays at least FOLLOW.asideDistance from the owner.
 * A straight step that would enter that ring goes around it. Returns the yaw to face.
 * No allocation on the way around; rigForward only if it is standing on him.
 */
function stepClearOfOwner(state: FollowState, ownerX: number, ownerZ: number, goalX: number, goalZ: number, reach: number): number {
  const gx = goalX - state.x
  const gz = goalZ - state.z
  const left = Math.hypot(gx, gz)
  if (!(left > 1e-6) || !(reach > 0)) return state.yaw
  const ux = gx / left
  const uz = gz / left
  const stepLen = Math.min(reach, left)
  const nx = state.x + ux * stepLen
  const nz = state.z + uz * stepLen
  const now = Math.hypot(state.x - ownerX, state.z - ownerZ)
  if (now >= FOLLOW.asideDistance && segmentGap(state.x, state.z, nx, nz, ownerX, ownerZ) >= FOLLOW.asideDistance) {
    state.x = nx
    state.z = nz
    return Math.atan2(ux, uz)
  }
  let rx = state.x - ownerX
  let rz = state.z - ownerZ
  const radial = Math.hypot(rx, rz)
  if (radial < 1e-4) {
    const back = rigForward(state.yaw)
    rx = back.x
    rz = back.z
  } else {
    rx /= radial
    rz /= radial
  }
  const gox = goalX - ownerX
  const goz = goalZ - ownerZ
  // Tangent that turns toward the spot: CCW when the spot is CCW from where it stands.
  const cross = rx * goz - rz * gox
  const tx = cross >= 0 ? -rz : rz
  const tz = cross >= 0 ? rx : -rx
  let mx = tx
  let mz = tz
  if (now < FOLLOW.asideDistance) {
    mx = rx + tx
    mz = rz + tz
    const ml = Math.hypot(mx, mz) || 1
    mx /= ml
    mz /= ml
  }
  state.x += mx * stepLen
  state.z += mz * stepLen
  const px = state.x - ownerX
  const pz = state.z - ownerZ
  const pd = Math.hypot(px, pz)
  if (pd < FOLLOW.asideDistance) {
    if (pd < 1e-4) {
      const back = rigForward(state.yaw)
      state.x = ownerX + back.x * FOLLOW.asideDistance
      state.z = ownerZ + back.z * FOLLOW.asideDistance
    } else {
      const scale = FOLLOW.asideDistance / pd
      state.x = ownerX + px * scale
      state.z = ownerZ + pz * scale
    }
  }
  return Math.atan2(mx, mz)
}

const RESULT: FollowStepResult = { moved: false, turned: false, arrivedHome: false }

/**
 * One frame. Changes `state` in place and returns what changed (the same result object every call:
 * read it before the next call). `frozen`: it stays put (the owner is talking to it, it is knocked out).
 */
export function stepFollow(
  state: FollowState,
  target: FollowTarget | null,
  home: FollowHome,
  dt: number,
  frozen = false,
): FollowStepResult {
  RESULT.moved = false
  RESULT.turned = false
  RESULT.arrivedHome = false
  if (state.mode === 'home' || state.mode === 'visit' || state.mode === 'stage') return RESULT
  if (frozen || !(dt > 0)) {
    if (state.act !== 'stand') state.act = 'stand'
    state.lastX = NaN
    return RESULT
  }
  const step = Math.min(dt, 0.1)

  if (state.mode === 'return') {
    const dx = home.x - state.x
    const dz = home.z - state.z
    const distance = Math.hypot(dx, dz)
    // Home is a walk (the owner, 6 Dec: sent home they sprinted, fast then shedding speed). The catch-up
    // curve stays for following him. 1.6 m/s, the same walk as a step beside him.
    const reach = FOLLOW.walkSpeed * step
    if (distance <= Math.max(FOLLOW.arriveDistance, reach) || distance > FOLLOW.teleportDistance) {
      // At the desk: stand exactly where the station puts it, then face the plaza.
      if (state.x !== home.x || state.z !== home.z) {
        state.x = home.x
        state.z = home.z
        RESULT.moved = true
      }
      state.act = 'stand'
      const yaw = turnToward(state.yaw, home.yaw, FOLLOW.turnRate * step)
      if (yaw !== state.yaw) {
        state.yaw = yaw
        RESULT.turned = true
      }
      if (Math.abs(wrapAngle(home.yaw - state.yaw)) < 1e-3) {
        state.yaw = home.yaw
        state.mode = 'home'
        RESULT.arrivedHome = true
      }
      return RESULT
    }
    state.act = 'walk'
    state.x += (dx / distance) * reach
    state.z += (dz / distance) * reach
    RESULT.moved = true
    const yaw = turnToward(state.yaw, Math.atan2(dx, dz), FOLLOW.turnRate * step)
    if (yaw !== state.yaw) {
      state.yaw = yaw
      RESULT.turned = true
    }
    return RESULT
  }

  // mode === 'follow'
  if (!target) {
    if (state.act !== 'stand') state.act = 'stand'
    return RESULT
  }
  // Where its own last step really ended (walls and other bodies have their say between two steps).
  const cameX = state.goalX
  const cameZ = state.goalZ
  const speed = trackOwner(state, target, step)
  const dx = target.x - state.x
  const dz = target.z - state.z
  const distance = Math.hypot(dx, dz)

  if (distance > FOLLOW.teleportDistance) {
    // The owner jumped far away (a teleport): stand where a walk would have ended.
    const ux = distance > 0 ? dx / distance : 0
    const uz = distance > 0 ? dz / distance : 1
    state.x = target.x - ux * FOLLOW.stopDistance
    state.z = target.z - uz * FOLLOW.stopDistance
    state.yaw = Math.atan2(ux, uz)
    plant(state, FOLLOW.stopDistance)
    RESULT.moved = true
    RESULT.turned = true
    return RESULT
  }

  const room = state.act === 'aside' ? 0 : makesRoom(state, target, distance, step)
  if (room) startAside(state, target, room)
  if (state.act === 'aside') {
    if (stepAside(state, target, distance, step)) {
      RESULT.moved = true
      turnTo(state, Math.atan2(state.asideX, state.asideZ), step, RESULT)
      return RESULT
    }
  } else if (followerGoes(state, target, distance, speed, step)) {
    const walking = speed > FOLLOW.movingSpeed
    const movedBy = Math.hypot(state.x - cameX, state.z - cameZ)
    // goalX / goalZ hold where this step starts from, for the next step's look at how far it got.
    state.goalX = state.x
    state.goalZ = state.z
    if (!settleFollower(state, distance, speed, distance <= FOLLOW.stopDistance, movedBy, step)) {
      state.act = 'walk'
      let gx = target.x
      let gz = target.z
      let left = distance - FOLLOW.stopDistance
      if (walking) {
        // At his shoulder, on the side it is already on, for as long as he walks.
        const ux = state.ownerVx / speed
        const uz = state.ownerVz / speed
        const side = -dx * uz + dz * ux < 0 ? -FOLLOW.shoulderSide : FOLLOW.shoulderSide
        gx += -ux * FOLLOW.shoulderBack + uz * side
        gz += -uz * FOLLOW.shoulderBack - ux * side
        left = Math.hypot(gx - state.x, gz - state.z)
      }
      const reach = Math.min(chaseSpeed(left, speed) * step, Math.max(left, 0))
      if (reach > 1e-6) {
        const face = stepClearOfOwner(state, target.x, target.z, gx, gz, reach)
        RESULT.moved = true
        turnTo(state, face, step, RESULT)
      }
      return RESULT
    }
  }
  if (state.act !== 'stand') state.act = 'stand'

  // Standing: turn toward the owner. A small deadband keeps it from twitching; a turn, once begun, is finished.
  if (distance > 1e-3) {
    const want = Math.atan2(dx, dz)
    const off = Math.abs(wrapAngle(want - state.yaw))
    if (off > FOLLOW.turnDeadband) state.turning = true
    else if (off < 1e-3) state.turning = false
    if (state.turning) turnTo(state, want, step, RESULT)
  }
  return RESULT
}

// ─── the switch: who follows (remembered per session in this browser) ────────

/**
 * Nobody follows unless the owner switched it on (the owner, 5 Dec, the watch mission: "Anorak never follows; he walks
 * over, says his line and goes home"). Was Anorak alone.
 */
export const FOLLOW_DEFAULT = /(?!)/

export type FollowPrefs = Record<string, boolean>

export function followDefault(name: string | null | undefined): boolean {
  return FOLLOW_DEFAULT.test(name || '')
}

/** Does this agent follow? The owner's choice for its session, else the default for its name. */
export function wantsFollow(prefs: FollowPrefs, key: string, name: string | null | undefined): boolean {
  const choice = prefs[key]
  return typeof choice === 'boolean' ? choice : followDefault(name)
}

/** The prefs with this agent's choice set; a choice equal to the default is not stored. */
export function withFollowChoice(prefs: FollowPrefs, key: string, name: string | null | undefined, on: boolean): FollowPrefs {
  const next = { ...prefs }
  if (on === followDefault(name)) delete next[key]
  else next[key] = on
  return next
}

export function parseFollowPrefs(raw: string | null | undefined): FollowPrefs {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: FollowPrefs = {}
    for (const [key, value] of Object.entries(parsed)) if (typeof value === 'boolean') out[key] = value
    return out
  } catch {
    return {}
  }
}

// ─── come to me when you need me ────────────────────────────────────────────
// An agent that needs the owner (a decision, finished work, stuck) walks from its desk to a spot in front
// of them and waits there, facing them. Several queue up side by side. While the owner is busy with someone
// else (another agent's panel, a full screen) it keeps a few metres back instead. When it is no longer
// needed it walks home (mode 'return'). Same walking, turning and stepping aside as following.

export const VISIT = {
  /** Where it waits: this far in front of the owner. */
  distance: 2.5,
  /** While the owner is busy with someone else: this far back. */
  holdDistance: 5.5,
  /** Agents waiting side by side stand this far apart. */
  spacing: 1.3,
  /** A spot is free when nobody else stands or is headed closer than this to it. */
  clearance: 1.1,
  /** Close enough to the spot to count as arrived. */
  arriveDistance: 0.1,
  /**
   * It came to be near the owner: when they move this much further off than where it waits, it comes along
   * (sooner than an agent that merely follows), so its prompt stays within reach.
   */
  comeAlong: 2,
} as const

export interface VisitSpot {
  x: number
  z: number
}

/**
 * A free spot `distance` from the owner: straight ahead of them first, then alternately to their right and
 * left along an arc at that same distance, `VISIT.spacing` apart. Every spot is as near to the owner as the
 * first, so each waiting agent is within reach of the T / E / F prompt. `others`: where the other avatars
 * stand or are headed.
 */
export function pickVisitSpot(owner: FollowTarget, distance: number, others: readonly VisitSpot[] = []): VisitSpot {
  let fx = owner.forwardX ?? 0
  let fz = owner.forwardZ ?? 0
  const length = Math.hypot(fx, fz)
  if (length < 1e-4) {
    fx = 0
    fz = 1
  } else {
    fx /= length
    fz /= length
  }
  const facing = Math.atan2(fx, fz)
  // The angle between neighbours on the arc; never past the owner's sides and back.
  const stepAngle = Math.min(Math.PI / 3, VISIT.spacing / Math.max(0.5, distance))
  let spot: VisitSpot = { x: owner.x + fx * distance, z: owner.z + fz * distance }
  for (let n = 0; n < 9; n += 1) {
    const turn = (n % 2 === 1 ? (n + 1) / 2 : -n / 2) * stepAngle
    if (Math.abs(turn) > Math.PI * 0.8) break
    const angle = facing + turn
    spot = { x: owner.x + Math.sin(angle) * distance, z: owner.z + Math.cos(angle) * distance }
    const x = spot.x
    const z = spot.z
    if (others.every(other => Math.hypot(other.x - x, other.z - z) >= VISIT.clearance)) return spot
  }
  return spot
}

export interface VisitStepResult extends FollowStepResult {
  /** It reached its spot in front of the owner this step (not the held-back one): time to speak. */
  arrived: boolean
  /** It chose a new spot this step (state.goalX / goalZ). */
  picked: boolean
}

const VISIT_RESULT: VisitStepResult = { moved: false, turned: false, arrivedHome: false, arrived: false, picked: false }

function turnTo(state: FollowState, want: number, step: number, result: FollowStepResult): void {
  const yaw = turnToward(state.yaw, want, FOLLOW.turnRate * step)
  if (yaw !== state.yaw) {
    state.yaw = yaw
    result.turned = true
  }
}

/**
 * One frame of an agent that came to the owner (mode 'visit'). Changes `state` in place; the result object is
 * reused. `hold`: the owner is busy with someone else, so it waits further back. `pick(distance)` returns a
 * free spot that far in front of the owner (the caller knows where the others are).
 */
export function stepVisit(
  state: FollowState,
  target: FollowTarget | null,
  dt: number,
  frozen: boolean,
  hold: boolean,
  pick: (distance: number) => VisitSpot,
): VisitStepResult {
  const result = VISIT_RESULT
  result.moved = false
  result.turned = false
  result.arrivedHome = false
  result.arrived = false
  result.picked = false
  if (state.mode !== 'visit') return result
  if (frozen || !(dt > 0) || !target) {
    if (state.act !== 'stand') state.act = 'stand'
    state.lastX = NaN
    return result
  }
  const step = Math.min(dt, 0.1)
  const speed = trackOwner(state, target, step)
  const dx = target.x - state.x
  const dz = target.z - state.z
  const distance = Math.hypot(dx, dz)
  const base = hold ? VISIT.holdDistance : VISIT.distance
  // Outer queue slots (pickQueueSpot) can sit > 4.5 m from the owner when several agents line up;
  // compare against the spot's own assigned radius + comeAlong so arrived/walking visitors stay planted
  // in world space instead of re-picking every frame as the owner turns or shifts their head in VR.
  const comeAlongLimit = () =>
    Math.max(base, Number.isFinite(state.goalDistance) && state.goalDistance > 0 ? state.goalDistance : 0) + VISIT.comeAlong
  const takeSpot = () => {
    const spot = pick(base)
    state.goalX = spot.x
    state.goalZ = spot.z
    state.goalHold = hold
    state.goalDistance = Math.hypot(spot.x - target.x, spot.z - target.z)
    state.goalArrived = false
    state.hasGoal = true
    result.picked = true
  }

  const room = state.act === 'aside' ? 0 : makesRoom(state, target, distance, step)
  /** Right where it stands is its place. */
  const stayHere = () => {
    state.act = 'stand'
    state.goalX = state.x
    state.goalZ = state.z
    state.goalHold = hold
    state.goalDistance = distance
    state.hasGoal = state.goalArrived = true
    result.picked = true
    result.arrived = !hold
  }
  // He walks to it before it is there: it stops for him. Near enough to talk, this is its place.
  const approaching = !hold && speed > FOLLOW.movingSpeed && ownerAttends(state, target, distance, speed)
  if (!room && (target.xrAttended || approaching) && state.act !== 'aside' && !(state.hasGoal && state.goalArrived)) {
    state.act = 'stand'
    if (!hold && distance <= FOLLOW.lookReach) stayHere()
  } else if (state.act === 'stand') {
    if (room) startAside(state, target, room)
    else if (!state.hasGoal || state.goalHold !== hold || distance > comeAlongLimit()) {
      // First time, the owner became free or busy, or they walked off: (re)take a spot and go there.
      takeSpot()
      state.act = 'walk'
    } else if (!state.goalArrived) {
      // Thawing from a temporary freeze mid-approach (even inside VISIT.arriveDistance): resume walking to the still-valid spot without re-picking.
      state.act = 'walk'
    }
  }

  if (state.act === 'walk') {
    // The owner moved on while it was walking: the spot is stale.
    if (Math.hypot(target.x - state.goalX, target.z - state.goalZ) > comeAlongLimit() || state.goalHold !== hold) {
      takeSpot()
    }
    const left = Math.hypot(state.goalX - state.x, state.goalZ - state.z)
    const reach = followSpeed(left + FOLLOW.stopDistance) * step
    const spotGap = Math.hypot(state.goalX - target.x, state.goalZ - target.z)
    // The spot is where it waits (2.5 m, or further back while he is busy). The walk does not cross the 1 m aside.
    // The owner walked onto the spot. Once the agent itself is outside that ring, pick another spot.
    if (spotGap < FOLLOW.asideDistance) {
      if (distance >= FOLLOW.asideDistance) {
        takeSpot()
        return result
      }
      // It is right beside him: nearer than it would have come, and near enough.
      stayHere()
    } else if (left <= Math.max(VISIT.arriveDistance, reach) && segmentGap(state.x, state.z, state.goalX, state.goalZ, target.x, target.z) >= FOLLOW.asideDistance) {
      if (left > 0) {
        state.x = state.goalX
        state.z = state.goalZ
        result.moved = true
      }
      state.act = 'stand'
      state.goalArrived = true
      state.turning = true
      result.arrived = !hold
    } else if (left > 1e-6) {
      const face = stepClearOfOwner(state, target.x, target.z, state.goalX, state.goalZ, reach)
      result.moved = true
      turnTo(state, face, step, result)
      return result
    }
  }

  if (state.act === 'aside') {
    if (!stepAside(state, target, distance, step)) {
      // The owner walked into an agent that had already arrived. It stays where the step aside took it.
      state.goalX = state.x
      state.goalZ = state.z
      state.goalDistance = distance
      state.hasGoal = state.goalArrived = true
      state.goalHold = hold
      result.picked = true
    } else {
      result.moved = true
      turnTo(state, Math.atan2(state.asideX, state.asideZ), step, result)
      return result
    }
  }

  // Standing: face the owner.
  if (distance > 1e-3) {
    const want = Math.atan2(dx, dz)
    const off = Math.abs(wrapAngle(want - state.yaw))
    if (off > FOLLOW.turnDeadband) state.turning = true
    else if (off < 1e-3) state.turning = false
    if (state.turning) turnTo(state, want, step, result)
  }
  return result
}

/** "Come to me when you need me": on for every agent unless the owner switched it off for that one. */
export function wantsCome(prefs: FollowPrefs, key: string): boolean {
  return prefs[key] !== false
}

/** The prefs with this agent's choice set; "on" is the default and is not stored. */
export function withComeChoice(prefs: FollowPrefs, key: string, on: boolean): FollowPrefs {
  const next = { ...prefs }
  if (on) delete next[key]
  else next[key] = false
  return next
}

// ─── on a stage (the Council) ───────────────────────────────────────────────
// The agent is told where to stand and where to look (village-council.ts): it walks to its mark
// (state.goalX / goalZ), then turns to face a point, and reports when it stands settled.

export interface StageStepResult extends FollowStepResult {
  /** On its mark and facing where it should: nothing left to do. */
  settled: boolean
}

const STAGE_RESULT: StageStepResult = { moved: false, turned: false, arrivedHome: false, settled: false }

/**
 * One frame of an agent on a stage (mode 'stage'). `speed`: metres a second for the walk (0: the usual pace,
 * faster from far away). `faceX`, `faceZ`: the point it looks at once it stands.
 */
export function stepStage(state: FollowState, dt: number, frozen: boolean, speed: number, faceX: number, faceZ: number): StageStepResult {
  const result = STAGE_RESULT
  result.moved = false
  result.turned = false
  result.arrivedHome = false
  result.settled = false
  if (state.mode !== 'stage' || !state.hasGoal) return result
  if (frozen || !(dt > 0)) {
    if (state.act !== 'stand') state.act = 'stand'
    return result
  }
  const step = Math.min(dt, 0.1)
  const gx = state.goalX - state.x
  const gz = state.goalZ - state.z
  const left = Math.hypot(gx, gz)
  if (left > 1e-4) {
    // A calm walk for a few steps; from further away (gathering from the desks) the pace of following.
    const pace = speed > 0 && left < 6 ? speed : followSpeed(left + FOLLOW.stopDistance)
    const reach = pace * step
    if (left <= reach) {
      state.x = state.goalX
      state.z = state.goalZ
      state.act = 'stand'
    } else {
      state.act = 'walk'
      state.x += (gx / left) * reach
      state.z += (gz / left) * reach
      turnTo(state, Math.atan2(gx, gz), step, result)
    }
    result.moved = true
    return result
  }
  if (state.act !== 'stand') state.act = 'stand'
  const fx = faceX - state.x
  const fz = faceZ - state.z
  if (Math.hypot(fx, fz) > 1e-3) {
    const want = Math.atan2(fx, fz)
    if (Math.abs(wrapAngle(want - state.yaw)) > 1e-3) {
      turnTo(state, want, step, result)
      return result
    }
  }
  result.settled = true
  return result
}

// ─── personal space: no two avatars on one spot ─────────────────────────────

export const SPACE = {
  /** Two avatars (agents, the owner) never stand closer than this. */
  min: 1.0,
  /** Stepping apart goes on to this distance, so they do not twitch at the limit. */
  clear: 1.2,
  /** Walking pace of the step apart. */
  speed: 1.8,
} as const

/**
 * Which way to step so that nobody stands on anybody: away from the nearest other avatar that is closer than
 * SPACE.min (SPACE.clear once it is already stepping). null: there is room. Standing exactly on someone, the
 * direction comes from `seed` (the agent's own number), so two agents on one spot go different ways.
 */
export function stepApart(self: VisitSpot, others: readonly VisitSpot[], stepping = false, seed = 0): VisitSpot | null {
  const limit = stepping ? SPACE.clear : SPACE.min
  let nearest: VisitSpot | null = null
  let nearestDistance: number = limit
  for (const other of others) {
    const distance = Math.hypot(other.x - self.x, other.z - self.z)
    if (distance < nearestDistance) {
      nearest = other
      nearestDistance = distance
    }
  }
  if (!nearest) return null
  if (nearestDistance < 1e-3) {
    const angle = (seed % 16) * (Math.PI / 8) + 0.4
    return { x: Math.sin(angle), z: Math.cos(angle) }
  }
  return { x: (self.x - nearest.x) / nearestDistance, z: (self.z - nearest.z) / nearestDistance }
}

// ─── the T / E / F prompt next to an agent that is away from its desk ───────

/**
 * An agent that walked away from its desk (it follows the owner, or came to them) and stands this close gets the
 * T / E / F keys whatever else is around. Without this a mission panel within its 2.3 m beat an agent standing
 * 2.5 m away, and the skill tree took the keys whenever the camera looked at one of its nodes: next to the
 * wall or the tree the owner could not open the agent beside him (2026-11-16).
 */
export const AWAY_PROMPT_RADIUS = 2.2

export function awayAgentWinsPrompt(away: boolean, distance: number | null): boolean {
  return away && distance !== null && distance <= AWAY_PROMPT_RADIUS
}
