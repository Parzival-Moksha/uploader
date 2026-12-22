/**
 * Collab Room voice (Hacker's 8B, 19 Dec; option (a) of the Online spec, 21 Dec): LiveKit tokens the hub mints over
 * the room's WebSocket for its current members. The server makes no LiveKit API call at all (no admin token exists):
 * a seat that leaves is shut out by the publishers' subscription permissions, and a kick or the room's end moves the
 * room's voice to a fresh LiveKit room (collab-hub.ts).
 *
 * - Its own LiveKit project and key (COLLAB_LIVEKIT_URL / _API_KEY / _API_SECRET), never realtime-call's (LIVEKIT_*):
 *   the same key turns voice off. The secret lives only in the 0600 env file on /srv/collab and never leaves this file's
 *   HMAC; nothing logs a token.
 * - A member's token grants exactly: room collab-<voice room id>, identity <seat id>.<join nonce>, roomJoin, canSubscribe,
 *   canPublishSources ["microphone"], canPublishData false, canUpdateOwnMetadata false. Nothing else: no roomAdmin,
 *   roomCreate, roomRecord, ingressAdmin, recorder or hidden. (LiveKit reads an absent canPublish as true; the sources
 *   list is what limits it to a mic.) TTL 2 minutes (Hacker, 19 Dec): a token is only used to join; LiveKit refreshes a
 *   connected seat's own token, and the page asks for a fresh one after any drop.
 * - Every token is decoded and checked against that list after it is signed (checkCollabVoiceClaims): a token with
 *   anything more, or anything different, is never sent.
 * - No recording, egress or transcription: nothing here calls any of them.
 */
import { createHmac } from 'node:crypto'
import { collabVoiceUrlOk } from './collab-sanitize.js'

export const COLLAB_VOICE_TTL_S = 120
/** <seat id>.<join nonce>: 8 characters, a dot, 64 random bits in base64url. */
const VOICE_IDENTITY = /^[A-Za-z0-9_-]{8}\.[A-Za-z0-9_-]{11}$/
const VOICE_ROOM = /^collab-[A-Za-z0-9_-]{22}$/

export interface CollabVoiceConfig {
  /** The LiveKit project's wss:// address (ws:// only on this machine, for the probe's fake). */
  url: string
  key: string
  secret: string
}

/** The grants a member's token carries, exactly (the self-check compares against this). */
export function collabVoiceGrant(room: string): Record<string, unknown> {
  return {
    room,
    roomJoin: true,
    canSubscribe: true,
    canPublishSources: ['microphone'],
    canPublishData: false,
    canUpdateOwnMetadata: false,
  }
}

const b64url = (value: string) => Buffer.from(value, 'utf8').toString('base64url')

function sign(secret: string, claims: Record<string, unknown>): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = b64url(JSON.stringify(claims))
  const signature = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url')
  return `${header}.${body}.${signature}`
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i])
  }
  return a === b
}

/**
 * The hub's own self-check of a member token's claims: exactly iss, sub, nbf, exp and video; the identity a seat's voice identity,
 * the room a collab room, at most COLLAB_VOICE_TTL_S (+5 s of nbf slack); video exactly collabVoiceGrant(room), no key more, none different.
 */
export function checkCollabVoiceClaims(claims: unknown, expect: { key: string; identity: string; room: string }): boolean {
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return false
  const c = claims as Record<string, unknown>
  const keys = Object.keys(c).sort().join(',')
  if (keys !== 'exp,iss,nbf,sub,video') return false
  if (c.iss !== expect.key || c.sub !== expect.identity || !VOICE_IDENTITY.test(expect.identity)) return false
  if (!VOICE_ROOM.test(expect.room)) return false
  if (typeof c.nbf !== 'number' || typeof c.exp !== 'number' || !Number.isInteger(c.nbf) || !Number.isInteger(c.exp)) return false
  if (c.exp <= c.nbf || c.exp - c.nbf > COLLAB_VOICE_TTL_S + 5) return false
  const video = c.video
  if (!video || typeof video !== 'object' || Array.isArray(video)) return false
  const want = collabVoiceGrant(expect.room)
  const got = video as Record<string, unknown>
  const gotKeys = Object.keys(got)
  if (gotKeys.length !== Object.keys(want).length) return false
  return gotKeys.every(k => Object.prototype.hasOwnProperty.call(want, k) && sameValue(got[k], want[k]))
}

/** Reads a token's claims back (no signature check: this is the hub reading what it just signed). */
export function collabVoiceClaims(token: string): unknown {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try { return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) } catch { return null }
}

/** The config from the environment, or why voice is off. Never includes the secret in the reason. */
export function collabVoiceConfigFromEnv(env: Record<string, string | undefined>): { config: CollabVoiceConfig } | { off: string } {
  const url = (env.COLLAB_LIVEKIT_URL || '').trim()
  const key = (env.COLLAB_LIVEKIT_API_KEY || '').trim()
  const secret = (env.COLLAB_LIVEKIT_API_SECRET || '').trim()
  if (!url && !key && !secret) return { off: 'no COLLAB_LIVEKIT_* set' }
  if (!url || !key || !secret) return { off: 'COLLAB_LIVEKIT_URL, _API_KEY and _API_SECRET are all needed' }
  if (url.length > 256 || !collabVoiceUrlOk(url)) return { off: 'COLLAB_LIVEKIT_URL must be wss:// (ws:// only on 127.0.0.1)' }
  if (secret.length < 32) return { off: 'COLLAB_LIVEKIT_API_SECRET is too short' }
  const callKey = (env.LIVEKIT_API_KEY || '').trim()
  const callSecret = (env.LIVEKIT_API_SECRET || '').trim()
  if ((callKey && callKey === key) || (callSecret && callSecret === secret)) {
    return { off: "the collab LiveKit key is realtime-call's: it needs its own project" }
  }
  return { config: { url, key, secret } }
}

/** The same check the page makes on the address it is handed (collab-sanitize.ts holds it for both sides). */
export { collabVoiceUrlOk }

export class CollabVoice {
  constructor(
    readonly config: CollabVoiceConfig,
    private readonly now: () => number = Date.now,
    private readonly log: (line: string) => void = line => console.log(line),
  ) {}

  /** A member's token, self-checked; null when the check fails (then nothing is sent). */
  mint(room: string, identity: string): { token: string; exp: number } | null {
    const now = Math.floor(this.now() / 1000)
    const claims = { iss: this.config.key, sub: identity, nbf: now - 5, exp: now + COLLAB_VOICE_TTL_S, video: collabVoiceGrant(room) }
    return this.checked(this.signMember(claims), room, identity)
  }

  /** Signs a member's claims. Its own method so a test can make it sign more and see the self-check refuse it. */
  protected signMember(claims: Record<string, unknown>): string {
    return sign(this.config.secret, claims)
  }

  private checked(token: string, room: string, identity: string): { token: string; exp: number } | null {
    const claims = collabVoiceClaims(token)
    if (!checkCollabVoiceClaims(claims, { key: this.config.key, identity, room })) {
      this.log('[collab] voice token refused by its own check (not sent)')
      return null
    }
    return { token, exp: (claims as { exp: number }).exp }
  }
}
