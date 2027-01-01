// Taking hold of a thing in the world, and letting go of it safely: shared by the VR grip (lib/vr/vr-object-grab.ts,
// where this was written) and the desktop beam (lib/forge/ultrahand.ts). While a thing is held only its node on screen
// moves; the world changes once, at the end, as one undo step. If somebody else changed the thing meanwhile, theirs wins.
import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import { scalarFromTransformScale } from '../agent-avatar-utils'
import { setLiveObjectTransform } from '../live-object-transforms'
import { staticMatrixKeeper } from '../static-matrix'
import { objectRecord, storedPlace } from './object-record'
import { isHeldByPeer } from './ultrahand-bridge'
import { watchStay } from './world-stay'
import { isPlacementSurface, type PlacementRaycaster } from './placement-surface'

/** Heard by a thing's wrapper (WorldObjects): stand where the world has you. It does not follow the world while held. */
export const PLACE_AGAIN = 'oasisPlaceAgain'

type Vec3 = [number, number, number]
const vec3 = (p: THREE.Vector3): Vec3 => [p.x, p.y, p.z]

export function visibleIn(node: THREE.Object3D, scene: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = node; p; p = p.parent) {
    if (!p.visible) return false
    if (p === scene) return true
  }
  return false
}

/** The first thing the ray meets, on its real triangles (catalog models too, not their coarse pick boxes), and the
 *  world object it belongs to: null when that is the ground, a wall of the place itself, or nothing. */
export function aimedObject(scene: THREE.Object3D, caster: PlacementRaycaster, skip: THREE.Object3D | null): { node: THREE.Object3D; point: THREE.Vector3; distance: number } | null {
  const meshes: THREE.Object3D[] = []
  scene.traverseVisible(node => {
    if (!(node as THREE.Mesh).isMesh) return
    // VRM skin raycasts are deliberately disabled. Only its designated, invisible
    // box is a valid proxy. Ordinary pictures and models still use real surfaces.
    const proxy = node.userData.oasisAvatarGripProxy === true
    if (!proxy && !isPlacementSurface(node)) return
    for (let p: THREE.Object3D | null = node; p; p = p.parent) if (p === skip) return
    const materials = (node as THREE.Mesh).material
    if (proxy || (Array.isArray(materials) ? materials.some(m => m.visible && m.opacity > 0) : materials.opacity > 0)) meshes.push(node)
  })
  const hit = caster.intersectObjects(meshes, false)[0]
  let node: THREE.Object3D | null = hit?.object ?? null
  while (node && !node.userData.oasisObjectId) node = node.parent
  return node ? { node, point: hit.point, distance: hit.distance } : null
}

export type ObjectHold = NonNullable<ReturnType<typeof holdObject>>

export function holdObject(scene: THREE.Object3D, node: THREE.Object3D, world: string | null) {
  const s = useOasisStore.getState()
  const id = node.userData.oasisObjectId
  if (!node.parent || node.userData.oasisAnchored || node.userData.oasisGripped || typeof id !== 'string') return null
  if (isHeldByPeer(id)) return null
  if (!objectRecord(s, id) || !node.scale.toArray().every(n => Number.isFinite(n) && n > 0)) return null
  const avatar = s.placedAgentAvatars?.find(a => a.id === id)
  const release = staticMatrixKeeper.hold(node)
  node.userData.oasisGripped = true
  return {
    scene, world, node, parent: node.parent, id, release,
    light: Boolean(s.worldLights?.some(l => l.id === id)),
    avatarScale: avatar ? scalarFromTransformScale(s.transforms[id]?.scale, node.userData.oasisAvatarScale ?? avatar.scale) : null,
    place: storedPlace(s, id),
    /** The hold belongs to this visit: a thing with the same id in the next world or room is another thing. */
    stay: watchStay(() => Boolean(objectRecord(useOasisStore.getState(), id))),
    start: node.position.clone(), turn: node.rotation.clone(), size: node.scale.clone(),
    /** How much bigger than when it was taken. */
    factor: 1,
  }
}

