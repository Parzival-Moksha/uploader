// A verdict can record progress and XP. It never grants a tool or permission.
import fs from 'node:fs'
import path from 'node:path'

import { updateAcademy, academySnapshot } from './academy-server'
import { findProfAgent, prepareProfEvidence, type ProfAgent } from './academy-prof-evidence-server'
import { accountName, checkerAccounts, checkerEnv, checkerRosterPath } from './academy-checker-accounts'
import { claudeCheckArgs, codexCheckArgs, codexCheckPrompt, startCheckCli, type CheckResult } from './academy-checker-cli'
import { resolveClaudeCli, resolveNpmCli } from './claude-bin'
import { isProfTraineeKey, profProgressUpdate, profPrompt, type ProfVerdict } from './village/academy-prof'

export interface ProfJob {
  trainee: string
  skill: string
  state: 'checking' | 'passed' | 'not-yet' | 'error'
  /** What Academy is doing, newest last ("reading the conversation"). */
  steps: string[]
  checker: string | null
  verdict: ProfVerdict | null
  error: string | null
  startedAt: number
  endedAt: number | null
}

/** A check that runs this long is stuck: stop it. */
const PROF_TIMEOUT_MS = 4 * 60_000
const KEEP_MS = 30 * 60_000

// One job object, indexed under the roster aliases it started with. A status
// poll can still find it while the roster is being saved or a session changes.
const jobs = new Map<string, ProfJob>()
const keyOf = (trainee: string, skill: string) => `${trainee}\n${skill}`

export function profJob(trainee: string, skill: string): ProfJob | null {
  const known = jobs.get(keyOf(trainee, skill))
  if (known || !jobs.size || !isProfTraineeKey(trainee)) return known || null
  // An agent first enrolled by ID may have acquired a session since the POST.
  const agent = rosterAgent(trainee)
  return agent ? jobs.get(keyOf(agent.id, skill)) || null : null
}

function forgetOld(now: number, replaced?: ProfJob) {
  for (const [key, job] of jobs) {
    if (job === replaced || (job.endedAt && now - job.endedAt > KEEP_MS)) jobs.delete(key)
  }
}

function learnerKeys(agent: ProfAgent): string[] {
  // Same preference as villageAgentKey, but keep the earlier enrollment
  // until Academy has actually moved that record to the new key.
  return [agent.identity, agent.sessionId, agent.id].filter((id): id is string =>
    typeof id === 'string' && isProfTraineeKey(id))
}

function enrollment(agent: ProfAgent, enrolled: readonly string[]) {
  return learnerKeys(agent).find(id => enrolled.includes(id))
}

/** The learner agent's folder, from the engine's own roster (never from the page): by session id, or agent id. */
function rosterAgent(trainee: string): ProfAgent | null {
  try {
    const raw = JSON.parse(fs.readFileSync(checkerRosterPath(), 'utf8')) as { agents?: ProfAgent[] }
    return findProfAgent(raw.agents || [], trainee)
  } catch {
    return null
  }
}

type Input = { trainee: string; skill: string; agentName: string }
type Started = { ok: true; job: ProfJob } | { ok: false; status: number; error: string }
const starting = new Map<ProfJob, Promise<Started>>()

// Resolve before the first await. All accepted names for a roster entry must
// join the same startup, including during health lookup and evidence export.
export async function startProfCheck(input: Input): Promise<Started> {
  if (!isProfTraineeKey(input.trainee)) return { ok: false, status: 400, error: 'not a trainee id' }
  const agent = rosterAgent(input.trainee)
  if (!agent || !agent.id || !isProfTraineeKey(agent.id)) {
    return { ok: false, status: 409, error: 'Academy cannot find this agent\'s conversation. Select an agent in the Oasis first.' }
  }
  const aliases = learnerKeys(agent)
  const running = jobs.get(keyOf(agent.id, input.skill))
  if (running?.state === 'checking') return starting.get(running) ?? { ok: true, job: running }
  const now = Date.now()
  forgetOld(now, running)
  const job: ProfJob = {
    trainee: aliases[0], skill: input.skill, state: 'checking', checker: null,
    steps: ['finding your agent'], verdict: null, error: null, startedAt: now, endedAt: null,
  }
  // Reopening during setup should show a pending check, not an idle page.
  for (const alias of aliases) jobs.set(keyOf(alias, input.skill), job)
  let launched = false
  const started = begin(input, agent, job).then(result => {
    launched = result.ok
    return result
  }).finally(() => {
    starting.delete(job)
    if (!launched) forgetOld(Date.now(), job)
  })
  starting.set(job, started)
  return started
}

