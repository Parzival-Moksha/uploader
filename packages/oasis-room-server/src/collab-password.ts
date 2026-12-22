/**
 * Online Oasis v1, world passwords (Hacker's spec 4). NFKC, 8-128 code points (normalizeOnlinePassword). Stored as
 * scrypt$N$r$p$salt$hash (N 2^15, r 8, p 1, 32 bytes, 16-byte salt), compared with timingSafeEqual. At most 4 scrypt
 * runs at once and 32 waiting; past that a check is refused as busy (503), never run late. A world with no password
 * still runs one scrypt on a guess (dummyCheck), so a denial takes the same time whether a password exists or not.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { normalizeOnlinePassword } from './collab-online-types.js'

const N = 1 << 15
const R = 8
const P = 1
const KEYLEN = 32
const MAXMEM = 64 * 1024 * 1024
const STORED = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/

export class PasswordBusy extends Error {
  constructor() { super('busy') }
}

export class ScryptPool {
  private running = 0
  private waiting: Array<() => void> = []

  constructor(readonly concurrency = 4, readonly queue = 32) {}

  private async slot<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.concurrency) {
      if (this.waiting.length >= this.queue) throw new PasswordBusy()
      await new Promise<void>(resolve => this.waiting.push(resolve))
    } else this.running++
    try { return await work() } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }

  private derive(password: string, salt: Buffer, n = N, r = R, p = P): Promise<Buffer> {
    return this.slot(() => new Promise<Buffer>((resolve, reject) => {
      scrypt(password, salt, KEYLEN, { N: n, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key)))
    }))
  }

  /** The stored form of a password, or null when it is not one (length, after NFKC). Throws PasswordBusy. */
  async hash(raw: unknown): Promise<string | null> {
    const password = normalizeOnlinePassword(raw)
    if (password === null) return null
    const salt = randomBytes(16)
    const key = await this.derive(password, salt)
    return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${key.toString('base64url')}`
  }

  /** Whether `raw` is the password stored as `stored`. A missing or malformed store still costs one scrypt. Throws PasswordBusy. */
  async check(raw: unknown, stored: string | null | undefined): Promise<boolean> {
    const m = typeof stored === 'string' ? STORED.exec(stored) : null
    const password = normalizeOnlinePassword(raw)
    // Only our own parameters are honoured: a store with other numbers is treated as none (never a cheap or huge run).
    const ours = m && Number(m[1]) === N && Number(m[2]) === R && Number(m[3]) === P
    const salt = ours ? Buffer.from(m![4], 'base64url') : randomBytes(16)
    const key = await this.derive(password ?? 'x'.repeat(8), salt)
    if (!ours || password === null) return false
    const want = Buffer.from(m![5], 'base64url')
    return want.length === key.length && timingSafeEqual(want, key)
  }

  /** One scrypt that matches nothing: the cost of a guess at a world without a password. */
  async dummyCheck(raw: unknown): Promise<false> {
    await this.check(raw, null)
    return false
  }

  stats(): { running: number; waiting: number } { return { running: this.running, waiting: this.waiting.length } }
}
