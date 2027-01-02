// Tyler's studio pack on the page server (server only: it reads the disk): where the pack is inside this Oasis, and how
// far its one-time setup is in a Tyler folder (a Python package and a speech model, about 0.5 GB), for the Make Video
// button's "Getting Tyler's tools ready: x of y". The pack's own setup writes what is measured here.

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { privatePython } from '../../../packages/oasis-agent-engine/src/voice-python.js'
// A type only: summon-tyler.ts is page code, and a value from it brings the page's store into the server route (the build stops).
import type { TylerSetup } from './summon-tyler'
import { tylerAllowRules, type TylerAllowFile, type TylerAllowRules } from './tyler-allow'

/** The pack inside this Oasis (Tyler's, committed into af_oasis; the package carries it). */
export const TYLER_PACK_DIR = path.join('packages', 'tyler-studio')
/** What the setup puts in .venv and .cache (Tyler, measured on a fresh copy 4 Dec: 419 + 487 = 906 MB on disk, + 84 MB for Diarization 6 Dec = about 990; about 2 minutes on a
 * fast line, about 5 on an ordinary one). Keep it equal to TYLER_SETUP_MB in summon-tyler.ts, and tell the front page's size owner. */
export const TYLER_SETUP_BYTES = 990e6
/** The folders the setup fills, inside a Tyler folder, and the file it leaves when it is done. */
export const TYLER_SETUP_DIRS = ['.venv', '.cache', '.python']
export const TYLER_SETUP_DONE = '.setup-done'
/** What setup.py writes into it (SETUP_MARK there). On Windows an older mark counts as not done, once: the next start of the setup fetches
 * the C++ runtime (17 s). studio-run.ts only asks whether the mark is there, so a Studio that works goes on working meanwhile. */
const SETUP_MARK = '2'
export function tylerSetupDone(cwd: string, platform: NodeJS.Platform = process.platform): boolean {
  try { return fs.readFileSync(path.join(cwd, TYLER_SETUP_DONE), 'utf8').trim() === SETUP_MARK || platform !== 'win32' } catch { return false }
}

/** The setup is done but the speaker models are not there (tylerVoicesMissing): said wherever "ready" is said. */
function voicesMissingLine(why: 'changed' | 'offline' | 'missing'): string {
  const reason = why === 'changed' ? 'the maker of one file it needs replaced it, and the new one is not checked yet.'
    : why === 'offline' ? 'one file it needs did not download.' : 'one file it needs is missing.'
  return `The Studio cannot tell voices apart yet: ${reason}`
}

/** A finished setup without its two speaker models: the line that says so, else null (also for a setup from before 1 Jan 2027, whose config
 *  has no reason). The files themselves are looked at, so it ends by itself once they are there. */
export function tylerVoicesMissing(cwd: string): string | null {
  if (!tylerSetupDone(cwd)) return null
  let config: { diarization?: unknown; diarization_why?: unknown } = {}
  try { config = JSON.parse(fs.readFileSync(path.join(cwd, 'config.json'), 'utf8')) as typeof config } catch { /* no config: the default place */ }
  const places = [typeof config?.diarization === 'string' ? config.diarization : '', path.join(cwd, '.cache', 'diarization')]
  if (places.some(dir => dir && fs.existsSync(path.join(dir, 'segmentation.onnx')) && fs.existsSync(path.join(dir, 'embedding.onnx')))) return null
  // A second try that stopped before it came to the models says its own reason, not the old one (Sol); here, so every place says the same (Academy).
  const run = runs().get(path.resolve(cwd))
  if (run?.again && run.error) return `The Studio cannot tell voices apart yet. The last try stopped: ${run.error}`
  const why = config?.diarization_why
  return voicesMissingLine(why === 'changed' || why === 'offline' ? why : 'missing')
}

export function tylerPackSource(root: string = process.cwd()): string {
  return path.join(root, TYLER_PACK_DIR)
}

