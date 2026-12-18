// ░▒▓ AIMING WITH A FREE MOUSE — third person, free mouse (the owner, 3 Dec 2026; website/docs/developer/free-mouse-camera.md):
// there is no crosshair to aim with, so a cast aims through the cursor. A left click on the world in that mode casts
// the armed bolt toward the point under the cursor, and the machine gun follows the cursor while the button is held.
// The cursor's place is kept here in normalised device coordinates (-1..1, y up) for the casters to read. ▓▒░

import * as THREE from 'three'
import { useInputManager } from './input-manager'
import { isProbablyMobileDevice } from './mobile-controls'

let aimNdc: { x: number; y: number } | null = null

/** The point under the cursor for the next aim (null: the camera's own centre, as with a crosshair). */
export function cursorAimNdc(): { x: number; y: number } | null { return aimNdc }
export function setCursorAim(ndc: { x: number; y: number } | null): void { aimNdc = ndc }

/** A pointer event's place on a canvas, in normalised device coordinates. */
export function ndcFromEvent(e: { clientX: number; clientY: number }, rect: { left: number; top: number; width: number; height: number }): { x: number; y: number } {
  const x = rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * 2 - 1 : 0
  const y = rect.height > 0 ? -(((e.clientY - rect.top) / rect.height) * 2 - 1) : 0
  // (|| 0: no minus zero at the exact middle.)
  return { x: Math.max(-1, Math.min(1, x)) || 0, y: Math.max(-1, Math.min(1, y)) || 0 }
}

/** Whether a left click on the world casts with the cursor now: the free-mouse mode, walking, the pointer not locked,
 *  and not a phone. Phones are unchanged (Merge Goat on a954d2ae, the free mouse now everyone's default: on a phone this
 *  was true, so the first-minute tap stepped aside for a bolt layer that never sees the tap (the look surface covers the
 *  canvas), and a tap would have aimed at the tap point; there the primary button casts at the centre, as before). */
export function freeMouseCasting(): boolean {
  if (typeof document === 'undefined' || isProbablyMobileDevice()) return false
  const s = useInputManager.getState()
  return s.freeMouse && s.inputState === 'third-person' && !document.pointerLockElement
}

/** Whether a ground brush (relief, ground paint) aims through the cursor: any free cursor on a computer, orbit or
 *  third person (the owner and Yuri on the demo, 16 Dec: relief raised only at the screen's centre under a free mouse and
 *  felt stuck). With the pointer locked or on a phone the brush keeps the crosshair, the only place a stroke can aim. */
export function brushFollowsCursor(): boolean {
  if (typeof document === 'undefined' || isProbablyMobileDevice()) return false
  return !document.pointerLockElement
}

const _ray = new THREE.Raycaster()
const _ndc = new THREE.Vector2()
/** The direction from the camera through a screen point (or its own forward without one). */
export function aimDirection(camera: THREE.Camera, ndc: { x: number; y: number } | null, out: THREE.Vector3): THREE.Vector3 {
  if (!ndc) return camera.getWorldDirection(out).normalize()
  _ndc.set(ndc.x, ndc.y)
  _ray.setFromCamera(_ndc, camera)
  return out.copy(_ray.ray.direction).normalize()
}
