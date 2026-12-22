// ░▒▓ LEDGER STATS, SERVER SIDE — reads data/work-ledger/YYYY-MM-DD.jsonl with mtime+size cache ▓▒░
// Spec: C:/7c_oasis/docs/research/2026-12-07_mission-credit-ledger.md
//       C:/7c_oasis/docs/missions/mindcraft-stats-surface.md
//
// Calendar day files (`data/work-ledger/YYYY-MM-DD.jsonl`, written by mission-credit.js localDayOf)
// are parsed once and cached per file by (mtimeMs, size), then grouped by Mindcraft day (04:20 local
// boundary via `localDay`) so credits from 00:00..04:20 appear under Today (`snapshot.date`) and
// match HoursChart bars cleanly. Fixtures stay test-only unless explicitly opted in.

import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { isTestRun } from '../work-book-guard'
import { addDays, localOffsetMinutes } from './work-vow'
import {
  foldSiliconMissionAccounting,
  type SiliconMissionAccounting,
} from './silicon-accounting'
import {
  combineFoldedDays,
  foldDayLedger,
  LEDGER_REFRESH,
  MAX_LEDGER_END_MS,
  MIN_LEDGER_END_MS,
  mindcraftDayOfLine,
  parseLedgerJsonl,
  siliconNet,
  type LedgerDayStats,
  type LedgerLine,
  type LedgerRefreshInfo,
  type LedgerStatsBook,
} from './ledger-stats'

const DAY_FILE_RE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/

interface CachedLedgerFile {
  mtimeMs: number
  size: number
  /** Pre-grouped lines by Mindcraft day key (`YYYY-MM-DD`, 04:20 boundary). */
  byMindcraftDay: Map<string, LedgerLine[]>
}

export interface LedgerStatsResponse extends LedgerStatsBook {
  source: 'ledger' | 'fixture'
  refresh: LedgerRefreshInfo
  generatedAt: number
}

interface CachedSiliconRollup {
  signature: string
  result: Record<string, SiliconMissionAccounting>
}

// Renamed v2 cache key so Next.js dev hot reload never serves an older CachedDay shape.
const cacheHolder = globalThis as unknown as {
  __oasisLedgerFileCacheV2?: Map<string, CachedLedgerFile>
  __oasisSiliconRollupCacheV1?: Map<string, CachedSiliconRollup>
}

function fileCache(): Map<string, CachedLedgerFile> {
  if (!cacheHolder.__oasisLedgerFileCacheV2) cacheHolder.__oasisLedgerFileCacheV2 = new Map()
  return cacheHolder.__oasisLedgerFileCacheV2
}

function siliconRollupCache(): Map<string, CachedSiliconRollup> {
  if (!cacheHolder.__oasisSiliconRollupCacheV1) cacheHolder.__oasisSiliconRollupCacheV1 = new Map()
  return cacheHolder.__oasisSiliconRollupCacheV1
}

export function clearLedgerCache(): void {
  cacheHolder.__oasisLedgerFileCacheV2?.clear()
  cacheHolder.__oasisSiliconRollupCacheV1?.clear()
}

export function workLedgerDir(): string {
  return process.env.OASIS_WORK_LEDGER_DIR || path.join(process.cwd(), 'data', 'work-ledger')
}

export function fixtureLedgerDir(): string {
  return path.join(process.cwd(), 'src', 'lib', 'village', 'fixtures', 'work-ledger')
}

const OK_OWNER_STEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/

function insideDir(parent: string, target: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(target))
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/** Local calendar date (`YYYY-MM-DD`) matching `mission-credit.js localDayOf(ms)`. */
function localCalendarDay(ms: number, offsetMinutes = localOffsetMinutes(ms)): string {
  return new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 10)
}

export function ownerMissionStem(file: string | null | undefined): string | null {
  if (!file) return null
  const base = path.basename(file.trim()).replace(/\.md$/i, '')
  return OK_OWNER_STEM.test(base) ? base : null
}

export interface OwnerLedgerSpanInput {
  end: number
  seconds: number
  mission?: string | null
  rate: number
  mult?: number
  kind?: 'look' | 'voice'
}

/**
 * Append one `who: "owner"` Carbon credit span to `data/work-ledger/YYYY-MM-DD.jsonl` (local calendar day of `end`).
 * Never backfills past days, never throws into `/api/village/work`, and refuses writes outside `os.tmpdir()` under tests
 * or to the live ledger outside the page server (matching `work-book-guard.ts`).
 */
