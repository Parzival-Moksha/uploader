'use client'
// ░▒▓ THREE SPELLS — when has the world really loaded for this visitor? (inside the Canvas) ▓▒░
// The owner, 1 Dec: "could we even measure when it's completely loaded?... two seconds after that". Loaded here means:
// the visitor's own body is drawn (measured by combat-stance.ts) and the frames have run steadily for a while (30 in a
// row under 100 ms each: the world's first heavy uploads are behind it). Then CUE_DELAY_MS later the cue starts.

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useFrame } from '@react-three/fiber'

import { CUE_DELAY_MS, getThreeSpells, startCue, subscribeThreeSpells } from '@/lib/three-spells'
import { playerAvatarMeasured } from '../combat-stance'

const STEADY_FRAMES = 30
const STEADY_FRAME_S = 0.1

export function ThreeSpellsLoadWatch() {
  const state = useSyncExternalStore(subscribeThreeSpells, getThreeSpells, getThreeSpells)
  const steady = useRef(0)
  const loadedAt = useRef<number | null>(null)

  useFrame((_, delta) => {
    if (state.phase !== 'waiting' || loadedAt.current !== null) return
    steady.current = delta < STEADY_FRAME_S ? steady.current + 1 : 0
    if (steady.current >= STEADY_FRAMES && playerAvatarMeasured()) loadedAt.current = performance.now()
  })

  useEffect(() => {
    if (state.phase !== 'waiting') return
    const timer = window.setInterval(() => {
      if (loadedAt.current !== null && performance.now() - loadedAt.current >= CUE_DELAY_MS) startCue()
    }, 100)
    return () => window.clearInterval(timer)
  }, [state.phase])

  return null
}
