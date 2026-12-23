/** One job on a world's model file: check it as it came (a visitor), or rebuild it for sending (its owner). Pure. */
import { rebuildWorldGlb, validateWorldGlb, type WorldGlbStats } from '../../../packages/oasis-room-server/src/collab-world-glb'

export type { WorldGlbStats }
export interface WorldGlbJob { kind: 'check' | 'rebuild'; bytes: Uint8Array }
export type WorldGlbAnswer =
  | { ok: true; bytes: Uint8Array; stats: WorldGlbStats; sha256: string }
  | { ok: false; why: string }

export async function runWorldGlbJob(job: WorldGlbJob): Promise<WorldGlbAnswer> {
  if (job.kind === 'check') {
    const found = validateWorldGlb(job.bytes)
    return found.ok ? { ok: true, bytes: job.bytes, stats: found.stats, sha256: '' } : { ok: false, why: found.why }
  }
  const made = rebuildWorldGlb(job.bytes)
  if (!made.ok) return { ok: false, why: made.why }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', made.bytes as unknown as BufferSource))
  return { ok: true, bytes: made.bytes, stats: made.stats, sha256: [...digest].map(b => b.toString(16).padStart(2, '0')).join('') }
}
