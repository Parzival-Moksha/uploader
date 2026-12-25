// The seat a body needs, read from its own mesh (the owner, 24 Dec 2026: "some avatars sit on air and some sit on
// chairs and sometimes the chair is inside of their body... make sure they sit ON the chair, not through the chair").
//
// The chair used to be guessed from bone distances, which know nothing of coats, round bellies, wings or short legs,
// and it was not drawn at all when no bone was called "hips" (Cookieman sat on air). Now the body is posed in its
// seated clip once, its drawn vertices are read (seat-measure.ts), and the numbers here say where a chair fits:
// the cushion under the lowest point of the thighs and pelvis, the backrest behind the real back, the front edge
// behind the calves. No three.js here: plain numbers, tested in seat-fit.test.ts.
//
// Frame: the body's own group. x across, y up (0 = the ground it stands on), +z where it faces.

import { clamp } from '../math'

/** What a vertex belongs to. LOOSE: hair, wings, tails, capes: never sat on, but a backrest must not cut them. */
export const PART = { HIPS: 0, THIGH: 1, SHIN: 2, FOOT: 3, TORSO: 4, ARM: 5, HEAD: 6, LOOSE: 7 } as const
export type BodyPart = (typeof PART)[keyof typeof PART]

export interface SeatedBody {
  /** x, y, z per vertex, in the frame above, before any shift that puts the body on the ground. */
  points: ArrayLike<number>
  /** A PART per vertex. */
  parts: ArrayLike<number>
  hip: { x: number; y: number; z: number }
  /** Where the head starts (y), or null. */
  neckY: number | null
}

export interface SeatFit {
  /** How far the seated body moves up or down so that it touches the ground, or the lowest seat we make. */
  shift: number
  /** Seat centre line. */
  x: number
  /** Cushion top above the ground: the underside of the body. */
  top: number
  /** Front and back edge of the seat (z). */
  front: number
  back: number
  halfWidth: number
  /** Null: a stool, for a body whose tail or wings leave a backrest no room. */
  backrest: { height: number; halfWidth: number } | null
  /** Thickness and leg girth follow the size of the chair, so a small chair is a small chair and not a squashed one. */
  size: number
}

/** The lowest seat we make: a body with hardly any legs is lifted onto it and its feet hang. */
export const MIN_SEAT_TOP = 0.24
export const MAX_SEAT_TOP = 0.95
/** The backrest leans back this much per metre of height. */
export const BACK_LEAN = 0.17
/** Its sides come forward this much (metres at size 1) around the back. */
export const BACK_WRAP = 0.028
/** Air between the back and the backrest, metres. */
export const BACK_CLEARANCE = 0.012
/** Cushion and shell together, metres at size 1. */
export const SEAT_THICKNESS = 0.085

const REFERENCE_WIDTH = 0.46
const CELL = 0.03
/** What hangs further than this below the pelvis is a ribbon or a stiff hem, not something to sit on, metres. */
const HANGING = 0.08

/** Value at a fraction of a sorted list. */
function at(sorted: readonly number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * fraction)))]
}

/**
 * The height the body rests on: the lowest point per small square under the pelvis and thighs, then the lowest of
 * those. A hem or a coat tail hanging far below the rest is cloth, not a body: it does not carry the weight.
 */
export function restingHeight(cellLows: readonly number[]): number | null {
  if (!cellLows.length) return null
  const sorted = [...cellLows].sort((a, b) => a - b)
  const flesh = at(sorted, 0.3)
  const lowest = sorted[0]
  if (flesh - lowest <= 0.11) return lowest
  return sorted.find(y => flesh - y <= 0.11) ?? flesh
}

interface Underside { y: number; z: number }

/** The lowest point per small square (x, z) under the hip joint: a square higher up is a belt or a belly. */
export class Undersides {
  private readonly cells = new Map<number, Underside>()
  constructor(private readonly hip: SeatedBody['hip']) {}

  add(x: number, y: number, z: number): void {
    const key = Math.round((x - this.hip.x) / CELL) * 4096 + Math.round((z - this.hip.z) / CELL)
    const low = this.cells.get(key)
    if (!low) this.cells.set(key, { y, z })
    else if (y < low.y) { low.y = y; low.z = z }
  }

  list(): Underside[] {
    return [...this.cells.values()].filter(cell => cell.y <= this.hip.y + 0.02)
  }
}

