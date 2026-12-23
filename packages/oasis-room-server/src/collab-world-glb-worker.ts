/**
 * Slice 3A worker thread entry: validates inbound SHA-256, runs rebuildWorldGlb(), verifies output size
 * fits the reserved ceiling, writes rebuilt bytes to outPath (0600), and returns compact JSON stats only.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { parentPort, workerData } from 'node:worker_threads'
import { COLLAB_WORLD_GLB_LIMITS, rebuildWorldGlb, type WorldGlbLimits, type WorldGlbStats } from './collab-world-glb.js'

export interface WorkerJobInput {
  inPath: string
  outPath: string
  expectedSha256: string
  exactBytes: number
  maxOutBytes: number
  limits?: WorldGlbLimits
}

export type WorkerJobResult =
  | { ok: true; rebuiltSha256: string; bytes: number; stats: WorldGlbStats }
  | { ok: false; status: 400 | 413 | 422 | 503; step?: number; why: string }

export function executeWorldGlbJob(input: WorkerJobInput): WorkerJobResult {
  const limits = input.limits ?? COLLAB_WORLD_GLB_LIMITS
  const raw = fs.readFileSync(input.inPath)
  if (raw.length !== input.exactBytes) {
    return { ok: false, status: 400, why: 'upload size mismatch' }
  }
  if (raw.length > limits.maxFileBytes) {
    return { ok: false, status: 413, why: 'upload exceeds file limit' }
  }
  const actualSha = createHash('sha256').update(raw).digest('hex')
  if (actualSha !== input.expectedSha256) {
    return { ok: false, status: 400, why: 'upload digest mismatch' }
  }
  const rebuilt = rebuildWorldGlb(
    new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength),
    limits,
    { maxOutBytes: input.maxOutBytes },
  )
  if (!rebuilt.ok) {
    const isSize = rebuilt.step === 1 && (rebuilt.why.includes('MiB') || rebuilt.why.includes('output limit') || rebuilt.why.includes('file limit'))
    return { ok: false, status: isSize ? 413 : 422, step: rebuilt.step, why: rebuilt.why }
  }
  if (rebuilt.bytes.length > input.maxOutBytes || rebuilt.bytes.length > limits.maxFileBytes) {
    return { ok: false, status: 413, why: 'rebuilt output exceeds reservation' }
  }
  const rebuiltSha256 = createHash('sha256').update(rebuilt.bytes).digest('hex')
  fs.writeFileSync(input.outPath, rebuilt.bytes, { mode: 0o600 })
  try { fs.chmodSync(input.outPath, 0o600) } catch { /* Windows */ }
  return { ok: true, rebuiltSha256, bytes: rebuilt.bytes.length, stats: rebuilt.stats }
}

if (parentPort && workerData && typeof workerData === 'object' && 'inPath' in workerData) {
  try {
    const result = executeWorldGlbJob(workerData as WorkerJobInput)
    parentPort.postMessage(result)
  } catch {
    parentPort.postMessage({ ok: false, status: 422, why: 'worker validation failed' } satisfies WorkerJobResult)
  }
}
