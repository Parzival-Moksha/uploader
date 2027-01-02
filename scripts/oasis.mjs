#!/usr/bin/env node
// Starts the Oasis on Windows, macOS and Linux: the page server and the agent engine, then the village in
// the browser. One file, no shell needed.
//
//   node scripts/oasis.mjs start [--session <id>]   set up if needed, start what is not running, open the village
//   node scripts/oasis.mjs start --installed        the one-line installer's last step (installedStart below)
//   node scripts/oasis.mjs setup                    install packages, make the database, build (first run)
//   node scripts/oasis.mjs open                     open the village in the default browser, with the local key
//   node scripts/oasis.mjs link                     put the village's address with the key on the clipboard, for
//                                                   another browser on this machine (never printed)
//   node scripts/oasis.mjs update                   a git clone: git pull, then start (it rebuilds); a plugin
//                                                   install updates with /oasis update in Claude Code
//   node scripts/oasis.mjs status                   what is running
//   node scripts/oasis.mjs stop                     stop what `start` started (never anything else)
//
// Either server that is already listening is left alone, so running it twice is harmless.
//
// Settings (environment):
//   OASIS_WEB_PORT   the page server's port (default 4516)
//   OASIS_PORT       the agent engine's port (default 4530)
//   OASIS_NO_OPEN=1  do not open the browser
//   OASIS_REQUIRE_TOKEN  1: both servers ask for the local key (always so in the slim edition); 0: never
//   OASIS_TOKEN_FILE     where the key is kept (default ~/.oasis/token)
//   OASIS_PNPM       the pnpm command to use (default: pnpm, else corepack's, else `npx pnpm@<pinned>`)
//
// Two editions run from this one file:
//   - the workshop (a full checkout): `next dev`, exactly what `pnpm dev` + `pnpm dev:engine` do;
//   - the slim Oasis (a cut made by scripts/cut-slim.mjs, marked by a `.oasis-slim` file): built once with
//     `next build`, then `next start`.
// Exit codes: 0 fine, 3 the page server did not come up in time, 6 setup failed.
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const HOME = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WEB_PORT = Number(process.env.OASIS_WEB_PORT || 4516)
const ENGINE_PORT = Number(process.env.OASIS_PORT || 4530)
const SLIM = fs.existsSync(path.join(HOME, '.oasis-slim'))
const PNPM_VERSION = '10.26.0'
const LOGS = path.join(HOME, 'logs')
const RUN_FILE = path.join(HOME, 'data', 'oasis-run.local.json')
const FIRST_RUN_FILE = path.join(HOME, 'data', 'first-run.local.json')
const WAIT_MS = Number(process.env.OASIS_WAIT_MS || 150_000)
const WIN = process.platform === 'win32'
const STARTED_AT = Date.now()
let firstStart = false
let update = null
let rolledBack = false

// The one-line installer's last step (Hustler, 8 Dec; missions/one-line-installer.md): every line also goes to a log
// the failure sentence can point to, a progress line comes every 15 s, and the last line is the installer's signal.
const INSTALLED = process.argv.slice(2).includes('--installed')
const INSTALL_LOG = path.join(LOGS, 'first-start.log')
let lastProblem = ''
const say = (line) => {
  process.stdout.write(`${line}\n`)
  if (INSTALLED) { try { fs.mkdirSync(LOGS, { recursive: true }); fs.appendFileSync(INSTALL_LOG, `${line}\n`) } catch { /* the screen has it */ } }
}
const args = process.argv.slice(2)
const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : '')

/**
 * A Mac started from Finder (a double-click on oasis.command) gets launchd's short PATH: no homebrew, no npm-global,
 * no nvm, so the engine can't find npm or codex (Anorak, 30 Nov, a friend's Mac on Codex). The login shell's PATH
 * comes first, then whatever this process had that it lacks. From Terminal the two are the same: nothing changes.
 */
export function mergePath(current = '', loginShell = '', sep = ':') {
  const seen = new Set()
  const out = []
  for (const dir of [...loginShell.split(sep), ...current.split(sep)]) {
    const d = dir.trim()
    if (!d || seen.has(d)) continue
    seen.add(d)
    out.push(d)
  }
  return out.join(sep)
}

/** The login shell's PATH on a Mac (5 s at most), or '' (anything goes wrong: the PATH stays as it was). */
export function loginShellPath(shell = process.env.SHELL || '/bin/zsh') {
  const MARK = '__OASIS_PATH__'
  try {
    const r = spawnSync(shell, ['-ilc', `printf '%s%s' '${MARK}' "$PATH"`], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })
    const out = String(r.stdout || '')
    const at = out.lastIndexOf(MARK)
    return at < 0 ? '' : out.slice(at + MARK.length).split(/\r?\n/)[0].trim()
  } catch {
    return ''
  }
}

export function portOpen(port, host = '127.0.0.1', timeoutMs = 800) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host })
    const done = (open) => { socket.destroy(); resolve(open) }
    socket.setTimeout(timeoutMs, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForPort(port, ms) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (await portOpen(port)) return true
    await sleep(500)
  }
  return false
}

/** The setup steps running now (a build, an install): an installer's time limit stops them with it (installedStart). */
const stepChildren = new Set()

/** Runs a command to the end, showing its output, without blocking: the progress lines keep coming while a long step runs. `.cmd` shims on Windows need a shell; the arguments are fixed. */
function runAsync(command, argv, options = {}) {
  const shell = WIN && !/\.exe$/i.test(command) && command !== process.execPath
  const { capture, ...spawnOptions } = options
  return new Promise((resolve) => {
    // For the one-line installer (start --installed): a step asks nothing (no stdin), and its own words, a stack trace
    // too, go to stdout and the install log, because stderr carries only the one failure sentence (installedResult).
    const pipe = Boolean(capture) || INSTALLED
    const child = spawn(command, argv, { cwd: HOME, stdio: pipe ? [INSTALLED ? 'ignore' : 'inherit', 'pipe', 'pipe'] : 'inherit', windowsHide: true, shell, ...spawnOptions })
    if (child.pid) { stepChildren.add(child.pid); child.on('exit', () => stepChildren.delete(child.pid)) }
    if (pipe) {
      if (capture) capture.text = ''
      const keep = (chunk, out) => {
        ;(INSTALLED ? process.stdout : out).write(chunk)
        if (INSTALLED) { try { fs.appendFileSync(INSTALL_LOG, chunk) } catch { /* the screen has it */ } }
        // capture: the output still goes to the screen as it comes, and its last 64 KB are kept for capture.text
        if (capture) capture.text = (capture.text + chunk.toString('utf8')).slice(-65536)
      }
      child.stdout.on('data', (chunk) => keep(chunk, process.stdout))
      child.stderr.on('data', (chunk) => keep(chunk, process.stderr))
    }
    child.on('error', () => resolve(1))
    // 'exit', not 'close': a process the install leaves behind may hold the pipes open; the last lines of a captured run
    // get a moment to arrive first
    child.on('exit', (code) => (pipe ? setTimeout(() => resolve(code ?? 1), 300) : resolve(code ?? 1)))
  })
}

/** A small helper step: `input` on its stdin, no words of its own on the screen. Its exit code; 1 when it cannot run or takes over a minute. */
function quietly(command, argv, input) {
  return new Promise((resolve) => {
    // CHECKPOINT_DISABLE: Prisma then asks nobody on the internet for a newer Prisma, and leaves no process behind for it.
    const child = spawn(command, argv, { cwd: HOME, env: { ...process.env, CHECKPOINT_DISABLE: '1' }, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true, timeout: 60_000 })
    if (child.pid) { stepChildren.add(child.pid); child.on('exit', () => stepChildren.delete(child.pid)) }
    child.on('error', () => resolve(1))
    child.on('exit', (code) => resolve(code ?? 1))
    child.stdin.on('error', () => { /* it ended before it read: its exit code says so */ })
    child.stdin.end(input)
  })
}

/**
 * Whether a failed package install looks like a download that broke off (1 Dec: on GitHub's clean Mac ffmpeg-static's
 * own download of its binary got status 618 and the whole first start stopped), not a real problem: then it is worth
 * trying again. A broken lockfile, a wrong pnpm or a full disk are not retried.
 */
export function looksLikeDownloadFailure(text = '') {
  return /Failed to download|statusCode: (?:[5-9]\d\d|408|429)|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|socket hang up|ERR_PNPM_FETCH_(?:5\d\d|408|429)|ERR_PNPM_META_FETCH_FAIL|ERR_SOCKET_TIMEOUT|UND_ERR_|network timeout|request to https?:\/\/\S+ failed/i.test(text)
}

/** How long to wait before try n (1-based) of the package step's retries. */
export const PACKAGE_RETRY_WAIT_S = [10, 30]

// ── the first start's progress ─────────────────────────────────────────────────────────────────────────────
// A first start takes minutes (about 4 to 5 on a Windows laptop, 7 to 8 on GitHub's clean Mac). Without a word for
// minutes a person, or the agent that runs this for them, thinks it hung. So: the steps up front, one line per step,
// and a line every 25 seconds while a long one runs, each with about how long is left.
/** Typical seconds per step, measured in clean installs (Windows, GitHub's Apple Silicon Mac), Nov 2026. */
export const STEP_SECONDS = { packages: 90, client: 15, migrate: 10, database: 20, party: 10, build: process.platform === 'darwin' ? 300 : 200 }
const STEP_WORDS = {
  packages: 'installing the packages',
  client: 'preparing the database client',
  migrate: 'bringing your database up to this version (a copy of it is kept first)',
  database: 'creating the database and the first worlds',
  party: 'installing the party server',
  build: 'building the Oasis',
}
const TICK_MS = Number(process.env.OASIS_TICK_MS || (INSTALLED ? 15_000 : 25_000))

export function aboutTime(seconds) {
  if (seconds < 60) return 'under a minute'
  const minutes = Math.round(seconds / 60)
  return minutes === 1 ? 'about a minute' : `about ${minutes} minutes`
}

export function minSec(seconds) {
  const m = Math.floor(seconds / 60)
  const s = Math.round(seconds % 60)
  return m ? `${m} min ${s} s` : `${s} s`
}

/** Seconds left: what is usually left of this step (at least a quarter of it) and the steps after it. */
export function secondsLeft(plan, index, elapsedInStep) {
  const current = STEP_SECONDS[plan[index]] || 30
  const rest = plan.slice(index + 1).reduce((sum, name) => sum + (STEP_SECONDS[name] || 30), 0)
  return Math.max(current * 0.25, current - elapsedInStep) + rest
}

