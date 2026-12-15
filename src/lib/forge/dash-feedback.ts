import type { Vector3 } from 'three'
import { useAudioManager } from '../audio-manager'

export function playDashSound() {
  useAudioManager.getState().playUrl('/audio/spells-cc0/cc0-cast-whoosh.ogg', 0.22)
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
