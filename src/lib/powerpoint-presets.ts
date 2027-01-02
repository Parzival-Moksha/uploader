// Live PowerPoint worlds (Architect, 31 Dec 2026). One deck, five places you can walk,
// six ways to line the slides up, and nineteen steps between them.
// Hustler's /powerpoint studio imports this module. It does not own the studio page.
//
// Frame, the same one a slide place uses: y up, yaw 0 faces +z, forward = (sin yaw, 0, cos yaw).
// A board's yaw is rotation.y. Local +z is the picture's face, and that is yawForward(yaw).

import { STEPS } from './slide-steps'
import type { DeckStep, MotionKind } from './slide-doorway'
import { slideDeckSlides } from './presentation-mode'
import type { ReturnSight } from './portal-zero-return-gate'
import { doorwayThrough, readSlidePlaces, readStandScale, standAtScale, STAND_SCALE_MAX, SLIDE_PICTURE_ASPECT, type SlidePlace } from './slide-place'

export const WORLD_PRESETS = [
  { id: 'halliday-vault', name: 'Halliday Starlight Vault', skyId: 'night007', groundId: 'sbs1_tile_tile_02_128x128', ambient: '#8c82b4', rim: '#f0c27a', frame: '#e4b15a', accent: '#f4e2b0', dressing: 'rings' },
  { id: 'oasis-courtyard', name: 'Oasis Courtyard', skyId: 'oasis_dusk', groundId: 'marble', ambient: '#e6c3b0', rim: '#ffb784', frame: '#d7c4a3', accent: '#2f6fbf', dressing: 'water' },
  { id: 'gallery-hall', name: 'Architectural Gallery', skyId: 'oasis_dusk', groundId: 'cobble', ambient: '#e8dfd2', rim: '#f7e8cc', frame: '#c4a574', accent: '#efe6d6', dressing: 'gallery-strips' },
  { id: 'cyber-stage', name: 'Neon Keynote Stage', skyId: 'cyber_dusk', groundId: 'sbs2_tile_tile_02_128x128', ambient: '#4c3d7a', rim: '#38e8ff', frame: '#7ee7ff', accent: '#ff4fd8', dressing: 'neon-strips' },
  { id: 'vanilla-procedural', name: 'Vanilla Procedural', skyId: 'clear_day', groundId: 'rocks', ambient: '#e7eef8', rim: '#f4f7fb', frame: '#d5dde8', accent: '#8eb4e8', dressing: 'horizon' },
] as const

export const ALIGNMENTS = [
  { id: 'places', name: 'Places' },
  { id: 'alley-45', name: 'Alley' },
  { id: 'straight-gallery', name: 'Corridor' },
  { id: 'amphitheater-arc', name: 'Arc' },
  { id: 'orbital-ring', name: 'Ring' },
  { id: 'carousel', name: 'Carousel' },
] as const

export const TRANSITIONS = STEPS

export const SKY_MOODS = [
  { id: 'auto', name: 'Auto', skyId: '' },
  { id: 'starlight', name: 'Starlight', skyId: 'night007' },
  { id: 'dawn', name: 'Dawn', skyId: 'dawn' },
  { id: 'oasis-day', name: 'Oasis day', skyId: 'clear_day' },
  { id: 'twilight', name: 'Twilight', skyId: 'oasis_dusk' },
  { id: 'obsidian', name: 'Obsidian', skyId: 'night_preset' },
] as const

export type WorldPresetId = (typeof WORLD_PRESETS)[number]['id']
export type AlignmentId = (typeof ALIGNMENTS)[number]['id']
export type TransitionId = (typeof TRANSITIONS)[number]['id']
export type SkyMoodId = (typeof SKY_MOODS)[number]['id']
export type PresetDressing = (typeof WORLD_PRESETS)[number]['dressing']

export interface DeckLook {
  preset: WorldPresetId
  alignment: AlignmentId
  transition: TransitionId
  sky: SkyMoodId
}

export interface PresetLook {
  id: WorldPresetId
  name: string
  skyId: string
  groundId: string
  ambient: string
  rim: string
  frame: string
  accent: string
  dressing: PresetDressing
}

