// A chair under an agent that sits on one (the owner, 8 Dec: "scale the chair to fit exactly under the ass
// of each avatar", different leg lengths). Ground sitting stays its own rest style.
//
// The seat height comes from UAL1_Standard.glb, read 9 Dec 2026. The pack's root is turned -90° on X, so a
// node's world Y is its local Z. Idle_Loop holds the pelvis at 0.877 m. Sitting_Idle_Loop holds it at 0.542 m,
// every frame. The chair we build is 0.45 m to the seat top at scale 1 (the craft size). Scale is this body's
// standing hip height divided by that 0.877 m, so a shorter body gets a shorter chair and the seat stays the
// same distance under its pelvis.

/** Pelvis height in Idle_Loop, metres, world Y. */
export const REST_PELVIS_Y = 0.8771723508834839
/** Pelvis height in Sitting_Idle_Loop, metres, world Y. It does not bob. */
export const SIT_PELVIS_Y = 0.541539192199707
/** Seat top of the chair mesh at scale 1, metres. */
export const CHAIR_SEAT_TOP = 0.45
export const MIN_CHAIR_SCALE = 0.55
export const MAX_CHAIR_SCALE = 1.6

/** Chair mesh at scale 1. Local +Z is behind a village body: those bodies face -Z. */
export const CHAIR_MESH = {
  seatW: 0.46,
  seatD: 0.42,
  seatT: 0.045,
  backH: 0.42,
  backT: 0.035,
  leg: 0.04,
} as const

/** Back board centre, local Z. Positive: behind a body that faces -Z. */
export const CHAIR_BACK_Z = CHAIR_MESH.seatD / 2 - CHAIR_MESH.backT / 2

export function chairScaleForRestHip(restHipM: number): number {
  if (!(restHipM > 0)) return 1
  const scale = restHipM / REST_PELVIS_Y
  return Math.min(MAX_CHAIR_SCALE, Math.max(MIN_CHAIR_SCALE, scale))
}

/** Seat top after the scale, metres above the ground. */
export function seatTopForRestHip(restHipM: number): number {
  return CHAIR_SEAT_TOP * chairScaleForRestHip(restHipM)
}

/**
 * Standing hip height for one body. The sit-down starts at the standing height and lowers the pelvis, so the
 * highest sample on that body is the standing one. A later, lower sample on the same body must not shrink the
 * chair. A different body starts again: a tall sample must not survive onto a shorter avatar.
 */
export function lockRestHip(
  locked: number | null,
  hipY: number,
  body: string,
  lockedBody: string | null,
): { hip: number | null; body: string } {
  if (lockedBody !== body) return { hip: hipY > 0.05 ? hipY : null, body }
  if (!(hipY > 0.05)) return { hip: locked, body }
  return { hip: locked === null ? hipY : Math.max(locked, hipY), body }
}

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

/** The chair stands on the ground under the hips, at the body's own foot line (y = 0 in the body group). */
export function chairOnGround(hip: { x: number; z: number }): { x: number; y: number; z: number } {
  return { x: hip.x, y: 0, z: hip.z }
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