/** One step of the plan: its line, a line every 25 seconds while it runs, then its result. */
async function step(plan, name, work) {
  const index = plan.indexOf(name)
  const began = Date.now()
  say(`Step ${index + 1} of ${plan.length}: ${STEP_WORDS[name]} (${aboutTime(secondsLeft(plan, index, 0))} left in all) ...`)
  const timer = setInterval(() => {
    const elapsed = (Date.now() - began) / 1000
    const late = elapsed > (STEP_SECONDS[name] || 30) * 1.5
    say(`  ... step ${index + 1} of ${plan.length}, ${STEP_WORDS[name]}: ${minSec(elapsed)} so far, ${late ? 'longer than usual, still working' : `${aboutTime(secondsLeft(plan, index, elapsed))} left in all`}`)
  }, TICK_MS)
  try {
    return await work()
  } finally {
    clearInterval(timer)
  }
}

function works(command, argv) {
  const shell = WIN && !/\.exe$/i.test(command)
  return spawnSync(command, argv, { stdio: 'ignore', windowsHide: true, shell }).status === 0
}

/** The version a command answers to --version, or '' when it is not there. */
function versionOf(command) {
  const shell = WIN && !/\.exe$/i.test(command)
  const r = spawnSync(command, ['--version'], { encoding: 'utf8', windowsHide: true, shell })
  return r.status === 0 ? String(r.stdout || '').trim().split(/\s+/).pop() : ''
}

/**
 * Which pnpm installs the packages, and why (pure, tested). The PATH's pnpm only when its major version is the
 * pinned one: a newer major reads the project's settings differently (pnpm 11 ignores package.json's "pnpm" field,
 * so its first install stops on ERR_PNPM_IGNORED_BUILDS; the owner's second laptop, 26 Nov). Otherwise corepack's
 * pinned pnpm, else the pinned one through npx. OASIS_PNPM overrides all of it.
 */
export function choosePnpm({ override = '', pathVersion = '', corepack = false, pinned = PNPM_VERSION } = {}) {
  const major = (v) => String(v).split('.')[0]
  // split into words: Mac and Linux spawn without a shell, so "corepack pnpm@10.26.0" must be a program and its argument
  if (override.trim()) return { argv: override.trim().split(/\s+/), label: override.trim(), why: 'OASIS_PNPM is set' }
  if (pathVersion && major(pathVersion) === major(pinned)) return { argv: ['pnpm'], label: `pnpm ${pathVersion}`, why: 'the pnpm on the PATH' }
  const other = pathVersion ? `the PATH has pnpm ${pathVersion}, not ${major(pinned)}.x` : 'no pnpm on the PATH'
  if (corepack) return { argv: ['corepack', `pnpm@${pinned}`], label: `pnpm ${pinned}`, why: `${other}; using pnpm ${pinned} through corepack` }
  return { argv: ['npx', '--yes', `pnpm@${pinned}`], label: `pnpm ${pinned}`, why: `${other}; using pnpm ${pinned} through npx` }
}

let chosenPnpm = null
/** pnpm as [command, ...leading args], chosen once per run (choosePnpm), with one line saying which and why. */
function pnpm() {
  if (!chosenPnpm) {
    chosenPnpm = choosePnpm({ override: process.env.OASIS_PNPM || '', pathVersion: versionOf('pnpm'), corepack: works('corepack', ['--version']) })
    say(`Packages: ${chosenPnpm.label} (${chosenPnpm.why}).`)
  }
  return chosenPnpm.argv
}

/** pnpm's environment for an install nobody may be asked anything in (an agent has no terminal): it never stops to confirm removing node_modules. */
const PNPM_QUIET_ENV = () => ({ ...process.env, CI: 'true', npm_config_confirm_modules_purge: 'false', COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' })

const bin = (...parts) => path.join(HOME, 'node_modules', ...parts)

/** Where Prisma keeps the SQLite file: DATABASE_URL is relative to prisma/schema.prisma. */
export function databaseFile(envText) {
  const match = /^\s*DATABASE_URL\s*=\s*"?file:([^"\r\n]+)"?/m.exec(envText || '')
  const rel = match ? match[1].trim() : './data/oasis.db'
  return path.isAbsolute(rel) ? rel : path.join(HOME, 'prisma', rel)
}

/**
 * A whole copy of the database file `db` at `copy`, before an update touches it. The newest changes stand in a second
 * file beside it, `<db>-wal`, until SQLite folds them in (the page turns that on: src/lib/db.ts), and an Oasis stopped
 * for an update leaves them there; so that file is copied too, under the copy's own name, where SQLite looks for it.
 * (`-journal` is the same for a database without it.)
 * Until both are whole they stand under another name: a file called a copy is one (Sol Reviewer). '': it is made. Else
 * why not, in a few words, and nothing of it is left.
 */
export async function copyDatabase(db, copy, { tries = 20, waitMs = 250 } = {}) {
  const parts = ['-wal', '-journal', ''] // the database file last: its name is there only once the rest is
  const unfinished = `${db}.unfinished-copy`
  const clear = (base) => { for (const part of parts) { try { fs.rmSync(base + part, { force: true }) } catch { /* held: not called a copy, and the next one clears it */ } } }
  const look = () => parts.map((part) => { try { const s = fs.statSync(db + part); return `${s.size} ${s.mtimeMs}` } catch { return '' } }).join('|')
  let why = ''
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt) await sleep(waitMs)
    clear(unfinished)
    try {
      const before = look()
      const made = []
      for (const part of parts) {
        try { fs.copyFileSync(db + part, unfinished + part); made.push(part) } catch (error) { if (!part || error?.code !== 'ENOENT') throw error }
      }
      if (look() !== before) { why = 'another program keeps writing to it'; continue }
      for (const part of made) fs.renameSync(unfinished + part, copy + part)
      return ''
    } catch (error) {
      why = String(error?.message || error).split('\n')[0]
      clear(copy)
    }
  }
  clear(unfinished)
  return why || 'it could not be read'
}

/** The files a database copy is made of: one, or two while its newest changes still stand in their own file. */
const copyFiles = (copy) => [copy, `${copy}-wal`, `${copy}-journal`].filter((file) => fs.existsSync(file))

function readEnvFile() {
  try { return fs.readFileSync(path.join(HOME, '.env'), 'utf8') } catch { return '' }
}

// ── updates: what was built from what ─────────────────────────────────────────────────────────────────────
// A git pull, or a new release unpacked by the plugin, changes the source under a finished build. Without a record
// of what the build was made from, the old page kept being served (Hustler, 24 Nov). So the build leaves a stamp:
// the version and a fingerprint of everything it was made from; the packages leave the lockfile's hash.
const SOURCE_STAMP = path.join(HOME, '.next', 'oasis-source.json')
const PREVIOUS_BUILD = path.join(HOME, '.next-previous')

/** The version this copy of the Oasis is (its release file), or ''. */
export function oasisVersion(home = HOME) {
  try { return JSON.parse(fs.readFileSync(path.join(home, 'plugins', 'oasis', 'scripts', 'release.json'), 'utf8')).version || '' } catch { return '' }
}

function fileSha1(file) {
  try { return createHash('sha1').update(fs.readFileSync(file)).digest('hex') } catch { return '' }
}

function listFiles(dir) {
  const out = []
  const walk = (d) => {
    let entries
    try { entries = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      const full = path.join(d, e.name)
      if (e.isDirectory()) walk(full)
      else if (e.isFile()) out.push(full)
    }
  }
  walk(dir)
  return out.sort()
}

/** Everything the page's build is made from, and the engine port it is built for. */
export function sourceFingerprint(home = HOME, enginePort = ENGINE_PORT) {
  const hash = createHash('sha1').update(`engine:${enginePort}\n`)
  const files = [...listFiles(path.join(home, 'src')), ...['package.json', 'pnpm-lock.yaml', 'next.config.mjs', 'tsconfig.json',
    'tailwind.config.js', 'postcss.config.js', 'prisma/schema.prisma', '.env.production'].map((f) => path.join(home, f))]
  for (const file of files) {
    let data
    try { data = fs.readFileSync(file) } catch { continue }
    hash.update(path.relative(home, file).split(path.sep).join('/')).update('\0').update(data).update('\0')
  }
  return hash.digest('hex')
}

function readStamp() {
  try { return JSON.parse(fs.readFileSync(SOURCE_STAMP, 'utf8')) } catch { return null }
}

/** The database was last brought up to which schema (a stamp beside it); a missing stamp counts as different. */
function schemaPushNeeded() {
  const db = databaseFile(readEnvFile())
  const now = fileSha1(path.join(HOME, 'prisma', 'schema.prisma'))
  let seen = ''
  try { seen = fs.readFileSync(`${db}.schema.sha1`, 'utf8').trim() } catch { /* never stamped */ }
  return Boolean(now) && seen !== now
}

const stampFile = (dir, name) => path.join(dir, 'node_modules', `.oasis-${name}.sha1`)
/** true when this folder's lockfile (or the database schema) is not what its packages were installed from. */
function stale(dir, name, source) {
  const now = fileSha1(source)
  if (!now) return false
  let seen = ''
  try { seen = fs.readFileSync(stampFile(dir, name), 'utf8').trim() } catch { /* never stamped: an install from before stamps */ }
  return seen !== now
}
function stamp(dir, name, source) {
  const now = fileSha1(source)
  if (now && fs.existsSync(path.join(dir, 'node_modules'))) fs.writeFileSync(stampFile(dir, name), now)
}

/**
 * Room for the build. Node gives itself about a quarter of the machine's memory by default, and the build needs
 * more than 2 GB: on a Mac with 7 or 8 GB (GitHub's own Macs, a base MacBook Air) it ran out of memory twice and
 * stopped. 60% of the memory, at most 4 GB (what builds it on bigger machines), unless the caller set a size.
 */
export function buildNodeOptions(current = process.env.NODE_OPTIONS || '', totalBytes = os.totalmem()) {
  if (/--max-old-space-size/.test(current)) return current
  const mb = Math.min(4096, Math.max(2048, Math.floor((totalBytes / 1048576) * 0.6)))
  return `${current} --max-old-space-size=${mb}`.trim()
}

const roomDir = () => path.join(HOME, 'packages', 'oasis-room-server')
const roomNeedsPackages = () => SLIM && fs.existsSync(path.join(roomDir(), 'pnpm-lock.yaml')) && !fs.existsSync(path.join(roomDir(), 'node_modules', 'tsx', 'package.json'))

/**
 * A finished build has its source stamp, written last; BUILD_ID alone is no proof, Next writes it midway. A stamp that
 * cannot be read was cut off while it was written, and one that names another BUILD_ID belongs to another build. Stamps
 * from before 1 Jan 2027 name none: readable is enough there.
 */
