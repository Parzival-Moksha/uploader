import 'server-only'

import { getRoomSigningKey } from './room-join-claim'

/**
 * Tells the room server that a world was deleted, so its rooms end at once and save nothing (packages/oasis-room-server,
 * POST /world-deleted). Only where the page server knows the room server's inside address. A lost word is no harm: the
 * room's next save gets 'world_not_found' and ends it.
 */
export async function tellRoomWorldDeleted(worldId: string): Promise<void> {
  const base = process.env.OASIS_ROOM_INTERNAL_URL?.trim().replace(/^ws/, 'http').replace(/\/+$/, '')
  if (!base) return
  try {
    const res = await fetch(`${base}/world-deleted?worldId=${encodeURIComponent(worldId)}`, {
      method: 'POST',
      headers: { 'x-oasis-room-secret': process.env.OASIS_ROOM_INTERNAL_SECRET || getRoomSigningKey() },
      signal: AbortSignal.timeout(2000),
    })
    if (!res.ok) console.warn(`[Worlds] the room server did not take the end of ${worldId}: HTTP ${res.status}`)
  } catch (err) {
    console.warn(`[Worlds] the room server did not hear that ${worldId} was deleted:`, err instanceof Error ? err.message : err)
  }
}
