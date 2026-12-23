import type { Vector3 } from 'three'
import { useAudioManager } from '../audio-manager'

export function playDashSound() {
  useAudioManager.getState().playUrl('/audio/spells-cc0/cc0-cast-whoosh.ogg', 0.22)
}

/** Preserve the normal ramp and release. While dashing, cap the effect at the share of full speed
 * actually reached. A slide keeps the part along the wall, a stop leaves only the lens easing back. */
export function dashViewIntensity(previous: number, target: number, dt: number, travelled: number, fullStep: number) {
  if (dt <= 0) return previous
  const eased = previous + (target - previous) * (1 - Math.exp(-5 * dt))
  if (target === 0) return eased
  return fullStep > 0 ? Math.min(eased, target * travelled / fullStep) : 0
}

/** A small positional shake, with zero drift when applied to the unshaken pose. */
export function dashShake(offset: Vector3, time: number, strength: number) {
  const size = Math.min(1, Math.max(0, strength)) * 0.03
  return offset.set(
    Math.sin(time * 23.1) * Math.sin(time * 17.3) * size,
    Math.sin(time * 19.7) * Math.cos(time * 13.8) * size * 0.65,
    0,
  )
}
