import { matchesControl } from '@/lib/controls/keybindings'
// ░▒▓ ACADEMY SKILL MAP — the skill tree as a board you drag and zoom, laid over the world ▓▒░
// Pure: where each skill stands on the board, which lines join them, which node the pointer is on,
// what the keys mean. No DOM, no three.js (VillageAcademyMap.tsx draws it).
//
// The board is a wheel. The tier-0 skills (the core) sit in the middle; every lane is a slice of the
// wheel, every tier a ring, so a skill stands further out the later it comes. Units are "node
// widths-ish" (a node with its label is about 2.7 wide), y up.

import type { AcademyLane, AcademySkill } from './village-academy'

export const ACADEMY_MAP = {
  /** Room a node with its label takes along a ring. */
  footprint: 2.7,
  /** The core ring is never tighter than this. */
  coreRadius: 1.75,
  /** From the core ring to the first ring, and between rings. */
  firstGap: 4.0,
  ringGap: 4.0,
  /** A small tree (no slice is crowded) stands closer together. */
  compactFirstGap: 3.3,
  compactRingGap: 3.1,
  /** A crowded slice puts every second node this far further out. */
  stagger: 1.7,
  /** The least a slice gets, and the air between slices, in radians. */
  minSlice: 0.2,
  slicePad: 0.07,
  /** The pointer is "on" a node within this distance of its centre. */
  hitRadius: 1.05,
  /** How far the lane names stand beyond the last ring. */
  laneLabelGap: 3.0,
  /** A wide window: the wheel drawn as an oval, this much wider and flatter. */
  stretchX: 1,
  stretchY: 1,
  /** No two skills closer than this: crowded ones move apart into the empty board around them (0: as the rings put them). */
  apart: 0,
}

/** Every lane name is printed at one size; half of one's width on the board, at the most. */
export const LANE_NAME_SIZE = 1.15
export function laneNameHalfWidth(name: string): number {
  return Math.min(3.7, name.length * 0.365)
}

/** The full tree: a little flatter than round (windows are wide), and the skills spread over the whole board, so each is as big as it can be. */
export const FULL_MAP_ROOM = { stagger: 2, firstGap: 4.6, ringGap: 3.2, stretchX: 0.9, stretchY: 0.8, apart: 3.4, perLaneLabel: true } as const
/** The same tree on an upright phone: tall instead of wide, which makes every skill half as big again there. */
export const FULL_MAP_PHONE_ROOM = { ...FULL_MAP_ROOM, stretchX: 0.6, stretchY: 0.9, apart: 3.8 } as const

export interface AcademyMapNode {
  id: string
  x: number
  y: number
  tier: number
  lane: string
}

export interface AcademyMapLane {
  id: string
  name: string
  /** The middle of its slice, radians, 0 = +x, counter-clockwise. */
  angle: number
  /** Where its name stands. */
  x: number
  y: number
}

export interface AcademyMapEdge {
  from: string
  to: string
  /** `need`: a real requirement. `branch`: a skill that needs nothing, tied to the branch it grows from. */
  kind: 'need' | 'branch'
}

export interface AcademyMapLayout {
  nodes: AcademyMapNode[]
  lanes: AcademyMapLane[]
  edges: AcademyMapEdge[]
  /** Ring radii, the core ring first (before the stretch). */
  rings: number[]
  stretch: { x: number; y: number }
  /** Zoomed out, a skill may be drawn this much bigger before it touches its nearest neighbour. */
  grow: number
  /** Everything fits in a circle of this radius. */
  radius: number
}

