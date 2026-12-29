// ░▒▓ VILLAGE TALK — what agents say to each other folds in a thread; his own conversation stays (Anorak, 3 Dec 11:28;
// the owner: "the spam of what you guys are talking about that I don't necessarily need to see... the messages
// between agents look like they come from me... could it look like a tool call?") ▓▒░
// A thread shows HIS conversation with that agent. A turn that came from another agent, a script, a schedule or the
// engine's carry-on is village talk: one folded grey row, in the tool-run style ('Citizens · READY fb263719'),
// several in a row one group ('7 from the village'), a click unfolds each message with the agent's reply. A reply the
// agent marked <for-owner/> stays a full bubble. Settings > Agents: Folded (default), Open, Hidden.
// Who a turn is from: the engine's `from` (Citizens, 3 Dec: owner | agent | sender | schedule | resume | unverified),
// else what older engines gave (the origin words, the scheduled and engine-note flags, the '[Oasis from: …]' stamp).
// Pure: tested.

import type { AgentLogEntry } from '../../store/slices/agentEngineSlice'

export type TalkMode = 'folded' | 'open' | 'hidden'
export type FromKind = 'owner' | 'agent' | 'sender' | 'schedule' | 'resume' | 'unverified'
export interface TurnFrom { kind: FromKind; name: string | null }

type UserEntry = Extract<AgentLogEntry, { type: 'user' }>

const STAMP = /^\s*\[Oasis from: ([^\]\n]+)\]/i

/**
 * The engine's own phrases, exactly (engine origin.js originWords; Merge Goat on 7e78bf4e: one rule in both places).
 * Anything else that merely starts with "the owner" is nobody's word for him: unverified.
 */
const OWNER_WORDS = new Set(['the owner, in the oasis', 'the owner, by voice', 'the owner, on telegram', 'the owner, in mindcraft'])

/** The kind and name in the engine's words ('Hustler (an agent of this village)', 'the owner, by voice', 'your schedule'). */
function fromWords(words: string): TurnFrom {
  const w = words.trim()
  if (OWNER_WORDS.has(w.toLowerCase())) return { kind: 'owner', name: null }
  if (/^the owner\b/i.test(w)) return { kind: 'unverified', name: null }
  if (w.toLowerCase() === 'your schedule') return { kind: 'schedule', name: null }
  if (/^an unverified sender\b/i.test(w)) return { kind: 'unverified', name: null }
  const agent = /^(.+?) \(an agent of this village\)$/i.exec(w)
  if (agent) return { kind: 'agent', name: agent[1] }
  return { kind: 'sender', name: w || null }
}

/** Who a user turn is from. A turn with nothing to say otherwise is his. */
export function turnFrom(entry: Pick<UserEntry, 'text'> & { from?: { kind?: string; name?: string | null } | null; origin?: string; scheduled?: string; engineNote?: boolean }): TurnFrom {
  const f = entry.from
  if (f && typeof f.kind === 'string') {
    const kind = (['owner', 'agent', 'sender', 'schedule', 'resume', 'unverified'] as const).find(k => k === f.kind) || 'unverified'
    return { kind, name: typeof f.name === 'string' && f.name ? f.name : null }
  }
  if (entry.engineNote) return { kind: 'resume', name: null }
  if (entry.scheduled) return { kind: 'schedule', name: entry.scheduled }
  if (typeof entry.origin === 'string' && entry.origin) return fromWords(entry.origin)
  const stamp = STAMP.exec(entry.text || '')
  if (stamp) return fromWords(stamp[1])
  return { kind: 'owner', name: null }
}

export function isOwnerTurn(entry: Parameters<typeof turnFrom>[0]): boolean {
  return turnFrom(entry).kind === 'owner'
}

/**
 * The CLI's own word that something the agent had running finished ('<task-notification>…'), as a user row of its own with
 * no sender. It starts a turn that is shown to him, but it is no message of his.
 */
const isJobNotice = (entry: UserEntry) => !entry.from && /^\s*<task-notification>/.test(entry.text || '')

/** A row he wrote himself. */
export const isHisMessage = (entry: UserEntry) => isOwnerTurn(entry) && !isJobNotice(entry)

/** The marker an agent puts in a reply to another agent that the owner must read (Citizens: kept in the text). */
export const FOR_OWNER = /<for-owner\s*\/>/gi
/**
 * What an agent wrote for him inside a reply: every '<for-owner>…</for-owner>' block, whole (the owner, 5 Dec 22:24: a
 * line for him sat folded inside 'Tyler asked · Anorakdev answered'; read from the text itself, so it works on any
 * engine). The note's own example ('one short line') is none.
 */
export function forOwnerBlocks(text: string | null | undefined): string[] {
  const out: string[] = []
  for (const m of String(text || '').slice(0, 20000).matchAll(/<for-owner>([\s\S]+?)<\/for-owner>/gi)) {
    const block = m[1].trim()
    if (block && !/^one short line\.?$/i.test(block)) out.push(block)
  }
  return out
}

