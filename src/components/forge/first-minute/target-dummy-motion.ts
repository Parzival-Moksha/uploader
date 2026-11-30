// How the first-minute dummy moves (pure, tested): a hit makes it reel back and flash, a fall lays it down, and it
// stands up again before it can be hit (Battlemage's DUMMY_DOWN_MS, src/lib/first-minute.ts).

export const REEL_MS = 450
export const REEL_TILT = 0.45
export const FALL_MS = 350
export const RISE_MS = 500
export const FALLEN_TILT = Math.PI / 2 - 0.12

export interface DummyPose {
  /** Backwards tilt in radians (0 standing, FALLEN_TILT lying down). */
  tilt: number
  /** 0..1 glow of the straw just after a hit. */
  flash: number
}

const easeOut = (t: number) => 1 - (1 - t) * (1 - t)

export function dummyPose(now: number, lastHitAt: number, downAt: number | null, downMs: number): DummyPose {
  if (downAt !== null) {
    const since = now - downAt
    if (since >= 0 && since < downMs) {
      const rising = since > downMs - RISE_MS
      const tilt = rising
        ? FALLEN_TILT * (1 - easeOut((since - (downMs - RISE_MS)) / RISE_MS))
        : FALLEN_TILT * easeOut(Math.min(1, since / FALL_MS))
      return { tilt, flash: since < 200 ? 1 - since / 200 : 0 }
    }
  }
  const sinceHit = lastHitAt ? now - lastHitAt : Infinity
  if (sinceHit >= 0 && sinceHit < REEL_MS) {
    const t = sinceHit / REEL_MS
    // A quick knock back, then a damped wobble home.
    const tilt = REEL_TILT * Math.sin(t * Math.PI) * (1 - t * 0.5) * Math.cos(t * Math.PI * 0.5)
    return { tilt, flash: 1 - t }
  }
  return { tilt: 0, flash: 0 }
}

/** The number above the dummy: Battlemage's totalHits when the state has it, else the hits this page has seen. */
export function hitCountFor(dummy: { totalHits?: number } | null, seen: number): number {
  const total = dummy?.totalHits
  return typeof total === 'number' && Number.isFinite(total) ? total : seen
}
