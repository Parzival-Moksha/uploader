// Present keeps the eye above the stand, level with the picture. The look is the picture's centre.
// The scene's own vertical fov stays when that picture already fits.
// A closer stand, or a tall phone, widens it until every corner is inside the view.

import { readStandScale, STAND_SCALE_MAX, STAND_SCALE_MIN, yawForward } from './slide-place'

export type PresentBoard = {
  /** Bottom centre of the picture. */
  position: readonly [number, number, number]
  /** Board yaw. Local +z is the face, the same forward as yawForward. */
  yaw: number
  height: number
  aspect: number
}

export type PresentFrame = {
  look: [number, number, number]
  fov: number
}

/** As wide as this fit goes. 110° still crops a 390×844 corridor at 0.7×. */
export const PRESENT_FOV_MAX = 170

// Reading distances, in slide heights. The reference is Ring at 1x (2.8 m from a 2.4 m slide).
// The closest one leaves a 2% margin around the slide, whatever the shape of the window.
const READING_REFERENCE = 2.8 / 2.4
const READING_CLOSE = 1.02 * ((16 / 9) / (16 / 10)) / (2 * Math.tan(75 * Math.PI / 360))

function readingDistance(standScale: number): number {
  return standScale < 1
    ? READING_CLOSE + (READING_REFERENCE - READING_CLOSE) * ((standScale - STAND_SCALE_MIN) / (1 - STAND_SCALE_MIN))
    : READING_REFERENCE * standScale
}

/**
 * The zoom a person reads: how large the slide is next to 1x. A deck saves the distance of its stands instead,
 * so a saved deck keeps its look and only the number beside the slider is turned round.
 */
export function zoomOfStandScale(standScale: unknown): number {
  return READING_REFERENCE / readingDistance(readStandScale(standScale))
}

export function standScaleOfZoom(zoom: number): number {
  const distance = READING_REFERENCE / zoom
  return readStandScale(distance < READING_REFERENCE
    ? STAND_SCALE_MIN + (1 - STAND_SCALE_MIN) * ((distance - READING_CLOSE) / (READING_REFERENCE - READING_CLOSE))
    : distance / READING_REFERENCE)
}

export const SLIDE_ZOOM_STEP = 0.02
export const SLIDE_ZOOM_MIN = zoomOfStandScale(STAND_SCALE_MAX)
/** Rounded up to a whole step: a slider stops at its last step below the end, and would never reach the closest view. */
export const SLIDE_ZOOM_MAX = Math.ceil(zoomOfStandScale(STAND_SCALE_MIN) / SLIDE_ZOOM_STEP) * SLIDE_ZOOM_STEP

/**
 * Frame `board` from `eye` for a perspective camera of `viewAspect` (width / height).
 * `sceneFov` is the vertical fov already on the camera, in degrees. The result never
 * narrows that fov. The eye is not moved.
 */
export function framePresentPicture(
  eye: readonly [number, number, number],
  board: PresentBoard,
  viewAspect: number,
  sceneFov: number,
): PresentFrame {
  const height = board.height
  const look: [number, number, number] = [board.position[0], board.position[1] + height / 2, board.position[2]]
  if (!(height > 0) || !(board.aspect > 0) || !(viewAspect > 0) || !(sceneFov > 0)) return { look, fov: sceneFov }
  const towardX = look[0] - eye[0]
  const towardY = look[1] - eye[1]
  const towardZ = look[2] - eye[2]
  const distance = Math.hypot(towardX, towardY, towardZ)
  if (!(distance > 1e-4)) return { look, fov: sceneFov }
  // Three.js lookAt: the camera's +z points from the picture back to the eye.
  const zx = -towardX / distance
  const zy = -towardY / distance
  const zz = -towardZ / distance
  // Camera right is world up × that z. (0, 1, 0) × z = (zz, 0, -zx).
  let rightX = zz
  let rightY = 0
  let rightZ = -zx
  const rightLength = Math.hypot(rightX, rightY, rightZ)
  if (!(rightLength > 1e-8)) return { look, fov: sceneFov }
  rightX /= rightLength
  rightY /= rightLength
  rightZ /= rightLength
  const upX = zy * rightZ - zz * rightY
  const upY = zz * rightX - zx * rightZ
  const upZ = zx * rightY - zy * rightX
  // The picture's width runs along the board's local +x. yawForward is local +z,
  // and rotation.y sends local +x to (forward.z, 0, −forward.x).
  const [faceX, , faceZ] = yawForward(board.yaw)
  const widthX = faceZ
  const widthZ = -faceX
  const halfWidth = (height * board.aspect) / 2
  let span = 0
  for (const side of [-halfWidth, halfWidth]) {
    for (const up of [0, height]) {
      const px = board.position[0] + widthX * side - eye[0]
      const py = board.position[1] + up - eye[1]
      const pz = board.position[2] + widthZ * side - eye[2]
      const viewX = px * rightX + py * rightY + pz * rightZ
      const viewY = px * upX + py * upY + pz * upZ
      const viewZ = px * zx + py * zy + pz * zz
      if (!(viewZ < -1e-4)) continue
      const ahead = -viewZ
      span = Math.max(span, Math.abs(viewY) / ahead, Math.abs(viewX) / (ahead * viewAspect))
    }
  }
  if (!(span > 0)) return { look, fov: sceneFov }
  // Two percent inside the edge, so a corner is not on the clip plane.
  const needed = (2 * Math.atan(span * 1.02) * 180) / Math.PI
  return { look, fov: Math.max(sceneFov, Math.min(PRESENT_FOV_MAX, needed)) }
}

