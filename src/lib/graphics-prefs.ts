// ░▒▓ GRAPHICS PREFS — looks settings that cost (or save) frame time ▓▒░
// Ground sharpness and sun shadows, picked in Config → Graphics. Kept in their own small store
// (localStorage `oasis-graphics-prefs`) so that renderers deep in the canvas can read them
// without the settings context, and code outside React can read them too.

import { VIEW_DISTANCES, VIEW_DISTANCE_DEFAULT, type ViewDistance } from './forge/camera-range'
import { FRAME_CAPS, FRAME_CAP_DEFAULT, type FrameCap } from './frame-cap'
import { isHostedBuild } from './hosted-build'

export type GroundSharpness = 1 | 2 | 4
export type ShadowMode = 'off' | 'avatars' | 'all'
export type ShadowQuality = 'low' | 'medium' | 'high'
/** 'auto': every frame while something in range moves, 60 times a second otherwise. */
export type ShadowRefresh = 'auto' | 'frame' | '60' | '30'
/** Flop saver (src/lib/flop-saver.ts): auto, everything on, or saver. */
export type FlopSaverMode = 'auto' | 'all' | 'saver'
/** VR picture: 'faster' (framebuffer scale 0.6, about 44% fewer pixels than sharper), 'sharper' (0.8, the default) or 'full' (1.0, about 56% more pixels than sharper); vr-perf.ts. */
export type VrSharpness = 'full' | 'sharper' | 'faster'

export interface GraphicsPrefs {
  /** Ground texel density against the original look: 1 (as before), 2 or 4 times sharper. */
  groundSharpness: GroundSharpness
  /** Sun shadows: none, the avatars only, or avatars and world objects. */
  shadows: ShadowMode
  /** Shadow map resolution: 1024, 2048 or 4096 px over the same 64 m. */
  shadowQuality: ShadowQuality
  /** How blurred the shadow's edge is: 0 (crisp) to 1 (very soft). */
  shadowSoftness: number
  /** How dark a shadow is: 0 (only the sun's own light is blocked) to 1 (nearly black). */
  shadowStrength: number
  /** How often the shadow map is redrawn. */
  shadowRefresh: ShadowRefresh
  /** Effects switch off by tiers while the frame rate stays under 30 (auto), never (all), or always (saver). */
  flopSaver: FlopSaverMode
  /** Minutes without input before the 3D world stops drawing (src/lib/away-mode.ts); 0: only when hidden or on F8. */
  restAfter: 0 | 1 | 3 | 5 | 10
  /** How far the world is drawn, in metres (the camera's far plane; src/lib/forge/camera-range.ts). */
  viewDistance: ViewDistance
  /** Most frames drawn a second (0: as fast as the screen refreshes); lower while the window is not in front (frame-cap.ts). */
  frameCap: FrameCap
  /** VR picture: sharper or faster (src/lib/vr-perf.ts vrFramebufferScale); takes effect at the next Enter VR. */
  vrSharpness: VrSharpness
  /** Folding sections, pills and menus roll open and shut (Roll, details); off: they change at once. The flop saver turns it off from tier 3. */
  smoothUi: boolean
}

export const GRAPHICS_PREFS_DEFAULT: GraphicsPrefs = {
  groundSharpness: 2, shadows: 'avatars', shadowQuality: 'high', shadowSoftness: 0.5, shadowStrength: 0.5, shadowRefresh: 'auto', flopSaver: 'auto', restAfter: 3, viewDistance: VIEW_DISTANCE_DEFAULT, frameCap: FRAME_CAP_DEFAULT, vrSharpness: 'sharper', smoothUi: true,
}

function unit(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback
}

const STORAGE_KEY = 'oasis-graphics-prefs'

// The hosted Oasis starts without sun shadows (the owner, 28 Nov: "on the deployed oasis let's make shadows by default
// off"); Settings > Graphics turns them on. Every graphics change saves all prefs, shadows included, so a saved value
// only counts once the visitor has chosen shadows themselves (this flag, set by the shadows setting alone).
const HOSTED = isHostedBuild()
const SHADOWS_CHOSEN_KEY = 'oasis-shadows-chosen'
/** The prefs as this Oasis starts them: on the hosted Oasis without sun shadows. */
export function startingGraphicsPrefs(hosted = HOSTED): GraphicsPrefs {
  return hosted ? { ...GRAPHICS_PREFS_DEFAULT, shadows: 'off' } : GRAPHICS_PREFS_DEFAULT
}
/** On the hosted Oasis, shadows stay off until the visitor chose them in Settings. */
export function withHostedShadowDefault(prefs: GraphicsPrefs, chosen: boolean, hosted = HOSTED): GraphicsPrefs {
  return hosted && !chosen ? { ...prefs, shadows: 'off' } : prefs
}
function shadowsChosen(): boolean {
  try { return window.localStorage.getItem(SHADOWS_CHOSEN_KEY) === '1' } catch { return false }
}

