// ─═̷─═̷─💧 MANA, as the client knows it ─═̷─═̷─💧
// The server owns the mana; the HUD and every cast tell the client (the 'oasis:player-vitals' event) and the client
// spends locally at once, the server recording it behind. The bolts (CombatBoltLayer) and the Sky Leap (useSkyLeap)
// both read it this way, so they agree on what is left.
import { BASE_PASSIVE_MANA_PER_SECOND, PLAYER_BASE_STATS, passiveManaIntervalMs } from './player-progression'

/** `at`: when the last point came back (so the next one is due one interval later). */
export interface ManaView { mana: number; maxMana: number; perSecond: number; at: number }

export function manaNow(view: ManaView | null, now = Date.now()): number | null {
  if (!view) return null
  const gained = Math.floor((now - view.at) / passiveManaIntervalMs(view.perSecond))
  return Math.min(view.maxMana, view.mana + Math.max(0, gained))
}

interface VitalsStats { passiveManaPerSecond?: unknown }
export interface VitalsDetail { manaGained?: unknown; mana?: unknown; maxMana?: unknown; manaPerSecond?: unknown; manaNextInMs?: unknown; stats?: VitalsStats; playerStats?: VitalsStats }

/** The view after a vitals event (null when the event carries no mana: the old view stands). */
export function manaViewFromVitals(detail: VitalsDetail | null | undefined, prev: ManaView | null, now = Date.now()): ManaView | null {
  if (!detail || typeof detail.mana !== 'number') return prev
  const perSecond = typeof detail.manaPerSecond === 'number' ? detail.manaPerSecond
    : typeof detail.stats?.passiveManaPerSecond === 'number' ? detail.stats.passiveManaPerSecond
    : typeof detail.playerStats?.passiveManaPerSecond === 'number' ? detail.playerStats.passiveManaPerSecond
    : prev?.perSecond ?? BASE_PASSIVE_MANA_PER_SECOND
  // The server says when the next point is due; otherwise count from now (never ahead of the server).
  const interval = passiveManaIntervalMs(perSecond)
  const nextIn = typeof detail.manaNextInMs === 'number' ? Math.max(0, Math.min(interval, detail.manaNextInMs)) : interval
  // Uncertain (a spend of ours is out): a count above what our own clock says is not taken, only a lower one. A recharge
  // reply says what it earned (manaGained): that is added to what we hold, never its absolute count.
  let mana = detail.mana
  if (prev && manaUncertain(now)) {
    const have = manaNow(prev, now) ?? 0
    if (typeof detail.manaGained === 'number' && detail.manaGained > 0) {
      const max = typeof detail.maxMana === 'number' ? detail.maxMana : prev.maxMana
      mana = Math.min(max, have + detail.manaGained)
    } else if (mana > have) return prev
  }
  return {
    mana,
    maxMana: typeof detail.maxMana === 'number' ? detail.maxMana : prev?.maxMana ?? PLAYER_BASE_STATS.mana,
    perSecond,
    at: now - (interval - nextIn),
  }
}

// ─═̷─ While a spend is uncertain, the server can only LOWER our count ─═̷─
// Every spend (a bolt, a Sky Leap) is told to the server without waiting, and every number that comes back (a spend's
// answer, a profile read, a recharge reply) is the server's count at some moment that may be before a spend of ours
// committed. Each ordering we patched (answers out of order, a stalled spend, a read begun before a cast) was a server
// number RAISING our count at the wrong moment. So: from a spend leaving until QUIET_MS after the last one was
// answered or given up, a server count may lower what we hold but never raise it; only our own regen clock raises it.
// The worst case is a bar a point low for a few seconds. Outside that window the server's count is taken as it stands.
interface Entry { held: boolean; timer?: ReturnType<typeof setTimeout> }
const QUIET_MS = 10_000
const HELD_MS = 30_000
const entries = new Map<number, Entry>()
let issued = 0
let taken = 0
let lastActivityAt = Number.NEGATIVE_INFINITY

const drop = (seq: number) => {
  const entry = entries.get(seq)
  if (entry?.timer !== undefined) clearTimeout(entry.timer)
  entries.delete(seq)
}

