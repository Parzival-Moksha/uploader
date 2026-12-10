// ░▒▓ FEET ON THE GROUND ▓▒░
// The owner, 27 Nov: "I'm sunken into the ground and a bunch of agents are sunken into the ground, up to their
// ankles... me personally, I see that I'm floating slightly above... I'm looking at Tyler, and he's sitting, and his
// feet are hanging under zero." A body is placed by its centre point, and where its feet then land depends on the
// body (its leg length against the clips' skeleton, its rest pose, its soles) and on the clip (a ground sit drops
// the hips). So after the animation, each frame: find the lowest sole (the ankles and toes, less how high each sits
// above the sole at rest, read once from the body's own bind data) and ease the whole body up or down so that sole
// stands on the ground under it (the terrain, or the floor a crafted plaza or step puts there: ground-guard.ts).
// A deliberate lift (a jump, a flip, a kick: the lowest sole well above the ground) is left alone, and the
// correction never goes past MAX_SHIFT, so a broken measure can't throw a body into the sky.

import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'
import { getHumanoidSoleRest } from './glb-humanoid-vrm'

/** The most a body is ever moved up or down, metres. */
export const MAX_SHIFT = 0.3
/** Lowest sole this far above the ground or more: it is in the air on purpose, nothing is corrected. */
export const AIR = 0.12
/** How fast the correction follows (per second): a constant offset is taken out in a fraction of a second, a step's
 *  toe-off barely moves the body. */
export const RATE = 6

/**
 * One frame of the correction. `offset`: the shift applied now; `gap`: ground height minus the lowest sole as the
 * body stands now (with that shift in it; positive: sunk, negative: above). `floorDrop`: how far the floor under the
 * feet went DOWN since the last frame (the floor's lift above the terrain, last frame minus now; 0 when it did not).
 * Returns the next shift.
 *
 * The owner, 3 Dec: on the ASI Pill's platform his feet rose, and when he stepped off he stayed up, "it goes up, it
 * doesn't go back", floating everywhere until a crafted floor near his feet (the plaza circle) caught him. Stepping
 * off put the platform's lift suddenly AIR or more above the new ground, which read as a jump, so it was kept. Now
 * when the floor under the feet drops, the body comes down with it at once; a jump, where the floor stays, is still
 * left alone. The same for every agent (WorldObjects).
 */
export function groundingStep(offset: number, gap: number, dt: number, floorDrop = 0): number {
  if (!Number.isFinite(gap) || !(dt > 0)) return offset
  if (Number.isFinite(floorDrop) && floorDrop > 0.005) {
    const lowered = Math.max(-MAX_SHIFT, offset - floorDrop)
    gap += offset - lowered
    offset = lowered
  }
  // In the air on purpose: keep the shift as it is.
  if (gap < -AIR) return offset
  const target = Math.max(-MAX_SHIFT, Math.min(MAX_SHIFT, offset + gap))
  return offset + (target - offset) * Math.min(1, dt * RATE)
}

type Bone = Parameters<VRM['humanoid']['getRawBoneNode']>[0]
const SOLE_BONES: Bone[] = ['leftFoot', 'rightFoot', 'leftToes', 'rightToes']

export interface SoleRest {
  /** Raw bone -> how high it sits above the sole at rest (metres, world, at bind). */
  heights: Map<THREE.Object3D, number>
}

/**
 * How high each foot bone sits above the soles at rest, from the body's own bind data (the skinned meshes'
 * vertices and the bones' inverse binds), so it does not matter what the body is playing when this is asked.
 * Null when the body has no feet or no skin.
 */
export function measureSoleRest(vrm: VRM): SoleRest | null {
  // Rigged GLB humanoid clones capture sole offsets from their final straightened, normalized rest pose.
  const precomputed = getHumanoidSoleRest(vrm)
  if (precomputed) return precomputed

  vrm.scene.updateMatrixWorld(true)
  const sceneScale = new THREE.Vector3()
  const meshScale = new THREE.Vector3()
  const bindScale = new THREE.Vector3()
  const sceneScaleY = Math.abs(vrm.scene.getWorldScale(sceneScale).y) || 1

  let lowest = Infinity
  const bindYOf = new Map<THREE.Object3D, number>()
  const v = new THREE.Vector3()
  const inv = new THREE.Matrix4()
  vrm.scene.traverse(object => {
    const mesh = object as THREE.SkinnedMesh
    if (!mesh.isSkinnedMesh || !mesh.skeleton) return
    const position = mesh.geometry.getAttribute('position')
    if (!position) return
    const currentScaleY = Math.abs(mesh.getWorldScale(meshScale).y) / sceneScaleY
    const bindScaleY = Math.abs(bindScale.setFromMatrixScale(mesh.bindMatrix).y) || 1
    const relScaleY = currentScaleY / bindScaleY
    const scaleY = Number.isFinite(relScaleY) && relScaleY > 1e-4 ? relScaleY : 1
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix)
      const sy = v.y * scaleY
      if (sy < lowest) lowest = sy
    }
    mesh.skeleton.bones.forEach((bone, index) => {
      if (!bindYOf.has(bone)) {
        inv.copy(mesh.skeleton.boneInverses[index]).invert()
        bindYOf.set(bone, v.setFromMatrixPosition(inv).y * scaleY)
      }
    })
  })
  if (!Number.isFinite(lowest)) return null
  const heights = new Map<THREE.Object3D, number>()
  for (const name of SOLE_BONES) {
    const bone = vrm.humanoid.getRawBoneNode(name)
    const bindY = bone ? bindYOf.get(bone) : undefined
    if (!bone || bindY === undefined) continue
    heights.set(bone, bindY - lowest)
  }
  return heights.size ? { heights } : null
}

/** The lowest sole of the body as it stands now (world y), or null without feet. */
export function lowestSole(rest: SoleRest): number | null {
  let low = Infinity
  const p = new THREE.Vector3()
  for (const [bone, height] of rest.heights) {
    bone.getWorldPosition(p)
    low = Math.min(low, p.y - height)
  }
  return Number.isFinite(low) ? low : null
}
