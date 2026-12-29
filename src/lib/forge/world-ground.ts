// The ground of a world is not a thing to pick up by accident (Battlemage's play of 0.9.1, 25 Dec 2026): a newcomer's
// first click on the plaza put the move arrows on the whole plaza, one drag away from losing it. A place's floor is
// often a placed object like any other (Oasis Dusk's plaza and dunes, a world made of one model), so what counts is
// where the click lands: on the top of something wide that is underfoot, or anywhere on a place he is in.
// On purpose it still goes: a double click, the list of placed things, and the beam on what is already selected.

import * as THREE from 'three'
import { collectPlacementSurfaces, isPlacementSurface, PlacementRaycaster } from './placement-surface'

/** Narrower than this (its shorter side, metres) is a thing: a rug, a table, a crate. */
export const FLOOR_WIDE = 8
/** From here on it is a place: all of it is ground while he is in it, and seen from outside its slopes, however high. */
export const PLACE_WIDE = 30
/** A top higher than this above his feet is a roof, not his floor: from above he can still pick the house. */
const ABOVE_FEET = 1
/** How far a face may lean and still be ground (cos of 60 degrees from up). */
const UPRIGHT = 0.5

const one = new THREE.Box3()
const normal = new THREE.Vector3()
const placed = new THREE.Matrix4()
const upright = new THREE.Matrix3()

/** The box round everything drawn in a thing, in the world. Its unseen pick boxes and selection ring do not count. */
export function drawnBounds(node: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3()
  node.traverseVisible(child => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh || !isPlacementSurface(mesh)) return
    const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh ? mesh as THREE.InstancedMesh : null
    if (instanced) instanced.computeBoundingBox()
    else if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const own = instanced ? instanced.boundingBox : mesh.geometry.boundingBox
    if (own && !own.isEmpty()) box.union(one.copy(own).applyMatrix4(mesh.matrixWorld))
  })
  return box
}

/** The shorter side of a thing's outline on the ground; 0 when nothing of it is drawn. */
export function widthOf(box: THREE.Box3): number {
  return box.isEmpty() ? 0 : Math.min(box.max.x - box.min.x, box.max.z - box.min.z)
}

/**
 * True when the ray meets `node` (a placed object) as ground. `feetY`: the height of his feet, null without a body.
 * It looks at the real triangles: the coarse pick box of a model he stands inside is hit from within, on a side.
 */
export function pointsAtGround(node: THREE.Object3D, ray: THREE.Ray, feetY: number | null): boolean {
  const box = drawnBounds(node)
  const wide = widthOf(box)
  if (wide < FLOOR_WIDE) return false
  // A place he is in: its rocks and walls belong to its ground, one click on a stone must not take the whole desert.
  const { x, z } = ray.origin
  if (wide >= PLACE_WIDE && x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z) return true
  const hit = new PlacementRaycaster(ray.origin, ray.direction).intersectObjects(collectPlacementSurfaces(node), false)[0]
  // Only its pick box was met, and he is in it: he clicked past the place he stands in.
  if (!hit) return box.containsPoint(ray.origin)
  if (!hit.face) return false
  placed.copy(hit.object.matrixWorld)
  const instanced = hit.object as THREE.InstancedMesh
  if (instanced.isInstancedMesh && hit.instanceId !== undefined) {
    instanced.getMatrixAt(hit.instanceId, placed)
    placed.premultiply(hit.object.matrixWorld)
  }
  // The normal matrix, not the matrix itself: a dune is a ball squashed flat, and its sides would stay steep.
  normal.copy(hit.face.normal).applyMatrix3(upright.getNormalMatrix(placed)).normalize()
  // A double-sided face seen from behind counts by its side facing him.
  if (normal.dot(ray.direction) > 0) normal.negate()
  if (normal.y < UPRIGHT) return false
  return wide >= PLACE_WIDE || feetY === null || hit.point.y <= feetY + ABOVE_FEET
}
