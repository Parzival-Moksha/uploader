// ░▒▓ STEP WEIGHT — how a follower goes where village-follow.ts / follow-formation.ts wants it ▓▒░
// The rules move a body at full speed from one frame to the next, all of them in the same frame. This runs right
// after a rule, on the step it just made, and gives that step weight: head first, then the body, then the feet; it
// gathers speed, and brakes before its spot. When each one sets off is the rule's (its own short delay). Standing, the
// body stays planted while the owner is roughly in front of it: the head does the looking (agent-gaze.ts); when he
// walks up to it, it turns to him fully.
// It decides nothing: `state.act` stays the rule's, and a step is never longer than the rule's, except the short
// run-out when the rule says stop in mid-stride. Pure, no allocations per frame, no three.js.

import { asideLeft, FOLLOW, turnToward, type FollowState, type FollowTarget, type VisitSpot } from './village-follow'

export const WEIGHT = {
  /** Metres per second gained each second; more when it is far behind. */
  accel: 3,
  catchUpAccel: 7,
  catchUpFrom: 5,
  /** Braking before its spot, down to `slowest` (above the pace the rule takes for stuck). */
  brake: 3.6,
  slowest: 0.25,
  /** Stopped by the rule in mid-stride: it runs out within this many metres, never nearer to him than runOutClear. */
  runOut: 0.1,
  runOutClear: 1.2,
  /** The feet wait while the body still has more than this to turn (radians). */
  feetAngle: 0.9,
  /** Radians per second: turning to go, and turning on the spot. */
  turnRate: 6,
  standTurnRate: 3.2,
  /** Standing, the body turns only once he is this far off its nose, and then all the way. */
  standBand: (40 * Math.PI) / 180,
  /** He walks up to it (this much nearer than he just was, and within attendWithin): it faces him fully, for a while. */
  attendCloser: 0.8,
  attendForget: 0.25,
  attendWithin: 5,
  attendFor: 2.5,
  attendBand: 0.1,
  /** A jump longer than this is a teleport or a landing, not a step. */
  jump: 2,
} as const

export interface StepWeight {
  speed: number
  dirX: number
  dirZ: number
  /** How hard it brakes in this run-out; 0 before it starts. */
  stopBrake: number
  /** Seconds it still faces him fully, and how far away he just was (fading, metres a second). */
  attend: number
  ownerFar: number
  turning: boolean
  /** The step it was in the middle of makes room for him. */
  aside: boolean
  /** Which way it is going or about to go, for the head; null while it stands. */
  heading: number | null
}

export interface WeighedStep {
  moved: boolean
  turned: boolean
  /** The feet are busy: walking, running out, or turning on the spot. */
  stepping: boolean
}

export function createStepWeight(): StepWeight {
  return { speed: 0, dirX: 0, dirZ: 0, stopBrake: 0, attend: 0, ownerFar: 0, turning: false, aside: false, heading: null }
}

export function resetStepWeight(w: StepWeight): void {
  w.speed = 0
  w.stopBrake = 0
  w.attend = 0
  w.ownerFar = 0
  w.turning = false
  w.aside = false
  w.heading = null
}

function angleBetween(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))
}

/** Metres to where the rule will stop it. */
export function metresLeft(state: FollowState, from: VisitSpot, owner: FollowTarget | null, goal: VisitSpot | null): number {
  // Making room for him: to the end of that step, not to its spot in the group (it often stands on that one).
  if (state.act === 'aside') return asideLeft(state)
  if (goal) return Math.hypot(goal.x - from.x, goal.z - from.z)
  if (!owner) return Infinity
  const distance = Math.hypot(owner.x - from.x, owner.z - from.z)
  return distance - FOLLOW.stopDistance
}

const OUT: WeighedStep = { moved: false, turned: false, stepping: false }

/**
 * One frame. `state` holds the step the rule just made, `from` where the body stood before it. Changes state.x / z /
 * yaw in place. Returns the same object every call: read it before the next.
 */
