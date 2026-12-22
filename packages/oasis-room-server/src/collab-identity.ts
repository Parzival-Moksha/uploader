/**
 * Online Oasis v1, identity (Hacker's H1 and 9, 21 Dec). Each local Oasis holds its own Ed25519 key
 * (data/collab-identity.key, never in a browser); the collab server knows it only by ownerHash = sha256(public key) hex,
 * which never leaves this server.
 *
 * - Nonce: 32 random bytes, 60 s, single use; at most 3 open per address and 30 per address per 10 min.
 * - Assertion: base64url(JSON {v:1, nonce, origin, exp, pk}) + '.' + base64url(Ed25519 signature over those JSON bytes).
 *   Checked: the exact shape, the signature, the origin is this server's own, exp near now, and the nonce is ours,
 *   unexpired and unused (consumed here, after the signature holds, so a forgery never burns a real nonce).
 * - Session: 16 random bytes, 30 min absolute, no renewal. The server keeps sha256(session) -> {ownerHash, ip, exp};
 *   at most 4 per key and 20 per address, the oldest out. Gone on DELETE, on a restart (memory only).
 * - Creators: COLLAB_CREATOR_HASHES (env) and <data dir>/creators.txt (re-read each minute), every key when
 *   COLLAB_OPEN_CREATORS=1, and the admin hashes (COLLAB_ADMIN_HASHES) always. Checked fresh at each create, so a key
 *   taken off the list loses create rights at its next call.
 * Nothing here logs a nonce, an assertion, a session or key bytes; an ownerHash only as its first 8 hex.
 */
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'
import fs from 'node:fs'
import { RateWindow, ipBucket } from './collab-rate.js'

export const NONCE_TTL_MS = 60_000
export const SESSION_TTL_MS = 30 * 60_000
const NONCE = /^[A-Za-z0-9_-]{43}$/
const B64URL = /^[A-Za-z0-9_-]+$/
const SESSION = /^[A-Za-z0-9_-]{22}$/
const HASH = /^[0-9a-f]{64}$/

const sha256hex = (text: string | Buffer) => createHash('sha256').update(text).digest('hex')

/** The first 8 hex of an ownerHash: the most a log line may carry. */
export const shortOwner = (hash: string) => hash.slice(0, 8)

export class NonceBook {
  private open = new Map<string, { ip: string; exp: number }>()
  private issued: RateWindow

  constructor(private readonly now: () => number = Date.now, readonly openPerIp = 3, perIp10Min = 30, private readonly maxOpen = 20_000) {
    this.issued = new RateWindow(600_000, perIp10Min, now)
  }

  private sweep(): void {
    const now = this.now()
    for (const [nonce, entry] of this.open) if (entry.exp <= now) this.open.delete(nonce)
  }

  /** A new nonce for this address, or null (too many open, too many lately, or the server holds too many). */
  issue(ip: string): { nonce: string; exp: number } | null {
    this.sweep()
    const key = ipBucket(ip)
    let openHere = 0
    for (const entry of this.open.values()) if (entry.ip === key) openHere++
    if (openHere >= this.openPerIp || this.open.size >= this.maxOpen) return null
    if (!this.issued.take(key)) return null
    const nonce = randomBytes(32).toString('base64url')
    const exp = this.now() + NONCE_TTL_MS
    this.open.set(nonce, { ip: key, exp })
    return { nonce, exp }
  }

  /** Spends a nonce: true once, if it is ours and unexpired. */
  consume(nonce: string): boolean {
    const entry = this.open.get(nonce)
    if (!entry) return false
    this.open.delete(nonce)
    return entry.exp > this.now()
  }
}

export interface AssertionCheck {
  /** This server's own origins (exact): an assertion signed for another server is refused. */
  origins: ReadonlySet<string>
  nonces: NonceBook
  now?: () => number
}

/**
 * The key an assertion proves, or null. exp is the signer's clock: freshness comes from this server's own nonce (60 s,
 * single use); exp only has to be near now (a minute behind to two ahead, for a clock that is a little off).
 */
