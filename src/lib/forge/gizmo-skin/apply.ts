// ░▒▓ GIZMO SKIN — our look on three-stdlib's TransformControls, its grabbing untouched (Battlemage, 24 Dec) ▓▒░
// The library keeps what you see (`gizmo.gizmo`) apart from what you grab (`gizmo.picker`, never drawn). We add our
// shapes to the first under the library's own handle names, so it moves, mirrors, hides and lights them up itself, and
// never touch the second. gizmo-skin.test.ts holds a skinned gizmo to the bare one, ray by ray and drag by drag.

import * as THREE from 'three'
import type { MenuStyleId } from '../../ui-kit/menu-look'
import { gizmoMaterial, groundRingMaterial } from './materials'
import { scheduleIdleWork } from '../../schedule-idle-work'
import { precompileObject } from '../scene-warmup'
import { gizmoPartBuilders, groundRing, type GizmoMode, type GizmoPart } from './shapes'

/** The parts of three-stdlib's TransformControls used here (its own types keep them private). */
export interface SkinnableGizmo { gizmo: { gizmo: Record<GizmoMode, THREE.Object3D> } }

type SkinPart = GizmoPart & { material: THREE.Material }
const skins = new Map<MenuStyleId, { parts: SkinPart[]; builders: Array<() => GizmoPart> }>()
const rings = new Map<MenuStyleId, { geometry: THREE.BufferGeometry; material: THREE.Material }>()

/** Builds the next missing handle; false when all are there. */
function buildNext(style: MenuStyleId): boolean {
  let skin = skins.get(style)
  if (!skin) skins.set(style, skin = { parts: [], builders: gizmoPartBuilders(style) })
  const build = skin.builders[skin.parts.length]
  if (!build) return false
  skin.parts.push({ ...build(), material: gizmoMaterial(style) })
  return true
}

/** Every handle, building whatever is still missing. Kept for every later selection: never disposed. */
function skinParts(style: MenuStyleId): SkinPart[] {
  while (buildNext(style)) { /* one more */ }
  return skins.get(style)!.parts
}

/**
 * Builds a style's handles and ring in the quiet moments after a world is in, one piece at a time, then readies the
 * shader: all at once, at the first click on a thing, they would hold the picture up for a tenth of a second.
 */
export function prepareGizmoSkin(style: MenuStyleId, wait = 3000): () => void {
  let cancel = () => {}
  const step = () => {
    if (buildNext(style)) { cancel = scheduleIdleWork(step); return }
    if (!rings.has(style)) { selectionRing(style); cancel = scheduleIdleWork(step); return }
    const all = new THREE.Group()
    for (const { geometry, material } of [...skins.get(style)!.parts, selectionRing(style)]) all.add(new THREE.Mesh(geometry, material))
    void precompileObject(all)
  }
  const timer = setTimeout(() => { cancel = scheduleIdleWork(step) }, wait)
  return () => { clearTimeout(timer); cancel() }
}

/** The ring under a selected thing in the menu style; shared and kept, so never dispose it. */
export function selectionRing(style: MenuStyleId): { geometry: THREE.BufferGeometry; material: THREE.Material } {
  let ring = rings.get(style)
  if (!ring) rings.set(style, ring = { geometry: groundRing(style), material: groundRingMaterial(style) })
  return ring
}

/** Dresses the gizmo in the menu style. Returns the way back; call it before disposing the gizmo. */
export function applyGizmoSkin(controls: SkinnableGizmo, style: MenuStyleId): () => void {
  const groups = controls.gizmo.gizmo
  const plain = new Set<THREE.Material>()
  for (const mode of ['translate', 'rotate', 'scale'] as const) {
    for (const handle of groups[mode].children) plain.add((handle as THREE.Mesh).material as THREE.Material)
  }
  // Not drawn, but still there for every ray: `object.visible` is no use, the library rewrites it each frame.
  for (const material of plain) material.visible = false
  const meshes = skinParts(style).map(part => {
    const mesh = new THREE.Mesh(part.geometry, part.material)
    mesh.name = part.name
    ;(mesh as THREE.Mesh & { tag?: string }).tag = part.tag
    mesh.renderOrder = Infinity
    mesh.raycast = () => {}
    groups[part.mode].add(mesh)
    return mesh
  })
  return () => {
    for (const mesh of meshes) mesh.removeFromParent()
    for (const material of plain) material.visible = true
  }
}
