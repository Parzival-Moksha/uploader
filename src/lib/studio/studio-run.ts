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
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { TYLER_SETUP_DONE, refreshPack, startTylerSetup, tylerPackSource, tylerSetupProgress } from './tyler-pack'

export const STUDIO_RUN_VERBS = ['setup', 'job', 'thumbs'] as const
export type StudioRunVerb = (typeof STUDIO_RUN_VERBS)[number]
/** A Make Video job's id, as the make route writes it (studio-20261202-021752). */
export const STUDIO_JOB_ID = /^studio-[0-9-]{6,40}$/
// Tyler's times (4 Dec): a clip may run 2 hours (studio_job MAX_S); on a CPU about 0.75 x its length plus the render, so 150 min.
const RUN_TIMEOUT_MS = { job: 150 * 60_000, thumbs: 5 * 60_000 } as const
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
  if (!jobReal || !inside(path.join(tyReal, 'work', 'inbox'), jobReal) || !fs.statSync(jobReal).isFile()) return { error: `no job file ${jobFile.replace(/\\/g, '/')} in his folder. Make Video saves it at the press; if it is missing, save the Make Video message there VERBATIM with your file-writing tool, every line from its first line STUDIO JOB on, never retyped from the settings, then run again` }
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
    if (p.done) return { ok: true, message: `SETUP DONE: studio_run job and thumbs can run${p.voices ? `. ${p.voices} Videos are made without speaker labels` : ''}` }
    if (p.error) return { ok: false, message: `SETUP FAILED: ${p.error}` }
    if (Date.now() >= until) return { ok: false, message: `the setup is still running (${Math.round(Math.min(p.bytes, p.expected) / 1e6)} of about ${Math.round(p.expected / 1e6)} MB on disk): call studio_run setup again` }
    await new Promise((r) => setTimeout(r, deps.stepMs ?? 2000))
  }
}

// ─── in the background (Anorak 4 Dec 14:37; lib/studio/studio-job.ts) ────────────────────────────────────────────────

export interface StartOptions {
  studioRoot: string
  /** This page server's own address and the engine's, for the runner. */
  base: string
  engine: string | null
  /** The Studio's agent, by name (the setting studioAgent). */
  agent: string
  /** Its small figure beside that agent (studio-build-file.ts): the file and its body, or null. */
  build?: { file: string; body: Record<string, unknown> } | null
  /** Where the results go for a job no Make Video press started (a skill's): a world the calling agent may change. */
  worldId?: string | null
  /** The pack this Tyler folder is brought up to date from: this Oasis's own; null leaves the folder as it is. */
  packFrom?: string | null
  runnerPath?: string
  spawn?: typeof nodeSpawn
  waitMs?: number
  stepMs?: number
  isAlive?: (pid: number | null | undefined) => boolean
}

/** The world a job's Make Video press was in (the make route writes <studio>/runs/<job>.where.json). */
function whereOf(runsDir: string, job: string): string | null {
  try {
    const w = JSON.parse(fs.readFileSync(path.join(runsDir, `${job}.where.json`), 'utf8')) as { worldId?: unknown }
    return typeof w.worldId === 'string' && /^world-[a-z0-9-]{4,60}$/i.test(w.worldId) ? w.worldId : null
  } catch { return null }
}

/**
 * Start a job or thumbs run in the background and answer within about 40 s: the end itself when the run ended by then
 * (as runStudio did), else STUDIO JOB STARTED. The same run going: RUNNING; another one: refused with its line.
 */
