import type { useOasisStore } from '../../store/oasisStore'

/** What the world holds under this id, whatever kind of thing it is; undefined when it is gone. A rendered node can
 *  briefly outlive its record: ask here before writing a place for it, or an orphan stays in the save. */
export function objectRecord(s: ReturnType<typeof useOasisStore.getState>, id: string) {
  return s.placedCatalogAssets.find(a => a.id === id) ?? s.craftedScenes.find(a => a.id === id) ??
    s.text3dObjects?.find(a => a.id === id) ?? s.spatialWebObjects?.find(a => a.id === id) ??
    s.portalGates?.find(a => a.id === id) ?? s.worldLights?.find(a => a.id === id) ??
    s.placedAgentAvatars?.find(a => a.id === id) ?? s.placedAgentWindows?.find(a => a.id === id) ??
    (s.worldConjuredAssetIds.includes(id) ? id : undefined)
}

type Placed = { position?: unknown; rotation?: unknown; scale?: unknown }

/** Where the world has this thing, how it is turned and how big, to a tenth of a millimetre: the same text again means
 *  nobody moved it, also after the page read the world again and every record is a new object. */
export function storedPlace(s: ReturnType<typeof useOasisStore.getState>, id: string): string {
  const parts = [s.transforms[id], objectRecord(s, id)].map(of => {
    const { position, rotation, scale } = (typeof of === 'object' ? of : {}) as Placed
    return [position, rotation, scale]
  })
  return JSON.stringify(parts, (_key, value) => typeof value === 'number' ? Math.round(value * 1e4) : value)
}
