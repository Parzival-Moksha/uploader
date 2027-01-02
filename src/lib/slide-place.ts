// A place belongs to one slide (Architect, 30 Dec 2026). Optional on the world: a deck with no places, and every
// deck already saved, stays the one gallery. Docs: docs/missions/powerpoint-place.md
//
// Frame, the same one a world's spawn uses: y up, yaw 0 faces +z, forward = (sin yaw, 0, cos yaw).
// A board's position is the bottom centre of the picture, and the picture is the board's +z face.

import type { CatalogPlacement, CraftedScene, WorldLight } from './conjure/types'

export interface SlidePose {
  position: [number, number, number]
  yaw: number
}

export interface SlideBoardPose {
  position: [number, number, number]
  rotation: [number, number, number]
  scale: number
}

export interface SlideDoorway {
  position: [number, number, number]
  /** Direction of the flight through the opening. Yaw 0 flies toward +z. */
  yaw: number
  width: number
  height: number
}

export type PlaceStep = 'fly' | 'still'

export interface SlidePlace {
  slideId: string
  groundPresetId: string
  skyBackgroundId: string
  lights: WorldLight[]
  craftedScenes: CraftedScene[]
  catalogPlacements: CatalogPlacement[]
  board: SlideBoardPose
  stand: SlidePose
  doorway: SlideDoorway
  /** fly goes through the picture. still keeps the visitor on the stand and cuts to the next place. */
  step: PlaceStep
}

export const SLIDE_TRANSITION_DEFAULT = 1.2
export const SLIDE_TRANSITION_MAX = 4

/** How Next moves, for the whole deck. Fly opens the picture. Cut is instant. */
export type SlideEffect = 'fly' | 'cut'
export const SLIDE_EFFECT_DEFAULT: SlideEffect = 'fly'

export function readSlideEffect(value: unknown): SlideEffect {
  return value === 'fade' || value === 'crossfade' || value === 'cut' ? 'cut' : SLIDE_EFFECT_DEFAULT
}
const DOOR_WIDTH = 1.6
const DOOR_HEIGHT = 2.4

const SLIDE_ID = /^(?:deck-\d+-[a-z0-9]+|slides)-slide-(\d{3,})$/

function finite(value: unknown, limit = 10_000): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit
}

function vec3(value: unknown): [number, number, number] | null {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(n => finite(n))) return null
  return [value[0], value[1], value[2]]
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length < 200 ? value : null
}

/** 0 is a cut, 4 is the longest. Anything else (missing, NaN) is the default, about 1.2 s. */
export function readSlideTransitionSeconds(value: unknown): number {
  if (!finite(value, 1_000)) return SLIDE_TRANSITION_DEFAULT
  return Math.min(SLIDE_TRANSITION_MAX, Math.max(0, value))
}

/** Yaw 0 faces +z. The same forward a world's spawn uses. */
export function yawForward(yaw: number): [number, number, number] {
  return [Math.sin(yaw), 0, Math.cos(yaw)]
}

/** Frames a rest landing may try before it gives up. A confirmed arrival ends it at once. */
export const SLIDE_SETTLE_FRAMES = 90

/**
 * Whether this frame should put the presenter on the stand.
 * The check repeats until the pose matches, the window ends, or Walk/Exit releases it.
 * A missing pose spends nothing. One confirmed arrival ends the request, so a later step is not pulled back.
 * The facing is `stand.yaw` itself. Yaw 0 looks down a corridor; the corridor stand is −π/2, at the picture.
 */
export function settleLanding(
  pose: { position: readonly [number, number, number]; yaw: number } | null,
  stand: { position: readonly [number, number, number]; yaw: number },
  frames: number,
  budget = SLIDE_SETTLE_FRAMES,
  released = false,
): { teleport: boolean; frames: number } {
  if (released || frames >= budget) return { teleport: false, frames: Math.max(frames, budget) }
  if (!pose) return { teleport: false, frames }
  const dx = pose.position[0] - stand.position[0]
  const dy = pose.position[1] - stand.position[1]
  const dz = pose.position[2] - stand.position[2]
  const turn = Math.atan2(Math.sin(pose.yaw - stand.yaw), Math.cos(pose.yaw - stand.yaw))
  const arrived = dx * dx + dy * dy + dz * dz <= 0.16 && Math.abs(turn) <= 0.02
  if (arrived) return { teleport: false, frames: budget }
  const next = frames + 1
  return { teleport: next <= budget, frames: next }
}

