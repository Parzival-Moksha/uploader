// ░▒▓ MESSAGE READ — has the agent read what he sent, and when will it? ▓▒░
// The owner, 24 Dec: "there was five queued, and I was wondering if you were getting my message". The number counted
// everything that waited for the agent, mostly mail from other agents, and he interrupted it for nothing. Now only his
// own messages speak: sent, when it reads them, and that it has. What others sent stands small beside it.
// When: Claude takes a message in between two steps of its work; the other apps only when the turn is over.
// Pure, so it can be tested.

import type { AgentLogEntry } from '../../store/slices/agentEngineSlice'
import { isAcpRuntime, type EngineRuntime } from '../agent-engine-types'
import { waitsLabel } from './message-waits'
import { isHisMessage, takenAfter, turnFrom } from './village-talk'

type UserEntry = Extract<AgentLogEntry, { type: 'user' }>

/** `atTurnEnd`: an app that takes nothing in while it works (isAcpRuntime). */
function whenRead(urgent: boolean, atTurnEnd: boolean): string {
  if (urgent) return 'it stops and reads this now'
  return atTurnEnd ? 'read when it finishes this turn' : 'read at its next step'
}

const unread = (entry: UserEntry) => (entry.state === 'queued' || entry.state === 'sent') && !entry.dropped
const readInTurn = (entry: UserEntry) => !entry.dropped && (entry.state === 'folded' || (entry.state === 'taken' && entry.midTurn === true))

/** The word on a message's own bubble; '' when there is nothing to say. */
export function messageStateLabel(entry: UserEntry, atTurnEnd: boolean): string {
  if (entry.state === 'waiting') return waitsLabel(entry.waits)
  if (entry.dropped) return 'stopped before it was read'
  if (entry.state === 'queued') return `sent, ${whenRead(entry.priority === 'now', atTurnEnd)}`
  return readInTurn(entry) ? 'read' : ''
}

export interface InboxNote {
  /** About his own messages; '' when none waits and none was just read. */
  his: string
  /** About everyone else's; '' when none waits. */
  others: string
  /** The longer word about `others`, for the hover. */
  hint: string
}

/** This far back is enough: a message that waits stands near the end. */
const LOOK_BACK = 600

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)

interface Waiting {
  his: number
  urgent: boolean
  agents: number
  others: number
  /** The engine holds them, the page's piece of the thread no longer shows them: they may be his. */
  unnamed: number
  /** His newest message was taken in and the agent has written nothing since. */
  justRead: boolean
}

/** Whose messages wait. `waiting`: how many the engine still holds for the agent (pendingUser); the log says whose they
 * are. A row the engine no longer holds (its process went away) does not count. */
function whoWaits(log: readonly AgentLogEntry[], waiting: number): Waiting {
  const found: Waiting = { his: 0, urgent: false, agents: 0, others: 0, unnamed: 0, justRead: false }
  let named = 0
  /** The agent's newest word, or its newest finished turn. */
  let lastWord: AgentLogEntry | null = null
  let newestSeen = false
  const oldest = Math.max(0, log.length - LOOK_BACK)
  for (let i = log.length - 1; i >= oldest && (named < waiting || !newestSeen); i--) {
    const entry = log[i]
    if (!lastWord && (entry.type === 'turn' || (entry.type === 'text' && !entry.parentToolUseId))) lastWord = entry
    if (entry.type !== 'user') continue
    if (unread(entry)) {
      if (named >= waiting) continue
      named++
      if (isHisMessage(entry)) {
        found.his++
        if (entry.priority === 'now') found.urgent = true
      } else if (turnFrom(entry).kind === 'agent') found.agents++
      else found.others++
    } else if (!newestSeen && isHisMessage(entry)) {
      newestSeen = true
      // One that waited for the turn to end stands before that turn's end, and was taken after it.
      found.justRead = readInTurn(entry) && (!lastWord || takenAfter(entry, lastWord))
    }
  }
  found.unnamed = Math.max(0, waiting - named)
  return found
}

function othersWords({ his, agents, others, unnamed }: Waiting): string {
  const all = agents + others + unnamed
  if (unnamed) return `${all} ${his ? 'more' : all === 1 ? 'message' : 'messages'} ${all === 1 ? 'waits' : 'wait'}`
  if (agents) return others ? `${all} from agents and others` : `${agents} from agents`
  return others ? `${others} other ${others === 1 ? 'message' : 'messages'}` : ''
}

/** The words beside Send. */
export function inboxNote(log: readonly AgentLogEntry[], waiting: number, atTurnEnd: boolean): InboxNote {
  const w = whoWaits(log, waiting)
  const others = othersWords(w)
  return {
    his: w.his ? `${count(w.his, 'your message is', 'messages of yours are')} sent, ${whenRead(w.urgent, atTurnEnd)}` : w.justRead ? 'your message is read' : '',
    others,
    hint: !others ? '' : w.unnamed
      ? 'Messages that still wait for it. Some were sent too long ago for this page to say who wrote them. It reads them all.'
      : 'Messages from other agents and scripts. It reads them along with its work: nothing for you to do.',
  }
}

/** The engine's words for "messages wait", with no turn running, and while one runs. */
const WAITS_FOR_TURN = /^\d+ queued message/
const SENT_IN_TURN = new Set(['message queued mid-turn', 'message queued for the next turn'])

/**
 * What a working agent is on, where one line has to do (Mindcraft's working list, the agents page in VR): the engine's
 * own words, but never "2 queued message(s)", which says nothing about whose they are or whether they get read. Forty
 * characters at most: Mindcraft shows no more, and "your message is sent, read when it finis…" lost the point.
 */
export function workingWords(agent: { statusReason?: string | null; log?: readonly AgentLogEntry[]; pendingUser?: number; runtime?: EngineRuntime | null }): string {
  const reason = agent.statusReason || ''
  const idle = WAITS_FOR_TURN.test(reason)
  if (!idle && !SENT_IN_TURN.has(reason)) return reason
  const w = whoWaits(agent.log || [], agent.pendingUser ?? 0)
  if (w.his) {
    if (idle) return 'reads you next'
    if (w.urgent) return 'stops and reads you now'
    return isAcpRuntime(agent.runtime) ? 'reads you when this turn ends' : 'reads you at its next step'
  }
  if (!idle) return 'turn running'
  const others = othersWords(w)
  return w.unnamed || !others ? 'about to read its messages' : `${others}, read next`
}