function buildIsWhole(dist) {
  try {
    const id = fs.readFileSync(path.join(dist, 'BUILD_ID'), 'utf8').trim()
    const made = JSON.parse(fs.readFileSync(path.join(dist, 'oasis-source.json'), 'utf8'))
    return !!id && typeof made?.fingerprint === 'string' && (made.buildId === undefined || made.buildId === id)
  } catch { return false }
}

/** The stamp of a build that is done: it gets its name only when it is whole on the disk. */
function stampBuild(fingerprint) {
  const buildId = fs.readFileSync(path.join(HOME, '.next', 'BUILD_ID'), 'utf8').trim()
  const unfinished = `${SOURCE_STAMP}.unfinished`
  fs.writeFileSync(unfinished, JSON.stringify({ version: oasisVersion(), fingerprint, buildId, builtAt: new Date().toISOString() }, null, 2), { flush: true })
  fs.renameSync(unfinished, SOURCE_STAMP)
}

/**
 * A build that was stopped halfway (the window closed, the computer off, the installer's time limit) leaves the build
 * before it in .next-previous and at most a half one in .next: the whole one goes back (buildIsWhole tells them apart).
 * 'back': it is back. '': there was nothing to put back. 'blocked': something holds the half build's files, and the
 * whole one waits where it is; no new build may start then, it would take the half one for the one to keep.
 */
export function putPreviousBuildBack(home = HOME, { tries = 12 } = {}) {
  const next = path.join(home, '.next')
  const previous = path.join(home, '.next-previous')
  if (!fs.existsSync(path.join(previous, 'BUILD_ID')) || buildIsWhole(next)) return ''
  for (let attempt = 0; attempt < tries; attempt++) {
    // A build stopped a moment ago can hold its files a little longer (Windows). Waiting here keeps everything else still.
    if (attempt) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
    try {
      fs.rmSync(next, { recursive: true, force: true })
      fs.renameSync(previous, next)
      return 'back'
    } catch { /* again; if it never works, the next start tries */ }
  }
  return 'blocked'
}

/** The steps a first start still has to take, in order (each is skipped once done). */
function setupPlan(fingerprint = SLIM ? sourceFingerprint() : '') {
  const plan = []
  const packages = !fs.existsSync(bin('next', 'package.json')) || (SLIM && stale(HOME, 'lock', path.join(HOME, 'pnpm-lock.yaml')))
  if (packages) plan.push('packages')
  if (packages || !fs.existsSync(bin('.prisma', 'client', 'index.js')) || (SLIM && stale(HOME, 'schema', path.join(HOME, 'prisma', 'schema.prisma')))) plan.push('client')
  if (!fs.existsSync(databaseFile(readEnvFile()))) plan.push('database')
  else if (SLIM && schemaPushNeeded()) plan.push('migrate')
  if (roomNeedsPackages() || (SLIM && fs.existsSync(path.join(roomDir(), 'node_modules')) && stale(roomDir(), 'lock', path.join(roomDir(), 'pnpm-lock.yaml')))) plan.push('party')
  if (SLIM && (!buildIsWhole(path.join(HOME, '.next')) || readStamp()?.fingerprint !== fingerprint)) plan.push('build')
  return plan
}

/** An update: a build exists (or the plugin says it is updating) and the plan rebuilds. From which version to which. */
function updateFrom(plan) {
  if (!SLIM || !plan.includes('build')) return null
  const from = process.env.OASIS_UPDATE_FROM || (fs.existsSync(path.join(HOME, '.next', 'BUILD_ID')) ? (readStamp()?.version || 'an earlier version') : '')
  return from ? { from, to: oasisVersion() || 'this version' } : null
}

/** First run: packages, the .env file, the database, and (slim) the build. Each step is skipped once done. */
async function setup() {
  const before = SLIM ? putPreviousBuildBack() : ''
  if (before === 'blocked') return fail(`The last build was stopped before it was done, and the one before it could not be put back: another program holds files in ${path.join(HOME, '.next')}. It is safe in ${PREVIOUS_BUILD}. Close that program (or restart the computer) and start again.`)
  if (before) say('The last build was stopped before it was done; the one before it is back.')
  const fingerprint = SLIM ? sourceFingerprint() : ''
  const plan = setupPlan(fingerprint)
  const began = Date.now()
  const done = []
  update = updateFrom(plan)
  firstStart = plan.length > 0 && !update
  if (update) say(update.from === update.to
    ? `Rebuilding the Oasis ${update.to} (its files or its ports changed): ${plan.length} step${plan.length === 1 ? '' : 's'}, ${aboutTime(secondsLeft(plan, 0, 0))} in all.`
    : `Updating the Oasis from ${update.from} to ${update.to}: ${plan.length} step${plan.length === 1 ? '' : 's'}, ${aboutTime(secondsLeft(plan, 0, 0))} in all.`)
  else if (plan.length) say(`First start: ${plan.length} step${plan.length === 1 ? '' : 's'}, ${aboutTime(secondsLeft(plan, 0, 0))} in all. Later starts take seconds.`)
  // Corepack asks before it downloads pnpm; nobody may be there to answer (an agent runs this), so it may not ask.
  process.env.COREPACK_ENABLE_DOWNLOAD_PROMPT = '0'
  if (plan.includes('packages')) {
    const [command, ...lead] = pnpm()
    // The Oasis has no pnpm-workspace.yaml; one here was written by another pnpm (pnpm 11 leaves a stub) and can change the install.
    if (fs.existsSync(path.join(HOME, 'pnpm-workspace.yaml'))) say('Note: a pnpm-workspace.yaml is in this folder; it is not the Oasis\'s own (another pnpm wrote it). If the install fails, delete it and start again.')
    // A download that breaks off is tried again, twice, after a wait (Anorak, 1 Dec; both ways in run this step)
    let code = 1
    for (let attempt = 0; ; attempt++) {
      const capture = {}
      code = await step(plan, 'packages', () => runAsync(command, [...lead, 'install', '--frozen-lockfile', ...(SLIM ? ['--prod=false'] : [])], { env: PNPM_QUIET_ENV(), capture }))
      if (code === 0 || attempt >= PACKAGE_RETRY_WAIT_S.length || !looksLikeDownloadFailure(capture.text)) break
      say(`A download failed, trying again, ${attempt + 1} of ${PACKAGE_RETRY_WAIT_S.length} (in ${PACKAGE_RETRY_WAIT_S[attempt]} s).`)
      await sleep(PACKAGE_RETRY_WAIT_S[attempt] * 1000)
    }
    if (code !== 0) return fail(`The package install failed (${chosenPnpm.label}: ${chosenPnpm.why}). Next: start again; if it fails the same way, delete the node_modules folder (another pnpm may have made it) and start again, or set OASIS_PNPM="corepack pnpm@${PNPM_VERSION}".`)
    if (SLIM) stamp(HOME, 'lock', path.join(HOME, 'pnpm-lock.yaml'))
    done.push('packages')
  }
  if (!fs.existsSync(path.join(HOME, '.env'))) {
    const lines = ['# Written by scripts/oasis.mjs on first run. Keys are optional; add them here.', 'DATABASE_URL="file:./data/oasis.db"']
    if (SLIM) lines.push('NEXT_PUBLIC_OASIS_PROFILE=village', 'NEXT_PUBLIC_OASIS_EDITION=slim', 'OASIS_EDITION=slim')
    fs.writeFileSync(path.join(HOME, '.env'), `${lines.join('\n')}\n`)
    done.push('.env')
  }
  const prisma = bin('prisma', 'build', 'index.js')
  if (plan.includes('client')) {
    if (await step(plan, 'client', () => runAsync(process.execPath, [prisma, 'generate'])) !== 0) return fail('Preparing the database client failed.')
    if (SLIM) stamp(HOME, 'schema', path.join(HOME, 'prisma', 'schema.prisma'))
    done.push('database client')
  }
  // An existing database is brought up to a changed schema only after a copy of it is kept, and never with
  // --accept-data-loss: Prisma refuses a change that would lose data, and the start stops with what it said.
  if (plan.includes('migrate')) {
    const db = databaseFile(readEnvFile())
    const copy = `${db}.before-${oasisVersion() || 'update'}-${Date.now()}`
    const noCopy = await copyDatabase(db, copy)
    if (noCopy) return fail(`No safe copy of your database could be made (${noCopy}), so it was left as it was and the update stopped. Close what else may be using it (another Oasis, a database viewer) and start again.`)
    const code = await step(plan, 'migrate', async () => {
      // The copy becomes one file again (SQLite folds the second one in), so putting that one file back is enough.
      // If that does not work, the two files together are still the whole database, and both are named below.
      if (copyFiles(copy).length > 1) await quietly(process.execPath, [prisma, 'db', 'execute', '--stdin', '--url', `file:${copy.split(path.sep).join('/')}`], 'PRAGMA journal_mode=DELETE;')
      return runAsync(process.execPath, [prisma, 'db', 'push', '--skip-generate'])
    })
    if (code !== 0) return fail(`Your database could not be brought up to this version without losing data, so it was left as it was (a copy is in ${copyFiles(copy).join(' and ')}). Nothing else changed in it; report this at https://github.com/Parzival-Moksha/uploader/issues.`)
    fs.writeFileSync(`${db}.schema.sha1`, fileSha1(path.join(HOME, 'prisma', 'schema.prisma')))
    done.push('database update')
  }
  // A new database: created and seeded with the first worlds.
  if (plan.includes('database')) {
    const db = databaseFile(readEnvFile())
    fs.mkdirSync(path.dirname(db), { recursive: true })
    const code = await step(plan, 'database', async () => {
      const pushed = await runAsync(process.execPath, [prisma, 'db', 'push', '--skip-generate'])
      if (pushed !== 0) return pushed
      const seed = path.join(HOME, 'scripts', 'slim', 'seed-first-world.mjs')
      if (fs.existsSync(seed) && (await runAsync(process.execPath, [seed])) !== 0) say('The first world could not be seeded; the Oasis starts with an empty one.')
      return 0
    })
    if (code !== 0) return fail('Creating the database failed.')
    fs.writeFileSync(`${databaseFile(readEnvFile())}.schema.sha1`, fileSha1(path.join(HOME, 'prisma', 'schema.prisma')))
    done.push('database')
  }
  // The party's room server (an experiment: hosted only when the page's local storage has oasis-party-host=1) has packages of its own, from its own lockfile. A failure
  // here leaves everything else working; hosting then says it cannot start.
  if (plan.includes('party')) {
    const [command, ...lead] = pnpm()
    if (await step(plan, 'party', () => runAsync(command, [...lead, 'install', '--frozen-lockfile', '--prod'], { cwd: roomDir(), env: PNPM_QUIET_ENV() })) === 0) { stamp(roomDir(), 'lock', path.join(roomDir(), 'pnpm-lock.yaml')); done.push('party server') }
    else say('The party server packages could not be installed; everything else works, hosting a party does not.')
  }
  if (plan.includes('build')) {
    // The build that runs today stays beside until the new one is built: a failed rebuild gives it back.
    const next = path.join(HOME, '.next')
    const kept = buildIsWhole(next) // half a build is nothing to go back to
    if (kept) {
      fs.rmSync(PREVIOUS_BUILD, { recursive: true, force: true })
      fs.renameSync(next, PREVIOUS_BUILD)
    }
    const build = () => runAsync(process.execPath, [bin('next', 'dist', 'bin', 'next'), 'build'], { env: { ...process.env, ...webEnv(), NODE_OPTIONS: buildNodeOptions() } })
    const code = await step(plan, 'build', async () => {
      if (await build() === 0) return 0
      say('The build failed; trying once more ...')
      return build()
    })
    if (code !== 0) {
      if (kept) {
        fs.rmSync(next, { recursive: true, force: true })
        fs.renameSync(PREVIOUS_BUILD, next)
        say(`The new version did not build (the lines above say why). The build you had is back${readStamp()?.version ? ` (${readStamp().version})` : ''}; the Oasis starts with it.`)
        rolledBack = true
        return true
      }
      return fail('The build failed twice. Look at the lines above for why, and start the Oasis again.')
    }
    stampBuild(fingerprint)
    fs.rmSync(PREVIOUS_BUILD, { recursive: true, force: true })
    done.push('build')
  }
  if (done.length) say(`Set up: ${done.join(', ')}, in ${minSec((Date.now() - began) / 1000)}.`)
  return true
}

