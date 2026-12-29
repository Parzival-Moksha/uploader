// ░▒▓ SUMMON CAST — the circle sequence that plays when an agent is summoned, and the agent materializing in it ▓▒░
// A summon (the Spellbook's, the plaza circle's E, a guide) ends with the agent existing; this plays the show on it: a mystical circle
// opens where it will stand, the body firms up out of nothing inside it, the circle burns out (lib/village/summon-circle-look.ts has
// the timing). Where it stands: in front of the caster for a spell, else its own place in the village (once it has one).
// The circles are drawn by SummonCastCircles (SummonCastCircles.tsx); the body by VillageLeaveEffect (it already owns a body's materials).

import { useEffect, useSyncExternalStore } from 'react'
import { ARRIVE_START_S, ARRIVE_TOTAL_MS, CAST_TOTAL_MS } from '../../lib/village/summon-circle-look'
import { getVillageAnchors } from './village-actions'
import { watchWorldVisit, type WorldVisit } from '../../lib/forge/place-media-here'

/** `world`: the world it was cast in; its circle is drawn only there (a visitor who has gone elsewhere sees none, at no coordinates of another world). */
export interface SummonCast { id: number; x: number; y?: number; z: number; at: number; world: string; /** ms the show has waited for its body. */ held: (now: number) => number }

/** A body mostly loads in time. The circle waits for one this long past the moment it would begin to appear, ms. */
export const BODY_WAIT_MAX_MS = 8000
/** After that the stand-in fades in without it, and a body that comes within this long still gets its own fade, ms. */
export const LATE_BODY_MS = 60_000
const ARRIVE_START_MS = ARRIVE_START_S * 1000
const FADE_MS = ARRIVE_TOTAL_MS - ARRIVE_START_MS

/** `fadeFrom`: when what is there began to fade in (null: the body is still awaited). `held`: how long the circle
 *  waited (null: it still does). */
interface Arrival { at: number; fadeFrom: number | null; held: number | null; drawn?: boolean; ready: (now: number) => void; standIn: (now: number) => void }

const casts: SummonCast[] = []
const arrivals = new Map<string, Arrival>()
const waited = (at: number, now: number): number => Math.min(BODY_WAIT_MAX_MS, Math.max(0, now - at - ARRIVE_START_MS))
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

/** A new agent's body is not drawn until its show begins: standing whole first, then vanishing into the circle, read
 *  as a fault (28 Dec). The longest it stays unseen, ms, whatever becomes of the show. */
export const UNSEEN_MAX_MS = 10_000
/** For each summon the engine has not answered: the agents there were when it was asked. */
const asked = new Set<ReadonlySet<string>>()
const awaited = new Set<string>()
/** Drawn once: never taken out of sight again. */
const drawn = new Set<string>()

export function isVillageUnseen(agentId: string): boolean {
  if (drawn.has(agentId)) return false
  if (awaited.has(agentId)) return true
  for (const before of asked) if (!before.has(agentId)) return true
  return false
}

/** Nothing (more) to wait for: it is drawn. */
export function showNow(agentId: string): void {
  drawn.add(agentId)
  awaited.delete(agentId)
  changed()
}

/**
 * Called as an agent is asked for, with the agents there are. The engine may list the new one before it answers, so
 * until then every agent not on that list is unseen. `claim`: this is the one, its show will follow (none of the others
 * is). `cancel`: no show comes.
 */
export function expectSummonShow(known: Iterable<string>): { claim: (agentId: string) => void; cancel: () => void } {
  const before = new Set(known)
  asked.add(before)
  return {
    claim(agentId) {
      asked.delete(before)
      if (!before.has(agentId) && !drawn.has(agentId)) awaited.add(agentId)
      changed()
    },
    cancel() { if (asked.delete(before)) changed() },
  }
}

/** The way out: a body kept out of sight is drawn after UNSEEN_MAX_MS. Returns the call that stops the clock. */
export function limitUnseen(agentId: string): () => void {
  const timer = setTimeout(() => showNow(agentId), UNSEEN_MAX_MS)
  return () => clearTimeout(timer)
}

/** Is this body to be kept out of sight? */
export function useVillageUnseen(agentId: string): boolean {
  useSyncExternalStore(subscribe, () => version, () => 0)
  const hidden = isVillageUnseen(agentId)
  useEffect(() => (hidden ? limitUnseen(agentId) : undefined), [hidden, agentId])
  return hidden
}

/** performance.now() when this agent's body began to materialize, or null (not now). */
export function useVillageArriving(agentId: string): number | null {
  useSyncExternalStore(subscribe, () => version, () => 0)
  return arrivals.get(agentId)?.at ?? null
}

export function getVillageArriving(agentId: string): number | null {
  return arrivals.get(agentId)?.at ?? null
}

