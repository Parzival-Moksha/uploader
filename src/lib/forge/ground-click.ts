// A plain click on the ground of a world picks nothing (world-ground.ts says what ground is). Every handler that selects
// a placed thing by one click asks here first: the wrapper round each thing, and the loose click boxes of models, which
// stop the event before the wrapper hears it (Merge Kid, 25 Dec 2026).

import type * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import { getPlayerAvatarPose } from '../player-avatar-runtime'
import { pointsAtGround } from './world-ground'

/**
 * True when this click met a placed thing as ground: the selection is let go and the caller stops there.
 * `object`: the thing or anything in it. What is already selected stays his: he chose it on purpose.
 */
export function clickedGround(object: THREE.Object3D | null, ray: THREE.Ray): boolean {
  let node = object
  while (node && !node.userData.oasisObjectId) node = node.parent
  const store = useOasisStore.getState()
  if (!node || store.selectedObjectId === node.userData.oasisObjectId) return false
  if (!pointsAtGround(node, ray, getPlayerAvatarPose()?.position[1] ?? null)) return false
  store.selectObject(null)
  return true
}
