'use client'

// ░▒▓ TRAVEL READY — tells the wormhole when the next world can be SEEN smoothly (src/lib/travel-ready.ts) ▓▒░
// While a travel waits (the flag is down), every frame's duration is judged: once the world's files are in, a short
// settle has passed, the scene warmer has nothing left in view, and 20 frames in a row came in under 33 ms, the flag goes
// up and the tunnel opens. A slow machine is let through at the cap. The intro independently watches its first draws.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'

import { SteadyFrames, drawReady, introFrame, isTravelReady, markTravelReady, subscribeTravelReady } from '../../lib/travel-ready'
import { getWorldLoadState } from '../../lib/world-load-progress'
import { warmWaiting } from '../../lib/forge/scene-warmup'

export function TravelReadyDriver() {
  const steady = useMemo(() => new SteadyFrames(), [])
  const last = useRef<number | null>(null)
  const loadedAt = useRef<number | null>(null)

  // A new wait starts from nothing.
  useEffect(() => subscribeTravelReady(() => {
    if (!isTravelReady()) { steady.reset(); last.current = null; loadedAt.current = null }
  }), [steady])

  useFrame(({ gl }) => {
    introFrame?.(performance.now(), getWorldLoadState().isLoading, gl.info.programs)
    if (isTravelReady()) return
    const now = performance.now()
    const duration = last.current === null ? 0 : now - last.current
    last.current = now
    const loading = getWorldLoadState().isLoading
    if (loading) { loadedAt.current = null; steady.reset(); return }
    if (loadedAt.current === null) loadedAt.current = now
    const verdict = drawReady({ loading, sinceLoadedMs: now - loadedAt.current, warmWaiting: warmWaiting(), steady: steady.push(duration) })
    if (verdict) markTravelReady(verdict === 'ready' ? 'steady frames' : 'cap: still not steady, let through')
  })

  return null
}