function fail(message) {
  lastProblem = message
  say(message)
  return false
}

/**
 * The local key: made once, kept in a file only its owner can read. Both servers get it and then refuse
 * requests without it; the browser gets it in the address the village is opened with.
 */
const TOKEN_FILE = process.env.OASIS_TOKEN_FILE || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'token')
const REQUIRE_TOKEN = process.env.OASIS_REQUIRE_TOKEN === '1' || (SLIM && process.env.OASIS_REQUIRE_TOKEN !== '0')

export function localToken(file = TOKEN_FILE) {
  try {
    const token = fs.readFileSync(file, 'utf8').trim()
    if (/^[A-Za-z0-9_-]{32,}$/.test(token)) return token
  } catch {
    // made below
  }
  const token = randomBytes(32).toString('base64url')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${token}
`, { mode: 0o600 })
  try { fs.chmodSync(file, 0o600) } catch { /* Windows: the user's profile folder is already private */ }
  return token
}

const tokenEnv = () => (REQUIRE_TOKEN ? { OASIS_LOCAL_TOKEN: localToken(), OASIS_TOKEN_FILE: TOKEN_FILE } : {})

function webEnv() {
  // The page server's own address and its engine's, for what it starts (the Studio's job runner, agents' scripts): a
  // copy on other ports must speak only to its own page and engine (0.7.8 gate, 6 Dec: a job on 5216/5230 landed on
  // 4516 and told the owner's real Tyler on 4530, the code's defaults).
  const env = { OASIS_ENGINE_HTTP_URL: `http://127.0.0.1:${ENGINE_PORT}`, OASIS_ENGINE_URL: `http://127.0.0.1:${ENGINE_PORT}`, OASIS_URL: `http://127.0.0.1:${WEB_PORT}` }
  if (ENGINE_PORT !== 4530) env.NEXT_PUBLIC_AGENT_ENGINE_URL = `ws://127.0.0.1:${ENGINE_PORT}/ws`
  if (oasisVersion()) env.NEXT_PUBLIC_OASIS_VERSION = oasisVersion()
  if (SLIM) {
    env.NEXT_PUBLIC_OASIS_PROFILE = 'village'
    env.NEXT_PUBLIC_OASIS_EDITION = 'slim'
    env.OASIS_EDITION = 'slim'
  }
  return env
}

/** The engine does not load .env by itself: the few switches a person sets there are handed to it. */
function engineEnvFromFile() {
  const env = SLIM ? { OASIS_EDITION: 'slim' } : {}
  const text = readEnvFile()
  for (const key of ['OASIS_EARS_INSTALL', 'OASIS_LOOKS', 'OASIS_KEEP_API_KEY', 'OASIS_EDITION']) {
    const match = new RegExp(`^\\s*${key}\\s*=\\s*"?([^"\\r\\n]*)"?`, 'm').exec(text)
    if (match && process.env[key] === undefined) env[key] = match[1].trim()
  }
  return env
}

function readRun() {
  try { return JSON.parse(fs.readFileSync(RUN_FILE, 'utf8')) } catch { return {} }
}

function writeRun(run) {
  fs.mkdirSync(path.dirname(RUN_FILE), { recursive: true })
  fs.writeFileSync(RUN_FILE, JSON.stringify(run, null, 2))
}

function alive(pid) {
  if (!pid) return false
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
}

/** A PowerShell single-quoted string. */
const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`

/**
 * Windows: the server started through WMI (scripts/oasis-launch.mjs), outside whatever started this script, so it
 * outlives an installing agent's session (the owner's first install, 4 Dec: Claude Code's background shell started
 * the Oasis, the session reset at 22:02, both servers died). Its window hidden. -> its pid; 'launched' when the
 * launcher took the spec but its pid did not come in time (it is starting it: the caller must not start a second one,
 * Merge Goat's LOW on 56d6d896); or null when the launcher never took it (then the caller starts it directly).
 */
export function startThroughWmi({ name, script, argv, env, run = spawnSync, waitMs = 10_000, lateMs = 20_000 }) {
  fs.mkdirSync(LOGS, { recursive: true })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-launch-'))
  const spec = path.join(dir, `${name}.json`)
  const pidFile = path.join(dir, `${name}.pid`)
  let keep = false
  try {
    fs.writeFileSync(spec, JSON.stringify({ node: process.execPath, script, argv, cwd: HOME, env: { ...process.env, ...env }, log: path.join(LOGS, `${name}.log`), pidFile }), { mode: 0o600 })
    const commandLine = [process.execPath, path.join(HOME, 'scripts', 'oasis-launch.mjs'), spec].map((p) => `"${p}"`).join(' ')
    // DETACHED_PROCESS (8): no console at all, so Windows Terminal never takes one over (14 Dec). WMI refuses
    // CREATE_NO_WINDOW (0x08000000) here with 21; the launcher starts the server detached and hidden itself.
    const ps = `$s = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0; CreateFlags = [uint32]8 }; ` +
      `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psQuote(commandLine)}; CurrentDirectory = ${psQuote(HOME)}; ProcessStartupInformation = $s }; ` +
      `[Console]::Out.Write($r.ReturnValue)`
    const r = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 30_000 })
    if (r.status !== 0 || String(r.stdout || '').trim() !== '0') return null
    const readPid = (ms) => {
      const until = Date.now() + ms
      while (Date.now() < until) {
        try { const pid = Number(fs.readFileSync(pidFile, 'utf8').trim()); if (pid > 0) return pid } catch { /* not yet */ }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
      }
      return null
    }
    const pid = readPid(waitMs)
    if (pid) return pid
    // Too slow: take the spec back. Got it: the launcher never will, start it directly. Gone: the launcher has it and
    // is starting the server, so wait a little more and never start a second one.
    try { fs.renameSync(spec, `${spec}.cancelled`); return null } catch { /* the launcher has it */ }
    const late = readPid(lateMs)
    keep = !late
    return late || 'launched'
  } catch {
    return null
  } finally {
    // Kept while a slow launcher may still write its pid there (a few bytes in the user's temp folder).
    if (!keep) try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* the launcher removes the spec itself */ }
  }
}

/** Starts a server in the background, with its output in logs/<name>.log. Returns its pid. */
function startServer(name, script, argv, env) {
  fs.mkdirSync(LOGS, { recursive: true })
  if (WIN && process.env.OASIS_LAUNCH_DIRECT !== '1') {
    const pid = startThroughWmi({ name, script, argv, env })
    if (typeof pid === 'number') return pid
    if (pid === 'launched') return null // starting through WMI, its pid not known: never a second one
  }
  const log = fs.openSync(path.join(LOGS, `${name}.log`), 'a')
  const child = spawn(process.execPath, [script, ...argv], {
    cwd: HOME,
    env: { ...process.env, ...env },
    detached: true,
    windowsHide: true,
    stdio: ['ignore', log, log],
  })
  child.unref()
  fs.closeSync(log)
  return child.pid
}

function openBrowser(url) {
  if (process.env.OASIS_NO_OPEN) return
  const [command, argv] = WIN
    ? ['cmd.exe', ['/c', 'start', '""', url.replace(/&/g, '^&')]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  try {
    spawn(command, argv, { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: WIN }).unref()
  } catch {
    // no browser opener on this machine: the URL is printed
  }
}

export function villageUrl({ session = '', firstRun = false, port = WEB_PORT, key = '' } = {}) {
  const query = new URLSearchParams({ profile: 'village' })
  if (key) query.set('key', key)
  if (session) query.set('session', session)
  if (firstRun) query.set('firstRun', '1')
  return `http://localhost:${port}/?${query}`
}

/**
 * The last lines of a start: for the person, or for the agent that ran this for them to pass on word for word
 * (a newcomer's agent otherwise guesses: other ports, its own browser, "I can't confirm it's open").
 */
/** Claude Code sessions on this machine (the village brings the newest in on a first run)? A machine with only Codex has none. */
export function hasClaudeSessions(dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')) {
  try { return fs.readdirSync(path.join(dir, 'projects'), { withFileTypes: true }).some((d) => d.isDirectory()) } catch { return false }
}

/**
 * What this machine still needs before a first agent can be summoned, said by the first start in the SAME sentences
 * the Summon circle uses (the engine's signin.js), so he reads it before he presses Summon, not after (Anorak 5 Dec,
 * 0.7.8 must-have 1; the owner's install film, 4 Dec: the Claude desktop app only, 'I could not even summon an agent').
 * claude: { found, loggedIn } (loggedIn null = can't tell, as on a Mac); codex: Codex is here (a Codex-only machine
 * summons on Codex, nothing missing). s: the engine's sentence functions. Returns lines ('' when nothing is missing).
 */
/**
 * @param {{ claude: { found: boolean, loggedIn?: boolean|null } | null | undefined, codex?: boolean, accounts?: number, platform?: string, s: any }} o
 * @returns {string[]}
 */
