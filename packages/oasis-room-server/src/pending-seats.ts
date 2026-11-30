// Seats reserved by matchmaking and not yet taken (Merge Goat, 28 Nov, on the 45 s reservation): a seat that is
// matchmade and never connected is held for the whole reservation, so one visitor or one address matchmaking fast
// could keep all 256 seats of the commons copies held, and everyone else would get copyFull. Each matchmake takes a
// pending entry under its visitor (the signed join claim's user id on the hosted Oasis) and its address; a visitor may
// hold 3, an address 48 (a hall shares one Wi-Fi address, and a phone is unconnected only for a few seconds). Past
// that the matchmake is refused, and the page retries with its backoff. An entry ends when its seat is taken, when the
// create it asked for is refused (a full copy), or when the reservation would have run out. The doorman's matchmake
// limit per visitor and address (3c044550) is the outer half.

export const PENDING_PER_VISITOR = 3
export const PENDING_PER_ADDRESS = 48
export const TOO_MANY_PENDING = 'Joining too often: wait a few seconds.'
export const TOO_MANY_PENDING_CODE = 4429

interface Entry {
  visitor: string
  address: string
  until: number
}

export class PendingSeats {
  private readonly entries = new Map<string, Entry>()
  private nextId = 1

  constructor(
    private readonly ttlMs: number,
    private readonly perVisitor = PENDING_PER_VISITOR,
    private readonly perAddress = PENDING_PER_ADDRESS,
  ) {}

  /** A pending entry for this matchmake, or null when the visitor or the address holds too many already. */
  take(visitor: string, address: string, now = Date.now()): string | null {
    this.prune(now)
    let mine = 0
    let here = 0
    for (const entry of this.entries.values()) {
      if (visitor && entry.visitor === visitor) mine += 1
      if (address && entry.address === address) here += 1
    }
    if ((visitor && mine >= this.perVisitor) || (address && here >= this.perAddress)) return null
    const id = `p${this.nextId++}`
    this.entries.set(id, { visitor, address, until: now + this.ttlMs })
    return id
  }

  /**
   * Why a take was refused, for the log (counts only, never the address): which cap was full and how many untaken
   * seats that visitor and that address hold now. Hacker's 500-phone run on 29 Nov got 195 refusals; this says which.
   */
  whyRefused(visitor: string, address: string, now = Date.now()): { cap: 'visitor' | 'address' | 'none'; visitorHeld: number; addressHeld: number; visitorKnown: boolean } {
    this.prune(now)
    let visitorHeld = 0
    let addressHeld = 0
    for (const entry of this.entries.values()) {
      if (visitor && entry.visitor === visitor) visitorHeld += 1
      if (address && entry.address === address) addressHeld += 1
    }
    const cap = visitor && visitorHeld >= this.perVisitor ? 'visitor' : address && addressHeld >= this.perAddress ? 'address' : 'none'
    return { cap, visitorHeld, addressHeld, visitorKnown: Boolean(visitor) }
  }

  /** The seat was taken, or its create refused: the entry ends. Unknown ids are ignored. */
  release(id: unknown): void {
    if (typeof id === 'string') this.entries.delete(id)
  }

  get size(): number {
    this.prune(Date.now())
    return this.entries.size
  }

  private prune(now: number): void {
    for (const [id, entry] of this.entries) if (entry.until <= now) this.entries.delete(id)
  }
}

/** The address a matchmake came from: the last x-forwarded-for hop (the one our own doorman or nginx added). */
export function matchmakeAddress(ip: string | string[] | undefined): string {
  const raw = Array.isArray(ip) ? ip[ip.length - 1] : ip
  const last = String(raw || '').split(',').map(part => part.trim()).filter(Boolean).pop() || ''
  return last.replace(/^::ffff:/, '').slice(0, 64)
}
