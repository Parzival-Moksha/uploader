import * as THREE from 'three'
import { BoardRaycaster } from './studio-scene-pointer'
import { thirdPersonAimNear } from '../aim-near'
import { claimLeftPointer } from '../free-mouse-turn'
import { isTouchInput } from '../touch-look'
import { boardUnderRay, hasBoardFaces } from './board-surfaces'

interface Aim {
  scene: THREE.Scene
  camera: THREE.Camera
  layers: number
  feet: readonly [number, number, number] | null
  centre: boolean
}

export function boardRay(event: MouseEvent, rect: DOMRect, aim: Aim) {
  const pointer = aim.centre ? new THREE.Vector2() : new THREE.Vector2(
    (event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2,
  )
  const ray = new BoardRaycaster()
  ray.layers.mask = aim.layers
  aim.camera.updateWorldMatrix(true, false)
  ray.setFromCamera(pointer, aim.camera)
  const { origin, direction } = ray.ray
  // Clip planes measure depth down the camera axis. The off-centre cursor travels
  // further along its ray to reach the same plane. Orthographic rays are parallel.
  const camera = aim.camera as THREE.PerspectiveCamera | THREE.OrthographicCamera
  const axial = direction.dot(camera.getWorldDirection(new THREE.Vector3()))
  ray.visibleNear = Math.max(0, camera.near / axial)
  ray.far = camera.far / axial
  ray.near = thirdPersonAimNear(origin.toArray(), direction.toArray(), aim.feet, ray.visibleNear)
  return ray
}

const canvases = new WeakMap<EventTarget, (event: MouseEvent) => boolean>()
const routed = new WeakMap<MouseEvent, string | null>()

/** A crosshair miss or a click dismissing UI must not fire a control behind it in Fiber.
 * Only the editor that already owned typing at press time can use the native editor path. */
export function boardPressRouted(event: MouseEvent, editorId?: string) {
  return routed.has(event) && routed.get(event) !== editorId
}

/** Also called by weapon capture listeners, which may have mounted before the boards. */
export function claimStudioPress(event: MouseEvent): boolean {
  return !!event.target && !!canvases.get(event.target)?.(event)
}

/** One decision per left press. With RMB already held, browsers send the second button
 * as a pointermove followed by mousedown. Never swallow RMB up or a subsequent press. */
export function bindStudioPress(canvas: HTMLCanvasElement, aimNow: () => Aim | { editorId: string } | null, root: Window = window) {
  const decisions = new WeakMap<MouseEvent, boolean>()
  let editorAtPress: string | null | undefined
  let claimed = false, compatibilityDown = false
  const stop = (event: MouseEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const route = (event: MouseEvent) => {
    if (event.target !== canvas || event.button !== 0 || isTouchInput(event)) return false
    if (event.type === 'pointermove' && (event.buttons & 3) !== 3) return false
    if (decisions.has(event)) return decisions.get(event)!
    if (event.type === 'mousedown' && compatibilityDown) {
      compatibilityDown = false
    } else {
      compatibilityDown = event.type !== 'mousedown'
      claimed = false
      const aim = aimNow()
      editorAtPress = aim && 'editorId' in aim ? aim.editorId : null
      if (aim && 'scene' in aim && hasBoardFaces(aim.scene)) {
        const rect = canvas.getBoundingClientRect()
        const press = rect.width && rect.height && boardUnderRay(aim.scene, boardRay(event, rect, aim))
        if (press) {
          claimed = true
          if (event.type === 'pointerdown') claimLeftPointer((event as PointerEvent).pointerId)
          press(event)
        }
      }
    }
    if (editorAtPress !== undefined) routed.set(event, editorAtPress)
    decisions.set(event, claimed)
    if (claimed) stop(event)
    return claimed
  }
  const reset = () => { compatibilityDown = claimed = false; editorAtPress = undefined }
  const release = (event: MouseEvent) => { if (event.button === 0) compatibilityDown = false }
  const click = (event: MouseEvent) => {
    if (event.button !== 0 || event.target !== canvas || isTouchInput(event)) return
    if (editorAtPress !== undefined) routed.set(event, editorAtPress)
    if (claimed) stop(event)
    reset()
  }
  canvases.set(canvas, route)
  root.addEventListener('pointerdown', route, true)
  root.addEventListener('pointermove', route, true)
  root.addEventListener('mousedown', route, true)
  root.addEventListener('mouseup', release, true)
  root.addEventListener('click', click, true)
  root.addEventListener('pointercancel', reset, true)
  root.addEventListener('blur', reset)
  return () => {
    canvases.delete(canvas)
    root.removeEventListener('pointerdown', route, true)
    root.removeEventListener('pointermove', route, true)
    root.removeEventListener('mousedown', route, true)
    root.removeEventListener('mouseup', release, true)
    root.removeEventListener('click', click, true)
    root.removeEventListener('pointercancel', reset, true)
    root.removeEventListener('blur', reset)
  }
}
