// What the Forms front door's pill says (Architect, 15 Dec 2026). Pure, so it is tested.
import { findNearestSpatialWebObject, type SpatialWebObject } from './spatial-web'

/** Is the walker within reach of the altar? The very check F and the action button make (findNearestSpatialWebObject: 3-D
 *  distance, the object's own reach, a moved object's transform), so the pill never says "press F" when F would do nothing. */
export function formsDoorInReach(
  actor: [number, number, number] | null | undefined,
  altar: SpatialWebObject,
  transforms: Record<string, { position?: [number, number, number] } | undefined> = {},
): boolean {
  return findNearestSpatialWebObject([altar], actor, transforms)?.id === altar.id
}

export function formsDoorHint(near: boolean, mobile: boolean): { title: string; sub: string } {
  if (near) return { title: 'Paste your Google Form link', sub: mobile ? 'Tap here, or the action button' : 'Click here, or press F' }
  return { title: 'Walk to the glowing altar', sub: mobile ? 'Left thumbstick to walk, or tap here to skip ahead' : 'W A S D to walk, or click here to skip ahead' }
}
