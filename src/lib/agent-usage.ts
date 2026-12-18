// ░▒▓ EVERY AGENT'S TOKENS — the owner, 2 Dec (via Anorak 17:14): "the Oasis considers all the agents, and so far
// we've been doing Claude... it's time for our counting to evolve": Codex, Grok and Hermes too, each from its own
// record on this machine, in the same four parts as Claude Code (lib/claude-usage-index.ts): read fresh, cache
// written, read from cache, written. Where a runtime does not record a part, that part is null (a dash on the page,
// said so), never a guess.
//   Codex: ~/.codex/sessions/**/rollout-*.jsonl, its token_count events (total_token_usage grows through a session;
//     each event's growth counts on its day). input_tokens includes the cached part: read fresh = input - cached.
//   Grok Build: ~/.grok/logs/unified.jsonl, one 'shell.turn.inference_done' line per model call (prompt tokens with
//     the cached part, cached prompt tokens, completion tokens). No cache-write figure: null. Only as far back as
//     its log goes.
//   Hermes: its state.db (HERMES_HOME, else %LOCALAPPDATA%/hermes or ~/.hermes), the sessions table's input, cache
//     read, cache write and output tokens, on the day each session started. This PC's Hermes only.
// Server-side only. Days run 04:20 to 04:20 like the rest (claude-usage-index localDay).

import { promises as fs, existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { localDay, type TokenCounts } from './claude-usage-index'

/** A part a runtime does not record is null. */
export interface Parts { input: number | null; cacheWrite: number | null; cacheRead: number | null; output: number | null }
export const ZERO_PARTS: Parts = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }

export type RuntimeKey = 'claude' | 'codex' | 'grok' | 'hermes' | 'gemini'
/** One window of a plan's limit: percent used and when it resets (percents and times only, never an account, e-mail or balance). */
export interface PlanWindow { label: string; percent: number; resetsAt: number | null }
/** What a runtime tells about its plan's usage limit: the windows it reports, or that it tells nothing and why (the owner, 7 Dec: say 'not told' where it cannot be known). */
export type PlanLimits = { told: true; windows: PlanWindow[]; asOf: number | null } | { told: false; why: string }
export interface RuntimeUsage {
  runtime: RuntimeKey
  label: string
  /** Where its numbers come from, in a few words. */
  source: string
  today: Parts
  week: Parts
  allTime: Parts
  firstDay: string | null
  /** Why something is missing or how it is counted (shown under its row). */
  note?: string
  /** Nothing of it on this machine (no folder, no log). */
  absent?: boolean
  /** Its parts per day (YYYY-MM-DD, the 04:20 day), for the chart's bars beside Claude's models (the owner, 6 Dec: one bar of every agent). Not on Claude's row (its chart is its own). */
  days?: Record<string, Parts>
  /** The plan's usage limit as the runtime's own files tell it (read-only: no runtime is asked, none is started). */
  limits?: PlanLimits
}

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

export function addParts(a: Parts, b: Parts): Parts {
  const add = (x: number | null, y: number | null) => (x === null && y === null ? null : (x || 0) + (y || 0))
  return { input: add(a.input, b.input), cacheWrite: add(a.cacheWrite, b.cacheWrite), cacheRead: add(a.cacheRead, b.cacheRead), output: add(a.output, b.output) }
}

/** All tokens of what is recorded (a null part adds nothing). */
export function partsTotal(p: Parts): number {
  return (p.input || 0) + (p.cacheWrite || 0) + (p.cacheRead || 0) + (p.output || 0)
}

export function partsFrom(c: TokenCounts): Parts {
  return { input: c.input, cacheWrite: c.cacheWrite, cacheRead: c.cacheRead, output: c.output }
}

type DayParts = Map<string, Parts>
function addDay(days: DayParts, day: string, p: Parts): void { days.set(day, addParts(days.get(day) || { ...ZERO_PARTS, ...nullsOf(p) }, p)) }
const nullsOf = (p: Parts): Partial<Parts> => Object.fromEntries(Object.entries(p).filter(([, v]) => v === null)) as Partial<Parts>