/** Whatever was saved, made valid: unknown values fall back to the defaults. */
export function normalizeGraphicsPrefs(raw: unknown): GraphicsPrefs {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof GraphicsPrefs, unknown>>
  const sharpness = value.groundSharpness
  const shadows = value.shadows
  const quality = value.shadowQuality
  const refresh = value.shadowRefresh
  const flop = value.flopSaver
  const rest = value.restAfter
  const view = value.viewDistance
  const cap = value.frameCap
  const vr = value.vrSharpness
  return {
    smoothUi: typeof value.smoothUi === 'boolean' ? value.smoothUi : GRAPHICS_PREFS_DEFAULT.smoothUi,
    vrSharpness: vr === 'sharper' || vr === 'faster' || vr === 'full' ? vr : GRAPHICS_PREFS_DEFAULT.vrSharpness,
    frameCap: (FRAME_CAPS as readonly unknown[]).includes(cap) ? cap as FrameCap : GRAPHICS_PREFS_DEFAULT.frameCap,
    viewDistance: (VIEW_DISTANCES as readonly unknown[]).includes(view) ? view as ViewDistance : GRAPHICS_PREFS_DEFAULT.viewDistance,
    restAfter: rest === 0 || rest === 1 || rest === 3 || rest === 5 || rest === 10 ? rest : GRAPHICS_PREFS_DEFAULT.restAfter,
    flopSaver: flop === 'auto' || flop === 'all' || flop === 'saver' ? flop : GRAPHICS_PREFS_DEFAULT.flopSaver,
    shadowQuality: quality === 'low' || quality === 'medium' || quality === 'high' ? quality : GRAPHICS_PREFS_DEFAULT.shadowQuality,
    shadowSoftness: unit(value.shadowSoftness, GRAPHICS_PREFS_DEFAULT.shadowSoftness),
    shadowStrength: unit(value.shadowStrength, GRAPHICS_PREFS_DEFAULT.shadowStrength),
    shadowRefresh: refresh === 'auto' || refresh === 'frame' || refresh === '60' || refresh === '30' ? refresh : GRAPHICS_PREFS_DEFAULT.shadowRefresh,
    groundSharpness: sharpness === 1 || sharpness === 2 || sharpness === 4 ? sharpness : GRAPHICS_PREFS_DEFAULT.groundSharpness,
    shadows: shadows === 'off' || shadows === 'avatars' || shadows === 'all' ? shadows : GRAPHICS_PREFS_DEFAULT.shadows,
  }
}

function load(): GraphicsPrefs {
  if (typeof window === 'undefined') return startingGraphicsPrefs()
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    return withHostedShadowDefault(normalizeGraphicsPrefs(saved ? JSON.parse(saved) : null), shadowsChosen())
  } catch {
    return startingGraphicsPrefs()
  }
}

let prefs: GraphicsPrefs | null = null
const listeners = new Set<() => void>()

export function getGraphicsPrefs(): GraphicsPrefs {
  if (!prefs) prefs = load()
  return prefs
}

export function setGraphicsPref<K extends keyof GraphicsPrefs>(key: K, value: GraphicsPrefs[K]): void {
  const next = normalizeGraphicsPrefs({ ...getGraphicsPrefs(), [key]: value })
  if (next[key] === getGraphicsPrefs()[key]) return
  prefs = next
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    if (key === 'shadows') window.localStorage.setItem(SHADOWS_CHOSEN_KEY, '1')
  } catch { /* private mode: keep it for the session */ }
  listeners.forEach(listener => listener())
}

export function subscribeGraphicsPrefs(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Server render and first paint use the defaults. */
export function getServerGraphicsPrefs(): GraphicsPrefs {
  return startingGraphicsPrefs()
}

if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  ;(window as unknown as Record<string, unknown>).__oasisGraphics = {
    get: () => getGraphicsPrefs(),
    set: (key: keyof GraphicsPrefs, value: never) => setGraphicsPref(key, value),
  }
}