export interface SlideLayout {
  board: [number, number, number]
  boardYaw: number
  stand: [number, number, number]
  standYaw: number
}

export const DECK_LOOK_DEFAULT: DeckLook = {
  preset: 'vanilla-procedural',
  alignment: 'places',
  transition: 'fly-through',
  sky: 'auto',
}

const PRESET_IDS = WORLD_PRESETS.map(preset => preset.id)
const ALIGNMENT_IDS = ALIGNMENTS.map(row => row.id)
const TRANSITION_IDS = TRANSITIONS.map(row => row.id)
const SKY_IDS = SKY_MOODS.map(row => row.id)

function oneOf<T extends string>(ids: readonly T[], value: unknown, fallback: T): T {
  return typeof value === 'string' && (ids as readonly string[]).includes(value) ? value as T : fallback
}

function fromLegacyEffect(effect: unknown): TransitionId {
  if (effect === 'fade') return 'cut'
  if (effect === 'cut') return 'cut'
  return 'fly-through'
}

/** A saved deck, or the old fly/fade/cut field when the new name was never written. */
export function readDeckLook(source: unknown): DeckLook {
  const row = source && typeof source === 'object' ? source as Record<string, unknown> : {}
  const fallback = fromLegacyEffect(row.slideEffect)
  return {
    preset: oneOf(PRESET_IDS, row.slidePreset, DECK_LOOK_DEFAULT.preset),
    alignment: oneOf(ALIGNMENT_IDS, row.slideAlignment, DECK_LOOK_DEFAULT.alignment),
    transition: row.slideTransition === 'crossfade' ? 'cut' : oneOf(TRANSITION_IDS, row.slideTransition, fallback),
    sky: oneOf(SKY_IDS, row.slideSky, DECK_LOOK_DEFAULT.sky),
  }
}

/** Older saves understand only travel or an instant change. */
export function legacyEffect(transition: unknown): 'fly' | 'cut' {
  const id = readDeckLook({ slideTransition: transition }).transition
  if (id === 'cut') return 'cut'
  return 'fly'
}

/** No camera travel for reduced motion, a headset or a still stop. */
export function resolveMotion(transition: unknown, step: 'fly' | 'still', seconds: number, reduced: boolean, vr: boolean): MotionKind {
  const id = readDeckLook({ slideTransition: transition }).transition
  if (!(seconds > 0) || id === 'cut') return 'cut'
  if (reduced || vr || step === 'still') return 'cut'
  if (id === 'orbit-swoop') return 'swoop'
  if (id === 'rise-reveal') return 'rise'
  return 'fly'
}

/** Written with the places. A gallery save stays the shape it has today. */
export function deckLookForSave(placeCount: number, source: unknown): { slidePreset?: WorldPresetId; slideAlignment?: AlignmentId; slideTransition?: TransitionId; slideSky?: SkyMoodId } {
  if (placeCount <= 0) return {}
  const look = readDeckLook(source)
  return { slidePreset: look.preset, slideAlignment: look.alignment, slideTransition: look.transition, slideSky: look.sky }
}

/** Written with the places, including today's distance. A gallery save stays the shape it has today. */
export function standScaleForSave(placeCount: number, scale: unknown): { slideStandScale?: number } {
  if (placeCount <= 0) return {}
  return { slideStandScale: readStandScale(scale) }
}

type BoardOverride = { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number }

/** The places and board edits from before a line-up. Choosing Places puts them back. A Places deck does not keep a copy. */
export interface AuthoredDeck {
  places: SlidePlace[]
  rows: Record<string, { position: [number, number, number]; rotation?: [number, number, number] }>
  overrides: Record<string, BoardOverride>
}

function copyVec3(value: unknown): [number, number, number] | undefined {
  if (!Array.isArray(value) || value.length < 3) return undefined
  const numbers = [Number(value[0]), Number(value[1]), Number(value[2])]
  if (!numbers.every(Number.isFinite)) return undefined
  return [numbers[0], numbers[1], numbers[2]]
}

