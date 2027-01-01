// Google Form -> the Hall of Questions (Forms v2, Architect, 13 Dec 2026).
//
// One straight, lit corridor along -z. Every question is a gate you walk through: its text hangs under a glowing
// lintel, the current answer shows beneath it, and a short list of choices stands in front as floating orbs you
// click (or tap the Select button at). Longer lists, tick-boxes, sliders and text keep the existing panels, centred
// in the gate. The finish is a lit arch with the Send pedestal and the receipt.
//
// Pure data: spatial objects, crafted primitives (no models, no images), ground tiles, lights. The submit path is the
// unchanged spatial-web one: the select object keeps its value, an orb is a button with a set_value action.
import type { CatalogPlacement, CraftedScene, CraftedPrimitive } from './conjure/types'
import type { GoogleFormFieldSpec, GoogleFormSpatialSpec, GoogleFormSpatialWorldOptions } from './google-form-spatial'
import { type SpatialWebObject } from './spatial-web'
import { formPanelLayout } from './form-field-panel'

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

/** Walkable 3D layout presets for Forms worlds (owner wish, 14 Dec 2026: arches, hemisphere circle, left-right zigzag). */
export const FORM_HALL_LAYOUTS = ['hall', 'circle', 'zigzag'] as const
export type FormHallLayout = (typeof FORM_HALL_LAYOUTS)[number]

export function isFormHallLayout(value: unknown): value is FormHallLayout {
  return value === 'hall' || value === 'circle' || value === 'zigzag'
}

export const FORM_HALL_LAYOUT_META: Record<FormHallLayout, { title: string; blurb: string }> = {
  hall: { title: 'Arched Hall', blurb: 'Walk straight under glowing arches.' },
  circle: { title: 'Hemisphere Circle', blurb: 'A curved amphitheatre around you.' },
  zigzag: { title: 'Zigzag Trail', blurb: 'Alternating left and right gates at 45°.' },
}

export interface HallWorldParts {
  spatialWebObjects: SpatialWebObject[]
  craftedScenes: CraftedScene[]
  catalogPlacements: CatalogPlacement[]
  groundTiles: Record<string, string>
  lights: HallLight[]
  skyBackgroundId: string
  groundPresetId: string
  /** Where he lands: at the hall's mouth, facing down it (yaw PI looks along -z). */
  spawn: { position: [number, number, number]; yaw: number }
  /** Which layout preset was built. */
  layoutKind?: FormHallLayout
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
  ambient: { color: '#e6d8ff', intensity: 0.85 },
  sun: { color: '#ffe3bd', intensity: 1.3 },
  finishLight: { color: '#fbbf24', intensity: 2.8 },
}

/** The arches stand this high under their lintel: well over a walking avatar, so nothing grazes the head. */
export const HALL_GATE_CLEARANCE = 5
export const HALL_ENTRANCE_CLEARANCE = 5.6
export const HALL_FINISH_CLEARANCE = 5.8
/** Rising fluffs are drawn this many times bigger than a stock firefly (Forms v3). */
export const HALL_PARTICLE_SIZE = 5
/** The welcome sign's centre height: nestled high inside the sculpted stone entrance vault so Question 1 below stays completely clear from spawn. */
export const HALL_SIGN_Y = 4.92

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

/** Floating crown accents for a question gate (the sculpted stone arch itself is the instanced forms-gate-arch.glb model — zero box primitives). */
function gatePrimitives(index: number, accent: string, theme: HallTheme): CraftedPrimitive[] {
  const GOLD = theme.trim
  return [
    { type: 'text', text: String(index + 1), position: [0, 7.28, 0.78], scale: [1, 1, 1], color: GOLD, emissive: GOLD, emissiveIntensity: 0.45, metalness: 0.7, fontSize: 0.75, textDepth: 0.22, textBevel: true, textCurveSegments: 4, anchorX: 'center', anchorY: 'middle' },
    { type: 'crystal', position: [0, 8.95, 0], scale: [0.48, 0.82, 0.48], color: accent, color2: '#ffffff', intensity: 1.5, animation: { type: 'bob', speed: 0.6, amplitude: 0.16 } },
    { type: 'particle_emitter', particleType: 'firefly', particleCount: 24, particleSize: HALL_PARTICLE_SIZE, position: [0, 2.4, -0.8], scale: [5.5, 2.8, 3.2], color: accent, intensity: 0.95 },
  ]
}

