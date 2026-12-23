import type { Object3D } from 'three'
import type { Vec3 } from './village-layout'

// Only mounted, usable rings register. The placement ghost and the flash on arrival never do.
// As with village-actions' stations, keep registrations visible to the proximity timer across hot reloads.
const host = globalThis as typeof globalThis & { __oasisSummonCircles?: Map<Object3D, number> }
const circles = host.__oasisSummonCircles ??= new Map<Object3D, number>()

export function registerSummonCircle(root: Object3D, radius: number): () => void {
  circles.set(root, radius)
  return () => { circles.delete(root) }
}

function visible(root: Object3D): boolean {
  for (let node: Object3D | null = root; node; node = node.parent) {
    if (!node.visible) return false
  }
  return true
}

/** Use the actual floor beneath the player, including the gizmo's live scale and rotation.
 * The proximity tick only visits circles, regardless of how many other objects the world holds. */
export function inSummonCircle(actor: Vec3 | null, height: number): boolean {
  if (!actor) return false
  for (const [root, radius] of circles) {
    if (!visible(root)) continue
    root.updateWorldMatrix(true, false)
    const m = root.matrixWorld.elements
    // Solve the horizontal projection of the ring's local X and Z axes. A vertical or collapsed
    // disc has no footprint. Height tolerance is in world metres, even on a scaled platform.
    const det = m[0] * m[10] - m[8] * m[2]
    if (Math.abs(det) < 1e-10) continue
    const dx = actor[0] - m[12], dz = actor[2] - m[14]
    const x = (dx * m[10] - dz * m[8]) / det
    const z = (dz * m[0] - dx * m[2]) / det
    const floor = m[13] + x * m[1] + z * m[9]
    if (x * x + z * z <= radius * radius && Math.abs(actor[1] - floor) <= height) return true
  }
  return false
}
