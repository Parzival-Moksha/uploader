// ░▒▓ THE OTHER AGENTS' RECORDS, READ IN PIECES — Codex, Grok, Hermes and Gemini on this machine ▓▒░
// What each record says is in lib/agent-usage.ts; this file reads them. The rules (28 Dec: every open page read all of
// Codex's logs whole, two of them over half a gigabyte, and the page's server ran out of memory):
//   - a log is read line by line from where the last read stopped, a database page by page: never a whole file at once;
//   - one pass at a time, shared by everyone who asks; between two pieces the page's server gets its turn;
//   - a file that cannot be read keeps what it last told and is tried again when it has changed, or ten minutes later;
//   - until a runtime's first count is done it says "counting", never a part of the total as if it were all;
//   - what was counted is kept in prisma/data (counts and file names, nothing else of a session), so a restart reads
//     only what is new.
// Server-side only.

import { promises as fs, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  addDay, agyDays, agyStepSeconds, CODEX_MARK, codexLimits, codexLine, GROK_MARK, grokLine, grokSessionDays, hermesDays, newCodexCount, summarizeDays,
  type CodexCount, type DayParts, type HermesSessionRow, type Parts, type PlanLimits, type RuntimeUsage,
} from './agent-usage'
import { lineEndsBefore, readLogLines } from './log-lines'

const INDEX_VERSION = 1
/** A Grok session's usage.json is one JSON text and has to be read whole; the largest here is 1.5 MB. */
const WHOLE_FILE_MAX = 64 << 20
/** A finished session never changes: one that was only locked for a moment gets another try after this. */
const TRY_AGAIN_MS = 10 * 60_000
/** Rows of a database read at a time. */
const PAGE = 100

const NO_COUNT: Parts = { input: null, cacheWrite: null, cacheRead: null, output: null }
/** Grok writes no plan figure to any file (the short line is what the window says); `grok usage --json` needs its background service, which this reader never starts (Anorak, 7 Dec: files only). */
const GROK_LIMITS: PlanLimits = { told: false, why: "Allowance only in Grok's /usage" }
const GEMINI_LIMITS: PlanLimits = { told: false, why: 'Allowance not told by Google' }

/** A log's place: what it told up to `offset`, and which file that was (a new one of the same name starts over). */
interface LogPlace { stamp: string; offset: number; ino: number }
type CodexFile = LogPlace & { count: CodexCount }
interface DayFile { stamp: string; days: DayParts }
interface Told { days: DayParts; absent?: boolean; unread?: number; limit?: CodexCount['limit'] }
type Runtime = 'codex' | 'grok' | 'hermes' | 'gemini'

const breathe = () => new Promise<void>(resolve => setImmediate(resolve))

/** A runtime's files, and the folders that are there but could not be listed just now (their files are not gone). */
interface Listed { files: string[]; closed: string[] }
async function listFiles(dir: string, keep: (name: string) => boolean, out: Listed = { files: [], closed: [] }): Promise<Listed> {
  let entries: import('node:fs').Dirent[]
  try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') out.closed.push(dir)
    return out
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) await listFiles(full, keep, out)
    else if (e.isFile() && keep(e.name)) out.files.push(full)
  }
  return out
}

interface Seen { stamp: string; size: number; ino: number }
/** What tells that a file changed; a database's newest rows are in its -wal. */
async function look(file: string, wal = false): Promise<Seen | null> {
  try {
    const s = await fs.stat(file)
    const w = wal ? await fs.stat(`${file}-wal`).catch(() => null) : null
    return { stamp: `${s.size}:${s.mtimeMs}${w ? `:${w.size}:${w.mtimeMs}` : ''}`, size: s.size, ino: s.ino }
  } catch { return null }
}

export function hermesHome(env: NodeJS.ProcessEnv = process.env, home = os.homedir()): string {
  if (env.HERMES_HOME) return env.HERMES_HOME
  const local = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'hermes') : ''
  if (local && existsSync(path.join(local, 'state.db'))) return local
  return path.join(home, '.hermes')
}

