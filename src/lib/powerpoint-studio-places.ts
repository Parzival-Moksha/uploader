// Builds a real Architect 5-world `slidePlaces` deck from slide placements + validated Halliday Studio choices.
// Imports Architect's PASSed `powerpoint-presets.ts` and `slide-place.ts` directly so every created deck
// enters full place mode (5 live worlds, 5 alignments, 5 transitions, 0..4 s speed) on first open and
// survives every ordinary oasisStore load/save cycle with zero dropped fields.

import type { CatalogPlacement, WorldLight } from './conjure/types'
import { applyAlignment, captureAuthored, presetLook, skyFor, type AuthoredDeck } from './powerpoint-presets'
import { doorwayThrough, type SlideBoardPose, type SlidePlace, type SlidePose } from './slide-place'
import type { NormalizedSlideStudio } from './powerpoint-studio-contract'

const DEFAULT_BOARD: SlideBoardPose = { position: [0, 1.15, -4.2], rotation: [0, 0, 0], scale: 2.4 }
const DEFAULT_STAND: SlidePose = { position: [0, 0, 2.4], yaw: Math.PI }

function placeLights(slideId: string, ambientColor: string, rimColor: string): WorldLight[] {
  return [
    { id: `${slideId}-ambient`, type: 'ambient', color: ambientColor, intensity: 0.72, position: [0, 0, 0], visible: true },
    { id: `${slideId}-rim`, type: 'directional', color: rimColor, intensity: 1.25, position: [6, 12, 6], visible: true },
  ]
}

export function buildStudioSlidePlaces(
  catalogPlacements: readonly CatalogPlacement[],
  studio: NormalizedSlideStudio,
): {
  placements: CatalogPlacement[]
  places: SlidePlace[]
  skyBackgroundId: string
  groundPresetId: string
  slideAuthored?: AuthoredDeck
} {
  const slideIds = catalogPlacements.map(p => p.id)
  const look = presetLook(studio.preset, slideIds)
  const resolvedSky = skyFor(studio.preset, studio.sky, slideIds)
  const baseDoorway = doorwayThrough(DEFAULT_STAND, DEFAULT_BOARD)

  const basePlaces: SlidePlace[] = catalogPlacements.map(item => ({
    slideId: item.id,
    groundPresetId: look.groundId,
    skyBackgroundId: resolvedSky,
    lights: placeLights(item.id, look.ambient, look.rim),
    craftedScenes: [],
    catalogPlacements: [],
    board: {
      position: [...DEFAULT_BOARD.position],
      rotation: [...DEFAULT_BOARD.rotation],
      scale: DEFAULT_BOARD.scale,
    },
    stand: {
      position: [...DEFAULT_STAND.position],
      yaw: DEFAULT_STAND.yaw,
    },
    doorway: {
      position: [...baseDoorway.position],
      yaw: baseDoorway.yaw,
      width: baseDoorway.width,
      height: baseDoorway.height,
    },
    step: 'fly',
  }))

  const slideAuthored = studio.alignment !== 'places'
    ? captureAuthored(basePlaces, catalogPlacements, {})
    : undefined
  const aligned = applyAlignment(catalogPlacements, basePlaces, studio.alignment)
  return {
    placements: aligned.placements,
    places: aligned.places,
    skyBackgroundId: resolvedSky,
    groundPresetId: look.groundId,
    ...(slideAuthored ? { slideAuthored } : {}),
  }
}
