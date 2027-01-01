// The one look of every menu in the Oasis (the UI kit, src/components/ui-kit). Owned by Hipster.
//
// The owner, 2026-11-19 (45:30): "the real Oasis will have an option for both… do you want a texture behind
// your menus, or do you want just blur and transparency… one big setting [that] will flip every menu."
// So: one style for all menus (glass, forged, parchment, terminal), and for glass its blur, see-through and colour.
// Kit components read this; a menu built with the kit changes with it and needs no code of its own.

import { useSyncExternalStore } from 'react'
import { CURSOR_SETS, DEFAULT_CURSOR_SET, applyCursorSet, type CursorSetId } from './cursors'
import { applyTries } from './tries'
import { setRailLook } from '@/lib/rail-look'

export type MenuStyleId = 'glass' | 'forged' | 'parchment' | 'terminal'

export const MENU_STYLES: Array<{ id: MenuStyleId; label: string; blurb: string }> = [
  { id: 'glass', label: 'Glass', blurb: 'See-through with blur on a colour you pick. The world stays visible.' },
  { id: 'forged', label: 'Forged', blurb: 'Jewelled iron frames, stone plates, gold letters. The spell book\'s material.' },
  { id: 'parchment', label: 'Parchment', blurb: 'Old papyrus paper with warm walnut scroll borders and dark sepia ink.' },
  { id: 'terminal', label: 'Terminal', blurb: 'Phosphor green & amber TUI, ASCII box frames, monospace, light scanline.' },
]

export type ToggleLookId = 'gem' | 'lever' | 'flip' | 'plate' | 'slide'

/** Switch designs (the owner, 2026-11-20: toggles "look so noob, so web… give me a couple of other options"). */
export const TOGGLE_LOOKS: Array<{ id: ToggleLookId; label: string; blurb: string }> = [
  { id: 'gem', label: 'Gem socket', blurb: 'An iron socket; on, an emerald glows in it. Off, the socket is empty.' },
  { id: 'lever', label: 'Rune lever', blurb: 'A brass lever that throws over; on, the rune under it lights.' },
  { id: 'flip', label: 'Flip switch', blurb: 'A machine switch on a riveted plate, up for on, with a lamp.' },
  { id: 'plate', label: 'Check plate', blurb: 'A small framed stone; on, a gold check is set in it.' },
  { id: 'slide', label: 'Slide', blurb: 'The sliding switch of before, in the menu style.' },
]

export interface MenuLook {
  style: MenuStyleId
  /** The switch design of every toggle in the Oasis. */
  toggle: ToggleLookId
  /** Glass: backdrop blur in CSS pixels. */
  blur: number
  /** Glass: 0 = solid, 100 = fully see-through. */
  transparency: number
  /** Glass: the colour behind the text, #rrggbb. */
  color: string
  /** The mouse cursors (src/lib/ui-kit/cursors.ts); 'system' is the computer's own. */
  cursor: CursorSetId
}

/** Defaults: blur 4 px and 70% dark tint (30% see-through) on Glass for crisp daylight readability (owner, 31 Dec). */
export const DEFAULT_MENU_LOOK: MenuLook = { style: 'forged', toggle: 'gem', blur: 4, transparency: 30, color: '#0a121e', cursor: DEFAULT_CURSOR_SET }
export const MENU_BLUR_MAX = 24
export const MENU_SWATCHES = ['#1f2125', '#0b0c10', '#2a2d34', '#141a2a', '#1d1430', '#122326', '#2b1518', '#1a2416', '#2a2216', '#3a3f4a']

const KEY = 'oasis-menu-look'
const OLD_KEY = 'oasis-settings-look'

export function sanitizeMenuLook(raw: unknown): MenuLook {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback)
  // Retired theme migration (owner, 31 Dec): players whose saved theme was 'rune' land on 'terminal'.
  const rawStyle = r.style === 'rune' ? 'terminal' : r.style
  return {
    style: MENU_STYLES.some(s => s.id === rawStyle) ? (rawStyle as MenuStyleId) : DEFAULT_MENU_LOOK.style,
    toggle: TOGGLE_LOOKS.some(t => t.id === r.toggle) ? (r.toggle as ToggleLookId) : DEFAULT_MENU_LOOK.toggle,
    blur: num(r.blur, 0, MENU_BLUR_MAX, DEFAULT_MENU_LOOK.blur),
    transparency: num(r.transparency, 0, 100, DEFAULT_MENU_LOOK.transparency),
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color.toLowerCase() : DEFAULT_MENU_LOOK.color,
    cursor: CURSOR_SETS.some(c => c.id === r.cursor) ? (r.cursor as CursorSetId) : DEFAULT_MENU_LOOK.cursor,
  }
}

