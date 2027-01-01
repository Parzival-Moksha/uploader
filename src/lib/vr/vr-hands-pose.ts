/**
 * Pure pose solver for Oasis VR wizard-gloved hands.
 * Drives rest, point, fire (analog trigger), grab (analog grip), and paint-wand hold smoothly
 * with calibrated finger/thumb joint angles so index and thumb meet cleanly in grab and no
 * finger passes through the palm at half-press or full-press.
 */

export type FingerName = 'index' | 'middle' | 'ring' | 'pinky'

export interface FingerAngles {
  proximal: number
  intermediate: number
  distal: number
}

export interface ThumbAngles {
  metaX: number
  metaY: number
  metaZ: number
  proximal: number
  distal: number
}

export interface VrHandPoseInput {
  /** Analog trigger depression in [0, 1] (buttons[0].value). */
  trigger: number
  /** Analog grip depression in [0, 1] (buttons[1].value). */
  grip: number
  /** Pointing at a VR panel, rail, pill, agent, or interactive world target. */
  pointing: boolean
  /** A combat/cast spell (firebolt, ice-bolt, lightning-bolt, machine-gun) is equipped. */
  casting: boolean
  /** Trigger actively firing a spell or short post-shot glow decay in [0, 1]. */
  fireGlow: number
  /** Brush wand is currently active on this hand. */
  wandEquipped: boolean
  /** Currently holding a grabbed object with grip. */
  grabbing: boolean
}

export interface VrHandPoseState {
  index: FingerAngles
  middle: FingerAngles
  ring: FingerAngles
  pinky: FingerAngles
  thumb: ThumbAngles
  /** Spell cast glow intensity at index fingertip in [0, 1]. */
  spellGlow: number
  /** Dominant pose label for diagnostics/tests. */
  mode: 'rest' | 'point' | 'fire' | 'grab' | 'wand'
}

/** Distance from controller origin to the index fingertip along -Z when extended/pointing. */
export const VR_HAND_FINGERTIP_Z = 0.105

/** Local hand-root offset inside Three.js controller space so palm grip sits at origin and index tip sits on -Z. */
export const VR_HAND_GRIP_OFFSET = {
  left: [-0.008, -0.016, 0.018] as const,
  right: [0.008, -0.016, 0.018] as const,
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0)
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

const REST_FINGERS: Record<FingerName, FingerAngles> = {
  index: { proximal: 0.24, intermediate: 0.30, distal: 0.18 },
  middle: { proximal: 0.30, intermediate: 0.38, distal: 0.22 },
  ring: { proximal: 0.36, intermediate: 0.44, distal: 0.26 },
  pinky: { proximal: 0.42, intermediate: 0.50, distal: 0.30 },
}
const REST_THUMB: ThumbAngles = { metaX: 0.16, metaY: 0.08, metaZ: 0.05, proximal: 0.14, distal: 0.12 }

const POINT_FINGERS: Record<FingerName, FingerAngles> = {
  index: { proximal: 0.03, intermediate: 0.04, distal: 0.02 },
  middle: { proximal: 0.95, intermediate: 1.05, distal: 0.55 },
  ring: { proximal: 1.02, intermediate: 1.10, distal: 0.58 },
  pinky: { proximal: 1.08, intermediate: 1.12, distal: 0.60 },
}
const POINT_THUMB: ThumbAngles = { metaX: 0.36, metaY: 0.14, metaZ: 0.10, proximal: 0.28, distal: 0.24 }

// Fire pose: index curls cleanly onto trigger while still gesturing forward for spell casting.
const FIRE_FINGERS: Record<FingerName, FingerAngles> = {
  index: { proximal: 0.46, intermediate: 0.58, distal: 0.34 },
  middle: { proximal: 0.96, intermediate: 1.04, distal: 0.54 },
  ring: { proximal: 1.02, intermediate: 1.08, distal: 0.56 },
  pinky: { proximal: 1.08, intermediate: 1.12, distal: 0.58 },
}
const FIRE_THUMB: ThumbAngles = { metaX: 0.38, metaY: 0.16, metaZ: 0.11, proximal: 0.28, distal: 0.24 }

