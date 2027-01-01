import { SPRINT_MULT } from './forge/move-speeds'
import { walkSurfaceAt, moveWithSolids, type SolidQuery } from './forge/solids'

/** WebXR standard gamepad layout: trigger, squeeze, touchpad, stick, A/X, B/Y. */
export function vrStick(axes: readonly number[]): [number, number] {
  const x = axes.length >= 4 ? axes[2] : axes[0] ?? 0
  const y = axes.length >= 4 ? axes[3] : axes[1] ?? 0
  const length = Math.hypot(x, y)
  if (!Number.isFinite(length) || length < 0.18) return [0, 0]
  const strength = Math.min(1, (length - 0.18) / 0.82)
  return [x / length * strength, y / length * strength]
}

/** A turn requires the stick to return to centre before another turn. */
export function vrSnapTurn(x: number, latched: boolean): { radians: number; latched: boolean } {
  if (Math.abs(x) < 0.3) return { radians: 0, latched: false }
  if (latched || Math.abs(x) < 0.65) return { radians: 0, latched }
  return { radians: -Math.sign(x) * Math.PI / 6, latched: true }
}

/**
 * xr-standard indexes. Stick click is the sprint button Quest games already use (left controller).
 * 4 is A on the right and X on the left. 5 is B on the right and Y on the left.
 */
export const VR_STICK_CLICK = 3
export const VR_FACE_PRIMARY = 4
export const VR_FACE_SECONDARY = 5

/** Independent dead zones. Scrolling cannot amplify sideways drift or vice versa. */
function stickAxis(axes: readonly number[], axis: 0 | 1): number {
  const x = axes[(axes.length >= 4 ? 2 : 0) + axis] ?? 0
  if (!Number.isFinite(x) || Math.abs(x) <= 0.18) return 0
  return Math.sign(x) * Math.min(1, (Math.abs(x) - 0.18) / 0.82)
}

export function vrTurnAxis(axes: readonly number[]): number {
  return stickAxis(axes, 0)
}

export function vrScrollAxis(axes: readonly number[]): number {
  return stickAxis(axes, 1)
}

/** Radians per second at full horizontal deflection. */
export const VR_SMOOTH_YAW_RATE = 2.4

export type VrTurnMode = 'smooth' | 'snap'

function frameDt(delta: number): number {
  return Number.isFinite(delta) ? Math.max(0, Math.min(delta, 0.05)) : 0
}

/** Smooth yaw for one frame. Same sign as vrSnapTurn: stick right (positive x) yaws negative. */
export function vrSmoothYaw(x: number, delta: number): number {
  const dt = frameDt(delta)
  if (!Number.isFinite(x) || x === 0 || dt === 0) return 0
  return -x * VR_SMOOTH_YAW_RATE * dt
}

/** Paged lists need a firm push. The thread below has continuous, variable-speed scrolling. */
export function vrStickScrollsPanel(panelOpen: boolean, y: number): boolean {
  return panelOpen === true && Number.isFinite(y) && Math.abs(y) > 0.5
}

/** Fractional lines above the latest reply. Stick up (negative Y) reads older messages. */
export function vrThreadScroll(offset: number, limit: number, y: number, delta: number): number {
  return Math.max(0, Math.min(limit, offset - y * frameDt(delta) * 14))
}

/** Neither squeeze button is a voice or panel shortcut. */
export const VR_GRIP = 1

export function vrFaceAction(
  hand: string,
  button: number,
  ctx: { recording?: boolean; takeOpen?: boolean; menuOpen?: boolean } = {},
): 'jump' | 'back' | 'next' | null {
  if (hand === 'left' && button === VR_FACE_PRIMARY && !ctx.recording) return 'next'
  if (hand === 'right' && button === VR_FACE_PRIMARY) return 'jump'
  if (hand === 'right' && button === VR_FACE_SECONDARY && (ctx.takeOpen || ctx.menuOpen)) return 'back'
  return null
}

/** The VR walk, metres a second (the desktop's default plain walk). */
export const VR_WALK_SPEED = 1.4

/** Running in VR: the desktop's Shift speed, the base walk times the same multiplier (lib/forge/move-speeds.ts). */
export function vrRunSpeed(baseSpeed: number): number {
  return (Number.isFinite(baseSpeed) && baseSpeed > 0 ? baseSpeed : VR_WALK_SPEED) * SPRINT_MULT
}

export interface VrRunState {
  /** Running now (or armed by a click while standing, for the next push of the stick). */
  running: boolean
  /** The stick has been pushed since the run began: letting it back to centre then ends the run. */
  moved: boolean
}

/**
 * One frame of the left stick's run (the owner, 6 Dec: running in VR as on the desktop). `click`: the stick was pressed
 * down this frame (a rising edge); `stickActive`: the stick is out of its dead zone. A click starts a run (or arms one
 * while standing); a second click stops it; the stick coming back to centre after moving ends it.
 */