function copyOverride(value: unknown): BoardOverride | null {
  if (!value || typeof value !== 'object') return null
  const row = value as BoardOverride
  const position = copyVec3(row.position)
  const rotation = copyVec3(row.rotation)
  const scale = typeof row.scale === 'number' && Number.isFinite(row.scale) ? row.scale : copyVec3(row.scale)
  if (!position && !rotation && scale == null) return null
  return { ...(position ? { position } : {}), ...(rotation ? { rotation } : {}), ...(scale != null ? { scale } : {}) }
}

/** A copy of the deck as it was authored, before a line-up moves the boards. */
export function captureAuthored(
  places: readonly SlidePlace[],
  placements: readonly { id: string; position: [number, number, number]; rotation?: [number, number, number] }[],
  transforms: Readonly<Record<string, unknown>>,
): AuthoredDeck {
  const slides = new Set(slideDeckSlides(placements).map(slide => slide.id))
  const rows: AuthoredDeck['rows'] = {}
  const overrides: AuthoredDeck['overrides'] = {}
  for (const row of placements) {
    if (!slides.has(row.id)) continue
    const position = copyVec3(row.position)
    if (!position) continue
    const rotation = copyVec3(row.rotation)
    rows[row.id] = rotation ? { position, rotation } : { position }
    const override = copyOverride(transforms[row.id])
    if (override) overrides[row.id] = override
  }
  return { places: readSlidePlaces(places), rows, overrides }
}

export function readAuthored(value: unknown): AuthoredDeck | null {
  if (!value || typeof value !== 'object') return null
  const row = value as { places?: unknown; rows?: unknown; overrides?: unknown }
  const places = readSlidePlaces(row.places)
  if (places.length === 0) return null
  const rows: AuthoredDeck['rows'] = {}
  const overrides: AuthoredDeck['overrides'] = {}
  if (row.rows && typeof row.rows === 'object') {
    for (const [id, saved] of Object.entries(row.rows as Record<string, unknown>)) {
      const position = copyVec3((saved as { position?: unknown } | null)?.position)
      if (!position) continue
      const rotation = copyVec3((saved as { rotation?: unknown } | null)?.rotation)
      rows[id] = rotation ? { position, rotation } : { position }
    }
  }
  if (row.overrides && typeof row.overrides === 'object') {
    for (const [id, saved] of Object.entries(row.overrides as Record<string, unknown>)) {
      const override = copyOverride(saved)
      if (override) overrides[id] = override
    }
  }
  return { places, rows, overrides }
}

/** Kept only while a line-up is on. A gallery save, and a Places deck, stay the shape they have today. */
export function authoredForSave(placeCount: number, alignment: unknown, authored: unknown): { slideAuthored?: AuthoredDeck } {
  if (placeCount <= 0) return {}
  if (readDeckLook({ slideAlignment: alignment }).alignment === 'places') return {}
  const saved = readAuthored(authored)
  return saved ? { slideAuthored: saved } : {}
}

/**
 * A slide added while a line-up is on is not in the authored copy yet.
 * Keep the place it was given. Slides that were already authored keep their poses and board edits.
 */
export function adoptAuthoredSlides(
  authored: AuthoredDeck,
  placements: readonly { id: string; position: [number, number, number]; rotation?: [number, number, number] }[],
  places: unknown,
): AuthoredDeck {
  const known = new Set(authored.places.map(place => place.slideId))
  const byId = new Map(readSlidePlaces(places).map(place => [place.slideId, place]))
  const rows = { ...authored.rows }
  const extras: SlidePlace[] = []
  for (const slide of slideDeckSlides(placements)) {
    if (known.has(slide.id)) continue
    const place = byId.get(slide.id)
    if (!place) continue
    extras.push(place)
    if (rows[slide.id]) continue
    const position = copyVec3(slide.position) ?? copyVec3(place.board.position)
    if (!position) continue
    const rotation = copyVec3(slide.rotation) ?? copyVec3(place.board.rotation)
    rows[slide.id] = rotation ? { position, rotation } : { position }
  }
  if (extras.length === 0) return authored
  return { places: readSlidePlaces([...authored.places, ...extras]), rows, overrides: authored.overrides }
}

