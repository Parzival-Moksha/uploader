// Frame cap (Anorak 1 Dec, from Hacker's measure of the owner's own window: 165 frames a second on a 165 Hz screen,
// 1.5-2 cores and 25-40% of the GPU all day, the laptop in the 90s C). The world draws at most `frameCap` times a
// second (60 by default; Settings > Graphics raises it or turns it off), and at most UNFOCUSED_FPS while the window is
// not in front. VR is never capped (the headset paces it). Pure pieces here; FrameCap.tsx drives the canvas.

import { useSyncExternalStore } from 'react'

export const FRAME_CAPS = [30, 60, 90, 120, 144, 0] as const
export type FrameCap = typeof FRAME_CAPS[number]
export const FRAME_CAP_DEFAULT: FrameCap = 60
/** While the window is not in front (still visible: a covered or hidden one rests, away-mode.ts). */
export const UNFOCUSED_FPS = 30

/** Frames a second to draw, or null for no cap (as fast as the screen refreshes). */
export function targetFps(cap: number, focused: boolean): number | null {
  const own = cap > 0 ? cap : null
  if (focused) return own
  return own === null ? UNFOCUSED_FPS : Math.min(own, UNFOCUSED_FPS)
}

/** A frame may come this much early: the screen's own refresh ticks rarely land on the target exactly. */
const EARLY_MS = 2

/**
 * Decides on each screen refresh whether this one draws. Keeps the phase, so a 165 Hz screen capped at 60 draws every
 * 2nd or 3rd refresh and averages 60, instead of always the 3rd (55).
 */
export class FramePacer {
  private next: number | null = null

  due(nowMs: number, fps: number): boolean {
    const interval = 1000 / fps
    if (this.next === null || nowMs - this.next > interval * 2) { this.next = nowMs + interval; return true }
    if (nowMs < this.next - EARLY_MS) return false
    this.next += interval
    return true
  }

  reset(): void { this.next = null }
}

// ── Is the window in front? ──
const focusListeners = new Set<() => void>()
let focusWired = false
function wireFocus(): void {
  if (focusWired || typeof window === 'undefined') return
  focusWired = true
  const fire = () => focusListeners.forEach(listener => listener())
  window.addEventListener('focus', fire)
  // Focus moving into an iframe (an in-world browser window) fires blur before the iframe holds it: look again once
  // it has settled (Merge Goat, 1 Dec: the world dropped to 30 while the owner worked inside one).
  window.addEventListener('blur', () => { fire(); window.setTimeout(fire, 0) })
  document.addEventListener('visibilitychange', fire)
}
/** The window is in front: it has focus, or one of its iframes (an in-world browser window) does. */
export function windowFocused(): boolean {
  if (typeof document === 'undefined') return true
  return document.hasFocus() || document.activeElement?.tagName === 'IFRAME'
}
function subscribeFocus(listener: () => void): () => void {
  wireFocus()
  focusListeners.add(listener)
  return () => { focusListeners.delete(listener) }
}
export function useWindowFocused(): boolean {
  return useSyncExternalStore(subscribeFocus, windowFocused, () => true)
}
