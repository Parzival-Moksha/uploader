// ░▒▓ THE 3D PILL DECK — R to read (the owner, 12 Dec 21:13, through Anorak) ▓▒░
// Walk up to a card: a "[R] Read" badge shows under it; R (or a click on the badge) opens that card full screen as
// plain page text (1:1 sharp, scrolls, Open original, the glass controls); R again or Esc goes back to walking.
// R, not E or F: the agents that follow him use those. Pure: which card is meant, and when R may act.

import type { InputState } from '@/lib/input-manager'

/** How near (on the ground, to the nearest point of its face) a card counts as "next to you". */
export const PILL_READ_REACH = 3.5
/** How far the crosshair may be from a card it picks. */
export const PILL_READ_AIM_REACH = 9

export interface PillReadPlace { id: string; position: [number, number, number]; yaw: number; w: number }

/**
 * The card R reads: the one under the crosshair (aimed, already checked: its front, nothing drawn nearer), else the
 * nearest card whose front faces you (and the camera) within reach, somewhere ahead of the camera, and that you can actually see there
 * (`canSee`: no wall between; asked only of the cards that pass the cheap checks). The card already shown keeps the badge
 * a little longer, so walking between two cards does not flick it back and forth.
 */
export function pillReadTarget(
  places: readonly PillReadPlace[],
  actor: [number, number],
  eye: [number, number],
  look: [number, number],
  opts: { aimed?: string | null; current?: string | null; reach?: number; canSee?: (id: string) => boolean } = {},
): string | null {
  if (opts.aimed && places.some(p => p.id === opts.aimed)) return opts.aimed
  const reach = opts.reach ?? PILL_READ_REACH
  const ll = Math.hypot(look[0], look[1]) || 1
  const lx = look[0] / ll, lz = look[1] / ll
  const near: Array<{ id: string; score: number }> = []
  for (const p of places) {
    const nx = Math.sin(p.yaw), nz = Math.cos(p.yaw) // the face looks along its normal
    const tx = nz, tz = -nx // along the card, left to right
    const vx = actor[0] - p.position[0], vz = actor[1] - p.position[2]
    const facing = nx * vx + nz * vz
    if (facing <= 0.05) continue // beside it in its own plane, or behind it: the frosted back, nothing to read
    // the camera too: him in front of it but the camera round the back sees only the frosted back (Merge Kid, 12 Dec)
    if (nx * (eye[0] - p.position[0]) + nz * (eye[1] - p.position[2]) <= 0.05) continue
    const along = Math.max(-p.w / 2, Math.min(p.w / 2, tx * vx + tz * vz))
    const d = Math.hypot(vx - tx * along, vz - tz * along)
    const own = p.id === opts.current
    if (d > reach + (own ? 0.5 : 0)) continue
    const ex = p.position[0] - eye[0], ez = p.position[2] - eye[1]
    const el = Math.hypot(ex, ez) || 1
    if ((ex * lx + ez * lz) / el < (own ? 0 : 0.2)) continue // behind the camera, or far off to the side
    near.push({ id: p.id, score: d - (own ? 0.4 : 0) })
  }
  near.sort((a, b) => a.score - b.score)
  // nearest first: a card behind a wall gives way to the next one he can see (Merge Kid, 12 Dec)
  return near.find(c => !opts.canSee || opts.canSee(c.id))?.id ?? null
}

/** The kit layers that are a window over the world (the HUD, toasts and tooltips are not). */
const BLOCKING_LAYERS = new Set(['panel', 'place', 'menu', 'dialog', 'splash'])
const WALKING: ReadonlySet<InputState> = new Set<InputState>(['orbit', 'noclip', 'third-person'])

export interface PillReadSnapshot {
  inputState: InputState
  /** The input manager's UI layer stack (pointer-free windows). */
  uiLayers: readonly string[]
  /** The topmost open kit layer (lib/ui-kit/layers), or null. */
  topLayer: string | null
  /** A 3D window is full screen (E / F on a browser or agent window). */
  windowFocused: boolean
  /** A built object is selected and R moves its handles. */
  buildHandles: boolean
}

/** May R open a card now (also: is the badge shown)? Only while walking with nothing else open over the world. */
export function pillReadMayOpen(s: PillReadSnapshot): boolean {
  if (!WALKING.has(s.inputState)) return false
  if (s.uiLayers.length > 0) return false
  if (s.topLayer && BLOCKING_LAYERS.has(s.topLayer)) return false
  if (s.windowFocused || s.buildHandles) return false
  return true
}

/** A keydown that is a plain press (no Ctrl / Alt / Meta / Shift chord, not held, not typed into a field). */
export function isPlainPress(e: { ctrlKey: boolean; altKey: boolean; metaKey: boolean; shiftKey: boolean; repeat: boolean }, typing: boolean): boolean {
  return !typing && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey
}

/** Scroll position as a share of what can scroll (0 at the top), and back: the reader opens where the card was. */
export function scrollShare(top: number, scrollHeight: number, clientHeight: number): number {
  const room = scrollHeight - clientHeight
  return room > 0 ? Math.max(0, Math.min(1, top / room)) : 0
}

/** Below this the card stops shrinking and the reader scrolls instead (a phone on its side with the toolbar wrapped). */
export const PILL_READER_MIN_H = 120

/**
 * The reader's box on screen and its zoom: the card's own page, grown to the window (wider than a portrait card, so
 * shots and text breathe), laid out at box / zoom CSS pixels and shown with CSS zoom, so the words are the browser's
 * own text, sharp at any size (no texture, no transform scale). `textScale` is the reader's A- / A+.
 */
export function pillReaderBox(view: { w: number; h: number }, card: { w: number; h: number }, textScale = 1, chrome = 64): { w: number; h: number; zoom: number; layoutW: number; layoutH: number } {
  // `chrome`: what the reader puts above the card (its toolbar as measured, wrapped or not, plus the gap); 24 is the
  // padding. The card takes what is really left: a small window gets a small card, never one taller than the room
  // (the reader still scrolls as a last resort below PILL_READER_MIN_H).
  const h = Math.max(PILL_READER_MIN_H, Math.floor(view.h - chrome - 24))
  const aspect = Math.max(card.w / card.h, 1.25)
  const w = Math.max(160, Math.floor(Math.min(view.w - 32, aspect * h)))
  const zoom = Math.max(0.6, Math.min(1.5, h / card.h)) * Math.max(0.6, Math.min(2, textScale))
  return { w, h, zoom, layoutW: w / zoom, layoutH: h / zoom }
}