export function verifyAssertion(assertion: unknown, check: AssertionCheck): { ownerHash: string } | null {
  if (typeof assertion !== 'string' || assertion.length > 1024) return null
  const parts = assertion.split('.')
  if (parts.length !== 2 || !B64URL.test(parts[0]) || !B64URL.test(parts[1])) return null
  const body = Buffer.from(parts[0], 'base64url')
  const signature = Buffer.from(parts[1], 'base64url')
  if (signature.length !== 64 || body.length > 600) return null
  let payload: Record<string, unknown>
  try {
    const parsed = JSON.parse(body.toString('utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    payload = parsed
  } catch { return null }
  if (Object.keys(payload).sort().join(',') !== 'exp,nonce,origin,pk,v') return null
  const { v, nonce, origin, exp, pk } = payload
  if (v !== 1 || typeof nonce !== 'string' || !NONCE.test(nonce) || typeof pk !== 'string' || !NONCE.test(pk)) return null
  if (typeof origin !== 'string' || !check.origins.has(origin)) return null
  const now = (check.now || Date.now)()
  if (typeof exp !== 'number' || !Number.isInteger(exp) || exp <= now - 60_000 || exp > now + 120_000) return null
  const raw = Buffer.from(pk, 'base64url')
  if (raw.length !== 32) return null
  let ok = false
  try {
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pk }, format: 'jwk' })
    ok = verify(null, body, key, signature)
  } catch { return null }
  if (!ok) return null
  if (!check.nonces.consume(nonce)) return null
  return { ownerHash: sha256hex(raw) }
}

interface SessionEntry { ownerHash: string; ip: string; exp: number; at: number }

export class SessionBook {
  private sessions = new Map<string, SessionEntry>()
  private order = 0

  constructor(private readonly now: () => number = Date.now, readonly perKey = 4, readonly perIp = 20) {}

  private sweep(): void {
    const now = this.now()
    for (const [key, entry] of this.sessions) if (entry.exp <= now) this.sessions.delete(key)
  }

  private evict(match: (entry: SessionEntry) => boolean, keep: number): void {
    const mine = [...this.sessions].filter(([, e]) => match(e)).sort((a, b) => a[1].at - b[1].at)
    for (let i = 0; i < mine.length - keep; i++) this.sessions.delete(mine[i][0])
  }

  issue(ownerHash: string, ip: string): { session: string; exp: number } {
    this.sweep()
    const bucket = ipBucket(ip)
    // Room for one more: the oldest of this key's (then this address's) go first.
    this.evict(e => e.ownerHash === ownerHash, this.perKey - 1)
    this.evict(e => e.ip === bucket, this.perIp - 1)
    const session = randomBytes(16).toString('base64url')
    const exp = this.now() + SESSION_TTL_MS
    this.sessions.set(sha256hex(session), { ownerHash, ip: bucket, exp, at: ++this.order })
    return { session, exp }
  }

  /** The key behind a live session, or null. */
  get(token: unknown): { ownerHash: string } | null {
    if (typeof token !== 'string' || !SESSION.test(token)) return null
    const key = sha256hex(token)
    const entry = this.sessions.get(key)
    if (!entry) return null
    if (entry.exp <= this.now()) { this.sessions.delete(key); return null }
    return { ownerHash: entry.ownerHash }
  }

  revoke(token: unknown): boolean {
    if (typeof token !== 'string' || !SESSION.test(token)) return false
    return this.sessions.delete(sha256hex(token))
  }

  size(): number { this.sweep(); return this.sessions.size }
}

function hashesFrom(text: string): string[] {
  const out: string[] = []
  for (const line of text.split(/[\r\n,]+/)) {
    const value = line.replace(/#.*$/, '').trim().toLowerCase()
    if (HASH.test(value)) out.push(value)
  }
  return out
}

export interface CreatorListOptions {
  /** COLLAB_CREATOR_HASHES: comma-separated sha256 hex. */
  envHashes?: string
  /** COLLAB_ADMIN_HASHES: the owner's own key(s); always creators, and may delete any mission. */
  adminHashes?: string
  /** <data dir>/creators.txt: one hash a line, # comments. Missing is empty. */
  file?: string | null
  /** COLLAB_OPEN_CREATORS=1: every key may create. */
  open?: boolean
  now?: () => number
}

export class CreatorList {
  private readonly env: Set<string>
  private readonly admins: Set<string>
  private fromFile = new Set<string>()
  private readAt = -Infinity
  private readonly now: () => number

  constructor(private readonly options: CreatorListOptions = {}) {
    this.env = new Set(hashesFrom(options.envHashes || ''))
    this.admins = new Set(hashesFrom(options.adminHashes || ''))
    this.now = options.now || Date.now
  }

  private refresh(): void {
    const now = this.now()
    if (now - this.readAt < 60_000) return
    this.readAt = now
    if (!this.options.file) return
    try { this.fromFile = new Set(hashesFrom(fs.readFileSync(this.options.file, 'utf8'))) } catch { this.fromFile = new Set() }
  }

  isAdmin(ownerHash: string): boolean { return this.admins.has(ownerHash) }

  isCreator(ownerHash: string): boolean {
    if (this.options.open || this.admins.has(ownerHash) || this.env.has(ownerHash)) return true
    this.refresh()
    return this.fromFile.has(ownerHash)
  }

  /** Re-reads creators.txt at the next check (a test, or an admin who just edited it). */
  reload(): void { this.readAt = -Infinity }
}
