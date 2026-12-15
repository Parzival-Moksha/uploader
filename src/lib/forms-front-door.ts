// The Forms front door: forms.04515.xyz's lobby world (Architect, 15 Dec 2026).
//
// A stranger's first sight: a clean marble walk under three gold arches, a glowing altar at the end with a light beam
// over it, and one idea: paste your Google Form link. No village, no spellbook, no agents; crafted primitives only (no
// models, no pictures), one point light, about 60 pieces, so a phone draws it at full rate.
//
// Pure data. The server makes the world on first visit (forms-lobby-server.ts); the page treats it as a form world
// (isGoogleFormWorldObjects), so the player chrome stays hidden.
import type { CraftedPrimitive, CraftedScene } from './conjure/types'
import { FORMS_FRONT_DOOR_ENDPOINT, type SpatialWebObject } from './spatial-web'
import { createGoogleFormsAltarObject } from './spatial-web-presets'
import { GOLD, STUCCO, archPrimitives, craft, hallLights, stone, trim, type HallLight } from './google-form-hall'

/** The fixed id: the doorman sends bare forms.04515.xyz to /w/<this>. */
export const FORMS_LOBBY_ID = 'forms-front-door'
export const FORMS_LOBBY_NAME = 'Forms Hall'
/** Not a visitor's session id (those are random), so nobody can claim to own the lobby. */
export const FORMS_LOBBY_OWNER = 'system-forms-front-door'
export const FORMS_LOBBY_ALTAR_ID = 'forms-front-door-altar'

/** Where he lands and where the altar stands (z grows toward the spawn; yaw PI looks along -z). */
export const FORMS_LOBBY_SPAWN: { position: [number, number, number]; yaw: number } = { position: [0, 0, 6], yaw: Math.PI }
export const FORMS_LOBBY_ALTAR_Z = -7
/** E, the action button and the hint reach the altar from this far: from the first arch on. */
export const FORMS_LOBBY_ALTAR_REACH = 8.5

const ACCENT = '#f7c860'

function beam(): CraftedPrimitive[] {
  // A tall soft column over the altar: the "go there" marker you see from the spawn, past the arches.
  return [
    { type: 'cylinder', position: [0, 12.5, 0], scale: [1.1, 18, 1.1], color: '#ffe3a0', emissive: '#ffd27a', emissiveIntensity: 0.9, opacity: 0.16, roughness: 1, metalness: 0 },
    { type: 'cylinder', position: [0, 12.5, 0], scale: [0.45, 18, 0.45], color: '#fff4d6', emissive: '#fff0c4', emissiveIntensity: 1.2, opacity: 0.3, roughness: 1, metalness: 0 },
    { type: 'particle_emitter', particleType: 'firefly', particleCount: 36, particleSize: 4, position: [0, 3, 0], scale: [4.5, 6, 4.5], color: ACCENT, intensity: 1 },
  ]
}

function plinth(): CraftedPrimitive[] {
  return [
    stone([0, 0.12, 0], [7.6, 0.24, 3.2], 'tan-stucco', STUCCO),
    stone([0, 0.36, 0], [6.6, 0.24, 2.4]),
    trim([0, 0.5, 1.22], [6.7, 0.05, 0.05]),
  ]
}

function backArch(): CraftedPrimitive[] {
  const hw = 5
  return [
    ...archPrimitives(hw, 6.4, 1, GOLD),
    { type: 'torus', position: [0, 3.6, -0.3], scale: [3.4, 3.4, 0.5], color: GOLD, emissive: GOLD, emissiveIntensity: 0.55, metalness: 0.8, roughness: 0.3, animation: { type: 'rotate', speed: 0.25, axis: 'z' } },
    { type: 'crystal', position: [-hw, 7.8, 0], scale: [0.5, 1, 0.5], color: '#f7d58a', color2: '#ffffff', intensity: 1.2 },
    { type: 'crystal', position: [hw, 7.8, 0], scale: [0.5, 1, 0.5], color: '#f7d58a', color2: '#ffffff', intensity: 1.2 },
  ]
}

function entranceArch(): CraftedPrimitive[] {
  const hw = 4.2
  return [
    ...archPrimitives(hw, 5.6, 0.9, GOLD),
    // The name, big and gold, then the promise in one line, both facing the spawn.
    { type: 'text', text: 'FORMS HALL', position: [0, 8.1, 0.2], scale: [1, 1, 1], color: GOLD, emissive: GOLD, emissiveIntensity: 0.4, metalness: 0.7, fontSize: 1.35, textDepth: 0.25, textBevel: true, textCurveSegments: 4, anchorX: 'center', anchorY: 'middle' },
    { type: 'text', text: 'Turn any Google Form into a 3D world', position: [0, 6.75, 0.2], scale: [1, 1, 1], color: '#fff3d6', emissive: '#fff3d6', emissiveIntensity: 0.25, fontSize: 0.5, textDepth: 0.08, textBevel: false, textCurveSegments: 3, anchorX: 'center', anchorY: 'middle' },
    { type: 'crystal', position: [-hw, 7, 0], scale: [0.45, 0.9, 0.45], color: '#f7d58a', color2: '#ffffff', intensity: 1.2 },
    { type: 'crystal', position: [hw, 7, 0], scale: [0.45, 0.9, 0.45], color: '#f7d58a', color2: '#ffffff', intensity: 1.2 },
  ]
}

