// The next-slide flight (Architect, 30 Dec 2026). The idea is the Daily Pill's doorway: you leave through an opening
// and arrive in the next place. Rebuilt here as a path and a veil. It is not the film.
// A second press retargets. The press that started the flight cannot land you afterwards: its generation no longer matches.

import type { SlideDoorway, SlidePose } from './slide-place'

export type MotionKind = 'cut' | 'fade' | 'fly' | 'swoop' | 'rise'

/** Metres the incoming room starts above its mount on Rise, and sheds by the landing. Halfway is half of this. */
export const SLIDE_RISE_LIFT = 1.6

/** A cut when the slider is 0. A fade when the system asked for less motion, and in VR. Otherwise the flight. */
export function motionKind(seconds: number, reduced: boolean, vr: boolean): MotionKind {
  if (!(seconds > 0)) return 'cut'
  if (reduced || vr) return 'fade'
  return 'fly'
}

export type SlideEffectChoice = 'fly' | 'fade' | 'cut'

/**
 * What this press does. Cut is instant even when the slider is not 0. A length of 0 is still a cut.
 * Less motion and VR never fly: they fade, unless the choice (or the length) is a cut.
 * A place marked still never flies: the visitor stays and the view fades.
 */
export function departureMotion(step: 'fly' | 'still', seconds: number, reduced: boolean, vr: boolean, effect: SlideEffectChoice = 'fly'): MotionKind {
  if (!(seconds > 0) || effect === 'cut') return 'cut'
  if (reduced || vr || effect === 'fade' || step === 'still') return 'fade'
  return 'fly'
}

export interface Flight {
  gen: number
  fromIndex: number
  toIndex: number
  seconds: number
  kind: Exclude<MotionKind, 'cut'>
  started: number
}

export interface DeckStep {
  index: number
  flight: Flight | null
  /** Last generation issued. It survives the landing, so the next flight is not generation 1 again. */
  gen?: number
}

export const DECK_AT_REST: DeckStep = { index: 0, flight: null, gen: 0 }

function issued(state: DeckStep): number {
  return state.flight?.gen ?? state.gen ?? 0
}

/** A cut, or a chip jump: no flight, and the generation already issued stays so the next flight is a new one. */
export function deckAt(index: number, state: DeckStep): DeckStep {
  return { index, flight: null, gen: issued(state) }
}

function clampIndex(index: number, count: number): number {
  if (count <= 0) return 0
  return Math.min(count - 1, Math.max(0, index))
}

/**
 * Next or back. A flight already running retargets one slide further from where it was going, and the old flight's
 * finish does nothing. At the first or last slide the extra press changes nothing and leaves no lock behind.
 * A length of 0 lands at once.
 */
export function stepDeck(state: DeckStep, count: number, direction: 1 | -1, seconds: number, kind: MotionKind, now: number): DeckStep {
  if (count <= 0) return state
  const from = clampIndex(state.flight ? state.flight.toIndex : state.index, count)
  const to = clampIndex(from + direction, count)
  if (to === from) return state
  if (kind === 'cut' || !(seconds > 0)) return deckAt(to, state)
  const gen = issued(state)
  return {
    index: state.flight ? state.index : from,
    gen,
    flight: {
      gen: gen + 1,
      fromIndex: state.flight ? state.index : from,
      toIndex: to,
      seconds,
      kind,
      started: now,
    },
  }
}

/** Land the flight, but only the one still running. A finish from an earlier press is ignored. */
export function finishFlight(state: DeckStep, gen: number): DeckStep {
  if (!state.flight || state.flight.gen !== gen) return state
  return { index: state.flight.toIndex, flight: null, gen: state.flight.gen }
}

/** Walk or Exit drops the running flight and stays on the slide it left. The visitor keeps the place they had reached. */
export function cancelFlight(state: DeckStep, gen: number): DeckStep {
  if (!state.flight || state.flight.gen !== gen) return state
  return { index: state.index, flight: null, gen: state.flight.gen }
}

/** Which places stay built: this one, and the one the flight is going to (or the next, while resting). Two at most. */
export function residentIndices(state: DeckStep, count: number): number[] {
  if (count <= 0) return []
  const have = new Set<number>()
  have.add(clampIndex(state.index, count))
  if (state.flight) have.add(clampIndex(state.flight.toIndex, count))
  else if (state.index + 1 < count) have.add(state.index + 1)
  return [...have]
}

export interface FlightSample {
  position: [number, number, number]
  yaw: number
  /** 0 clear, 1 the view is covered. A flight stays clear: the picture opening is the show. */
  veil: number
  /** 0 the picture is solid, 1 it has opened and the next place shows through it. */
  tunnel: number
}

