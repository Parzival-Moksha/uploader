import { clamp } from '../math'

export type TerrainBrushDirection = 'up' | 'down'
export type TerrainBrushMode = 'texture' | 'sculpt'

export const TERRAIN_WORLD_SIZE = 100
export const TERRAIN_GRID_SEGMENTS = 100
export const TERRAIN_GRID_RESOLUTION = TERRAIN_GRID_SEGMENTS + 1
export const TERRAIN_HEIGHT_COUNT = TERRAIN_GRID_RESOLUTION * TERRAIN_GRID_RESOLUTION
export const TERRAIN_MIN_HEIGHT = -12
export const TERRAIN_MAX_HEIGHT = 24

export interface TerrainBrushOptions {
  radius: number
  intensity: number
  direction: TerrainBrushDirection
  deltaSeconds: number
}

export interface TerrainSurfaceSample {
  height: number
  normal: [number, number, number]
}

export function terrainVertexIndex(ix: number, iz: number): number {
  return iz * TERRAIN_GRID_RESOLUTION + ix
}

export function createFlatTerrainHeights(): number[] {
  return Array.from({ length: TERRAIN_HEIGHT_COUNT }, () => 0)
}

export function normalizeTerrainHeights(input: unknown): number[] {
  if (!Array.isArray(input)) return createFlatTerrainHeights()

  const normalized = createFlatTerrainHeights()
  const count = Math.min(input.length, TERRAIN_HEIGHT_COUNT)
  for (let i = 0; i < count; i++) {
    const value = Number(input[i])
    normalized[i] = Number.isFinite(value)
      ? clamp(value, TERRAIN_MIN_HEIGHT, TERRAIN_MAX_HEIGHT)
      : 0
  }
  return normalized
}

const terrainReliefCache = new WeakMap<readonly number[], boolean>()

export function hasTerrainRelief(heights: number[], epsilon = 0.001): boolean {
  if (epsilon === 0.001) {
    const cached = terrainReliefCache.get(heights)
    if (cached !== undefined) return cached
    const relief = heights.some(height => Math.abs(height) > epsilon)
    terrainReliefCache.set(heights, relief)
    return relief
  }
  return heights.some(height => Math.abs(height) > epsilon)
}

/** A painted cell's stored value: 'presetId' or 'presetId@stretch'. Shared by rendering and collision. */
export function parseGroundCellValue(raw: string): { presetId: string; stretch: number } {
  const at = raw.lastIndexOf('@')
  if (at < 0) return { presetId: raw, stretch: 1 }
  const n = parseInt(raw.slice(at + 1), 10)
  return { presetId: raw.slice(0, at), stretch: Number.isFinite(n) && n > 0 ? n : 1 }
}

interface PaintedGroundMask {
  mask: Uint8Array
  count: number
}

const paintedGroundHasAnyCache = new WeakMap<Readonly<Record<string, string>>, Map<ReadonlySet<string> | null, boolean>>()
const paintedGroundMaskCache = new WeakMap<Readonly<Record<string, string>>, Map<ReadonlySet<string> | null, PaintedGroundMask>>()
const EMPTY_PAINTED_MASK: PaintedGroundMask = {
  mask: new Uint8Array(TERRAIN_GRID_SEGMENTS * TERRAIN_GRID_SEGMENTS),
  count: 0,
}

function isPresetCarrying(presetId: string, renderedPresetIds?: ReadonlySet<string>): boolean {
  if (!presetId || presetId === 'none') return false
  return renderedPresetIds ? renderedPresetIds.has(presetId) : true
}

function tileCoversGrid(cx: number, cz: number, stretch: number): boolean {
  const half = TERRAIN_GRID_SEGMENTS / 2
  const minX = cx + half
  const minZ = cz + half
  const maxX = minX + stretch - 1
  const maxZ = minZ + stretch - 1
  return maxX >= 0 && maxZ >= 0 && minX < TERRAIN_GRID_SEGMENTS && minZ < TERRAIN_GRID_SEGMENTS
}