function entrancePrimitives(theme: HallTheme): CraftedPrimitive[] {
  const hw = 3.75
  return [
    { type: 'crystal', position: [-hw - 0.42, 6.05, 0], scale: [0.42, 0.82, 0.42], color: theme.crystal, color2: '#ffffff', intensity: 1.35 },
    { type: 'crystal', position: [hw + 0.42, 6.05, 0], scale: [0.42, 0.82, 0.42], color: theme.crystal, color2: '#ffffff', intensity: 1.35 },
  ]
}

function finishPrimitives(theme: HallTheme): CraftedPrimitive[] {
  const GOLD = theme.trim
  return [
    // Sit the spinning ring above the sculpted stone arch crown (y = 8.95) and lift fireflies high so nothing drifts across the 3D receipt.
    { type: 'torus', position: [0, 8.95, -0.15], rotation: [0, 0, 0], scale: [1.05, 1.05, 0.22], color: GOLD, emissive: GOLD, emissiveIntensity: 0.55, metalness: 0.8, roughness: 0.3, animation: { type: 'rotate', speed: 0.3, axis: 'z' } },
    { type: 'particle_emitter', particleType: 'firefly', particleCount: 36, particleSize: HALL_PARTICLE_SIZE, position: [0, 5.2, -1.2], scale: [6.8, 2.2, 2.4], color: theme.crystal, intensity: 1.0 },
  ]
}

