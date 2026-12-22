/**
 * The Collab Room (IMPLOA hackathon "Go Online", 18 Dec): a local Oasis shares one world with guests who open an invite
 * link. Rooms live in memory only; nothing here reads a file or opens a database. Its one outbound request is LiveKit's
 * RemoveParticipant (collab-voice.ts), when voice is set up.
 *
 * Hacker's MUSTs, how they are met here:
 * - Room id and host token: 16 random bytes each (crypto.randomBytes), base64url, separate. Host actions (the world
 *   snapshot, shown agents, an agent's shared line, ending the room) need the connection to have joined with the host
 *   token, compared in constant time (timingSafeEqual on SHA-256 digests).
 * - No list, no matchmaking, no join-or-create: a room is created only with the creation secret, joined only by its id.
 *   An unknown room, a wrong host token and a malformed hello all get the same answer ({t:'denied'}, close 4403) after
 *   the same fixed delay.
 * - Caps: messages <= maxPayload (64 KB) before buffering, a per-connection message rate, 16 people a room, 30 rooms,
 *   a snapshot cap (1.5 MB: under the socket's 2 MB send buffer, since a snapshot is written all at once), 12 h a room, rooms without their host closed after 15 min.
 * - Everything shared passes collab-sanitize.ts (kinds and fields allowlisted, no addresses but static asset paths).
 * - Guest chat is relayed to the people in the room only. Nothing here talks to any agent, engine or tool.
 * - The host's Company Mindcraft numbers ('stats', off until the host turns them on): host token only, rebuilt by
 *   sanitizeCollabStats, under 4 KB, one every 10 s a room; kept in memory for the room's life, never in the world
 *   snapshot, never logged.
 * - Peers (Peer-Join, 18 Dec): a local Oasis that joins a room with {peer:true} stays in its own world. It never gets
 *   the host's world, its edits, the numbers or the room's chat, and sends no world, edits, numbers or chat. It sends
 *   its pose and its agents' cards only: sanitizeCollabAgents, at most 4, one list every 2 s (the rest dropped), the
 *   whole list under 2 KB, keyed by the server's own member id (a peer cannot touch another member's agents or the
 *   host's), never in the snapshot, never logged, and gone for everybody when that peer leaves.
 * - Each seat's three switches (Hacker's 6A, 19 Dec) live here per seat and the hub enforces them, not the page:
 *   Ghost: the other guests and peers never see that seat (not in their players list, only a "hidden" count, no
 *   leave announced, and none of its agent cards). The HOST always sees every seat, a ghost flagged as one (Hacker's
 *   correction, 19 Dec: no silent listener in the host's room). Who can talk to me (all / host / none): chat and agent
 *   lines addressed to that seat are dropped here unless the sender is allowed (its own lines still echo back). My
 *   agent cards hidden: the hub relays an empty list for that seat's agents (for the host: the room's). A seat sends
 *   them in its hello (sw) so they hold from the first frame, and changes them with {t:'switches'}: at most one change
 *   every switchesGapMs, and the latest one sent in the gap is applied when the gap ends (Merge Goat's 4255: a burst
 *   never leaves the hub on an older state). Turning ghost on or making "who can talk to me" stricter applies at once.
 *   Every change the hub applies is echoed back to that seat ({t:'switches', sw}), so its page shows what is enforced.
 * - Invite rotation (6A): the room id is the invite (128 random bits, in the link's #fragment). The host can rotate
 *   it: a new id, the old one stops working at once. Only host tabs learn the new id (Merge Goat's 4255: a guest who
 *   learned it could hand it on, and a kicked person's second tab must never get it). At most one rotation a room
 *   every rotateGapMs. The host can also remove a seat (kick): that seat is closed first, then the room rotates
 *   (always, whatever the gap).
 * - Rejoin token (Merge Goat's 4255): a guest or peer seat gets {resume} in its welcome (16 random bytes; the hub keeps
 *   only its SHA-256). A dropped or reloaded tab joins with {room: the id it knew, resume} and gets its seat back: the
 *   same sid (its pictures stay its own, Merge Kid's 4264), a new rejoin token and seat token; the old ones are spent.
 *   Its LiveKit identity is new all the same (a new join nonce), so the old connection's link is never confused with
 *   it. A token is good for one use, for that seat only, for resumeKeepMs after the
 *   seat left; a kick or the room's end kills it. A host never gets one (it has its host token). A seat that comes
 *   back while its old tab is still open takes over: the old tab is closed with 4411 'elsewhere'. Departed seats'
 *   tokens are capped (Merge Goat's C, Hacker): resumeDepartedPerIp an address (its oldest out), then 4 x maxPeople a
 *   room; a seat still in the room never loses its token to a cap.
 * - Pictures (8B): at most seatPerHour a seat and ipPerHour (60) per address in an hour, across seats and rejoins.
 *   The host may remove the pictures of a seat that has left ({t:'drop-images', sid}); a seat still in the room
 *   is the host's to kick, not to silence.
 * - Custom avatars (Hacker's 4B, 19 Dec): every seat gets its own seat token (16 random bytes) in its welcome; only a
 *   current seat can upload or download an avatar, showing that token in a header (never the URL). A seat that has
 *   left, been removed or whose room ended: its token is gone (403). The files live in CollabAvatarStore (memory only,
 *   one a seat, 16/64/256 MiB caps, 2 h at most, gone with the seat or the room); the players list names a seat's
 *   avatar id (glb), so the ghost rules decide who learns it, and a ghost's file is refused to everyone but a host.
 *   Choosing a gallery body (its {t:'me'}) retires the seat's custom file at once, and an upload still on its way
 *   then gets 409 (Merge Kid's 4254); so does any upload while the seat lists a gallery body or none (4264): the hub
 *   decides that itself, and the page drops a file read that started under an older choice. A VRM keeps its author only when its licence asks for credit (VRM 0 CC_BY*,
 *   VRM 1 creditNotation "required"); the page says "Travels with your avatar: <author>" before the first upload.
 *   The shared copy carries no animations, and a body's morph targets may make at most a 128 MiB texture (Hacker's
 *   hold of 9a5f2f15: both were tiny-file memory bombs in a viewer's tab).
 * - Voice (Hacker's 8B, 19 Dec; option (a) of the Online spec, 21 Dec), only when the hub has a CollabVoice: a host or
 *   guest asks with {t:'voice', on:true} and gets a LiveKit token over this socket (collab-voice.ts: exactly the spec's
 *   grants, self-checked, 2 min), at most one every voiceTokenGapMs. Never a peer, never a ghost (every participant of a
 *   LiveKit room sees every other, and 'hidden' is not granted): turning ghost takes the seat out of voice. The hub
 *   makes no LiveKit call at all: whoever leaves is shut out by the publishers. A seat's LiveKit identity is
 *   <sid>.<join nonce> (64 random bits a connection), so a rejoin under a kept sid never rides on, or collides with, its
 *   old connection. Each seat in voice gets {t:'voice-allow', sids}: the identities that may subscribe to its mic, by
 *   their own "who can talk to me", current non-ghost seats in voice only; every players entry names its
 *   voiceIdentity (null when not in voice), and the pages re-apply setTrackSubscriptionPermissions on every players
 *   message. A kick (and the room's end) moves the room's voice to a fresh LiveKit room at once and hands the seats
 *   still in voice new tokens, so a removed seat's token opens only an empty room. The LiveKit room is
 *   collab-<voice id>, its own 128 bits, never the invite (an invite rotation leaves voice where it is).
 * - Online Worlds (Online Oasis v1, Hacker's spec of 21 Dec): with a CollabOnline, the hello {t:'enter', session,
 *   world | code | invite, password?, resume?} opens a stored world's room. CollabOnline.admit decides who may enter
 *   (the same {t:'denied'} for every refusal); the room's world is the server's own copy (collab-world-apply.ts), sent
 *   to every seat, owner included, and nobody's snapshot replaces it. Edits come from the owner, or from any non-ghost
 *   seat while the world lets anyone edit (read from the store at each edit), are applied to that copy (refused past
 *   1.5 MiB) and saved at most once every onlineSaveMs. A legacy join never opens an Online room, and an Online seat's
 *   rejoin token works only with the same session's key. An Online room has no lifetime and no host-gone rule: it
 *   closes, saved, when nobody has been in it for onlineEmptyMs.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { CollabSocket, CollabSocketHandlers } from './collab-ws.js'
import { CollabAvatarStore, shortHash } from './collab-avatar.js'
import { isCollabGalleryAvatar } from './collab-glb.js'
import { CollabImageStore } from './collab-image.js'
import type { CollabVoice } from './collab-voice.js'
import type { CollabOnline } from './collab-online.js'
import { OnlineWorldCopy } from './collab-world-apply.js'
import { ONLINE_LIMITS } from './collab-online-types.js'
import { StoreError, worldMeta, type WorldRow } from './collab-worlds-db.js'
import { COLLAB_SWITCHES_DEFAULT, sanitizeCollabAgents, sanitizeCollabMutation, sanitizeCollabStats, sanitizeCollabSwitches, sanitizeCollabWorld, sanitizePersona, type CollabAgent, type CollabPersona, type CollabSwitches } from './collab-sanitize.js'

/** A guest with more than this still unsent gets the next world later (see sendSnapshot). */
const SNAPSHOT_BACKLOG_BYTES = 256 * 1024
/** A host starts at most one world this often. */
const SNAPSHOT_MIN_GAP_MS = 1000
/** A room takes the host's Mindcraft numbers at most this often. */
const STATS_MIN_GAP_MS = 10_000
/** The whole stats message, after cleaning. */
const STATS_MAX_BYTES = 4096
const STATS_OFF = JSON.stringify({ t: 'stats', s: null })
/** Avatar uploads being received at once, server-wide (each may hold up to 16 MiB before it is checked). */
const MAX_UPLOADS_IN_FLIGHT = 8
/** One address may hold at most this many of those slots (Hacker's read of 4B, 19 Dec). */
const MAX_UPLOADS_IN_FLIGHT_PER_IP = 2

