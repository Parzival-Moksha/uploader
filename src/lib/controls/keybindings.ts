// Every control of the Oasis in one table, and the player's own keys (the owner, 29 Nov: "real games need a real
// controls menu where you could set up your hotkeys"). Owned by Hipster; Settings > Controls shows it.
//
// An action is rebindable when its handler asks this table (matchesControl) instead of a fixed key. The others are
// listed with their keys as they are today and marked fixed: they move into the table as the one-mode controls land
// (Debugger's input state machine, src/lib/input-manager.ts). Defaults are today's keys, so the menu is true on day one.
//
// Bindings are KeyboardEvent.code values ('KeyM', 'F8', 'PageDown'), one per action for now; mouse and touch are
// described in words (they are not rebindable yet). Saved per browser in localStorage, read once and kept on globalThis
// so a hot reload and every window agree (the 'storage' event).

import { useSyncExternalStore } from 'react'

export type ControlGroup = 'move' | 'look' | 'select' | 'build' | 'talk' | 'combat' | 'menus'

export const CONTROL_GROUPS: Array<{ id: ControlGroup; label: string }> = [
  { id: 'move', label: 'Move' },
  { id: 'look', label: 'Look' },
  { id: 'select', label: 'Select and use' },
  { id: 'build', label: 'Build' },
  { id: 'talk', label: 'Talk' },
  { id: 'combat', label: 'Combat' },
  { id: 'menus', label: 'Menus' },
]

export type ControlId = 'menu' | 'spellbook' | 'character' | 'quest-log' | 'camera-mode' | 'next-agent'

export interface ControlDef {
  id: string
  group: ControlGroup
  label: string
  /** Rebindable: one KeyboardEvent.code. */
  code?: string
  /** Not rebindable yet: how it is done today, in words. */
  fixed?: string
}

/** The rebindable ones: their handlers call matchesControl(code, id). */
export const REBINDABLE: Record<ControlId, ControlDef> = {
  menu: { id: 'menu', group: 'menus', label: 'Main menu', code: 'KeyM' },
  spellbook: { id: 'spellbook', group: 'menus', label: 'Spell book', code: 'KeyB' },
  character: { id: 'character', group: 'menus', label: 'Character', code: 'KeyK' },
  'quest-log': { id: 'quest-log', group: 'menus', label: 'Quest log', code: 'KeyJ' },
  'camera-mode': { id: 'camera-mode', group: 'look', label: 'Camera: around a point, flying free, behind you', code: 'KeyC' },
  'next-agent': { id: 'next-agent', group: 'select', label: 'Next agent that needs you', code: 'KeyN' },
}

