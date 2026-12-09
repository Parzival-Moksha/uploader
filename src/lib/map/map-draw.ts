// The world from above, drawn in the forged frame. Wizard wires M, the close, and the walk.
// This file only paints, and returns where a click lands. A dot uses the colour of that agent's sign.
// The one who needs him is ringed and named, with a line from him. A portal carries its world's name.

import { FORGED, drawForgedPanel, fillGoldText, forgedBorder, forgedFont } from '@/lib/ui-kit/forged-canvas'

export const MAP_SIZE = { width: 1600, height: 1200 } as const

export interface MapAgent {
  id: string
  name: string
  x: number
  z: number
  /** The colour of the sign over this agent's head. */
  color: string
}

export interface MapPlace {
  id: string
  name: string
  x: number
  z: number
  kind: 'place' | 'portal'
}

export interface WorldMapState {
  title?: string
  you: { x: number; z: number; /** Radians from north (+z). 0 faces up the map. */ facing?: number }
  agents: MapAgent[]
  places: MapPlace[]
  /** The agent that needs him. */
  needsId?: string | null
  hover?: string | null
}

export interface MapHit { id: string; x: number; y: number; w: number; h: number }

export interface MapFrame { k: number; cx: number; cz: number }

const agentId = (id: string) => `agent:${id}`
const placeId = (id: string) => `place:${id}`

function finite(n: number): boolean {
  return Number.isFinite(n)
}

/** World metres to canvas pixels. +x is right. +z (north) is up. */
export function projectMap(frame: MapFrame, x: number, z: number): { x: number; y: number } {
  return { x: frame.cx + frame.k * x, y: frame.cz - frame.k * z }
}

/** The tip of his arrow. Facing 0 points north, up the canvas. */
export function mapYouTip(frame: MapFrame, you: WorldMapState['you'], length: number): { x: number; y: number } {
  const origin = projectMap(frame, finite(you.x) ? you.x : 0, finite(you.z) ? you.z : 0)
  const facing = finite(you.facing ?? 0) ? (you.facing ?? 0) : 0
  return { x: origin.x + Math.sin(facing) * length, y: origin.y - Math.cos(facing) * length }
}

function contentBox(width: number, height: number, u: number): { x: number; y: number; w: number; h: number } {
  const [top, right, bottom, left] = forgedBorder(u)
  const pad = 14 * u
  return {
    x: left + pad,
    y: top + pad * 0.6,
    w: width - left - right - pad * 2,
    h: height - top - bottom - pad * 1.2,
  }
}

function pointsOf(state: WorldMapState): Array<{ x: number; z: number }> {
  const out: Array<{ x: number; z: number }> = []
  if (finite(state.you.x) && finite(state.you.z)) out.push({ x: state.you.x, z: state.you.z })
  for (const agent of state.agents) if (finite(agent.x) && finite(agent.z)) out.push(agent)
  for (const place of state.places) if (finite(place.x) && finite(place.z)) out.push(place)
  return out
}

/** Fit every point into the map area, with a margin, and a floor so one point does not fill the page. */
export function fitMap(state: WorldMapState, area: { x: number; y: number; w: number; h: number }): MapFrame {
  const points = pointsOf(state)
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (const point of points) {
    minX = Math.min(minX, point.x)
    maxX = Math.max(maxX, point.x)
    minZ = Math.min(minZ, point.z)
    maxZ = Math.max(maxZ, point.z)
  }
  if (!points.length) { minX = -20; maxX = 20; minZ = -20; maxZ = 20 }
  const margin = 8
  minX -= margin
  maxX += margin
  minZ -= margin
  maxZ += margin
  if (maxX - minX < 24) { const mid = (minX + maxX) / 2; minX = mid - 12; maxX = mid + 12 }
  if (maxZ - minZ < 24) { const mid = (minZ + maxZ) / 2; minZ = mid - 12; maxZ = mid + 12 }
  const k = Math.min(area.w / (maxX - minX), area.h / (maxZ - minZ))
  return {
    k,
    cx: area.x + area.w / 2 - k * (minX + maxX) / 2,
    cz: area.y + area.h / 2 + k * (minZ + maxZ) / 2,
  }
}

function square(cx: number, cy: number, radius: number, id: string): MapHit {
  return { id, x: cx - radius, y: cy - radius, w: radius * 2, h: radius * 2 }
}

