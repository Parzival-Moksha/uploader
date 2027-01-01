'use client'

// ░▒▓ QUEST LITE PROFILE — Standalone Meta Quest Browser rendering profile (Track B) ▓▒░
// Decided ONCE before mounting the R3F <Canvas> so shader programs, shadow maps, and post-FX
// composer targets never recompile or flip mid-entry.
//
// Auto activates ONLY on standalone Quest Browser (OculusBrowser or Android Quest UA) with an
// HTTPS immersive-VR support check — zero extra WebGL context and zero retained raw GPU strings.
// Desktop Link, ordinary phones, and unknown browsers stay on Standard, with a manual Quest Lite
// override in Settings → Graphics (saved locally, applied on reload).

import { useSyncExternalStore } from 'react'
import { applyQuestLiteDefaultVrSharpness, getGraphicsPrefs, type QuestLiteMode } from './graphics-prefs'
import { vrCheckSkipped } from './vr-state'

export type QuestLiteReason = 'manual-lite' | 'manual-standard' | 'auto-quest-vr' | 'auto-standard'

export interface QuestLiteBootState {
  resolved: boolean
  active: boolean
  modeAtBoot: QuestLiteMode
  reason: QuestLiteReason
  /** True when boot ran navigator.xr.isSessionSupported('immersive-vr') so OasisVRHost can reuse it. */
  xrChecked: boolean
  xrSupported: boolean | null
}

/** Flat canvas DPR cap while Quest Lite is active (XR framebuffer DPR is left untouched). */
export const QUEST_LITE_FLAT_DPR_CAP = 1.0

/**
 * Read the true unscaled screen pixel ratio (never R3F's viewport.initialDpr, which captures a
 * pre-scaled Canvas dpr prop at mount and stays stale if devicePixelRatio changes later).
 */
export function readDevicePixelRatio(fallback = 1): number {
  if (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0) {
    return window.devicePixelRatio
  }
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 1
}

/**
 * Effective flat-screen DPR for Quest Lite: caps device pixel ratio at 1.0 and honors FlopSaver's
 * lower resolution tiers (0.75 at tier 4, 0.5 at tier 5) across Canvas re-renders.
 */
export function questLiteFlatDpr(deviceDpr: number, resolution: number): number {
  const safeDevice = Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1
  const safeResolution = Number.isFinite(resolution) && resolution > 0 ? Math.min(1, resolution) : 1
  return Math.min(safeDevice, QUEST_LITE_FLAT_DPR_CAP) * safeResolution
}

/** Standalone Quest Browser UA: OculusBrowser, or Android + Quest (excludes Windows Desktop Link & ordinary phones). */
export function isStandaloneQuestUserAgent(userAgent: string): boolean {
  if (!userAgent) return false
  if (/OculusBrowser/i.test(userAgent)) return true
  return /Android/i.test(userAgent) && /\bQuest\b/i.test(userAgent)
}

/** Pure decision rule for Quest Lite activation. */
export function resolveQuestLiteDecision(input: {
  mode: QuestLiteMode
  userAgent: string
  secure: boolean
  xrSupported: boolean
}): { active: boolean; reason: QuestLiteReason } {
  if (input.mode === 'lite') return { active: true, reason: 'manual-lite' }
  if (input.mode === 'standard') return { active: false, reason: 'manual-standard' }
  if (isStandaloneQuestUserAgent(input.userAgent) && input.secure && input.xrSupported) {
    return { active: true, reason: 'auto-quest-vr' }
  }
  return { active: false, reason: 'auto-standard' }
}

/** Whether boot needs an async WebXR probe before mounting the Canvas. Desktop/phone/manual return false (0 ms). */
export function needsAsyncQuestLiteProbe(input: {
  mode: QuestLiteMode
  userAgent: string
  secure: boolean
  hasXr: boolean
  automated: boolean
}): boolean {
  return (
    input.mode === 'auto' &&
    isStandaloneQuestUserAgent(input.userAgent) &&
    input.secure &&
    input.hasXr &&
    !input.automated
  )
}

