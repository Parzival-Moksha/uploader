// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// LIVING FACES — ARKit 52 + Oculus viseme binding, layered mouth morphs,
// dynamic agent moods, soft eye contact, and remote-player speech faces
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import * as THREE from 'three'
import {
  VRMExpression,
  VRMExpressionManager,
  VRMExpressionMorphTargetBind,
  VRMLookAt,
  VRMLookAtExpressionApplier,
  VRMLookAtRangeMap,
  type VRMHumanoid,
} from '@pixiv/three-vrm'
import {
  ARKIT_MOUTH_LAYER_NAMES,
  computeArkitMouthShapes,
  emptyArkitMouthShapes,
  type ArkitMouthLayerName,
  type ArkitMouthShapes,
  type ExtraMouthWeights,
  type LipSyncState,
} from '@/lib/lip-sync'
import type { MouthShapeWeights } from '@/lib/lip-sync-lab'

export {
  ARKIT_MOUTH_LAYER_NAMES,
  computeArkitMouthShapes,
  emptyArkitMouthShapes,
  type ArkitMouthLayerName,
  type ArkitMouthShapes,
  type ExtraMouthWeights,
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. ARKIT 52 + OCULUS VISEME → VRMExpressionManager & VRMLookAt BINDING
// ═══════════════════════════════════════════════════════════════════════════

export const ARKIT_52_NAMES = [
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
  'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight',
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight',
  'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight',
  'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight',
  'eyeWideLeft', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawOpen', 'jawRight',
  'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight',
  'mouthFunnel', 'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight',
  'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight',
  'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper',
  'mouthSmileLeft', 'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight',
  'mouthUpperUpLeft', 'mouthUpperUpRight',
  'noseSneerLeft', 'noseSneerRight',
  'tongueOut',
] as const

export type ArkitBlendshapeName = (typeof ARKIT_52_NAMES)[number]

export const OCULUS_VISEME_NAMES = [
  'viseme_sil', 'viseme_PP', 'viseme_FF', 'viseme_TH', 'viseme_DD',
  'viseme_kk', 'viseme_CH', 'viseme_SS', 'viseme_nn', 'viseme_RR',
  'viseme_aa', 'viseme_E', 'viseme_I', 'viseme_O', 'viseme_U',
] as const

export type OculusVisemeName = (typeof OCULUS_VISEME_NAMES)[number]

/** Normalize a raw GLB morph target name into a lowercase alphanumeric token for alias lookup. */
function normalizeMorphKey(raw: string): string {
  let clean = raw.trim()
  // Strip VRChat `vrc.v_` prefix before dot-splitting so `vrc.v_aa` normalizes to `aa`.
  clean = clean.replace(/^vrc\.v_/i, '')
  // Strip common DCC / mesh prefixes ("blendShape1.jawOpen", "Fcl_MTH_A")
  if (clean.includes('.')) {
    const parts = clean.split('.')
    const last = parts[parts.length - 1]
    // Preserve Blender .L / .R side suffixes before collapsing
    if (last === 'L' || last === 'R' || last === 'l' || last === 'r') {
      clean = `${parts.slice(0, -1).join('_')}_${last === 'L' || last === 'l' ? 'Left' : 'Right'}`
    } else {
      clean = last
    }
  }
  clean = clean.replace(/^(?:vrc_?v_|ovr_?viseme_|arkit_|blendshape\d*_)/i, '')
  return clean.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Expand `_L` / `_R` trailing markers to `left` / `right` for ARKit matching. */
function expandSideSuffix(raw: string): string {
  const trimmed = raw.trim()
  if (/[._-]L$/i.test(trimmed)) return `${trimmed.slice(0, -2)}Left`
  if (/[._-]R$/i.test(trimmed)) return `${trimmed.slice(0, -2)}Right`
  return trimmed
}

const ARKIT_KEY_MAP: ReadonlyMap<string, ArkitBlendshapeName> = (() => {
  const map = new Map<string, ArkitBlendshapeName>()
  for (const name of ARKIT_52_NAMES) {
    map.set(name.toLowerCase(), name)
  }
  return map
})()

const OCULUS_KEY_ALIASES: ReadonlyMap<string, OculusVisemeName> = new Map<string, OculusVisemeName>([
  ['visemesil', 'viseme_sil'], ['sil', 'viseme_sil'],
  ['visemepp', 'viseme_PP'], ['pp', 'viseme_PP'], ['bmp', 'viseme_PP'],
  ['visemeff', 'viseme_FF'], ['ff', 'viseme_FF'], ['fv', 'viseme_FF'],
  ['visemeth', 'viseme_TH'], ['th', 'viseme_TH'],
  ['visemedd', 'viseme_DD'], ['dd', 'viseme_DD'],
  ['visemekk', 'viseme_kk'], ['kk', 'viseme_kk'],
  ['visemech', 'viseme_CH'], ['ch', 'viseme_CH'],
  ['visemess', 'viseme_SS'], ['ss', 'viseme_SS'],
  ['visemenn', 'viseme_nn'], ['nn', 'viseme_nn'],
  ['visemerr', 'viseme_RR'], ['rr', 'viseme_RR'],
  ['visemeaa', 'viseme_aa'], ['visemea', 'viseme_aa'],
  ['visemee', 'viseme_E'], ['visemeee', 'viseme_E'],
  ['visemei', 'viseme_I'], ['visemeih', 'viseme_I'],
  ['visemeo', 'viseme_O'], ['visemeoh', 'viseme_O'],
  ['visemeu', 'viseme_U'], ['visemeou', 'viseme_U'],
])

const DIRECT_PRESET_ALIASES: Record<string, readonly string[]> = {
  aa: ['visemeaa', 'visemea', 'vrmaa', 'fclmtha', 'mtha', 'aa', 'a'],
  ih: ['visemei', 'visemeih', 'vrmih', 'fclmthi', 'mthi', 'ih', 'i'],
  ou: ['visemeu', 'visemeou', 'vrmou', 'fclmthu', 'mthu', 'ou', 'u'],
  ee: ['visemee', 'visemeee', 'vrmee', 'fclmthe', 'mthe', 'ee', 'e'],
  oh: ['visemeo', 'visemeoh', 'vrmoh', 'fclmtho', 'mtho', 'oh', 'o'],
  blink: ['blink', 'eyeblink', 'eyesclosed', 'blinkboth', 'fcleyeclose'],
  blinkLeft: ['blinkleft', 'blinkl', 'eyeblinkleft', 'fcleyeclosel'],
  blinkRight: ['blinkright', 'blinkr', 'eyeblinkright', 'fcleyecloser'],
  happy: ['happy', 'joy', 'smile', 'expressionhappy', 'fclalljoy'],
  angry: ['angry', 'anger', 'mad', 'expressionangry', 'fclallangry'],
  sad: ['sad', 'sorrow', 'sadness', 'expressionsad', 'fclallsorrow'],
  surprised: ['surprised', 'surprise', 'shock', 'expressionsurprised', 'fclallsurprised'],
  relaxed: ['relaxed', 'fun', 'calm', 'expressionrelaxed', 'fclallfun'],
}

/** Fallback ARKit 52 composite recipes for VRM 1.0 presets when direct preset morphs are absent. */
const ARKIT_PRESET_RECIPES: Record<string, ReadonlyArray<readonly [ArkitBlendshapeName, number]>> = {
  aa: [['jawOpen', 0.8], ['mouthLowerDownLeft', 0.2], ['mouthLowerDownRight', 0.2]],
  ih: [['jawOpen', 0.25], ['mouthStretchLeft', 0.55], ['mouthStretchRight', 0.55], ['mouthSmileLeft', 0.25], ['mouthSmileRight', 0.25]],
  ou: [['mouthPucker', 0.75], ['mouthFunnel', 0.35], ['jawOpen', 0.2]],
  ee: [['jawOpen', 0.35], ['mouthSmileLeft', 0.5], ['mouthSmileRight', 0.5], ['mouthStretchLeft', 0.35], ['mouthStretchRight', 0.35]],
  oh: [['mouthFunnel', 0.65], ['jawOpen', 0.55], ['mouthPucker', 0.2]],
  blink: [['eyeBlinkLeft', 1], ['eyeBlinkRight', 1]],
  blinkLeft: [['eyeBlinkLeft', 1]],
  blinkRight: [['eyeBlinkRight', 1]],
  happy: [['mouthSmileLeft', 0.8], ['mouthSmileRight', 0.8], ['cheekSquintLeft', 0.4], ['cheekSquintRight', 0.4]],
  angry: [['browDownLeft', 0.8], ['browDownRight', 0.8], ['noseSneerLeft', 0.35], ['noseSneerRight', 0.35], ['mouthFrownLeft', 0.35], ['mouthFrownRight', 0.35]],
  sad: [['browInnerUp', 0.65], ['mouthFrownLeft', 0.6], ['mouthFrownRight', 0.6]],
  surprised: [['browInnerUp', 0.55], ['browOuterUpLeft', 0.55], ['browOuterUpRight', 0.55], ['eyeWideLeft', 0.6], ['eyeWideRight', 0.6], ['jawOpen', 0.3]],
  relaxed: [['mouthSmileLeft', 0.3], ['mouthSmileRight', 0.3], ['eyeSquintLeft', 0.2], ['eyeSquintRight', 0.2]],
  lookUp: [['eyeLookUpLeft', 1], ['eyeLookUpRight', 1]],
  lookDown: [['eyeLookDownLeft', 1], ['eyeLookDownRight', 1]],
  lookLeft: [['eyeLookOutLeft', 1], ['eyeLookInRight', 1]],
  lookRight: [['eyeLookInLeft', 1], ['eyeLookOutRight', 1]],
}

interface MorphRef {
  mesh: THREE.Mesh
  index: number
}

function collectMorphMap(root: THREE.Object3D): Map<string, MorphRef[]> {
  const byKey = new Map<string, MorphRef[]>()
  const addRef = (key: string, ref: MorphRef) => {
    if (!key) return
    let list = byKey.get(key)
    if (!list) {
      list = []
      byKey.set(key, list)
    }
    if (!list.some(r => r.mesh === ref.mesh && r.index === ref.index)) {
      list.push(ref)
    }
  }

  root.traverse(obj => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || !mesh.morphTargetDictionary) return
    const dict = mesh.morphTargetDictionary
    const names = Object.keys(dict)
    if (names.length === 0) return
    let maxIndex = -1
    for (const rawName of names) {
      const idx = dict[rawName]
      if (typeof idx === 'number' && idx > maxIndex) maxIndex = idx
    }
    if (maxIndex < 0) return
    if (!mesh.morphTargetInfluences || mesh.morphTargetInfluences.length <= maxIndex) {
      const next = new Array<number>(maxIndex + 1).fill(0)
      if (mesh.morphTargetInfluences) {
        for (let i = 0; i < mesh.morphTargetInfluences.length; i += 1) {
          next[i] = mesh.morphTargetInfluences[i]
        }
      }
      mesh.morphTargetInfluences = next
    }
    for (const rawName of names) {
      const index = dict[rawName]
      if (typeof index !== 'number' || index < 0) continue
      const ref: MorphRef = { mesh, index }
      const rawKey = normalizeMorphKey(rawName)
      addRef(rawKey, ref)
      const expandedKey = normalizeMorphKey(expandSideSuffix(rawName))
      if (expandedKey !== rawKey) addRef(expandedKey, ref)
    }
  })

  return byKey
}

