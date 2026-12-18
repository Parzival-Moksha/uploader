// Google Form -> the Hall of Questions (Forms v2, Architect, 13 Dec 2026).
//
// One straight, lit corridor along -z. Every question is a gate you walk through: its text hangs under a glowing
// lintel, the current answer shows beneath it, and a short list of choices stands in front as floating orbs you
// click (or tap the Select button at). Longer lists, tick-boxes, sliders and text keep the existing panels, centred
// in the gate. The finish is a lit arch with the Send pedestal and the receipt.
//
// Pure data: spatial objects, crafted primitives (no models, no images), ground tiles, lights. The submit path is the
// unchanged spatial-web one: the select object keeps its value, an orb is a button with a set_value action.
import type { CraftedScene, CraftedPrimitive } from './conjure/types'
import type { GoogleFormFieldSpec, GoogleFormSpatialSpec, GoogleFormSpatialWorldOptions } from './google-form-spatial'
import { type SpatialWebObject } from './spatial-web'
import { FORM_PANEL_WIDTH, formPanelLayout } from './form-field-panel'

/** Panels stand on the floor: their origin is the bottom edge, and they grow upward from here. */
export const HALL_PANEL_BASE_Y = 0.3

export const HALL_SEGMENT = 9
export const HALL_FIRST_GATE_Z = -7
export const HALL_GATE_HALF_WIDTH = 3.4
export const HALL_MAX_ORBS = 5
export const HALL_ORB_SPACING = 1.7
/** Orb centres stay this far inside the gate posts so the outer pedestals never clip them. */
const HALL_ORB_EDGE_MARGIN = 0.8

/** Spacing for n orbs: the roomy default, tightened so the outer pair still sits inside the gate. */
export function hallOrbSpacing(count: number): number {
  if (count <= 1) return HALL_ORB_SPACING
  return Math.min(HALL_ORB_SPACING, (2 * (HALL_GATE_HALF_WIDTH - HALL_ORB_EDGE_MARGIN)) / (count - 1))
}
export const HALL_ACCENTS = ['#2bb7a9', '#d9774a', '#e0b14a', '#5b7fe0', '#8fb36a'] as const

export interface HallWorldParts {
  spatialWebObjects: SpatialWebObject[]
  craftedScenes: CraftedScene[]
  groundTiles: Record<string, string>
  lights: HallLight[]
  skyBackgroundId: string
  groundPresetId: string
  /** Where he lands: at the hall's mouth, facing down it (yaw PI looks along -z). */
  spawn: { position: [number, number, number]; yaw: number }
}

export interface HallLight {
  id: string
  type: 'environment' | 'ambient' | 'directional' | 'point'
  color: string
  intensity: number
  position: [number, number, number]
  target?: [number, number, number]
  castShadow?: boolean
  visible: boolean
}

export function hallGateZ(index: number): number {
  return HALL_FIRST_GATE_Z - index * HALL_SEGMENT
}

export function hallFinishZ(fieldCount: number): number {
  return hallGateZ(Math.max(1, fieldCount)) + 1
}

/** A select (radio) or a multiselect (checkboxes) is answered by orbs when it has a handful of short choices; anything else keeps its panel. */
export function usesAnswerOrbs(field: GoogleFormFieldSpec): boolean {
  if (field.type !== 'select' && field.type !== 'multiselect') return false
  const options = field.options ?? []
  return options.length >= 2 && options.length <= HALL_MAX_ORBS && options.every(option => option.length <= 34)
}

function accentFor(index: number, theme: HallTheme = DESERT_THEME): string {
  return theme.accents[index % theme.accents.length]
}

function initialValue(field: GoogleFormFieldSpec) {
  if (field.type === 'slider') return field.min ?? 0
  if (field.type === 'multiselect') return []
  return ''
}

/** Desert palette: yellow flagstone masonry and stucco for the stone, brushed gold for the trim. */
export const SANDSTONE = '#fff3d6'
export const STUCCO = '#f1e2c0'
export const GOLD = '#d9a441'

/**
 * A hall's look (Forms templates, Architect, 16 Dec 2026): the same corridor of gates in another dress. The default
 * is the desert hall above, byte for byte; a template picks another stone, trim, sky, ground and light.
 */
