// Where a placement lands: on top of whatever surface the pointer (or the crosshair) hits, not only on bare ground
// (the owner, 28 Nov, at the event: "I cannot place stuff on the middle circle... this huge object covering the middle
// of the map, I cannot place anything on top of that. It should be allowed."). The ray is cast into the scene; the first
// hit on a visible mesh whose face points up enough to stand on is the spot (the plaza disc, a table top, raised
// terrain). Skipped: the placement ghost and click plane, invisible selection proxies, hidden things, lines and points,
// walls and undersides, see-through pieces named nosolid (light, glow, painted shadow). Nothing fit: the ground plane at y = 0, as before.

import * as THREE from 'three'
import { raycastPlacementMesh } from './placement-mesh-index'

export type Vec3 = [number, number, number]

// Catalog models normally use a cheap selection box. Only placement needs their actual triangles.
export class PlacementRaycaster extends THREE.Raycaster {}

// A raised surface can be under the cursor even when the ray misses the floor.
// Take the click on the canvas before scene handlers can select the object under it.
export function bindPlacementClicks(canvas: HTMLCanvasElement, place: (event: MouseEvent) => void, cancel: () => void) {
  const click = (event: MouseEvent) => {
    if (event.button !== 0 || event.defaultPrevented) return
    event.stopImmediatePropagation()
    place(event)
  }
  const contextMenu = (event: MouseEvent) => {
    event.preventDefault()
    event.stopImmediatePropagation()
    cancel()
  }
  const options = { capture: true }
  canvas.addEventListener('click', click, options)
  canvas.addEventListener('contextmenu', contextMenu, options)
  return () => {
    canvas.removeEventListener('click', click, options)
    canvas.removeEventListener('contextmenu', contextMenu, options)
  }
}

export function placementOnlyRaycast(this: THREE.Mesh, ray: THREE.Raycaster, hits: THREE.Intersection[]) {
  if (!(ray instanceof PlacementRaycaster)) return
  if (this instanceof THREE.InstancedMesh) THREE.InstancedMesh.prototype.raycast.call(this, ray, hits)
  else THREE.Mesh.prototype.raycast.call(this, ray, hits)
}

/** A face this upright or more counts as a surface (cos of ~70 degrees from up). */
const MIN_UP = 0.35
/** Farther than this is not a place to put something. */
const MAX_DISTANCE = 300

export const PLACEMENT_SKIP_FLAGS = ['placementGhost', 'placementPlane', 'oasisSelectionProxy', 'noPlacementSurface'] as const

function materialVisible(material: THREE.Material | THREE.Material[] | undefined): boolean {
  if (!material) return true
  const list = Array.isArray(material) ? material : [material]
  return list.some(item => item.visible !== false)
}

/** Can a placement stand on this object? */
export function isPlacementSurface(object: THREE.Object3D): boolean {
  const mesh = object as THREE.Mesh
  if (!mesh.isMesh || (object as unknown as THREE.Points).isPoints || (object as unknown as THREE.Line).isLine) return false
  if (!materialVisible(mesh.material)) return false
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false
    for (const flag of PLACEMENT_SKIP_FLAGS) if (node.userData?.[flag]) return false
  }
  return true
}

/** A painted sunbeam: the maker says it is walked through (the walk's own nosolid marker, walk-model.ts) and it is seen
 *  through. In The Sun's Keyhole a newcomer's first thing stood on one, two metres up in the camera's face (27 Dec).
 *  Only for landing: isPlacementSurface also says what a hand can grab, and such a piece can still be grabbed. */
function paintedLight(object: THREE.Object3D): boolean {
  if (![(object as THREE.Mesh).material].flat().every(item => item?.transparent)) return false
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (/^nosolid/i.test(node.name)) return true
  return false
}

const normal = new THREE.Vector3()

/** The meshes a placement could stand on, hidden and flagged branches pruned, skinned bodies left out (testing a
 *  skinned mesh poses every vertex: far too dear on every pointer move, and nobody places things on an avatar). */
export function collectPlacementSurfaces(root: THREE.Object3D, out: THREE.Object3D[] = []): THREE.Object3D[] {
  for (const child of root.children) {
    if (!child.visible) continue
    if (PLACEMENT_SKIP_FLAGS.some(flag => child.userData?.[flag])) continue
    const mesh = child as THREE.Mesh
    if (mesh.isMesh && !(child as THREE.SkinnedMesh).isSkinnedMesh && materialVisible(mesh.material)) out.push(child)
    collectPlacementSurfaces(child, out)
  }
  return out
}

/** The spot on the first standable surface along the raycaster's ray, or null (then use the ground). `surfaces`: from an
 *  earlier collectPlacementSurfaces, for a caller that asks every frame. */
export function placementSurfacePoint(raycaster: THREE.Raycaster, root: THREE.Object3D, surfaces = collectPlacementSurfaces(root)): Vec3 | null {
  raycaster.far = MAX_DISTANCE
  const hits = raycaster instanceof PlacementRaycaster ? [] as THREE.Intersection[] : raycaster.intersectObjects(surfaces, false)
  if (raycaster instanceof PlacementRaycaster) {
    for (const object of surfaces) {
      if (!object.layers.test(raycaster.layers)) continue
      const standard = object.raycast === THREE.Mesh.prototype.raycast || object.raycast === placementOnlyRaycast
      if (standard && raycastPlacementMesh(object as THREE.Mesh, raycaster, hits)) continue
      object.raycast(raycaster, hits)
    }
    hits.sort((a, b) => a.distance - b.distance)
  }
  for (const hit of hits) {
    if (hit.distance > MAX_DISTANCE) break
    if (!isPlacementSurface(hit.object) || paintedLight(hit.object)) continue
    if (!hit.face) continue
    normal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld)
    // A double-sided face seen from below counts by its side facing the ray.
    if (normal.dot(raycaster.ray.direction) > 0) normal.negate()
    if (normal.y < MIN_UP) continue
    return [hit.point.x, hit.point.y, hit.point.z]
  }
  return null
}

/** Where the ray meets the ground plane y = 0 (looking down), else a point `fallbackDistance` ahead on the ground. */
export function groundPointOnRay(ray: THREE.Ray, fallbackDistance = 5): Vec3 {
  if (ray.direction.y < -0.01) {
    const t = -ray.origin.y / ray.direction.y
    return [ray.origin.x + t * ray.direction.x, 0, ray.origin.z + t * ray.direction.z]
  }
  return [ray.origin.x + fallbackDistance * ray.direction.x, 0, ray.origin.z + fallbackDistance * ray.direction.z]
}

/** The placement spot for a ray: a standable surface, else the ground. */
export function placementPointOnRay(raycaster: THREE.Raycaster, root: THREE.Object3D): Vec3 {
  return placementSurfacePoint(raycaster, root) ?? groundPointOnRay(raycaster.ray)
}