function yawOf(forward: [number, number, number]): number {
  return Math.atan2(forward[0], forward[2])
}

function readDoor(raw: unknown, stand: SlidePose, board: SlideBoardPose): SlideDoorway {
  const fallback = doorwayThrough(stand, board)
  if (!raw || typeof raw !== 'object') return fallback
  const row = raw as { position?: unknown; yaw?: unknown; width?: unknown; height?: unknown }
  const position = vec3(row.position)
  if (!position) return fallback
  return {
    position,
    yaw: finite(row.yaw, 100) ? row.yaw : fallback.yaw,
    width: finite(row.width, 20) && row.width > 0.4 ? row.width : DOOR_WIDTH,
    height: finite(row.height, 20) && row.height > 0.8 ? row.height : DOOR_HEIGHT,
  }
}

/** How far every stand sits from its board, for the whole deck. 1 is the distance the line-up was built at. */
export const STAND_SCALE_MIN = 0.2
export const STAND_SCALE_MAX = 2
export const STAND_SCALE_DEFAULT = 1

/** A missing, NaN, or out-of-range value is today's distance. The slider steps by a hundredth. */
export function readStandScale(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return STAND_SCALE_DEFAULT
  const clamped = Math.min(STAND_SCALE_MAX, Math.max(STAND_SCALE_MIN, value))
  return Math.round(clamped * 100) / 100
}

/**
 * The stand, moved along the line from its board. Scale 1 returns the same pose, yaw included.
 * Any other scale turns to face the board, so the slide stays centred when the presenter steps back.
 * Yaw 0 faces +z. Forward is (sin yaw, 0, cos yaw), so facing the board is atan2(dx, dz).
 */
export function standAtScale(board: readonly [number, number, number], stand: SlidePose, scale: number): SlidePose {
  const sized = readStandScale(scale)
  if (sized === STAND_SCALE_DEFAULT) return stand
  const x = board[0] + (stand.position[0] - board[0]) * sized
  const z = board[2] + (stand.position[2] - board[2]) * sized
  const dx = board[0] - x
  const dz = board[2] - z
  const yaw = Math.hypot(dx, dz) < 0.05 ? stand.yaw : Math.atan2(dx, dz)
  return { position: [x, stand.position[1], z], yaw }
}

/** The place the presenter actually stands in. The saved place is not rewritten. Scale 1 is that same object. */
export function withStandScale(place: SlidePlace, scale: number): SlidePlace {
  if (readStandScale(scale) === STAND_SCALE_DEFAULT) return place
  const stand = standAtScale(place.board.position, place.stand, scale)
  const opened = doorwayThrough(stand, place.board)
  return {
    ...place,
    stand,
    doorway: { ...opened, width: place.doorway.width, height: place.doorway.height },
  }
}

/** The opening is the slide. It sits on the board and the flight goes from the stand through the picture. */
export function doorwayThrough(stand: SlidePose, board: SlideBoardPose): SlideDoorway {
  const toward: [number, number, number] = [
    board.position[0] - stand.position[0],
    0,
    board.position[2] - stand.position[2],
  ]
  const length = Math.hypot(toward[0], toward[2])
  const yaw = length < 0.05 ? stand.yaw : yawOf(toward)
  return {
    position: [board.position[0], 0, board.position[2]],
    yaw,
    width: DOOR_WIDTH,
    height: DOOR_HEIGHT,
  }
}