/** True while a spend is out (or was given up on, or was answered less than QUIET_MS ago): server counts may only lower. */
export function manaUncertain(now = Date.now()): boolean {
  return entries.size > 0 || now - lastActivityAt < QUIET_MS
}

/**
 * The bar after a mana-recharge reply (the mana dance): the reply's count (`server`) and what it says it earned (`gained`).
 * While a spend is uncertain the gain is added to what we hold (it cannot bring back a spent point); the absolute count is
 * not taken. Otherwise the server's count stands.
 */
export function manaAfterRecharge(server: number, gained: number, held: number, maxMana: number, now = Date.now()): number {
  if (!manaUncertain(now)) return server
  return gained > 0 ? Math.min(maxMana, held + gained) : Math.min(server, held)
}

/** What a server count says we have, given what we hold: while uncertain it never raises. */
export function guardedMana(server: number, held: number, now = Date.now()): number {
  return manaUncertain(now) ? Math.min(server, held) : server
}

/** A spend leaves for the server; the returned number goes back to `settleManaSpend` (or `holdManaSpend`) with its fate. */
export function beginManaSpend(): number {
  issued += 1
  lastActivityAt = Date.now()
  entries.set(issued, { held: false })
  return issued
}

/** The answer to spend `seq`: the progression to show (null when there is none, or a newer answer was already taken). */
export function settleManaSpend(seq: number, progression: unknown): ({ mana: number } & Record<string, unknown>) | null {
  drop(seq)
  lastActivityAt = Date.now()
  const p = progression as ({ mana?: unknown } & Record<string, unknown>) | undefined
  if (!p || typeof p.mana !== 'number') return null
  if (seq < taken) return null
  taken = seq
  return p as { mana: number } & Record<string, unknown>
}

/** Spend `seq` got no answer (given up, or the connection broke): it may still commit, so it counts as out for HELD_MS. */
export function holdManaSpend(seq: number): void {
  const entry = entries.get(seq)
  if (!entry || entry.held) return
  entry.held = true
  lastActivityAt = Date.now()
  entry.timer = setTimeout(() => { drop(seq); lastActivityAt = Date.now() }, HELD_MS)
}

// ─═̷─ One spend at the server at a time ─═̷─
// Two spends in flight can be committed by the server in either order, and each answer is the count after ITS commit:
// the order we sent them in says nothing about which answer is the newer one. So they go one after the other: the
// next leaves when the last has been answered (or has given up), the server commits in the order we sent, and the
// answers come back in that order.
const SPEND_GIVE_UP_MS = 8000
let spendQueue: Promise<void> = Promise.resolve()

/**
 * Runs `send` (the spend's POST and the handling of its answer) after every spend queued before it has finished.
 * After 8 s without an answer the request is aborted, `onGiveUp` is told and the next goes out.
 */
export function queueManaSpend(send: (signal: AbortSignal) => Promise<unknown>, onGiveUp?: () => void): void {
  spendQueue = spendQueue.then(async () => {
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const gaveUp = new Promise<'gave-up'>(resolve => { timer = setTimeout(() => { abort.abort(); resolve('gave-up') }, SPEND_GIVE_UP_MS) })
    try { if (await Promise.race([send(abort.signal).then(() => 'done' as const), gaveUp]) === 'gave-up') onGiveUp?.() } catch { /* the sender holds or settles its own entry */ } finally { clearTimeout(timer) }
  })
}

/**
 * The same queue for any other request that writes this player's mana (the mana dance's recharge POST): every writer from
 * this client has one request in flight, so the replies come back in the order the server committed them. `run` does
 * the request AND handles its reply (the next one is not sent before that is done). Resolves when it is done or given up.
 */
export function queueManaRequest(run: (signal: AbortSignal) => Promise<unknown>): Promise<void> {
  return new Promise<void>(resolve => {
    queueManaSpend(async signal => { try { await run(signal) } finally { resolve() } }, resolve)
  })
}

/** Test handle. */
export function resetManaLedger(): void {
  for (const seq of [...entries.keys()]) drop(seq)
  issued = 0; taken = 0; lastActivityAt = Number.NEGATIVE_INFINITY; spendQueue = Promise.resolve()
}
