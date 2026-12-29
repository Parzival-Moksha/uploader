import type { DefaultPace } from './locomotion-set'
import type { Gait } from './stride-speed'

// How much faster or slower than the plain walk the player moves, shared by the desktop (PlayerAvatar) and VR, so
// running in the headset is the desktop's Shift run, one number (the owner, 6 Dec: "let VR match desktop").
/** Shift (desktop), left stick click (VR): 4x the plain walk. */
export const SPRINT_MULT = 4
/** Z (desktop): a quarter of the plain pace. */
export const SLOW_WALK_MULT = 0.25
/** An ice bolt: walk, run and dash at half speed. Never zero, so nobody is stopped. */
export const ICE_CHILL_SPEED = 0.5
export const PLAYER_IDLE_SPEED = 0.1

/** Horizontal walk, run and dash. A jump is left as it is. Phone, laptop and headset share this. */
export function locomotionSpeed(speed: number, jump: boolean, chilled: boolean): number {
  if (jump || !chilled || !(speed > 0)) return speed
  return speed * ICE_CHILL_SPEED
}

/** The Speed stat and cornering change how fast the feet move, never which gait the player requested. */
export function playerGait(pace: DefaultPace, dash: boolean, slow: boolean): Gait {
  if (dash) return 'sprint'
  return slow || pace === 'walk' ? 'walk' : 'run'
}

/** Below this part of its own stride speed a jog or a sprint is slow motion. */
const COAST_RATE = 0.75

/**
 * The gait while the body coasts to a stop with no key held: the one asked for last, until it would play in slow
 * motion, then the walk. (The owner, 6 Dec: Shift let go, the run stayed and played at about a third. With every key
 * let go at once the sprint still did, for half a second.) `stride`: that gait's measured speed; unknown, it stays.
 */
export function coastGait(gait: Gait | undefined, speed: number, stride: number | null | undefined): Gait | undefined {
  return gait && gait !== 'walk' && stride && speed < stride * COAST_RATE ? 'walk' : gait
}

/** Only locomotion states are gait hints. Other room messages keep the velocity fallback. */
export function remoteGait(state: string): Gait | undefined {
  return state === 'walk' || state === 'run' || state === 'sprint' ? state : undefined
}
