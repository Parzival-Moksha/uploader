// ░▒▓ The avatar's drawn height eases on stairs; its real height stays exact ▓▒░
// The owner, 16 Dec, after the camera fix: "the avatar mesh itself still snaps vertically on every step". The body's
// real height (collision, the pose others read, the camera's own follow) is the step's top at once; what is DRAWN eases
// towards it: exponential, quick (about 0.05 s) so a step reads as a step up, not a pop. In the air it follows almost
// at once (a jump or a fall is drawn as it is), and a gap larger than a stair (a teleport, a respawn, a big drop) is
// taken immediately. Only the drawn height: nothing here touches the real position.

/** Seconds to close 63% of the gap on the ground. */
export const GROUNDED_VISUAL_TAU_S = 0.05
/** The same in the air. */
export const AIRBORNE_VISUAL_TAU_S = 0.015
/** A bigger gap than this is not a stair (steps and short drops are at most about 0.35 + 0.35): taken at once. */
export const VISUAL_SNAP_METRES = 0.7

/** The drawn height after `dt` seconds. `current` null = first frame, or the body was not being followed. */
export function followBodyVisualY(current: number | null, target: number, dt: number, airborne: boolean): number {
  if (current === null || !Number.isFinite(current) || !Number.isFinite(target)) return target
  if (Math.abs(target - current) > VISUAL_SNAP_METRES) return target
  const tau = airborne ? AIRBORNE_VISUAL_TAU_S : GROUNDED_VISUAL_TAU_S
  const step = 1 - Math.exp(-Math.max(0, Math.min(dt, 0.25)) / tau)
  return current + (target - current) * step
}
