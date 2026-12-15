// ░▒▓ WHAT THE RIGHT TRIGGER PRESSES IN THE WORLD WHEN NO SPELL IS IN HAND — the pure half of
// components/vr/vr-trigger-press.ts. Anorak for the owner, 15 Dec: pointing the trigger at things in VR did nothing but
// pick agents. Now it presses what the ray lands on, as E and F do on the desktop: a functional object (Spells > Create >
// Functional: button, toggle, slider, selector) is pressed, a video or anything that plays music (a loudspeaker, an
// object with an MP3) plays or pauses.
//
// The ray stops at the first world surface (the same one a firebolt hits, bolts/aim.ts worldImpactAlong): a wall or the
// ground in front of a button hides it. An agent pointed at is still picked when it is nearer than the thing.
//
// Not pressable without a keyboard or a mouse: a text field (it waits for typing), an output plate (it only shows), and
// a Studio station's selector (its panel is a desktop panel; nearestFunctionalObject leaves those to the station too).

import type { SpatialWebObject } from '../spatial-web'

export type VrTriggerThing =
  | { kind: 'agent'; id: string; distance: number }
  | { kind: 'functional'; id: string; distance: number }
  | { kind: 'media'; id: string; distance: number }

/** The functional objects a trigger press works on: a press needs no typing and no drag. */
export const VR_PRESSABLE_TYPES: ReadonlySet<SpatialWebObject['type']> = new Set(['button', 'toggle', 'slider', 'select', 'multiselect'])

/** The ids of the functional objects in this world the trigger may press. */
export function vrPressableIds(
  objects: readonly Pick<SpatialWebObject, 'id' | 'type' | 'visualStyle'>[],
  isStation: (id: string) => boolean,
): Set<string> {
  const ids = new Set<string>()
  for (const object of objects) {
    if (!VR_PRESSABLE_TYPES.has(object.type)) continue
    if (object.visualStyle === 'answer-readout') continue
    if (object.type === 'select' && isStation(object.id)) continue
    ids.add(object.id)
  }
  return ids
}

/** The world's things a press can reach, or null while a world is arriving (its rows may still be the old world's). */
export interface VrTriggerWorld {
  pressable: ReadonlySet<string>
  media: ReadonlySet<string>
}

/**
 * What a right-trigger press with no spell in hand acts on, or null.
 *
 * `impact` is the first world surface on the controller's ray (null: nothing within reach); its `objectId` is the world
 * object that surface belongs to (null: the ground). `agent` is the agent pointed at, as OasisVR's aimedAgent finds it
 * (null: none, or none may be picked here). The nearer of the thing and the agent wins; a tie goes to the thing, whose
 * surface was hit where the agent's is only a sphere round it.
 */
export function vrTriggerThing(
  impact: { distance: number; objectId: string | null } | null,
  agent: { id: string; distance: number } | null,
  world: VrTriggerWorld | null,
): VrTriggerThing | null {
  let thing: VrTriggerThing | null = null
  const id = impact?.objectId
  if (impact && id && world && Number.isFinite(impact.distance)) {
    if (world.pressable.has(id)) thing = { kind: 'functional', id, distance: impact.distance }
    else if (world.media.has(id)) thing = { kind: 'media', id, distance: impact.distance }
  }
  if (thing && (!agent || thing.distance <= agent.distance)) return thing
  return agent ? { kind: 'agent', id: agent.id, distance: agent.distance } : null
}
