import type { Object3D } from 'three'

// Only a mounted personal door can supply an action. An object loaded from a world may use
// the same id or model, so never use serialized userData to decide where to take the player.
export const personalDoorActions = new WeakMap<Object3D, () => void>()
export const FIXED_BOARD = Symbol('fixed Studio board')

/** The first selectable object or personal door on the way up from the mesh the finger hit. */
export function touchTarget(object: Object3D | null): string | (() => void) | typeof FIXED_BOARD | null {
  for (let current = object; current; current = current.parent) {
    if (current.userData?.fixedStudioBoard === true) return FIXED_BOARD
    const open = personalDoorActions.get(current)
    if (open) return open
    const id = current.userData?.oasisObjectId
    if (typeof id === 'string' && id.length > 0) return id
  }
  return null
}
