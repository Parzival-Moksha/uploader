'use client'
// ░▒▓ A Studio station panel's keys and state (show worlds, step 2; lib/studio/station-panel.ts has the rules) ▓▒░
// E at the station he faces frees the mouse for its panel (the input manager's UI layer: pointer lock released, the
// walk and the look held); E or Esc again gives them back (mouse-look returns as it does after a menu). F is the quick
// change: off, auto, on as it was last. Every press plays his avatar's nearest "press a button" movement.

import { useSyncExternalStore } from 'react'
import { useOasisStore } from '@/store/oasisStore'
import { useInputManager } from '@/lib/input-manager'
import { stationById, stationStatus } from '@/lib/studio/studio-ids'
import { panelKindFor, quickNext, readPanel } from '@/lib/studio/station-panel'
import { pauseLimit, pauseRows } from '@/lib/studio/pause-demo'
import { AMOUNTS } from '@/lib/studio/sfx-tiles'
import { matchesControl } from '@/lib/controls/keybindings'
import { studioStationLocked } from '@/lib/studio/studio-locks'
import { SHOW_SWITCH_ID } from '@/lib/studio/shows'

/** The input manager's layer an open station panel holds. */
export const STATION_PANEL_LAYER = 'studio-station-panel'
const UI_LAYER = STATION_PANEL_LAYER
/** His avatar's press (PlayerAvatar plays 'ual-interact' once on it). */
export const PLAYER_PRESS_EVENT = 'oasis:player-press'

let openId: string | null = null
let openSession = 0
const listeners = new Set<() => void>()
const emit = () => { for (const fn of listeners) fn() }
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }

/** The station whose panel has the mouse now, or null. */
export function stationPanelOpen(): string | null { return openId }
/** Changes synchronously on close/switch/reopen, even if React batches the intermediate states. */
export function stationPanelSession(): number { return openSession }
export function subscribeStationPanelSession(listener: () => void): () => void { return subscribe(listener) }
export function useStationPanelOpen(id: string): boolean {
  return useSyncExternalStore(subscribe, () => openId === id, () => false)
}

export function playerPress(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(PLAYER_PRESS_EVENT))
}

export function openStationPanel(id: string): void {
  if (openId === id) {
    // Open here but its layer gone (should not happen now: see below): put the layer back rather than do nothing.
    if (!useInputManager.getState()._uiLayerStack.includes(UI_LAYER)) useInputManager.getState().pushUILayer(UI_LAYER)
    return
  }
  if (openId) closeStationPanel()
  openId = id
  ++openSession
  useInputManager.getState().pushUILayer(UI_LAYER)
  playerPress()
  emit()
}

export function closeStationPanel(): void {
  if (!openId) return
  openId = null
  ++openSession
  useInputManager.getState().popUILayer(UI_LAYER)
  emit()
}

/** E at a station: its panel opens, or closes when it is the one open (the owner, 4 Dec: 'if I hit E nothing happens'). */
export function toggleStationPanel(id: string): void {
  if (openId === id) closeStationPanel()
  else openStationPanel(id)
}

// The panel is open exactly while its layer is on the input manager's stack. A click on the world hands control back to
// it by popping every layer (CameraController), and so does entering a placement: the panel closes with its layer. Before
// this it stayed 'open' with no layer (the owner, 4 Dec, with a free mouse: a click on the world, then the panel still
// read 'E close', F worked, and E did nothing: the station's E took the key to open what was already open).
if (typeof window !== 'undefined') {
  useInputManager.subscribe((state, prev) => {
    if (openId && prev._uiLayerStack.includes(UI_LAYER) && !state._uiLayerStack.includes(UI_LAYER)) {
      openId = null
      ++openSession
      emit()
    }
  })
}