export async function appendOwnerLedgerSpan(
  span: OwnerLedgerSpanInput,
  options: { ledgerDir?: string; offsetMinutes?: number } = {},
): Promise<LedgerLine | null> {
  if (!Number.isFinite(span.seconds) || span.seconds <= 0) return null
  if (!Number.isFinite(span.end) || span.end < MIN_LEDGER_END_MS || span.end > MAX_LEDGER_END_MS) return null

  const dir = options.ledgerDir ?? workLedgerDir()
  if (isTestRun(process.env) && !insideDir(os.tmpdir(), dir)) return null
  const isLiveDefault = path.resolve(dir) === path.resolve(path.join(process.cwd(), 'data', 'work-ledger'))
  if (isLiveDefault && !process.env.NEXT_RUNTIME && process.env.OASIS_WORK_VOW_WRITER !== '1') return null

  const ms = Math.min(86_400_000, Math.round(span.seconds * 1000))
  const rate = Math.round(Math.max(0, Math.min(3, Number.isFinite(span.rate) ? span.rate : 1)) * 1000) / 1000
  const mult = Math.round(Math.max(1, Math.min(100, Number.isFinite(span.mult) ? (span.mult as number) : 1)) * 100) / 100
  const stem = ownerMissionStem(span.mission)
  const xp = Math.round((ms / 60_000) * rate * mult * 1000) / 1000

  const line: LedgerLine = {
    v: 1,
    end: Math.round(span.end),
    who: 'owner',
    name: 'Owner',
    runtime: null,
    kind: span.kind === 'voice' ? 'voice' : 'look',
    mission: stem,
    how: stem ? 'look' : 'none',
    ms,
    inferMs: 0,
    tokens: null,
    mult,
    valor: 1,
    rate,
    xp,
  }

  try {
    await fs.mkdir(dir, { recursive: true })
    const filePath = path.join(dir, `${localCalendarDay(line.end, options.offsetMinutes)}.jsonl`)
    await fs.appendFile(filePath, `${JSON.stringify(line)}\n`, 'utf8')
    return line
  } catch {
    return null
  }
}

