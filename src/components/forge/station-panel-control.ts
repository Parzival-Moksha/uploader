'use client'
// ░▒▓ A Studio station panel's keys and state (show worlds, step 2; lib/studio/station-panel.ts has the rules) ▓▒░
// E at the station he faces frees the mouse for its panel (the input manager's UI layer: pointer lock released, the
// walk and the look held); E or Esc again gives them back (mouse-look returns as it does after a menu). F is the quick
// change: off, auto, on as it was last. Every press plays his avatar's nearest "press a button" movement.

import { useSyncExternalStore } from 'react'
import { useOasisStore } from '@/store/oasisStore'
import { useInputManager } from '@/lib/input-manager'
import { stationById } from '@/lib/studio/studio-ids'
import { panelKindFor, quickNext, readPanel } from '@/lib/studio/station-panel'

const UI_LAYER = 'studio-station-panel'
/** His avatar's press (PlayerAvatar plays 'ual-interact' once on it). */
export const PLAYER_PRESS_EVENT = 'oasis:player-press'

let openId: string | null = null
const listeners = new Set<() => void>()
const emit = () => { for (const fn of listeners) fn() }
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }

/** The station whose panel has the mouse now, or null. */
export function stationPanelOpen(): string | null { return openId }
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
  useInputManager.getState().pushUILayer(UI_LAYER)
  playerPress()
  emit()
}

export function closeStationPanel(): void {
  if (!openId) return
  openId = null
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
      emit()
    }
  })
}

// The last 'on' each station had (its count, range, style or level), so F's off -> auto -> on brings it back.
const lastOn = new Map<string, string>()

/** Set a panel station's value (the store checks it against the station's own set) and remember its last 'on'. */
export function setPanelValue(id: string, value: string): void {
  const station = stationById(id)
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
  setPanelValue(id, quickNext(kind, current, lastOn.get(id) ?? null, station.details, Boolean(station.noAuto)))
  playerPress()
  return true
}
