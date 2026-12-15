// A chair under an agent that sits on one (the owner, 8 Dec: "scale the chair to fit exactly under the ass
// of each avatar", different leg lengths; 10 Dec: backrest behind the avatar, and scale width/depth/backrest
// for wide/bulky avatars like CoolCyclops so they never get a narrow stick chair). Ground sitting stays its
// own rest style.
//
// The seat height comes from UAL1_Standard.glb, read 9 Dec 2026. The pack's root is turned -90° on X, so a
// node's world Y is its local Z. Idle_Loop holds the pelvis at 0.877 m. Sitting_Idle_Loop holds it at 0.542 m,
// every frame. The chair we build is 0.45 m to the seat top at scale 1 (the craft size). Height scale is this
// body's standing hip height divided by that 0.877 m, so a shorter body gets a shorter chair and the seat stays
// the same distance under its pelvis. Width and depth expand independently from the avatar's pose-invariant
// hip and shoulder joint spans so broad/bulky bodies sit comfortably with the backrest behind their back.

/** Pelvis height in Idle_Loop, metres, world Y. */
export const REST_PELVIS_Y = 0.8771723508834839
/** Pelvis height in Sitting_Idle_Loop, metres, world Y. It does not bob. */
export const SIT_PELVIS_Y = 0.541539192199707
/** Reference standing head-to-hip torso height (Vibedev.vrm), metres. */
export const REST_TORSO_H = 0.63
/** Seat top of the chair mesh at scale 1, metres. */
export const CHAIR_SEAT_TOP = 0.45
export const MIN_CHAIR_SCALE = 0.55
export const MAX_CHAIR_SCALE = 1.6
export const MAX_CHAIR_WIDTH_SCALE = 2.0
export const MAX_CHAIR_DEPTH_SCALE = 1.9
export const MAX_BACK_HEIGHT_RATIO = 1.8

/** Chair mesh at scale 1. Village VRMs and adapted GLBs face local +Z, so local -Z is behind the avatar's back. */
export const CHAIR_MESH = {
  seatW: 0.46,
  seatD: 0.42,
  seatT: 0.045,
  backH: 0.42,
  backT: 0.035,
  leg: 0.04,
} as const

/** Back board centre, local Z. Negative: behind a village body that faces +Z (after VRMUtils.rotateVRM0 / VRM 1.0 / GLB adapter). */
export const CHAIR_BACK_Z = -(CHAIR_MESH.seatD / 2 - CHAIR_MESH.backT / 2)

export interface ChairBodyMetrics {
  /** Standing pelvis height above ground, metres. */
  restHipY: number
  /** Distance between leftUpperLeg and rightUpperLeg joints, metres (pose-invariant). */
  hipSpan?: number
  /** Distance between leftUpperArm and rightUpperArm joints, metres (pose-invariant). */
  shoulderSpan?: number
  /** Standing head-to-hip torso height, metres. */
  torsoHeight?: number
}

export interface ChairScale {
  x: number
  y: number
  z: number
  /** Extra vertical multiplier for the backrest mesh relative to `y` (>= 1) for tall-torso / short-legged avatars. */
  backHeightRatio: number
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

export function chairScaleForRestHip(restHipM: number): number {
  if (!(restHipM > 0)) return 1
  const scale = restHipM / REST_PELVIS_Y
  return clamp(scale, MIN_CHAIR_SCALE, MAX_CHAIR_SCALE)
}

/**
 * Full 3-axis chair scale + backrest ratio for one body:
 * - `y` scales seat height to match leg length (`restHipY / REST_PELVIS_Y`).
 * - `x` (width) and `z` (depth) are at least `y`, and expand when hip/shoulder span indicates a wide/bulky body.
 * - `backHeightRatio` raises the backrest when torso height exceeds leg-height proportion (e.g. muscular brutes).
 */
export function chairScaleForBody(metrics: ChairBodyMetrics): ChairScale {
  const y = chairScaleForRestHip(metrics.restHipY)
  const hipSpan = Number.isFinite(metrics.hipSpan) && (metrics.hipSpan as number) > 0 ? (metrics.hipSpan as number) : 0
  const shoulderSpan = Number.isFinite(metrics.shoulderSpan) && (metrics.shoulderSpan as number) > 0 ? (metrics.shoulderSpan as number) : 0
  // Fit seat width under the hips without poking past hanging forearms; extra depth goes behind the hips via chairOnGround.
  const widthNeed = Math.max(hipSpan * 1.65, shoulderSpan * 0.9)
  const depthNeed = Math.max(hipSpan * 1.35, shoulderSpan * 0.75)
  const x = clamp(Math.max(y, widthNeed / CHAIR_MESH.seatW), MIN_CHAIR_SCALE, MAX_CHAIR_WIDTH_SCALE)
  const z = clamp(Math.max(y, depthNeed / CHAIR_MESH.seatD), MIN_CHAIR_SCALE, MAX_CHAIR_DEPTH_SCALE)

  const torsoScale = Number.isFinite(metrics.torsoHeight) && (metrics.torsoHeight as number) > 0
    ? (metrics.torsoHeight as number) / REST_TORSO_H
    : y
  const backHeightRatio = clamp(Math.max(1, torsoScale / y), 1, MAX_BACK_HEIGHT_RATIO)
  return { x, y, z, backHeightRatio }
}

/** Backrest mesh vertical scale and local Y centre so its bottom stays flush on CHAIR_SEAT_TOP. */
export function chairBackrestMeshTransform(backHeightRatio: number): { scaleY: number; y: number } {
  const scaleY = clamp(Number.isFinite(backHeightRatio) ? backHeightRatio : 1, 1, MAX_BACK_HEIGHT_RATIO)
  return {
    scaleY,
    y: CHAIR_SEAT_TOP + (CHAIR_MESH.backH * scaleY) / 2,
  }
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

/**
 * The chair stands on the ground under the hips, at the body's own foot line (y = 0 in the body group).
 * When a bulky body widens depth (`scale.z > scale.y`), all extra depth extends backward (-Z behind the back)
 * so the front edge of the seat stays pinned at `+seatD / 2 * scale.y` and never cuts into thighs or forearms.
 */
export function chairOnGround(
  hip: { x: number; z: number },
  scale?: Pick<ChairScale, 'y' | 'z'>,
): { x: number; y: number; z: number } {
  const extraDepth = scale ? Math.max(0, scale.z - scale.y) * CHAIR_MESH.seatD : 0
  return { x: hip.x, y: 0, z: hip.z - extraDepth / 2 }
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