/** The tags of a line for him (Citizens' 350cb8bc: '<for-owner>…</for-owner>', lifted from turn.end.forOwnerLine). */
const FOR_OWNER_TAGS = /<\/?for-owner>/gi

/** The bare marker: the whole reply is for him. */
export function hasForOwner(text: string | null | undefined): boolean {
  FOR_OWNER.lastIndex = 0
  return Boolean(text) && FOR_OWNER.test(text as string)
}

/** The text as shown: without the marker or a line's tags (its words stay where they were). */
export function withoutForOwner(text: string): string {
  return text.replace(FOR_OWNER, '').replace(FOR_OWNER_TAGS, '').replace(/\n{3,}/g, '\n\n')
}

/** A village message's own words: without the engine's '[Oasis …]' lines. */
export function talkBody(text: string): string {
  return (text || '').replace(/\[Oasis [^\]]*\]/g, '').replace(/^\s+/, '').trim()
}

/** Who, in a word or two, for its row. */
export function fromLabel(from: TurnFrom): string {
  if (from.name) return from.name
  return from.kind === 'schedule' ? 'Its schedule' : from.kind === 'resume' ? 'The engine' : from.kind === 'unverified' ? 'Someone' : 'A script'
}

export interface TalkTurn {
  key: string
  from: TurnFrom
  /** The message's first line, without the engine's lines. */
  firstLine: string
  /** The message and everything the turn it started did and said (its end included).  */
  entries: AgentLogEntry[]
}

/**
 * A thread cut into what he sees (Anorak, 5 Dec 18:28; the owner: "the agent's reply to that agent lands in my thread as
 * if spoken to me"): `shown` (his lane: his words, the agent's words to him, the tool calls between, and a line an agent
 * marked for him) and `talk` groups (the 'between agents' lane: one exchange per turn another agent, a script or a
 * schedule started: its message and the replies). The tool calls and permission cards of such a turn are not inside it
 * (the owner, 10 Dec): they follow it as `work`, which the thread bundles into a pill of its own. By TURN, not by message: a message arrives in the log
 * when it is sent, often in the middle of a turn he started; it starts its own turn later (state 'taken', sent while a
 * turn ran) and moves to that turn, or the running turn took it in (state 'folded') and it stays a one-line exchange
 * there. Who started a turn: its end's `from` (Citizens' c9b30e6e), else its first message. mode 'open': nothing folds;
 * 'hidden': the lane is left out, marked lines stay.
 */
export type TalkPiece = { kind: 'shown'; entry: AgentLogEntry; work?: string } | { kind: 'talk'; key: string; turns: TalkTurn[] }

type TurnEntry = Extract<AgentLogEntry, { type: 'turn' }>

/** Has a turn taken this message in? Sent, queued or held back by the engine, the agent has not read it yet. */
const isTaken = (entry: UserEntry) => entry.state !== 'sent' && entry.state !== 'queued' && entry.state !== 'waiting' && !entry.dropped

interface Moment { ts: number; order?: number }

/** Which came first: by time, then by the place in the event stream. null: the same time, and the stream does not say. */
function isLater(a: Moment, b: Moment): boolean | null {
  if (a.ts !== b.ts) return a.ts > b.ts
  return a.order === undefined || b.order === undefined ? null : a.order > b.order
}

/** When a turn took it. A row that does not say (older, replayed): when it was written. */
const takeOf = (entry: UserEntry): Moment => (typeof entry.takenAt === 'number' ? { ts: entry.takenAt, order: entry.takenOrder } : entry)

/**
 * Did the agent write this after it had taken that message? By the moment of the take, not by where the bubble stands: a
 * message can stand in the thread long before the agent reads it (Merge Kid, 9 Dec). A row that does not say: by its place.
 */
function writtenAfterTake(entries: readonly AgentLogEntry[], index: number, message: UserEntry): boolean {
  const later = typeof message.takenAt === 'number' ? isLater(entries[index], takeOf(message)) : null
  return later ?? index > entries.indexOf(message)
}

/** Taken after this turn's end: it stands in the thread where it was written, but a later turn answers it. */
export const takenAfter = (entry: AgentLogEntry, end: Moment) => entry.type === 'user' && isTaken(entry) && typeof entry.takenAt === 'number' && isLater(takeOf(entry), end) === true

/**
 * The log cut at each turn's end; a message taken after that end moves to the turn that took it: sent while the turn ran,
 * or held back by the engine (fuel, the internet, a restart he asked for) and sent later.
 */