/** Push crowded skills apart, a little at a time, inside the box they already fill. The same skills always end the same. */
function spread(nodes: AcademyMapNode[], apart: number): void {
  const wide = Math.max(...nodes.map(node => Math.abs(node.x)))
  const high = Math.max(...nodes.map(node => Math.abs(node.y)))
  for (let step = 0; step < 400; step += 1) {
    let moved = false
    for (let i = 0; i < nodes.length; i += 1) for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i], b = nodes[j]
      const dx = b.x - a.x, dy = b.y - a.y
      const distance = Math.hypot(dx, dy)
      if (distance >= apart) continue
      const push = (apart - distance) / 2 + 0.001
      const ux = distance > 0.001 ? dx / distance : 1, uy = distance > 0.001 ? dy / distance : 0
      a.x = clampTo(a.x - ux * push, wide); a.y = clampTo(a.y - uy * push, high)
      b.x = clampTo(b.x + ux * push, wide); b.y = clampTo(b.y + uy * push, high)
      moved = true
    }
    if (!moved) break
  }
  for (const node of nodes) { node.x = round(node.x); node.y = round(node.y) }
}
const clampTo = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value))

/**
 * Lay the skills out on the wheel. Stable: the same skills always land in the same places, and a
 * skill's place does not depend on anyone's progress. `room`: other distances than the usual ones.
 */
