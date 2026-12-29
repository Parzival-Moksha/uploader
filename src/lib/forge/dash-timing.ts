// A short runner can cover more ground in flight. A tall runner can spend more of the
// step on the ground. Keep the two footfalls on the main clock in either case.
type Toe = { along: number; height: number }
export interface DashTiming {
  contact: Float64Array
  flight: Float64Array
  start: number
  half: number
}

/** Once per sprint clip, using the toe samples already taken to measure its stride.
 * For each half-loop, accumulate distance while a toe is planted and time freely in the air.
 * Both are in sample units so one half-step has a budget of half the sample count.
 */
export function measureDash(left: Toe[], right: Toe[], stride: number, mid: number): DashTiming | undefined {
  const count = left.length
  if (count < 8 || count % 2 || right.length !== count || !(stride > 0) || !Number.isFinite(mid)) return
  const half = count / 2
  const start = Math.round(mid * count)
  const contact = new Float64Array(count + 2)
  const flight = new Float64Array(count + 2)
  const feet = [left, right]
  const low = feet.map(track => Math.min(...track.map(p => p.height)))
  for (let step = 0; step < 2; step++) {
    const base = step * (half + 1)
    for (let i = 0; i < half; i++) {
      const a = (start + step * half + i) % count
      const b = (a + 1) % count
      let planted = 0
      let velocity = 1
      for (let f = 0; f < feet.length; f++) {
        const toe = feet[f]
        const above = Math.min(toe[a].height, toe[b].height) - low[f]
        // Start matching the backward sweep on approach to the floor. Waiting for the lowest
        // 2 cm misses most of the landing between frames on the shortest runner.
        const weight = Math.min(1, Math.max(0, (0.085 - above) / 0.02))
        if (weight <= planted) continue
        planted = weight
        velocity = Math.max(0.4, Math.min(1.7, Math.abs(toe[b].along - toe[a].along) * count / stride))
      }
      contact[base + i + 1] = contact[base + i] + velocity * planted
      flight[base + i + 1] = flight[base + i] + 1 - planted
    }
    if (!Number.isFinite(contact[base + half]) || !(flight[base + half] > 0)) return
  }
  return { contact, flight, start, half }
}

/** Invert the step clock. Give the backward sweep just the time it needs at ground speed,
 * and spread the rest over flight. The midpoint and end of the loop never move. */
export function dashLegPhase(table: DashTiming, ratio: number, phase: number): number {
  const { contact, flight, start, half } = table
  const count = half * 2
  const fromStart = (phase * count - start + count) % count
  const step = fromStart >= half ? 1 : 0
  const target = fromStart - step * half
  const base = step * (half + 1)
  let lo = base, hi = base + half
  const free = (half - contact[hi] / ratio) / flight[hi]
  if (!(free > 0) || !Number.isFinite(free)) return phase
  while (hi - lo > 1) {
    const i = (hi + lo) >> 1
    if (contact[i] / ratio + free * flight[i] <= target) lo = i
    else hi = i
  }
  const a = contact[lo] / ratio + free * flight[lo]
  const b = contact[hi] / ratio + free * flight[hi]
  return ((start + step * half + lo - base + (target - a) / (b - a)) / count) % 1
}