export const COLLAB_DEFAULTS = {
  maxPayload: 64 * 1024,
  maxRooms: 30,
  maxPeople: 16,
  roomLifetimeMs: 12 * 3_600_000,
  hostAbsentMs: 15 * 60_000,
  helloTimeoutMs: 5_000,
  helloDelayMs: 300,
  ratePerSecond: 40,
  rateBurst: 80,
  snapshotMaxBytes: 1536 * 1024,
  snapshotChunkChars: 48 * 1024,
  snapshotMaxChunks: 80,
  createsPerIpHour: 6,
  /** Past this many bad hellos in 10 min, an address's NEXT bad hellos are answered slowly (it is never locked out:
   *  a venue Wi-Fi is one address for everybody, and a right secret or a live room id still gets in at once). */
  failedHellosPerIp10Min: 40,
  failedHelloSlowMs: 3_000,
  /** A hackathon venue is one public address for everyone on its Wi-Fi (Hacker, 18 Dec); nginx allows 300. */
  socketsPerIp: 200,
  maxAgents: 12,
  /** A peer's own agents: at most this many, one list this often (the rest dropped), the list under this size. */
  peerAgents: 4,
  peerAgentsGapMs: 2000,
  peerAgentsMaxBytes: 2048,
  /** A host rotates the invite at most this often (6A). */
  rotateGapMs: 5000,
  /** A seat's switches change at most this often (about 4 a second); a change inside the gap waits and the latest
   *  one is applied when the gap ends. Ghost turning on and talk getting stricter apply at once (Goat's hold of d899ce30). */
  switchesGapMs: 250,
  /** A guest's or peer's rejoin token outlives its seat by this much (a reload, a dropped Wi-Fi); a kick kills it. */
  resumeKeepMs: 30 * 60_000,
  /**
   * Departed seats' rejoin tokens kept (Merge Goat's C, Hacker's refinement, hold of 9a5f2f15): at most this many an
   * address, its oldest out first, so a join/close loop mostly evicts its own; then 4 x maxPeople a room as the
   * backstop. A seat still in its room never loses its token to either cap.
   */
  resumeDepartedPerIp: 8,
  /** A seat gets at most one voice token this often (8B); its page asks only to join or rejoin. */
  voiceTokenGapMs: 5000,
  chatChars: 280,
  playersHz: 10,
  /** Online Worlds open at once (each holds its world in memory, up to 1.5 MiB); not counted in maxRooms. */
  maxOnlineRooms: 30,
  /** An Online World's room saves at most this often (the first unsaved change starts the wait). */
  onlineSaveMs: 10_000,
  /** An Online World's room with nobody in it closes, saved, after this. */
  onlineEmptyMs: 30_000,
  /** A refused edit is answered at most this often a seat. */
  mutRefusedGapMs: 1000,
  /** An Online World's size cap in memory and on disk (Hacker's spec: 1.5 MiB). */
  onlineWorldBytes: ONLINE_LIMITS.snapshotBytes,
}
export type CollabOptions = typeof COLLAB_DEFAULTS & { createSecret: string }

interface Member {
  sid: string
  socket: CollabSocket
  host: boolean
  /** A local Oasis in its own world: pose and agents' cards only (see the header). */
  peer: boolean
  /** A peer's agents, cleaned (empty for host and guests: the host's are the room's). */
  agents: CollabAgent[]
  agentsAt: number
  persona: CollabPersona
  pose: { p: [number, number, number]; yaw: number; anim: string } | null
  tokens: number
  tokensAt: number
  overSince: number
  snapParts: string[] | null
  snapCount: number
  snapStartedAt: number
  wantsSnapshot: boolean
  /** This seat's 6A switches, enforced here. */
  switches: CollabSwitches
  switchesAt: number
  /** sha256 hex of this seat's token (4B): the key in the hub's seat map. */
  seatKey: string
  /** A change that came inside the switches gap: applied when the gap ends (the latest wins). */
  switchesPending: CollabSwitches | null
  switchesTimer: ReturnType<typeof setTimeout> | null
  /** 8B: this seat holds a voice token (it is in the room's LiveKit room, or may be). */
  voiceOn: boolean
  voiceAt: number
  /** sha256 hex of this seat's rejoin token (guests and peers; null for a host, which rejoins with its host token). */
  resumeKey: string | null
  /** The room id this seat was told (its welcome's room). A rotation does not change it: only hosts hear new ids. */
  known: string
  /** Online Worlds: the session's key (its hash) this seat entered with; null in a shared-local-world room. */
  owner: string | null
  /** 64 random bits, new each connection: the LiveKit identity is <sid>.<voiceNonce>. */
  voiceNonce: string
  /** The last {t:'mut-refused'} sent to this seat. */
  refusedAt: number
}

/**
 * A rejoin token's seat: the room, the id that seat knows, its kind, the address of its hello; `until` and `left` (an
 * order, for the caps' oldest-out) are set when the seat leaves.
 */
interface Resume { room: Room; sid: string; known: string; peer: boolean; ip: string; until: number | null; left: number; owner: string | null }

/** A current seat, as the avatar routes see it (opaque outside the hub). */
export interface CollabSeatRef {
  readonly room: unknown
  readonly sid: string
  /** The connection's seat token (its hash) when the upload began: a rejoin keeps the sid but not this (Merge Goat). */
  readonly key: string
  readonly ip: string
  /** The seat's listed avatar when the upload began: a file that arrives after the seat chose another is refused. */
  readonly avatar?: string
}

interface Room {
  id: string
  key: string
  hostDigest: Buffer
  createdAt: number
  hostLeftAt: number | null
  members: Map<string, Member>
  snapshot: string | null
  snapshotVersion: number
  agents: CollabAgent[]
  /** The last cleaned stats message, as sent (null: the host has not shared them, or turned them off). */
  stats: string | null
  statsAt: number
  playersDirty: boolean
  rotatedAt: number
  /** 8B: the LiveKit room's name, collab-<128 random bits>; never the invite, new after every removal. */
  voiceRoom: string
  /** An Online World's room; null for a shared local world. */
  online: OnlineRoom | null
}

interface OnlineRoom {
  worldId: string
  copy: OnlineWorldCopy
  /** Keys removed from this room: they stay out until it closes. */
  kicked: Set<string>
  saveTimer: ReturnType<typeof setTimeout> | null
  /** When the last seat left (the room closes onlineEmptyMs later); null while someone is in. */
  emptySince: number | null
  /** The world was deleted: nothing more is saved. */
  gone: boolean
}

type EnterRefusal = 'denied' | 'session' | 'busy' | 'full'

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest()
const roomKey = (id: string) => sha256(id).toString('hex')
const token16 = () => randomBytes(16).toString('base64url')
const TOKEN = /^[A-Za-z0-9_-]{22}$/
const voiceIdOf = (member: { sid: string; voiceNonce: string }) => `${member.sid}.${member.voiceNonce}`
/** "Who can talk to me", least strict first. */
const TALK_RANK: Record<CollabSwitches['talk'], number> = { all: 0, host: 1, none: 2 }

function sameSecret(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || !expected) return false
  return timingSafeEqual(sha256(given), sha256(expected))
}

function finiteOr(value: unknown, fallback: number, limit: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.max(-limit, Math.min(limit, n))
}

export class CollabHub {
  readonly options: CollabOptions
  private rooms = new Map<string, Room>()
  private socketsByIp = new Map<string, number>()
  private creates = new Map<string, number[]>()
  private failedHellos = new Map<string, number[]>()
  /** sha256(seat token) hex -> the seat (4B). */
  private seats = new Map<string, { room: Room; member: Member }>()
  /** sha256(rejoin token) hex -> its seat. Single use; never logged. */
  private resumes = new Map<string, Resume>()
  private departures = 0
  /** Online Worlds' open rooms, by world id. */
  private onlineRooms = new Map<string, Room>()
  readonly avatars: CollabAvatarStore
  /** 8B: pasted pictures, memory only. */
  readonly images: CollabImageStore
  private avatarSweptAt = 0
  private uploadsInFlight = 0
  private readonly uploadsInFlightByIp = new Map<string, number>()
  private ticker: ReturnType<typeof setInterval>
  private now: () => number
  /** 8B voice: null when the server has no collab LiveKit project (then nobody is offered voice). */
  readonly voice: CollabVoice | null
  /** Online Worlds: null when the server keeps no store (then 'enter' is always denied). */
  readonly online: CollabOnline | null