export interface QuestLiteLightInput {
  id: string
  type: string
  color: string
  intensity: number
  position: [number, number, number]
  visible?: boolean
  groundColor?: string
}

export interface QuestLiteLightPlan<T extends QuestLiteLightInput = QuestLiteLightInput> {
  /** At most one directional light (the world's primary sun), or null if the world has none. */
  directional: T | null
  /** One readable hemisphere light (the world's first visible hemi, or a synthesized fill from ambient/defaults). */
  hemisphere: {
    id: string
    color: string
    groundColor: string
    intensity: number
  }
}

/**
 * Reduce world lights for Quest Lite: keep 1 directional + 1 readable hemisphere light and drop all
 * point/spot lights (and extra directional/ambient passes) so mobile XR shaders stay lean and readable.
 */
export function selectQuestLiteLights<T extends QuestLiteLightInput>(
  worldLights: readonly T[],
): QuestLiteLightPlan<T> {
  const visible = worldLights.filter(l => l.visible !== false)
  const directional = visible.find(l => l.type === 'directional') ?? null
  const hemi = visible.find(l => l.type === 'hemisphere') ?? null
  if (hemi) {
    return {
      directional,
      hemisphere: {
        id: hemi.id,
        color: hemi.color,
        groundColor: hemi.groundColor || '#3a5f0b',
        intensity: Math.max(0.45, hemi.intensity),
      },
    }
  }
  const ambient = visible.find(l => l.type === 'ambient') ?? null
  return {
    directional,
    hemisphere: {
      id: ambient ? `${ambient.id}-quest-hemi` : 'quest-lite-hemi-fill',
      color: ambient?.color || '#d8e4ff',
      groundColor: '#3a424d',
      intensity: Math.max(0.75, ambient ? ambient.intensity * 1.1 : 0.85),
    },
  }
}

const SERVER_STATE: QuestLiteBootState = {
  resolved: true,
  active: false,
  modeAtBoot: 'auto',
  reason: 'auto-standard',
  xrChecked: false,
  xrSupported: null,
}

let bootState: QuestLiteBootState | null = null
let bootPromise: Promise<QuestLiteBootState> | null = null
const listeners = new Set<() => void>()

function notify(): void {
  listeners.forEach(fn => fn())
}

function browserProbeEnv() {
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''
  const secure = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false
  const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined
  const automated = typeof navigator !== 'undefined' && typeof location !== 'undefined'
    ? vrCheckSkipped({ webdriver: navigator.webdriver, search: location.search })
    : false
  return { userAgent, secure, xr, automated }
}

function initSyncState(): QuestLiteBootState {
  if (typeof window === 'undefined') return SERVER_STATE
  if (bootState) return bootState
  const mode = getGraphicsPrefs().questLite
  const env = browserProbeEnv()
  if (needsAsyncQuestLiteProbe({ mode, userAgent: env.userAgent, secure: env.secure, hasXr: Boolean(env.xr), automated: env.automated })) {
    bootState = {
      resolved: false,
      active: false,
      modeAtBoot: mode,
      reason: 'auto-standard',
      xrChecked: false,
      xrSupported: null,
    }
    return bootState
  }
  const decision = resolveQuestLiteDecision({ mode, userAgent: env.userAgent, secure: env.secure, xrSupported: false })
  bootState = {
    resolved: true,
    active: decision.active,
    modeAtBoot: mode,
    reason: decision.reason,
    xrChecked: false,
    xrSupported: null,
  }
  if (decision.active) applyQuestLiteDefaultVrSharpness(true)
  return bootState
}

/**
 * Resolve and lock the Quest Lite profile ONCE before mounting <Canvas>.
 * On desktop/phone/manual modes this resolves synchronously; on standalone Quest Browser in Auto mode
 * it awaits a single `navigator.xr.isSessionSupported('immersive-vr')` check (with a 1.5 s safeguard).
 */
