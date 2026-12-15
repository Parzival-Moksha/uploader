'use client'
// ░▒▓ THREE SPELLS — when has the world really loaded for this visitor? (inside the Canvas) ▓▒░
// The owner, 1 Dec: "could we even measure when it's completely loaded?... two seconds after that". Loaded here means:
// the visitor's own body is drawn (measured by combat-stance.ts) and the frames have run steadily for a while (30 in a
// row under 100 ms each: the world's first heavy uploads are behind it). Then CUE_DELAY_MS later the cue starts.

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useFrame } from '@react-three/fiber'

import { firstQuestsRunning, questWorldKindNow, subscribeFirstQuests } from '@/lib/first-quests/state'
import { cueMayStart, getThreeSpells, openSince, startCue, subscribeThreeSpells } from '@/lib/three-spells'
import { playerAvatarMeasured } from '../combat-stance'

const STEADY_FRAMES = 30
const STEADY_FRAME_S = 0.1

export function ThreeSpellsLoadWatch() {
  const state = useSyncExternalStore(subscribeThreeSpells, getThreeSpells, getThreeSpells)
  // The world on screen as the first quests see it (FirstQuestsLayer keeps it, chain on or not): still loading (a held
  // portal load shows the old world's things), the linked world not here yet, or a Google Form or slide-deck world:
  // the cue waits, and comes CUE_DELAY_MS after the next ordinary world has arrived.
  const worldKind = useSyncExternalStore(subscribeFirstQuests, questWorldKindNow, () => 'loading' as const)
  const openAt = useRef<number | null>(null)
  openAt.current = openSince(openAt.current, worldKind, performance.now())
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
      // "Choose a spell" never competes with the first quests (the owner, 13 and 14 Dec, on a phone): it waits until the
      // chain is over (its closing card's "Choose a spell" ends it, or skip all).
      if (cueMayStart(loadedAt.current, openAt.current, performance.now(), firstQuestsRunning())) startCue()
    }, 100)
    return () => window.clearInterval(timer)
  }, [state.phase])

  return null
}
