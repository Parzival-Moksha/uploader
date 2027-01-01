// ░▒▓ WORK BOOK GUARD — the owner's work book must not be lost again ▓▒░
// On 24 Nov at 23:37 and 23:45 a test run wrote its own throwaway book over data/work-vow.local.json: the vow week, the
// record days and most of Tuesday were gone (Anorak, 25 Nov). From then on:
//   · under a test runner, the book is never written outside the system's temp folder (the test then fails loudly);
//   · the live book (data/work-vow.local.json) is written only by the page server (NEXT_RUNTIME) or by a process that
//     says so on purpose (OASIS_WORK_VOW_WRITER=1, e.g. the rebuild of lost days);
//   · a write that would drop a day the file already holds is refused and logged;
//   · a copy is kept every day and at each start of the page server, outside the repository, thirty kept.

import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { copyFileCrashSafe, writeFileCrashSafe } from './atomic-write'

type Env = Record<string, string | undefined>

export function liveBookPath(cwd = process.cwd()): string {
  return path.join(cwd, 'data', 'work-vow.local.json')
}

export function isTestRun(env: Env = process.env): boolean {
  return Boolean(env.VITEST || env.VITEST_WORKER_ID || env.JEST_WORKER_ID || env.NODE_ENV === 'test')
}

