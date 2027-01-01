// ░▒▓ FIRST QUESTS — walk-to-light's small steps (pure) ▓▒░
// The owner, 13 Dec (his 18:35 and 19:26 playtests): the first quest should teach the hands one thing at a time, and each
// thing done should feel good: it turns green, a short pop of light, a sound, XP on the bar. Move (WASD, or the joystick
// on a phone), look around (turn the camera), and on a phone pinch to zoom. The state lives in state.ts
// (completeBasicStep); FirstQuestsLayer sees them happen; the tracker draws them. No React, no three here.
// Anorakdev, 14 Dec (the owner's phone playtest): Jump and Dash are steps too, right after moving, each with its button
// lit up on a phone while it waits.

export type BasicStep = 'move' | 'look' | 'zoom' | 'jump' | 'dash' | 'talk-anorak'
/** Every step the server books (POST /api/xp/first-step). Order here is not the order shown: basicStepsFor is. */
export const BASIC_STEPS: readonly BasicStep[] = ['move', 'look', 'zoom', 'jump', 'dash', 'talk-anorak']

export type MoveDirection = 'forward' | 'left' | 'back' | 'right'
export const MOVE_DIRECTIONS: readonly MoveDirection[] = ['forward', 'left', 'back', 'right']

/** The 5 newcomer mission boxes in top-right order (Anorakdev 1846). */
export type NewcomerMissionId = 'move' | 'look' | 'dash' | 'jump' | 'talk-anorak'
export const NEWCOMER_MISSIONS: readonly NewcomerMissionId[] = ['move', 'look', 'dash', 'jump', 'talk-anorak']

/** Walked this far from where the quest began: move is done. */
export const MOVE_STEP_M = 1.5
/** Turned the camera this much, all turns added up (about 35 degrees): look is done. */
export const LOOK_STEP_RAD = 0.6

const TOUCH_STEPS: readonly BasicStep[] = ['move', 'jump', 'dash', 'look', 'zoom']
const DESKTOP_STEPS: readonly BasicStep[] = ['move', 'jump', 'dash', 'look']

/** The steps shown, in order: moving, then Jump and Dash, then the camera; pinch to zoom is a phone's. */
export function basicStepsFor(touch: boolean): readonly BasicStep[] {
  return touch ? TOUCH_STEPS : DESKTOP_STEPS
}

/**
 * What Jump and Dash can do right now. The keys a desktop chip names are the player's own (the first key that does
 * the action, an extra one when the main was cleared; keybindings.ts controlCodes + keyShort): null = no key does it.
 * Left out (undefined) = the default key. `walking` false = not the walking body (noclip, a panel, placing,
 * painting): nothing jumps there (MobileOasisControls hides Jump), while Dash still drives the flying camera.
 */
export interface StepContext { jumpKey?: string | null; dashKey?: string | null; walking?: boolean }

/**
 * The name a chip gives an action's keys (all of them, the main first; keybindings.ts controlCodes): null when none.
 * A Shift / Ctrl / Alt / Meta of which only one side does it is named with its side ("Right Shift"): the other side
 * may do something else (Merge Kid, 14 Dec: Left Shift bound to Jump left "Shift: jump" and "Shift: dash"). Both
 * sides, or any other key: the plain short name.
 */
export function stepKeyName(codes: readonly string[], short: (code: string) => string): string | null {
  const code = codes[0]
  if (!code) return null
  const sided = /^(Shift|Control|Alt|Meta)(Left|Right)$/.exec(code)
  if (!sided) return short(code)
  const other = `${sided[1]}${sided[2] === 'Left' ? 'Right' : 'Left'}`
  return codes.includes(other) ? short(code) : `${sided[2]} ${short(code)}`
}

/** Can this step happen now? A chip that cannot is not lit up or pulsed, and its words say what it waits for. */
export function stepAvailable(step: BasicStep, touch: boolean, ctx: StepContext = {}): boolean {
  if (step === 'jump') return ctx.walking !== false && (touch || ctx.jumpKey !== null)
  if (step === 'dash') return touch || ctx.dashKey !== null
  return true
}

/** The words on each step's chip: two or three, nothing to read; never a key that no longer does it (Merge Kid, 14 Dec). */
export function basicStepLabel(step: BasicStep, touch: boolean, freeMouse = false, ctx: StepContext = {}): string {
  if (step === 'move') return touch ? 'Joystick' : 'WASD'
  if (step === 'look') return touch ? 'Drag to look' : freeMouse ? 'Right button: look' : 'Mouse: look'
  if (step === 'jump') {
    if (!touch && ctx.jumpKey === null) return 'Jump: set a key'
    if (ctx.walking === false) return 'Jump: walk first'
    return touch ? 'Jump' : `${ctx.jumpKey ?? 'Space'}: jump`
  }
  if (step === 'dash') {
    if (touch) return 'Run'
    return ctx.dashKey === null ? 'Run: set a key' : `${ctx.dashKey ?? 'Shift'}: run`
  }
  if (step === 'talk-anorak') return touch ? 'Talk to Anorak' : 'E: talk to Anorak'
  return 'Pinch: zoom'
}

/**
 * The button to light up now (a phone's Jump or Dash; on a desktop its chip): once moving is done, the first of Jump
 * and Dash still waiting that can happen now, one at a time so the screen never blinks in three places. Null when
 * none: the joystick's own spotlight first, and never a step its mode cannot do (no Jump while flying in noclip).
 */
export function spotlitStep(done: readonly BasicStep[], touch = true, ctx: StepContext = {}): 'jump' | 'dash' | null {
  if (!done.includes('move')) return null
  for (const step of ['jump', 'dash'] as const) {
    if (!done.includes(step) && stepAvailable(step, touch, ctx)) return step
  }
  return null
}

/** The camera's heading (radians, around Y) from where it looks. */
export function headingOf(x: number, z: number): number {
  return Math.atan2(x, z)
}

/** The smallest turn from heading a to heading b, in radians (-PI..PI). */
export function turnBetween(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}
