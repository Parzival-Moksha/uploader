import * as THREE from 'three'
import { MODEL_BOX } from '../click-first'
import { PlacementRaycaster } from '../forge/placement-surface'

/** Request model geometry for a press without enabling triangle picking on every pointermove. */
export class BoardRaycaster extends PlacementRaycaster {
  /** Rendered geometry may cover a board even when it is too close to interact with. */
  visibleNear?: number
}

/** Use the current ray even outside the plate, where R3F retains a stale captured intersection. */
export function sceneEditorPoint(ray: THREE.Ray, world: THREE.Matrix4, widthPx: number, heightPx: number): { x: number; y: number } | null {
  const local = ray.clone().applyMatrix4(world.clone().invert())
  const point = local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3())
  return point ? { x: point.x * 400 + widthPx / 2, y: heightPx / 2 - point.y * 400 } : null
}

/** Shared by mouse and Fiber. Ignore invisible proxies and keep the first solid occluder. */
export function firstSceneSurface(scene: THREE.Object3D, raycaster: THREE.Raycaster): THREE.Intersection | undefined {
  scene.updateMatrixWorld()
  const ray = raycaster instanceof BoardRaycaster ? raycaster : Object.assign(new BoardRaycaster(), raycaster)
  for (const hit of ray.intersectObject(scene, true)) {
    if (!(hit.object instanceof THREE.Mesh) || hit.object.userData[MODEL_BOX] || hit.object.userData.oasisSelectionProxy) continue
    let visible = true
    for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) if (!node.visible) { visible = false; break }
    if (!visible) continue
    const materials = Array.isArray(hit.object.material) ? hit.object.material : [hit.object.material]
    const material = materials[hit.face?.materialIndex ?? 0]
    if (!material?.visible || !material.depthWrite || (material.transparent && material.opacity === 0)) continue
    return hit
  }
}

/** Claim only this editor's frontmost solid mesh. */
export function sceneEditorOwnsRay(scene: THREE.Object3D, editor: THREE.Object3D, raycaster: THREE.Raycaster): boolean {
  const hit = firstSceneSurface(scene, raycaster)
  for (let node = hit?.object ?? null; node; node = node.parent) if (node === editor) return true
  return false
}
