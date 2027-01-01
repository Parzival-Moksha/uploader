// Gallery light rails (Architect, 31 Dec 2026). Two thin bars beside a corridor.
// Alley, Arc, and Ring boards cross those bars, so those line-ups draw none.
// Frame: y up, yaw 0 faces +z, forward = yawForward. A board's position is the bottom centre.
// Local +z is the picture face. Local +x, the picture width, is up × face.

import type { AlignmentId } from './powerpoint-presets'
import { SLIDE_BOARD_ASPECT_MAX } from './slide-gallery'
import { PICTURE_FRAME_THICKNESS, SLIDE_PICTURE_ASPECT, pictureSize, placeMountOrigin, yawForward, type SlidePlace } from './slide-place'

export interface RailBox {
  position: [number, number, number]
  size: [number, number, number]
}

/** The two corridor rails. x = ±3.6, height 2.6, running along z. */
export const GALLERY_STRIPS: readonly RailBox[] = [
  { position: [-3.6, 2.6, 6], size: [0.08, 0.08, 22] },
  { position: [3.6, 2.6, 6], size: [0.08, 0.08, 22] },
]

const STRIP_LINEUPS: ReadonlySet<AlignmentId> = new Set(['places', 'straight-gallery'])

type NotedAspect = { aspect: number; measured: boolean; imageUrl?: string }
const notedAspects = new Map<string, NotedAspect>()

/**
 * Remember the picture ImagePlaneRenderer will draw. A measurement from the file wins over the
 * placement's planned shape. A new file replaces both.
 * Returns true when the remembered shape changed.
 */
export function notePictureAspect(slideId: string, aspect: number, measured = false, imageUrl?: string): boolean {
  if (!slideId || !(aspect > 0) || !Number.isFinite(aspect)) return false
  const prior = notedAspects.get(slideId)
  if (prior && imageUrl && prior.imageUrl && prior.imageUrl !== imageUrl) {
    notedAspects.set(slideId, { aspect, measured, imageUrl })
    return true
  }
  if (prior?.measured && !measured) return false
  const next: NotedAspect = { aspect, measured, imageUrl: imageUrl ?? prior?.imageUrl }
  if (prior && prior.aspect === next.aspect && prior.measured === next.measured && prior.imageUrl === next.imageUrl) return false
  notedAspects.set(slideId, next)
  return true
}

/** The picture's width over height. Unknown pictures use the widest legal board, so a 16:9 guess cannot leave a wider picture across a rail. */
export function placedPictureAspect(place: { slideId?: string }): number {
  const noted = place.slideId ? notedAspects.get(place.slideId) : undefined
  return noted && noted.aspect > 0 ? noted.aspect : SLIDE_BOARD_ASPECT_MAX
}

export function resetPictureAspects(): void {
  notedAspects.clear()
}

export interface BoardSlab {
  /** Bottom centre of the picture. */
  position: readonly [number, number, number]
  /** Board rotation.y. */
  yaw: number
  /** Picture height. The board's scale. */
  height: number
  aspect?: number
  /** Metres of climb above this pose. Rise starts here and lands on the pose, so a rail anywhere on that path counts. */
  rise?: number
}

type V3 = [number, number, number]

/** Picture face and width from the board yaw. yaw 0: face (0,0,1), right (1,0,0). yaw π/2: face (1,0,0), right (0,0,-1). */
export function boardAxes(yaw: number): { right: V3; up: V3; face: V3 } {
  const face = yawForward(yaw)
  const up: V3 = [0, 1, 0]
  const right: V3 = [up[1] * face[2] - up[2] * face[1], up[2] * face[0] - up[0] * face[2], up[0] * face[1] - up[1] * face[0]]
  return { right, up, face }
}