function getPaintedGroundMask(
  groundTiles: Readonly<Record<string, string>> | null | undefined,
  renderedPresetIds?: ReadonlySet<string>,
): PaintedGroundMask {
  if (!groundTiles) return EMPTY_PAINTED_MASK
  const presetKey = renderedPresetIds ?? null
  let byPreset = paintedGroundMaskCache.get(groundTiles)
  const cached = byPreset?.get(presetKey)
  if (cached) return cached

  const mask = new Uint8Array(TERRAIN_GRID_SEGMENTS * TERRAIN_GRID_SEGMENTS)
  const half = TERRAIN_GRID_SEGMENTS / 2
  let count = 0

  for (const key in groundTiles) {
    const raw = groundTiles[key]
    if (!raw) continue
    const { presetId, stretch: parsedStretch } = parseGroundCellValue(raw)
    if (!isPresetCarrying(presetId, renderedPresetIds)) continue
    // Match buildPaintedGroundArrays (painted-ground.ts) exactly: no cap on saved @stretch.
    const stretch = Math.max(1, Math.floor(parsedStretch || 1))
    const comma = key.indexOf(',')
    if (comma <= 0) continue
    const cx = parseInt(key.slice(0, comma), 10)
    const cz = parseInt(key.slice(comma + 1), 10)
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue

    const gzStart = Math.max(0, cz + half)
    const gzEnd = Math.min(TERRAIN_GRID_SEGMENTS, cz + stretch + half)
    const gxStart = Math.max(0, cx + half)
    const gxEnd = Math.min(TERRAIN_GRID_SEGMENTS, cx + stretch + half)
    for (let gz = gzStart; gz < gzEnd; gz++) {
      const row = gz * TERRAIN_GRID_SEGMENTS
      for (let gx = gxStart; gx < gxEnd; gx++) {
        if (mask[row + gx] === 0) {
          mask[row + gx] = 1
          count += 1
        }
      }
    }
  }

  const entry: PaintedGroundMask = { mask, count }
  if (!byPreset) {
    byPreset = new Map()
    paintedGroundMaskCache.set(groundTiles, byPreset)
  }
  byPreset.set(presetKey, entry)
  let hasAnyByPreset = paintedGroundHasAnyCache.get(groundTiles)
  if (!hasAnyByPreset) {
    hasAnyByPreset = new Map()
    paintedGroundHasAnyCache.set(groundTiles, hasAnyByPreset)
  }
  hasAnyByPreset.set(presetKey, count > 0)
  return entry
}

/** True when `groundTiles` contains at least one rendered (in-bounds, known preset) painted tile.
 *  Short-circuits on the first valid tile so painting on 10k-tile worlds stays O(1). */
export function hasPaintedGroundTiles(
  groundTiles: Readonly<Record<string, string>> | null | undefined,
  renderedPresetIds?: ReadonlySet<string>,
): boolean {
  if (!groundTiles) return false
  const presetKey = renderedPresetIds ?? null
  let byPreset = paintedGroundHasAnyCache.get(groundTiles)
  const cached = byPreset?.get(presetKey)
  if (cached !== undefined) return cached

  let found = false
  for (const key in groundTiles) {
    const raw = groundTiles[key]
    if (!raw) continue
    const { presetId, stretch: parsedStretch } = parseGroundCellValue(raw)
    if (!isPresetCarrying(presetId, renderedPresetIds)) continue
    const comma = key.indexOf(',')
    if (comma <= 0) continue
    const cx = parseInt(key.slice(0, comma), 10)
    const cz = parseInt(key.slice(comma + 1), 10)
    if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue
    const stretch = Math.max(1, Math.floor(parsedStretch || 1))
    if (tileCoversGrid(cx, cz, stretch)) {
      found = true
      break
    }
  }

  if (!byPreset) {
    byPreset = new Map()
    paintedGroundHasAnyCache.set(groundTiles, byPreset)
  }
  byPreset.set(presetKey, found)
  return found
}

/** True when `(x, z)` lies on a rendered painted tile (matching `GroundPlane` + `buildPaintedGroundArrays`
 *  `@stretch` footprints and skipping missing/unrendered presets). Checks the direct cell key first in O(1),
 *  falling back to the cached 100x100 bitmap only for holes or interior cells of stretched tiles. */
export function paintedTileCarries(
  groundTiles: Readonly<Record<string, string>> | null | undefined,
  x: number,
  z: number,
  renderedPresetIds?: ReadonlySet<string>,
): boolean {
  if (!groundTiles) return false
  const fx = Math.floor(x)
  const fz = Math.floor(z)
  const half = TERRAIN_GRID_SEGMENTS / 2
  const gx = fx + half
  const gz = fz + half
  if (gx < 0 || gz < 0 || gx >= TERRAIN_GRID_SEGMENTS || gz >= TERRAIN_GRID_SEGMENTS) return false

  const direct = groundTiles[`${fx},${fz}`]
  if (direct) {
    const { presetId } = parseGroundCellValue(direct)
    if (isPresetCarrying(presetId, renderedPresetIds)) return true
  }

  const entry = getPaintedGroundMask(groundTiles, renderedPresetIds)
  if (entry.count === 0) return false
  return entry.mask[gz * TERRAIN_GRID_SEGMENTS + gx] === 1
}

// One shared rule for both owner and agents on a world with groundPresetId === 'none':
// neither the flat default height map nor its buried minimum (-12) is a floor.
// Only rendered painted tiles and exposed sculpted relief inside the terrain bounds carry.
export function terrainCarries(
  groundTiles: Readonly<Record<string, string>> | null | undefined,
  relief: boolean | undefined,
  x: number,
  z: number,
  y: number,
  renderedPresetIds?: ReadonlySet<string>,
): boolean {
  return paintedTileCarries(groundTiles, x, z, renderedPresetIds) ||
    (Boolean(relief) && y > TERRAIN_MIN_HEIGHT && Math.max(Math.abs(x), Math.abs(z)) <= TERRAIN_WORLD_SIZE / 2)
}

