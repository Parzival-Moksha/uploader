'use client'

import { matchesControl } from '@/lib/controls/keybindings'

// ░▒▓ AWAY MODE — stops drawing the 3D world while the owner is away (src/lib/away-mode.ts) ▓▒░
// AwayModeDriver lives inside the Canvas: it watches input and visibility and switches R3F's
// render loop off ('never') while resting and back on ('always') on any input. The loop is
// stopped, not slowed: nothing in the 3D world needs to move while nobody looks, and the browser
// then does no WebGL work at all. Sounds, spoken replies, the engine connection, the chime and the
// title count are not part of the render loop and keep going.
// AwayOverlay lives outside the Canvas: the dim and the one line.

import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useThree } from '@react-three/fiber'
import { useKitStyle } from '@/components/ui-kit'

import {
  AwayTracker, getAwayState, getServerAwayState, registerRestNow, setAwayState, subscribeAwayState,
} from '../../lib/away-mode'
import { useSavedGraphicsPrefs } from '../../lib/use-graphics-prefs'
import { currentFrameCapFps } from './FrameCap'

import { isFilmMode } from '../../lib/film-mode'

const INPUT_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const
const TICK_MS = 1000
/** The longest step a frame hands to animations, in seconds. */
const MAX_FRAME_DELTA_S = 0.1

export function AwayModeDriver() {
  const { restAfter } = useSavedGraphicsPrefs()
  const setFrameloop = useThree(s => s.setFrameloop)
  const clock = useThree(s => s.clock)
  const tracker = useMemo(() => new AwayTracker(performance.now(), restAfter), []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setAwayState(tracker.setAfter(restAfter))
  }, [restAfter, tracker])

  // No frame may see more than a tenth of a second pass, whatever came before it (a rest, a
  // hidden window, a frozen frame): every useFrame gets R3F's delta from this clock. The
  // clock's elapsed time still runs true; only the step handed to animations is capped.
  useEffect(() => {
    const own = clock.getDelta
    clock.getDelta = function (this: typeof clock) { return Math.min(own.call(this), MAX_FRAME_DELTA_S) }
    return () => { clock.getDelta = own }
  }, [clock])

  // The render loop follows the state.
  useEffect(() => {
    const apply = () => {
      if (getAwayState().resting) {
        setFrameloop('never')
      } else {
        // The first frame after a pause must not see minutes of delta (animations, spring bones).
        clock.getDelta()
        // With a frame cap the Canvas stays waiting and FrameCapDriver draws it (FrameCap.tsx).
        setFrameloop(currentFrameCapFps() === null ? 'always' : 'never')
      }
    }
    apply()
    const off = subscribeAwayState(apply)
    return () => { off(); setFrameloop(currentFrameCapFps() === null ? 'always' : 'never') }
  }, [setFrameloop, clock])

  useEffect(() => {
    const onInput = (event: Event) => {
      // F8 rests; every other key wakes.
      if (event.type === 'keydown' && matchesControl((event as KeyboardEvent).code, 'rest')) {
        event.preventDefault()
        setAwayState(tracker.restNow(performance.now()))
        return
      }
      setAwayState(tracker.input(performance.now()))
    }
    const onVisibility = () => setAwayState(tracker.visibility(document.visibilityState === 'hidden', performance.now()))
    for (const type of INPUT_EVENTS) window.addEventListener(type, onInput, { capture: true, passive: type !== 'keydown' })
    document.addEventListener('visibilitychange', onVisibility)
    onVisibility()
    const timer = window.setInterval(() => {
      const now = performance.now()
      // Film mode: a long still shot is not "away"; the picture must not freeze under the recording.
      setAwayState(isFilmMode() && document.visibilityState === 'visible' ? tracker.input(now) : tracker.tick(now))
    }, TICK_MS)
    registerRestNow(() => setAwayState(tracker.restNow(performance.now())))
    return () => {
      for (const type of INPUT_EVENTS) window.removeEventListener(type, onInput, { capture: true })
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(timer)
      registerRestNow(null)
      setAwayState({ resting: false, reason: null })
    }
  }, [tracker])

  return null
}

export function useAwayState() {
  return useSyncExternalStore(subscribeAwayState, getAwayState, getServerAwayState)
}

/** The dim and its one line, over everything, while resting (and not hidden: then nobody sees it). */
export function AwayOverlay() {
  const away = useAwayState()
  const kit = useKitStyle()
  if (!away.resting || away.reason === 'hidden') return null
  return (
    <div
      data-testid="oasis-away-overlay"
      className="fixed inset-0 z-[calc(var(--z-notice)_+_10)] flex items-center justify-center px-4 pointer-events-none select-none"
      style={{ background: 'rgba(2, 6, 23, 0.55)' }}
    >
      <div
        data-testid="oasis-away-plate"
        data-kit-style={kit}
        data-compact
        role="status"
        aria-live="polite"
        className="kit-panel items-center justify-center max-w-full px-5 py-1.5 max-[500px]:px-3 max-[500px]:py-1 text-center"
        style={{
          ['--kit-glass-bg' as string]: 'rgba(10, 12, 18, 0.88)',
          ['--kit-glass-blur' as string]: 'blur(12px)',
          filter: 'drop-shadow(0 12px 28px rgba(0, 0, 0, 0.65))',
        }}
      >
        <span
          className="font-mono text-xs sm:text-sm tracking-[0.16em] sm:tracking-[0.2em] uppercase"
          style={{ color: 'var(--kit-fg, #efe6d2)' }}
        >
          Resting. Move to wake.
        </span>
      </div>
    </div>
  )
}
