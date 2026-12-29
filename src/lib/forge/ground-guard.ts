// ░▒▓ GROUND GUARD — no walking off a world that has no ground ▓▒░
// Worlds without a ground preset (Floating Isle, Neon Harbor) are walked on their crafted surfaces, whose tops are
// at y = 0; everywhere else the player stood on an invisible floor at 0, so they could walk off the island and on
// over the sky (owner, 20 Nov; a newcomer's first worlds must not drop them into nothing). Here a step from solid
// footing onto a spot with nothing under the feet is refused; the player slides along the edge instead (the part
// of the step that stays on ground is kept). Worlds with a ground preset walk as before.
// "Under the feet": a ray from STEP_UP above the feet through the base floor hits a visible crafted mesh (tagged
// userData.oasisCraftedScene by CraftedSceneRenderer): the floor, or something standing on it (a ray starting inside a
// bench or a plinth would not hit it, and boxed the player in at Neon Harbor's spawn). Off the edge nothing is in
// that band; water a little lower (Neon Harbor, -1.4) is not ground. Answers are cached per CELL metres, so walking costs a few rays a second.

import * as THREE from 'three'
import { STEP } from './solids'

export const CELL = 0.5
export const STEP_UP = 3
export const STEP_DOWN = 0.6

const ray = new THREE.Raycaster()
const origin = new THREE.Vector3()
const down = new THREE.Vector3(0, -1, 0)

interface Guard {
  key: string
  roots: THREE.Object3D[]
  cells: Map<string, boolean>
}

let guard: Guard = { key: '', roots: [], cells: new Map() }

// Bumped when a crafted scene has finished growing in, or is gone (CraftedSceneRenderer). Answers asked while a scene
// was half there are thrown away: the owner was boxed in on 1 Dec while Wizard re-made the Studio's 20 scenes under
// him (its floor among them); the cells around him had been asked while the new floor was still scaling up from 0.
let settled = 0
export function craftedGeometrySettled(): void {
  settled += 1
}

function visibleMesh(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false
  const mesh = object as THREE.Mesh
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  return materials.some(m => m && m.visible !== false && !(m.transparent && m.opacity < 0.05))
}

/** Is there ground under (x, z) at feet height? null: this world can't tell (nothing crafted found yet). */
export function groundUnder(scene: THREE.Object3D, worldKey: string, x: number, z: number, feetY: number): boolean | null {
  const key = `${worldKey}#${settled}`
  if (guard.key !== key) {
    const roots: THREE.Object3D[] = []
    scene.traverse(object => { if (object.userData?.oasisCraftedScene) roots.push(object) })
    guard = { key, roots, cells: new Map() }
  }
  if (!guard.roots.length) return null
  const cell = `${Math.floor(x / CELL)},${Math.floor(z / CELL)},${Math.round(feetY)}`
  const known = guard.cells.get(cell)
  if (known !== undefined) return known
  origin.set((Math.floor(x / CELL) + 0.5) * CELL, feetY + STEP_UP, (Math.floor(z / CELL) + 0.5) * CELL)
  ray.set(origin, down)
  ray.near = 0
  // A craft can stand several metres above the island. Let gravity take the
  // player back to the floor while still rejecting the sea below the island.
  ray.far = STEP_UP + Math.max(0, feetY) + STEP_DOWN
  const hit = ray.intersectObjects(guard.roots, true).some(h => visibleMesh(h.object))
  guard.cells.set(cell, hit)
  return hit
}

// ░▒▓ HOW HIGH IS THE GROUND HERE ▓▒░
// The one question everything that stands asks (agreed with Perf, 27 Nov, his physics note): the highest crafted top
// surface under (x, z) within a step of the feet, or null where nothing crafted is (then the terrain). The plaza's
// top is 2 cm above the terrain at the agents' ring and 6-8 cm at its centre, the stone paths 5 cm; bodies stood at
// 0, sunk into them. Rays only against the kept list of crafted roots (rebuilt when the key changes), one per 0.5 m
// cell, cached. The key carries a geometry version (geometryVersion: a world switch, a crafted scene added, moved or
// edited). Ease the answer where it is used: cells step 1-2 cm at the plaza's layers. Perf's footprint grid can
// replace the inside of groundHeightAt later; no caller changes.

/** The window a floor is looked for in, around the feet: up to a step above, a little below. */
export const FLOOR_ABOVE = 0.35
export const FLOOR_BELOW = 0.6

/** The cache cell of (x, z) at feet height feetY (half-metre cells, feet in half-metre bands). */
export function floorCellKey(x: number, z: number, feetY: number): string {
  return `${Math.floor(x / CELL)},${Math.floor(z / CELL)},${Math.round(feetY * 2)}`
}