export function layoutAcademyMap(
  skills: AcademySkill[],
  lanes: AcademyLane[],
  room: Partial<typeof ACADEMY_MAP> & { perLaneLabel?: boolean } = {},
): AcademyMapLayout {
  const M = { ...ACADEMY_MAP, ...room }
  const sorted = [...skills].sort((a, b) => a.order - b.order)
  const tiers = [...new Set(sorted.map(skill => skill.tier))].sort((a, b) => a - b)
  const coreTier = tiers[0] ?? 0
  const core = sorted.filter(skill => skill.tier === coreTier)
  const outer = sorted.filter(skill => skill.tier !== coreTier)
  const outerTiers = tiers.slice(1)
  const laneIds = lanes.map(lane => lane.id).filter(id => outer.some(skill => skill.lane === id))
  for (const skill of outer) if (!laneIds.includes(skill.lane)) laneIds.push(skill.lane)

  const coreRadius = core.length <= 1 ? 0 : Math.max(M.coreRadius, (core.length * M.footprint) / (2 * Math.PI))
  let gaps = { first: M.firstGap, ring: M.ringGap }
  let baseRing = (index: number) => coreRadius + gaps.first + index * gaps.ring

  // A slice is as wide as its most crowded ring needs (two staggered rows from two nodes up).
  const cell = (lane: string, tier: number) => outer.filter(skill => skill.lane === lane && skill.tier === tier)
  const slots = (count: number) => (count >= 2 ? Math.ceil(count / 2) : count)
  const want = laneIds.map(lane => {
    let angle = M.minSlice
    outerTiers.forEach((tier, index) => {
      const count = cell(lane, tier).length
      if (count) angle = Math.max(angle, (slots(count) * M.footprint) / baseRing(index))
    })
    return angle + M.slicePad
  })
  const total = want.reduce((sum, angle) => sum + angle, 0)
  // Plenty of room around the wheel: pull the rings in (as long as it still fits one turn).
  if (total < Math.PI * 1.2) {
    gaps = { first: M.compactFirstGap, ring: M.compactRingGap }
    baseRing = (index: number) => coreRadius + gaps.first + index * gaps.ring
  }
  // Too much for one turn: the whole wheel grows. Room to spare: the slices share it.
  const grow = total > 2 * Math.PI ? total / (2 * Math.PI) : 1
  const slices = want.map(angle => (total > 0 ? (angle / total) * 2 * Math.PI : 0))
  const ring = (index: number) => baseRing(index) * grow

  const nodes: AcademyMapNode[] = []
  core.forEach((skill, index) => {
    const angle = Math.PI / 2 - (index * 2 * Math.PI) / Math.max(1, core.length)
    nodes.push({ id: skill.id, x: round(Math.cos(angle) * coreRadius * M.stretchX), y: round(Math.sin(angle) * coreRadius * M.stretchY), tier: skill.tier, lane: skill.lane })
  })

  // Slices run clockwise from the top, the first lane straddling "up".
  const mapLanes: AcademyMapLane[] = []
  const ends: number[] = []
  let cursor = Math.PI / 2 + (slices[0] || 0) / 2
  const lastRing = outerTiers.length ? ring(outerTiers.length - 1) + M.stagger / 2 : coreRadius
  laneIds.forEach((lane, laneIndex) => {
    const slice = slices[laneIndex]
    const middle = cursor - slice / 2
    cursor -= slice
    let laneMaxRadius = coreRadius
    outerTiers.forEach((tier, tierIndex) => {
      const here = cell(lane, tier)
      if (!here.length) return
      // One row when the slice has the room (a small tree), two staggered rows when it is crowded.
      const staggered = here.length >= 2 && here.length * M.footprint > (slice - M.slicePad) * ring(tierIndex)
      const perRow = staggered ? slots(here.length) : here.length
      here.forEach((skill, index) => {
        const row = staggered ? index % 2 : 0
        const slot = staggered ? Math.floor(index / 2) : index
        const inRow = staggered ? (row === 0 ? Math.ceil(here.length / 2) : Math.floor(here.length / 2)) : here.length
        const radius = ring(tierIndex) + (staggered ? (row === 0 ? -M.stagger / 2 : M.stagger / 2) : 0)
        if (radius > laneMaxRadius) laneMaxRadius = radius
        // Spread over the slice, never wider apart than it needs to breathe.
        const step = Math.min((slice - M.slicePad) / Math.max(1, perRow), (M.footprint * 2.1) / radius)
        const offset = (slot - (inRow - 1) / 2) * step + (staggered && row === 1 && inRow === perRow ? step / 2 : 0)
        const angle = middle - offset
        nodes.push({ id: skill.id, x: round(Math.cos(angle) * radius * M.stretchX), y: round(Math.sin(angle) * radius * M.stretchY), tier: skill.tier, lane: skill.lane })
      })
    })
    const name = lanes.find(item => item.id === lane)?.name || lane
    // A name beside the wheel lies along its own ray: a long one starts beyond the last skill, not on it.
    mapLanes.push({ id: lane, name, angle: middle, x: 0, y: 0 })
    ends.push(room.perLaneLabel ? laneMaxRadius : lastRing)
  })
  if (M.apart > 0) spread(nodes, M.apart)
  mapLanes.forEach((lane, index) => {
    const along = { x: Math.cos(lane.angle) * M.stretchX, y: Math.sin(lane.angle) * M.stretchY }
    const size = Math.max(0.001, Math.hypot(along.x, along.y))
    const ux = along.x / size, uy = along.y / size
    const half = laneNameHalfWidth(lane.name)
    const reach = Math.abs(ux) * half + Math.abs(uy) * 0.6 + 1.2
    let out = ends[index] * size
    if (M.apart > 0) {
      // Where its skills really end now, and then on until the name lies on nobody.
      out = Math.max(...nodes.filter(node => node.lane === lane.id && node.tier !== coreTier).map(node => node.x * ux + node.y * uy))
      const room = M.apart / 2 + 0.1
      const covered = (at: number) => nodes.some(node => Math.abs(node.x - ux * at) < half + room && Math.abs(node.y - uy * at) < 0.6 + room)
        || mapLanes.some((other, place) => place < index && Math.abs(other.x - ux * at) < half + laneNameHalfWidth(other.name) + 0.3 && Math.abs(other.y - uy * at) < 1.4)
      for (let step = 0; step < 60 && covered(out); step += 1) out += 0.2
      lane.x = round(ux * out)
      lane.y = round(uy * out)
      return
    }
    lane.x = round(ux * (out + Math.max(M.laneLabelGap, reach)))
    lane.y = round(uy * (out + Math.max(M.laneLabelGap, reach)))
  })

  // Lines: every need; and a skill that needs nothing grows from the nearest skill one step in
  // (its own lane first), so the whole tree hangs together from the core.
  const at = new Map(nodes.map(node => [node.id, node]))
  const edges: AcademyMapEdge[] = []
  for (const skill of sorted) {
    const node = at.get(skill.id)
    if (!node) continue
    const needs = skill.needs.filter(id => at.has(id))
    for (const id of needs) edges.push({ from: id, to: skill.id, kind: 'need' })
    if (needs.length || skill.tier === coreTier) continue
    const inner = nodes.filter(other => other.tier < node.tier)
    const sameLane = inner.filter(other => other.lane === node.lane)
    const pool = sameLane.length ? sameLane : inner.filter(other => other.tier === coreTier)
    let best: AcademyMapNode | null = null
    let bestDistance = Infinity
    for (const other of pool) {
      const distance = Math.hypot(other.x - node.x, other.y - node.y)
      if (distance < bestDistance) {
        best = other
        bestDistance = distance
      }
    }
    if (best) edges.push({ from: best.id, to: skill.id, kind: 'branch' })
  }

  const radius = Math.max(coreRadius, ...nodes.map(node => Math.hypot(node.x, node.y)), ...mapLanes.map(lane => Math.hypot(lane.x, lane.y))) + M.footprint
  return { nodes, lanes: mapLanes, edges, rings: [coreRadius, ...outerTiers.map((_, index) => round(ring(index)))], stretch: { x: M.stretchX, y: M.stretchY }, grow: M.apart > 0 ? round(Math.max(1, M.apart / 1.6)) : 1.4, radius: round(radius) }
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/** The node under a point of the board, if any: the nearest within reach. */
export function pickMapNode(nodes: AcademyMapNode[], x: number, y: number, reach = ACADEMY_MAP.hitRadius): string | null {
  let best: string | null = null
  let bestDistance = reach
  for (const node of nodes) {
    const distance = Math.hypot(node.x - x, node.y - y)
    if (distance <= bestDistance) {
      best = node.id
      bestDistance = distance
    }
  }
  return best
}

// ─── the view: pan and zoom ─────────────────────────────────────────────────

export interface AcademyMapView {
  /** The board point in the middle of the screen. */
  x: number
  y: number
  /** Board units across the screen's height. */
  span: number
}

export const ACADEMY_MAP_ZOOM = { min: 9, wheel: 0.0014 }

/** A zoom at which names can be read: what the map opens on when the whole board is bigger than that. */
export const ACADEMY_MAP_OPEN_SPAN = 30

/** How the map opens: on the core, close enough to read; a small board whole. */
export function openMapView(radius: number): AcademyMapView {
  const whole = fitMapView(radius)
  return { ...whole, span: Math.min(whole.span, ACADEMY_MAP_OPEN_SPAN) }
}

/** The whole board, with a margin. */
export function fitMapView(radius: number): AcademyMapView {
  return { x: 0, y: 0, span: Math.max(ACADEMY_MAP_ZOOM.min, radius * 2.1) }
}

export interface AcademyMapInsets {
  left: number
  top: number
  right: number
  bottom: number
}

/** Frame a set of nodes cleanly inside the unobstructed part of the canvas (e.g. right of the agent list). */
export function frameMapNodes(
  layout: Pick<AcademyMapLayout, 'nodes' | 'radius'>,
  nodeIds: readonly string[] | null,
  canvas: { width: number; height: number },
  insets: Partial<AcademyMapInsets> = {},
  options: { pad?: number; maxSpan?: number; minSpan?: number } = {},
): AcademyMapView {
  const width = Math.max(1, canvas.width)
  const height = Math.max(1, canvas.height)
  const left = Math.max(0, insets.left || 0)
  const top = Math.max(0, insets.top || 0)
  const right = Math.max(0, insets.right || 0)
  const bottom = Math.max(0, insets.bottom || 0)
  const freeW = Math.max(120, width - left - right)
  const freeH = Math.max(120, height - top - bottom)

  const wanted = nodeIds && nodeIds.length ? new Set(nodeIds) : null
  const picked = wanted ? layout.nodes.filter(node => wanted.has(node.id)) : layout.nodes
  const pool = picked.length ? picked : layout.nodes
  if (!pool.length) return fitMapView(layout.radius)

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const node of pool) {
    if (node.x < minX) minX = node.x
    if (node.x > maxX) maxX = node.x
    if (node.y < minY) minY = node.y
    if (node.y > maxY) maxY = node.y
  }
  const pad = options.pad ?? 2.4
  const fx = (minX + maxX) / 2
  const fy = (minY + maxY) / 2
  const boxW = Math.max(4, maxX - minX + pad * 2)
  const boxH = Math.max(4, maxY - minY + pad * 2)

  let span = Math.max(options.minSpan ?? ACADEMY_MAP_ZOOM.min, boxW * (height / freeW), boxH * (height / freeH))
  if (typeof options.maxSpan === 'number') span = Math.min(span, options.maxSpan)

  const shiftPxX = left + freeW / 2 - width / 2
  const shiftPxY = top + freeH / 2 - height / 2
  const unitsPerPx = span / height
  return clampMapView(
    {
      x: fx - shiftPxX * unitsPerPx,
      y: fy + shiftPxY * unitsPerPx,
      span,
    },
    layout.radius,
  )
}

