import { useOasisStore } from '@/store/oasisStore'
import { hasTerrainRelief, sampleTerrainHeightAt, TERRAIN_WORLD_SIZE } from '@/lib/forge/terrain-brush'
import { supportsBoltDecal } from './terrain-support'

export function iceRootHeight(x: number, z: number) {
  const { terrainHeights } = useOasisStore.getState()
  return hasTerrainRelief(terrainHeights) ? sampleTerrainHeightAt(terrainHeights, x, z) : 0
}

// A flat web needs the entire square. Painted cells are one metre across.
// A relief cell consists of two triangles, so checking all its vertices
// also bounds the height anywhere in between, including interior holes.
export function frostFits(x: number, y: number, z: number, half: number) {
  const { groundPresetId, terrainHeights } = useOasisStore.getState()
  const relief = hasTerrainRelief(terrainHeights)
  if (!relief && Math.abs(y) > .025) return false
  if (!relief && groundPresetId !== 'none') return true
  if (!(Math.max(Math.abs(x), Math.abs(z)) + half <= TERRAIN_WORLD_SIZE / 2)) return false
  const x0 = Math.floor(x - half), x1 = Math.ceil(x + half)
  const z0 = Math.floor(z - half), z1 = Math.ceil(z + half)
  for (let i = x0; i <= x1; i++) {
    for (let j = z0; j <= z1; j++) {
      if (relief) {
        const height = sampleTerrainHeightAt(terrainHeights, i, j)
        if (Math.abs(height - y) > .025 || !supportsBoltDecal(i, height, j)) return false
      }
      if (i < x1 && j < z1 && !supportsBoltDecal(i + .5, y, j + .5)) return false
    }
  }
  return true
}
