// THE RULE (see village/academy-prof.ts): a Prof pass only ever means XP, a lit skill and a solid station.
// Prof's runner: one read-only Claude Code check per learner and skill, its steps kept for the page to show, the
// verdict written to the Academy's progress (a pass: verified by Prof, its XP counts). See village/academy-prof.ts.
// Read-only by the CLI's own tool list (Read, Glob, Grep), no MCP, no settings, no session kept.

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { updateAcademy, academySnapshot } from './academy-server'
import { machineTools } from './academy-needs-server'
import { resolveClaudeCli } from './claude-bin'
import { buildClaudeCliEnv } from './claude-cli-env'
import { PROF_SYSTEM_PROMPT, claudeTranscriptPath, isProfTraineeKey, profProgressUpdate, profPrompt, profStepFromLine, profVerdict, type ProfVerdict } from './village/academy-prof'

export interface ProfJob {
  trainee: string
  skill: string
  state: 'checking' | 'passed' | 'not-yet' | 'error'
  /** What Prof is doing, newest last ("reading the conversation"). */
  steps: string[]
  verdict: ProfVerdict | null
  error: string | null
  startedAt: number
  endedAt: number | null
}

/** A check that runs this long is stuck: stop it. */
const PROF_TIMEOUT_MS = 4 * 60_000
const KEEP_MS = 30 * 60_000

const jobs = new Map<string, ProfJob>()
const keyOf = (trainee: string, skill: string) => `${trainee}\n${skill}`

export function profJob(trainee: string, skill: string): ProfJob | null {
  return jobs.get(keyOf(trainee, skill)) || null
}

function forgetOld(now: number) {
  for (const [key, job] of jobs) if (job.endedAt && now - job.endedAt > KEEP_MS) jobs.delete(key)
}

/** The learner agent's folder, from the engine's own roster (never from the page): by session id, or agent id. */
function rosterFolder(trainee: string): string | null {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data', 'agent-engine.local.json'), 'utf8')) as { agents?: Array<{ id?: unknown; sessionId?: unknown; cwd?: unknown }> }
    const agent = (raw.agents || []).find(item => item.sessionId === trainee || item.id === trainee)
    return agent && typeof agent.cwd === 'string' && path.isAbsolute(agent.cwd) ? agent.cwd : null
  } catch {
    return null
  }
}

