'use client'

/**
 * The page's side of a Collab Room (packages/oasis-room-server/COLLAB.md): one WebSocket, the same connection shape
 * as the Colyseus room client, so MultiplayerPresenceLayer draws the people in the room the same way.
 *
 * One way, host to guests (v1): the host's page sends its world, its own edits and its agents' bodies and applies
 * nothing that comes in but people and chat. A guest's page applies the host's world and edits, cleaned again here
 * with the server's own allowlist, and sends only where it stands, its name and body, and chat.
 *
 * A peer (Peer-Join, 18 Dec) is a local Oasis that stays in its own world: it sends where it stands and its agents'
 * cards, and takes in only people and agents. No world, no edits, no numbers and no chat either way: nothing of the
 * room can reach its world, its world chat or its agents (the server holds the same line; this is the second).
 */
import type {
  MultiplayerRoomChatInput,
  MultiplayerRoomConnection,
  MultiplayerRoomInput,
  MultiplayerRoomPlayer,
  MultiplayerRoomProfile,
} from '../multiplayer-room-client'
import type { WorldEventEnvelope } from '../world-commands'
import {
  COLLAB_SWITCHES_DEFAULT, isSafeStaticPath, sanitizeCollabMutation, sanitizeCollabStats, sanitizeCollabSwitches, sanitizeCollabVoice, sanitizeCollabVoiceAllow,
  sanitizeCollabVoiceOff, sanitizeCollabWorld, type CollabStats, type CollabSwitches, type CollabVoiceOffWhy, type CollabVoiceToken,
} from '../../../packages/oasis-room-server/src/collab-sanitize'
import { chunkCollabText, type CollabAgentCard } from './collab-world'
import { isCollabRoomId, type CollabRole, type OnlineEnterPayload } from './collab-session'
import type { OnlineWorldMeta } from './collab-online-types'
import { COLLAB_GLB_ID, clearCollabAvatarAccess, setCollabAvatarAccess, uploadOwnCollabAvatar } from './collab-avatar-client'
import { COLLAB_IMAGE_ID, clearCollabImageAccess, setCollabImageAccess } from './collab-image-client'

export interface CollabHello {
  role: CollabRole
  endpoint: string
  /** Host, first time: the creation secret. */
  secret?: string | null
  /** Join (guest, or host coming back). */
  room?: string | null
  hostToken?: string | null
  /** Guest or peer coming back (a reload, a dropped link): the rejoin token its last welcome gave it. */
  resume?: string | null
  /** Online Oasis v1: enter an Online World (role === 'online'). Never logged or persisted. */
  onlineEnter?: OnlineEnterPayload | null
  me: { name: string; color: string; avatar?: string }
  /** This seat's switches (6A), in the hello so they hold from the first frame. */
  sw?: CollabSwitches | null
}

export interface CollabChat { sid: string; name: string; color: string; text: string; at: number }

/** A pasted picture's line (8B): who sent it and its id on this room's server; the page fetches it from there. */
export interface CollabImageLine { id: string; sid: string; name: string; color: string; w: number; h: number; at: number }

/** One seat of the room as the room server lists it (the host sees every seat, ghosts flagged). */
export interface CollabSeat { sid: string; name: string; color: string; host: boolean; ghost: boolean; voiceIdentity?: string | null }