export interface HallTheme {
  stone: string
  stucco: string
  trim: string
  stoneTexture: string
  stuccoTexture: string
  accents: readonly string[]
  crystal: string
  skyBackgroundId: string
  groundPresetId: string
  /** Ground tile ids (see ground-textures) for the aisle and its edging. */
  aisleTile: string
  edgeTile: string
  ambient: { color: string; intensity: number }
  sun: { color: string; intensity: number }
  finishLight: { color: string; intensity: number }
}

export const DESERT_THEME: HallTheme = {
  stone: SANDSTONE,
  stucco: STUCCO,
  trim: GOLD,
  stoneTexture: 'flagstones',
  stuccoTexture: 'tan-stucco',
  accents: HALL_ACCENTS,
  crystal: '#f7d58a',
  skyBackgroundId: 'oasis_dusk',
  groundPresetId: 'sand',
  aisleTile: 'marble',
  edgeTile: 'cobble',
  ambient: { color: '#c4b5fd', intensity: 0.55 },
  sun: { color: '#ffd9a8', intensity: 1.1 },
  finishLight: { color: '#fbbf24', intensity: 2.6 },
}

/** The arches stand this high under their lintel: well over a walking avatar, so nothing grazes the head. */
export const HALL_GATE_CLEARANCE = 5
export const HALL_ENTRANCE_CLEARANCE = 5.6
export const HALL_FINISH_CLEARANCE = 5.8
/** Rising fluffs are drawn this many times bigger than a stock firefly (Forms v3). */
export const HALL_PARTICLE_SIZE = 5
/** The welcome sign's centre height: under the entrance lintel, about a metre and a half over eye level. */
export const HALL_SIGN_Y = 3.95

export function stone(position: [number, number, number], scale: [number, number, number], texturePresetId = 'flagstones', color = SANDSTONE): CraftedPrimitive {
  return { type: 'box', position, scale, color, texturePresetId, metalness: 0.05, roughness: 0.85 }
}

export function trim(position: [number, number, number], scale: [number, number, number], color = GOLD): CraftedPrimitive {
  // Brushed gold: metal, a faint self-light so it reads at dusk, no neon.
  return { type: 'box', position, scale, color, emissive: color, emissiveIntensity: 0.22, metalness: 0.75, roughness: 0.35 }
}

/** One arch: sandstone pillars on stucco plinths, gold capitals, a deep lintel with a gold band. Returns the pieces. */
export function archPrimitives(halfWidth: number, clearance: number, pillar: number, color: string, theme: HallTheme = DESERT_THEME): CraftedPrimitive[] {
  const lintelY = clearance + 0.35
  const block = (position: [number, number, number], scale: [number, number, number]) => stone(position, scale, theme.stoneTexture, theme.stone)
  return [
    block([-halfWidth, clearance / 2, 0], [pillar, clearance, pillar]),
    block([halfWidth, clearance / 2, 0], [pillar, clearance, pillar]),
    stone([-halfWidth, 0.2, 0], [pillar + 0.35, 0.4, pillar + 0.35], theme.stuccoTexture, theme.stucco),
    stone([halfWidth, 0.2, 0], [pillar + 0.35, 0.4, pillar + 0.35], theme.stuccoTexture, theme.stucco),
    trim([-halfWidth, clearance - 0.12, 0], [pillar + 0.18, 0.24, pillar + 0.18], color),
    trim([halfWidth, clearance - 0.12, 0], [pillar + 0.18, 0.24, pillar + 0.18], color),
    block([0, lintelY, 0], [halfWidth * 2 + pillar + 0.7, 0.7, pillar + 0.15]),
    trim([0, clearance + 0.02, pillar / 2 + 0.05], [halfWidth * 2 + pillar, 0.1, 0.06], color),
    trim([0, clearance + 0.7, pillar / 2 + 0.05], [halfWidth * 2 + pillar + 0.6, 0.08, 0.06], color),
  ]
}