/**
 * The height that carries the body, and whether something hangs well below it. The pelvis takes the weight, so what is
 * right under the hip joint decides when the rest is far lower: a bow's ribbons bound to the hip bone, a stiff hem.
 */
export function supportHeight(cells: readonly Underside[], hipZ: number, thighReach: number): { under: number; lowest: number; hangs: boolean } | null {
  const lowest = restingHeight(cells.map(cell => cell.y))
  if (lowest === null) return null
  const pelvis = restingHeight(cells.filter(({ z }) => z >= hipZ - thighReach * 0.3 && z <= hipZ + thighReach * 0.25).map(cell => cell.y))
  return pelvis !== null && pelvis - lowest > HANGING ? { under: pelvis, lowest, hangs: true } : { under: lowest, lowest, hangs: false }
}

/** How far the thighs reach forward from the hip joint. */
export function thighReachOf(points: ArrayLike<number>, parts: ArrayLike<number>, hipZ: number): number {
  let kneeZ = -Infinity
  for (let i = 0; i < parts.length; i++) if (parts[i] === PART.THIGH) kneeZ = Math.max(kneeZ, points[i * 3 + 2])
  return Number.isFinite(kneeZ) ? Math.max(0.06, kneeZ - hipZ) : 0.12
}

export function fitSeat(body: SeatedBody): SeatFit | null {
  const { points, parts, hip } = body
  const n = parts.length
  if (!n || !Number.isFinite(hip.x + hip.y + hip.z)) return null

  let ground = Infinity
  for (let i = 0; i < n; i++) {
    const part = parts[i]
    if (part <= PART.FOOT) ground = Math.min(ground, points[i * 3 + 1])
  }
  if (!Number.isFinite(ground)) return null

  // What it sits on: pelvis and thighs behind the knees.
  const thighReach = thighReachOf(points, parts, hip.z)
  const sitFront = hip.z + thighReach * 0.7
  const undersides = new Undersides(hip)
  const across: number[] = []
  for (let i = 0; i < n; i++) {
    const part = parts[i]
    if (part !== PART.HIPS && part !== PART.THIGH && part !== PART.TORSO) continue
    const x = points[i * 3], y = points[i * 3 + 1], z = points[i * 3 + 2]
    if (z > sitFront || (part === PART.TORSO && y > hip.y)) continue
    undersides.add(x, y, z)
    if (y <= hip.y) across.push(Math.abs(x - hip.x))
  }
  const cells = undersides.list()
  const support = supportHeight(cells, hip.z, thighReach)
  if (support === null || !across.length) return null
  const { under } = support

  const raw = under - ground
  const top = clamp(raw, MIN_SEAT_TOP, MAX_SEAT_TOP)
  const shift = top - under
  across.sort((a, b) => a - b)
  const hipHalf = at(across, 0.97)

  // Heights below are above the ground, with the body where it will sit.
  let halfWidth = clamp(hipHalf + 0.012, 0.11, 0.55)
  const size = clamp((halfWidth * 2) / REFERENCE_WIDTH, 0.55, 1.45)
  const thick = SEAT_THICKNESS * size

  // Front edge: behind the calves that pass the seat, else a little short of the knees.
  let front = sitFront
  for (let i = 0; i < n; i++) {
    const part = parts[i]
    if (part !== PART.SHIN && part !== PART.FOOT) continue
    const y = points[i * 3 + 1] + shift
    if (y > top - 0.002 || y < top - thick) continue
    if (Math.abs(points[i * 3] - hip.x) > halfWidth) continue
    front = Math.min(front, points[i * 3 + 2] - 0.012)
  }
  // A stiff hem falling in front of the seat: the seat ends behind it.
  if (support.hangs) for (const { y, z } of cells) if (z > hip.z && y < under - 0.05) front = Math.min(front, z - 0.012)
  front = Math.max(front, hip.z + 0.05 * size)

  // Long arms hang beside the seat: it stays between them where it can.
  for (let i = 0; i < n; i++) {
    if (parts[i] !== PART.ARM) continue
    const y = points[i * 3 + 1] + shift, z = points[i * 3 + 2]
    if (y > top || y < top - thick || z > front || z < hip.z - 0.25 * size) continue
    halfWidth = Math.max(hipHalf * 0.72, Math.min(halfWidth, Math.abs(points[i * 3] - hip.x) - 0.01))
  }

  // The backrest: as tall as the back wants, as long as it can stand close behind it.
  const torso = Math.max(0.2, (body.neckY ?? hip.y + 0.5) + shift - top)
  const wanted = clamp(torso * 0.78, 0.2 * size, 0.85)
  const least = Math.min(wanted, Math.max(0.13, 0.2 * size))
  const steps = 8
  const heightAt = (k: number) => least + ((wanted - least) * k) / steps
  const need = new Array<number>(steps + 1).fill(Infinity)
  const columns = new Map<number, number>()
  const backHalf = clamp(halfWidth * 0.94, 0.1, 0.5)
  for (let i = 0; i < n; i++) {
    const part = parts[i]
    if (part === PART.SHIN || part === PART.FOOT) continue
    const x = points[i * 3] - hip.x, y = points[i * 3 + 1] + shift - top, z = points[i * 3 + 2]
    if (y < -thick || y > wanted + 0.03) continue
    if (part === PART.HIPS || part === PART.TORSO || (part === PART.THIGH && z < hip.z)) {
      const column = Math.round(x / CELL)
      columns.set(column, Math.min(columns.get(column) ?? Infinity, z))
    }
    if (Math.abs(x) > backHalf + 0.02) continue
    const across01 = Math.min(1, Math.abs(x) / backHalf)
    const plane = z + BACK_LEAN * Math.max(0, y) - BACK_WRAP * size * across01 * across01
    for (let k = steps; k >= 0 && y <= heightAt(k) + 0.03; k--) need[k] = Math.min(need[k], plane)
  }
  // Its own back, by strips across: a tail is a few strips far behind the rest, and no chair reaches around it.
  const strips = [...columns.values()].sort((a, b) => a - b)
  const core = strips.length ? at(strips, 0.5) : hip.z - 0.1 * size
  const base = Number.isFinite(need[0]) ? need[0] : core
  let backrest: SeatFit['backrest'] = null
  let back = core - 0.004
  if (core - base <= 0.09 + 0.05 * size) {
    let k = steps
    while (k > 0 && base - need[k] > 0.05 + 0.03 * size) k--
    backrest = { height: heightAt(k), halfWidth: backHalf }
    back = Math.min(need[k], base) - BACK_CLEARANCE
  }
  // Ribbons or a tail falling from the waist right down past the seat: a stool that ends in front of them.
  const hanging = hangingBehind(points, parts, hip, { halfWidth, shift, top, thick })
  if (hanging !== null && hanging + 0.012 > back && front - hanging > 0.2 * size) {
    backrest = null
    back = hanging + 0.012
  }
  if (front - back < 0.16 * size) back = front - 0.16 * size
  return { shift, x: hip.x, top, front, back, halfWidth, backrest, size }
}

