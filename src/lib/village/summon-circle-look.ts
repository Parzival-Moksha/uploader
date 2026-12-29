// ░▒▓ SUMMONING CIRCLE — how it looks, second by second (pure; the drawing is components/village/SummoningCircle.tsx) ▓▒░
// The owner, 16 Dec: the flat green circle at the plaza becomes a mystical one: a glow, runes turning, motes rising. A summon
// plays one sequence on it: it opens (1 s), the agent materializes inside it (from 0.9 s, 1.5 s), it holds and pulses, then
// burns out with a flare and a burst of motes (from 2.8 s). Total 4.2 s. A plain circle (the plaza's, a placed one) idles.

export const CIRCLE_RADIUS_M = 2.1
export const CAST_OPEN_S = 1
export const CAST_BURN_AT_S = 2.8
export const CAST_TOTAL_S = 4.2
/** The agent starts to appear this long after the sequence begins, and takes this long. */
export const ARRIVE_START_S = 0.9
export const ARRIVE_S = 1.5

export interface CircleLook {
  /** 0..1 how much of the circle shows. */
  opacity: number
  /** Brightness of the glow, 0..~2.2 (1 is the idle look). */
  glow: number
  /** The circle's size against its radius (it opens from small and swells as it burns out). */
  scale: number
  /** Radians per second the runes turn. */
  spin: number
  /** 0..1 the pillar of light. */
  beam: number
  /** 0..1 how hard the motes rise (idle 0.35). */
  rise: number
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t) }

/** A placed circle at rest. `t` is seconds. */
export function idleLook(t: number): CircleLook {
  const breath = 0.5 + 0.5 * Math.sin(t * 1.3)
  return { opacity: 1, glow: 0.75 + 0.25 * breath, scale: 1, spin: 0.18, beam: 0, rise: 0.35 }
}

/** The summon sequence, `t` seconds since it began; null once it is over. `held`: seconds it stays open for a body
 *  that is not there yet (summon-cast.ts) before it burns out. */
export function castLook(t: number, held = 0): CircleLook | null {
  if (t < 0 || t >= CAST_TOTAL_S + held) return null
  const open = smooth(t / CAST_OPEN_S)
  const burn = clamp01((t - held - CAST_BURN_AT_S) / (CAST_TOTAL_S - CAST_BURN_AT_S))
  // The flare: a sharp rise in the first fifth of the burn-out, then the fade.
  const flare = burn < 0.2 ? smooth(burn / 0.2) : 1 - smooth((burn - 0.2) / 0.8)
  const pulse = 0.12 * Math.sin(t * 7)
  return {
    opacity: open * (1 - smooth(burn)),
    glow: (0.4 + 0.9 * open + pulse) * (1 - 0.6 * burn) + 1.3 * flare,
    scale: (0.55 + 0.45 * open) * (1 + 0.25 * smooth(burn)),
    spin: 0.4 + 2.4 * open * (1 - burn),
    beam: open * (1 - smooth(burn)) * 0.8 + 0.2 * flare,
    rise: 0.4 + 0.5 * open + 0.9 * flare,
  }
}

export interface ArriveLook { opacity: number; rise: number }

/** The body materializing, `t` seconds since the sequence began: out of nothing, rising a little as it firms up. */
export function arriveLook(t: number): ArriveLook {
  const k = smooth((t - ARRIVE_START_S) / ARRIVE_S)
  return { opacity: k, rise: 0.25 * (1 - k) }
}

/** How long the body keeps its materializing effect, ms. */
export const ARRIVE_TOTAL_MS = Math.round((ARRIVE_START_S + ARRIVE_S) * 1000)
export const CAST_TOTAL_MS = Math.round(CAST_TOTAL_S * 1000)

/** Deterministic mote positions: angle and radius fraction, speed and phase for each of `n`. */
export function moteSeeds(n: number): Array<{ angle: number; radius: number; speed: number; phase: number }> {
  return Array.from({ length: n }, (_, i) => {
    const a = (i * 2.399963) % (Math.PI * 2) // the golden angle: an even spread
    return { angle: a, radius: Math.sqrt((i + 0.5) / n), speed: 0.35 + ((i * 37) % 11) / 22, phase: ((i * 53) % 17) / 17 }
  })
}
