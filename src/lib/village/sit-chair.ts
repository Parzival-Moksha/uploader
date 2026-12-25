// Which clip a resting body plays, when its chair or its typing laptop shows, and the sit-down/stand-up steps.
// The chair's own shape and place come from the body's mesh: seat-measure.ts, seat-fit.ts, chair-mesh.ts.

/**
 * The clip the body asks for. A cast, a roll, or a fight wins over the sit, including a sit-exit that the
 * timer has not finished. Walking is not one of these clips. The renderer already plays the walk from its
 * moving flag, and it keeps this activity until the next clip has loaded. Putting the walk in this slot left
 * that walk on a body that had stopped to cast, roll, or stand up. `hold` clips (the seated loops) stay off
 * until the sit-down has started.
 */
export function playedBodyClip(pick: {
  combat: string | null
  rolling: boolean
  cast: string | null
  sit: string | null
  pose: string | null
  hold: readonly string[]
}): string | null {
  if (pick.combat) return pick.combat
  if (pick.rolling) return 'ual-roll'
  if (pick.cast) return pick.cast
  if (pick.sit) return pick.sit
  if (pick.pose !== null && pick.hold.includes(pick.pose)) return null
  return pick.pose
}

/** The chair is up only while the clip on the body is one of the chair-sit clips. */
export function chairShowsForClip(clip: string | null, chairClips: readonly string[]): boolean {
  return clip !== null && chairClips.includes(clip)
}

/**
 * The chair follows a chair-sit clip, and only while the body is not walking. `walking` is the same flag the
 * renderer gets as `moving`. That flag hides the chair. It does not change the clip above.
 */
export function chairOnForBody(clip: string | null, chairClips: readonly string[], walking: boolean): boolean {
  if (walking) return false
  return chairShowsForClip(clip, chairClips)
}

/**
 * The floating typing laptop shows only while the body is actually playing the standing-typing clip and not
 * walking — never while `GroundSit_Exit` / `Sitting_Exit` is still standing the avatar up.
 */
export function typingOnForBody(clip: string | null, walking: boolean): boolean {
  if (walking) return false
  return clip === 'authored-stand-type'
}

export interface TypingFloorState {
  floor: number | null
  rising: boolean
}

export const INITIAL_TYPING_FLOOR: TypingFloorState = { floor: null, rising: false }
/** Max fingertip lift above the keys during normal typing & thinking pauses (metres). */
export const TYPING_FLOOR_BOB_BAND_M = 0.08
/** Slow upward drift inside the typing band so keystrokes and pauses don't bob the laptop (m/s). */
export const TYPING_FLOOR_DRIFT_MPS = 0.03
/** Catch-up rise speed once hands lift out of the typing band (e.g. standing up / crossfade from sit) (m/s). */
export const TYPING_FLOOR_CATCHUP_MIN_MPS = 2.5
export const TYPING_FLOOR_CATCHUP_RATE = 10

/**
 * Track the keyboard height under the avatar's fingertips:
 * - Tracks downward immediately so fingers never clip through the laptop deck.
 * - Inside `TYPING_FLOOR_BOB_BAND_M`, rises gently (`0.03 m/s`) so keystrokes and the thinking pause hold steady.
 * - If hands lift beyond `TYPING_FLOOR_BOB_BAND_M` (e.g., crossfading up from a sit or resting pose), enters
 *   catch-up mode and smoothly follows the rising hands all the way up until they level off or tap back down,
 *   instead of stranding the laptop on the floor.
 */
export function stepTypingFloor(
  state: TypingFloorState,
  low: number,
  delta: number,
): TypingFloorState {
  if (!Number.isFinite(low)) return state
  const dt = Math.max(0, Math.min(0.05, Number.isFinite(delta) ? delta : 0))
  if (state.floor === null || !Number.isFinite(state.floor)) {
    return { floor: low, rising: false }
  }
  if (low <= state.floor) {
    return { floor: low, rising: false }
  }
  const gap = low - state.floor
  const rising = state.rising || gap > TYPING_FLOOR_BOB_BAND_M
  if (rising) {
    const step = Math.max(TYPING_FLOOR_CATCHUP_MIN_MPS, gap * TYPING_FLOOR_CATCHUP_RATE) * dt
    return { floor: Math.min(low, state.floor + step), rising: true }
  }
  return { floor: Math.min(low, state.floor + TYPING_FLOOR_DRIFT_MPS * dt), rising: false }
}

export type SitPhase = 'standing' | 'down' | 'seated' | 'up'

/** Wanting a seat starts the sit-down. Stopping one starts the stand-up. The clip timer does the rest. */
export function stepSitPhase(phase: SitPhase, wantSeat: boolean): SitPhase {
  if (wantSeat && (phase === 'standing' || phase === 'up')) return 'down'
  if (!wantSeat && (phase === 'down' || phase === 'seated')) return 'up'
  return phase
}

/** The sit-down clip finished: they are seated. The stand-up clip finished: they are standing. */
export function sitPhaseAfterClip(phase: SitPhase): SitPhase {
  if (phase === 'down') return 'seated'
  if (phase === 'up') return 'standing'
  return phase
}