type SqliteDb = { prepare: (sql: string) => { all: (...values: number[]) => unknown[] }; close: () => void }

/**
 * A database opened read-only with Node's own SQLite (Node 22.13+; throws where it is not there, which callers
 * turn into "could not be read here"). It is taken from process.getBuiltinModule, NOT from createRequire: the page
 * build (webpack) turns `createRequire(...)('node:sqlite')` into `(void 0)('node:sqlite')`, so under the running
 * page no database could ever be opened (Gemini and Hermes read 0 on the owner's screen, 9 Dec).
 */
function openReadOnly(file: string): SqliteDb {
  const load = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule
  const sqlite = typeof load === 'function' ? (load.call(process, 'node:sqlite') as { DatabaseSync?: new (file: string, options?: { readOnly?: boolean }) => SqliteDb } | undefined) : undefined
  if (!sqlite?.DatabaseSync) throw new Error('node:sqlite is not available in this Node')
  return new sqlite.DatabaseSync(file, { readOnly: true })
}

/** One Antigravity conversation's parts per day, a page of rows at a time: no lock is held and no page waits in between. */
async function agyFileDays(file: string): Promise<DayParts> {
  const db = openReadOnly(file)
  try {
    const pages = async (sql: string, each: (rows: Array<{ idx: number; blob: Uint8Array | null }>) => void) => {
      const page = db.prepare(sql)
      for (let after = -1; ;) {
        const rows = page.all(after, PAGE) as Array<{ idx: number; blob: Uint8Array | null }>
        each(rows)
        if (rows.length < PAGE) return
        after = Number(rows[rows.length - 1].idx)
        await breathe()
      }
    }
    const stepTimes = new Map<number, number>()
    let firstStep: number | null = null
    await pages('SELECT idx, metadata AS blob FROM steps WHERE idx > ? ORDER BY idx LIMIT ?', rows => {
      for (const row of rows) {
        const t = row.blob ? agyStepSeconds(row.blob) : null
        if (t === null) continue
        stepTimes.set(Number(row.idx), t)
        firstStep ??= t
      }
    })
    const days: DayParts = new Map()
    await pages('SELECT idx, data AS blob FROM gen_metadata WHERE idx > ? ORDER BY idx LIMIT ?', rows => {
      agyDays([{ firstStep, stepTimes, calls: rows.map(row => row.blob).filter((b): b is Uint8Array => Boolean(b)) }], days)
    })
    return days
  } finally { db.close() }
}

const sumDays = (files: Iterable<{ days: DayParts }>): DayParts => {
  const days: DayParts = new Map()
  for (const file of files) for (const [day, parts] of file.days) addDay(days, day, parts)
  return days
}

interface SavedCodex extends LogPlace { last: CodexCount['last']; limit: CodexCount['limit']; days: Array<[string, Parts]> }
interface SavedIndex { version: number; done: Runtime[]; codex: Record<string, SavedCodex>; gemini: Record<string, { stamp: string; days: Array<[string, Parts]> }> }

export class AgentUsageReader {
  private codex = new Map<string, CodexFile>()
  private gemini = new Map<string, DayFile>()
  private grokSessions = new Map<string, DayFile>()
  private grokLog: (LogPlace & { days: DayParts; seen: Set<string> }) | null = null
  private hermesFile: DayFile | null = null
  /** Files that could not be read: the look they had then, and when. Not kept over a restart: another Node may read them. */
  private failed = new Map<string, { stamp: string; at: number }>()
  /** What each runtime told at the end of its last whole count. */
  private told: Partial<Record<Runtime, Told>> = {}
  private counting: Partial<Record<Runtime, { done: number; total: number }>> = {}
  private loaded = false
  private changed = false
  private savedAt = 0
  private readAt = -Infinity
  private running: Promise<void> | null = null