/** Frame the whole wheel — skills and outer lane names — cleanly inside the unobstructed part of the canvas. */
export function fitMapViewInRect(
  layout: Pick<AcademyMapLayout, 'nodes' | 'radius'> & { lanes?: ReadonlyArray<Pick<AcademyMapLane, 'x' | 'y'> & { name?: string }> },
  canvas: { width: number; height: number },
  insets: Partial<AcademyMapInsets> = {},
): AcademyMapView {
  const width = Math.max(1, canvas.width)
  const height = Math.max(1, canvas.height)
  const left = Math.max(0, insets.left || 0)
  const top = Math.max(0, insets.top || 0)
  const right = Math.max(0, insets.right || 0)
  const bottom = Math.max(0, insets.bottom || 0)
  const freeW = Math.max(120, width - left - right)
  const freeH = Math.max(120, height - top - bottom)
  if (!layout.nodes.length) return fitMapView(layout.radius)

  const nodePad = 1.45
  const laneHalfH = 1.15
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const node of layout.nodes) {
    if (node.x - nodePad < minX) minX = node.x - nodePad
    if (node.x + nodePad > maxX) maxX = node.x + nodePad
    if (node.y - nodePad < minY) minY = node.y - nodePad
    if (node.y + nodePad > maxY) maxY = node.y + nodePad
  }
  if (layout.lanes) {
    for (const lane of layout.lanes) {
      const laneHalfW = Math.max(2.7, laneNameHalfWidth(lane.name || '') + 0.1)
      if (lane.x - laneHalfW < minX) minX = lane.x - laneHalfW
      if (lane.x + laneHalfW > maxX) maxX = lane.x + laneHalfW
      if (lane.y - laneHalfH < minY) minY = lane.y - laneHalfH
      if (lane.y + laneHalfH > maxY) maxY = lane.y + laneHalfH
    }
  }
  const fx = (minX + maxX) / 2
  const fy = (minY + maxY) / 2
  const boxW = Math.max(4, maxX - minX)
  const boxH = Math.max(4, maxY - minY)
  const span = Math.max(ACADEMY_MAP_ZOOM.min, boxW * (height / freeW), boxH * (height / freeH))
  const shiftPxX = left + freeW / 2 - width / 2
  const shiftPxY = top + freeH / 2 - height / 2
  const unitsPerPx = span / height
  return clampMapView(
    {
      x: fx - shiftPxX * unitsPerPx,
      y: fy + shiftPxY * unitsPerPx,
      span,
    },
    layout.radius,
    Math.max(layout.radius * 2.6, span),
  )
}

