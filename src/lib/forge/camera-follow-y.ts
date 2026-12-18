// ░▒▓ The third-person camera's height follows the body smoothly ▓▒░
// The owner, 16 Dec, walking the stairs in The Sea Above: the body steps up one stair at a time (the ground under it
// changes in steps and the body stands on it at once), and the follow camera jumped a stair's height on every step,
// so a climb felt staggered. The camera's FOCUS height now eases towards the body's height (critically damped,
// exponential); only the height. Turning the camera with the mouse (yaw, pitch) is not touched: those angles are
// read the same frame, with no lag at all. In the air (a jump, a fall) the follow is quick, so the camera does not trail
// a jump or hang above a drop. A move of more than SNAP_METRES (a teleport, a new world) is taken at once.

/** Seconds for the camera height to close 63% of the gap while the feet are on the ground (a stair, a ramp). */
export const GROUNDED_TAU_S = 0.12
/** The same in the air: quick, so jumps and falls read as they are. */
export const AIRBORNE_TAU_S = 0.04
/** A bigger gap than this is a teleport or a new place, not a step: no easing. */
export const SNAP_METRES = 4

/** The camera focus height after `dt` seconds. `current` is null before the first frame (or after the camera was not following). */
export function followCameraY(current: number | null, target: number, dt: number, airborne: boolean): number {
  if (current === null || !Number.isFinite(current) || !Number.isFinite(target)) return target
  if (Math.abs(target - current) > SNAP_METRES) return target
  const tau = airborne ? AIRBORNE_TAU_S : GROUNDED_TAU_S
  const step = 1 - Math.exp(-Math.max(0, Math.min(dt, 0.25)) / tau)
  return current + (target - current) * step
}