// ── Codex ───────────────────────────────────────────────────────────────────────

/** One Codex session file's lines -> its parts per day, from the growth of total_token_usage between events. */
export function codexDays(text: string, days: DayParts = new Map()): DayParts {
  let prev = { input: 0, cached: 0, cacheWrite: 0, output: 0 }
  for (const line of text.split('\n')) {
    if (!line.includes('"token_count"')) continue
    let e: { timestamp?: string; payload?: { type?: string; info?: { total_token_usage?: Record<string, unknown>; last_token_usage?: Record<string, unknown> } | null } }
    try { e = JSON.parse(line) } catch { continue }
    if (e.payload?.type !== 'token_count' || !e.payload.info?.total_token_usage || !e.timestamp) continue
    const at = new Date(e.timestamp)
    if (Number.isNaN(at.getTime())) continue
    const t = e.payload.info.total_token_usage
    const now = { input: n(t.input_tokens), cached: n(t.cached_input_tokens), cacheWrite: n(t.cache_write_input_tokens), output: n(t.output_tokens) }
    // A total that went down is a new count in the same file (a resumed session restarts it): this event's own turn.
    const grew = now.input >= prev.input && now.output >= prev.output
    const last = e.payload.info.last_token_usage || {}
    const d = grew
      ? { input: now.input - prev.input, cached: now.cached - prev.cached, cacheWrite: now.cacheWrite - prev.cacheWrite, output: now.output - prev.output }
      : { input: n(last.input_tokens), cached: n(last.cached_input_tokens), cacheWrite: n(last.cache_write_input_tokens), output: n(last.output_tokens) }
    prev = now
    if (!d.input && !d.output && !d.cacheWrite) continue
    const cached = Math.min(Math.max(0, d.cached), Math.max(0, d.input))
    addDay(days, localDay(at), { input: Math.max(0, d.input) - cached, cacheRead: cached, cacheWrite: Math.max(0, d.cacheWrite), output: Math.max(0, d.output) })
  }
  return days
}

/** Words for a window's length: 300 minutes is "5 hours", 10080 is "week" (what Codex's primary and secondary windows are). */
export function windowLabel(minutes: unknown): string {
  const m = typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 ? minutes : 0
  if (!m) return 'window'
  if (m === 10080) return 'Week'
  if (m % 1440 === 0) return `${m / 1440} days`
  if (m % 60 === 0) return `${m / 60} hours`
  return `${m} minutes`
}

/** The newest rate_limits Codex wrote in one session file (token_count events): its windows and when it wrote them. */
export function codexLimitFrom(text: string): { at: number; windows: PlanWindow[] } | null {
  let best: { at: number; windows: PlanWindow[] } | null = null
  for (const line of text.split(String.fromCharCode(10))) {
    if (!line.includes('"rate_limits"')) continue
    let e: { timestamp?: string; payload?: { type?: string; rate_limits?: Record<string, { used_percent?: unknown; window_minutes?: unknown; resets_at?: unknown } | null> | null } }
    try { e = JSON.parse(line) } catch { continue }
    const rl = e.payload?.type === 'token_count' ? e.payload.rate_limits : null
    const at = e.timestamp ? new Date(e.timestamp).getTime() : NaN
    if (!rl || Number.isNaN(at) || (best && at < best.at)) continue
    const windows: PlanWindow[] = []
    for (const key of ['primary', 'secondary']) {
      const w = rl[key]
      if (!w || typeof w.used_percent !== 'number' || !Number.isFinite(w.used_percent)) continue
      const resets = typeof w.resets_at === 'number' && w.resets_at > 0 ? w.resets_at * 1000 : null
      windows.push({ label: windowLabel(w.window_minutes), percent: Math.max(0, Math.min(100, Math.round(w.used_percent))), resetsAt: resets })
    }
    if (windows.length) best = { at, windows }
  }
  return best
}

