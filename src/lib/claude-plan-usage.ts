// ░▒▓ CLAUDE PLAN USAGE — the plan limits Claude Code's /usage shows, for the Profile ▓▒░
// `claude -p /usage` answers locally at no cost (a synthetic reply, total_cost_usd 0) with the same lines as the
// app's usage page: "Current week (all models): 46% used · resets Nov 20, 7:59am (Europe/Budapest)", one per
// window it tracks (the 5-hour session, the week, the week per model such as Fable). The account is the one that
// CLI is logged into: oauthAccount in its config (~/.claude.json, or $CLAUDE_CONFIG_DIR/.claude.json), the
// same login the village's agents run with unless the engine was started with another CLAUDE_CONFIG_DIR.
// Server-side only; the route is local only.

import { spawn } from 'child_process'
import { createHash } from 'crypto'
import { promises as fs } from 'fs'
import os from 'os'
import path from 'path'

import { resolveClaudeCli } from './claude-bin'
import { buildClaudeCliEnv } from './claude-cli-env'

/** Quiet-hour `claude -p /usage` takes ~7.5 s, but under heavy agent/build load a normal answer can take 20 s+; keep 45 s on the server so late answers still land. */
export const PLAN_USAGE_TIMEOUT_MS = 45_000
export const PLAN_CACHE_FILENAME = 'claude-plan-limits.local.json'

export interface PlanWindow {
  /** As the CLI says it: "week (all models)", "week (Fable)", "session". */
  key: string
  /** For the panel: "Week · all models", "Week · Fable", "Session (5 h)". */
  label: string
  percent: number
  /** As the CLI says it, in the owner's time zone: "Nov 20, 7:59am". */
  resetsText: string | null
  timeZone: string | null
  /** When it resets (ms), or null when the text can't be read. */
  resetsAt: number | null
  /** When this reading was actually taken (ms), preserved across reloads and failed refreshes. */
  sampledAt?: number
}

export interface PlanAccount {
  email: string | null
  name: string | null
  plan: string | null
  organization: string | null
  /** Where this login lives (the CLI's config folder). */
  configDir: string
}

export interface PlanUsage {
  ok: boolean
  account: PlanAccount | null
  windows: PlanWindow[]
  /** The CLI runs on the subscription (not an API key). */
  subscription: boolean | null
  checkedAt: number
  /** True when served from disk cache before a live CLI refresh has completed. */
  cached?: boolean
  error?: string
  /** His other Claude accounts with a login of their own (the engine's accounts file), each asked the same way
   *  (the owner, 2 Dec: "I'm only seeing the plan limits for my Gmail Claude Code"). */
  others?: PlanUsage[]
}

/** Disk cache shape in data/claude-plan-limits.local.json: percentages and reset times only — never names, addresses or folders. */
export interface SavedPlanWindow {
  key: string
  label: string
  percent: number
  resetsAt: number | null
  resetsText: string | null
  timeZone: string | null
}

export interface SavedPlanEntry {
  savedAt: number
  windows: SavedPlanWindow[]
}

export interface SavedPlanCacheFile {
  version: 1
  entries: Record<string, SavedPlanEntry>
}

export function defaultPlanCachePath(cwd = process.cwd()): string {
  return path.join(cwd, 'data', PLAN_CACHE_FILENAME)
}

/** One-way opaque slot id keyed strictly by login email so unidentified readings are never saved under a folder-only slot. */
export function planCacheSlotKey(account: PlanAccount | null): string | null {
  const email = account?.email?.trim().toLowerCase()
  if (!email) return null
  return createHash('sha256').update(`oasis-plan-v1:email:${email}`).digest('hex').slice(0, 16)
}

function accountEmailKey(account: PlanAccount | null | undefined): string | null {
  const email = account?.email?.trim().toLowerCase()
  return email || null
}

function pruneExpiredWindows(windows: readonly PlanWindow[], now: number): PlanWindow[] {
  return windows.filter(w => w.resetsAt === null || w.resetsAt > now)
}

