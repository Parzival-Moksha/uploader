// ░▒▓ A loudspeaker that should be playing, playing — on a phone too ▓▒░
// The owner's phone playtest (14 Dec): an .ogg or .mp3 on the Object Loudspeaker played nothing. A phone refuses
// play() and keeps an AudioContext suspended until the visitor taps; the speaker tried once when it was drawn and
// never again, so a speaker heard before the first tap (or after an upload, which is no tap) stayed silent. Here: try
// now, and when the browser refuses, try again inside each next tap or key until it plays.

/** The events in which a browser lets a page start sound (pointerup for touch, touchend for older iOS, click, key). */
export const SOUND_GESTURES = ['pointerup', 'touchend', 'click', 'keydown'] as const

type GestureTarget = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
type Playable = Pick<HTMLMediaElement, 'play' | 'paused' | 'addEventListener' | 'removeEventListener'>

/** Calls `onGesture` inside every tap or key (capture phase, so nothing in the page can swallow it) until stopped. */
export function onEachSoundGesture(target: GestureTarget, onGesture: () => void): () => void {
  let on = true
  const handler = () => { if (on) onGesture() }
  for (const type of SOUND_GESTURES) target.addEventListener(type, handler, true)
  return () => {
    if (!on) return
    on = false
    for (const type of SOUND_GESTURES) target.removeEventListener(type, handler, true)
  }
}

/**
 * Whether play() was refused only for want of a tap (NotAllowedError). Anything else (NotSupportedError: a file this
 * browser cannot play; AbortError: a pause or a new source) will not change on a tap, so it is not tried again
 * (Merge Kid on 07a45697: a NotSupportedError kept the listeners and tried again silently on every tap).
 */
export function isAutoplayRefusal(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'NotAllowedError'
}

/**
 * Plays `audio` now; if the browser refuses for want of a tap, plays it inside the next tap or key, as long as
 * `wants()` still says it should play. `beforePlay` runs before every try (the shared playhead: a try minutes after the
 * first starts where everyone else is now, not where they were then). Stops listening once it plays, once `wants()`
 * turns false, on any refusal other than the autoplay one, or when the returned stop runs.
 */
export function keepTryingToPlay(audio: Playable, wants: () => boolean, target: GestureTarget, beforePlay?: () => void): () => void {
  let stopped = false
  let stopGestures: (() => void) | null = null
  const done = () => { stopGestures?.(); stopGestures = null }
  const onPlaying = () => done()
  audio.addEventListener('playing', onPlaying)
  const attempt = () => { beforePlay?.(); return audio.play() }
  const retry = () => {
    if (stopped || !wants()) { done(); return }
    if (!audio.paused) return
    attempt().then(done, error => { if (!isAutoplayRefusal(error)) done() })
  }
  if (wants()) {
    attempt().then(done, error => {
      if (!stopped && wants() && !stopGestures && isAutoplayRefusal(error)) stopGestures = onEachSoundGesture(target, retry)
    })
  }
  return () => {
    stopped = true
    done()
    audio.removeEventListener('playing', onPlaying)
  }
}
