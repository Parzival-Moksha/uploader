// A Studio run in the background (Anorak, 4 Dec 14:37, from Hustler's 0.7.7 gate: on a 9-minute take studio_run's call
// gave up after 60 s, Tyler's turn ended with 'nothing is on the screen yet' and the video sat unplaced). Now:
//   studio_run job|thumbs starts a detached runner (scripts/studio-job-run.mjs) and answers within about 40 s: the result
//     itself when the run ended by then, else STUDIO JOB STARTED (Tyler stays talkable);
//   the runner keeps <studio>/runs/<job>.<verb>.json (stage, done, left_s from the job's '@@studio {...}' lines on stderr);
//   the page shows the status line on a panel at the Make Video station (studio-run-status), updated by the runner;
//   when the run ends the Oasis itself places the results (the video and shorts; the thumbnail after thumbs) at the places
//     the world gives (result-places.ts), whatever Tyler's turn did in between, then the runner sends Tyler
//     'STUDIO JOB DONE <job>' or 'STUDIO JOB FAILED <job>' as the named sender Studio (unless the tool already answered).
// Shape agreed with Tyler (4 Dec, b35607e2). Server only.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export type RunVerb = 'job' | 'thumbs'
export type RunPhase = 'running' | 'landing' | 'done' | 'failed'

export interface StudioRunState {
  job: string
  verb: RunVerb
  state: RunPhase
  /** A random token the runner sends back to the land route (only the runner that started it may land it). */
  token: string
  startedAt: number
  endedAt?: number | null
  runnerPid?: number | null
  pid?: number | null
  /** From the job's '@@studio {"stage","done","left_s"}' lines. */
  stage?: string | null
  done?: number | null
  leftS?: number | null
  /** The job's one JSON line (stdout), when it gave one. */
  result?: Record<string, unknown> | null
  error?: string | null
  lastLines?: string[]
  /** Ids the Oasis placed for it. */
  placed?: string[]
  /** Why nothing was placed when the page would not take the land (the runner's last answer from it). */
  landError?: string
  /** A job's own thumbs run, started by the runner when Thumbnail is on: its end state, or why it could not start. */
  thumbs?: string
  /** studio_run already gave the agent the end (the run ended inside the call): no message then. */
  answered?: boolean
  told?: boolean
  /** The first line of what the agent was told (scripts/studio-run-check.mjs holds it against the results). */
  toldHead?: string
  worldId?: string | null
}

export const RUN_ANSWER_WAIT_MS = 40_000
export const RUN_FILE = (runsDir: string, verb: RunVerb, job: string) => path.join(runsDir, `${job}.${verb}.json`)

export function studioRunsDir(studioRoot: string): string {
  return path.join(studioRoot, 'runs')
}

export function alive(pid: number | null | undefined): boolean {
  if (!pid) return false
  try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' }
}

export function readRun(file: string): StudioRunState | null {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as StudioRunState } catch { return null }
}

export function writeRun(file: string, run: StudioRunState): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(run, null, 1))
  fs.renameSync(tmp, file)
}

/** A run that says running but whose runner is gone ended without an answer (a reboot, a kill). */
export function settled(run: StudioRunState, isAlive: (pid: number | null | undefined) => boolean = alive, now = Date.now()): StudioRunState {
  if ((run.state === 'running' || run.state === 'landing') && !isGoing(run, isAlive, now)) {
    return { ...run, state: 'failed', error: run.error || 'its process ended without an answer', endedAt: run.endedAt ?? null }
  }
  return run
}

/**
 * A run file written but whose runner has not said its pid yet counts as going for this long (0.7.8 release test, 7 Dec,
 * job studio-20261207-020803: the job's runner wrote the thumbs run file and started its thumbs runner; the agent's own
 * studio_run thumbs came before that runner had written its pid, saw nothing going, overwrote the file and started a
 * second runner. One placed the thumbnail, the other told the agent 'STUDIO THUMBS FAILED ... error: no answer').
 */
export const RUN_START_GRACE_MS = 30_000

/** Is this run going: running or landing, and its runner alive, or still starting (no pid yet, under the grace)? */
export function isGoing(r: StudioRunState, isAlive: (pid: number | null | undefined) => boolean = alive, now = Date.now()): boolean {
  if (r.state !== 'running' && r.state !== 'landing') return false
  if (r.runnerPid) return isAlive(r.runnerPid)
  return typeof r.startedAt === 'number' && now - r.startedAt >= 0 && now - r.startedAt < RUN_START_GRACE_MS
}

/** The run going now (see isGoing), or null. */
export function activeRun(runsDir: string, isAlive: (pid: number | null | undefined) => boolean = alive, now = Date.now()): StudioRunState | null {
  let names: string[] = []
  try { names = fs.readdirSync(runsDir).filter((n) => /^studio-[0-9-]{6,40}\.(job|thumbs)\.json$/.test(n)) } catch { return null }
  for (const n of names) {
    const r = readRun(path.join(runsDir, n))
    if (r && isGoing(r, isAlive, now)) return r
  }
  return null
}

