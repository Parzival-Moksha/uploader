// ░▒▓ FIRST QUESTS — worlds where the newcomer chain stays out of the way (pure) ▓▒░
// Anorakdev, 13 Dec (Hacker's /forms audit): someone who opens a Google Form world or a slide-deck world came to fill
// in the form or watch the deck. The welcome and the tracker ("Walk to the light... go back there") would send them
// away from it. In those worlds the chain hides and waits; it shows again in any other world.

/** A spatial-web object that submits to a Google Form (the /forms worlds; same test as Scene's world chat). */
export function isGoogleFormObject(object: { action?: { type?: string; destination?: { type?: string } | null } | null }): boolean {
  return object.action?.type === 'submit_form' && object.action.destination?.type === 'google_form'
}

/** A slide board of a /powerpoint deck world (create_world_from_slides: `deck-<uid>-slide-001`, or `slides-slide-001`). */
export function isSlideDeckPlacementId(id: string): boolean {
  return /^(?:deck-\d+-[a-z0-9]+|slides)-slide-\d{3}$/.test(id)
}

export function isQuietQuestWorld(world: {
  spatialWebObjects: ReadonlyArray<Parameters<typeof isGoogleFormObject>[0]>
  placedCatalogAssets: ReadonlyArray<{ id: string }>
}): boolean {
  return world.spatialWebObjects.some(isGoogleFormObject) || world.placedCatalogAssets.some(p => isSlideDeckPlacementId(p.id))
}

/** The store fields the first quests read to know which world is on screen and whether it has arrived. */
export interface QuestWorldStore {
  isViewMode: boolean
  viewingWorldId: string | null
  viewingWorldMeta: { id?: string; name?: string; icon?: string } | null
  activeWorldId: string
  _worldReady: boolean
}

/** The world on screen: the viewed one in view mode (activeWorldId stays the visitor's own there), else the active one. */
export function questWorldIdOf(s: QuestWorldStore): string | null {
  return (s.isViewMode ? s.viewingWorldId : s.activeWorldId) || null
}

/**
 * Its contents have arrived. View mode shows a placeholder meta (no id) until the public world answers; the real meta
 * carries the world's id (a world may well be named "Loading..." with the hourglass; Merge Kid, 13 Dec). The same test
 * as village/agent-selection.ts settledWorldId.
 */
export function questWorldLoaded(s: QuestWorldStore): boolean {
  if (s.isViewMode) return Boolean(s.viewingWorldId && s.viewingWorldMeta?.id === s.viewingWorldId)
  return s._worldReady
}