function readPlace(raw: unknown): SlidePlace | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as Record<string, unknown>
  const slideId = text(row.slideId)
  const groundPresetId = text(row.groundPresetId)
  const skyBackgroundId = text(row.skyBackgroundId)
  const boardPos = vec3((row.board as { position?: unknown } | undefined)?.position)
  const boardRot = vec3((row.board as { rotation?: unknown } | undefined)?.rotation)
  const boardScale = (row.board as { scale?: unknown } | undefined)?.scale
  const standPos = vec3((row.stand as { position?: unknown } | undefined)?.position)
  if (!slideId || !groundPresetId || !skyBackgroundId || !boardPos || !boardRot || !finite(boardScale, 100) || boardScale <= 0 || !standPos) return null
  const stand: SlidePose = { position: standPos, yaw: finite((row.stand as { yaw?: unknown }).yaw, 100) ? (row.stand as { yaw: number }).yaw : 0 }
  const board: SlideBoardPose = { position: boardPos, rotation: boardRot, scale: boardScale }
  const step: PlaceStep = row.step === 'still' ? 'still' : 'fly'
  const lights = Array.isArray(row.lights) ? row.lights.filter((light): light is WorldLight => Boolean(light && typeof light === 'object' && typeof (light as WorldLight).id === 'string' && typeof (light as WorldLight).type === 'string')) : []
  const craftedScenes = Array.isArray(row.craftedScenes) ? row.craftedScenes.filter((scene): scene is CraftedScene => Boolean(scene && typeof scene === 'object' && typeof (scene as CraftedScene).id === 'string' && !SLIDE_ID.test((scene as CraftedScene).id))) : []
  const catalogPlacements = Array.isArray(row.catalogPlacements) ? row.catalogPlacements.filter((item): item is CatalogPlacement => Boolean(item && typeof item === 'object' && typeof (item as CatalogPlacement).id === 'string' && !SLIDE_ID.test((item as CatalogPlacement).id))) : []
  return { slideId, groundPresetId, skyBackgroundId, lights, craftedScenes, catalogPlacements, board, stand, doorway: readDoor(row.doorway, stand, board), step }
}

/** Places a world actually carried. A missing or broken list is none: the gallery, as before. */
export function readSlidePlaces(value: unknown): SlidePlace[] {
  if (!Array.isArray(value)) return []
  const places: SlidePlace[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const place = readPlace(entry)
    if (!place || seen.has(place.slideId)) continue
    seen.add(place.slideId)
    places.push(place)
  }
  return places
}

/**
 * Place-mode only when every slide has a place. One missing place, or none at all, keeps the gallery,
 * so a half-built deck and every saved deck still show every board.
 */
export function placeMode(slideIds: readonly string[], places: readonly SlidePlace[]): boolean {
  if (slideIds.length === 0 || places.length === 0) return false
  const have = new Set(places.map(place => place.slideId))
  return slideIds.every(id => have.has(id))
}

export function placeFor(slideId: string, places: readonly SlidePlace[]): SlidePlace | null {
  return places.find(place => place.slideId === slideId) ?? null
}

/** The current place, and the next one in deck order. Never more than those two. */
export function placesInMemory(slideIds: readonly string[], places: readonly SlidePlace[], index: number): { current: SlidePlace; next: SlidePlace | null } | null {
  if (!placeMode(slideIds, places)) return null
  const current = placeFor(slideIds[Math.min(slideIds.length - 1, Math.max(0, index))], places)
  if (!current) return null
  const nextId = slideIds[index + 1]
  return { current, next: nextId ? placeFor(nextId, places) : null }
}

/** The picture is this many times as wide as it is tall when the file has not loaded yet. 16:9, the demo deck and a normal export. */
export const SLIDE_PICTURE_ASPECT = 16 / 9
/** How thick the board's own edge is. It sits outside the picture, so it does not cross the text. */
export const PICTURE_FRAME_THICKNESS = 0.07

/** Width and height of the drawn picture. A missing aspect is 16:9, which is outside a 4:3 or a portrait. */
export function pictureSize(height: number, aspect: number): { width: number; height: number } {
  const h = Number.isFinite(height) && height > 0 ? height : 0
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : SLIDE_PICTURE_ASPECT
  return { width: h * ratio, height: h }
}

/**
 * The frame around a picture. The side bars start at the picture's edge and grow outward.
 * A 16:9 slide is wider than the old fixed 1.4 board, so those bars used to cut the text.
 */
