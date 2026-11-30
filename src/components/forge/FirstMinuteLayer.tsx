'use client'
// ░▒▓ FIRST MINUTE — the landing with a bolt in hand (prototype, switch off) ▓▒░
// See src/lib/first-minute.ts. Inside the Canvas: once the player has a pose in a world, it arms Firebolt and puts
// the dummy's state ahead of them. It draws nothing: the dummy you see is Wizard's (first-minute/TargetDummy.tsx,
// reading the same state; split agreed 29 Nov, one writer per file).

import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { firstMinuteEnabled, resetFirstMinute, startFirstMinute } from '@/lib/first-minute'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { useOasisStore } from '@/store/oasisStore'

const SETTLE_MS = 1500

export function FirstMinuteLayer() {
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const camera = useThree(s => s.camera)

  // A new world: wait for the player's pose there, then arm Firebolt and stand the dummy ahead.
  useEffect(() => {
    if (!firstMinuteEnabled()) return
    resetFirstMinute()
    let cancelled = false
    const tryStart = (left: number) => {
      if (cancelled) return
      const first = getPlayerAvatarPose()
      if (!first) { if (left > 0) window.setTimeout(() => tryStart(left - 1), 500); return }
      // Let the landing settle (the spawn may move the body and turn the camera), then stand the dummy where the
      // camera looks, from where the player stands: in view and under the crosshair (the body's own facing at
      // landing put it out of sight in the first browser check, 29 Nov).
      window.setTimeout(() => {
        if (cancelled) return
        const pose = getPlayerAvatarPose() ?? first
        const look = camera.getWorldDirection(new THREE.Vector3())
        const flat = Math.hypot(look.x, look.z) > 0.2 ? [look.x, 0, look.z] as [number, number, number] : pose.forward
        startFirstMinute(pose.position, flat)
      }, SETTLE_MS)
      const store = useOasisStore.getState()
      if (!store.selectedSpellId) store.setSelectedSpellId('firebolt')
    }
    const timer = window.setTimeout(() => tryStart(40), 800)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [activeWorldId, camera])

  return null
}