type Point = [number, number, number]
export type PictureView = PresentFrame & { eye: Point; feet: Point; board: PresentBoard }
type Stop = { feet: Point; board: PresentBoard; readingZoom?: number }

export type PictureFlight = {
  /** The same path as the body, sampled between the two reading eyes. */
  path?: (start: Point, end: Point) => Point
  destination: Stop
  feet: Point
  progress: number
  /** A second press leaves from the last rendered view, including its half-finished turn. */
  interrupted: PictureView | null
}

function angles({ eye, look }: PictureView) {
  const x = look[0] - eye[0]
  const z = look[2] - eye[2]
  return { yaw: Math.atan2(x, z), pitch: Math.atan2(look[1] - eye[1], Math.hypot(x, z)) }
}

/**
 * The same framing supplies rest, both ends of a flight and the landing.
 * Travel supplies only the eye position. Turn between the two pictures around world
 * up, independently of the body's heading, and ease pitch and lens with the turn.
 */
export function presentationView(home: Stop, flight: PictureFlight | null, aspect: number, sceneFov: number, presenting = true): PictureView {
  function frame({ feet, board, readingZoom }: Stop): PictureView {
    // A zoom unit is the same reading distance for every layout.
    // Vary distance continuously, even on a tall phone.
    if (presenting && readingZoom != null && board.height > 0 && board.aspect > 0 && aspect > 0) {
      const [x, y, z] = board.position
      const [fx, , fz] = yawForward(board.yaw)
      const span = Math.max(1, board.aspect / aspect)
      const lensSlope = Math.tan(75 * Math.PI / 360) * span / ((16 / 9) / (16 / 10))
      const distance = board.height * readingDistance(readingZoom)
      const eye: Point = [x + fx * distance, y + board.height / 2, z + fz * distance]
      const lens = Math.min(PRESENT_FOV_MAX, 2 * Math.atan(lensSlope) * 180 / Math.PI)
      return { eye, feet, board, look: [x, eye[1], z], fov: lens }
    }
    // Change the lens height, never the stand or the height of the avatar.
    const eye: Point = [feet[0], presenting ? board.position[1] + board.height / 2 : feet[1] + 1.6, feet[2]]
    return { eye, feet, board, ...framePresentPicture(eye, board, aspect, sceneFov) }
  }
  if (!flight) return frame(home)
  const from = flight.interrupted ?? frame(home)
  const t = Math.max(0, Math.min(1, flight.progress))
  if (t === 0) return from
  const to = frame(flight.destination)
  if (t === 1) return to

  const a = angles(from)
  const b = angles(to)
  const u = t * t * (3 - 2 * t)
  const delta = b.yaw - a.yaw
  const yaw = a.yaw + u * Math.atan2(Math.sin(delta), Math.cos(delta))
  const pitch = a.pitch + u * (b.pitch - a.pitch)
  // Keep the lift of Rise/Swoop while easing between different picture heights.
  // An interrupted flight carries its own actual feet, independent of the lens.
  const feet = flight.feet
  const lift = from.eye[1] - from.feet[1]
  const eye: Point = presenting && home.readingZoom != null && flight.path
    ? flight.path(from.eye, to.eye)
    : [feet[0], feet[1] + lift + u * (to.eye[1] - to.feet[1] - lift), feet[2]]
  const flat = Math.cos(pitch)
  return {
    eye, feet,
    look: [eye[0] + flat * Math.sin(yaw), eye[1] + Math.sin(pitch), eye[2] + flat * Math.cos(yaw)],
    fov: from.fov + u * (to.fov - from.fov),
    board: from.board,
  }
}