export function frameOutsidePicture(height: number, aspect: number, thickness = PICTURE_FRAME_THICKNESS): {
  pictureWidth: number
  pictureHeight: number
  innerHalfWidth: number
  innerHalfHeight: number
  sideBarX: number
  topBarY: number
  barSpan: number
  thickness: number
} {
  const { width, height: h } = pictureSize(height, aspect)
  const t = Number.isFinite(thickness) && thickness > 0 ? thickness : PICTURE_FRAME_THICKNESS
  return {
    pictureWidth: width,
    pictureHeight: h,
    innerHalfWidth: width / 2,
    innerHalfHeight: h / 2,
    sideBarX: width / 2 + t / 2,
    topBarY: h / 2 + t / 2,
    barSpan: width + t * 2,
    thickness: t,
  }
}

/** How far the board and its frame reach along `dir` from the board's centre. `dir` is a unit yaw forward. */
function boardReach(place: SlidePlace, dir: readonly [number, number, number], aspect: number): number {
  const yaw = place.board.rotation?.[1] ?? 0
  const along = Math.abs(Math.cos(yaw) * dir[0] - Math.sin(yaw) * dir[2])
  const { width } = pictureSize(place.board.scale, aspect)
  return along * (width / 2) + PICTURE_FRAME_THICKNESS
}

/**
 * Where the next place sits while it waits past the picture.
 * The stand is at least `gap` metres beyond the doorway, along the flight.
 * The next board is pushed further when it would hang back through the current picture:
 * alley slide 2 flies toward +x, and slide 3's board sits on the near side of its own stand.
 * This is the Places flight only. Carousel is not chosen from the coordinates.
 * A fixed line-up, including Carousel, stands where it was laid out and does not use this mount.
 * Its own numbers stay in its own frame; this is only the mount.
 */
export function nextPlaceOrigin(current: SlidePlace, next: SlidePlace, gap = 2.4, aspect = SLIDE_PICTURE_ASPECT): [number, number, number] {
  const dir = yawForward(current.doorway.yaw)
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : SLIDE_PICTURE_ASPECT
  const along = (point: readonly [number, number, number]) => point[0] * dir[0] + point[2] * dir[2]
  const homeFar = along(current.board.position) + boardReach(current, dir, ratio)
  const clearance = 0.35
  const boardDistance = homeFar + clearance - along(current.doorway.position) + along(next.stand.position) - along(next.board.position) + boardReach(next, dir, ratio)
  const distance = Math.max(gap, boardDistance)
  return [
    current.doorway.position[0] + dir[0] * distance - next.stand.position[0],
    current.doorway.position[1] - next.stand.position[1],
    current.doorway.position[2] + dir[2] * distance - next.stand.position[2],
  ]
}

/** A still step swaps the room around one stand. The next place's feet land on this place's feet. */
export function stillPlaceOrigin(current: SlidePlace, next: SlidePlace): [number, number, number] {
  return [
    current.stand.position[0] - next.stand.position[0],
    current.stand.position[1] - next.stand.position[1],
    current.stand.position[2] - next.stand.position[2],
  ]
}

/** Offset of the incoming room's group. A still crossfade shares the stand. A flight clears the picture. A place with no doorway cannot fly, so it uses the still offset. */
export function placeMountOrigin(current: SlidePlace, next: SlidePlace): [number, number, number] {
  if (current.step === 'still' || !current.doorway) return stillPlaceOrigin(current, next)
  return nextPlaceOrigin(current, next)
}

/** Written onto a world only when it has places. A gallery save stays the shape it has today. */
export function slideDeckForSave(places: readonly SlidePlace[], seconds: number, effect?: unknown): { slidePlaces?: SlidePlace[]; slideTransitionSeconds?: number; slideEffect?: SlideEffect } {
  if (places.length === 0) return {}
  return {
    slidePlaces: places.slice(),
    slideTransitionSeconds: readSlideTransitionSeconds(seconds),
    slideEffect: readSlideEffect(effect),
  }
}

function light(id: string, type: WorldLight['type'], color: string, intensity: number, position: [number, number, number]): WorldLight {
  return { id, type, color, intensity, position, visible: true }
}

function box(name: string, position: [number, number, number], scale: [number, number, number], color: string): CraftedScene {
  return {
    id: name,
    name,
    prompt: '',
    position: [0, 0, 0],
    createdAt: new Date(0).toISOString(),
    objects: [{ type: 'box', position, scale, color, roughness: 0.8, metalness: 0.05 }],
  }
}

