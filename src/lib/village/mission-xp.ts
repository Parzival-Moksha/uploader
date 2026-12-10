// ░▒▓ MISSION XP — one rule for the list, the counter button and the books (the owner, 7 Dec 2026) ▓▒░
// "A priority of 0.07 or less counts 1x. I like that." The multiplier is ten times the mission's priority, never under
// 1; XP a minute = multiplier × valor × (1 while he talks or looks, 0.7 while he walks). The numbers live here only.
// Design: docs/research/2026-12-07_mission-credit-ledger.md. The look (Hipster) reads these functions, nothing else.

import type { CarbonMission } from './carbon-missions'

export const XP_PRIORITY_SCALE = 10
export const XP_MIN_MULTIPLIER = 1
export const XP_WALKING_RATE = 0.7
export const VALOR_MIN = 0
export const VALOR_MAX = 3
export const VALOR_STEP = 0.1
export const VALOR_DEFAULT = 1

/** 1x up to priority 0.1, then ten times the priority (0.7 -> 7x). */
export function missionMultiplier(priority: number | null | undefined): number {
  const p = typeof priority === 'number' && Number.isFinite(priority) ? Math.max(0, priority) : 0
  return Math.max(XP_MIN_MULTIPLIER, Math.round(p * XP_PRIORITY_SCALE * 100) / 100)
}

/** A valor value kept inside 0..3 in steps of 0.1 (anything else becomes the default). */
export function clampValor(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return VALOR_DEFAULT
  const stepped = Math.round(Math.min(VALOR_MAX, Math.max(VALOR_MIN, value)) / VALOR_STEP) * VALOR_STEP
  return Math.round(stepped * 10) / 10
}

/** XP for minutes spent on a mission: minutes × multiplier × valor × rate (walking 0.7). */
export function xpForMinutes(minutes: number, priority: number | null | undefined, valor = VALOR_DEFAULT, walking = false): number {
  if (!(minutes > 0)) return 0
  return minutes * missionMultiplier(priority) * clampValor(valor) * (walking ? XP_WALKING_RATE : 1)
}

/** The headline number of a mission: its estimated minutes at its multiplier (valor 1). 0 without an estimate. */
export function expectedXp(mission: Pick<CarbonMission, 'minutes' | 'priority'>): number {
  return Math.round(xpForMinutes(mission.minutes ?? 0, mission.priority, 1) * 10) / 10
}

export function openMissions<T extends Pick<CarbonMission, 'state'> & { holder?: string }>(missions: T[]): T[] {
  return missions.filter(mission => mission.state === 'open' && mission.holder !== 'silicon')
}

export function openMissionCount(missions: Array<Pick<CarbonMission, 'state'> & { holder?: string }>): number {
  return openMissions(missions).length
}

/** All the XP waiting in the open missions (the big counter button's second number). */
export function totalOpenXp(missions: Array<Pick<CarbonMission, 'state' | 'minutes' | 'priority'> & { holder?: string }>): number {
  return Math.round(openMissions(missions).reduce((sum, mission) => sum + expectedXp(mission), 0) * 10) / 10
}

/**
 * The minutes an answer or "Done" reports as `took`: the time his look-timer counted on the mission (pauses and idle
 * time excluded), at least 1. The answer box uses this instead of the wall time since it opened (7 Dec).
 */
export function tookMinutes(lookSeconds: number): number {
  return Number.isFinite(lookSeconds) ? Math.max(1, Math.ceil(Math.max(0, lookSeconds) / 60)) : 1
}
