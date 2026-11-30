// ░▒▓ MANA CLOCK — when each player's stored mana was last brought up to date (server side) ▓▒░
// Passive mana is 0.5 a second (player-progression.ts): one point every 2 s. Counting it from the profile row's
// updatedAt lost it at every unrelated save (an XP award on each hit, a new body): the count restarted and the
// earned part of a point, or every point earned since the last save, was gone. So the routes that write mana keep
// the clock here, per user, and the others leave it alone. One page server process holds it (globalThis, so
// every route bundle shares it); after a restart the first read falls back to updatedAt.

type Clocks = Map<string, number>
const holder = globalThis as typeof globalThis & { __oasisManaClocks?: Clocks }
const clocks: Clocks = holder.__oasisManaClocks ??= new Map()

/** The clock for this player: the one kept here, or the row's last save. */
export function manaClockFor(userId: string, updatedAt: Date | string | null | undefined): number | null {
  const kept = clocks.get(userId)
  if (typeof kept === 'number') return kept
  const stamp = updatedAt ? new Date(updatedAt).getTime() : NaN
  return Number.isFinite(stamp) ? stamp : null
}

/** Call after a write that saved mana counted up to `clockMs` (withPassiveMana's manaClockMs). */
export function setManaClock(userId: string, clockMs: number | null | undefined): void {
  if (typeof clockMs === 'number' && Number.isFinite(clockMs)) {
    clocks.set(userId, clockMs)
    if (clocks.size > 5000) { const oldest = clocks.keys().next().value; if (oldest !== undefined) clocks.delete(oldest) }
  }
}