function sizeOf(dir: string, budget = { files: 200_000 }): number {
  let total = 0
  let entries: fs.Dirent[] = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return 0 }
  for (const entry of entries) {
    if (--budget.files < 0) break
    const full = path.join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) total += sizeOf(full, budget)
    else if (entry.isFile()) { try { total += fs.statSync(full).size } catch { /* gone */ } }
  }
  return total
}


/** How far a Tyler folder's setup is. Pure apart from reading the folder: tested with a temporary one. */
export function tylerSetupProgress(cwd: string): TylerSetup {
  const run = runs().get(path.resolve(cwd))
  if (tylerSetupDone(cwd) && !(run?.again && run.running)) {
    const voices = tylerVoicesMissing(cwd)
    return { done: true, started: true, bytes: TYLER_SETUP_BYTES, expected: TYLER_SETUP_BYTES, error: null, ...(voices ? { voices } : {}) }
  }
  const present = TYLER_SETUP_DIRS.filter(dir => fs.existsSync(path.join(cwd, dir)))
  const bytes = present.reduce((sum, dir) => sum + sizeOf(path.join(cwd, dir)), 0)
  return { done: false, started: present.length > 0 || Boolean(run?.running), bytes, expected: TYLER_SETUP_BYTES, error: run && !run.running ? run.error : null }
}

// The one-time setup, started at summon (Tyler, 1 Dec: '<python> setup.py --oasis-root <the Oasis>' in his folder; it
// prints "SETUP n/5: …" then "SETUP DONE" or "SETUP FAILED: <why>"). One run per folder at a time; its last word is
// kept for GET /api/studio/tyler. The command is fixed here: no part of it comes from a request.
interface SetupRun { running: boolean; /** A second try for the speaker models, still going. */ again?: boolean; error: string | null }
const g = globalThis as unknown as { __oasisTylerSetups?: Map<string, SetupRun> }
const runs = () => (g.__oasisTylerSetups ||= new Map())

/** The Python the Oasis's voice typing uses: OASIS_STT_PYTHON, else 'py -3.13' on Windows (then 'py -3'), else python3. */
export function tylerPython(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Array<[string, string[]]> {
  if (env.OASIS_STT_PYTHON) return [[env.OASIS_STT_PYTHON, []]]
  return platform === 'win32' ? [['py', ['-3.13']], ['py', ['-3']], ['python', []]] : [['python3', []], ['python', []]]
}

/** Starts the setup in a Tyler folder unless it is done or already running. `again`: also when only the speaker models are missing. */
export function startTylerSetup(cwd: string, oasisRoot: string = process.cwd(), own: (folder: string) => Promise<string> = folder => privatePython(folder, undefined), again = false): void {
  const key = path.resolve(cwd)
  const retry = again && tylerVoicesMissing(cwd) !== null
  if ((tylerSetupDone(cwd) && !retry) || runs().get(key)?.running) return
  const run: SetupRun = { running: true, error: null, ...(retry ? { again: true } : {}) }
  runs().set(key, run)
  const python = tylerPython().find(([cmd, args]) => newEnough(spawnSync(cmd, [...args, '--version'], { windowsHide: true, timeout: 10_000 })))
  if (python) { runSetup(python, cwd, oasisRoot, run); return }
  // No Python the tools can use (none at all, or an older one): the same own copy voice typing brings (voice-python.js: pinned,
  // sha256-checked, about 25 MB), kept in his own folder, so an update of the Oasis can't take it from under the tools.
  void own(path.join(cwd, '.python')).then(
    exe => runSetup([exe, []], cwd, oasisRoot, run),
    (error: Error) => { run.running = false; run.error = `the tools need Python and its download did not work (${error.message}). Check the internet connection, then try again.` },
  )
}

/** The oldest Python the pinned tools take (setup.py MIN_PY). An older one used to send setup.py looking for another, or fail. */
const MIN_MINOR = 12
export function newEnough(r: { status: number | null; stdout?: Buffer | string | null }): boolean {
  const m = /^Python 3\.(\d+)/.exec(String(r.stdout ?? '').trim())
  return r.status === 0 && Boolean(m) && Number(m![1]) >= MIN_MINOR
}

function runSetup(python: [string, string[]], cwd: string, oasisRoot: string, run: SetupRun): void {
  const child = spawn(python[0], [...python[1], 'setup.py', '--oasis-root', oasisRoot], { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let last = ''
  child.stdout?.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(String.fromCharCode(10)).map(part => part.replace(String.fromCharCode(13), ''))) {
      const failed = line.match(/^SETUP FAILED: (.*)$/)
      if (failed) run.error = failed[1].trim()
      if (line.trim()) last = line.trim()
    }
  })
  child.stderr?.on('data', () => { /* pip's own noise: the SETUP lines say what matters */ })
  child.on('error', error => { run.running = false; run.error = `Tyler's setup could not start: ${error.message}` })
  child.on('close', code => {
    run.running = false
    if (code !== 0 && !run.error) run.error = `Tyler's setup stopped (${last || `exit ${code}`})`
  })
}

