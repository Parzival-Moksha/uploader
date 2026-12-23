/**
 * Slice 3A bounded validation worker pool + explicit external memory reservation ledger
 * (Hacker Step 0 sign-off Binding 3 & rd-e290 #3/#4):
 * - Node worker resourceLimits exclude ArrayBuffers, so external memory for inbound bodies,
 *   upload stream buffers, JSON scratch, worker inputs, and rebuilt outputs is explicitly reserved before allocating.
 * - Finite queue (max 2 active workers, max 8 queued); queue holds file paths/metadata only.
 * - Service traffic strictly requires a compiled bounded worker thread (missing dist worker refuses 503;
 *   never falls back to the service thread).
 * - Async stop() aborts and awaits all active workers before returning.
 */
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { WorkerJobInput, WorkerJobResult } from './collab-world-glb-worker.js'

export interface WorkerPoolOptions {
  maxConcurrent?: number
  maxQueue?: number
  maxExternalBytes?: number
  jobTimeoutMs?: number
  /** Test seam: explicit worker script URL (null simulates missing dist worker -> 503 refusal). */
  workerUrl?: URL | null
  /** Test seam: custom job executor (defaults to real bounded worker_threads.Worker). */
  runWorker?: (job: WorkerJobInput, signal: AbortSignal) => Promise<WorkerJobResult>
}

interface MemoryWait { bytes: number; take: () => void }

interface QueuedJob {
  input: WorkerJobInput
  signal: AbortSignal
  resolve: (res: WorkerJobResult) => void
  onAbort: () => void
}

function resolveCompiledWorkerUrl(): URL | null {
  const candidates = [
    new URL('./collab-world-glb-worker.js', import.meta.url),
    new URL('../dist/collab-world-glb-worker.js', import.meta.url),
  ]
  for (const url of candidates) {
    try {
      if (fs.existsSync(fileURLToPath(url))) return url
    } catch { /* ignore */ }
  }
  return null
}

function runInBoundedWorkerThread(
  job: WorkerJobInput,
  signal: AbortSignal,
  timeoutMs: number,
  overrideUrl?: URL | null,
): Promise<WorkerJobResult> {
  const workerUrl = overrideUrl !== undefined ? overrideUrl : resolveCompiledWorkerUrl()
  if (!workerUrl) {
    return Promise.resolve({ ok: false, status: 503, why: 'validation worker unavailable' })
  }
  return new Promise(resolve => {
    if (signal.aborted) { resolve({ ok: false, status: 400, why: 'aborted' }); return }
    let settled = false
    let received: WorkerJobResult | null = null
    const worker = new Worker(workerUrl, {
      workerData: job,
      resourceLimits: {
        maxOldGenerationSizeMb: 64,
        maxYoungGenerationSizeMb: 16,
        stackSizeMb: 4,
      },
    })
    const finish = (res: WorkerJobResult, shouldTerminate: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      if (shouldTerminate) {
        void worker.terminate().catch(() => {}).finally(() => resolve(res))
      } else {
        resolve(res)
      }
    }
    const onAbort = () => finish({ ok: false, status: 400, why: 'aborted' }, true)
    signal.addEventListener('abort', onAbort, { once: true })
    const timer = setTimeout(() => finish({ ok: false, status: 422, why: 'validation timed out' }, true), timeoutMs)
    worker.once('message', (msg: WorkerJobResult) => {
      received = msg
      void worker.terminate().catch(() => {}).finally(() => finish(msg, false))
    })
    worker.once('error', () => {
      if (!received) finish({ ok: false, status: 422, why: 'worker failed' }, true)
    })
    worker.once('exit', code => {
      if (!settled) {
        if (received) finish(received, false)
        else finish({ ok: false, status: 422, why: code === 0 ? 'worker exited without result' : 'worker crashed' }, false)
      }
    })
  })
}

export class WorldGlbWorkerPool {
  readonly maxConcurrent: number
  readonly maxQueue: number
  readonly maxExternalBytes: number
  readonly jobTimeoutMs: number
  private readonly executor: (job: WorkerJobInput, signal: AbortSignal) => Promise<WorkerJobResult>
  private active = 0
  private externalReserved = 0
  private readonly memoryWaits: MemoryWait[] = []
  private readonly queue: QueuedJob[] = []
  private readonly activeAborts = new Set<AbortController>()
  private readonly activePromises = new Set<Promise<void>>()
  private stopped = false

