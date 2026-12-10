import * as THREE from 'three'

/** Use the current ray even outside the plate, where R3F retains a stale captured intersection. */
export function sceneEditorPoint(ray: THREE.Ray, world: THREE.Matrix4, widthPx: number, heightPx: number): { x: number; y: number } | null {
  const local = ray.clone().applyMatrix4(world.clone().invert())
  const point = local.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3())
  return point ? { x: point.x * 400 + widthPx / 2, y: heightPx / 2 - point.y * 400 } : null
}

/** Claim only this editor's frontmost solid mesh; a real scene object in front keeps its click. */
export function sceneEditorOwnsRay(scene: THREE.Object3D, editor: THREE.Object3D, raycaster: THREE.Raycaster): boolean {
  scene.updateMatrixWorld(true)
  for (const hit of raycaster.intersectObject(scene, true)) {
    if (!(hit.object instanceof THREE.Mesh)) continue
    let visible = true
    for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) if (!node.visible) { visible = false; break }
    if (!visible) continue
    const materials = Array.isArray(hit.object.material) ? hit.object.material : [hit.object.material]
    const material = materials[hit.face?.materialIndex ?? 0]
    if (!material?.visible || !material.depthWrite || (material.transparent && material.opacity === 0)) continue
    for (let node: THREE.Object3D | null = hit.object; node; node = node.parent) if (node === editor) return true
    return false
  }
  return false
}