/** Follow a renumber. A slide that left takes its authored place with it. */
export function remapAuthored(authored: AuthoredDeck, ids?: Readonly<Record<string, string>> | null): AuthoredDeck | null {
  if (!ids) return authored
  const move = <T>(table: Record<string, T>): Record<string, T> => {
    const next: Record<string, T> = {}
    for (const [oldId, value] of Object.entries(table)) {
      const newer = ids[oldId]
      if (newer) next[newer] = value
    }
    return next
  }
  const places = readSlidePlaces(authored.places.flatMap(place => {
    const slideId = ids[place.slideId]
    return slideId ? [{ ...place, slideId }] : []
  }))
  if (places.length === 0) return null
  return { places, rows: move(authored.rows), overrides: move(authored.overrides) }
}

type Restorable = { id: string; position: [number, number, number]; rotation?: [number, number, number] }

/** Put the authored places and board edits back onto the live deck. */
export function restoreAuthored<T extends Restorable>(
  placements: readonly T[],
  transforms: Readonly<Record<string, BoardOverride>>,
  authored: AuthoredDeck,
): { placements: T[]; transforms: Record<string, BoardOverride>; places: SlidePlace[] } {
  const slides = new Set(slideDeckSlides(placements).map(slide => slide.id))
  const nextTransforms: Record<string, BoardOverride> = {}
  for (const [id, value] of Object.entries(transforms)) {
    if (!slides.has(id)) nextTransforms[id] = value
  }
  for (const id of slides) {
    if (Object.prototype.hasOwnProperty.call(authored.overrides, id)) nextTransforms[id] = copyOverride(authored.overrides[id]) ?? authored.overrides[id]
    else if (!Object.prototype.hasOwnProperty.call(authored.rows, id) && transforms[id]) nextTransforms[id] = transforms[id]
  }
  return {
    places: readSlidePlaces(authored.places),
    placements: placements.map(row => {
      const saved = authored.rows[row.id]
      if (!saved) return { ...row }
      const next = { ...row, position: [saved.position[0], saved.position[1], saved.position[2]] as [number, number, number] }
      if (saved.rotation) next.rotation = [saved.rotation[0], saved.rotation[1], saved.rotation[2]]
      else delete next.rotation
      return next
    }),
    transforms: nextTransforms,
  }
}

function hsl(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)
    return Math.round(255 * Math.min(1, Math.max(0, color))).toString(16).padStart(2, '0')
  }
  return `#${channel(0)}${channel(8)}${channel(4)}`
}

/** Vanilla's lights follow the deck. The same slides always give the same colour. */
export function vanillaPalette(slideIds: readonly string[]): { ambient: string; rim: string; frame: string } {
  let n = 0
  for (const id of slideIds) {
    for (let i = 0; i < id.length; i++) n = (n * 33 + id.charCodeAt(i)) >>> 0
  }
  const hue = slideIds.length === 0 ? 208 : (n * 47) % 360
  return { ambient: hsl(hue, 0.22, 0.9), rim: hsl((hue + 24) % 360, 0.42, 0.7), frame: hsl(hue, 0.16, 0.78) }
}

export function presetLook(id: unknown, slideIds: readonly string[] = []): PresetLook {
  const preset = WORLD_PRESETS.find(row => row.id === id) ?? WORLD_PRESETS[4]
  if (preset.id !== 'vanilla-procedural') return { ...preset }
  const palette = vanillaPalette(slideIds)
  return { ...preset, ambient: palette.ambient, rim: palette.rim, frame: palette.frame }
}

/** Auto uses the preset's own sky. A mood replaces it for every slide. */
export function skyFor(preset: unknown, mood: unknown, slideIds: readonly string[] = []): string {
  const look = readDeckLook({ slidePreset: preset, slideSky: mood })
  if (look.sky === 'auto') return presetLook(look.preset, slideIds).skyId
  return SKY_MOODS.find(row => row.id === look.sky)?.skyId || presetLook(look.preset, slideIds).skyId
}

function yawToward(from: [number, number, number], to: [number, number, number]): number {
  return Math.atan2(to[0] - from[0], to[2] - from[2])
}