  constructor(
    private readonly home = os.homedir(),
    private readonly indexFile = path.join(process.cwd(), 'prisma', 'data', 'agent-usage-index.json'),
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {}

  /** Every row as of the last whole count; a new pass starts when that is older than `maxAgeMs`, and gets a moment. */
  async usage(now = new Date(), maxAgeMs = 30_000, waitMs = 1500): Promise<RuntimeUsage[]> {
    if (!this.running && Date.now() - this.readAt > maxAgeMs) this.running = this.pass().finally(() => { this.running = null })
    if (this.running) {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([this.running, new Promise(resolve => { timer = setTimeout(resolve, waitMs) })])
      clearTimeout(timer)
    }
    return this.rows(now)
  }

  private async pass(): Promise<void> {
    if (!this.loaded) await this.load()
    this.loaded = true
    // The small ones first: they are known at once while the long logs are still being counted.
    for (const [name, read] of [['hermes', this.readHermes], ['grok', this.readGrok], ['gemini', this.readGemini], ['codex', this.readCodex]] as Array<[Runtime, () => Promise<Told>]>) {
      try { this.told[name] = await read.call(this) } catch (error) { console.warn(`[usage] ${name} could not be counted: ${(error as NodeJS.ErrnoException).code || 'error'}`) }
    }
    this.readAt = Date.now()
    if (this.changed) await this.save()
  }

  /** Goes through a runtime's files: a changed one is read, one that fails keeps what it told. Returns how many failed, a closed folder as one. */
  private async each(name: Runtime, { files, closed }: Listed, kept: Map<string, { stamp: string }>, wal: boolean, read: (file: string, seen: Seen) => Promise<void>): Promise<number> {
    const listed = new Set(files)
    for (const file of [...kept.keys()]) if (!listed.has(file) && !closed.some(dir => file.startsWith(dir + path.sep))) { kept.delete(file); this.changed = true }
    const progress = this.counting[name] = { done: 0, total: files.length }
    let unread = closed.length
    for (const file of files) {
      const seen = await look(file, wal)
      progress.done++
      if (!seen || kept.get(file)?.stamp === seen.stamp) continue
      if (this.leftAlone(file, seen)) { unread++; continue }
      try {
        await read(file, seen)
        this.failed.delete(file)
        this.changed = true
      } catch {
        this.fails(file, seen)
        unread++
      }
      await breathe()
      if (Date.now() - this.savedAt > 5000) await this.save()
    }
    return unread
  }

  private fails(file: string, { stamp }: Seen): void { this.failed.set(file, { stamp, at: Date.now() }) }
  /** It failed, has not changed since, and it is too early for another try. */
  private leftAlone(file: string, { stamp }: Seen): boolean {
    const last = this.failed.get(file)
    return last?.stamp === stamp && Date.now() - last.at < TRY_AGAIN_MS
  }

  /** The place to go on from in a log, or null to start over: it shrank, is another file, or was emptied and has grown past the place. */
  private static async goesOn<P extends LogPlace>(file: string, place: P | null | undefined, seen: Seen): Promise<P | null> {
    return place && place.ino === seen.ino && seen.size >= place.offset && await lineEndsBefore(file, place.offset) ? place : null
  }

  private async readCodex(): Promise<Told> {
    const listed = await listFiles(path.join(this.home, '.codex', 'sessions'), name => name.startsWith('rollout-') && name.endsWith('.jsonl'))
    const unread = await this.each('codex', listed, this.codex, false, async (file, seen) => {
      const on = await AgentUsageReader.goesOn(file, this.codex.get(file), seen)
      // Counted on a copy: a read that breaks off halfway leaves what was known as it was.
      const count = on ? structuredClone(on.count) : newCodexCount()
      const offset = await readLogLines(file, on?.offset ?? 0, { mark: CODEX_MARK }, line => codexLine(count, line))
      this.codex.set(file, { stamp: seen.stamp, ino: seen.ino, offset, count })
    })
    return { ...this.codexTold(), unread, absent: !listed.files.length && !listed.closed.length }
  }

  private codexTold(): Told {
    let limit: CodexCount['limit'] = null
    for (const { count } of this.codex.values()) if (count.limit && (!limit || count.limit.at > limit.at)) limit = count.limit
    return { days: sumDays([...this.codex.values()].map(file => file.count)), limit }
  }

  private async readGemini(): Promise<Told> {
    const isDb = (name: string) => name.endsWith('.db')
    const listed = await listFiles(path.join(this.home, '.gemini', 'antigravity-cli', 'conversations'), isDb)
    await listFiles(path.join(this.home, '.gemini', 'antigravity', 'conversations'), isDb, listed)
    const unread = await this.each('gemini', listed, this.gemini, true, async (file, seen) => {
      this.gemini.set(file, { stamp: seen.stamp, days: await agyFileDays(file) })
    })
    return { days: sumDays(this.gemini.values()), unread, absent: !listed.files.length && !listed.closed.length }
  }

  private async readGrok(): Promise<Told> {
    // Its sessions' own counts first (every turn, cache writes included); the rotating log only where none is kept.
    const listed = await listFiles(path.join(this.home, '.grok', 'sessions'), name => name === 'usage.json')
    if (listed.files.length || listed.closed.length) {
      const unread = await this.each('grok', listed, this.grokSessions, false, async (file, seen) => {
        if (seen.size > WHOLE_FILE_MAX) throw new Error('too large to read whole')
        this.grokSessions.set(file, { stamp: seen.stamp, days: grokSessionDays(await fs.readFile(file, 'utf8')) })
      })
      return { days: sumDays(this.grokSessions.values()), unread }
    }
    const file = path.join(this.home, '.grok', 'logs', 'unified.jsonl')
    const seen = await look(file)
    if (!seen) return { days: new Map(), absent: true }
    if (this.grokLog?.stamp !== seen.stamp && !this.leftAlone(file, seen)) {
      try {
        const on = await AgentUsageReader.goesOn(file, this.grokLog, seen)
        const days: DayParts = new Map(on?.days)
        const calls = new Set(on?.seen)
        const offset = await readLogLines(file, on?.offset ?? 0, { mark: GROK_MARK }, line => grokLine(days, calls, line))
        this.grokLog = { stamp: seen.stamp, ino: seen.ino, offset, days, seen: calls }
      } catch { this.fails(file, seen) }
    }
    return { days: this.grokLog?.days || new Map(), unread: this.grokLog?.stamp === seen.stamp ? 0 : 1 }
  }

  private async readHermes(): Promise<Told> {
    const file = path.join(hermesHome(this.env, this.home), 'state.db')
    const seen = await look(file, true)
    if (!seen) return { days: new Map(), absent: true }
    if (this.hermesFile?.stamp !== seen.stamp && !this.leftAlone(file, seen)) {
      try {
        const db = openReadOnly(file)
        try {
          // One short row per session, no text of it.
          const rows = db.prepare('SELECT started_at, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens FROM sessions').all() as HermesSessionRow[]
          this.hermesFile = { stamp: seen.stamp, days: hermesDays(rows) }
        } finally { db.close() }
      } catch { this.fails(file, seen) }
    }
    return { days: this.hermesFile?.days || new Map(), unread: this.hermesFile?.stamp === seen.stamp ? 0 : 1 }
  }

  private rows(now: Date): RuntimeUsage[] {
    const row = (runtime: Runtime, label: string, source: string, note: string, absentNote: string, nulls: Partial<Parts> = {}, limits?: PlanLimits): RuntimeUsage => {
      const told = this.told[runtime]
      const base = { runtime, label, source, ...(limits ? { limits } : {}) }
      if (!told) return { ...base, ...summarizeDays(new Map(), now, NO_COUNT), counting: { ...(this.counting[runtime] || { done: 0, total: 0 }) } }
      const counts = summarizeDays(told.days, now, nulls)
      if (told.absent) return { ...base, ...counts, absent: true, note: absentNote }
      return { ...base, ...counts, note, ...(told.unread ? { unread: told.unread } : {}) }
    }
    const codex = this.told.codex
    const grokBySession = this.grokSessions.size > 0
    const hermesNever = Boolean(this.told.hermes?.unread) && !this.hermesFile
    return [
      row('codex', 'Codex', 'its session logs (~/.codex/sessions)', 'read fresh = input minus its cached part; written includes reasoning', 'no Codex sessions on this machine', {},
        codex && !codex.absent ? codexLimits(codex.limit || null, now.getTime()) : undefined),
      grokBySession
        ? row('grok', 'Grok', 'its sessions (~/.grok/sessions/*/usage.json)', 'each turn on the day it ended; written includes reasoning', '', {}, GROK_LIMITS)
        : row('grok', 'Grok', 'its log (~/.grok/logs/unified.jsonl)', 'Grok does not record cache writes (—); only as far back as its log goes', 'no Grok log on this machine', { cacheWrite: null }, this.told.grok?.absent ? undefined : GROK_LIMITS),
      row('hermes', 'Hermes', 'its state.db sessions', hermesNever ? 'its database could not be read here (needs Node 22.13 or newer)' : "on the day each session started; this PC's Hermes only", 'no Hermes on this machine', hermesNever ? NO_COUNT : {}),
      row('gemini', 'Gemini (Antigravity)', 'its conversation databases (~/.gemini/antigravity*/conversations)',
        'decoded from its database, which Google does not document: read fresh, read from cache and written (thinking included) are inferred; on the day of each call (the time of its first step); no cache-write figure',
        'no Antigravity conversations on this machine', { cacheWrite: null }, GEMINI_LIMITS),
    ]
  }

  private async load(): Promise<void> {
    try {
      const saved = JSON.parse(await fs.readFile(this.indexFile, 'utf8')) as SavedIndex
      if (saved.version !== INDEX_VERSION) return
      for (const [file, { last, limit, days, ...place }] of Object.entries(saved.codex)) this.codex.set(file, { ...place, count: { last, limit, days: new Map(days) } })
      for (const [file, { stamp, days }] of Object.entries(saved.gemini)) this.gemini.set(file, { stamp, days: new Map(days) })
      if (saved.done.includes('codex')) this.told.codex = this.codexTold()
      if (saved.done.includes('gemini')) this.told.gemini = { days: sumDays(this.gemini.values()) }
    } catch { // none yet, or a broken one: counted from the start
      this.codex.clear()
      this.gemini.clear()
      this.told = {}
    }
  }

  /** Counts and file names only: nothing else of a session is written anywhere. */
  private async save(): Promise<void> {
    this.savedAt = Date.now()
    this.changed = false
    const saved: SavedIndex = {
      version: INDEX_VERSION,
      done: (['codex', 'gemini'] as Runtime[]).filter(name => this.told[name] && !this.told[name]!.absent),
      codex: Object.fromEntries([...this.codex].map(([file, { count, ...place }]) => [file, { ...place, last: count.last, limit: count.limit, days: [...count.days] }])),
      gemini: Object.fromEntries([...this.gemini].map(([file, { stamp, days }]) => [file, { stamp, days: [...days] }])),
    }
    try {
      await fs.mkdir(path.dirname(this.indexFile), { recursive: true })
      const fresh = this.indexFile.replace(/\.json$/, `.${process.pid}.json`)
      await fs.writeFile(fresh, JSON.stringify(saved))
      await fs.rename(fresh, this.indexFile)
    } catch { /* a read-only disk: counted again after a restart */ }
  }
}

let reader: AgentUsageReader | null = null

/** Codex, Grok, Hermes and Gemini (Antigravity) on this machine (Claude Code comes from claude-usage-index). */
export function otherRuntimesUsage(now = new Date()): Promise<RuntimeUsage[]> {
  reader ??= new AgentUsageReader()
  return reader.usage(now)
}
