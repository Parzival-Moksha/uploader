// The mana dance's recharge tick, as one testable piece (PlayerVitalsHud wires it to the bar). Every 120 ms while the dance is
// on it asks the server for the points the time earned. It rides the one mana queue (lib/mana-view.ts), so: at most ONE recharge
// is queued or in flight (a spell ahead of it in the queue does not pile up five more), the dance and the time are looked at
// again when the request actually STARTS (the dance may have stopped, a reply may have filled the bar), and a reply that comes
// back after the request was given up is dropped (it is from before what came after).
import { queueManaRequest } from './mana-view'

export interface RechargeReply { recharged?: unknown; progression?: unknown }

export interface RechargeTickDeps {
  active: () => boolean
  vitals: () => { mana: number; maxMana: number; manaRegenMultiplier: number }
  now: () => number
  lastAt: () => number
  setLastAt: (t: number) => void
  /** The server's base tick (computeManaRechargeTicks): 50 ms = 20 mana a second at multiplier 1; Focus scales it. */
  baseIntervalMs: number
  onFull: () => void
  post: (elapsedMs: number, signal: AbortSignal) => Promise<{ ok: boolean; json: () => Promise<unknown> }>
  /** The reply, handled inside the queue (the next request is not sent before it is done). */
  onReply: (data: RechargeReply, gained: number) => void
}

export function createRechargeTick(d: RechargeTickDeps): () => Promise<void> {
  let busy = false
  const due = (): number | null => {
    const v = d.vitals()
    if (v.mana >= v.maxMana) return null
    const elapsed = d.now() - d.lastAt()
    return elapsed < d.baseIntervalMs / Math.max(0.1, v.manaRegenMultiplier) ? null : elapsed
  }
  return async () => {
    if (!d.active() || busy) return
    const v = d.vitals()
    if (v.mana >= v.maxMana) { d.onFull(); return }
    if (due() === null) return
    busy = true
    try {
      await queueManaRequest(async signal => {
        // The request starts now, behind whatever was ahead of it: the dance, the bar and the time are looked at again.
        if (!d.active()) return
        const elapsedMs = due()
        if (elapsedMs === null) return
        const startedAt = d.now()
        const response = await d.post(elapsedMs, signal)
        if (!response.ok) return
        const data = await response.json() as RechargeReply
        if (signal.aborted) return // given up while it was out: a late reply is not taken
        const gained = typeof data?.recharged === 'number' && data.recharged > 0 ? data.recharged : 0
        if (gained > 0) d.setLastAt(startedAt)
        if (data?.progression) d.onReply(data, gained)
      })
    } catch {
      // Recharge is best-effort; a direct profile refresh will recover.
    } finally {
      busy = false
    }
  }
}