/** The front-most z of something that hangs behind the hips through the height of the seat and well below it, or null. */
function hangingBehind(points: ArrayLike<number>, parts: ArrayLike<number>, hip: SeatedBody['hip'], seat: { halfWidth: number; shift: number; top: number; thick: number }): number | null {
  let frontMost = -Infinity, through = 0, below = 0
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (part !== PART.HIPS && part !== PART.TORSO && part !== PART.LOOSE) continue
    const y = points[i * 3 + 1] + seat.shift - seat.top, z = points[i * 3 + 2]
    if (y > 0 || z > hip.z - 0.05 || Math.abs(points[i * 3] - hip.x) > seat.halfWidth) continue
    if (y < -seat.thick - 0.05) below++
    else { through++; frontMost = Math.max(frontMost, z) }
  }
  return through >= 2 && below >= 3 ? frontMost : null
}

/** 0 standing, 1 seated: how far the hips are on their way down. */
export function seatedShare(hipY: number, standingHipY: number, seatedHipY: number): number {
  const way = standingHipY - seatedHipY
  if (!(way > 0.02)) return 1
  return clamp((standingHipY - hipY) / way, 0, 1)
}

/** The most a sitting body is moved to rest on the ground or the seat, metres. */
export const MAX_SIT_SHIFT = 0.7
const SIT_RATE = 9

/**
 * One frame towards `target`, for a sitting body. Not groundingStep: that one leaves a body alone whose soles are well
 * above the ground (a jump), and a seated body's soles often are.
 */
export function sitShiftStep(offset: number, target: number, dt: number): number {
  if (!Number.isFinite(target) || !(dt > 0)) return offset
  const to = clamp(target, -MAX_SIT_SHIFT, MAX_SIT_SHIFT)
  return offset + (to - offset) * Math.min(1, dt * SIT_RATE)
}