export function sanitizeWindowsForDisk(windows: readonly PlanWindow[], now = Date.now()): SavedPlanWindow[] {
  const out: SavedPlanWindow[] = []
  for (const w of windows) {
    if (!Number.isFinite(w.percent)) continue
    const resetsAt = typeof w.resetsAt === 'number' && Number.isFinite(w.resetsAt) ? w.resetsAt : null
    if (resetsAt !== null && resetsAt <= now) continue
    out.push({
      key: String(w.key || ''),
      label: String(w.label || ''),
      percent: Math.max(0, Math.min(100, Number(w.percent))),
      resetsAt,
      resetsText: typeof w.resetsText === 'string' && w.resetsText.trim() ? w.resetsText.trim() : null,
      timeZone: typeof w.timeZone === 'string' && w.timeZone.trim() ? w.timeZone.trim() : null,
    })
  }
  return out
}

export async function readSavedPlanCache(cacheFile = defaultPlanCachePath()): Promise<SavedPlanCacheFile> {
  try {
    const raw = JSON.parse(await fs.readFile(cacheFile, 'utf8')) as Partial<SavedPlanCacheFile>
    if (raw?.version !== 1 || !raw.entries || typeof raw.entries !== 'object') return { version: 1, entries: {} }
    const entries: Record<string, SavedPlanEntry> = {}
    for (const [slot, val] of Object.entries(raw.entries)) {
      if (!val || typeof val !== 'object' || typeof val.savedAt !== 'number' || !Array.isArray(val.windows)) continue
      entries[slot] = { savedAt: val.savedAt, windows: sanitizeWindowsForDisk(val.windows, 0) }
    }
    return { version: 1, entries }
  } catch {
    return { version: 1, entries: {} }
  }
}

export async function writeSavedPlanCache(entries: Record<string, SavedPlanEntry>, cacheFile = defaultPlanCachePath()): Promise<void> {
  const clean: Record<string, SavedPlanEntry> = {}
  const now = Date.now()
  for (const [slot, val] of Object.entries(entries)) {
    const windows = sanitizeWindowsForDisk(val.windows, now)
    if (!windows.length || !Number.isFinite(val.savedAt)) continue
    clean[slot] = { savedAt: val.savedAt, windows }
  }
  const payload: SavedPlanCacheFile = { version: 1, entries: clean }
  try {
    await fs.mkdir(path.dirname(cacheFile), { recursive: true })
    const tmp = `${cacheFile}.${process.pid}.${Date.now()}.tmp`
    await fs.writeFile(tmp, JSON.stringify(payload, null, 2), 'utf8')
    await fs.rename(tmp, cacheFile)
  } catch {
    // Disk cache is best-effort; never fail /api/claude-plan if data/ is read-only.
  }
}

function hydrateSavedWindows(entry: SavedPlanEntry | undefined, now: number): { windows: PlanWindow[]; savedAt: number } | null {
  if (!entry || !Number.isFinite(entry.savedAt)) return null
  const windows = sanitizeWindowsForDisk(entry.windows, now).map(w => ({ ...w, sampledAt: entry.savedAt }))
  if (!windows.length) return null
  return { windows, savedAt: entry.savedAt }
}

// The separator is a middle dot, which a wrong code page turns into "Â·": one to three non-word characters.
const LINE = /^Current ([^:\n]+):\s*(\d+(?:\.\d+)?)% used(?:\s*[^\s\w]{1,3}\s*resets\s+([^(\n]+?))?(?:\s*\(([^)\n]+)\))?\s*$/gm
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

export function windowLabel(key: string): string {
  const k = key.trim()
  const week = /^week\s*\((.+)\)$/i.exec(k)
  if (week) return `Week · ${week[1].trim()}`
  if (/^week$/i.test(k)) return 'Week'
  if (/session/i.test(k)) return 'Session (5 h)'
  return k.charAt(0).toUpperCase() + k.slice(1)
}

/** "Nov 20, 7:59am" or "3pm" (today) in local time -> ms, or null. */
export function parseResetsText(text: string | null, now = new Date()): number | null {
  if (!text) return null
  const t = text.trim().toLowerCase()
  const full = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm))?$/.exec(t)
  const timeOnly = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/.exec(t)
  let month: number
  let day: number
  let hour = 0
  let minute = 0
  let ampm: string | undefined
  if (full) {
    month = MONTHS.indexOf(full[1])
    day = Number(full[2])
    if (full[3]) { hour = Number(full[3]); minute = Number(full[4] || 0); ampm = full[5] }
  } else if (timeOnly) {
    month = now.getMonth()
    day = now.getDate()
    hour = Number(timeOnly[1]); minute = Number(timeOnly[2] || 0); ampm = timeOnly[3]
  } else {
    return null
  }
  if (month < 0) return null
  if (ampm) hour = (hour % 12) + (ampm === 'pm' ? 12 : 0)
  let at = new Date(now.getFullYear(), month, day, hour, minute).getTime()
  // "Jan 3" seen in December is next year; a time-only reset already past today is tomorrow.
  if (at < now.getTime() - 86_400_000) at = full ? new Date(now.getFullYear() + 1, month, day, hour, minute).getTime() : at + 86_400_000
  else if (!full && at < now.getTime()) at += 86_400_000
  return at
}

