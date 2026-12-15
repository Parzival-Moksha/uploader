// ░▒▓ JUMP, FALL, LAND ▓▒░
// The owner, 6 Dec 18:05, with his first guest beside him: "We need jumping." The guest's own agent had added one to
// his copy (Space jumps, walk-slow moved to Z, about 0.9 m with gravity, the jump clip in the air) and the guest liked
// it; ours is built in that shape (Anorak, 19:04). Since the solid things (solids.ts) the ground under the body is the
// terrain or the top it stands on, so the body is its feet height and its upward speed: on the ground it follows the
// ground (down a dune's slope, up a step); a ledge higher than SNAP_DOWN drops it into a fall; a jump or a fall lands
// on whatever is under it then (the terrain, a crate, a roof). One jump at a time, none in the air.

/** How high the feet go, metres. */
export const JUMP_HEIGHT = 1.35
/** Gravity while in the air, m/s². About 0.735 s in the air for a level landing. */
export const JUMP_GRAVITY = 20
/** The take-off speed that reaches JUMP_HEIGHT. */
export const JUMP_SPEED = Math.sqrt(2 * JUMP_GRAVITY * JUMP_HEIGHT)
/** Walking, the ground may drop this much under the feet and they follow it; more is a ledge, and it falls. */
export const SNAP_DOWN = 0.35
/** The longest step integrated at once: a hitch (a tab coming back) doesn't fling the body. */
const MAX_DT = 0.05

/** `y`: the feet's height; `vy`: their upward speed (0 standing). */
export interface Body { y: number; vy: number }

export const isAirborne = (b: Body, ground: number): boolean => b.vy !== 0 || b.y > ground + 1e-4

/**
 * One frame over `ground` (the height under the feet now). `jump`: the key went down this frame. `landed` on the
 * frame the feet come down on something; `tookOff` on the frame a jump starts.
 */
export function bodyStep(b: Body, ground: number, dt: number, jump = false): { body: Body; landed: boolean; tookOff: boolean } {
  if (!Number.isFinite(ground)) return { body: b, landed: false, tookOff: false }
  const standing = b.vy === 0 && b.y - ground <= SNAP_DOWN
  if (standing && !jump) return { body: b.y === ground ? b : { y: ground, vy: 0 }, landed: false, tookOff: false }
  let y = standing ? ground : b.y
  let vy = standing ? JUMP_SPEED : b.vy
  if (y <= ground && vy <= 0) return { body: { y: ground, vy: 0 }, landed: true, tookOff: false }
  let left = Math.min(Math.max(dt, 0), 0.25)
  while (left > 0) {
    const h = Math.min(left, MAX_DT)
    // Integrate constant acceleration exactly, even on a phone with uneven frames.
    y += vy * h - 0.5 * JUMP_GRAVITY * h * h
    vy -= JUMP_GRAVITY * h
    left -= h
    if (y <= ground && vy <= 0) return { body: { y: ground, vy: 0 }, landed: true, tookOff: standing }
  }
  return { body: { y, vy }, landed: false, tookOff: standing }
}

/** One press: the key went down this frame, or a touch tap is waiting (a tap can be over before the frame sees it). */
export const jumpPressedNow = (held: boolean, wasHeld: boolean, tapped: boolean): boolean => (held && !wasHeld) || tapped