async function listDayFiles(dir: string): Promise<Array<{ date: string; filePath: string }>> {
  let entries: string[]
  try {
    entries = await fs.readdir(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  return entries
    .map(name => {
      const match = DAY_FILE_RE.exec(name)
      return match ? { date: match[1], filePath: path.join(dir, name) } : null
    })
    .filter((item): item is { date: string; filePath: string } => item !== null)
    .sort((a, b) => b.date.localeCompare(a.date))
}

async function readCachedFile(filePath: string, offsetMinutes?: number): Promise<Map<string, LedgerLine[]> | null> {
  let stat
  try {
    stat = await fs.stat(filePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  const cacheKey = offsetMinutes === undefined ? filePath : `${filePath}@${offsetMinutes}`
  const cache = fileCache()
  const cached = cache.get(cacheKey)
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached.byMindcraftDay
  }
  const text = await fs.readFile(filePath, 'utf8')
  const lines = parseLedgerJsonl(text)
  const byMindcraftDay = new Map<string, LedgerLine[]>()
  for (const line of lines) {
    const dayKey = mindcraftDayOfLine(line.end, offsetMinutes)
    const bucket = byMindcraftDay.get(dayKey)
    if (bucket) bucket.push(line)
    else byMindcraftDay.set(dayKey, [line])
  }
  cache.set(cacheKey, { mtimeMs: stat.mtimeMs, size: stat.size, byMindcraftDay })
  return byMindcraftDay
}

/** Only two calendar files can contribute to the current 04:20 day. Reuse Stats' parsed day buckets. */
export async function readSiliconNet(now = Date.now(), ledgerDir = workLedgerDir(), offsetMinutes?: number) {
  const date = mindcraftDayOfLine(now, offsetMinutes)
  const lines: LedgerLine[] = []
  for (const day of [date, addDays(date, 1)]) {
    const groups = await readCachedFile(path.join(ledgerDir, day + '.jsonl'), offsetMinutes)
    const bucket = groups?.get(date)
    if (bucket) lines.push(...bucket)
  }
  return siliconNet(date, lines)
}

export interface ReadLedgerOptions {
  /** Maximum number of newest Mindcraft days to include (default 30). */
  limitDays?: number
  /** Return only a specific Mindcraft day (`YYYY-MM-DD`, 04:20 boundary) if provided. */
  day?: string
  /** Filter hourly buckets to a specific `YYYY-MM-DDTHH` local clock hour if provided. */
  hour?: string
  /** Override ledger directory (primarily for tests). */
  ledgerDir?: string
  /** Allow fallback to sample fixture (tests only; default false so real view never shows sample numbers). */
  allowFixtureFallback?: boolean
  /** Optional UTC offset in minutes for deterministic Mindcraft-day & hour tests. */
  offsetMinutes?: number
}

/** Actual agent work in the last48h, read once for a mission list. Owner look/voice never makes an agent active. */
export async function readRecentMissionWork(now = Date.now(), ledgerDir = workLedgerDir(), ambiguousBareStems: ReadonlySet<string> = new Set()): Promise<Record<string, number>> {
  const firstDay = new Date(now - 72 * 3600_000).toISOString().slice(0, 10)
  const lastDay = new Date(now + 24 * 3600_000).toISOString().slice(0, 10)
  const files = (await listDayFiles(ledgerDir)).filter(file => file.date >= firstDay && file.date <= lastDay)
  const out: Record<string, number> = Object.create(null)
  for (const file of files) {
    const groups = await readCachedFile(file.filePath)
    if (!groups) continue
    for (const lines of groups.values()) for (const line of lines) {
      if (!line.mission || line.who.toLowerCase() === 'owner' || !['turn', 'helper', 'machine'].includes(line.kind) || !(line.ms > 0) || line.end > now || now - line.end > 48 * 3600_000 || line.mission.startsWith('carbon:')) continue
      const name = line.mission.replace(/^silicon:/, '').replace(/\.md$/i, '')
      // Older ledgers stored only the stem. A same-named Carbon mission makes that credit ambiguous.
      if (!line.mission.startsWith('silicon:') && ambiguousBareStems.has(name.toLowerCase())) continue
      out[name] = Math.max(out[name] || 0, line.end)
    }
  }
  return out
}

/**
 * Cumulative Silicon mission accounting across all ledger day files in `ledgerDir`.
 * Caches both parsed files and the folded per-mission map keyed on (file mtime+size, Carbon stems),
 * excludes owner/Carbon/ambiguous bare-stem spans, and keeps machine time separate from agent work.
 */
export async function readSiliconMissionAccounting(
  ledgerDir = workLedgerDir(),
  ambiguousBareStems: ReadonlySet<string> = new Set(),
): Promise<Record<string, SiliconMissionAccounting>> {
  const files = await listDayFiles(ledgerDir)
  const fileSigParts: string[] = []
  const presentFiles: string[] = []
  for (const file of files) {
    let stat
    try {
      stat = await fs.stat(file.filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw error
    }
    presentFiles.push(file.filePath)
    fileSigParts.push(`${file.date}:${stat.mtimeMs}:${stat.size}`)
  }
  const stemSig = ambiguousBareStems.size > 0 ? Array.from(ambiguousBareStems).sort().join('\0') : ''
  const signature = `${fileSigParts.join(';')}\n${stemSig}`
  const cacheKey = path.resolve(ledgerDir)
  const cache = siliconRollupCache()
  const cached = cache.get(cacheKey)
  if (cached && cached.signature === signature) {
    return cached.result
  }

  const allLines: LedgerLine[] = []
  for (const filePath of presentFiles) {
    const groups = await readCachedFile(filePath)
    if (!groups) continue
    for (const lines of groups.values()) {
      for (const line of lines) allLines.push(line)
    }
  }
  const result = foldSiliconMissionAccounting(allLines, ambiguousBareStems)
  if (cache.size >= 32) cache.clear()
  cache.set(cacheKey, { signature, result })
  return result
}

export async function readLedgerStats(options: ReadLedgerOptions = {}): Promise<LedgerStatsResponse> {
  const limitDays = typeof options.limitDays === 'number' && options.limitDays > 0 ? Math.min(365, Math.trunc(options.limitDays)) : 30
  const allowFixture = options.allowFixtureFallback === true
  const primaryDir = options.ledgerDir ?? workLedgerDir()

  let source: 'ledger' | 'fixture' = 'ledger'
  let files = await listDayFiles(primaryDir)
  if (files.length === 0 && allowFixture) {
    source = 'fixture'
    files = await listDayFiles(fixtureLedgerDir())
  }

  // Because a Mindcraft day runs 04:20 -> 04:20 local time, lines between 00:00 and 04:20 live in
  // the next calendar day's file (`addDays(day, 1).jsonl`). Include both calendar neighbors when
  // filtering by a single day or hour, and read one extra calendar file when slicing by limitDays.
  let selectedFiles = files
  if (options.day) {
    const nextCalendarDay = addDays(options.day, 1)
    selectedFiles = files.filter(f => f.date === options.day || f.date === nextCalendarDay)
  } else if (options.hour) {
    const calDay = options.hour.slice(0, 10)
    const prevCalDay = addDays(calDay, -1)
    const nextCalDay = addDays(calDay, 1)
    selectedFiles = files.filter(f => f.date === calDay || f.date === prevCalDay || f.date === nextCalDay)
  } else {
    selectedFiles = files.slice(0, limitDays + 1)
  }

  const byMindcraftDay = new Map<string, LedgerLine[]>()
  for (const item of selectedFiles) {
    const grouped = await readCachedFile(item.filePath, options.offsetMinutes)
    if (!grouped) continue
    for (const [dayKey, dayLines] of grouped) {
      if (options.day && dayKey !== options.day) continue
      const existing = byMindcraftDay.get(dayKey)
      if (existing) existing.push(...dayLines)
      else byMindcraftDay.set(dayKey, [...dayLines])
    }
  }

  const orderedDayKeys = Array.from(byMindcraftDay.keys())
    .sort((a, b) => b.localeCompare(a))
    .slice(0, options.day ? 1 : options.hour ? byMindcraftDay.size : limitDays)

  const folded: LedgerDayStats[] = orderedDayKeys.map(dayKey =>
    foldDayLedger(dayKey, byMindcraftDay.get(dayKey) || [], options.offsetMinutes),
  )

  const combined = combineFoldedDays(folded)
  if (options.hour) {
    const matchedHours = combined.hours.filter(h => h.hour === options.hour)
    return {
      source,
      refresh: LEDGER_REFRESH,
      generatedAt: Date.now(),
      ...combined,
      hours: matchedHours,
    }
  }

  return {
    source,
    refresh: LEDGER_REFRESH,
    generatedAt: Date.now(),
    ...combined,
  }
}