/** A window whose reset time has passed no longer holds: Codex's last reading is from before it, so its percent is not the plan's now (dropped, not shown as a stale number). */
export function liveWindows(windows: PlanWindow[], now: number): PlanWindow[] {
  return windows.filter(w => w.resetsAt === null || w.resetsAt > now)
}

// ── Grok Build ──────────────────────────────────────────────────────────────────

/** Grok's unified log -> its parts per day: one inference_done line per model call (no cache-write figure). */
export function grokDays(text: string, days: DayParts = new Map()): DayParts {
  const seen = new Set<string>()
  for (const line of text.split('\n')) {
    if (!line.includes('inference_done') || !line.includes('prompt_tokens')) continue
    let e: { ts?: string; sid?: string; msg?: string; ctx?: Record<string, unknown> }
    try { e = JSON.parse(line) } catch { continue }
    if (!e.msg?.endsWith('inference_done') || !e.ctx || !e.ts) continue
    const key = `${e.sid}|${e.ctx.loop_index}|${e.ts}`
    if (seen.has(key)) continue
    seen.add(key)
    const at = new Date(e.ts)
    if (Number.isNaN(at.getTime())) continue
    const prompt = n(e.ctx.prompt_tokens)
    const cached = Math.min(n(e.ctx.cached_prompt_tokens), prompt)
    addDay(days, localDay(at), { input: prompt - cached, cacheRead: cached, cacheWrite: null, output: n(e.ctx.completion_tokens) })
  }
  return days
}

type GrokCounts = { inputTokens?: unknown; cachedReadTokens?: unknown; cacheCreationTokens?: unknown; outputTokens?: unknown }

/**
 * One Grok session's usage.json (~/.grok/sessions/<cwd>/<sid>/usage.json) -> its parts per day: each turn on the day it
 * ended, with the cache writes Grok records (0 is a figure, not a dash). Its log rotates and keeps hours; this keeps
 * every turn (Animator, 6 Dec: the chart showed Grok 0 today while it worked all morning). What the session's total
 * holds beyond its turns (a list cut short) counts on the day the file was last written.
 */
export function grokSessionDays(text: string, days: DayParts = new Map()): DayParts {
  let u: { updatedAt?: string; session?: GrokCounts; turns?: Array<GrokCounts & { endedAt?: string }> }
  try { u = JSON.parse(text) } catch { return days }
  if (!u || typeof u !== 'object') return days
  const partsOf = (t: GrokCounts): Parts => {
    const input = n(t.inputTokens)
    const cached = Math.min(n(t.cachedReadTokens), input)
    return { input: input - cached, cacheRead: cached, cacheWrite: n(t.cacheCreationTokens), output: n(t.outputTokens) }
  }
  const add = (p: Parts, when: unknown) => {
    const at = new Date(String(when || ''))
    if (!Number.isNaN(at.getTime()) && partsTotal(p)) addDay(days, localDay(at), p)
  }
  let sum: Parts = { ...ZERO_PARTS }
  for (const t of Array.isArray(u.turns) ? u.turns : []) {
    if (!t || typeof t !== 'object') continue
    const p = partsOf(t)
    add(p, t.endedAt)
    sum = addParts(sum, p)
  }
  if (u.session && typeof u.session === 'object') {
    const all = partsOf(u.session)
    const over = (k: keyof Parts) => Math.max(0, (all[k] || 0) - (sum[k] || 0))
    add({ input: over('input'), cacheRead: over('cacheRead'), cacheWrite: over('cacheWrite'), output: over('output') }, u.updatedAt)
  }
  return days
}

// ── Hermes ──────────────────────────────────────────────────────────────────────

export interface HermesSessionRow { started_at: number; input_tokens: number | null; output_tokens: number | null; cache_read_tokens: number | null; cache_write_tokens: number | null }