export async function startProfCheck(input: { trainee: string; skill: string; agentName: string }): Promise<{ ok: true; job: ProfJob } | { ok: false; status: number; error: string }> {
  forgetOld(Date.now())
  if (!isProfTraineeKey(input.trainee)) return { ok: false, status: 400, error: 'not a trainee id' }
  const running = profJob(input.trainee, input.skill)
  if (running?.state === 'checking') return { ok: true, job: running }
  const snapshot = await academySnapshot()
  const sets = [snapshot, ...await Promise.all(snapshot.sets.filter(set => set.id !== snapshot.set).map(set => academySnapshot(set.id)))]
  const skill = sets.flatMap(set => set.skills || []).find(item => item?.id === input.skill)
  if (!skill) return { ok: false, status: 404, error: `no skill ${input.skill}` }

  // A machine check: a script, no conversation read (the owner, 1 Dec: "Prof checks that this computer can do it").
  if (skill.check === 'transcription') {
    const job: ProfJob = { trainee: input.trainee, skill: input.skill, state: 'checking', steps: ['looking for ffmpeg and a transcriber on this computer'], verdict: null, error: null, startedAt: Date.now(), endedAt: null }
    jobs.set(keyOf(input.trainee, input.skill), job)
    void (async () => {
      const verdict = await transcriptionCheck()
      job.steps = [...job.steps, verdict.pass ? 'found them' : 'something is missing']
      job.verdict = verdict
      job.state = verdict.pass ? 'passed' : 'not-yet'
      job.endedAt = Date.now()
      await updateAcademy(profProgressUpdate(input.trainee, input.skill, verdict)).catch(() => {})
    })()
    return { ok: true, job }
  }

  let cli: ReturnType<typeof resolveClaudeCli>
  try { cli = resolveClaudeCli() } catch { return { ok: false, status: 503, error: 'Prof needs Claude Code on this machine' } }

  const known = rosterFolder(input.trainee)
  const folder = known && fs.existsSync(known) ? known : null
  const transcriptFile = folder ? claudeTranscriptPath(os.homedir(), folder, input.trainee) : null
  const transcript = transcriptFile && fs.existsSync(transcriptFile) ? transcriptFile : null
  const cwd = folder || path.join(os.tmpdir(), 'oasis-prof')
  fs.mkdirSync(cwd, { recursive: true })

  const job: ProfJob = { trainee: input.trainee, skill: input.skill, state: 'checking', steps: ['looking at the proof'], verdict: null, error: null, startedAt: Date.now(), endedAt: null }
  jobs.set(keyOf(input.trainee, input.skill), job)

  const args = [
    '-p', '--output-format', 'stream-json', '--verbose',
    '--model', 'sonnet',
    '--system-prompt', PROF_SYSTEM_PROMPT,
    // Read-only tools, and no allow rule: Claude Code reads inside its working folders (the agent's and, with
    // --add-dir, the transcript's) and, in -p, any read outside them is denied (Merge Goat, 1 Dec).
    '--tools', 'Read,Glob,Grep',
    ...(transcript ? ['--add-dir', path.dirname(transcript)] : []),
    '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--disable-slash-commands',
    // Prof is told to answer after a few reads; this cap only stops a run that will not (4 Dec: 12 was hit on a
    // long conversation, eight searches and no answer).
    '--max-turns', '30',
  ]
  const child = spawn(cli.command, [...cli.prefixArgs, ...args], { cwd, shell: cli.shell, env: buildClaudeCliEnv(), windowsHide: true })
  child.stdin.end(profPrompt({ agentName: input.agentName, skill, transcript, folder }))

  let buffer = ''
  let finalText = ''
  let endedWhy = ''
  let stderr = ''
  const finish = async (fn: () => void) => {
    if (job.state !== 'checking') return
    fn()
    job.endedAt = Date.now()
    const ended = job.state as ProfJob['state']
    // The only write (THE RULE in village/academy-prof.ts): the skill's state and proof, nothing an agent can act with.
    if ((ended === 'passed' || ended === 'not-yet') && job.verdict) await updateAcademy(profProgressUpdate(input.trainee, input.skill, job.verdict)).catch(() => {})
  }
  const timer = setTimeout(() => {
    child.kill()
    void finish(() => { job.state = 'error'; job.error = 'Prof took too long: press I\'m ready again.' })
  }, PROF_TIMEOUT_MS)
  child.stdout.on('data', chunk => {
    buffer += String(chunk)
    let at: number
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at).trim()
      buffer = buffer.slice(at + 1)
      if (!line) continue
      const step = profStepFromLine(line)
      if (step && job.steps[job.steps.length - 1] !== step) job.steps = [...job.steps, step].slice(-8)
      try {
        const raw = JSON.parse(line) as { type?: string; result?: unknown; is_error?: boolean; subtype?: unknown }
        if (raw.type === 'result') {
          finalText = raw.is_error ? '' : String(raw.result || '')
          endedWhy = typeof raw.subtype === 'string' ? raw.subtype : ''
        }
      } catch { /* not JSON */ }
    }
  })
  child.stderr.on('data', chunk => { stderr = (stderr + String(chunk)).slice(-600) })
  child.on('error', error => {
    clearTimeout(timer)
    void finish(() => { job.state = 'error'; job.error = `Prof could not start: ${error.message}` })
  })
  child.on('close', code => {
    clearTimeout(timer)
    void finish(() => {
      // No answer is never a verdict: the page says so and offers to try again; nothing is written (4 Dec).
      if (!finalText) {
        job.state = 'error'
        job.error = endedWhy === 'error_max_turns'
          ? 'Prof kept looking and ran out of steps before answering.'
          : `Prof stopped before answering${stderr.trim() ? `: ${stderr.trim().split('\n').pop()}` : ` (code ${code})`}.`.slice(0, 300)
        return
      }
      job.verdict = profVerdict(finalText)
      job.state = job.verdict.pass ? 'passed' : 'not-yet'
    })
  })
  return { ok: true, job }
}

/** Can this computer transcribe? The same probe the Studio's stations read (academy-needs-server.ts), looked at afresh. */
async function transcriptionCheck(): Promise<ProfVerdict> {
  const { tools, transcriberBy } = await machineTools(true)
  if (tools.has('ffmpeg') && transcriberBy) return { pass: true, line: `This computer can transcribe: ffmpeg is here, and ${transcriberBy === 'a key' ? 'a transcription key is set' : 'faster-whisper runs locally'}.`, missing: '' }
  const missing = !tools.has('ffmpeg') ? 'Install ffmpeg (your agent can do it for you).' : 'Add an ElevenLabs or OpenAI key in Keys, or let your agent install faster-whisper.'
  return { pass: false, line: 'Not ready to transcribe yet.', missing }
}