  constructor(options: WorkerPoolOptions = {}) {
    this.maxConcurrent = options.maxConcurrent ?? 2
    this.maxQueue = options.maxQueue ?? 8
    this.maxExternalBytes = options.maxExternalBytes ?? 96 * 1024 * 1024
    this.jobTimeoutMs = options.jobTimeoutMs ?? 15_000
    this.executor = options.runWorker
      ?? ((job, signal) => runInBoundedWorkerThread(job, signal, this.jobTimeoutMs, options.workerUrl))
  }

  get activeWorkers(): number { return this.active }
  get queuedJobs(): number { return this.queue.length }
  get reservedExternalBytes(): number { return this.externalReserved }

  reserveExternal(bytes: number): boolean {
    if (this.stopped || !Number.isFinite(bytes) || bytes < 0) return false
    if (this.externalReserved + bytes > this.maxExternalBytes) return false
    this.externalReserved += bytes
    return true
  }

  releaseExternal(bytes: number): void {
    this.externalReserved = Math.max(0, this.externalReserved - Math.max(0, bytes))
    while (this.memoryWaits.length && this.reserveExternal(this.memoryWaits[0].bytes)) this.memoryWaits.shift()!.take()
  }

  /** The same for a file that has fully arrived: first come, first served, `ms` at most. False: no room in that time, aborted or stopped. */
  reserveExternalWithin(bytes: number, ms: number, signal: AbortSignal): Promise<boolean> {
    if (this.stopped || signal.aborted || !(bytes <= this.maxExternalBytes)) return Promise.resolve(false)
    if (!this.memoryWaits.length && this.reserveExternal(bytes)) return Promise.resolve(true)
    return new Promise(resolve => {
      const finish = (got: boolean) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', giveUp)
        resolve(got)
      }
      const entry: MemoryWait = { bytes, take: () => finish(true) }
      const giveUp = () => {
        const at = this.memoryWaits.indexOf(entry)
        if (at < 0) return
        this.memoryWaits.splice(at, 1)
        finish(false)
        this.releaseExternal(0) // the one behind it may fit
      }
      const timer = setTimeout(giveUp, ms)
      signal.addEventListener('abort', giveUp, { once: true })
      this.memoryWaits.push(entry)
    })
  }

  hasQueueCapacity(): boolean {
    return !this.stopped && (this.active < this.maxConcurrent || this.queue.length < this.maxQueue)
  }

  /** Enqueue a file-backed validation/rebuild job. Returns 'busy' when the finite queue is full. */
  submit(input: WorkerJobInput, signal: AbortSignal): Promise<WorkerJobResult> | 'busy' {
    if (this.stopped) return 'busy'
    if (signal.aborted) return Promise.resolve({ ok: false, status: 400, why: 'aborted' })
    if (this.active >= this.maxConcurrent && this.queue.length >= this.maxQueue) return 'busy'
    return new Promise(resolve => {
      const entry: QueuedJob = {
        input,
        signal,
        resolve,
        onAbort: () => {
          const idx = this.queue.indexOf(entry)
          if (idx >= 0) {
            this.queue.splice(idx, 1)
            resolve({ ok: false, status: 400, why: 'aborted' })
          }
        },
      }
      signal.addEventListener('abort', entry.onAbort, { once: true })
      this.queue.push(entry)
      this.pump()
    })
  }

  private pump(): void {
    while (!this.stopped && this.active < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift()!
      next.signal.removeEventListener('abort', next.onAbort)
      if (next.signal.aborted) {
        next.resolve({ ok: false, status: 400, why: 'aborted' })
        continue
      }
      this.active += 1
      const ctl = new AbortController()
      const forwardAbort = () => ctl.abort()
      next.signal.addEventListener('abort', forwardAbort, { once: true })
      this.activeAborts.add(ctl)
      const done = this.executor(next.input, ctl.signal)
        .then(res => next.resolve(res), () => next.resolve({ ok: false, status: 422, why: 'worker error' }))
        .finally(() => {
          next.signal.removeEventListener('abort', forwardAbort)
          this.activeAborts.delete(ctl)
          this.activePromises.delete(done)
          this.active = Math.max(0, this.active - 1)
          this.pump()
        })
      this.activePromises.add(done)
    }
  }

  async stop(): Promise<void> {
    this.stopped = true
    while (this.queue.length) {
      const q = this.queue.shift()!
      q.signal.removeEventListener('abort', q.onAbort)
      q.resolve({ ok: false, status: 400, why: 'stopped' })
    }
    for (const ctl of this.activeAborts) ctl.abort()
    if (this.activePromises.size > 0) {
      await Promise.allSettled([...this.activePromises])
    }
  }
}