/** Hermes's sessions -> parts per day, on the day each session started (its own counts, kept per session). */
export function hermesDays(rows: HermesSessionRow[], days: DayParts = new Map()): DayParts {
  for (const r of rows) {
    const at = new Date(n(r.started_at) * 1000)
    if (!r.started_at || Number.isNaN(at.getTime())) continue
    const p = { input: n(r.input_tokens), cacheRead: n(r.cache_read_tokens), cacheWrite: n(r.cache_write_tokens), output: n(r.output_tokens) }
    if (!partsTotal(p)) continue
    addDay(days, localDay(at), p)
  }
  return days
}

export function hermesHome(env: NodeJS.ProcessEnv = process.env): string {
  if (env.HERMES_HOME) return env.HERMES_HOME
  const local = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'hermes') : ''
  if (local && existsSync(path.join(local, 'state.db'))) return local
  return path.join(os.homedir(), '.hermes')
}

type SqliteDb = { prepare: (sql: string) => { all: () => unknown[] }; close: () => void }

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

/** Hermes's sessions, read-only (Node's own SQLite, Node 22.13+); null when this Node or this machine cannot. */
function readHermesSessions(dbFile: string): HermesSessionRow[] | null {
  if (!existsSync(dbFile)) return null
  try {
    const db = openReadOnly(dbFile)
    try {
      return db.prepare('SELECT started_at, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens FROM sessions').all() as HermesSessionRow[]
    } finally { db.close() }
  } catch {
    return null
  }
}

// ── Antigravity (agy, Gemini) ───────────────────────────────────────────────────
// Google documents no token record for agy. Its conversations are SQLite files (~/.gemini/antigravity*/conversations/*.db);
// each model call has a row in gen_metadata holding a protobuf whose usage message sits at 1.4. Decoded without a schema,
// and checked against itself on this PC's files (7 Dec): field 3 (output) is always field 9 (answer) + field 10 (thinking);
// field 5 (read from cache) grows through a conversation as the prompt is reused; field 2 is the new input of the call.
// Field 1 (a constant 1532) is not counted. The meanings are inferred, so the panel says so.
// When: a gen_metadata row's field 2 is a packed list of the step indexes the call made, and each step's metadata has its
// own time (1.1). A call is booked on the day of its first step (15 Dec, Citizens): an agent's ACP conversation runs for
// days, and booking it all on the day it began put a week of Gemini burn on its first morning ("777K" on the owner's
// screen while the village burned hundreds of millions). Only a call with no dated step falls back to the conversation's start.

interface PbField { field: number; varint?: number; bytes?: Uint8Array }
/** One protobuf message's fields (varints and length-delimited only; null where the bytes are not a message). */
export function pbFields(buf: Uint8Array): PbField[] | null {
  const out: PbField[] = []
  let i = 0
  const varint = (): number | null => {
    let r = 0, mul = 1
    for (let k = 0; k < 10; k++) {
      if (i >= buf.length) return null
      const b = buf[i++]
      r += (b & 0x7f) * mul
      if (b < 0x80) return r
      mul *= 128
    }
    return null
  }
  while (i < buf.length) {
    const key = varint()
    if (key === null) return null
    const field = Math.floor(key / 8), wire = key % 8
    if (field === 0) return null
    if (wire === 0) { const v = varint(); if (v === null) return null; out.push({ field, varint: v }) }
    else if (wire === 2) {
      const len = varint()
      if (len === null || i + len > buf.length) return null
      out.push({ field, bytes: buf.subarray(i, i + len) }); i += len
    } else if (wire === 1) { i += 8 } else if (wire === 5) { i += 4 } else return null
  }
  return out
}
const pbGet = (fields: PbField[] | null, field: number): PbField | undefined => fields?.find(f => f.field === field)

/** One gen_metadata row (one model call) -> its parts, or null when it holds no usage message. */
export function agyCallParts(blob: Uint8Array): Parts | null {
  const call = pbGet(pbFields(blob), 1)?.bytes
  const usage = call ? pbGet(pbFields(call), 4)?.bytes : undefined
  const f = usage ? pbFields(usage) : null
  if (!f) return null
  const v = (field: number) => n(pbGet(f, field)?.varint)
  const input = v(2), cacheRead = v(5), output = v(3)
  if (!input && !cacheRead && !output) return null
  return { input, cacheWrite: null, cacheRead, output }
}

