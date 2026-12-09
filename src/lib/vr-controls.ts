import { SPRINT_MULT } from './forge/move-speeds'
import { floorAt, moveWithSolids, type SolidQuery } from './forge/solids'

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

/** Radians per second at a full right-stick deflection. The stick scales it; vrStick already applies the dead zone. */
export const VR_SMOOTH_YAW_RATE = 2.4
/** Radians per second at a full up or down deflection. */
export const VR_FREE_LOOK_RATE = 1.8
/** Stick pitch stays inside this, so the horizon cannot flip. About 70 degrees. */
export const VR_PITCH_LIMIT = 70 * Math.PI / 180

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

/**
 * Absolute stick pitch after one frame. 0 is level. Stick up is negative y (the walk uses the same axis),
 * and that raises the view: positive pitch looks down. Clamp it; do not add the headset's own neck pitch here.
 * Apply the result as the rig's rotation.x with Euler order YXZ, pivoted about the head the way yaw already is.
 */
export function vrFreeLookPitch(pitch: number, y: number, delta: number): number {
  const current = Number.isFinite(pitch) ? pitch : 0
  const dt = frameDt(delta)
  const stick = Number.isFinite(y) ? y : 0
  const next = dt === 0 || stick === 0 ? current : current + stick * VR_FREE_LOOK_RATE * dt
  return Math.max(-VR_PITCH_LIMIT, Math.min(VR_PITCH_LIMIT, next))
}

/**
 * One frame of the right stick. Smooth yaw is the default; snap is the comfort option.
 * When the ray is scrolling a panel, up and down do not pitch.
 * `yaw` is a delta. `pitch` is absolute.
 */
export function vrRightStickLook(input: {
  x: number
  y: number
  delta: number
  mode: VrTurnMode
  snapLatched: boolean
  pitch: number
  stickScrolls?: boolean
}): { yaw: number; pitch: number; snapLatched: boolean } {
  let yaw = 0
  let snapLatched = input.snapLatched
  if (input.mode === 'snap') {
    const turn = vrSnapTurn(input.x, snapLatched)
    yaw = turn.radians
    snapLatched = turn.latched
  } else {
    yaw = vrSmoothYaw(input.x, input.delta)
    if (!Number.isFinite(input.x) || Math.abs(input.x) < 0.3) snapLatched = false
  }
  const pitch = input.stickScrolls
    ? vrFreeLookPitch(input.pitch, 0, 0)
    : vrFreeLookPitch(input.pitch, input.y, input.delta)
  return { yaw, pitch, snapLatched }
}

/** An open panel is taking the right stick's up and down, so this frame does not pitch. */
export function vrStickScrollsPanel(panelOpen: boolean, y: number): boolean {
  return panelOpen === true && Number.isFinite(y) && Math.abs(y) > 0.5
}

/**
 * Branch note. OasisVR.tsx stays closed. Elon names who edits it. This file does not.
 *
 * Sprint stays the left stick click (VR_STICK_CLICK). It does not move to the grip or the trigger.
 * Smooth turn is the default (vrRightStickLook). Up and down look, short of flipping the horizon.
 * Snap remains a comfort option, not the default.
 * Right-hand A is the voice panel. When the headset file is opened for it, that edge calls
 * vrVoicePanelPressA on branch vr-panel/voice-seconds with the selected agent. Do not import it from main.
 * Right-hand B never opens the panel. It keeps a recording, or steps back when a take or the menu is open.
 * Left-hand Y stays the menu (vrMenuShortcut). This function returns null for it.
 * The left grip keeps recording in the live loop until A's live typing is wired and is the path.
 * Do not remove that hold-to-talk first. After that path exists, the grip stops starting a recording.
 */
export const VR_GRIP = 1

export function vrFaceAction(
  hand: string,
  button: number,
  ctx: { recording?: boolean; takeOpen?: boolean; menuOpen?: boolean } = {},
): 'voice-panel' | 'back' | 'next' | null {
  if (hand === 'left' && button === VR_FACE_PRIMARY) return 'next'
  if (hand === 'right' && button === VR_FACE_PRIMARY) return 'voice-panel'
  if (hand === 'right' && button === VR_FACE_SECONDARY && (ctx.recording || ctx.takeOpen || ctx.menuOpen)) return 'back'
  return null
}

/** The live loop still records on the left grip. Leave it until A's live typing is the path. */
export function vrGripRecordsUntilVoiceWired(): true {
  return true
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
export function vrFeetOnSpot(solids: SolidQuery | null, feetY: number, x: number, z: number, groundY: number): number {
  const ground = Number.isFinite(groundY) ? groundY : 0
  const from = Number.isFinite(feetY) ? feetY : ground
  if (!solids || !Number.isFinite(x) || !Number.isFinite(z)) return ground
  const floor = floorAt(solids, x, z, from)
  return floor !== null && floor > ground ? floor : ground
}

/**
 * Rig origin y after one walk step while the stick pitch is held.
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

/** Teleports stay near the player and on upward-facing ground, never roofs or walls. */
export function vrTeleportAllowed(distance: number, normalY: number, hitY: number, terrainY: number): boolean {
  return [distance, normalY, hitY, terrainY].every(Number.isFinite)
    && distance >= 0.25 && distance <= 12 && normalY >= 0.8 && Math.abs(hitY - terrainY) < 0.25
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
