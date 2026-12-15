// Slides -> a curved gallery world (Architect, 13 Dec 2026; powerpoint.04515.xyz).
// Pure: takes the slide pictures (already JPEGs with a size) and returns the pieces of a world. Two looks:
//   'boards' - each slide is a framed board standing on legs on the ground, in daylight;
//   'stars'  - the slides float over a small dark platform in a starry sky, each with a faint glow beneath.
// The slides sit on a semicircle in front of the spawn, left to right in deck order. The PgUp/PgDn step-through
// (store.navigateSlide) orders pictures by X, so the arc's X order is the deck order and the step-through just works.
// An image placement's position is the BOTTOM CENTRE of the board (ImagePlaneRenderer lifts the plane by h/2).

import type { CatalogPlacement, CraftedPrimitive, CraftedScene } from './conjure/types'

export type SlideStyle = 'boards' | 'stars'
/** Where the slides stand: 'circle' (Hemisphere Circle, a curved amphitheatre), 'alley' (Arched Alley, a straight corridor with slides on both walls)
 *  or 'zigzag' (45 degree Zig-Zag Gallery, a museum walk with slides alternately turned 45 degrees to the left and to the right). */
export type SlideLayoutKind = 'circle' | 'alley' | 'zigzag'

export interface SlideImage {
  /** Where the JPEG is served from (a /... path or https url). */
  url: string
  width: number
  height: number
  title?: string
}

export interface SlideLight {
  id: string
  type: 'environment' | 'ambient' | 'directional' | 'point'
  color: string
  intensity: number
  position: [number, number, number]
  target?: [number, number, number]
  castShadow?: boolean
  visible: boolean
}

export interface SlideWorldParts {
  catalogPlacements: CatalogPlacement[]
  craftedScenes: CraftedScene[]
  lights: SlideLight[]
  skyBackgroundId: string
  groundPresetId: string
  spawn: { position: [number, number, number]; yaw: number }
  /** The layout that was chosen, for the caller's message and for tests. */
  layout: { kind: SlideLayoutKind; radius: number; boardHeight: number; arcRadians: number; count: number }
}

export const SLIDE_MAX = 60
const ARC = Math.PI * 0.92
const DEFAULT_ASPECT = 16 / 9
const EPOCH = new Date(0).toISOString()

export function isSlideStyle(value: unknown): value is SlideStyle {
  return value === 'boards' || value === 'stars'
}

export function isSlideLayoutKind(value: unknown): value is SlideLayoutKind {
  return value === 'circle' || value === 'alley' || value === 'zigzag'
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value))
}

/** Board height grows with the deck so a long deck's arc is not a row of specks; the radius follows from the pitch. */
export function slideLayout(count: number, maxAspect: number): { radius: number; boardHeight: number; arcRadians: number } {
  const boardHeight = clamp(2.6 + 0.12 * count, 3.2, 6.5)
  const pitch = boardHeight * maxAspect * 1.1
  const arcRadians = count <= 1 ? 0 : ARC
  const radius = count <= 1 ? 9 : Math.max(10, ((count - 1) * pitch) / arcRadians)
  return { radius, boardHeight, arcRadians }
}

/** A point in a board's own frame (x along the board, z out of its face) turned by the board's yaw, as offsets in the world. */
function turn(local: [number, number, number], yaw: number): [number, number, number] {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return [local[0] * c + local[2] * s, local[1], -local[0] * s + local[2] * c]
}

function piece(local: [number, number, number], yaw: number, scale: [number, number, number], color: string, extra: Partial<CraftedPrimitive> = {}): CraftedPrimitive {
  return { type: 'box', position: turn(local, yaw), rotation: [0, yaw, 0], scale, color, roughness: 0.7, metalness: 0.1, ...extra }
}

function boardStand(width: number, lift: number, index: number, total: number, yaw: number): CraftedPrimitive[] {
  const wood = '#4a3422'
  const legX = width * 0.36
  const thick = 0.18
  return [
    piece([-legX, lift / 2, -0.1], yaw, [thick, lift, thick], wood),
    piece([legX, lift / 2, -0.1], yaw, [thick, lift, thick], wood),
    piece([0, lift * 0.62, -0.12], yaw, [legX * 2, 0.08, 0.08], wood),
    piece([0, lift - 0.12, -0.1], yaw, [legX * 2.1, 0.1, 0.16], wood),
    {
      type: 'text', text: `${index + 1}/${total}`, position: turn([0, lift * 0.3, 0.02], yaw), rotation: [0, yaw, 0], scale: [1, 1, 1],
      color: '#f5e6c8', emissive: '#f5e6c8', emissiveIntensity: 0.3, fontSize: 0.34, textDepth: 0.2, textBevel: false, textCurveSegments: 3,
      anchorX: 'center', anchorY: 'middle',
    },
  ]
}

