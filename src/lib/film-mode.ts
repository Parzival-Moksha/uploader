// ░▒▓ FILM MODE — one key hides everything that is not the world (the owner, 1 Jan 2027) ▓▒░
// He films walkthroughs: "on the filmed walkthru we cannot have these errors flashing". While it is on, the page shows the
// 3D picture only. The hiding is one CSS rule on <html data-oasis-film> (globals.css), not a list of parts, so whatever
// arrives while it is on is hidden too, from its first frame. Nothing is unmounted: a second press brings all of it back.
//   - On: the Film mode key (Settings > Controls, H) through Scene.tsx, or "Film mode" in the main menu.
//   - Off: the same key only. Esc keeps its work in the world (the mouse back after mouse-look, out of a station) and opens
//     no menu: he presses it while filming. Never saved: a reload always starts with everything showing.
//   - The keys that open a window over the world do nothing while it is on: an unseen window would take his keys.

import { useSyncExternalStore } from 'react'
import { matchesControl, NEARBY_AGENT_CONTROLS, type ControlId } from './controls/keybindings'

export const FILM_ATTRIBUTE = 'data-oasis-film'

interface Store { on: boolean; listeners: Set<() => void>; hooked: boolean }
const KEY = '__oasisFilmMode'
const g = globalThis as Record<string, unknown>
// On globalThis, like the layers: a hot reload must not split it.
const store: Store = (g[KEY] as Store | undefined) ?? (g[KEY] = { on: false, listeners: new Set(), hooked: false } as Store)

export function isFilmMode(): boolean { return store.on }

export function setFilmMode(on: boolean): void {
  if (store.on === on) return
  store.on = on
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute(FILM_ATTRIBUTE, on)
  store.listeners.forEach(fn => fn())
}

export function subscribeFilmMode(fn: () => void): () => void {
  store.listeners.add(fn)
  return () => { store.listeners.delete(fn) }
}

export function useFilmMode(): boolean {
  return useSyncExternalStore(subscribeFilmMode, isFilmMode, () => false)
}

/** Run it now, or once Film mode ends (a moment nobody would see, or hear the reason of). Returns a cancel. */
export function whenNotFilming(fn: () => void): () => void {
  if (!store.on) { fn(); return () => {} }
  const off = subscribeFilmMode(() => {
    if (store.on) return
    off()
    fn()
  })
  return off
}

/** What these keys open lies over the world, or asks something over it. */
const OPENS_A_WINDOW: readonly ControlId[] = [
  'menu', 'spellbook', 'character', 'quest-log', 'key-hints', 'next-agent', 'rest', 'delete', ...NEARBY_AGENT_CONTROLS,
]

type FilmKey = Pick<KeyboardEvent, 'key' | 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

/** What a key does while Film mode is on: end it, nothing at all, or (null) what it always does. */
export function filmKeyAction(event: FilmKey, typing: boolean): 'end' | 'swallow' | null {
  if (typing || event.ctrlKey || event.metaKey || event.altKey) return null
  if (!event.shiftKey && matchesControl(event.code, 'film-mode')) return event.repeat ? 'swallow' : 'end'
  // Enter opens the room's chat box, or answers a card nobody sees.
  if (event.key === 'Enter') return 'swallow'
  return OPENS_A_WINDOW.some(id => matchesControl(event.code, id)) ? 'swallow' : null
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el?.tagName) return false
  // A slider or a checkbox keeps the focus after a click, but nobody types in it: the key must still bring all back.
  if (el.tagName === 'INPUT') return !['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'].includes((el as HTMLInputElement).type)
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

// Registered when this module loads (lib/ui-kit/layers.ts imports it first), so before every listener a component adds.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !store.hooked) {
  store.hooked = true
  window.addEventListener('keydown', event => {
    if (!store.on) return
    const action = filmKeyAction(event, isTyping(event.target))
    if (!action) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (action === 'end') setFilmMode(false)
  }, { capture: true })
}