/** A step's timestamp (seconds), from its metadata protobuf field 1.1; null when it has none. */
export function agyStepSeconds(blob: Uint8Array): number | null {
  const head = pbGet(pbFields(blob), 1)?.bytes
  const s = head ? pbGet(pbFields(head), 1)?.varint : undefined
  return typeof s === 'number' && s > 1_000_000_000 && s < 5_000_000_000 ? s : null
}

/** The step indexes a call made (gen_metadata field 2, packed varints); [] when it names none. */
export function agyCallSteps(blob: Uint8Array): number[] {
  const packed = pbGet(pbFields(blob), 2)?.bytes
  if (!packed) return []
  const out: number[] = []
  let i = 0
  while (i < packed.length) {
    let r = 0, mul = 1, done = false
    for (let k = 0; k < 10 && i < packed.length; k++) {
      const b = packed[i++]
      r += (b & 0x7f) * mul
      if (b < 0x80) { done = true; break }
      mul *= 128
    }
    if (!done) return out
    out.push(r)
  }
  return out
}

/** stepTimes: a step index -> its seconds (from agyStepSeconds); missing for a conversation read before this was kept. */
export interface AgyConversation { firstStep: number | null; calls: Array<Uint8Array>; stepTimes?: Map<number, number> }

/** Conversations -> parts per day: each call on the day of the first step it made, else on the day the conversation began. */
export function agyDays(conversations: AgyConversation[], days: DayParts = new Map()): DayParts {
  for (const c of conversations) {
    for (const blob of c.calls) {
      const p = agyCallParts(blob)
      if (!p) continue
      const own = c.stepTimes ? agyCallSteps(blob).map(i => c.stepTimes!.get(i)).find((t): t is number => typeof t === 'number') : undefined
      const at = own ?? c.firstStep
      if (at === null || at === undefined) continue
      addDay(days, localDay(new Date(at * 1000)), p)
    }
  }
  return days
}

function readAgyConversation(file: string): AgyConversation | null {
  try {
    const db = openReadOnly(file)
    try {
      const calls = (db.prepare('SELECT data FROM gen_metadata ORDER BY idx').all() as Array<{ data: Uint8Array | null }>).map(r => r.data).filter((d): d is Uint8Array => Boolean(d))
      const stepTimes = new Map<number, number>()
      let firstStep: number | null = null
      for (const s of db.prepare('SELECT idx, metadata FROM steps ORDER BY idx').all() as Array<{ idx: number; metadata: Uint8Array | null }>) {
        const t = s.metadata ? agyStepSeconds(s.metadata) : null
        if (t === null) continue
        stepTimes.set(Number(s.idx), t)
        if (firstStep === null) firstStep = t
      }
      return { firstStep, calls, stepTimes }
    } finally { db.close() }
  } catch { return null }
}

const agyCache = new Map<string, { stamp: string; days: DayParts }>()

async function geminiUsage(home: string, now: Date): Promise<RuntimeUsage> {
  const base = { runtime: 'gemini' as const, label: 'Gemini (Antigravity)', source: 'its conversation databases (~/.gemini/antigravity*/conversations)' }
  const limits: PlanLimits = { told: false, why: 'Allowance not told by Google' }
  const files = [
    ...(await listFiles(path.join(home, '.gemini', 'antigravity-cli', 'conversations'), name => name.endsWith('.db'))),
    ...(await listFiles(path.join(home, '.gemini', 'antigravity', 'conversations'), name => name.endsWith('.db'))),
  ]
  if (!files.length) return { ...base, ...summarizeDays(new Map(), now, { cacheWrite: null }), absent: true, note: 'no Antigravity conversations on this machine', limits }
  const days: DayParts = new Map()
  let unread = 0
  for (const file of files) {
    let stamp = ''
    try { const s = await fs.stat(file); const w = await fs.stat(`${file}-wal`).catch(() => null); stamp = `${s.size}:${s.mtimeMs}:${w ? `${w.size}:${w.mtimeMs}` : ''}` } catch { continue }
    let entry = agyCache.get(file)
    if (!entry || entry.stamp !== stamp) {
      const conv = readAgyConversation(file)
      if (!conv) { unread++; continue }
      entry = { stamp, days: agyDays([conv]) }
      agyCache.set(file, entry)
    }
    for (const [day, p] of entry.days) addDay(days, day, p)
  }
  const note = 'decoded from its database, which Google does not document: read fresh, read from cache and written (thinking included) are inferred; on the day of each call (the time of its first step); no cache-write figure'
  return { ...base, ...summarizeDays(days, now, { cacheWrite: null }), note: unread ? `${note}; ${unread} database(s) could not be read here (needs Node 22.13 or newer)` : note, limits }
}

