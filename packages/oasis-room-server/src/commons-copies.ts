// The commons copies (the owner, 28 Nov, for a hall of people: "objects belong to rooms, so maybe literal new rooms
// should be created"; Anorak 16:50/16:52). The deployed Oasis's commons is N worlds, not one world of many rooms:
// each copy has its own objects and build budget, and holds exactly one room. A join that would open a second room of
// a copy is refused ('copyFull'): a second room would share the copy's objects again, and every room checkpoints into
// its world. The doorman sends a newcomer to a copy with a seat (it reads /world-counts); the page hops on copyFull.
//
// Settings (unset: no copies, local and party unchanged):
//   OASIS_COMMONS_BASE=world-demo-commons   copy 1 is the base id, copy n is <base>-n
//   OASIS_COMMONS_COPIES=16                 how many copies (1..64)
//   OASIS_COMMONS_MAX_CLIENTS=8             seat cap for welcome copies only (1..256; other worlds keep OASIS_ROOM_MAX_CLIENTS)

export const COPY_FULL = 'copyFull'
export const COPY_FULL_CODE = 4409

export interface CommonsCopies {
  base: string
  count: number
}

export function readCommonsCopies(env: Record<string, string | undefined> = process.env): CommonsCopies | null {
  const base = (env.OASIS_COMMONS_BASE || '').trim()
  const count = Math.floor(Number(env.OASIS_COMMONS_COPIES))
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(base) || !Number.isFinite(count) || count < 1) return null
  return { base, count: Math.min(count, 64) }
}

export function readCommonsMaxClients(env: Record<string, string | undefined> = process.env): number | null {
  const raw = (env.OASIS_COMMONS_MAX_CLIENTS || '').trim()
  if (!raw) return null
  const n = Math.floor(Number(raw))
  if (!Number.isFinite(n) || n < 1) return null
  return Math.min(n, 256)
}

/** Welcome copies can carry a tighter seat cap than every other world (so friends behind a gate stay at 16). */
export function maxClientsForWorld(
  worldId: string,
  defaultMax: number,
  copies: CommonsCopies | null,
  commonsMax: number | null,
): number {
  if (commonsMax !== null && copyNumberOf(worldId, copies) > 0) return commonsMax
  return defaultMax
}

/** Which copy this world is (1..count), or 0 when it is not a copy. */
export function copyNumberOf(worldId: string, copies: CommonsCopies | null): number {
  if (!copies || !worldId) return 0
  if (worldId === copies.base) return 1
  if (!worldId.startsWith(`${copies.base}-`)) return 0
  const tail = worldId.slice(copies.base.length + 1)
  if (!/^[1-9][0-9]?$/.test(tail)) return 0
  const n = Number(tail)
  return n >= 2 && n <= copies.count ? n : 0
}

/** The worlds that hold a live room of a copy (one process, so this set is the whole truth). */
const liveCopies = new Set<string>()

/** Claim a copy's one room; false when the copy already has a room (the join must be refused). Not a copy: true. */
export function claimCopyRoom(worldId: string, copies: CommonsCopies | null): boolean {
  if (!copyNumberOf(worldId, copies)) return true
  if (liveCopies.has(worldId)) return false
  liveCopies.add(worldId)
  return true
}

export function releaseCopyRoom(worldId: string): void {
  liveCopies.delete(worldId)
}

/** People per asked world, summed over all of its rooms. */
export function worldCounts(
  listings: Array<{ clients: number; metadata?: unknown }>,
  worldIds: string[],
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const worldId of worldIds) counts[worldId] = 0
  for (const listing of listings) {
    const worldId = (listing.metadata as { worldId?: string } | undefined)?.worldId
    if (worldId && worldId in counts) counts[worldId] += Math.max(0, Number(listing.clients) || 0)
  }
  return counts
}

/** /world-counts is for the doorman on this machine only: a loopback socket and no proxy header. */
export function isLocalAsk(remoteAddress: string | undefined, headers: Record<string, string | string[] | undefined>): boolean {
  if (headers['x-forwarded-for'] || headers['x-real-ip'] || headers.forwarded) return false
  return remoteAddress === '127.0.0.1' || remoteAddress === '::1' || remoteAddress === '::ffff:127.0.0.1'
}
