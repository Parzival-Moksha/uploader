/** Shared by the two rooms and the page. One profile spell spend per pulse. */
export const LIGHTNING = { intervalMs: 125, damage: 5, mana: 1, reach: 80, leaseMs: 225 } as const
type Point = readonly [number, number, number]

/** Keep phase across ordinary packet jitter. No saved-up shots after a pause. */
export function acceptPulse(clock: { next: number }, now: number): boolean {
  if (now < clock.next - 60) return false
  clock.next = (now > clock.next + 60 ? now : clock.next) + LIGHTNING.intervalMs
  return true
}

export function validBeamStart(o: Point, d: Point, feet: Point) {
  return Math.hypot(o[0] - feet[0], o[1] - feet[1] - 1.05, o[2] - feet[2]) <= 3 &&
    Math.abs(Math.hypot(...d) - 1) < .01
}

/** World meshes live on the page. The room checks the ray against its own
 * players. A little movement slack for the claimed target, a full body
 * blocking the ray for anyone in front. */
export function beamHit(o: Point, d: Point, feet: Point, age: number,
  others: Iterable<string>, place: (id: string) => Point | null) {
  if (age < 0 || age > LIGHTNING.leaseMs) return false
  function entry(p: Point, radius: number) {
    const x = p[0] - o[0], y = p[1] + 1.05 - o[1], z = p[2] - o[2]
    const t = (x*d[0] + y*d[1] + z*d[2]) / Math.hypot(...d)
    const disc = radius*radius - (x*x + y*y + z*z - t*t)
    return disc < 0 || t < 0 ? Infinity : Math.max(0, t - Math.sqrt(disc))
  }
  const target = entry(feet, 1.05)
  if (!(target <= LIGHTNING.reach)) return false
  for (const id of others) {
    const p = place(id)
    if (p && entry(p, .7) < target) return false
  }
  return true
}