  constructor(options: Partial<CollabOptions> & { createSecret: string; voice?: CollabVoice | null; online?: CollabOnline | null }, now: () => number = Date.now) {
    const { voice = null, online = null, ...rest } = options
    this.options = { ...COLLAB_DEFAULTS, ...rest }
    this.voice = voice
    this.online = online
    this.now = now
    online?.setHooks({
      live: worldId => this.liveIn(worldId),
      settingsChanged: (world, rotated, doorsClosed) => this.onlineSettingsChanged(world, rotated, doorsClosed),
      flush: worldId => { const room = this.onlineRooms.get(worldId); if (room) this.flushOnline(room) },
      deleted: worldId => this.onlineDeleted(worldId),
      restored: (worldId, snapshot) => this.onlineRestored(worldId, snapshot),
      missionsChanged: rev => this.onlineMissionsChanged(rev),
    })
    this.avatars = new CollabAvatarStore(now)
    this.images = new CollabImageStore(now)
    this.ticker = setInterval(() => this.tick(), Math.round(1000 / this.options.playersHz))
    this.ticker.unref?.()
  }

  stop(): void {
    clearInterval(this.ticker)
    for (const room of [...this.rooms.values()]) this.endRoom(room, 'stopped')
    this.avatars.clear()
    this.images.clear()
  }

  stats(): { rooms: number; people: number } {
    let people = 0
    for (const room of this.rooms.values()) people += room.members.size
    return { rooms: this.rooms.size, people }
  }

  /** May one more socket from this address open? (Counted until it closes.) */
  admitSocket(ip: string): boolean {
    return (this.socketsByIp.get(ip) || 0) < this.options.socketsPerIp
  }

  /** A socket that passed the upgrade checks. Its first message must be a hello. */
  connect(socket: CollabSocket): CollabSocketHandlers {
    const ip = socket.ip
    this.socketsByIp.set(ip, (this.socketsByIp.get(ip) || 0) + 1)
    let member: Member | null = null
    let room: Room | null = null
    let helloSeen = false
    let closed = false
    const helloTimer = setTimeout(() => { if (!helloSeen) socket.close(4408, 'hello') }, this.options.helloTimeoutMs)
    helloTimer.unref?.()

    const deny = (why: EnterRefusal = 'denied') => {
      const slow = this.recent(this.failedHellos, ip, 600_000).length >= this.options.failedHellosPerIp10Min
      if (why !== 'busy') this.noteFailedHello(ip)
      const answer = () => {
        if (socket.closed) return
        if (why === 'busy') {
          socket.send(JSON.stringify({ t: 'busy' }))
          socket.close(4503, 'busy')
          return
        }
        // A bad session or a full room tells nothing about a world the key may not enter: the page says which.
        socket.send(JSON.stringify(why === 'denied' ? { t: 'denied' } : { t: 'denied', why }))
        socket.close(4403, 'denied')
      }
      if (why === 'busy') { answer(); return }
      if (!slow) { answer(); return }
      const t = setTimeout(answer, this.options.failedHelloSlowMs)
      t.unref?.()
    }

    return {
      onMessage: text => {
        if (closed) return
        let msg: Record<string, unknown>
        try {
          const parsed = JSON.parse(text)
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape')
          msg = parsed
        } catch {
          if (!helloSeen) { helloSeen = true; clearTimeout(helloTimer); this.later(deny) } // same answer, same delay
          return
        }
        if (!helloSeen) {
          helloSeen = true
          clearTimeout(helloTimer)
          // Every hello is answered after the same delay, whatever it finds (no timing tells a room exists).
          this.later(() => {
            if (closed || socket.closed) return
            if (msg.t === 'enter') {
              this.enter(socket, msg).then(got => {
                if ('why' in got) { deny(got.why); return }
                // The socket closed while the entry was checked: its seat goes at once.
                if (closed || socket.closed) { this.leave(got.room, got.member); return }
                member = got.member
                room = got.room
              }, error => {
                console.log(`[collab] online: enter failed (${error instanceof Error ? error.name : 'error'})`)
                deny('busy')
              })
              return
            }
            const joined = this.hello(socket, msg)
            if (!joined) { deny(); return }
            member = joined.member
            room = joined.room
          })
          return
        }
        if (!member || !room) return // a message before the hello was answered: dropped
        if (room.members.get(member.sid) !== member) return // removed by the host: nothing more from it
        // A host's world chunks have their own cap (one world a second, 80 chunks, 1.5 MB), not the message rate:
        // one world is dozens of chunks at once.
        if (!(member.host && msg.t === 'snap' && !room.online) && !this.allowMessage(member)) return
        this.onMemberMessage(room, member, msg)
      },
      onClose: () => {
        if (closed) return
        closed = true
        clearTimeout(helloTimer)
        const left = (this.socketsByIp.get(ip) || 1) - 1
        if (left <= 0) this.socketsByIp.delete(ip)
        else this.socketsByIp.set(ip, left)
        if (room && member) this.leave(room, member)
      },
    }
  }

  private later(fn: () => void): void {
    const t = setTimeout(fn, this.options.helloDelayMs)
    t.unref?.()
  }

  private recent(map: Map<string, number[]>, ip: string, windowMs: number): number[] {
    const now = this.now()
    const list = (map.get(ip) || []).filter(t => now - t < windowMs)
    map.set(ip, list)
    return list
  }

  private noteFailedHello(ip: string): void {
    this.recent(this.failedHellos, ip, 600_000).push(this.now())
  }

  private hello(socket: CollabSocket, msg: Record<string, unknown>): { room: Room; member: Member } | null {
    if (msg.t === 'create') return this.create(socket, msg)
    if (msg.t !== 'join') return null
    // A guest or peer coming back with its rejoin token (never with a host token: a token never makes a host).
    if (msg.host === undefined && msg.resume !== undefined) {
      const back = this.resume(socket, msg, null)
      if (back) return back
    }
    if (typeof msg.room !== 'string' || !TOKEN.test(msg.room)) return null
    const room = this.rooms.get(roomKey(msg.room))
    const hostGiven = msg.host !== undefined
    // The host token is checked against a digest even when the room is unknown, so both paths do the same work.
    const hostOk = hostGiven && typeof msg.host === 'string' && TOKEN.test(msg.host)
      && timingSafeEqual(sha256(msg.host), room ? room.hostDigest : sha256('no room here'))
    // An Online World's room is entered only with 'enter' (a session, the world's own rules), never by its invite alone.
    if (!room || room.online) return null
    if (hostGiven && !hostOk) return null
    if (room.members.size >= this.options.maxPeople) return null
    // A peer never holds the host token (a host is a host, not a peer).
    const peer = !hostGiven && msg.peer === true
    // A host coming back (a reload, a reconnect) starts with its numbers off, like the page's switch: it sends them again.
    if (hostOk) this.clearStats(room)
    const { member, seat, resume } = this.addMember(room, socket, hostOk, msg.me, peer, msg.sw, msg.room)
    return this.welcome(room, member, seat, resume)
  }

  /**
   * A rejoin: the token names a seat of a live room (a kicked seat's is gone, so is an ended room's). It is spent here,
   * and the new seat gets a fresh one. The seat's old socket, if the hub still holds it (a half-open link, or the
   * same tab duplicated), is closed: one seat, one page.
   */
  private resume(socket: CollabSocket, msg: Record<string, unknown>, owner: string | null): { room: Room; member: Member } | null {
    if (typeof msg.resume !== 'string' || !TOKEN.test(msg.resume)) return null
    const key = sha256(msg.resume).toString('hex')
    const found = this.resumes.get(key)
    // An Online seat's token is good only with the session it entered under; a local room's only without one.
    if (!found || found.owner !== owner) return null
    if (found.room.online && owner !== null && found.room.online.kicked.has(owner)) return null
    const { room } = found
    if (this.rooms.get(room.key) !== room) { this.resumes.delete(key); return null }
    if (found.until !== null && this.now() > found.until) { this.resumes.delete(key); return null }
    const old = room.members.get(found.sid)
    if (!old && room.members.size >= this.options.maxPeople) return null
    this.resumes.delete(key)
    if (old) {
      old.resumeKey = null
      this.leave(room, old)
      old.socket.send(JSON.stringify({ t: 'ended', why: 'elsewhere' }))
      old.socket.close(4411, 'elsewhere')
    }
    // The same seat comes back (Merge Kid's 4264, Merge Goat's E): its sid stays, so its pictures are still its own and
    // the host is not offered to remove them; only the connection's tokens (seat, rejoin) are new.
    const { member, seat, resume } = this.addMember(room, socket, false, msg.me, found.peer, msg.sw, found.known, found.sid, owner)
    return this.welcome(room, member, seat, resume)
  }