export interface MapLayout {
  frame: MapFrame
  area: { x: number; y: number; w: number; h: number }
  hits: MapHit[]
}

/** Where each dot and place sits. The same rectangles drawWorldMap returns. */
export function mapLayout(state: WorldMapState, width: number, height: number): MapLayout {
  const u = width / 800
  const box = contentBox(width, height, u)
  const area = { x: box.x, y: box.y + 58 * u, w: box.w, h: Math.max(40 * u, box.h - 96 * u) }
  const frame = fitMap(state, area)
  const hits: MapHit[] = []
  for (const place of state.places) {
    if (!finite(place.x) || !finite(place.z)) continue
    const at = projectMap(frame, place.x, place.z)
    const radius = (place.kind === 'portal' ? 16 : 10) * u
    hits.push(square(at.x, at.y, radius, placeId(place.id)))
  }
  for (const agent of state.agents) {
    if (!finite(agent.x) || !finite(agent.z)) continue
    const at = projectMap(frame, agent.x, agent.z)
    const radius = (agent.id === state.needsId ? 22 : 12) * u
    hits.push(square(at.x, at.y, radius, agentId(agent.id)))
  }
  return { frame, area, hits }
}

/** The pressable thing at a canvas point, or null. A later marker wins when two overlap. */
export function mapHitAt(hits: readonly MapHit[], x: number, y: number): string | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i]
    if (x >= hit.x && x < hit.x + hit.w && y >= hit.y && y < hit.y + hit.h) return hit.id
  }
  return null
}

function roundedGround(ctx: CanvasRenderingContext2D, area: { x: number; y: number; w: number; h: number }, u: number): void {
  const inset = 8 * u
  const x = area.x + inset
  const y = area.y + inset
  const w = area.w - inset * 2
  const h = area.h - inset * 2
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, 18 * u)
  ctx.fillStyle = 'rgba(120,92,58,0.28)'
  ctx.fill()
  ctx.strokeStyle = 'rgba(201,162,86,0.45)'
  ctx.lineWidth = Math.max(1, u)
  ctx.stroke()
}

/** Lines stay at least this many canvas pixels apart, and a span never draws more than the cap. */
export const GRID_MIN_PX = 28
export const GRID_LINE_CAP = 32

/** World-unit step. At least 10 m on a close map, wider when a far marker would pack the lines. */
export function gridStep(spanWorld: number, spanPx: number, minPx = GRID_MIN_PX, cap = GRID_LINE_CAP): number {
  const span = Math.max(Math.abs(spanWorld), 1)
  const px = Math.max(spanPx, 1)
  const raw = Math.max(10, (minPx * span) / px, span / Math.max(1, cap))
  const exp = 10 ** Math.floor(Math.log10(raw))
  const base = raw / exp
  const nice = base <= 1 ? 1 : base <= 2 ? 2 : base <= 5 ? 5 : 10
  return nice * exp
}

/** The grid values across [min, max], never more than cap. */
export function gridStops(min: number, max: number, step: number, cap = GRID_LINE_CAP): number[] {
  if (!(step > 0) || !Number.isFinite(min) || !Number.isFinite(max) || max < min) return []
  const start = Math.ceil(min / step - 1e-9) * step
  const stops: number[] = []
  for (let value = start; value <= max + step * 1e-6 && stops.length < cap; value += step) stops.push(value)
  return stops
}

export function mapGridStops(frame: MapFrame, area: { x: number; y: number; w: number; h: number }): { xs: number[]; zs: number[] } {
  const minX = (area.x - frame.cx) / frame.k
  const maxX = (area.x + area.w - frame.cx) / frame.k
  const maxZ = (frame.cz - area.y) / frame.k
  const minZ = (frame.cz - (area.y + area.h)) / frame.k
  return {
    xs: gridStops(minX, maxX, gridStep(maxX - minX, area.w)),
    zs: gridStops(minZ, maxZ, gridStep(maxZ - minZ, area.h)),
  }
}

