// Who an analytics event belongs to on the hosted Oasis, for a day only (Anorak, 29 Nov: "the per-visitor id on kept
// analytics events becomes a per-day salted hash, the salt made on the box each day and thrown away at the day's end,
// so we can count distinct visits within a day and nobody can follow one person across days"). The salt lives in this
// process's memory only, one per UTC day; yesterday's is dropped as soon as today's is made. And one coarse word for
// whether people come back, from the session's own age: first visit, same day, within a week, older.
import { createHmac, randomBytes } from 'node:crypto'

const salts = new Map<string, Buffer>()

function saltFor(day: string): Buffer {
  let salt = salts.get(day)
  if (!salt) {
    salts.clear() // the previous day's salt is gone for good
    salt = randomBytes(32)
    salts.set(day, salt)
  }
  return salt
}

/** A stand-in for an id that groups one visitor's events within a UTC day and cannot be followed across days. */
export function dailyPseudonym(id: string, now = Date.now()): string {
  const day = new Date(now).toISOString().slice(0, 10)
  return `d_${createHmac('sha256', saltFor(day)).update(id).digest('hex').slice(0, 16)}`
}

export type VisitAge = 'first' | 'same-day' | 'week' | 'older'

/** How old the visitor's session is when a session starts: a new one, earlier today, within the week, or older. */
export function visitAge(sessionIssuedAtMs: number | null | undefined, now = Date.now()): VisitAge {
  if (typeof sessionIssuedAtMs !== 'number' || !Number.isFinite(sessionIssuedAtMs)) return 'first'
  const age = now - sessionIssuedAtMs
  if (age < 10 * 60_000) return 'first'
  if (age < 24 * 3600_000) return 'same-day'
  if (age < 7 * 24 * 3600_000) return 'week'
  return 'older'
}
