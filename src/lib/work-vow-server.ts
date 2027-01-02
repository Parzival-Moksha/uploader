// ░▒▓ WORK VOW, SERVER SIDE — the book of time worked: data/work-vow.local.json ▓▒░
// One record per local day (seconds free, seconds per mission, XP). Gitignored like every
// data/*.local.json. One writer at a time; written to a temp file first, so a crash mid-write
// leaves the old book, not half of a new one.

import { promises as fs, readdirSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { withMissionLock } from '../../packages/oasis-agent-engine/src/mission-file-lock.js'
import { markSendWaiting, sendTold, sendWaiting, headerValue, missionAgent, setHeader, threadStamp } from '../../packages/oasis-agent-engine/src/mission-thread.js'
import { completionMessage, completionSource, finishMissionText, missionFinished, type FinishRequest } from './village/mission-completion'
import { closingOwnerWords, dropOwnerWords, noteRunWords, splitRunWords } from './village/owner-words'

import { missionsDir } from './oasis-settings'
import { otherSkillId } from './village/academy-sample'
import { writeFileCrashSafe } from './atomic-write'
import {
  backupBeforeWrite,
  bookWriteRefusal,
  diagnoseDamagedWorkBook,
  droppedDays,
  ensureKeptBookMarker,
  hasKeptBookMarker,
  parseValidWorkBookJson,
  type WorkBookRecoveryNote,
} from './work-book-guard'
import { appendMissionLog } from './village/village-mission-edit'
import { missionForAgent } from './village/mission-dispatch'
import { isMissionFile, parseMission, type Mission } from './village/village-missions'
import { ANSWER_MAX, answerCarbonMission, askingAgent, isCarbonFile, parseCarbonMission } from './village/carbon-missions'
import { MINDCRAFT_TIMER, questionsDir, rewriteBoard, tellAgent, tellAnswer, type EngineAgent, type PageNote } from './village/carbon-server'
import { meScript } from './village/agent-scripts'
import { START_NOW_BONUS_PCT, appendRunLine, dateOf, addOwnNote, commitBonusPct, commitReminder, commitStateAt, finishOwnMissionText, clockOf, formatRunNote, markCommitted, markRunStart, markRunTold, ownMissionFileName, ownMissionText, ownNotes, runLine, COMMIT_GRACE_MS, type Commitment, type RunNotes, type RunResult } from './village/own-mission'
import { engine } from './village/carbon-server'
import { appendOwnerLedgerSpan } from './village/ledger-stats-server'
import { missionMultiplier } from './village/mission-xp'
import { SleepClock, type SleepSpan } from './village/sleep-clock'
import { lookedMission, activeIsMission, activeLane, type WorkLane,
  addManualTime,
  removeManualTime,
  applyAgentWork,
  applyWorkBeat,
  daySummary,
  freeValor,
  localDay,
  MINDCRAFT_UNIT,
  mindcraftBook,
  agentHoursHistory,
  type AgentHoursDay,
  missionTimers,
  missionActivity,
  lastHours,
  emptyWorkFile,
  formatClock,
  parseWorkFile,
  releaseWorkHolder,
  setWorkMission,
  setRunPaused,
  addCommitInBook,
  cancelCommitInBook,
  commitForStart,
  extendRunInBook,
  finishRunInBook,
  recordRun,
  recordSleepInBook,
  WORK_VALOR,
  workSnapshot,
  addQuestXp,
  addOnlineMissionXp,
  onlineMissionXpSummary,
  type OnlineMissionXpStatus,
  type AgentWorkReport,
  type WorkBeat,
  type MindcraftBook,
  type WorkDaySummary,
  type WorkFile,
  type WorkSnapshot,
} from './village/work-vow'

export function workVowPath(): string {
  // A test run without its own redirect fails here instead of reaching his book (src/test-utils/data-fence.ts).
  if (!process.env.OASIS_WORK_VOW_STATE && (process.env.VITEST || process.env.VITEST_WORKER_ID || process.env.NODE_ENV === 'test')) throw new Error('a test run must set OASIS_WORK_VOW_STATE (the data fence does)')
  return process.env.OASIS_WORK_VOW_STATE || path.join(process.cwd(), 'data', 'work-vow.local.json')
}

/** His Sends from the page, by fingerprint (owner-words.ts); beside the book, so a test run's fence holds it too. */
export const ownerWordsPath = () => path.join(path.dirname(workVowPath()), 'mission-owner-words.local.json')

const recoveryHolder = globalThis as unknown as {
  __oasisWorkBookRecoveryNote?: WorkBookRecoveryNote | null
  __oasisWorkBookNotifiedIds?: Set<string>
}

/** Latest sticky notice produced when the work book is damaged (cleared automatically once valid again). */
export function lastWorkBookRecoveryNote(): WorkBookRecoveryNote | null {
  return recoveryHolder.__oasisWorkBookRecoveryNote ?? null
}

/** Reset cached damage notification state (for tests). */
export function resetWorkBookRecoveryState(): void {
  recoveryHolder.__oasisWorkBookRecoveryNote = null
  recoveryHolder.__oasisWorkBookNotifiedIds?.clear()
}

function notifyOwnerOfDamagedBook(note: WorkBookRecoveryNote, logLine: string): void {
  recoveryHolder.__oasisWorkBookRecoveryNote = note
  const seen = (recoveryHolder.__oasisWorkBookNotifiedIds ||= new Set())
  if (seen.has(note.id)) return
  seen.add(note.id)
  console.error(logLine)
}

function safeMissionsDir(): string | undefined {
  try { return missionsDir() } catch { return undefined }
}

/** One shared rule for readBook and writeBook: a missing book is damaged only if THIS copy had one (`.kept` marker). */
function isMissingBookDamaged(target: string): Promise<boolean> {
  return hasKeptBookMarker(target)
}

/**
 * No file yet (without a `.kept` marker) is a normal first start, whatever the machine's shared backup
 * folders hold. A damaged book — or a missing book whose `.kept` marker shows this copy had one — leaves
 * disk untouched, surfaces one sticky notice naming the newest valid backup by filename date, and throws
 * until a valid file is restored by hand.
 */
async function readBook(): Promise<WorkFile> {
  const target = workVowPath()
  let text: string
  try {
    text = await fs.readFile(target, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      if (!(await isMissingBookDamaged(target))) {
        recoveryHolder.__oasisWorkBookRecoveryNote = null
        return emptyWorkFile()
      }
      const diag = await diagnoseDamagedWorkBook(target, { env: process.env, cwd: process.cwd(), missions: safeMissionsDir(), missing: true })
      notifyOwnerOfDamagedBook(diag.note, diag.logLine)
      throw new Error(diag.error)
    }
    throw error
  }
  const parsed = parseValidWorkBookJson(text)
  if (!parsed) {
    const diag = await diagnoseDamagedWorkBook(target, { env: process.env, cwd: process.cwd(), missions: safeMissionsDir() })
    notifyOwnerOfDamagedBook(diag.note, diag.logLine)
    throw new Error(diag.error)
  }
  recoveryHolder.__oasisWorkBookRecoveryNote = null
  return parseWorkFile(parsed)
}

async function writeBook(file: WorkFile): Promise<void> {
  const target = workVowPath()
  // Who may write it (work-book-guard.ts): never a test outside the temp folder; the live book only from the page server.
  // NEXT_RUNTIME is read as process.env.NEXT_RUNTIME on purpose: Next writes that expression into its server code.
  const refusal = bookWriteRefusal(target, { ...process.env, NEXT_RUNTIME: process.env.NEXT_RUNTIME })
  if (refusal) {
    console.error(`[work book] refused: ${refusal}`)
    throw new Error(refusal)
  }
  // Never drop a day the file holds (the 24 Nov loss) and never overwrite a damaged or unexpectedly missing book.
  let before: { days?: Record<string, unknown> } | null = null
  try {
    const existingText = await fs.readFile(target, 'utf8')
    const valid = parseValidWorkBookJson(existingText)
    if (!valid) {
      const why = `existing work book (${target}) is damaged: refusing to overwrite`
      console.error(`[work book] ${why}`)
      throw new Error(why)
    }
    before = valid as { days?: Record<string, unknown> }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    if (await isMissingBookDamaged(target)) {
      const why = `work book (${target}) is missing after a prior save: refusing to overwrite`
      console.error(`[work book] ${why}`)
      throw new Error(why)
    }
  }
  const lost = droppedDays(before, file)
  if (lost.length) {
    const why = `a write would drop ${lost.length} day(s) the book holds (${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ', ...' : ''}): refused`
    console.error(`[work book] ${why}`)
    throw new Error(why)
  }
  await backupBeforeWrite(target, process.env, process.cwd(), safeMissionsDir())
  await writeFileCrashSafe(target, `${JSON.stringify(file, null, 1)}\n`)
  await ensureKeptBookMarker(target)
}

// One change at a time (the dev server is one process; hot reloads keep the chain on globalThis).
const chainHolder = globalThis as unknown as {
  __oasisWorkVowChain?: Promise<unknown>
  __oasisWorkSleepClock?: SleepClock
}

function serverSleepClock(): SleepClock {
  if (!chainHolder.__oasisWorkSleepClock) {
    chainHolder.__oasisWorkSleepClock = new SleepClock({
      onSleep: span => {
        // Persist detected sleep spans into the book so even a server restart after wake remembers them for an open run.
        if (process.env.VITEST || process.env.VITEST_WORKER_ID || process.env.NODE_ENV === 'test') return
        void serial(async () => {
          const book = await readBook()
          const next = recordSleepInBook(book, span)
          if (next !== book) await writeBook(next)
        }).catch(() => {})
      },
    })
    if (!process.env.VITEST && !process.env.VITEST_WORKER_ID && process.env.NODE_ENV !== 'test') {
      chainHolder.__oasisWorkSleepClock.start()
    }
  }
  return chainHolder.__oasisWorkSleepClock
}

/** Recent PC sleep spans detected by the page server's clock-jump heartbeat. */
export function serverSleeps(since = 0): SleepSpan[] {
  return serverSleepClock().recent(since)
}

function serial<T>(job: () => Promise<T>): Promise<T> {
  const next = (chainHolder.__oasisWorkVowChain || Promise.resolve()).then(job, job)
  chainHolder.__oasisWorkVowChain = next.catch(() => {})
  return next
}

export function workVowSnapshot(now = Date.now()): Promise<WorkSnapshot> {
  return serial(async () => snapshotOf(await readBook(), now))
}

/** Names that are both a question and an agents' mission: their unmarked time is neither's (Merge Kid on 22f58e81). */
function twinNames(): Set<string> {
  try {
    const asked = new Set(readdirSync(questionsDir()))
    return new Set(readdirSync(missionsDir()).filter(name => name.endsWith('.md') && asked.has(name)))
  } catch {
    return new Set()
  }
}
const snapshotOf = (book: WorkFile, now: number): WorkSnapshot => workSnapshot(book, now, undefined, twinNames(), serverSleeps(now - 48 * 3600_000))

/** A mission's title, priority and list (the folder it was found in; `lane` says where to look). Null: no such mission. */
async function missionMeta(file: string, lane?: WorkLane, forTimer = false): Promise<{ file: string; title: string; priority: number; lane: WorkLane } | null> {
  if (file !== path.basename(file)) return null
  if (lane !== 'carbon' && isMissionFile(file)) {
    try {
      const parsed = parseMission(file, await fs.readFile(path.join(missionsDir(), file), 'utf8'))
      if (forTimer && missionFinished('silicon', parsed.markdown)) return null
      return { file, title: parsed.title, priority: parsed.priority || 0, lane: 'silicon' }
    } catch { /* not a mission file: maybe a question for him (the owner's look-timer, 7 Dec) */ }
  }
  // A question or task for him in docs/questions is a mission too: time spent looking at it counts on it.
  if (lane === 'silicon' || !isCarbonFile(file)) return null
  try {
    const parsed = parseCarbonMission(file, await fs.readFile(path.join(questionsDir(), file), 'utf8'))
    if (forTimer && parsed.state === 'answered') return null
    return { file, title: parsed.title, priority: parsed.priority || 0, lane: 'carbon' }
  } catch {
    return null
  }
}

const FORBIDDEN_ALIAS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function trimNonEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function unquoteYamlValue(raw: string): string {
  const s = raw.trim()
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    return s.slice(1, -1).trim()
  }
  return s
}

