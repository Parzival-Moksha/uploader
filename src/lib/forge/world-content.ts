// ═══════════════════════════════════════════════════════════════════════════
// WORLD CONTENT — what a world holds, counted one way by the server and the page
// ═══════════════════════════════════════════════════════════════════════════

import type { WorldState } from './world-persistence'

// The lights every fresh world is given. A world holding nothing else is still empty.
const SEEDED_LIGHT_ID = /^light-[a-z]+-default-\d+$/

function countContent(state: Partial<WorldState>) {
  /** Things that stand in the world as an object. */
  const objects =
    (state.conjuredAssetIds?.length || 0) +
    (state.catalogPlacements?.length || 0) +
    // A craft still starting is a scene with no objects yet: nothing stands there, and leaving drops it.
    (state.craftedScenes?.filter(scene => scene.objects?.length !== 0).length || 0) +
    (state.spatialWebObjects?.length || 0) +
    (state.agentAvatars?.length || 0) +
    (state.agentWindows?.length || 0)
  /** Objects, and what was drawn, written, painted or shaped. Painted ground and relief count once each. */
  const made =
    objects +
    (state.paintStrokes?.length || 0) +
    (state.text3dObjects?.length || 0) +
    (Object.keys(state.groundTiles || {}).length > 0 ? 1 : 0) +
    (state.terrainHeights?.some(height => height !== 0) ? 1 : 0) +
    (state.terrain ? 1 : 0)
  const all =
    made +
    (state.portalGates?.length || 0) +
    (state.zoneStarts?.length || 0) +
    (state.lights?.filter(light => !SEEDED_LIGHT_ID.test(light.id)).length || 0)
  return { objects, made, all }
}

/** Everything in the world a person or an agent put there. 0: the world is empty. */
export function countWorldContent(state: Partial<WorldState>): number {
  return countContent(state).all
}

/**
 * Does writing `next` over `current` empty the world? Also when portals and lights stay behind, or when every
 * object goes and drawings stay: each is a loss a person would want back.
 */
export function saveEmptiesWorld(current: Partial<WorldState>, next: Partial<WorldState>): boolean {
  const before = countContent(current)
  const after = countContent(next)
  return (['objects', 'made', 'all'] as const).some(kind => before[kind] > 0 && after[kind] === 0)
}

type Content = Partial<Omit<WorldState, 'version' | 'savedAt'>>

type Entries<T> = Record<string, T>

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Unchanged on screen since the refused save went: the one just read, or none. Else the screen's, or its removal. */
function newer<T>(read: T | undefined, screen: T | undefined, sent: T | undefined): T | undefined {
  return same(screen, sent) ? read : screen
}

function byId<T extends { id: string }>(read: T[] = [], screen: T[] = [], sent: T[] = []): T[] {
  const [a, b, c] = [read, screen, sent].map(list => new Map(list.map(item => [item.id, item])))
  return [...new Set([...a.keys(), ...b.keys()])].flatMap(id => newer(a.get(id), b.get(id), c.get(id)) ?? [])
}

function byKey<T>(read: Entries<T> = {}, screen: Entries<T> = {}, sent: Entries<T> = {}): Entries<T> {
  const merged = { ...read }
  for (const key of new Set([...Object.keys(screen), ...Object.keys(sent)])) {
    if (same(screen[key], sent[key])) continue
    if (screen[key] === undefined) delete merged[key]
    else merged[key] = screen[key]
  }
  return merged
}

/** Relief cell by cell: a brush stroke on a screen that had lost the relief does not flatten the rest of it. */
function relief(read: number[] | undefined, screen: number[] | undefined, sent: number[] | undefined) {
  if (!screen || same(screen, sent)) return read
  return screen.map((height, cell) => (height !== sent?.[cell] ? height : read?.[cell] ?? 0))
}

/**
 * The world just read, with what changed on a screen since its save (`sent`) was refused as an emptied world: added,
 * changed or removed here. Item by item and key by key: what nobody touched here since that save went is as it was just
 * read, also when someone else moved, hid or removed it meanwhile. What the refused save itself held is refused with it.
 */
export function putNewerOnTop(stored: Content, screen: Content, sent: Content): Content {
  const setting = <K extends keyof Content>(key: K): Content[K] => (same(screen[key], sent[key]) ? stored[key] : screen[key])
  const listed = (ids: string[] | undefined) => Object.fromEntries((ids || []).map(id => [id, true]))
  return {
    ...stored,
    conjuredAssetIds: Object.keys(byKey(listed(stored.conjuredAssetIds), listed(screen.conjuredAssetIds), listed(sent.conjuredAssetIds))),
    catalogPlacements: byId(stored.catalogPlacements, screen.catalogPlacements, sent.catalogPlacements),
    craftedScenes: byId(stored.craftedScenes, screen.craftedScenes, sent.craftedScenes),
    portalGates: byId(stored.portalGates, screen.portalGates, sent.portalGates),
    spatialWebObjects: byId(stored.spatialWebObjects, screen.spatialWebObjects, sent.spatialWebObjects),
    paintStrokes: byId(stored.paintStrokes, screen.paintStrokes, sent.paintStrokes),
    text3dObjects: byId(stored.text3dObjects, screen.text3dObjects, sent.text3dObjects),
    agentWindows: byId(stored.agentWindows, screen.agentWindows, sent.agentWindows),
    agentAvatars: byId(stored.agentAvatars, screen.agentAvatars, sent.agentAvatars),
    lights: byId(stored.lights, screen.lights, sent.lights),
    groundTiles: byKey(stored.groundTiles, screen.groundTiles, sent.groundTiles),
    terrain: setting('terrain'),
    terrainHeights: relief(stored.terrainHeights, screen.terrainHeights, sent.terrainHeights),
    transforms: byKey(stored.transforms, screen.transforms, sent.transforms),
    behaviors: byKey(stored.behaviors, screen.behaviors, sent.behaviors),
    groundPresetId: setting('groundPresetId'),
    skyBackgroundId: setting('skyBackgroundId'),
    ambience: setting('ambience'),
    spawn: setting('spawn'),
    // Only when a deck actually has them. A gallery save keeps the keys it has today.
    ...(stored.slidePlaces || screen.slidePlaces || sent.slidePlaces ? { slidePlaces: setting('slidePlaces') } : {}),
    ...(stored.slideTransitionSeconds != null || screen.slideTransitionSeconds != null || sent.slideTransitionSeconds != null
      ? { slideTransitionSeconds: setting('slideTransitionSeconds') }
      : {}),
    ...(stored.slideEffect || screen.slideEffect || sent.slideEffect ? { slideEffect: setting('slideEffect') } : {}),
    ...(stored.slidePreset || screen.slidePreset || sent.slidePreset ? { slidePreset: setting('slidePreset') } : {}),
    ...(stored.slideAlignment || screen.slideAlignment || sent.slideAlignment ? { slideAlignment: setting('slideAlignment') } : {}),
    ...(stored.slideStandScale != null || screen.slideStandScale != null || sent.slideStandScale != null
      ? { slideStandScale: setting('slideStandScale') }
      : {}),
    ...(stored.slideTransition || screen.slideTransition || sent.slideTransition ? { slideTransition: setting('slideTransition') } : {}),
    ...(stored.slideSky || screen.slideSky || sent.slideSky ? { slideSky: setting('slideSky') } : {}),
    ...(stored.slideAuthored || screen.slideAuthored || sent.slideAuthored ? { slideAuthored: setting('slideAuthored') } : {}),
  }
}
