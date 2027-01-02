// Every control of the Oasis in one table, and the player's own keys (the owner, 29 Nov: "real games need a real
// controls menu where you could set up your hotkeys"). Owned by Hipster; Settings > Controls shows it.
//
// An action is rebindable when its handlers ask this table (matchesControl, controlCodes) instead of a fixed key. The
// rest are listed with their keys as they are today and marked fixed (the mouse, Esc, Enter, the Ctrl chords). Ids
// name the action, not the key, so the one-mode controls (specs/one-mode-input.md) only change defaults. Defaults are
// today's keys, so nothing changes until someone rebinds.
//
// Each rebindable action has a main key and maybe extra ones (W and Up both walk forward). Rebinding replaces the main
// key; the extra ones stay. Taking a key another action uses as its main key MOVES it: that action is left without
// a main key (the menu says so) until it gets one or is reset. Actions that share a key by default, in different
// places (E uses things and is "down" when flying; T talks and turns the handles; the video arrows also walk), keep
// sharing it: a key never moves between two actions that both have it by default (Debugger, 29 Nov). Keys only the fixed controls and text fields need are
// refused. Saved per browser in localStorage, kept on globalThis so a hot reload and every window agree.

// No React here: the village's key tables (and the API routes that import them) read this file; the hooks are in
// ./use-keybindings.ts.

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

export const NEARBY_AGENT_CONTROLS = ['nearby-agent-1', 'nearby-agent-2', 'nearby-agent-3'] as const

export type ControlId =
  | 'walk-forward' | 'walk-back' | 'walk-left' | 'walk-right' | 'run' | 'jump' | 'walk-slow' | 'fly-up' | 'fly-down' | 'sit' | 'dance'
  | 'camera-mode'
  | 'use' | 'carry' | 'focus' | 'read' | 'room-talk' | 'next-agent' | 'picture-prev' | 'picture-next' | 'video-play' | 'video-back' | 'video-forward' | 'talk' | 'delete'
  | (typeof NEARBY_AGENT_CONTROLS)[number]
  | 'handle-move' | 'handle-turn' | 'handle-scale'
  | 'menu' | 'map' | 'spellbook' | 'character' | 'quest-log' | 'key-hints' | 'film-mode' | 'rest'

export interface ControlDef {
  id: string
  group: ControlGroup
  label: string
  /** Rebindable: the main key (a KeyboardEvent.code). */
  code?: string
  /** Rebindable: extra keys that always do it too (not changed by a rebinding). */
  alt?: string[]
  /** Not rebindable yet: how it is done today, in words. */
  fixed?: string
}

