// The first question, once the world stands: a press into the world itself means "let me play" (Free Play). A press on a
// button, the rail or a panel does not: who opens the Character menu gets the question back after it. Nor does a button
// that stands in the world itself (the plaza's sign): who tried "Summon a guide" without an AI lost the question for good
// and stood in an empty village (a stranger's visit to the installed 0.9.2, 27 Dec). Not while the
// intro still covers the world, and not in the first moment after it, so nobody loses the question by accident. Nor by
// looking around: a drag turns the camera, so only a press that lets go where it went down counts (27 Dec: the first
// swipe on a phone took the question away for good).

export const OUTSIDE_PRESS_GRACE_MS = 1500
/** A finger never holds quite still; farther than this (CSS pixels) it is looking around. */
export const LOOK_AROUND_PX = 12
/** The world's own picture (Scene's Canvas), not the pages and buttons that hang in it. */
const WORLD = '#uploader-canvas canvas'

/** The presses themselves, not their times: two can come before the check below, or share one time (Merge Kid, 6024). */
const buttonPresses = new WeakSet<object>()
/** A button drawn in the world says that this very press was its own (PlazaSign3D). */
export function pressedWorldButton(event: Event): void {
  buttonPresses.add(event)
}

/** Calls onOutside once, at the first tap or left click on the world. Returns the stop. */
export function watchOutsidePress(onOutside: () => void): () => void {
  let grace: number | undefined
  let down: PointerEvent | null = null
  const onPress = (event: PointerEvent) => {
    down = null
    // A second finger is a pinch. The right button turns the camera: looking around keeps the question.
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    if (event.target instanceof Element && event.target.matches(WORLD)) down = event
  }
  // A drag that comes back is seen on the way, a flick that reports no move only at its release (Merge Kid, 6110).
  const onMove = (event: PointerEvent) => {
    if (down?.pointerId === event.pointerId && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > LOOK_AROUND_PX) down = null
  }
  const onCancel = () => { down = null }
  // By now the world's own buttons have had the press.
  const onRelease = (event: PointerEvent) => {
    onMove(event)
    const pressed = down?.pointerId === event.pointerId ? down : null
    if (!pressed) return
    down = null
    if (buttonPresses.has(pressed)) return
    stop()
    onOutside()
  }
  const listeners = { pointerdown: onPress, pointermove: onMove, pointerup: onRelease, pointercancel: onCancel }
  const each = (call: 'addEventListener' | 'removeEventListener') => {
    for (const [name, fn] of Object.entries(listeners)) window[call](name, fn as EventListener, true)
  }
  const poll = window.setInterval(() => {
    if (document.querySelector('.oasis-intro')) return
    window.clearInterval(poll)
    grace = window.setTimeout(() => each('addEventListener'), OUTSIDE_PRESS_GRACE_MS)
  }, 100)
  function stop() {
    down = null
    window.clearInterval(poll)
    window.clearTimeout(grace)
    each('removeEventListener')
  }
  return stop
}
