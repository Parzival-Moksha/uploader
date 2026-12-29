// ░▒▓ HIS LAST WORDS — what the owner sent in a mission's thread just before he pressed Done ▓▒░
// He wrote "yes!" with Send, pressed Done, and it was booked "done without an answer" (24 Dec, twice in two minutes).
// Now Done on a question takes the words that close its thread as his answer, as he wrote them.
//
// A mission is a text file every agent can write, so a line "the owner: yes" in it proves nothing. Send, when it comes
// from the Oasis page (fromOasisPage, the same check Done has), keeps a note here, outside the mission: the time and a
// fingerprint of the words and of the question they were written under. Done takes an entry only with its note. So these
// do not count: a line an agent wrote in his name, words an agent has answered, words from before the question changed.
// Anything missing or unreadable means "no words", and Done says what it always said.
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { RunNotes } from './own-mission'
import { OWNER, headerValue, parseThread, withoutThread } from '../../../packages/oasis-agent-engine/src/mission-thread.js'

interface Note { at: string; words: string; question: string }
type Notes = Record<string, { kept: number; notes: Note[] }>

const NOTES_PER_MISSION = 20
/** Words older than this answer nothing: by then the question has been put again. */
const KEEP_MS = 7 * 24 * 3600_000
const fresh = (entry?: { kept: number }) => Date.now() - (entry?.kept ?? 0) < KEEP_MS

const print = (text: string) => createHash('sha256').update(text).digest('hex')

/** What he was asked: the text without its thread, and the header lines that say what an answer means and does. The
 * rest of the header is bookkeeping. */
function questionPrint(markdown: string): string {
  const body = withoutThread(markdown).replace(/^(?:[^\n#:]+:[^\n]*\n)+/, '').replace(/\s+/g, ' ').trim()
  return print(JSON.stringify([...['kind', 'recommend', 'blocks'].map(key => headerValue(markdown, key)), body]))
}

async function readNotes(store: string): Promise<Notes> {
  try {
    const kept = JSON.parse(await fs.readFile(store, 'utf8'))
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {}
  } catch { return {} }
}

// One change at a time (one server process; hot reloads keep the chain on globalThis).
const chain = globalThis as unknown as { __oasisOwnerWords?: Promise<unknown> }
function change(store: string, edit: (notes: Notes) => void): Promise<void> {
  const next = (chain.__oasisOwnerWords || Promise.resolve()).then(async () => {
    const notes = await readNotes(store)
    edit(notes)
    for (const [key, entry] of Object.entries(notes)) if (!fresh(entry)) delete notes[key]
    await fs.mkdir(path.dirname(store), { recursive: true })
    const temp = `${store}.${process.pid}.tmp`
    await fs.writeFile(temp, `${JSON.stringify(notes, null, 1)}\n`, 'utf8')
    await fs.rename(temp, store)
  })
  chain.__oasisOwnerWords = next.catch(() => {})
  return next
}

/** His page just added the last entry of this question's thread. Never fails his Send: without the note, Done is as before. */
export async function noteOwnerWords(store: string, file: string, markdown: string): Promise<void> {
  const last = parseThread(markdown).at(-1)
  if (!last || last.who !== OWNER) return
  const note: Note = { at: last.at, words: print(last.text), question: questionPrint(markdown) }
  await change(store, notes => {
    const before = notes[file]?.notes
    notes[file] = { kept: Date.now(), notes: [...(Array.isArray(before) ? before : []), note].slice(-NOTES_PER_MISSION) }
  }).catch(error => console.error(`[mission words] not noted: ${error instanceof Error ? error.message : error}`))
}

/** The words that close this thread and are his own, oldest first; '' when somebody wrote after him or nothing is his. */
export async function closingOwnerWords(store: string, file: string, markdown: string): Promise<string> {
  const entry = (await readNotes(store))[file]
  if (!fresh(entry) || !Array.isArray(entry.notes)) return ''
  const question = questionPrint(markdown)
  const left = entry.notes.filter(note => note?.question === question)
  const words: string[] = []
  for (const line of parseThread(markdown).reverse()) {
    const seen = print(line.text)
    const at = line.who === OWNER ? left.findLastIndex(note => note.at === line.at && note.words === seen) : -1
    if (at < 0) break
    left.splice(at, 1) // one note, one line: a copied line has none
    words.unshift(line.text)
  }
  return words.join('\n\n').trim()
}

// The notes he logs while his own timed mission runs stand in the mission's file too, under "## Notes", where any agent
// can write. His page's notes leave their fingerprint here, one entry per run; every other line there is not his.
const NOTES_PER_RUN = 500
const runKey = (file: string, startedAt: number) => `run ${startedAt} ${file}`

export async function noteRunWords(store: string, file: string, startedAt: number, line: string): Promise<void> {
  await change(store, notes => {
    const before = notes[runKey(file, startedAt)]?.notes
    notes[runKey(file, startedAt)] = { kept: Date.now(), notes: [...(Array.isArray(before) ? before : []), { at: '', words: print(line), question: '' }].slice(-NOTES_PER_RUN) }
  }).catch(error => console.error(`[mission words] run note not noted: ${error instanceof Error ? error.message : error}`))
}

/** A run's note lines, in their order: the ones his page wrote, and the rest. */
export async function splitRunWords(store: string, file: string, startedAt: number, lines: string[]): Promise<RunNotes> {
  const entry = (await readNotes(store))[runKey(file, startedAt)]
  const left = fresh(entry) && Array.isArray(entry.notes) ? entry.notes.map(note => note?.words) : []
  const out: RunNotes = { typed: [], others: [] }
  for (const line of lines) {
    const at = left.indexOf(print(line))
    if (at >= 0) left.splice(at, 1) // one note, one line: a copied line has none
    ;(at >= 0 ? out.typed : out.others).push(line)
  }
  return out
}

/** Done has taken them: a mission opened again starts without them. */
export async function dropOwnerWords(store: string, file: string): Promise<void> {
  await change(store, notes => { delete notes[file] }).catch(() => {})
}