/** The rebindable ones, in menu order within their group. */
export const REBINDABLE: Record<ControlId, ControlDef> = {
  'walk-forward': { id: 'walk-forward', group: 'move', label: 'Walk forward', code: 'KeyW', alt: ['ArrowUp'] },
  'walk-back': { id: 'walk-back', group: 'move', label: 'Walk back', code: 'KeyS', alt: ['ArrowDown'] },
  'walk-left': { id: 'walk-left', group: 'move', label: 'Walk left', code: 'KeyA', alt: ['ArrowLeft'] },
  'walk-right': { id: 'walk-right', group: 'move', label: 'Walk right', code: 'KeyD', alt: ['ArrowRight'] },
  run: { id: 'run', group: 'move', label: 'Run (hold)', code: 'ShiftLeft', alt: ['ShiftRight'] },
  // Space jumps (the owner, 6 Dec: "We need jumping"; his guest's agent built it this way and the guest liked it);
  // walking slowly and its mouse-look tap moved to Z (lib/forge/jump.ts).
  jump: { id: 'jump', group: 'move', label: 'Jump', code: 'Space' },
  'walk-slow': { id: 'walk-slow', group: 'move', label: 'Walk slowly (hold); in mouse-look, a tap turns it on / off', code: 'KeyZ' },
  'fly-up': { id: 'fly-up', group: 'move', label: 'Up while flying free', code: 'KeyQ' },
  'fly-down': { id: 'fly-down', group: 'move', label: 'Down while flying free', code: 'KeyE' },
  sit: { id: 'sit', group: 'move', label: 'Sit / stand', code: 'KeyX' },
  dance: { id: 'dance', group: 'move', label: 'Dance', code: 'KeyU' },
  // With Shift it cycles the walking views (free mouse, mouse-look, orbit); with Ctrl+Shift it toggles noclip; alone it does nothing
  // (the owner, 3 Dec 2026: lib/camera-modes.ts).
  'camera-mode': { id: 'camera-mode', group: 'look', label: 'Camera: Shift cycles free mouse, mouse-look, noclip; Ctrl+Shift flies (noclip) and back', code: 'KeyC' },
  use: { id: 'use', group: 'select', label: "Use: the nearest agent's panel, a window, a reading table (again to close)", code: 'KeyE' },
  // G grabs a thing of any size with a beam (components/forge/Ultrahand.tsx, 24 Dec 2026). Shift+G picks up a small
  // crafted thing and G sets it down again, in this world or another (the owner, 18 Dec; components/forge/CarryObject.tsx). A video or music in reach keeps G for its 15 s forward.
  carry: { id: 'carry', group: 'select', label: 'Grab what you point at, any size; again lets go. With Shift: take a small thing along, even into another world', code: 'KeyG' },
  focus: { id: 'focus', group: 'select', label: "Full screen: an agent's view or a reading table (again to close); talk to Merlin", code: 'KeyF' },
  'room-talk': { id: 'room-talk', group: 'talk', label: 'Hold to talk in the room, double tap to lock', code: 'KeyR' },
  read: { id: 'read', group: 'select', label: 'Read the Pill Deck card next to you, full screen (again to close)', code: 'KeyR' },
  'next-agent': { id: 'next-agent', group: 'select', label: 'Next agent that needs you', code: 'KeyN' },
  'nearby-agent-1': { id: 'nearby-agent-1', group: 'select', label: 'Open the nearest agent in talk reach', code: 'Digit1' },
  'nearby-agent-2': { id: 'nearby-agent-2', group: 'select', label: 'Open the second-nearest agent in talk reach', code: 'Digit2' },
  'nearby-agent-3': { id: 'nearby-agent-3', group: 'select', label: 'Open the third-nearest agent in talk reach', code: 'Digit3' },
  'picture-prev': { id: 'picture-prev', group: 'select', label: 'Previous picture in the world', code: 'PageUp' },
  'picture-next': { id: 'picture-next', group: 'select', label: 'Next picture in the world', code: 'PageDown' },
  // Near a video or eligible music: F plays and pauses, E 5 s back, G 15 s forward. The arrows step once it is used.
  'video-play': { id: 'video-play', group: 'select', label: 'Video or music in reach: play / pause', code: 'KeyF' },
  'video-back': { id: 'video-back', group: 'select', label: 'Video or music in reach: 5 seconds back (the arrows once you used it)', code: 'KeyE', alt: ['ArrowLeft'] },
  'video-forward': { id: 'video-forward', group: 'select', label: 'Video or music in reach: 15 seconds forward', code: 'KeyG', alt: ['ArrowRight'] },
  // Voice on V (the owner, 30 Nov: "I heard you propose V for voice. I agree"); T keeps working as the second key.
  talk: { id: 'talk', group: 'talk', label: 'Talk to the agent next to you (microphone on / off)', code: 'KeyV', alt: ['KeyT'] },
  delete: { id: 'delete', group: 'build', label: 'Delete the selected object, or dismiss the selected agent (asks first)', code: 'Delete', alt: ['Backspace'] },
  'handle-move': { id: 'handle-move', group: 'build', label: 'The old arrows, when they are on: move', code: 'KeyR' },
  'handle-turn': { id: 'handle-turn', group: 'build', label: 'The old arrows, when they are on: turn', code: 'KeyT' },
  'handle-scale': { id: 'handle-scale', group: 'build', label: 'The old arrows, when they are on: scale', code: 'KeyY' },
  menu: { id: 'menu', group: 'menus', label: 'Main menu shortcut', code: '' },
  map: { id: 'map', group: 'menus', label: 'World map (tap)', code: 'KeyM' },
  spellbook: { id: 'spellbook', group: 'menus', label: 'Spell book', code: 'KeyB' },
  character: { id: 'character', group: 'menus', label: 'Character', code: 'KeyK' },
  'quest-log': { id: 'quest-log', group: 'menus', label: 'Quest log', code: 'KeyJ' },
  'key-hints': { id: 'key-hints', group: 'menus', label: 'Info: show / hide the keys at the top right', code: 'KeyI' },
  // lib/film-mode.ts (the owner, 1 Jan 2027: the filmed walkthroughs).
  'film-mode': { id: 'film-mode', group: 'menus', label: 'Film mode: only the world on screen; again brings everything back', code: 'KeyH' },
  rest: { id: 'rest', group: 'menus', label: 'Rest (away); any key wakes', code: 'F8' },
}