/** Keep the view on the board: zoom between "a handful of nodes" and "everything", the centre within the wheel. */
export function clampMapView(view: AcademyMapView, radius: number, maxSpan?: number): AcademyMapView {
  const ceiling = Math.max(ACADEMY_MAP_ZOOM.min, maxSpan ?? radius * 2.6)
  const span = Math.min(Math.max(view.span, ACADEMY_MAP_ZOOM.min), ceiling)
  const reach = Math.hypot(view.x, view.y)
  const scale = reach > radius ? radius / reach : 1
  return { x: view.x * scale, y: view.y * scale, span }
}

/**
 * Normalized zoom anchor `(px, py)` (relative to canvas center, divided by canvas height, y up)
 * for the middle of the unobstructed inset rect, so `+` and `−` keep what is centered in view centered.
 */
export function zoomAnchorForInsets(
  canvas: { width: number; height: number },
  insets: Partial<AcademyMapInsets> = {},
): { px: number; py: number } {
  const width = Math.max(1, canvas.width)
  const height = Math.max(1, canvas.height)
  const left = Math.max(0, insets.left || 0)
  const top = Math.max(0, insets.top || 0)
  const right = Math.max(0, insets.right || 0)
  const bottom = Math.max(0, insets.bottom || 0)
  const freeW = Math.max(1, width - left - right)
  const freeH = Math.max(1, height - top - bottom)
  return {
    px: (left + freeW / 2 - width / 2) / height,
    py: -(top + freeH / 2 - height / 2) / height,
  }
}

