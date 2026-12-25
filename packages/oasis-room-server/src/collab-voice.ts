/**
 * Collab Room voice: LiveKit member tokens and the server-side room API client.
 *
 * - Its own LiveKit project and key (COLLAB_LIVEKIT_URL / _API_KEY / _API_SECRET), never realtime-call's (LIVEKIT_*):
 *   the same key turns voice off. The secret stays server-side and nothing logs a token.
 * - A member's token grants exactly: room collab-<voice room id>, identity <seat id>.<join nonce>, roomJoin, canSubscribe,
 *   canPublishSources ["microphone"], canPublishData false, canUpdateOwnMetadata false. Nothing else: no roomAdmin,
 *   roomCreate, roomRecord, ingressAdmin, recorder or hidden. (LiveKit reads an absent canPublish as true; the sources
 *   list is what limits it to a mic.) For a listener, canPublish is false and the sources field is absent.
 *   TTL 2 minutes: a token is only used to join; a connected seat can receive a refreshed token.
 * - Every token is decoded and checked against that list after it is signed (checkCollabVoiceClaims): a token with
 *   anything more, or anything different, is never sent.
 * - No recording, egress or transcription: nothing here calls any of them.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { collabVoiceUrlOk } from './collab-sanitize.js'
import { collabVoiceLine } from './collab-voice-line.js'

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
export function collabVoiceGrant(room: string, speak = true): Record<string, unknown> {
  return {
    room,
    roomJoin: true,
    canSubscribe: true,
    ...(speak ? { canPublishSources: ['microphone'] } : { canPublish: false }),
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
export function checkCollabVoiceClaims(claims: unknown, expect: { key: string; identity: string; room: string; speak?: boolean }): boolean {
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
  const want = collabVoiceGrant(expect.room, expect.speak)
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
  mint(room: string, identity: string, speak: boolean): { token: string; exp: number } | null {
    if (typeof speak !== 'boolean') return null
    const now = Math.floor(this.now() / 1000)
    const claims = { iss: this.config.key, sub: identity, nbf: now - 5, exp: now + COLLAB_VOICE_TTL_S, video: collabVoiceGrant(room, speak) }
    return this.checked(this.signMember(claims), room, identity, speak)
  }

  /** Signs a member's claims. Its own method so a test can make it sign more and see the self-check refuse it. */
  protected signMember(claims: Record<string, unknown>): string {
    return sign(this.config.secret, claims)
  }

  private checked(token: string, room: string, identity: string, speak: boolean): { token: string; exp: number } | null {
    const claims = collabVoiceClaims(token)
    if (!checkCollabVoiceClaims(claims, { key: this.config.key, identity, room, speak })) {
      this.log('[collab] voice token refused by its own check (not sent)')
      return null
    }
    return { token, exp: (claims as { exp: number }).exp }
  }
}

type RoomMethod = 'ListRooms' | 'ListParticipants' | 'RemoveParticipant' | 'DeleteRoom'

function roomApiList(body: Record<string, unknown>, list: 'rooms' | 'participants', field: 'name' | 'identity'): string[] {
  const entries = body[list]
  if (entries === undefined) return [] // Protobuf JSON omits empty repeated fields.
  if (!Array.isArray(entries)) throw new Error(`collab voice: invalid LiveKit ${list} response`)
  return entries.map(entry => {
    const value = entry?.[field]
    if (typeof value !== 'string' || value.length === 0) throw new Error(`collab voice: invalid LiveKit ${list} response`)
    return value
  })
}

/** Server-only Twirp client. The caller supplies ownership from its durable registry of voice room names. */
export class CollabVoiceRoomApi {
  private readonly endpoint: URL
  private readonly cloudRevocation: boolean

