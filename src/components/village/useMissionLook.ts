'use client'

// ░▒▓ LOOK TIMER — a mission's timer starts the moment it is open on his screen (the owner, 7 Dec 2026) ▓▒░
// "Just by looking at a mission the timer could start; if I switch away and expand the next mission, that mission's
// timer starts. And yes, a pause button." While a mission is open (file given) every second he is active lands on it
// (the work book's focus). Opening another moves it; closing (null) lets go. Pause stops counting until he goes on.
// Returns this look's seconds so far (counted here, while counting) for the big timer bar.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { getWorkVowState, setWorkFocus, setWorkPaused, subscribeWorkVow, workFocusNow } from './work-vow-client'

/** This look's counted seconds per mission file, for what Done and an answer report as `took` (tookMinutes). */
const lookSeconds = new Map<string, number>()
export function lookSecondsOf(file: string): number | null {
  return lookSeconds.has(file) ? lookSeconds.get(file)! : null
}

export function useMissionLook(file: string | null): { seconds: number; paused: boolean; running: boolean; togglePause: () => void } {
  const state = useSyncExternalStore(subscribeWorkVow, getWorkVowState, getWorkVowState)
  const [seconds, setSeconds] = useState(0)
  const stateRef = useRef(state)
  stateRef.current = state
  useEffect(() => {
    setSeconds(0)
    if (!file) return
    setWorkFocus({ agent: null, mission: file })
    lookSeconds.set(file, 0)
    const timer = setInterval(() => {
      // The open mission takes his focus back whenever nothing holds it (Merge Goat on 6fefccf1: the voice box let go of
      // this same mission when he stopped talking with it open, and the look only set it on opening). An agent he opened
      // over Mindcraft keeps it until he closes that panel.
      const held = workFocusNow()
      if (!held.agent && !held.mission) setWorkFocus({ agent: null, mission: file })
      const now = stateRef.current
      if (now.running && !now.paused) {
        setSeconds(value => value + 1)
        lookSeconds.set(file, (lookSeconds.get(file) || 0) + 1)
      }
    }, 1000)
    return () => {
      clearInterval(timer)
      // A closed look reports nothing: an answer given later from another box falls back to its own wall time.
      lookSeconds.delete(file)
      // Another mission may already have taken the focus; letting go of this one only when it is still ours is
      // handled by the next call replacing it, so a plain release here is enough.
      setWorkFocus({ agent: null, mission: null })
      // A pause belongs to the look: closing the mission, or Mindcraft, must never leave all work uncounted (Merge Goat).
      setWorkPaused(false)
    }
  }, [file])
  return { seconds, paused: state.paused === true, running: state.running, togglePause: () => setWorkPaused(!(getWorkVowState().paused === true)) }
}
