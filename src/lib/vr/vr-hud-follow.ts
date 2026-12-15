// The head-locked HUD plates (frame-rate line, REC pill) as a lazy follow instead of a rigid camera child.
//
// The owner, 14 Dec, in his Oculus Mirror video: the floating box glitched and looked a different shape as he turned his
// head. A plate glued to the camera is the one thing the headset compositor cannot reproject with the world: on a quick
// turn the world is warped to the newest head pose and the glued plate swims against it, and at the edge of a wide view
// a flat plate is stretched, and a tilted head tilts it. So the plate holds still in the room while the head moves inside a
// dead zone, and when the gaze leaves it, eases after it by yaw and pitch only (never roll). Position still follows the head
// exactly, so walking never drags it behind.

export interface HudFollow { yaw: number; pitch: number; following: boolean }

/** The gaze may leave the plate by this much before it starts to follow, and it stops again within the settle angle. */
export const HUD_DEADZONE_RAD = 16 * Math.PI / 180
export const HUD_SETTLE_RAD = 2 * Math.PI / 180
/** Ease rate per second (about a fifth of a second to close most of the gap). */
export const HUD_FOLLOW_RATE = 5
/** The plate never rides into the floor or the ceiling. */
export const HUD_PITCH_LIMIT_RAD = 55 * Math.PI / 180

const TAU = Math.PI * 2
export function wrapAngle(a: number): number {
  const r = ((a + Math.PI) % TAU + TAU) % TAU - Math.PI
  return r
}

export function hudStart(gazeYaw: number, gazePitch: number): HudFollow {
  return { yaw: gazeYaw, pitch: clampPitch(gazePitch), following: false }
}

function clampPitch(p: number): number {
  return Math.max(-HUD_PITCH_LIMIT_RAD, Math.min(HUD_PITCH_LIMIT_RAD, p))
}

/** One frame: where the plate's frame points after `dt` seconds with the head looking along (gazeYaw, gazePitch). */
export function stepHudFollow(state: HudFollow, gazeYaw: number, gazePitch: number, dt: number): HudFollow {
  const dy = wrapAngle(gazeYaw - state.yaw)
  const dp = clampPitch(gazePitch) - state.pitch
  const gap = Math.hypot(dy * Math.cos(state.pitch), dp)
  let following = state.following
  if (!following && gap > HUD_DEADZONE_RAD) following = true
  else if (following && gap < HUD_SETTLE_RAD) following = false
  if (!following || !(dt > 0)) return { yaw: state.yaw, pitch: state.pitch, following }
  const k = 1 - Math.exp(-HUD_FOLLOW_RATE * Math.min(dt, 0.1))
  return { yaw: wrapAngle(state.yaw + dy * k), pitch: state.pitch + dp * k, following }
}
