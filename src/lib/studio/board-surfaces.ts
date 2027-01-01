import * as THREE from 'three'
import { cameraWrapperChanged } from '../forge/room-camera'
import type { Solid } from '../forge/solids'
import { BoardRaycaster, firstSceneSurface } from './studio-scene-pointer'

export type BoardAction = (hit: THREE.Intersection, event: MouseEvent) => void
type Faces = Map<THREE.Mesh, { press: BoardAction; slab: boolean }>
const scenes = new WeakMap<THREE.Object3D, Faces>()

/** Only mounted controls are actionable. Never trust ids or functions in a loaded model. */
export function mountBoardFace(scene: THREE.Object3D, face: THREE.Mesh, press: BoardAction, slab = true) {
  let faces = scenes.get(scene)
  if (!faces) scenes.set(scene, faces = new Map())
  faces.set(face, { press, slab })
  if (slab) cameraWrapperChanged(scene)
  return () => {
    faces.delete(face)
    if (slab) cameraWrapperChanged(scene)
  }
}

export function hasBoardFaces(scene: THREE.Object3D) { return !!scenes.get(scene)?.size }

/** One fresh depth test for the whole scene. A blank part of a board still owns its press. */
export function boardUnderRay(scene: THREE.Object3D, raycaster: THREE.Raycaster) {
  const faces = scenes.get(scene)
  if (!faces?.size) return
  // Most clicks are on the world. Check the small set of mounted faces before asking
  // a whole room (including catalog triangles) what stands in front of one.
  for (const face of faces.keys()) face.updateWorldMatrix(true, false)
  const candidate = raycaster.intersectObjects([...faces.keys()], false)[0]
  if (!candidate) return
  // The body restricts which controls can be used, never which walls can hide them.
  // Keep the action range intact and use the exact same sightline for one scene walk.
  const view = raycaster instanceof BoardRaycaster && raycaster.visibleNear !== undefined
    ? Object.assign(new BoardRaycaster(), raycaster, { near: raycaster.visibleNear }) : raycaster
  const hit = firstSceneSurface(scene, view)
  if (!hit || hit.distance < raycaster.near || hit.distance > raycaster.far) return
  const target = faces.get(hit.object as THREE.Mesh)
  if (target) return (event: MouseEvent) => target.press(hit, event)
}

/** The visible face in world space, including its tilt and all parent transforms. Project onto its
 * horizontal width and perpendicular, so diagonally placed boards don't block the aisle beside them. */
export function boardSlabs(scene: THREE.Object3D): Solid[] {
  const solids: Solid[] = []
  const faces = scenes.get(scene)
  if (!faces) return solids
  for (const [mesh, { slab }] of faces) {
    if (!slab) continue
    let node: THREE.Object3D | null = mesh
    while (node && node !== scene && node.visible) node = node.parent
    if (node !== scene) continue
    mesh.updateWorldMatrix(true, false)
    const geometry = mesh.geometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const box = geometry.boundingBox
    if (!box || box.isEmpty()) continue
    const centre = box.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld)
    const half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5)
    const x = new THREE.Vector3().setFromMatrixColumn(mesh.matrixWorld, 0).multiplyScalar(half.x)
    const y = new THREE.Vector3().setFromMatrixColumn(mesh.matrixWorld, 1).multiplyScalar(half.y)
    const span = Math.hypot(x.x, x.z)
    if (span < 1e-5 || y.lengthSq() < 1e-10) continue
    const cos = x.x / span, sin = -x.z / span
    solids.push({
      shape: 'box', blockingOnly: true, cos, sin, cx: centre.x, cy: centre.y, cz: centre.z,
      hx: span + Math.abs(y.x * cos - y.z * sin), hy: Math.abs(x.y) + Math.abs(y.y),
      hz: 0.03 + Math.abs(y.x * sin + y.z * cos),
    })
  }
  return solids
}