export function parsePlanUsage(text: string, now = new Date()): { windows: PlanWindow[]; subscription: boolean | null } {
  const windows: PlanWindow[] = []
  for (const m of text.matchAll(LINE)) {
    const resetsText = m[3]?.trim() || null
    windows.push({ key: m[1].trim(), label: windowLabel(m[1]), percent: Number(m[2]), resetsText, timeZone: m[4]?.trim() || null, resetsAt: parseResetsText(resetsText, now) })
  }
  const subscription = /using your subscription/i.test(text) ? true : /api key|console/i.test(text) ? false : null
  return { windows, subscription }
}

export async function readPlanAccount(env: NodeJS.ProcessEnv = process.env): Promise<PlanAccount | null> {
  const configDir = env.CLAUDE_CONFIG_DIR?.trim() || os.homedir()
  const file = env.CLAUDE_CONFIG_DIR?.trim() ? path.join(configDir, '.claude.json') : path.join(os.homedir(), '.claude.json')
  try {
    const config = JSON.parse(await fs.readFile(file, 'utf8')) as { oauthAccount?: Record<string, unknown> }
    const a = config.oauthAccount || {}
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
    return { email: str(a.emailAddress), name: str(a.displayName) || str(a.fullName), plan: str(a.planDisplayName), organization: str(a.organizationName), configDir: env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), '.claude') }
  } catch {
    return null
  }
}

/**
 * The config folders of his other Claude accounts (the agent engine's data/claude-accounts.local.json: an account
 * with a full login of its own has a configDir), the default one left out. Only the folders are read, never a token.
 */
export function parseAccountDirs(raw: string, defaultDir: string): string[] {
  let data: unknown
  try { data = JSON.parse(raw) } catch { return [] }
  const list = Array.isArray(data) ? data : data && typeof data === 'object' ? ((data as { accounts?: unknown }).accounts ?? Object.values(data as object)) : []
  const entries = Array.isArray(list) ? list : list && typeof list === 'object' ? Object.values(list as object) : []
  const norm = (d: string) => path.resolve(d).toLowerCase()
  const out: string[] = []
  for (const e of entries) {
    const dir = e && typeof e === 'object' ? (e as { configDir?: unknown }).configDir : null
    if (typeof dir !== 'string' || !dir.trim()) continue
    if (norm(dir) === norm(defaultDir) || out.some(d => norm(d) === norm(dir))) continue
    out.push(dir.trim())
  }
  return out
}

async function otherAccountDirs(): Promise<string[]> {
  const defaultDir = process.env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), '.claude')
  try {
    return parseAccountDirs(await fs.readFile(path.join(process.cwd(), 'data', 'claude-accounts.local.json'), 'utf8'), defaultDir)
  } catch {
    return []
  }
}

function runUsageCommand(timeoutMs = PLAN_USAGE_TIMEOUT_MS, configDir?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const cli = resolveClaudeCli()
    const child = spawn(cli.command, [...cli.prefixArgs, '-p', '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--max-turns', '1'], {
      cwd: os.tmpdir(),
      shell: cli.shell,
      env: buildClaudeCliEnv(configDir ? ({ CLAUDE_CONFIG_DIR: configDir } as unknown as NodeJS.ProcessEnv) : undefined),
      windowsHide: true,
    })
    let out = ''
    let err = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error('Claude could not be reached')) }, timeoutMs)
    child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8') })
    child.stderr.on('data', (chunk: Buffer) => { err = (err + chunk.toString('utf8')).slice(-1000) })
    child.on('error', error => { clearTimeout(timer); reject(error) })
    child.on('close', () => {
      clearTimeout(timer)
      try {
        const data = JSON.parse(out.trim().split('\n').pop() || '{}') as { result?: string; is_error?: boolean }
        if (data.is_error || typeof data.result !== 'string') return reject(new Error(String(data.result || err.trim().split('\n').pop() || 'Claude could not be reached')))
        resolve(data.result)
      } catch {
        reject(new Error(err.trim().split('\n').pop() || 'Claude could not be reached'))
      }
    })
    child.stdin.end('/usage')
  })
}

