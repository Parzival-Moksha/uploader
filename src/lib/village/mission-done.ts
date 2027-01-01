// ░▒▓ WHEN a mission was done, read from its own file (the owner, 10 Dec 2026: the done list "like his ship log") ▓▒░
// Only records of finishing count. `done-at: YYYY-MM-DD HH:MM` is written from now on. A question: also the line an
// answer given in a talk leaves ("the owner (told X)"), else the `answered:` day alone. An agents' mission: also a Log
// line that records finishing. Nothing of the sort: it is Done, and no time is made up.

import { headOf } from './mission-status'

export interface DoneAt { date: string; time: string | null }
export type DoneAtSource = 'recorded' | 'talk' | 'answered' | 'log-finish' | 'git-state' | 'log-last'
export interface DoneStamp { at: DoneAt; source: DoneAtSource }

/** Default batch size when lazy-loading finished missions in Mindcraft's DONE section. */
export const DONE_PAGE_SIZE = 35
export const DONE_PAGE_MAX = 100

const STAMP = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/
const ENTRY = /^- (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))? · ([^:]*): (.*)$/
const ANY_LOG_DATE = /^- (\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?(?=[ .·(:\u2014-]|$)/
// A Log line that records finishing: the page's own "state doing → shipped", or a line that says it outright
// ("shipped: ...", "done. ...", "Shipped in af_oasis"). "Built a scratch copy" or "Done? Not yet" is only prose.
const FINISHED = /^(?:state .*?→ (?:shipped|verified|done|closed|built|merged|dropped)\b|(?:shipped|verified|done|closed|built|merged|dropped)(?:[.:]|$)|shipped(?:[,(]| (?:in|on|as) )|closed as verified\b)/i
// A state change in the Log to anything unfinished: records of finishing before it are about an earlier round.
const REOPENED = /^state .*?→ (?!(?:shipped|verified|done|closed|built|answered|merged|dropped)\b)/i
/** The line a talk answer writes (mission-thread.js answeredInTalk), not any later word of his. */
const TOLD = /^the owner \(told /i
const stamp = (value: string | undefined): DoneAt | null => { const m = STAMP.exec(value || ''); return m ? { date: m[1], time: m[2] || null } : null }
const latest = (list: Array<DoneAt | null>): DoneAt | null => list.filter((at): at is DoneAt => Boolean(at)).sort((a, c) => doneKey(a).localeCompare(doneKey(c))).pop() || null

interface ParsedDoneEntries {
  entries: Array<{ at: DoneAt; section: string; who: string; text: string }>
  logDated: Array<{ at: DoneAt; lineIndex: number }>
  reopenedAt: DoneAt | null
  reopenedLineIndex: number
}

function parseDoneSections(markdown: string): ParsedDoneEntries {
  let section = ''
  const entries: ParsedDoneEntries['entries'] = []
  const logDated: ParsedDoneEntries['logDated'] = []
  let reopenedAt: DoneAt | null = null
  let reopenedLineIndex = -1
  const lines = markdown.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const heading = /^(#{1,2})\s+(.*)$/.exec(line)
    if (heading) section = heading[1] === '##' ? heading[2].trim().toLowerCase() : ''
    const m = ENTRY.exec(line)
    if (m) {
      const at: DoneAt = { date: m[1], time: m[2] || null }
      entries.push({ at, section, who: m[3], text: m[4] })
      if (section === 'log' && REOPENED.test(m[4])) {
        reopenedAt = at
        reopenedLineIndex = i
      }
    }
    if (section === 'log') {
      const d = ANY_LOG_DATE.exec(line)
      if (d) logDated.push({ at: { date: d[1], time: d[2] || null }, lineIndex: i })
    }
  }
  return { entries, logDated, reopenedAt, reopenedLineIndex }
}

/** Explicit completion time recorded in the mission file itself (done-at, answered, talk line, or explicit finish log). */
export function missionDoneStampInFile(markdown: string): DoneStamp | null {
  const head = headOf(markdown)
  const answered = stamp(head.answered)
  const recorded = stamp(head['done-at'])
  const { entries } = parseDoneSections(markdown)
  const log = entries.filter(e => e.section === 'log')
  const reopened = log.map(e => REOPENED.test(e.text)).lastIndexOf(true)
  const reopenedAt = reopened >= 0 ? log[reopened].at : null
  const answeredStale = Boolean(answered && reopenedAt && doneKey(answered) <= doneKey(reopenedAt))
  const activeAnswered = answered && !answeredStale ? answered : null
  // The stamp written when it was closed comes first. Not one of another day than a fresh answer, nor
  // one from before the latest reopen.
  const stale = recorded && reopenedAt && doneKey(recorded) <= doneKey(reopenedAt)
  if (recorded && !stale && (!activeAnswered || recorded.date === activeAnswered.date)) return { at: recorded, source: 'recorded' }
  if (answered) {
    const told = latest(
      entries
        .filter(e => e.section === 'thread' && TOLD.test(e.who) && e.at.date === answered.date)
        .map(e => e.at)
        .filter(at => !reopenedAt || doneKey(at) > doneKey(reopenedAt)),
    )
    if (told) return { at: told, source: 'talk' }
    if (activeAnswered) return { at: activeAnswered, source: 'answered' }
  }
  const finished = latest(log.slice(reopened + 1).filter(e => FINISHED.test(e.text)).map(e => e.at))
  return finished ? { at: finished, source: 'log-finish' } : null
}

export function missionDoneAt(markdown: string): DoneAt | null {
  return missionDoneStampInFile(markdown)?.at ?? null
}

/** Latest dated bullet inside `## Log` strictly after any reopen line (never invents a date or reads prose outside Log). */
export function lastLogEntryAt(markdown: string): DoneAt | null {
  const { logDated, reopenedAt, reopenedLineIndex } = parseDoneSections(markdown)
  const after = logDated
    .filter(item => item.lineIndex > reopenedLineIndex && (!reopenedAt || doneKey(item.at) >= doneKey(reopenedAt)))
    .map(item => item.at)
  return latest(after)
}

/**
 * Resolve the honest best completion time for ordering the DONE section:
 * 1. Explicit in-file completion record (`done-at`, talk answer, `answered`, or finishing `## Log` line)
 * 2. Git commit timestamp where `state:` transitioned from non-done to done (strictly after any reopen)
 * 3. Latest dated `## Log` entry strictly after any reopen (for uncommitted / non-git files)
 * 4. `null` when no honest source exists (never invents a date).
 */
export function resolveMissionDoneStamp(markdown: string, gitDoneAt: DoneAt | null = null): DoneStamp | null {
  const inFile = missionDoneStampInFile(markdown)
  if (inFile) return inFile
  const { reopenedAt } = parseDoneSections(markdown)
  if (gitDoneAt && (!reopenedAt || doneKey(gitDoneAt) > doneKey(reopenedAt))) {
    return { at: gitDoneAt, source: 'git-state' }
  }
  const logLast = lastLogEntryAt(markdown)
  if (logLast) return { at: logLast, source: 'log-last' }
  return null
}

/** For sorting: later is greater; a day with no time sorts before the timed ones of that day. */
export const doneKey = (at: DoneAt | null): string => (at ? `${at.date} ${at.time || ''}` : '')

/** Sort finished missions newest completion first; undated items sort cleanly at the end with stable file tie-break. */
export function compareDoneNewestFirst<T extends { doneAt?: DoneAt | null; file: string; title?: string }>(a: T, b: T): number {
  const ka = doneKey(a.doneAt ?? null)
  const kb = doneKey(b.doneAt ?? null)
  if (ka !== kb) {
    if (!ka) return 1
    if (!kb) return -1
    return kb.localeCompare(ka)
  }
  return (a.title || a.file).localeCompare(b.title || b.file) || a.file.localeCompare(b.file)
}

export function paginateDone<T>(
  items: readonly T[],
  offsetRaw: number | string | null | undefined,
  limitRaw: number | string | null | undefined,
): { items: T[]; total: number; offset: number; limit: number; hasMore: boolean } {
  const total = items.length
  const parsedOffset = Number(offsetRaw ?? 0)
  const parsedLimit = Number(limitRaw ?? DONE_PAGE_SIZE)
  const offset = Number.isFinite(parsedOffset) && parsedOffset > 0 ? Math.floor(parsedOffset) : 0
  const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1
    ? Math.min(DONE_PAGE_MAX, Math.floor(parsedLimit))
    : DONE_PAGE_SIZE
  const slice = items.slice(offset, offset + limit)
  return { items: slice, total, offset, limit, hasMore: offset + slice.length < total }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "13:06 Dec 10", or "Dec 10" when the file has no time. */
export function doneText(at: DoneAt | null): string {
  if (!at) return ''
  const [, month, day] = at.date.split('-').map(Number)
  return `${at.time ? `${at.time} ` : ''}${MONTHS[month - 1] || ''} ${day}`
}
