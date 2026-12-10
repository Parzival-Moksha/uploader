import type { CarbonMission } from './carbon-missions'
import type { Mission } from './village-missions'
import { isNamedIn } from './mission-dispatch'
import { headOf } from './mission-status'

export type MissionStatusKindWord = 'Doing' | 'Next' | 'Open' | 'Waiting' | 'Done'
/** The one status a Silicon row shows, read from the mission's own state line; `why` is the reason of a Waiting. */
export interface MissionStatusWord { word: MissionStatusKindWord; why?: string }

export type MissionLane = 'carbon' | 'silicon'
export interface MissionListItem {
  file: string; title: string; priority: number | null; minutes: number | null; asked: string
  urgency: number | null; impact: number | null; ease: number | null; who?: string; muted?: boolean; activity?: 'in hand' | 'waiting' | 'time unknown'; status?: MissionStatusWord
}
export const MISSION_ROW_COLUMNS = 'minmax(0, 1fr) 44px 36px 56px 54px'
export function primaryMissionAgent(who: string, names: string[]): string {
  return names.filter(name => isNamedIn(who, name)).sort((a, b) => who.toLowerCase().indexOf(a.toLowerCase()) - who.toLowerCase().indexOf(b.toLowerCase()))[0] || 'Unassigned'
}
export function missionActivityLabel(lastAt: number | null | undefined, now: number): MissionListItem['activity'] {
  if (lastAt === null) return 'waiting'
  if (typeof lastAt !== 'number' || !Number.isFinite(lastAt) || lastAt > now) return 'time unknown'
  return now - lastAt <= 48 * 3600_000 ? 'in hand' : 'waiting'
}
/** Formats a lane-specific lastWorkAt timestamp as a short date; null/omitted/future never invents a date. */
export function missionLastWorkedLabel(lastAt: number | null | undefined, now: number): string | null {
  if (typeof lastAt !== 'number' || !Number.isFinite(lastAt) || lastAt <= 0 || lastAt > now) return null
  return missionAsked(new Date(lastAt).toISOString().slice(0, 10))
}
export const carbonListItem = (m: CarbonMission & { holder?: string }): MissionListItem => ({ ...m, muted: m.state !== 'open' || m.holder === 'silicon' })
/** A score response changes the score and stored revision, retaining the row's current holder and runtime fields. */
export function withSavedCarbonScore<T extends CarbonMission>(current: T, saved: CarbonMission): T {
  const { urgency, impact, ease, priority, markdown } = saved
  return { ...current, urgency, impact, ease, priority, markdown }
}
/** Applies a saved score only when the mission still matches the revision the editor saved against. */
export function applySavedCarbonScore<T extends CarbonMission>(list: T[] | null, expectedMarkdown: string, saved: CarbonMission): T[] {
  return (list || []).map(item => (item.file === saved.file && item.markdown === expectedMarkdown ? withSavedCarbonScore(item, saved) : item))
}
export function siliconListItem(m: Mission): MissionListItem {
  const head: Record<string, string> = {}
  for (const line of m.markdown.replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim() || line.startsWith('#') || !line.includes(':')) break
    head[line.slice(0, line.indexOf(':')).trim().toLowerCase()] = line.slice(line.indexOf(':') + 1).trim()
  }
  const minutes = Number(head.minutes)
  return { ...m, minutes: head.minutes?.trim() && Number.isFinite(minutes) && minutes > 0 ? minutes : null, asked: head.asked || head.created || /^\d{4}-\d{2}-\d{2}/.exec(m.file)?.[0] || '' }
}
export function clampMissionSplit(ratio: number, width: number): number {
  if (!Number.isFinite(ratio)) ratio = 0.4
  const available = Math.max(1, width - 10)
  const minimum = Math.min(0.5, 320 / available)
  const maximum = Math.max(minimum, Math.min(0.75, 1 - 340 / available))
  return Math.max(minimum, Math.min(maximum, ratio))
}
export function missionAsked(date: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : date || '—'
}

const DONE_WORDS = new Set(['shipped', 'verified', 'done', 'closed', 'built', 'answered', 'merged', 'dropped'])
const LIVE_WORDS = new Set(['doing', 'building', 'in', 'recruiting'])
/** The reason inside "waiting (on Conrad)": the first bracket, cut at a colon or semicolon ("on the owner: his drive" reads "on the owner"). */
function waitingReason(state: string): string {
  const open = state.indexOf('(')
  const inner = open >= 0 ? state.slice(open + 1).replace(/\)[\s\S]*$/, '') : state.replace(/^waiting\b[\s:,-]*/i, '')
  return inner.split(/[:;]/)[0].trim().replace(/\s+/g, ' ').slice(0, 60)
}
/**
 * Doing, Next, Open, Waiting (with its reason) or Done, from the state line and the file's header.
 * A file that is merged or a duplicate is Done. "waiting (...)" and "after X" are Waiting. An agent assigned to a queued
 * mission makes it Next, not Doing: only a state of doing (or building, in, recruiting) is live. Anything else is Open.
 */
export function missionStatusWord(markdown: string, held: boolean): MissionStatusWord {
  const head = headOf(markdown)
  if (head['merged into'] || head['duplicate of']) return { word: 'Done' }
  const raw = String(head.state || '').trim()
  const state = raw.toLowerCase()
  const first = (/^[a-z]+/.exec(state) || [''])[0]
  if (DONE_WORDS.has(first)) return { word: 'Done' }
  if (first === 'waiting') return { word: 'Waiting', why: waitingReason(raw) || undefined }
  const after = /\bafter ([^;,]+)/.exec(state.replace(/\([^)]*\)?/g, ''))
  if (after && (LIVE_WORDS.has(first) || first === 'open' || first === 'agreed')) return { word: 'Waiting', why: `after ${after[1].trim()}` }
  if (LIVE_WORDS.has(first)) return { word: 'Doing' }
  return { word: held && (first === 'open' || first === 'agreed') ? 'Next' : 'Open' }
}
export const missionStatusText = (s: MissionStatusWord): string => (s.why ? `${s.word} · ${s.why}` : s.word)
/** The one status rule for list and detail: a mission is held only when a name in its who line is on the current roster (engine offline or the agent gone: nobody holds it). */
export const missionStatusFor = (m: { markdown: string; who: string }, names: string[]): MissionStatusWord =>
  missionStatusWord(m.markdown, primaryMissionAgent(m.who, names) !== 'Unassigned')
