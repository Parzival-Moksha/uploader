import { renderedGroundPresetIds } from '@/lib/forge/ground-textures'
import { hasTerrainRelief, terrainCarries } from '@/lib/forge/terrain-brush'
import { useOasisStore } from '@/store/oasisStore'

// Aim also intersects y=0 in empty worlds. A decal needs actual terrain.
export function supportsBoltDecal(x: number, y: number, z: number) {
  const s = useOasisStore.getState()
  return s.groundPresetId !== 'none' || terrainCarries(
    s.groundTiles, hasTerrainRelief(s.terrainHeights), x, z, y, renderedGroundPresetIds(s.customGroundPresets),
  )
}
