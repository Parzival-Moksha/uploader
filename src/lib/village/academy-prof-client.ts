export interface ProfJobView {
  checker?: string | null
  state: 'checking' | 'passed' | 'not-yet' | 'error'
  steps: string[]
  verdict: { pass: boolean; line: string; missing: string } | null
  error: string | null
}

/** Starting a check never marks a skill. A refused or unanswered request remains an error to show and retry. */
export async function requestProfCheck(input: { trainee: string; skill: string; name: string }): Promise<{ ok: true; job: ProfJobView } | { ok: false; error: string }> {
  try {
    const response = await fetch('/api/academy/prof', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })
    const data = await response.json().catch(() => null) as { job?: ProfJobView; error?: unknown } | null
    if (response.ok && data?.job && ['checking', 'passed', 'not-yet', 'error'].includes(String(data?.job?.state))) return { ok: true, job: data.job }
    return { ok: false, error: typeof data?.error === 'string' ? data.error : 'Academy could not start a check. Try again.' }
  } catch {
    return { ok: false, error: 'The Oasis is not answering. Nothing was marked: try again.' }
  }
}

/** One watcher per selection. Keep the POST response visible through transient
 * poll failures. Never replay a POST or accept a stale GET after a new press. */
export function watchProfCheck(trainee: string, skill: string, show: (job: ProfJobView | null) => void, refresh: (passed: boolean) => void) {
  const url = '/api/academy/prof?trainee=' + encodeURIComponent(trainee) + '&skill=' + encodeURIComponent(skill)
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  let active: ProfJobView | null = null
  let failures = 0
  function pause() {
    generation++
    clearTimeout(timer)
    failures = 0
    active = null
  }
  function display(job: ProfJobView, justStarted = false) {
    show(job)
    if (job.state === 'checking') {
      active = job
      timer = setTimeout(poll, 1200)
    } else {
      if (active || justStarted || job.state === 'passed') refresh(job.state === 'passed')
      active = null
    }
  }
  async function poll() {
    const before = generation
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) }).catch(() => null)
    const data = response?.ok ? await response.json().catch(() => null) as { job?: ProfJobView } | null : null
    if (before !== generation) return
    if (data?.job) {
      failures = 0
      display(data.job)
    } else if (data?.job === null) {
      // Only a successful, explicit null means idle. A failed initial GET
      // on reopen says nothing about whether a check is running.
      if (active) show(null)
      active = null
      failures = 0
    } else {
      const temporary = !response || response.ok || response.status >= 500 || response.status === 408 || response.status === 429
      if (temporary && ++failures <= 5) timer = setTimeout(poll, 2000)
      else show({
        ...active, state: 'error', steps: [], verdict: null,
        error: 'Academy could not get the check status. Reopen this skill to see the result.',
      })
    }
  }
  void poll()
  return { pause, dispose: pause, started(job: ProfJobView) { pause(); display(job, true) } }
}
