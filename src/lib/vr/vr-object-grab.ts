import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { PlacementRaycaster, isPlacementSurface } from '../forge/placement-surface'
import { sampleTerrainHeightAt } from '../forge/terrain-brush'
import { scalarFromTransformScale } from '../agent-avatar-utils'
import { setLiveObjectTransform } from '../live-object-transforms'
import { staticMatrixKeeper } from '../static-matrix'
import { vrTurnAxis, vrScrollAxis } from '../vr-controls'
import { vrEditWorld } from './vr-wand'

type State = ReturnType<typeof useOasisStore.getState>
const REACH = 12
const vec3 = (p: THREE.Vector3): [number, number, number] => [p.x, p.y, p.z]

// A rendered node can briefly outlive its record. Never create an orphan transform,
// move a runtime-only portal or pull a window off the avatar it follows.
function record(s: State, id: string) {
  return s.placedCatalogAssets.find(a => a.id === id) ?? s.craftedScenes.find(a => a.id === id) ??
    s.text3dObjects?.find(a => a.id === id) ?? s.spatialWebObjects?.find(a => a.id === id) ??
    s.portalGates?.find(a => a.id === id) ?? s.worldLights?.find(a => a.id === id) ??
    s.placedAgentAvatars?.find(a => a.id === id) ?? s.placedAgentWindows?.find(a => a.id === id) ??
    (s.worldConjuredAssetIds.includes(id) ? id : null)
}

function canEdit(s: State, world: string | null) {
  return !!world && !s.selectedSpellId && !s.placementPending && !s.paintHeldActive &&
    !s._undoBatch && vrEditWorld(s) === world
}

function visibleIn(node: THREE.Object3D, scene: THREE.Scene) {
  for (let p: THREE.Object3D | null = node; p; p = p.parent) {
    if (!p.visible) return false
    if (p === scene) return true
  }
  return false
}

/** One ray query per squeeze. Keep the point touched under the ray, including
 * when the player grabs the corner of a wide picture and changes its size. */
function pick(scene: THREE.Scene, hand: THREE.Group, world: string | null) {
  const s = useOasisStore.getState()
  if (!canEdit(s, world)) return null
  const caster = new PlacementRaycaster()
  caster.far = REACH
  hand.updateWorldMatrix(true, false)
  caster.ray.origin.setFromMatrixPosition(hand.matrixWorld)
  caster.ray.direction.set(0, 0, -1).transformDirection(hand.matrixWorld)
  // Use real triangles (including catalog models), not their coarse pick boxes.
  const meshes: THREE.Object3D[] = []
  let rig: THREE.Object3D = hand
  while (rig.parent && rig.parent !== scene) rig = rig.parent
  scene.traverseVisible(node => {
    if (!(node as THREE.Mesh).isMesh) return
    // VRM skin raycasts are deliberately disabled. Only its designated, invisible
    // box is a valid proxy. Ordinary pictures and models still use real surfaces.
    const proxy = node.userData.oasisAvatarGripProxy === true
    if (!proxy && !isPlacementSurface(node)) return
    for (let p: THREE.Object3D | null = node; p; p = p.parent) if (p === rig) return
    const materials = (node as THREE.Mesh).material
    if (proxy || (Array.isArray(materials) ? materials.some(m => m.visible && m.opacity > 0) : materials.opacity > 0)) meshes.push(node)
  })
  const hit = caster.intersectObjects(meshes, false)[0]
  if (!hit) return null
  let node: THREE.Object3D | null = hit.object
  while (node && !node.userData.oasisObjectId) node = node.parent
  if (!node?.parent || node.userData.oasisAnchored) return null
  const id = node.userData.oasisObjectId
  if (typeof id !== 'string') return null
  const original = record(s, id)
  if (!original || !node.scale.toArray().every(n => Number.isFinite(n) && n > 0)) return null
  const parent = node.parent
  const light = s.worldLights?.some(l => l.id === id)
  const avatar = s.placedAgentAvatars?.find(a => a.id === id)
  const avatarScale = avatar ? scalarFromTransformScale(s.transforms[id]?.scale, node.userData.oasisAvatarScale ?? avatar.scale) : null
  const offset = parent.worldToLocal(hit.point.clone()).sub(node.position)
  const release = staticMatrixKeeper.hold(node)
  node.userData.oasisGripped = true
  return { hand, scene, world, node, parent, id, original, light, avatarScale, release,
    transform: s.transforms[id], start: node.position.clone(), size: node.scale.clone(),
    offset, depth: hit.distance, factor: 1 }
}