function grid(ctx: CanvasRenderingContext2D, frame: MapFrame, area: { x: number; y: number; w: number; h: number }): void {
  const minX = (area.x - frame.cx) / frame.k
  const maxZ = (frame.cz - area.y) / frame.k
  const minZ = (frame.cz - (area.y + area.h)) / frame.k
  const { xs, zs } = mapGridStops(frame, area)
  ctx.save()
  ctx.beginPath()
  ctx.rect(area.x, area.y, area.w, area.h)
  ctx.clip()
  ctx.strokeStyle = 'rgba(241,220,168,0.12)'
  ctx.lineWidth = 1
  for (const x of xs) {
    const a = projectMap(frame, x, minZ)
    const b = projectMap(frame, x, maxZ)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  for (const z of zs) {
    const a = projectMap(frame, minX, z)
    const b = projectMap(frame, (area.x + area.w - frame.cx) / frame.k, z)
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
  }
  ctx.restore()
}

/** The Needs chip, flipped to the left when the right edge would cut it, and kept inside the map. */
export function needsChipRect(
  at: { x: number; y: number },
  labelWidth: number,
  u: number,
  area: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  const pad = 4 * u
  const w = Math.min(Math.max(24 * u, labelWidth + 16 * u), Math.max(24 * u, area.w - pad * 2))
  const h = 24 * u
  let x = at.x + 20 * u
  let y = at.y - 34 * u
  if (x + w > area.x + area.w - pad) x = at.x - 20 * u - w
  x = Math.min(Math.max(x, area.x + pad), area.x + area.w - pad - w)
  y = Math.min(Math.max(y, area.y + pad), area.y + area.h - pad - h)
  return { x, y, w, h }
}

function diamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.lineTo(x + r, y)
  ctx.lineTo(x, y + r)
  ctx.lineTo(x - r, y)
  ctx.closePath()
  ctx.fill()
}

function portalArch(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  ctx.arc(x, y, r, Math.PI, 0)
  ctx.moveTo(x - r, y)
  ctx.lineTo(x - r, y + r * 0.7)
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + r, y + r * 0.7)
  ctx.stroke()
}

function youArrow(ctx: CanvasRenderingContext2D, frame: MapFrame, you: WorldMapState['you'], u: number): void {
  const origin = projectMap(frame, finite(you.x) ? you.x : 0, finite(you.z) ? you.z : 0)
  const tip = mapYouTip(frame, you, 16 * u)
  const facing = finite(you.facing ?? 0) ? (you.facing ?? 0) : 0
  const back = 10 * u
  const left = { x: origin.x + Math.sin(facing + 2.4) * back, y: origin.y - Math.cos(facing + 2.4) * back }
  const right = { x: origin.x + Math.sin(facing - 2.4) * back, y: origin.y - Math.cos(facing - 2.4) * back }
  const notch = { x: origin.x - Math.sin(facing) * 4 * u, y: origin.y + Math.cos(facing) * 4 * u }
  ctx.beginPath()
  ctx.moveTo(tip.x, tip.y)
  ctx.lineTo(right.x, right.y)
  ctx.lineTo(notch.x, notch.y)
  ctx.lineTo(left.x, left.y)
  ctx.closePath()
  ctx.fillStyle = '#67e8f9'
  ctx.fill()
  ctx.lineWidth = Math.max(1, u)
  ctx.strokeStyle = '#08090d'
  ctx.stroke()
  ctx.font = forgedFont('plain', 12 * u)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  fillGoldText(ctx, 'YOU', origin.x, origin.y + 14 * u, u, '#cffafe')
}

