/**
 * The Collab Room (IMPLOA hackathon "Go Online", 18 Dec): a local Oasis shares one world with guests who open an invite
 * link. Rooms live in memory only; nothing here reads a file, opens a database or makes a request.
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
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { CollabSocket, CollabSocketHandlers } from './collab-ws.js'
import { sanitizeCollabMutation, sanitizeCollabWorld, sanitizePersona, type CollabPersona } from './collab-sanitize.js'

/** A guest with more than this still unsent gets the next world later (see sendSnapshot). */
const SNAPSHOT_BACKLOG_BYTES = 256 * 1024
/** A host starts at most one world this often. */
const SNAPSHOT_MIN_GAP_MS = 1000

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
  chatChars: 280,
  playersHz: 10,
}
export type CollabOptions = typeof COLLAB_DEFAULTS & { createSecret: string }

interface Member {
  sid: string
  socket: CollabSocket
  host: boolean
  persona: CollabPersona
  pose: { p: [number, number, number]; yaw: number; anim: string } | null
  tokens: number
  tokensAt: number
  overSince: number
  snapParts: string[] | null
  snapCount: number
  snapStartedAt: number
  wantsSnapshot: boolean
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
  agents: unknown[]
  playersDirty: boolean
}

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest()
const roomKey = (id: string) => sha256(id).toString('hex')
const token16 = () => randomBytes(16).toString('base64url')
const TOKEN = /^[A-Za-z0-9_-]{22}$/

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
  private ticker: ReturnType<typeof setInterval>
  private now: () => number

  constructor(options: Partial<CollabOptions> & { createSecret: string }, now: () => number = Date.now) {
    this.options = { ...COLLAB_DEFAULTS, ...options }
    this.now = now
    this.ticker = setInterval(() => this.tick(), Math.round(1000 / this.options.playersHz))
    this.ticker.unref?.()
  }

  stop(): void {
    clearInterval(this.ticker)
    for (const room of [...this.rooms.values()]) this.endRoom(room, 'stopped')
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

    const deny = () => {
      const slow = this.recent(this.failedHellos, ip, 600_000).length >= this.options.failedHellosPerIp10Min
      this.noteFailedHello(ip)
      const answer = () => {
        if (socket.closed) return
        socket.send(JSON.stringify({ t: 'denied' }))
        socket.close(4403, 'denied')
      }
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
            const joined = this.hello(socket, msg)
            if (!joined) { deny(); return }
            member = joined.member
            room = joined.room
          })
          return
        }
        if (!member || !room) return // a message before the hello was answered: dropped
        // A host's world chunks have their own cap (one world a second, 80 chunks, 1.5 MB), not the message rate:
        // one world is dozens of chunks at once.
        if (!(member.host && msg.t === 'snap') && !this.allowMessage(member)) return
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
    if (typeof msg.room !== 'string' || !TOKEN.test(msg.room)) return null
    const room = this.rooms.get(roomKey(msg.room))
    const hostGiven = msg.host !== undefined
    // The host token is checked against a digest even when the room is unknown, so both paths do the same work.
    const hostOk = hostGiven && typeof msg.host === 'string' && TOKEN.test(msg.host)
      && timingSafeEqual(sha256(msg.host), room ? room.hostDigest : sha256('no room here'))
    if (!room) return null
    if (hostGiven && !hostOk) return null
    if (room.members.size >= this.options.maxPeople) return null
    const member = this.addMember(room, socket, hostOk, msg.me)
    socket.send(JSON.stringify({ t: 'welcome', room: room.id, sid: member.sid, host: member.host }))
    this.sendSnapshot(room, member)
    if (room.agents.length) socket.send(JSON.stringify({ t: 'agents', list: room.agents }))
    if (!member.host) this.askHostForSnapshot(room, member)
    return { room, member }
  }

  private create(socket: CollabSocket, msg: Record<string, unknown>): { room: Room; member: Member } | null {
    if (!sameSecret(msg.secret, this.options.createSecret)) return null
    const creates = this.recent(this.creates, socket.ip, 3_600_000)
    if (creates.length >= this.options.createsPerIpHour) return null
    this.sweep()
    if (this.rooms.size >= this.options.maxRooms) return null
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
      playersDirty: true,
    }
    this.rooms.set(room.key, room)
    const member = this.addMember(room, socket, true, msg.me)
    socket.send(JSON.stringify({ t: 'welcome', room: id, sid: member.sid, host: true, hostToken }))
    return { room, member }
  }

  private addMember(room: Room, socket: CollabSocket, host: boolean, me: unknown): Member {
    const sid = randomBytes(6).toString('base64url')
    const member: Member = {
      sid,
      socket,
      host,
      persona: sanitizePersona(me, host ? 'Host' : 'Guest'),
      pose: null,
      tokens: this.options.rateBurst,
      tokensAt: this.now(),
      overSince: 0,
      snapParts: null,
      snapCount: 0,
      snapStartedAt: 0,
      wantsSnapshot: !host,
    }
    room.members.set(sid, member)
    if (host) room.hostLeftAt = null
    room.playersDirty = true
    return member
  }

  private leave(room: Room, member: Member): void {
    room.members.delete(member.sid)
    room.playersDirty = true
    if (member.host && ![...room.members.values()].some(m => m.host)) room.hostLeftAt = this.now()
    this.broadcast(room, { t: 'left', sid: member.sid })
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
      case 'me':
        member.persona = sanitizePersona(msg.me, member.persona.name)
        room.playersDirty = true
        return
      case 'chat': {
        const text = typeof msg.text === 'string' ? msg.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, this.options.chatChars) : ''
        if (!text) return
        this.broadcast(room, { t: 'chat', from: member.sid, name: member.persona.name, color: member.persona.color, text, at: this.now() })
        return
      }
      case 'mut': {
        // v1: guests walk, wave and chat only. Nothing a guest sends can change the world.
        if (!member.host) return
        const m = sanitizeCollabMutation(msg.m)
        if (!m) return
        this.broadcast(room, { t: 'mut', from: member.sid, m }, member)
        return
      }
      case 'snap':
        if (member.host) this.takeSnapshotPart(room, member, msg)
        return
      case 'agents':
        if (member.host) this.setAgents(room, msg.list)
        return
      case 'say': {
        if (!member.host) return
        const agent = sanitizePersona(msg.agent, 'Agent')
        const text = typeof msg.text === 'string' ? msg.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, 1000) : ''
        if (text) this.broadcast(room, { t: 'chat', from: 'agent', name: agent.name, color: agent.color, text, at: this.now() })
        return
      }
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
      if (!other.host) this.sendSnapshot(room, other)
    }
  }

  private sendSnapshot(room: Room, member: Member): void {
    if (!room.snapshot || member.host) return
    // A slow guest still taking an earlier world waits (the 10 Hz tick retries) and then gets only the newest one,
    // so two worlds never pile up past the socket's 2 MB send buffer.
    if (member.socket.buffered > SNAPSHOT_BACKLOG_BYTES) { member.wantsSnapshot = true; return }
    const size = this.options.snapshotChunkChars
    const n = Math.max(1, Math.ceil(room.snapshot.length / size))
    for (let i = 0; i < n; i++) {
      member.socket.send(JSON.stringify({ t: 'snap', v: room.snapshotVersion, i, n, d: room.snapshot.slice(i * size, (i + 1) * size) }))
    }
    member.wantsSnapshot = false
  }

  private askHostForSnapshot(room: Room, member: Member): void {
    member.wantsSnapshot = true
    for (const other of room.members.values()) if (other.host) other.socket.send(JSON.stringify({ t: 'need-snap' }))
  }

  private setAgents(room: Room, raw: unknown): void {
    if (!Array.isArray(raw)) return
    const list = raw.slice(0, this.options.maxAgents).map((entry, index) => {
      const r = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {}
      const persona = sanitizePersona(r, `Agent ${index + 1}`)
      const p = Array.isArray(r.p) ? r.p : []
      return {
        id: `a${index}`,
        ...persona,
        p: [finiteOr(p[0], 0, 5000), finiteOr(p[1], 0, 5000), finiteOr(p[2], 0, 5000)],
        yaw: finiteOr(r.yaw, 0, 1000),
      }
    })
    room.agents = list
    this.broadcast(room, { t: 'agents', list })
  }

  private broadcast(room: Room, message: unknown, except?: Member): void {
    const text = JSON.stringify(message)
    for (const member of room.members.values()) {
      if (member !== except) member.socket.send(text)
    }
  }

  private endRoom(room: Room, why: string): void {
    this.rooms.delete(room.key)
    const text = JSON.stringify({ t: 'ended', why })
    for (const member of [...room.members.values()]) {
      member.socket.send(text)
      member.socket.close(4410, 'ended')
    }
    room.members.clear()
  }

  private sweep(): void {
    const now = this.now()
    for (const room of [...this.rooms.values()]) {
      if (now - room.createdAt > this.options.roomLifetimeMs) this.endRoom(room, 'expired')
      else if (room.hostLeftAt !== null && now - room.hostLeftAt > this.options.hostAbsentMs) this.endRoom(room, 'host-gone')
    }
  }

  private tick(): void {
    this.sweep()
    for (const room of this.rooms.values()) {
      if (room.snapshot) {
        for (const member of room.members.values()) if (member.wantsSnapshot) this.sendSnapshot(room, member)
      }
      if (!room.playersDirty) continue
      room.playersDirty = false
      const list = [...room.members.values()].map(m => ({ sid: m.sid, host: m.host, ...m.persona, ...(m.pose || {}) }))
      this.broadcast(room, { t: 'players', list })
    }
  }
}