function registerExpressionWithBinds(
  manager: VRMExpressionManager,
  name: string,
  entries: Array<{ refs: MorphRef[]; weight: number }>,
): boolean {
  const expr = new VRMExpression(name)
  // Group refs by (index, weight) so each bind targets all matching primitives cleanly.
  let boundCount = 0
  for (const { refs, weight } of entries) {
    const byIndex = new Map<number, THREE.Mesh[]>()
    for (const ref of refs) {
      let meshes = byIndex.get(ref.index)
      if (!meshes) {
        meshes = []
        byIndex.set(ref.index, meshes)
      }
      meshes.push(ref.mesh)
    }
    for (const [index, primitives] of byIndex.entries()) {
      expr.addBind(new VRMExpressionMorphTargetBind({ primitives, index, weight }))
      boundCount += 1
    }
  }
  if (boundCount === 0) return false
  manager.registerExpression(expr)
  return true
}

/**
 * Scan a cloned GLB scene's mesh `morphTargetDictionary` entries and build a real
 * `VRMExpressionManager` binding:
 * - All detected ARKit 52 blendshapes (by canonical ARKit camelCase name)
 * - All detected Oculus / OVR visemes (`viseme_aa`, `viseme_E`, `viseme_I`, `viseme_O`, `viseme_U`, etc.)
 * - All standard VRM 1.0 preset expressions (`aa/ih/ou/ee/oh`, `blink/blinkLeft/blinkRight`,
 *   `happy/angry/sad/surprised/relaxed`, `lookUp/lookDown/lookLeft/lookRight`), preferring direct
 *   Oculus/VRM morphs and synthesizing from ARKit 52 recipes when absent.
 *
 * Returns `null` when the GLB has no recognized facial morph targets (e.g. static Tripo GLBs).
 */
interface SerializedLockerExpression {
  name: string
  isBinary?: boolean
  overrideBlink?: 'none' | 'block' | 'blend'
  overrideLookAt?: 'none' | 'block' | 'blend'
  overrideMouth?: 'none' | 'block' | 'blend'
  binds: Array<{ meshIds: number[]; index: number; weight: number }>
}

function findSerializedLockerExpressions(root: THREE.Object3D): SerializedLockerExpression[] | null {
  let found: SerializedLockerExpression[] | null = null
  const inspect = (obj: THREE.Object3D) => {
    if (found) return
    const raw = (obj.userData as { oasisLockerExpressions?: unknown } | undefined)?.oasisLockerExpressions
    if (Array.isArray(raw) && raw.length > 0) {
      found = raw as SerializedLockerExpression[]
    }
  }
  inspect(root)
  if (!found) root.traverse(inspect)
  return found
}

export function buildGLBExpressionManager(root: THREE.Object3D): VRMExpressionManager | null {
  const manager = new VRMExpressionManager()
  let registered = 0
  const exactRegisteredNames = new Set<string>()

  // 0. Restore exact multi-bind VRM expressions exported by Avatar Locker (preserving fractional
  //    weights like Cyberpal's `happy` [0.452, 1.0], `isBinary`, and `override*` flags).
  const serialized = findSerializedLockerExpressions(root)
  if (serialized) {
    const meshById = new Map<number, THREE.Mesh>()
    root.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      const id = (obj.userData as { oasisLockerMeshId?: unknown } | undefined)?.oasisLockerMeshId
      if (typeof id === 'number' && Number.isInteger(id)) {
        meshById.set(id, mesh)
      }
    })
    for (const item of serialized) {
      if (!item || typeof item.name !== 'string' || !Array.isArray(item.binds)) continue
      const expr = new VRMExpression(item.name)
      if (typeof item.isBinary === 'boolean') expr.isBinary = item.isBinary
      if (item.overrideBlink === 'none' || item.overrideBlink === 'block' || item.overrideBlink === 'blend') {
        expr.overrideBlink = item.overrideBlink
      }
      if (item.overrideLookAt === 'none' || item.overrideLookAt === 'block' || item.overrideLookAt === 'blend') {
        expr.overrideLookAt = item.overrideLookAt
      }
      if (item.overrideMouth === 'none' || item.overrideMouth === 'block' || item.overrideMouth === 'blend') {
        expr.overrideMouth = item.overrideMouth
      }
      let added = 0
      for (const bind of item.binds) {
        if (!bind || !Array.isArray(bind.meshIds) || typeof bind.index !== 'number' || typeof bind.weight !== 'number') continue
        const primitives: THREE.Mesh[] = []
        for (const id of bind.meshIds) {
          const m = meshById.get(id)
          if (m && m.morphTargetInfluences && bind.index >= 0 && bind.index < m.morphTargetInfluences.length) {
            primitives.push(m)
          }
        }
        if (primitives.length === 0) continue
        expr.addBind(new VRMExpressionMorphTargetBind({ primitives, index: bind.index, weight: bind.weight }))
        added += 1
      }
      if (added > 0) {
        manager.registerExpression(expr)
        exactRegisteredNames.add(item.name)
        registered += 1
      }
    }
  }

  const morphs = collectMorphMap(root)
  if (morphs.size === 0) return registered > 0 ? manager : null

  // 1. Register direct ARKit 52 custom expressions by canonical camelCase name.
  const arkitRefs = new Map<ArkitBlendshapeName, MorphRef[]>()
  for (const [key, arkitName] of ARKIT_KEY_MAP.entries()) {
    const refs = morphs.get(key)
    if (!refs || refs.length === 0) continue
    arkitRefs.set(arkitName, refs)
    if (!exactRegisteredNames.has(arkitName) && registerExpressionWithBinds(manager, arkitName, [{ refs, weight: 1 }])) {
      registered += 1
    }
  }

  // 2. Register direct Oculus / OVR viseme custom expressions.
  const oculusSeen = new Set<OculusVisemeName>()
  for (const [aliasKey, oculusName] of OCULUS_KEY_ALIASES.entries()) {
    if (oculusSeen.has(oculusName)) continue
    const refs = morphs.get(aliasKey)
    if (!refs || refs.length === 0) continue
    oculusSeen.add(oculusName)
    if (!exactRegisteredNames.has(oculusName) && registerExpressionWithBinds(manager, oculusName, [{ refs, weight: 1 }])) {
      registered += 1
    }
  }

  // 3. Register VRM 1.0 preset expressions (direct alias match first, else ARKit 52 recipe).
  const presetNames = Object.keys(ARKIT_PRESET_RECIPES)
  const directPresetRefs = new Map<string, MorphRef[]>()
  for (const preset of presetNames) {
    const directAliases = DIRECT_PRESET_ALIASES[preset]
    if (!directAliases) continue
    for (const alias of directAliases) {
      const found = morphs.get(alias)
      if (found && found.length > 0) {
        directPresetRefs.set(preset, found)
        break
      }
    }
  }

  for (const preset of presetNames) {
    if (exactRegisteredNames.has(preset)) continue
    const directRefs = directPresetRefs.get(preset)
    if (directRefs) {
      if (registerExpressionWithBinds(manager, preset, [{ refs: directRefs, weight: 1 }])) {
        registered += 1
      }
      continue
    }

    // If combined `blink` is absent, synthesize it from split `blinkLeft`/`blinkRight`
    // (covering both VRM `blink_l`/`blink_r` and ARKit `eyeBlinkLeft`/`eyeBlinkRight`).
    if (preset === 'blink') {
      const splitEntries: Array<{ refs: MorphRef[]; weight: number }> = []
      const leftRefs = directPresetRefs.get('blinkLeft') ?? arkitRefs.get('eyeBlinkLeft')
      const rightRefs = directPresetRefs.get('blinkRight') ?? arkitRefs.get('eyeBlinkRight')
      if (leftRefs && leftRefs.length > 0) splitEntries.push({ refs: leftRefs, weight: 1 })
      if (rightRefs && rightRefs.length > 0) splitEntries.push({ refs: rightRefs, weight: 1 })
      if (splitEntries.length > 0 && registerExpressionWithBinds(manager, 'blink', splitEntries)) {
        registered += 1
      }
      continue
    }

    const recipe = ARKIT_PRESET_RECIPES[preset]
    const entries: Array<{ refs: MorphRef[]; weight: number }> = []
    for (const [arkitName, weight] of recipe) {
      const refs = arkitRefs.get(arkitName)
      if (refs && refs.length > 0) {
        entries.push({ refs, weight })
      }
    }
    if (entries.length > 0 && registerExpressionWithBinds(manager, preset, entries)) {
      registered += 1
    }
  }

  return registered > 0 ? manager : null
}