/**
 * Wheel: zoom by `delta` (pixels of scroll, down = out) keeping the board point under the pointer
 * where it is. `px`, `py`: the pointer from the screen's middle, as a share of its height (y up).
 */
export function zoomMapView(view: AcademyMapView, delta: number, px: number, py: number, radius: number, maxSpan?: number): AcademyMapView {
  const ceiling = Math.max(radius * 2.6, view.span, maxSpan ?? 0)
  const span = clampMapView({ ...view, span: view.span * Math.exp(delta * ACADEMY_MAP_ZOOM.wheel) }, radius, ceiling).span
  const bx = view.x + px * view.span
  const by = view.y + py * view.span
  return clampMapView({ x: bx - px * span, y: by - py * span, span }, radius, ceiling)
}

/** Two fingers on the board, as shares of its height from the middle (y up): their midpoint and the gap between them. */
export interface AcademyMapPinch {
  x: number
  y: number
  gap: number
}

/** Pinch: the board point that was between the fingers stays between them, and the board grows with the gap. */
export function pinchMapView(view: AcademyMapView, from: AcademyMapPinch, to: AcademyMapPinch, radius: number, maxSpan?: number): AcademyMapView {
  const ceiling = Math.max(radius * 2.6, view.span, maxSpan ?? 0)
  const ratio = Math.max(0.001, from.gap) / Math.max(0.001, to.gap)
  const span = clampMapView({ ...view, span: view.span * ratio }, radius, ceiling).span
  return clampMapView({ x: view.x + from.x * view.span - to.x * span, y: view.y + from.y * view.span - to.y * span, span }, radius, ceiling)
}

/** The same place on a canvas of another height (a phone was turned): `pxPerUnit` is the size the visitor chose. */
export function resizeMapView(view: AcademyMapView, pxPerUnit: number, height: number, radius: number, maxSpan?: number): AcademyMapView {
  if (!(pxPerUnit > 0) || !(height > 0)) return view
  const ceiling = Math.max(radius * 2.6, view.span, maxSpan ?? 0)
  return clampMapView({ ...view, span: height / pxPerUnit }, radius, ceiling)
}

// ─── labels ─────────────────────────────────────────────────────────────────

export interface AcademyMapLabel {
  x: number
  y: number
  /** Higher keeps its name when two want the same place. */
  rank: number
  /** A faint node: its name gives way, and it may be covered. */
  dim: boolean
}

export interface AcademyMapLabelBox {
  width: number
  height: number
  /** From the node's centre down to the label's centre. */
  drop: number
  /** Half the width of a node's face. */
  face: number
  /** How much two may touch before one gives way. */
  slack: number
}

/**
 * Which names to leave out so that none covers a lit node or another name. `size`: how much bigger
 * than their place the nodes are drawn (far out they grow). Returns the indexes that lose their name.
 */
export function crowdedMapLabels(labels: readonly AcademyMapLabel[], size: number, box: AcademyMapLabelBox): Set<number> {
  const hidden = new Set<number>()
  const kept: number[] = []
  const halfW = (box.width / 2) * size
  const halfH = (box.height / 2) * size
  const face = box.face * size
  const drop = box.drop * size
  const order = labels.map((_, index) => index).sort((a, b) => labels[b].rank - labels[a].rank || a - b)
  for (const index of order) {
    const label = labels[index]
    const y = label.y - drop
    const onFace = labels.some((other, at) =>
      at !== index && !other.dim && Math.abs(other.x - label.x) < halfW + face - box.slack && Math.abs(other.y - y) < halfH + face - box.slack)
    const onName = kept.some(at =>
      Math.abs(labels[at].x - label.x) < halfW * 2 - box.slack && Math.abs(labels[at].y - drop - y) < halfH * 2 - box.slack)
    if (onFace || onName) hidden.add(index)
    else kept.push(index)
  }
  return hidden
}

