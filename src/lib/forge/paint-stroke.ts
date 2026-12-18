// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// PAINT STROKE — wizardry: draw shiny lines in space
// ─═̷─═̷─ॐ─═̷─═̷─ Csillagszóró-tipped procedural tubes through 3-space ─═̷─═̷─ॐ─═̷─═̷─
//
// A stroke is a sequence of 3D points + style. The renderer reconstructs
// either a TubeGeometry (3D mode) or a screen-space line (2D mode) on load.
// Variable-thickness mode uses point-pair velocity (closer = thicker).
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

export const PAINT_MIN_POINT_DISTANCE = 0.10
// Soft cap on stroke length. Bumped from 600 to 20000 so multi-minute strokes
// don't visually truncate. TubeGeometry vertex count is fixed (capped by
// tubularSegments in PaintStrokeMesh) so the rendered mesh size doesn't grow
// with this number — only the CatmullRomCurve3 control-point list does, and
// per-frame curve setup is O(N) which stays cheap into the tens of thousands.
export const PAINT_MAX_POINTS = 20000
export const PAINT_DEFAULT_THICKNESS = 0.04
export const PAINT_DEFAULT_DISTANCE = 3.0
export const PAINT_DEFAULT_COLOR = '#ff3df0'
export const PAINT_DEFAULT_SHININESS = 0.7

export type PaintStrokeMode = '2d' | '3d'

export interface PaintStrokeStyle {
  color: string
  thickness: number
  shininess: number
  mode: PaintStrokeMode
  /** When true, segment thickness scales inversely with point spacing (faster sweep = thinner). */
  varyByVelocity?: boolean
}

export interface PaintStroke extends PaintStrokeStyle {
  id: string
  type: 'paint_stroke'
  /** Flat [x,y,z, x,y,z, ...] for compact persistence + fast geometry rebuild. */
  points: number[]
  /** If true, Joystick playback restarts automatically after each reveal. */
  playbackLoop?: boolean
  authorId?: string
  authorColor?: string
  createdAt: number
}

export interface InProgressStroke extends PaintStrokeStyle {
  id: string
  authorId: string
  authorColor: string
  points: number[]
  startedAt: number
}

export function packPoints(points: Array<[number, number, number]>): number[] {
  const out: number[] = []
  for (const [x, y, z] of points) out.push(x, y, z)
  return out
}

export function unpackPoints(points: number[]): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  for (let i = 0; i + 2 < points.length; i += 3) out.push([points[i], points[i + 1], points[i + 2]])
  return out
}

export function strokePointCount(stroke: { points: number[] }): number {
  return Math.floor(stroke.points.length / 3)
}

export function strokePoint(stroke: { points: number[] }, index: number): [number, number, number] {
  const i = index * 3
  return [stroke.points[i], stroke.points[i + 1], stroke.points[i + 2]]
}

/** Distance between consecutive 3D points; used for both throttling AND velocity-based thickness. */
export function distanceBetween(a: [number, number, number], b: [number, number, number]): number {
  const dx = a[0] - b[0]
  const dy = a[1] - b[1]
  const dz = a[2] - b[2]
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

/**
 * Map a segment length to an inverse-velocity thickness — slow careful strokes
 * swell into bold marks, fast sweeps thin out toward a hairline. The clamp is
 * dramatic on purpose: 30x dynamic range from thinnest to thickest. Power
 * curve (≈sqrt) softens the transition so strokes don't strobe between
 * extremes when speed wobbles.
 *
 * Reference 10cm = baseline. <1cm crawl → ~3x. >50cm sweep → ~0.10x.
 */
export function thicknessForSegment(baseThickness: number, segmentLength: number, varyByVelocity: boolean | undefined): number {
  if (!varyByVelocity) return baseThickness
  const ref = 0.10
  const ratio = ref / Math.max(0.003, segmentLength)
  const shaped = Math.sign(ratio - 1) * Math.pow(Math.abs(ratio - 1), 0.55) + 1
  const scaled = baseThickness * Math.max(0.10, Math.min(3.0, shaped))
  return Math.max(0.002, scaled)
}

export function makeStrokeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `stroke-${crypto.randomUUID().slice(0, 12)}`
  }
  return `stroke-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** What a finished stroke's points may take as JSON: the room refuses a command over 16 KiB (oasis-room-server
 *  WorldRoom WORLD_COMMAND_MAX_BYTES), and the style, ids and envelope ride along. */
export const PAINT_STROKE_POINTS_MAX_BYTES = 12_000

/**
 * A finished stroke's points as the room can take them (the owner and Yuri on the demo, 16 Dec: a stroke drew while
 * dragging and vanished on release). Raw points carry 17 digits each, so a stroke of two seconds or more passed the
 * room's 16 KiB; the room refused it, and the page loaded the world again without it. Points are kept to the
 * millimetre, and only a stroke still too long keeps every k-th point (the first and the last always).
 */
export function fitStrokePoints(points: number[], maxBytes = PAINT_STROKE_POINTS_MAX_BYTES): number[] {
  const count = Math.floor(points.length / 3)
  const rounded: number[] = new Array(count * 3)
  for (let i = 0; i < count * 3; i += 1) {
    const value = Number(points[i])
    rounded[i] = Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0
  }
  if (count < 3) return rounded
  const size = JSON.stringify(rounded).length
  if (size <= maxBytes) return rounded
  const stride = Math.ceil(size / maxBytes)
  for (let k = stride; ; k += 1) {
    const kept: number[] = []
    for (let p = 0; p < count; p += k) kept.push(rounded[p * 3], rounded[p * 3 + 1], rounded[p * 3 + 2])
    if ((count - 1) % k !== 0) {
      const last = (count - 1) * 3
      kept.push(rounded[last], rounded[last + 1], rounded[last + 2])
    }
    if (JSON.stringify(kept).length <= maxBytes || kept.length <= 6) return kept
  }
}
