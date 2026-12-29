// Worlds deleted while this room server runs. A pass into a room lives five minutes (src/lib/room-join-claim.ts), so an
// old one could still open an empty room under a deleted world's id; every join asks here first. World ids are never
// used twice, so an entry can only refuse the world it names.
import { timingSafeEqual } from 'node:crypto'

export const WORLD_DELETED = 'worldDeleted'
export const WORLD_DELETED_CODE = 4410
/** Twice a pass's life. */
export const DELETED_KEEP_MS = 10 * 60_000
const MOST = 5000

const gone = new Map<string, number>()

export function markWorldDeleted(worldId: string, now = Date.now()): void {
  if (!worldId) return
  for (const [id, at] of gone) {
    if (now - at < DELETED_KEEP_MS && gone.size < MOST) break
    gone.delete(id)
  }
  gone.delete(worldId)
  gone.set(worldId, now)
}

export function worldWasDeleted(worldId: string, now = Date.now()): boolean {
  const at = gone.get(worldId)
  return at !== undefined && now - at < DELETED_KEEP_MS
}

/** The page server's word carries the secret both servers share; a visitor never has it. */
export function sameSecret(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || !expected) return false
  const a = Buffer.from(given), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
