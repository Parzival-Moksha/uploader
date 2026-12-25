/** Fade the shoulder shift with actual orbit distance on narrow phone screens. */
export function phoneShoulderWeight(distance: number): number {
  const t = Math.max(0, Math.min(1, (distance - 2.2) / 2.1))
  return t * t * (3 - 2 * t)
}

/** How far from the middle of a narrow screen the body may stand: this part of half the screen's width. */
const BODY_FROM_MIDDLE = 0.42

/**
 * The shoulder shift that still keeps the whole body on screen. On an upright phone half the picture is about 1.2 m wide
 * at the body, so the usual shift of about a metre put a newcomer's own body half off the left edge (Anorakdev, 24 Dec).
 * `distance` is from the camera to the body, level. A wide picture is never limited.
 */
export function phoneShoulderShift(shift: number, distance: number, fovDegrees: number, aspect: number): number {
  const halfWidth = distance * Math.tan((fovDegrees * Math.PI) / 360) * aspect
  if (!(halfWidth > 0)) return shift
  return Math.min(shift, halfWidth * BODY_FROM_MIDDLE)
}