export function stepWeight(
  w: StepWeight,
  state: FollowState,
  from: { x: number; z: number; yaw: number },
  owner: FollowTarget | null,
  goal: VisitSpot | null,
  dt: number,
): WeighedStep {
  OUT.moved = OUT.turned = OUT.stepping = false
  if (!(dt > 0)) return OUT
  const step = Math.min(dt, 0.1)
  const dx = state.x - from.x
  const dz = state.z - from.z
  const asked = Math.hypot(dx, dz)
  if (asked > WEIGHT.jump) {
    resetStepWeight(w)
    OUT.moved = OUT.turned = true
    return OUT
  }

  const away = owner ? Math.hypot(owner.x - from.x, owner.z - from.z) : NaN
  // Only while it stands: walking up to him itself is not him coming.
  w.ownerFar = w.speed > 0 || !owner ? away || 0 : Math.max(away, w.ownerFar - WEIGHT.attendForget * step)
  if (away < WEIGHT.attendWithin && w.ownerFar - away > WEIGHT.attendCloser) {
    w.attend = WEIGHT.attendFor
    w.ownerFar = away
  } else if (w.attend > 0) w.attend -= step

  // It made room for him: right after that it faces him again.
  if (state.act === 'aside') w.attend = WEIGHT.attendFor
  // He let go mid-step, or picked this body in VR. Don't slide out from under his ray.
  else if (owner?.xrAttended || (w.aside && owner?.walks === false)) w.speed = 0
  w.aside = state.act === 'aside'

  if (state.act !== 'stand' && asked > 1e-6) {
    const ux = dx / asked
    const uz = dz / asked
    const heading = Math.atan2(ux, uz)
    w.heading = heading
    w.turning = false
    w.stopBrake = 0
    state.yaw = turnToward(from.yaw, heading, WEIGHT.turnRate * step)
    OUT.turned = state.yaw !== from.yaw
    OUT.stepping = true
    const off = angleBetween(state.yaw, heading)
    const left = Math.max(0, metresLeft(state, from, owner, goal))
    // Its spot walks along with him: it brakes down to his pace, not to a stop.
    const his = Math.hypot(state.ownerVx, state.ownerVz)
    let want = Math.min(asked / step, Math.max(WEIGHT.slowest, his + Math.sqrt(2 * WEIGHT.brake * left)))
    if (off > WEIGHT.feetAngle) want = 0
    else want *= Math.max(0.35, Math.cos(off))
    const gain = left > WEIGHT.catchUpFrom ? WEIGHT.catchUpAccel : WEIGHT.accel
    w.speed = want > w.speed ? Math.min(want, w.speed + gain * step) : Math.max(want, w.speed - WEIGHT.brake * 2 * step)
    const reach = Math.min(asked, w.speed * step)
    w.dirX = ux
    w.dirZ = uz
    // The whole step: the rule's own numbers, so it lands exactly on its spot.
    if (reach < asked) {
      state.x = from.x + ux * reach
      state.z = from.z + uz * reach
    }
    // Arrived: nothing left to run out.
    if (left <= reach + 1e-6 && his < 0.05) w.speed = 0
    OUT.moved = reach > 1e-6
    return OUT
  }

  // The rule stands. It has noticed that he left and sets off in a moment (state.waited): the head is there first.
  w.heading = state.waited > 0 && owner ? Math.atan2(owner.x - from.x, owner.z - from.z) : null
  if (w.speed > 0.05) {
    if (w.stopBrake === 0) w.stopBrake = Math.max(WEIGHT.brake, (w.speed * w.speed) / (2 * WEIGHT.runOut))
    w.speed = Math.max(0, w.speed - w.stopBrake * step)
    const nx = from.x + w.dirX * w.speed * step
    const nz = from.z + w.dirZ * w.speed * step
    const now = owner ? Math.hypot(from.x - owner.x, from.z - owner.z) : Infinity
    const next = owner ? Math.hypot(nx - owner.x, nz - owner.z) : Infinity
    if (w.speed > 0.05 && (next >= WEIGHT.runOutClear || next >= now)) {
      state.x = nx
      state.z = nz
      state.yaw = from.yaw
      OUT.moved = OUT.stepping = true
      return OUT
    }
  }
  w.speed = 0
  w.stopBrake = 0
  if (owner && Math.hypot(owner.x - state.x, owner.z - state.z) > 1e-3) {
    const want = Math.atan2(owner.x - state.x, owner.z - state.z)
    const off = angleBetween(from.yaw, want)
    if (off > (w.attend > 0 ? WEIGHT.attendBand : WEIGHT.standBand)) w.turning = true
    else if (off < 0.02) w.turning = false
    // Eased out at the end, so it settles instead of clicking into place.
    state.yaw = w.turning ? turnToward(from.yaw, want, Math.min(WEIGHT.standTurnRate, 0.3 + off * 5) * step) : from.yaw
    OUT.stepping = w.turning && off > 0.25
  } else state.yaw = from.yaw
  OUT.turned = state.yaw !== from.yaw
  return OUT
}
