// ░▒▓ VILLAGE THREAD — what the thread shows: the text, the work in progress, and finished tool runs folded up ▓▒░
// Like the Claude Code app: while a turn runs, its last calls are the work in progress and show as full cards. Every
// earlier run of tool calls folds into one row that sums it up ("Ran 12 commands, read 8 files, edited 3 files") and
// opens on click. Pure, so it can be tested.

import type { AgentLogEntry } from '../../store/slices/agentEngineSlice'
import { summarizeCalls } from './tool-kinds'
import { splitVillageTalk, type TalkMode, type TalkTurn } from './village-talk'

export type ToolLogEntry = Extract<AgentLogEntry, { type: 'tool' }>

export type ThreadItem =
  | { kind: 'entry'; key: string; entry: AgentLogEntry }
  | { kind: 'tools'; key: string; entries: ToolLogEntry[]; summary: string; failed: number }
  /** Village talk (village-talk.ts): turns from other agents, scripts, a schedule, folded into one row. */
  | { kind: 'talk'; key: string; turns: TalkTurn[]; entries: AgentLogEntry[] }

/** What is for him, not work, never folds away: a picture or file the agent sent, a question it asked. */
const FOR_HIM = new Set(['SendUserFile', 'AskUserQuestion', 'ExitPlanMode'])
const standsAlone = (entry: ToolLogEntry): boolean => FOR_HIM.has(entry.name)

/** The work in progress shows its last calls in full: the one that runs and the two before it. */
const OPEN_CALLS = 3

/**
 * `live`: a turn may still be running at the end of these entries (else the last calls fold like all others).
 * The same for every app (the owner, 24 Dec: Gina's and Codex's calls stood loose for good, they had wrapped only when
 * the agent wrote a text after them, which Claude nearly always does and the others often do not). A call folds
 * - when its turn is over;
 * - when it has finished, and a text, a newer message or OPEN_CALLS newer calls stand after it.
 */
export function groupThread(entries: readonly AgentLogEntry[], talk: TalkMode = 'open', live = true): ThreadItem[] {
  // Village talk first (Anorak, 3 Dec 11:28): his conversation stays, what agents say to each other folds.
  const pieces = splitVillageTalk(entries, talk)
  /** The last piece that ends or starts a turn: nothing before it still runs, whatever its card says. */
  let turnEdge = -1
  /** The last piece that closes a row: a text, a message, a turn's end, talk between agents. */
  let rowEdge = -1
  /** Turns of other agents that are over (their calls stand after the talk piece, as `work`). */
  const overTurns = new Set<string>()
  pieces.forEach((piece, i) => {
    if (piece.kind === 'talk') {
      rowEdge = i
      for (const turn of piece.turns) if (turn.entries.some(entry => entry.type === 'turn')) overTurns.add(turn.key)
      return
    }
    const { entry } = piece
    if (entry.type === 'turn' || (entry.type === 'user' && (entry.state === 'taken' || entry.state === 'sent'))) turnEdge = i
    if (entry.type === 'turn' || entry.type === 'user' || (entry.type === 'text' && !entry.parentToolUseId)) rowEdge = i
  })
  /** From here on, the newest calls stay open. */
  let openFrom = pieces.length
  for (let i = pieces.length - 1, open = 0; i > rowEdge && open < OPEN_CALLS; i--) {
    const piece = pieces[i]
    if (piece.kind === 'shown' && !piece.work && piece.entry.type === 'tool' && !standsAlone(piece.entry)) {
      open++
      openFrom = i
    }
  }
  const folds = (entry: ToolLogEntry, index: number, work: string | undefined): boolean => {
    if (standsAlone(entry)) return false
    if (!live || index < turnEdge || (work !== undefined && overTurns.has(work))) return true
    if (entry.status === 'running') return false
    // The calls of another agent's turn are one row as they finish.
    return work !== undefined || index < openFrom
  }
  const items: ThreadItem[] = []
  let run: ToolLogEntry[] = []
  const flush = () => {
    if (!run.length) return
    const { summary, failed } = summarizeToolRun(run)
    items.push({ kind: 'tools', key: `run:${run[0].key}`, entries: run, summary, failed })
    run = []
  }
  // Whose calls the run holds: another agent's turn (its key), else his lane. A pill never spans two.
  let owner: string | undefined
  pieces.forEach((piece, index) => {
    if (piece.kind === 'talk') {
      flush()
      items.push({ kind: 'talk', key: piece.key, turns: piece.turns, entries: piece.turns.flatMap(turn => turn.entries) })
      return
    }
    const entry = piece.entry
    if (piece.work !== owner) flush()
    owner = piece.work
    if (entry.type === 'tool' && folds(entry, index, piece.work)) {
      run.push(entry)
      return
    }
    flush()
    items.push({ kind: 'entry', key: entry.key, entry })
  })
  flush()
  return items
}

/** The row's words (tool-kinds.ts), and how many of its calls failed. */
export function summarizeToolRun(entries: readonly ToolLogEntry[]): { summary: string; failed: number } {
  return { summary: summarizeCalls(entries), failed: entries.filter(entry => entry.status === 'error').length }
}

// ─── how tall a folded run is: a little taller with more calls, never 50x ────

export const TOOL_RUN_BASE_PX = 30
export const TOOL_RUN_LINE_PX = 15
export const TOOL_RUN_LAYER_PX = 5

export interface ToolRunShape {
  /** Lines under the summary with the run's last few calls. */
  previewLines: number
  /** Cards stacked behind the row. */
  stackLayers: number
}

export function toolRunShape(calls: number): ToolRunShape {
  const log = Math.log2(Math.max(1, calls))
  return {
    previewLines: Math.max(0, Math.min(4, Math.floor(log) - 1)),
    stackLayers: Math.max(0, Math.min(3, Math.floor(log / 2))),
  }
}

/** Nominal height of a folded run: 1 call is the base; about 50 calls is 3–4x; it stops growing there. */
export function toolRunHeight(calls: number): number {
  const shape = toolRunShape(calls)
  return TOOL_RUN_BASE_PX + shape.previewLines * TOOL_RUN_LINE_PX + shape.stackLayers * TOOL_RUN_LAYER_PX
}

// ─── the thread's pictures (the viewer steps through all of them) ────────────

export interface ThreadImage {
  id: string
  name: string
}

/** Pasted, sent and opened attachments, oldest first, each file once. */
export function threadImages(entries: readonly AgentLogEntry[]): ThreadImage[] {
  const seen = new Set<string>()
  const out: ThreadImage[] = []
  const add = (id: string, name?: string) => {
    if (seen.has(id)) return
    seen.add(id)
    out.push({ id, name: name || 'picture' })
  }
  for (const entry of entries) {
    if (entry.type === 'user' && entry.images) {
      for (const file of entry.images) add(file.fileId, file.name)
    } else if (entry.type === 'tool' && entry.attachments) {
      for (const file of entry.attachments) if (file.isImage) add(file.id, file.name)
    }
  }
  return out
}