/** Smallest rendered letter height (CSS px) at which an inline skill name plate is drawn on the wheel. */
export const ACADEMY_MAP_MIN_NAME_PX = 11
/** Default inline label font height in board units (LABEL.height * 0.45). */
export const ACADEMY_MAP_LABEL_FONT_UNITS = 0.315

/** Rendered letter height (CSS px) of a node's inline name plate at the current zoom and node scale. */
export function mapLabelFontPx(
  pxPerUnit: number,
  zoomGrow: number,
  nodeScale = 1,
  fontUnits = ACADEMY_MAP_LABEL_FONT_UNITS,
): number {
  return Math.max(0, pxPerUnit) * Math.max(0, zoomGrow) * Math.max(0, nodeScale) * Math.max(0, fontUnits)
}

export interface MapCalloutRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Place a readable screen-space callout pill next to a node's screen anchor, clamped strictly inside
 * the unobstructed canvas bounds and flipped above/below to avoid covering an already-placed callout.
 */
export function placeMapCallout(
  anchor: { x: number; y: number; faceRadiusPx: number },
  size: { width: number; height: number },
  bounds: { left: number; top: number; right: number; bottom: number },
  avoid: ReadonlyArray<MapCalloutRect> = [],
): MapCalloutRect {
  const pad = 6
  const gap = Math.max(6, Math.round(anchor.faceRadiusPx + 6))
  const w = Math.max(1, size.width)
  const h = Math.max(1, size.height)
  const minX = bounds.left + pad
  const maxX = Math.max(minX, bounds.right - pad - w)
  const minY = bounds.top + pad
  const maxY = Math.max(minY, bounds.bottom - pad - h)
  const clampX = (v: number) => Math.max(minX, Math.min(maxX, v))
  const clampY = (v: number) => Math.max(minY, Math.min(maxY, v))
  const hits = (r: MapCalloutRect) =>
    avoid.some(
      other =>
        r.x < other.x + other.width + 4
        && r.x + r.width + 4 > other.x
        && r.y < other.y + other.height + 4
        && r.y + r.height + 4 > other.y,
    )

  const below: MapCalloutRect = { x: clampX(anchor.x - w / 2), y: anchor.y + gap, width: w, height: h }
  const above: MapCalloutRect = { x: clampX(anchor.x - w / 2), y: anchor.y - gap - h, width: w, height: h }
  const belowFits = below.y <= maxY
  const aboveFits = above.y >= minY

  const candidates: MapCalloutRect[] = []
  if (belowFits) candidates.push(below)
  if (aboveFits) candidates.push(above)
  for (const candidate of candidates) {
    if (!hits(candidate)) return candidate
  }
  const fallback = belowFits ? below : aboveFits ? above : { x: clampX(anchor.x - w / 2), y: clampY(anchor.y + gap), width: w, height: h }
  return { ...fallback, x: clampX(fallback.x), y: clampY(fallback.y) }
}

/**
 * Place a persistent side callout (e.g. the chosen agent's NEXT skill) strictly in the empty room
 * beside the rendered wheel so it never covers any skill or lane heading. Returns null when no
 * unobstructed side margin fits (e.g. phones or deep zoom — the glowing ring alone marks the skill).
 */
