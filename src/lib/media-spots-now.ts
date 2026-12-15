// ░▒▓ THE VIDEOS AND MUSIC IN THIS WORLD NOW, AND HOW EACH PLAYS — read from the store for the media keys. One reader for
// the desktop keys (BrowserWindowFocus: E back 5 s, F play / pause, G forward 15 s) and the floating buttons in VR
// (components/vr/VRMediaControls.tsx), so a loudspeaker and a video answer the same way in both. Rules: lib/video-keys.ts.

import { useOasisStore } from '@/store/oasisStore'
import { mediaSpots, type MediaObject, type PlayState, type Vec3, type VideoSpot } from './video-keys'
import { STUDIO_PREVIEW_PREFIX } from './studio/studio-ids'

/** Every placed video, loudspeaker or object with a track (catalog placements, ready conjured assets in this world). */
export function mediaSpotsNow(): VideoSpot[] {
  const s = useOasisStore.getState()
  const inWorld = new Set(s.worldConjuredAssetIds)
  const objects: MediaObject[] = []
  for (const placed of s.placedCatalogAssets) {
    objects.push({
      id: placed.id,
      position: (s.transforms[placed.id]?.position ?? placed.position) as Vec3,
      scale: placed.scale,
      videoUrl: placed.videoUrl,
      placedAudioUrl: placed.audioUrl,
      behaviorAudioUrl: s.behaviors[placed.id]?.audioUrl,
      player: true,
    })
  }
  for (const asset of s.conjuredAssets) {
    if (!inWorld.has(asset.id) || asset.status !== 'ready' || !asset.glbPath) continue
    objects.push({
      id: asset.id,
      position: (s.transforms[asset.id]?.position ?? asset.position) as Vec3,
      scale: asset.scale,
      behaviorAudioUrl: s.behaviors[asset.id]?.audioUrl,
      player: true,
    })
  }
  return mediaSpots(objects, STUDIO_PREVIEW_PREFIX)
}

/** Its play state as the screen shows it (this viewer's own when he took local control, as VideoPlaneRenderer reads). */
export function videoPlayState(id: string): PlayState | undefined {
  const s = useOasisStore.getState()
  const shared = s.behaviors[id]?.audioState as PlayState | undefined
  return (s.audioPlaybackScopes[id] || 'shared') === 'local' ? (s.localAudioBehaviors[id]?.audioState as PlayState | undefined) ?? shared : shared
}
