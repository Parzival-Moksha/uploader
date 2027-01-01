// The floor under the slide on screen. The saved world keeps its own ground.
// A deck made in the vault stores groundPresetId 'none', and switching presets does
// not write that id. While the stage is mounted, every preset, including the vault,
// holds y = 0 across the 100 m stage. The live stand also keeps a walking margin,
// so a legal album can stand and step past that edge. A world with the stage down
// stays floorless. Authored solids still hold.

import { TERRAIN_WORLD_SIZE } from './forge/terrain-brush'

/** Walking room around the live stand, on the stage edge and past it. */
export const SLIDE_STAND_PAD = 6

let live = false
let carryAll = false
let pad: { x: number; z: number; y: number; r: number } | null = null

export function clearSlideFloor(): void {
  live = false
  carryAll = false
  pad = null
}

/** The stage is up. Every preset holds the 100 m floor at y = 0, plus the live stand. */
export function showSlideFloor(
  groundId: string,
  stand?: { position: readonly [number, number, number] } | null,
): void {
  live = Boolean(groundId)
  carryAll = live
  pad = null
  if (!live || !stand) return
  const [x, , z] = stand.position
  if (Number.isFinite(x) && Number.isFinite(z)) pad = { x, z, y: 0, r: SLIDE_STAND_PAD }
}

/** True while a slide stage is choosing the floor, including where that floor is a hole. */
export function slideStageGoverns(): boolean {
  return live
}

/** The height under (x, z), or null where the live stage does not hold the feet. */
export function slideFloorAt(x: number, z: number): number | null {
  if (!live) return null
  const half = TERRAIN_WORLD_SIZE / 2
  if (carryAll && Math.abs(x) <= half && Math.abs(z) <= half) return 0
  if (pad && Math.hypot(x - pad.x, z - pad.z) <= pad.r) return 0
  return null
}