export function vrRunStep(state: VrRunState, click: boolean, stickActive: boolean): VrRunState {
  if (click) return state.running ? { running: false, moved: false } : { running: true, moved: stickActive }
  if (!state.running) return state
  if (stickActive) return state.moved ? state : { running: true, moved: true }
  return state.moved ? { running: false, moved: false } : state
}

export function vrWalkStep(x: number, y: number, yaw: number, delta: number, metresPerSecond = VR_WALK_SPEED): [number, number] {
  const dt = Number.isFinite(delta) ? Math.max(0, Math.min(delta, 0.05)) : 0
  const speed = (Number.isFinite(metresPerSecond) && metresPerSecond > 0 ? metresPerSecond : VR_WALK_SPEED) * dt
  return [(x * Math.cos(yaw) + y * Math.sin(yaw)) * speed,
    (-x * Math.sin(yaw) + y * Math.cos(yaw)) * speed]
}

/** Seconds to ramp horizontal VR locomotion from standstill to full speed, and back to standstill. */
export const VR_WALK_ACCEL_TIME = 0.5
export const VR_WALK_DECEL_TIME = 0.5

export interface VrWalkVelocity {
  vx: number
  vz: number
  /**
   * Peak speed (m/s) carried while slowing from a faster gait (e.g. releasing the stick after a sprint),
   * so coming to a standstill still takes VR_WALK_DECEL_TIME instead of stretching across the lower walk limit.
   */
  rampRefSpeed?: number
}

export const VR_WALK_STILL: Readonly<VrWalkVelocity> = { vx: 0, vz: 0, rampRefSpeed: 0 }

export interface VrWalkRampResult {
  dx: number
  dz: number
  velocity: VrWalkVelocity
}

/**
 * One frame of horizontal VR locomotion with proportional stick speed and 0.5 s ramp-up / ramp-down.
 * `x` and `y` come from `vrStick()` (already scaled radially from the 0.18 deadzone to 1.0), so half stick
 * targets 50% of `metresPerSecond` and full stick targets 100%. World-space velocity steps toward the target
 * at `refSpeed / time` with trapezoidal integration so ramp duration and distance hold across XR frame rates.
 */
export function vrWalkRampStep(
  state: VrWalkVelocity,
  x: number,
  y: number,
  yaw: number,
  delta: number,
  metresPerSecond = VR_WALK_SPEED,
  accelTime = VR_WALK_ACCEL_TIME,
  decelTime = VR_WALK_DECEL_TIME,
): VrWalkRampResult {
  const prevVx = Number.isFinite(state.vx) ? state.vx : 0
  const prevVz = Number.isFinite(state.vz) ? state.vz : 0
  const prevRef = Number.isFinite(state.rampRefSpeed) && (state.rampRefSpeed ?? 0) > 0 ? state.rampRefSpeed! : 0
  const dt = frameDt(delta)
  if (dt === 0) {
    return { dx: 0, dz: 0, velocity: { vx: prevVx, vz: prevVz, rampRefSpeed: prevRef } }
  }
  const maxSpeed = Number.isFinite(metresPerSecond) && metresPerSecond > 0 ? metresPerSecond : VR_WALK_SPEED
  const validInput = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(yaw)
  const rawLen = validInput ? Math.hypot(x, y) : 0
  const stickScale = rawLen > 1 ? 1 / rawLen : 1
  const sx = validInput ? x * stickScale : 0
  const sy = validInput ? y * stickScale : 0
  const targetVx = validInput ? (sx * Math.cos(yaw) + sy * Math.sin(yaw)) * maxSpeed : 0
  const targetVz = validInput ? (-sx * Math.sin(yaw) + sy * Math.cos(yaw)) * maxSpeed : 0

  const currentSpeed = Math.hypot(prevVx, prevVz)
  const targetSpeed = Math.hypot(targetVx, targetVz)
  const slowing = targetSpeed + 1e-9 < currentSpeed
  const time = slowing
    ? (Number.isFinite(decelTime) && decelTime > 0 ? decelTime : VR_WALK_DECEL_TIME)
    : (Number.isFinite(accelTime) && accelTime > 0 ? accelTime : VR_WALK_ACCEL_TIME)
  const carryRef = slowing ? Math.max(prevRef, currentSpeed) : 0
  const refSpeed = Math.max(maxSpeed, carryRef)
  const maxDelta = (refSpeed / time) * dt

  const diffX = targetVx - prevVx
  const diffZ = targetVz - prevVz
  const diffLen = Math.hypot(diffX, diffZ)

  let nextVx: number
  let nextVz: number
  let nextRef: number
  if (diffLen <= maxDelta || diffLen === 0) {
    nextVx = targetVx
    nextVz = targetVz
    nextRef = 0
  } else {
    const ratio = maxDelta / diffLen
    nextVx = prevVx + diffX * ratio
    nextVz = prevVz + diffZ * ratio
    nextRef = carryRef > maxSpeed ? carryRef : 0
  }

  if (Math.hypot(nextVx, nextVz) <= 1e-6 && targetSpeed === 0) {
    nextVx = 0
    nextVz = 0
    nextRef = 0
  }

  return {
    dx: 0.5 * (prevVx + nextVx) * dt,
    dz: 0.5 * (prevVz + nextVz) * dt,
    velocity: { vx: nextVx, vz: nextVz, rampRefSpeed: nextRef },
  }
}

