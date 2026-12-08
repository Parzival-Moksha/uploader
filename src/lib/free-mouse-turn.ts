// ░▒▓ THIRD PERSON, FREE MOUSE: THE RIGHT BUTTON TURNS ▓▒░
// The owner, 3 Dec 2026: the mouse is always free; "hold the right mouse button to turn the camera". A right-button
// press on the world that then moves past TURN_START_PX turns: the pointer is locked for the hold (no screen edge
// stops a turn) and given back the moment the button comes up (a code unlock: the main menu does not open). A right
// press that does not move stays a right click (it sends a selected agent, cancels a placement), and the context menu
// that follows a turn is swallowed. Until the lock lands, or when the browser refuses it, the drag itself turns
// (the same queue as touch look). Not while the terrain brush is out (its right button erases).
// website/docs/developer/free-mouse-camera.md has the state-by-state table.

export const TURN_START_PX = 4
/** The context menu a turn ends with (Windows sends it on button up) is swallowed for this long. */
export const SWALLOW_MENU_MS = 400

export interface TurnTracker {
  down(x: number, y: number): void
  /** A move while held: 'start' the moment it becomes a turn, 'turning' after, null while still a click (or not held). */
  move(x: number, y: number): 'start' | 'turning' | null
  /** Button up: whether it was a turn (then the click it would have been is not one). */
  up(): { wasTurn: boolean }
  readonly held: boolean
  readonly turning: boolean
}

export function createTurnTracker(startPx = TURN_START_PX): TurnTracker {
  let held = false
  let turning = false
  let x0 = 0
  let y0 = 0
  return {
    down(x, y) { held = true; turning = false; x0 = x; y0 = y },
    move(x, y) {
      if (!held) return null
      if (turning) return 'turning'
      if (Math.hypot(x - x0, y - y0) < startPx) return null
      turning = true
      return 'start'
    },
    up() { const wasTurn = held && turning; held = false; turning = false; return { wasTurn } },
    get held() { return held },
    get turning() { return turning },
  }
}

let turningNow = false
/** Whether a right-button turn is going (PlayerAvatar takes the look then, locked or not). */
export function isFreeMouseTurning(): boolean { return turningNow }
let heldNow = false
/** Whether the right button is held on the world now, turning or not yet (E's turn to a station leaves it to his hand). */
export function isFreeMouseHeld(): boolean { return heldNow }

export interface FreeMouseTurnDeps {
  /** The free-mouse mode is on and the world may be turned now (a walking state, no panel open, not a phone). */
  active: () => boolean
  /** The press is on the world (the canvas), not on a page panel over it. */
  onWorld: (target: EventTarget | null) => boolean
  /** Lock the pointer for the hold (the input manager lets this one through). */
  beginTurn: () => void
  /** Give the pointer back. */
  endTurn: () => void
  /** Whether the pointer is locked now (then the lock's own deltas turn, not the drag). */
  locked: () => boolean
  /** A drag delta into the look queue (the same as touch look). */
  pushDelta: (dx: number, dy: number) => void
  /** Drag-look is on (a browser that refuses the lock): it turns on a drag that starts while it is on, so a press that
   *  starts then is left to it. Read at the press: when it comes on during a hold (the lock refused at the turn's
   *  start), this hold still turns here (the rig proof, 3 Dec: that hold did not turn at all). */
  dragTurns?: () => boolean
  now?: () => number
}

/** Window listeners (capture) for the right-button turn; returns their removal. */
export function installFreeMouseTurn(deps: FreeMouseTurnDeps): () => void {
  if (typeof window === 'undefined') return () => {}
  const now = deps.now || (() => performance.now())
  const tracker = createTurnTracker()
  let swallowMenuUntil = 0
  // Whether this hold's drag turns from here (drag-look was off at the press).
  let pushing = true
  const finish = () => {
    heldNow = false
    const { wasTurn } = tracker.up()
    if (!wasTurn) return
    turningNow = false
    swallowMenuUntil = now() + SWALLOW_MENU_MS
    deps.endTurn()
  }
  const onDown = (e: PointerEvent) => {
    if (e.button !== 2 || e.pointerType === 'touch' || !deps.active() || !deps.onWorld(e.target)) return
    pushing = !(deps.dragTurns?.() ?? false)
    tracker.down(e.clientX, e.clientY)
    heldNow = true
  }
  const onMove = (e: PointerEvent) => {
    if (!tracker.held) return
    // Under the lock the cursor stands still: the movement itself counts.
    const step = tracker.move(e.clientX + (deps.locked() ? e.movementX : 0), e.clientY + (deps.locked() ? e.movementY : 0))
    if (step === 'start') { turningNow = true; deps.beginTurn() }
    if (step && pushing && !deps.locked() && (e.movementX || e.movementY)) deps.pushDelta(e.movementX, e.movementY)
  }
  const onUp = (e: PointerEvent) => { if (e.button === 2) finish() }
  const onMenu = (e: Event) => { if (now() < swallowMenuUntil || tracker.turning) { e.preventDefault(); e.stopImmediatePropagation() } }
  const onAway = () => { if (tracker.held) finish() }
  const onHidden = () => { if (document.visibilityState === 'hidden') onAway() }
  window.addEventListener('pointerdown', onDown, true)
  window.addEventListener('pointermove', onMove, true)
  window.addEventListener('pointerup', onUp, true)
  window.addEventListener('pointercancel', onAway, true)
  window.addEventListener('contextmenu', onMenu, true)
  window.addEventListener('blur', onAway)
  document.addEventListener('visibilitychange', onHidden)
  return () => {
    window.removeEventListener('pointerdown', onDown, true)
    window.removeEventListener('pointermove', onMove, true)
    window.removeEventListener('pointerup', onUp, true)
    window.removeEventListener('pointercancel', onAway, true)
    window.removeEventListener('contextmenu', onMenu, true)
    window.removeEventListener('blur', onAway)
    document.removeEventListener('visibilitychange', onHidden)
    heldNow = false
    if (turningNow) { turningNow = false; deps.endTurn() }
  }
}
