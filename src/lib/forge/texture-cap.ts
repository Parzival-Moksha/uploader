'use client'
// Smaller body textures on a phone (Perf, 29 Nov, for a 16-body room on a mid phone: the gallery's bodies carry one to
// seven textures of up to 2048 px, a median 21 MB of GPU memory each, and every other person's body is parsed on its own,
// so a median room held ~340 MB of body textures; a body ~200 px tall on a phone screen gains nothing above 512).
// Each picture is redrawn once per cap at the capped size before (or right after) its first upload; textures sharing it
// share the copy.

import * as THREE from 'three'

/** The capped size of a w x h picture: the longer side at most `max`, the aspect kept, never upscaled. */
export function cappedSize(width: number, height: number, max: number): [number, number] {
  const longest = Math.max(width, height)
  if (!(longest > max) || !(max > 0)) return [width, height]
  const scale = max / longest
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))]
}

type Drawable = HTMLImageElement | HTMLCanvasElement | ImageBitmap | OffscreenCanvas

/** Each original picture's smaller copy, by picture and cap (Merge Goat, 29 Nov: GLTFLoader can share one decoded picture
 *  between several Texture objects, and a cached body shares its textures; every texture on that picture must get the
 *  same copy, and the original must not be closed while another texture may still upload it). */
const copies = new WeakMap<object, Map<number, HTMLCanvasElement>>()

function pictureSize(image: unknown): [number, number] | null {
  const i = image as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number } | null
  if (!i) return null
  const w = i.naturalWidth || i.width || 0
  const h = i.naturalHeight || i.height || 0
  return w > 0 && h > 0 ? [w, h] : null
}

/** Redraws every texture on these materials whose picture is larger than `max` (each texture once). Returns how many. */
export function capMaterialTextures(materials: THREE.Material[], max: number, done = new Set<THREE.Texture>()): number {
  if (typeof document === 'undefined') return 0
  let count = 0
  for (const material of materials) {
    for (const value of Object.values(material as unknown as Record<string, unknown>)) {
      const texture = value as THREE.Texture | null
      if (!texture || !(texture as { isTexture?: boolean }).isTexture || done.has(texture)) continue
      done.add(texture)
      const size = pictureSize(texture.image)
      if (!size) continue
      const [w, h] = cappedSize(size[0], size[1], max)
      if (w === size[0] && h === size[1]) continue
      try {
        const original = texture.image as object
        let byCap = copies.get(original)
        if (!byCap) { byCap = new Map(); copies.set(original, byCap) }
        let canvas = byCap.get(max)
        if (!canvas) {
          canvas = document.createElement('canvas')
          canvas.width = w; canvas.height = h
          const ctx = canvas.getContext('2d')
          if (!ctx) continue
          ctx.drawImage(original as Drawable, 0, 0, w, h)
          byCap.set(max, canvas)
        }
        // The original is not closed: another texture may share it; it is freed when nothing holds it.
        texture.image = canvas
        texture.needsUpdate = true
        count += 1
      } catch {
        // A picture the canvas cannot read stays as it was.
      }
    }
  }
  return count
}

/** Phone texture caps: your own body is seen close, other people's mostly from a few metres. */
export const PHONE_OWN_BODY_TEXTURE_MAX = 1024
export const PHONE_OTHER_BODY_TEXTURE_MAX = 512
