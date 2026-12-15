/** Fade the shoulder shift with actual orbit distance on narrow phone screens. */
export function phoneShoulderWeight(distance: number): number {
  const t = Math.max(0, Math.min(1, (distance - 2.2) / 2.1))
  return t * t * (3 - 2 * t)
}