function turnSegments(entries: readonly AgentLogEntry[]): Array<{ entries: AgentLogEntry[]; end: TurnEntry | null }> {
  const segments: Array<{ entries: AgentLogEntry[]; end: TurnEntry | null }> = []
  let current: AgentLogEntry[] = []
  let carried: AgentLogEntry[] = []
  for (const entry of entries) {
    if (entry.type === 'turn') {
      segments.push({ entries: current.filter(e => !takenAfter(e, entry)), end: entry })
      current = [...current.filter(e => takenAfter(e, entry)), ...carried]
      carried = []
      continue
    }
    // Sent mid-turn and taken as its own turn later: it belongs at the start of the next turn. Also when the running turn
    // has shown nothing yet but its message (the owner, 9 Dec: he wrote one second before another agent's turn ended).
    if (entry.type === 'user' && entry.midTurn && entry.state === 'taken' && !entry.dropped && current.length > 0) {
      carried.push(entry)
      continue
    }
    current.push(entry)
  }
  segments.push({ entries: [...current, ...carried], end: null })
  return segments.filter(segment => segment.entries.length || segment.end)
}

/**
 * Is he still owed an answer after this segment? Yes from a message of his the agent took (a slash command asks for none)
 * until a turn ends with words of the agent's own, or is stopped; an error answers nothing. The engine keeps the same
 * rule (turn-origin.js) and says it at a turn's end; this is for the turn still running.
 */
function owesHim(segment: { entries: AgentLogEntry[]; end: TurnEntry | null }, before: boolean): boolean {
  const asked = segment.entries.filter((e): e is UserEntry => e.type === 'user' && isHisMessage(e) && isTaken(e) && !/^\s*\/[a-z]/i.test(e.text))
  const owed = before || asked.length > 0
  if (segment.end?.reason === 'interrupted') return false
  if (!segment.end || segment.end.isError) return owed
  return owed && !segment.entries.some((e, i) => e.type === 'text' && !e.parentToolUseId && withoutForOwner(e.text).trim() !== '' && asked.every(message => writtenAfterTake(segment.entries, i, message)))
}

const firstLineOf = (entry: Extract<AgentLogEntry, { type: 'user' }>) => talkBody(entry.text).split('\n')[0].slice(0, 140)

export function splitVillageTalk(entries: readonly AgentLogEntry[], mode: TalkMode = 'folded'): TalkPiece[] {
  // The line where a thread moved runtime stays at the top level, never inside a folded exchange (Anorak, 9 Dec): each
  // side of it is split on its own.
  const isMove = (entry: AgentLogEntry) => entry.type === 'notice' && entry.subtype === 'runtime-move'
  if (entries.some(isMove)) {
    const out: TalkPiece[] = []
    let run: AgentLogEntry[] = []
    for (const entry of entries) {
      if (!isMove(entry)) { run.push(entry); continue }
      out.push(...splitRun(run, mode))
      out.push({ kind: 'shown', entry })
      run = []
    }
    return [...out, ...splitRun(run, mode)]
  }
  return splitRun(entries, mode)
}