// Grab pose: index and thumb tips meet cleanly (~1.1 cm bone-to-bone = leather pads touching);
// middle, ring, pinky curl into a solid cupped hold with >6 cm palm clearance (zero palm clip!).
const GRAB_FINGERS: Record<FingerName, FingerAngles> = {
  index: { proximal: 0.92, intermediate: 0.98, distal: 0.58 },
  middle: { proximal: 0.98, intermediate: 1.04, distal: 0.56 },
  ring: { proximal: 1.02, intermediate: 1.08, distal: 0.58 },
  pinky: { proximal: 1.06, intermediate: 1.10, distal: 0.60 },
}
const GRAB_THUMB: ThumbAngles = { metaX: 0.58, metaY: 0.26, metaZ: 0.18, proximal: 0.42, distal: 0.38 }

// Wand hold: thumb and index wrap snugly around the carved brush wand collar (~1.3 cm grip cavity).
const WAND_FINGERS: Record<FingerName, FingerAngles> = {
  index: { proximal: 0.84, intermediate: 0.95, distal: 0.56 },
  middle: { proximal: 0.95, intermediate: 1.02, distal: 0.56 },
  ring: { proximal: 1.00, intermediate: 1.06, distal: 0.58 },
  pinky: { proximal: 1.05, intermediate: 1.10, distal: 0.60 },
}
const WAND_THUMB: ThumbAngles = { metaX: 0.52, metaY: 0.24, metaZ: 0.16, proximal: 0.36, distal: 0.32 }

function blendFinger(a: FingerAngles, b: FingerAngles, t: number, out: FingerAngles): void {
  out.proximal = lerp(a.proximal, b.proximal, t)
  out.intermediate = lerp(a.intermediate, b.intermediate, t)
  out.distal = lerp(a.distal, b.distal, t)
}

function blendThumb(a: ThumbAngles, b: ThumbAngles, t: number, out: ThumbAngles): void {
  out.metaX = lerp(a.metaX, b.metaX, t)
  out.metaY = lerp(a.metaY, b.metaY, t)
  out.metaZ = lerp(a.metaZ, b.metaZ, t)
  out.proximal = lerp(a.proximal, b.proximal, t)
  out.distal = lerp(a.distal, b.distal, t)
}

export function createNeutralHandPoseState(): VrHandPoseState {
  return {
    index: { ...REST_FINGERS.index },
    middle: { ...REST_FINGERS.middle },
    ring: { ...REST_FINGERS.ring },
    pinky: { ...REST_FINGERS.pinky },
    thumb: { ...REST_THUMB },
    spellGlow: 0,
    mode: 'rest',
  }
}

/**
 * Compute target finger/thumb joint angles directly into `out` (zero allocations).
 * Analog `trigger` and `grip` values smoothly interpolate from rest/point -> fire/grab,
 * including half-pressed positions without palm clipping.
 */