export interface CollabHandlers {
  onPlayers: (players: MultiplayerRoomPlayer[]) => void
  onChat: (chat: CollabChat) => void
  /** 8B: a picture someone in the room pasted (never for a peer). */
  onImage?: (image: CollabImageLine) => void
  /** 8B: pictures the room no longer has (its ring was full, or their sender was removed): the page drops them. */
  onImagesGone?: (ids: string[]) => void
  /** Guests & Online Worlds: a whole cleaned world from the host/server. */
  onWorld?: (world: Record<string, unknown>) => void
  /** Guests & Online Worlds: one cleaned edit from the room. */
  onMutation?: (mutation: { kind: string; payload: Record<string, unknown> }) => void
  /** Host: a guest is waiting for the world. */
  onNeedWorld?: () => void
  /** Guests: the host's Company Mindcraft numbers, cleaned again (null: the host turned them off). */
  onStats?: (stats: CollabStats | null) => void
  /** Online Oasis v1: world settings or edit permission changed mid-visit. */
  onWorldMeta?: (world: OnlineWorldMeta, canEdit: boolean) => void
  /** Online Oasis v1: server refused a live edit (read-only or over 1.5 MiB). */
  onMutRefused?: (why: 'read-only' | 'too big') => void
  /** Online Oasis v1: Online Missions list changed; refetch GET /collab/missions. */
  onMissionsChanged?: (rev: number) => void
  /** The room ended (the host stopped it, it expired, or the host was gone too long). */
  onEnded: (why: string) => void
  /** The socket dropped without the room ending. */
  onDropped: (code: number) => void
  /** The host rotated the invite: the room's new id (the old link no longer works). Host tabs only. */
  onInvite?: (room: string) => void
  /** The switches the room server now enforces for this seat, when they differ from what this page last sent and
   *  nothing of its own is waiting to go (6A: the page shows the hub's state). */
  onSwitches?: (sw: CollabSwitches) => void
  /** The room's seats besides this page, and how many the room server keeps hidden from it (ghosts; never from the host). */
  onRoster?: (seats: CollabSeat[], hidden: number) => void
  /** 8B voice (host and guests only): this seat's LiveKit token, cleaned (a new one rejoins or moves the room). */
  onVoice?: (token: CollabVoiceToken) => void
  /** 8B voice: the seats that may hear this seat's mic, by their own "who can talk to me". */
  onVoiceAllow?: (sids: string[]) => void
  /** 8B voice: the room server took this seat out of voice (it turned ghost, or no token could be made). */
  onVoiceOff?: (why: CollabVoiceOffWhy) => void
}

export interface CollabConnection extends MultiplayerRoomConnection {
  readonly host: boolean
  readonly online: boolean
  readonly world?: OnlineWorldMeta
  readonly hostToken?: string
  /** Guest or peer: this seat's rejoin token (single use; a new one comes with every welcome). */
  readonly resume?: string
  sendWorldText(text: string): void
  sendAgents(cards: CollabAgentCard[]): void
  /** Host: the Company Mindcraft numbers for the room (null takes them down). */
  sendStats(stats: CollabStats | null): void
  end(): void
  /** This seat's switches (6A); the room server enforces them. */
  sendSwitches(sw: CollabSwitches): void
  /** Host: a new invite link; the old one stops working. */
  rotateInvite(): void
  /** Host: removes a guest or peer seat; the room server closes it and rotates the invite. */
  kick(sid: string): void
  /** Host: takes away the pictures of a seat that has left (the room server refuses it for a seat still in). */
  dropImagesOf(sid: string): void
  /** 8B: the room server offers voice to this seat (never to a peer). */
  readonly voice: boolean
  /** 8B: ask for a voice token (to join or rejoin), or leave voice. Nothing for a peer. */
  sendVoice(on: boolean): void
}

export class CollabDenied extends Error {
  readonly why?: string
  constructor(why?: string) {
    super('collab: the room said no (unknown room, wrong secret, or full)')
    this.why = why
  }
}

export class CollabBusy extends Error {
  constructor() { super('collab: server busy (password queue full), retry shortly') }
}

const AGENT_PREFIX = 'collab-agent:'
const CLIENT_RATE_PER_SECOND = 30
const CLIENT_BURST = 60
/** The room server takes one switches change every 250 ms; the page sends the last state at most this often. */
const SWITCHES_EVERY_MS = 300
const TOKEN = /^[A-Za-z0-9_-]{22}$/
const VOICE_IDENTITY_RE = /^[A-Za-z0-9_-]{1,32}(\.[A-Za-z0-9_-]{1,32})?$/