export function claudeNeedLines({ claude, codex = false, accounts = 0, platform = process.platform, s }) {
  if (!s || codex) return []
  if (!claude?.found) {
    const sentence = s.claudeNotInstalledSentence(platform).replace(/\s*Then press Look again\.\s*$/, '')
    return [`Before you summon an agent: ${sentence}`, `  ${s.claudeInstallLine(platform)}`]
  }
  // An Oasis running on accounts of its own signs each summon in with one of them: the engine never refuses it for its
  // missing default login (Citizens' LOW on b73ed254; signin.js claudeSignInProblem), so neither does this line.
  if (claude.loggedIn === false && !(accounts > 0)) return [`Before you summon an agent: ${s.SIGN_IN_SENTENCE.replace(/, then press Summon again\.\s*$/, '.')}`]
  return []
}

/** A command among `dirs` (Windows: .exe, .cmd), never the Claude desktop app's own claude.exe (signin.js). */
function findCommand(name, dirs, skip = () => false) {
  const exts = WIN ? ['.exe', '.cmd', '.bat', ''] : ['']
  for (const d of dirs) for (const e of exts) {
    const p = path.join(d, name + e)
    try { if (fs.statSync(p).isFile() && !skip(p)) return p } catch { /* next */ }
  }
  return null
}

/** How many accounts of the Oasis's own the engine will use (its claude-accounts.local.json beside the roster: a token
 * or an absolute configDir each, as accounts.js parseAccounts counts them). No value is kept or printed. */
function ownAccounts(env = process.env) {
  const roster = env.OASIS_ROSTER || path.join(HOME, 'data', 'agent-engine.local.json')
  try {
    const data = JSON.parse(fs.readFileSync(path.join(path.dirname(roster), 'claude-accounts.local.json'), 'utf8'))
    const list = Array.isArray(data?.accounts) ? data.accounts : []
    return list.filter((a) => (typeof a?.token === 'string' && a.token.trim()) || (typeof a?.configDir === 'string' && path.isAbsolute(a.configDir.trim()))).length
  } catch {
    return 0
  }
}

const CODEX_TOKEN_FIELDS = ['access_token', 'refresh_token', 'id_token']

/**
 * Whether Codex actually has a login on this machine (ChatGPT auth.json or API key), so a signed-out codex binary on
 * PATH never hides a missing Claude sign-in warning.
 * @param {Record<string, string | undefined>} [env]
 * @param {{ home?: string, read?: (file: string) => string }} [opts]
 */
export function hasCodexLogin(env = process.env, { home = os.homedir(), read = (file) => fs.readFileSync(file, 'utf8') } = {}) {
  if ((typeof env.CODEX_API_KEY === 'string' && env.CODEX_API_KEY.trim()) || (typeof env.OPENAI_API_KEY === 'string' && env.OPENAI_API_KEY.trim())) return true
  const codexHome = env.CODEX_HOME || path.join(home, '.codex')
  try {
    const auth = JSON.parse(read(path.join(codexHome, 'auth.json')))
    const hasToken = Boolean(auth?.tokens && typeof auth.tokens === 'object' && !Array.isArray(auth.tokens)
      && CODEX_TOKEN_FIELDS.some((field) => typeof auth.tokens[field] === 'string' && auth.tokens[field].trim().length > 0))
    const hasKey = typeof auth?.OPENAI_API_KEY === 'string' && auth.OPENAI_API_KEY.trim().length > 0
    return hasToken || hasKey
  } catch {
    return false
  }
}

/** The first start's check of Claude Code (installed where its installers put it, signed in), or [] when it can't run. */
export async function machineNeeds() {
  try {
    const s = await import(new URL('../packages/oasis-agent-engine/src/signin.js', import.meta.url).href)
    const env = { ...process.env, ...engineEnvFromFile() }
    // process.env.PATH, not env.PATH: Windows names it 'Path', and only process.env looks it up case-blind
    const dirs = [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), ...s.claudeKnownDirs(env)]
    const bin = env.OASIS_CLAUDE_BIN || findCommand('claude', dirs, s.isDesktopAppClaude)
    const codex = hasCodexLogin(env)
    return claudeNeedLines({ claude: { found: Boolean(bin), loggedIn: bin ? s.claudeLoggedInNow(env) : false }, codex, accounts: ownAccounts(env), s })
  } catch {
    return [] // an older engine without signin.js: the circle says it
  }
}

/**
 * Typed here because a JS default `needs = []` reads as never[] to tsc (Merge Goat's TS2322 on Citizens' 4a6c11ed).
 * @param {{ url: string, opened: boolean, seconds: number, folder: string, first?: boolean, updatedTo?: string, claudeSessions?: boolean, needs?: string[], icon?: boolean | string }} o
 * @returns {string[]}
 */
export function handoverLines({ url, opened, seconds, folder, first = false, updatedTo = '', claudeSessions = hasClaudeSessions(), needs = [], icon = false }) {
  return [
    '',
    '---- For the user (pass this on word for word) ----',
    opened ? `The Oasis is open in your browser: ${url}` : `The Oasis is running: ${url} (to open it with its key: node scripts/oasis.mjs open)`,
    updatedTo ? `Updated to ${updatedTo} in ${minSec(seconds)}.` : first ? `The first start took ${minSec(seconds)}; later starts take seconds.` : `Started in ${minSec(seconds)}.`,
    ...needs,
    // A machine with only Codex has no Claude Code sessions to walk up to (Hermes builder's Codex door run, 28 Nov:
    // Codex passed the Claude line on to a Codex-only person word for word).
    claudeSessions
      ? 'First thing to do: in the village, walk up to one of your own Claude Code sessions standing in front of you and press E to read it (Talk to it here carries it on); or click Agents (top left), then Summon a guide.'
      : 'First thing to do: in the village, click Agents (top left), then Summon a guide: it greets you and shows you around, on your own Codex or Claude Code. Agents, then Summon an agent, starts one in any folder.',
    // The icon, not the installing agent: a start run inside an agent's session can end with that session (the owner's
    // install film, 4 Dec 21:59; Anorak 5 Dec must-have 1).
    icon
      ? `To open it again: ${icon === 'applications' ? 'Oasis in your Applications' : icon === 'mac' ? 'the Oasis icon on your Desktop or in your Applications' : 'the Oasis icon on your desktop'} (or node scripts/oasis.mjs open in ${folder}).`
      : `To open it again: node scripts/oasis.mjs open (in ${folder}).`,
    '----------------------------------------------------',
  ]
}

async function start() {
  if (!(await askAboutIcon())) { say('Stopped. Nothing was installed or changed.'); return 130 }
  // An update rebuilds the page and may reinstall packages: the servers this script started stop first (never others).
  const pending = setupPlan()
  if ((pending.includes('build') || pending.includes('packages')) && (alive(readRun().web) || alive(readRun().engine))) {
    say('Stopping the running Oasis to update it ...')
    stop()
    await sleep(1500)
  }
  if (!(await setup())) return 6
  const run = readRun()
  const started = []
  if (await portOpen(ENGINE_PORT)) {
    say(`The engine was already running on port ${ENGINE_PORT}.`)
  } else {
    run.engine = startServer('engine', path.join(HOME, 'packages', 'oasis-agent-engine', 'src', 'index.js'), [], {
      OASIS_PORT: String(ENGINE_PORT),
      OASIS_WEB_URL: `http://127.0.0.1:${WEB_PORT}`,
      ...engineEnvFromFile(),
      ...tokenEnv(),
    })
    started.push('engine')
  }
  if (await portOpen(WEB_PORT)) {
    say(`The world was already running on port ${WEB_PORT}.`)
  } else {
    const next = bin('next', 'dist', 'bin', 'next')
    run.web = startServer('world', next, [SLIM ? 'start' : 'dev', '-p', String(WEB_PORT), '-H', '127.0.0.1'], { ...webEnv(), ...tokenEnv() })
    started.push('world')
  }
  if (started.length) {
    writeRun(run)
    say(`Started the ${started.join(' and the ')} (logs in ${LOGS}).`)
  }
  // The installer's person sees a line every 15 s while the page server comes up too, not only during the build.
  const waitBegan = Date.now()
  const waiting = INSTALLED ? setInterval(() => say(`  ... waiting for the Oasis to answer: ${minSec((Date.now() - waitBegan) / 1000)} so far`), TICK_MS) : null
  const answered = await waitForPort(WEB_PORT, WAIT_MS)
  if (waiting) clearInterval(waiting)
  if (!answered) {
    fail(`The world did not answer on port ${WEB_PORT} within ${Math.round(WAIT_MS / 1000)} seconds. Look at ${path.join(LOGS, 'world.log')}.`)
    return 3
  }
  // The first time on this machine: the page is told, so a welcome can meet the newcomer (the onboarding mission).
  const firstRun = !fs.existsSync(FIRST_RUN_FILE)
  if (firstRun) {
    fs.mkdirSync(path.dirname(FIRST_RUN_FILE), { recursive: true })
    fs.writeFileSync(FIRST_RUN_FILE, JSON.stringify({ at: new Date().toISOString(), node: process.versions.node, platform: `${os.platform()} ${os.arch()}` }, null, 2))
  }
  desktopIcon()
  const url = villageUrl({ session: arg('--session'), firstRun })
  // The key goes to the browser, never to the output (a log or a chat window would keep it).
  openBrowser(REQUIRE_TOKEN ? villageUrl({ session: arg('--session'), firstRun, key: localToken() }) : url)
  let icon = ''
  try { const s = JSON.parse(fs.readFileSync(ICON_STATE(), 'utf8')); icon = iconStands(s, fs.existsSync) } catch { /* no icon */ }
  const needs = await machineNeeds()
  for (const line of handoverLines({ url: villageUrl(), opened: !process.env.OASIS_NO_OPEN, seconds: (Date.now() - STARTED_AT) / 1000, folder: HOME, first: firstStart, updatedTo: update && !rolledBack ? update.to : '', needs, icon })) say(line)
  // Last on stdout, for the installer to read: nothing may follow it.
  if (INSTALLED) say(readyLine(WEB_PORT))
  return 0
}

/** The installer's signal that the Oasis answers (Hustler's contract: exactly this, the last line on stdout). */
export function readyLine(port) {
  return `OASIS READY http://localhost:${port}/`
}

export const INSTALL_TIMEOUT_MS = Number(process.env.OASIS_INSTALL_TIMEOUT_MS || 15 * 60_000)

/**
 * What `start --installed` ends with. code: start()'s exit code, 'timeout', or { error } for something thrown.
 * problem: the last failure sentence start said. -> { exit: 0 | 1, stderr: '' | one plain sentence and the next step }.
 * Never a stack trace: the installer shows stderr to a person.
 */