/** The films of a job that made one clip in several styles (style on:all), in the job's order; [] for every other job. */
export function styleFilms(run: Pick<StudioRunState, 'verb' | 'job' | 'result'>): Array<{ style: string; file: string }> {
  const list = run.verb === 'job' ? run.result?.styles : null
  if (!Array.isArray(list)) return []
  return list.map((s) => (s as { style?: unknown } | null)?.style)
    .filter((s): s is string => typeof s === 'string' && /^[a-z]+(-[a-z]+)*$/.test(s)).map((style) => ({ style, file: `${run.job}-${style}.mp4` }))
}

/** One line for the station and for Tyler: 'cutting · 4 min left', 'working · 3 min so far', 'done', 'failed: …'. */
export function statusLine(run: StudioRunState, now = Date.now()): string {
  const what = run.verb === 'thumbs' ? 'thumbnails' : 'video'
  if (run.state === 'failed') return `${what} failed: ${run.error || 'no answer'}`
  const films = styleFilms(run)
  if (run.state === 'done' && films.length) {
    const up = run.placed?.length ?? films.length
    const all = up === films.length ? `${up} styles` : `${up} of ${films.length} styles`
    return up ? `done: ${all} on the screen, paused (F plays the one you look at)` : 'done, but not on the screen: the files are in the Studio folder, results/'
  }
  if (run.state === 'done') return run.verb === 'thumbs' ? 'thumbnails done' : 'done: on the screen, paused (F plays it)'
  if (run.state === 'landing') return 'placing it on the screen'
  const stage = run.stage || 'working'
  const pct = typeof run.done === 'number' && run.done > 0 && run.done < 1 ? ` ${Math.round(run.done * 100)}%` : ''
  if (typeof run.leftS === 'number' && run.leftS >= 0) {
    const m = Math.round(run.leftS / 60)
    return `${stage}${pct} · ${m < 1 ? 'under a minute' : `${m} min`} left`
  }
  const so = Math.max(0, Math.round((now - run.startedAt) / 60_000))
  return `${stage}${pct} · ${so < 1 ? 'just started' : `${so} min so far`}`
}

/** A '@@studio {"stage","done","left_s"}' line, or null. */
export function parseProgress(line: string): { stage: string | null; done: number | null; leftS: number | null } | null {
  const m = /^@@studio\s+(\{.*\})\s*$/.exec(line.trim())
  if (!m) return null
  try {
    const o = JSON.parse(m[1]) as Record<string, unknown>
    const stage = typeof o.stage === 'string' && /^[a-z][a-z -]{0,30}$/.test(o.stage) ? o.stage : null
    const done = typeof o.done === 'number' && Number.isFinite(o.done) ? Math.max(0, Math.min(1, o.done)) : null
    const leftS = typeof o.left_s === 'number' && Number.isFinite(o.left_s) && o.left_s >= 0 ? Math.round(o.left_s) : null
    return { stage, done, leftS }
  } catch { return null }
}

/** The job's answer: the last stdout line that is a JSON object. */
export function lastJson(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].startsWith('{')) continue
    try { const o = JSON.parse(lines[i]); if (o && typeof o === 'object' && !Array.isArray(o)) return o as Record<string, unknown> } catch { /* not it */ }
  }
  return null
}

/** The message Tyler gets when a run ends (the shape agreed with Tyler, 4 Dec). */
export function endMessage(run: StudioRunState): string {
  const head = run.verb === 'thumbs' ? 'STUDIO THUMBS' : 'STUDIO JOB'
  if (run.state === 'done') {
    const placed = run.placed && run.placed.length ? run.placed.join(', ') : 'nothing by the Oasis (no world known for this run, or no place for it there): place them yourself as your step 3 says'
    const films = styleFilms(run)
    const short = films.length - (run.placed?.length ?? 0)
    const then = films.length && !run.placed?.length
      ? `then: place the ${films.length} styles by hand (step 3, four styles of one clip), then say which is which and where the files are; if this world has no Studio screen, name the files and say they are not shown. No upload text and no thumbnail for this job.`
      : films.length
      ? `then: say one line that the ${films.length - short} styles stand on the screen, which is which, and where the files are.${short ? ` ${short} could not be placed: name its file too.` : ''} No upload text and no thumbnail for this job.`
      : run.verb === 'thumbs'
      ? 'then: say one line that the thumbnail is up.'
      : 'then: the upload text (4b) and studio_run thumbs (4c); say one line that it is playing.'
    return [`${head} DONE ${run.job}`, `placed: ${placed}${run.verb === 'job' && run.placed?.length ? ' (paused; already placed: do not place them again)' : ''}`, `result: ${JSON.stringify(run.result ?? {})}`, then].join('\n')
  }
  const lines = (run.lastLines || []).slice(-10)
  return [`${head} FAILED ${run.job}`, `error: ${run.error || 'no answer'}`, ...(lines.length ? ['last lines:', ...lines] : []), 'The station shows it failed; say it in one line.'].join('\n')
}