function starGlow(width: number, yaw: number): CraftedPrimitive[] {
  return [
    piece([0, -0.18, 0], yaw, [width * 0.86, 0.05, 0.5], '#7dd3fc', { emissive: '#7dd3fc', emissiveIntensity: 1.6, roughness: 0.4, metalness: 0, opacity: 0.85 }),
  ]
}

/** A corridor (alley or zig-zag) stands on a long slab, not a disc: `length` runs down -z from the spawn, `halfWidth` is the wall offset. */
function corridorPlatform(length: number, halfWidth: number, centerZ: number): CraftedScene {
  const width = (halfWidth + 6) * 2
  return {
    id: 'slides-platform',
    name: 'Starlit platform',
    prompt: 'Slide gallery platform (generated)',
    position: [0, 0, centerZ],
    createdAt: EPOCH,
    objects: [
      { type: 'box', position: [0, -0.2, 0], scale: [width, 0.3, length + 12], color: '#7dd3fc', emissive: '#7dd3fc', emissiveIntensity: 1.2, roughness: 0.4, metalness: 0 },
      { type: 'box', position: [0, -0.1, 0], scale: [width - 0.7, 0.3, length + 11.3], color: '#0b1020', roughness: 0.35, metalness: 0.6 },
      { type: 'particle_emitter', position: [0, 3, 0], scale: [width, 5, length], color: '#c7d2fe', particleCount: 140, particleType: 'dust', speed: 0.4 },
    ],
  }
}

function starPlatform(radius: number, centerZ = 0): CraftedScene {
  const r = radius + 5
  return {
    id: 'slides-platform',
    name: 'Starlit platform',
    prompt: 'Slide gallery platform (generated)',
    position: [0, 0, centerZ],
    createdAt: EPOCH,
    objects: [
      // glowing disc slightly wider and lower than the dark top, so only a thin lit edge shows
      { type: 'cylinder', position: [0, -0.2, 0], scale: [r, 0.3, r], color: '#7dd3fc', emissive: '#7dd3fc', emissiveIntensity: 1.2, roughness: 0.4, metalness: 0 },
      { type: 'cylinder', position: [0, -0.1, 0], scale: [r - 0.35, 0.3, r - 0.35], color: '#0b1020', roughness: 0.35, metalness: 0.6 },
      { type: 'particle_emitter', position: [0, 3, centerZ ? 0 : -radius * 0.45], scale: [radius * 1.6, 5, radius * 0.9], color: '#c7d2fe', particleCount: 140, particleType: 'dust', speed: 0.4 },
    ],
  }
}

interface Pose { x: number; z: number; yaw: number }

/** Where slide `index` of `count` stands, and which way its face turns (yaw 0 faces +z, the walker at the spawn). */
function slidePoses(kind: SlideLayoutKind, count: number, boardHeight: number, maxAspect: number, circle: { radius: number; arcRadians: number }): { poses: Pose[]; extent: { length: number; halfWidth: number; centerZ: number } } {
  const pitch = boardHeight * maxAspect * 1.15
  if (kind === 'alley') {
    // Two walls facing each other down the corridor ahead: slides 1, 3, 5... on the left, 2, 4, 6... on the right, a pair at each step.
    const half = clamp(boardHeight * 1.7, 5, 9)
    const poses = Array.from({ length: count }, (_, index): Pose => {
      const left = index % 2 === 0
      return { x: left ? -half : half, z: -(4 + Math.floor(index / 2) * pitch), yaw: left ? Math.PI / 2 : -Math.PI / 2 }
    })
    const length = 4 + Math.ceil(count / 2) * pitch
    return { poses, extent: { length, halfWidth: half, centerZ: -length / 2 } }
  }
  if (kind === 'zigzag') {
    // One slide per step down a path: left wall turned 45 degrees toward the walker, then the right wall, and so on.
    const half = clamp(boardHeight * 1.2, 4, 7)
    const step = Math.max(boardHeight * 1.4, pitch * 0.72)
    const poses = Array.from({ length: count }, (_, index): Pose => {
      const left = index % 2 === 0
      return { x: left ? -half : half, z: -(6 + index * step), yaw: left ? Math.PI / 4 : -Math.PI / 4 }
    })
    const length = 6 + count * step
    return { poses, extent: { length, halfWidth: half, centerZ: -length / 2 } }
  }
  const poses = Array.from({ length: count }, (_, index): Pose => {
    const theta = count <= 1 ? 0 : -circle.arcRadians / 2 + (index * circle.arcRadians) / (count - 1)
    return { x: circle.radius * Math.sin(theta), z: -circle.radius * Math.cos(theta), yaw: -theta } // the +z face turns toward the centre
  })
  return { poses, extent: { length: 0, halfWidth: 0, centerZ: 0 } }
}

