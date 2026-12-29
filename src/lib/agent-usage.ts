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
// This file only counts; the files are read by lib/agent-usage-reader.ts, in pieces and from where the last read stopped.
// Server-side only. Days run 04:20 to 04:20 like the rest (claude-usage-index localDay).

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
  /** Its first count is still running: how many of its files are read. Its numbers are not known yet, so none is shown. */
  counting?: { done: number; total: number }
  /** Files of it that could not be read here: what they told before still counts, what is new in them is missing. */
  unread?: number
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

export type DayParts = Map<string, Parts>
export function addDay(days: DayParts, day: string, p: Parts): void { days.set(day, addParts(days.get(day) || { ...ZERO_PARTS, ...nullsOf(p) }, p)) }
const nullsOf = (p: Parts): Partial<Parts> => Object.fromEntries(Object.entries(p).filter(([, v]) => v === null)) as Partial<Parts>

// ── Codex ───────────────────────────────────────────────────────────────────────

interface CodexTotals { input: number; cached: number; cacheWrite: number; output: number }
/** What one Codex session file told so far: its last total (the next event counts by its growth), its days, its newest limit. */
export interface CodexCount { last: CodexTotals; days: DayParts; limit: { at: number; windows: PlanWindow[] } | null }
export const newCodexCount = (): CodexCount => ({ last: { input: 0, cached: 0, cacheWrite: 0, output: 0 }, days: new Map(), limit: null })
/** The lines of a Codex session file that count. */
export const CODEX_MARK = '"token_count"'

type CodexLimits = Record<string, { used_percent?: unknown; window_minutes?: unknown; resets_at?: unknown } | null>

/** One line of a Codex session file, added to what the file told so far. */
export function codexLine(count: CodexCount, line: string): void {
  if (!line.includes(CODEX_MARK)) return
  let e: { timestamp?: string; payload?: { type?: string; rate_limits?: CodexLimits | null; info?: { total_token_usage?: Record<string, unknown>; last_token_usage?: Record<string, unknown> } | null } }
  try { e = JSON.parse(line) } catch { return }
  if (e.payload?.type !== 'token_count' || !e.timestamp) return
  const at = new Date(e.timestamp)
  if (Number.isNaN(at.getTime())) return
  if (e.payload.rate_limits) codexLimit(count, at.getTime(), e.payload.rate_limits)
  const t = e.payload.info?.total_token_usage
  if (!t) return
  const prev = count.last
  const now = { input: n(t.input_tokens), cached: n(t.cached_input_tokens), cacheWrite: n(t.cache_write_input_tokens), output: n(t.output_tokens) }
  // A total that went down is a new count in the same file (a resumed session restarts it): this event's own turn.
  const grew = now.input >= prev.input && now.output >= prev.output
  const last = e.payload.info?.last_token_usage || {}
  const d = grew
    ? { input: now.input - prev.input, cached: now.cached - prev.cached, cacheWrite: now.cacheWrite - prev.cacheWrite, output: now.output - prev.output }
    : { input: n(last.input_tokens), cached: n(last.cached_input_tokens), cacheWrite: n(last.cache_write_input_tokens), output: n(last.output_tokens) }
  count.last = now
  if (!d.input && !d.output && !d.cacheWrite) return
  const cached = Math.min(Math.max(0, d.cached), Math.max(0, d.input))
  addDay(count.days, localDay(at), { input: Math.max(0, d.input) - cached, cacheRead: cached, cacheWrite: Math.max(0, d.cacheWrite), output: Math.max(0, d.output) })
}

/** The newest rate_limits Codex wrote in one session file: its windows and when it wrote them. */
function codexLimit(count: CodexCount, at: number, limits: CodexLimits): void {
  if (count.limit && at < count.limit.at) return
  const windows: PlanWindow[] = []
  for (const key of ['primary', 'secondary']) {
    const w = limits[key]
    if (!w || typeof w.used_percent !== 'number' || !Number.isFinite(w.used_percent)) continue
    const resets = typeof w.resets_at === 'number' && w.resets_at > 0 ? w.resets_at * 1000 : null
    windows.push({ label: windowLabel(w.window_minutes), percent: Math.max(0, Math.min(100, Math.round(w.used_percent))), resetsAt: resets })
  }
  if (windows.length) count.limit = { at, windows }
}

/** One Codex session file's lines -> its parts per day, from the growth of total_token_usage between events, and its limit. */
export function codexCount(text: string): CodexCount {
  const count = newCodexCount()
  for (const line of text.split('\n')) codexLine(count, line)
  return count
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

/** A window whose reset time has passed no longer holds: Codex's last reading is from before it, so its percent is not the plan's now (dropped, not shown as a stale number). */
export function liveWindows(windows: PlanWindow[], now: number): PlanWindow[] {
  return windows.filter(w => w.resetsAt === null || w.resetsAt > now)
}

// ── Grok Build ──────────────────────────────────────────────────────────────────

/** The lines of Grok's log that count. */
export const GROK_MARK = 'inference_done'

/** One line of Grok's unified log: one inference_done line per model call, each counted once (no cache-write figure). */
export function grokLine(days: DayParts, seen: Set<string>, line: string): void {
  if (!line.includes(GROK_MARK) || !line.includes('prompt_tokens')) return
  let e: { ts?: string; sid?: string; msg?: string; ctx?: Record<string, unknown> }
  try { e = JSON.parse(line) } catch { return }
  if (!e.msg?.endsWith('inference_done') || !e.ctx || !e.ts) return
  const key = `${e.sid}|${e.ctx.loop_index}|${e.ts}`
  if (seen.has(key)) return
  seen.add(key)
  const at = new Date(e.ts)
  if (Number.isNaN(at.getTime())) return
  const prompt = n(e.ctx.prompt_tokens)
  const cached = Math.min(n(e.ctx.cached_prompt_tokens), prompt)
  addDay(days, localDay(at), { input: prompt - cached, cacheRead: cached, cacheWrite: null, output: n(e.ctx.completion_tokens) })
}

/** Grok's unified log -> its parts per day. */
export function grokDays(text: string, days: DayParts = new Map()): DayParts {
  const seen = new Set<string>()
  for (const line of text.split('\n')) grokLine(days, seen, line)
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

/** Codex's plan limit from the newest reading in its session files: only windows still running, else said plainly why not. */
export function codexLimits(newest: { at: number; windows: PlanWindow[] } | null, now: number): PlanLimits {
  if (!newest) return { told: false, why: 'Allowance: Codex has not reported yet' }
  const windows = liveWindows(newest.windows, now)
  if (!windows.length) return { told: false, why: 'Allowance: reset since its last report' }
  return { told: true, windows, asOf: newest.at }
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
