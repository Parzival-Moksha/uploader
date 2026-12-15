// ░▒▓ THE SIZE OF A CRAFTED PARTICLE ▓▒░
// The owner, 9 Dec: "a meter above a fire there's this gigantic one meter diameter fireball... way, way too big". The
// model had written a right-sized campfire; each spark was drawn about a metre wide. A particle has a size in metres.

import type { CraftedPrimitive } from '../conjure/types'

/** Metres across for a middling particle (each varies 0.5 to 2 times; the soft edge makes the bright part about half). */
const METRES: Record<NonNullable<CraftedPrimitive['particleType']>, number> = {
  spark: 0.035,
  ember: 0.045,
  firefly: 0.05,
  snow: 0.05,
  bubble: 0.06,
  dust: 0.06,
}

/** A scene may ask for bigger or smaller particles of a type (Forms v3 wants the hall's fluffs about 5 times bigger). */
export const PARTICLE_SIZE_MIN = 0.25
export const PARTICLE_SIZE_MAX = 8

export function particleMetres(type: CraftedPrimitive['particleType'], size?: number): number {
  const base = (type && METRES[type]) || METRES.ember
  if (typeof size !== 'number' || !Number.isFinite(size)) return base
  return base * Math.min(PARTICLE_SIZE_MAX, Math.max(PARTICLE_SIZE_MIN, size))
}

/** Pixels a metre takes at 1 m from the camera: the picture's height in pixels and the camera's projection[1][1]. */
export function particlePointScale(heightPx: number, projectionY: number): number {
  return (heightPx * Math.abs(projectionY)) / 2
}
