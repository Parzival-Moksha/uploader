import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type { SqlDatabase, SqlStatement } from './collab-worlds-db.js'

export const DEFAULT_COLLAB_VOICE_MONTH_MINUTES = 4_000
export const VOICE_MINUTE_MS = 60_000
const UTC_DAY_MS = 24 * 60 * VOICE_MINUTE_MS

function voiceDayLimit(envName: string, fallback: number): number {
  const raw = process.env[envName]?.trim()
  if (!raw) return fallback
  const minutes = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(minutes) || minutes > UTC_DAY_MS / VOICE_MINUTE_MS) {
    throw new Error(envName + ' must be a whole number of minutes in a day')
  }
  return minutes
}

export interface VoiceLease {
  room: string
  identity: string
  paidUntil: number
  listed: number
}

export function collabVoiceMonthMinutesFromEnv(env: Record<string, string | undefined>): number {
  const raw = env.COLLAB_VOICE_MONTH_MINUTES?.trim()
  if (!raw) return DEFAULT_COLLAB_VOICE_MONTH_MINUTES
  const limit = Number(raw)
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(limit)) throw new Error('COLLAB_VOICE_MONTH_MINUTES must be a non-negative integer')
  return limit
}

/** One server-wide ledger. The caller schedules one reservation per seat-minute, including listeners. */
export class CollabVoiceMinuteMeter {
  private readonly db: SqlDatabase
  private readonly reserve: SqlStatement
  private readonly limit: number
  private readonly now: () => number
  private readonly visitorDayMinutes: number
  private readonly worldDayMinutes: number