/** The gate for one question: a sandstone arch with gold trim, its number in gold, a drifting crystal and fluffs. */
function gatePrimitives(index: number, accent: string, theme: HallTheme): CraftedPrimitive[] {
  const hw = HALL_GATE_HALF_WIDTH
  const GOLD = theme.trim
  return [
    ...archPrimitives(hw, HALL_GATE_CLEARANCE, 0.8, GOLD, theme),
    // A slim accent inlay keeps each gate's colour without going neon.
    { type: 'box', position: [0, HALL_GATE_CLEARANCE + 0.35, 0.5], scale: [1.4, 0.18, 0.05], color: accent, emissive: accent, emissiveIntensity: 0.55, roughness: 0.5, metalness: 0.2 },
    { type: 'text', text: String(index + 1), position: [0, HALL_GATE_CLEARANCE + 1.35, 0.1], scale: [1, 1, 1], color: GOLD, emissive: GOLD, emissiveIntensity: 0.35, metalness: 0.7, fontSize: 0.8, textDepth: 0.25, textBevel: true, textCurveSegments: 4, anchorX: 'center', anchorY: 'middle' },
    { type: 'crystal', position: [0, HALL_GATE_CLEARANCE + 2.3, 0], scale: [0.5, 0.8, 0.5], color: accent, color2: '#ffffff', intensity: 1.2, animation: { type: 'bob', speed: 0.6, amplitude: 0.18 } },
    { type: 'particle_emitter', particleType: 'firefly', particleCount: 30, particleSize: HALL_PARTICLE_SIZE, position: [0, 2.2, -1.5], scale: [6, 3, 4], color: accent, intensity: 0.9 },
  ]
}

function entrancePrimitives(theme: HallTheme): CraftedPrimitive[] {
  const hw = HALL_GATE_HALF_WIDTH + 0.6
  return [
    ...archPrimitives(hw, HALL_ENTRANCE_CLEARANCE, 0.9, theme.trim, theme),
    { type: 'crystal', position: [-hw, HALL_ENTRANCE_CLEARANCE + 1.3, 0], scale: [0.45, 0.9, 0.45], color: theme.crystal, color2: '#ffffff', intensity: 1.2 },
    { type: 'crystal', position: [hw, HALL_ENTRANCE_CLEARANCE + 1.3, 0], scale: [0.45, 0.9, 0.45], color: theme.crystal, color2: '#ffffff', intensity: 1.2 },
  ]
}

function finishPrimitives(theme: HallTheme): CraftedPrimitive[] {
  const hw = HALL_GATE_HALF_WIDTH + 0.6
  const GOLD = theme.trim
  return [
    ...archPrimitives(hw, HALL_FINISH_CLEARANCE, 0.9, GOLD, theme),
    { type: 'torus', position: [0, 3.4, -0.2], rotation: [0, 0, 0], scale: [2.2, 2.2, 0.4], color: GOLD, emissive: GOLD, emissiveIntensity: 0.5, metalness: 0.8, roughness: 0.3, animation: { type: 'rotate', speed: 0.3, axis: 'z' } },
    { type: 'particle_emitter', particleType: 'firefly', particleCount: 40, particleSize: HALL_PARTICLE_SIZE, position: [0, 2.4, -1.5], scale: [6, 3.5, 4], color: theme.crystal, intensity: 1 },
  ]
}

/** One line of a description for the sign: the first line, cut at about 90 characters. */
function shortLine(text: string): string {
  const line = text.split(/\r?\n/).find(entry => entry.trim())?.trim() ?? ''
  return line.length > 90 ? `${line.slice(0, 87).trimEnd()}...` : line
}

export function craft(id: string, name: string, z: number, objects: CraftedPrimitive[]): CraftedScene {
  return { id, name, prompt: 'Forms v2 hall piece (generated)', objects, position: [0, 0, z], createdAt: new Date(0).toISOString() }
}

/**
 * A ceremonial walkway. Tile keys are the cell's CORNER in metres, so a cell with key k covers k..k+1: every range
 * below is picked so the hall is mirror-symmetric about x = 0 (and about each gate's z).
 *   aisle  x -2..1   -> covers -2..2   marble
 *   edging x -3, 2   -> covers -3..3   cobble
 *   pads   x -4..3   -> covers -4..4   marble, edged x -5, 4 cobble   (at each gate and the finish)
 * Everything else is the world's sand.
 */
