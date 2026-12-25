import { RepeatWrapping, SRGBColorSpace, Texture } from 'three'
import { afterWorldWalkable } from '../world-walkable'

/** Keep crafted material pictures off the first-load connection; the existing coloured geometry is already walkable. */
export function loadCraftAfterWalkable<T>(load: () => Promise<T>, apply: (value: T) => void): () => void {
  let active = true
  afterWorldWalkable(() => {
    if (!active) return
    void load().then(value => { if (active) apply(value) })
  })
  return () => { active = false }
}

type CraftImage = {
  source: Promise<Texture | null>
  repeats: Map<number, Texture>
}

/** Keep one loaded image per URL and one texture transform per repeat. */
export function createCraftTextureCache(loadSource: (url: string) => Promise<Texture | null>) {
  const images = new Map<string, CraftImage>()

  return {
    get(url: string, repeat: number): Texture | undefined {
      return images.get(url)?.repeats.get(repeat)
    },

    async load(url: string, repeat: number): Promise<Texture | null> {
      let image = images.get(url)
      if (!image) {
        const source = loadSource(url).catch(() => {
          images.delete(url)
          return null
        })
        image = { source, repeats: new Map() }
        images.set(url, image)
      }
      const source = await image.source
      if (!source) return null

      const cached = image.repeats.get(repeat)
      if (cached) return cached

      const variant = new Texture()
      variant.colorSpace = SRGBColorSpace
      variant.wrapS = variant.wrapT = RepeatWrapping
      variant.repeat.set(repeat, repeat)
      // Mark the new texture ready before sharing the image. Texture.clone() and
      // needsUpdate on a shared Source bump its version and re-upload its pixels.
      variant.needsUpdate = true
      variant.source = source.source
      image.repeats.set(repeat, variant)
      return variant
    },
  }
}
