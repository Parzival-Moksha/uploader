// ░▒▓ FIRST MINUTE — a newcomer lands with a bolt in hand (prototype, behind a switch that is off) ▓▒░
// Anorak's proposal to the owner, 29 Nov (C:/7c_oasis/docs/missions/demo-first-minute.md): at the Vienna talk the
// median stay was 45 seconds and nobody cast anything. So: land holding Firebolt, "tap to cast" on screen from the
// first second, the first tap on the world casts it, a straw dummy stands in front of you, and after the third
// cast the spell book opens on Combat. The owner has not said yes; this lets him tap it.
// Switch: ?first-minute=1 in the address (kept for the tab), or NEXT_PUBLIC_OASIS_FIRST_MINUTE=1. Off otherwise.
// Pure state here (no React, no three): the layer draws, the overlay talks, the bolts ask for targets.

import { threeSpellsEnabled } from './three-spells'

export const FIRST_MINUTE_CASTS = 3
export const FIRST_MINUTE_TAP_MS = 350
/** The dummy stands this far ahead of where the newcomer lands. */
export const DUMMY_DISTANCE_M = 5.5
/** What a bolt hits: a sphere this big, this high above the dummy's feet (Wizard's drawing is sized to it). */
export const DUMMY_RADIUS_M = 0.55
export const DUMMY_CENTER_HEIGHT_M = 1.0
export const DUMMY_HITS_TO_FALL = 3
export const DUMMY_DOWN_MS = 2500
export const DUMMY_TARGET_ID = 'first-minute:dummy'
const SESSION_KEY = 'oasis-first-minute'

export type Vec3 = [number, number, number]

export interface FirstMinuteState {
  /** Bolts cast since landing (the book opens on Combat at FIRST_MINUTE_CASTS). */
  casts: number
  /** The guided part is over (three casts, or the book opened). */
  done: boolean
  /** yaw: turned so its front (+z) faces where the newcomer landed. */
  /** hits: toward the next fall (back to 0 on a fall); totalHits: every hit since landing (the number shown above it). */
  dummy: { position: Vec3; yaw: number; hits: number; totalHits: number; lastHitAt: number; downAt: number | null } | null
}

let state: FirstMinuteState = { casts: 0, done: false, dummy: null }
const listeners = new Set<() => void>()
const emit = () => { for (const l of listeners) l() }

export function subscribeFirstMinute(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function getFirstMinuteState(): FirstMinuteState { return state }

/** The switch: off unless the address says ?first-minute=1 (then kept for the tab) or the build turns it on. */
export function firstMinuteEnabled(search: string | null = typeof window !== 'undefined' ? window.location.search : null): boolean {
  // Three spells to choose from replaces this prototype (the owner, 1 Dec): with it on, this stays off.
  if (threeSpellsEnabled(search)) return false
  if (process.env.NEXT_PUBLIC_OASIS_FIRST_MINUTE === '1') return true
  const session = (() => { try { return typeof window !== 'undefined' ? window.sessionStorage : null } catch { return null } })()
  const param = search ? new URLSearchParams(search).get('first-minute') : null
  if (param === '1' || param === 'on') { try { session?.setItem(SESSION_KEY, '1') } catch {} return true }
  if (param === '0' || param === 'off') { try { session?.removeItem(SESSION_KEY) } catch {} return false }
  try { return session?.getItem(SESSION_KEY) === '1' } catch { return false }
}

/** A new landing: the count starts again and the dummy stands ahead of `position` along `forward`. */
export function startFirstMinute(position: Vec3, forward: Vec3): void {
  const len = Math.hypot(forward[0], forward[2]) || 1
  const fx = forward[0] / len, fz = forward[2] / len
  state = {
    casts: 0,
    done: false,
    dummy: { position: [position[0] + fx * DUMMY_DISTANCE_M, position[1], position[2] + fz * DUMMY_DISTANCE_M], yaw: Math.atan2(-fx, -fz), hits: 0, totalHits: 0, lastHitAt: 0, downAt: null },
  }
  emit()
}

export function resetFirstMinute(): void {
  state = { casts: 0, done: false, dummy: null }
  emit()
}

/** A bolt left the hand. Returns true on the cast that completes the guided part (open the book then). */
export function noteFirstMinuteCast(): boolean {
  if (state.done) return false
  const casts = state.casts + 1
  const done = casts >= FIRST_MINUTE_CASTS
  state = { ...state, casts, done }
  emit()
  return done
}

/** The guided taps are on: a short tap on the world casts (and selects nothing). */
export function firstMinuteTapsCast(): boolean {
  return Boolean(state.dummy) && !state.done
}

export function finishFirstMinute(): void {
  if (state.done) return
  state = { ...state, done: true }
  emit()
}

function dummyUp(now: number): boolean {
  const d = state.dummy
  return Boolean(d && (d.downAt === null || now - d.downAt >= DUMMY_DOWN_MS))
}

/** The dummy as a bolt target (aim.ts collectActorTargets), while it stands. */
export function firstMinuteTargets(now = Date.now()): Array<{ id: string; center: Vec3; radius: number }> {
  const d = state.dummy
  if (!d || !dummyUp(now)) return []
  return [{ id: DUMMY_TARGET_ID, center: [d.position[0], d.position[1] + DUMMY_CENTER_HEIGHT_M, d.position[2]], radius: DUMMY_RADIUS_M }]
}

export function isFirstMinuteTarget(id: string): boolean { return id === DUMMY_TARGET_ID }

/** A bolt hit the dummy: it flinches, and falls on the third hit (it stands again after DUMMY_DOWN_MS). */
export function hitFirstMinuteDummy(now = Date.now()): void {
  const d = state.dummy
  if (!d) return
  const up = dummyUp(now)
  if (!up) return
  // Back up after a fall: the count starts again.
  const hits = (d.downAt !== null ? 0 : d.hits) + 1
  const fell = hits >= DUMMY_HITS_TO_FALL
  state = { ...state, dummy: { ...d, hits: fell ? 0 : hits, totalHits: d.totalHits + 1, lastHitAt: now, downAt: fell ? now : null } }
  emit()
}