let cached: PlanUsage | null = null
let pending: { key: string; promise: Promise<PlanUsage> } | null = null
const CACHE_MS = 60_000

interface LoginSet {
  dirs: string[]
  mainAccount: PlanAccount | null
  otherAccounts: Array<PlanAccount | null>
  key: string
}

function loginSetKey(main: PlanAccount | null, others: readonly (PlanAccount | null)[]): string {
  return [main, ...others]
    .map(a => `${a?.configDir?.trim().toLowerCase() || ''}=${accountEmailKey(a) || ''}`)
    .join('|')
}

async function readCurrentLoginSet(): Promise<LoginSet> {
  const dirs = await otherAccountDirs()
  const [mainAccount, ...otherAccounts] = await Promise.all([
    readPlanAccount(process.env),
    ...dirs.map(dir => readPlanAccount({ ...process.env, CLAUDE_CONFIG_DIR: dir })),
  ])
  return { dirs, mainAccount, otherAccounts, key: loginSetKey(mainAccount, otherAccounts) }
}

function findMemoryEntryForAccount(
  mem: PlanUsage | null,
  account: PlanAccount | null,
  now: number,
): { windows: PlanWindow[]; checkedAt: number; subscription: boolean | null } | null {
  const email = accountEmailKey(account)
  if (!mem || !email) return null
  const candidates = [mem, ...(mem.others ?? [])]
  for (const entry of candidates) {
    if (accountEmailKey(entry.account) !== email) continue
    const windows = pruneExpiredWindows(entry.windows, now)
    if (windows.length > 0) {
      return { windows, checkedAt: entry.checkedAt, subscription: entry.subscription }
    }
  }
  return null
}

function isWarmMemoryCacheValid(
  mem: PlanUsage | null,
  currentMain: PlanAccount | null,
  currentOthers: readonly (PlanAccount | null)[],
  now: number,
): boolean {
  if (!mem || now - mem.checkedAt >= CACHE_MS) return false
  const cachedOthers = mem.others ?? []
  if (cachedOthers.length !== currentOthers.length) return false
  const pairs: Array<[PlanUsage, PlanAccount | null]> = [
    [mem, currentMain],
    ...cachedOthers.map((entry, i): [PlanUsage, PlanAccount | null] => [entry, currentOthers[i]]),
  ]
  for (const [entry, current] of pairs) {
    const currentEmail = accountEmailKey(current)
    const cachedEmail = accountEmailKey(entry.account)
    if (!currentEmail || cachedEmail !== currentEmail) return false
    const currentDir = current?.configDir?.trim().toLowerCase() || ''
    const cachedDir = entry.account?.configDir?.trim().toLowerCase() || ''
    if (currentDir !== cachedDir) return false
    if (entry.windows.some(w => w.resetsAt !== null && w.resetsAt <= now)) return false
  }
  return true
}

/**
 * Instant read of the last known plan percentages and reset times without spawning `claude`.
 * Always verifies the current login identity and window expiry before serving from either
 * the in-memory cache or data/claude-plan-limits.local.json.
 */
export async function getCachedPlanUsage(options?: {
  cacheFile?: string
  now?: number
  readAccount?: (configDir?: string) => Promise<PlanAccount | null>
  accountDirs?: () => Promise<string[]>
}): Promise<PlanUsage> {
  const now = options?.now ?? Date.now()
  const disk = await readSavedPlanCache(options?.cacheFile ?? defaultPlanCachePath())
  const readAcc = options?.readAccount ?? ((dir?: string) => readPlanAccount(dir ? { ...process.env, CLAUDE_CONFIG_DIR: dir } : process.env))
  const dirs = options?.accountDirs ? await options.accountDirs() : await otherAccountDirs()

  const build = async (configDir?: string): Promise<PlanUsage> => {
    const account = await readAcc(configDir)
    const memHit = !options?.cacheFile ? findMemoryEntryForAccount(cached, account, now) : null
    if (memHit) {
      return {
        ok: true,
        account,
        windows: memHit.windows,
        subscription: memHit.subscription,
        checkedAt: memHit.checkedAt,
        cached: true,
      }
    }
    const slot = planCacheSlotKey(account)
    const saved = slot ? hydrateSavedWindows(disk.entries[slot], now) : null
    return {
      ok: Boolean(saved),
      account,
      windows: saved?.windows ?? [],
      subscription: saved ? true : null,
      checkedAt: saved?.savedAt ?? 0,
      cached: true,
    }
  }

  const [main, ...others] = await Promise.all([build(undefined), ...dirs.map(dir => build(dir))])
  return { ...main, ...(others.length ? { others } : {}) }
}