/** The picture the line-up spaces for. A saved board keeps its own scale; the circle is built for the usual 2.4 m. */
const LINEUP_BOARD_HEIGHT = 2.4
const LINEUP_CLEAR_GAP = 0.8
const RING_RADIUS = 8
const RING_INSET = 2.8
const ARC_RADIUS = 6.5
const ARC_INSET = 2.5
const CAROUSEL_GAP = 8.5
// The alley boards face the aisle at 45°. Each stand is 2.5 m out along that face.
// The boards are 10 m apart and the pairs are 9 m apart, so a camera about 3.3 m behind
// the visitor, and a metre to the right, stays on the front of the current picture.
const ALLEY_BOARD_X = 5
const ALLEY_PAIR_Z = 9
const ALLEY_STAND = 2.5

function boardWidth(): number {
  return LINEUP_BOARD_HEIGHT * SLIDE_PICTURE_ASPECT
}

/** Radius whose neighbouring centres stay a board-width plus a clear gap apart, measured on the chord. */
function packRadius(step: number, base: number): number {
  const chord = 2 * Math.sin(step / 2)
  if (!(chord > 0)) return base
  return Math.max(base, (boardWidth() + LINEUP_CLEAR_GAP) / chord)
}

function carouselStep(count: number): number {
  const n = Math.max(1, count)
  // A full circle puts three boards 120° apart, and the next one leaves the 75° view.
  // Two, three, and four slides use the five-slide step so the next board stays on the right.
  return Math.min((Math.PI * 2) / 5, (Math.PI * 2) / n)
}

function carouselSeat(index: number, count: number, radius: number): { around: number; board: [number, number, number]; yaw: number; stand: [number, number, number] } {
  const around = -carouselStep(count) * index
  const board: [number, number, number] = [Math.sin(around) * radius, 1.7, Math.cos(around) * radius]
  const yaw = around - Math.PI / 6
  const stand: [number, number, number] = [board[0] - Math.sin(yaw) * CAROUSEL_GAP, 0, board[2] - Math.cos(yaw) * CAROUSEL_GAP]
  return { around, board, yaw, stand }
}

/** True when a stand at twice the reading distance would stand in another board. */
function carouselZoomHits(count: number, radius: number): boolean {
  const n = Math.max(1, count)
  const half = boardWidth() / 2 + 0.3
  const stood = (index: number) => {
    const seat = carouselSeat(index, n, radius)
    return {
      x: seat.board[0] + (seat.stand[0] - seat.board[0]) * 2,
      z: seat.board[2] + (seat.stand[2] - seat.board[2]) * 2,
      boardYaw: yawToward(seat.board, [seat.stand[0], seat.board[1], seat.stand[2]]),
      board: seat.board,
    }
  }
  for (let i = 0; i < n; i += 1) {
    const here = stood(i)
    for (let j = 0; j < n; j += 1) {
      if (i === j) continue
      const other = stood(j)
      const fx = Math.sin(other.boardYaw)
      const fz = Math.cos(other.boardYaw)
      const dx = here.x - other.board[0]
      const dz = here.z - other.board[2]
      const depth = dx * fx + dz * fz
      const lateral = Math.abs(-dx * fz + dz * fx)
      if (lateral < half && depth < 0.45) return true
    }
  }
  return false
}

const carouselRadiusCache = new Map<number, number>()

function carouselRadius(count: number): number {
  const n = Math.max(1, count)
  const cached = carouselRadiusCache.get(n)
  if (cached != null) return cached
  let radius = Math.max(RING_RADIUS, packRadius(carouselStep(n), RING_RADIUS))
  for (let guard = 0; guard < 80 && carouselZoomHits(n, radius); guard += 1) radius += 0.25
  carouselRadiusCache.set(n, radius)
  return radius
}

// Keep every board mounted throughout the step, including Places.
export function lineupBoardIndices(_alignment: AlignmentId, _deck: DeckStep, count: number): number[] {
  if (count <= 0) return []
  return Array.from({ length: count }, (_, index) => index)
}

