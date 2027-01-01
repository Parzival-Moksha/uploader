// ░▒▓ CARBON MISSIONS — what the Oasis needs from the owner: one file each in docs/questions ▓▒░
// Pure: parsing, sorting, answering. The format is the questions folder's README.md:
//     state: open | parked | answered
//     kind: question | task
//     asked: 2026-11-19
//     by: Hustler
//     score: ease 5 · impact 4 · urgency 3
//     minutes: 2
//     blocks: who or what waits
//     recommend: the asker's recommendation
//     predict: Anorak's guess of the owner's answer (never shown before he answers)
//     (answered, answer, took, hit once he has answered)
//
//     # Title
//     ## What it is … ## Options … ## Recommendation …

import { doneKey, missionDoneAt, type DoneAt, type DoneAtSource } from './mission-done'
import type { Mission } from './village-missions'
import { holderOf, parseThread, withoutThread } from '../../../packages/oasis-agent-engine/src/mission-thread.js'

/** One message in a mission's "## Thread" (mission-thread.js): `at` is "2026-12-09 01:20"; `owner` when he wrote it. */
export interface ThreadEntry { at: string; who: string; owner: boolean; text: string }
export type MissionHolder = 'carbon' | 'silicon'

export type CarbonState = 'open' | 'parked' | 'answered'
export type CarbonKind = 'question' | 'task'
export type CarbonGroup = 'only-you' | 'taste' | 'call' | ''

/** The groups of the open list, in reading order (the owner, 3 Dec 2026: the list should show everything that waits on him, grouped). */
export const CARBON_GROUPS: Array<{ id: CarbonGroup; label: string; hint: string }> = [
  { id: 'only-you', label: 'Only you can do', hint: 'your face, your voice, your go, your money, your accounts, your hands' },
  { id: 'taste', label: 'Your taste', hint: 'a look, a title, a cut' },
  { id: 'call', label: 'Your call', hint: 'a direction' },
  { id: '', label: 'Other', hint: '' },
]

export interface CarbonMission {
  file: string
  title: string
  state: CarbonState
  kind: CarbonKind
  asked: string
  by: string
  ease: number | null
  impact: number | null
  urgency: number | null
  /** ease × impact × urgency ÷ 125, two decimals; null without a full score. */
  priority: number | null
  /** His time, the estimate. */
  minutes: number | null
  blocks: string
  recommend: string
  predict: string
  answered: string
  answer: string
  took: number | null
  hit: string
  /** He pressed "not enough to decide": when, and a fingerprint of the body as it was then. */
  /** 1, 2 or 3: the owner's next things, in Anorak's order (he sets it each morning); null: later. */
  now: number | null
  /** How the open list is read at a glance: only he can do it, his taste, or his call; '' if the file names none. */
  group: CarbonGroup
  unclear: { date: string; hash: string } | null
  /** Still unclear: the body has not changed since. Such a mission sinks below the other open ones. */
  sinking: boolean
  /** Put aside for later: when it comes back, in the file's words ("Fri 27 Nov", "the Hermes day"); '' if not said. */
  backOn: string
  /** The back-and-forth under "## Thread", oldest first (Mindcraft item 10, 9 Dec). */
  thread: ThreadEntry[]
  /** Whose move: carbon (his, the default) or silicon (an agent's, once he has written or answered). */
  holder: MissionHolder
  /** He answered it in a talk with this agent (item 12); '' when answered here or not at all. */
  answeredVia: string
  /** Everything under the title. */
  body: string
  markdown: string
  /** Optional local cover preview URL (populated on gallery and paginated DONE requests). */
  picturePreviewUrl?: string | null
  /** Resolved completion date/time and provenance on paginated DONE requests. */
  doneAt?: DoneAt | null
  doneSource?: DoneAtSource | null
}

const num = (value: string | undefined): number | null => {
  const n = Number.parseFloat(value || '')
  return Number.isFinite(n) ? n : null
}

