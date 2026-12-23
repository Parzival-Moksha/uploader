'use client'

/** Runs a WorldGlbJob in one worker, one after the other. The file's bytes move there and back; they are never copied. */
import { runWorldGlbJob, type WorldGlbAnswer, type WorldGlbJob } from './world-glb-job'

const JOB_MS = 30_000
const IDLE_MS = 20_000

let worker: Worker | null = null
let idle: ReturnType<typeof setTimeout> | null = null
let last: Promise<unknown> = Promise.resolve()
let nextId = 0

function drop(): void {
  worker?.terminate()
  worker = null
}

function inWorker(job: WorldGlbJob): Promise<WorldGlbAnswer> {
  return new Promise(resolve => {
    if (idle) { clearTimeout(idle); idle = null }
    const id = ++nextId
    let settled = false
    const finish = (answer: WorldGlbAnswer, broken = false) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (broken) drop()
      else idle = setTimeout(drop, IDLE_MS)
      resolve(answer)
    }
    const timer = setTimeout(() => finish({ ok: false, why: 'took too long' }, true), JOB_MS)
    try {
      worker ??= new Worker(new URL('../../workers/world-glb.worker.ts', import.meta.url), { type: 'module' })
      worker.onerror = () => finish({ ok: false, why: 'the checker stopped' }, true)
      worker.onmessage = ({ data }: MessageEvent<{ id: number; answer: WorldGlbAnswer }>) => { if (data.id === id) finish(data.answer) }
      // The whole buffer moves, so a view into a larger one is copied out first.
      const bytes = job.bytes.byteLength === job.bytes.buffer.byteLength ? job.bytes : job.bytes.slice()
      worker.postMessage({ id, job: { ...job, bytes } }, [bytes.buffer as ArrayBuffer])
    } catch { finish({ ok: false, why: 'the checker did not start' }, true) }
  })
}

/** Never rejects. Without workers (tests) the job runs here. */
export function workWorldGlb(job: WorldGlbJob): Promise<WorldGlbAnswer> {
  if (typeof Worker === 'undefined') return runWorldGlbJob(job)
  const run = last.then(() => inWorker(job))
  last = run
  return run
}
