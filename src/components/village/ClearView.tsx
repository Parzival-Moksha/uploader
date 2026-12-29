'use client'

// A body that stands between the talk camera and the agent he talks to fades to a ghost, and comes back after
// (lib/village/clear-view.ts says who and why). Costs nothing while nobody is in the way.

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import * as THREE from 'three'
import { useFrameWhen } from '../../lib/use-frame-when'
import { createBodyFade } from '../../lib/village/body-fade'
import { clearViewFade, getInTheWay, subscribeInTheWay } from '../../lib/village/clear-view'

export function useInTheWay(id: string): boolean {
  return useSyncExternalStore(subscribeInTheWay, () => getInTheWay().has(id), () => false)
}

/** `off`: another effect owns this body's materials (it arrives or leaves). */
export function ClearView({ id, off = false, children }: { id: string; off?: boolean; children: ReactNode }) {
  const inTheWay = useInTheWay(id) && !off
  const group = useRef<THREE.Group>(null)
  const fade = useMemo(() => createBodyFade(), [])
  const opacity = useRef(1)
  // Stays on after he leaves the talk view until the body is whole again.
  const [fading, setFading] = useState(false)
  if (inTheWay && !fading) setFading(true)
  const active = fading && !off

  useLayoutEffect(() => {
    if (!active) return
    return () => {
      fade.restore()
      opacity.current = 1
    }
  }, [active, fade])

  useFrameWhen(active, (_, delta) => {
    if (!group.current) return
    opacity.current = clearViewFade(opacity.current, inTheWay, delta)
    if (!inTheWay && opacity.current >= 1) {
      setFading(false)
      return
    }
    fade.setOpacity(opacity.current)
    fade.adopt(group.current)
  })

  return <group ref={group}>{children}</group>
}
