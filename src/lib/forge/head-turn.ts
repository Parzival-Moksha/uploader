// Lays a head turn over whatever clip a body plays: the neck takes a part, the head the rest.
// The clip writes these bones only when their value changes, so what was laid on is taken off again before the
// mixer runs (`undo`), or it would add up frame after frame. World axes, so it holds for every rig's own frame.

import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'

const NECK_SHARE = 0.4
const UP = new THREE.Vector3(0, 1, 0)
const side = new THREE.Vector3()
const parentWorld = new THREE.Quaternion()
const turn = new THREE.Quaternion()
const nod = new THREE.Quaternion()

export class HeadTurn {
  private readonly bones: { node: THREE.Object3D; share: number; base: THREE.Quaternion }[] = []
  private laid = false

  constructor(vrm: VRM) {
    const neck = vrm.humanoid?.getNormalizedBoneNode('neck')
    const head = vrm.humanoid?.getNormalizedBoneNode('head')
    if (neck && head) this.bones.push({ node: neck, share: NECK_SHARE, base: new THREE.Quaternion() })
    if (head) this.bones.push({ node: head, share: neck ? 1 - NECK_SHARE : 1, base: new THREE.Quaternion() })
  }

  undo(): void {
    if (!this.laid) return
    for (const bone of this.bones) bone.node.quaternion.copy(bone.base)
    this.laid = false
  }

  /** After the mixer. `bodyYaw`: which way the body faces in the world (0 = +Z); yaw left, pitch up, radians. */
  lay(bodyYaw: number, yaw: number, pitch: number): void {
    if (this.laid || (Math.abs(yaw) < 1e-4 && Math.abs(pitch) < 1e-4)) return
    // Its left-hand side: turning about it lowers the nose, so up is the other way round.
    side.set(Math.cos(bodyYaw + yaw), 0, -Math.sin(bodyYaw + yaw))
    for (const bone of this.bones) {
      const parent = bone.node.parent
      bone.base.copy(bone.node.quaternion)
      if (!parent) continue
      parent.getWorldQuaternion(parentWorld)
      turn.setFromAxisAngle(UP, yaw * bone.share)
      nod.setFromAxisAngle(side, -pitch * bone.share)
      turn.premultiply(nod)
      // The world turn, seen from the parent: P^-1 * turn * P.
      bone.node.quaternion.premultiply(parentWorld).premultiply(turn).premultiply(parentWorld.invert())
    }
    this.laid = true
  }
}
