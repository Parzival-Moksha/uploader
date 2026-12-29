// Which of the things under a click hears it first. Every placed model answers clicks with one invisible box round its
// whole outline (PlacedModel, ConjuredObject), so a button inside a house, or on a meadow that is one big model,
// stood behind that box and never heard a click. A thing that sets userData[CLICK_FIRST] goes ahead of such boxes
// (userData[MODEL_BOX]), and of nothing else: a door, a button or an avatar nearer to the eye keeps its click.
export const CLICK_FIRST = 'oasisClickFirst'
export const MODEL_BOX = 'oasisModelBox'

type Thing = { userData?: Record<string, unknown>; parent?: Thing | null }
type Hit = { object: Thing }
function first(hit: Hit): boolean {
  for (let thing: Thing | null | undefined = hit.object; thing; thing = thing.parent) if (thing.userData?.[CLICK_FIRST] === true) return true
  return false
}

/** `hits` from near to far, as the raycaster gives them. */
export function clickFirst<T extends Hit>(hits: T[]): T[] {
  const nearest = hits.find(hit => hit.object.userData?.[MODEL_BOX] !== true)
  return nearest && first(nearest) ? [...hits.filter(first), ...hits.filter(hit => !first(hit))] : hits
}
