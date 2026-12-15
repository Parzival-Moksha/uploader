// A panel section sliding open or shut (height and fade), one animation owned at a time (Hipster, 14 Dec; Merge Kid's read of the Joystick).
// A slider is made once per section header. Starting a slide always cancels the one running, then starts from the body's height right now
// (so a quick second tap reverses smoothly), and the body's own inline overflow is saved once and put back exactly when the last slide
// ends, is cancelled, or the owner stops it. Nothing runs after stop(): a shut-slide's callback that is still waiting never fires.

export interface SlideBody {
  style: { overflow: string }
  getBoundingClientRect(): { height: number }
  scrollHeight: number
  animate?: (keyframes: Array<Record<string, string | number>>, options: { duration: number; easing: string }) => SlideAnimation
}

export interface SlideAnimation {
  cancel(): void
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onfinish: ((event: any) => any) | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  oncancel: ((event: any) => any) | null
}

export const SECTION_SLIDE_MS = 180

export interface SectionSlider {
  /** Slide the body open from its height now to its full height. */
  open(body: SlideBody): void
  /** Slide the body shut from its height now; `done` runs when it is shut (at once with reduced motion), never after stop(). */
  close(body: SlideBody, done: () => void): void
  /** Cancel what is running and put the body's overflow back; the pending `done` is dropped. */
  stop(): void
  /** A slide is running. */
  busy(): boolean
}

export function createSectionSlider(reducedMotion: () => boolean): SectionSlider {
  let animation: SlideAnimation | null = null
  let body: SlideBody | null = null
  let savedOverflow: string | null = null
  let token = 0

  function release() {
    if (animation) { animation.onfinish = null; animation.oncancel = null; animation.cancel(); animation = null }
    if (body && savedOverflow !== null) body.style.overflow = savedOverflow
    body = null
    savedOverflow = null
  }

  function slide(target: SlideBody, toShut: boolean, done?: () => void) {
    // Where it is right now (a slide may be half done), measured before the running one is cancelled.
    const from = animation || toShut ? target.getBoundingClientRect().height : 0
    const hadOverflow = animation && body === target ? savedOverflow : null
    if (animation) { animation.onfinish = null; animation.oncancel = null; animation.cancel(); animation = null }
    token++
    const mine = token
    if (reducedMotion() || typeof target.animate !== 'function') {
      if (body && savedOverflow !== null) body.style.overflow = savedOverflow
      body = null; savedOverflow = null
      done?.()
      return
    }
    // The overflow to restore is the one the body had before the first slide, not the 'hidden' a running slide set.
    if (hadOverflow !== null) savedOverflow = hadOverflow
    else {
      if (body && savedOverflow !== null) body.style.overflow = savedOverflow
      savedOverflow = target.style.overflow
    }
    body = target
    target.style.overflow = 'hidden'
    const to = toShut ? 0 : target.scrollHeight
    const started = target.animate(
      [{ height: `${from}px`, opacity: from === 0 ? 0 : 1 }, { height: `${to}px`, opacity: to === 0 ? 0 : 1 }],
      { duration: SECTION_SLIDE_MS, easing: 'ease-out' },
    )
    animation = started
    started.onfinish = () => {
      if (token !== mine) return
      release()
      done?.()
    }
    started.oncancel = () => { if (token === mine) release() }
  }

  return {
    open: target => slide(target, false),
    close: (target, done) => slide(target, true, done),
    stop: () => { token++; release() },
    busy: () => animation !== null,
  }
}
