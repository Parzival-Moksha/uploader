// The Studio's one tool for Tyler: studio_run (Anorak, 2 Dec 03:44: "TYLER GETS NO SHELL AT ALL"; three ways round his
// shell rules in one night, each fix opening the next). Fixed verbs, run by the page server itself as a process with an
// argument list: no shell, nothing to chain, nothing to cd.
//   setup                the pack's one-time setup (tyler-pack.ts startTylerSetup); answers how far it is
//   job    <job id>      <venv python> -I studio_job.py --job-file work/inbox/<id>.txt
//   thumbs <job id>      <venv python> -I studio_job.py --thumbs   work/inbox/<id>.txt
// The job id is checked as an id; the working folder is <studio>/tyler; the program is the Python his config.json names,
// and only when it really is inside his folder; the job file must be a real file in work/inbox. One run at a time. The
// output comes back as the tool's result (its last lines). Server only.
import { spawn as nodeSpawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { TYLER_SETUP_DONE, startTylerSetup, tylerSetupProgress } from './tyler-pack'

export const STUDIO_RUN_VERBS = ['setup', 'job', 'thumbs'] as const
export type StudioRunVerb = (typeof STUDIO_RUN_VERBS)[number]
/** A Make Video job's id, as the make route writes it (studio-20261202-021752). */
export const STUDIO_JOB_ID = /^studio-[0-9-]{6,40}$/
// Tyler's times (2 Dec): a 30-min clip on a CPU; thumbnails; the setup's downloads.
const RUN_TIMEOUT_MS = { job: 30 * 60_000, thumbs: 5 * 60_000 } as const
export const SETUP_WAIT_MS = 20 * 60_000
const OUTPUT_TAIL = 6000

export interface StudioRunResult { ok: boolean; message: string; output?: string; exit?: number | null }

/** The real path, or null. */
function real(p: string): string | null { try { return fs.realpathSync(p) } catch { return null } }
/** Is `inner` the folder `outer` or inside it (real paths, case-insensitive on Windows)? */
export function inside(outer: string, inner: string, platform: NodeJS.Platform = process.platform): boolean {
  const norm = (p: string) => (platform === 'win32' ? p.toLowerCase() : p)
  const rel = path.relative(norm(outer), norm(inner))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * The program and arguments for a job or thumbs run, checked: his config.json's python, really inside his folder; the
 * job id an id; the job file a real file in work/inbox. -> { cmd, args } or { error }.
 */
export function studioRunCommand(ty: string, verb: 'job' | 'thumbs', job: unknown): { cmd: string; args: string[] } | { error: string } {
  if (typeof job !== 'string' || !STUDIO_JOB_ID.test(job)) return { error: 'job: the job id from the Make Video message (studio-<digits and dashes>)' }
  const tyReal = real(ty)
  if (!tyReal) return { error: "Tyler's folder isn't there: press Make Video to summon him first" }
  let python: unknown = null
  try { python = JSON.parse(fs.readFileSync(path.join(ty, 'config.json'), 'utf8')).python } catch { /* below */ }
  if (!fs.existsSync(path.join(ty, TYLER_SETUP_DONE))) return { error: "the setup isn't finished: run studio_run setup first" }
  if (typeof python !== 'string' || !python.trim()) return { error: "no python in his config.json: the setup isn't finished (studio_run setup)" }
  const pyReal = real(path.resolve(ty, python))
  const venvReal = real(path.join(ty, '.venv'))
  if (!pyReal || !venvReal || !inside(venvReal, pyReal)) return { error: 'the python in config.json is not inside his .venv' }
  const jobFile = path.join('work', 'inbox', `${job}.txt`)
  const jobReal = real(path.join(ty, jobFile))
  if (!jobReal || !inside(path.join(tyReal, 'work', 'inbox'), jobReal) || !fs.statSync(jobReal).isFile()) return { error: `no job file ${jobFile.replace(/\\/g, '/')} in his folder: Make Video writes it first` }
  return { cmd: pyReal, args: ['-I', 'studio_job.py', verb === 'job' ? '--job-file' : '--thumbs', jobFile.replace(/\\/g, '/')] }
}

let running: string | null = null

/** Run one job or thumbs: no shell, cwd his folder; the output's last lines come back. */
export function runStudio(ty: string, verb: 'job' | 'thumbs', job: unknown, spawn: typeof nodeSpawn = nodeSpawn, hooks: { onStart?: (pid: number | undefined) => void } = {}): Promise<StudioRunResult> {
  if (running) return Promise.resolve({ ok: false, message: `another studio run is going (${running}): wait for it` })
  const c = studioRunCommand(ty, verb, job)
  if ('error' in c) return Promise.resolve({ ok: false, message: c.error })
  running = `${verb} ${job}`
  return new Promise((resolve) => {
    let out = ''
    const keep = (chunk: Buffer) => { out = (out + chunk.toString('utf8')).slice(-OUTPUT_TAIL * 4) }
    let child: ReturnType<typeof nodeSpawn>
    try {
      child = spawn(c.cmd, c.args, { cwd: ty, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      running = null
      resolve({ ok: false, message: `could not start: ${(e as Error).message}` })
      return
    }
    const timer = setTimeout(() => { try { child.kill() } catch { /* gone */ } }, RUN_TIMEOUT_MS[verb])
    // Its small figure beside the Studio's agent (studio-build-file.ts) learns the process to watch.
    try { hooks.onStart?.(child.pid) } catch { /* no figure */ }
    child.stdout?.on('data', keep)
    child.stderr?.on('data', keep)
    child.on('error', (e) => { clearTimeout(timer); running = null; resolve({ ok: false, message: `could not start: ${e.message}` }) })
    child.on('close', (code) => {
      clearTimeout(timer)
      running = null
      const output = out.slice(-OUTPUT_TAIL)
      resolve({ ok: code === 0, exit: code, output, message: code === 0 ? `${verb} ${job}: done` : `${verb} ${job}: ended with code ${code}` })
    })
  })
}

/**
 * The one-time setup: the summon's own fixed run (tyler-pack.ts: the system Python, setup.py --oasis-root <the Oasis>,
 * no shell), started if it is neither done nor running, then waited for (up to 20 minutes): how far it got.
 */
export async function runStudioSetup(ty: string, oasisRoot: string, deps: { start?: typeof startTylerSetup; progress?: typeof tylerSetupProgress; waitMs?: number; stepMs?: number } = {}): Promise<StudioRunResult> {
  const start = deps.start ?? startTylerSetup
  const progress = deps.progress ?? tylerSetupProgress
  if (!real(ty)) return { ok: false, message: "Tyler's folder isn't there: press Make Video to summon him first" }
  start(ty, oasisRoot)
  const until = Date.now() + (deps.waitMs ?? SETUP_WAIT_MS)
  for (;;) {
    const p = progress(ty)
    if (p.done) return { ok: true, message: 'SETUP DONE: studio_run job and thumbs can run' }
    if (p.error) return { ok: false, message: `SETUP FAILED: ${p.error}` }
    if (Date.now() >= until) return { ok: false, message: `the setup is still running (${Math.round(p.bytes / 1e6)} of about ${Math.round(p.expected / 1e6)} MB): call studio_run setup again` }
    await new Promise((r) => setTimeout(r, deps.stepMs ?? 2000))
  }
}
