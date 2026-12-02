// ░▒▓ THE DRUM — a Studio station's options on a vertical wheel (the owner, 1 Dec 12:42) ▓▒░
// "the one option that's selected, actually bigger, with a rectangle on top of it... if I hit F there's a literal
// visual rotation where the next option lifts up from below, with a perfect acceleration and deceleration, super
// satisfyingly, and grows to the size of the selected one... the further away they are from the main option, the
// smaller they are... a little transparent." Pure: where each option stands for a shown position (a float that eases
// from one option to the next), and how the shown position moves. components/forge/SpatialDrum3D.tsx draws it.

/** One step of the wheel takes this long (ease in and out); a queued press adds a step, never a snap. */
export const DRUM_STEP_S = 0.33
/** Metres between two options on the wheel. */
export const DRUM_SPACING = 0.34
/** How many options above and below the chosen one show. */
export const DRUM_REACH = 2

/** Option i's signed distance from the shown position, the nearest way round the wheel of n (+1: the next, below). */
export function drumOffset(i: number, shown: number, n: number): number {
  if (n <= 0) return 0
  let d = (i - shown) % n
  if (d > n / 2) d -= n
  if (d <= -n / 2) d += n
  return d === 0 ? 0 : d // never -0
}

export interface DrumSlot { y: number; scale: number; opacity: number; visible: boolean }

/**
 * How an option at distance d looks: the chosen one (0) large and solid in the frame; the next (+1) below, the one
 * before (-1) above, each smaller and fainter with distance; faded out near the seam where the wheel wraps round
 * (a short wheel never shows an option jumping from the top to the bottom).
 */
export function drumSlot(d: number, n: number): DrumSlot {
  const a = Math.abs(d)
  const seam = Math.max(0, Math.min(1, (n / 2 - a) / 0.5))
  const opacity = Math.max(0, 1 - 0.42 * a) * seam
  return { y: -d * DRUM_SPACING, scale: Math.max(0.4, 1 - 0.3 * Math.min(a, 2)), opacity, visible: a <= DRUM_REACH + 0.5 && opacity > 0.01 }
}

export function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}

/** The wheel's motion: from one shown position to another, eased, starting at `start` (seconds). */
export interface DrumMotion { from: number; to: number; start: number; duration: number }

export function drumAt(m: DrumMotion, now: number): number {
  if (m.duration <= 0) return m.to
  return m.from + (m.to - m.from) * easeInOutCubic((now - m.start) / m.duration)
}

/**
 * The value changed to option `index`: the wheel turns the nearest way to it (a press of F: one step on, from below; a
 * click on the one above: one step back), from wherever it is now, so presses during a turn add up instead of snapping.
 */
export function drumTurnTo(m: DrumMotion, now: number, index: number, n: number): DrumMotion {
  if (n <= 0) return m
  const step = drumOffset(index, m.to, n)
  if (step === 0) return m
  const shown = drumAt(m, now)
  const to = m.to + step
  return { from: shown, to, start: now, duration: Math.min(1.2, DRUM_STEP_S * Math.max(1, Math.abs(to - shown))) }
}

export function drumStill(index: number): DrumMotion {
  return { from: index, to: index, start: 0, duration: 0 }
}

/** A row fades out as it reaches the plate's inner edge (rows never float outside the frame): 1 inside, 0 at the edge. */
export function drumClip(y: number, rowHalf: number, faceHalf: number, soft = 0.08): number {
  return Math.max(0, Math.min(1, (faceHalf - (Math.abs(y) + rowHalf)) / soft))
}

// ── the Studio plate's face (components/forge/StudioPlate.tsx; Architect's sign system) ──

/** The face's inset from the plate's edge. */
export const PLATE_INSET = 0.05

/**
 * The header on one line, shrunk to fit the face down to 0.055 m (Architect: it never runs over the bezel); a title too
 * long for that takes two lines and the header grows. Caps of the plate's font run about 0.8 em a letter with its
 * letter-spacing.
 */
export function plateLayout(height: number, width: number, title: string): { fontSize: number; lines: 1 | 2; headerH: number; faceHalf: number; contentY: number } {
  const faceW = width - PLATE_INSET * 2
  const faceH = height - PLATE_INSET * 2
  const fit = (faceW - 0.06) / (Math.max(1, title.length) * 0.8)
  const lines: 1 | 2 = fit < 0.055 ? 2 : 1
  const fontSize = Math.max(0.055, Math.min(0.075, fit))
  const headerH = lines === 2 ? 0.2 : 0.14
  const top = faceH / 2 - headerH
  const bottom = -faceH / 2 + 0.02
  return { fontSize, lines, headerH, faceHalf: (top - bottom) / 2, contentY: (top + bottom) / 2 }
}

// ── the station's floor ring (Architect's): where it is, and whether he stands inside it ──

/** The ring's centre from a selector: (+2.0, -0.9) on the selector's own x / z, turned by its yaw. Radius to its outer edge. */
export const STATION_RING = { x: 2.0, z: -0.9, radius: 2.16 }

export function stationRingCentre(position: readonly number[], yaw: number): [number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  return [position[0] + STATION_RING.x * c + STATION_RING.z * s, position[2] - STATION_RING.x * s + STATION_RING.z * c]
}

/** Whether a point on the ground stands inside this station's floor ring (the owner, 15:13: there, F is the station's). */
export function insideStationRing(actor: readonly number[], position: readonly number[], yaw: number): boolean {
  const [cx, cz] = stationRingCentre(position, yaw)
  return Math.hypot(actor[0] - cx, actor[2] - cz) <= STATION_RING.radius
}

/** The Studio's two push buttons (the shrine, Make Video) take F and E within this ground reach of their dome, as a
 *  station does inside its floor ring (Anorak 22:02: F at Pick a clip opened it at 0.6 m and missed at 1.8 m). */
export const STUDIO_BUTTON_REACH_M = 2.4

export function insideButtonReach(actor: readonly number[], position: readonly number[]): boolean {
  return Math.hypot(actor[0] - position[0], actor[2] - position[2]) <= STUDIO_BUTTON_REACH_M
}

/** How far a station's turn sound carries (it plays for whoever turned it: his F, an agent's set_studio_station). */
export const STATION_TURN_HEARD_M = 25

/** Whether a turn at this station is heard: within STATION_TURN_HEARD_M on the ground, or always with no body (orbit). */
export function stationTurnHeard(listener: readonly number[] | null | undefined, position: readonly number[]): boolean {
  if (!listener) return true
  return Math.hypot(listener[0] - position[0], listener[2] - position[2]) <= STATION_TURN_HEARD_M
}

/** An option's word at the size that fits the window on one line (the owner: 'MACHINE GUN' ran outside the frame). */
export function optionFontSize(word: string, windowWidth: number, max = 0.16): number {
  return Math.min(max, (windowWidth - 0.06) / (Math.max(1, word.length) * 0.68))
}
