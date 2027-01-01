// While Present is up, a follower's body or name tag must not lie over the current slide.
// A point covers the picture when the ray from the camera through that point hits the
// board, and the point is in front of the board. Someone beside the board stays.
// Someone behind it is already hidden by the board and stays visible.

/** Extra metres around the picture. A tag that clips the frame still counts. */
export const SLIDE_COVER_PAD = 0.15
/** A hit this close to the camera is the camera itself, not a person. */
export const SLIDE_COVER_NEAR = 0.15
/** A sample this far past the board still counts, so a body standing in the picture does. */
export const SLIDE_COVER_SLACK = 0.35
/** Body height used when the avatar has not been measured. Matches the name-tag default. */
export const SLIDE_COVER_BODY_TOP = 1.75
/** Horizontal half-width of a standing body. Matches the village default. */
export const SLIDE_COVER_BODY_RADIUS = 0.38

export type CoverVec = readonly [number, number, number]

export type CoverBoard = {
  /** Bottom centre of the picture, in world metres. */
  position: CoverVec
  /** Board rotation.y. The picture faces (sin yaw, 0, cos yaw). */
  yaw: number
  /** Picture height. The board's scale. */
  height: number
  /** Picture width over height. */
  aspect: number
}

function dot2(ax: number, az: number, bx: number, bz: number): number {
  return ax * bx + az * bz
}

/**
 * True when `sample` lies on the camera's view of the picture.
 * The board is a quad: bottom centre, yaw, height, aspect. Both faces count.
 */
export function sampleCoversSlide(camera: CoverVec, sample: CoverVec, board: CoverBoard): boolean {
  const dx = sample[0] - camera[0]
  const dy = sample[1] - camera[1]
  const dz = sample[2] - camera[2]
  const dist = Math.hypot(dx, dy, dz)
  if (!(dist > 1e-6) || !(board.height > 0) || !(board.aspect > 0)) return false
  const inv = 1 / dist
  const dirx = dx * inv
  const diry = dy * inv
  const dirz = dz * inv
  const nx = Math.sin(board.yaw)
  const nz = Math.cos(board.yaw)
  // Right is the picture's normal crossed with up: (-cos yaw, 0, sin yaw).
  const rx = -Math.cos(board.yaw)
  const rz = Math.sin(board.yaw)
  const cx = board.position[0]
  const cy = board.position[1] + board.height / 2
  const cz = board.position[2]
  const denom = dirx * nx + dirz * nz
  if (Math.abs(denom) < 1e-8) return false
  const t = dot2(cx - camera[0], cz - camera[2], nx, nz) / denom
  if (!(t > SLIDE_COVER_NEAR)) return false
  if (t < dist - SLIDE_COVER_SLACK) return false
  const hx = camera[0] + dirx * t
  const hy = camera[1] + diry * t
  const hz = camera[2] + dirz * t
  const along = dot2(hx - cx, hz - cz, rx, rz)
  const up = hy - cy
  const halfW = (board.height * board.aspect) / 2 + SLIDE_COVER_PAD
  const halfH = board.height / 2 + SLIDE_COVER_PAD
  return Math.abs(along) <= halfW && Math.abs(up) <= halfH
}

/** Chest and head, at the centre and out to each side along the camera's right. */
export function bodyCoverSamples(
  feet: CoverVec,
  right: CoverVec,
  top = SLIDE_COVER_BODY_TOP,
  radius = SLIDE_COVER_BODY_RADIUS,
): CoverVec[] {
  const chestY = feet[1] + top * 0.55
  const headY = feet[1] + top * 0.92
  const out: CoverVec[] = []
  for (const y of [chestY, headY]) {
    for (const side of [0, radius, -radius]) {
      out.push([
        feet[0] + right[0] * side,
        y + right[1] * side,
        feet[2] + right[2] * side,
      ])
    }
  }
  return out
}