/** Ring, arc, and carousel walk around the origin. An alley or a corridor has no circle. */
export function lineupPathCenter(alignment: AlignmentId): [number, number] | null {
  if (alignment === 'orbital-ring' || alignment === 'amphitheater-arc' || alignment === 'carousel') return [0, 0]
  return null
}

// Older decks gave each picture its own room at exactly the same origin.
// Spread only those stock boards in reading order, leaving authored positions
// and rotations intact. This is a display transform, never a rewrite on save.
export function placeOnLineup(saved: SlidePlace, alignment: AlignmentId, index: number, count: number): SlidePlace {
  let pose = layoutSlide(alignment, index, count)
  if (!pose) {
    const [x, y, z] = saved.board.position
    if (x !== 0 || y !== 1.15 || z !== -4.2 || saved.board.rotation.some(angle => angle !== 0)) return saved
    // At 1x the edge of the next slide should already be visible.
    const offset = index * 5
    const [sx, sy, sz] = saved.stand.position
    pose = { board: [offset, y, z], boardYaw: 0, stand: [sx + offset, sy, sz], standYaw: saved.stand.yaw }
  }
  const board = { ...saved.board, position: pose.board, rotation: [0, pose.boardYaw, 0] as [number, number, number] }
  const stand = { position: pose.stand, yaw: pose.standYaw }
  const opened = doorwayThrough(stand, board)
  return {
    ...saved,
    board,
    stand,
    doorway: { ...opened, width: saved.doorway.width, height: saved.doorway.height },
  }
}

export interface VaultRingSpec {
  radius: number
  y: number
  tube: number
}

export interface VaultBoard {
  position: readonly [number, number, number]
  yaw: number
  scale: number
  stand: readonly [number, number, number]
}

function segmentDistance(point: readonly [number, number, number], a: readonly [number, number, number], b: readonly [number, number, number]): number {
  const abx = b[0] - a[0]
  const aby = b[1] - a[1]
  const abz = b[2] - a[2]
  const span = abx * abx + aby * aby + abz * abz
  const t = span < 1e-8 ? 0 : Math.min(1, Math.max(0, ((point[0] - a[0]) * abx + (point[1] - a[1]) * aby + (point[2] - a[2]) * abz) / span))
  const x = a[0] + abx * t - point[0]
  const y = a[1] + aby * t - point[1]
  const z = a[2] + abz * t - point[2]
  return Math.hypot(x, y, z)
}

function ringMissesBoard(point: readonly [number, number, number], board: VaultBoard, tube: number): boolean {
  const bottom = board.position[1]
  const top = bottom + board.scale
  if (point[1] > top + tube + 0.2 || point[1] < bottom - tube - 0.2) return true
  const yaw = board.yaw
  const fx = Math.sin(yaw)
  const fz = Math.cos(yaw)
  const dx = point[0] - board.position[0]
  const dz = point[2] - board.position[2]
  const depth = Math.abs(dx * fx + dz * fz)
  const lateral = Math.abs(-dx * fz + dz * fx)
  const half = (board.scale * SLIDE_PICTURE_ASPECT) / 2 + tube + 0.25
  return depth > tube + 0.2 || lateral > half
}

/**
 * Halliday's rings sit on the floor, outside every board. A ring that would cross a picture,
 * or the line from a stand to its board, is left out. A line-up longer than the stage draws none.
 */
export function vaultRingSpecs(boards: readonly VaultBoard[]): VaultRingSpec[] {
  if (boards.length === 0) return []
  let extent = 0
  for (const board of boards) {
    const half = (board.scale * SLIDE_PICTURE_ASPECT) / 2 + 0.25
    const reach = Math.hypot(board.position[0], board.position[2]) + half
    if (reach > extent) extent = reach
  }
  if (!(extent > 1) || extent > 46) return []
  const specs: VaultRingSpec[] = [
    { radius: extent + 1.6, y: 0.2, tube: 0.05 },
    { radius: extent + 3, y: 0.2, tube: 0.035 },
  ]
  return specs.filter(spec => {
    for (let step = 0; step < 48; step += 1) {
      const angle = (Math.PI * 2 * step) / 48
      const point: [number, number, number] = [Math.sin(angle) * spec.radius, spec.y, Math.cos(angle) * spec.radius]
      for (const board of boards) {
        if (!ringMissesBoard(point, board, spec.tube)) return false
        const centre: [number, number, number] = [board.position[0], board.position[1] + board.scale / 2, board.position[2]]
        if (segmentDistance(point, board.stand, centre) < spec.tube + 0.4) return false
      }
    }
    return true
  })
}