/** Where its materializing is, in seconds of the sequence: it stays at the start until the body is there. */
export function villageArrivalSeconds(agentId: string, now: number = performance.now()): number {
  const arrival = arrivals.get(agentId)
  if (!arrival) return Infinity
  return (arrival.fadeFrom === null ? Math.min(now - arrival.at, ARRIVE_START_MS) : ARRIVE_START_MS + now - arrival.fadeFrom) / 1000
}

/** Its body failed to load: nothing is waited for, the stand-in fades in. A try that works later still gets its fade. */
export function villageBodyFailed(agentId: string, now: number = performance.now()): void {
  arrivals.get(agentId)?.standIn(now)
}

/** The body itself is on show (told by the effect that fades it): its fade begins now, or at its usual time if that is later. */
export function villageBodyReady(agentId: string, now: number = performance.now()): void {
  arrivals.get(agentId)?.ready(now)
}

/** Told in every frame that has the body on show. Its fade's clock starts with the second: the first frame that draws a
 *  body can take half a second, and a fade counted from before it began a third of the way in, or was over (28 Dec). */
export function villageBodyOnShow(agentId: string, now: number = performance.now()): void {
  const arrival = arrivals.get(agentId)
  if (!arrival) return
  if (arrival.drawn) arrival.ready(now)
  else arrival.drawn = true
}

/** Plays the whole show at a spot for this agent. Returns how long it runs, ms. */
export function playSummonCast(agentId: string, spot: { x: number; y?: number; z: number }, world: string, now: number = performance.now(), visit?: WorldVisit): number {
  const arrival: Arrival = { at: now, fadeFrom: null, held: null, ready: () => {}, standIn: () => {} }
  const y = typeof spot.y === 'number' && Number.isFinite(spot.y) ? { y: spot.y } : {}
  const cast: SummonCast = { id: nextId++, x: spot.x, ...y, z: spot.z, at: now, world, held: time => arrival.held ?? waited(now, time) }
  casts.push(cast)
  arrivals.set(agentId, arrival)
  showNow(agentId) // from here the show says how much of it is seen
  let circleOver = false
  let bodyOver = false
  const letGo = () => { if (circleOver && bodyOver) visit?.stop() }
  const endCast = () => {
    circleOver = true
    const at = casts.indexOf(cast)
    if (at >= 0) { casts.splice(at, 1); changed() }
  }
  const endArrival = () => {
    bodyOver = true
    if (arrivals.get(agentId) === arrival) { arrivals.delete(agentId); changed() }
  }
  // Both ends are set once it is known how long the circle waited for the body.
  const closeCircle = (held: number, time: number) => {
    if (arrival.held !== null) return
    arrival.held = held
    setTimeout(() => { endCast(); letGo() }, CAST_TOTAL_MS + held - (time - now) + 100)
  }
  let bodyHere = false
  let giveUp: ReturnType<typeof setTimeout> | undefined
  arrival.ready = time => {
    if (bodyHere) return
    bodyHere = true
    clearTimeout(giveUp)
    const from = arrival.fadeFrom = Math.max(time, now + ARRIVE_START_MS)
    closeCircle(waited(now, from), time)
    setTimeout(() => { endArrival(); letGo() }, from - time + FADE_MS + 100)
  }
  // Running, it belongs to the visit it began in: he leaves, the circle and the body's arrival both end at once (coming back to
  // the world does not bring the old cast back).
  visit?.onLeave(() => { endCast(); endArrival() })
  // The body is not coming, or not yet: what stands in for it fades in.
  arrival.standIn = time => {
    if (bodyHere || arrival.fadeFrom !== null) return
    const from = arrival.fadeFrom = Math.max(time, now + ARRIVE_START_MS)
    closeCircle(waited(now, from), time)
    giveUp = setTimeout(() => { endArrival(); letGo() }, from - time + LATE_BODY_MS)
  }
  setTimeout(() => arrival.standIn(now + ARRIVE_START_MS + BODY_WAIT_MAX_MS), ARRIVE_START_MS + BODY_WAIT_MAX_MS)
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
export function startSummonShow(agentId: string, spot: { x: number; y?: number; z: number } | null, visit: WorldVisit = watchWorldVisit()): void {
  const drop = () => { visit.stop(); showNow(agentId) }
  const play = (at: { x: number; y?: number; z: number }) => {
    const world = visit.world
    if (visit.here() && world) playSummonCast(agentId, at, world, performance.now(), visit) // the visit follows the show to its end
    else drop()
  }
  if (typeof window === 'undefined') { drop(); return }
  if (spot) { play(spot); return }
  const until = Date.now() + PLACE_WAIT_MS
  const look = () => {
    if (!visit.here()) { drop(); return }
    const at = getVillageAnchors()[agentId]
    if (at) { play({ x: at[0], y: at[1], z: at[2] }); return }
    if (Date.now() < until) window.setTimeout(look, 150)
    else drop()
  }
  look()
}

/** For tests. */
export function resetSummonCasts(): void {
  casts.length = 0
  arrivals.clear()
  asked.clear()
  awaited.clear()
  drawn.clear()
  changed()
}