/** The header: `key: value` lines up to the first blank line. */
function readHeader(lines: string[]): { head: Record<string, string>; end: number } {
  const head: Record<string, string> = {}
  let end = 0
  for (; end < lines.length; end += 1) {
    const line = lines[end]
    if (!line.trim()) break
    const colon = line.indexOf(':')
    if (colon < 0 || line.startsWith('#')) break
    head[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim()
  }
  return { head, end }
}

export function parseCarbonMission(file: string, text: string): CarbonMission {
  const markdown = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const lines = markdown.split('\n')
  const { head, end } = readHeader(lines)
  const titleAt = lines.findIndex((line, index) => index >= end && line.startsWith('# '))
  const title = titleAt >= 0 ? lines[titleAt].slice(2).trim() : file.replace(/\.md$/i, '').replace(/^\d{4}-\d{2}-\d{2}_/, '').replace(/[-_]+/g, ' ')
  // The thread is shown on its own (and his words there do not change the body's fingerprint).
  const body = withoutThread(lines.slice(titleAt >= 0 ? titleAt + 1 : end).join('\n')).trim()
  const nums: Record<string, number> = {}
  for (const match of (head.score || '').matchAll(/(ease|impact|urgency)\s*(\d)/g)) nums[match[1]] = Number(match[2])
  const complete = 'ease' in nums && 'impact' in nums && 'urgency' in nums
  const state = (['open', 'parked', 'answered'].includes(head.state) ? head.state : 'open') as CarbonState
  const asked = /^\d{4}-\d{2}-\d{2}/.test(head.asked || '') ? head.asked.slice(0, 10) : (/^(\d{4}-\d{2}-\d{2})/.exec(file)?.[1] || '')
  return {
    file,
    title,
    state,
    kind: head.kind === 'task' ? 'task' : 'question',
    asked,
    by: head.by || '',
    ease: nums.ease ?? null,
    impact: nums.impact ?? null,
    urgency: nums.urgency ?? null,
    priority: complete ? Math.round((nums.ease * nums.impact * nums.urgency / 125) * 100) / 100 : null,
    minutes: num(head.minutes),
    blocks: head.blocks || '',
    recommend: head.recommend || '',
    predict: head.predict || '',
    answered: head.answered || '',
    answer: head.answer || '',
    took: num(head.took),
    hit: head.hit || '',
    now: /^[123]$/.test((head.now || '').trim()) ? Number(head.now.trim()) : null,
    group: (['only-you', 'taste', 'call'].includes((head.group || '').trim()) ? (head.group || '').trim() : '') as CarbonGroup,
    ...unclearOf(head.unclear, body),
    backOn: state === 'parked' ? backOn(body) : '',
    thread: parseThread(markdown) as ThreadEntry[],
    holder: holderOf(markdown, 'carbon') as MissionHolder,
    answeredVia: head['answered-via'] || '',
    body,
    markdown,
  }
}

/** "It comes back on Fri 27 Nov." in a parked mission's "## Parked" section (or anywhere in it): "Fri 27 Nov". */
export function backOn(body: string): string {
  // The "## Parked" section says it; elsewhere "comes back" may be about something else ("the key comes back").
  const section = /^##\s+Parked\s*\n([\s\S]*?)(?=^##?\s|(?![\s\S]))/im.exec(body)?.[1]
  const match = /comes back(?: on)?\s+([^\n]+?)\.(?:\s|$)/i.exec(section ?? body)
  if (!match) return ''
  const said = match[1].trim()
  // "if the village returns to the Zen Workshop, or on Fri 27 Nov": the date is what can be shown.
  const date = /\b((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*\s+\d{1,2}\s+\w{3,9}|\d{4}-\d{2}-\d{2})\b/.exec(said)
  return (date ? date[1] : said).slice(0, 60)
}

/** Now: the open ones Anorak marked 1 to 3, in his order (at most three); the rest are Later. */
export function nowMissions<T extends Pick<CarbonMission, 'state' | 'now'>>(list: T[]): T[] {
  return list.filter(m => m.state === 'open' && m.now !== null).sort((a, b) => (a.now ?? 9) - (b.now ?? 9)).slice(0, 3)
}

/** A short, stable fingerprint of a mission's body (FNV-1a), to tell whether the asker has changed it. */
export function bodyHash(body: string): string {
  let hash = 2166136261
  const text = body.replace(/\r\n?/g, '\n').trim()
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

function unclearOf(value: string | undefined, body: string): { unclear: CarbonMission['unclear']; sinking: boolean } {
  const match = /^(\d{4}-\d{2}-\d{2})\s+([0-9a-f]{8})$/.exec((value || '').trim())
  if (!match) return { unclear: null, sinking: false }
  return { unclear: { date: match[1], hash: match[2] }, sinking: match[2] === bodyHash(body) }
}

/** "Not enough to decide": noted in the header with the body's fingerprint; the mission sinks until the body changes. */
export function markUnclear(text: string, date: string): string {
  const markdown = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const lines = markdown.split('\n')
  const { end } = readHeader(lines)
  const { body } = parseCarbonMission('x.md', markdown)
  const header = lines.slice(0, end).filter(line => line.slice(0, line.indexOf(':')).trim().toLowerCase() !== 'unclear')
  header.push(`unclear: ${date} ${bodyHash(body)}`)
  return [...header, ...lines.slice(end)].join('\n')
}

/**
 * Who to talk to about a mission: the agent named in `by` if it is in the village, else Anorak (a mission asked
 * by Anorak or one of his helpers goes to him). Names match whole, any case; "Hacker (via Anorak)" finds Hacker.
 */
export function askingAgent<T extends { id: string; name: string }>(by: string, agents: T[]): T | null {
  const wanted = by.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim()
  const byName = (name: string) => agents.find(agent => (agent.name || '').toLowerCase() === name)
  const anorak = byName('anorakdev') || agents.find(agent => /^anorak/i.test(agent.name || '')) || null
  if (!wanted || /anorak|helper|subagent/.test(wanted)) return anorak
  const exact = byName(wanted)
  if (exact) return exact
  const first = wanted.split(/[,;+&]| and /)[0].trim()
  return byName(first) || agents.find(agent => first.length > 1 && (agent.name || '').toLowerCase().startsWith(first)) || anorak
}

export type BodyPart = { kind: 'text'; text: string } | { kind: 'command'; text: string }

/** A mission's body with its commands taken out, to stand in a box with a copy button: fenced blocks, and lines that are only `code`. */
export function splitCommands(body: string): BodyPart[] {
  const parts: BodyPart[] = []
  let text: string[] = []
  const flush = () => {
    if (text.join('\n').trim()) parts.push({ kind: 'text', text: text.join('\n') })
    text = []
  }
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const fence = /^\s*(```|~~~)/.exec(line)
    if (fence) {
      const code: string[] = []
      let j = i + 1
      while (j < lines.length && !lines[j].trim().startsWith(fence[1])) code.push(lines[j++])
      flush()
      if (code.join('').trim()) parts.push({ kind: 'command', text: code.join('\n').replace(/\s+$/, '') })
      i = j
      continue
    }
    const only = /^\s*(?:[-*]\s+|\d+\.\s+)?`([^`]+)`\s*$/.exec(line)
    if (only) {
      flush()
      parts.push({ kind: 'command', text: only[1] })
      continue
    }
    text.push(line)
  }
  flush()
  return parts
}

/** The message the asking agent gets when he presses "not enough to decide". */
export function formatUnclearNote(m: Pick<CarbonMission, 'file' | 'title'>): string {
  return [
    `[Mindcraft · Carbon] The owner could not decide "${m.title}" (questions/${m.file}) from the file.`,
    'Add what is missing to the file itself (the context, the command to run, the text to approve, what a yes and a no lead to), not in your thread. Until the file changes, the mission sits at the bottom of his list.',
  ].join('\n')
}

/**
 * His words, given while something the card embeds did not load (Anorak, 28 Nov: the MP3 question's listening page
 * failed and his answer was taken as given). The question stays open: his words are written under the body as a
 * note, with what failed, and the asker is told to make the attachment load. Header untouched.
 */
export function noteAttachmentFailed(text: string, words: string, failed: string[], date: string): string {
  const markdown = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\s+$/, '')
  return [markdown, '', `## His words while the card could not show ${failed.join(', ')} (${date})`, words.trim(), ''].join('\n')
}

export function formatAttachmentFailedNote(m: Pick<CarbonMission, 'file' | 'title'>, words: string, failed: string[]): string {
  return [
    `[Mindcraft · Carbon] The owner opened "${m.title}" (questions/${m.file}), but his card could not load: ${failed.join(', ')}.`,
    `What he said there (not counted as his answer; the question stays open): ${words.trim()}`,
    'Make the attachment load in the card (a file in docs/media, embedded as ../media/<name>), or send it to him another way; then he can decide.',
  ].join('\n')
}

export function isCarbonFile(name: string): boolean {
  return /\.md$/i.test(name) && name.toLowerCase() !== 'readme.md' && !name.startsWith('.') && !name.startsWith('_')
}

export type CarbonSort = 'priority' | 'oldest' | 'newest' | 'urgency' | 'impact' | 'ease'

/** Open first, then parked, then answered; within each, by `sort` (priority by default), ties by date then name. */
export function sortCarbon<T extends Pick<CarbonMission, 'file' | 'state' | 'asked' | 'priority' | 'urgency' | 'impact' | 'ease'> & { markdown?: string }>(list: T[], sort: CarbonSort = 'priority'): T[] {
  const stateOrder: Record<CarbonState, number> = { open: 0, parked: 1, answered: 2 }
  // An open mission he couldn't decide sinks below the other open ones until its body changes.
  const rank = (m: T) => stateOrder[m.state] + ((m as { sinking?: boolean }).sinking && m.state === 'open' ? 0.5 : 0)
  const key = (m: T): number => {
    if (sort === 'priority') return -(m.priority ?? -1)
    if (sort === 'urgency') return -(m.urgency ?? 0)
    if (sort === 'impact') return -(m.impact ?? 0)
    if (sort === 'ease') return -(m.ease ?? 0)
    return 0
  }
  const byDate = sort === 'oldest' || sort === 'newest'
  // Done ones go by when they were done, the rest by when they were asked; each worked out once.
  const dates = new Map(byDate ? list.map(m => [m, m.state === 'answered' ? doneKey(missionDoneAt(m.markdown || '')) || m.asked : m.asked] as const) : [])
  return [...list].sort((a, b) => {
    const s = rank(a) - rank(b)
    if (s) return s
    if (sort === 'oldest' || sort === 'newest') {
      const [x, y] = [dates.get(a) || '', dates.get(b) || '']
      const d = x < y ? -1 : x > y ? 1 : 0
      if (d) return sort === 'oldest' ? d : -d
    } else {
      const k = key(a) - key(b)
      if (k) return k
    }
    return (a.asked < b.asked ? -1 : a.asked > b.asked ? 1 : 0) || (a.file < b.file ? -1 : 1)
  })
}

export interface CarbonAnswer {
  /** His words. */
  answer: string
  /** `answered`, or `parked` (he said "later"). */
  state: 'answered' | 'parked'
  /** Minutes the mission was open in front of him. */
  took: number | null
  /** The day, `2026-11-20`. */
  date: string
  /** The time of day, `13:06`: kept as `done-at` for an answered one. */
  time?: string
}

/**
 * Write an answer into the header: state, answered (or parked), answer, took. Header lines it doesn't
 * set stay as they are, in their place; the body is not touched.
 */
export function answerCarbonMission(text: string, input: CarbonAnswer): string {
  const markdown = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n')
  const lines = markdown.split('\n')
  const { end } = readHeader(lines)
  const header = lines.slice(0, end)
  const rest = lines.slice(end)
  const set = (key: string, value: string) => {
    const at = header.findIndex(line => line.slice(0, line.indexOf(':')).trim().toLowerCase() === key)
    const line = `${key}: ${value.replace(/\s*\n\s*/g, ' ').trim()}`
    if (at < 0) header.push(line)
    else header[at] = line
  }
  set('state', input.state)
  // An earlier Done without a decision (mission-completion.ts) must not keep the missions that need this one waiting.
  const undecided = header.findIndex(line => line.slice(0, line.indexOf(':')).trim().toLowerCase() === 'done-outcome')
  if (undecided >= 0) header.splice(undecided, 1)
  if (input.state === 'answered') set('answered', input.date)
  else set('parked', input.date)
  if (input.state === 'answered' && input.time) set('done-at', `${input.date} ${input.time}`)
  // No time known: an earlier answer's stamp must not stand for this one (Merge Goat).
  else { const old = header.findIndex(line => line.slice(0, line.indexOf(':')).trim().toLowerCase() === 'done-at'); if (old >= 0) header.splice(old, 1) }
  // A long answer, or one with line breaks (a pasted terminal), keeps the header valid: its first line goes in
  // `answer:`, the whole of it under "## His answer" at the end of the body (replacing an earlier one).
  const full = input.answer.replace(/\r\n?/g, '\n').replace(/\s+$/, '')
  const long = full.includes('\n') || full.length > ANSWER_LINE_MAX
  set('answer', long ? shortAnswer(full) : full)
  if (input.took !== null && Number.isFinite(input.took)) set('took', String(Math.max(0, Math.round(input.took))))
  let body = rest.length && rest[0].trim() ? ['', ...rest] : rest
  const at = body.findIndex(line => /^##\s+His answer\s*$/i.test(line))
  if (at >= 0) {
    let next = body.findIndex((line, i) => i > at && /^##?\s/.test(line))
    if (next < 0) next = body.length
    body = [...body.slice(0, at), ...body.slice(next)]
    while (body.length && !body[body.length - 1].trim()) body.pop()
  }
  if (long) body = [...body, ...(body.length && body[body.length - 1].trim() ? [''] : []), '## His answer', '', full, '']
  return [...header, ...body].join('\n')
}

/** Urgency, impact and ease are whole numbers 1..5; the owner may change them in the expanded mission (7 Dec). */
export interface CarbonScoreEdit { ease?: number; impact?: number; urgency?: number }

/**
 * Rewrite the header's `score:` line with changed ease / impact / urgency (1..5), keeping the unchanged ones and the
 * line's `ease N · impact N · urgency N` shape. Everything else, body included, stays as it is. Null when the file has
 * no full score to change or an edit is not a whole 1..5.
 */
export function setCarbonScore(text: string, edit: CarbonScoreEdit): string | null {
  const valid = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5
  for (const value of [edit.ease, edit.impact, edit.urgency]) if (value !== undefined && !valid(value)) return null
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n')
  const { end } = readHeader(lines)
  const at = lines.slice(0, end).findIndex(line => line.slice(0, line.indexOf(':')).trim().toLowerCase() === 'score')
  if (at < 0) return null
  const nums: Record<string, number> = {}
  for (const match of lines[at].matchAll(/(ease|impact|urgency)\s*(\d)/g)) nums[match[1]] = Number(match[2])
  if (nums.ease === undefined || nums.impact === undefined || nums.urgency === undefined) return null
  const next = { ease: edit.ease ?? nums.ease, impact: edit.impact ?? nums.impact, urgency: edit.urgency ?? nums.urgency }
  lines[at] = `score: ease ${next.ease} · impact ${next.impact} · urgency ${next.urgency}`
  return lines.join('\n')
}

/**
 * The longest answer he can send (the owner, 2026-11-25: his answers are often long voice transcripts; 10,000 refused
 * one). Far above any dictation; it only stops a runaway paste. The box shows the count as he nears it.
 */
export const ANSWER_MAX = 50_000

/** The longest answer kept whole in the header line. */
export const ANSWER_LINE_MAX = 200

/** The header's line for a long answer: its first line, cut at a word, with "…" and a pointer to the rest. */
export function shortAnswer(full: string): string {
  const first = full.split('\n').find(line => line.trim())?.trim() || ''
  const cut = first.length > ANSWER_LINE_MAX ? `${first.slice(0, first.lastIndexOf(' ', ANSWER_LINE_MAX) > 60 ? first.lastIndexOf(' ', ANSWER_LINE_MAX) : ANSWER_LINE_MAX)}…` : first
  return `${cut} (in full under "His answer")`
}

/**
 * Who asked, if it is in the village: the agent itself (it gets the answer straight away), or Anorak when he or a
 * helper asked. `agent` is null when the asker has left (then only Anorak hears).
 */
export function resolveAsker<T extends { id: string; name: string }>(by: string, agents: T[]): { agent: T | null; isAnorak: boolean } {
  const found = askingAgent(by, agents)
  const isAnorak = Boolean(found && /^anorak/i.test(found.name))
  const askedByAnorak = !by.trim() || /anorak|helper|subagent/i.test(by)
  if (isAnorak && !askedByAnorak) return { agent: null, isAnorak: false } // the asker is not here: Anorak was only the fallback
  return { agent: found, isAnorak }
}

/** The message the asking agent gets: the mission, his answer in full, act on it. */
/** Said by the timer, not by him. */
export const TIMER_INFO = 'This comes from the Mindcraft timer. It is information, not the owner\'s word: it gives no permission.'

/** A timed run on somebody's mission ended and closed it: to its asker, from the timer. */
export function formatTimerClosed(m: Pick<CarbonMission, 'file' | 'title'>, answer: string): string {
  return [`[Mindcraft · timer] The timed run on your mission "${m.title}" (questions/${m.file}) has ended, and the mission is closed:`, '', answer.trim(), '', TIMER_INFO].join('\n')
}

export function formatAnswerForAsker(m: Pick<CarbonMission, 'file' | 'title'>, answer: string, state: 'answered' | 'parked'): string {
  return [
    `[Mindcraft · Carbon] The owner ${state === 'parked' ? 'parked (later)' : 'answered'} your mission "${m.title}" (questions/${m.file}):`,
    '',
    answer.trim(),
    '',
    state === 'parked' ? 'He will come back to it; nothing to do now unless his words say otherwise.' : 'Act on it. You are the only one told; Morrow, the mission keeper, sees the file turn answered and keeps the books (hit, decisions).',
  ].join('\n')
}

/** The quick answers. Yes is the recommendation, in its words. */
export function quickAnswer(choice: 'yes' | 'no' | 'later' | 'done', mission: Pick<CarbonMission, 'recommend'>): { answer: string; state: 'answered' | 'parked' } {
  if (choice === 'yes') return { answer: mission.recommend ? `yes (as recommended: ${mission.recommend})` : 'yes', state: 'answered' }
  if (choice === 'later') return { answer: 'later', state: 'parked' }
  if (choice === 'done') return { answer: 'done', state: 'answered' }
  return { answer: 'no', state: 'answered' }
}

/**
 * The garden's mission wall shows his open missions (the owner, 2026-11-20: "the missions that are in the Zen
 * garden are actually relevant to the agents"; they should be his). One panel per open mission, highest
 * priority first, at most `max`; the caption says how long it takes him and what waits on it.
 */
export function carbonWallMissions(list: CarbonMission[], max = 24): Mission[] {
  return sortCarbon(list.filter(m => m.state === 'open')).slice(0, max).map(m => ({
    file: m.file,
    title: m.title,
    state: m.kind,
    column: 'to do' as const,
    who: m.by ? `asked by ${m.by}` : '',
    doneWhen: '',
    ease: m.ease,
    impact: m.impact,
    urgency: m.urgency,
    priority: m.priority,
    tldr: [m.minutes !== null ? `about ${m.minutes} min of your time` : '', m.blocks ? `waits: ${m.blocks}` : ''].filter(Boolean).join(' · ') || (m.kind === 'task' ? 'a thing to do' : 'a question for you'),
    picture: '',
    pictureUrl: null,
    markdown: m.markdown,
  }))
}

/** The message Anorak gets when the owner answers. */
export function formatAnswerNote(m: Pick<CarbonMission, 'file' | 'title' | 'recommend' | 'predict'>, answer: string, state: 'answered' | 'parked', took: number | null, told?: string): string {
  return [
    `[Mindcraft · Carbon] The owner ${state === 'parked' ? 'parked' : 'answered'} "${m.title}" (questions/${m.file})${took !== null ? ` after ${took} min` : ''}:`,
    '',
    answer.trim(),
    '',
    `Recommendation was: ${m.recommend || '—'}. Your prediction was: ${m.predict || '—'}.`,
    told
      ? `${told} has been told and acts on it. You keep the books: write \`hit\` (yes / partly / no), the decisions and the board.`
      : 'The file has state, answered and answer in its header now. Act on it, write `hit` (yes / partly / no), and update the decisions and the board.',
  ].join('\n')
}