/** The rest, as they are today (src/components/forge/HelpPanel.tsx lists the same). */
export const FIXED_CONTROLS: ControlDef[] = [
  // The free-mouse view is everyone's default since 3 Dec (lib/camera-modes.ts); mouse-look is one Shift+C away.
  { id: 'mouse-look', group: 'look', label: 'Look around', fixed: 'Drag on empty ground, or hold the right button and move the mouse. In mouse-look (Shift+C): left click on the world, Esc gives the mouse back' },
  { id: 'zoom', group: 'look', label: 'Camera nearer / farther', fixed: 'Mouse wheel (third person, free mouse: all the way in is first person)' },
  { id: 'select-object', group: 'select', label: 'Select a thing; open its fields', fixed: 'Click; then Enter (Shift + Enter on a window or a picture)' },
  { id: 'agent-walk-to', group: 'select', label: 'The selected agent walks there', fixed: 'Right click on the ground' },
  { id: 'grabbed', group: 'build', label: 'While you hold a thing', fixed: 'Q / E turn it, wheel nearer or farther, Ctrl + wheel its size, Shift onto the ground, Esc puts it back' },
  { id: 'undo', group: 'build', label: 'Undo / redo', fixed: 'Ctrl+Z / Ctrl+Y' },
  { id: 'copy-paste', group: 'build', label: 'Copy / paste (click where it goes)', fixed: 'Ctrl+C / Ctrl+V' },
  { id: 'dictate', group: 'talk', label: "Dictate into the open agent's box", fixed: 'Ctrl+Space' },
  { id: 'send', group: 'talk', label: 'Send what is in the box', fixed: 'Enter' },
  { id: 'cast', group: 'combat', label: 'Cast the armed spell or fire', fixed: 'Left click (in mouse-look at the crosshair; with a free mouse at the cursor)' },
  { id: 'mana', group: 'combat', label: 'Recharge mana', fixed: 'M (hold)' },
  { id: 'close', group: 'menus', label: 'Close the topmost thing; with nothing open, the menu', fixed: 'Esc' },
  { id: 'panorama', group: 'menus', label: 'Panorama screenshot', fixed: 'Ctrl+Shift+P' },
]

/** On a phone or tablet (src/components/forge/MobileOasisControls.tsx). Not rebindable. */
export const TOUCH_CONTROLS: Array<{ label: string; how: string }> = [
  { label: 'Walk', how: 'The joystick, bottom left' },
  { label: 'Run', how: 'Hold Run, above the joystick' },
  { label: 'Look around', how: 'Drag on the world' },
  { label: 'Place / fire / select', how: 'The big button, bottom right (its word changes with what you are doing)' },
  { label: 'Spell book, menu, world, character', how: 'The buttons down the left edge' },
  { label: 'Cancel placing', how: 'Cancel, at the top while placing' },
]

