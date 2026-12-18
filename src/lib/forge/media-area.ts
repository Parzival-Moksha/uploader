// ░▒▓ PLACED PICTURES AND VIDEOS: A FRAME, OFF THE FLOOR, AND ONE SIZE BY AREA ▓▒░
// The owner, 16 Dec: portrait videos came out tiny and landscape ones big, because a placement was a height (the
// picture's scale) whatever its shape; some had no frame and sat in the floor. Now every placed picture or video
// gets a clean gilded frame by default, is lifted by the frame's own overhang, and is sized so its SURFACE AREA is the
// same whether it is portrait, square or landscape (its height follows from its aspect once that is known).

/** The area a placed picture or video fills, m² (a 16:9 one is about 3.1 m wide and 1.8 m high). */
export const MEDIA_AREA_M2 = 5.5
export const MEDIA_MIN_HEIGHT_M = 1.2
export const MEDIA_MAX_HEIGHT_M = 3.2
/** Until the shape is known (or when it cannot be read): the old own-picture size. */
export const MEDIA_FALLBACK_HEIGHT_M = 2
/** A clean frame for every placed picture and video (the building facade has none and keeps it that way). */
export const DEFAULT_MEDIA_FRAME = 'gilded'
/** The frame's rail hangs below the picture by about 4 % of its height; 13 % lifts that clear of the floor with room to spare (2 m: 0.26 m, as before). */
export const MEDIA_LIFT_PER_HEIGHT = 0.13

/** The picture's height (its scale) so that width x height is MEDIA_AREA_M2, kept in a sensible range. */
export function mediaHeightForAspect(aspect: number | null | undefined): number {
  if (typeof aspect !== 'number' || !Number.isFinite(aspect) || aspect <= 0) return MEDIA_FALLBACK_HEIGHT_M
  return Math.min(MEDIA_MAX_HEIGHT_M, Math.max(MEDIA_MIN_HEIGHT_M, Math.sqrt(MEDIA_AREA_M2 / aspect)))
}

/** Scale and lift for a placement (the shape of PlacementPending['imagePlacement']). */
export function mediaPlacementFor(aspect: number | null | undefined): { scale: number; lift: number } {
  const scale = Math.round(mediaHeightForAspect(aspect) * 100) / 100
  return { scale, lift: Math.round(scale * MEDIA_LIFT_PER_HEIGHT * 100) / 100 }
}

/** The shape (width / height) of a picture or video file, or null when it cannot be read in time. */
export function probeMediaAspect(url: string, kind: 'image' | 'video', timeoutMs = 3000): Promise<number | null> {
  if (typeof document === 'undefined' || !url) return Promise.resolve(null)
  return new Promise(resolve => {
    let done = false
    const finish = (aspect: number | null) => {
      if (done) return
      done = true
      window.clearTimeout(timer)
      resolve(aspect)
    }
    const timer = window.setTimeout(() => finish(null), timeoutMs)
    if (kind === 'image') {
      const img = new Image()
      img.onload = () => finish(img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : null)
      img.onerror = () => finish(null)
      img.src = url
    } else {
      const video = document.createElement('video')
      video.preload = 'metadata'
      video.muted = true
      video.onloadedmetadata = () => finish(video.videoHeight > 0 ? video.videoWidth / video.videoHeight : null)
      video.onerror = () => finish(null)
      video.src = url
    }
  })
}

import type { PlacementPending } from './placement-types'

const isMedia = (p: PlacementPending): p is PlacementPending & { type: 'image' | 'video' } =>
  (p.type === 'image' && Boolean(p.imageUrl) || p.type === 'video' && Boolean(p.videoUrl)) && p.imageFrameStyle !== 'building'

/**
 * A picture or video about to be placed, with the defaults: the clean frame when none was chosen, at the standard
 * thickness (the lift is worked out for that frame: a thick Baroque one hangs 0.43 of the height below the picture and
 * would sink into the floor), and a size and lift for it (the fallback until its shape is read; `sizing` holds the
 * click until then). The building facade (frame 'building') is left as it is.
 */
export function withMediaDefaults(pending: PlacementPending): PlacementPending {
  if (!isMedia(pending)) return pending
  const { imageFrameThickness: _thick, ...rest } = pending
  return {
    ...rest,
    imageFrameStyle: pending.imageFrameStyle ?? DEFAULT_MEDIA_FRAME,
    imagePlacement: mediaPlacementFor(null),
    sizing: true,
  }
}

/** A media pending that is still reading its shape. */
export const isSizing = (pending: PlacementPending | null | undefined): boolean => Boolean(pending?.sizing)

/** Reads the shape and hands over the pending with the size by area, or with its first size if the shape cannot be read in time; either way it stops sizing (the caller applies it if that pending is still the one waiting). */
export function refineMediaPlacement(
  pending: PlacementPending,
  apply: (refined: PlacementPending) => void,
  probe: typeof probeMediaAspect = probeMediaAspect,
): void {
  if (!isMedia(pending)) return
  const url = pending.type === 'image' ? pending.imageUrl : pending.videoUrl
  void probe(url as string, pending.type).then(aspect => {
    const { sizing: _sizing, ...ready } = pending
    apply(aspect === null ? ready : { ...ready, imagePlacement: mediaPlacementFor(aspect) })
  })
}

/**
 * Places a picture or video straight away (the VR shelf, a file dropped on the page): the same frame, lift and size by area
 * as the placement ghost gives, once the shape is read (or has timed out). `place` gets the ready pending.
 */
export async function placeMediaWhenSized(
  pending: PlacementPending,
  place: (ready: PlacementPending) => void,
  probe: typeof probeMediaAspect = probeMediaAspect,
): Promise<void> {
  const base = withMediaDefaults(pending)
  if (!isMedia(base)) { place(base); return }
  await new Promise<void>(done => refineMediaPlacement(base, ready => { place(ready); done() }, probe))
}
