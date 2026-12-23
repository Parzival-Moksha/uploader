import type { Vector3 } from 'three'
import { PACE_SPEED } from './locomotion-set'

/** Give the proposed jump step a jog's reach, even from a stop at a lip.
 * The caller passes a scratch velocity and resolves walls before moving the body. */
export function carryJump(step: Vector3, direction: Vector3, speed: number): boolean {
  const jog = PACE_SPEED.jog
  if (speed > jog || step.lengthSq() > jog * jog || direction.lengthSq() <= 0.001) return false
  step.copy(direction).setLength(jog)
  return true
}
