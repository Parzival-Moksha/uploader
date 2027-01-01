// One shared rule for large panels on a phone (World, Spells, Character, Menu, Chat, Settings, Help,
// Academy's mission cards, and any future full-screen panel).
//
// A panel calls `usePhoneFullPanel(isOpen)` (one line). While at least one panel holds the lock,
// `document.documentElement` carries `data-phone-panel-open="1"`, and the shared CSS rule in
// `src/app/globals.css` hides every piece of phone screen furniture (left rail buttons, top pills,
// Fullscreen, Map, joystick, Jump, Dash, Emote, ESC, credits, vitals, FPS) without touching desktop.
// Any new piece of phone HUD furniture (e.g. a Map button under Fullscreen) just adds
// `data-phone-hud-chrome=""` and follows the rule automatically.
//
// Cleanup runs on Close, self-close, unmount, and world change, so the HUD always comes back.

import { useEffect, useId, useSyncExternalStore } from 'react'

export const GROUND_PANEL = 'ground-tools'
export const SKY_PANEL = 'sky-panel'
export const PHONE_PANEL_OPEN_ATTR = 'data-phone-panel-open'
export const PHONE_HUD_CHROME_ATTR = 'data-phone-hud-chrome'

interface PhonePanelStore {
  tokens: Set<string>
  listeners: Set<() => void>
}

const GLOBAL_KEY = '__oasisPhoneFullPanels'
const g = globalThis as Record<string, unknown>
const store: PhonePanelStore = (g[GLOBAL_KEY] as PhonePanelStore | undefined)
  ?? (g[GLOBAL_KEY] = { tokens: new Set<string>(), listeners: new Set<() => void>() })

function syncRootAttr(): void {
  if (typeof document === 'undefined' || !document.documentElement) return
  if (store.tokens.size > 0) {
    // Ground tools leave movement available; Sky hides the left rail on upright phones.
    // If every open token is ground/sky, prefer "ground" whenever ground is open (it already hides the rail and credits).
    // Any other panel above them still sets "1" and hides everything.
    let onlyGroundOrSky = true
    for (const token of store.tokens) {
      if (token !== GROUND_PANEL && token !== SKY_PANEL) {
        onlyGroundOrSky = false
        break
      }
    }
    const mode = onlyGroundOrSky
      ? (store.tokens.has(GROUND_PANEL) ? 'ground' : 'sky')
      : '1'
    document.documentElement.setAttribute(PHONE_PANEL_OPEN_ATTR, mode)
  } else {
    document.documentElement.removeAttribute(PHONE_PANEL_OPEN_ATTR)
  }
}

function notify(): void {
  syncRootAttr()
  store.listeners.forEach(fn => fn())
}

/** Register or release a phone full-panel lock by token. Safe to call repeatedly. */
export function setPhoneFullPanel(token: string, open: boolean): void {
  if (!token) return
  const had = store.tokens.has(token)
  if (open && !had) {
    store.tokens.add(token)
    notify()
  } else if (!open && had) {
    store.tokens.delete(token)
    notify()
  } else {
    syncRootAttr()
  }
}

/** Release every active phone full-panel lock (e.g. on world travel reset or in tests). */
export function clearPhoneFullPanels(): void {
  if (store.tokens.size === 0) {
    syncRootAttr()
    return
  }
  store.tokens.clear()
  notify()
}

export function hasOpenPhonePanel(): boolean {
  return store.tokens.size > 0
}

export function openPhonePanelCount(): number {
  return store.tokens.size
}

export function subscribePhoneFullPanels(listener: () => void): () => void {
  store.listeners.add(listener)
  return () => { store.listeners.delete(listener) }
}

/** Reactive selector: true while any large phone panel holds the shared lock. */
export function useHasOpenPhonePanel(): boolean {
  return useSyncExternalStore(subscribePhoneFullPanels, hasOpenPhonePanel, () => false)
}

/**
 * The world currently shown on screen: matches WorldMenu's identity so hosted `enterViewMode`
 * (which changes `viewingWorldId` without changing owned `activeWorldId`) still triggers
 * panel cleanup and restores phone screen furniture.
 */
export function displayedWorldIdForPanels(state: {
  isViewMode: boolean
  viewingWorldId: string | null | undefined
  activeWorldId: string | null | undefined
}): string | null {
  const id = state.isViewMode && state.viewingWorldId ? state.viewingWorldId : state.activeWorldId
  return id || null
}

/**
 * Opt a large panel into the shared phone HUD-hiding rule.
 * While `open` is true, all phone screen furniture hides; when `open` becomes false or the panel
 * unmounts (close button, self-close, or world change), the lock is released automatically.
 */
export function usePhoneFullPanel(open: boolean, id?: string): void {
  const autoId = useId()
  const token = id || autoId
  useEffect(() => {
    if (!open) return
    setPhoneFullPanel(token, true)
    return () => {
      setPhoneFullPanel(token, false)
    }
  }, [open, token])
}