/**
 * One stick step or one teleport, through the same solids as the desktop walk.
 * `solids` null means solids are off and the move is free. A body or an object stops the mover on x and z.
 * `sweepY` is how high that sweep climbed. It is the reference for vrFeetOnSpot, not a rise to add to the rig.
 */
export function vrStepAgainstSolids(
  solids: SolidQuery | null,
  fromX: number, fromZ: number, toX: number, toZ: number, feetY: number,
): { x: number; z: number; sweepY: number } {
  const sweepY = Number.isFinite(feetY) ? feetY : 0
  if (!solids || ![fromX, fromZ, toX, toZ, feetY].every(Number.isFinite)) {
    return {
      x: Number.isFinite(toX) ? toX : (Number.isFinite(fromX) ? fromX : 0),
      z: Number.isFinite(toZ) ? toZ : (Number.isFinite(fromZ) ? fromZ : 0),
      sweepY,
    }
  }
  const moved = moveWithSolids(solids, fromX, fromZ, toX, toZ, feetY)
  return { x: moved.x, z: moved.z, sweepY: moved.feetY }
}

/** Feet under the new spot, looked up from the sweep height: a floor above the ground, otherwise the ground. A ledge steps down. */
export function vrFeetOnSpot(solids: SolidQuery | null, feetY: number, x: number, z: number, groundY: number, landing = false): number {
  const ground = Number.isFinite(groundY) ? groundY : 0
  const from = Number.isFinite(feetY) ? feetY : ground
  if (!solids || !Number.isFinite(x) || !Number.isFinite(z)) return ground
  return walkSurfaceAt(solids, x, z, from, ground, landing)
}

/**
 * Rig origin y after one walk step with an existing height offset.
 * Pitch pivots the rig about the head, so the origin is not on the ground: the head sits
 * h*cos(pitch) above it. Add the ground's change under the head. Do not put the origin back on the ground.
 */
export function vrWalkRigY(rigY: number, groundBefore: number, groundAfter: number): number {
  if (![rigY, groundBefore, groundAfter].every(Number.isFinite)) return Number.isFinite(rigY) ? rigY : 0
  return rigY + (groundAfter - groundBefore)
}

/**
 * Rig origin y that puts the head at ground + headsetHeight.
 * headsetHeight is the headset above the floor (the local-floor pose y). headAboveRig is the current
 * world gap, which is h*cos(pitch) once the rig is pitched about the head. Level, the two match and the origin sits on the ground.
 */
export function vrTeleportRigY(ground: number, headsetHeight: number, headAboveRig: number): number {
  if (![ground, headsetHeight, headAboveRig].every(Number.isFinite)) return Number.isFinite(ground) ? ground : 0
  return ground + headsetHeight - headAboveRig
}

/** The visible left-hand beam, ray query and final landing all use the same reach. */
export const VR_TELEPORT_MAX_M = 8

/** Teleports stay near the player and on upward-facing ground, never roofs or walls. */
export function vrTeleportAllowed(distance: number, normalY: number, hitY: number, terrainY: number): boolean {
  return [distance, normalY, hitY, terrainY].every(Number.isFinite)
    && distance >= 0.25 && distance <= VR_TELEPORT_MAX_M && normalY >= 0.8 && Math.abs(hitY - terrainY) < 0.25
}

/** Word wrapping for a real WebGL panel (DOM/Html overlays do not appear in immersive VR). */
export function vrTextLines(text: string, columns = 72): string[] {
  const result: string[] = []
  for (const paragraph of text.replace(/<spoken>[\s\S]*?<\/spoken>/g, '').split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && line.length + word.length + 1 > columns) { result.push(line); line = '' }
      // Long URLs and unbroken output must not run off the panel.
      let remaining = word
      while (remaining.length > columns) {
        if (line) { result.push(line); line = '' }
        result.push(remaining.slice(0, columns)); remaining = remaining.slice(columns)
      }
      if (remaining) line += (line ? ' ' : '') + remaining
    }
    result.push(line)
  }
  return result
}
