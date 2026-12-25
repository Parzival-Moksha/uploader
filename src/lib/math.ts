/** Keep a value inside [min, max]. If the bounds cross, max wins. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
