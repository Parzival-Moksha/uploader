import { answerLine, appendThread, removeHeader, setHeader } from '../../../packages/oasis-agent-engine/src/mission-thread.js'
import { commandForms } from '../../../packages/oasis-agent-engine/src/shell-arg.js'
import { headOf, missionStatus } from './mission-status'
import type { MissionLane } from './mission-list'
import type { EngineAgent } from './carbon-server'
import { appendMissionLog } from './village-mission-edit'
import { addOwnNote, appendRunLine, finishOwnMissionText, formatRunNote, ownNotes, type RunNotes, type RunResult } from './own-mission'

/** These are also line breaks to the Python board. Keep the whole draft in one thread entry. */
export function missionWords(text: string): string {
  return text.replace(/\r\n?|[\v\f\x1c-\x1e\x85\u2028\u2029]/g, '\n').trim()
}

/** A few hand-authored missions put the title immediately before the header. Only move
 * a recognizable header, never arbitrary prose or a quoted state in the conversation. */
export function completionSource(markdown: string): string {
  const found = /^(# [^\n]+)\n\n*((?:[\w -]+:[^\n]*\n)+)/.exec(markdown)
  if (!found || !/^state:/im.test(found[2]) || !/^(?:who|by):/im.test(found[2])) return markdown
  return found[2] + '\n' + found[1] + '\n' + markdown.slice(found[0].length)
}

export function missionFinished(lane: MissionLane, markdown: string): boolean {
  const head = headOf(completionSource(markdown))
  return lane === 'carbon' ? head.state === 'answered' : missionStatus(head).kind === 'done'
}

export interface FinishRequest {
  lane: MissionLane
  file: string
  expected: string
  text: string
  startedAt?: number
  runNote?: string
}

/** One file revision for Done, its optional words and its run. A blank question carries no decision. `sent`: the words
 * that close the thread and are his own (owner-words.ts); they answer a question he adds nothing to. */
export function finishMissionText(input: FinishRequest, current: string, receipt: string, agent: EngineAgent | null, at: string, run: RunResult | null, sent = '', notes: RunNotes = { typed: [], others: [] }) {
  const { lane, text } = input
  const head = headOf(current)
  const ownerTask = lane === 'carbon' && head.by?.toLowerCase() === 'owner' && head.kind === 'task'
  const question = lane === 'carbon' && head.kind !== 'task'
  const taken = question && !text ? sent : ''
  const noAnswer = question && !text && !taken
  const summary = noAnswer ? 'done without an answer' : 'Done'
  let next = ['reopened', 'done-outcome', 'done-for', 'done-agent'].reduce(removeHeader, current)
  if (run) {
    if (input.runNote) {
      next = addOwnNote(next, input.runNote, run.endedAt)
      notes = { ...notes, typed: [...notes.typed, ...ownNotes(next).slice(-1)] } // still in his box at the press
    }
    next = ownerTask ? finishOwnMissionText(next, run, '') : appendRunLine(next, run)
  }
  if (text) next = appendThread(next, { who: 'the owner', at, text })
  const values: Record<string, string> = {
    state: lane === 'carbon' ? 'answered' : 'shipped',
    holder: 'silicon', 'done-at': at, 'done-id': receipt,
  }
  if (agent) {
    values['done-for'] = agent.identity || agent.id
    values['done-agent'] = missionWords(agent.name).replace(/\s+/g, ' ')
    values['done-delivery'] = 'pending'
  }
  // The engine keeps every mission that needs this question waiting while this line stands (mission-wake.js). Words taken
  // from the thread may mean later: whoever asked removes it when they decide the question.
  if (noAnswer || taken) values['done-outcome'] = 'no-answer'
  if (lane === 'carbon') {
    next = removeHeader(next, 'answered-via')
    values.answered = at.slice(0, 10)
    values.answer = text || taken ? answerLine(text || taken) : noAnswer ? summary : run?.line || summary
    if (run) values.took = String(Math.max(1, Math.round(run.seconds / 60)))
  }
  next = setHeader(next, values)
  next = appendMissionLog(next, { who: 'owner', at, text: noAnswer ? summary : 'Done.' })
  return { markdown: next, noAnswer, taken, runNote: run ? formatRunNote(run, notes) : '' }
}

function reopenHow(tools: string, input: FinishRequest): string {
  const forms = commandForms((q: (text: string) => string) => `node ${q(tools)} reopen ${input.lane} ${q(input.file)} "<one line why>"`)
  const ask = 'If it still needs attention, give one reason with'
  return forms.length === 1 ? `${ask} ${forms[0].line}.` : [`${ask} the line for your shell:`, ...forms.map((f: { label: string; line: string }) => `${f.label}${f.line}`)].join('\n')
}

/** `at`: me.mjs and the mission file as this install has them (agent-scripts.ts), forward slashes in the note. */
export function completionMessage(input: FinishRequest, title: string, noAnswer: boolean, runNote: string, at: { tools: string; file: string }, taken = ''): string {
  const result = noAnswer ? 'done without an answer. No decision or permission was given.' : 'done.'
  return [
    `[Mindcraft · Done] The owner marked “${title}” (${at.file.replace(/\\/g, '/')}) ${result}`,
    input.text && `His final message:\n${input.text}`,
    taken && `He added nothing with Done. What he wrote last in the thread counts as his answer, word for word:\n${taken}`,
    taken && 'Nobody has read a decision into these words: Done is not a yes. Decide from them what he means. Missions that need this question wait while its file has the line done-outcome: no-answer. Remove that line only if his words decide the question. If he means later, set state: parked and say when it comes back. If they decide nothing, ask him in the thread.',
    runNote,
    reopenHow(at.tools, input),
  ].filter(Boolean).join('\n\n')
}
