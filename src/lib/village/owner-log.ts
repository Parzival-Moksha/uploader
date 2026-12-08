// ░▒▓ HIS LOG — the page half of the first step (Anorak 5 Dec 21:10, mission agents-log; the owner: 'a common log for
// all the agents... a sanitized log... in carbon language') ▓▒░
// The engine keeps it (Citizens' owner-log.js, 51171984): what it already knows concerns him, one or two plain
// sentences each, three kinds: needs (something waits for him), done (ready or finished for him), broke (something of
// his did not go through). The page reads it (ownerLog), takes each new line live ({type: 'ownerlog', entry}) and
// lists it newest first in the Agents menu. Read-only. Pure parts here: tested.

export type OwnerLogKind = 'needs' | 'done' | 'broke'

export interface OwnerLogEntry {
  id: string
  at: number
  kind: OwnerLogKind
  agentId: string | null
  agentName: string | null
  text: string
  ref: string | null
}

const KINDS: OwnerLogKind[] = ['needs', 'done', 'broke']

/** The most the page keeps (the engine keeps 300). */
export const OWNER_LOG_PAGE_MAX = 300

/** An entry as the page keeps it, or null for anything else. */
export function cleanOwnerLogEntry(value: unknown): OwnerLogEntry | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.id !== 'string' || !v.id || typeof v.at !== 'number' || !Number.isFinite(v.at) || !KINDS.includes(v.kind as OwnerLogKind)) return null
  const text = typeof v.text === 'string' ? v.text.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
  if (!text) return null
  const str = (x: unknown) => (typeof x === 'string' && x ? x.slice(0, 200) : null)
  return { id: v.id, at: v.at, kind: v.kind as OwnerLogKind, agentId: str(v.agentId), agentName: str(v.agentName), text, ref: str(v.ref) }
}

/** The list with these entries in (an id seen once), newest first, at most OWNER_LOG_PAGE_MAX. */
export function mergeOwnerLog(list: OwnerLogEntry[], incoming: unknown[]): OwnerLogEntry[] {
  const byId = new Map(list.map(entry => [entry.id, entry]))
  for (const raw of incoming) {
    const entry = cleanOwnerLogEntry(raw)
    if (entry) byId.set(entry.id, entry)
  }
  return [...byId.values()].sort((a, b) => b.at - a.at).slice(0, OWNER_LOG_PAGE_MAX)
}

/** How a kind looks, told apart at a glance: its word and its colour. */
export const OWNER_LOG_LOOK: Record<OwnerLogKind, { word: string; color: string }> = {
  needs: { word: 'needs you', color: '#f59e0b' },
  done: { word: 'done', color: '#34d399' },
  broke: { word: 'broke', color: '#ef4444' },
}

/** When, in a few characters: '14:05' today, 'yesterday 14:05', 'Thu 14:05' this week, '3 Dec' before. */
export function ownerLogTime(at: number, now: number = Date.now()): string {
  const d = new Date(at)
  const n = new Date(now)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(n) - day(d)) / 86_400_000)
  if (days <= 0) return hm
  if (days === 1) return `yesterday ${hm}`
  if (days < 7) return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]} ${hm}`
  return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}`
}

/** An engine from before the log answers 'unknown command ownerLog': the list says when it starts instead of failing. */
export function isOwnerLogMissing(error: unknown): boolean {
  return /unknown command/i.test(error instanceof Error ? error.message : String(error))
}