export function googleFormSpecToHallGroundTiles(spec: Pick<GoogleFormSpatialSpec, 'fields'>, theme: HallTheme = DESERT_THEME): Record<string, string> {
  const tiles: Record<string, string> = {}
  const { aisleTile, edgeTile } = theme
  const finishZ = hallFinishZ(spec.fields.length)
  const endZ = Math.floor(finishZ) - 4
  for (let z = endZ; z <= 5; z += 1) {
    for (let x = -2; x <= 1; x += 1) tiles[`${x},${z}`] = aisleTile
    tiles[`-3,${z}`] = edgeTile
    tiles[`2,${z}`] = edgeTile
  }
  const pad = (centreZ: number, half: number, reach: number) => {
    const z0 = Math.floor(centreZ)
    for (let z = z0 - half; z < z0 + half; z += 1) {
      for (let x = -reach; x < reach; x += 1) tiles[`${x},${z}`] = aisleTile
      tiles[`${-reach - 1},${z}`] = edgeTile
      tiles[`${reach},${z}`] = edgeTile
    }
  }
  spec.fields.forEach((_, index) => pad(hallGateZ(index), 4, 4))
  pad(finishZ, 4, 5) // 4 either side keeps it clear of the last gate's pad (9 m apart, 4+4 deep each)
  return tiles
}

export function hallLights(fieldCount: number, theme: HallTheme = DESERT_THEME): HallLight[] {
  const endZ = hallFinishZ(fieldCount)
  // Dusk: the glow has to read, so the light is low. One point light only (they cost every floor pixel).
  return [
    { id: 'light-environment-form-hall', type: 'environment', color: '#ffffff', intensity: 0.55, position: [0, 0, 0], visible: true },
    { id: 'light-ambient-form-hall', type: 'ambient', color: theme.ambient.color, intensity: theme.ambient.intensity, position: [0, 0, 0], visible: true },
    { id: 'light-directional-form-hall', type: 'directional', color: theme.sun.color, intensity: theme.sun.intensity, position: [-6, 12, 8], target: [0, 0, endZ / 2], castShadow: false, visible: true },
    { id: 'light-point-finish-form-hall', type: 'point', color: theme.finishLight.color, intensity: theme.finishLight.intensity, position: [0, 3, endZ - 1.5], visible: true },
  ]
}

