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
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'

import { localDay, type TokenCounts } from './claude-usage-index'

/** A part a runtime does not record is null. */
export interface Parts { input: number | null; cacheWrite: number | null; cacheRead: number | null; output: number | null }
export const ZERO_PARTS: Parts = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }

export type RuntimeKey = 'claude' | 'codex' | 'grok' | 'hermes'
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

/** Hermes's sessions, read-only (Node's own SQLite, Node 22.13+); null when this Node or this machine cannot. */
function readHermesSessions(dbFile: string): HermesSessionRow[] | null {
  if (!existsSync(dbFile)) return null
  try {
    // Loaded at run time so the page build never bundles it (node:sqlite is a Node 22 built-in).
    const req = createRequire(path.join(process.cwd(), 'package.json'))
    const { DatabaseSync } = req('node:sqlite') as { DatabaseSync: new (file: string, options?: { readOnly?: boolean }) => { prepare: (sql: string) => { all: () => unknown[] }; close: () => void } }
    const db = new DatabaseSync(dbFile, { readOnly: true })
    try {
      return db.prepare('SELECT started_at, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens FROM sessions').all() as HermesSessionRow[]
    } finally { db.close() }
  } catch {
    return null
  }
}

// ── the summary ─────────────────────────────────────────────────────────────────

function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + by)
  return d.toISOString().slice(0, 10)
}

/** Today, the last 7 days and all time from per-day parts. */
export function summarizeDays(days: DayParts, now = new Date(), nulls: Partial<Parts> = {}): Pick<RuntimeUsage, 'today' | 'week' | 'allTime' | 'firstDay'> {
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
  return { today: t, week: w, allTime: all, firstDay }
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
const codexCache = new Map<string, { size: number; days: DayParts }>()
let grokCache: { size: number; days: DayParts } | null = null

async function codexUsage(home: string, now: Date): Promise<RuntimeUsage> {
  const root = path.join(home, '.codex', 'sessions')
  const files = await listFiles(root, name => name.startsWith('rollout-') && name.endsWith('.jsonl'))
  const base = { runtime: 'codex' as const, label: 'Codex', source: 'its session logs (~/.codex/sessions)' }
  if (!files.length) return { ...base, ...summarizeDays(new Map(), now), absent: true, note: 'no Codex sessions on this machine' }
  const days: DayParts = new Map()
  for (const file of files) {
    let size = 0
    try { size = (await fs.stat(file)).size } catch { continue }
    let entry = codexCache.get(file)
    if (!entry || entry.size !== size) {
      try { entry = { size, days: codexDays(await fs.readFile(file, 'utf8')) } } catch { continue }
      codexCache.set(file, entry)
    }
    for (const [day, p] of entry.days) addDay(days, day, p)
  }
  return { ...base, ...summarizeDays(days, now), note: 'read fresh = input minus its cached part; written includes reasoning' }
}

async function grokUsage(home: string, now: Date): Promise<RuntimeUsage> {
  const file = path.join(home, '.grok', 'logs', 'unified.jsonl')
  const base = { runtime: 'grok' as const, label: 'Grok', source: 'its log (~/.grok/logs/unified.jsonl)' }
  let size = 0
  try { size = (await fs.stat(file)).size } catch {
    return { ...base, ...summarizeDays(new Map(), now, { cacheWrite: null }), absent: true, note: 'no Grok log on this machine' }
  }
  if (!grokCache || grokCache.size !== size) grokCache = { size, days: grokDays(await fs.readFile(file, 'utf8').catch(() => '')) }
  return { ...base, ...summarizeDays(grokCache.days, now, { cacheWrite: null }), note: 'Grok does not record cache writes (—); only as far back as its log goes' }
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

/** Codex, Grok and Hermes on this machine (Claude Code comes from claude-usage-index). */
export async function otherRuntimesUsage(now = new Date(), home = os.homedir()): Promise<RuntimeUsage[]> {
  return [await codexUsage(home, now), await grokUsage(home, now), hermesUsage(now)]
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
