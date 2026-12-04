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
const OWNER_WORDS = new Set(['the owner, in the oasis', 'the owner, by voice', 'the owner, on telegram'])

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

/** The marker an agent puts in a reply to another agent that the owner must read (Citizens: kept in the text). */
export const FOR_OWNER = /<for-owner\s*\/?>(?:\s*<\/for-owner>)?/gi

export function hasForOwner(text: string | null | undefined): boolean {
  FOR_OWNER.lastIndex = 0
  return Boolean(text) && FOR_OWNER.test(text as string)
}

/** The text as shown: without the marker. */
export function withoutForOwner(text: string): string {
  return text.replace(FOR_OWNER, '').replace(/\n{3,}/g, '\n\n')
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
  /** The message and everything the agent did and said in reply, until the next message. */
  entries: AgentLogEntry[]
}

/**
 * A thread cut into what he sees: `shown` (his own turns, entries before any message, and a village reply marked
 * for him) and `talk` groups (consecutive village turns), in order. mode 'open': nothing folds (as before); 'hidden':
 * the talk is left out, its marked replies stay.
 */
export type TalkPiece = { kind: 'shown'; entry: AgentLogEntry } | { kind: 'talk'; key: string; turns: TalkTurn[] }

export function splitVillageTalk(entries: readonly AgentLogEntry[], mode: TalkMode = 'folded'): TalkPiece[] {
  if (mode === 'open') return entries.map(entry => ({ kind: 'shown' as const, entry }))
  const pieces: TalkPiece[] = []
  let group: TalkTurn[] | null = null
  let turn: TalkTurn | null = null
  const closeGroup = () => {
    if (group && group.length && mode === 'folded') pieces.push({ kind: 'talk', key: `talk:${group[0].key}`, turns: group })
    group = null
  }
  for (const entry of entries) {
    if (entry.type === 'user') {
      const from = turnFrom(entry)
      if (from.kind === 'owner') {
        closeGroup()
        turn = null
        pieces.push({ kind: 'shown', entry })
        continue
      }
      turn = { key: entry.key, from, firstLine: talkBody(entry.text).split('\n')[0].slice(0, 140), entries: [entry] }
      if (!group) group = []
      group.push(turn)
      continue
    }
    if (!turn) { pieces.push({ kind: 'shown', entry }); continue }
    // A reply in a village turn that the agent marked for him: a full bubble, out of the fold.
    if (entry.type === 'text' && !entry.parentToolUseId && hasForOwner(entry.text)) {
      closeGroup()
      pieces.push({ kind: 'shown', entry })
      continue
    }
    turn.entries.push(entry)
  }
  closeGroup()
  return pieces
}

/** The folded row's words: one turn 'Citizens · <first line>', several 'N from the village'. */
export function talkRowLabel(turns: readonly TalkTurn[]): string {
  if (turns.length === 1) return `${fromLabel(turns[0].from)} · ${turns[0].firstLine || '(no words)'}`
  return `${turns.length} from the village`
}