function processionArch(index: number): CraftedPrimitive[] {
  return [
    ...archPrimitives(3.4, 5, 0.8, GOLD),
    // The inlay narrows the eye toward the altar: each arch glows a little warmer than the one before.
    { type: 'box', position: [0, 5.35, 0.5], scale: [1.4, 0.18, 0.05], color: ACCENT, emissive: ACCENT, emissiveIntensity: 0.3 + index * 0.25, roughness: 0.5, metalness: 0.2 },
  ]
}

/** Marble walk, cobble edging, a marble pad round the altar. Keys are cell corners in metres (k covers k..k+1). */
export function formsLobbyGroundTiles(): Record<string, string> {
  const tiles: Record<string, string> = {}
  for (let z = -14; z <= 8; z += 1) {
    for (let x = -2; x <= 1; x += 1) tiles[`${x},${z}`] = 'marble'
    tiles[`-3,${z}`] = 'cobble'
    tiles[`2,${z}`] = 'cobble'
  }
  for (let z = -12; z <= -3; z += 1) {
    for (let x = -5; x <= 4; x += 1) tiles[`${x},${z}`] = 'marble'
    tiles[`-6,${z}`] = 'cobble'
    tiles[`5,${z}`] = 'cobble'
  }
  for (let x = -5; x <= 4; x += 1) {
    if (x >= -2 && x <= 1) continue // the aisle runs on through
    tiles[`${x},-13`] = 'cobble'
    tiles[`${x},-2`] = 'cobble'
  }
  return tiles
}

export function formsLobbyLights(): HallLight[] {
  const lights = hallLights(0).map(light => ({ ...light, id: light.id.replace('form-hall', 'forms-lobby') }))
  // The single point light sits on the altar so the glow reads from the spawn.
  return lights.map(light => light.type === 'point'
    ? { ...light, color: '#ffd27a', intensity: 3.2, position: [0, 3.2, FORMS_LOBBY_ALTAR_Z + 1.5] as [number, number, number] }
    : light.type === 'directional'
      ? { ...light, target: [0, 0, FORMS_LOBBY_ALTAR_Z / 2] as [number, number, number] }
      : light)
}

export function formsLobbyAltar(): SpatialWebObject {
  return createGoogleFormsAltarObject({
    id: FORMS_LOBBY_ALTAR_ID,
    formId: FORMS_LOBBY_ID,
    label: 'Forms Altar',
    description: 'Paste a public Google Forms link and the altar builds it as a 3D hall you can walk and share.',
    position: [0, 1.3, FORMS_LOBBY_ALTAR_Z],
    accentColor: ACCENT,
    interactionRadius: FORMS_LOBBY_ALTAR_REACH,
    action: { type: 'create_world_from_google_form', endpoint: FORMS_FRONT_DOOR_ENDPOINT, successMessage: 'Hall ready.' },
  })
}

export interface FormsLobbyParts {
  spatialWebObjects: SpatialWebObject[]
  craftedScenes: CraftedScene[]
  groundTiles: Record<string, string>
  lights: HallLight[]
  skyBackgroundId: string
  groundPresetId: string
  spawn: { position: [number, number, number]; yaw: number }
}

export function buildFormsLobby(): FormsLobbyParts {
  const z = FORMS_LOBBY_ALTAR_Z
  return {
    spatialWebObjects: [formsLobbyAltar()],
    craftedScenes: [
      craft('forms-lobby-entrance', 'Forms Hall entrance', 3, entranceArch()),
      craft('forms-lobby-arch-1', 'Forms Hall arch 1', -1, processionArch(0)),
      craft('forms-lobby-arch-2', 'Forms Hall arch 2', -4, processionArch(1)),
      craft('forms-lobby-plinth', 'Forms Hall plinth', z, plinth()),
      craft('forms-lobby-beam', 'Forms Hall light beam', z, beam()),
      craft('forms-lobby-back', 'Forms Hall back arch', z - 5, backArch()),
    ],
    groundTiles: formsLobbyGroundTiles(),
    lights: formsLobbyLights(),
    skyBackgroundId: 'sunny_vondelpark',
    groundPresetId: 'grass',
    spawn: FORMS_LOBBY_SPAWN,
  }
}