/** Of the heights a downward ray met, the floor: the highest within the window around the feet; null if none. */
export function pickFloor(hitHeights: number[], feetY: number): number | null {
  let best: number | null = null
  for (const y of hitHeights) {
    if (y > feetY + FLOOR_ABOVE || y < feetY - FLOOR_BELOW) continue
    if (best === null || y > best) best = y
  }
  return best
}

const versions = new WeakMap<object, number>()
let nextVersion = 1
/** A version for the world's geometry: changes whenever one of these objects is replaced (the store replaces its
 *  crafted scenes and transforms on every add, move or edit). */
export function geometryVersion(...parts: object[]): string {
  return parts.map(part => {
    let version = versions.get(part)
    if (version === undefined) { version = nextVersion++; versions.set(part, version) }
    return version
  }).join('.')
}

interface Floors { key: string; roots: THREE.Object3D[]; cells: Map<string, number | null> }
let floors: Floors = { key: '', roots: [], cells: new Map() }

/** The ground height under (x, z) for feet at feetY: a crafted floor within a step, or null (use the terrain). */
export function groundHeightAt(scene: THREE.Object3D, worldKey: string, x: number, z: number, feetY: number): number | null {
  const key = `${worldKey}#${settled}`
  if (floors.key !== key) {
    const roots: THREE.Object3D[] = []
    scene.traverse(object => { if (object.userData?.oasisCraftedScene) roots.push(object) })
    floors = { key, roots, cells: new Map() }
  }
  if (!floors.roots.length) return null
  const cell = floorCellKey(x, z, feetY)
  const known = floors.cells.get(cell)
  if (known !== undefined) return known
  origin.set((Math.floor(x / CELL) + 0.5) * CELL, feetY + FLOOR_ABOVE, (Math.floor(z / CELL) + 0.5) * CELL)
  ray.set(origin, down)
  ray.near = 0
  ray.far = FLOOR_ABOVE + FLOOR_BELOW
  const heights = ray.intersectObjects(floors.roots, true).filter(hit => visibleMesh(hit.object)).map(hit => hit.point.y)
  const floor = pickFloor(heights, feetY)
  floors.cells.set(cell, floor)
  return floor
}

/**
 * The open floor: the base at y = 0 (or the sculpted terrain), which holds walkers also in a world without a ground
 * preset. `walked`: this walker has walked on it since arriving. `raise`: how far their feet are above it now.
 * Without this a solid doorstep in such a world let people up and never down (27 Dec).
 */
export interface OpenFloor { walked: boolean; raise: number }

const ON_BASE = 0.05
const RAISED = 0.005

/** What `walked` holds for: this world, with its crafted scenes as they stand now. A mark made while a floor was still
 *  growing in is dropped with the answers asked then. */
export function openFloorKey(world: string): string {
  return `${world}#${settled}`
}

/**
 * The step from (fromX, fromZ) to (toX, toZ), kept on the ground: the whole step if it lands on ground (or the
 * player is not on ground now: nothing traps them), else only its x or its z part, else no step. Pure apart from
 * `under` and what it notes in `open`, so it is tested with a fake one.
 */
export function guardStep(
  fromX: number, fromZ: number, toX: number, toZ: number,
  under: (x: number, z: number) => boolean | null,
  open?: OpenFloor,
): { x: number; z: number; blocked: boolean } {
  const here = under(fromX, fromZ)
  // A floor level with the base is an island's top: the void round it is not the open floor.
  if (open && here === true && open.raise <= RAISED) open.walked = false
  if (here !== true) {
    // Nothing counted here nor a step on, feet on the base: they walk the open floor. (Both ends, so that one cell at an
    // island's edge, read from its middle, does not count.)
    if (open && here === false && Math.abs(open.raise) <= ON_BASE && under(toX, toZ) === false) open.walked = true
    return { x: toX, z: toZ, blocked: false }
  }
  if (under(toX, toZ) !== false) return { x: toX, z: toZ, blocked: false }
  // Off a doorstep, back onto the open floor they came over: a drop they could step up. An island's top lies level with
  // the base, so its edge still holds.
  if (open?.walked && open.raise > RAISED && open.raise <= STEP) return { x: toX, z: toZ, blocked: false }
  // Sliding along the edge: only a part of the step that moves (a straight step's other part is standing still).
  if (toX !== fromX && under(toX, fromZ) === true) return { x: toX, z: fromZ, blocked: true }
  if (toZ !== fromZ && under(fromX, toZ) === true) return { x: fromX, z: toZ, blocked: true }
  // Boxed in (no ground a cell away in any direction): a stale answer, or a world changed under him; never a trap.
  // At a real edge there is always ground behind, so the edge still holds.
  const around: Array<[number, number]> = [[fromX + CELL, fromZ], [fromX - CELL, fromZ], [fromX, fromZ + CELL], [fromX, fromZ - CELL]]
  if (!around.some(([x, z]) => under(x, z) === true)) return { x: toX, z: toZ, blocked: false }
  return { x: fromX, z: fromZ, blocked: true }
}