/** Background colour (with its see-through) and backdrop filter of a glass surface. */
export function glassStyle(look: Pick<MenuLook, 'blur' | 'transparency' | 'color'>): { backgroundColor: string; backdropFilter: string; WebkitBackdropFilter: string } {
  const r = parseInt(look.color.slice(1, 3), 16)
  const g = parseInt(look.color.slice(3, 5), 16)
  const b = parseInt(look.color.slice(5, 7), 16)
  const alpha = Math.round((1 - look.transparency / 100) * 1000) / 1000
  const filter = look.blur > 0 ? `blur(${look.blur}px)` : 'none'
  return { backgroundColor: `rgba(${r}, ${g}, ${b}, ${alpha})`, backdropFilter: filter, WebkitBackdropFilter: filter }
}

/**
 * The look lives on globalThis, not in this module: a hot reload gives later panels a fresh module, and with module
 * state they read a fresh copy while earlier panels kept the old one (the owner, 2026-11-21: the agent panel "sometimes
 * textured… sometimes just the vanilla glass… it switches"). And every window of the Oasis follows the latest choice
 * at once through the 'storage' event.
 */
interface LookStore { current: MenuLook | null; listeners: Set<() => void>; storageHooked: boolean }
const STORE_KEY = '__oasisMenuLook'
const store: LookStore = ((globalThis as Record<string, unknown>)[STORE_KEY] as LookStore | undefined)
  ?? ((globalThis as Record<string, unknown>)[STORE_KEY] = { current: null, listeners: new Set(), storageHooked: false } as LookStore)
// A reloaded module may know a field the kept look lacks.
if (store.current) store.current = sanitizeMenuLook(store.current)

/** Kit CSS reads these from the page root, so even plain CSS can follow the look. */
function publish(look: MenuLook) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const glass = glassStyle(look)
  root.dataset.menuStyle = look.style
  root.style.setProperty('--kit-glass-bg', glass.backgroundColor)
  root.style.setProperty('--kit-glass-blur', glass.backdropFilter)
  applyCursorSet(look.cursor)
  applyTries()
}

function notify() { store.listeners.forEach(fn => fn()) }

/** Another window of this origin chose a look: take it. Hooked once per page, whatever reloads. */
function hookOtherWindows() {
  if (store.storageHooked || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
  store.storageHooked = true
  window.addEventListener('storage', (event: StorageEvent | { key: string | null; newValue: string | null }) => {
    if (event.key !== KEY || !event.newValue) return
    let next: MenuLook
    try { next = sanitizeMenuLook(JSON.parse(event.newValue)) } catch { return }
    const prevStyle = store.current?.style
    store.current = next
    if (prevStyle && prevStyle !== next.style) setRailLook(next.style)
    publish(next)
    notify()
  })
}

export function getMenuLook(): MenuLook {
  if (store.current) return store.current
  if (typeof window === 'undefined') return DEFAULT_MENU_LOOK
  try {
    const saved = window.localStorage.getItem(KEY)
    // The owner's Settings-only look of 2026-11-19 carries over (its blur, see-through and colour).
    store.current = sanitizeMenuLook(saved ? JSON.parse(saved) : JSON.parse(window.localStorage.getItem(OLD_KEY) || '{}'))
  } catch {
    store.current = DEFAULT_MENU_LOOK
  }
  publish(store.current)
  return store.current
}

export function setMenuLook(patch: Partial<MenuLook>): void {
  const prev = getMenuLook()
  const next = sanitizeMenuLook({ ...prev, ...patch })
  store.current = next
  try { window.localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
  // Switching the menu theme updates the left-rail buttons in lockstep so theme swaps feel unified.
  if (patch.style !== undefined) setRailLook(next.style)
  publish(next)
  notify()
}

export function subscribeMenuLook(fn: () => void): () => void {
  hookOtherWindows()
  store.listeners.add(fn)
  return () => { store.listeners.delete(fn) }
}

export function useMenuLook(): MenuLook {
  return useSyncExternalStore(subscribeMenuLook, getMenuLook, () => DEFAULT_MENU_LOOK)
}
