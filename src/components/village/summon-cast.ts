// ░▒▓ SUMMON CAST — the circle sequence that plays when an agent is summoned, and the agent materializing in it ▓▒░
// A summon (the Spellbook's, the plaza circle's E, a guide) ends with the agent existing; this plays the show on it: a mystical circle
// opens where it will stand, the body firms up out of nothing inside it, the circle burns out (lib/village/summon-circle-look.ts has
// the timing). Where it stands: in front of the caster for a spell, else its own place in the village (once it has one).
// The circles are drawn by SummonCastCircles (SummonCastCircles.tsx); the body by VillageLeaveEffect (it already owns a body's materials).

import { useSyncExternalStore } from 'react'
import { ARRIVE_TOTAL_MS, CAST_TOTAL_MS } from '../../lib/village/summon-circle-look'
import { getVillageAnchors } from './village-actions'
import { watchWorldVisit, type WorldVisit } from '../../lib/forge/place-media-here'

/** `world`: the world it was cast in; its circle is drawn only there (a visitor who has gone elsewhere sees none, at no coordinates of another world). */
export interface SummonCast { id: number; x: number; z: number; at: number; world: string }

const casts: SummonCast[] = []
const arrivals = new Map<string, number>()
const listeners = new Set<() => void>()
let version = 0
let nextId = 1

function changed(): void {
  version += 1
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useSummonCasts(): readonly SummonCast[] {
  useSyncExternalStore(subscribe, () => version, () => 0)
  return casts
}

/** The casts drawn in this world (coordinates mean nothing in another one; null: no world loaded, none). */
export function castsInWorld(list: readonly SummonCast[], world: string | null): SummonCast[] {
  return world ? list.filter(cast => cast.world === world) : []
}

/** performance.now() when this agent's body began to materialize, or null (not now). */
export function useVillageArriving(agentId: string): number | null {
  useSyncExternalStore(subscribe, () => version, () => 0)
  return arrivals.get(agentId) ?? null
}

export function getVillageArriving(agentId: string): number | null {
  return arrivals.get(agentId) ?? null
}

/** Plays the whole show at a spot for this agent. Returns how long it runs, ms. */
export function playSummonCast(agentId: string, spot: { x: number; z: number }, world: string, now: number = performance.now(), visit?: WorldVisit): number {
  const cast: SummonCast = { id: nextId++, x: spot.x, z: spot.z, at: now, world }
  casts.push(cast)
  arrivals.set(agentId, now)
  changed()
  const endCast = () => {
    const at = casts.indexOf(cast)
    if (at >= 0) { casts.splice(at, 1); changed() }
  }
  const endArrival = () => {
    if (arrivals.get(agentId) === now) { arrivals.delete(agentId); changed() }
  }
  // Running, it belongs to the visit it began in: he leaves, the circle and the body's arrival both end at once (coming back to
  // the world does not bring the old cast back).
  visit?.onLeave(() => { endCast(); endArrival() })
  setTimeout(() => { endCast(); visit?.stop() }, CAST_TOTAL_MS + 100)
  setTimeout(endArrival, ARRIVE_TOTAL_MS + 100)
  return CAST_TOTAL_MS
}

/** How long to wait for an agent that has no place in the village yet, ms. */
const PLACE_WAIT_MS = 8000

/**
 * The show for an agent that was just made. `spot` is where it will stand (a spell: in front of the caster); without one the
 * show starts as soon as the agent has its own place (its station), and is skipped if it never gets one.
 * `visit` is the visit to the world the summon was made in (watchWorldVisit at the summon): a show that starts after he has
 * been anywhere else (a home write that landed late, an agent that got its place late) is dropped, never drawn at those
 * coordinates in another world. The show takes it over and stops it.
 */
export function startSummonShow(agentId: string, spot: { x: number; z: number } | null, visit: WorldVisit = watchWorldVisit()): void {
  const play = (at: { x: number; z: number }) => {
    const world = visit.world
    if (visit.here() && world) playSummonCast(agentId, at, world, performance.now(), visit) // the visit follows the show to its end
    else visit.stop()
  }
  if (typeof window === 'undefined') { visit.stop(); return }
  if (spot) { play(spot); return }
  const until = Date.now() + PLACE_WAIT_MS
  const look = () => {
    if (!visit.here()) { visit.stop(); return }
    const at = getVillageAnchors()[agentId]
    if (at) { play({ x: at[0], z: at[2] }); return }
    if (Date.now() < until) window.setTimeout(look, 150)
    else visit.stop()
  }
  look()
}

/** For tests. */
export function resetSummonCasts(): void {
  casts.length = 0
  arrivals.clear()
  changed()
}
