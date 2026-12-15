// The volumes live in the Scene's React settings, out of reach of the R3F canvas. Scene publishes the four levels here
// and registers the one function that changes them; VR Settings reads and requests through this small module. Nothing
// is stored here: with no Scene mounted the values are null and the Sound page says so.

import { stepVolume, type VrVolumeKey, type VrVolumes } from './vr-settings'

let values: VrVolumes | null = null
let handler: ((key: VrVolumeKey, value: number) => void) | null = null

export function publishVrVolumes(next: VrVolumes | null): void { values = next }
export function registerVrVolumeHandler(fn: ((key: VrVolumeKey, value: number) => void) | null): () => void {
  handler = fn
  return () => { if (handler === fn) handler = null }
}
export function getVrVolumes(): VrVolumes | null { return values }
/**
 * One press of - or +: a tenth on the LATEST level, which the bridge keeps itself the moment it asks. The Scene's own
 * published value only follows after React commits, so two presses in one commit window must not both read the old level.
 * Returns the new level, or null when nothing is listening (then nothing changes).
 */
export function stepVrVolume(key: VrVolumeKey, dir: -1 | 1): number | null {
  if (!handler || !values) return null
  const next = stepVolume(values[key], dir)
  values = { ...values, [key]: next }
  handler(key, next)
  return next
}