// E closes the open panel before anything else hears it (Hustler's 0.7.7 gate, 4 Dec: after stepping a value with the
// arrows, E no longer closed it at Captions, Filler words and Shorts, while Esc and a click still did). The panel's own
// key handler is added when it opens, so it runs after every window listener added before it, and one of those took E
// at that moment. This one is added when this module loads, before any component adds its own, so the open panel hears
// E first. Typing in a field of the panel (the show switch's new-show name) keeps its E.
export function stationPanelKey(event: KeyboardEvent): boolean {
  if (!openId || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return false
  // + at the open show switch is New Show, whatever key E or F is bound to (Merge Kid, 9 Dec: with Use on Equal, Shift+=
  // closed the switch here, and a keyboard without a numpad had no New Show).
  if (openId === SHOW_SWITCH_ID && isNewShowKey(event)) return false
  if (!matchesControl(event.code, 'use')) return false
  const target = event.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return false
  event.preventDefault()
  event.stopImmediatePropagation()
  closeStationPanel()
  return true
}
if (typeof window !== 'undefined') window.addEventListener('keydown', stationPanelKey, true)

/** The show switch's New Show key: + (Shift allowed, for keyboards that type + on =) or the numpad's +, never with
 *  Ctrl, Meta or Alt (that is the browser's zoom). Decided by the character, before any bound physical key. */
export function isNewShowKey(event: { key: string; code: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): boolean {
  return (event.key === '+' || event.code === 'NumpadAdd') && !event.ctrlKey && !event.metaKey && !event.altKey
}

// The last 'on' each station had (its count, range, style or level), so F's off -> auto -> on brings it back.
const lastOn = new Map<string, string>()

/** Set a panel station's value (the store checks it against the station's own set) and remember its last 'on'. */
export function setPanelValue(id: string, value: string): void {
  // A station this machine lacks the skill for does not turn: the change opens its quest (the Academy's reader) instead.
  // Its panel closes first, so one thing is open and E closes that (the 0.7.8 gate, 5 Dec, a fresh machine without the
  // transcriber: the arrows opened the quest over the open panel, E closed the panel, and the quest left open took the
  // next station's E).
  // Only where the quest does open: a station Tyler's job does not do yet ('soon', 'always') answers with its line and
  // never opens one (the store checks that first), so its panel stays.
  const station = stationById(id)
  if (openId === id && station && stationStatus(station.key) === 'works' && studioStationLocked(id)) closeStationPanel()
  const kind = panelKindFor(station?.key)
  if (kind) {
    const mode = readPanel(kind, value, station?.details ?? []).mode
    if (mode !== 'off' && mode !== 'auto') lastOn.set(id, value)
  }
  void useOasisStore.getState().interactSpatialWebObject(id, 'change', value)
}

/** F at a panel station: the quick change. False when it is not one (its drum turns as before). */
export function quickChangePanel(id: string): boolean {
  const station = stationById(id)
  const kind = panelKindFor(station?.key)
  if (!station || !kind) return false
  const object = useOasisStore.getState().spatialWebObjects.find(o => o.id === id)
  const current = object?.value
  const now = readPanel(kind, current, station.details)
  if (now.mode !== 'off' && now.mode !== 'auto' && typeof current === 'string') lastOn.set(id, current)
  // F follows the visible steps, including older saved millisecond settings.
  if (station.key === 'pacing') {
    const rows = pauseRows(now)
    const next = rows[rows.findIndex(row => row.ms === pauseLimit(now)) + 1]
    setPanelValue(id, next ? 'on:' + next.key : 'off')
  } else if (station.key === 'sfx') {
    const amount = now.mode === 'off' ? 'off' : now.choice || 'medium'
    const next = AMOUNTS[AMOUNTS.findIndex(([key]) => key === amount) + 1]
    setPanelValue(id, next ? 'on:' + next[0] : 'off')
  } else setPanelValue(id, quickNext(kind, current, lastOn.get(id) ?? null, station.details, Boolean(station.noAuto)))
  playerPress()
  return true
}