/** Parse `name` and `session` from a character card's YAML frontmatter (`data/characters/<key>.md`). */
export function parseCharacterCardFrontmatter(text: string): { name?: string; session?: string } {
  const clean = text.replace(/^\uFEFF/, '')
  const match = clean.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)
  if (!match) return {}
  const out: { name?: string; session?: string } = {}
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/)
    if (!kv) continue
    const val = unquoteYamlValue(kv[2])
    if (!val) continue
    if (kv[1] === 'name' && !out.name) out.name = val
    else if (kv[1] === 'session' && !out.session) out.session = val
  }
  return out
}

export interface AgentCardRecord {
  key: string
  name?: string
  session?: string
}

export interface LiveRosterAgent {
  id?: string
  sessionId?: string
  identity?: string
  name?: string
}

/**
 * Build an `oldKey -> currentKey` alias map so historical hours recorded under pre-fix Pi restart keys
 * fold into the live agent currently holding that name. Only folds when exactly one live agent carries
 * the card's name; unmatched (0) and ambiguous (2+) names stay their own rows.
 */
export function buildAgentKeyAliases(
  cards: ReadonlyArray<AgentCardRecord>,
  rosterAgents: ReadonlyArray<LiveRosterAgent>,
): Record<string, string> {
  const liveByName = new Map<string, Set<string>>()
  const liveKeys = new Set<string>()
  for (const a of rosterAgents) {
    const currentKey = trimNonEmpty(a.identity) || trimNonEmpty(a.sessionId) || trimNonEmpty(a.id)
    const name = trimNonEmpty(a.name)
    if (!currentKey || !name) continue
    liveKeys.add(currentKey)
    const norm = name.toLowerCase()
    let set = liveByName.get(norm)
    if (!set) {
      set = new Set()
      liveByName.set(norm, set)
    }
    set.add(currentKey)
  }
  const uniqueLiveByName = new Map<string, string>()
  for (const [norm, keys] of liveByName) {
    if (keys.size === 1) uniqueLiveByName.set(norm, [...keys][0])
  }
  const aliases: Record<string, string> = Object.create(null)
  for (const card of cards) {
    const oldKey = trimNonEmpty(card.session) || trimNonEmpty(card.key)
    const name = trimNonEmpty(card.name)
    if (!oldKey || !name || FORBIDDEN_ALIAS_KEYS.has(oldKey)) continue
    if (liveKeys.has(oldKey)) continue
    const target = uniqueLiveByName.get(name.toLowerCase())
    if (!target || target === oldKey || FORBIDDEN_ALIAS_KEYS.has(target)) continue
    aliases[oldKey] = target
  }
  return { ...aliases }
}

/**
 * Read `data/characters/<key>.md` frontmatter and `data/agent-engine.local.json` roster to build
 * the read-only `oldKey -> currentKey` alias map. Missing/unreadable files degrade safely to `{}`.
 */
export async function readAgentKeyAliases(options?: {
  charactersDir?: string
  rosterPath?: string
}): Promise<Record<string, string>> {
  const isTest = Boolean(process.env.VITEST || process.env.VITEST_WORKER_ID || process.env.NODE_ENV === 'test')
  const envChars = process.env.OASIS_AGENT_CHARACTERS_DIR
  const envRoster = process.env.OASIS_AGENT_ROSTER_FILE
  if (isTest && !options?.charactersDir && !options?.rosterPath && !envChars && !envRoster) return {}
  const charactersDir = options?.charactersDir || envChars || path.join(process.cwd(), 'data', 'characters')
  const rosterPath = options?.rosterPath || envRoster || path.join(process.cwd(), 'data', 'agent-engine.local.json')
  let rosterAgents: LiveRosterAgent[] = []
  try {
    const raw = JSON.parse((await fs.readFile(rosterPath, 'utf8')).replace(/^\uFEFF/, '')) as { agents?: unknown } | unknown[]
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.agents) ? raw.agents : [])
    rosterAgents = list.filter((x): x is LiveRosterAgent => Boolean(x && typeof x === 'object'))
  } catch {
    return {}
  }
  if (!rosterAgents.length) return {}
  let entries: import('node:fs').Dirent[] = []
  try {
    entries = await fs.readdir(charactersDir, { withFileTypes: true })
  } catch {
    return {}
  }
  const cards: AgentCardRecord[] = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue
    const key = entry.name.slice(0, -3)
    try {
      const text = await fs.readFile(path.join(charactersDir, entry.name), 'utf8')
      const fm = parseCharacterCardFrontmatter(text)
      cards.push({ key, name: fm.name, session: fm.session })
    } catch {
      // Unreadable card file: skip without failing the book read.
    }
  }
  return buildAgentKeyAliases(cards, rosterAgents)
}