/** The plan limits (cached a minute for the same login with unexpired windows; `fresh` asks again). Never throws: errors come back as { ok: false, error }. */
export async function getPlanUsage(fresh = false): Promise<PlanUsage> {
  const initial = await readCurrentLoginSet()
  if (!fresh && isWarmMemoryCacheValid(cached, initial.mainAccount, initial.otherAccounts, Date.now())) {
    return cached!
  }
  if (pending && pending.key === initial.key) return pending.promise

  const runFor = async (loginSet: LoginSet, allowRetry: boolean): Promise<PlanUsage> => {
    const cacheFile = defaultPlanCachePath()
    const disk = await readSavedPlanCache(cacheFile)
    const nextDiskEntries: Record<string, SavedPlanEntry> = { ...disk.entries }
    let diskDirty = false

    // The default login and each other account with a login of its own, asked side by side.
    const ask = async (configDir: string | undefined, account: PlanAccount | null): Promise<PlanUsage> => {
      const slot = planCacheSlotKey(account)
      try {
        const text = await runUsageCommand(PLAN_USAGE_TIMEOUT_MS, configDir)
        const now = Date.now()
        const { windows, subscription } = parsePlanUsage(text, new Date(now))
        if (windows.length > 0) {
          if (slot) {
            const clean = sanitizeWindowsForDisk(windows, now)
            if (clean.length > 0) {
              nextDiskEntries[slot] = { savedAt: now, windows: clean }
              diskDirty = true
            }
          }
          return {
            ok: true,
            account,
            windows: windows.map(w => ({ ...w, sampledAt: now })),
            subscription,
            checkedAt: now,
          }
        }
        const saved = subscription === false || !slot ? null : hydrateSavedWindows(disk.entries[slot], now)
        return {
          ok: subscription === false,
          account,
          windows: saved?.windows ?? [],
          subscription,
          checkedAt: now,
          error: 'Claude Code /usage listed no limits',
        }
      } catch (error) {
        const now = Date.now()
        const saved = slot ? hydrateSavedWindows(disk.entries[slot], now) : null
        return {
          ok: false,
          account,
          windows: saved?.windows ?? [],
          subscription: saved ? true : null,
          checkedAt: now,
          error: error instanceof Error ? error.message : 'Claude could not be reached',
        }
      }
    }

    const [main, ...others] = await Promise.all([
      ask(undefined, loginSet.mainAccount),
      ...loginSet.dirs.map((dir, i) => ask(dir, loginSet.otherAccounts[i])),
    ])

    // Re-read login identity once the CLI answers return: if the login switched mid-flight, discard and ask once more.
    const after = await readCurrentLoginSet()
    if (after.key !== loginSet.key) {
      if (allowRetry) {
        if (isWarmMemoryCacheValid(cached, after.mainAccount, after.otherAccounts, Date.now())) {
          return cached!
        }
        if (pending && pending.key === after.key) return pending.promise
        return runFor(after, false)
      }
      return { ...main, ...(others.length ? { others } : {}) }
    }

    if (diskDirty) await writeSavedPlanCache(nextDiskEntries, cacheFile)
    const result: PlanUsage = { ...main, ...(others.length ? { others } : {}) }
    cached = result
    return result
  }

  const entry: { key: string; promise: Promise<PlanUsage> } = {
    key: initial.key,
    promise: Promise.resolve({} as PlanUsage),
  }
  entry.promise = runFor(initial, true).finally(() => {
    if (pending === entry) pending = null
  })
  pending = entry
  return entry.promise
}
