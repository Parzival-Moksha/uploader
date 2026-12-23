'use client'

// ░▒▓ LOOK TIMER — a mission's timer starts the moment it is open on his screen (the owner, 7 Dec 2026) ▓▒░
// "Just by looking at a mission the timer could start; if I switch away and expand the next mission, that mission's
// timer starts. And yes, a pause button." While a mission is open (file given) every second he is active lands on it
// (the work book's focus). Opening another moves it; closing (null) lets go. Pause stops counting until he goes on.
// Returns this look's seconds so far (counted here, while counting) for the big timer bar.

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { creditedElsewhere, type WorkLane } from '../../lib/village/work-vow'
import { useOasisStore } from '../../store/oasisStore'
import { getWorkVowState, setWorkFocus, setWorkPaused, subscribeWorkVow, workFocusNow } from './work-vow-client'

/** The mission views open right now (Mindcraft's and an agent panel's can both be), and the one that last took the focus. */
const openLooks = new Set<symbol>()
let focusLook: symbol | null = null

/** The key the work book knows the focused agent by (as WorkVowHud names it), '' when no panel is focused. */
function focusedAgentKey(): string {
  const { focusedAgentId, agents } = useOasisStore.getState().agentEngine
  const agent = focusedAgentId ? agents[focusedAgentId] : null
  return agent ? agent.identity || agent.sessionId || agent.id : ''
}

/** This look's counted seconds per mission file, for what Done and an answer report as `took` (tookMinutes). */
const lookSeconds = new Map<string, number>()
export function lookSecondsOf(file: string): number | null {
  return lookSeconds.has(file) ? lookSeconds.get(file)! : null
}

export function useMissionLook(file: string | null, lane: WorkLane): { seconds: number; paused: boolean; running: boolean; togglePause: () => void } {
  const state = useSyncExternalStore(subscribeWorkVow, getWorkVowState, getWorkVowState)
  const [seconds, setSeconds] = useState(0)
  const stateRef = useRef(state)
  stateRef.current = state
  useEffect(() => {
    setSeconds(0)
    if (!file) return
    // The agent whose panel this mission was opened in, if any: it gets its time back on closing.
    const before = workFocusNow().agent
    const look = Symbol(file)
    openLooks.add(look)
    focusLook = look
    setWorkFocus({ agent: null, mission: file, lane })
    lookSeconds.set(file, 0)
    const timer = setInterval(() => {
      // The open mission takes his focus back whenever nothing holds it (Merge Goat on 6fefccf1: the voice box let go of
      // this same mission when he stopped talking with it open, and the look only set it on opening). An agent he opened
      // over Mindcraft keeps it until he closes that panel.
      const held = workFocusNow()
      if (!held.agent && !held.mission) {
        focusLook = look
        setWorkFocus({ agent: null, mission: file, lane })
      }
      const now = stateRef.current
      // While another mission is the counted one these seconds are not this one's: not shown later, not reported.
      if (now.running && !now.paused && !creditedElsewhere(now.snapshot?.active, file, lane)) {
        setSeconds(value => value + 1)
        lookSeconds.set(file, (lookSeconds.get(file) || 0) + 1)
      }
    }, 1000)
    return () => {
      clearInterval(timer)
      // A closed look reports nothing: an answer given later from another box falls back to its own wall time.
      lookSeconds.delete(file)
      openLooks.delete(look)
      const mine = focusLook === look
      // Closing an older card under a newer one takes nothing from the newer: not its focus, not its pause.
      if (!mine && openLooks.size) return
      if (mine) focusLook = null
      // An agent opened over this mission holds the focus already: not the look's to take away. Otherwise let go, back
      // to the agent whose panel is still open (Close, or Talk to that same agent: WorkVowHud sees no change there and
      // would never give it back; Merge Kid on d997e3be).
      const held = workFocusNow()
      if (mine && (held.mission || !held.agent)) setWorkFocus({ agent: before && before.key === focusedAgentKey() ? before : null, mission: null })
      // Only a look-only pause expires on leaving. X never resumes a paused Start clock, even
      // when the detail being closed was on a different mission. A run has its own server pause.
      const active = getWorkVowState().snapshot?.active
      if (!active || active.run) setWorkPaused(false)
    }
  }, [file, lane])
  return { seconds, paused: state.paused === true, running: state.running, togglePause: () => setWorkPaused(!(getWorkVowState().paused === true)) }
}
