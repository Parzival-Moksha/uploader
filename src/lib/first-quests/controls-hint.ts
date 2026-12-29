// ░▒▓ HOW TO LOOK AROUND — told when somebody tries it ▓▒░
// Quentin, 27 Dec, walking a world with only a goal: "Nothing on screen says how to turn the view", and running with
// Shift came late too. The first quest teaches both, but it is not there for whoever closed it, chose Free Play or came
// into another world. So: one passing line, only after somebody tried to turn the view with the left button (in the
// free-mouse view only the right one turns); nothing speaks up by itself (the owner, 24 Dec: Free Play is left alone).
// Whoever has turned the view once is never told. The listening is components/forge/ControlsHint.tsx.

export const CONTROLS_HINT_STORE = 'oasis:controls-hint:v1'

/** A left press on the world that moves this far sideways and lasts this long wanted to turn the view, not to click. */
export const LOOK_TRY_PX = 80
export const LOOK_TRY_MS = 250

export interface ControlsKnown {
  turned: boolean
  /** How often the line was shown. */
  told: number
}

export const NOTHING_KNOWN: ControlsKnown = { turned: false, told: 0 }

export function triedToLook(press: { dx: number; ms: number }): boolean {
  return Math.abs(press.dx) >= LOOK_TRY_PX && press.ms >= LOOK_TRY_MS
}

export function lookHintDue(known: ControlsKnown): boolean {
  return !known.turned && known.told < 2
}

/** `runKey`: the visitor's own key, null when none does it. */
export function lookHintText(runKey: string | null): string {
  return `Hold the right mouse button and move the mouse to look around.${runKey ? ` Hold ${runKey} to run.` : ''}`
}

export function readControlsKnown(): ControlsKnown {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(CONTROLS_HINT_STORE) || '{}')
    if (!saved || typeof saved !== 'object') return NOTHING_KNOWN
    const { turned, told } = saved as Record<string, unknown>
    return { turned: turned === true, told: typeof told === 'number' && told > 0 ? Math.floor(told) : 0 }
  } catch {
    return NOTHING_KNOWN
  }
}

export function writeControlsKnown(known: ControlsKnown): void {
  try { window.localStorage.setItem(CONTROLS_HINT_STORE, JSON.stringify(known)) } catch { /* private mode: this page still knows */ }
}