/** Every day in the book as lists: the owner's Mindcraft, each agent's, the whole Oasis'. */
export function workMindcraft(): Promise<MindcraftBook> {
  return serial(async () => {
    const [book, aliases] = await Promise.all([readBook(), readAgentKeyAliases()])
    return mindcraftBook(book, localDay(Date.now()), aliases)
  })
}

export interface RebuiltDays {
  /** The book's first day: rebuilt days are only the ones before it. */
  firstBookDay: string
  rule: string
  days: Record<string, { carbon: number; silicon: number }>
  /** The last hours before the rebuild, by local clock hour ("2026-11-24T14"), seconds. */
  hours?: Record<string, { carbon: number; silicon: number }>
}

/**
 * The days before the counter began, rebuilt from the transcripts by scripts/rebuild-work-days.py
 * (data/work-rebuilt.local.json). Shown in Mindcraft's chart as rebuilt; never mixed into the book. Null: not built.
 */
export async function workRebuilt(): Promise<RebuiltDays | null> {
  if (!process.env.OASIS_WORK_REBUILT && (process.env.VITEST || process.env.VITEST_WORKER_ID || process.env.NODE_ENV === 'test')) return null // a test without the data fence reads no real file
  const file = process.env.OASIS_WORK_REBUILT || path.join(process.cwd(), 'data', 'work-rebuilt.local.json')
  try {
    const raw = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '')) as { firstBookDay?: unknown; rule?: unknown; days?: Record<string, { carbon?: unknown; silicon?: unknown }>; hours?: Record<string, { carbon?: unknown; silicon?: unknown }> }
    const days: RebuiltDays['days'] = {}
    const first = typeof raw.firstBookDay === 'string' ? raw.firstBookDay : '9999-12-31'
    for (const [date, d] of Object.entries(raw.days || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date >= first || !d) continue
      const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.min(x, 30 * 86_400) : 0)
      days[date] = { carbon: Math.min(n(d.carbon), 86_400), silicon: n(d.silicon) }
    }
    const hours: NonNullable<RebuiltDays['hours']> = {}
    for (const [hour, h] of Object.entries(raw.hours || {})) {
      const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)
      if (/^\d{4}-\d{2}-\d{2}T\d{2}$/.test(hour) && h) hours[hour] = { carbon: Math.min(n(h.carbon), 3600), silicon: Math.min(n(h.silicon), 400 * 3600) }
    }
    return { firstBookDay: first, rule: typeof raw.rule === 'string' ? raw.rule : '', days, hours }
  } catch {
    return null
  }
}

export interface HourBar { hour: string; carbon: number; silicon: number; rebuilt: boolean }

/**
 * The last 24 clock hours, oldest first, in seconds: from the book's hourly record, and before the record began, from
 * the transcripts' rebuild (marked rebuilt; an hour the book saw only part of takes the larger of the two).
 */
export async function workHours(now = Date.now()): Promise<HourBar[]> {
  const book = await serial(readBook)
  const rebuilt = (await workRebuilt())?.hours || {}
  return lastHours(book, now, 24).map(h => {
    if (h.recorded) return { hour: h.hour, carbon: h.carbon, silicon: h.silicon, rebuilt: false }
    const old = rebuilt[h.hour]
    return { hour: h.hour, carbon: Math.max(h.carbon, old?.carbon || 0), silicon: Math.max(h.silicon, old?.silicon || 0), rebuilt: true }
  })
}

/** The owner's settings: valor with nothing in focus (0 to 1). */
export function setWorkSettings(settings: { freeValor?: number }, now = Date.now()): Promise<WorkSnapshot> {
  return serial(async () => {
    const book = await readBook()
    if (typeof settings.freeValor === 'number' && settings.freeValor >= 0 && settings.freeValor <= 1) {
      book.settings = { ...book.settings, freeValor: Math.round(settings.freeValor * 100) / 100 }
      await writeBook(book)
    }
    return snapshotOf(book, now)
  })
}

