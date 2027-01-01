import * as THREE from 'three'
import { getVillageCorpseCenter } from '../../lib/village/village-combat'
import { TAG } from '../../lib/village/village-tags'
import { DEFAULT_BODY_RADIUS, villageBodyHeights, villageBodyRadii } from './village-body-heights'

// Shared scratch for synchronous pointer events. Never walk the model or measure animated bones here.
const box = new THREE.Box3()
const center = new THREE.Vector3()
const point = new THREE.Vector3()
const projected = new THREE.Vector3()
const axis = new THREE.Vector3()
const offset = new THREE.Vector3()

// The name already has its bounds, orientation and distance scale from VillageTagDriver.
// Resolve the pointer in that rectangle without registering another target or raycasting text.
function onName(ray: THREE.Ray, name: THREE.Mesh): boolean {
  const bounds = name.geometry.boundingBox
  if (!name.visible || !bounds || bounds.isEmpty()) return false
  const matrix = name.matrixWorld
  axis.setFromMatrixColumn(matrix, 2)
  const dot = axis.dot(ray.direction)
  if (Math.abs(dot) < 1e-8) return false
  center.setFromMatrixPosition(matrix)
  const t = offset.subVectors(center, ray.origin).dot(axis) / dot
  if (t <= 0) return false
  offset.subVectors(ray.at(t, point), center)
  axis.setFromMatrixColumn(matrix, 1)
  const y = offset.dot(axis) / axis.lengthSq()
  if (y < bounds.min.y || y > bounds.max.y) return false
  axis.setFromMatrixColumn(matrix, 0)
  const x = offset.dot(axis) / axis.lengthSq()
  if (x < bounds.min.x || x > bounds.max.x) return false
  bounds.getCenter(center).applyMatrix4(matrix)
  return true
}

/** One event-only target at the avatar's feet in the moving group. */
export function villagePick(agentId: string, name: { current: THREE.Mesh | null }, pose: 'chair' | 'ground' | 'down' | null) {
  return function (this: THREE.Object3D, caster: THREE.Raycaster, hits: THREE.Intersection[]) {
    const { ray, camera } = caster
    const top = villageBodyHeights.get(agentId) ?? TAG.defaultTop
    const radius = villageBodyRadii.get(agentId) ?? DEFAULT_BODY_RADIUS
    const down = pose === 'down' && getVillageCorpseCenter(agentId)
    center.setFromMatrixPosition(this.matrixWorld)
    let rx = radius, rz = radius
    let height = top
    if (down && Math.abs(down[0] - center.x) <= top && Math.abs(down[2] - center.z) <= top) {
      // The combat animation already publishes the average joint position on the floor.
      rx = Math.max(radius, Math.abs(down[0] - center.x) + 0.18)
      rz = Math.max(radius, Math.abs(down[2] - center.z) + 0.18)
      center.fromArray(down)
      height = Math.max(0.55, top * 0.35)
    } else if (pose === 'chair' || pose === 'ground') {
      height *= pose === 'chair' ? 0.8 : 0.62
    }
    const { x, y, z } = center
    box.min.set(x - rx, y, z - rz)
    box.max.set(x + rx, y + height, z + rz)
    center.y += height / 2
    const body = ray.intersectBox(box, point)
    if (!body && !(name.current && onName(ray, name.current))) return
    const distance = point.distanceTo(ray.origin)
    if (distance < caster.near || distance > caster.far) return

    // Compare in screen pixels up to a common scale. Correct NDC for aspect even in portrait.
    let villageAim = 0
    if (camera) {
      projected.copy(point).project(camera)
      center.project(camera)
      const m = camera.projectionMatrix.elements
      const dx = (projected.x - center.x) * m[5] / m[0]
      villageAim = dx * dx + (projected.y - center.y) ** 2
    }
    const hit = { object: this, distance, point: point.clone(), villageAim }
    hits.push(hit)
  }
}
