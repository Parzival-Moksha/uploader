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

/** The ground is 100 x 100 m around the centre; a circle's boards stay within this reach of it (board half-width and the star platform's rim fit in the rest). */
export const CIRCLE_REACH = 36

/** The shape range of a slide board, width over height: wider or taller pictures sit letterboxed or pillarboxed inside a board of this limit.
 *  The ONE sizing contract: the layout spaces boards by this number, each placement carries it (imageBoardAspect), and the renderer draws
 *  exactly that board whatever the picture really is (or a caller claimed it to be). */
export const SLIDE_BOARD_ASPECT_MIN = 1 / 8
export const SLIDE_BOARD_ASPECT_MAX = 8
export function slideBoardAspect(width: unknown, height: unknown): number {
  const w = Number(width)
  const h = Number(height)
  if (!(w > 0) || !(h > 0) || !Number.isFinite(w) || !Number.isFinite(h)) return DEFAULT_ASPECT
  return Math.min(SLIDE_BOARD_ASPECT_MAX, Math.max(SLIDE_BOARD_ASPECT_MIN, w / h))
}
/** The drawn board and the picture fitted inside it, for a board of `scale` metres high. No boardAspect: the board takes the picture's own shape.
 *  A boardAspect (clamped to the contract's range): the board is exactly that shape and the whole picture sits inside it, letterboxed or pillarboxed. */
export function fitPictureInBoard(pictureAspect: number, boardAspect: number | undefined, scale: number): { w: number; h: number; fitW: number; fitH: number; letterboxed: boolean } {
  const a = Number.isFinite(pictureAspect) && pictureAspect > 0 ? pictureAspect : 1
  if (typeof boardAspect !== 'number' || !Number.isFinite(boardAspect) || !(boardAspect > 0)) {
    return { w: scale * a, h: scale, fitW: scale * a, fitH: scale, letterboxed: false }
  }
  const board = Math.min(SLIDE_BOARD_ASPECT_MAX, Math.max(SLIDE_BOARD_ASPECT_MIN, boardAspect))
  const w = scale * board
  const h = scale
  const wide = a >= board
  return { w, h, fitW: wide ? w : h * a, fitH: wide ? w / a : h, letterboxed: Math.abs(a - board) > 0.01 }
}
/** How far a slide's frame reaches past the board on each side, in board heights (rustic bars 0.05, hologram corners 0.09): spacing and focus count the
 *  OUTER width, board + two reaches, so a thin portrait's frame never meets its neighbour's. */
export const SLIDE_FRAME_REACH = 0.1
export function slideOuterAspect(boardAspect: number): number {
  return boardAspect + 2 * SLIDE_FRAME_REACH
}
/** What the camera frames when it focuses a picture: a slide board (frame included), else a video's 16:9, else a square. */
export function focusFrameAspect(imageBoardAspect: number | undefined, isVideo: boolean): number {
  if (typeof imageBoardAspect === 'number' && Number.isFinite(imageBoardAspect) && imageBoardAspect > 0) {
    return slideOuterAspect(Math.min(SLIDE_BOARD_ASPECT_MAX, Math.max(SLIDE_BOARD_ASPECT_MIN, imageBoardAspect)))
  }
  return isVideo ? 16 / 9 : 1
}
/** How far the camera stands from a flat face of `height` x `width` so it fills `fill` of the limiting axis. */
export function focusDistance(height: number, width: number, vFovRad: number, viewportAspect: number, fill: number): number {
  const hFov = 2 * Math.atan(Math.tan(vFovRad / 2) * viewportAspect)
  return Math.max((height / 2) / Math.tan(vFovRad / 2) / fill, (width / 2) / Math.tan(hFov / 2) / fill)
}
/** The widest the curve opens: a bit short of a full ring, so the first and last boards never meet behind the walker. */
const ARC_MAX = Math.PI * 1.8
/** A corridor longer than this runs off the 100 m ground; a boards deck that long gets its own slab to stand on. */
export const CORRIDOR_ON_GROUND = 44

/** Board height grows with the deck so a long deck's arc is not a row of specks; the radius follows from the pitch.
 *  A long deck would push the radius past the ground (slides hanging over the void): the radius stops at CIRCLE_REACH, the curve opens wider
 *  (up to a 1.8 pi ring around the walker), and only then do the boards get smaller. */
export function slideLayout(count: number, maxAspect: number): { radius: number; boardHeight: number; arcRadians: number } {
  let boardHeight = clamp(2.6 + 0.12 * count, 3.2, 6.5)
  if (count <= 1) return { radius: 9, boardHeight, arcRadians: 0 }
  const pitchPerHeight = maxAspect * 1.1
  let arcRadians = ARC
  let radius = Math.max(10, ((count - 1) * boardHeight * pitchPerHeight) / arcRadians)
  if (radius > CIRCLE_REACH) {
    radius = CIRCLE_REACH
    const needed = ((count - 1) * boardHeight * pitchPerHeight) / radius
    if (needed <= ARC_MAX) arcRadians = needed
    else {
      arcRadians = ARC_MAX
      boardHeight = Math.max(1e-6, (radius * arcRadians) / ((count - 1) * pitchPerHeight))
    }
  }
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

/** A long boards corridor runs past the 100 m ground: a pale stone slab (top 3 cm above the ground, so no flicker) keeps every slide standing on something. */
function boardsCorridorSlab(length: number, halfWidth: number, centerZ: number): CraftedScene {
  const width = (halfWidth + 6) * 2
  return {
    id: 'slides-platform',
    name: 'Gallery floor',
    prompt: 'Slide gallery floor (generated)',
    position: [0, 0, centerZ],
    createdAt: EPOCH,
    objects: [{ type: 'box', position: [0, -0.12, 0], scale: [width, 0.3, length + 12], color: '#d9d2c3', roughness: 0.85, metalness: 0 }],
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
  const aspects = deck.map(slide => slideBoardAspect(slide.width, slide.height))
  const maxAspect = aspects.length ? slideOuterAspect(Math.max(...aspects)) : slideOuterAspect(DEFAULT_ASPECT)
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
      imageBoardAspect: aspect,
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
  else if (style === 'boards' && layoutKind !== 'circle' && extent.length > CORRIDOR_ON_GROUND) craftedScenes.push(boardsCorridorSlab(extent.length, extent.halfWidth, extent.centerZ))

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