/** Two rough places for the flight: a grey room, then the same stand out in the open. Not the show deck. Both fly. */
export function roughStepPlaces(): { slideIds: [string, string]; places: [SlidePlace, SlidePlace] } {
  const board: SlideBoardPose = { position: [0, 1.15, -4.2], rotation: [0, 0, 0], scale: 2.4 }
  const stand: SlidePose = { position: [0, 0, 2.4], yaw: Math.PI }
  const doorway = doorwayThrough(stand, board)
  const room: SlidePlace = {
    slideId: 'slides-slide-001',
    groundPresetId: 'none',
    skyBackgroundId: 'night007',
    lights: [light('craft_room_ambient', 'ambient', '#c8c2b8', 0.35, [0, 0, 0]), light('craft_room_lamp', 'point', '#ffd2a1', 2.2, [1.6, 2.4, 0.2])],
    craftedScenes: [
      box('craft_room_floor', [0, -0.06, 0.5], [9, 0.12, 11], '#6e6a66'),
      box('craft_room_ceiling', [0, 3.1, 0.5], [9, 0.12, 11], '#4a4744'),
      box('craft_room_wall_left', [-4.4, 1.5, 0.5], [0.16, 3, 11], '#8a8680'),
      box('craft_room_wall_right', [4.4, 1.5, 0.5], [0.16, 3, 11], '#8a8680'),
      box('craft_room_jamb_left', [-3.2, 1.5, -4.9], [3.4, 3, 0.16], '#7d7974'),
      box('craft_room_jamb_right', [3.2, 1.5, -4.9], [3.4, 3, 0.16], '#7d7974'),
      box('craft_room_plant', [-3.1, 0.45, -3.2], [0.45, 0.9, 0.45], '#3f6b3a'),
      box('craft_room_projector', [0.2, 2.7, 1.5], [0.7, 0.22, 0.9], '#2a2724'),
    ],
    catalogPlacements: [],
    board, stand, doorway,
    step: 'fly',
  }
  const land: SlidePlace = {
    slideId: 'slides-slide-002',
    groundPresetId: 'grass',
    skyBackgroundId: 'clear_day',
    lights: [light('craft_land_ambient', 'ambient', '#fff6e4', 0.7, [0, 0, 0]), light('craft_land_sun', 'directional', '#fff1c8', 1.3, [8, 14, 6])],
    craftedScenes: [
      box('craft_land_floor', [0, -0.06, 0.5], [28, 0.12, 28], '#3f6b3a'),
      box('craft_land_hill', [-6, 0.8, -8], [7, 1.6, 5], '#6a8f45'),
      box('craft_land_ridge', [7, 1.2, -6], [5, 2.4, 8], '#87a35c'),
      box('craft_land_stone', [3.2, 0.25, -1.4], [0.8, 0.5, 0.6], '#b7b1a6'),
    ],
    catalogPlacements: [],
    board, stand, doorway,
    step: 'fly',
  }
  return { slideIds: [room.slideId, land.slideId], places: [room, land] }
}

/** Three plain places for a check of the flight. No show, no animals, no office. */
export function neutralPlaces(): { slideIds: string[]; places: SlidePlace[] } {
  const { places } = roughStepPlaces()
  const [room, land] = places
  const court: SlidePlace = {
    ...land,
    slideId: 'slides-slide-003',
    groundPresetId: 'none',
    skyBackgroundId: 'stars',
    lights: [light('craft_court_ambient', 'ambient', '#d7d2ea', 0.55, [0, 0, 0]), light('craft_court_lamp', 'point', '#f0e2ff', 1.6, [0, 2.8, 1])],
    craftedScenes: [
      box('craft_court_floor', [0, -0.06, 0.5], [16, 0.12, 16], '#8d887f'),
      box('craft_court_wall', [0, 1.2, -6.2], [12, 2.4, 0.2], '#6d675f'),
      box('craft_court_plinth', [-2.4, 0.35, -1.2], [1.2, 0.7, 1.2], '#b7a48a'),
    ],
  }
  return { slideIds: [room.slideId, land.slideId, court.slideId], places: [room, land, court] }
}