export function ensureQuestLiteBoot(overrideEnv?: {
  mode?: QuestLiteMode
  userAgent?: string
  secure?: boolean
  xr?: Pick<XRSystem, 'isSessionSupported'>
  automated?: boolean
}): Promise<QuestLiteBootState> {
  if (typeof window === 'undefined' && !overrideEnv) return Promise.resolve(SERVER_STATE)
  const current = overrideEnv ? null : initSyncState()
  if (current?.resolved) return Promise.resolve(current)
  if (bootPromise && !overrideEnv) return bootPromise

  const env = overrideEnv ?? browserProbeEnv()
  const mode = overrideEnv?.mode ?? getGraphicsPrefs().questLite
  const userAgent = env.userAgent ?? ''
  const secure = Boolean(env.secure)
  const xr = env.xr
  const automated = Boolean(env.automated)

  if (!needsAsyncQuestLiteProbe({ mode, userAgent, secure, hasXr: Boolean(xr), automated })) {
    const decision = resolveQuestLiteDecision({ mode, userAgent, secure, xrSupported: false })
    bootState = {
      resolved: true,
      active: decision.active,
      modeAtBoot: mode,
      reason: decision.reason,
      xrChecked: false,
      xrSupported: null,
    }
    if (decision.active) applyQuestLiteDefaultVrSharpness(true)
    notify()
    return Promise.resolve(bootState)
  }

  bootPromise = (async () => {
    let supported = false
    try {
      const probe = xr!.isSessionSupported('immersive-vr')
      const timeout = new Promise<boolean>(resolve => { setTimeout(() => resolve(false), 1500) })
      supported = Boolean(await Promise.race([probe, timeout]))
    } catch {
      supported = false
    }
    const decision = resolveQuestLiteDecision({ mode, userAgent, secure, xrSupported: supported })
    bootState = {
      resolved: true,
      active: decision.active,
      modeAtBoot: mode,
      reason: decision.reason,
      xrChecked: true,
      xrSupported: supported,
    }
    if (decision.active) applyQuestLiteDefaultVrSharpness(true)
    notify()
    return bootState
  })()
  return bootPromise
}

export function getQuestLiteBootState(): QuestLiteBootState {
  if (typeof window === 'undefined') return bootState ?? SERVER_STATE
  return initSyncState()
}

export function isQuestLiteActive(): boolean {
  return getQuestLiteBootState().active
}

/** Reuse the immersive-VR support result probed during Quest Lite boot (avoids probing WebXR twice). */
export function getCachedQuestXrSupport(): { checked: boolean; supported: boolean | null } {
  const s = getQuestLiteBootState()
  return { checked: s.xrChecked, supported: s.xrSupported }
}

/** True when changing the saved Quest Lite mode would produce a different profile after a reload. */
export function questLiteNeedsReload(savedMode: QuestLiteMode, state: QuestLiteBootState = getQuestLiteBootState()): boolean {
  if (!state.resolved) return false
  if (savedMode === 'lite') return !state.active
  if (savedMode === 'standard') return state.active
  // Auto: if boot ran on standalone Quest with XR support, Auto means Lite; otherwise Auto means Standard.
  const env = browserProbeEnv()
  const autoWouldBeLite = isStandaloneQuestUserAgent(env.userAgent) && env.secure && (state.xrChecked ? Boolean(state.xrSupported) : Boolean(env.xr))
  return autoWouldBeLite !== state.active
}

export function subscribeQuestLite(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useQuestLiteBoot(): QuestLiteBootState {
  return useSyncExternalStore(subscribeQuestLite, getQuestLiteBootState, () => SERVER_STATE)
}

export function useQuestLiteActive(): boolean {
  return useQuestLiteBoot().active
}

/** Test-only reset for clean unit test isolation. */
export function resetQuestLiteForTest(): void {
  bootState = null
  bootPromise = null
  notify()
}