  /** The welcome and what a new seat needs first. A guest's or peer's welcome names the id it knows, never a newer one. */
  private welcome(room: Room, member: Member, seat: string, resume: string | null): { room: Room; member: Member } {
    const socket = member.socket
    const peer = member.peer
    if (room.online) {
      // An Online World: the world's card and what this seat may do; the invite only to the owner's tabs.
      const world = this.online?.store.world(room.online.worldId) ?? null
      socket.send(JSON.stringify({ t: 'welcome', sid: member.sid, host: member.host, seat, ...(resume ? { resume } : {}), ...(member.host ? { room: room.id } : {}), world: world ? this.metaFor(room, member, world) : null, canEdit: this.mayEdit(member, world), ...(this.voice ? { voice: true } : {}) }))
    } else {
      socket.send(JSON.stringify({ t: 'welcome', room: member.host ? room.id : member.known, sid: member.sid, host: member.host, seat, ...(resume ? { resume } : {}), ...(peer ? { peer: true } : this.voice ? { voice: true } : {}) }))
    }
    // Its hidden cards (or the host's, for the room's) are hidden from the others from this moment on.
    if (member.switches.cards === 'hidden' && (member.agents.length || (member.host && room.agents.length))) this.sendAgents(room, member)
    const agents = this.agentsFor(room, member)
    if (agents.length) socket.send(JSON.stringify({ t: 'agents', list: agents }))
    if (peer) return { room, member }
    this.sendSnapshot(room, member)
    // Every guest hears the current state, off included: one that missed an Off while away drops its old board.
    if (!member.host) socket.send(room.stats ?? STATS_OFF)
    if (!member.host && !room.online) this.askHostForSnapshot(room, member)
    return { room, member }
  }

  // --- Online Worlds ------------------------------------------------------------------------------------------------

  /**
   * The 'enter' hello: a session, exactly one of world, code or invite (an invite is an Online room's id), a password
   * when the world has one and is not mine. CollabOnline.admit decides; every refusal is the same 'denied'.
   */
  private async enter(socket: CollabSocket, msg: Record<string, unknown>): Promise<{ room: Room; member: Member } | { why: EnterRefusal }> {
    const online = this.online
    if (!online) return { why: 'denied' }
    const owner = online.ownerOf(msg.session)
    if (!owner) return { why: 'session' }
    // A dropped or reloaded seat with its rejoin token (only under the session it entered with).
    if (msg.resume !== undefined) {
      const back = this.resume(socket, msg, owner)
      if (back) return back
    }
    const given = (['world', 'code', 'invite'] as const).filter(k => msg[k] !== undefined).length
    let inviteWorldId: string | null = null
    if (typeof msg.invite === 'string' && TOKEN.test(msg.invite)) {
      const invited = this.rooms.get(roomKey(msg.invite))
      if (invited?.online) inviteWorldId = invited.online.worldId
    }
    // More or fewer than one: admit is asked with none, so it refuses after the same work.
    const admitted = given === 1
      ? await online.admit({ owner, ip: socket.ip, worldId: msg.world, code: msg.code, inviteWorldId, password: msg.password })
      : await online.admit({ owner, ip: socket.ip, password: msg.password })
    if (!admitted.ok) return { why: admitted.why }
    if (socket.closed) return { why: 'denied' }
    let room = this.onlineRooms.get(admitted.world.id) ?? null
    if (room?.online?.kicked.has(owner)) return { why: 'denied' }
    if (room && room.members.size >= this.options.maxPeople) return { why: 'full' }
    if (!room) room = this.openOnlineRoom(admitted.world.id)
    if (!room) return { why: 'busy' }
    const { member, seat, resume } = this.addMember(room, socket, admitted.mine, msg.me, false, msg.sw, room.id, undefined, owner)
    return this.welcome(room, member, seat, resume)
  }

  /** An Online World's room, opened from the store (its snapshot cleaned again on the way in). */
  private openOnlineRoom(worldId: string): Room | null {
    if (!this.online) return null
    if (this.onlineRooms.size >= this.options.maxOnlineRooms) this.sweep()
    if (this.onlineRooms.size >= this.options.maxOnlineRooms) return null
    let snapshot: string | null
    try { snapshot = this.online.store.snapshotOf(worldId) } catch { return null }
    const id = token16()
    const room: Room = {
      id,
      key: roomKey(id),
      // No host token opens an Online room: the owner is a host by its key.
      hostDigest: sha256(token16()),
      createdAt: this.now(),
      hostLeftAt: null,
      members: new Map(),
      snapshot: null,
      snapshotVersion: 0,
      agents: [],
      stats: null,
      statsAt: 0,
      playersDirty: true,
      rotatedAt: 0,
      voiceRoom: `collab-${token16()}`,
      online: { worldId, copy: new OnlineWorldCopy(snapshot, this.options.onlineWorldBytes), kicked: new Set(), saveTimer: null, emptySince: this.now(), gone: false },
    }
    this.rooms.set(room.key, room)
    this.onlineRooms.set(worldId, room)
    return room
  }

  /** People in a world's room now (ghosts not counted: the lists show only how many are hidden). */
  private liveIn(worldId: string): number {
    const room = this.onlineRooms.get(worldId)
    if (!room) return 0
    let n = 0
    for (const m of room.members.values()) if (!m.switches.ghost && !m.peer) n++
    return n
  }

  private metaFor(room: Room, member: Member, world: WorldRow) {
    return worldMeta(world, { mine: member.host, live: this.liveIn(room.online?.worldId ?? ''), now: this.now() })
  }

  /** May this seat edit now: the owner always; another seat while the world lets anyone edit, and not as a ghost. */
  private mayEdit(member: Member, world: WorldRow | null): boolean {
    if (!world || member.peer) return false
    if (member.host) return true
    return world.anyoneCanEdit && !member.switches.ghost
  }

  private sendWorldCard(room: Room, member: Member, world: WorldRow): void {
    member.socket.send(JSON.stringify({ t: 'world', world: this.metaFor(room, member, world), canEdit: this.mayEdit(member, world) }))
  }

  private onlineMut(room: Room, member: Member, m: ReturnType<typeof sanitizeCollabMutation>): void {
    const o = room.online
    if (!o || !m || member.peer) return
    // Read from the store at each edit: "anyone can edit" turning off applies to the next one.
    const world = this.online?.store.world(o.worldId) ?? null
    if (!this.mayEdit(member, world)) { this.refuseMut(member, 'read-only'); return }
    const result = o.copy.apply(m)
    if (result === 'bad') return
    if (result === 'too big') { this.refuseMut(member, 'too big'); return }
    this.broadcastInRoom(room, { t: 'mut', from: member.sid, m }, member)
    if (result === 'changed') this.scheduleSave(room)
  }

  private refuseMut(member: Member, why: 'read-only' | 'too big'): void {
    const now = this.now()
    if (member.refusedAt && now - member.refusedAt < this.options.mutRefusedGapMs) return
    member.refusedAt = now
    member.socket.send(JSON.stringify({ t: 'mut-refused', why }))
  }

  private scheduleSave(room: Room): void {
    const o = room.online
    if (!o || o.saveTimer || o.gone) return
    o.saveTimer = setTimeout(() => { o.saveTimer = null; this.flushOnline(room) }, this.options.onlineSaveMs)
    o.saveTimer.unref?.()
  }

  /** Saves the room's world now if it has unsaved changes. A failed save is one log line, and tried again later. */
  private flushOnline(room: Room): void {
    const o = room.online
    if (!o || !this.online) return
    if (o.saveTimer) { clearTimeout(o.saveTimer); o.saveTimer = null }
    if (o.gone || !o.copy.dirty) return
    const text = o.copy.forStore()
    if (text === null) { console.log('[collab] online: a world past its size cap was not saved'); return }
    try {
      this.online.store.saveSnapshot(o.worldId, text)
      o.copy.dirty = false
    } catch (error) {
      console.log(`[collab] online: save failed (${error instanceof StoreError ? error.message : error instanceof Error ? error.name : 'error'})`)
      if (this.onlineRooms.get(o.worldId) === room) this.scheduleSave(room)
    }
  }

  private onlineSettingsChanged(world: WorldRow, rotated: boolean, doorsClosed: boolean): void {
    const room = this.onlineRooms.get(world.id)
    if (!room) return
    for (const member of room.members.values()) if (!member.peer) this.sendWorldCard(room, member, world)
    // A new password or code: the room's invite is replaced too (the seats already in stay).
    if (rotated) this.rotateInvite(room, true)
    // A new password, a new code or a switch to Private: a seat that has left must come in again like anyone else (Hacker's
    // n3, 22 Dec: its rejoin token is the same door as the invite). Seats still in keep theirs.
    if (doorsClosed) for (const [key, back] of this.resumes) if (back.room === room && back.until !== null) this.resumes.delete(key)
  }