/**
 * Construct a real `VRMLookAt` backed by `VRMLookAtExpressionApplier` when an adapted GLB's
 * `VRMExpressionManager` has eye-gaze expressions (`lookUp/lookDown/lookLeft/lookRight`).
 */
export function buildGLBLookAt(
  humanoid: VRMHumanoid,
  expressionManager: VRMExpressionManager | null,
): VRMLookAt | null {
  if (!expressionManager) return null
  const map = expressionManager.expressionMap
  const hasAnyGaze = Boolean(map.lookUp || map.lookDown || map.lookLeft || map.lookRight)
  if (!hasAnyGaze) return null

  const applier = new VRMLookAtExpressionApplier(
    expressionManager,
    new VRMLookAtRangeMap(30, 0.85),
    new VRMLookAtRangeMap(30, 0.85),
    new VRMLookAtRangeMap(20, 0.75),
    new VRMLookAtRangeMap(20, 0.75),
  )
  return new VRMLookAt(humanoid, applier)
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. LAYERED ARKIT MOUTH MORPHS ON TOP OF VRM 5-VOWEL LIP-SYNC
// ═══════════════════════════════════════════════════════════════════════════

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0
  return v < 0 ? 0 : v > 1 ? 1 : v
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. SAFE NON-OVERLAPPING LIVING FACE APPLICATION
// ═══════════════════════════════════════════════════════════════════════════

export interface LivingFaceExpressionManagerLike {
  expressionMap?: Record<string, unknown>
  setValue: (name: string, value: number) => void
  getValue?: (name: string) => number | null
}

export const LIVING_EXPRESSION_ALIASES = {
  blink: ['blink'],
  blinkLeft: ['blinkLeft', 'blink_l'],
  blinkRight: ['blinkRight', 'blink_r'],
  aa: ['aa', 'a'],
  ih: ['ih', 'i'],
  ou: ['ou', 'u'],
  ee: ['ee', 'e'],
  oh: ['oh', 'o'],
  happy: ['happy', 'joy', 'fun'],
  angry: ['angry'],
  sad: ['sad', 'sorrow'],
  surprised: ['surprised'],
  relaxed: ['relaxed', 'fun'],
} as const

const OCULUS_CONSONANT_FIELDS: ReadonlyArray<readonly [keyof ExtraMouthWeights, OculusVisemeName]> = [
  ['pp', 'viseme_PP'],
  ['ff', 'viseme_FF'],
  ['th', 'viseme_TH'],
  ['dd', 'viseme_DD'],
  ['kk', 'viseme_kk'],
  ['ch', 'viseme_CH'],
  ['ss', 'viseme_SS'],
  ['nn', 'viseme_nn'],
  ['rr', 'viseme_RR'],
]

export interface LivingFaceMoodWeights {
  happy: number
  angry: number
  sad: number
  surprised: number
  relaxed: number
  /** Optional override for blink (e.g. knocked down eyes shut). */
  blinkOverride?: number
  /** Optional subtle ARKit brow/squint nuance (only applied if expression exists & non-overlapping). */
  arkitAccent?: Partial<Record<ArkitBlendshapeName, number>>
}

const ARKIT_ACCENT_KEYS: readonly ArkitBlendshapeName[] = [
  'browDownLeft',
  'browDownRight',
  'browInnerUp',
  'browOuterUpLeft',
  'browOuterUpRight',
  'eyeSquintLeft',
  'eyeSquintRight',
]

interface MorphBindInfo {
  key: string
  weight: number
}

interface OverrideMouthInfo {
  name: string
  mode: 'block' | 'blend'
}

/**
 * Per-manager cached lookup table built from a SINGLE read of `expr.expressionMap`.
 * `@pixiv/three-vrm`'s `expressionMap` getter allocates a shallow clone on every access, so
 * pre-resolving every alias, split-blink target, Oculus consonant, ARKit layer, overrideMouth
 * rule, and morph target bind once per manager reduces steady-state `expressionMap` reads to
 * zero per frame.
 */
interface ExpressionPlan {
  bindsByName: Map<string, readonly MorphBindInfo[]>
  /** Canonical sorted target-key signature for each expression's bound morph set (1 or N primitives). */
  bindSetSigByName: Map<string, string>
  /** Expressions whose `isBinary` flag is true (outputWeight is `weight > 0.5 ? 1 : 0`). */
  isBinarySet: Set<string>
  /** Expressions managed (written every frame) by `applyLivingFaceFrame`; never read from prior-frame `getValue()`. */
  managedNames: Set<string>
  overrideMouthList: readonly OverrideMouthInfo[]
  overrideMouthSet: Set<string>
  blinkTargets: readonly string[]
  aaTarget: string | null
  ihTarget: string | null
  ouTarget: string | null
  eeTarget: string | null
  ohTarget: string | null
  vowelTargetSet: Set<string>
  happyTarget: string | null
  angryTarget: string | null
  sadTarget: string | null
  surprisedTarget: string | null
  relaxedTarget: string | null
  oculusConsonants: ReadonlyArray<readonly [keyof ExtraMouthWeights, OculusVisemeName]>
  arkitMouthNames: readonly ArkitMouthLayerName[]
  arkitAccentNames: readonly ArkitBlendshapeName[]
}

const expressionPlanCache = new WeakMap<object, ExpressionPlan>()
const _activeTargets = new Set<string>()
const _resolvedWeights = new Map<string, number>()
const _targetBudget = new Map<string, number>()
const _mouthCandidates = new Map<string, number>()
const _mouthRawWeights = new Map<string, number>()
const _arkitCandidates = new Map<string, number>()
const _arkitRawWeights = new Map<string, number>()
const _projectedBinaryMouth = new Map<string, number>()
const _projectedNonBinaryMouth = new Map<string, number>()
const _bindSetWinner = new Map<string, { name: string; contrib: number }>()
const _writtenValues = new Map<string, number>()
const _binaryContributors: Array<{ name: string; rawWeight: number; contrib: number }> = []

function morphBindsForExpression(exprObj: unknown): MorphBindInfo[] {
  const binds = (exprObj as { binds?: Array<{ primitives?: THREE.Mesh[]; index?: number; weight?: number }> } | null)?.binds
  if (!Array.isArray(binds)) return []
  const out: MorphBindInfo[] = []
  for (const b of binds) {
    if (!Array.isArray(b.primitives) || typeof b.index !== 'number') continue
    const weight = typeof b.weight === 'number' && Number.isFinite(b.weight) ? b.weight : 1
    for (const mesh of b.primitives) {
      out.push({ key: `${mesh.uuid}:${b.index}`, weight })
    }
  }
  return out
}

function resolveFromMap(
  map: Record<string, unknown> | undefined,
  aliases: readonly string[],
): string | null {
  if (!map) return aliases[0] ?? null
  for (const name of aliases) {
    if (Object.prototype.hasOwnProperty.call(map, name)) return name
  }
  return null
}

function getExpressionPlan(expr: LivingFaceExpressionManagerLike): ExpressionPlan {
  const cached = expressionPlanCache.get(expr)
  if (cached) return cached

  // Single read of `expr.expressionMap` for the entire lifetime of this expression manager.
  const map = expr.expressionMap
  const bindsByName = new Map<string, readonly MorphBindInfo[]>()
  const bindSetSigByName = new Map<string, string>()
  const isBinarySet = new Set<string>()
  const overrideMouthList: OverrideMouthInfo[] = []
  if (map) {
    for (const name of Object.keys(map)) {
      const exprObj = map[name] as {
        binds?: Array<{ primitives?: THREE.Mesh[]; index?: number; weight?: number }>
        overrideMouth?: string
        isBinary?: boolean
      } | null
      const binds = morphBindsForExpression(exprObj)
      if (binds.length > 0) {
        bindsByName.set(name, binds)
        const uniqueKeys = Array.from(new Set(binds.map(b => b.key))).sort()
        bindSetSigByName.set(name, uniqueKeys.join('|'))
      }
      if (exprObj?.isBinary === true) isBinarySet.add(name)
      const om = exprObj?.overrideMouth
      if (om === 'block' || om === 'blend') {
        overrideMouthList.push({ name, mode: om })
      }
    }
  }

  const combinedBlink = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.blink)
  const blinkTargets: string[] = []
  if (combinedBlink) {
    blinkTargets.push(combinedBlink)
  } else {
    const left = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.blinkLeft)
    const right = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.blinkRight)
    if (left) blinkTargets.push(left)
    if (right && right !== left) blinkTargets.push(right)
  }

  const aaTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.aa)
  const ihTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.ih)
  const ouTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.ou)
  const eeTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.ee)
  const ohTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.oh)
  const vowelTargetSet = new Set<string>()
  if (aaTarget) vowelTargetSet.add(aaTarget)
  if (ihTarget) vowelTargetSet.add(ihTarget)
  if (ouTarget) vowelTargetSet.add(ouTarget)
  if (eeTarget) vowelTargetSet.add(eeTarget)
  if (ohTarget) vowelTargetSet.add(ohTarget)

  const oculusConsonants: Array<readonly [keyof ExtraMouthWeights, OculusVisemeName]> = []
  const arkitMouthNames: ArkitMouthLayerName[] = []
  const arkitAccentNames: ArkitBlendshapeName[] = []
  if (map) {
    for (const pair of OCULUS_CONSONANT_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(map, pair[1])) oculusConsonants.push(pair)
    }
    for (const name of ARKIT_MOUTH_LAYER_NAMES) {
      if (Object.prototype.hasOwnProperty.call(map, name)) arkitMouthNames.push(name)
    }
    for (const name of ARKIT_ACCENT_KEYS) {
      if (Object.prototype.hasOwnProperty.call(map, name)) arkitAccentNames.push(name)
    }
  }

  const happyTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.happy)
  const angryTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.angry)
  const sadTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.sad)
  const surprisedTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.surprised)
  const relaxedTarget = resolveFromMap(map, LIVING_EXPRESSION_ALIASES.relaxed)

  const managedNames = new Set<string>()
  for (const name of blinkTargets) managedNames.add(name)
  for (const name of vowelTargetSet) managedNames.add(name)
  if (happyTarget) managedNames.add(happyTarget)
  if (angryTarget) managedNames.add(angryTarget)
  if (sadTarget) managedNames.add(sadTarget)
  if (surprisedTarget) managedNames.add(surprisedTarget)
  if (relaxedTarget) managedNames.add(relaxedTarget)
  for (const [, visemeName] of oculusConsonants) managedNames.add(visemeName)
  for (const name of arkitMouthNames) managedNames.add(name)
  for (const name of arkitAccentNames) managedNames.add(name)

  const overrideMouthSet = new Set<string>()
  for (const item of overrideMouthList) overrideMouthSet.add(item.name)

  const plan: ExpressionPlan = {
    bindsByName,
    bindSetSigByName,
    isBinarySet,
    managedNames,
    overrideMouthList,
    overrideMouthSet,
    blinkTargets,
    aaTarget,
    ihTarget,
    ouTarget,
    eeTarget,
    ohTarget,
    vowelTargetSet,
    happyTarget,
    angryTarget,
    sadTarget,
    surprisedTarget,
    relaxedTarget,
    oculusConsonants,
    arkitMouthNames,
    arkitAccentNames,
  }
  expressionPlanCache.set(expr, plan)
  return plan
}

