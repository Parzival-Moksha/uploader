// ░▒▓ VILLAGE SPOKEN — the short version of a reply that the agent's avatar says out loud ▓▒░
// A voiced agent ends each reply with one line `<spoken>…</spoken>` (the engine asks it to: agent.js
// VOICE_NOTE). The thread hides the tag and shows a play button; the avatar speaks the text with an
// ElevenLabs voice (/api/village/speak). Pure, so it can be tested.

import type { AgentLogEntry } from '../../store/slices/agentEngineSlice'
import { isHisMessage, splitVillageTalk, withoutForOwner } from './village-talk'

/** What goes to text-to-speech at most (it costs per character). */
export const SPOKEN_MAX_CHARS = 400

const OPEN = '<spoken>'
const BLOCK = /<spoken>([\s\S]*?)<\/spoken>/gi

export interface SpokenSplit {
  /** The reply without any spoken tag: what the thread shows. */
  text: string
  /** What to say out loud (the last tag's words, cleaned and capped), or null. */
  spoken: string | null
}

/** Words to be heard: no markdown marks, one line, at most `max` characters, cut at a sentence or word end. */
export function cleanSpoken(raw: string, max = SPOKEN_MAX_CHARS): string {
  const text = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_#>|~]/g, '')
    .replace(/<[^>]{0,40}>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  if (sentence >= max * 0.5) return cut.slice(0, sentence + 1)
  const word = cut.lastIndexOf(' ')
  return (word >= max * 0.5 ? cut.slice(0, word) : cut).replace(/[\s,;:]+$/, '')
}

/** Does this text carry a spoken tag at all? (Cheap check before splitting.) */
export function hasSpoken(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.toLowerCase().includes(OPEN)
}

/**
 * Take the spoken tags out of a reply. The last complete tag is what gets said. A tag that never
 * closes (a clipped message) runs to the end of the text.
 */
export function splitSpoken(text: string | null | undefined): SpokenSplit {
  if (typeof text !== 'string' || !text) return { text: text || '', spoken: null }
  // The for-him marker (village-talk.ts) is kept in the text by the engine and never shown.
  text = withoutForOwner(text)
  if (!hasSpoken(text)) return { text, spoken: null }
  let spoken: string | null = null
  let rest = text.replace(BLOCK, (_match, inner: string) => {
    if (inner.trim()) spoken = inner
    return ''
  })
  const open = rest.toLowerCase().lastIndexOf(OPEN)
  if (open !== -1) {
    const tail = rest.slice(open + OPEN.length)
    if (tail.trim()) spoken = tail
    rest = rest.slice(0, open)
  }
  const cleaned = spoken === null ? '' : cleanSpoken(spoken)
  return { text: rest.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trimEnd(), spoken: cleaned || null }
}

/**
 * The text still streaming in: hide a spoken tag as it arrives, including one that has only half
 * arrived ("<spo" at the very end), so the tag never flashes in the thread.
 */
export function hideSpokenLive(text: string | null | undefined): string {
  if (typeof text !== 'string' || !text) return text || ''
  text = withoutForOwner(text)
  let shown = hasSpoken(text) ? splitSpoken(text).text : text
  // A prefix of "<spoken>" at the very end.
  for (let length = Math.min(OPEN.length - 1, shown.length); length > 0; length -= 1) {
    if (shown.slice(-length).toLowerCase() === OPEN.slice(0, length)) {
      shown = shown.slice(0, -length)
      break
    }
  }
  return shown
}

/** Minimal view of a thread entry (AgentLogEntry without importing the store). */
export interface SpokenLogEntry {
  type: string
  text?: string
  parentToolUseId?: string | null
  history?: boolean
}

/**
 * What the agent says out loud for the turn that just ended: the spoken line of its last own text since
 * the owner's last message (subagent text and replayed history never speak). null: nothing to say.
 */
export function spokenForLastTurn(log: readonly SpokenLogEntry[]): string | null {
  let turnSeen = false
  for (let i = log.length - 1; i >= 0; i -= 1) {
    const entry = log[i]
    if (entry.type === 'turn') {
      // The newest turn marker is the one that just ended; an older one closes the search.
      if (turnSeen) return null
      turnSeen = true
      if (entry.history) return null
      continue
    }
    if (entry.type === 'user') return null
    if (entry.type !== 'text' || entry.parentToolUseId || entry.history) continue
    return splitSpoken(entry.text).spoken
  }
  return null
}

/** A thread entry with its time (AgentLogEntry without importing the store). */
export interface SpokenLogEntryAt extends SpokenLogEntry {
  ts: number
}

/**
 * The line that waits to be heard: the spoken line of the agent's latest own reply to him, with that reply's time, as
 * long as the owner has not written to the agent since. null: the latest reply has no line, the owner already
 * answered it, or the thread is replayed history (after an engine restart nothing is pending).
 * A reply to him is what his lane shows (splitVillageTalk): his own turn, also when another agent's message came in
 * between or after (9 Dec: Conrad's answer stayed silent), and a reply marked for him (Citizens, 3 Dec). What stays in
 * the folded lane is neither said nor in the way of his line.
 */
export function pendingSpoken(log: readonly SpokenLogEntryAt[]): { text: string; ts: number } | null {
  let after = log.length
  while (after > 0 && !(log[after - 1].type === 'user' && isHisMessage(log[after - 1] as Parameters<typeof isHisMessage>[0]))) after -= 1
  // Nothing with a line since he last wrote: no need to cut the thread.
  if (!log.slice(after).some(entry => entry.type === 'text' && hasSpoken(entry.text))) return null
  const since = new Set<unknown>(log.slice(after))
  const lane = splitVillageTalk(log as unknown as readonly AgentLogEntry[], 'folded')
  for (let i = lane.length - 1; i >= 0; i -= 1) {
    const piece = lane[i]
    // A line lifted out of a folded exchange is a copy, not a reply of its own: not in `since`.
    if (piece.kind !== 'shown' || piece.entry.type !== 'text' || piece.entry.parentToolUseId || !since.has(piece.entry)) continue
    const entry = piece.entry as SpokenLogEntryAt
    if (entry.history) return null
    const spoken = splitSpoken(entry.text).spoken
    return spoken ? { text: spoken, ts: entry.ts } : null
  }
  return null
}

/**
 * The spoken line as soon as it is complete in the text still streaming in (its closing tag has arrived):
 * the clip can be made while the turn winds down. null until then.
 */
export function spokenInStream(liveText: string | null | undefined): string | null {
  if (typeof liveText !== 'string' || !/<\/spoken>/i.test(liveText)) return null
  return splitSpoken(liveText).spoken
}