function inside(dir: string, target: string): boolean {
  const rel = path.relative(path.resolve(dir), path.resolve(target))
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/** Why this process may not write the book at `target`; null: it may. */
export function bookWriteRefusal(target: string, env: Env = process.env, cwd = process.cwd(), tmp = os.tmpdir()): string | null {
  if (isTestRun(env) && !inside(tmp, target)) return `a test run may not write the work book outside the temp folder (${target})`
  const live = path.resolve(target) === path.resolve(liveBookPath(cwd))
  if (live && !env.NEXT_RUNTIME && env.OASIS_WORK_VOW_WRITER !== '1') return `only the page server writes the live work book (${target}); set OASIS_WORK_VOW_WRITER=1 to write it on purpose`
  return null
}

/** Days in `before` that `after` would lose (a write that drops them is refused). */
export function droppedDays(before: { days?: Record<string, unknown> } | null, after: { days?: Record<string, unknown> }): string[] {
  if (!before?.days) return []
  return Object.keys(before.days).filter(date => !(date in (after.days || {})))
}

export function backupDir(env: Env = process.env): string {
  return env.OASIS_WORK_BACKUP_DIR || path.join(os.homedir(), 'oasis-backups', 'work-book')
}

const KEEP = 30
const holder = globalThis as unknown as { __oasisWorkBackupDay?: string; __oasisWorkBackupStart?: boolean }

function stamp(d = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`
}

/**
 * A copy of the live book before a write: at the first write of each day and at the first write after the page server
 * started. Only for the live book, never in a test. Never throws (a failed copy is logged; the write goes on).
 */
/**
 * The owner's private brain folder, if this machine has one that is a git repository: the folder above the missions
 * folder (Settings or OASIS_MISSIONS_DIR), or OASIS_WORK_GIT_BACKUP_DIR. Null on a machine without one
 * (the packaged Oasis never writes outside itself).
 */
export async function brainBackupDir(env: Env = process.env, missions?: string, cwd = process.cwd()): Promise<string | null> {
  if (env.OASIS_WORK_GIT_BACKUP_DIR) return env.OASIS_WORK_GIT_BACKUP_DIR
  if (!missions) return null
  const root = path.resolve(missions, '..', '..')
  // Never the Oasis's own folder: a packaged Oasis keeps its missions in <app>/data/missions, and a clone has a .git there
  // (Merge Goat, 25 Nov): the copy would land inside the newcomer's own repository.
  const same = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
  if (same(path.resolve(root), path.resolve(cwd))) return null
  try {
    await fs.access(path.join(root, '.git'))
    return path.join(root, 'data-backups', 'work-book')
  } catch {
    return null
  }
}

/**
 * One copy a day into the brain folder's git repository (the owner, 2026-11-25: "I thought we were using Git... so this is
 * like a backup"): work-vow.YYYY-MM-DD.json, refreshed at most once an hour so the day's file holds its latest state when
 * the folder is committed; thirty days kept. Never throws.
 */
export async function brainCopy(target: string, dir: string, now = new Date()): Promise<string | null> {
  try {
    const two = (n: number) => String(n).padStart(2, '0')
    const name = `work-vow.${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}.json`
    await fs.mkdir(dir, { recursive: true })
    await copyFileCrashSafe(target, path.join(dir, name))
    const copies = (await fs.readdir(dir)).filter(f => /^work-vow\.\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    for (const old of copies.slice(0, Math.max(0, copies.length - KEEP))) await fs.rm(path.join(dir, old), { force: true })
    return name
  } catch (error) {
    console.error(`[work book] copy into the brain folder failed: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

const brainHolder = globalThis as unknown as { __oasisWorkBrainCopyAt?: number }

export async function backupBeforeWrite(target: string, env: Env = process.env, cwd = process.cwd(), missions?: string): Promise<string | null> {
  if (isTestRun(env) || path.resolve(target) !== path.resolve(liveBookPath(cwd))) return null
  // Into the brain folder's git history, at most once an hour.
  if (!brainHolder.__oasisWorkBrainCopyAt || Date.now() - brainHolder.__oasisWorkBrainCopyAt >= 3600_000) {
    brainHolder.__oasisWorkBrainCopyAt = Date.now()
    const dir = await brainBackupDir(env, missions, cwd)
    if (dir) await brainCopy(target, dir)
  }
  const today = stamp().slice(0, 8)
  if (holder.__oasisWorkBackupStart && holder.__oasisWorkBackupDay === today) return null
  try {
    const dir = backupDir(env)
    await fs.mkdir(dir, { recursive: true })
    const name = `work-vow.${stamp()}${holder.__oasisWorkBackupStart ? '' : '.start'}.json`
    await copyFileCrashSafe(target, path.join(dir, name)).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error })
    holder.__oasisWorkBackupStart = true
    holder.__oasisWorkBackupDay = today
    const copies = (await fs.readdir(dir)).filter(f => /^work-vow\.\d{8}-\d{4}.*\.json$/.test(f)).sort()
    for (const old of copies.slice(0, Math.max(0, copies.length - KEEP))) await fs.rm(path.join(dir, old), { force: true })
    return name
  } catch (error) {
    console.error(`[work book] backup failed: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}

// ─── validation and read-only damage reporting (never modifies disk) ────────

export interface WorkBookRecoveryNote {
  id: string
  text: string
  tone: 'warn' | 'error'
  at: number
}

export interface OfficialWorkBookBackup {
  path: string
  dir: string
  name: string
  dateNum: number
  timeNum: number
  timeLabel: string
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const LOCAL_BACKUP_RE = /^work-vow\.(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(?:\.start)?\.json$/
const BRAIN_BACKUP_RE = /^work-vow\.(\d{4})-(\d{2})-(\d{2})\.json$/

/**
 * Validate raw JSON text as a work book: rejects blank files, NUL-zero files, cut JSON,
 * non-book shapes, and books whose `days` map contains invalid keys or non-object entries
 * that `parseWorkFile` would silently drop.
 */
export function parseValidWorkBookJson(text: string): Record<string, unknown> | null {
  const clean = text.replace(/^\uFEFF/, '').trim()
  if (!clean || clean.includes('\0')) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const rec = parsed as Record<string, unknown>
  if (!rec.days || typeof rec.days !== 'object' || Array.isArray(rec.days)) return null
  if (rec.v !== undefined && typeof rec.v !== 'number') return null
  for (const [date, day] of Object.entries(rec.days as Record<string, unknown>)) {
    if (!ISO_DATE_RE.test(date) || !day || typeof day !== 'object' || Array.isArray(day)) return null
  }
  return rec
}

/** Parse the date/time encoded in an official Oasis backup filename; null for any other file. */
export function parseOfficialBackupName(name: string): { dateNum: number; timeNum: number; timeLabel: string } | null {
  const local = LOCAL_BACKUP_RE.exec(name)
  if (local) {
    const [, y, m, d, hh, mm] = local
    return {
      dateNum: Number(`${y}${m}${d}`),
      timeNum: Number(`${hh}${mm}`),
      timeLabel: `${y}-${m}-${d} ${hh}:${mm}`,
    }
  }
  const brain = BRAIN_BACKUP_RE.exec(name)
  if (brain) {
    const [, y, m, d] = brain
    return {
      dateNum: Number(`${y}${m}${d}`),
      timeNum: -1,
      timeLabel: `${y}-${m}-${d}`,
    }
  }
  return null
}

/** List official work-book backups from both backup folders, sorted newest-first by filename date. */
export async function listOfficialWorkBookBackups(
  env: Env = process.env,
  missions?: string,
  cwd = process.cwd(),
): Promise<OfficialWorkBookBackup[]> {
  const dirs = new Set<string>()
  if (!isTestRun(env) || env.OASIS_WORK_BACKUP_DIR) {
    const primary = backupDir(env)
    if (primary) dirs.add(path.resolve(primary))
  }
  const brain = await brainBackupDir(env, missions, cwd)
  if (brain) dirs.add(path.resolve(brain))

  const out: OfficialWorkBookBackup[] = []
  for (const dir of dirs) {
    let entries: string[]
    try {
      entries = await fs.readdir(dir)
    } catch {
      continue
    }
    for (const name of entries) {
      const parsed = parseOfficialBackupName(name)
      if (!parsed) continue
      const full = path.join(dir, name)
      try {
        if ((await fs.stat(full)).isFile()) {
          out.push({ path: full, dir, name, ...parsed })
        }
      } catch {
        // Skip unreadable entry.
      }
    }
  }
  out.sort((a, b) => (b.dateNum - a.dateNum) || (b.timeNum - a.timeNum) || b.name.localeCompare(a.name))
  return out
}

/** Marker written beside `target` after a successful save so a missing book is only treated as
 *  damaged for a copy of the Oasis that actually had one (never for a fresh install sharing the
 *  machine's backup folders). */
export function bookKeptMarkerPath(target: string): string {
  return `${target}.kept`
}

/** True when this copy of the Oasis has previously saved a work book at `target`. */
export async function hasKeptBookMarker(target: string): Promise<boolean> {
  return fs.access(bookKeptMarkerPath(target)).then(() => true, () => false)
}

/** Ensure the `.kept` marker exists beside `target` after a valid save. Never fails the save. */
export async function ensureKeptBookMarker(target: string): Promise<void> {
  if (await hasKeptBookMarker(target)) return
  await writeFileCrashSafe(bookKeptMarkerPath(target), '1\n').catch(() => {})
}

/**
 * Inspect backup folders for a damaged or unexpectedly missing work book, changing NOTHING on disk.
 * Picks the newest VALID official backup purely by the date in its official filename.
 */
export async function diagnoseDamagedWorkBook(
  target: string,
  opts: { env?: Env; cwd?: string; missions?: string; now?: Date; missing?: boolean } = {},
): Promise<{ error: string; logLine: string; note: WorkBookRecoveryNote; backupPath: string | null }> {
  const env = opts.env ?? process.env
  const cwd = opts.cwd ?? process.cwd()
  const now = opts.now ?? new Date()
  const candidates = await listOfficialWorkBookBackups(env, opts.missions, cwd)

  let newestValid: OfficialWorkBookBackup | null = null
  for (const candidate of candidates) {
    try {
      const text = await fs.readFile(candidate.path, 'utf8')
      if (parseValidWorkBookJson(text)) {
        newestValid = candidate
        break
      }
    } catch {
      // Unreadable backup: check older ones.
    }
  }

  let fingerprint = opts.missing ? 'missing' : 'unreadable'
  if (!opts.missing) {
    try {
      const bytes = await fs.readFile(target)
      fingerprint = createHash('sha256').update(bytes).digest('hex').slice(0, 8)
    } catch {
      fingerprint = 'unreadable'
    }
  }

  const base = path.basename(target)
  const why = opts.missing ? 'missing after a prior save' : 'damaged'
  if (newestValid) {
    const text = `Your work book file is damaged, so Mindcraft can't save your time right now. The newest good backup is from ${newestValid.timeLabel}.`
    const logLine = `[work book] ${base} is ${why} (nothing changed on disk); newest valid backup: ${newestValid.path} (${newestValid.timeLabel}).`
    return {
      error: `Work book ${base} is ${why}; refusing to overwrite or start empty. Newest valid backup: ${newestValid.path}.`,
      logLine,
      note: { id: `work-book-damaged-${fingerprint}-${newestValid.name}`, text, tone: 'error', at: now.getTime() },
      backupPath: newestValid.path,
    }
  }

  const text = "Your work book file is damaged, so Mindcraft can't save your time right now. No good backup was found."
  const logLine = `[work book] ${base} is ${why} (nothing changed on disk); no valid official backup was found.`
  return {
    error: `Work book ${base} is ${why} and no valid backup was found; refusing to overwrite or start empty.`,
    logLine,
    note: { id: `work-book-damaged-${fingerprint}-none`, text, tone: 'error', at: now.getTime() },
    backupPath: null,
  }
}
