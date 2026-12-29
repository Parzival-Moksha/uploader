// An ice bolt's chill. The room still decides the hit (weapon is the bolt it stored). This only
// remembers that confirmed hit: three seconds, a second hit starts them again, a fall or a world
// change clears them. Fighting off does not start one.

export const ICE_CHILL_MS = 3000

const until = new Map<string, number>()

/** A hit that counts. Returns the moment it ends, or the previous one when this hit does not count. */
export function chillUntil(current: number | null, now: number, counts: boolean): number | null {
  if (!counts) return current
  return now + ICE_CHILL_MS
}

export function chillActive(end: number | null, now: number): boolean {
  return end !== null && now < end
}

/** A real fall, not a jump. Jumping stays chilled. */
export function fellOutOfChill(airborne: boolean, jumping: boolean, fallingSpeed: number): boolean {
  return airborne && !jumping && fallingSpeed < 0
}

/** Remember a confirmed ice hit on `id`. A second one restarts the three seconds. `counts` is false when fighting is off. */
export function noteIceHit(id: string, now: number, counts: boolean): boolean {
  if (!id || !counts) return false
  until.set(id, now + ICE_CHILL_MS)
  return true
}

export function iceChillEnd(id: string): number | null {
  const end = until.get(id)
  return end === undefined ? null : end
}

export function iceChillActive(id: string, now = Date.now()): boolean {
  const end = until.get(id)
  if (end === undefined) return false
  if (now >= end) { until.delete(id); return false }
  return true
}

export function endIceChill(id: string): void {
  if (id) until.delete(id)
}

export function endAllIceChill(): void {
  until.clear()
}
