// ░▒▓ A select drawn as a dial (Studio, 1 Dec: the owner flips captions / pacing / music with E) ▓▒░
// Pure layout: where each option sits on the dial's arc and where the needle points. The dial faces its local +z;
// options run left to right across the top, from -ARC to +ARC radians off straight up.

export const DIAL_ARC = 0.95

export interface DialOptionSpot {
  value: string
  label: string
  /** Angle off straight up, negative to the left. */
  angle: number
  /** Position on the face (x right, y up), in units of the dial's radius. */
  x: number
  y: number
  lit: boolean
}

export function dialOptionSpots(options: Array<{ value: string; label?: string }>, value: unknown, radius = 0.82): DialOptionSpot[] {
  const n = options.length
  const current = typeof value === 'string' ? value : ''
  const chosen = Math.max(0, options.findIndex(option => option.value === current))
  return options.map((option, i) => {
    const angle = n <= 1 ? 0 : -DIAL_ARC + (2 * DIAL_ARC * i) / (n - 1)
    return {
      value: option.value,
      label: option.label || option.value,
      angle,
      x: Math.sin(angle) * radius,
      y: Math.cos(angle) * radius,
      lit: i === chosen,
    }
  })
}

/** The needle's angle off straight up: at the chosen option (the first when the value matches none). */
export function dialNeedleAngle(options: Array<{ value: string }>, value: unknown): number {
  return dialOptionSpots(options, value).find(spot => spot.lit)?.angle ?? 0
}
