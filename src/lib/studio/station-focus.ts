// ░▒▓ WHICH STUDIO STATION IS HIS NOW — show worlds, step 2 (Anorak, 2 Dec 14:09; the owner 14:06: "these tables could
// just chill at the same place and not be activated by me walking on them, but by proximity"). Walk near a station and
// face it: it lights and names its key; no floor discs. One choice for everything: the key above the plate, its glow,
// F and E. Before, the floor ring took F and the nearest-object distance took the glow, so beside Shorts the prompt
// came and went and F worked only on the disc (his 14:06). Pure numbers here plus a tiny store; BrowserWindowFocus
// feeds it ten times a second.
// The ring (Anorak, 4 Dec, after Hustler's gate: standing at a station and facing away, F did nothing; in 0.7.4 it
// worked from the ring): inside exactly one station's reach, that one is his whichever way he looks; facing decides
// only when two or more are in reach. ▓▒░

/** A station's face on the ground: where it is read from, and the way it faces (unit, local +z turned by its yaw). */
export interface StationSpot { id: string; x: number; z: number; nx: number; nz: number; /** Its own reach (the show switch's gate), else STATION_REACH_M. */ reach?: number }

/** Near enough to take it: on the ground, from the face's centre. */
export const STATION_REACH_M = 2.6
/** Facing it: the view's direction within this many degrees of the face. */
export const STATION_FACING_DEG = 60
/** The one he has keeps it while he stays within this much more, and turns no further than STATION_KEEP_DEG. */
export const STATION_KEEP_EXTRA_M = 0.8
export const STATION_KEEP_DEG = 85
/** In front of the face, not beside or behind it (metres along its facing). */
export const STATION_FRONT_MIN_M = 0.15
/** Another station takes over only when it is clearly better (the score: metres plus degrees / 45). */
export const STATION_SWITCH_MARGIN = 0.5

/** The face's spot from the object's place and yaw, and where the face sits on its own x / z (a panel stands off it). */
export function stationSpot(id: string, position: readonly number[], yaw: number, local: readonly [number, number] = [0, 0]): StationSpot {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  return { id, x: position[0] + local[0] * c + local[1] * s, z: position[2] - local[0] * s + local[1] * c, nx: s, nz: c }
}

/** How he stands to it: ground distance, degrees between his view and the way to it, and metres in front of its face. */
export function stationFit(actor: readonly number[], facing: readonly number[] | null, spot: StationSpot): { d: number; angle: number; front: number } {
  const vx = actor[0] - spot.x, vz = actor[2] - spot.z
  const d = Math.hypot(vx, vz)
  const front = vx * spot.nx + vz * spot.nz
  let angle = 0
  if (facing) {
    const fl = Math.hypot(facing[0], facing[2])
    if (fl > 1e-6 && d > 1e-6) {
      const cos = ((facing[0] / fl) * (-vx / d)) + ((facing[2] / fl) * (-vz / d))
      angle = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI
    }
  }
  return { d, angle, front }
}

const score = (fit: { d: number; angle: number }) => fit.d + fit.angle / 45

/**
 * The station that is his. Inside exactly one station's reach (its ring: in front of its face, within reach): that one,
 * whichever way he looks; out of every ring, the one he had stays his a little further (STATION_KEEP_EXTRA_M), so its
 * edge does not flicker. Two or more in reach: the one he faces, the nearest and most faced when several are;
 * `current` keeps it while he stays a little further or turns a little more, unless another is clearly better, so it
 * does not flicker between two neighbours. `facing` null (no view): distance alone.
 */
