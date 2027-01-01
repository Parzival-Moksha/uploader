// The page's copy of GET /api/keys/status, asked for once per page (and again when a panel that needs it opens
// after a minute: a key added to .env needs a restart of the page server anyway).
import { useEffect, useState } from 'react'

import type { FeatureKeyState } from './feature-keys'

type States = Record<string, FeatureKeyState>

let known: States | null = null
let knownAt = 0
let asking: Promise<States> | null = null
let round = 0 // bumps on every forget: answers from an older round are not remembered
const FRESH_MS = 60_000

/** A key was just added (the keychain): the next look asks the server again. */
export function forgetFeatureKeyStates(): void {
  known = null
  knownAt = 0
  asking = null // the next look must start a new question, not be handed the old one
  round += 1
}

export function getFeatureKeyStates(): Promise<States> {
  if (known && Date.now() - knownAt < FRESH_MS) return Promise.resolve(known)
  const myRound = round
  return (asking ??= fetch('/api/keys/status')
    .then(res => (res.ok ? res.json() : { features: {} }) as Promise<{ features?: States }>)
    .then(body => {
      const states = body.features || {}
      if (myRound === round) { known = states; knownAt = Date.now() } // a forget meanwhile made this answer worthless
      return states
    })
    // Not answered (hosted mode refuses the route, or the server is busy): nothing is greyed out.
    .catch(() => known || {})
    .finally(() => { if (myRound === round) asking = null })) // a newer look owns asking now
}

/** True when feature key states have been fetched and are still within FRESH_MS. */
export function hasFreshFeatureKeyStates(): boolean {
  return known !== null && Date.now() - knownAt < FRESH_MS
}

/** Synchronous peek at the fresh fetched key state for one spell, or null if pending or stale. */
export function peekFeatureKeyState(spellId: string): FeatureKeyState | null {
  return hasFreshFeatureKeyStates() ? (known?.[spellId] ?? null) : null
}

/** The key state of one feature; null while unknown or when the feature needs no key. */
export function useFeatureKey(spellId: string, active = true): FeatureKeyState | null {
  const [state, setState] = useState<FeatureKeyState | null>(known?.[spellId] || null)
  useEffect(() => {
    if (!active) return
    let live = true
    void getFeatureKeyStates().then(states => { if (live) setState(states[spellId] || null) })
    return () => { live = false }
  }, [spellId, active])
  return state
}

/** Every keyed feature's state, for lists (the spell book). */
export function useFeatureKeys(active = true): States {
  const [states, setStates] = useState<States>(known || {})
  useEffect(() => {
    if (!active) return
    let live = true
    void getFeatureKeyStates().then(value => { if (live) setStates(value) })
    return () => { live = false }
  }, [active])
  return states
}