export function worldToTerrainCoord(value: number): number {
  return clamp(value + TERRAIN_WORLD_SIZE / 2, 0, TERRAIN_GRID_SEGMENTS)
}

export function sampleTerrainHeightAt(heights: number[], worldX: number, worldZ: number): number {
  const gx = worldToTerrainCoord(worldX)
  const gz = worldToTerrainCoord(worldZ)
  const x0 = Math.floor(gx)
  const z0 = Math.floor(gz)
  const x1 = Math.ceil(gx)
  const z1 = Math.ceil(gz)
  const tx = gx - x0
  const tz = gz - z0

  const h00 = getTerrainGridHeight(heights, x0, z0)
  const h11 = getTerrainGridHeight(heights, x1, z1)
  // GroundPlane splits each quad along (0,0) to (1,1). Use the same triangle
  // for feet and camera, especially on the steep side of a narrow brush stroke.
  if (tx >= tz) {
    const h10 = getTerrainGridHeight(heights, x1, z0)
    return h00 + (h10 - h00) * tx + (h11 - h10) * tz
  }
  const h01 = getTerrainGridHeight(heights, x0, z1)
  return h00 + (h11 - h01) * tx + (h01 - h00) * tz
}

export function sampleTerrainSurfaceAt(heights: number[], worldX: number, worldZ: number): TerrainSurfaceSample {
  const height = sampleTerrainHeightAt(heights, worldX, worldZ)
  const ix = Math.round(worldToTerrainCoord(worldX))
  const iz = Math.round(worldToTerrainCoord(worldZ))
  const hLeft = getTerrainGridHeight(heights, ix - 1, iz)
  const hRight = getTerrainGridHeight(heights, ix + 1, iz)
  const hBack = getTerrainGridHeight(heights, ix, iz - 1)
  const hForward = getTerrainGridHeight(heights, ix, iz + 1)
  const nx = hLeft - hRight
  const ny = 2
  const nz = hBack - hForward
  const length = Math.hypot(nx, ny, nz) || 1

  return {
    height,
    normal: [nx / length, ny / length, nz / length],
  }
}

export function terrainBrushFalloff(distance: number, radius: number): number {
  if (radius <= 0 || distance > radius) return 0
  const t = distance / radius
  return 0.5 + 0.5 * Math.cos(Math.PI * t)
}

export function applyTerrainBrush(
  heights: number[],
  centerX: number,
  centerZ: number,
  options: TerrainBrushOptions,
): number[] {
  const radius = clamp(options.radius, 1, 10)
  const intensity = clamp(options.intensity, 0, 20)
  const deltaSeconds = clamp(options.deltaSeconds, 0, 0.25)
  const sign = options.direction === 'down' ? -1 : 1
  const amount = sign * intensity * deltaSeconds
  if (amount === 0) return normalizeTerrainHeights(heights)

  const next = normalizeTerrainHeights(heights)
  const centerGridX = worldToTerrainCoord(centerX)
  const centerGridZ = worldToTerrainCoord(centerZ)
  const minX = Math.max(0, Math.floor(centerGridX - radius))
  const maxX = Math.min(TERRAIN_GRID_SEGMENTS, Math.ceil(centerGridX + radius))
  const minZ = Math.max(0, Math.floor(centerGridZ - radius))
  const maxZ = Math.min(TERRAIN_GRID_SEGMENTS, Math.ceil(centerGridZ + radius))

  for (let iz = minZ; iz <= maxZ; iz++) {
    for (let ix = minX; ix <= maxX; ix++) {
      const dx = ix - centerGridX
      const dz = iz - centerGridZ
      const distance = Math.sqrt(dx * dx + dz * dz)
      const falloff = terrainBrushFalloff(distance, radius)
      if (falloff <= 0) continue
      const index = terrainVertexIndex(ix, iz)
      next[index] = clamp(next[index] + amount * falloff, TERRAIN_MIN_HEIGHT, TERRAIN_MAX_HEIGHT)
    }
  }

  return next
}

function getTerrainGridHeight(heights: number[], ix: number, iz: number): number {
  const x = Math.round(clamp(ix, 0, TERRAIN_GRID_SEGMENTS))
  const z = Math.round(clamp(iz, 0, TERRAIN_GRID_SEGMENTS))
  const value = Number(heights[terrainVertexIndex(x, z)])
  return Number.isFinite(value)
    ? clamp(value, TERRAIN_MIN_HEIGHT, TERRAIN_MAX_HEIGHT)
    : 0
}