// Before a first profile read or skill award can create a book, keep new-install
// eligibility durable. Seeding reads claimedQuestIds(), so do this outside serial().
export async function prepareFirstXpBook(): Promise<void> {
  try {
    await fs.access(workVowPath())
    return
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const { ensureWelcomeSeedIntentBeforeWorkBook } = await import('./first-quests/welcome-missions-server')
  if (!await ensureWelcomeSeedIntentBeforeWorkBook()) throw new Error('Could not prepare welcome missions for the first XP award.')
}

type AcademyAward = { id: string; name: string; xp: number }

// One entry per skill for the entire profile, including when a second agent learns it or
// a mark is cleared and verified again. Quest entries already feed the work HUD and level.
function addAcademyXp(book: WorkFile, skills: AcademyAward[], now: number): WorkFile {
  if (!skills.length) return book
  const paid = new Set(Object.values(book.days).flatMap(day => (day.questXp || []).map(quest => quest.id)))
  for (const skill of skills) {
    // A skill booked under its other id is booked, unless both have a receipt from before they counted as one.
    const other = otherSkillId(skill.id)
    if (paid.has('academy:' + skill.id) || (other && paid.has('academy:' + other) && !skills.some(item => item.id === other))) continue
    book = addQuestXp(book, {
      id: 'academy:' + skill.id, title: skill.name, date: localDay(now), xp: skill.xp,
    }, now).file
  }
  return book
}

export function awardAcademyXp(skills: AcademyAward[], now = Date.now()): Promise<void> {
  return serial(async () => {
    const book = await readBook()
    const updated = addAcademyXp(book, skills, now)
    if (updated !== book) await writeBook(updated)
  })
}

/**
 * The owner's one XP: his old Profile XP, taken once as a starting balance (the first call records
 * `currentOldXp`), plus every Mindcraft XP he earned (the same total Mindcraft shows, the commitment
 * included). The old Profile row in the database is left as it was.
 */
export function foldedOwnerXp(currentOldXp: number, now = Date.now(), verified: AcademyAward[] = []): Promise<{ total: number; oldXp: number; mindcraftXp: number; academyXp: number; academyPending?: boolean; onlineMissionXp: number; onlineMissionCount: number; foldedAt: number; since: string }> {
  return serial(async () => {
    const original = await readBook()
    let book = addAcademyXp(original, verified, now)
    const fold = book.profileFold ?? { oldXp: Math.max(0, Math.floor(currentOldXp || 0)), at: now }
    let academyPending = false
    if (!book.profileFold || book !== original) {
      try {
        await writeBook({ ...book, profileFold: fold })
      } catch (error) {
        if (book === original) throw error
        // The Academy file still holds the proof. Report only already booked XP until a retry saves it.
        book = original
        academyPending = true
      }
    }
    const academyXp = Object.values(book.days).reduce((sum, day) => sum + (day.questXp || [])
      .reduce((xp, quest) => xp + (quest.id.startsWith('academy:') ? quest.xp : 0), 0), 0)
    const mindcraftXp = mindcraftBook(book, localDay(now)).totals.owner.xp
    const online = onlineMissionXpSummary(book)
    return {
      total: Math.max(0, Math.round(fold.oldXp + mindcraftXp + online.xp)),
      oldXp: fold.oldXp,
      mindcraftXp: mindcraftXp - academyXp,
      academyXp,
      ...(academyPending ? { academyPending } : {}),
      onlineMissionXp: online.xp,
      onlineMissionCount: online.count,
      foldedAt: fold.at,
      since: Object.keys(book.days).sort()[0] || localDay(now),
    }
  })
}

/**
 * A first quest's XP into the book (counted in Mindcraft's one total and the Profile level), once ever per quest.
 * Returns whether it was paid and the XP the Profile shows after it (Mindcraft's total).
 */
export function awardQuestXp(quest: { id: string; title: string; xp: number }, now = Date.now()): Promise<{ awarded: boolean; total: number }> {
  return serial(async () => {
    let book = await readBook()
    const result = addQuestXp(book, { date: localDay(now), id: quest.id, title: quest.title, xp: quest.xp }, now)
    if (result.awarded) { book = result.file; await writeBook(book) }
    const mindcraftXp = mindcraftBook(book, localDay(now)).totals.owner.xp
    const online = onlineMissionXpSummary(book)
    // The Profile's XP is Mindcraft's counted time plus landed online-mission PR XP.
    return { awarded: result.awarded, total: Math.max(0, Math.round(mindcraftXp + online.xp)) }
  })
}

/** Quest IDs already booked into the local work book (e.g. `first-step:move`), read-only without creating a book. */
export async function claimedQuestIds(): Promise<Set<string>> {
  try {
    await fs.access(workVowPath())
  } catch {
    return new Set()
  }
  return serial(async () => {
    const book = await readBook()
    const ids = new Set<string>()
    for (const day of Object.values(book.days)) {
      for (const q of day.questXp || []) {
        if (q?.id) ids.add(q.id)
      }
    }
    return ids
  })
}

/**
 * Book one batch of server-verified landed online-mission PR awards into the local work book, separate from
 * counted work time, enforcing per-mission/day/week caps inside `addOnlineMissionXp`.
 */
export function awardOnlineMissionXpEntries(
  entries: ReadonlyArray<{ id: string; num: number; prNumber: number; xp: number; awardedAt: number }>,
  now = Date.now(),
): Promise<{
  results: Array<{ id: string; status: OnlineMissionXpStatus; xp: number }>
  xpAwarded: number
  totalXp: number
  onlineMissionXp: number
  onlineMissionCount: number
}> {
  return serial(async () => {
    let book = await readBook()
    const date = localDay(now)
    const results: Array<{ id: string; status: OnlineMissionXpStatus; xp: number }> = []
    let xpAwarded = 0
    let changed = false
    for (const entry of entries) {
      const res = addOnlineMissionXp(book, { date, ...entry }, now)
      if (res.awarded) {
        book = res.file
        changed = true
        xpAwarded += entry.xp
        results.push({ id: entry.id, status: 'awarded', xp: entry.xp })
      } else {
        results.push({ id: entry.id, status: res.status, xp: 0 })
      }
    }
    if (changed) await writeBook(book)
    const mindcraftXp = mindcraftBook(book, date).totals.owner.xp
    const online = onlineMissionXpSummary(book)
    return {
      results,
      xpAwarded,
      totalXp: Math.max(0, Math.round(mindcraftXp + online.xp)),
      onlineMissionXp: online.xp,
      onlineMissionCount: online.count,
    }
  })
}

/** The Oasis's own working hours, one line per day, oldest first (the curve). */
export function workAgentHours(): Promise<AgentHoursDay[]> {
  return serial(async () => agentHoursHistory(await readBook()))
}

/** Per agent mission: the last day agents worked on it, and who. */
export function workMissionActivity(): Promise<ReturnType<typeof missionActivity>> {
  return serial(async () => missionActivity(await readBook()))
}

/** Per mission: the owner's time and the agents' time, over every day. */
export function workMissionTimers(): Promise<Record<string, { ownerSeconds: number; agentSeconds: number }>> {
  return serial(async () => missionTimers(await readBook()))
}

/**
 * An agent says which mission it is working on (null: back to the default, the mission whose `who`
 * names it). Its working minutes are booked there from now on.
 */
export function declareAgentMission(agent: string, file: string | null): Promise<{ ok: true; agent: string; mission: string | null; title?: string; priority?: number } | { ok: false; status: number; error: string }> {
  return serial(async () => {
    const name = agent.trim().toLowerCase()
    if (!name) return { ok: false as const, status: 400, error: 'agent is the agent\'s name' }
    const book = await readBook()
    let meta: { file: string; title: string; priority: number } | null = null
    if (file !== null) {
      meta = await missionMeta(file)
      if (!meta) return { ok: false as const, status: 404, error: 'mission not found' }
    }
    const next = { ...(book.agentMissions || {}) }
    if (meta) next[name] = meta.file
    else delete next[name]
    book.agentMissions = next
    await writeBook(book)
    return { ok: true as const, agent: name, mission: meta?.file || null, ...(meta ? { title: meta.title, priority: meta.priority } : {}) }
  })
}

/** Add time to a day by hand (with a reason), or take an entry back. */
export function editManualTime(edit: { date: string; seconds?: number; reason?: string; valor?: number; remove?: number }, now = Date.now()): Promise<{ ok: boolean; summary: WorkDaySummary }> {
  return serial(async () => {
    const before = await readBook()
    const next = typeof edit.remove === 'number'
      ? removeManualTime(before, edit.date, edit.remove)
      : addManualTime(before, { date: edit.date, seconds: edit.seconds || 0, reason: edit.reason || '', valor: edit.valor }, now)
    if (next !== before) await writeBook(next)
    return { ok: next !== before, summary: daySummary(next, edit.date, localDay(now)) }
  })
}

/** One day, ready to tell (the 21:00 message reads this). */
export function workDaySummary(date: string, now = Date.now()): Promise<WorkDaySummary> {
  return serial(async () => daySummary(await readBook(), date, localDay(now)))
}

let missionCache: { at: number; missions: Mission[] } | null = null

/** Every mission, re-read at most every 30 s (agent XP looks up whose mission a turn counts on). */
async function allMissions(now: number): Promise<Mission[]> {
  if (missionCache && now - missionCache.at < 30_000) return missionCache.missions
  let missions: Mission[] = []
  try {
    const dir = missionsDir()
    const names = (await fs.readdir(dir)).filter(isMissionFile)
    missions = (await Promise.all(names.map(async name => {
      try { return parseMission(name, await fs.readFile(path.join(dir, name), 'utf8')) } catch { return null }
    }))).filter((mission): mission is Mission => mission !== null)
  } catch { /* no folder: no missions, no agent XP */ }
  missionCache = { at: now, missions }
  return missions
}

/** Finished turns and helpers, from the page that heard the engine say so. */
export function reportAgentWork(reports: AgentWorkReport[], fromEngine = false): Promise<{ booked: number }> {
  return serial(async () => {
    const before = await readBook()
    let book = before
    // The engine reports (an empty heartbeat too): pages stop relaying while it does.
    if (fromEngine) book = { ...book, engineReportAt: Date.now() }
    let booked = 0
    const missions = reports.length ? await allMissions(Date.now()) : []
    for (const report of reports.slice(0, 200)) {
      // The agent's minutes count on the mission whose `who` names it: XP = minutes × that priority.
      // The mission the agent said it is on wins; else the open mission whose `who` names it.
      const said = book.agentMissions?.[report.name.trim().toLowerCase()]
      const mission = (said ? missions.find(item => item.file === said && item.column !== 'done') : null) || missionForAgent(missions, report.name)
      const next = applyAgentWork(book, { ...report, mission: mission ? { file: mission.file, title: mission.title, priority: mission.priority || 0 } : null })
      if (next !== book) booked += 1
      book = next
    }
    if (book !== before) await writeBook(book)
    return { booked }
  })
}

export function reportWorkBeat(input: Omit<WorkBeat, 'focus'> & { release?: boolean; focus?: { agent?: { key: string; name: string } | null; mission?: string | null; lane?: unknown; mindcraft?: boolean } }, now = Date.now()): Promise<{ counting: boolean; credited: number; otherTab: boolean; other?: { client?: string; since: number }; snapshot: WorkSnapshot }> {
  return serial(async () => {
    const lane = input.focus?.lane === 'carbon' || input.focus?.lane === 'silicon' ? input.focus.lane as WorkLane : undefined
    // A detail still mounted in another tab must not resume a finished mission's look timer.
    const mission = input.focus?.mission ? await missionMeta(input.focus.mission, lane, true) : null
    const beat: WorkBeat & { release?: boolean } = { ...input, focus: { agent: input.focus?.agent || null, mission, mindcraft: input.focus?.mindcraft === true } }
    const before = await readBook()
    // A timer started before missions had a list takes the beats ahead of any card: name its list once (a run is his).
    if (before.active && !before.active.lane && !before.active.run) {
      const found = await missionMeta(before.active.file)
      if (found) before.active.lane = found.lane
    }
    const result = applyWorkBeat(before, beat, now, undefined, serverSleeps())
    // A closing page reports its last seconds and lets go.
    if (beat.release) result.file = releaseWorkHolder(result.file, beat.tab)
    if (result.file !== before) await writeBook(result.file)
    if (result.credited > 0) {
      // Mirror addSeconds: active mission > open mission card > Mindcraft > open agent > free time.
      const active = before.active && !before.active.run?.pausedAt ? before.active : null
      const on = active || lookedMission(before.active, beat.focus) || (beat.focus?.mindcraft ? MINDCRAFT_UNIT : null)
      const rate = on ? WORK_VALOR.mission : beat.focus?.agent ? WORK_VALOR.agent : freeValor(result.file)
      const mult = on ? missionMultiplier(on.priority) : 1
      await appendOwnerLedgerSpan({ end: now, seconds: result.credited, mission: on?.file ?? null, rate, mult })
    }
    return { counting: result.counting, credited: result.credited, otherTab: result.otherTab === true, ...(result.other ? { other: result.other } : {}), snapshot: snapshotOf(result.file, now) }
  })
}

/** Start working on a mission (its title and priority are read from its file), or stop with null. */
/** How a Start / Stop button or a voice message switches: never over his own run, and a stop only ends what it was shown. */
export interface WorkSwitchGuard {
  lane?: WorkLane
  keepRun?: boolean
  /** With file null: stop only while this is still the mission being counted (a stale tab changes nothing). */
  from?: { file: string; lane: WorkLane; startedAt?: number }
}

export function switchWorkMission(file: string | null, now = Date.now(), mayEndOwnRun = true, guard: WorkSwitchGuard = {}): Promise<{ ok: true; snapshot: WorkSnapshot } | { ok: false; status: number; error: string }> {
  return serial(async () => {
    const book = await readBook()
    // A request from outside the Oasis page does not end his own running mission (Merge Goat's note, 2026-11-23).
    if (!mayEndOwnRun && book.active?.run && book.active.file !== file) return { ok: false as const, status: 409, error: 'his own mission is running: only the Oasis page can end it' }
    let mission: { file: string; title: string; priority: number; lane?: WorkLane } | null = null
    if (file !== null) {
      if (!isMissionFile(file) || file !== path.basename(file)) return { ok: false as const, status: 400, error: 'not a mission file' }
      // An agents' mission (docs/missions), else a question or task for him (docs/questions): both can be started.
      const found = await missionMeta(file, guard.lane, true)
      if (!found) return { ok: false as const, status: 404, error: 'mission not found' }
      mission = found
    }
    // His timed mission runs in a question file, which is found here too: naming it again must not replace it and drop
    // its timer, whoever asks (Merge Goat on 081d0bdd).
    if (book.active?.run && book.active.file === file) return { ok: true as const, snapshot: snapshotOf(book, now) }
    // Decided here, on the book as it is now, not on what the page last saw: another tab may have started a run since.
    if (guard.keepRun) {
      const stale = file === null
        ? !guard.from || !activeIsMission(book.active, guard.from.file, guard.from.lane) || Boolean(book.active?.run) || (guard.from.startedAt !== undefined && book.active?.startedAt !== guard.from.startedAt)
        : Boolean(book.active?.run) || Boolean(guard.lane && activeIsMission(book.active, file, guard.lane))
      if (stale) return { ok: true as const, snapshot: snapshotOf(book, now) }
    }
    // A running own mission ends first (its file and its agent after the book is written).
    const closed = book.active?.run && book.active.file !== mission?.file ? closeRun(book, now) : null
    if (closed?.result) { const { result, notify, forFile } = closed; setTimeout(() => { void afterRun(result, notify, forFile).catch(() => {}) }, 0) }
    const before = closed?.result ? null : book.active
    const next = setWorkMission(closed?.book || book, mission, now)
    await writeBook(next)
    // Stopping leaves a line in the mission's own log: how long today, and the XP it earned.
    // The log line is the agents' mission's: never written for a question that only shares its file name.
    if (before && before.lane !== 'carbon' && (before.file !== mission?.file || before.lane !== mission?.lane)) {
      const snapshot = snapshotOf(next, now)
      const today = snapshot.today.missions.find(item => item.file === before.file)
      // A question of the same name shares the day's total by file name: then only what was counted for the agents'
      // mission goes into its file (Merge Kid on 706b98b3).
      const twin = today ? await missionMeta(before.file, 'carbon') : null
      const seconds = today ? (twin ? today.lanes?.silicon || 0 : today.seconds) : 0
      if (today && seconds >= 60) {
        try {
          const target = path.join(missionsDir(), before.file)
          const two = (n: number) => String(n).padStart(2, '0')
          const at = new Date(now)
          const stamp = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`
          const xp = twin ? Math.round((seconds / 60) * WORK_VALOR.mission * missionMultiplier(before.priority) * 10) / 10 : today.xp
          await withFile(target, async () => {
            const text = await readText(target)
            await fs.writeFile(target, appendMissionLog(text, { at: stamp, who: 'owner', text: `Worked on this in the Oasis: ${formatClock(seconds)} so far today, ${xp} XP.` }), 'utf8')
          })
        } catch { /* the mission file is gone: the time is still in the book */ }
      }
    }
    return { ok: true as const, snapshot: snapshotOf(next, now) }
  })
}

// ─── his own missions (Mindcraft's small panel) ─────────────────────────────
// A mission he makes is a file in docs/questions (by: owner, kind: task); started, it runs on a timer and the
// book counts it like "work on this". The end writes the file, books the time outside the Oasis tab, and sends his
// notes to an agent (Anorak by default). Format and timer: village/own-mission.ts.

function ownMissionPath(file: string): string | null {
  if (!isCarbonFile(file) || file !== path.basename(file) || /[\\/:*?"<>|]/.test(file)) return null
  return path.join(questionsDir(), file)
}

async function newOwnMissionFile(input: { title: string; minutes: number | null; ease?: number; impact?: number; urgency?: number; started: boolean }, now: number): Promise<{ file: string; priority: number }> {
  const dir = questionsDir()
  await fs.mkdir(dir, { recursive: true })
  const taken = new Set(await fs.readdir(dir).catch(() => [] as string[]))
  const name = ownMissionFileName(input.title, now, taken)
  const text = ownMissionText(input, now)
  await fs.writeFile(path.join(dir, name), text, { encoding: 'utf8', flag: 'wx' })
  return { file: name, priority: parseCarbonMission(name, text).priority || 0 }
}

// His mission files are written one change at a time (a note and the end must not overwrite each other).
const fileChains = globalThis as unknown as { __oasisOwnMissionFiles?: Map<string, Promise<unknown>> }
function withFile<T>(target: string, job: () => Promise<T>): Promise<T> {
  const chains = (fileChains.__oasisOwnMissionFiles ||= new Map())
  const next = (chains.get(target) || Promise.resolve()).then(() => withMissionLock(target, job))
  chains.set(target, next.catch(() => {}))
  return next
}

const readText = async (target: string) => (await fs.readFile(target, 'utf8')).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')

/** Inside the book's chain: end the running own mission (if any) and keep it in the day. */
function closeRun(book: WorkFile, now: number, startedAt?: number, onlyIfDue = false, done?: boolean): { book: WorkFile; result: RunResult | null; notify: string | null; forFile?: string } {
  const notify = book.active?.run?.notify ?? null
  const forFile = book.active?.run?.forFile
  const ended = finishRunInBook(book, now, startedAt, onlyIfDue, done, serverSleeps())
  if (!ended) return { book, result: null, notify: null }
  const result: RunResult = { ...ended.result, told: '', line: runLine(ended.result) }
  return { book: recordRun(ended.file, result), result, notify, ...(forFile ? { forFile } : {}) }
}

type CompletionResult =
  | { ok: false; status: number; error: string }
  | { ok: true; duplicate: boolean; snapshot: WorkSnapshot; receipt: string; messages: Array<{ agent: EngineAgent; text: string }>; unconfirmed?: boolean }

const completionPath = ({ lane, file }: Pick<FinishRequest, 'lane' | 'file'>) => path.join(lane === 'carbon' ? questionsDir() : missionsDir(), file)

/** Never retry an ambiguous engine send. A retry/reload can read its receipt, even if an agent
 * has already replied. An immediate reopen or another completion supersedes this one. */
export async function confirmCompletion(input: FinishRequest, receipt: string) {
  if (!receipt) return // a mission that was never finished has no receipt either: the two would match
  const target = completionPath(input)
  await withFile(target, async () => {
    const current = await readText(target)
    if (headerValue(current, 'done-id') !== receipt) return
    const temp = `${target}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(temp, setHeader(current, { 'done-delivery': 'sent' }), { encoding: 'utf8', flag: 'wx' })
      await fs.rename(temp, target)
    } finally { await fs.rm(temp, { force: true }).catch(() => {}) }
  })
}

/**
 * One visit to the book chain and the same disk lock used by Send and me.mjs. Never call afterRun:
 * the run line and final words go in this write and only its winner may notify. Normal Start time
 * was already credited by beats. Only a timed run can add outside time and its existing bonus.
 */
export function completeWorkMission(input: FinishRequest, agents: EngineAgent[]): Promise<CompletionResult> {
  const { lane, file, expected } = input
  const target = completionPath(input)
  const receipt = createHash('sha256').update(JSON.stringify([lane, file, expected, input.text, input.runNote || ''])).digest('hex')
  const conflict = (error: string) => ({ ok: false as const, status: 409, error })
  return serial(() => withFile(target, async (): Promise<CompletionResult> => {
    const stat = await fs.lstat(target)
    if (!stat.isFile() || stat.nlink !== 1 || !(await fs.readdir(path.dirname(target))).includes(file)) {
      return { ok: false, status: 404, error: 'mission not found' }
    }
    const raw = await readText(target)
    const current = completionSource(raw)
    const now = Date.now()
    const book = await readBook()
    if (missionFinished(lane, current)) {
      if (headerValue(current, 'done-id') !== receipt) return conflict('Already finished. Your unsent words are still here.')
      return { ok: true, duplicate: true, snapshot: snapshotOf(book, now), receipt, messages: [], unconfirmed: headerValue(current, 'done-delivery') === 'pending' }
    }
    if (expected !== raw) return conflict('The mission changed. Check the latest version before pressing Done again.')
    const active = book.active
    // A legacy timer has no lane. Resolve it only if there is no same-name mission on the other board.
    const mine = active?.file === file && (activeLane(active) === lane ||
      (!activeLane(active) && !await missionMeta(file, lane === 'carbon' ? 'silicon' : 'carbon'))) ? active : null
    if ((input.startedAt !== undefined && input.startedAt !== mine?.startedAt) || (input.runNote && !mine?.run)) {
      return conflict('The timer changed. Check it before pressing Done again.')
    }
    const carbon = lane === 'carbon' ? parseCarbonMission(file, current) : null
    const silicon = carbon ? null : parseMission(file, current)
    const own = carbon?.by.trim().toLowerCase() === 'owner'
    const recipient = mine?.run?.notify
    const notesAgent = recipient ? agents.find(a => a.name.toLowerCase() === recipient.toLowerCase()) ||
      (/^anorak$/i.test(recipient) ? askingAgent(recipient, agents) : null) : null
    const agent: EngineAgent | null = silicon
      ? missionAgent(silicon.who, agents) || agents.find(a => a.name.toLowerCase() === 'morrow') || null
      : own ? notesAgent : askingAgent(carbon?.by || '', agents)
    if ((!agent && !own) || (recipient && !notesAgent)) {
      return { ok: false, status: 503, error: 'Cannot reach the mission agent yet. Your draft is saved. Try Done again shortly.' }
    }
    const ended = mine?.run ? closeRun(book, now, mine.startedAt, false, true) : null
    let next = ended?.book ?? (mine ? setWorkMission(book, null, now) : book)
    // Outside time has already paid through the end. A delayed release cannot pay for it again.
    if (ended?.result && ended.result.away >= 60 && next.holder) {
      next.holder.at = Math.max(next.holder.at, mine?.run?.pausedAt ?? ended.result.endedAt)
    }
    // Future commitments belong to Carbon. Finishing before Start retires the reminder without a bonus.
    if (lane === 'carbon' && next.commits?.some(c => c.file === file && commitStateAt(c, now) === 'pending')) {
      next = { ...next, commits: next.commits.map(c => c.file === file && commitStateAt(c, now) === 'pending' ? { ...c, state: 'cancelled' } : c) }
    }
    const result = finishMissionText(input, current, receipt, agent, threadStamp(new Date(now)), ended?.result ?? null,
      carbon ? await closingOwnerWords(ownerWordsPath(), file, current) : '',
      ended?.result ? await splitRunWords(ownerWordsPath(), file, ended.result.startedAt, ownNotes(current)) : undefined)
    const messages = []
    if (agent) messages.push({ agent, text: completionMessage(input, carbon?.title || silicon?.title || file, result.noAnswer,
      notesAgent?.id === agent.id ? result.runNote : '', { tools: meScript(), file: target }, result.taken) })
    if (notesAgent && notesAgent.id !== agent?.id && result.runNote) messages.push({ agent: notesAgent, text: result.runNote })
    // Stage before stopping the timer. On a failed publish restore the book while still holding
    // the serial chain. No engine call or slow board rebuild runs under either lock.
    const temp = `${target}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(temp, result.markdown, { encoding: 'utf8', flag: 'wx' })
      if (next !== book) await writeBook(next)
      try { await fs.rename(temp, target) } catch (error) {
        if (next !== book) {
          // A run may have created today's first entry. The book never drops a day.
          for (const date of Object.keys(next.days)) book.days[date] ??= { freeSeconds: 0, freeXp: 0, missions: {} }
          await writeBook(book)
        }
        throw error
      }
    } finally { await fs.rm(temp, { force: true }).catch(() => {}) }
    if (carbon) await dropOwnerWords(ownerWordsPath(), file)
    return { ok: true, duplicate: false, snapshot: snapshotOf(next, now), receipt, messages }
  }))
}

/** The owner pressed End on the page: the notes are the owner's word. hold: the page hands them to the engine itself. */
export type EndPress = { hold?: PageNote[] }
/** In the file until the engine took them (mission-thread.js send-waiting), as with a Send. */
const runSendId = (startedAt: number) => `run-${startedAt}`

/** A task an agent gave him, done as a timed mission and kept (or done open-ended): the task is answered "done" and its asker told. */
async function finishForTask(forFile: string, result: RunResult, press?: EndPress): Promise<void> {
  const target = ownMissionPath(forFile)
  if (!target) return
  // The run, in the task's own file, whatever came of it.
  await withFile(target, async () => {
    try { await fs.writeFile(target, appendRunLine(await readText(target), result), 'utf8') } catch { /* the book has it */ }
  })
  // Done (he said so, or open-ended, or its time ran out): the task is answered. Ended "not done": it stays open.
  if (!(result.done || result.kept || result.plannedSeconds === null)) return
  const answer = `Done (timed: ${result.line})`
  const took = Math.max(1, Math.round(result.seconds / 60))
  const mission = await withFile(target, async () => {
    try {
      const text = await readText(target)
      if (parseCarbonMission(forFile, text).state !== 'open') return null
      const next = answerCarbonMission(text, { answer, state: 'answered', took, date: dateOf(result.endedAt), time: clockOf(result.endedAt) })
      await fs.writeFile(target, next, 'utf8')
      return parseCarbonMission(forFile, next)
    } catch { return null }
  })
  if (mission) await tellAnswer(mission, answer, 'answered', took, press ? 'Mindcraft' : MINDCRAFT_TIMER, press?.hold)
}

/** Returns who gets the notes. Without `press` it was the clock, or another mission took over: the timer's own name. */
async function afterRun(result: RunResult, notify: string | null, forFile?: string, press?: EndPress): Promise<string> {
  const as = press ? 'Mindcraft' : MINDCRAFT_TIMER
  const split = (lines: string[]) => splitRunWords(ownerWordsPath(), result.file, result.startedAt, lines)
  if (forFile) await finishForTask(forFile, result, press).catch(() => {})
  // A task of his list keeps its own header (answered above); only his own missions get the own-mission result.
  const target = forFile === result.file ? null : ownMissionPath(result.file)
  if (forFile === result.file) {
    let told = ''
    if (notify) {
      const taskPath = ownMissionPath(forFile)
      const notes = await split(taskPath ? await withFile(taskPath, async () => { try { return ownNotes(await readText(taskPath)) } catch { return [] as string[] } }) : [])
      const sent = await tellAgent(notify, formatRunNote(result, notes, !press), taskPath ? forFile : null, as, press?.hold)
      told = sent.startsWith('sent to ') ? sent.slice('sent to '.length) : ''
    }
    const taskFile = press?.hold?.length ? ownMissionPath(forFile) : null
    if (taskFile) await withFile(taskFile, async () => { await fs.writeFile(taskFile, markSendWaiting(await readText(taskFile), runSendId(result.startedAt)), 'utf8') }).catch(() => {})
    await rewriteBoard()
    return told
  }
  let notes: RunNotes = { typed: [], others: [] }
  if (target) {
    // Behind any note still being written.
    try { notes = await split(ownNotes(await withFile(target, () => readText(target)))) } catch { /* the file is gone: the run is still in the book */ }
  }
  let told = ''
  if (notify) {
    const sent = await tellAgent(notify, formatRunNote(result, notes, !press), target ? result.file : null, as, press?.hold)
    told = sent.startsWith('sent to ') ? sent.slice('sent to '.length) : ''
  }
  // In the page's hands it is not told yet: confirmRunTold writes it once the engine took it.
  const sure = press?.hold ? '' : told
  if (target) {
    // Read again right before writing: a note that came in while the agent was being told stays.
    const wrote = await withFile(target, async () => {
      try {
        const finished = finishOwnMissionText(await readText(target), result, sure)
        await fs.writeFile(target, press?.hold?.length ? markSendWaiting(finished, runSendId(result.startedAt)) : finished, 'utf8')
        return true
      } catch { return false }
    })
    if (wrote) await rewriteBoard()
  }
  if (sure) {
    await serial(async () => {
      const book = await readBook()
      if (book.lastRun?.startedAt !== result.startedAt) return
      book.lastRun.told = told
      for (const day of Object.values(book.days)) for (const run of day.runs || []) if (run.startedAt === result.startedAt && run.file === result.file) run.told = told
      await writeBook(book)
    })
  }
  return told
}

/**
 * The page handed the notes of the run that began at `startedAt` to the engine, and the engine took them all. told: the
 * agent who got the notes ('' when only the task's asker was told).
 */
export async function confirmRunTold(startedAt: number, told: string, now = Date.now()): Promise<WorkSnapshot> {
  const { snapshot, run } = await serial(async () => {
    const book = await readBook()
    const run = book.lastRun?.startedAt === startedAt ? book.lastRun : null
    if (run && told && !run.told) {
      run.told = told
      for (const day of Object.values(book.days)) for (const r of day.runs || []) if (r.startedAt === startedAt && r.file === run.file) r.told = told
      await writeBook(book)
    }
    return { snapshot: snapshotOf(book, now), run }
  })
  const target = run && ownMissionPath(run.file)
  if (target) await withFile(target, async () => {
    const text = await readText(target)
    if (!sendWaiting(text).includes(runSendId(startedAt))) return
    const own = told && parseCarbonMission(run.file, text).by.trim().toLowerCase() === 'owner'
    await fs.writeFile(target, sendTold(own ? markRunTold(text, run, told) : text, runSendId(startedAt)), 'utf8')
  }).catch(() => {})
  return snapshot
}

export type OwnMissionOutcome = { ok: true; snapshot: WorkSnapshot; file?: string; ended?: RunResult; deliver?: PageNote[]; tells?: string } | { ok: false; status: number; error: string }

const cleanMinutes = (minutes: number | null) => (minutes !== null && Number.isFinite(minutes) && minutes > 0 ? Math.min(24 * 60, Math.round(minutes)) : null)

/**
 * Start his own mission: a new one (`title`) or one from his list (`file`). `minutes` null: open-ended.
 * `notify`: the agent his notes go to at the end, null for nobody. A run already going ends first.
 */
export async function startOwnMission(input: { title?: string; file?: string; minutes: number | null; notify: string | null; commit?: string }, now = Date.now()): Promise<OwnMissionOutcome> {
  // A committed mission: its file and its length; inside its window it carries its bonus.
  let commit: { commit: Commitment; onTime: boolean } | null = null
  if (input.commit) {
    commit = commitForStart(await serial(readBook), input.commit, now)
    if (!commit) return { ok: false, status: 409, error: 'that commitment is not open any more' }
    input = { ...input, file: commit.commit.file, title: undefined, minutes: commit.commit.minutes }
  }
  let minutes = cleanMinutes(input.minutes)
  let file: string
  let title: string
  let priority = 0
  let forTask: string | undefined
  if (input.file) {
    const target = ownMissionPath(input.file)
    if (!target) return { ok: false, status: 400, error: 'not a mission file' }
    let parsed: ReturnType<typeof parseCarbonMission>
    try {
      parsed = parseCarbonMission(input.file, await fs.readFile(target, 'utf8'))
    } catch {
      return { ok: false, status: 404, error: 'mission not found' }
    }
    if (parsed.state === 'answered') return { ok: false, status: 409, error: 'this mission is already done' }
    priority = parsed.priority || 0
    if (parsed.by.trim().toLowerCase() !== 'owner') {
      // An agent's task (Now, 2026-11-26: "a task with minutes becomes a timed mission of his in one press"): a mission of
      // his that points to it; kept, the task is answered done. A question is answered, not timed.
      if (parsed.kind !== 'task' || parsed.state !== 'open') return { ok: false, status: 400, error: 'only a task (or your own mission) runs on a timer; a question is answered' }
      // It runs in the task's own file (26 Nov: three copies of one task in a day): his notes and the run go there, and
      // ending it with "done" answers the task and tells its asker.
      forTask = input.file
      if (!minutes) minutes = cleanMinutes(parsed.minutes ?? null)
      title = parsed.title
      file = input.file
    } else {
      title = parsed.title
      file = input.file
    }
  } else {
    title = (input.title || '').replace(/\s+/g, ' ').trim()
    if (!title) return { ok: false, status: 400, error: 'a mission needs a title' }
    const created = await newOwnMissionFile({ title, minutes, started: true }, now)
    file = created.file
    priority = created.priority
  }
  const closed = await serial(async () => {
    // Done may have won the race since the first read. Never revive that task or replace
    // the current run until we have checked the file on the same chain as Done.
    if (input.file) {
      const target = ownMissionPath(file)!
      const ready = await withFile(target, async () => {
        const current = await readText(target)
        if (missionFinished('carbon', current)) return false
        const marked = markRunStart(current, now, minutes ? minutes * 60 : null)
        if (marked !== current) await fs.writeFile(target, marked, 'utf8')
        return true
      }).catch(() => false)
      if (!ready) return null
    }
    const book = await readBook()
    const before = closeRun(book, now)
    // Started from his list inside a commitment's window (without saying so): it is that commitment.
    if (!commit) {
      const due = (before.book.commits || []).find(c => c.file === file && commitStateAt(c, now) === 'pending' && Math.abs(now - c.at) <= COMMIT_GRACE_MS)
      if (due) commit = { commit: due, onTime: true }
    }
    // Committed and on time: its bonus (+60%); else, on a timer, started now: +30%.
    const carry = { ...(commit?.onTime ? { commit: { id: commit.commit.id, bonusPct: commit.commit.bonusPct } } : minutes ? { nowBonusPct: START_NOW_BONUS_PCT } : {}), ...(forTask ? { forFile: forTask } : {}) }
    let next = setWorkMission(before.book, { file, title: title.slice(0, 140), priority, run: { plannedSeconds: minutes ? minutes * 60 : null, notify: input.notify, pausedAt: null, pausedMs: 0, counted: 0, ...carry } }, now)
    // On time it carries the bonus; outside its window it is used up as missed (it runs as a plain mission).
    if (commit) next = { ...next, commits: (next.commits || []).map(c => (c.id === commit!.commit.id ? { ...c, state: commit!.onTime ? 'started' as const : 'missed' as const, startedAt: now } : c)) }
    await writeBook(next)
    return { ...before, snapshot: snapshotOf(next, now) }
  })
  if (!closed) return { ok: false, status: 409, error: 'the mission is no longer available to start' }
  if (closed.result) void afterRun(closed.result, closed.notify, closed.forFile).catch(() => {})
  if (!input.file) void rewriteBoard()
  return { ok: true, snapshot: closed.snapshot, file, ...(closed.result ? { ended: closed.result } : {}) }
}

/**
 * Commit a mission for a day and a time (the owner, 2026-11-24): a file in his list, and the commitment in the book with
 * the bonus it earns if kept (bigger the further ahead). Its time must be at least a minute from now, at most 60 days.
 */
export async function commitOwnMission(input: { title: string; at: number; minutes: number; notify: string | null }, now = Date.now()): Promise<{ ok: true; commit: Commitment; snapshot: WorkSnapshot } | { ok: false; status: number; error: string }> {
  const title = input.title.replace(/\s+/g, ' ').trim()
  if (!title) return { ok: false, status: 400, error: 'a mission needs a title' }
  const minutes = cleanMinutes(input.minutes)
  if (!minutes) return { ok: false, status: 400, error: 'a committed mission needs its length' }
  if (!(input.at >= now + 60_000) || input.at > now + 60 * 86_400_000) return { ok: false, status: 400, error: 'pick a time from a minute ahead to 60 days ahead' }
  const { file } = await newOwnMissionFile({ title, minutes, started: false }, now)
  const commit: Commitment = { id: `c${now.toString(36)}`, file, title: title.slice(0, 140), at: input.at, minutes, madeAt: now, bonusPct: commitBonusPct(now, input.at), notify: input.notify, state: 'pending' }
  const target = ownMissionPath(file)
  if (target) await withFile(target, async () => { try { await fs.writeFile(target, markCommitted(await readText(target), commit), 'utf8') } catch { /* the book has it */ } })
  const snapshot = await serial(async () => {
    const next = addCommitInBook(await readBook(), commit)
    await writeBook(next)
    return snapshotOf(next, now)
  })
  void rewriteBoard()
  startCommitReminders()
  return { ok: true, commit, snapshot }
}

/** Call a commitment off: it leaves the list (nothing earned or lost). */
export function cancelOwnCommit(id: string, now = Date.now()): Promise<WorkSnapshot> {
  return serial(async () => {
    const book = await readBook()
    const next = cancelCommitInBook(book, id)
    if (next !== book) await writeBook(next)
    return snapshotOf(next, now)
  })
}

// ─── the reminder when a committed mission is due ───────────────────────────
// An open Oasis page rings its bell (work-vow-client). With no page open, he gets a Telegram line, through the engine's
// "tell the owner" (the agent named in OASIS_COMMIT_REMINDER_AGENT, else Morrow / Mission Wall, else Anorak), once per commitment.

const reminderHolder = globalThis as unknown as { __oasisCommitReminders?: ReturnType<typeof setInterval> }

async function remindDueCommits(now = Date.now()): Promise<void> {
  const due = await serial(async () => {
    const book = await readBook()
    const pageOpen = Boolean(book.holder && now - book.holder.at < 2 * 60_000)
    const list = (book.commits || []).filter(c => commitStateAt(c, now) === 'pending' && !c.remindedAt && now >= c.at - 60_000 && now <= c.at + COMMIT_GRACE_MS)
    if (!list.length || pageOpen) return []
    book.commits = book.commits!.map(c => (list.some(d => d.id === c.id) ? { ...c, remindedAt: now } : c))
    await writeBook(book)
    return list
  })
  if (!due.length) return
  const e = await engine()
  if (e.error) return
  // The Mindcraft agent, by either name (Anorak, 27 Nov: "Mission Wall" becomes Morrow).
  const wanted = process.env.OASIS_COMMIT_REMINDER_AGENT ? [process.env.OASIS_COMMIT_REMINDER_AGENT.toLowerCase()] : ['morrow', 'mission wall']
  const from = wanted.map(w => e.agents.find(a => a.name.toLowerCase() === w)).find(Boolean) || e.agents.find(a => /^anorak/i.test(a.name))
  if (!from) return
  for (const c of due) {
    try {
      await fetch(`${e.base}/api/cmd`, { redirect: 'error', method: 'POST', headers: e.headers, body: JSON.stringify({ cmd: 'tellOwner', agentId: from.id, text: commitReminder(c) }), signal: AbortSignal.timeout(6000) })
    } catch { /* the page rings when he comes back */ }
  }
}

/** Once a minute while the page server runs (one timer, also across hot reloads). */
export function startCommitReminders(): void {
  if (process.env.OASIS_NO_COMMIT_REMINDERS === '1' || process.env.VITEST) return
  if (reminderHolder.__oasisCommitReminders) clearInterval(reminderHolder.__oasisCommitReminders)
  reminderHolder.__oasisCommitReminders = setInterval(() => { void remindDueCommits().catch(() => {}) }, 60_000)
  reminderHolder.__oasisCommitReminders.unref?.()
}
startCommitReminders()
export { remindDueCommits }

/** Save a mission for later: into his list (the Carbon tab), with his scores. */
export async function saveOwnMission(input: { title: string; minutes: number | null; ease?: number; impact?: number; urgency?: number }, now = Date.now()): Promise<{ ok: true; file: string } | { ok: false; status: number; error: string }> {
  const title = input.title.replace(/\s+/g, ' ').trim()
  if (!title) return { ok: false, status: 400, error: 'a mission needs a title' }
  const { file } = await newOwnMissionFile({ ...input, title, minutes: cleanMinutes(input.minutes), started: false }, now)
  void rewriteBoard()
  return { ok: true, file }
}

/** End the running own mission now (`startedAt`: only that run; `onlyIfDue`: only if its time is up by the book). */
export async function endOwnMission(startedAt?: number, now = Date.now(), onlyIfDue = false, done?: boolean, press?: EndPress): Promise<OwnMissionOutcome> {
  const closed = await serial(async () => {
    const book = await readBook()
    const result = closeRun(book, now, startedAt, onlyIfDue, done)
    if (result.result) await writeBook(result.book)
    return { ...result, snapshot: snapshotOf(result.book, now) }
  })
  if (!closed.result) return { ok: true, snapshot: closed.snapshot }
  // The file, the agent and the board before answering, so the page shows who was told.
  const tells = await afterRun(closed.result, closed.notify, closed.forFile, press)
  const told = press?.hold ? '' : tells
  return { ok: true, snapshot: { ...closed.snapshot, lastRun: closed.snapshot.lastRun ? { ...closed.snapshot.lastRun, told } : null }, ended: { ...closed.result, told }, ...(press?.hold ? { deliver: press.hold, tells } : {}) }
}

/** Pause the timer (the book stops counting it) or go on. */
export function pauseOwnMission(paused: boolean, now = Date.now()): Promise<WorkSnapshot> {
  return serial(async () => {
    const book = await readBook()
    const next = setRunPaused(book, paused, now, serverSleeps())
    if (next !== book) await writeBook(next)
    return snapshotOf(next, now)
  })
}

/** More time on the running timed mission (+5, +15 when it runs out). */
export function extendOwnMission(seconds: number, now = Date.now()): Promise<WorkSnapshot> {
  return serial(async () => {
    const book = await readBook()
    const next = extendRunInBook(book, seconds, now, serverSleeps())
    if (next !== book) await writeBook(next)
    return snapshotOf(next, now)
  })
}

/** Who his notes go to at the end (null: nobody). */
export function notifyOwnMission(agent: string | null, now = Date.now()): Promise<WorkSnapshot> {
  return serial(async () => {
    const book = await readBook()
    if (book.active?.run) {
      book.active.run.notify = agent
      await writeBook(book)
    }
    return snapshotOf(book, now)
  })
}

/** The last note taken, to know the same note sent twice. */
const noteHolder = globalThis as unknown as { __oasisLastOwnNote?: { target: string; text: string; at: number } }

/** A note on the running own mission (typed or said), into its file under "## Notes". */
export async function noteOwnMission(note: string, now = Date.now()): Promise<{ ok: true; notes: string[] } | { ok: false; status: number; error: string }> {
  const text = note.trim()
  if (!text) return { ok: false, status: 400, error: 'an empty note' }
  const book = await serial(readBook)
  const target = book.active?.run ? ownMissionPath(book.active.file) : null
  if (!target) return { ok: false, status: 409, error: 'no own mission is running' }
  // The same note again within a minute is the same note (the owner, 2026-11-26: a note stayed in its box and went twice).
  return withFile(target, async () => {
    try {
      const current = await readText(target)
      const saved = noteHolder.__oasisLastOwnNote
      if (saved && saved.target === target && saved.text === text && now - saved.at < 60_000) return { ok: true as const, notes: ownNotes(current) }
      // Long dictated notes stay whole (the owner, 2026-11-25); the cap only stops a runaway paste.
      const next = addOwnNote(current, text.slice(0, ANSWER_MAX), now)
      await fs.writeFile(target, next, 'utf8')
      noteHolder.__oasisLastOwnNote = { target, text, at: now }
      const line = ownNotes(next).at(-1)
      if (book.active && line) await noteRunWords(ownerWordsPath(), book.active.file, book.active.startedAt, line)
      return { ok: true as const, notes: ownNotes(next) }
    } catch {
      return { ok: false as const, status: 404, error: 'the mission file is gone' }
    }
  })
}

/** The running own mission's notes (empty when none runs). */
export async function ownMissionNotes(): Promise<string[]> {
  const book = await serial(readBook)
  const target = book.active?.run ? ownMissionPath(book.active.file) : null
  if (!target) return []
  try { return ownNotes(await fs.readFile(target, 'utf8')) } catch { return [] }
}
