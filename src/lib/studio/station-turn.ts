// ░▒▓ E AT A STUDIO STATION WHOSE PANEL HE CANNOT SEE: A SHORT TURN TO IT ▓▒░
// Anorak, 4 Dec (after the ring, station-focus.ts): alone in a station's ring, E acts on it whichever way he looks, so
// facing away E opened the panel behind him. Now E turns him and the view to the station first, only when its panel
// would be off screen or behind the camera, in a short eased turn (a third of a second), never while he holds the right
// button (his hand decides) and never on F. A panel already in view: nothing turns. Pure numbers here; PlayerAvatar
// runs the turn, BrowserWindowFocus asks for it and opens the panel when it ends.

export const STATION_TURN_MS = 333
/** In view: within this fraction of the half-view from the centre (the panel is wide: its centre near the edge is cut). */
export const STATION_TURN_IN_VIEW = 0.8

/** A point in the camera's own space (x right, y up, the camera looking down -z). */
export interface ViewPoint { x: number; y: number; z: number }

/** Whether the point is off his screen: behind the camera, or past STATION_TURN_IN_VIEW of the half-view either way. */
export function offScreen(view: ViewPoint, fovDeg: number, aspect: number, inView = STATION_TURN_IN_VIEW): boolean {
  if (view.z > -0.05) return true
  const tanV = Math.tan((fovDeg * Math.PI) / 360)
  const tanH = tanV * aspect
  const depth = -view.z
  return Math.abs(view.x / depth) > tanH * inView || Math.abs(view.y / depth) > tanV * inView
}

/** The yaw that faces from one ground point to another (forward = sin yaw, cos yaw). */
export function yawToward(from: readonly [number, number], to: readonly [number, number]): number {
  return Math.atan2(to[0] - from[0], to[1] - from[1])
}

/** The shortest signed turn from angle a to angle b, in (-PI, PI]. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d <= -Math.PI) d += Math.PI * 2
  return d
}

/** Ease in and out over t in [0, 1]. */
export function easeTurn(t: number): number {
  const k = Math.max(0, Math.min(1, t))
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2
}