  constructor(
    private readonly config: CollabVoiceConfig,
    private readonly ownsRoom: (room: string) => boolean,
    private readonly now: () => number = Date.now,
    private readonly request: typeof fetch = collabVoiceLine(),
    private readonly shutdown?: AbortSignal,
  ) {
    if (!collabVoiceUrlOk(config.url)) throw new Error('collab voice: invalid LiveKit address')
    this.endpoint = new URL(config.url)
    this.endpoint.protocol = this.endpoint.protocol === 'wss:' ? 'https:' : 'http:'
    this.endpoint.pathname = this.endpoint.pathname.replace(/\/+$/, '') + '/twirp/livekit.RoomService/'
    this.cloudRevocation = this.endpoint.protocol === 'https:' && this.endpoint.hostname.endsWith('.livekit.cloud')
  }

  /** Asks LiveKit about a room name nobody ever used: throws unless the call got there and the key was accepted. */
  async reach(): Promise<void> {
    const body = await this.call('ListRooms', { names: ['collab-' + randomBytes(16).toString('base64url')] }, { roomList: true })
    roomApiList(body, 'rooms', 'name')
  }

  async listRooms(names: readonly string[]): Promise<string[]> {
    const owned = new Set(names)
    if (owned.size === 0) return []
    for (const room of owned) this.assertOwned(room)
    const body = await this.call('ListRooms', { names: [...owned] }, { roomList: true })
    return roomApiList(body, 'rooms', 'name').filter(room => owned.has(room))
  }

  async listParticipants(room: string): Promise<string[]> {
    this.assertOwned(room)
    // The RoomService protocol requires roomAdmin. Include roomList for the published grant reference.
    const body = await this.call('ListParticipants', { room }, { room, roomAdmin: true, roomList: true })
    return roomApiList(body, 'participants', 'identity')
  }

  /** False means removal without revocation. A missing participant does not prove revocation either. */
  async removeParticipant(room: string, identity: string): Promise<boolean | 'not-found'> {
    this.assertOwned(room)
    if (!identity) throw new Error('collab voice: missing participant identity')
    const now = Math.floor(this.now() / 1000)
    const result = await this.call('RemoveParticipant', { room, identity, revoke_token_ts: now + 30 }, { room, roomAdmin: true }, now)
    return result === null ? 'not-found' : this.cloudRevocation
  }

  async deleteRoom(room: string): Promise<void> {
    this.assertOwned(room)
    await this.call('DeleteRoom', { room }, { roomCreate: true })
  }

  private assertOwned(room: string): void {
    if (!VOICE_ROOM.test(room) || !this.ownsRoom(room)) throw new Error('collab voice: room is outside the owned registry')
  }

  private call(method: 'ListRooms' | 'ListParticipants', params: object, video: object): Promise<Record<string, unknown>>
  private call(method: 'DeleteRoom' | 'RemoveParticipant', params: object, video: object, now?: number): Promise<Record<string, unknown> | null>
  private async call(method: RoomMethod, params: object, video: object, now = Math.floor(this.now() / 1000)): Promise<Record<string, unknown> | null> {
    const token = sign(this.config.secret, { iss: this.config.key, nbf: now - 5, exp: now + 60, video })
    const timeout = AbortSignal.timeout(5_000)
    const signal = this.shutdown ? AbortSignal.any([timeout, this.shutdown]) : timeout
    let response: Response
    try {
      signal.throwIfAborted()
      response = await this.request(new URL(method, this.endpoint), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(params),
        redirect: 'error',
        signal,
      })
    } catch {
      throw new Error(`collab voice: LiveKit ${method} request failed`)
    }
    if (!response.ok) {
      if ((method === 'DeleteRoom' || method === 'RemoveParticipant') && response.status === 404) {
        const error: unknown = await response.json().catch(() => null)
        // LiveKit may already have closed the room. A generic 404 does not establish that.
        if (error && typeof error === 'object' && 'code' in error && error.code === 'not_found') return null
      } else {
        await response.body?.cancel().catch(() => {})
      }
      throw new Error(`collab voice: LiveKit ${method} failed (HTTP ${response.status})`)
    }
    const body: unknown = await response.json().catch(() => null)
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error(`collab voice: invalid LiveKit ${method} response`)
    return body as Record<string, unknown>
  }
}
