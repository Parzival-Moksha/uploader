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

// A deliberate right-button release while left stays down is the only unlock
// that keeps a canvas press. Notify before exitPointerLock (which may be synchronous).
const turnReleases = new Set<(pointerId: number) => void>()
export function onTurnUnlockWithLeftHeld(listener: (pointerId: number) => void): () => void {
  turnReleases.add(listener)
  return () => { turnReleases.delete(listener) }
}

export interface FreeMouseTurnDeps {
  /** Firefox drags with a free cursor. Left click in mouse-look can still request a lock. */
  dragOnly?: boolean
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
  now?: () => number
}

/** Window listeners (capture) for the right-button turn; returns their removal. */
export function installFreeMouseTurn(deps: FreeMouseTurnDeps): () => void {
  if (typeof window === 'undefined') return () => {}
  const now = deps.now || (() => performance.now())
  const tracker = createTurnTracker()
  let swallowMenuUntil = 0
  let pointer: number | null = null
  let lastX = 0
  let lastY = 0
  const finish = (event?: PointerEvent) => {
    pointer = null
    heldNow = false
    const { wasTurn } = tracker.up()
    if (!wasTurn) return
    turningNow = false
    swallowMenuUntil = now() + SWALLOW_MENU_MS
    if (event && (event.buttons & 1) && deps.locked()) {
      for (const listener of turnReleases) listener(event.pointerId)
    }
    if (!deps.dragOnly) deps.endTurn()
  }
  const onDown = (e: PointerEvent) => {
    if (e.button !== 2 || e.pointerType === 'touch' || e.pointerType === 'pen' || !deps.active() || !deps.onWorld(e.target)) return
    tracker.down(e.clientX, e.clientY)
    lastX = e.clientX
    lastY = e.clientY
    pointer = e.pointerId
    heldNow = true
  }
  const onMove = (e: PointerEvent) => {
    // The second mouse button is an edge on pointermove, not another pointerdown.
    if (!tracker.held && e.pointerType === 'mouse' && e.button === 2 && (e.buttons & 3) === 3) onDown(e)
    if (!tracker.held || e.pointerId !== pointer) return
    if ((e.buttons & 2) === 0 || (deps.dragOnly && !deps.active())) { finish(e); return }
    // Under the lock the cursor stands still: the movement itself counts.
    const step = tracker.move(e.clientX + (deps.locked() ? e.movementX : 0), e.clientY + (deps.locked() ? e.movementY : 0))
    if (step === 'start') {
      turningNow = true
      if (!deps.dragOnly) deps.beginTurn()
    }
    if (!step || deps.locked()) return
    const dx = deps.dragOnly ? e.clientX - lastX : e.movementX
    const dy = deps.dragOnly ? e.clientY - lastY : e.movementY
    lastX = e.clientX
    lastY = e.clientY
    if (dx || dy) deps.pushDelta(dx, dy)
  }
  const onUp = (e: PointerEvent) => { if (e.pointerId === pointer && e.button === 2) finish(e) }
  const onMenu = (e: Event) => {
    if (deps.dragOnly && !deps.onWorld(e.target)) return
    if (now() < swallowMenuUntil || tracker.turning) { e.preventDefault(); e.stopImmediatePropagation() }
  }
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
    if (turningNow) {
      turningNow = false
      if (!deps.dragOnly) deps.endTurn()
    }
  }
}