/** What is at this path without following a link: 'none', 'link', 'dir' or 'file'. */
function kindAt(target: string): 'none' | 'link' | 'dir' | 'file' {
  try {
    const stat = fs.lstatSync(target)
    return stat.isSymbolicLink() ? 'link' : stat.isDirectory() ? 'dir' : 'file'
  } catch {
    return 'none'
  }
}

/** A real folder, or a link the person made to one (only ever asked of the two bases, never of anything below them). */
function isFolder(target: string): boolean {
  const kind = kindAt(target)
  if (kind === 'dir') return true
  if (kind !== 'link') return false
  try { return fs.statSync(target).isDirectory() } catch { return false }
}

/** The same bytes in both files. */
function sameContent(a: string, b: string): boolean {
  try { return fs.readFileSync(a).equals(fs.readFileSync(b)) } catch { return false }
}

/**
 * Puts the pack into the Tyler folder: a pack file that is missing is copied, and one whose content differs is
 * replaced, so a fixed setup.py or CLAUDE.md reaches a machine that summoned Tyler before (Merge Goat on 000c1ac4).
 * What a Tyler folder makes for itself (OWN_STATE) is never taken from the pack: in a checkout someone ran the tools in, it is there too.
 * Everything else in the folder (his work, config.json, .venv, .cache) is left alone. No links followed on either
 * side: a link already in the folder (dangling or not), or a folder that is a link, is left alone and nothing is
 * written through it (Merge Goat on 4edb85ad). A replaced file is written beside it and renamed over it.
 */
const OWN_STATE = new Set(['config.json', TYLER_SETUP_DONE, ...TYLER_SETUP_DIRS, '__pycache__', 'work'])
export function copyPack(from: string, to: string, top = true): void {
  if (kindAt(to) === 'none') fs.mkdirSync(to, { recursive: true })
  if (kindAt(to) !== 'dir') return
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isSymbolicLink() || (top && OWN_STATE.has(entry.name))) continue
    if (entry.isDirectory()) { copyPack(source, target, false); continue }
    if (!entry.isFile()) continue
    const there = kindAt(target)
    if (there === 'none') {
      try { fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
    } else if (there === 'file' && !sameContent(source, target)) {
      const fresh = `${target}.oasis-new`
      fs.rmSync(fresh, { force: true })
      fs.copyFileSync(source, fresh, fs.constants.COPYFILE_EXCL)
      fs.renameSync(fresh, target)
    }
  }
}

/**
 * An update of the Oasis brings a new prompt and new tools together, but the tools run in a Tyler folder made earlier: Make Video
 * brings that folder up to date first (Sol Reviewer on bca0ac53: the new prompt asked an old studio_job.py for --hear). No Tyler
 * folder yet: nothing, the summon makes it. -> null when it is up to date, else why not.
 */