function smooth(value: number): number {
  const t = Math.min(1, Math.max(0, value))
  return t * t * (3 - 2 * t)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpYaw(a: number, b: number, t: number): number {
  const turn = Math.atan2(Math.sin(b - a), Math.cos(b - a))
  return a + turn * t
}

function mixPose(a: SlidePose, b: SlidePose, t: number): SlidePose {
  return {
    position: [lerp(a.position[0], b.position[0], t), lerp(a.position[1], b.position[1], t), lerp(a.position[2], b.position[2], t)],
    yaw: lerpYaw(a.yaw, b.yaw, t),
  }
}

/** Right of a ground direction, from forward × up. Facing +z, right is -x. */
function flatRight(from: SlidePose, arrive: SlidePose): [number, number, number] {
  let x = arrive.position[0] - from.position[0]
  let z = arrive.position[2] - from.position[2]
  const length = Math.hypot(x, z)
  if (length < 0.05) {
    x = Math.sin(from.yaw)
    z = Math.cos(from.yaw)
  } else {
    x /= length
    z /= length
  }
  return [-z, 0, x]
}

function sampleSwoop(from: SlidePose, arrive: SlidePose, time: number): FlightSample {
  const along = smooth(time)
  const bow = Math.sin(time * Math.PI)
  const right = flatRight(from, arrive)
  const base = mixPose(from, arrive, along)
  const open = time < 0.28 ? 0 : smooth((time - 0.28) / 0.72)
  return {
    position: [base.position[0] + right[0] * bow * 2.4, base.position[1] + bow * 0.45, base.position[2] + right[2] * bow * 2.4],
    yaw: base.yaw,
    veil: 0,
    tunnel: open,
  }
}

function sampleRise(from: SlidePose, arrive: SlidePose, time: number): FlightSample {
  const along = smooth(time)
  const base = mixPose(from, arrive, along)
  return {
    position: [base.position[0], base.position[1] + Math.sin(time * Math.PI) * 0.8, base.position[2]],
    yaw: base.yaw,
    veil: 0,
    tunnel: along,
  }
}

/** Rotate an xz offset by a yaw. Positive yaw sends +z toward +x, the same turn as Object3D.rotation.y. */
function yawRotate(x: number, z: number, theta: number): [number, number] {
  const c = Math.cos(theta)
  const s = Math.sin(theta)
  return [x * c + z * s, -x * s + z * c]
}

/**
 * The way the visitor is travelling when a step of the path does not move.
 * An aisle uses the straight line between the stands.
 * A ring uses the tangent of yawRotate (positive turn sends +z toward +x): d(pos)/dθ = (z, −x).
 * A stand that does not move keeps the arrival facing.
 */
function lineupTravelYaw(from: SlidePose, arrive: SlidePose, base: SlidePose, center: readonly [number, number] | null, turn: number): number {
  if (!center) {
    const dx = arrive.position[0] - from.position[0]
    const dz = arrive.position[2] - from.position[2]
    if (dx * dx + dz * dz < 1e-8) return arrive.yaw
    return Math.atan2(dx, dz)
  }
  const x = base.position[0] - center[0]
  const z = base.position[2] - center[1]
  if (x * x + z * z < 1e-8 || Math.abs(turn) < 1e-4) return arrive.yaw
  const sign = turn > 0 ? 1 : -1
  return Math.atan2(sign * z, -sign * x)
}

/** Where the body is along a fixed line-up. A swoop's bow is in the position, so the heading can follow it. */
function lineupMotion(from: SlidePose, arrive: SlidePose, time: number, kind: MotionKind, center: readonly [number, number] | null): {
  position: [number, number, number]
  base: SlidePose
  turn: number
} {
  const along = smooth(time)
  let base: SlidePose
  let turn = 0
  if (center) {
    const ax = from.position[0] - center[0]
    const az = from.position[2] - center[1]
    const bx = arrive.position[0] - center[0]
    const bz = arrive.position[2] - center[1]
    const dot = ax * bx + az * bz
    const cross = az * bx - ax * bz
    turn = Math.atan2(cross, dot)
    const [rx, rz] = yawRotate(ax, az, turn * along)
    const span = Math.hypot(rx, rz) || 1
    const radius = lerp(Math.hypot(ax, az), Math.hypot(bx, bz), along)
    base = {
      position: [center[0] + (rx / span) * radius, lerp(from.position[1], arrive.position[1], along), center[1] + (rz / span) * radius],
      yaw: lerpYaw(from.yaw, arrive.yaw, along),
    }
  } else {
    base = mixPose(from, arrive, along)
    // In the staggered alley enter the aisle before crossing it. A straight
    // diagonal would back away from the first picture until the eye turns.
    // Prev follows the same curve in reverse. Corridor has no lateral delta.
    if (from.position[2] !== arrive.position[2]) {
      const across = arrive.position[2] < from.position[2] ? along ** 2 : 1 - (1 - along) ** 2
      base.position[0] = lerp(from.position[0], arrive.position[0], across)
    }
  }
  const position: [number, number, number] = [base.position[0], base.position[1], base.position[2]]
  if (kind === 'rise') position[1] += Math.sin(time * Math.PI) * 0.8
  else if (kind === 'swoop' && center) {
    const bow = Math.sin(time * Math.PI) * 1.2
    const dx = center[0] - position[0]
    const dz = center[1] - position[2]
    const span = Math.hypot(dx, dz) || 1
    position[0] += (dx / span) * bow
    position[1] += Math.sin(time * Math.PI) * 0.35
    position[2] += (dz / span) * bow
  }
  return { position, base, turn }
}

/**
 * Stand to stand, with the boards left where they are.
 * Ring, arc, and carousel pass the circle's centre: the walk takes the short arc inside the boards,
 * and a swoop bows toward that centre. An aisle (no centre) progresses along Z.
 * A fade and a cut match the doorway flight. The picture is not opened: nothing flies through it.
 */
export function sampleLineup(from: SlidePose, arrive: SlidePose, t: number, kind: MotionKind, center: readonly [number, number] | null): FlightSample {
  const time = Math.min(1, Math.max(0, t))
  if (kind === 'cut' || time >= 1) return { position: [...arrive.position], yaw: arrive.yaw, veil: 0, tunnel: 0 }
  if (kind === 'fade') {
    const veil = Math.sin(time * Math.PI)
    const there = time >= 0.5
    return { position: there ? [...arrive.position] : [...from.position], yaw: there ? arrive.yaw : from.yaw, veil, tunnel: 0 }
  }
  const here = lineupMotion(from, arrive, time, kind, center)
  // Heading is a step along the position the body actually takes, bow included.
  // The unbowed tangent leaves a Swoop facing across its own movement. A step that
  // does not move falls back to that tangent. The last quarter turns onto the board.
  const ahead = lineupMotion(from, arrive, Math.min(1, time + 1e-4), kind, center)
  const dx = ahead.position[0] - here.position[0]
  const dz = ahead.position[2] - here.position[2]
  const travel = dx * dx + dz * dz > 1e-16
    ? Math.atan2(dx, dz)
    : lineupTravelYaw(from, arrive, here.base, center, here.turn)
  const glance = lerpYaw(travel, arrive.yaw, time <= 0.75 ? 0 : smooth((time - 0.75) / 0.25))
  return { position: here.position, yaw: glance, veil: 0, tunnel: 0 }
}

function poseAt(door: SlideDoorway, metres: number, yaw: number): SlidePose {
  const x = Math.sin(door.yaw)
  const z = Math.cos(door.yaw)
  return { position: [door.position[0] + x * metres, door.position[1], door.position[2] + z * metres], yaw }
}

/**
 * Where the visitor is along the step. `from` is where they are now, `arrive` is the next place's stand in world
 * metres (already mounted past the picture). A fade keeps them still and covers the view. A cut is the arrival.
 * A flight walks up to the picture, the picture opens (the next place is already bright behind it), then continues through.
 * The view stays clear the whole flight. There is no tunnel.
 */
export function sampleFlight(from: SlidePose, door: SlideDoorway, arrive: SlidePose, t: number, kind: MotionKind): FlightSample {
  const time = Math.min(1, Math.max(0, t))
  if (kind === 'cut' || time >= 1) return { position: arrive.position, yaw: arrive.yaw, veil: 0, tunnel: 0 }
  if (kind === 'fade') {
    const veil = Math.sin(time * Math.PI)
    const there = time >= 0.5
    return { position: there ? arrive.position : from.position, yaw: there ? arrive.yaw : from.yaw, veil, tunnel: 0 }
  }
  if (kind === 'swoop') return sampleSwoop(from, arrive, time)
  if (kind === 'rise') return sampleRise(from, arrive, time)
  // Just in front of the picture, on the visitor's side. Negative metres is back along the flight.
  const near = poseAt(door, -0.7, door.yaw)
  near.position[1] = from.position[1]
  const approachEnd = 0.5
  const holdEnd = 0.72
  if (time < approachEnd) {
    const along = smooth(time / approachEnd)
    const open = time < 0.28 ? 0 : smooth((time - 0.28) / (approachEnd - 0.28))
    return { ...mixPose(from, near, along), veil: 0, tunnel: open }
  }
  if (time < holdEnd) return { position: near.position, yaw: near.yaw, veil: 0, tunnel: 1 }
  const along = smooth((time - holdEnd) / (1 - holdEnd))
  return { ...mixPose(near, arrive, along), veil: 0, tunnel: 1 }
}