export function computeVrHandTargetPose(input: VrHandPoseInput, out: VrHandPoseState): VrHandPoseState {
  const trigger = clamp01(input.trigger)
  const grip = clamp01(input.grabbing ? Math.max(input.grip, 1) : input.grip)
  const fireGlow = clamp01(input.fireGlow)

  // 1. Base posture: wand hold, pointing/aiming, or natural relaxed rest
  const baseFingers = input.wandEquipped
    ? WAND_FINGERS
    : input.pointing || input.casting
      ? POINT_FINGERS
      : REST_FINGERS
  const baseThumb = input.wandEquipped
    ? WAND_THUMB
    : input.pointing || input.casting
      ? POINT_THUMB
      : REST_THUMB

  out.index.proximal = baseFingers.index.proximal
  out.index.intermediate = baseFingers.index.intermediate
  out.index.distal = baseFingers.index.distal
  out.middle.proximal = baseFingers.middle.proximal
  out.middle.intermediate = baseFingers.middle.intermediate
  out.middle.distal = baseFingers.middle.distal
  out.ring.proximal = baseFingers.ring.proximal
  out.ring.intermediate = baseFingers.ring.intermediate
  out.ring.distal = baseFingers.ring.distal
  out.pinky.proximal = baseFingers.pinky.proximal
  out.pinky.intermediate = baseFingers.pinky.intermediate
  out.pinky.distal = baseFingers.pinky.distal
  out.thumb.metaX = baseThumb.metaX
  out.thumb.metaY = baseThumb.metaY
  out.thumb.metaZ = baseThumb.metaZ
  out.thumb.proximal = baseThumb.proximal
  out.thumb.distal = baseThumb.distal

  let mode: VrHandPoseState['mode'] = input.wandEquipped ? 'wand' : input.pointing ? 'point' : 'rest'

  // 2. Smooth analog grip blend (0..1 -> rest/base to full grab where index & thumb meet!)
  if (grip > 0.001 && !input.wandEquipped) {
    blendFinger(out.index, GRAB_FINGERS.index, grip, out.index)
    blendFinger(out.middle, GRAB_FINGERS.middle, grip, out.middle)
    blendFinger(out.ring, GRAB_FINGERS.ring, grip, out.ring)
    blendFinger(out.pinky, GRAB_FINGERS.pinky, grip, out.pinky)
    blendThumb(out.thumb, GRAB_THUMB, grip, out.thumb)
    if (grip >= 0.25 || input.grabbing) mode = 'grab'
  }

  // 3. Smooth analog trigger blend (0..1 -> curls index smoothly onto trigger; keeps grab if grip dominates)
  if (trigger > 0.001) {
    if (input.wandEquipped) {
      // Gently tighten index & thumb around the paint wand while drawing a stroke
      const t = trigger * 0.35
      blendFinger(out.index, GRAB_FINGERS.index, t, out.index)
      blendThumb(out.thumb, GRAB_THUMB, t, out.thumb)
    } else if (grip < 0.5) {
      const w = trigger * (1 - grip)
      blendFinger(out.index, FIRE_FINGERS.index, w, out.index)
      blendFinger(out.middle, FIRE_FINGERS.middle, w * 0.75, out.middle)
      blendFinger(out.ring, FIRE_FINGERS.ring, w * 0.75, out.ring)
      blendFinger(out.pinky, FIRE_FINGERS.pinky, w * 0.75, out.pinky)
      blendThumb(out.thumb, FIRE_THUMB, w * 0.65, out.thumb)
      if (trigger >= 0.2) mode = 'fire'
    }
  }

  // 4. Spell glow at index fingertip when casting/firing a combat spell
  const baseCastGlow = input.casting && !input.wandEquipped ? 0.32 : 0
  const activeFire = input.casting ? Math.max(trigger, fireGlow) : 0
  out.spellGlow = clamp01(Math.max(baseCastGlow, activeFire))
  if (input.casting && activeFire >= 0.2 && !input.wandEquipped && grip < 0.5) mode = 'fire'
  out.mode = mode
  return out
}

/** Smooth frame-rate-independent exponential damping from `current` toward `target` (zero allocations). */
export function stepVrHandPose(current: VrHandPoseState, target: VrHandPoseState, delta: number): VrHandPoseState {
  const dt = Number.isFinite(delta) ? Math.max(0, Math.min(0.1, delta)) : 1 / 72
  const alpha = 1 - Math.exp(-22 * dt)
  blendFinger(current.index, target.index, alpha, current.index)
  blendFinger(current.middle, target.middle, alpha, current.middle)
  blendFinger(current.ring, target.ring, alpha, current.ring)
  blendFinger(current.pinky, target.pinky, alpha, current.pinky)
  blendThumb(current.thumb, target.thumb, alpha, current.thumb)
  current.spellGlow = lerp(current.spellGlow, target.spellGlow, alpha)
  current.mode = target.mode
  return current
}

/** Map the active Oasis spell id to a warm fingertip cast-glow RGB hex color. */
export function vrSpellGlowColor(spellId: string | null | undefined): string {
  switch (spellId) {
    case 'firebolt': return '#ff9b26'
    case 'ice-bolt': return '#5eead4'
    case 'lightning-bolt': return '#818cf8'
    case 'machine-gun': return '#fbbf24'
    default: return '#f59e0b'
  }
}

/**
 * Compute the local start Z coordinate for a unit-length ray line [startZ -> -1] scaled by `rayScaleZ`,
 * so the visible beam starts right at the fingertip (`fingerTipZ` along -Z) while leaving
 * `ray.scale.z` and the logical raycast origin/direction 100% unchanged!
 */
export function vrRayLocalStartZ(rayScaleZ: number, fingerTipZ = VR_HAND_FINGERTIP_Z): number {
  if (!Number.isFinite(rayScaleZ) || rayScaleZ <= 1e-4) return 0
  if (rayScaleZ <= fingerTipZ) return -0.96
  return -(fingerTipZ / rayScaleZ)
}