export function setLivingExpressionAlias(
  expr: LivingFaceExpressionManagerLike,
  aliases: readonly string[],
  value: number,
): void {
  const target = resolveFromMap(expr.expressionMap, aliases)
  if (!target) return
  expr.setValue(target, clamp01(value))
}

function recordWeight(map: Map<string, number>, target: string | null, value: number): void {
  if (!target) return
  const clamped = clamp01(value)
  const prev = map.get(target)
  map.set(target, prev === undefined ? clamped : Math.max(prev, clamped))
}

/** Mirror `@pixiv/three-vrm`'s exact `VRMExpression.outputWeight` getter (`isBinary ? (w > 0.5 ? 1 : 0) : w`). */
function expressionOutputWeight(plan: ExpressionPlan, name: string, rawWeight: number): number {
  const clamped = clamp01(rawWeight)
  if (plan.isBinarySet.has(name)) {
    return clamped > 0.5 ? 1 : 0
  }
  return clamped
}

/**
 * Mirror `@pixiv/three-vrm`'s exact `VRMExpression.applyWeight({ multiplier })`:
 * binary expressions discard any fractional multiplied output (`< 1` becomes `0`).
 */
function actualAppliedWeight(
  plan: ExpressionPlan,
  name: string,
  rawWeight: number,
  multiplier = 1,
): number {
  let actual = expressionOutputWeight(plan, name, rawWeight) * multiplier
  if (plan.isBinarySet.has(name) && actual < 1) {
    actual = 0
  }
  return actual
}

function commitExpressionValue(
  expr: LivingFaceExpressionManagerLike,
  plan: ExpressionPlan,
  name: string,
  value: number,
  effectiveScale = 1,
): void {
  const clamped = clamp01(value)
  expr.setValue(name, clamped)
  _writtenValues.set(name, clamped)
  const effective = actualAppliedWeight(plan, name, clamped, effectiveScale)
  if (effective > 0.001) {
    const binds = plan.bindsByName.get(name)
    if (binds) {
      for (let i = 0; i < binds.length; i += 1) {
        const b = binds[i]
        _activeTargets.add(b.key)
        if (b.weight > 0) {
          _targetBudget.set(b.key, (_targetBudget.get(b.key) ?? 0) + effective * b.weight)
        }
      }
    }
  }
}

/**
 * Mirror `@pixiv/three-vrm`'s `VRMExpressionManager._calculateWeightMultipliers().mouth` using
 * exact binary-aware `outputWeight` from ONLY the current frame's values (never reading stale
 * prior-frame values for expressions managed by `applyLivingFaceFrame`). Only unmanaged external
 * expressions fall back to `expr.getValue()`.
 */
function computeMouthOverrideMultiplier(
  expr: LivingFaceExpressionManagerLike,
  plan: ExpressionPlan,
  pendingMouth?: Map<string, number>,
  pendingArkit?: Map<string, number>,
  excludeName?: string,
): number {
  let mult = 1
  for (let i = 0; i < plan.overrideMouthList.length; i += 1) {
    const item = plan.overrideMouthList[i]
    if (excludeName && item.name === excludeName) continue
    let rawWeight: number
    if (pendingArkit && pendingArkit.has(item.name)) {
      rawWeight = pendingArkit.get(item.name) ?? 0
    } else if (pendingMouth && pendingMouth.has(item.name)) {
      rawWeight = pendingMouth.get(item.name) ?? 0
    } else if (_writtenValues.has(item.name)) {
      rawWeight = _writtenValues.get(item.name) ?? 0
    } else if (plan.managedNames.has(item.name)) {
      // Managed expression not active in this scope -> 0, never read stale prior-frame value.
      rawWeight = 0
    } else {
      rawWeight = expr.getValue ? (expr.getValue(item.name) ?? 0) : 0
    }
    const outW = expressionOutputWeight(plan, item.name, rawWeight)
    if (outW <= 0) continue
    if (item.mode === 'block') return 0
    mult -= outW
  }
  return mult < 0 ? 0 : mult
}

function capWeightToBudget(
  plan: ExpressionPlan,
  name: string,
  desired: number,
  multiplier = 1,
): number {
  const clamped = clamp01(desired)
  if (clamped <= 0) return 0
  const binds = plan.bindsByName.get(name)
  if (!binds) return clamped
  const isBinary = plan.isBinarySet.has(name)
  if (isBinary) {
    const actual = actualAppliedWeight(plan, name, clamped, multiplier)
    if (actual <= 0) return 0
    for (let i = 0; i < binds.length; i += 1) {
      const b = binds[i]
      if (b.weight <= 0) continue
      const used = _targetBudget.get(b.key) ?? 0
      if (used + actual * b.weight > 1 + 1e-6) return 0
    }
    return clamped
  }
  let allowed = clamped
  for (let i = 0; i < binds.length; i += 1) {
    const b = binds[i]
    if (b.weight <= 0) continue
    const used = _targetBudget.get(b.key) ?? 0
    const avail = Math.max(0, 1 - used)
    const maxForBind = multiplier > 1e-6 ? avail / (b.weight * multiplier) : 1
    if (maxForBind < allowed) allowed = maxForBind
  }
  return clamp01(allowed)
}

function expressionTouchesAnyTarget(
  plan: ExpressionPlan,
  name: string,
): boolean {
  if (_activeTargets.size === 0) return false
  const binds = plan.bindsByName.get(name)
  if (!binds) return false
  for (let i = 0; i < binds.length; i += 1) {
    if (_activeTargets.has(binds[i].key)) return true
  }
  return false
}

/**
 * Deduplicate and budget VRM vowels + Oculus consonants in ONE monotone pass using the
 * maximum possible native mouth multiplier `upperBoundMult` (computed from fixed non-mouth
 * expressions: emotions, blinks, and unmanaged externals).
 *
 * Because mouth expressions can only reduce the native multiplier (`finalMult <= upperBoundMult`),
 * reserving budget at `upperBoundMult` guarantees that NO morph target can ever exceed `1.0`
 * under the real `VRMExpressionManager.update()`, regardless of non-monotone self-attenuation
 * like `aa * (1 - aa)` — with zero fixed-iteration dependency.
 *
 * Does NOT commit to `expr` yet so any surviving custom ARKit `overrideMouth` can still
 * attenuate non-self custom consonants before final write.
 */
