// ░▒▓ MISSION VALOR — the owner's multiplier on a mission's XP (7 Dec 2026) ▓▒░
// "A valor slider: default 1, from 0 to 3, steps of 0.1; it multiplies the final XP. Agents can lower their own valor
// when they messed up." The book keeps the value in force per mission and a log of every change: who set it, for
// whom, and when. A change counts from then on; the past is never recounted. Rules here, storage in
// src/lib/mission-valor-server.ts.

import { clampValor, VALOR_DEFAULT } from './mission-xp'

export interface ValorChange { at: number; mission: string; by: string; target: string; valor: number; why?: string }
export interface ValorBook {
  v: 1
  /** mission stem -> target ('owner' or an agent id) -> the value now. */
  current: Record<string, Record<string, number>>
  log: ValorChange[]
}

export const emptyValorBook = (): ValorBook => ({ v: 1, current: {}, log: [] })
const LOG_MAX = 2000

/** The mission id: the file's stem ("2026-12-07_fuel-until-tuesday.md" -> "2026-12-07_fuel-until-tuesday"). */
export function missionStem(file: string): string {
  return String(file || '').replace(/\.md$/i, '')
}

export function valorOf(book: ValorBook, mission: string, target = 'owner'): number {
  const value = book.current[missionStem(mission)]?.[target]
  return typeof value === 'number' ? value : VALOR_DEFAULT
}

/**
 * Apply a change. The owner may set anyone's valor to any value in 0..3 (steps of 0.1). An agent may only set its
 * own, and only lower than it is now. Returns the new book, or an error text (nothing changes).
 */
export function applyValor(book: ValorBook, change: { mission: string; by: string; target: string; valor: number; at: number; why?: string }): { book: ValorBook } | { error: string } {
  const mission = missionStem(change.mission)
  if (!mission || /[\\/]/.test(mission)) return { error: 'mission is a file name' }
  if (typeof change.valor !== 'number' || !Number.isFinite(change.valor)) return { error: 'valor is a number from 0 to 3' }
  const valor = clampValor(change.valor)
  if (change.by !== 'owner') {
    if (change.target !== change.by) return { error: 'an agent may only set its own valor' }
    if (valor >= valorOf(book, mission, change.target)) return { error: 'an agent may only lower its own valor' }
  }
  const next: ValorBook = { v: 1, current: { ...book.current, [mission]: { ...(book.current[mission] || {}), [change.target]: valor } }, log: [...book.log, { at: change.at, mission, by: change.by, target: change.target, valor, ...(change.why ? { why: String(change.why).slice(0, 200) } : {}) }] }
  if (next.log.length > LOG_MAX) next.log.splice(0, next.log.length - LOG_MAX)
  return { book: next }
}