/** Paints the map into ctx and returns the click targets. His own arrow is not one of them. */
export function drawWorldMap(ctx: CanvasRenderingContext2D, state: WorldMapState): { hits: MapHit[] } {
  const width = ctx.canvas.width
  const height = ctx.canvas.height
  const u = width / 800
  const layout = mapLayout(state, width, height)
  const { frame, area } = layout
  ctx.save()
  ctx.clearRect(0, 0, width, height)
  ctx.textBaseline = 'alphabetic'
  const box = drawForgedPanel(ctx, 0, 0, width, height, u, { wash: 0.9, tone: 'bronze' })
  ctx.textAlign = 'center'
  ctx.font = forgedFont('title', 28 * u)
  fillGoldText(ctx, (state.title || 'Map').toUpperCase(), width / 2, box.y + 28 * u, u)
  ctx.font = forgedFont('body', 16 * u, 600)
  fillGoldText(ctx, 'Click a dot or a place. You walk there.', width / 2, box.y + box.h - 8 * u, u, FORGED.body)

  roundedGround(ctx, area, u)
  grid(ctx, frame, area)

  ctx.save()
  ctx.beginPath()
  ctx.rect(area.x, area.y, area.w, area.h)
  ctx.clip()

  for (const place of state.places) {
    if (!finite(place.x) || !finite(place.z)) continue
    const at = projectMap(frame, place.x, place.z)
    if (/pool/i.test(place.name)) {
      const rx = 9 * frame.k
      const ry = 6 * frame.k
      ctx.beginPath()
      ctx.ellipse(at.x, at.y, Math.max(8 * u, rx), Math.max(6 * u, ry), 0, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(56,140,160,0.55)'
      ctx.fill()
      ctx.strokeStyle = 'rgba(120,210,220,0.7)'
      ctx.lineWidth = Math.max(1, u)
      ctx.stroke()
    }
    if (place.kind === 'portal') {
      ctx.strokeStyle = '#c4a0ff'
      ctx.lineWidth = 3 * u
      portalArch(ctx, at.x, at.y, 12 * u)
      ctx.font = forgedFont('plain', 13 * u)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      fillGoldText(ctx, place.name, at.x, at.y - 18 * u, u, '#d8c4ff')
    } else {
      ctx.fillStyle = 'rgba(241,220,168,0.7)'
      diamond(ctx, at.x, at.y, 5 * u)
      ctx.font = forgedFont('body', 15 * u, 600)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      fillGoldText(ctx, place.name, at.x, at.y - 8 * u, u, 'rgba(241,230,205,0.85)')
    }
  }

  const youAt = projectMap(frame, finite(state.you.x) ? state.you.x : 0, finite(state.you.z) ? state.you.z : 0)
  const needs = state.agents.find(agent => agent.id === state.needsId && finite(agent.x) && finite(agent.z))
  if (needs) {
    const at = projectMap(frame, needs.x, needs.z)
    ctx.save()
    ctx.setLineDash([8 * u, 6 * u])
    ctx.strokeStyle = 'rgba(245,158,11,0.9)'
    ctx.lineWidth = 2 * u
    ctx.beginPath()
    ctx.moveTo(youAt.x, youAt.y)
    ctx.lineTo(at.x, at.y)
    ctx.stroke()
    ctx.restore()
  }

  for (const agent of state.agents) {
    if (!finite(agent.x) || !finite(agent.z)) continue
    const at = projectMap(frame, agent.x, agent.z)
    const needsThis = agent.id === state.needsId
    const radius = (needsThis ? 8 : 6) * u
    if (needsThis) {
      ctx.beginPath()
      ctx.arc(at.x, at.y, 16 * u, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(245,158,11,0.45)'
      ctx.lineWidth = 3 * u
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(at.x, at.y, 11 * u, 0, Math.PI * 2)
      ctx.strokeStyle = '#f59e0b'
      ctx.lineWidth = 2 * u
      ctx.stroke()
    }
    ctx.beginPath()
    ctx.arc(at.x, at.y, radius, 0, Math.PI * 2)
    ctx.fillStyle = agent.color || FORGED.gold
    ctx.fill()
    ctx.lineWidth = Math.max(1, u)
    ctx.strokeStyle = state.hover === agentId(agent.id) ? '#fff3cf' : '#14100c'
    ctx.stroke()
    if (needsThis) {
      const label = `${agent.name} needs you`
      ctx.font = forgedFont('plain', 14 * u)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      const chip = needsChipRect(at, ctx.measureText(label).width, u, area)
      ctx.fillStyle = '#f59e0b'
      ctx.beginPath()
      ctx.roundRect(chip.x, chip.y, chip.w, chip.h, 6 * u)
      ctx.fill()
      ctx.save()
      ctx.beginPath()
      ctx.rect(chip.x, chip.y, chip.w, chip.h)
      ctx.clip()
      ctx.fillStyle = '#1b1410'
      ctx.fillText(label, chip.x + 8 * u, chip.y + chip.h / 2)
      ctx.restore()
    }
  }

  youArrow(ctx, frame, state.you, u)
  ctx.restore()

  ctx.font = forgedFont('title', 16 * u)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  fillGoldText(ctx, 'N', area.x + area.w - 18 * u, area.y + 16 * u, u)
  ctx.strokeStyle = 'rgba(241,220,168,0.7)'
  ctx.lineWidth = Math.max(1, u)
  ctx.beginPath()
  ctx.moveTo(area.x + area.w - 18 * u, area.y + 20 * u)
  ctx.lineTo(area.x + area.w - 18 * u, area.y + 34 * u)
  ctx.stroke()
  ctx.restore()
  return { hits: layout.hits }
}
