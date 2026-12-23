/**
 * Online Oasis v1: the server's counters (Hacker's spec, sections 2, 3, 5 and 9). Memory only; a restart forgets them
 * (as it forgets every session). Each window keeps timestamps per key, swept as it is read and once a minute, with a
 * ceiling on keys so a flood of new addresses cannot grow it without end (past it the oldest keys go first).
 */

/** The address a limit counts: IPv4 as is, IPv6 by its /64 (one household or one VPS hands out a whole /64). */
export function ipBucket(ip: string): string {
  const raw = ip.trim().toLowerCase()
  const v4 = raw.match(/^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/)
  if (v4) return v4[1]
  if (!raw.includes(':')) return raw.slice(0, 64)
  const [head, tail] = raw.split('::')
  const left = head ? head.split(':') : []
  const right = tail !== undefined && tail ? tail.split(':') : []
  const fill = tail !== undefined ? Math.max(0, 8 - left.length - right.length) : 0
  const groups = [...left, ...new Array(fill).fill('0'), ...right].slice(0, 8)
  return groups.slice(0, 4).map(g => (g || '0').replace(/^0+(?=.)/, '')).join(':') + '::/64'
}

export class RateWindow {
  private hits = new Map<string, number[]>()

  constructor(readonly windowMs: number, readonly max: number, private readonly now: () => number = Date.now, private readonly maxKeys = 50_000) {}

  private list(key: string): number[] {
    const now = this.now()
    const kept = (this.hits.get(key) || []).filter(t => now - t < this.windowMs)
    if (kept.length) this.hits.set(key, kept)
    else this.hits.delete(key)
    return kept
  }

  count(key: string): number { return this.list(key).length }

  /** Would one more hit be over the limit? */
  full(key: string): boolean { return this.count(key) >= this.max }

  /** How long until one more hit fits; 0 when it does now. */
  waitMs(key: string): number {
    const list = this.list(key)
    return list.length < this.max ? 0 : Math.max(0, list[list.length - this.max] + this.windowMs - this.now())
  }

  /** Counts one hit. */
  note(key: string): void {
    const list = this.list(key)
    list.push(this.now())
    this.hits.delete(key)
    this.hits.set(key, list)
    while (this.hits.size > this.maxKeys) this.hits.delete(this.hits.keys().next().value as string)
  }

  /** One hit if under the limit: true when it was taken. */
  take(key: string): boolean {
    if (this.full(key)) return false
    this.note(key)
    return true
  }

  clear(key: string): void { this.hits.delete(key) }

  sweep(): void { for (const key of [...this.hits.keys()]) this.list(key) }
}

/** A key that is refused until a moment (a lockout). */
export class Lockouts {
  private until = new Map<string, number>()
  constructor(private readonly now: () => number = Date.now) {}
  locked(key: string): boolean {
    const t = this.until.get(key)
    if (t === undefined) return false
    if (this.now() >= t) { this.until.delete(key); return false }
    return true
  }
  leftMs(key: string): number { return this.locked(key) ? this.until.get(key)! - this.now() : 0 }
  lock(key: string, ms: number): void { this.until.set(key, this.now() + ms) }
  sweep(): void { const now = this.now(); for (const [k, t] of this.until) if (now >= t) this.until.delete(k) }
}