export async function startStudioRun(ty: string, verb: 'job' | 'thumbs', job: unknown, o: StartOptions): Promise<StudioRunResult & { data?: Record<string, unknown> }> {
  const { RUN_ANSWER_WAIT_MS, RUN_FILE, activeRun, readRun, statusLine, studioRunsDir, writeRun, alive } = await import('./studio-job')
  const isAlive = o.isAlive ?? alive
  const head = verb === 'thumbs' ? 'STUDIO THUMBS' : 'STUDIO JOB'
  const c = studioRunCommand(ty, verb, job)
  if ('error' in c) return { ok: false, message: c.error }
  const id = job as string
  const runsDir = studioRunsDir(o.studioRoot)
  const callT0 = Date.now()
  const until = callT0 + (o.waitMs ?? RUN_ANSWER_WAIT_MS)
  const step = o.stepMs ?? 1000
  let going = activeRun(runsDir, isAlive)
  // The same job's thumbs going (the job's runner starts one when Thumbnail is on): the agent's call carries its upload
  // text, so it waits for that run to end and then makes its own, inside the same answer time. Never two runners on one
  // run file (0.7.8 release test, 7 Dec: studio-job.ts RUN_START_GRACE_MS).
  while (verb === 'thumbs' && going && going.job === id && going.verb === verb && Date.now() < until) {
    await new Promise((r) => setTimeout(r, step))
    going = activeRun(runsDir, isAlive)
  }
  if (going && going.job === id && going.verb === verb) return { ok: true, message: `${head} RUNNING ${id}: ${statusLine(going)}`, data: { job: id, state: going.state, line: statusLine(going) } }
  if (going) return { ok: false, message: `another job (${going.job}) is running: ${statusLine(going)}; call again when it is done` }

  // A job no press started (a skill's) meets an older Tyler folder too: the tools first, as Make Video does.
  const stale = o.packFrom === null ? null : refreshPack(o.packFrom ?? tylerPackSource(), o.studioRoot)
  if (stale) return { ok: false, message: `${head} NOT STARTED ${id}: Tyler's tools could not be brought up to date (${stale}); call again in a moment` }

  const runFile = RUN_FILE(runsDir, verb, id)
  const token = crypto.randomBytes(16).toString('hex')
  writeRun(runFile, { job: id, verb, state: 'running', token, startedAt: Date.now(), worldId: whereOf(runsDir, id) ?? o.worldId ?? null })
  const specFile = runFile.replace(/\.json$/, '.spec.json')
  fs.writeFileSync(specFile, JSON.stringify({ runFile, cmd: c.cmd, args: c.args, cwd: ty, timeoutMs: RUN_TIMEOUT_MS[verb], base: o.base, engine: o.engine, agent: o.agent, buildFile: o.build?.file ?? null, buildBody: o.build?.body ?? null }))
  const runner = o.runnerPath ?? path.join(process.cwd(), 'scripts', 'studio-job-run.mjs')
  try {
    const child = (o.spawn ?? nodeSpawn)(process.execPath, [runner, specFile], { detached: true, stdio: 'ignore', windowsHide: true, shell: false })
    child.unref()
  } catch (e) {
    writeRun(runFile, { ...(readRun(runFile) as NonNullable<ReturnType<typeof readRun>>), state: 'failed', error: `could not start: ${(e as Error).message}`, endedAt: Date.now() })
    return { ok: false, message: `${head} FAILED ${id}\nerror: could not start: ${(e as Error).message}` }
  }

  // Wait a little: a short clip ends inside the call, and then the answer is the end itself, as before.
  const t0 = Date.now()
  for (;;) {
    await new Promise((r) => setTimeout(r, step))
    const r = readRun(runFile)
    if (r && (r.state === 'done' || r.state === 'failed')) {
      writeRun(runFile, { ...(readRun(runFile) || r), answered: true })
      const out = JSON.stringify(r.result ?? {})
      return r.state === 'done'
        ? { ok: true, message: `${head} DONE ${id}\nplaced: ${r.placed?.length ? r.placed.join(', ') : 'nothing by the Oasis: place them yourself as your step 3 says'}`, output: out, exit: 0, data: { job: id, state: 'done', placed: r.placed ?? [] } }
        : { ok: false, message: `${head} FAILED ${id}\nerror: ${r.error || 'no answer'}`, output: (r.lastLines || []).join('\n'), exit: null, data: { job: id, state: 'failed' } }
    }
    // No runner 10 s on (node missing, the script missing), or one that died before writing its end.
    if (r && Date.now() - t0 > 10_000 && (!r.runnerPid || !isAlive(r.runnerPid))) {
      const again = readRun(runFile)
      if (again && (again.state === 'done' || again.state === 'failed')) continue
      writeRun(runFile, { ...(again || r), state: 'failed', error: r.runnerPid ? 'its process ended without an answer' : 'the background runner did not start', endedAt: Date.now() })
      return { ok: false, message: `${head} FAILED ${id}\nerror: ${r.runnerPid ? 'its process ended without an answer' : 'the background runner did not start'}` }
    }
    if (Date.now() >= until) {
      const line = r ? statusLine(r) : 'starting'
      const left = r?.leftS != null ? `about ${Math.max(1, Math.round(r.leftS / 60))} min` : 'it says how long once it has heard the clip'
      return {
        ok: true,
        message: `${head} STARTED ${id}: ${left}. It runs in the background; when it ends you get a message "${head} DONE ${id}" or "${head} FAILED ${id}", and by then ${verb === 'job' ? 'the video is already on the screen' : 'the thumbnail is already in its frame'}. studio_run {"verb":"status","job":"${id}"} says how far it is. Now: ${line}.`,
        data: { job: id, state: 'running', line },
      }
    }
  }
}

/** studio_run status <job>: how far its run is. */
export async function studioRunStatus(studioRoot: string, job: unknown): Promise<StudioRunResult & { data?: Record<string, unknown> }> {
  const { RUN_FILE, readRun, settled, statusLine, studioRunsDir } = await import('./studio-job')
  if (typeof job !== 'string' || !STUDIO_JOB_ID.test(job)) return { ok: false, message: 'job: the job id (studio-<digits and dashes>)' }
  const dir = studioRunsDir(studioRoot)
  const runs = (['thumbs', 'job'] as const).map((v) => readRun(RUN_FILE(dir, v, job))).filter((r): r is NonNullable<typeof r> => Boolean(r))
  if (!runs.length) return { ok: false, message: `no run of ${job} in the background (an older Oasis ran it inside the call)` }
  const r = settled(runs.sort((a, b) => b.startedAt - a.startedAt)[0])
  const data = { job, verb: r.verb, state: r.state, stage: r.stage ?? null, line: statusLine(r), elapsed_s: Math.round(((r.endedAt || Date.now()) - r.startedAt) / 1000), left_s: r.leftS ?? null, ...(r.error ? { error: r.error } : {}) }
  return { ok: true, message: JSON.stringify(data), data }
}