function sanitizeVoiceAllowEntries(raw: Record<string, unknown>): string[] | null {
  const fromStrict = sanitizeCollabVoiceAllow(raw)
  if (fromStrict) return fromStrict
  const sids = Object.prototype.hasOwnProperty.call(raw, 'sids') ? raw.sids : undefined
  if (!Array.isArray(sids) || sids.length > 16) return null
  const out: string[] = []
  for (const entry of sids) {
    if (typeof entry !== 'string' || !VOICE_IDENTITY_RE.test(entry)) return null
    if (!out.includes(entry)) out.push(entry)
  }
  return out
}

function sanitizeOnlineWorldMeta(raw: unknown): OnlineWorldMeta | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id) return null
  const vis = r.visibility === 'private' || r.visibility === 'unlisted' || r.visibility === 'public' ? r.visibility : 'private'
  return {
    id: r.id.slice(0, 64),
    name: typeof r.name === 'string' ? r.name.slice(0, 64) : 'Online World',
    icon: typeof r.icon === 'string' ? r.icon.slice(0, 8) : '🌍',
    visibility: vis,
    anyoneCanEdit: r.anyoneCanEdit === true,
    pvp: r.pvp === true,
    hasPassword: r.hasPassword === true,
    mine: r.mine === true,
    code: typeof r.code === 'string' && r.code.length <= 12 ? r.code : null,
    live: typeof r.live === 'number' && Number.isFinite(r.live) ? Math.max(0, Math.floor(r.live)) : 0,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
    bytes: typeof r.bytes === 'number' && Number.isFinite(r.bytes) ? Math.max(0, Math.floor(r.bytes)) : 0,
    guessingLocked: r.guessingLocked === true,
  }
}