  private onlineDeleted(worldId: string): void {
    const room = this.onlineRooms.get(worldId)
    if (!room?.online) return
    room.online.gone = true
    this.endRoom(room, 'deleted')
  }

  private onlineRestored(worldId: string, snapshot: string): void {
    const room = this.onlineRooms.get(worldId)
    if (!room?.online) return
    if (room.online.saveTimer) { clearTimeout(room.online.saveTimer); room.online.saveTimer = null }
    room.online.copy.reset(snapshot)
    for (const member of room.members.values()) {
      if (member.peer) continue
      member.socket.send(JSON.stringify({ t: 'snap-reset' }))
      this.sendSnapshot(room, member)
    }
  }

  private onlineMissionsChanged(rev: number): void {
    const text = JSON.stringify({ t: 'missions-changed', rev })
    for (const room of this.onlineRooms.values()) for (const member of room.members.values()) if (!member.peer) member.socket.send(text)
  }

  private create(socket: CollabSocket, msg: Record<string, unknown>): { room: Room; member: Member } | null {
    if (!sameSecret(msg.secret, this.options.createSecret)) return null
    const creates = this.recent(this.creates, socket.ip, 3_600_000)
    if (creates.length >= this.options.createsPerIpHour) return null
    this.sweep()
    if (this.rooms.size - this.onlineRooms.size >= this.options.maxRooms) return null
    creates.push(this.now())
    const id = token16()
    const hostToken = token16()
    const room: Room = {
      id,
      key: roomKey(id),
      hostDigest: sha256(hostToken),
      createdAt: this.now(),
      hostLeftAt: null,
      members: new Map(),
      snapshot: null,
      snapshotVersion: 0,
      agents: [],
      stats: null,
      statsAt: 0,
      playersDirty: true,
      rotatedAt: 0,
      voiceRoom: `collab-${token16()}`,
      online: null,
    }
    this.rooms.set(room.key, room)
    const { member, seat } = this.addMember(room, socket, true, msg.me, false, msg.sw, id)
    socket.send(JSON.stringify({ t: 'welcome', room: id, sid: member.sid, host: true, hostToken, seat, ...(this.voice ? { voice: true } : {}) }))
    return { room, member }
  }

  private addMember(room: Room, socket: CollabSocket, host: boolean, me: unknown, peer: boolean, sw: unknown, known: string, keepSid?: string, owner: string | null = null): { member: Member; seat: string; resume: string | null } {
    const sid = keepSid ?? randomBytes(6).toString('base64url')
    const seat = token16()
    const resume = host ? null : token16()
    const member: Member = {
      sid,
      socket,
      host,
      peer,
      agents: [],
      agentsAt: 0,
      persona: sanitizePersona(me, host ? 'Host' : 'Guest'),
      pose: null,
      tokens: this.options.rateBurst,
      tokensAt: this.now(),
      overSince: 0,
      snapParts: null,
      snapCount: 0,
      snapStartedAt: 0,
      wantsSnapshot: !host && !peer,
      switches: { ...COLLAB_SWITCHES_DEFAULT, ...(sanitizeCollabSwitches(sw) || {}) },
      switchesAt: 0,
      switchesPending: null,
      switchesTimer: null,
      seatKey: sha256(seat).toString('hex'),
      voiceOn: false,
      voiceAt: 0,
      resumeKey: resume ? sha256(resume).toString('hex') : null,
      known,
      owner,
      voiceNonce: randomBytes(8).toString('base64url'),
      refusedAt: 0,
    }
    room.members.set(sid, member)
    this.seats.set(member.seatKey, { room, member })
    if (member.resumeKey) this.resumes.set(member.resumeKey, { room, sid, known, peer, ip: socket.ip, until: null, left: 0, owner })
    if (host) room.hostLeftAt = null
    if (room.online) room.online.emptySince = null
    room.playersDirty = true
    return { member, seat, resume }
  }

  /** The current seat holding this token, or null (a bad token, a seat that left, a room that ended). */
  private seatOf(token: unknown): { room: Room; member: Member } | null {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null
    const found = this.seats.get(sha256(token).toString('hex'))
    if (!found || found.room.members.get(found.member.sid) !== found.member) return null
    return found
  }

  /** The seat and its rate limits, before an upload's body is read. One upload in flight a seat (the 60 s gap). */
  beginAvatarUpload(token: unknown, ip: string): { status: 403 | 409 | 429 } | { status: 0; seat: CollabSeatRef } {
    const found = this.seatOf(token)
    if (!found) return { status: 403 }
    // A seat whose listed body is a gallery one (or none) has no file to send: whatever arrives is a stale read from
    // an earlier choice (Merge Kid's 4264, Merge Goat's D). The hub decides this itself, not the page.
    if (!this.wantsOwnFile(found.member)) return { status: 409 }
    const fromIp = this.uploadsInFlightByIp.get(ip) || 0
    if (this.uploadsInFlight >= MAX_UPLOADS_IN_FLIGHT || fromIp >= MAX_UPLOADS_IN_FLIGHT_PER_IP) return { status: 429 }
    if (!this.avatars.beginUpload(found.member.sid, ip)) return { status: 429 }
    this.uploadsInFlight++
    this.uploadsInFlightByIp.set(ip, fromIp + 1)
    return { status: 0, seat: { room: found.room, sid: found.member.sid, key: found.member.seatKey, ip, avatar: found.member.persona.avatar } }
  }

  /** The seat's listed body is its own file (not a shipped gallery one, not none): only then may a file come in. */
  private wantsOwnFile(member: Member): boolean {
    const avatar = member.persona.avatar
    return !!avatar && !isCollabGalleryAvatar(avatar)
  }

  /** An upload's body is done (or failed): its in-flight slot, server and address, is free again. */
  private endUpload(ip: string): void {
    this.uploadsInFlight = Math.max(0, this.uploadsInFlight - 1)
    const fromIp = (this.uploadsInFlightByIp.get(ip) || 0) - 1
    if (fromIp > 0) this.uploadsInFlightByIp.set(ip, fromIp)
    else this.uploadsInFlightByIp.delete(ip)
  }

  /** The body is in (or the upload failed: bytes null). Stores it if the seat is still here and it passes. */
  finishAvatarUpload(seat: CollabSeatRef, bytes: Uint8Array | null): { status: 200; id: string } | { status: 403 | 409 | 413 | 422; error: string } {
    this.endUpload(seat.ip)
    if (!bytes) return { status: 413, error: 'Over 16 MiB.' }
    const room = seat.room as Room
    const member = room.members.get(seat.sid)
    // Gone, or the same seat on a newer connection (a rejoin keeps the sid): the old connection's file is not taken.
    if (!member || member.seatKey !== seat.key || !this.rooms.has(room.key)) return { status: 403, error: 'Not in the room.' }
    // The seat chose another body while this one was coming in (Merge Kid's 4254): the late file is not its body.
    if (seat.avatar !== undefined && member.persona.avatar !== seat.avatar) return { status: 409, error: 'The avatar changed.' }
    if (!this.wantsOwnFile(member)) return { status: 409, error: 'The avatar is a gallery one.' }
    const result = this.avatars.put(room, member.sid, bytes)
    if (result.status !== 200) return result
    room.playersDirty = true
    // What a log may carry (Hacker's rule): kind, size, seat id, the first 8 hex of the SHA-256.
    console.log(`[collab] avatar ${bytes.length} ${member.sid} ${shortHash(bytes)}`)
    return { status: 200, id: result.id }
  }

  /** A download: a current seat, in the room of that avatar, and not a ghost's avatar unless the seat is a host. */
  readAvatar(token: unknown, ip: string, id: string): { status: 403 | 404 | 429 } | { status: 200; bytes: Uint8Array } {
    const found = this.seatOf(token)
    if (!found) return { status: 403 }
    if (!this.avatars.mayDownload(ip)) return { status: 429 }
    const avatar = this.avatars.get(id)
    if (!avatar || avatar.room !== found.room) return { status: 404 }
    const owner = found.room.members.get(avatar.sid)
    if (!owner) return { status: 404 }
    if (owner.switches.ghost && !found.member.host && owner !== found.member) return { status: 404 }
    return { status: 200, bytes: avatar.bytes }
  }

  /**
   * 8B: a pasted picture. Members only (a peer is a local Oasis with its agents: no picture goes either way, as with
   * chat); it shares the avatar uploads' in-flight slots (8 a server, 2 an address); 1 every 10 s and 20 an hour a seat.
   */
  beginImageUpload(token: unknown, ip: string): { status: 403 | 429 } | { status: 0; seat: CollabSeatRef } {
    const found = this.seatOf(token)
    if (!found || found.member.peer) return { status: 403 }
    const fromIp = this.uploadsInFlightByIp.get(ip) || 0
    if (this.uploadsInFlight >= MAX_UPLOADS_IN_FLIGHT || fromIp >= MAX_UPLOADS_IN_FLIGHT_PER_IP) return { status: 429 }
    if (!this.images.beginUpload(found.member.sid, ip)) return { status: 429 }
    this.uploadsInFlight++
    this.uploadsInFlightByIp.set(ip, fromIp + 1)
    return { status: 0, seat: { room: found.room, sid: found.member.sid, key: found.member.seatKey, ip } }
  }

