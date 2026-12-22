// ░▒▓ ONLINE OASIS IDENTITY KEY (server only) ▓▒░
// Each local Oasis proves itself to an Online Oasis server with its own Ed25519 key (Hacker's online-v1 spec, H1).
// The private key lives in data/collab-identity.key (PKCS#8 PEM, owner-only 0600, gitignored) and never reaches a
// browser: /api/collab/auth signs one server nonce at a time for the page on this machine.
//
// Assertion (what packages/oasis-room-server/src/collab-identity.ts verifyAssertion checks):
//   base64url(JSON {v:1, nonce, origin, exp, pk}) + '.' + base64url(Ed25519 signature over those JSON bytes)
//   pk = the raw 32-byte public key, base64url (the JWK x). exp = now + 60 s, in ms.
//
// The route signs only for servers on its list: https://collab.04515.xyz and whatever COLLAB_SERVER_ORIGIN names
// (https, or http on a loopback host for a local test server). Nothing here logs a nonce, an assertion or key bytes.
// Never reads COLLAB_CREATE_SECRET.

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const COLLAB_DEFAULT_SERVER_ORIGIN = 'https://collab.04515.xyz'
export const ASSERTION_TTL_MS = 60_000
export const NONCE_SHAPE = /^[A-Za-z0-9_-]{43}$/

export function collabIdentityKeyPath(env: { [key: string]: string | undefined } = process.env): string {
  return env.OASIS_COLLAB_IDENTITY_KEY || path.join(process.cwd(), 'data', 'collab-identity.key')
}

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1'
}

/** An exact origin (scheme://host[:port], no path), https or loopback http, or null. */
export function normalizeServerOrigin(value: string | undefined | null): string | null {
  if (!value || typeof value !== 'string' || value.length > 200) return null
  let url: URL
  try { url = new URL(value.trim()) } catch { return null }
  if (url.username || url.password) return null
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.hostname))) return null
  return url.origin
}

/** The servers this Oasis signs for: the public one, plus COLLAB_SERVER_ORIGIN when it is a valid origin. */
export function allowedServerOrigins(env: { [key: string]: string | undefined } = process.env): Set<string> {
  const list = new Set<string>([COLLAB_DEFAULT_SERVER_ORIGIN])
  for (const part of (env.COLLAB_SERVER_ORIGIN || '').split(',')) {
    const origin = normalizeServerOrigin(part)
    if (origin) list.add(origin)
  }
  return list
}

/** Exact match only: the origin the page sends must already be in its normalized form. */
export function serverOriginAllowed(origin: unknown, env: { [key: string]: string | undefined } = process.env): boolean {
  return typeof origin === 'string' && normalizeServerOrigin(origin) === origin && allowedServerOrigins(env).has(origin)
}

let cached: { file: string; key: KeyObject; pk: string } | null = null

/** Loads this Oasis's key, creating it (0600, exclusive) on first use. */
export function loadOrCreateIdentityKey(file = collabIdentityKeyPath()): { key: KeyObject; pk: string } {
  if (cached && cached.file === file) return cached
  let pem: string
  try {
    pem = fs.readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const { privateKey } = generateKeyPairSync('ed25519')
    const fresh = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    try {
      fs.writeFileSync(file, fresh, { mode: 0o600, flag: 'wx' })
      pem = fresh
    } catch (raced) {
      // Another request made it first: use theirs.
      if ((raced as NodeJS.ErrnoException).code !== 'EEXIST') throw raced
      pem = fs.readFileSync(file, 'utf8')
    }
  }
  const key = createPrivateKey(pem)
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('collab identity key is not Ed25519')
  const jwk = createPublicKey(key).export({ format: 'jwk' }) as { x?: string }
  if (!jwk.x) throw new Error('collab identity key has no public part')
  cached = { file, key, pk: jwk.x }
  return cached
}

/** For tests: forget the cached key. */
export function resetIdentityKeyCache(): void {
  cached = null
}

export function signCollabAssertion(input: { nonce: string; origin: string; now?: number }, identity: { key: KeyObject; pk: string }): { assertion: string; publicKey: string } {
  const payload = { v: 1, nonce: input.nonce, origin: input.origin, exp: (input.now ?? Date.now()) + ASSERTION_TTL_MS, pk: identity.pk }
  const body = Buffer.from(JSON.stringify(payload), 'utf8')
  const signature = sign(null, body, identity.key)
  return { assertion: `${body.toString('base64url')}.${signature.toString('base64url')}`, publicKey: identity.pk }
}

/** Sliding windows: 30 a minute and 300 an hour, for the whole machine (the route answers only this machine). */
export class AuthRate {
  private stamps: number[] = []
  constructor(private readonly now: () => number = Date.now, readonly perMinute = 30, readonly perHour = 300) {}
  take(): boolean {
    const now = this.now()
    this.stamps = this.stamps.filter(at => at > now - 3_600_000)
    const lastMinute = this.stamps.filter(at => at > now - 60_000).length
    if (lastMinute >= this.perMinute || this.stamps.length >= this.perHour) return false
    this.stamps.push(now)
    return true
  }
}
