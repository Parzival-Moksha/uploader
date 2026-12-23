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

/** A session of an installed Oasis, or a visitor's pass (then worldId is set). */
interface SessionEntry {
  readonly ownerHash: string
  readonly ip: string
  readonly at: number
  exp: number
  /** sha256 hex of the token it is known by. */
  hash: string
  /** A renewal that was answered but not used yet: it extends nothing until its token is used. */
  pending: { hash: string; exp: number } | null
  readonly worldId: string | null
  /** The world's access_rev when the pass was made: any change of its doors ends it. */
  readonly accessRev: number
  /** A pass from an invite: the live room it opened, and it ends with that room. */
  readonly room: object | null
  ended: boolean
}
/** Why a pass ended, as its page is told. */
export type VisitEnd = 'expired' | 'signed-out' | 'replaced' | 'doors' | 'kicked' | 'room' | 'deleted'
/** A visitor's pass: one key, one world, at most one seat. It lives in memory only. */
export type Visit = Readonly<Omit<SessionEntry, 'worldId'>> & { readonly worldId: string }
const isVisit = (e: SessionEntry): e is SessionEntry & { worldId: string } => e.worldId !== null

/**
 * Sessions and passes, in one book because they share their limits: 4 a key, 20 an address, 10,000 in all. Where one is
 * full the oldest visitor goes first; a visitor never pushes out an installed session.
 */
export class SessionBook {
  /** By token hash; a pass with an unused renewal stands here twice. */
  private sessions = new Map<string, SessionEntry>()
  private order = 0
  /** A pass ended, whatever the reason: its seat goes with it. */
  onVisitEnd: (visit: Visit, why: VisitEnd) => void = () => {}

  constructor(private readonly now: () => number = Date.now, readonly perKey = 4, readonly perIp = 20, readonly total = 10_000) {}

  private entries(): SessionEntry[] { return [...new Set(this.sessions.values())] }

  sweep(): void {
    const now = this.now()
    for (const entry of this.entries()) if (entry.exp <= now) this.drop(entry, 'expired')
  }

  private drop(entry: SessionEntry, why: VisitEnd): void {
    if (entry.ended) return
    entry.ended = true
    this.sessions.delete(entry.hash)
    if (entry.pending) this.sessions.delete(entry.pending.hash)
    if (isVisit(entry)) this.onVisitEnd(entry, why)
  }

  /** Room for one more, or false (then nobody was sent away). */
  private makeRoom(ownerHash: string, bucket: string, visitor: boolean): boolean {
    const scopes: [match: (e: SessionEntry) => boolean, max: number][] = [
      [e => e.ownerHash === ownerHash, this.perKey], [e => e.ip === bucket, this.perIp], [() => true, this.total],
    ]
    if (visitor) for (const [match, max] of scopes) if (this.entries().filter(e => match(e) && !isVisit(e)).length >= max) return false
    for (const [match, max] of scopes) {
      const inIt = this.entries().filter(match).sort((a, b) => Number(isVisit(b)) - Number(isVisit(a)) || a.at - b.at)
      for (let i = 0; i <= inIt.length - max; i++) this.drop(inIt[i], 'replaced')
    }
    return true
  }

  private add(of: Pick<SessionEntry, 'ownerHash' | 'ip' | 'worldId' | 'accessRev' | 'room'>): { session: string; exp: number } | null {
    this.sweep()
    if (!this.makeRoom(of.ownerHash, of.ip, of.worldId !== null)) return null
    const session = randomBytes(16).toString('base64url')
    const exp = this.now() + SESSION_TTL_MS
    const hash = sha256hex(session)
    this.sessions.set(hash, { ...of, exp, hash, at: ++this.order, pending: null, ended: false })
    return { session, exp }
  }

  issue(ownerHash: string, ip: string): { session: string; exp: number } {
    return this.add({ ownerHash, ip: ipBucket(ip), worldId: null, accessRev: 0, room: null })!
  }

  /** A pass for one world, or null when a limit is full of installed sessions. */
  issueVisit(v: { ownerHash: string; ip: string; worldId: string; accessRev: number; room: object | null }): { session: string; exp: number } | null {
    return this.add({ ...v, ip: ipBucket(v.ip) })
  }

  private live(token: unknown): { entry: SessionEntry; hash: string } | null {
    if (typeof token !== 'string' || !SESSION.test(token)) return null
    const hash = sha256hex(token)
    const entry = this.sessions.get(hash)
    if (!entry) return null
    if (entry.exp <= this.now()) { this.drop(entry, 'expired'); return null }
    return { entry, hash }
  }

  /** The key behind a live session, or null. A visitor's pass is no session. */
  get(token: unknown): { ownerHash: string } | null {
    const got = this.live(token)
    return got && !isVisit(got.entry) ? { ownerHash: got.entry.ownerHash } : null
  }

  /** The live pass behind a token, or null. The first use of a renewal's token confirms it: the token before dies. */
  visit(token: unknown): Visit | null {
    const got = this.live(token)
    if (!got || !isVisit(got.entry)) return null
    const { entry, hash } = got
    if (entry.pending?.hash === hash) {
      this.sessions.delete(entry.hash)
      entry.hash = hash
      entry.exp = entry.pending.exp
      entry.pending = null
    }
    return entry
  }

  isLive(visit: Visit): boolean { return !visit.ended && visit.exp > this.now() }

  /** A new token for a live pass, waiting to be used. The one before it that was never used dies. */
  renew(visit: Visit): { session: string; exp: number } | null {
    const entry = this.sessions.get(visit.hash)
    if (!entry || entry !== visit || !this.isLive(visit)) return null
    if (entry.pending) this.sessions.delete(entry.pending.hash)
    const session = randomBytes(16).toString('base64url')
    entry.pending = { hash: sha256hex(session), exp: this.now() + SESSION_TTL_MS }
    this.sessions.set(entry.pending.hash, entry)
    return { session, exp: entry.pending.exp }
  }

  endVisits(match: (visit: Visit) => boolean, why: VisitEnd): void {
    for (const entry of this.entries()) if (isVisit(entry) && match(entry)) this.drop(entry, why)
  }

  /** The hashed identifier of a live session token (never stores or exposes the raw token), or null. */
  hashOf(token: unknown): string | null {
    const got = this.live(token)
    return got && !isVisit(got.entry) ? got.hash : null
  }

  /** True iff the session identified by `sessionHash` is still live and unexpired. */
  hasHash(sessionHash: string): boolean {
    const entry = this.sessions.get(sessionHash)
    if (!entry || isVisit(entry)) return false
    if (entry.exp <= this.now()) { this.drop(entry, 'expired'); return false }
    return true
  }

  revoke(token: unknown): boolean {
    const got = this.live(token)
    if (got) this.drop(got.entry, 'signed-out')
    return got !== null
  }

  size(): number { this.sweep(); return this.entries().length }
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

  /** Every key may create (never on the live server: the release check asks). */
  get open(): boolean { return this.options.open === true }

  isAdmin(ownerHash: string): boolean { return this.admins.has(ownerHash) }

  isCreator(ownerHash: string): boolean {
    if (this.options.open || this.admins.has(ownerHash) || this.env.has(ownerHash)) return true
    this.refresh()
    return this.fromFile.has(ownerHash)
  }

  /** Re-reads creators.txt at the next check (a test, or an admin who just edited it). */
  reload(): void { this.readAt = -Infinity }
}
