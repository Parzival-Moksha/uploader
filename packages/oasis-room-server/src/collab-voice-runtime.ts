import { setTimeout as delay } from 'node:timers/promises'
import { CollabVoiceMinuteMeter, VOICE_MINUTE_MS, type VoiceLease } from './collab-voice-meter.js'
import { CollabVoiceRoomApi, type CollabVoiceConfig } from './collab-voice.js'

interface VoiceSeats {
  current(room: string): boolean
  holdingSid(room: string, identity: string): string | undefined
  usedUp(): void
  unavailable(room?: string): void
}

const RECOVERY_BATCH = 32
const BILLING_BATCH = 256
const SHUTDOWN_GRACE_MS = 2000

/** Durable ownership and participant-minute accounting for a single collab server. */
export class CollabVoiceRuntime {
  private readonly meter: CollabVoiceMinuteMeter
  private readonly api: CollabVoiceRoomApi
  private readonly now: () => number
  private readonly startedAt: number
  private readonly shutdown = new AbortController()
  private readonly issuedRooms = new Set<string>()
  /** A failed ledger write must not make a departing connection disappear from the meter. */
  private readonly unwrittenRemovals = new Map<string, Set<string | undefined>>()
  private readonly retirements = new Map<string, Promise<boolean>>()
  private reconciliation: Promise<void> | null = null
  private stopped = false
  private startupMarked = false
  private recovered = false
  private toldUnreached = false
  /** The first thing that went wrong in this round of cleanup, for the one log line about voice staying off. */
  private failure: unknown = null
  private accountingBlocked = false

  constructor(config: CollabVoiceConfig, options: { dir: string; now?: () => number; limit?: number; request?: typeof fetch }) {
    this.now = options.now ?? Date.now
    this.startedAt = this.now()
    this.meter = new CollabVoiceMinuteMeter(options)
    try { this.api = new CollabVoiceRoomApi(config, room => this.meter.ownsRoom(room), this.now, options.request, this.shutdown.signal) }
    catch (error) { this.meter.close(); throw error }
  }

  get ready(): boolean { return this.recovered && !this.stopped && !this.accountingBlocked && !this.unwrittenRemovals.size }

  /** Called synchronously after revalidating the seat, immediately before sending its freshly minted token. */
  admit(room: string, sid: string, identity: string): boolean {
    if (!this.ready) throw new Error('collab voice: cleanup or ledger recovery pending')
    if (!this.issuedRooms.has(room) && this.meter.ownsRoom(room)) throw new Error('collab voice: room already retired')
    const paidUntil = this.meter.reserveSeatMinute(sid, this.now())
    if (paidUntil === null) return false
    this.meter.rememberRoom(room)
    this.meter.rememberLease(room, identity, paidUntil)
    this.issuedRooms.add(room)
    return true
  }

  wake(world: string, visitor: { key: string; ip: string } | null, start: number, end: number): 'used-up' | 'day-used' | null {
    if (!this.ready) throw new Error('collab voice: cleanup or ledger recovery pending')
    if (!this.meter.hasMinute()) return 'used-up'
    return this.meter.reserveWake(world, visitor, start, end) ? null : 'day-used'
  }

  chargeDue(seats: VoiceSeats): void {
    if (!this.startupMarked) return
    this.accountingBlocked = true
    try {
      const now = this.now()
      const due = this.meter.dueLeases(now)
      if (due.length || this.unwrittenRemovals.size) {
        const outcome = this.meter.billingTransaction(() => this.billBatch(seats, now, due))
        if (outcome === 'pending') return
        this.finishBilling()
        if (outcome === 'capped') seats.usedUp()
      } else {
        this.finishBilling()
      }
    } catch { seats.unavailable() }
  }

