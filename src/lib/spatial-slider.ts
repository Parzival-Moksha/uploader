// The slider's drag maths, pure (three only, no React): where a pointer ray meets the slider's own face, as a value.
// The slider is dragged by projecting the CURRENT pointer ray onto the plane the track lies in, so the knob follows the mouse along the
// track's axis however far the cursor drifts above, below or past the ends of the bar (no hit on the bar is needed; the old code read the
// point where the ray first hit a thin mesh, which went stale or missing the moment the cursor left it).
import * as THREE from 'three'

export function sliderSnap(progress: number, min: number, max: number, step: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0))
  const raw = min + p * (max - min)
  const snapped = step > 0 ? Math.round(raw / step) * step : raw
  return Math.min(max, Math.max(min, Number(snapped.toFixed(4))))
}

/** 0..1 along the track, from a world-space ray and the slider group's world matrix (the track runs along the group's x, centred, at local z = planeZ).
 *  null when the ray runs parallel to the face or the face is behind it. The result is clamped, so dragging past either end holds the end. */
export function sliderProgressFromRay(ray: THREE.Ray, groupMatrixWorld: THREE.Matrix4, planeZ: number, trackWidth: number): number | null {
  if (!(trackWidth > 0)) return null
  const inverse = groupMatrixWorld.clone().invert()
  const origin = ray.origin.clone().applyMatrix4(inverse)
  const direction = ray.direction.clone().transformDirection(inverse)
  if (Math.abs(direction.z) < 1e-6) return null
  const t = (planeZ - origin.z) / direction.z
  if (!(t >= 0)) return null
  const x = origin.x + t * direction.x
  return Math.min(1, Math.max(0, (x + trackWidth / 2) / trackWidth))
}

// ── Who owns the drag ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
// One slider instance, pressed by one pointer (one finger, or the mouse), owns a drag from its press to its release. A second finger can
// neither take the value nor end the first finger's drag, and a release that lands over ANOTHER slider (or panel) does not end this one:
// only the owning slider's own handlers, for the owning pointer, end it. While a drag is owned the camera controls stand down
// (OrbitControls listens on the canvas itself, so stopping the event inside the scene does not stop it; the camera reads this flag).
let dragOwner: { slider: object; pointerId: number } | null = null
const dragListeners = new Set<() => void>()

function notifyDrag() { dragListeners.forEach(fn => fn()) }

/** True when this slider and pointer now own the drag (they already did, or nobody did). False when another slider or pointer owns it. */
export function beginSliderDrag(slider: object, pointerId: number): boolean {
  if (dragOwner !== null && (dragOwner.slider !== slider || dragOwner.pointerId !== pointerId)) return false
  const changed = dragOwner === null
  dragOwner = { slider, pointerId }
  if (changed) notifyDrag()
  return true
}

export function isSliderDragOwner(slider: object, pointerId: number): boolean {
  return dragOwner !== null && dragOwner.slider === slider && dragOwner.pointerId === pointerId
}

export function isSliderDragActive(): boolean { return dragOwner !== null }

/** Ends the drag only when `slider` (and `pointerId`, when given) is the owner. True when a drag ended. */
export function endSliderDragFor(slider: object, pointerId?: number): boolean {
  if (dragOwner === null || dragOwner.slider !== slider) return false
  if (pointerId !== undefined && pointerId !== dragOwner.pointerId) return false
  dragOwner = null
  notifyDrag()
  return true
}

/** Test and recovery hook: frees the drag whoever owns it. */
export function resetSliderDrag(): void {
  if (dragOwner === null) return
  dragOwner = null
  notifyDrag()
}

export function subscribeSliderDrag(fn: () => void): () => void {
  dragListeners.add(fn)
  return () => { dragListeners.delete(fn) }
}