export function makeVrObjectGrab() {
  let held: ReturnType<typeof pick> = null
  let waitForNeutral = false
  const point = new THREE.Vector3()

  function finish(save = false) {
    if (!held) return
    const g = held
    held = null
    const { node, id, start, size } = g
    delete node.userData.oasisGripped
    g.release()
    const s = useOasisStore.getState()
    const current = s.transforms[id]
    // A concurrent edit wins. Roll back only our temporary preview.
    if (!save || !canEdit(s, g.world) || current !== g.transform || record(s, id) !== g.original ||
        node.parent !== g.parent || !visibleIn(node, g.scene) ||
        (node.position.distanceToSquared(start) < 1e-8 && node.scale.distanceToSquared(size) < 1e-8)) {
      node.position.copy(start)
      node.scale.copy(size)
      // Lights and avatars have canonical records even when transforms[id] is empty.
      // React may have received the new pose while a grip owned the wrapper.
      const light = g.light && s.worldLights?.find(l => l.id === id)
      const avatar = g.avatarScale !== null && s.placedAgentAvatars?.find(a => a.id === id)
      if (light) node.position.set(...light.position)
      else if (current !== g.transform || (avatar && avatar !== g.original)) {
        const position = current?.position ?? (avatar && avatar.position)
        const rotation = current?.rotation ?? (avatar && avatar.rotation)
        if (position) node.position.set(...position)
        if (rotation) node.rotation.set(...rotation)
        if (avatar) node.scale.setScalar(1)
        else if (typeof current?.scale === 'number') node.scale.setScalar(current.scale)
        else if (current?.scale) node.scale.set(...current.scale)
      }
      node.updateMatrixWorld(true)
      return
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
  }

  return {
    get active() { return !!held },
    get distance() { return held?.depth ?? 0 },
    owns: (hand: THREE.Group) => held?.hand === hand,
    cancel: () => finish(),
    start(scene: THREE.Scene, hand: THREE.Group, world: string | null) {
      if (!held) held = pick(scene, hand, world)
      return !!held
    },
    // The stick belongs to the hand through release until centred. A sizing
    // motion must not snap the camera when the player releases the grip first.
    step(hand: THREE.Group, pressed: boolean, axes: readonly number[], delta: number): boolean {
      const x = vrTurnAxis(axes), y = vrScrollAxis(axes)
      if (!x && !y) waitForNeutral = false
      if (!held || hand !== held.hand) return waitForNeutral
      const g = held
      const s = useOasisStore.getState()
      if (!hand.visible || !canEdit(s, g.world) || s.transforms[g.id] !== g.transform ||
          g.node.parent !== g.parent || !visibleIn(g.node, g.scene)) {
        finish()
        return true
      }
      waitForNeutral = !!(x || y)
      const dt = pressed && Number.isFinite(delta) ? THREE.MathUtils.clamp(delta, 0, 0.05) : 0
      if (y) g.depth = THREE.MathUtils.clamp(g.depth * Math.exp(-y * 1.4 * dt), Math.min(0.25, g.depth), REACH)
      if (!g.light) g.factor = THREE.MathUtils.clamp(g.factor * Math.exp(x * 1.3 * dt), 0.05, 20)
      hand.updateWorldMatrix(true, false)
      point.set(0, 0, -g.depth).applyMatrix4(hand.matrixWorld)
      g.parent.worldToLocal(point).addScaledVector(g.offset, -g.factor)
      if (g.avatarScale !== null) point.y = sampleTerrainHeightAt(s.terrainHeights, point.x, point.z)
      if (!Number.isFinite(point.lengthSq())) { finish(); return true }
      g.node.position.copy(point)
      g.node.scale.copy(g.size).multiplyScalar(g.factor)
      g.node.updateMatrixWorld(true)
      if (!pressed) finish(true)
      return true
    },
  }
}