  private billBatch(seats: VoiceSeats, now: number, due: VoiceLease[]): 'settled' | 'pending' | 'capped' {
    for (const [room, identities] of this.unwrittenRemovals) {
      for (const identity of identities) this.meter.markRemovalPending(room, identity)
    }
    // A recovered pending write can make an otherwise unlisted lease billable.
    if (this.unwrittenRemovals.size) due = this.meter.dueLeases(now)
    let remaining = BILLING_BATCH
    for (const lease of due) {
      const sid = seats.holdingSid(lease.room, lease.identity)
      if (!sid && !lease.listed) continue
      // Zero means the provider just discovered this identity, with no known prior billing.
      let at = lease.paidUntil || now
      while (at <= now) {
        if (remaining-- === 0) return 'pending'
        const until = this.meter.settleLeaseMinute(lease, at, sid)
        if (until !== null) {
          at = until
          continue
        }
        const month = new Date(at)
        const nextMonth = Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)
        if (nextMonth > now) return 'capped'
        // The past month's cap is already enforced. Keep minute boundaries when moving to the next month.
        at += Math.ceil((nextMonth - at) / VOICE_MINUTE_MS) * VOICE_MINUTE_MS
        this.meter.rememberLease(lease.room, lease.identity, at)
      }
    }
    return 'settled'
  }

  private finishBilling(): void {
    this.unwrittenRemovals.clear()
    this.accountingBlocked = false
  }

  async revoke(room: string, identity: string): Promise<boolean> {
    this.markRemovalPending(room, identity)
    return await this.remove(room, identity) === 'revoked'
  }

  private markRemovalPending(room: string, identity?: string): void {
    try { this.meter.markRemovalPending(room, identity) }
    catch {
      const identities = this.unwrittenRemovals.get(room) ?? new Set<string | undefined>()
      if (identity === undefined) identities.clear()
      if (!identities.has(undefined)) identities.add(identity)
      this.unwrittenRemovals.set(room, identities)
      console.warn('[collab] voice: could not record pending removal in the ledger')
    }
  }

  private async remove(room: string, identity: string): Promise<'revoked' | 'removed' | 'not-found' | 'failed'> {
    try {
      const result = await this.api.removeParticipant(room, identity)
      if (result === 'not-found') return result
      if (result) {
        this.meter.forgetLease(room, identity)
        const pending = this.unwrittenRemovals.get(room)
        if (pending?.delete(identity) && !pending.size) this.unwrittenRemovals.delete(room)
      }
      return result ? 'revoked' : 'removed'
    } catch (error) { this.failure ??= error; return 'failed' }
  }

  async retire(room: string, seats: VoiceSeats, found?: boolean): Promise<boolean> {
    const existing = this.retirements.get(room)
    if (existing) return existing
    if (!this.meter.ownsRoom(room)) return true
    this.issuedRooms.delete(room)
    if (found === undefined) this.markRemovalPending(room)
    const cleanup = this.closeRoom(room, seats, found).finally(() => this.retirements.delete(room))
    this.retirements.set(room, cleanup)
    return cleanup
  }

  private async closeRoom(room: string, seats: VoiceSeats, found?: boolean): Promise<boolean> {
    let complete = false
    try {
      const exists = found ?? (await this.api.listRooms([room])).includes(room)
      const observed = exists ? await this.api.listParticipants(room) : []
      this.meter.replaceListed(room, observed)
      this.unwrittenRemovals.delete(room)
      this.chargeDue(seats)
      complete = true
    } catch (error) { this.failure ??= error } // Still revoke all known tokens, including seats that never connected.
    for (const { identity } of this.meter.leases(room)) {
      if (this.shutdown.signal.aborted) return false
      const result = await this.remove(room, identity)
      // A real error still blocks cleanup. A missing participant is handled by deleting the
      // room below. Its lease stays in the ledger because absence does not revoke a token.
      if (result === 'failed') complete = false
    }
    try {
      await this.api.deleteRoom(room)
      if (complete) this.meter.forgetEmptyRoom(room)
    } catch (error) { this.failure ??= error; return false } // Keep ownership and retry in the next reconciliation.
    return complete
  }

  reconcile(seats: VoiceSeats): Promise<void> {
    if (this.reconciliation) return this.reconciliation
    this.failure = null
    this.reconciliation = this.inspectRooms(seats).then(async complete => {
      if (this.recovered) return
      if (!complete) throw this.failure
      // An empty ledger asks LiveKit nothing, so voice looked fine while no removal could ever get out (24 Dec 2026).
      await this.api.reach()
      this.recovered = true
      if (this.toldUnreached) console.log('[collab] voice: LiveKit reached, startup cleanup done')
    }).catch(error => {
      // Retry the startup gate if needed. The world server already listens.
      if (this.recovered || this.toldUnreached || this.stopped) return
      this.toldUnreached = true
      console.warn(`[collab] voice stays off until LiveKit answers: ${error instanceof Error ? error.message : 'startup cleanup failed'}`)
    }).finally(() => { this.reconciliation = null })
    return this.reconciliation
  }

  private async inspectRooms(seats: VoiceSeats): Promise<boolean> {
    if (!this.startupMarked) {
      this.meter.markStartupRemovals(this.startedAt)
      this.startupMarked = true
    }
    let complete = true
    let after = ''
    while (!this.stopped) {
      const owned = this.meter.rooms(after, RECOVERY_BATCH)
      if (!owned.length) return complete
      const currentAtRequest = new Set(owned.filter(room => seats.current(room)))
      const active = new Set(await this.api.listRooms(owned))
      for (const room of owned) {
        if (this.stopped) return false
        const found = active.has(room)
        if (!seats.current(room)) {
          // An observation from before departure cannot settle a pending removal.
          const observedAfterDeparture = currentAtRequest.has(room) ? undefined : found
          if (!await this.retire(room, seats, observedAfterDeparture)) complete = false
          continue
        }
        const listed = found ? await this.api.listParticipants(room).catch(() => null) : []
        if (!listed || !this.meter.ownsRoom(room) || !seats.current(room)) continue
        this.meter.replaceListed(room, listed)
        this.chargeDue(seats)
        for (const identity of listed) {
          if (this.stopped || !seats.current(room)) break
          if (!seats.holdingSid(room, identity) && !await this.revoke(room, identity) && seats.current(room)) {
            seats.unavailable(room)
          }
        }
      }
      after = owned[owned.length - 1]
    }
    return false
  }

  async stop(): Promise<void> {
    this.stopped = true
    const grace = new AbortController()
    const abort = delay(SHUTDOWN_GRACE_MS, undefined, { signal: grace.signal, ref: false })
      .then(() => this.shutdown.abort(), () => {})
    try {
      await this.reconciliation
      await Promise.allSettled([...this.retirements.values()])
    } finally {
      grace.abort()
      this.shutdown.abort()
      await abort
      this.meter.close()
    }
  }
}
