import type { DefaultPace } from './locomotion-set'
import type { Gait } from './stride-speed'

// How much faster or slower than the plain walk the player moves, shared by the desktop (PlayerAvatar) and VR, so
// running in the headset is the desktop's Shift run, one number (the owner, 6 Dec: "let VR match desktop").
/** Shift (desktop), left stick click (VR): 4x the plain walk. */
export const SPRINT_MULT = 4
/** Z (desktop): a quarter of the plain pace. */
export const SLOW_WALK_MULT = 0.25
export const PLAYER_IDLE_SPEED = 0.1

/** The Speed stat and cornering change how fast the feet move, never which gait the player requested. */
export function playerGait(pace: DefaultPace, dash: boolean, slow: boolean): Gait {
  if (dash) return 'sprint'
  return slow || pace === 'walk' ? 'walk' : 'run'
}

/** Only locomotion states are gait hints. Other room messages keep the velocity fallback. */
export function remoteGait(state: string): Gait | undefined {
  return state === 'walk' || state === 'run' || state === 'sprint' ? state : undefined
}