  /** The picture's body is in (or failed: null). Cleaned and kept, then a line to the seats the sender may talk to. */
  finishImageUpload(seat: CollabSeatRef, bytes: Uint8Array | null): { status: 200; id: string } | { status: 403 | 413 | 422; error: string } {
    this.endUpload(seat.ip)
    if (!bytes) return { status: 413, error: 'Over 512 KiB.' }
    const room = seat.room as Room
    const member = room.members.get(seat.sid)
    if (!member || member.seatKey !== seat.key || !this.rooms.has(room.key)) return { status: 403, error: 'Not in the room.' }
    const result = this.images.put(room, member.sid, member.host, bytes)
    if (result.status !== 200) return result
    if (result.dropped.length) this.sendToPeople(room, { t: 'images-gone', ids: result.dropped })
    this.sendLine(room, member, { t: 'image', from: member.sid, name: member.persona.name, color: member.persona.color, id: result.id, w: result.width, h: result.height, at: this.now() })
    // What a log may carry: kind, size, seat id, the first 8 hex of the SHA-256.
    console.log(`[collab] image ${bytes.length} ${member.sid} ${shortHash(bytes)}`)
    return { status: 200, id: result.id }
  }

  /**
   * A picture's bytes: a current seat of that room, not a peer, and the sender may talk to it as its switch is NOW
   * (the sender's host flag is kept with the picture, so this still holds after the sender left).
   */
  readImage(token: unknown, ip: string, id: string): { status: 403 | 404 | 429 } | { status: 200; bytes: Uint8Array } {
    const found = this.seatOf(token)
    if (!found || found.member.peer) return { status: 403 }
    if (!this.images.mayDownload(ip)) return { status: 429 }
    const image = this.images.get(id)
    if (!image || image.room !== found.room) return { status: 404 }
    const reader = found.member
    const talk = reader.switches.talk
    const allowed = image.sid === reader.sid || talk === 'all' || (talk === 'host' && image.fromHost)
    if (!allowed) return { status: 404 }
    return { status: 200, bytes: image.bytes }
  }

  /** To the room's host and guests (never a peer). */
  private sendToPeople(room: Room, message: unknown): void {
    const text = JSON.stringify(message)
    for (const member of room.members.values()) if (!member.peer) member.socket.send(text)
  }

  private leave(room: Room, member: Member): void {
    // Once only: a seat the host removed is gone already when its socket closes.
    if (room.members.get(member.sid) !== member) return
    room.members.delete(member.sid)
    this.seats.delete(member.seatKey)
    if (member.switchesTimer) { clearTimeout(member.switchesTimer); member.switchesTimer = null }
    // Its rejoin token stays good for a while (a reload, a dropped link); a kick deletes it first.
    const back = member.resumeKey ? this.resumes.get(member.resumeKey) : undefined
    if (back) {
      back.until = this.now() + this.options.resumeKeepMs
      back.left = ++this.departures
      this.capDeparted(back)
    }
    this.avatars.dropSeat(member.sid)
    this.images.forgetSeat(member.sid)
    room.playersDirty = true
    if (member.host && ![...room.members.values()].some(m => m.host)) {
      room.hostLeftAt = this.now()
      // The host's numbers go with the host (a closed laptop, a crash): nobody keeps seeing a board it no longer sends.
      this.clearStats(room)
    }
    // A ghost was in no list but the host's: only the host hears it leave.
    if (!member.switches.ghost) this.broadcast(room, { t: 'left', sid: member.sid })
    else this.sendToHosts(room, { t: 'left', sid: member.sid })
    // A peer's agents leave with it.
    if (member.agents.length) {
      member.agents = []
      this.sendAgents(room)
    }
    // Out of every allowlist with it (a kick also moves the room's voice: see kick); the publishers shut it out.
    if (member.voiceOn) {
      member.voiceOn = false
      this.sendVoiceAllow(room)
    }
    if (room.online && room.members.size === 0) room.online.emptySince = this.now()
  }

  private allowMessage(member: Member): boolean {
    const now = this.now()
    member.tokens = Math.min(this.options.rateBurst, member.tokens + ((now - member.tokensAt) / 1000) * this.options.ratePerSecond)
    member.tokensAt = now
    if (member.tokens >= 1) { member.tokens -= 1; member.overSince = 0; return true }
    if (!member.overSince) member.overSince = now
    else if (now - member.overSince > 3000) member.socket.close(1008, 'rate')
    return false
  }

