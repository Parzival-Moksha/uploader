// The first question, once the world stands: a press into the world itself means "let me play" (Free Play). A press on a
// button, the rail or a panel does not: who opens the Character menu gets the question back after it. Not while the
// intro still covers the world, and not in the first moment after it, so nobody loses the question by accident.

export const OUTSIDE_PRESS_GRACE_MS = 1500
/** The world's own picture (Scene's Canvas), not the pages and buttons that hang in it. */
const WORLD = '#uploader-canvas canvas'

/** Calls onOutside once, at the first touch or left click on the world. Returns the stop. */
export function watchOutsidePress(onOutside: () => void): () => void {
  let grace: number | undefined
  const onPress = (event: PointerEvent) => {
    // The right button turns the camera: looking around keeps the question.
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!(event.target instanceof Element) || !event.target.matches(WORLD)) return
    stop()
    onOutside()
  }
  const poll = window.setInterval(() => {
    if (document.querySelector('.oasis-intro')) return
    window.clearInterval(poll)
    grace = window.setTimeout(() => window.addEventListener('pointerdown', onPress, true), OUTSIDE_PRESS_GRACE_MS)
  }, 100)
  function stop() {
    window.clearInterval(poll)
    window.clearTimeout(grace)
    window.removeEventListener('pointerdown', onPress, true)
  }
  return stop
}
