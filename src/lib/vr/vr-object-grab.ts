import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { PlacementRaycaster } from '../forge/placement-surface'
import { sampleTerrainHeightAt } from '../forge/terrain-brush'
import { aimedObject, holdObject, holdStands, letGo } from '../forge/object-grab'
import { pointsAtGround } from '../forge/world-ground'
import { getPlayerAvatarPose } from '../player-avatar-runtime'
import { vrTurnAxis, vrScrollAxis } from '../vr-controls'
import { vrEditWorld } from './vr-wand'

type State = ReturnType<typeof useOasisStore.getState>
const REACH = 12
/** A floor comes only when it is meant: two squeezes on it, their starts at most this far apart, as a double click does
 *  at the desk. Not "selected before", as for the beam: nothing can be selected or let go of in the headset. */
export const FLOOR_TWICE_MS = 350
/** Closer together than this is one squeeze trembling at the button's threshold, not two (Merge Kid, 25 Dec 2026). */
export const FLOOR_TREMBLE_MS = 120

function canEdit(s: State, world: string | null) {
  return !!world && !s.selectedSpellId && !s.placementPending && !s.paintHeldActive &&
    !s._undoBatch && vrEditWorld(s) === world
}

/** One ray query per squeeze. Keep the point touched under the ray, including
 * when the player grabs the corner of a wide picture and changes its size. */
function pick(scene: THREE.Scene, hand: THREE.Group, world: string | null, floorMeant: (id: string) => boolean) {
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
  if (!hit) return null
  // OasisVR publishes the tracked feet every frame, so this is his real floor height in the headset too.
  if (pointsAtGround(hit.node, caster.ray, getPlayerAvatarPose()?.position[1] ?? null) &&
      !floorMeant(hit.node.userData.oasisObjectId)) return null
  const hold = holdObject(scene, hit.node, world)
  if (!hold) return null
  const offset = hold.parent.worldToLocal(hit.point.clone()).sub(hold.node.position)
  return Object.assign(hold, { hand, offset, depth: hit.distance })
}

export function makeVrObjectGrab() {
  let held: ReturnType<typeof pick> = null
  let waitForNeutral = false
  /** The floor the last squeeze met and left alone. */
  let floor: { id: string; world: string | null; at: number } | null = null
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
    cancel: () => { floor = null; finish() },
    start(scene: THREE.Scene, hand: THREE.Group, world: string | null, now = performance.now()) {
      if (held) return true
      const before = floor
      floor = null
      held = pick(scene, hand, world, id => {
        const since = before?.id === id && before.world === world ? now - before.at : Infinity
        if (since >= FLOOR_TREMBLE_MS && since <= FLOOR_TWICE_MS) return true
        floor = { id, world, at: now }
        return false
      })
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