export function installedResult({ code, problem = '', log, minutes = Math.round(INSTALL_TIMEOUT_MS / 60_000) }) {
  if (code === 0) return { exit: 0, stderr: '' }
  if (code === 'timeout') return { exit: 1, stderr: `The Oasis did not finish starting within ${minutes} minutes. Next: see ${log}, then run the same line again.` }
  if (code && typeof code === 'object' && 'error' in code) {
    const what = String(code.error?.message || code.error || 'an unexpected error').split('\n')[0].trim().replace(/[.:;,]+$/, '')
    return { exit: 1, stderr: `The Oasis could not start (${what}). Next: run the same line again; if it fails the same way, see ${log}.` }
  }
  const said = String(problem || '').replace(/\s+/g, ' ').trim()
  if (!said) return { exit: 1, stderr: `The Oasis could not start. Next: see ${log}, then run the same line again.` }
  return { exit: 1, stderr: /\bNext:|\bLook at\b|\bsee\b/i.test(said) ? said : `${said} Next: see ${log}, then run the same line again.` }
}

/** start, for the one-line installer: no question, exit 0 or 1, a sentence on stderr when it fails, a time limit. */
async function installedStart() {
  const ended = (code) => {
    const r = installedResult({ code, problem: lastProblem, log: INSTALL_LOG })
    if (r.stderr) {
      process.stderr.write(`${r.stderr}\n`)
      try { fs.appendFileSync(INSTALL_LOG, `${r.stderr}\n`) } catch { /* the screen has it */ }
    }
    return r.exit
  }
  // A stopped build gives back the one before it, so the Oasis that ran before still starts.
  const stopStep = () => { for (const pid of stepChildren) killTree(pid); if (SLIM) putPreviousBuildBack() }
  // Anything thrown later, outside start's own awaits: still one sentence, never a stack trace.
  // The step running then (a build, an install) stops too, as at the time limit (Merge Goat's LOW on 7124b4b9).
  const thrown = (error) => { stopStep(); process.exit(ended({ error })) }
  process.on('uncaughtException', thrown)
  process.on('unhandledRejection', thrown)
  let timer
  const limit = new Promise((resolve) => { timer = setTimeout(() => resolve('timeout'), INSTALL_TIMEOUT_MS) })
  try {
    const code = await Promise.race([start(), limit])
    // Out of time: the step still running (a build, an install) stops too, so the next try does not meet it half-done.
    if (code === 'timeout') stopStep()
    return ended(code)
  } catch (error) {
    stopStep()
    return ended({ error })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Updates on request only. A git clone: git pull --ff-only (local changes to tracked files stop it, with git's words),
 * then the start script, which rebuilds what changed and keeps the previous build until the new one is built.
 * A plugin install updates with /oasis update in Claude Code (the old app stays beside until the new one answers).
 */
async function updateCommand() {
  if (!fs.existsSync(path.join(HOME, '.git'))) {
    say(`This Oasis (${oasisVersion() || 'its version is unknown'}) was not installed from git. In Claude Code, /oasis update installs the newest one and keeps your worlds and agents.`)
    return 1
  }
  const before = oasisVersion()
  say(`Updating the Oasis${before ? ` (${before})` : ''} from its repository: git pull ...`)
  if (await runAsync('git', ['pull', '--ff-only'], { shell: WIN })) {
    say('git pull did not finish (the lines above say why). Nothing was changed; the Oasis you had is as it was.')
    return 1
  }
  const after = oasisVersion()
  if (after === before && !setupPlan().length) {
    say(`The Oasis is already the newest${after ? ` (${after})` : ''}.`)
    return open()
  }
  process.env.OASIS_UPDATE_FROM = before || 'an earlier version'
  return start()
}

// ── the desktop icon ────────────────────────────────────────────────────────────────────────────────────────
// Anorak, 1 Dec (the owner: "I click on the icon on my desktop, and then it opens"): a packaged Oasis puts ONE icon on
// the desktop on its first start, named with its version ("Oasis 0.7.4") and renamed by an update. It says so in one
// line, it is made once (a deleted icon stays deleted; --icon brings it back), and OASIS_NO_DESKTOP_ICON=1 or --no-icon
// turns it off.
// The icon carries no key: it runs a small starter in the Oasis folder (open-oasis.cmd / .sh) that runs
// `scripts/oasis.mjs open`, which reads the key from this Oasis's data folder (token) as now. On a Mac it is an app of
// its own, Oasis.app in Applications, with a link to it on the Desktop (before that it was a .command file, which looks
// like a text file and opens a Terminal window).
// A person at a terminal is asked first, once; an agent or an installer that starts the Oasis is not (the icon is made).
/** The settings a start ran with that its icon must repeat (other ports, another data folder, a film's homes). */
export const ICON_ENV_KEYS = ['OASIS_WEB_PORT', 'OASIS_PORT', 'OASIS_DATA_DIR', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'HERMES_HOME', 'OASIS_STUDIO_DIR']

export const iconName = (version) => (version ? `Oasis ${version}` : 'Oasis')

/**
 * What to do with the icon: make it (first time), rename it (a new version), or nothing. On a Mac the app keeps the one
 * name "Oasis", so that it stays in the Dock through an update; only the old .command becomes the app. 'renew': the app was
 * made in another folder, and that one is gone or the person asks for the icon here (`moved`, macAppMoved).
 * @param {{ state: any, iconExists: boolean, version: string, disabled: boolean, mac?: boolean, wanted?: boolean, moved?: '' | 'gone' | 'other' }} o
 */
export function desktopIconPlan({ state, iconExists, version, disabled, mac = false, wanted = false, moved = '' }) {
  if (disabled) return 'none'
  if (!state || (wanted && !iconExists)) return 'make'
  if (!iconExists) return 'none' // the person deleted it, or said no: it stays away
  if (mac && state.app) return moved === 'gone' || (moved === 'other' && wanted) ? 'renew' : 'none'
  if (mac) return 'rename'
  return state.name === iconName(version) ? 'none' : 'rename'
}

/**
 * Does the app of this note open another folder than `home`: 'gone' when that folder holds no Oasis any more (it was moved),
 * 'other' when it still does (two copies side by side: neither takes the app from the other unasked), '' when it opens this
 * one, or when what stands there is not the app this note is about.
 */
export function macAppMoved(state, home) {
  if (!state?.app || !state.home || state.home === home || !/\.app$/.test(state.app)) return ''
  try {
    if (!fs.lstatSync(state.app).isDirectory()) return ''
    if (!fs.readFileSync(path.join(state.app, 'Contents', 'MacOS', 'oasis'), 'utf8').includes(`\ncd ${shQuote(state.home)} `)) return ''
  } catch { return '' }
  return fs.existsSync(path.join(state.home, 'scripts', 'oasis.mjs')) ? 'other' : 'gone'
}

/** Where the last lines say the Oasis opens from. On a Mac the app counts also when only its Desktop link was deleted. */
export function iconStands(state, exists) {
  if (state.app) return !exists(state.app) ? false : state.path !== state.app && state.path && exists(state.path) ? 'mac' : 'applications'
  return state.path && exists(state.path) ? 'desktop' : false
}

/** The starter the icon runs: the folder, the settings this start had, and `open`. Never the key. */
export function iconStarter({ platform, home, node, env }) {
  const set = ICON_ENV_KEYS.filter((k) => env[k])
  if (platform === 'win32') {
    // A batch file expands %; a quote or a line break would break out of set "K=V" (Merge Goat's LOW on e3682e46):
    // % is doubled, and a value with a quote or a line break gets no icon at all (said in one line by the caller).
    const bad = [...set.map((k) => env[k]), home, node].find((v) => /["\r\n]/.test(String(v)))
    if (bad !== undefined) throw new Error('a setting or path holds a quote or a line break, so the icon would not be safe')
    const cmd = (v) => String(v).replace(/%/g, '%%')
    // cmd reads a batch file in the computer's old alphabet: Windows profile paths can be misread. From chcp on it reads UTF-8.
    const plain = [...set.map((k) => env[k]), home, node].every((v) => /^[\x20-\x7e]*$/.test(String(v)))
    return ['@echo off', ...(plain ? [] : ['chcp 65001 >nul']), 'setlocal DisableDelayedExpansion', 'rem The Oasis desktop icon runs this: it opens the Oasis (and starts it if needed). No key in here.',
      ...set.map((k) => `set "${k}=${cmd(env[k])}"`), `cd /d "${cmd(home)}"`, `"${cmd(node)}" scripts\\oasis.mjs open`, ''].join('\r\n')
  }
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`
  return ['#!/bin/sh', '# The Oasis desktop icon runs this: it opens the Oasis (and starts it if needed). No key in here.',
    ...set.map((k) => `export ${k}=${q(env[k])}`), `cd ${q(home)} || exit 1`, `exec ${q(node)} scripts/oasis.mjs open`, ''].join('\n')
}

const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`

/**
 * What lies in Oasis.app: the plist and the script that runs. Nothing in it changes with a version, so an update does
 * not touch the app (macOS guards the apps in Applications against changes). No key in it.
 * LSUIElement: the script ends within seconds and never draws, so it does not bounce in the Dock. The two architecture
 * lines: without them a Mac with an Apple chip may ask to install Rosetta for an app whose program is a script.
 * @param {{ home: string, node: string, env: Record<string, string | undefined>, log: string }} o
 */
export function macAppFiles({ home, node, env, log }) {
  const set = ICON_ENV_KEYS.filter((k) => env[k])
  const alert = (words) => `/usr/bin/osascript -e ${shQuote(`display alert "The Oasis could not open" message "${words}"`)} >/dev/null 2>&1`
  return {
    'Contents/Info.plist': ['<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0"><dict>',
      ...[['CFBundleName', 'Oasis'], ['CFBundleDisplayName', 'Oasis'], ['CFBundleIdentifier', 'xyz.04515.oasis.local'], ['CFBundlePackageType', 'APPL'], ['CFBundleExecutable', 'oasis'], ['CFBundleIconFile', 'oasis'], ['CFBundleVersion', '1'], ['CFBundleShortVersionString', '1']].map(([k, v]) => `  <key>${k}</key><string>${v}</string>`),
      '  <key>LSUIElement</key><true/>', '  <key>LSRequiresNativeExecution</key><true/>',
      '  <key>LSArchitecturePriority</key><array><string>arm64</string><string>x86_64</string></array>',
      '</dict></plist>', ''].join('\n'),
    'Contents/MacOS/oasis': ['#!/bin/sh', '# Opens the Oasis (and starts it if needed). No key in here.',
      ...set.map((k) => `export ${k}=${shQuote(env[k])}`),
      `cd ${shQuote(home)} 2>/dev/null || { ${alert('Its folder is not where it was. Start it once from its new place.')}; exit 1; }`,
      // An update of Node (Homebrew) moves it to another folder: then the one the login shell finds.
      `node=${shQuote(node)}`, `[ -x "$node" ] || node=$("${'$'}{SHELL:-/bin/zsh}" -lc 'command -v node' 2>/dev/null | tail -n 1)`,
      `[ -x "$node" ] || { ${alert('Node.js is not on this Mac any more. Get it from nodejs.org, then open the Oasis again.')}; exit 1; }`,
      `mkdir -p ${shQuote(path.posix.dirname(log))}`,
      `"$node" scripts/oasis.mjs app >>${shQuote(log)} 2>&1 || ${alert('Look at logs/app.log in the Oasis folder.')}`, ''].join('\n'),
  }
}

/** The first folder for apps this person may write: everybody's, else their own.
 * @param {Record<string, string | undefined>} [env] */
export function applicationsFolder(env = process.env, user = os.homedir()) {
  if (env.OASIS_APPLICATIONS_DIR) return env.OASIS_APPLICATIONS_DIR // tests: never the real one
  try { fs.accessSync('/Applications', fs.constants.W_OK); return '/Applications' } catch { return path.join(user, 'Applications') }
}

/**
 * Oasis.app, and a link to it on the Desktop. Built beside its place and moved there whole. macOS asks the person before
 * a program may write to the Desktop; on a no the app is in Applications all the same, and the page says so.
 * `own`: our app from before (macAppMoved said so), replaced in its place; its link on the Desktop goes on leading to it.
 * @returns {{ app: string, link: string, refused: boolean }}
 */
export function makeMacApp({ applications, desktop, home, node, env, icon, old = null, own = '', run = spawnSync }) {
  const free = (folder, ext) => iconPlace({ desktop: folder, name: 'Oasis', ext, home, own: undefined, exists: (f) => { try { fs.lstatSync(f); return true } catch { return false } } })
  fs.mkdirSync(applications, { recursive: true })
  const app = own || free(applications, '.app')
  const fresh = path.join(path.dirname(app), `.oasis-${process.pid}-${randomBytes(4).toString('hex')}.app`)
  const before = `${fresh.slice(0, -4)}-before.app`
  try {
    for (const [name, text] of Object.entries(macAppFiles({ home, node, env, log: path.posix.join(home, 'logs', 'app.log') }))) {
      const file = path.join(fresh, name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, text, { mode: name.startsWith('Contents/MacOS/') ? 0o755 : 0o644 })
    }
    fs.mkdirSync(path.join(fresh, 'Contents', 'Resources'))
    fs.copyFileSync(icon, path.join(fresh, 'Contents', 'Resources', 'oasis.icns'))
    // Signed by this Mac for itself, so what the person allows it once stays allowed. Without it the app opens as well.
    try { run('/usr/bin/codesign', ['--force', '--sign', '-', fresh], { stdio: 'ignore', timeout: 20_000 }) } catch { /* no codesign here */ }
    if (own) fs.renameSync(own, before)
    try { fs.renameSync(fresh, app) } catch (error) { if (own) fs.renameSync(before, own); throw error }
  } finally { fs.rmSync(fresh, { recursive: true, force: true }) }
  if (own) { try { fs.rmSync(before, { recursive: true, force: true }) } catch { /* a hidden folder stays; the app is the new one */ } }
  let link = ''
  let refused = false
  if (desktop) {
    try {
      if (old && /\.command$/.test(old)) fs.rmSync(old, { force: true }) // the icon of before, and nothing else that may stand in the note
      // Only the app was deleted: its link of before leads to the new one again, no second one beside it.
      let same = false
      try { same = Boolean(old) && fs.readlinkSync(old) === app } catch { /* no link there */ }
      const at = same ? old : free(desktop, '')
      if (!same) fs.symlinkSync(app, at)
      link = at
    } catch { refused = true }
  }
  return { app, link, refused }
}

/**
 * The one question of an install, to a person at a terminal (no answer in 30 s: yes). Not asked when an agent, a script
 * or the one-line installer starts the Oasis: nobody could answer there, and the icon is made.
 */
export function wantsIconQuestion({ plan, installed, stdin, stdout, answered = '' }) {
  return plan === 'make' && !installed && !answered && Boolean(stdin) && Boolean(stdout)
}
/** 'yes', 'no', or null when it is neither. Enter alone is the recommended yes. */
export function yesOrNo(answer) {
  const said = String(answer ?? '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, ' ').trim()
  if (/^(|y|yes|yep|yeah|ja|ok|okay|sure|yes please|ja bitte)$/.test(said) && !(said === '' && String(answer ?? '').trim())) return 'yes'
  if (/^(n|no|nope|nah|nein|no thanks|no thank you|nein danke)$/.test(said)) return 'no'
  return null
}

/**
 * One question to a person at a terminal: 'yes', 'no' or 'stop'. Enter, or no answer for `wait`, is the recommended yes.
 * Ctrl+C and Ctrl+D stop everything (Hacker, 2 Jan: they counted as a yes, and a five-minute install went on). Something
 * that is neither a yes nor a no is asked once more, and then it is a no.
 */
export function askPerson(question, { input = process.stdin, output = process.stdout, wait = 30_000, terminal = undefined } = {}) {
  const rl = createInterface({ input, output, ...(terminal === undefined ? {} : { terminal }) })
  return new Promise((resolve) => {
    let over = false
    let timer
    const end = (answer) => { if (over) return; over = true; clearTimeout(timer); rl.close(); resolve(answer) }
    rl.on('SIGINT', () => { output.write('\n'); end('stop') })
    rl.on('close', () => end('stop'))
    const ask = (words, again) => {
      clearTimeout(timer)
      timer = setTimeout(() => { output.write('\n'); end('yes') }, wait)
      rl.question(words, (text) => {
        const said = yesOrNo(text)
        if (said || again) end(said ?? 'no')
        else ask('Please answer y or n: ', true)
      })
    }
    ask(question, false)
  })
}

/** False when the person stopped the start here: nothing is written then. */
async function askAboutIcon() {
  let state = null
  try { state = JSON.parse(fs.readFileSync(ICON_STATE(), 'utf8')) } catch { /* none yet */ }
  const plan = SLIM ? desktopIconPlan({ state, iconExists: false, version: oasisVersion(), disabled: iconDisabled() }) : 'none'
  if (!wantsIconQuestion({ plan, installed: INSTALLED, stdin: process.stdin.isTTY, stdout: process.stdout.isTTY, answered: iconWanted() ? 'yes' : '' })) return true
  const answer = await askPerson(process.platform === 'darwin'
    ? 'Put the Oasis into your Applications, with an icon on your Desktop? (recommended) [Y/n] '
    : 'Put an Oasis icon on your desktop? (recommended) [Y/n] ')
  if (answer === 'stop') return false
  if (answer === 'no') writeIconState({ declined: true })
  return true
}

/** `--icon`: yes without the question, and the way back after a no or a deleted icon. */
const iconWanted = () => args.includes('--icon')
const iconDisabled = () => process.env.OASIS_NO_DESKTOP_ICON === '1' || args.includes('--no-icon')
function writeIconState(state) {
  fs.mkdirSync(path.dirname(ICON_STATE()), { recursive: true })
  fs.writeFileSync(ICON_STATE(), JSON.stringify({ ...state, at: new Date().toISOString() }, null, 2))
}

/**
 * What PowerShell says to one question, with every letter as it is. It writes to a pipe in the computer's old alphabet
 * unless told otherwise: a user folder named Jänő came back as another name (the engine's powershell.js does the same).
 */
export function powershellSays(question, run = spawnSync) {
  const utf8 = 'try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) } catch { }; '
  return String(run('powershell', ['-NoProfile', '-Command', utf8 + question], { encoding: 'utf8', windowsHide: true, timeout: 15000 }).stdout || '').trim()
}

/**
 * The Windows shortcut itself. The usual writer (WScript.Shell) knows only the letters of the computer's old alphabet:
 * in the folder of a person named Jänő it saved nothing. For such a path the Windows shell fills an empty shortcut, and
 * it keeps every letter. All others keep the usual writer. Written beside its place and moved there when it is whole:
 * an icon that is there already stays as it is when the writing fails (Sol, 1 Jan 2027).
 */
export function writeShortcut({ file, target, home, icon }, run = spawnSync) {
  const fresh = path.join(path.dirname(file), `oasis-${process.pid}-${randomBytes(4).toString('hex')}.lnk`)
  const plain = [file, target, home, icon].every((v) => /^[\x20-\x7e]*$/.test(v))
  const fill = "$s.WorkingDirectory=$env:OASIS_ICON_HOME; $s.Description='Opens the Oasis'; "
  const ps = "$ErrorActionPreference='Stop'; " + (plain
    ? `$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:OASIS_ICON_FILE); $s.TargetPath=$env:OASIS_ICON_TARGET; ${fill}$s.WindowStyle=7; $s.IconLocation=$env:OASIS_ICON_ICO; $s.Save()`
    : `$f=$env:OASIS_ICON_FILE; $s=(New-Object -ComObject Shell.Application).NameSpace([IO.Path]::GetDirectoryName($f)).ParseName([IO.Path]::GetFileName($f)).GetLink; $s.Path=$env:OASIS_ICON_TARGET; ${fill}$s.ShowCommand=7; $s.SetIconLocation($env:OASIS_ICON_ICO, 0); $s.Save()`)
  if (!plain) {
    // the 76 bytes every .lnk begins with, and nothing in it yet
    const empty = Buffer.alloc(76)
    empty.writeUInt32LE(76, 0)
    Buffer.from('0114020000000000c000000000000046', 'hex').copy(empty, 4)
    empty.writeUInt32LE(0x80, 20) // its words are Unicode
    empty.writeUInt32LE(1, 60)
    fs.writeFileSync(fresh, empty, { flag: 'wx' })
  }
  const r = run('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 20000, env: { ...process.env, OASIS_ICON_FILE: fresh, OASIS_ICON_TARGET: target, OASIS_ICON_HOME: home, OASIS_ICON_ICO: icon } })
  try {
    if (r.status !== 0 || !fs.existsSync(fresh) || fs.statSync(fresh).size <= 76) throw new Error('the shortcut was not written')
    fs.renameSync(fresh, file)
  } finally { fs.rmSync(fresh, { force: true }) }
}

/** Where this Oasis's icon goes: never onto one that is not its own (two installs on one machine, or in folders of one name). */
export function iconPlace({ desktop, name, ext, home, own, exists = fs.existsSync }) {
  for (let n = 0; ; n++) {
    const file = path.join(desktop, `${name}${n ? ` (${path.basename(home)}${n > 1 ? ` ${n}` : ''})` : ''}${ext}`)
    if (file === own || !exists(file)) return file
  }
}

function desktopFolder() {
  // Tests and gate copies put it in a folder of their own, never on the real desktop
  if (process.env.OASIS_DESKTOP_DIR) return fs.existsSync(process.env.OASIS_DESKTOP_DIR) ? process.env.OASIS_DESKTOP_DIR : ''
  if (WIN) {
    const dir = powershellSays("[Environment]::GetFolderPath('Desktop')")
    return dir && fs.existsSync(dir) ? dir : ''
  }
  const dir = path.join(os.homedir(), 'Desktop')
  return fs.existsSync(dir) ? dir : ''
}

const ICON_STATE = () => path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'desktop-icon.json')

/** Makes or renames the icon; never stops a start (any failure is one line and the start goes on). */
function desktopIcon() {
  if (!SLIM) return
  const version = oasisVersion()
  let state = null
  try { state = JSON.parse(fs.readFileSync(ICON_STATE(), 'utf8')) } catch { /* none yet */ }
  const mac = process.platform === 'darwin'
  const plan = desktopIconPlan({ state, iconExists: !!(state?.app || state?.path) && fs.existsSync(state.app || state.path), version, disabled: iconDisabled(), mac, wanted: iconWanted(), moved: mac ? macAppMoved(state, HOME) : '' })
  if (plan === 'none') return
  try {
    if (plan === 'renew') {
      try {
        makeMacApp({ applications: path.dirname(state.app), desktop: '', home: HOME, node: process.execPath, env: process.env, icon: path.join(HOME, 'public', 'icons', 'oasis-local.icns'), own: state.app })
      } catch (error) {
        say(`(${state.app} still opens the folder it was made in, and your Mac did not let it be changed: ${String(error?.message || error).split('\n')[0]}. Delete it, then run \`node scripts/oasis.mjs start --icon\` here.)`)
        return
      }
      writeIconState({ ...state, home: HOME, version })
      say(`${state.app} opens the Oasis in this folder now.`)
      return
    }
    if (mac) {
      const made = makeMacApp({ applications: applicationsFolder(), desktop: desktopFolder(), home: HOME, node: process.execPath, env: process.env, icon: path.join(HOME, 'public', 'icons', 'oasis-local.icns'), old: state?.path })
      writeIconState({ path: made.link || made.app, app: made.app, home: HOME, name: 'Oasis', version, ...(made.refused ? { desktopRefused: true } : {}) })
      say(`The Oasis is in your Applications now: ${made.app}.${made.link ? ' An icon on your Desktop opens it too.' : made.refused ? ' Your Mac did not let it put an icon on the Desktop.' : ''} Don't want it? Delete it; it won't come back.`)
      return
    }
    const desktop = state?.path ? path.dirname(state.path) : desktopFolder()
    if (!desktop) return
    const name = iconName(version)
    const ext = WIN ? '.lnk' : '.desktop'
    const file = iconPlace({ desktop, name, ext, home: HOME, own: state?.path })
    const starterText = iconStarter({ platform: process.platform, home: HOME, node: process.execPath, env: process.env })
    if (WIN) {
      const starter = path.join(HOME, 'open-oasis.cmd')
      fs.writeFileSync(starter, starterText)
      writeShortcut({ file, target: starter, home: HOME, icon: path.join(HOME, 'public', 'icons', 'oasis-local.ico') })
    } else {
      const starter = path.join(HOME, 'open-oasis.sh')
      // The Desktop Entry spec escapes ", $, ` and \ inside Exec in two layers; a path holding one gets no icon
      // rather than a half-escaped line (Merge Goat's LOW on e3682e46)
      if (/["$`\\\r\n]/.test(starter)) throw new Error('the Oasis folder\'s path holds a character a desktop entry cannot carry safely')
      fs.writeFileSync(starter, starterText, { mode: 0o755 })
      fs.writeFileSync(file, ['[Desktop Entry]', 'Type=Application', `Name=${name}`, `Exec=sh "${starter}"`, `Icon=${path.join(HOME, 'public', 'icons', 'oasis-local-192.png')}`, 'Terminal=false', ''].join('\n'), { mode: 0o755 })
    }
    if (plan === 'rename' && state?.path && state.path !== file) fs.rmSync(state.path, { force: true })
    writeIconState({ path: file, name, version })
    say(plan === 'make'
      ? `Put an icon on your desktop: "${path.basename(file, ext)}". It opens the Oasis. Don't want it? Delete it; it won't come back.`
      : `Renamed the desktop icon to "${path.basename(file, ext)}".`)
  } catch (error) {
    say(`(No desktop icon: ${String(error?.message || error).split('\n')[0]}. The Oasis works the same; \`node scripts/oasis.mjs open\` opens it.)`)
  }
}

/** What Oasis.app runs: the same as `open`, with a word on the screen while a stopped Oasis starts (no window shows it). */
async function app() {
  if (!(await portOpen(WEB_PORT)) && process.platform === 'darwin') {
    try { spawn('/usr/bin/osascript', ['-e', 'display notification "It opens in your browser in a moment." with title "The Oasis is starting"'], { detached: true, stdio: 'ignore' }).unref() } catch { /* it starts all the same */ }
  }
  return open()
}

/** Opens the village in the default browser with the key; starts the Oasis first if it is not running. */
async function open() {
  if (!(await portOpen(WEB_PORT))) return start()
  if (process.env.OASIS_NO_OPEN) { say(`The Oasis is running at ${villageUrl()}.`); return 0 }
  openBrowser(REQUIRE_TOKEN ? villageUrl({ key: localToken() }) : villageUrl())
  say(`Opened ${villageUrl()} in your default browser${REQUIRE_TOKEN ? ", with this Oasis's key" : ''}.`)
  return 0
}

/** Copies text to the clipboard with the system's own tool; false when there is none. */
function copyToClipboard(text) {
  // Full paths where the system has a fixed one: on Windows a bare name is searched in the current folder (the
  // Oasis folder) before System32, so a clip.exe dropped there would get the key (Merge Goat, a70a9fd).
  const tools = WIN ? [[path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'clip.exe'), []]]
    : process.platform === 'darwin' ? [['/usr/bin/pbcopy', []]]
      : [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]]
  for (const [command, argv] of tools) {
    try {
      if (spawnSync(command, argv, { input: text, stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true }).status === 0) return true
    } catch {
      // not on this machine: the next one
    }
  }
  return false
}

/**
 * Another browser on this machine, on purpose: the address with the key goes to the clipboard, never to the output
 * (a log or a chat window would keep it). The key only opens this Oasis from this machine.
 */
function link() {
  if (!REQUIRE_TOKEN) { say(`This Oasis asks for no key: open ${villageUrl()} in any browser on this machine.`); return 0 }
  if (copyToClipboard(villageUrl({ key: localToken() }))) {
    say("The village's address, with this Oasis's key, is on the clipboard: paste it into the other browser's address bar, on this machine. It is not printed, so it stays out of logs and chats; a clipboard history keeps it (clear it there if yours is synced to other devices). The key only opens this Oasis from this machine.")
    return 0
  }
  say('No clipboard tool was found (on Linux: wl-copy, xclip or xsel). The default browser can always open it: node scripts/oasis.mjs open')
  return 1
}

async function status() {
  const [engine, web] = await Promise.all([portOpen(ENGINE_PORT), portOpen(WEB_PORT)])
  say(`Engine (port ${ENGINE_PORT}): ${engine ? 'running' : 'not running'}`)
  say(`World  (port ${WEB_PORT}): ${web ? 'running' : 'not running'}`)
  // "slim" was the cut's internal name: say which Oasis this is (a newcomer's agent read "slim" as "not the full one").
  let worlds = 0
  try { worlds = fs.readdirSync(path.join(HOME, 'prisma', 'default-worlds')).filter((f) => f.endsWith('.world.json')).length } catch { /* none */ }
  const edition = SLIM ? `the packaged Oasis${worlds ? (worlds > 1 ? ` (full: ${worlds} worlds)` : ' (small: 1 world)') : ''}` : 'the workshop (a full checkout)'
  say(`Edition: ${edition}${oasisVersion() ? `, version ${oasisVersion()}` : ''}, in ${HOME}`)
  say(`Local key: ${REQUIRE_TOKEN ? 'on (only this machine may talk to the Oasis). `node scripts/oasis.mjs open` opens it with the key; `node scripts/oasis.mjs link` puts the address with the key on the clipboard for another browser' : 'off'}`)
  return 0
}

function killTree(pid) {
  if (WIN) spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
  else {
    try { process.kill(-pid, 'SIGTERM') } catch { try { process.kill(pid, 'SIGTERM') } catch { /* already gone */ } }
  }
}

function stop() {
  const run = readRun()
  const stopped = []
  for (const name of ['web', 'engine']) {
    if (alive(run[name])) { killTree(run[name]); stopped.push(name === 'web' ? 'world' : 'engine') }
    delete run[name]
  }
  writeRun(run)
  say(stopped.length ? `Stopped the ${stopped.join(' and the ')}.` : 'Nothing that this script started is running.')
  return 0
}

async function main() {
  if (Number(process.versions.node.split('.')[0]) < 20) {
    say(`The Oasis needs Node.js 20 or later (this is ${process.versions.node}). Get the current one: the LTS installer from nodejs.org; then open a new terminal and run this again.`)
    return 6
  }
  if (process.platform === 'darwin') {
    const login = loginShellPath()
    if (login) process.env.PATH = mergePath(process.env.PATH || '', login)
  }
  const command = args[0] || 'start'
  if (command === 'start') return INSTALLED ? installedStart() : start()
  if (command === 'setup') return (await setup()) ? 0 : 6
  if (command === 'open') return open()
  if (command === 'app') return app()
  if (command === 'update') return updateCommand()
  if (command === 'link') return link()
  if (command === 'status') return status()
  if (command === 'stop') return stop()
  say('Usage: node scripts/oasis.mjs start | open | link | update | setup | status | stop')
  return 1
}

/** The real path of a file (through links), or the path itself. */
const realOf = (p) => { try { return fs.realpathSync(p) } catch { return path.resolve(p) } }
// Started through a link (an updated install's `app` is one), argv[1] is the link's path: compare real paths.
if (process.argv[1] && realOf(process.argv[1]) === realOf(fileURLToPath(import.meta.url))) {
  main().then((code) => process.exit(code))
}
