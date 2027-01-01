// A larger slide-stage plane keeps the same tiles as the 100 m ground.
// Repeat grows with the span, and the offset holds the pattern still at the world origin,
// so the texture does not swim when the stage ground is wider than the ordinary plane.
// The stage plane follows the camera. Its own edge stays past the fade, so the ground
// never ends in a line. The pattern stays locked to the world.

/** The stage ground fades out between these distances from the camera, in metres. */
export const GROUND_FADE_START = 140
export const GROUND_FADE_END = 230

/** Repeat and offset for a centred plane of `span` metres. `baseRepeat` is the repeat of the `baseSpan` plane. */
export function groundRepeatForSpan(baseRepeat: number, span: number, baseSpan = 100): { repeat: number; offset: number } {
  if (!(span > 0) || !(baseSpan > 0) || !(baseRepeat > 0)) return { repeat: baseRepeat, offset: 0 }
  const repeat = baseRepeat * (span / baseSpan)
  const offset = ((baseSpan - span) / 2) * (baseRepeat / baseSpan)
  return { repeat, offset }
}

/**
 * Repeat and per-axis offset for a plane of `span` metres whose centre is (camX, camZ).
 * The plane is rotated −π/2 about X, so its local +y is world −z. A camera at the origin
 * matches `groundRepeatForSpan` on both axes.
 */
export function groundFollowForSpan(
  baseRepeat: number,
  span: number,
  camX: number,
  camZ: number,
  baseSpan = 100,
): { repeat: number; offsetX: number; offsetZ: number } {
  if (!(span > 0) || !(baseSpan > 0) || !(baseRepeat > 0)) {
    return { repeat: baseRepeat, offsetX: 0, offsetZ: 0 }
  }
  const repeat = baseRepeat * (span / baseSpan)
  const scale = baseRepeat / baseSpan
  const half = (baseSpan - span) / 2
  return {
    repeat,
    offsetX: (half + camX) * scale,
    offsetZ: (half - camZ) * scale,
  }
}

/**
 * Offset for a map that already has `repeat`, on a plane of `span` metres centred at (camX, camZ).
 * A melting texture keeps its own repeat. This is the same lock as `groundFollowForSpan`.
 */
export function groundOffsetForRepeat(
  repeat: number,
  span: number,
  camX: number,
  camZ: number,
  baseSpan = 100,
): { offsetX: number; offsetZ: number } {
  if (!(span > 0) || !(repeat > 0) || !(baseSpan > 0)) return { offsetX: 0, offsetZ: 0 }
  const scale = repeat / span
  const half = (baseSpan - span) / 2
  return { offsetX: (half + camX) * scale, offsetZ: (half - camZ) * scale }
}
