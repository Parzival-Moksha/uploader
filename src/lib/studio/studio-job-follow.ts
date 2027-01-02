// ░▒▓ THE MAKE VIDEO BUTTON FOLLOWS ITS JOB — Anorak, 2 Dec 03:40, from Hustler's stranger gate: for 62 s between the
// second press and 'Summoned Tyler' the button still said 'No Tyler here: press Make Video again', so a newcomer
// pressed again. Now: the moment a press starts it is busy and further presses do nothing until it resolves; a summon
// reads 'Summoning Tyler…'; once the job is sent, 'Tyler is editing…' until his result is placed in the world (Done)
// or his turn ends without it (his own last line, the reason). Pure parts here; the store drives them. ▓▒░

export type StudioJobPhase = 'idle' | 'sending' | 'editing'

let phase: StudioJobPhase = 'idle'
export function studioJobPhase(): StudioJobPhase { return phase }
export function setStudioJobPhase(next: StudioJobPhase): void { phase = next }
/** A press while a summon or a job is going does nothing (the store asks this first). */
export function studioJobBusy(): boolean { return phase !== 'idle' }

export const SUMMONING_LINE = 'Summoning Tyler…'
export const EDITING_LINE = 'Tyler is editing…'
export const FOLLOW_EVERY_MS = 2000
export const FOLLOW_GIVE_UP_MS = 45 * 60_000
/** The Make Video station's run line, written by the page whenever the background run moves (api/studio/land). */
export const RUN_STATUS_ID = 'studio-run-status'

/** This job's part of the run line ('job 10:54: hearing 40% · 3 min left' -> 'hearing 40% · 3 min left'), or null. */
export function runLineFor(job: string, value: unknown): string | null {
  if (typeof value !== 'string') return null
  const head = `${job.replace(/^studio-\d{8}-(\d{2})(\d{2})\d{2}$/, 'job $1:$2')}: `
  return value.startsWith(head) ? value.slice(head.length).trim() || null : null
}

interface PlacementLike { videoUrl?: string; name?: string }
interface AgentLike {
  status?: string
  log?: Array<{ type: string; text?: string; ts?: number }>
}

export type JobOutcome = { state: 'done'; line: string } | { state: 'failed'; line: string } | { state: 'editing'; line: string } | { state: 'asking'; line: string }

/**
 * Where the job stands: its result in the world (done), Tyler asking something (a card), his turn over without it
 * (failed: his last words since the job was sent, first line), or still editing. `worked`: he has been working since
 * the job was sent (a turn that never started is not a failure yet).
 */
export function jobOutcome(input: { job: string; placements: PlacementLike[]; agent: AgentLike | null | undefined; sentAt: number; worked: boolean; now: number; run?: unknown }): JobOutcome {
  const result = input.placements.find(p => p.videoUrl === `/api/studio/file/results/${input.job}.mp4`)
  if (result) return { state: 'done', line: `Done · ${(result.name || 'your video').slice(0, 60)} is on the screen` }
  // The job runs in the background (studio-job-run.mjs) and outlives the agent's turn: while its run line is there, the
  // run decides, not the agent going idle (0.7.8 gate, 6 Dec: the turn ended with 'I'll tell you when it's ready', the
  // button took those words for a failure and stopped following; 30 min later it still said so).
  const run = runLineFor(input.job, input.run)
  if (run && /^(video|thumbnails) failed/.test(run)) return { state: 'failed', line: run.slice(0, 160) }
  if (run && /^done, but /.test(run)) return { state: 'failed', line: run.slice(0, 200) }
  // One clip in every style has no <job>.mp4: its films are <job>-<style>.mp4, and the run line says when they all stand.
  if (run && /^done: /.test(run)) {
    const films = input.placements.filter(p => p.videoUrl?.startsWith(`/api/studio/file/results/${input.job}-`) && !/-short(-\d+)?\.mp4$/.test(p.videoUrl)).length
    if (films) return { state: 'done', line: `Done · ${films} style${films === 1 ? ' is' : 's are'} on the screen` }
  }
  if (run && !/^done/.test(run)) return { state: 'editing', line: run.slice(0, 160) }
  // Gone after he worked (his agent closed or vanished; Merge Goat on ee8b35d4): a failure now, not 45 minutes of 'editing'.
  if (input.worked && !input.agent) return { state: 'failed', line: 'Tyler left before the video was ready: press Make Video again.' }
  const status = input.agent?.status
  if (status === 'needs-decision') return { state: 'asking', line: 'Tyler is asking you something: open his panel (E next to him).' }
  if (input.worked && (status === 'idle' || status === 'waiting' || status === 'error')) {
    const said = [...(input.agent?.log || [])].reverse().find(e => e.type === 'text' && typeof e.text === 'string' && e.text.trim() && (e.ts ?? input.now) >= input.sentAt)
    const first = said?.text?.trim().split(/\n+/)[0].replace(/[*_`#>]/g, '').trim() || ''
    return { state: 'failed', line: first ? first.slice(0, 160) : 'Tyler stopped without a video: see his panel.' }
  }
  if (input.now - input.sentAt > FOLLOW_GIVE_UP_MS) return { state: 'failed', line: 'Tyler has not finished after 45 minutes: see his panel.' }
  return { state: 'editing', line: EDITING_LINE }
}

/** The follow of the last press: a new press stops the one before it, so an old job's late end never writes over a new one. */
let currentFollow: (() => void) | null = null

/**
 * Follow one sent job: every 2 s, read the world, the agent and the run line (`read`), say the line when it changes (`onLine`),
 * and end (`onEnd`) once it is done or failed. Returns a stop function.
 * THE RUN IS THE TRUTH (Anorak, 6 Dec, the 0.7.8 gate's 5th try): a 'failed' is never final while the job can still end well.
 * There the agent's first studio_run was refused in a second (its inbox file did not start with STUDIO JOB), the line said
 * 'video failed', the agent ran it again under the same job and it placed everything; the button had stopped at 'failed'.
 * So on 'failed' the button is freed (onEnd) but the follow goes on watching, to the 45-minute limit: a later run line or the
 * video in the world turns the line back (and 'done' ends it). Nothing an agent says or refuses turns a done job into failed.
 */
export function followStudioJob(args: {
  job: string
  sentAt: number
  read: () => { placements: PlacementLike[]; agent: AgentLike | null | undefined; run?: unknown }
  onLine: (line: string) => void
  onEnd: (outcome: JobOutcome) => void
  now?: () => number
  every?: number
}): () => void {
  currentFollow?.()
  const now = args.now || (() => Date.now())
  let worked = false
  let last = ''
  let stopped = false
  let failedShown = false
  const stop = () => { stopped = true; clearInterval(timer); if (currentFollow === stop) currentFollow = null }
  const tick = () => {
    if (stopped) return
    const { placements, agent, run } = args.read()
    if (agent?.status === 'working') worked = true
    const outcome = jobOutcome({ job: args.job, placements, agent, sentAt: args.sentAt, worked, now: now(), run })
    if (outcome.line !== last) { last = outcome.line; args.onLine(outcome.line) }
    if (outcome.state === 'done') { stop(); args.onEnd(outcome); return }
    if (outcome.state === 'failed') {
      if (!failedShown) { failedShown = true; args.onEnd(outcome) }       // free the button; keep watching
      if (now() - args.sentAt > FOLLOW_GIVE_UP_MS) stop()
      return
    }
    failedShown = false                                                   // a new run or the agent working again: not failed
  }
  const timer = setInterval(tick, args.every ?? FOLLOW_EVERY_MS)
  currentFollow = stop
  tick()
  return stop
}