/** One line of a description for the sign: the first line, cut at about 90 characters. */
function shortLine(text: string): string {
  const line = text.split(/\r?\n/).find(entry => entry.trim())?.trim() ?? ''
  return line.length > 90 ? `${line.slice(0, 87).trimEnd()}...` : line
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

/** Transform a local offset around Y by `yaw` and translate to `origin` (matches Three.js rotation.y = yaw). */
export function placeLocal(origin: readonly [number, number, number], yaw: number, local: readonly [number, number, number]): [number, number, number] {
  if (Math.abs(yaw) < 1e-6) return [round3(origin[0] + local[0]), round3(origin[1] + local[1]), round3(origin[2] + local[2])]
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return [
    round3(origin[0] + local[0] * c + local[2] * s),
    round3(origin[1] + local[1]),
    round3(origin[2] - local[0] * s + local[2] * c),
  ]
}

/** Place the post-submit exit portal 5.2 m to the right of the 6.6 m receipt along the finish arch's local axes. */
export const FORM_EXIT_PORTAL_LOCAL_OFFSET: readonly [number, number, number] = [5.2, 0, -4.6]
export function formExitPortalPosition(sendPosition: readonly [number, number, number], sendYaw = 0): [number, number, number] {
  const pos = placeLocal(sendPosition, sendYaw, FORM_EXIT_PORTAL_LOCAL_OFFSET)
  return [pos[0], 0, pos[2]]
}

/** Rotate a crafted arch's primitives around Y by `yaw` so CraftedScene (which carries position only) faces any angle. */
export function rotatePrimitivesY(objects: readonly CraftedPrimitive[], yaw: number): CraftedPrimitive[] {
  if (Math.abs(yaw) < 1e-6) return [...objects]
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return objects.map(obj => {
    const [x, y, z] = obj.position
    const rx = obj.rotation?.[0] ?? 0
    const ry = (obj.rotation?.[1] ?? 0) + yaw
    const rz = obj.rotation?.[2] ?? 0
    return {
      ...obj,
      position: [round3(x * c + z * s), y, round3(-x * s + z * c)],
      rotation: [rx, round3(ry), rz],
    }
  })
}

export function craft(id: string, name: string, z: number, objects: CraftedPrimitive[]): CraftedScene {
  return { id, name, prompt: 'Forms v2 hall piece (generated)', objects, position: [0, 0, z], createdAt: new Date(0).toISOString() }
}

function craftAt(id: string, name: string, position: [number, number, number], objects: CraftedPrimitive[], yaw = 0): CraftedScene {
  return {
    id,
    name,
    prompt: 'Forms v2 hall piece (generated)',
    objects: rotatePrimitivesY(objects, yaw),
    position,
    createdAt: new Date(0).toISOString(),
  }
}

export interface FormStationPose {
  origin: [number, number, number]
  yaw: number
  /** Local +z offset for orbs/panels relative to the arch (+1.9 in front toward player for circle/zigzag; -1.9 through arch for hall). */
  controlsLocalZ: number
}

export interface FormLayoutPlan {
  kind: FormHallLayout
  spawn: { position: [number, number, number]; yaw: number }
  entrance: { origin: [number, number, number]; signPosition: [number, number, number] }
  stations: FormStationPose[]
  finish: { origin: [number, number, number]; yaw: number; sendLocalZ: number; receiptLocalZ: number }
  circle?: { centerZ: number; radius: number; arcSpan: number }
}

/** Compute non-overlapping station poses for Hall (straight corridor), Circle (hemisphere amphitheatre), or Zigzag (45 deg alternating). */
export function planFormHallLayout(fieldCount: number, kind: FormHallLayout = 'hall'): FormLayoutPlan {
  const count = Math.max(0, fieldCount)
  if (kind === 'circle') {
    const total = count + 1 // questions 1..N plus the Finish arch at the right end of the semicircle
    const centerZ = -4
    const arcSpan = total <= 1 ? 0 : Math.min(Math.PI * 1.35, Math.max(Math.PI * 0.78, (total - 1) * 0.34))
    const step = total <= 1 ? 1 : arcSpan / (total - 1)
    const minNonOverlapRadius = total <= 1 ? 14.5 : 10.2 / (2 * Math.sin(step / 2))
    const radius = round3(Math.max(14.5, minNonOverlapRadius))
    const poseAt = (k: number): { origin: [number, number, number]; yaw: number } => {
      const t = total <= 1 ? 0.5 : k / (total - 1)
      const theta = -arcSpan / 2 + t * arcSpan
      return {
        origin: [round3(radius * Math.sin(theta)), 0, round3(centerZ - radius * Math.cos(theta))],
        yaw: round3(-theta),
      }
    }
    const stations: FormStationPose[] = Array.from({ length: count }, (_, i) => ({
      ...poseAt(i),
      controlsLocalZ: 2.0,
    }))
    const fin = poseAt(count)
    return {
      kind: 'circle',
      spawn: { position: [0, 0, 12.6], yaw: Math.PI },
      entrance: { origin: [0, 0, 5.5], signPosition: [0, HALL_SIGN_Y, 6.0] },
      stations,
      finish: { ...fin, sendLocalZ: -2.2, receiptLocalZ: -6.8 },
      circle: { centerZ, radius, arcSpan },
    }
  }

  if (kind === 'zigzag') {
    const Z_FIRST = -9.5
    const Z_STEP = 8.5
    const X_OFFSET = 5.0
    const stations: FormStationPose[] = Array.from({ length: count }, (_, i) => {
      const side = i % 2 === 0 ? -1 : 1
      return {
        origin: [side * X_OFFSET, 0, Z_FIRST - i * Z_STEP],
        yaw: round3(-side * (Math.PI / 4)),
        controlsLocalZ: 1.9,
      }
    })
    const finishZ = Z_FIRST - Math.max(1, count) * Z_STEP - 1.5
    return {
      kind: 'zigzag',
      spawn: { position: [0, 0, 5.5], yaw: Math.PI },
      entrance: { origin: [0, 0, -2.5], signPosition: [0, HALL_SIGN_Y, -2.0] },
      stations,
      finish: { origin: [0, 0, finishZ], yaw: 0, sendLocalZ: -2.2, receiptLocalZ: -6.8 },
    }
  }

  // Default: 'hall' — exact original corridor along -z.
  const stations: FormStationPose[] = Array.from({ length: count }, (_, i) => ({
    origin: [0, 0, hallGateZ(i)],
    yaw: 0,
    controlsLocalZ: -1.9,
  }))
  const finishZ = hallFinishZ(count)
  return {
    kind: 'hall',
    spawn: { position: [0, 0, 5.5], yaw: Math.PI },
    entrance: { origin: [0, 0, -2.5], signPosition: [0, HALL_SIGN_Y, -2.0] },
    stations,
    finish: { origin: [0, 0, finishZ], yaw: 0, sendLocalZ: -2.2, receiptLocalZ: -6.8 },
  }
}

/**
 * Legacy grid tile walkway (kept exported for compatibility; new form worlds use smooth sculpted stone floor GLBs).
 */
export function googleFormSpecToHallGroundTiles(spec: Pick<GoogleFormSpatialSpec, 'fields'>, theme: HallTheme = DESERT_THEME): Record<string, string> {
  const tiles: Record<string, string> = {}
  const { aisleTile, edgeTile } = theme
  const finishZ = hallFinishZ(spec.fields.length)
  const endZ = Math.floor(finishZ) - 8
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
  // Extend finish pad back past the receipt at finishZ - 6.8 without overlapping the last gate's pad (finishZ + 4).
  for (let z = Math.floor(finishZ) - 8; z < Math.floor(finishZ) + 4; z += 1) {
    for (let x = -5; x < 5; x += 1) tiles[`${x},${z}`] = aisleTile
    tiles[`-6,${z}`] = edgeTile
    tiles[`5,${z}`] = edgeTile
  }
  return tiles
}

export function hallLights(
  fieldCount: number,
  theme: HallTheme = DESERT_THEME,
  finishOrigin?: readonly [number, number, number],
  finishYaw = 0,
): HallLight[] {
  const endPos = finishOrigin ?? ([0, 0, hallFinishZ(fieldCount)] as const)
  const pointPos = placeLocal(endPos, finishYaw, [0, 5.4, -1.5])
  // Balanced luminous lighting so carved stone, foliage, and text read clearly even under aurora_night. One point light only.
  return [
    { id: 'light-environment-form-hall', type: 'environment', color: '#ffffff', intensity: 0.92, position: [0, 0, 0], visible: true },
    { id: 'light-ambient-form-hall', type: 'ambient', color: theme.ambient.color, intensity: theme.ambient.intensity, position: [0, 0, 0], visible: true },
    { id: 'light-directional-form-hall', type: 'directional', color: theme.sun.color, intensity: theme.sun.intensity, position: [-8, 15, 10], target: [endPos[0] / 2, 0, endPos[2] / 2], castShadow: false, visible: true },
    { id: 'light-point-finish-form-hall', type: 'point', color: theme.finishLight.color, intensity: theme.finishLight.intensity, position: pointPos, visible: true },
  ]
}

export function googleFormSpecToHallWorld(
  spec: GoogleFormSpatialSpec,
  formId: string,
  options: GoogleFormSpatialWorldOptions & { theme?: HallTheme; layout?: FormHallLayout } = {},
): HallWorldParts {
  const theme = options.theme ?? DESERT_THEME
  const layoutKind: FormHallLayout = options.layout && isFormHallLayout(options.layout) ? options.layout : 'hall'
  const plan = planFormHallLayout(spec.fields.length, layoutKind)
  const GOLD = theme.trim
  const testMode = options.testMode === true
  const fieldMap: Record<string, string> = {}
  const staticFormId = `${formId}-static`
  const introInstruction = layoutKind === 'circle'
    ? (testMode ? 'Walk the circle. Answer each arch, then press send for your score.' : 'Walk the circle. Click your answer at each arch, then press send.')
    : layoutKind === 'zigzag'
      ? (testMode ? 'Follow the trail left and right. Answer each gate, then press send for your score.' : 'Follow the trail left and right. Click your answer at each gate, then press send.')
      : (testMode ? 'Walk the hall. Answer each gate, then press send for your score.' : 'Walk the hall. Click your answer at each gate, then press send.')

  const objects: SpatialWebObject[] = [
    {
      id: `${formId}-title`,
      type: 'output',
      formId: staticFormId,
      // A readout: the small line is the welcome, the big text is the form's title, then one line of what to do.
      label: testMode ? 'Welcome to the test' : 'Welcome',
      value: `${testMode ? `${spec.title} Test` : spec.title}\n${shortLine(spec.description || introInstruction)}`,
      // Hangs high inside the sculpted entrance arch facing spawn so Question 1 behind it stays completely unobstructed.
      position: plan.entrance.signPosition,
      rotation: [0, 0, 0],
      width: 5.8,
      height: 1.24,
      accentColor: GOLD,
      visualStyle: 'answer-readout',
      formStyle: 'observatory',
    },
  ]
  const scenes: CraftedScene[] = [
    craftAt(`${formId}-entrance`, 'Hall entrance', plan.entrance.origin, entrancePrimitives(theme), 0),
  ]

  // Hall handoff line sits 3.0 m past each arch (1.1 m behind its orbs at local z = -1.9) with a short crossfade behind the line.
  const HALL_HANDOFF_OFFSET_Z = -3.0

  spec.fields.forEach((field, index) => {
    const station = plan.stations[index]
    const accent = accentFor(index, theme)
    const fieldId = `${formId}-field-${index + 1}`
    const gateFade = layoutKind === 'hall'
      ? {
          anchor: station.origin,
          index,
          ...(index > 0 ? { enterZ: round3(plan.stations[index - 1].origin[2] + HALL_HANDOFF_OFFSET_Z) } : {}),
          leaveZ: round3(station.origin[2] + HALL_HANDOFF_OFFSET_Z),
          fadeOrbs: true,
        }
      : layoutKind === 'zigzag'
        ? { anchor: station.origin, index }
        : undefined
    fieldMap[fieldId] = field.entryId
    fieldMap[field.label] = field.entryId
    scenes.push(craftAt(`${formId}-gate-${index + 1}`, `Gate ${index + 1}`, station.origin, gatePrimitives(index, accent, theme), station.yaw))

    objects.push({
      id: `${formId}-question-${index + 1}`,
      type: 'output',
      formId: staticFormId, // not the receipt group: the store writes the receipt to every output sharing the submit's formId
      label: `Question ${index + 1} of ${spec.fields.length}`,
      value: field.label,
      position: placeLocal(station.origin, station.yaw, [0, 4.08, 0.38]),
      rotation: [0, station.yaw, 0],
      width: 5.0,
      height: 1.0,
      accentColor: accent,
      visualStyle: 'answer-readout',
      formStyle: 'observatory',
      ...(gateFade ? { gateFade } : {}),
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
        position: placeLocal(station.origin, station.yaw, [0, 3.12, 0.38]),
        rotation: [0, station.yaw, 0],
        width: 4.2,
        height: 0.5,
        visualStyle: 'answer-readout',
        formStyle: 'observatory',
        ...(gateFade ? { gateFade } : {}),
      } as SpatialWebObject)
      const spacing = hallOrbSpacing(choices.length)
      const span = (choices.length - 1) * spacing
      choices.forEach((choice, choiceIndex) => {
        objects.push({
          id: `${fieldId}-orb-${choiceIndex + 1}`,
          type: 'button',
          formId,
          label: choice,
          position: placeLocal(station.origin, station.yaw, [-span / 2 + choiceIndex * spacing, 0.2, station.controlsLocalZ]),
          rotation: [0, station.yaw, 0],
          width: Math.min(1.5, spacing),
          height: 1.5,
          accentColor: accent,
          visualStyle: 'answer-orb',
          formStyle: 'observatory',
          action: { type: 'set_value', targetObjectId: fieldId, value: choice },
          ...(gateFade ? { gateFade } : {}),
        })
      })
    } else {
      const isLongChoice = (field.type === 'select' || field.type === 'multiselect') && (field.options?.length ?? 0) >= 6
      const panelWidth = isLongChoice ? 4.6 : 3.8
      const panelCols = isLongChoice ? 2 : 1
      const panel = { ...common, width: panelWidth } as SpatialWebObject
      objects.push({
        ...panel,
        position: placeLocal(station.origin, station.yaw, [0, HALL_PANEL_BASE_Y, station.controlsLocalZ]),
        rotation: [0, station.yaw, 0],
        height: formPanelLayout(panel, panelWidth, panelCols, { showQuestion: true }).height,
        visualStyle: 'forged-field',
        formStyle: 'observatory',
        ...(gateFade ? { gateFade } : {}),
      })
    }
  })

  scenes.push(craftAt(`${formId}-finish`, 'Finish arch', plan.finish.origin, finishPrimitives(theme), plan.finish.yaw))
  const sendPos = placeLocal(plan.finish.origin, plan.finish.yaw, [0, 0.75, plan.finish.sendLocalZ])
  const receiptPos = placeLocal(plan.finish.origin, plan.finish.yaw, [0, 1.7, plan.finish.receiptLocalZ])
  objects.push(
    {
      id: `${formId}-submit`,
      type: 'button',
      formId,
      label: testMode ? 'Send Test' : 'Send',
      description: testMode ? 'Submit this test, score the answers, and wake Gemini for feedback.' : 'Send your answers to the form.',
      position: sendPos,
      rotation: [0, plan.finish.yaw, 0],
      width: 1.45,
      height: 1.05,
      accentColor: GOLD,
      visualStyle: 'portal-zero-button',
      formStyle: 'observatory',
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
      // Keep the 4.6 m distance behind Send along the finish arch's local axis so phone & desktop framing holds in every layout.
      position: receiptPos,
      rotation: [0, plan.finish.yaw, 0],
      width: 6.6,
      height: 1.95,
      accentColor: GOLD,
      visualStyle: 'form-receipt',
    },
  )

const FORMS_GATE_ARCH = '/models/forms/forms-gate-arch.glb'
const FORMS_CIRCLE_PLAZA = '/models/forms/forms-circle-plaza.glb'
const FORMS_WALKWAY_STRAIGHT = '/models/forms/forms-walkway-straight.glb'
const FORMS_ZIGZAG_CURVE = '/models/forms/forms-zigzag-curve.glb'
const FORMS_BALUSTRADE = '/models/forms/forms-balustrade.glb'
const COLLAB_LANTERN_PYLON = '/models/collab/collab-lantern-pylon.glb'
const COLLAB_OBSERVATORY_TREE = '/models/collab/collab-observatory-tree.glb'

function placedModel(
  id: string,
  catalogId: string,
  name: string,
  glbPath: string,
  position: [number, number, number],
  yaw = 0,
  scale = 1,
): CatalogPlacement {
  return {
    id,
    catalogId,
    name,
    glbPath,
    position: [round3(position[0]), round3(position[1]), round3(position[2])],
    rotation: [0, round3(yaw), 0],
    scale: round3(scale),
    solid: false,
  }
}

/**
 * Real sculpted Observatory-grade GLBs (instanced travertine stone arch, smooth round/curved/straight stone floors
 * with zero stair-step painted squares, low travertine balustrades, dual-lantern pylons, and twilight observatory trees)
 * for ALL THREE Forms layouts. Existing saved form worlds keep their stored JSON untouched.
 */
function layoutCatalogPlacements(formId: string, plan: FormLayoutPlan): CatalogPlacement[] {
  const items: CatalogPlacement[] = []

  // 1. Real sculpted stone gate arch at entrance, every question station, and finish (ONE cached GLB instanced everywhere).
  items.push(placedModel(`${formId}-arch-entrance`, 'forms-gate-arch', 'Entrance Arch', FORMS_GATE_ARCH, plan.entrance.origin, 0, 1.04))
  plan.stations.forEach((s, i) => {
    items.push(placedModel(`${formId}-arch-gate-${i + 1}`, 'forms-gate-arch', `Question Gate ${i + 1}`, FORMS_GATE_ARCH, s.origin, s.yaw, 1.0))
  })
  items.push(placedModel(`${formId}-arch-finish`, 'forms-gate-arch', 'Finish Arch', FORMS_GATE_ARCH, plan.finish.origin, plan.finish.yaw, 1.06))

  if (plan.kind === 'hall') {
    const finishZ = plan.finish.origin[2]
    // Smooth beveled travertine promenade modules (9.0 m each) from spawn through the finish arch.
    let segIdx = 0
    for (let z = 3.5; z >= finishZ - 1.5; z -= 9.0) {
      segIdx += 1
      items.push(placedModel(`${formId}-walk-${segIdx}`, 'forms-walkway-straight', 'Stone Promenade', FORMS_WALKWAY_STRAIGHT, [0, 0, z], 0, 1.0))
    }
    // Smooth circular stone finish court cradling the Send pedestal & Receipt.
    items.push(placedModel(`${formId}-finish-court`, 'forms-circle-plaza', 'Finish Court', FORMS_CIRCLE_PLAZA, [0, 0, finishZ - 3.6], 0, 0.36))

    // Low sculpted balustrades flanking the promenade between arches (strided for 20-question halls to stay fast).
    const wallStride = plan.stations.length > 8 ? Math.ceil(plan.stations.length / 8) : 1
    for (let i = 0; i < plan.stations.length; i += wallStride) {
      const zMid = plan.stations[i].origin[2] + 4.5
      items.push(
        placedModel(`${formId}-wall-l-${i + 1}`, 'forms-balustrade', 'Stone Balustrade', FORMS_BALUSTRADE, [-5.4, 0, zMid], Math.PI / 2, 1.0),
        placedModel(`${formId}-wall-r-${i + 1}`, 'forms-balustrade', 'Stone Balustrade', FORMS_BALUSTRADE, [5.4, 0, zMid], Math.PI / 2, 1.0),
      )
    }
    // Dual-lantern wayfinding pylons flanking the entrance, midway along the promenade, and flanking Finish (clear of Receipt).
    items.push(
      placedModel(`${formId}-entry-pylon-l`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [-5.5, 0, 2.2], Math.PI / 2, 0.9),
      placedModel(`${formId}-entry-pylon-r`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [5.5, 0, 2.2], -Math.PI / 2, 0.9),
      placedModel(`${formId}-finish-pylon-l`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [-6.0, 0, finishZ + 2.0], Math.PI / 2, 0.92),
      placedModel(`${formId}-finish-pylon-r`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [6.0, 0, finishZ + 2.0], -Math.PI / 2, 0.92),
    )
    const midPylonCount = Math.min(3, Math.floor(plan.stations.length / 4))
    for (let p = 1; p <= midPylonCount; p += 1) {
      const t = p / (midPylonCount + 1)
      const pz = -4 + (finishZ + 6) * t
      items.push(
        placedModel(`${formId}-mid-pylon-l-${p}`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [-6.2, 0, pz], Math.PI / 2, 0.9),
        placedModel(`${formId}-mid-pylon-r-${p}`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [6.2, 0, pz], -Math.PI / 2, 0.9),
      )
    }
    // Sculptural twilight observatory trees framing the outer flanks (up to 6 trees max even at 20 questions).
    const pairCount = Math.min(3, Math.max(2, Math.round(Math.abs(finishZ) / 30)))
    for (let p = 0; p < pairCount; p += 1) {
      const t = pairCount === 1 ? 0.5 : p / (pairCount - 1)
      const tz = 1.0 + (finishZ + 4.0) * t
      items.push(
        placedModel(`${formId}-tree-l-${p + 1}`, 'collab-observatory-tree', 'Observatory Tree', COLLAB_OBSERVATORY_TREE, [-11.8, 0, tz], 0.35 + p, 1.0),
        placedModel(`${formId}-tree-r-${p + 1}`, 'collab-observatory-tree', 'Observatory Tree', COLLAB_OBSERVATORY_TREE, [11.8, 0, tz], -0.45 - p, 1.0),
      )
    }
    return items
  }

  if (plan.kind === 'circle' && plan.circle) {
    const { centerZ, radius, arcSpan } = plan.circle
    // ONE seamless 64-segment true circular stone-and-brass floor scaled to cradle all arches, spawn, Send, and Receipt (zero stair-step tiles!).
    const plazaScale = Math.max(1.0, (radius + 8.5) / 22.0)
    items.push(placedModel(
      `${formId}-circle-plaza`,
      'forms-circle-plaza',
      'Observatory Circle Plaza',
      FORMS_CIRCLE_PLAZA,
      [0, 0, centerZ],
      0,
      plazaScale,
    ))
    // Entry dual-lantern wayfinding pylons framing the approach from spawn to the entrance arch.
    items.push(
      placedModel(`${formId}-entry-pylon-l`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [-5.0, 0, 9.2], Math.PI / 2, 0.9),
      placedModel(`${formId}-entry-pylon-r`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [5.0, 0, 9.2], -Math.PI / 2, 0.9),
    )
    // Perimeter low stone balustrades & dual-lantern pylons nestled cleanly in the gaps between adjacent arches (capped to 8 so 20q stays 60 fps).
    const allPoses = [...plan.stations, plan.finish]
    const gapCount = allPoses.length - 1
    const stride = gapCount > 8 ? Math.ceil(gapCount / 8) : 1
    for (let i = 0; i < gapCount; i += stride) {
      const tA = allPoses.length <= 1 ? 0.5 : i / (allPoses.length - 1)
      const tB = allPoses.length <= 1 ? 0.5 : (i + 1) / (allPoses.length - 1)
      const midTheta = -arcSpan / 2 + ((tA + tB) / 2) * arcSpan
      const rPylon = radius + 0.6
      const px = rPylon * Math.sin(midTheta)
      const pz = centerZ - rPylon * Math.cos(midTheta)
      items.push(placedModel(
        `${formId}-arc-pylon-${i + 1}`,
        'collab-lantern-pylon',
        'Lantern Pylon',
        COLLAB_LANTERN_PYLON,
        [px, 0, pz],
        -midTheta,
        0.92,
      ))
      // Low carved stone balustrade sitting just behind the gap between arches (skip final gap next to Finish receipt if tight)
      if (i < gapCount - 1) {
        const rWall = radius + 2.2
        items.push(placedModel(
          `${formId}-arc-wall-${i + 1}`,
          'forms-balustrade',
          'Stone Balustrade',
          FORMS_BALUSTRADE,
          [rWall * Math.sin(midTheta), 0, centerZ - rWall * Math.cos(midTheta)],
          -midTheta,
          0.92,
        ))
      }
    }
    // Four twilight observatory trees in travertine planters framing the outer wings (always >= 10 m clear of Finish & Receipt).
    const wingX = Math.max(12.2, radius * 0.72)
    const rearR = radius + 9.0
    const rearAngle = 0.44
    const rearX = rearR * Math.sin(rearAngle)
    const rearZ = centerZ - rearR * Math.cos(rearAngle)
    items.push(
      placedModel(`${formId}-tree-fl`, 'collab-observatory-tree', 'Observatory Tree', COLLAB_OBSERVATORY_TREE, [-wingX, 0, 7.6], 0.4, 1.0),
      placedModel(`${formId}-tree-fr`, 'collab-observatory-tree', 'Observatory Tree', COLLAB_OBSERVATORY_TREE, [wingX, 0, 7.6], -0.6, 1.0),
      placedModel(`${formId}-tree-rl`, 'collab-observatory-tree', 'Observatory Tree', COLLAB_OBSERVATORY_TREE, [-rearX, 0, rearZ], 1.1, 1.05),
      placedModel(`${formId}-tree-rr`, 'collab-observatory-tree', 'Observatory Tree', COLLAB_OBSERVATORY_TREE, [rearX, 0, rearZ], -1.2, 1.05),
    )
    return items
  }

  if (plan.kind === 'zigzag') {
    const finishZ = plan.finish.origin[2]
    // Smooth straight travertine entry approach from spawn through entrance arch terminating inside the z = -5.25 transition medallion.
    items.push(
      placedModel(`${formId}-entry-walk-1`, 'forms-walkway-straight', 'Entry Promenade', FORMS_WALKWAY_STRAIGHT, [0, 0, 8.25], 0, 1.0),
      placedModel(`${formId}-entry-walk-2`, 'forms-walkway-straight', 'Entry Promenade', FORMS_WALKWAY_STRAIGHT, [0, 0, -0.60], 0, 1.0),
    )
    // Smooth sinusoidal S-curved stone garden trail modules (17.0 m per left-right pair, cradling every ±45 deg gate alcove!).
    const curveCount = Math.max(1, Math.ceil(plan.stations.length / 2))
    for (let k = 0; k < curveCount; k += 1) {
      items.push(placedModel(
        `${formId}-zigzag-curve-${k + 1}`,
        'forms-zigzag-curve',
        'Curved Garden Trail',
        FORMS_ZIGZAG_CURVE,
        [0, 0, -13.75 - k * 17.0],
        0,
        1.0,
      ))
    }
    // Smooth circular stone Finish court cradling Finish arch, Send pedestal, and Receipt.
    items.push(placedModel(`${formId}-finish-court`, 'forms-circle-plaza', 'Finish Court', FORMS_CIRCLE_PLAZA, [0, 0, finishZ - 3.6], 0, 0.38))

    // Entry lantern pylons + flanking Finish pylons (clear of Receipt).
    items.push(
      placedModel(`${formId}-entry-pylon-l`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [-5.0, 0, 2.2], Math.PI / 2, 0.9),
      placedModel(`${formId}-entry-pylon-r`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [5.0, 0, 2.2], -Math.PI / 2, 0.9),
      placedModel(`${formId}-finish-pylon-l`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [-6.0, 0, finishZ + 2.0], Math.PI / 2, 0.92),
      placedModel(`${formId}-finish-pylon-r`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [6.0, 0, finishZ + 2.0], -Math.PI / 2, 0.92),
    )
    // Opposite-side lantern pylons & curved-edge balustrades hugging the outer stone kerb cleanly (strided above 8 stations so 20q stays lean).
    const stride = plan.stations.length > 8 ? Math.ceil(plan.stations.length / 8) : 1
    for (let i = 0; i < plan.stations.length; i += stride) {
      const s = plan.stations[i]
      const side = Math.sign(s.origin[0]) || -1
      items.push(
        placedModel(`${formId}-trail-pylon-${i + 1}`, 'collab-lantern-pylon', 'Lantern Pylon', COLLAB_LANTERN_PYLON, [-side * 5.8, 0, s.origin[2] + 0.8], side * (Math.PI / 2), 0.92),
        placedModel(`${formId}-trail-wall-${i + 1}`, 'forms-balustrade', 'Stone Balustrade', FORMS_BALUSTRADE, [-side * 7.2, 0, s.origin[2] + 0.8], Math.PI / 2 + side * 0.24, 0.95),
      )
    }
    // Twilight observatory trees framing the outer boulevard flanks (up to 6 trees max even for 20 questions).
    const startZ = -6
    const endZ = finishZ + 4
    const pairCount = Math.min(3, Math.max(2, Math.round(Math.abs(endZ - startZ) / 28)))
    for (let p = 0; p < pairCount; p += 1) {
      const t = pairCount === 1 ? 0.5 : p / (pairCount - 1)
      const tz = startZ + (endZ - startZ) * t
      items.push(
        placedModel(`${formId}-tree-l-${p + 1}`, 'collab-observatory-tree', 'Observatory Tree', COLLAB_OBSERVATORY_TREE, [-13.2, 0, tz], 0.35 + p, 1.0),
        placedModel(`${formId}-tree-r-${p + 1}`, 'collab-observatory-tree', 'Observatory Tree', COLLAB_OBSERVATORY_TREE, [13.2, 0, tz], -0.45 - p, 1.0),
      )
    }
    return items
  }

  return items
}

  return {
    spatialWebObjects: objects,
    craftedScenes: scenes,
    catalogPlacements: layoutCatalogPlacements(formId, plan),
    // Smooth sculpted stone floor GLBs replace painted tile squares in all three layouts (zero stair-step edges).
    groundTiles: {},
    lights: hallLights(spec.fields.length, theme, plan.finish.origin, plan.finish.yaw),
    skyBackgroundId: theme.skyBackgroundId,
    groundPresetId: theme.groundPresetId,
    spawn: plan.spawn,
    layoutKind,
  }
}
