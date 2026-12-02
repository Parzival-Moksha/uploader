// When may the page do optional heavy work in the background (Perf, 1 Dec, Anorak 13:03)? On a fresh start of 0.7.3
// under software rendering the crafted-scene thumbnail maker read back 12 pictures of 256 px, ~5.6 s each, between 1.3 s
// and 64 s after load (68 s of main thread), so a newcomer's first minute drew 1 frame a second. Optional picture work
// now waits until: the page has been open a while, nobody has touched it for a while, no first quest is up, and the
// browser draws with a real graphics chip; then one item at a time, each in a fresh slot.

import { getFirstQuests } from './first-quests/state'

/** Not in a newcomer's first minutes. */
export const BACKGROUND_AFTER_LOAD_MS = 3 * 60_000
/** Nobody has touched the page for this long. */
export const BACKGROUND_IDLE_MS = 20_000
/** How often a waiting job looks again. */
export const BACKGROUND_POLL_MS = 5_000

export interface BackgroundInput {
  nowMs: number
  loadedAtMs: number
  lastInputMs: number
  questUp: boolean
  softwareRenderer: boolean
  hidden: boolean
}

export function backgroundWorkAllowed(i: BackgroundInput): boolean {
  if (i.softwareRenderer || i.questUp || i.hidden) return false
  if (i.nowMs - i.loadedAtMs < BACKGROUND_AFTER_LOAD_MS) return false
  return i.nowMs - i.lastInputMs >= BACKGROUND_IDLE_MS
}

/** A software rasterizer (SwiftShader, llvmpipe, Microsoft Basic Render Driver): picture read-backs take seconds. */
export function isSoftwareRendererName(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name)
}

// ── Page-side state ──
let lastInputMs = 0
let wired = false
let software: boolean | null = null

function wire(): void {
  if (wired || typeof window === 'undefined') return
  wired = true
  lastInputMs = performance.now()
  const touch = () => { lastInputMs = performance.now() }
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const) {
    window.addEventListener(type, touch, { passive: true, capture: true })
  }
}

/** Asked once: which chip draws this page. A context that cannot say counts as software (the cautious side). */
export function softwareRenderer(): boolean {
  if (software !== null) return software
  if (typeof document === 'undefined') return (software = true)
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return (software = true)
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
    software = isSoftwareRendererName(name)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    software = true
  }
  return software
}

export function backgroundWorkAllowedNow(): boolean {
  wire()
  return backgroundWorkAllowed({
    nowMs: performance.now(),
    loadedAtMs: 0, // performance.now() counts from the page's start
    lastInputMs,
    questUp: getFirstQuests().active,
    softwareRenderer: softwareRenderer(),
    hidden: typeof document !== 'undefined' && document.hidden,
  })
}

/** Resolves when a background slot is open; false when cancelled meanwhile. Never resolves on software rendering. */
export async function waitForBackgroundSlot(cancelled: () => boolean = () => false): Promise<boolean> {
  wire()
  while (!cancelled()) {
    if (backgroundWorkAllowedNow()) return true
    await new Promise(resolve => setTimeout(resolve, BACKGROUND_POLL_MS))
  }
  return false
}