export function googleFormSpecToHallWorld(
  spec: GoogleFormSpatialSpec,
  formId: string,
  options: GoogleFormSpatialWorldOptions & { theme?: HallTheme } = {},
): HallWorldParts {
  const theme = options.theme ?? DESERT_THEME
  const GOLD = theme.trim
  const testMode = options.testMode === true
  const fieldMap: Record<string, string> = {}
  const staticFormId = `${formId}-static`
  const objects: SpatialWebObject[] = [
    {
      id: `${formId}-title`,
      type: 'output',
      formId: staticFormId,
      // A readout: the small line is the welcome, the big text is the form's title, then one line of what to do.
      label: testMode ? 'Welcome to the test' : 'Welcome',
      value: `${testMode ? `${spec.title} Test` : spec.title}\n${shortLine(spec.description || (testMode
        ? 'Walk the hall. Answer each gate, then press send for your score.'
        : 'Walk the hall. Click your answer at each gate, then press send.'))}`,
      // Hangs in the entrance arch facing the spawn: upright (no tilt), at a height you read without looking up.
      position: [0, HALL_SIGN_Y, -2.0],
      rotation: [0, 0, 0],
      width: 7.6,
      height: 1.5,
      accentColor: GOLD,
      visualStyle: 'answer-readout',
    },
  ]
  const scenes: CraftedScene[] = [craft(`${formId}-entrance`, 'Hall entrance', -2.5, entrancePrimitives(theme))]

  spec.fields.forEach((field, index) => {
    const gz = hallGateZ(index)
    const accent = accentFor(index, theme)
    const fieldId = `${formId}-field-${index + 1}`
    fieldMap[fieldId] = field.entryId
    fieldMap[field.label] = field.entryId
    scenes.push(craft(`${formId}-gate-${index + 1}`, `Gate ${index + 1}`, gz, gatePrimitives(index, accent, theme)))

    objects.push({
      id: `${formId}-question-${index + 1}`,
      type: 'output',
      formId: staticFormId, // not the receipt group: the store writes the receipt to every output sharing the submit's formId
      label: `Question ${index + 1} of ${spec.fields.length}`,
      value: field.label,
      position: [0, 3.6, gz + 0.38],
      rotation: [0, 0, 0],
      width: 5.6,
      height: 1.0,
      accentColor: accent,
      visualStyle: 'answer-readout',
    })

    const common = {
      id: fieldId,
      type: field.type,
      formId,
      label: field.label,
      value: initialValue(field),
      accentColor: accent,
      ...(field.options ? { options: field.options.map(option => ({ value: option, label: option })) } : {}),
      ...(field.min !== undefined ? { min: field.min } : {}),
      ...(field.max !== undefined ? { max: field.max } : {}),
      ...(field.step !== undefined ? { step: field.step } : {}),
      ...(field.type === 'text' ? { placeholder: field.label } : {}),
      ...(field.required ? { required: true } : {}),
      ...(field.inputKind ? { inputKind: field.inputKind } : {}),
    } satisfies Partial<SpatialWebObject>

    if (usesAnswerOrbs(field)) {
      const choices = field.options ?? []
      // The field keeps the value and shows it as a slim plate under the question; the orbs set it (a radio replaces it, a checkbox orb toggles its own choice).
      objects.push({
        ...common,
        position: [0, 2.85, gz + 0.38],
        rotation: [0, 0, 0],
        width: 4.2,
        height: 0.5,
        visualStyle: 'answer-readout',
      } as SpatialWebObject)
      const spacing = hallOrbSpacing(choices.length)
      const span = (choices.length - 1) * spacing
      choices.forEach((choice, choiceIndex) => {
        objects.push({
          id: `${fieldId}-orb-${choiceIndex + 1}`,
          type: 'button',
          formId,
          label: choice,
          position: [-span / 2 + choiceIndex * spacing, 0.2, gz - 1.9],
          rotation: [0, 0, 0],
          width: Math.min(1.5, spacing),
          height: 1.5,
          accentColor: accent,
          visualStyle: 'answer-orb',
          action: { type: 'set_value', targetObjectId: fieldId, value: choice },
        })
      })
    } else {
      const panel = { ...common, width: FORM_PANEL_WIDTH } as SpatialWebObject
      objects.push({
        ...panel,
        position: [0, HALL_PANEL_BASE_Y, gz - 1.9],
        rotation: [0, 0, 0],
        height: formPanelLayout(panel).height,
        visualStyle: 'forged-field',
      })
    }
  })

  const finishZ = hallFinishZ(spec.fields.length)
  scenes.push(craft(`${formId}-finish`, 'Finish arch', finishZ, finishPrimitives(theme)))
  objects.push(
    {
      id: `${formId}-submit`,
      type: 'button',
      formId,
      label: testMode ? 'Send Test' : 'Send',
      description: testMode ? 'Submit this test, score the answers, and wake Gemini for feedback.' : 'Send your answers to the form.',
      position: [0, 0.75, finishZ - 2.2],
      rotation: [0, 0, 0],
      width: 1.45,
      height: 1.05,
      accentColor: GOLD,
      visualStyle: 'portal-zero-button',
      action: {
        type: 'submit_form',
        successMessage: testMode ? 'Test submitted.' : 'Submitted to Google Forms.',
        destination: {
          type: 'google_form',
          formUrl: spec.formUrl,
          responseUrl: spec.responseUrl,
          fieldMap,
          ...(testMode ? { testMode: true, geminiReview: options.geminiReview !== false } : {}),
          ...(options.answerKey ? { answerKey: options.answerKey } : {}),
        },
      },
    },
    {
      id: `${formId}-receipt`,
      type: 'output',
      formId,
      label: 'Receipt',
      value: 'Waiting for submit.',
      position: [0, 1.5, finishZ - 4.6],
      rotation: [0, 0, 0],
      width: 6.6,
      height: 1.95,
      accentColor: GOLD,
      visualStyle: 'form-receipt',
    },
  )

  return {
    spatialWebObjects: objects,
    craftedScenes: scenes,
    groundTiles: googleFormSpecToHallGroundTiles(spec, theme),
    lights: hallLights(spec.fields.length, theme),
    skyBackgroundId: theme.skyBackgroundId,
    groundPresetId: theme.groundPresetId,
    spawn: { position: [0, 0, 5.5], yaw: Math.PI },
  }
}