export function slidesToGalleryWorld(slides: SlideImage[], style: SlideStyle, deckId = 'slides', layoutKind: SlideLayoutKind = 'circle'): SlideWorldParts {
  const deck = slides.slice(0, SLIDE_MAX).filter(slide => slide.url)
  const count = deck.length
  const aspects = deck.map(slide => (slide.width > 0 && slide.height > 0 ? clamp(slide.width / slide.height, 0.5, 3) : DEFAULT_ASPECT))
  const maxAspect = aspects.length ? Math.max(...aspects) : DEFAULT_ASPECT
  const { radius, boardHeight, arcRadians } = slideLayout(count, maxAspect)
  const { poses, extent } = slidePoses(layoutKind, count, boardHeight, maxAspect, { radius, arcRadians })
  const lift = style === 'boards' ? Math.max(1.0, boardHeight * 0.3) : Math.max(1.4, boardHeight * 0.4)

  const catalogPlacements: CatalogPlacement[] = []
  const craftedScenes: CraftedScene[] = []

  deck.forEach((slide, index) => {
    const { x, z, yaw } = poses[index]
    const aspect = aspects[index]
    const width = boardHeight * aspect
    const n = String(index + 1).padStart(3, '0')

    catalogPlacements.push({
      id: `${deckId}-slide-${n}`,
      catalogId: 'generated-image',
      name: slide.title || `Slide ${index + 1}`,
      glbPath: '',
      position: [x, lift, z],
      rotation: [0, yaw, 0],
      scale: boardHeight,
      imageUrl: slide.url,
      imageFrameStyle: style === 'boards' ? 'rustic' : 'hologram',
      imageFrameThickness: 1,
    })

    craftedScenes.push({
      id: `${deckId}-${style === 'boards' ? 'stand' : 'glow'}-${n}`,
      name: `Slide ${index + 1} ${style === 'boards' ? 'stand' : 'glow'}`,
      prompt: 'Slide gallery piece (generated)',
      objects: style === 'boards' ? boardStand(width, lift, index, count, yaw) : starGlow(width, yaw),
      position: [x, style === 'boards' ? 0 : lift, z],
      createdAt: EPOCH,
    })
  })

  if (style === 'stars' && count > 0) craftedScenes.push(layoutKind === 'circle' ? starPlatform(radius) : corridorPlatform(extent.length, extent.halfWidth, extent.centerZ))

  const lights: SlideLight[] = style === 'boards'
    ? [
      { id: 'light-environment-slides', type: 'environment', color: '#ffffff', intensity: 0.9, position: [0, 0, 0], visible: true },
      { id: 'light-ambient-slides', type: 'ambient', color: '#fff7ed', intensity: 1.0, position: [0, 0, 0], visible: true },
      { id: 'light-directional-slides', type: 'directional', color: '#fff1c8', intensity: 1.4, position: [0, 18, layoutKind === 'circle' ? 14 : extent.centerZ + 14], target: [0, 0, layoutKind === 'circle' ? -radius * 0.6 : extent.centerZ], castShadow: false, visible: true },
    ]
    : [
      { id: 'light-environment-slides', type: 'environment', color: '#9db4ff', intensity: 0.5, position: [0, 0, 0], visible: true },
      { id: 'light-ambient-slides', type: 'ambient', color: '#b8c4ff', intensity: 1.25, position: [0, 0, 0], visible: true },
      { id: 'light-directional-slides', type: 'directional', color: '#ffffff', intensity: 1.3, position: [0, 14, layoutKind === 'circle' ? 12 : extent.centerZ + 12], target: [0, 0, layoutKind === 'circle' ? -radius * 0.6 : extent.centerZ], castShadow: false, visible: true },
    ]

  return {
    catalogPlacements,
    craftedScenes,
    lights,
    skyBackgroundId: style === 'boards' ? 'clear_day' : 'stars',
    groundPresetId: style === 'boards' ? 'grass' : 'none',
    spawn: { position: [0, 0, 0], yaw: Math.PI },
    layout: { kind: layoutKind, radius, boardHeight, arcRadians, count },
  }
}