function sameSwitches(a: CollabSwitches | null, b: CollabSwitches | null): boolean {
  return !!a && !!b && a.ghost === b.ghost && a.talk === b.talk && a.cards === b.cards
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function playerFrom(raw: Record<string, unknown>, id: string, isAgent: boolean): MultiplayerRoomPlayer {
  const p = Array.isArray(raw.p) ? raw.p : []
  const avatar = typeof raw.avatar === 'string' && isSafeStaticPath(raw.avatar) ? raw.avatar : undefined
  const name = typeof raw.name === 'string' ? raw.name.slice(0, 40) : (isAgent ? 'Agent' : 'Guest')
  return {
    sessionId: isAgent ? `${AGENT_PREFIX}${id}` : id,
    playerId: isAgent ? `${AGENT_PREFIX}${id}` : `collab:${id}`,
    displayName: name,
    avatarUrl: avatar,
    ...(!isAgent && typeof raw.glb === 'string' && COLLAB_GLB_ID.test(raw.glb) ? { collabGlb: raw.glb } : {}),
    color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#38bdf8',
    position: [finite(p[0]), finite(p[1]), finite(p[2])],
    yaw: finite(raw.yaw),
    animState: typeof raw.anim === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(raw.anim) ? raw.anim : 'idle',
    updatedAt: Date.now(),
  }
}

/** Opens the socket, says hello, and resolves at the welcome (rejects with CollabDenied, or on a drop before it). */
export function connectToCollabRoom(hello: CollabHello, handlers: CollabHandlers): Promise<CollabConnection> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket
    try { ws = new WebSocket(hello.endpoint) } catch (error) { reject(error); return }
    let welcomed = false
    let denied = false
    let deniedWhy: string | undefined
    let busy = false
    let ended = false
    let sid = ''
    let host = false
    const peer = hello.role === 'peer'
    const isOnline = hello.role === 'online'
    let canEditOnline = false
    let people: Record<string, unknown>[] = []
    let agents: Record<string, unknown>[] = []
    let snap: { v: number; n: number; parts: string[]; got: number } | null = null
    let hidden = 0
    let seat = ''
    let switchesAt = 0
    let switchesTimer: ReturnType<typeof setTimeout> | null = null
    let switchesNext: CollabSwitches | null = null
    /** What the room server holds (or will, once the last send lands): the page never sends it again. */
    let switchesHeld: CollabSwitches | null = null
    let tokens = CLIENT_BURST
    let tokensAt = Date.now()

    const publish = () => {
      const list = people
        .filter(entry => entry.sid !== sid && typeof entry.sid === 'string')
        .map(entry => playerFrom(entry, entry.sid as string, false))
      for (const agent of agents) {
        if (typeof agent.id === 'string') list.push(playerFrom(agent, agent.id, true))
      }
      handlers.onPlayers(list)
      const seats: CollabSeat[] = []
      for (const entry of people) {
        if (typeof entry.sid !== 'string' || entry.sid === sid) continue
        const p = playerFrom(entry, entry.sid, false)
        const hasVoiceField = Object.prototype.hasOwnProperty.call(entry, 'voiceIdentity')
        const voiceIdentity = hasVoiceField
          ? (typeof entry.voiceIdentity === 'string' && VOICE_IDENTITY_RE.test(entry.voiceIdentity) ? entry.voiceIdentity : null)
          : (typeof entry.vid === 'string' && VOICE_IDENTITY_RE.test(entry.vid) ? entry.vid : undefined)
        seats.push({ sid: entry.sid, name: p.displayName, color: p.color, host: entry.host === true, ghost: entry.ghost === true, ...(voiceIdentity !== undefined ? { voiceIdentity } : {}) })
      }
      handlers.onRoster?.(seats, hidden)
    }

    const flushSwitches = () => {
      switchesTimer = null
      if (!switchesNext) return
      const clean = sanitizeCollabSwitches(switchesNext)
      switchesNext = null
      switchesAt = Date.now()
      if (!clean) return
      const full: CollabSwitches = { ...COLLAB_SWITCHES_DEFAULT, ...(switchesHeld || {}), ...clean }
      if (sameSwitches(full, switchesHeld)) return
      switchesHeld = full
      send({ t: 'switches', sw: full })
    }

    /** Spends one message from this page's own budget (under the server's 40/s); optional ones are dropped first. */
    const budget = (optional: boolean): boolean => {
      const now = Date.now()
      tokens = Math.min(CLIENT_BURST, tokens + ((now - tokensAt) / 1000) * CLIENT_RATE_PER_SECOND)
      tokensAt = now
      if (tokens < (optional ? 10 : 1)) return false
      tokens -= 1
      return true
    }

    const send = (message: unknown, optional = false) => {
      if (ws.readyState !== WebSocket.OPEN || !budget(optional)) return
      ws.send(JSON.stringify(message))
    }

    ws.onopen = () => {
      const me = { name: hello.me.name, color: hello.me.color, avatar: hello.me.avatar && isSafeStaticPath(hello.me.avatar) ? hello.me.avatar : '' }
      const swClean = sanitizeCollabSwitches(hello.sw)
      const sw = swClean ? { sw: swClean } : {}
      switchesHeld = { ...COLLAB_SWITCHES_DEFAULT, ...(swClean || {}) }
      // A rejoin token goes only without a host token (the room server never lets one make a host).
      const resume = !hello.hostToken && typeof hello.resume === 'string' && TOKEN.test(hello.resume) ? { resume: hello.resume } : {}
      if (isOnline && hello.onlineEnter) {
        const enter = hello.onlineEnter
        ws.send(JSON.stringify({
          t: 'enter',
          session: enter.session,
          ...(enter.world ? { world: enter.world } : enter.code ? { code: enter.code } : enter.invite ? { invite: enter.invite } : {}),
          ...(enter.password ? { password: enter.password } : {}),
          ...resume,
          me,
          ...sw,
        }))
      } else if (hello.role === 'host' && hello.secret) ws.send(JSON.stringify({ t: 'create', secret: hello.secret, me, ...sw }))
      else if (peer) ws.send(JSON.stringify({ t: 'join', room: hello.room || '', peer: true, ...resume, me, ...sw }))
      else ws.send(JSON.stringify({ t: 'join', room: hello.room || '', ...(hello.hostToken ? { host: hello.hostToken } : resume), me, ...sw }))
    }

    ws.onmessage = event => {
      if (typeof event.data !== 'string') return
      let msg: Record<string, unknown>
      try { msg = JSON.parse(event.data) } catch { return }
      if (!msg || typeof msg !== 'object') return
      switch (msg.t) {
        case 'welcome': {
          welcomed = true
          sid = String(msg.sid || '')
          host = msg.host === true
          const room = String(msg.room || '')
          const hostToken = typeof msg.hostToken === 'string' ? msg.hostToken : undefined
          const resume = !host && typeof msg.resume === 'string' && TOKEN.test(msg.resume) ? msg.resume : undefined
          const worldMeta = isOnline ? sanitizeOnlineWorldMeta(msg.world) ?? undefined : undefined
          canEditOnline = isOnline && msg.canEdit === true
          // 4B: this seat's token for the avatar routes (a header, never a URL), then its own body if it is not a gallery one.
          seat = typeof msg.seat === 'string' ? msg.seat : ''
          setCollabAvatarAccess(hello.endpoint, seat)
          // 8B: pictures go both ways for the host and guests only; a peer takes no chat and no pictures.
          if (!peer) setCollabImageAccess(hello.endpoint, seat)
          void uploadOwnCollabAvatar(hello.me.avatar)
          const voice = !peer && msg.voice === true
          const connection: CollabConnection = {
            host,
            online: isOnline,
            world: worldMeta,
            voice,
            hostToken,
            resume,
            sessionId: sid,
            roomId: room || worldMeta?.id || '',
            get canWrite() { return isOnline ? canEditOnline : false },
            sendInput(input: MultiplayerRoomInput) {
              send({ t: 'pose', p: [finite(input.x), finite(input.y), finite(input.z)], yaw: finite(input.yaw), anim: input.animState || 'idle' }, true)
            },
            sendChat(input: MultiplayerRoomChatInput) {
              if (peer) return
              const text = String(input.text || '').slice(0, 280)
              if (text) send({ t: 'chat', text })
            },
            sendMutation(payload: unknown) {
              if (isOnline ? !canEditOnline : !host) return
              const clean = sanitizeCollabMutation(payload)
              if (clean) send({ t: 'mut', m: clean }, clean.kind === 'stroke_pointed')
            },
            sendCommand(): Promise<WorldEventEnvelope> {
              return Promise.reject(new Error('collab rooms take no world commands'))
            },
            sendProfile(profile: MultiplayerRoomProfile) {
              const avatar = profile.avatarUrl && isSafeStaticPath(profile.avatarUrl) ? profile.avatarUrl : ''
              send({ t: 'me', me: { name: profile.displayName || hello.me.name, color: profile.color || hello.me.color, avatar } })
              void uploadOwnCollabAvatar(profile.avatarUrl)
            },
            sendVitals() { /* no combat in a collab room */ },
            async dispose() {
              ended = true
              clearCollabAvatarAccess(seat)
              clearCollabImageAccess(seat)
              if (switchesTimer) { clearTimeout(switchesTimer); switchesTimer = null }
              try { ws.close(1000, 'bye') } catch { /* already closed */ }
            },
            sendWorldText(text: string) {
              if (isOnline || !host) return
              if (ws.readyState !== WebSocket.OPEN) return
              // A world's chunks go out whole (the server caps worlds, not their chunks, for the host).
              const parts = chunkCollabText(text)
              parts.forEach((d, i) => ws.send(JSON.stringify({ t: 'snap', i, n: parts.length, d })))
            },
            sendAgents(cards: CollabAgentCard[]) {
              if (host || peer || isOnline) send({ t: 'agents', list: cards })
            },
            sendStats(stats: CollabStats | null) {
              if (!host) return
              if (stats === null) { send({ t: 'stats', s: null }); return }
              const clean = sanitizeCollabStats(stats)
              if (clean) send({ t: 'stats', s: clean })
            },
            end() {
              if (host) send({ t: 'end' })
            },
            sendSwitches(sw: CollabSwitches) {
              // The last state always goes, at most one every SWITCHES_EVERY_MS. One the room server already holds
              // (its own echo, adopted by the page) is not sent again, and cancels a change still waiting here.
              if (sameSwitches(sanitizeCollabSwitches(sw) as CollabSwitches | null, switchesHeld)) { switchesNext = null; return }
              switchesNext = sw
              if (switchesTimer) return
              const wait = switchesAt + SWITCHES_EVERY_MS - Date.now()
              if (wait <= 0) flushSwitches()
              else switchesTimer = setTimeout(flushSwitches, wait)
            },
            rotateInvite() {
              if (host) send({ t: 'rotate' })
            },
            kick(target: string) {
              if (host && typeof target === 'string' && target && target !== sid) send({ t: 'kick', sid: target })
            },
            dropImagesOf(target: string) {
              if (host && typeof target === 'string' && target && target.length <= 64 && target !== sid) send({ t: 'drop-images', sid: target })
            },
            sendVoice(on: boolean) {
              if (voice && !ended) send({ t: 'voice', on: on === true })
            },
          }
          resolve(connection)
          return
        }
        case 'denied':
          denied = true
          deniedWhy = typeof msg.why === 'string' ? msg.why : undefined
          return
        case 'busy':
          busy = true
          return
        case 'players':
          people = Array.isArray(msg.list) ? msg.list.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : []
          hidden = Math.max(0, Math.min(99, Math.floor(finite(msg.hidden))))
          publish()
          return
        case 'left':
          people = people.filter(entry => entry.sid !== msg.sid)
          publish()
          return
        case 'agents':
          agents = Array.isArray(msg.list) ? msg.list.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : []
          publish()
          return
        case 'chat': {
          if (peer) return
          const text = typeof msg.text === 'string' ? msg.text.slice(0, 280) : ''
          if (!text) return
          handlers.onChat({
            sid: String(msg.from || ''),
            name: typeof msg.name === 'string' ? msg.name.slice(0, 40) : 'Guest',
            color: typeof msg.color === 'string' && /^#[0-9a-f]{6}$/i.test(msg.color) ? msg.color : '#38bdf8',
            text,
            at: finite(msg.at, Date.now()),
          })
          return
        }
        case 'image': {
          if (peer || !welcomed) return
          const id = typeof msg.id === 'string' && COLLAB_IMAGE_ID.test(msg.id) ? msg.id : ''
          const w = finite(msg.w), h = finite(msg.h)
          if (!id || !Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 1600 || h > 1600) return
          handlers.onImage?.({
            id,
            sid: String(msg.from || '').slice(0, 64),
            name: typeof msg.name === 'string' ? msg.name.slice(0, 40) : 'Guest',
            color: typeof msg.color === 'string' && /^#[0-9a-f]{6}$/i.test(msg.color) ? msg.color : '#38bdf8',
            w,
            h,
            at: finite(msg.at, Date.now()),
          })
          return
        }
        case 'images-gone': {
          if (peer || !Array.isArray(msg.ids)) return
          const ids = msg.ids.filter((x): x is string => typeof x === 'string' && COLLAB_IMAGE_ID.test(x)).slice(0, 4096)
          if (ids.length) handlers.onImagesGone?.(ids)
          return
        }
        case 'stats': {
          if (host || peer) return
          if (msg.s === null) { handlers.onStats?.(null); return }
          const clean = sanitizeCollabStats(msg.s)
          if (clean) handlers.onStats?.(clean)
          return
        }
        case 'need-snap':
          if (host && !isOnline) handlers.onNeedWorld?.()
          return
        case 'snap-reset':
          if (isOnline) snap = null
          return
        case 'snap': {
          if ((host && !isOnline) || peer) return
          const v = finite(msg.v), i = finite(msg.i, -1), n = finite(msg.n)
          if (!Number.isInteger(n) || n < 1 || n > 80 || !Number.isInteger(i) || i < 0 || i >= n || typeof msg.d !== 'string') return
          if (!snap || snap.v !== v || snap.n !== n) snap = { v, n, parts: new Array(n).fill(''), got: 0 }
          if (!snap.parts[i]) snap.got += 1
          snap.parts[i] = msg.d
          if (snap.got < snap.n) return
          const whole = snap.parts.join('')
          snap = null
          let parsed: unknown
          try { parsed = JSON.parse(whole) } catch { return }
          const world = sanitizeCollabWorld(parsed)
          if (world) handlers.onWorld?.(world)
          return
        }
        case 'mut': {
          // For legacy local-share rooms, host applies nothing; for Online Worlds, server is truth and relays edits.
          if ((host && !isOnline) || peer) return
          const clean = sanitizeCollabMutation(msg.m)
          if (clean) handlers.onMutation?.(clean)
          return
        }
        case 'world': {
          if (!isOnline || !welcomed || ended) return
          const worldMeta = sanitizeOnlineWorldMeta(msg.world)
          if (!worldMeta) return
          canEditOnline = msg.canEdit === true
          handlers.onWorldMeta?.(worldMeta, canEditOnline)
          return
        }
        case 'mut-refused': {
          if (!isOnline || !welcomed || ended) return
          const why = msg.why === 'too big' ? 'too big' : 'read-only'
          handlers.onMutRefused?.(why)
          return
        }
        case 'missions-changed': {
          if (!isOnline || !welcomed || ended) return
          handlers.onMissionsChanged?.(finite(msg.rev, 0))
          return
        }
        case 'voice': {
          // A peer never holds voice; nothing counts before the welcome or after the room ended.
          if (peer || !welcomed || ended) return
          const clean = sanitizeCollabVoice(msg)
          if (clean) handlers.onVoice?.(clean)
          return
        }
        case 'voice-allow': {
          if (peer || !welcomed || ended) return
          const sids = sanitizeVoiceAllowEntries(msg)
          if (sids) handlers.onVoiceAllow?.(sids)
          return
        }
        case 'voice-off':
          if (peer || !welcomed || ended) return
          handlers.onVoiceOff?.(sanitizeCollabVoiceOff(msg))
          return
        case 'invite':
          if (welcomed && host && isCollabRoomId(msg.room)) handlers.onInvite?.(msg.room)
          return
        case 'switches': {
          // The hub's echo: what it enforces now. Taken only when nothing of this page's own is waiting to go.
          if (!welcomed || ended) return
          const clean = sanitizeCollabSwitches(msg.sw)
          if (!clean || clean.ghost === undefined || clean.talk === undefined || clean.cards === undefined) return
          const sw = clean as CollabSwitches
          if (switchesNext || switchesTimer) return
          if (sameSwitches(sw, switchesHeld)) return
          switchesHeld = sw
          handlers.onSwitches?.(sw)
          return
        }
        case 'ended':
          ended = true
          handlers.onEnded(typeof msg.why === 'string' ? msg.why : 'ended')
          return
        case 'kicked':
          if (!welcomed || ended) return
          ended = true
          handlers.onEnded('kicked')
          return
      }
    }

    ws.onclose = event => {
      if (!welcomed) {
        if (busy || event.code === 4503) {
          reject(new CollabBusy())
          return
        }
        reject(denied || event.code === 4403 ? new CollabDenied(deniedWhy) : new Error(`collab: closed before welcome (${event.code})`))
        return
      }
      if (switchesTimer) { clearTimeout(switchesTimer); switchesTimer = null }
      clearCollabAvatarAccess(seat)
      clearCollabImageAccess(seat)
      if (ended || event.code === 4410) return
      if (event.code === 4409) {
        // Removed by the host (its 'kicked' line may not have arrived first): never dial back in.
        ended = true
        handlers.onEnded('kicked')
        return
      }
      if (event.code === 4411) {
        // This seat came back in another tab (or a reload's new link): this one stops, and never dials back in.
        ended = true
        handlers.onEnded('elsewhere')
        return
      }
      handlers.onDropped(event.code)
    }
    ws.onerror = () => { /* onclose follows */ }
  })
}

export function isCollabAgentSession(sessionId: string): boolean {
  return sessionId.startsWith(AGENT_PREFIX)
}