// ── the summary ─────────────────────────────────────────────────────────────────

function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + by)
  return d.toISOString().slice(0, 10)
}

/** Today, the last 7 days and all time from per-day parts. */
export function summarizeDays(days: DayParts, now = new Date(), nulls: Partial<Parts> = {}): Pick<RuntimeUsage, 'today' | 'week' | 'allTime' | 'firstDay' | 'days'> {
  const today = localDay(now)
  const weekStart = shiftDay(today, -6)
  const zero = { ...ZERO_PARTS, ...nulls }
  let t: Parts = zero, w: Parts = zero, all: Parts = zero
  let firstDay: string | null = null
  for (const [day, p] of days) {
    all = addParts(all, p)
    if (day >= weekStart && day <= today) w = addParts(w, p)
    if (day === today) t = addParts(t, p)
    if (!firstDay || day < firstDay) firstDay = day
  }
  return { today: t, week: w, allTime: all, firstDay, days: Object.fromEntries(days) }
}

async function listFiles(dir: string, keep: (name: string) => boolean, out: string[] = []): Promise<string[]> {
  let entries: import('node:fs').Dirent[]
  try { entries = await fs.readdir(dir, { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) await listFiles(full, keep, out)
    else if (e.isFile() && keep(e.name)) out.push(full)
  }
  return out
}

// Codex files once read are kept by size (a session file only grows); Grok's log by size too.
const codexCache = new Map<string, { size: number; days: DayParts; limit: { at: number; windows: PlanWindow[] } | null }>()
let grokCache: { size: number; days: DayParts } | null = null

async function codexUsage(home: string, now: Date): Promise<RuntimeUsage> {
  const root = path.join(home, '.codex', 'sessions')
  const files = await listFiles(root, name => name.startsWith('rollout-') && name.endsWith('.jsonl'))
  const base = { runtime: 'codex' as const, label: 'Codex', source: 'its session logs (~/.codex/sessions)' }
  if (!files.length) return { ...base, ...summarizeDays(new Map(), now), absent: true, note: 'no Codex sessions on this machine' }
  const days: DayParts = new Map()
  let newest: { at: number; windows: PlanWindow[] } | null = null
  for (const file of files) {
    let size = 0
    try { size = (await fs.stat(file)).size } catch { continue }
    let entry = codexCache.get(file)
    if (!entry || entry.size !== size) {
      try { const text = await fs.readFile(file, 'utf8'); entry = { size, days: codexDays(text), limit: codexLimitFrom(text) } } catch { continue }
      codexCache.set(file, entry)
    }
    for (const [day, p] of entry.days) addDay(days, day, p)
    if (entry.limit && (!newest || entry.limit.at > newest.at)) newest = entry.limit
  }
  return { ...base, ...summarizeDays(days, now), note: 'read fresh = input minus its cached part; written includes reasoning', limits: codexLimits(newest, now.getTime()) }
}

/** Codex's plan limit from the newest reading in its session files: only windows still running, else said plainly why not. */
export function codexLimits(newest: { at: number; windows: PlanWindow[] } | null, now: number): PlanLimits {
  if (!newest) return { told: false, why: 'Allowance: Codex has not reported yet' }
  const windows = liveWindows(newest.windows, now)
  if (!windows.length) return { told: false, why: 'Allowance: reset since its last report' }
  return { told: true, windows, asOf: newest.at }
}

/** Grok writes no plan figure to any file (the short line is what the window says); `grok usage --json` needs its background service, which this reader never starts (Anorak, 7 Dec: files only). */
const GROK_LIMITS: PlanLimits = { told: false, why: "Allowance only in Grok's /usage" }

const grokSessionCache = new Map<string, { stamp: string; days: DayParts }>()

async function grokUsage(home: string, now: Date): Promise<RuntimeUsage> {
  // Its sessions' own counts first (every turn, cache writes included); the rotating log only where none is kept.
  const files = await listFiles(path.join(home, '.grok', 'sessions'), name => name === 'usage.json')
  if (files.length) {
    const days: DayParts = new Map()
    for (const file of files) {
      let stamp = ''
      try { const s = await fs.stat(file); stamp = `${s.size}:${s.mtimeMs}` } catch { continue }
      let entry = grokSessionCache.get(file)
      if (!entry || entry.stamp !== stamp) {
        try { entry = { stamp, days: grokSessionDays(await fs.readFile(file, 'utf8')) } } catch { continue }
        grokSessionCache.set(file, entry)
      }
      for (const [day, p] of entry.days) addDay(days, day, p)
    }
    return { runtime: 'grok', label: 'Grok', source: 'its sessions (~/.grok/sessions/*/usage.json)', ...summarizeDays(days, now), note: 'each turn on the day it ended; written includes reasoning', limits: GROK_LIMITS }
  }
  const file = path.join(home, '.grok', 'logs', 'unified.jsonl')
  const base = { runtime: 'grok' as const, label: 'Grok', source: 'its log (~/.grok/logs/unified.jsonl)' }
  let size = 0
  try { size = (await fs.stat(file)).size } catch {
    return { ...base, ...summarizeDays(new Map(), now, { cacheWrite: null }), absent: true, note: 'no Grok log on this machine' }
  }
  if (!grokCache || grokCache.size !== size) grokCache = { size, days: grokDays(await fs.readFile(file, 'utf8').catch(() => '')) }
  return { ...base, ...summarizeDays(grokCache.days, now, { cacheWrite: null }), note: 'Grok does not record cache writes (—); only as far back as its log goes', limits: GROK_LIMITS }
}

function hermesUsage(now: Date): RuntimeUsage {
  const db = path.join(hermesHome(), 'state.db')
  const base = { runtime: 'hermes' as const, label: 'Hermes', source: 'its state.db sessions' }
  if (!existsSync(db)) return { ...base, ...summarizeDays(new Map(), now), absent: true, note: 'no Hermes on this machine' }
  const rows = readHermesSessions(db)
  const nulls = { input: null, cacheWrite: null, cacheRead: null, output: null }
  if (!rows) return { ...base, ...summarizeDays(new Map(), now, nulls), note: 'its database could not be read here (needs Node 22.13 or newer)' }
  return { ...base, ...summarizeDays(hermesDays(rows), now), note: "on the day each session started; this PC's Hermes only" }
}

/** Codex, Grok, Hermes and Gemini (Antigravity) on this machine (Claude Code comes from claude-usage-index). */
export async function otherRuntimesUsage(now = new Date(), home = os.homedir()): Promise<RuntimeUsage[]> {
  return [await codexUsage(home, now), await grokUsage(home, now), hermesUsage(now), await geminiUsage(home, now)]
}

/** Claude Code's row, from its transcripts' summary (claude-usage-index), in the same shape as the others. */
export function claudeRuntime(s: { today: TokenCounts; week: TokenCounts; allTime: TokenCounts; firstDay: string | null }): RuntimeUsage {
  return {
    runtime: 'claude',
    label: 'Claude Code',
    source: 'its transcripts (~/.claude/projects: both accounts)',
    today: partsFrom(s.today),
    week: partsFrom(s.week),
    allTime: partsFrom(s.allTime),
    firstDay: s.firstDay,
  }
}