/** The rest, as they are today (src/components/forge/HelpPanel.tsx lists the same). */
export const FIXED_CONTROLS: ControlDef[] = [
  { id: 'walk', group: 'move', label: 'Walk', fixed: 'W A S D or the arrows' },
  { id: 'run', group: 'move', label: 'Run', fixed: 'Shift (hold)' },
  { id: 'walk-slow', group: 'move', label: 'Walk slowly', fixed: 'Space (hold)' },
  { id: 'fly-up-down', group: 'move', label: 'Up / down while flying free', fixed: 'Q / E' },
  { id: 'dance', group: 'move', label: 'Dance', fixed: 'X' },
  { id: 'mouse-look', group: 'look', label: 'Mouse-look on / off', fixed: 'Left click on the world, or tap Space; Esc gives the mouse back' },
  { id: 'zoom', group: 'look', label: 'Camera nearer / farther', fixed: 'Mouse wheel' },
  // E, F and T are read in several places (agent panels, chat, missions, browser windows); they become rebindable when
  // those handlers ask this table, with the one-mode controls.
  { id: 'agent-panel', group: 'select', label: "Nearest agent's panel (again to close)", fixed: 'E' },
  { id: 'agent-fullscreen', group: 'select', label: "Agent's full screen (again to close)", fixed: 'F' },
  { id: 'talk', group: 'talk', label: 'Talk to the agent next to you (microphone on / off)', fixed: 'T' },
  { id: 'select-object', group: 'select', label: 'Select an object and open its fields', fixed: 'Double click' },
  { id: 'agent-walk-to', group: 'select', label: 'The selected agent walks there', fixed: 'Right click on the ground' },
  { id: 'dismiss', group: 'select', label: 'Dismiss the open or selected agent (asks first)', fixed: 'Delete' },
  { id: 'pictures', group: 'select', label: 'Previous / next picture in the world', fixed: 'Page Up / Page Down' },
  { id: 'handles', group: 'build', label: 'Handles: move / turn / scale', fixed: 'R / T / Y' },
  { id: 'delete-object', group: 'build', label: 'Delete the selected object', fixed: 'Delete' },
  { id: 'undo', group: 'build', label: 'Undo / redo', fixed: 'Ctrl+Z / Ctrl+Y' },
  { id: 'copy-paste', group: 'build', label: 'Copy / paste (click where it goes)', fixed: 'Ctrl+C / Ctrl+V' },
  { id: 'dictate', group: 'talk', label: "Dictate into the open agent's box", fixed: 'Ctrl+Space' },
  { id: 'send', group: 'talk', label: 'Send what is in the box', fixed: 'Enter' },
  { id: 'cast', group: 'combat', label: 'Cast the armed spell or fire', fixed: 'Left click (in mouse-look)' },
  { id: 'mana', group: 'combat', label: 'Recharge mana', fixed: 'M (hold)' },
  { id: 'close', group: 'menus', label: 'Close the topmost thing; with nothing open, the menu', fixed: 'Esc' },
  { id: 'rest', group: 'menus', label: 'Rest (away); any key wakes', fixed: 'F8' },
  { id: 'panorama', group: 'menus', label: 'Panorama screenshot', fixed: 'Ctrl+Shift+P' },
]

/** On a phone or tablet (src/components/forge/MobileOasisControls.tsx). Not rebindable. */
export const TOUCH_CONTROLS: Array<{ label: string; how: string }> = [
  { label: 'Walk', how: 'The joystick, bottom left' },
  { label: 'Run', how: 'Hold DASH, above the joystick' },
  { label: 'Look around', how: 'Drag on the world' },
  { label: 'Place / fire / select', how: 'The big button, bottom right (its word changes with what you are doing)' },
  { label: 'Spell book, menu, world, character', how: 'The buttons down the left edge' },
  { label: 'Cancel placing', how: 'Cancel, at the top while placing' },
]

const KEY = 'oasis-keybindings'
interface Store { overrides: Partial<Record<ControlId, string>> | null; listeners: Set<() => void>; hooked: boolean }
const STORE_KEY = '__oasisKeybindings'
const store: Store = ((globalThis as Record<string, unknown>)[STORE_KEY] as Store | undefined)
  ?? ((globalThis as Record<string, unknown>)[STORE_KEY] = { overrides: null, listeners: new Set(), hooked: false } as Store)

function clean(raw: unknown): Partial<Record<ControlId, string>> {
  const out: Partial<Record<ControlId, string>> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, code] of Object.entries(raw as Record<string, unknown>)) {
    if (!(id in REBINDABLE) || typeof code !== 'string' || !/^[A-Za-z0-9]{1,24}$/.test(code)) continue
    // A key the fixed controls need, saved before they were refused (or by hand), is dropped too (Merge Goat).
    if (RESERVED[code] && code !== REBINDABLE[id as ControlId].code) continue
    out[id as ControlId] = code
  }
  return out
}

function overrides(): Partial<Record<ControlId, string>> {
  if (store.overrides) return store.overrides
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try { store.overrides = clean(JSON.parse(window.localStorage.getItem(KEY) || '{}')) } catch { store.overrides = {} }
  if (!store.hooked && typeof window.addEventListener === 'function') {
    store.hooked = true
    window.addEventListener('storage', event => {
      if (event.key !== KEY) return
      try { store.overrides = clean(JSON.parse(event.newValue || '{}')) } catch { store.overrides = {} }
      store.listeners.forEach(fn => fn())
    })
  }
  return store.overrides
}