export function pickStation(actor: readonly number[] | null, facing: readonly number[] | null, spots: readonly StationSpot[], current: string | null): string | null {
  if (!actor) return null
  const ringed: string[] = []
  let currentInKeep = false
  for (const spot of spots) {
    const fit = stationFit(actor, facing, spot)
    if (fit.front < STATION_FRONT_MIN_M) continue
    const reach = spot.reach ?? STATION_REACH_M
    if (fit.d <= reach) ringed.push(spot.id)
    if (spot.id === current && fit.d <= reach + STATION_KEEP_EXTRA_M) currentInKeep = true
  }
  if (ringed.length === 1) return ringed[0]
  if (ringed.length === 0) return currentInKeep ? current : null
  let best: { id: string; s: number } | null = null
  let kept: { id: string; s: number } | null = null
  for (const spot of spots) {
    const fit = stationFit(actor, facing, spot)
    if (fit.front < STATION_FRONT_MIN_M) continue
    const reach = spot.reach ?? STATION_REACH_M
    if (spot.id === current && fit.d <= reach + STATION_KEEP_EXTRA_M && fit.angle <= STATION_KEEP_DEG) kept = { id: spot.id, s: score(fit) }
    if (fit.d > reach || fit.angle > STATION_FACING_DEG) continue
    const s = score(fit)
    if (!best || s < best.s) best = { id: spot.id, s }
  }
  if (kept && (!best || best.id === kept.id || best.s > kept.s - STATION_SWITCH_MARGIN)) return kept.id
  return best?.id ?? null
}

// ── under the crosshair (the owner, 6 Dec 14:27, at Pacing: 'I cannot really hit E because a bunch of agents are close
// to me'): E takes what he is looking at. A station whose face the view's centre ray passes close to wins over any
// agent standing near; only with nothing under the crosshair does the nearest thing win. ──

/** How far along the view the crosshair reaches a station (metres from the camera). */
export const STATION_AIM_MAX_M = 9
/** How close to a station's centre the ray must pass (metres): about a panel's half width. */
export const STATION_AIM_RADIUS_M = 0.75
/** Not the camera's own near space (third person: the avatar's back). */
export const STATION_AIM_MIN_M = 0.3

export interface StationTarget { id: string; point: readonly [number, number, number]; radius?: number }

type PanelAim = (origin: readonly number[], dx: number, dy: number, dz: number) => number | undefined
const panelAim = new Map<string, PanelAim>()

/** The enlarged panels have different heights. F should reach even the top row and the outside tiles. */
export function registerPanelAim(id: string, test: PanelAim) {
  panelAim.set(id, test)
  return () => { if (panelAim.get(id) === test) panelAim.delete(id) }
}

/** Use the mounted panel's own rectangle. Drums and other targets keep their original radius. */
export function aimedStation(origin: readonly number[], direction: readonly number[], targets: readonly StationTarget[], maxDistance = STATION_AIM_MAX_M): string | null {
  const len = Math.hypot(direction[0], direction[1], direction[2])
  if (!(len > 1e-6)) return null
  const dx = direction[0] / len, dy = direction[1] / len, dz = direction[2] / len
  let best: { id: string; t: number } | null = null
  for (const target of targets) {
    const panel = panelAim.get(target.id)
    if (panel) {
      const t = panel(origin, dx, dy, dz)
      if (t !== undefined && t >= STATION_AIM_MIN_M && t <= maxDistance && (!best || t < best.t)) best = { id: target.id, t }
      continue
    }
    const vx = target.point[0] - origin[0], vy = target.point[1] - origin[1], vz = target.point[2] - origin[2]
    const t = vx * dx + vy * dy + vz * dz
    if (t < STATION_AIM_MIN_M || t > maxDistance) continue
    const px = vx - dx * t, py = vy - dy * t, pz = vz - dz * t
    if (Math.hypot(px, py, pz) > (target.radius ?? STATION_AIM_RADIUS_M)) continue
    if (!best || t < best.t) best = { id: target.id, t }
  }
  return best?.id ?? null
}

let aimed: string | null = null
/** The station under the crosshair now (BrowserWindowFocus sets it ten times a second), or null. */
export function stationAimed(): string | null { return aimed }
export function setStationAimed(id: string | null): void { aimed = id }

// ── the one choice, shared (BrowserWindowFocus writes it; the plates and the keys read it) ──

let focused: string | null = null
const listeners = new Set<() => void>()

export function stationInFocus(): string | null { return focused }

export function setStationInFocus(id: string | null): void {
  if (id === focused) return
  focused = id
  for (const fn of listeners) fn()
}

export function subscribeStationFocus(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