function budgetMouthCandidatesAtUpperBound(
  plan: ExpressionPlan,
  upperBoundMult: number,
): void {
  // Pass 1: deduplicate mouth candidates sharing the exact same bind-target set (1 or N primitives)
  _bindSetWinner.clear()
  for (const [name, weight] of _mouthCandidates.entries()) {
    const mult = plan.vowelTargetSet.has(name) ? upperBoundMult : 1
    const effective = actualAppliedWeight(plan, name, weight, mult)
    if (effective <= 0.001) continue
    const sig = plan.bindSetSigByName.get(name)
    const binds = plan.bindsByName.get(name)
    if (!sig || !binds || binds.length === 0) continue
    let maxBindW = 0
    for (let i = 0; i < binds.length; i += 1) {
      if (binds[i].weight > maxBindW) maxBindW = binds[i].weight
    }
    if (maxBindW <= 0) continue
    const contrib = effective * maxBindW
    const existing = _bindSetWinner.get(sig)
    if (!existing) {
      _bindSetWinner.set(sig, { name, contrib })
    } else if (contrib > existing.contrib) {
      _mouthCandidates.set(existing.name, 0)
      _bindSetWinner.set(sig, { name, contrib })
    } else {
      _mouthCandidates.set(name, 0)
    }
  }

  // Pass 2: resolve over-budget binary mouth contributors using exact effective `actualAppliedWeight`
  // at `upperBoundMult` (if `upperBoundMult < 1`, binary vowels already contribute 0 in native applyWeight).
  _projectedBinaryMouth.clear()
  for (const [name, weight] of _mouthCandidates.entries()) {
    if (!plan.isBinarySet.has(name)) continue
    const mult = plan.vowelTargetSet.has(name) ? upperBoundMult : 1
    const effective = actualAppliedWeight(plan, name, weight, mult)
    if (effective <= 0.001) continue
    const binds = plan.bindsByName.get(name)
    if (!binds) continue
    for (let i = 0; i < binds.length; i += 1) {
      const b = binds[i]
      if (b.weight <= 0) continue
      _projectedBinaryMouth.set(b.key, (_projectedBinaryMouth.get(b.key) ?? 0) + effective * b.weight)
    }
  }

  for (const [key, binSum] of _projectedBinaryMouth.entries()) {
    const avail = Math.max(0, 1 - (_targetBudget.get(key) ?? 0))
    if (binSum <= avail + 1e-6) continue
    _binaryContributors.length = 0
    for (const [name, weight] of _mouthCandidates.entries()) {
      if (!plan.isBinarySet.has(name)) continue
      const mult = plan.vowelTargetSet.has(name) ? upperBoundMult : 1
      const effective = actualAppliedWeight(plan, name, weight, mult)
      if (effective <= 0.001) continue
      const binds = plan.bindsByName.get(name)
      if (!binds) continue
      let targetW = 0
      for (let i = 0; i < binds.length; i += 1) {
        if (binds[i].key === key && binds[i].weight > 0) targetW += effective * binds[i].weight
      }
      if (targetW > 0) _binaryContributors.push({ name, rawWeight: weight, contrib: targetW })
    }
    _binaryContributors.sort((a, b) => b.rawWeight - a.rawWeight || b.contrib - a.contrib)
    let used = 0
    for (let i = 0; i < _binaryContributors.length; i += 1) {
      const item = _binaryContributors[i]
      if (used + item.contrib <= avail + 1e-6) {
        used += item.contrib
      } else {
        _mouthCandidates.set(item.name, 0)
      }
    }
  }

  // Pass 3: compute surviving binary + non-binary upper-bound projections and scale non-binary
  // mouth candidates smoothly into the remaining `[0, 1]` morph budget.
  _projectedBinaryMouth.clear()
  _projectedNonBinaryMouth.clear()
  for (const [name, weight] of _mouthCandidates.entries()) {
    const mult = plan.vowelTargetSet.has(name) ? upperBoundMult : 1
    const effective = actualAppliedWeight(plan, name, weight, mult)
    if (effective <= 0.001) continue
    const binds = plan.bindsByName.get(name)
    if (!binds) continue
    const bucket = plan.isBinarySet.has(name) ? _projectedBinaryMouth : _projectedNonBinaryMouth
    for (let i = 0; i < binds.length; i += 1) {
      const b = binds[i]
      if (b.weight <= 0) continue
      bucket.set(b.key, (bucket.get(b.key) ?? 0) + effective * b.weight)
    }
  }

  for (const [name, rawWeight] of _mouthCandidates.entries()) {
    if (rawWeight <= 0.001 || plan.isBinarySet.has(name)) continue
    const binds = plan.bindsByName.get(name)
    if (!binds) continue
    let scale = 1
    for (let i = 0; i < binds.length; i += 1) {
      const b = binds[i]
      if (b.weight <= 0) continue
      const nonBinSum = _projectedNonBinaryMouth.get(b.key) ?? 0
      if (nonBinSum <= 1e-6) continue
      const binUsed = _projectedBinaryMouth.get(b.key) ?? 0
      const avail = Math.max(0, 1 - (_targetBudget.get(b.key) ?? 0) - binUsed)
      if (nonBinSum > avail) {
        const ratio = avail / nonBinSum
        if (ratio < scale) scale = ratio
      }
    }
    if (scale < 1) _mouthCandidates.set(name, rawWeight * scale)
  }

  // Reserve morph targets & upper-bound budget only AFTER post-dedup cross-mouth override
  // resolution (done in caller) so any consonant suppressed to 0 doesn't falsely reserve budget.
}

export interface LivingFaceOverrides {
  happy?: number
  angry?: number
  sad?: number
  surprised?: number
  relaxed?: number
  aa?: number
  ih?: number
  ou?: number
  ee?: number
  oh?: number
}

/**
 * Apply one frame of living facial animation to any VRM or adapted GLB `VRMExpressionManager`:
 * - Blink (combined `blink` or BOTH split eyes `blinkLeft`/`blinkRight`, `blink_l`/`blink_r`)
 * - 5 VRM visemes + available Oculus consonants (`viseme_PP/FF/...`) + non-overlapping layered ARKit mouth morphs
 * - Preserves native `overrideMouth` (`block` / `blend`) on custom mouth expressions and caps overlapping
 *   morph targets so no bound morph influence sums past 1.0
 * - Dynamic mood weights (or Joystick `overrides` taking full priority when provided)
 *
 * Steady-state calls perform zero `expr.expressionMap` reads and zero heap allocations.
 */