/**
 * Keys a rebinding may not take: what walking, looking and the fixed controls need (Merge Goat, 29 Nov: binding the
 * spell book to W would break someone's walking). Clashes between rebindable actions are allowed and named instead.
 */
const RESERVED: Record<string, string> = {
  KeyW: 'walking', KeyA: 'walking', KeyS: 'walking', KeyD: 'walking',
  ArrowUp: 'walking', ArrowDown: 'walking', ArrowLeft: 'walking', ArrowRight: 'walking',
  ShiftLeft: 'running', ShiftRight: 'running', Space: 'walking slowly and mouse-look', Escape: 'closing things',
  Enter: 'sending', NumpadEnter: 'sending', Tab: 'moving between fields', Backspace: 'typing', Delete: 'deleting',
  KeyE: 'agent panels and flying down', KeyF: "agents' full screen", KeyT: 'talking', KeyQ: 'flying up',
  KeyR: 'the move handles', KeyY: 'the scale handles', KeyX: 'dancing', F8: 'resting',
}

/** Why this key cannot be bound (it belongs to a fixed control), or null when it can. */
export function reservedReason(code: string): string | null {
  return RESERVED[code] ? `${keyLabel(code)} is for ${RESERVED[code]}; pick another key` : null
}

/** The key that does this action now. */
export function controlCode(id: ControlId): string {
  return overrides()[id] ?? REBINDABLE[id].code!
}

/** Does this KeyboardEvent.code do this action? (What handlers call instead of comparing with a fixed key.) */
export function matchesControl(code: string | undefined | null, id: ControlId): boolean {
  return Boolean(code) && code === controlCode(id)
}

function save(next: Partial<Record<ControlId, string>>) {
  store.overrides = next
  try { window.localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
  store.listeners.forEach(fn => fn())
}

export function setControlCode(id: ControlId, code: string): boolean {
  if (reservedReason(code) && code !== REBINDABLE[id].code) return false
  const next = { ...overrides() }
  if (code === REBINDABLE[id].code) delete next[id]; else next[id] = code
  save(next)
  return true
}

export function resetControl(id: ControlId): void {
  const next = { ...overrides() }
  delete next[id]
  save(next)
}

export function resetAllControls(): void { save({}) }

/** Keys already used by something else (rebindable or fixed), for the menu's conflict line. */
export function conflictsFor(id: ControlId, code: string): string[] {
  const label = keyLabel(code)
  const hits: string[] = []
  for (const other of Object.keys(REBINDABLE) as ControlId[]) if (other !== id && controlCode(other) === code) hits.push(REBINDABLE[other].label)
  for (const f of FIXED_CONTROLS) if (f.fixed && new RegExp(`(^|[ /,(])${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[ /,)])`).test(f.fixed)) hits.push(f.label)
  return hits
}

/** 'KeyM' -> 'M', 'Digit1' -> '1', 'PageDown' -> 'Page Down', 'ArrowLeft' -> 'Left'. */
export function keyLabel(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^Numpad[0-9]$/.test(code)) return `Num ${code.slice(6)}`
  if (code.startsWith('Arrow')) return code.slice(5)
  return code.replace(/([a-z])([A-Z])/g, '$1 $2')
}

function subscribe(fn: () => void): () => void {
  overrides()
  store.listeners.add(fn)
  return () => { store.listeners.delete(fn) }
}

let snapshot: { key: string; value: Record<ControlId, string> } | null = null
function getSnapshot(): Record<ControlId, string> {
  const value = Object.fromEntries((Object.keys(REBINDABLE) as ControlId[]).map(id => [id, controlCode(id)])) as Record<ControlId, string>
  const key = JSON.stringify(value)
  if (!snapshot || snapshot.key !== key) snapshot = { key, value }
  return snapshot.value
}
const DEFAULTS = Object.fromEntries((Object.keys(REBINDABLE) as ControlId[]).map(id => [id, REBINDABLE[id].code!])) as Record<ControlId, string>

/** The current keys of the rebindable actions, for the menu (re-renders on a change in any window). */
export function useControlCodes(): Record<ControlId, string> {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULTS)
}