/** Nobody moved, removed or hid the thing since it was taken. By value: agents build all day, and each time the page
 *  reads the world again every record is a new object; that must not take the thing out of his hand. */
export function holdStands(g: ObjectHold): boolean {
  return g.stay.still() && !isHeldByPeer(g.id) && storedPlace(useOasisStore.getState(), g.id) === g.place && g.node.parent === g.parent && visibleIn(g.node, g.scene)
}

/** Lets go. Saves where the thing is now, as one undo step, when `save` is true and nothing speaks against it; else puts
 *  it back where the world has it. True when it was saved. */
export function letGo(g: ObjectHold, save: boolean): boolean {
  const { node, id, start, size, turn } = g
  delete node.userData.oasisGripped
  g.release()
  g.stay.stop()
  const s = useOasisStore.getState()
  const still = node.position.distanceToSquared(start) < 1e-8 && node.scale.distanceToSquared(size) < 1e-8 &&
    Math.abs(node.rotation.x - turn.x) + Math.abs(node.rotation.y - turn.y) + Math.abs(node.rotation.z - turn.z) < 1e-5
  // A concurrent edit wins. Roll back only our temporary preview, without jumping back over another visitor's move/removal.
  if (!save || still || !holdStands(g)) {
    // If another visitor now holds this object on the server, leave its node for UltrahandWatcher to follow smoothly.
    if (isHeldByPeer(id)) return false
    const record = objectRecord(s, id)
    // If the object was removed while held, take back the local preview without writing anything to the store or the room.
    if (!record) {
      node.position.copy(start)
      node.rotation.copy(turn)
      node.scale.copy(size)
      node.updateMatrixWorld(true)
      return false
    }
    if (storedPlace(s, id) !== g.place) {
      // Somebody else moved it meanwhile: snap straight to the world's new transform (never back to stale `start`).
      const own = (typeof record === 'object' ? record : {}) as { position?: Vec3; rotation?: Vec3; scale?: Vec3 | number }
      const current = g.light ? undefined : s.transforms[id]
      const position = current?.position ?? own.position
      const rotation = current?.rotation ?? own.rotation
      if (position) node.position.set(...position)
      if (rotation) node.rotation.set(...rotation)
      if (g.avatarScale !== null) node.scale.setScalar(1)
      else if (typeof current?.scale === 'number') node.scale.setScalar(current.scale)
      else if (current?.scale) node.scale.set(...current.scale)
      else if (typeof own.scale === 'number') node.scale.setScalar(own.scale)
      else if (Array.isArray(own.scale)) node.scale.set(...own.scale)
      node.updateMatrixWorld(true)
      setLiveObjectTransform(id, {
        position: vec3(node.position),
        rotation: [node.rotation.x, node.rotation.y, node.rotation.z],
        scale: vec3(node.scale),
      })
      node.dispatchEvent({ type: PLACE_AGAIN } as never)
      return false
    }
    node.position.copy(start)
    node.rotation.copy(turn)
    node.scale.copy(size)
    node.updateMatrixWorld(true)
    return false
  }
  const position = vec3(node.position)
  const rotation: [number, number, number] = [node.rotation.x, node.rotation.y, node.rotation.z]
  // The avatar child renders the stored size. Its parent is only a temporary
  // multiplier. Fold it into the canonical size once and remove the preview.
  const scale = g.avatarScale === null ? vec3(node.scale) : g.avatarScale * g.factor
  if (g.avatarScale !== null) { node.scale.setScalar(1); node.updateMatrixWorld(true) }
  const transform = { position, rotation, scale }
  s.beginUndoBatch('Grab', 'T')
  if (g.light) s.setWorldLightTransform(id, position)
  else s.setObjectTransform(id, transform)
  setLiveObjectTransform(id, { ...transform, scale: vec3(node.scale) })
  s.commitUndoBatch()
  return true
}
