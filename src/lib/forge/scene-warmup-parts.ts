// The two questions the scene warmer and the arrival gate both ask about an object.

import type { BufferGeometry, Material, Object3D } from 'three'

export type Drawable = Object3D & { geometry: BufferGeometry; material: Material | Material[] }

export function isDrawable(object: Object3D): object is Drawable {
  const o = object as Partial<Drawable> & { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean }
  return !!(o.isMesh || o.isPoints || o.isLine || o.isSprite) && !!o.geometry && !!o.material
}

export function materialsOf(object: Drawable): Material[] {
  return Array.isArray(object.material) ? object.material : [object.material]
}

/**
 * `userData` for the group of things that live only a moment (a bolt in flight: a quarter of a second). While the world
 * opens they are drawn at once, never held for their shaders: held, a whole fireball had flown before it was seen (27 Dec).
 */
export const DRAWN_AT_ONCE = { drawnAtOnce: true }
export function isDrawnAtOnce(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (o.userData.drawnAtOnce) return true
  return false
}
