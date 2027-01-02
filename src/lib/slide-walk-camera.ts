import { Matrix4, Vector3, type Group } from 'three'

// Use the mounted board transforms, including hand placement and parent groups.
const boards = new Map<Group, { halfWidth: number; height: number }>()
export function registerWalkBoard(group: Group, width: number, height: number) {
  boards.set(group, { halfWidth: width / 2, height })
  return () => { boards.delete(group) }
}

const inverse = new Matrix4()
const start = new Vector3()
const end = new Vector3()
const pivot = new Vector3()
const BOARD_CLEARANCE = 0.22

/** Shorten the actual shoulder boom, without changing its orbit, aim or saved zoom.
 * Both sides block. Pull in immediately and ease back out as the edge clears. */
export function followSlideCamera(eye: Vector3, feet: Vector3, scale: number,
  state: { reach: number }, dt: number): boolean {
  if (!boards.size) {
    state.reach = Infinity
    return false
  }
  pivot.copy(feet)
  pivot.y += 1.6 * scale
  const length = pivot.distanceTo(eye)
  let limit = length
  for (const [group, board] of boards) {
    group.updateWorldMatrix(true, false)
    inverse.copy(group.matrixWorld).invert()
    start.copy(pivot).applyMatrix4(inverse)
    end.copy(eye).applyMatrix4(inverse)
    // Intersect the whole frame clearance. Near-parallel booms can enter through a side edge.
    let enter = 0
    let exit = 1
    for (let axis = 0; axis < 3; axis++) {
      const lo = axis === 0 ? -board.halfWidth - BOARD_CLEARANCE : -BOARD_CLEARANCE
      const hi = BOARD_CLEARANCE + (axis === 0 ? board.halfWidth : axis === 1 ? board.height : 0)
      const a = start.getComponent(axis)
      const d = end.getComponent(axis) - a
      if (Math.abs(d) < 1e-8) {
        if (a < lo || a > hi) exit = -1
      } else {
        const u = (lo - a) / d, v = (hi - a) / d
        enter = Math.max(enter, Math.min(u, v))
        exit = Math.min(exit, Math.max(u, v))
      }
    }
    // A player already against a board can pull the camera away on the same side.
    if (enter === 0 && start.z * end.z >= 0 && Math.abs(end.z) >= Math.abs(start.z)) continue
    if (enter <= exit) limit = Math.min(limit, enter * length)
  }
  if (state.reach < limit) limit = Math.min(limit, state.reach + dt * 7)
  state.reach = limit < length ? limit : Infinity
  if (limit >= length) return false
  eye.lerpVectors(pivot, eye, limit / length)
  return limit < 0.7 * scale
}