async function begin(input: Input, agent: ProfAgent, job: ProfJob): Promise<Started> {
  const snapshot = await academySnapshot()
  const sets = [snapshot, ...await Promise.all(snapshot.sets.filter(set => set.id !== snapshot.set).map(set => academySnapshot(set.id)))]
  const skill = sets.flatMap(set => set.skills || []).find(item => item?.id === input.skill)
  if (!skill) return { ok: false, status: 404, error: `no skill ${input.skill}` }

  const trainee = enrollment(agent, snapshot.trainees.map(record => record.key))
  if (!trainee) return { ok: false, status: 409, error: 'Choose an agent enrolled in Academy first.' }
  job.trainee = trainee
  job.steps = ['looking at the proof']
  const known = typeof agent.cwd === 'string' && path.isAbsolute(agent.cwd) ? agent.cwd : null
  const folder = known && fs.existsSync(known) ? known : null
  const candidates = await checkerAccounts()
  let evidence: Awaited<ReturnType<typeof prepareProfEvidence>>
  try { evidence = await prepareProfEvidence(agent, folder) } catch (error) {
    return { ok: false, status: 409, error: error instanceof Error ? error.message : 'Academy could not read the conversation. Try again.' }
  }
  const transcript = evidence.transcript

  const step = (line: string) => {
    if (job.steps.at(-1) !== line) job.steps = [...job.steps, line].slice(-8)
  }
  const remaining = () => PROF_TIMEOUT_MS - (Date.now() - job.startedAt)
  const accounts = candidates.claude
  let triedCodex = false
  let exhausted = candidates.exhausted
  const unavailable = () => exhausted
    ? 'Academy reached a usage limit. No other Claude login or read-only Codex check is available right now. Nothing was marked.'
    : 'Academy could not use any Claude login or read-only Codex. Check sign-in and remaining usage. Nothing was marked.'

  // Keep the same evidence and deadline across attempts. No automatic retry of a real verdict.
  async function nextAttempt(): Promise<{ outcome: Promise<CheckResult> } | null> {
    while (accounts.length) {
      const account = accounts.shift()!
      if (remaining() <= 0) break
      let cli
      try { cli = resolveClaudeCli() } catch { break }
      if (cli.shell) break
      const label = 'Claude Code · ' + accountName(account) + ' · '
      job.checker = label + 'Sonnet'
      const outcome = startCheckCli({
        cli, args: claudeCheckArgs(transcript), env: checkerEnv(account), cwd: folder || path.dirname(transcript),
        prompt: profPrompt({ agentName: input.agentName, skill: skill!, transcript, folder }),
        timeoutMs: remaining(), onStep: step,
        onModel: model => { job.checker = label + model },
      })
      if (outcome) return { outcome }
      // A missing executable cannot work with a different login.
      break
    }
    if (triedCodex || remaining() <= 0) return null
    triedCodex = true
    const model = await candidates.codex()
    if (!model || remaining() <= 0) return null
    let cli
    try { cli = resolveNpmCli('codex') } catch { return null }
    if (cli.shell) return null
    const prompt = codexCheckPrompt(transcript, profPrompt({
      agentName: input.agentName, skill: skill!, transcript: 'included below', folder: null,
    }))
    if (!prompt) return null
    job.checker = 'Codex CLI · signed-in account · ' + model
    step('checking the conversation in read-only mode')
    const outcome = startCheckCli({
      cli, args: codexCheckArgs(model), env: checkerEnv(), cwd: null,
      prompt, timeoutMs: remaining(), onStep: step,
    })
    return outcome ? { outcome } : null
  }

  const fail = (message: string) => {
    job.state = 'error'
    job.error = message
  }
  const run = async (attempt: { outcome: Promise<CheckResult> }) => {
    try {
      for (;;) {
        const result = await attempt.outcome
        if ('error' in result) return fail(result.error)
        if ('retry' in result) {
          if (result.retry === 'unavailable') accounts.length = 0
          exhausted ||= result.retry === 'limit'
          const reason = result.retry === 'limit' ? 'usage limit reached' : result.retry === 'login' ? 'sign-in needed' : 'unavailable'
          step(job.checker + ' · ' + reason)
          const next = await nextAttempt()
          if (!next) return fail(unavailable())
          attempt = next
          continue
        }
        // A rekey can already be ahead of us in the writer queue. Read the
        // current roster only when applying this verdict to the latest file.
        const saved = await updateAcademy({
          ...profProgressUpdate(job.trainee, input.skill, result.verdict),
          checkEnrollment(keys) {
            const current = rosterAgent(agent.id)
            return current?.id === agent.id ? enrollment(current, keys) : undefined
          },
        }).catch(() => null)
        if (saved && !saved.ok && saved.status === 409) return fail(saved.error)
        if (!saved?.ok) return fail('Academy could not finish saving your progress. Try again.')
        job.trainee = saved.key
        jobs.set(keyOf(saved.key, input.skill), job)
        job.verdict = result.verdict
        job.state = result.verdict.pass ? 'passed' : 'not-yet'
        return
      }
    } catch {
      fail('Academy could not finish checking this conversation. Try again.')
    } finally {
      job.endedAt = Date.now()
      evidence.cleanup()
    }
  }

  let first
  try { first = await nextAttempt() } catch {
    evidence.cleanup()
    return { ok: false, status: 503, error: 'Academy could not prepare the conversation for a read-only check.' }
  }
  if (!first) {
    evidence.cleanup()
    return { ok: false, status: 503, error: unavailable() }
  }
  void run(first)
  return { ok: true, job }
}