function splitRun(entries: readonly AgentLogEntry[], mode: TalkMode): TalkPiece[] {
  if (mode === 'open') return entries.map(entry => ({ kind: 'shown' as const, entry }))
  const pieces: TalkPiece[] = []
  let group: TalkTurn[] | null = null
  const added = new Set<TalkTurn>()
  const addTurn = (turn: TalkTurn) => { if (added.has(turn)) return; added.add(turn); if (!group) group = []; group.push(turn) }
  const closeGroup = () => {
    if (group && group.length && mode === 'folded') pieces.push({ kind: 'talk', key: `talk:${group[0].key}`, turns: group })
    group = null
  }
  const show = (entry: AgentLogEntry) => { closeGroup(); pieces.push({ kind: 'shown', entry }) }
  let owed = false
  for (const segment of turnSegments(entries)) {
    const owedBefore = owed
    owed = owesHim(segment, owed)
    // Who started it: the first message it took. One still on its way in (waiting, queued) started nothing.
    const users = segment.entries.filter((e): e is UserEntry => e.type === 'user')
    const firstUser = users.filter(isTaken).reduce<UserEntry | undefined>((first, e) => (first && !isLater(takeOf(first), takeOf(e)) ? first : e), undefined) || users.find(e => e.state === 'sent') || users[0]
    // A turn keeps the origin it started with (Anorak, 9 Dec): one that started by itself is shown as it would be without
    // the messages that folded in later.
    const ownTurn = segment.end?.startedItself === true || users.some(e => e.intoOwnTurn)
    const started = ownTurn ? { kind: 'owner' as const, name: null } : segment.end?.from ? turnFrom({ text: '', from: segment.end.from }) : firstUser ? turnFrom(firstUser) : { kind: 'owner' as const, name: null }
    if (started.kind === 'owner') {
      // His turn: all his. A message from someone else it took in is a one-line exchange in the lane.
      for (const entry of segment.entries) {
        if (entry.type === 'user' && !isOwnerTurn(entry)) {
          addTurn({ key: entry.key, from: turnFrom(entry), firstLine: firstLineOf(entry), entries: [entry] })
          continue
        }
        show(entry)
      }
      if (segment.end) show(segment.end)
      continue
    }
    // Another agent's turn: one exchange in the lane with everything it did; his own words and a line marked for him
    // are lifted into his lane.
    const starter = firstUser && !isOwnerTurn(firstUser) ? firstUser : null
    const turn: TalkTurn = { key: (starter || segment.entries[0] || segment.end)!.key, from: started, firstLine: starter ? firstLineOf(starter) : '', entries: [] }
    // Once he joins the turn (his message taken in mid-turn), what it writes from then on answers him too: his lane. His
    // message is shown where he wrote it; what the agent wrote before it took it is not for him (Merge Kid, 9 Dec).
    const his = users.filter(e => isHisMessage(e) && isTaken(e))
    const joined = his.length > 0
    let afterStarter = !firstUser
    // What it wrote for him in this turn ('<for-owner>…</for-owner>' in its text): his lane, after the exchange.
    const lifted: AgentLogEntry[] = []
    // A turn whose end says the reply is his (forOwner: marked, or he was owed an answer) is his after its first message,
    // and so is the one still running while he waits. When he joined it, only from there on.
    const wholeIsHis = segment.end ? segment.end.forOwner === true && (!joined || owedBefore) : owedBefore
    // Its tool calls and permission cards, waiting to be put right after the exchange.
    let work: AgentLogEntry[] = []
    const flush = () => {
      if (turn.entries.length) addTurn(turn)
      if (!work.length) return
      closeGroup()
      for (const entry of work) pieces.push({ kind: 'shown', entry, work: turn.key })
      work = []
    }
    for (const [index, entry] of segment.entries.entries()) {
      const toHim = entry.type === 'user' && isHisMessage(entry)
      if (toHim || (wholeIsHis && afterStarter) || his.some(message => writtenAfterTake(segment.entries, index, message))) {
        // Another agent's message taken in on the way is still a one-line exchange in the lane.
        if (entry.type === 'user' && !isOwnerTurn(entry)) addTurn({ key: entry.key, from: turnFrom(entry), firstLine: firstLineOf(entry), entries: [entry] })
        else { flush(); show(entry) }
        continue
      }
      if (entry === starter) afterStarter = true
      if (entry.type === 'tool' || entry.type === 'decision') { work.push(entry); continue }
      if (entry.type === 'text' && !entry.parentToolUseId && hasForOwner(entry.text)) { flush(); show(entry); continue }
      if (entry.type === 'text' && !entry.parentToolUseId) {
        forOwnerBlocks(entry.text).forEach((block, i) => lifted.push({ ...entry, key: `${entry.key}:for-owner:${i}`, text: block } as AgentLogEntry))
      }
      turn.entries.push(entry)
    }
    if (segment.end && !joined && !wholeIsHis) turn.entries.push(segment.end)
    flush()
    if (segment.end && (joined || wholeIsHis)) show(segment.end)
    for (const entry of lifted) show(entry)
    // The engine's line for him (turn.end forOwnerLine), when the text in the log had none: after the exchange.
    const line = segment.end?.forOwnerLine
    if (line && !lifted.length && !joined && !wholeIsHis) show({ type: 'text', key: `${segment.end!.key}:for-owner`, ts: segment.end!.ts, text: line, parentToolUseId: null } as AgentLogEntry)
  }
  closeGroup()
  return pieces
}

/** When an exchange was sent: its message's time (the first entry with one), for the folded row (the owner, 7 Dec 23:1x:
 *  "when each message was sent, already in the folded view"). 0 when nothing in it has a time. */
export function turnSentAt(turn: TalkTurn): number {
  for (const entry of turn.entries) if (Number.isFinite(entry.ts) && entry.ts > 0) return entry.ts
  return 0
}

/** Did the agent answer in this exchange (a text of its own, beyond the message)? */
export function talkAnswered(turn: TalkTurn): boolean {
  return turn.entries.some(entry => entry.type === 'text' && !entry.parentToolUseId)
}

/** One exchange's line: 'Hustler asked · Tyler answered', or 'Hustler wrote' with no answer (yet). */
export function exchangeLabel(turn: TalkTurn, agentName?: string | null): string {
  const who = fromLabel(turn.from)
  return talkAnswered(turn) ? `${who} asked · ${agentName || 'it'} answered` : `${who} wrote`
}

/** The lane's line for a group: one exchange its own line, several 'N between agents'. */
export function talkRowLabel(turns: readonly TalkTurn[], agentName?: string | null): string {
  if (turns.length === 1) return exchangeLabel(turns[0], agentName)
  return `${turns.length} between agents`
}