export function refreshPack(source: string, studioRoot: string): string | null {
  const cwd = path.join(studioRoot, 'tyler')
  if (kindAt(path.join(cwd, 'studio_job.py')) !== 'file') return null
  try { copyPack(source, cwd); return null } catch (error) { return error instanceof Error ? error.message : String(error) }
}

/**
 * Makes every folder his list names (Anorak, 2 Dec 04:38, Hustler's pass 4: on a fresh copy work/inbox did not exist, and
 * the engine rightly refuses a write under a root that does not exist, so his first Write was refused). Each folder is
 * made one level at a time from the base it sits in (his folder or the studio folder), never through a link and never
 * over a file. -> null when all exist as real folders, else the first that could not be made.
 */
export function ensureTylerFolders(folders: string[], bases: string[]): string | null {
  for (const folder of folders) {
    const target = path.resolve(folder)
    const base = bases.map(b => path.resolve(b)).filter(b => target === b || target.startsWith(b + path.sep)).sort((a, b) => b.length - a.length)[0]
    if (!base) return folder
    if (kindAt(base) === 'none') { try { fs.mkdirSync(base, { recursive: true }) } catch { return folder } }
    // The base itself may be a link the person chose (a studio folder in a synced drive: Merge Goat, 2 Dec); below it,
    // nothing is followed.
    if (!isFolder(base)) return folder
    let at = base
    for (const part of path.relative(base, target).split(path.sep).filter(Boolean)) {
      at = path.join(at, part)
      const kind = kindAt(at)
      if (kind === 'none') { try { fs.mkdirSync(at) } catch { return folder } }
      else if (kind !== 'dir') return folder
    }
  }
  return null
}

/**
 * His folder for a summon, from the pack inside this Oasis: the pack copied in, his allowed list filled for this computer
 * (allow.json, tyler-allow.ts), and every folder that list names made before he exists, so the list and the disk always
 * agree (Anorak, 2 Dec 04:38). A folder that cannot be made fails the summon with a plain line. Tested from an empty
 * studio folder.
 */
export function prepareTylerFolder(source: string, studioRoot: string, platform: NodeJS.Platform = process.platform):
  { ok: true; cwd: string; allowRules: TylerAllowRules | null } | { ok: false; error: string } {
  const cwd = path.join(studioRoot, 'tyler')
  try {
    copyPack(source, cwd)
  } catch (error) {
    return { ok: false, error: `Tyler's folder could not be made: ${error instanceof Error ? error.message : String(error)}` }
  }
  let allowRules: TylerAllowRules | null = null
  const listFile = path.join(source, 'allow.json')
  // An older pack without a list: summoned as before, asking. A list that is there but broken never quietly becomes
  // an asking Tyler (Merge Goat, 2 Dec): the summon stops and says so.
  if (fs.existsSync(listFile)) {
    try {
      allowRules = tylerAllowRules(JSON.parse(fs.readFileSync(listFile, 'utf8')) as TylerAllowFile, { ty: cwd, studio: studioRoot, platform })
    } catch (error) {
      return { ok: false, error: `Tyler's allowed list in this Oasis is broken (${error instanceof Error ? error.message : String(error)}); the summon stopped. Update the Oasis, then press Make Video again.` }
    }
    if (!allowRules) return { ok: false, error: "Tyler's allowed list in this Oasis is empty; the summon stopped. Update the Oasis, then press Make Video again." }
  }
  if (allowRules) {
    const missing = ensureTylerFolders([...allowRules.writeUnder, ...allowRules.readUnder], [cwd, studioRoot])
    if (missing) return { ok: false, error: `Tyler's folder ${missing} could not be made (a file or a link is in its place, or no permission); the summon stopped. Move it away, then press Make Video again.` }
  }
  return { ok: true, cwd, allowRules }
}