export function placeSideCallout(
  anchor: { x: number; y: number },
  wheelBounds: { minX: number; maxX: number; minY: number; maxY: number },
  size: { width: number; height: number },
  freeBounds: { left: number; top: number; right: number; bottom: number },
): (MapCalloutRect & { side: 'right' | 'left' }) | null {
  const pad = 10
  const gap = 14
  const w = Math.max(1, size.width)
  const h = Math.max(1, size.height)
  const minY = freeBounds.top + pad
  const maxY = Math.max(minY, freeBounds.bottom - pad - h)
  const y = Math.max(minY, Math.min(maxY, anchor.y - h / 2))

  // Prefer the empty room to the right of the wheel; fall back to empty room on the left if wider.
  const rightMinX = wheelBounds.maxX + gap
  const rightAvail = freeBounds.right - pad - rightMinX
  const leftMaxX = wheelBounds.minX - gap
  const leftAvail = leftMaxX - (freeBounds.left + pad)

  if (rightAvail >= w) {
    const x = Math.min(freeBounds.right - pad - w, rightMinX + Math.min(18, (rightAvail - w) * 0.25))
    return { x, y, width: w, height: h, side: 'right' }
  }
  if (leftAvail >= w) {
    const x = Math.max(freeBounds.left + pad, leftMaxX - w - Math.min(18, (leftAvail - w) * 0.25))
    return { x, y, width: w, height: h, side: 'left' }
  }
  return null
}

/** Board-unit distance from a node face center to the top edge of its key-dot row (FACE/2 + LABEL.gap - keyDotTop). */
export const ACADEMY_MAP_KEY_DOT_TOP_UNITS = 0.833

/**
 * Outer pixel radius for the glowing NEXT skill ring.
 * Zoomed out (plate hidden): generous halo around the node face.
 * Zoomed in (plate & key dots visible): hugs the face strictly above the key-dot row so it never covers dots or plate.
 */
export function nextSkillRingRadiusPx(unitPx: number, plateVisible: boolean, pulse = 0): number {
  const clampedPulse = Math.max(0, Math.min(1, pulse))
  if (!plateVisible) {
    return Math.max(12, Math.round(0.72 * unitPx + 5 + clampedPulse * 2.5))
  }
  const desired = 0.74 * unitPx + 3 + clampedPulse * 1.5
  const maxAboveDots = Math.floor(ACADEMY_MAP_KEY_DOT_TOP_UNITS * unitPx - 2)
  return Math.max(12, Math.min(Math.round(desired), maxAboveDots))
}

// ─── looks ──────────────────────────────────────────────────────────────────

/** How a lane's nodes are cut and patterned: a frame with this many corners (0: round) and one of the face patterns. */
export const ACADEMY_MAP_PATTERNS = ['rings', 'rays', 'dots', 'stripes', 'cells', 'waves', 'chevrons'] as const
export type AcademyMapPattern = typeof ACADEMY_MAP_PATTERNS[number]
const FRAMES = [0, 6, 8, 4, 5]

export function academyLaneLook(laneIndex: number): { corners: number; pattern: AcademyMapPattern } {
  const index = Math.max(0, Math.floor(laneIndex))
  return { corners: FRAMES[index % FRAMES.length], pattern: ACADEMY_MAP_PATTERNS[index % ACADEMY_MAP_PATTERNS.length] }
}

// ─── keys ───────────────────────────────────────────────────────────────────

export const ACADEMY_MAP_KEY = 'KeyK'

export interface AcademyMapKeyContext {
  code: string
  ctrl: boolean
  meta: boolean
  alt: boolean
  repeat: boolean
  typing: boolean
  mapOpen: boolean
  /** A skill's sheet is open over the map: it takes Esc first. */
  readerOpen: boolean
  /** The keychain is open (over the map or alone): it takes Esc, and K waits. */
  keychainOpen: boolean
  /** An agent's panel is open: K is a letter there, or a key of its own. */
  agentOpen: boolean
  worldKeysFree: boolean
}

/** K opens the skill map and closes it; Esc closes it (after the open sheet). */
export function academyMapKeyAction(c: AcademyMapKeyContext): 'open' | 'close' | null {
  if (c.ctrl || c.meta || c.alt || c.repeat || c.keychainOpen) return null
  if (c.mapOpen) {
    if (c.readerOpen) return null
    if (c.code === 'Escape') return 'close'
    return matchesControl(c.code, 'character') && !c.typing ? 'close' : null
  }
  if (c.typing || c.agentOpen || !c.worldKeysFree) return null
  return matchesControl(c.code, 'character') ? 'open' : null
}