function dot(a: readonly number[], b: readonly number[]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/** True when the rail box overlaps the picture, including the frame that grows outside it. */
export function railMeetsBoard(rail: RailBox, board: BoardSlab): boolean {
  const { width, height } = pictureSize(board.height, board.aspect ?? SLIDE_PICTURE_ASPECT)
  const { right, up, face } = boardAxes(board.yaw)
  const climb = board.rise !== undefined && board.rise > 0 ? board.rise : 0
  const boardHalf: V3 = [width / 2 + PICTURE_FRAME_THICKNESS, height / 2 + PICTURE_FRAME_THICKNESS + climb / 2, PICTURE_FRAME_THICKNESS]
  const boardCentre: V3 = [board.position[0], board.position[1] + height / 2 + climb / 2, board.position[2]]
  const railHalf: V3 = [rail.size[0] / 2, rail.size[1] / 2, rail.size[2] / 2]
  const world: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  const slab = [right, up, face]
  const delta: V3 = [boardCentre[0] - rail.position[0], boardCentre[1] - rail.position[1], boardCentre[2] - rail.position[2]]
  const axes: V3[] = [...world, ...slab]
  for (const worldAxis of world) for (const slabAxis of slab) axes.push(cross(worldAxis, slabAxis))
  for (const axis of axes) {
    const length = Math.hypot(axis[0], axis[1], axis[2])
    if (length < 1e-8) continue
    const normal: V3 = [axis[0] / length, axis[1] / length, axis[2] / length]
    let reach = 0
    for (let i = 0; i < 3; i += 1) reach += railHalf[i] * Math.abs(dot(world[i], normal)) + boardHalf[i] * Math.abs(dot(slab[i], normal))
    if (Math.abs(dot(delta, normal)) > reach + 1e-4) return false
  }
  return true
}

/**
 * The rail box occupies the space between the camera and the visitor.
 * The filmed corridor at 2x stands the eye outside the near bar, and that bar then
 * crosses the presenter. The straight line to the feet passes under the bar, so this
 * uses the box between the two points, which is the gap the bar actually fills.
 */
export function railBetweenCameraAndVisitor(
  rail: RailBox,
  eye: readonly [number, number, number],
  visitor: readonly [number, number, number],
): boolean {
  for (let axis = 0; axis < 3; axis += 1) {
    const half = rail.size[axis] / 2
    const low = rail.position[axis] - half
    const high = rail.position[axis] + half
    const near = Math.min(eye[axis], visitor[axis])
    const far = Math.max(eye[axis], visitor[axis])
    if (high < near || low > far) return false
  }
  return true
}

/**
 * Rails for this line-up. Places and a straight gallery keep a rail that misses every board.
 * Alley, Arc, and Ring get none: those boards sit across the corridor bars.
 * A rail between the camera and the visitor is in the way, so it drops too.
 */
export function galleryStrips(
  alignment: AlignmentId,
  boards: readonly BoardSlab[],
  view?: { eye: readonly [number, number, number]; visitor: readonly [number, number, number] },
): RailBox[] {
  if (!STRIP_LINEUPS.has(alignment)) return []
  // Keep the entry span, then extend the two strips to the last corridor board.
  // Test visibility against the same boxes the stage actually mounts.
  const strips = alignment !== 'straight-gallery' ? GALLERY_STRIPS : GALLERY_STRIPS.map(({ position, size }): RailBox => {
    const near = position[2] + size[2] / 2
    const far = boards.reduce((z, board) => Math.min(z, board.position[2] - 5), position[2] - size[2] / 2)
    return { position: [position[0], position[1], (near + far) / 2], size: [size[0], size[1], near - far] }
  })
  return strips.filter(rail => {
    if (boards.some(board => railMeetsBoard(rail, board))) return false
    if (view && railBetweenCameraAndVisitor(rail, view.eye, view.visitor)) return false
    return true
  })
}

type MountedRoom = {
  board: { position: readonly [number, number, number] }
  stand?: { position: readonly [number, number, number] }
  doorway?: SlidePlace['doorway']
  step?: string
}

/**
 * World position of a board as the stage draws it. The first place is the home room, at its saved board.
 * The second place is the incoming room: its group sits at placeMountOrigin, and the picture moves with it.
 */
export function mountedBoardAt<T extends MountedRoom>(places: readonly T[], place: T): [number, number, number] {
  const saved = place.board.position
  const at: [number, number, number] = [saved[0], saved[1], saved[2]]
  const home = places[0]
  const incoming = places[1]
  if (!home || incoming !== place) return at
  const origin = placeMountOrigin(home as unknown as SlidePlace, incoming as unknown as SlidePlace)
  return [at[0] + origin[0], at[1] + origin[1], at[2] + origin[2]]
}