/**
 * Keys a rebinding may not take: the fixed controls' keys and the ones text fields need (Merge Goat, 29 Nov: nobody
 * should break their own walking or typing), and the extra keys of the walking actions.
 */
const RESERVED: Record<string, string> = {
  Escape: 'closing things', Enter: 'sending', NumpadEnter: 'sending', Tab: 'moving between fields', Backspace: 'typing',
  ArrowUp: 'walking', ArrowDown: 'walking', ArrowLeft: 'walking', ArrowRight: 'walking', ShiftRight: 'running',
  ControlLeft: 'chords', ControlRight: 'chords', AltLeft: 'chords', AltRight: 'chords', MetaLeft: 'chords', MetaRight: 'chords',
}

const KEY = 'oasis-keybindings'
/** An override is the action's new main key, or '' (no main key: another action took it). */
type Overrides = Partial<Record<ControlId, string>>
interface Store { overrides: Overrides | null; listeners: Set<() => void>; hooked: boolean; claimed?: string[] }
const STORE_KEY = '__oasisKeybindings'
const store: Store = ((globalThis as Record<string, unknown>)[STORE_KEY] as Store | undefined)
  ?? ((globalThis as Record<string, unknown>)[STORE_KEY] = { overrides: null, listeners: new Set(), hooked: false } as Store)

function clean(raw: unknown): Overrides {
  const out: Overrides = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, code] of Object.entries(raw as Record<string, unknown>)) {
    if (!(id in REBINDABLE) || typeof code !== 'string') continue
    if (code !== '' && !/^[A-Za-z0-9]{1,24}$/.test(code)) continue
    // A reserved key saved before it was refused (or by hand) is dropped (Merge Goat).
    if (code && RESERVED[code] && !defaultCodes(id as ControlId).includes(code)) continue
    out[id as ControlId] = code
  }
  return out
}

