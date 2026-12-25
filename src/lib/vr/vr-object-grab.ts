import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { PlacementRaycaster } from '../forge/placement-surface'
import { sampleTerrainHeightAt } from '../forge/terrain-brush'
import { aimedObject, holdObject, holdStands, letGo } from '../forge/object-grab'
import { vrTurnAxis, vrScrollAxis } from '../vr-controls'
import { vrEditWorld } from './vr-wand'

type State = ReturnType<typeof useOasisStore.getState>
const REACH = 12

function canEdit(s: State, world: string | null) {
  return !!world && !s.selectedSpellId && !s.placementPending && !s.paintHeldActive &&
    !s._undoBatch && vrEditWorld(s) === world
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
  let rig: THREE.Object3D = hand
  while (rig.parent && rig.parent !== scene) rig = rig.parent
  const hit = aimedObject(scene, caster, rig)
  const hold = hit && holdObject(scene, hit.node, world)
  if (!hit || !hold) return null
  const offset = hold.parent.worldToLocal(hit.point.clone()).sub(hold.node.position)
  return Object.assign(hold, { hand, offset, depth: hit.distance })
}

export function makeVrObjectGrab() {
  let held: ReturnType<typeof pick> = null
  let waitForNeutral = false
  const point = new THREE.Vector3()

  function finish(save = false) {
    if (!held) return
    const g = held
    held = null
    letGo(g, save && canEdit(useOasisStore.getState(), g.world))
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
      if (!hand.visible || !canEdit(s, g.world) || !holdStands(g)) {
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
