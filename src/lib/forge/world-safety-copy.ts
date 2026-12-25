// ═══════════════════════════════════════════════════════════════════════════
// SAFETY COPIES — the stored world is copied before a save writes over it
// ═══════════════════════════════════════════════════════════════════════════
// Routine copies come at most once in five minutes. A save that empties a world gets its copy at once: a wipe
// inside those five minutes, or of a world holding only portals, drawings, texts, lights or windows, left no way back.
//
// SERVER-ONLY — never import from client code.

import { prisma } from '../db'
import { countWorldContent, saveEmptiesWorld } from './world-content'
import type { WorldState } from './world-persistence'

export const MAX_SNAPSHOTS_PER_WORLD = 20
const SNAPSHOT_THROTTLE_MS = 5 * 60 * 1000

/**
 * Call before `next` is written over the stored world `currentData`. A save that empties the world is copied at
 * once; any other gets the routine copy (not with `routine: false`). Never refuses a save: a failed copy is logged.
 */
export async function keepSafetyCopy(
  worldId: string,
  currentData: string | null | undefined,
  next: Partial<WorldState>,
  { routine = true }: { routine?: boolean } = {},
): Promise<void> {
  if (!currentData) return
  try {
    const current = JSON.parse(currentData) as WorldState
    const emptying = saveEmptiesWorld(current, next)
    if (!emptying && !routine) return

    const last = await prisma.worldSnapshot.findFirst({
      where: { worldId },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, data: emptying },
    })

    if (emptying) {
      // A retried save finds its copy already there.
      if (last?.data === currentData) return
    } else {
      if (last?.createdAt && Date.now() - last.createdAt.getTime() < SNAPSHOT_THROTTLE_MS) return
      if (countWorldContent(current) === 0 && (current.groundPresetId || 'none') === 'none') return
    }

    await prisma.worldSnapshot.create({
      data: { worldId, data: currentData, objectCount: countWorldContent(current), source: 'auto' },
    })
    await pruneSnapshots(worldId)
  } catch (err) {
    console.error(`[WorldServer] Snapshot failed for ${worldId}:`, err)
  }
}

/** Keeps the newest copies, and the fullest one however old: copies made in quick succession must not push it out. */
async function pruneSnapshots(worldId: string): Promise<void> {
  const snapshots = await prisma.worldSnapshot.findMany({
    where: { worldId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, objectCount: true },
  })
  if (snapshots.length <= MAX_SNAPSHOTS_PER_WORLD) return

  const fullest = snapshots.reduce((best, snapshot) => (snapshot.objectCount > best.objectCount ? snapshot : best))
  const keep = snapshots.slice(0, MAX_SNAPSHOTS_PER_WORLD)
  if (!keep.includes(fullest)) keep[keep.length - 1] = fullest
  const toDelete = snapshots.filter(snapshot => !keep.includes(snapshot)).map(snapshot => snapshot.id)
  await prisma.worldSnapshot.deleteMany({ where: { id: { in: toDelete } } })
}
