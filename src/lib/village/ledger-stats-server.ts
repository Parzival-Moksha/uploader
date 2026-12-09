// ░▒▓ LEDGER STATS, SERVER SIDE — reads data/work-ledger/YYYY-MM-DD.jsonl with mtime+size cache ▓▒░
// Spec: C:/7c_oasis/docs/research/2026-12-07_mission-credit-ledger.md
//       C:/7c_oasis/docs/missions/mindcraft-stats-surface.md
//
// Calendar day files (`data/work-ledger/YYYY-MM-DD.jsonl`, written by mission-credit.js localDayOf)
// are parsed once and cached per file by (mtimeMs, size), then grouped by Mindcraft day (04:20 local
// boundary via `localDay`) so credits from 00:00..04:20 appear under Today (`snapshot.date`) and
// match HoursChart bars cleanly. Fixtures stay test-only unless explicitly opted in.

import { promises as fs } from 'node:fs'
import path from 'node:path'

import { addDays } from './work-vow'
import {
  combineFoldedDays,
  foldDayLedger,
  LEDGER_REFRESH,
  mindcraftDayOfLine,
  parseLedgerJsonl,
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

// Renamed v2 cache key so Next.js dev hot reload never serves an older CachedDay shape.
const cacheHolder = globalThis as unknown as { __oasisLedgerFileCacheV2?: Map<string, CachedLedgerFile> }

function fileCache(): Map<string, CachedLedgerFile> {
  if (!cacheHolder.__oasisLedgerFileCacheV2) cacheHolder.__oasisLedgerFileCacheV2 = new Map()
  return cacheHolder.__oasisLedgerFileCacheV2
}

export function clearLedgerCache(): void {
  cacheHolder.__oasisLedgerFileCacheV2?.clear()
}

export function workLedgerDir(): string {
  return process.env.OASIS_WORK_LEDGER_DIR || path.join(process.cwd(), 'data', 'work-ledger')
}

export function fixtureLedgerDir(): string {
  return path.join(process.cwd(), 'src', 'lib', 'village', 'fixtures', 'work-ledger')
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