/**
 * Where slide `index` stands in this line-up. `places` returns null: that deck keeps the places it already has.
 * Every other line-up is a full pose: the board, and the stand you land on, facing that board.
 */
export function layoutSlide(alignment: AlignmentId, index: number, count: number): SlideLayout | null {
  if (alignment === 'places') return null
  const n = Math.max(1, count)
  const i = Math.min(n - 1, Math.max(0, index))
  if (alignment === 'alley-45') {
    // Stagger the two sides. Each Next moves deeper along the shared -Z sightline.
    const left = i % 2 === 0
    const boardYaw = left ? Math.PI / 4 : -Math.PI / 4
    const board: [number, number, number] = [left ? -ALLEY_BOARD_X : ALLEY_BOARD_X, 1.15, 0 - i * ALLEY_PAIR_Z / 2]
    const stand: [number, number, number] = [
      board[0] + Math.sin(boardYaw) * ALLEY_STAND,
      0,
      board[2] + Math.cos(boardYaw) * ALLEY_STAND,
    ]
    return { board, boardYaw, stand, standYaw: yawToward(stand, board) }
  }
  if (alignment === 'straight-gallery') {
    // Facing -X, screen right is -Z.
    const board: [number, number, number] = [-3, 1.15, 0 - i * 5]
    const stand: [number, number, number] = [-0.6, 0, 0 - i * 5]
    return { board, boardYaw: Math.PI / 2, stand, standYaw: yawToward(stand, board) }
  }
  if (alignment === 'amphitheater-arc') {
    // The arc spans half a turn. The radius grows so the chord between neighbours clears the picture.
    // The stand stays ARC_INSET metres in from its own board, the same reading distance as the small arc.
    const radius = packRadius(Math.PI / n, ARC_RADIUS)
    const phi = -Math.PI / 2 + Math.PI * ((i + 0.5) / n)
    const standR = Math.max(0.6, radius - ARC_INSET)
    const board: [number, number, number] = [Math.sin(phi) * radius, 1.15, Math.cos(phi) * radius]
    const stand: [number, number, number] = [Math.sin(phi) * standR, 0, Math.cos(phi) * standR]
    return { board, boardYaw: yawToward(board, [0, board[1], 0]), stand, standYaw: yawToward(stand, board) }
  }
  const phi = (Math.PI * 2 * i) / n
  const ringR = packRadius((Math.PI * 2) / n, RING_RADIUS)
  if (alignment === 'carousel') {
    // The ring's circle, walked the other way. Two, three, and four slides use the five-slide step,
    // so the next board stays in view instead of across the circle. The circle grows with the deck, and a little further when zoom 2
    // would stand inside the board across the ring. The stand stays CAROUSEL_GAP metres from its board.
    // Yaw 0 faces +z, and that facing's right is −x, so a right turn is a negative yaw.
    const seat = carouselSeat(i, n, carouselRadius(n))
    return {
      board: seat.board,
      boardYaw: yawToward(seat.board, [seat.stand[0], seat.board[1], seat.stand[2]]),
      stand: seat.stand,
      standYaw: yawToward(seat.stand, seat.board),
    }
  }
  const standR = Math.max(0.6, ringR - RING_INSET)
  const board: [number, number, number] = [Math.sin(phi) * ringR, 1.7, Math.cos(phi) * ringR]
  const stand: [number, number, number] = [Math.sin(phi) * standR, 0, Math.cos(phi) * standR]
  return { board, boardYaw: yawToward(board, [0, board[1], 0]), stand, standYaw: yawToward(stand, board) }
}

type SightPlace = {
  board: { position: readonly [number, number, number]; scale?: number }
  stand: { position: readonly [number, number, number]; yaw: number }
}

