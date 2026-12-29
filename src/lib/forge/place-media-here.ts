// ░▒▓ PLACING A PICTURE OR VIDEO FROM OUTSIDE THE GHOST: IN THE WORLD IT WAS PICKED IN ▓▒░
// The VR shelf and a file dropped on the page place once the file's shape is read (a moment, 3 s at most; a drop also waits
// for its upload). If he has gone to another world by then, the place is dropped (Merge Kid, 16 Dec: it landed in world B at
// world A's coordinates), and a placement he has pending is never cleared by it.

import { useOasisStore } from '../../store/oasisStore'
import { mediaWorldNow } from '../vr/vr-media-controls'
import { placeMediaWhenSized, probeMediaAspect } from './media-area'
import { buildAudioPlacementPending, buildImagePlacementPending, buildVideoPlacementPending } from './placement-builders'
import type { PlacementPending } from './placement-types'

/** One visit to one world, watched from the moment it starts: it ends the moment he is anywhere else (a trip to B and back is a new visit). */
export interface WorldVisit {
  world: string | null
  /** Still the same visit, in a loaded world. */
  here: () => boolean
  /** Runs once when the visit ends (he is anywhere else), at once if it already has. Not after stop(). */
  onLeave: (fn: () => void) => void
  stop: () => void
}

export function watchWorldVisit(): WorldVisit {
  const world = mediaWorldNow(useOasisStore.getState())
  let moved = false
  let stopped = false
  const leavers: Array<() => void> = []
  const leave = () => { if (moved) return; moved = true; if (!stopped) leavers.splice(0).forEach(fn => fn()) }
  const off = world ? useOasisStore.subscribe(state => { if (mediaWorldNow(state) !== world) leave() }) : () => {}
  return {
    world,
    here: () => Boolean(world) && !moved && mediaWorldNow(useOasisStore.getState()) === world,
    onLeave: fn => { if (stopped) return; if (moved) fn(); else leavers.push(fn) },
    stop: () => { stopped = true; leavers.length = 0; off() },
  }
}

/**
 * Waits for the shape, then hands the ready pending to `place` only if the visit it was picked in is still going.
 * `visit` is that visit (a drop passes the one it began at the drop event; default: a new one now). Resolves true when placed.
 */
export async function placeMediaHere(
  pending: PlacementPending,
  place: (ready: PlacementPending) => void,
  options: { visit?: WorldVisit; probe?: typeof probeMediaAspect } = {},
): Promise<boolean> {
  const visit = options.visit ?? watchWorldVisit()
  let placed = false
  try {
    if (!visit.here()) return false
    await placeMediaWhenSized(pending, ready => {
      if (!visit.here()) return
      place(ready)
      placed = true
    }, options.probe)
  } finally {
    if (!options.visit) visit.stop()
  }
  return placed
}

export interface UploadedMedia { url: string; name?: string; mediaType?: string }

/** Where one dropped file stands, and which way it is turned. */
export interface DropSpot { position: [number, number, number]; rotation: [number, number, number] }

/**
 * Files dropped on the page: uploaded one by one and placed at `spot` (without one: in a row, 3 m apart, from the middle of
 * the world). A sound becomes a loudspeaker. The whole batch belongs to the visit at the
 * drop event: once he has been anywhere else (during an upload, between two, or while a shape is read) nothing more is
 * uploaded or placed. `upload` resolves null for a file that failed (it says so itself); every other file that was not placed
 * goes to `skipped`, with why: the world was not open yet, or he left it. Resolves how many were placed.
 */
export async function placeDroppedMedia(
  files: ReadonlyArray<{ name: string }>,
  upload: (file: { name: string }) => Promise<UploadedMedia | null>,
  options: { probe?: typeof probeMediaAspect; spot?: (index: number) => DropSpot; skipped?: (files: { name: string }[], why: 'not-open' | 'left') => void } = {},
): Promise<number> {
  const visit = watchWorldVisit()
  const opened = visit.here()
  const open = new Set(files) // neither placed nor told as failed
  let placedCount = 0
  try {
    const existingMedia = useOasisStore.getState().placedCatalogAssets.filter(a => a.imageUrl || a.videoUrl).length
    for (let i = 0; i < files.length; i++) {
      if (!visit.here()) break
      let uploaded: UploadedMedia | null = null
      try { uploaded = await upload(files[i]) } catch (err) { console.error('[Drop] Error uploading:', err) }
      if (!uploaded) { open.delete(files[i]); continue }
      const { url } = uploaded
      const name = uploaded.name || files[i].name
      const store = () => useOasisStore.getState()
      // Placed facing the player: the object that is new after placing is the one to turn.
      // Its spot is asked for here, at the moment it is put down, so one that something took meanwhile is passed over.
      const placeTurned = (place: (at: [number, number, number]) => void) => {
        const spot = options.spot?.(i)
        const before = new Set(store().placedCatalogAssets.map(a => a.id))
        place(spot?.position ?? [(existingMedia + i) * 3, 0, 0])
        const fresh = spot && store().placedCatalogAssets.find(a => !before.has(a.id))
        if (spot && fresh) store().setObjectTransform(fresh.id, { position: fresh.position, rotation: spot.rotation })
      }
      if (uploaded.mediaType === 'audio') {
        if (!visit.here()) break
        const sound = buildAudioPlacementPending({ name: name.replace(/\.[a-z0-9]+$/i, ''), audioUrl: url })
        placeTurned(at => store().placeCatalogAssetAt(sound.catalogId!, sound.name, sound.path!, sound.defaultScale ?? 1, at, url, true))
        placedCount++
        open.delete(files[i])
        continue
      }
      const ok = uploaded.mediaType === 'video'
        ? await placeMediaHere(buildVideoPlacementPending({ name, videoUrl: url }), ready => placeTurned(at => store().placeVideoAt(ready.name, url, at, ready.imageFrameStyle, ready.imageFrameThickness, ready.mediaOpacity, ready.imagePlacement, true)), { visit, probe: options.probe })
        : await placeMediaHere(buildImagePlacementPending({ name, imageUrl: url }), ready => placeTurned(at => store().placeImageAt(ready.name, url, at, ready.imageFrameStyle, ready.imageFrameThickness, ready.mediaOpacity, ready.imagePlacement, true)), { visit, probe: options.probe })
      if (ok) { placedCount++; open.delete(files[i]) }
    }
  } finally {
    visit.stop()
  }
  if (open.size) options.skipped?.(files.filter(file => open.has(file)), opened ? 'left' : 'not-open')
  return placedCount
}