export function applyLivingFaceFrame(
  expr: LivingFaceExpressionManagerLike,
  options: {
    blink: number
    lipState?: LipSyncState | null
    extraMouth?: ExtraMouthWeights | Partial<MouthShapeWeights> | null
    mood?: LivingFaceMoodWeights | null
    overrides?: LivingFaceOverrides | null
  },
): void {
  const { blink, lipState, extraMouth, mood, overrides } = options
  const plan = getExpressionPlan(expr)
  _activeTargets.clear()
  _resolvedWeights.clear()
  _targetBudget.clear()
  _mouthCandidates.clear()
  _mouthRawWeights.clear()
  _arkitCandidates.clear()
  _arkitRawWeights.clear()
  _writtenValues.clear()

  const blinkValue = clamp01(mood?.blinkOverride !== undefined ? Math.max(blink, mood.blinkOverride) : blink)
  for (let i = 0; i < plan.blinkTargets.length; i += 1) {
    const name = plan.blinkTargets[i]
    expr.setValue(name, blinkValue)
    _writtenValues.set(name, blinkValue)
  }

  const hasLip = Boolean(
    lipState && (
      lipState.aa > 0.01 || lipState.ih > 0.01 || lipState.ou > 0.01 || lipState.ee > 0.01 || lipState.oh > 0.01
    ),
  ) || Boolean(
    extraMouth && (
      (extraMouth.pp ?? 0) > 0.01
      || (extraMouth.ff ?? 0) > 0.01
      || (extraMouth.th ?? 0) > 0.01
      || (extraMouth.dd ?? 0) > 0.01
      || (extraMouth.kk ?? 0) > 0.01
      || (extraMouth.ch ?? 0) > 0.01
      || (extraMouth.ss ?? 0) > 0.01
      || (extraMouth.nn ?? 0) > 0.01
      || (extraMouth.rr ?? 0) > 0.01
      || (extraMouth.aa ?? 0) > 0.01
      || (extraMouth.ih ?? 0) > 0.01
      || (extraMouth.ou ?? 0) > 0.01
      || (extraMouth.ee ?? 0) > 0.01
      || (extraMouth.oh ?? 0) > 0.01
    ),
  )

  const hasOverrides = Boolean(
    overrides && (
      overrides.happy != null
      || overrides.angry != null
      || overrides.sad != null
      || overrides.surprised != null
      || overrides.relaxed != null
      || overrides.aa != null
      || overrides.ih != null
      || overrides.ou != null
      || overrides.ee != null
      || overrides.oh != null
    ),
  )

  // 1. Emotions first so active mood morph targets and native `overrideMouth` multipliers are known.
  if (hasOverrides && overrides) {
    recordWeight(_resolvedWeights, plan.happyTarget, overrides.happy ?? 0)
    recordWeight(_resolvedWeights, plan.angryTarget, overrides.angry ?? 0)
    recordWeight(_resolvedWeights, plan.sadTarget, overrides.sad ?? 0)
    recordWeight(_resolvedWeights, plan.surprisedTarget, overrides.surprised ?? 0)
    recordWeight(_resolvedWeights, plan.relaxedTarget, overrides.relaxed ?? 0)
    for (const [name, value] of _resolvedWeights.entries()) {
      commitExpressionValue(expr, plan, name, value)
    }
    _resolvedWeights.clear()
  } else if (mood) {
    const speechDamp = hasLip ? 0.55 : 1
    recordWeight(_resolvedWeights, plan.happyTarget, mood.happy * speechDamp)
    recordWeight(_resolvedWeights, plan.angryTarget, mood.angry)
    recordWeight(_resolvedWeights, plan.sadTarget, mood.sad)
    recordWeight(_resolvedWeights, plan.surprisedTarget, mood.surprised)
    recordWeight(_resolvedWeights, plan.relaxedTarget, mood.relaxed * speechDamp)
    for (const [name, value] of _resolvedWeights.entries()) {
      commitExpressionValue(expr, plan, name, value)
    }
    _resolvedWeights.clear()
  }

  // Maximum possible native mouth multiplier given fixed non-mouth expressions (emotions, blinks,
  // unmanaged externals). Every mouth expression can only reduce this multiplier further.
  const nonMouthMult = computeMouthOverrideMultiplier(expr, plan)

  // 2. Mouth visemes + available Oculus consonants + non-overlapping layered ARKit mouth morphs.
  // Budget all mouth candidates at `nonMouthMult` (single monotone pass -> guaranteed <= 1.0 under
  // any final multiplier), then apply cross-mouth `overrideMouth` across all custom mouth expressions
  // (both Oculus consonants and ARKit mouth morphs) before final commit so a custom ARKit
  // `overrideMouth='block'` (e.g. `jawOpen`) cleanly suppresses separate consonants and ARKit layers.
  if (hasLip) {
    const aa = clamp01(lipState?.aa ?? extraMouth?.aa ?? 0)
    const ih = clamp01(lipState?.ih ?? extraMouth?.ih ?? 0)
    const ou = clamp01(lipState?.ou ?? extraMouth?.ou ?? 0)
    const ee = clamp01(lipState?.ee ?? extraMouth?.ee ?? 0)
    const oh = clamp01(lipState?.oh ?? extraMouth?.oh ?? 0)
    recordWeight(_mouthCandidates, plan.aaTarget, aa)
    recordWeight(_mouthCandidates, plan.ihTarget, ih)
    recordWeight(_mouthCandidates, plan.ouTarget, ou)
    recordWeight(_mouthCandidates, plan.eeTarget, ee)
    recordWeight(_mouthCandidates, plan.ohTarget, oh)

    for (let i = 0; i < plan.oculusConsonants.length; i += 1) {
      const [field, visemeName] = plan.oculusConsonants[i]
      const raw = clamp01(extraMouth?.[field] ?? 0)
      _mouthRawWeights.set(visemeName, raw)
      // Keep raw consonant intent (capped only by fixed `nonMouthMult`) through dedup & budgeting
      // so a consonant is not prematurely zeroed by a vowel blocker that loses dedup.
      recordWeight(_mouthCandidates, visemeName, clamp01(raw * nonMouthMult))
    }

    // Single-pass upper-bound dedup & budget for VRM vowels + Oculus consonants
    budgetMouthCandidatesAtUpperBound(plan, nonMouthMult)

    // Apply post-dedup cross-mouth `overrideMouth` (excluding self) to surviving custom consonants.
    // Can only decrease budgeted weights, preserving the upper-bound `<= 1.0` guarantee while
    // recovering consonants whenever a losing blocker was removed during dedup.
    for (let i = 0; i < plan.oculusConsonants.length; i += 1) {
      const [, visemeName] = plan.oculusConsonants[i]
      const budgeted = _mouthCandidates.get(visemeName) ?? 0
      if (budgeted <= 0.001) continue
      const raw = _mouthRawWeights.get(visemeName) ?? budgeted
      const mult = computeMouthOverrideMultiplier(expr, plan, _mouthCandidates, undefined, visemeName)
      _mouthCandidates.set(visemeName, Math.min(budgeted, clamp01(raw * mult)))
    }

    // Reserve morph targets & upper-bound budget used by surviving vowels + Oculus consonants
    for (const [name, weight] of _mouthCandidates.entries()) {
      const mult = plan.vowelTargetSet.has(name) ? nonMouthMult : 1
      const effective = actualAppliedWeight(plan, name, weight, mult)
      if (effective <= 0.001) continue
      const binds = plan.bindsByName.get(name)
      if (!binds) continue
      for (let i = 0; i < binds.length; i += 1) {
        const b = binds[i]
        _activeTargets.add(b.key)
        if (b.weight > 0) {
          _targetBudget.set(b.key, (_targetBudget.get(b.key) ?? 0) + effective * b.weight)
        }
      }
    }

    // Compute candidate non-overlapping layered ARKit mouth morphs using the post-budget vowel/consonant
    // override state (so an active vowel/consonant `overrideMouth='block'` suppresses ARKit layers cleanly).
    const postVcMouthMult = computeMouthOverrideMultiplier(expr, plan, _mouthCandidates)
    if (plan.arkitMouthNames.length > 0) {
      const arkitMouth = postVcMouthMult > 0.001 ? computeArkitMouthShapes(lipState, extraMouth) : null
      for (let i = 0; i < plan.arkitMouthNames.length; i += 1) {
        const name = plan.arkitMouthNames[i]
        if (!arkitMouth || expressionTouchesAnyTarget(plan, name)) {
          _arkitRawWeights.set(name, 0)
          _arkitCandidates.set(name, 0)
        } else {
          const raw = clamp01(arkitMouth[name] * 0.55)
          _arkitRawWeights.set(name, raw)
          const desired = clamp01(raw * postVcMouthMult)
          const budgeted = capWeightToBudget(plan, name, desired)
          _arkitCandidates.set(name, budgeted)
          if (budgeted > 0.001) {
            const actual = actualAppliedWeight(plan, name, budgeted, 1)
            if (actual > 0.001) {
              const binds = plan.bindsByName.get(name)
              if (binds) {
                for (let b = 0; b < binds.length; b += 1) {
                  _activeTargets.add(binds[b].key)
                  if (binds[b].weight > 0) {
                    _targetBudget.set(binds[b].key, (_targetBudget.get(binds[b].key) ?? 0) + actual * binds[b].weight)
                  }
                }
              }
            }
          }
        }
      }

      // Final cross-mouth override pass across ALL custom mouth expressions (both Oculus consonants
      // and ARKit mouth morphs): if a surviving ARKit morph carries native `overrideMouth='block'/'blend'`,
      // it cleanly attenuates separate consonants and other ARKit mouth morphs (can only decrease weights).
      let hasArkitOverride = false
      for (const [name, w] of _arkitCandidates.entries()) {
        if (plan.overrideMouthSet.has(name) && expressionOutputWeight(plan, name, w) > 0) {
          hasArkitOverride = true
          break
        }
      }
      if (hasArkitOverride) {
        for (let i = 0; i < plan.oculusConsonants.length; i += 1) {
          const [, visemeName] = plan.oculusConsonants[i]
          const budgeted = _mouthCandidates.get(visemeName) ?? 0
          if (budgeted <= 0.001) continue
          const raw = _mouthRawWeights.get(visemeName) ?? budgeted
          const mult = computeMouthOverrideMultiplier(expr, plan, _mouthCandidates, _arkitCandidates, visemeName)
          _mouthCandidates.set(visemeName, Math.min(budgeted, clamp01(raw * mult)))
        }
        for (let i = 0; i < plan.arkitMouthNames.length; i += 1) {
          const name = plan.arkitMouthNames[i]
          const budgeted = _arkitCandidates.get(name) ?? 0
          if (budgeted <= 0.001) continue
          const raw = _arkitRawWeights.get(name) ?? budgeted
          const mult = computeMouthOverrideMultiplier(expr, plan, _mouthCandidates, _arkitCandidates, name)
          _arkitCandidates.set(name, Math.min(budgeted, clamp01(raw * mult)))
        }
      }
    }

    // Commit final settled vowels, Oculus consonants, and ARKit mouth morphs
    for (const [name, weight] of _mouthCandidates.entries()) {
      const clamped = clamp01(weight)
      expr.setValue(name, clamped)
      _writtenValues.set(name, clamped)
    }
    for (const [name, weight] of _arkitCandidates.entries()) {
      const clamped = clamp01(weight)
      expr.setValue(name, clamped)
      _writtenValues.set(name, clamped)
    }
    _mouthCandidates.clear()
    _mouthRawWeights.clear()
    _arkitCandidates.clear()
    _arkitRawWeights.clear()
  } else if (hasOverrides && overrides) {
    recordWeight(_mouthCandidates, plan.aaTarget, overrides.aa ?? 0)
    recordWeight(_mouthCandidates, plan.ihTarget, overrides.ih ?? 0)
    recordWeight(_mouthCandidates, plan.ouTarget, overrides.ou ?? 0)
    recordWeight(_mouthCandidates, plan.eeTarget, overrides.ee ?? 0)
    recordWeight(_mouthCandidates, plan.ohTarget, overrides.oh ?? 0)
    for (let i = 0; i < plan.oculusConsonants.length; i += 1) {
      recordWeight(_mouthCandidates, plan.oculusConsonants[i][1], 0)
    }
    budgetMouthCandidatesAtUpperBound(plan, nonMouthMult)
    for (const [name, weight] of _mouthCandidates.entries()) {
      const clamped = clamp01(weight)
      expr.setValue(name, clamped)
      _writtenValues.set(name, clamped)
    }
    _mouthCandidates.clear()
    for (let i = 0; i < plan.arkitMouthNames.length; i += 1) {
      expr.setValue(plan.arkitMouthNames[i], 0)
      _writtenValues.set(plan.arkitMouthNames[i], 0)
    }
  } else {
    recordWeight(_mouthCandidates, plan.aaTarget, 0)
    recordWeight(_mouthCandidates, plan.ihTarget, 0)
    recordWeight(_mouthCandidates, plan.ouTarget, 0)
    recordWeight(_mouthCandidates, plan.eeTarget, 0)
    recordWeight(_mouthCandidates, plan.ohTarget, 0)
    for (let i = 0; i < plan.oculusConsonants.length; i += 1) {
      recordWeight(_mouthCandidates, plan.oculusConsonants[i][1], 0)
    }
    for (const [name, weight] of _mouthCandidates.entries()) {
      expr.setValue(name, weight)
      _writtenValues.set(name, weight)
    }
    _mouthCandidates.clear()
    for (let i = 0; i < plan.arkitMouthNames.length; i += 1) {
      expr.setValue(plan.arkitMouthNames[i], 0)
      _writtenValues.set(plan.arkitMouthNames[i], 0)
    }
  }

  // 3. Subtle ARKit brow/squint mood accents (suppressed under Joystick overrides or overlapping active targets)
  if (plan.arkitAccentNames.length > 0) {
    if (hasOverrides && overrides) {
      for (let i = 0; i < plan.arkitAccentNames.length; i += 1) {
        expr.setValue(plan.arkitAccentNames[i], 0)
      }
    } else if (mood) {
      for (let i = 0; i < plan.arkitAccentNames.length; i += 1) {
        const key = plan.arkitAccentNames[i]
        const val = mood.arkitAccent?.[key] ?? 0
        if (val > 0 && !expressionTouchesAnyTarget(plan, key)) {
          const safe = capWeightToBudget(plan, key, val)
          commitExpressionValue(expr, plan, key, safe)
        } else {
          expr.setValue(key, 0)
        }
      }
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. DYNAMIC AGENT MOOD RECIPES & SMOOTH BLENDING
// ═══════════════════════════════════════════════════════════════════════════

export interface AgentMoodInput {
  status?: string | null
  speaking?: boolean
  asking?: boolean
  combat?: 'hit' | 'ko' | null
  t: number
}

/**
 * Compute subtle, natural mood weights for an Oasis village agent or placed NPC.
 * Weights stay moderate (0.08–0.55) so faces look alive rather than cartoonishly locked.
 */
export function computeAgentMoodExpression(input: AgentMoodInput): LivingFaceMoodWeights {
  const { status, speaking = false, asking = false, combat = null, t } = input
  const breath = Math.sin(t * 0.35) * 0.08 + 0.08 // [0, 0.16]

  if (combat === 'ko') {
    return { happy: 0, angry: 0, sad: 0.45, surprised: 0, relaxed: 0, blinkOverride: 1 }
  }
  if (combat === 'hit') {
    return { happy: 0, angry: 0.35, sad: 0.3, surprised: 0.15, relaxed: 0, blinkOverride: 0.85 }
  }

  const norm = (status || 'idle').toLowerCase()
  if (norm === 'error' || norm === 'failed') {
    return {
      happy: 0,
      angry: 0.12,
      sad: 0.42 + breath * 0.3,
      surprised: 0.08,
      relaxed: 0,
      arkitAccent: { browInnerUp: 0.45 },
    }
  }
  if (asking || norm === 'decision' || norm === 'waiting' || norm === 'attention') {
    return {
      happy: 0.16 + breath * 0.4,
      angry: 0,
      sad: 0,
      surprised: 0.24 + breath * 0.3,
      relaxed: 0,
      arkitAccent: { browInnerUp: 0.28, browOuterUpLeft: 0.22, browOuterUpRight: 0.22 },
    }
  }
  if (speaking || norm === 'talking') {
    return {
      happy: 0.22 + breath * 0.5,
      angry: 0,
      sad: 0,
      surprised: 0.06,
      relaxed: 0.08,
      arkitAccent: { browInnerUp: 0.12 },
    }
  }
  if (norm === 'done' || norm === 'finished') {
    return {
      happy: 0.38 + breath * 0.6,
      angry: 0,
      sad: 0,
      surprised: 0,
      relaxed: 0.18,
    }
  }
  if (norm === 'working' || norm === 'helpers' || norm === 'busy') {
    return {
      happy: 0.04,
      angry: 0,
      sad: 0,
      surprised: 0,
      relaxed: 0.14 + breath * 0.3,
      arkitAccent: { browDownLeft: 0.18, browDownRight: 0.18, eyeSquintLeft: 0.12, eyeSquintRight: 0.12 },
    }
  }

  // Default calm idle: subtle breathing smile
  const smile = Math.max(0, Math.sin(t * 0.3) * 0.15 + 0.1)
  return {
    happy: smile,
    angry: 0,
    sad: 0,
    surprised: 0,
    relaxed: 0.06,
  }
}

/** Smoothly damp mood weights frame-to-frame (mutates `current` in place to avoid GC). */
export function stepMoodWeights(
  current: LivingFaceMoodWeights,
  target: LivingFaceMoodWeights,
  delta: number,
  rate = 6,
): LivingFaceMoodWeights {
  const alpha = 1 - Math.exp(-rate * Math.max(0, Math.min(delta, 0.25)))
  current.happy += (target.happy - current.happy) * alpha
  current.angry += (target.angry - current.angry) * alpha
  current.sad += (target.sad - current.sad) * alpha
  current.surprised += (target.surprised - current.surprised) * alpha
  current.relaxed += (target.relaxed - current.relaxed) * alpha
  current.blinkOverride = target.blinkOverride
  current.arkitAccent = target.arkitAccent
  return current
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. SOFT EYE CONTACT (WORLD-SPACE LOOKAT TARGET)
// ═══════════════════════════════════════════════════════════════════════════

export interface SoftEyeContactOptions {
  /** Max horizontal distance (metres) for soft eye contact. Default 7.5 m (10 m when speaking/asking). */
  maxDistance?: number
  /** Speaking or asking extends eye-contact engagement slightly. */
  engaged?: boolean
  /** Minimum dot(avatarForwardXZ, dirToViewerXZ) to avoid rolling eyes behind the head. Default 0.35 (~70°). */
  minForwardDot?: number
}

const _eyeLocalDesired = new THREE.Vector3()
const _eyeScratchQuat = new THREE.Quaternion()
const _eyeFaceQuat = new THREE.Quaternion()
const _eyeBasisFwd = new THREE.Vector3()
const _eyeBasisUp = new THREE.Vector3()
const _eyeBasisRight = new THREE.Vector3()
const _eyeWorldUp = new THREE.Vector3(0, 1, 0)
const _eyeAltUp = new THREE.Vector3(0, 0, 1)

/** Full 3D orthonormal head basis in world space (matching `VRMLookAt`'s local head frame). */
export interface HeadBasis3D {
  right: THREE.Vector3
  up: THREE.Vector3
  forward: THREE.Vector3
}

/** Reusable per-avatar eye-contact state (zero per-frame heap allocations). */
export interface SoftEyeContactState {
  headPos: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
  forward: THREE.Vector3
  /** Damped gaze offset in 3D head-local coordinates: x = headRight, y = headUp, z = headForward (always z > 0). */
  localOffset: THREE.Vector3
  /** Reconstructed world-space gaze target passed to `vrm.lookAt.lookAt(smoothed)`. */
  smoothed: THREE.Vector3
  hasPrev: boolean
}

export function createSoftEyeContactState(): SoftEyeContactState {
  return {
    headPos: new THREE.Vector3(),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
    forward: new THREE.Vector3(0, 0, 1),
    localOffset: new THREE.Vector3(0, 0, 3),
    smoothed: new THREE.Vector3(),
    hasPrev: false,
  }
}

/**
 * Resolve world-space eye origin and full 3D orthonormal head basis `(right, up, forward)`
 * for BOTH VRM 0.x (post-rotateVRM0) and VRM 1.0 / adapted GLB rigs using `vrm.lookAt` directly.
 */
export function resolveVrmLookAtFrame(
  lookAt: VRMLookAt,
  outHeadPos: THREE.Vector3,
  outForward: THREE.Vector3,
  outUp?: THREE.Vector3,
  outRight?: THREE.Vector3,
): boolean {
  const headNode = lookAt.humanoid.getRawBoneNode('head')
  if (!headNode) return false
  lookAt.getLookAtWorldPosition(outHeadPos)
  lookAt.getFaceFrontQuaternion(_eyeFaceQuat)
  lookAt.getLookAtWorldQuaternion(_eyeScratchQuat)
  outForward.set(0, 0, 1).applyQuaternion(_eyeFaceQuat).applyQuaternion(_eyeScratchQuat).normalize()
  if (outUp) {
    outUp.set(0, 1, 0).applyQuaternion(_eyeFaceQuat).applyQuaternion(_eyeScratchQuat).normalize()
  }
  if (outRight) {
    outRight.set(1, 0, 0).applyQuaternion(_eyeFaceQuat).applyQuaternion(_eyeScratchQuat).normalize()
  }
  return true
}

/**
 * Drive soft eye contact on a VRM/adapted-GLB `VRMLookAt` toward `viewerEyeWorld` when nearby
 * and within the avatar's true 3D forward head cone, smoothly returning to gentle idle gaze otherwise.
 * Uses the full 3D head basis `(right, up, forward)` so pitched-down heads and 180° turns never
 * roll eyes behind the skull.
 */
export function applySoftEyeContact(
  lookAt: VRMLookAt | null | undefined,
  eyeState: SoftEyeContactState,
  viewerEyeWorld: THREE.Vector3 | null,
  t: number,
  delta: number,
  options?: SoftEyeContactOptions,
): boolean {
  if (!lookAt) return false
  if (!resolveVrmLookAtFrame(lookAt, eyeState.headPos, eyeState.forward, eyeState.up, eyeState.right)) return false
  const { trackingViewer, target } = computeSoftEyeTarget(
    eyeState.headPos,
    eyeState.forward,
    viewerEyeWorld,
    t,
    delta,
    eyeState.smoothed,
    eyeState.hasPrev,
    options,
    eyeState.localOffset,
    eyeState,
  )
  eyeState.hasPrev = true
  lookAt.lookAt(target)
  return trackingViewer
}

/**
 * Compute a smoothly damped world-space gaze target for `vrm.lookAt.lookAt(out)` using the
 * full 3D head basis `(right, up, forward)` for both eligibility (3D cone check) and idle gaze.
 * Damping in 3D head-local space guarantees that sudden 180° turns or steeply pitched heads
 * keep the applied gaze strictly inside the forward hemisphere. Mutates and returns `out`.
 */
export function computeSoftEyeTarget(
  avatarHeadWorld: THREE.Vector3,
  avatarForward3D: THREE.Vector3,
  viewerEyeWorld: THREE.Vector3 | null,
  t: number,
  delta: number,
  out: THREE.Vector3,
  hasPrev: boolean,
  options?: SoftEyeContactOptions,
  localOffsetState?: THREE.Vector3,
  headBasis?: HeadBasis3D,
): { trackingViewer: boolean; target: THREE.Vector3 } {
  let fwd: THREE.Vector3
  let up: THREE.Vector3
  let right: THREE.Vector3

  if (headBasis) {
    fwd = _eyeBasisFwd.copy(headBasis.forward)
    up = _eyeBasisUp.copy(headBasis.up)
    right = _eyeBasisRight.copy(headBasis.right)
    if (fwd.lengthSq() > 1e-8) fwd.normalize()
    else fwd.set(0, 0, 1)
    if (up.lengthSq() > 1e-8) up.normalize()
    else up.set(0, 1, 0)
    if (right.lengthSq() > 1e-8) right.normalize()
    else right.crossVectors(up, fwd).normalize()
  } else {
    fwd = _eyeBasisFwd.copy(avatarForward3D)
    if (fwd.lengthSq() > 1e-8) fwd.normalize()
    else fwd.set(0, 0, 1)
    const refUp = Math.abs(fwd.y) > 0.98 ? _eyeAltUp : _eyeWorldUp
    right = _eyeBasisRight.crossVectors(refUp, fwd).normalize()
    up = _eyeBasisUp.crossVectors(fwd, right).normalize()
  }

  const engaged = Boolean(options?.engaged)
  const maxDistance = options?.maxDistance ?? (engaged ? 10 : 7.5)
  const minForwardDot = options?.minForwardDot ?? 0.35

  let trackingViewer = false
  if (viewerEyeWorld) {
    const dx = viewerEyeWorld.x - avatarHeadWorld.x
    const dy = viewerEyeWorld.y - avatarHeadWorld.y
    const dz = viewerEyeWorld.z - avatarHeadWorld.z
    const dist3D = Math.hypot(dx, dy, dz)
    if (dist3D >= 0.35 && dist3D <= maxDistance) {
      const localFwd = dx * fwd.x + dy * fwd.y + dz * fwd.z
      const dot3D = localFwd / dist3D
      if (dot3D >= minForwardDot) {
        trackingViewer = true
        const localRight = dx * right.x + dy * right.y + dz * right.z
        const localUp = dx * up.x + dy * up.y + dz * up.z
        // Subtle micro-drift (~4–5 cm) so eye contact feels warm rather than rigid laser-lock.
        const swayX = Math.sin(t * 0.7) * 0.05
        const swayY = Math.sin(t * 0.45) * 0.03
        _eyeLocalDesired.set(localRight + swayX, localUp + swayY, localFwd)
      }
    }
  }

  if (!trackingViewer) {
    // Relaxed forward idle glance strictly in the avatar's true 3D forward head basis.
    const wanderSide = Math.sin(t * 0.45) * 0.65
    const wanderUp = Math.sin(t * 0.28) * 0.14
    _eyeLocalDesired.set(wanderSide, wanderUp, 3.0)
  }

  let lx: number
  let ly: number
  let lz: number
  if (localOffsetState) {
    if (!hasPrev || localOffsetState.z <= 0.1) {
      localOffsetState.copy(_eyeLocalDesired)
    } else {
      const alpha = 1 - Math.exp(-5.5 * Math.max(0, Math.min(delta, 0.25)))
      localOffsetState.lerp(_eyeLocalDesired, alpha)
    }
    lx = localOffsetState.x
    ly = localOffsetState.y
    lz = localOffsetState.z
  } else {
    // Stateless world-only callers: project previous `out` into the 3D head basis; if it fell
    // outside the forward cone of the new 3D head orientation, snap directly to forward desired.
    if (!hasPrev) {
      lx = _eyeLocalDesired.x
      ly = _eyeLocalDesired.y
      lz = _eyeLocalDesired.z
    } else {
      const pdx = out.x - avatarHeadWorld.x
      const pdy = out.y - avatarHeadWorld.y
      const pdz = out.z - avatarHeadWorld.z
      const prevDist = Math.hypot(pdx, pdy, pdz)
      const prevFwd = pdx * fwd.x + pdy * fwd.y + pdz * fwd.z
      if (prevDist < 0.1 || prevFwd / prevDist < minForwardDot) {
        lx = _eyeLocalDesired.x
        ly = _eyeLocalDesired.y
        lz = _eyeLocalDesired.z
      } else {
        const prevRight = pdx * right.x + pdy * right.y + pdz * right.z
        const prevUp = pdx * up.x + pdy * up.y + pdz * up.z
        const alpha = 1 - Math.exp(-5.5 * Math.max(0, Math.min(delta, 0.25)))
        lx = prevRight + (_eyeLocalDesired.x - prevRight) * alpha
        ly = prevUp + (_eyeLocalDesired.y - prevUp) * alpha
        lz = prevFwd + (_eyeLocalDesired.z - prevFwd) * alpha
      }
    }
  }

  out.set(
    avatarHeadWorld.x + right.x * lx + up.x * ly + fwd.x * lz,
    avatarHeadWorld.y + right.y * lx + up.y * ly + fwd.y * lz,
    avatarHeadWorld.z + right.z * lx + up.z * ly + fwd.z * lz,
  )

  return { trackingViewer, target: out }
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. REMOTE PLAYER LIP-SYNC & FACIAL EXPRESSIONS (MULTIPLAYER)
// ═══════════════════════════════════════════════════════════════════════════

export interface RemoteChatSpeechState {
  key: string
  startedAt: number
  timeline: TextSpeechTimeline | null
}

export function createRemoteChatSpeechState(): RemoteChatSpeechState {
  return { key: '', startedAt: 0, timeline: null }
}

/**
 * Sync a remote player's chat-speech playback tracker to the latest chat bubble.
 * Keyed on `bubbleId` (when provided) so two distinct messages with identical text
 * (e.g. `"hello"` twice 2.1 s apart while the first bubble is still visible) each start
 * a fresh mouth timeline. Returns `true` when a new timeline was started.
 */
export function syncRemoteChatSpeech(
  state: RemoteChatSpeechState,
  bubble: string | null | undefined,
  bubbleId: string | null | undefined,
  nowMs: number,
): boolean {
  const clean = (bubble || '').trim()
  if (!clean) {
    state.key = ''
    state.startedAt = 0
    state.timeline = null
    return false
  }
  const nextKey = bubbleId ? `${bubbleId}\u0001${clean}` : clean
  if (state.key === nextKey) return false
  state.key = nextKey
  state.startedAt = nowMs
  state.timeline = buildTextSpeechVisemes(clean)
  return Boolean(state.timeline)
}

/** Deterministic blink phase offset [0, 4) from a peer id so players never blink in unison. */
export function peerBlinkOffset(seed: string): number {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0
  }
  return (Math.abs(hash) % 400) / 100
}

export interface TextSpeechTimeline {
  text: string
  duration: number
  cues: Array<{ start: number; end: number; state: LipSyncState }>
}

function charToVowel(ch: string): keyof LipSyncState | null {
  switch (ch) {
    case 'a': case 'h': return 'aa'
    case 'e': case 'y': return 'ee'
    case 'i': case 's': case 'z': case 'c': return 'ih'
    case 'o': return 'oh'
    case 'u': case 'w': case 'q': return 'ou'
    default: return null
  }
}

/**
 * Build a short deterministic viseme timeline from a remote chat bubble so other players'
 * mouths visibly speak when they chat in multiplayer worlds.
 */
export function buildTextSpeechVisemes(text: string): TextSpeechTimeline | null {
  const clean = text.trim()
  if (!clean) return null
  const lower = clean.toLowerCase().slice(0, 80)
  const cues: TextSpeechTimeline['cues'] = []
  let cursor = 0
  const maxDuration = 4.5

  for (let i = 0; i < lower.length && cursor < maxDuration; i += 1) {
    const ch = lower[i]
    if (/\s/.test(ch)) {
      cursor += 0.055
      continue
    }
    if (/[.,!?;:]/.test(ch)) {
      cursor += 0.11
      continue
    }
    const vowel = charToVowel(ch)
    if (vowel) {
      const dur = 0.095
      const state: LipSyncState = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }
      state[vowel] = vowel === 'aa' || vowel === 'oh' ? 0.68 : 0.56
      cues.push({ start: cursor, end: cursor + dur, state })
      cursor += dur * 0.88
    } else if (/[a-z0-9]/.test(ch)) {
      // Soft consonant jaw pulse
      const dur = 0.06
      cues.push({
        start: cursor,
        end: cursor + dur,
        state: { aa: 0.2, ih: 0.18, ou: 0, ee: 0.1, oh: 0 },
      })
      cursor += dur * 0.85
    }
  }

  if (cues.length === 0) return null
  const duration = Math.min(maxDuration, Math.max(0.45, cursor + 0.12))
  return { text: clean, duration, cues }
}

/** Sample a `TextSpeechTimeline` at `elapsedSeconds`, returning `null` once finished (clean mouth close). */
export function sampleTextSpeechVisemes(
  timeline: TextSpeechTimeline | null,
  elapsedSeconds: number,
): LipSyncState | null {
  if (!timeline || elapsedSeconds < 0 || elapsedSeconds >= timeline.duration) return null
  const out: LipSyncState = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }
  let active = false
  for (const cue of timeline.cues) {
    if (elapsedSeconds < cue.start || elapsedSeconds > cue.end) continue
    const span = Math.max(0.001, cue.end - cue.start)
    const u = (elapsedSeconds - cue.start) / span
    // Smooth sine envelope per syllable so transitions never pop
    const env = Math.sin(Math.PI * u)
    out.aa = Math.max(out.aa, cue.state.aa * env)
    out.ih = Math.max(out.ih, cue.state.ih * env)
    out.ou = Math.max(out.ou, cue.state.ou * env)
    out.ee = Math.max(out.ee, cue.state.ee * env)
    out.oh = Math.max(out.oh, cue.state.oh * env)
    active = true
  }
  return active ? out : null
}

/** Infer subtle remote-player facial mood from chat text, casting, combat, or dancing. */
export function computeRemotePlayerMood(input: {
  chatBubble?: string | null
  casting?: boolean
  combat?: 'hit' | 'ko' | null
  animState?: string
  t: number
}): LivingFaceMoodWeights {
  const { chatBubble, casting = false, combat = null, animState = 'idle', t } = input
  if (combat === 'ko' || combat === 'hit') {
    return computeAgentMoodExpression({ combat, t })
  }
  if (casting) {
    return {
      happy: 0,
      angry: 0.28,
      sad: 0,
      surprised: 0.12,
      relaxed: 0,
      arkitAccent: { browDownLeft: 0.35, browDownRight: 0.35 },
    }
  }
  if (chatBubble) {
    const text = chatBubble.toLowerCase()
    if (/(?:haha|lmao|lol|awesome|love|yay|nice|gg|:d|:\)|😊|😂|❤️|!)/.test(text)) {
      return { happy: 0.48, angry: 0, sad: 0, surprised: text.includes('!') ? 0.12 : 0, relaxed: 0.15 }
    }
    if (/(?:whoa|omg|what|wait|huh|\?)/.test(text)) {
      return { happy: 0.1, angry: 0, sad: 0, surprised: 0.42, relaxed: 0, arkitAccent: { browInnerUp: 0.35 } }
    }
    if (/(?:sorry|sad|rip|ouch|nooo|:\(|😢)/.test(text)) {
      return { happy: 0, angry: 0, sad: 0.45, surprised: 0, relaxed: 0, arkitAccent: { browInnerUp: 0.4 } }
    }
    if (/(?:grr|ugh|angry|mad|wtf|😠)/.test(text)) {
      return { happy: 0, angry: 0.42, sad: 0, surprised: 0, relaxed: 0, arkitAccent: { browDownLeft: 0.4, browDownRight: 0.4 } }
    }
    return { happy: 0.22, angry: 0, sad: 0, surprised: 0.08, relaxed: 0.08 }
  }
  if (animState.startsWith('custom:') && /(?:dance|hip|moonwalk|twirl|twerk|shuffle|capoeira|twist|thriller)/i.test(animState)) {
    return { happy: 0.42 + Math.sin(t * 0.5) * 0.08, angry: 0, sad: 0, surprised: 0, relaxed: 0.15 }
  }
  return computeAgentMoodExpression({ status: 'idle', t })
}