function oneSight(board: readonly [number, number, number], stand: SightPlace['stand'], height: number, scale: number): ReturnSight {
  const stood = standAtScale(board, { position: [stand.position[0], stand.position[1], stand.position[2]], yaw: stand.yaw }, scale)
  return {
    stand: stood.position,
    board,
    eye: [stood.position[0], board[1] + height / 2, stood.position[2]],
  }
}

/**
 * Sightlines the return portal must miss. A fixed line-up uses layoutSlide.
 * Places uses the saved places, in the order given. Each slide is tested at the
 * deck's stand scale and at the furthest the presenting eye can step back.
 */
export function deckReturnSights(
  alignment: AlignmentId,
  count: number,
  places?: readonly SightPlace[] | null,
  standScale?: number,
): ReturnSight[] {
  const n = Math.max(0, Math.floor(count))
  const scale = readStandScale(standScale)
  const scales = scale === STAND_SCALE_MAX ? [scale] : [scale, STAND_SCALE_MAX]
  const sights: ReturnSight[] = []
  for (let index = 0; index < n; index += 1) {
    let board: readonly [number, number, number] | null = null
    let stand: SightPlace['stand'] | null = null
    let height = LINEUP_BOARD_HEIGHT
    if (alignment === 'places') {
      const place = places?.[index]
      if (!place) continue
      board = place.board.position
      stand = place.stand
      if (typeof place.board.scale === 'number' && place.board.scale > 0) height = place.board.scale
    } else {
      const pose = layoutSlide(alignment, index, n)
      if (!pose) continue
      board = pose.board
      stand = { position: pose.stand, yaw: pose.standYaw }
    }
    for (const sized of scales) sights.push(oneSight(board, stand, height, sized))
  }
  return sights
}

/** The same lines for a whole world, as it is saved or as it stands in the store. No slides: no lines. */
export function sightsForWorld(state: {
  slideAlignment?: unknown
  slideStandScale?: unknown
  slidePlaces?: SlidePlace[] | null
  catalogPlacements?: { id: string; imageUrl?: string }[] | null
  placedCatalogAssets?: { id: string; imageUrl?: string }[] | null
}): ReturnSight[] {
  const alignment = readDeckLook(state).alignment
  const slides = slideDeckSlides(state.catalogPlacements || state.placedCatalogAssets)
  if (alignment === 'places') {
    // Saved places all name the same spot; the stage stands them in a row, and the eye goes along it.
    const places = slides.flatMap((slide, index) => {
      const place = state.slidePlaces?.find(row => row.slideId === slide.id)
      return place ? [placeOnLineup(place, alignment, index, slides.length)] : []
    })
    return deckReturnSights(alignment, places.length, places, readStandScale(state.slideStandScale))
  }
  return deckReturnSights(alignment, slides.length, undefined, readStandScale(state.slideStandScale))
}

type Movable = { id: string; position: [number, number, number]; rotation?: [number, number, number] }

/** Line the deck up. `places` leaves every board and every landing where it already is. */
export function applyAlignment<T extends Movable>(all: readonly T[], places: readonly SlidePlace[], alignment: AlignmentId): { placements: T[]; places: SlidePlace[] } {
  if (alignment === 'places') {
    return { placements: all.map(row => ({ ...row })), places: places.map(place => ({ ...place })) }
  }
  const slides = slideDeckSlides(all)
  const posed = new Map(slides.map((slide, index) => [slide.id, layoutSlide(alignment, index, slides.length)!]))
  return {
    placements: all.map(row => {
      const pose = posed.get(row.id)
      if (!pose) return { ...row }
      return { ...row, position: pose.board, rotation: [0, pose.boardYaw, 0] }
    }),
    places: places.map(place => {
      const pose = posed.get(place.slideId)
      if (!pose) return { ...place }
      const board = { ...place.board, position: pose.board, rotation: [0, pose.boardYaw, 0] as [number, number, number] }
      const stand = { position: pose.stand, yaw: pose.standYaw }
      return { ...place, board, stand, doorway: doorwayThrough(stand, board) }
    }),
  }
}
