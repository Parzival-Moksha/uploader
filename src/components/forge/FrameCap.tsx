'use client'

// ░▒▓ FRAME CAP — the world draws at most N times a second (src/lib/frame-cap.ts) ▓▒░
// Anorak 1 Dec, from Hacker's measure of the owner's own window: 165 frames a second, 1.5-2 cores and 25-40% of the GPU
// all day on a 165 Hz screen. With a cap the Canvas runs frameloop 'never' (Scene.tsx) and this driver advances it on
// the screen's refresh when a frame is due. VR is never capped: the headset's own loop draws it.

import { useEffect } from 'react'
import { advance, useThree } from '@react-three/fiber'

import { FramePacer, targetFps, useWindowFocused, windowFocused } from '../../lib/frame-cap'
import { getGraphicsPrefs } from '../../lib/graphics-prefs'
import { useSavedGraphicsPrefs } from '../../lib/use-graphics-prefs'
import { useOasisVR } from '../../lib/vr-state'

/** The capped rate for the Canvas now (null: no cap). */
export function useFrameCapFps(): number | null {
  const { frameCap } = useSavedGraphicsPrefs()
  const focused = useWindowFocused()
  const vr = useOasisVR(s => s.active)
  return vr ? null : targetFps(frameCap, focused)
}

/** The same, outside React (Away mode's wake picks the frameloop with it). */
export function currentFrameCapFps(): number | null {
  if (useOasisVR.getState().active) return null
  return targetFps(getGraphicsPrefs().frameCap, windowFocused())
}

/** The longest step one frame hands to animations (as Away mode's clock does for the 'always' loop). */
const MAX_STEP_S = 0.1

export function FrameCapDriver({ fps }: { fps: number }) {
  const get = useThree(s => s.get)
  useEffect(() => {
    const pacer = new FramePacer()
    let last = performance.now()
    let raf = requestAnimationFrame(function tick(now: number) {
      raf = requestAnimationFrame(tick)
      if (!pacer.due(now, fps)) return
      const state = get()
      const step = Math.min(Math.max((now - last) / 1000, 0), MAX_STEP_S)
      last = now
      // Only while the Canvas is ours to drive: a rest ('never' too) unmounts this driver; 'always' draws by itself.
      if (state.frameloop !== 'never' || state.gl.xr?.isPresenting) return
      advance(state.clock.elapsedTime + step, true, state)
    })
    return () => cancelAnimationFrame(raf)
  }, [fps, get])
  return null
}
