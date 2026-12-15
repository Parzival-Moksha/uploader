// ░▒▓ THE RIGHT TRIGGER PRESSES WHAT IT POINTS AT, WITH NO SPELL IN HAND — the scene half of lib/vr/vr-trigger-press.ts.
// OasisVR's select() asks vrTriggerThingNow with the agent it would pick, then presses the thing (pressVrTriggerThing)
// or picks the agent. A functional object gets the same press as E on the desktop; a video or music gets the same
// play / pause as the floating Play button (VIDEO_BUTTON_EVENT, applied by BrowserWindowFocus).

import type * as THREE from 'three'
import { worldImpactAlong } from '@/components/forge/bolts/aim'
import { mediaSpotsNow } from '@/lib/media-spots-now'
import { stationById } from '@/lib/studio/studio-ids'
import { VIDEO_BUTTON_EVENT } from '@/lib/video-keys'
import { mediaWorldNow } from '@/lib/vr/vr-media-controls'
import { vrPressableIds, vrTriggerThing, type VrTriggerThing, type VrTriggerWorld } from '@/lib/vr/vr-trigger-press'
import { VR_WORLD_BUTTON_REACH_M } from '@/lib/vr/vr-world-buttons'
import { useOasisStore } from '@/store/oasisStore'

/**
 * What the trigger acts on along this ray (origin and unit direction in world space, as OasisVR's setRay leaves them),
 * the thing or the agent, whichever is nearer. No world ray is cast when the world has nothing to press.
 */
export function vrTriggerThingNow(
  scene: THREE.Object3D,
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  agent: { id: string; distance: number } | null,
): VrTriggerThing | null {
  const state = useOasisStore.getState()
  let world: VrTriggerWorld | null = null
  if (mediaWorldNow(state)) {
    world = {
      pressable: vrPressableIds(state.spatialWebObjects, id => stationById(id) !== null),
      media: new Set(mediaSpotsNow().map(spot => spot.id)),
    }
  }
  const impact = world && (world.pressable.size > 0 || world.media.size > 0)
    ? worldImpactAlong(scene, origin, direction, VR_WORLD_BUTTON_REACH_M)
    : null
  return vrTriggerThing(impact, agent, world)
}

/** Press a functional object or play / pause a video or music. An agent is OasisVR's to pick: false. */
export function pressVrTriggerThing(thing: VrTriggerThing): boolean {
  if (thing.kind === 'functional') {
    void useOasisStore.getState().interactSpatialWebObject(thing.id, 'press')
    return true
  }
  if (thing.kind === 'media') {
    window.dispatchEvent(new CustomEvent(VIDEO_BUTTON_EVENT, { detail: { id: thing.id, action: 'toggle' } }))
    return true
  }
  return false
}