function overrides(): Overrides {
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

function defaultCodes(id: ControlId): string[] {
  return [REBINDABLE[id].code!, ...(REBINDABLE[id].alt ?? [])]
}

/** Both actions have this key by default (E: use, fly down and a video's 5 s back; F: full screen and a video's play;
 *  T: talk and turn; the arrows: walk and step a video). */
function sharedByDefault(a: ControlId, b: ControlId, code: string): boolean {
  return defaultCodes(a).includes(code) && defaultCodes(b).includes(code)
}

/** Why this key cannot be bound, or null when it can. */
export function reservedReason(code: string): string | null {
  return RESERVED[code] ? `${keyLabel(code)} is for ${RESERVED[code]}; pick another key` : null
}

/** The action's main key now ('' when another action took it). */
export function controlCode(id: ControlId): string {
  const saved = overrides()
  if (saved[id] !== undefined) return saved[id]
  const code = REBINDABLE[id].code!
  // New defaults leave keys claimed by an older custom binding with the action the player chose.
  if (id === 'map' || id === 'sit' || id === 'dance' || id === 'read' || id === 'room-talk' || id === 'key-hints' || id === 'film-mode' || NEARBY_AGENT_CONTROLS.some(control => control === id)) {
    if (Object.values(saved).includes(code)) return ''
  }
  return code
}

/** Every key that does this action now: the main key, then the extra ones. */
export function controlCodes(id: ControlId): string[] {
  const main = controlCode(id)
  return [...(main ? [main] : []), ...(REBINDABLE[id].alt ?? []).filter(c => c !== main)]
}

/**
 * Keys that belong to one thing for now, whatever they do otherwise (Q and E while a thing is held at the beam: E would
 * open the agent he walks past). None of the actions here answers to them until they are given back with [].
 */
export function claimKeys(codes: string[]): void { store.claimed = codes }

/** Does this KeyboardEvent.code do this action? (What handlers call instead of comparing with a fixed key.) */
export function matchesControl(code: string | undefined | null, id: ControlId): boolean {
  return Boolean(code) && !store.claimed?.includes(code as string) && controlCodes(id).includes(code as string)
}

function save(next: Overrides) {
  store.overrides = next
  try { window.localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* private mode */ }
  store.listeners.forEach(fn => fn())
}

/**
 * Give an action a new main key. Refused (ok false) for reserved keys. A key another action has as its main key is
 * moved: `moved` names the actions left without a main key.
 */
export function setControlCode(id: ControlId, code: string): { ok: boolean; moved: string[] } {
  if (reservedReason(code) && !defaultCodes(id).includes(code)) return { ok: false, moved: [] }
  const next: Overrides = { ...overrides() }
  const moved: string[] = []
  for (const other of Object.keys(REBINDABLE) as ControlId[]) {
    if (other === id) continue
    if (controlCode(other) === code && !sharedByDefault(id, other, code)) { next[other] = ''; moved.push(REBINDABLE[other].label) }
  }
  if (code === REBINDABLE[id].code) delete next[id]; else next[id] = code
  save(next)
  return { ok: true, moved }
}

export function resetControl(id: ControlId): void {
  const next: Overrides = { ...overrides() }
  delete next[id]
  // If its default key was moved to another action meanwhile, that one loses it (one key, one action).
  const code = REBINDABLE[id].code!
  if (code) {
    for (const other of Object.keys(REBINDABLE) as ControlId[]) if (other !== id && next[other] === code && !sharedByDefault(id, other, code)) next[other] = ''
  }
  save(next)
}

export function resetAllControls(): void { save({}) }

/** The fixed controls this key also does (for the menu's line). Rebindable clashes are moved, not shared. */
export function conflictsFor(id: ControlId, code: string): string[] {
  const label = keyLabel(code)
  const hits: string[] = []
  // What a held thing listens to is no clash: the other actions step aside for it (claimKeys).
  for (const f of FIXED_CONTROLS) if (f.fixed && f.id !== 'grabbed' && new RegExp(`(^|[ /,(+])${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[ /,)+])`).test(f.fixed)) hits.push(f.label)
  return hits
}

/** 'KeyM' -> 'M', 'Digit1' -> '1', 'PageDown' -> 'Page Down', 'ArrowLeft' -> 'Left', 'ShiftLeft' -> 'Shift'. */
export function keyLabel(code: string): string {
  if (!code) return '—'
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit[0-9]$/.test(code)) return code.slice(5)
  if (/^Numpad[0-9]$/.test(code)) return `Num ${code.slice(6)}`
  if (code.startsWith('Arrow')) return code.slice(5)
  if (/^(Shift|Control|Alt|Meta)(Left|Right)$/.test(code)) return code.replace(/(Left|Right)$/, '').replace('Control', 'Ctrl')
  return code.replace(/([a-z])([A-Z])/g, '$1 $2')
}

/** The short name for on-screen hints: 'PageDown' -> 'PgDn', the arrows as arrows, else keyLabel. */
export function keyShort(code: string): string {
  const short: Record<string, string> = { PageDown: 'PgDn', PageUp: 'PgUp', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Delete: 'Del' }
  return short[code] ?? keyLabel(code)
}

function subscribe(fn: () => void): () => void {
  overrides()
  store.listeners.add(fn)
  return () => { store.listeners.delete(fn) }
}

/** Subscribe outside React (e.g. to rebuild a keyboard map). */
export function subscribeControls(fn: () => void): () => void { return subscribe(fn) }

let snapshot: { key: string; value: Record<ControlId, string> } | null = null
/** Every rebindable action's main key now; the same object until one changes (for useSyncExternalStore). */
export function getControlSnapshot(): Record<ControlId, string> {
  const value = Object.fromEntries((Object.keys(REBINDABLE) as ControlId[]).map(id => [id, controlCode(id)])) as Record<ControlId, string>
  const key = JSON.stringify(value)
  if (!snapshot || snapshot.key !== key) snapshot = { key, value }
  return snapshot.value
}
export const DEFAULT_CONTROL_CODES = Object.fromEntries((Object.keys(REBINDABLE) as ControlId[]).map(id => [id, REBINDABLE[id].code!])) as Record<ControlId, string>