  constructor(options: { dir: string; limit?: number; now?: () => number }) {
    this.limit = options.limit ?? collabVoiceMonthMinutesFromEnv(process.env)
    if (!Number.isSafeInteger(this.limit) || this.limit < 0) throw new Error('collab voice: invalid monthly minute limit')
    this.now = options.now ?? Date.now
    this.visitorDayMinutes = voiceDayLimit('COLLAB_VOICE_VISITOR_DAY_MINUTES', 60)
    this.worldDayMinutes = voiceDayLimit('COLLAB_VOICE_WORLD_DAY_MINUTES', 120)
    fs.mkdirSync(options.dir, { recursive: true, mode: 0o700 })
    const file = path.join(options.dir, 'collab-voice-minutes.db')
    fs.closeSync(fs.openSync(file, 'a', 0o600))

    const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: new (file: string) => SqlDatabase }
    this.db = new DatabaseSync(file)
    try {
      this.db.exec(`
        PRAGMA busy_timeout = 2000;
        PRAGMA synchronous = FULL;
        CREATE TABLE IF NOT EXISTS voice_months (month TEXT PRIMARY KEY, used INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS voice_days (
          day INTEGER NOT NULL, scope TEXT NOT NULL, key TEXT NOT NULL, used_ms INTEGER NOT NULL,
          PRIMARY KEY (day, scope, key)
        );
        CREATE TABLE IF NOT EXISTS voice_seat_minutes (sid TEXT PRIMARY KEY, paid_until INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS voice_seat_minutes_expiry ON voice_seat_minutes(paid_until);
        CREATE TABLE IF NOT EXISTS voice_rooms (room TEXT PRIMARY KEY);
        CREATE TABLE IF NOT EXISTS voice_leases (
          room TEXT NOT NULL, identity TEXT NOT NULL, paidUntil INTEGER NOT NULL, listed INTEGER NOT NULL,
          PRIMARY KEY (room, identity)
        );
      `)
      this.reserve = this.db.prepare(`
        INSERT INTO voice_months(month, used) VALUES (?, 1)
        ON CONFLICT(month) DO UPDATE SET used = used + 1 WHERE used < ?
      `)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  /** A true result has already committed the minute. A storage error throws so admission can fail closed. */
  reserveMinute(at = this.now()): boolean {
    if (this.limit === 0) return false
    const month = new Date(at).toISOString().slice(0, 7)
    // A single SQLite write decides the cap and spends the minute, including across connections.
    return Number(this.reserve.run(month, this.limit).changes) === 1
  }

  /** A rejoin or room move carries the seat's existing minute, never a departed connection's future minutes. */
  reserveSeatMinute(sid: string, now: number): number | null {
    return this.billingTransaction(() => this.reserveSeatMinuteInTransaction(sid, now))
  }

  /** Spend a due minute and advance its lease inside the caller's billing transaction. */
  settleLeaseMinute(lease: VoiceLease, at: number, sid?: string): number | null {
    const until = sid ? this.reserveSeatMinuteInTransaction(sid, at) : this.reserveMinute(at) ? at + VOICE_MINUTE_MS : null
    if (until !== null) this.rememberLease(lease.room, lease.identity, until)
    return until
  }

  private reserveSeatMinuteInTransaction(sid: string, at: number): number | null {
    const current = this.db.prepare('SELECT paid_until FROM voice_seat_minutes WHERE sid = ?').get(sid)
    if (current && Number(current.paid_until) > at) return Number(current.paid_until)
    if (!this.reserveMinute(at)) return null
    const until = at + VOICE_MINUTE_MS
    this.db.prepare('DELETE FROM voice_seat_minutes WHERE paid_until <= ?').run(at)
    this.db.prepare('INSERT INTO voice_seat_minutes(sid, paid_until) VALUES (?, ?)').run(sid, until)
    return until
  }

  billingTransaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  hasMinute(): boolean {
    const month = new Date(this.now()).toISOString().slice(0, 7)
    return Number(this.db.prepare('SELECT used FROM voice_months WHERE month = ?').get(month)?.used ?? 0) < this.limit
  }

  /** Reserve only the new awake interval, with all caps decided in a single transaction. */
  reserveWake(world: string, visitor: { key: string; ip: string } | null, start: number, end: number): boolean {
    const scopes = [{ scope: 'world', key: world, cap: this.worldDayMinutes * VOICE_MINUTE_MS }]
    if (visitor) scopes.push(
      { scope: 'visitor', key: visitor.key, cap: this.visitorDayMinutes * VOICE_MINUTE_MS },
      { scope: 'ip', key: visitor.ip, cap: this.visitorDayMinutes * VOICE_MINUTE_MS },
    )
    const use = this.db.prepare(`INSERT INTO voice_days(day, scope, key, used_ms) VALUES (?, ?, ?, ?)
      ON CONFLICT(day, scope, key) DO UPDATE SET used_ms = used_ms + excluded.used_ms
      WHERE used_ms + excluded.used_ms <= ?`)
    this.db.exec('BEGIN IMMEDIATE')
    try {
      for (let at = start; at < end;) {
        const day = Math.floor(at / UTC_DAY_MS)
        const until = Math.min(end, (day + 1) * UTC_DAY_MS)
        const added = until - at
        for (const { scope, key, cap } of scopes) {
          if (added > cap || Number(use.run(day, scope, key, added, cap).changes) !== 1) {
            this.db.exec('ROLLBACK')
            return false
          }
        }
        at = until
      }
      this.db.prepare('DELETE FROM voice_days WHERE day < ?').run(Math.floor(this.now() / UTC_DAY_MS) - 1)
      this.db.exec('COMMIT')
      return true
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  rememberRoom(room: string): void {
    this.db.prepare('INSERT OR IGNORE INTO voice_rooms(room) VALUES (?)').run(room)
  }

  ownsRoom(room: string): boolean {
    return this.db.prepare('SELECT 1 FROM voice_rooms WHERE room = ?').get(room) !== undefined
  }

  rooms(after: string, limit: number): string[] {
    return this.db.prepare('SELECT room FROM voice_rooms WHERE room > ? ORDER BY room LIMIT ?').all(after, limit).map(row => row.room as string)
  }

  leases(room: string): VoiceLease[] {
    return this.db.prepare('SELECT room, identity, paidUntil, listed FROM voice_leases WHERE room = ?').all(room) as unknown as VoiceLease[]
  }

  dueLeases(now: number): VoiceLease[] {
    return this.db.prepare('SELECT room, identity, paidUntil, listed FROM voice_leases WHERE paidUntil <= ?').all(now) as unknown as VoiceLease[]
  }

  rememberLease(room: string, identity: string, paidUntil: number): void {
    this.db.prepare(`INSERT INTO voice_leases(room, identity, paidUntil, listed) VALUES (?, ?, ?, 0)
      ON CONFLICT(room, identity) DO UPDATE SET paidUntil = MAX(paidUntil, excluded.paidUntil)`).run(room, identity, paidUntil)
  }

  replaceListed(room: string, identities: readonly string[]): void {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      this.db.prepare('UPDATE voice_leases SET listed = 0 WHERE room = ?').run(room)
      const list = this.db.prepare(`INSERT INTO voice_leases(room, identity, paidUntil, listed) VALUES (?, ?, 0, 1)
        ON CONFLICT(room, identity) DO UPDATE SET listed = 1`)
      for (const identity of identities) list.run(room, identity)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Bill known grants in limbo until the room API confirms removal or absence. */
  markRemovalPending(room: string, identity?: string): void {
    if (identity === undefined) {
      this.db.prepare('UPDATE voice_leases SET listed = 1 WHERE room = ?').run(room)
    } else {
      this.db.prepare('UPDATE voice_leases SET listed = 1 WHERE room = ? AND identity = ?').run(room, identity)
    }
  }

  markStartupRemovals(startedAt: number): void {
    // Recovery may bill uncertain connections from this boot onward. It cannot observe downtime.
    this.db.prepare('UPDATE voice_leases SET listed = 1, paidUntil = MAX(paidUntil, ?)').run(startedAt)
  }

  forgetEmptyRoom(room: string): void {
    this.db.prepare('DELETE FROM voice_rooms WHERE room = ? AND NOT EXISTS (SELECT 1 FROM voice_leases WHERE room = ?)').run(room, room)
  }

  forgetLease(room: string, identity: string): void {
    this.db.prepare('DELETE FROM voice_leases WHERE room = ? AND identity = ?').run(room, identity)
  }

  close(): void {
    this.db.close()
  }
}
