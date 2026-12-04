// ░▒▓ ONE RULE FOR GROUND TEXTURE SIZE ▓▒░
// The owner, 1 Dec: the same texture looked different painted by hand and by full paint ("a weird 7x stretch", and
// stretch 8 far blurrier than 4). There were two unrelated rules: a painted cell of stretch x stretch m repeated its
// picture min(stretch, Ground sharpness) times; the full ground repeated it by the texture's own count (library
// textures forced to 24). Painted cells also restarted the picture in every cell, missed the full ground's detail
// layer, and a stretched cell lay flat across a valley (only its 4 corner heights).
//
// Now: Texture scale is metres per picture, one value for both tools. Painted ground is drawn as 1 m quads on the
// height map with world-anchored picture coordinates (the base ground's own mapping), so a painted patch continues a
// full ground of the same texture and scale seamlessly. A full paint carries its scale in the ground id
// ('grass@4', the tiles' own convention); a plain id (every world painted before) keeps the texture's own size.
// Pure numbers, no three.js.

import { TERRAIN_GRID_RESOLUTION, TERRAIN_GRID_SEGMENTS } from './terrain-brush'

const HALF = TERRAIN_GRID_SEGMENTS / 2
const SCALES = [1, 2, 4, 8] as const
/** Library textures whose own repeat is this or less fill the ground 24 times (the old full-paint rule, kept for old worlds). */
const LEGACY_CUSTOM_REPEAT = 24

/** A painted cell's stored value: 'presetId' or 'presetId@stretch'. */
export function parseGroundCellValue(raw: string): { presetId: string; stretch: number } {
  const at = raw.lastIndexOf('@')
  if (at < 0) return { presetId: raw, stretch: 1 }
  const n = parseInt(raw.slice(at + 1), 10)
  return { presetId: raw.slice(0, at), stretch: Number.isFinite(n) && n > 0 ? n : 1 }
}

/** Texture scale (the stored stretch) as metres per picture: 1, 2, 4 or 8. */
export function paintedPictureMetres(scale: number): number {
  const s = Math.floor(Number.isFinite(scale) ? scale : 1)
  return Math.max(1, Math.min(8, s))
}

/** The ground id a full paint stores: the preset with its scale. */
export function groundPresetIdWithScale(presetId: string, scale: number): string {
  const s = paintedPictureMetres(scale)
  return SCALES.includes(s as (typeof SCALES)[number]) ? `${presetId}@${s}` : presetId
}

/** A stored ground id as its preset and the scale a full paint chose (null: the texture's own size). */
export function parseGroundPresetId(id: string): { presetId: string; scale: number | null } {
  const at = id.lastIndexOf('@')
  if (at < 0) return { presetId: id, scale: null }
  const n = parseInt(id.slice(at + 1), 10)
  return Number.isFinite(n) && n > 0 ? { presetId: id.slice(0, at), scale: paintedPictureMetres(n) } : { presetId: id.slice(0, at), scale: null }
}

/** Metres per picture on the full ground: the chosen scale, or (old worlds) the texture's own repeat over 100 m. */
export function fullGroundPictureMetres(preset: { tileRepeat?: number; customTextureUrl?: string }, scale: number | null): number {
  if (scale !== null) return paintedPictureMetres(scale)
  const repeat = Number.isFinite(preset.tileRepeat) && (preset.tileRepeat as number) > 0 ? (preset.tileRepeat as number) : 1
  const used = preset.customTextureUrl && repeat <= 4 ? LEGACY_CUSTOM_REPEAT : repeat
  return TERRAIN_GRID_SEGMENTS / used
}

/**
 * Painted cells ([x, z, stretch], x/z the cell's corner in world metres) as 1 m quads: heights from the height map at
 * each corner (or flat), picture coordinates (x + 50) / m and (50 - z) / m. Cells past the ground's edge are skipped.
 */
export function buildPaintedGroundArrays(cells: ReadonlyArray<readonly [number, number, number]>, heights: ReadonlyArray<number> | null, pictureMetres: number, yOffset: number): { positions: number[]; uvs: number[]; indices: number[] } {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const m = pictureMetres > 0 ? pictureMetres : 1
  const seen = new Set<number>()
  const heightAt = (gx: number, gz: number) => (heights ? Number(heights[gz * TERRAIN_GRID_RESOLUTION + gx]) || 0 : 0) + yOffset
  for (const [cx, cz, stretch] of cells) {
    const size = Math.max(1, Math.floor(stretch || 1))
    for (let dz = 0; dz < size; dz++) {
      for (let dx = 0; dx < size; dx++) {
        const x = cx + dx
        const z = cz + dz
        const gx = x + HALF
        const gz = z + HALF
        if (gx < 0 || gz < 0 || gx >= TERRAIN_GRID_SEGMENTS || gz >= TERRAIN_GRID_SEGMENTS) continue
        const key = gz * TERRAIN_GRID_SEGMENTS + gx
        if (seen.has(key)) continue // overlapping stretched cells draw a metre once
        seen.add(key)
        const base = positions.length / 3
        const corners: Array<[number, number]> = [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]]
        for (const [wx, wz] of corners) {
          positions.push(wx, heightAt(wx + HALF, wz + HALF), wz)
          uvs.push((wx + HALF) / m, (HALF - wz) / m)
        }
        // upward-facing (counter-clockwise seen from above)
        indices.push(base, base + 3, base + 2, base, base + 2, base + 1)
      }
    }
  }
  return { positions, uvs, indices }
}
