// ░▒▓ WHEN a mission was done, read from its own file (the owner, 10 Dec 2026: the done list "like his ship log") ▓▒░
// Only records of finishing count. `done-at: YYYY-MM-DD HH:MM` is written from now on. A question: also the line an
// answer given in a talk leaves ("the owner (told X)"), else the `answered:` day alone. An agents' mission: also a Log
// line that records finishing. Nothing of the sort: it is Done, and no time is made up.

import { headOf } from './mission-status'

export interface DoneAt { date: string; time: string | null }

const STAMP = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/
const ENTRY = /^- (\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2}))? · ([^:]*): (.*)$/
// A Log line that records finishing: the page's own "state doing → shipped", or a line that says it outright
// ("shipped: ...", "done. ...", "Shipped in af_oasis"). "Built a scratch copy" or "Done? Not yet" is only prose.
const FINISHED = /^(?:state .*?→ (?:shipped|verified|done|closed|built|merged|dropped)\b|(?:shipped|verified|done|closed|built|merged|dropped)(?:[.:]|$)|shipped(?:[,(]| (?:in|on|as) )|closed as verified\b)/i
// A state change in the Log to anything unfinished: records of finishing before it are about an earlier round.
const REOPENED = /^state .*?→ (?!(?:shipped|verified|done|closed|built|answered|merged|dropped)\b)/i
/** The line a talk answer writes (mission-thread.js answeredInTalk), not any later word of his. */
const TOLD = /^the owner \(told /i
const stamp = (value: string | undefined): DoneAt | null => { const m = STAMP.exec(value || ''); return m ? { date: m[1], time: m[2] || null } : null }
const latest = (list: Array<DoneAt | null>): DoneAt | null => list.filter((at): at is DoneAt => Boolean(at)).sort((a, c) => doneKey(a).localeCompare(doneKey(c))).pop() || null

export function missionDoneAt(markdown: string): DoneAt | null {
  const head = headOf(markdown)
  const answered = stamp(head.answered)
  const recorded = stamp(head['done-at'])
  let section = ''
  const entries: Array<{ at: DoneAt; section: string; who: string; text: string }> = []
  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^(#{1,2})\s+(.*)$/.exec(line)
    if (heading) section = heading[1] === '##' ? heading[2].trim().toLowerCase() : ''
    const m = ENTRY.exec(line)
    if (m) entries.push({ at: { date: m[1], time: m[2] || null }, section, who: m[3], text: m[4] })
  }
  const log = entries.filter(e => e.section === 'log')
  const reopened = log.map(e => REOPENED.test(e.text)).lastIndexOf(true)
  // The stamp written when it was closed comes first. Not one of another day than the answer (an earlier answer), nor
  // one from before the latest reopen.
  const stale = recorded && reopened >= 0 && doneKey(recorded) <= doneKey(log[reopened].at)
  if (recorded && !stale && (!answered || recorded.date === answered.date)) return recorded
  if (answered) {
    const told = latest(entries.filter(e => e.section === 'thread' && TOLD.test(e.who) && e.at.date === answered.date).map(e => e.at))
    return told || answered
  }
  return latest(log.slice(reopened + 1).filter(e => FINISHED.test(e.text)).map(e => e.at))
}

/** For sorting: later is greater; a day with no time sorts before the timed ones of that day. */
export const doneKey = (at: DoneAt | null): string => (at ? `${at.date} ${at.time || ''}` : '')

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "13:06 Dec 10", or "Dec 10" when the file has no time. */
export function doneText(at: DoneAt | null): string {
  if (!at) return ''
  const [, month, day] = at.date.split('-').map(Number)
  return `${at.time ? `${at.time} ` : ''}${MONTHS[month - 1] || ''} ${day}`
}