  private onMemberMessage(room: Room, member: Member, msg: Record<string, unknown>): void {
    switch (msg.t) {
      case 'pose': {
        const p = Array.isArray(msg.p) ? msg.p : []
        const anim = typeof msg.anim === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(msg.anim) ? msg.anim : 'idle'
        member.pose = { p: [finiteOr(p[0], 0, 5000), finiteOr(p[1], 0, 5000), finiteOr(p[2], 0, 5000)], yaw: finiteOr(msg.yaw, 0, 1000), anim }
        room.playersDirty = true
        return
      }
      case 'me': {
        const before = member.persona.avatar
        member.persona = sanitizePersona(msg.me, member.persona.name)
        // Another body chosen (a gallery one, or another file): the uploaded one goes, so nobody is sent the old file
        // under the new choice (Merge Kid's 4254). The new file, if any, comes in its own upload.
        if (member.persona.avatar !== before) this.avatars.dropSeat(member.sid, true)
        room.playersDirty = true
        return
      }
      case 'chat': {
        // A peer's page is a local Oasis with its agents: no chat goes either way (Hacker, 18 Dec).
        if (member.peer) return
        const text = typeof msg.text === 'string' ? msg.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, this.options.chatChars) : ''
        if (!text) return
        this.sendLine(room, member, { t: 'chat', from: member.sid, name: member.persona.name, color: member.persona.color, text, at: this.now() })
        return
      }
      case 'mut': {
        if (room.online) { this.onlineMut(room, member, sanitizeCollabMutation(msg.m)); return }
        // A shared local world: guests walk, wave and chat only. Nothing a guest sends can change the world.
        if (!member.host) return
        const m = sanitizeCollabMutation(msg.m)
        if (!m) return
        this.broadcastInRoom(room, { t: 'mut', from: member.sid, m }, member)
        return
      }
      case 'snap':
        // An Online World's copy is the server's: nobody's snapshot replaces it.
        if (member.host && !room.online) this.takeSnapshotPart(room, member, msg)
        return
      case 'agents':
        if (member.host) this.setAgents(room, msg.list)
        else if (member.peer) this.setPeerAgents(room, member, msg.list)
        return
      case 'say': {
        if (!member.host) return
        const agent = sanitizePersona(msg.agent, 'Agent')
        const text = typeof msg.text === 'string' ? msg.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 1000) : ''
        if (text) this.sendLine(room, member, { t: 'chat', from: 'agent', name: agent.name, color: agent.color, text, at: this.now() })
        return
      }
      case 'switches':
        this.setSwitches(room, member, msg.sw)
        return
      case 'voice':
        this.setVoice(room, member, msg.on)
        return
      case 'rotate':
        if (member.host) this.rotateInvite(room)
        return
      case 'kick':
        if (member.host) this.kick(room, member, msg.sid)
        return
      case 'drop-images':
        if (member.host) this.dropDepartedImages(room, msg.sid)
        return
      case 'stats':
        if (member.host) this.setStats(room, msg.s)
        return
      case 'end':
        if (member.host) this.endRoom(room, 'ended')
        return
      default:
        return // unknown types are dropped
    }
  }

  private takeSnapshotPart(room: Room, member: Member, msg: Record<string, unknown>): void {
    const { snapshotChunkChars, snapshotMaxChunks, snapshotMaxBytes } = this.options
    const i = msg.i
    const n = msg.n
    const d = msg.d
    if (typeof i !== 'number' || typeof n !== 'number' || typeof d !== 'string' || !Number.isInteger(i) || !Number.isInteger(n)
      || n < 1 || n > snapshotMaxChunks || i < 0 || i >= n || d.length > snapshotChunkChars) { member.snapParts = null; return }
    if (i === 0) {
      const now = this.now()
      if (now - member.snapStartedAt < SNAPSHOT_MIN_GAP_MS) { member.snapParts = null; return }
      member.snapStartedAt = now
      member.snapParts = new Array(n).fill('')
      member.snapCount = 0
    }
    const parts = member.snapParts
    if (!parts || parts.length !== n || parts[i]) { member.snapParts = null; return }
    parts[i] = d
    member.snapCount += 1
    if (member.snapCount < n) return
    member.snapParts = null
    const whole = parts.join('')
    if (whole.length > snapshotMaxBytes) return
    let parsed: unknown
    try { parsed = JSON.parse(whole) } catch { return }
    const world = sanitizeCollabWorld(parsed)
    if (!world) return
    const text = JSON.stringify(world)
    if (text.length > snapshotMaxBytes) return
    room.snapshot = text
    room.snapshotVersion += 1
    // Every guest gets each new world (the host re-sends it after changes), not only the ones still waiting.
    for (const other of room.members.values()) {
      if (!other.host && !other.peer) this.sendSnapshot(room, other)
    }
  }

  private sendSnapshot(room: Room, member: Member): void {
    const snapshot = room.online ? room.online.copy.json() : room.snapshot
    const version = room.online ? room.online.copy.version : room.snapshotVersion
    if (!snapshot || member.peer || (member.host && !room.online)) return
    // A slow guest still taking an earlier world waits (the 10 Hz tick retries) and then gets only the newest one,
    // so two worlds never pile up past the socket's 2 MB send buffer.
    if (member.socket.buffered > SNAPSHOT_BACKLOG_BYTES) { member.wantsSnapshot = true; return }
    const size = this.options.snapshotChunkChars
    const n = Math.max(1, Math.ceil(snapshot.length / size))
    for (let i = 0; i < n; i++) {
      member.socket.send(JSON.stringify({ t: 'snap', v: version, i, n, d: snapshot.slice(i * size, (i + 1) * size) }))
    }
    member.wantsSnapshot = false
  }

  private askHostForSnapshot(room: Room, member: Member): void {
    member.wantsSnapshot = true
    for (const other of room.members.values()) if (other.host) other.socket.send(JSON.stringify({ t: 'need-snap' }))
  }

  private setAgents(room: Room, raw: unknown): void {
    const list = sanitizeCollabAgents(raw, this.options.maxAgents, 'a')
    if (!list) return
    room.agents = list
    this.sendAgents(room)
  }

  /** A peer's own agents: at most 4, one list in 2 s, under 2 KB, keyed by the server's id for that peer. */
  private setPeerAgents(room: Room, member: Member, raw: unknown): void {
    const now = this.now()
    if (member.agentsAt && now - member.agentsAt < this.options.peerAgentsGapMs) return
    const list = sanitizeCollabAgents(raw, this.options.peerAgents, `p${member.sid}-`)
    if (!list) return
    while (list.length && JSON.stringify(list).length > this.options.peerAgentsMaxBytes) list.pop()
    member.agentsAt = now
    if (JSON.stringify(list) === JSON.stringify(member.agents)) return
    member.agents = list
    this.sendAgents(room)
  }

  /** Are that seat's agent cards hidden from this viewer? Hidden cards from everyone; a ghost's from all but the host
   *  (its cards carry its name and where it stands). */
  private cardsHidden(owner: Member, viewer: Member): boolean {
    return owner.switches.cards === 'hidden' || (owner.switches.ghost && !viewer.host)
  }

  /** The room's agents as this member sees them: the host's and every peer's, but never its own (it has them), and
   *  none of a seat whose cards are hidden from it (a hidden host hides the room's). */
  private agentsFor(room: Room, member: Member): CollabAgent[] {
    const hostHidden = [...room.members.values()].some(m => m.host && this.cardsHidden(m, member))
    const list: CollabAgent[] = member.host || hostHidden ? [] : [...room.agents]
    for (const other of room.members.values()) {
      if (other !== member && other.agents.length && !this.cardsHidden(other, member)) list.push(...other.agents)
    }
    return list
  }

  private sendToHosts(room: Room, message: unknown): void {
    const text = JSON.stringify(message)
    for (const member of room.members.values()) if (member.host) member.socket.send(text)
  }

  private sendAgents(room: Room, except?: Member): void {
    for (const member of room.members.values()) {
      if (member !== except) member.socket.send(JSON.stringify({ t: 'agents', list: this.agentsFor(room, member) }))
    }
  }

  /** May this line reach that seat? Its own lines always echo; otherwise the seat's "who can talk to me" decides. */
  private mayTalkTo(from: Member, to: Member): boolean {
    if (from === to) return true
    if (to.switches.talk === 'all') return true
    if (to.switches.talk === 'host') return from.host
    return false
  }

  /** A chat or agent line: to host and guests (never a peer), only where that seat lets the sender talk to it. */
  private sendLine(room: Room, from: Member, message: unknown): void {
    const text = JSON.stringify(message)
    for (const member of room.members.values()) {
      if (!member.peer && this.mayTalkTo(from, member)) member.socket.send(text)
    }
  }

  /**
   * One change every switchesGapMs, so a seat flipping its cards fast cannot make the hub fan out to every member; a
   * change inside the gap waits and the latest one is applied when the gap ends (nothing the page shows is dropped).
   * Hiding (ghost on) and a stricter "who can talk to me" never wait: those protect the person (Goat's hold of d899ce30).
   */
  private setSwitches(room: Room, member: Member, raw: unknown): void {
    const change = sanitizeCollabSwitches(raw)
    if (!change) return
    const before = member.switches
    const next = { ...(member.switchesPending || before), ...change }
    const urgent = (next.ghost && !before.ghost) || TALK_RANK[next.talk] > TALK_RANK[before.talk]
    const now = this.now()
    const wait = member.switchesAt ? member.switchesAt + this.options.switchesGapMs - now : 0
    if (urgent || wait <= 0) { this.applySwitches(room, member, next); return }
    member.switchesPending = next
    if (member.switchesTimer) return
    member.switchesTimer = setTimeout(() => {
      member.switchesTimer = null
      const pending = member.switchesPending
      if (!pending || room.members.get(member.sid) !== member) return
      this.applySwitches(room, member, pending)
    }, wait)
    member.switchesTimer.unref?.()
  }

  private applySwitches(room: Room, member: Member, next: CollabSwitches): void {
    member.switchesPending = null
    if (member.switchesTimer) { clearTimeout(member.switchesTimer); member.switchesTimer = null }
    const before = member.switches
    if (next.ghost === before.ghost && next.talk === before.talk && next.cards === before.cards) return
    member.switchesAt = this.now()
    member.switches = next
    if (next.ghost !== before.ghost) room.playersDirty = true
    if (next.cards !== before.cards || next.ghost !== before.ghost) this.sendAgents(room)
    member.socket.send(JSON.stringify({ t: 'switches', sw: next }))
    if (room.online && next.ghost !== before.ghost) {
      const world = this.online?.store.world(room.online.worldId)
      if (world) this.sendWorldCard(room, member, world)
    }
    // A ghost is in no LiveKit room (everyone there sees everyone); a new "who can talk to me" changes who may hear whom.
    if (next.ghost && member.voiceOn) {
      member.voiceOn = false
      room.playersDirty = true
      member.socket.send(JSON.stringify({ t: 'voice-off', why: 'ghost' }))
      this.sendVoiceAllow(room)
    } else if (next.talk !== before.talk) this.sendVoiceAllow(room)
  }

  /** 8B: a host or guest turns its voice on (a fresh token, also after a drop) or off. */
  private setVoice(room: Room, member: Member, on: unknown): void {
    if (!this.voice || member.peer || typeof on !== 'boolean') return
    if (!on) {
      if (!member.voiceOn) return
      member.voiceOn = false
      room.playersDirty = true
      this.sendVoiceAllow(room)
      return
    }
    if (member.switches.ghost) { member.socket.send(JSON.stringify({ t: 'voice-off', why: 'ghost' })); return }
    const now = this.now()
    if (member.voiceAt && now - member.voiceAt < this.options.voiceTokenGapMs) return
    member.voiceAt = now
    if (!this.sendVoiceToken(room, member)) {
      member.socket.send(JSON.stringify({ t: 'voice-off', why: 'unavailable' }))
      // A re-ask (after a LiveKit drop) that could not be minted: the page leaves voice on that voice-off, so the hub
      // takes it out too.
      if (member.voiceOn) {
        member.voiceOn = false
        room.playersDirty = true
        this.sendVoiceAllow(room)
      }
      return
    }
    if (member.voiceOn) { this.sendVoiceAllow(room, member); return }
    member.voiceOn = true
    room.playersDirty = true
    this.sendVoiceAllow(room)
  }

  private sendVoiceToken(room: Room, member: Member): boolean {
    const minted = this.voice?.mint(room.voiceRoom, voiceIdOf(member))
    if (!minted || !this.voice) return false
    member.socket.send(JSON.stringify({ t: 'voice', url: this.voice.config.url, room: room.voiceRoom, token: minted.token, exp: minted.exp }))
    return true
  }

  /**
   * To each seat in voice (or just one): the LiveKit identities that may subscribe to its mic, by THEIR "who can talk
   * to me": current non-ghost seats in voice only (field name kept: sids).
   */
  private sendVoiceAllow(room: Room, only?: Member): void {
    const inVoice = [...room.members.values()].filter(m => m.voiceOn && !m.peer && !m.switches.ghost)
    for (const from of only ? [only] : inVoice) {
      if (!from.voiceOn) continue
      const sids = inVoice.filter(to => to !== from && this.mayTalkTo(from, to)).map(voiceIdOf)
      from.socket.send(JSON.stringify({ t: 'voice-allow', sids }))
    }
  }

  /**
   * The host's new invite: a new room id; the old one is dead at once. Only host seats hear it (Goat's and Hacker's
   * read of d899ce30): a removed person's other tab, or a friend still in the room, has nothing to pass on. Guests
   * and peers come back after a drop or reload with their rejoin token, not the id.
   */
  private rotateInvite(room: Room, force = false): void {
    const now = this.now()
    if (!force && room.rotatedAt && now - room.rotatedAt < this.options.rotateGapMs) return
    room.rotatedAt = now
    this.rooms.delete(room.key)
    room.id = token16()
    room.key = roomKey(room.id)
    this.rooms.set(room.key, room)
    this.sendToHosts(room, { t: 'invite', room: room.id })
  }

  /** The host removes a seat (never another host seat): it is told, out of the room, closed, and the room rotates
   *  at once so its old link is dead; only the seats that remain get the new id. Voice: the seat leaves its LiveKit room
   *  (leave), and the room's voice moves to a fresh LiveKit room with new tokens for the seats still in it. */
  private kick(room: Room, by: Member, sid: unknown): void {
    if (typeof sid !== 'string') return
    const target = room.members.get(sid)
    if (!target || target === by || target.host) return
    // In an Online World the key stays out of this room until it closes (another tab, a new session of the same key).
    if (room.online && target.owner) room.online.kicked.add(target.owner)
    // Its rejoin token dies first: the removed page cannot come back on it.
    if (target.resumeKey) { this.resumes.delete(target.resumeKey); target.resumeKey = null }
    target.socket.send(JSON.stringify({ t: 'kicked' }))
    // A kick takes what that seat pasted with it, and the pages drop those pictures (Hacker, 19 Dec). A leave keeps them.
    const gone = this.images.dropSeatImages(target.sid)
    this.leave(room, target)
    target.socket.close(4409, 'removed')
    if (gone.length) this.sendToPeople(room, { t: 'images-gone', ids: gone })
    this.rotateInvite(room, true)
    // Option (a): the removed seat may keep its LiveKit link; the room's voice moves where its token does not reach.
    this.moveVoice(room)
  }

  /** The host takes away the pictures of a seat that has left (a present seat is removed with Kick, pictures and all). */
  private dropDepartedImages(room: Room, sid: unknown): void {
    if (typeof sid !== 'string' || room.members.has(sid)) return
    const gone = this.images.dropSeatImages(sid, room)
    if (gone.length) this.sendToPeople(room, { t: 'images-gone', ids: gone })
  }

  /** A removed seat's token stays good for its 2 minutes: the room's voice moves where that token does not reach. */
  private moveVoice(room: Room): void {
    room.voiceRoom = `collab-${token16()}`
    for (const member of room.members.values()) {
      if (!member.voiceOn) continue
      member.voiceAt = this.now()
      if (!this.sendVoiceToken(room, member)) {
        member.voiceOn = false
        member.socket.send(JSON.stringify({ t: 'voice-off', why: 'unavailable' }))
      }
    }
    this.sendVoiceAllow(room)
  }

  /** The host's Company Mindcraft numbers: null turns them off for the guests at once; a new board waits its 10 s. */
  private setStats(room: Room, raw: unknown): void {
    if (raw === null) {
      this.clearStats(room)
      return
    }
    const now = this.now()
    if (room.statsAt && now - room.statsAt < STATS_MIN_GAP_MS) return
    const clean = sanitizeCollabStats(raw)
    if (!clean) return
    const text = JSON.stringify({ t: 'stats', s: clean })
    if (text.length > STATS_MAX_BYTES) return
    room.statsAt = now
    room.stats = text
    this.sendToGuests(room, text)
  }

  /** Turns the numbers off for every guest at once (the 10 s gap is kept: an Off never lets the next board in sooner). */
  private clearStats(room: Room): void {
    if (room.stats === null) return
    room.stats = null
    this.sendToGuests(room, STATS_OFF)
  }

  private sendToGuests(room: Room, text: string): void {
    for (const member of room.members.values()) if (!member.host && !member.peer) member.socket.send(text)
  }

  private broadcast(room: Room, message: unknown, except?: Member): void {
    const text = JSON.stringify(message)
    for (const member of room.members.values()) {
      if (member !== except) member.socket.send(text)
    }
  }

  /** The room's world edits and chat: to host and guests, never to a peer (it stays in its own world). */
  private broadcastInRoom(room: Room, message: unknown, except?: Member): void {
    const text = JSON.stringify(message)
    for (const member of room.members.values()) {
      if (member !== except && !member.peer) member.socket.send(text)
    }
  }

  private endRoom(room: Room, why: string): void {
    if (room.online) {
      this.flushOnline(room)
      if (room.online.saveTimer) { clearTimeout(room.online.saveTimer); room.online.saveTimer = null }
      if (this.onlineRooms.get(room.online.worldId) === room) this.onlineRooms.delete(room.online.worldId)
    }
    this.rooms.delete(room.key)
    // Whoever keeps a LiveKit link after the end keeps it to a room nobody is sent to again.
    room.voiceRoom = `collab-${token16()}`
    const text = JSON.stringify({ t: 'ended', why })
    for (const member of [...room.members.values()]) {
      member.socket.send(text)
      member.socket.close(4410, 'ended')
      this.seats.delete(member.seatKey)
      if (member.switchesTimer) { clearTimeout(member.switchesTimer); member.switchesTimer = null }
      member.voiceOn = false
    }
    room.members.clear()
    for (const [key, back] of this.resumes) if (back.room === room) this.resumes.delete(key)
    this.avatars.dropRoom(room)
    this.images.dropRoom(room)
  }

  /** Departed entries only: first the address's own past resumeDepartedPerIp, then the room's past 4 x maxPeople. */
  private capDeparted(back: Resume): void {
    const trim = (keep: (entry: Resume) => boolean, max: number) => {
      const departed = [...this.resumes].filter(([, entry]) => entry.until !== null && keep(entry)).sort((x, y) => x[1].left - y[1].left)
      for (let i = 0; i < departed.length - max; i++) this.resumes.delete(departed[i][0])
    }
    trim(entry => entry.ip === back.ip, this.options.resumeDepartedPerIp)
    trim(entry => entry.room === back.room, 4 * this.options.maxPeople)
  }

  private sweep(): void {
    const now = this.now()
    for (const room of [...this.rooms.values()]) {
      if (room.online) {
        if (room.online.emptySince !== null && now - room.online.emptySince > this.options.onlineEmptyMs) this.endRoom(room, 'empty')
        continue
      }
      if (now - room.createdAt > this.options.roomLifetimeMs) this.endRoom(room, 'expired')
      else if (room.hostLeftAt !== null && now - room.hostLeftAt > this.options.hostAbsentMs) this.endRoom(room, 'host-gone')
    }
    for (const [key, back] of this.resumes) if (back.until !== null && now > back.until) this.resumes.delete(key)
  }

  private tick(): void {
    this.sweep()
    // Avatars past their 2 h go (once a second is enough); their seats' entries stop naming them.
    const now = this.now()
    if (now - this.avatarSweptAt >= 1000) {
      this.avatarSweptAt = now
      this.images.sweep()
      const gone = new Set(this.avatars.sweep())
      if (gone.size) for (const room of this.rooms.values()) if ([...room.members.keys()].some(sid => gone.has(sid))) room.playersDirty = true
    }
    for (const room of this.rooms.values()) {
      if (room.snapshot || room.online) {
        for (const member of room.members.values()) if (member.wantsSnapshot) this.sendSnapshot(room, member)
      }
      if (!room.playersDirty) continue
      room.playersDirty = false
      const all = [...room.members.values()]
      const entry = (m: Member) => {
        const glb = this.avatars.idOfSeat(m.sid)
        return { sid: m.sid, host: m.host, ...m.persona, ...(m.pose || {}), ...(glb ? { glb } : {}), ...(m.switches.ghost ? { ghost: true } : {}), voiceIdentity: m.voiceOn && !m.switches.ghost ? voiceIdOf(m) : null }
      }
      const visible = all.filter(m => !m.switches.ghost).map(entry)
      const hidden = all.length - visible.length
      // The host sees every seat, ghosts flagged. The others see only the visible ones and how many are hidden.
      const forHost = JSON.stringify({ t: 'players', list: all.map(entry) })
      const forOthers = JSON.stringify({ t: 'players', list: visible, ...(hidden ? { hidden } : {}) })
      for (const member of all) {
        if (member.host) member.socket.send(forHost)
        // A ghost sees itself in its own list (its page knows where it stands).
        else if (member.switches.ghost) member.socket.send(JSON.stringify({ t: 'players', list: [...visible, entry(member)], ...(hidden > 1 ? { hidden: hidden - 1 } : {}) }))
        else member.socket.send(forOthers)
      }
    }
  }
}
