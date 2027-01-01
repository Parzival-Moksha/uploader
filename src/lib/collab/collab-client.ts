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
  sanitizeCollabCanTalk, sanitizeCollabVoiceRefused, sanitizeCollabVoiceSeat, type CollabVoiceSeatFields, type CollabVoiceRefusedWhy,
  sanitizeCollabVoiceOff, sanitizeCollabWorld, type CollabStats, type CollabSwitches, type CollabVoiceOffWhy, type CollabVoiceToken,
} from '../../../packages/oasis-room-server/src/collab-sanitize'
import { sanitizeChatDisplayText } from '../world-chat'
import { chunkCollabText, type CollabAgentCard } from './collab-world'
import { isCollabRoomId, type CollabRole, type OnlineEnterPayload } from './collab-session'
import { ONLINE_SPEAK, ONLINE_VOICE, type OnlineSpeak, type OnlineVoice, type OnlineWorldMeta } from './collab-online-types'
import { COLLAB_GLB_ID, clearCollabAvatarAccess, isShippedGalleryAvatar, setCollabAvatarAccess, uploadOwnCollabAvatar } from './collab-avatar-client'
import { COLLAB_IMAGE_ID, clearCollabImageAccess, setCollabImageAccess } from './collab-image-client'
import { withoutOwnFiles, withPlainNames } from './own-files'
import { startOnlineCombat, type OnlineCombat } from './collab-combat'
import { cleanRoomMutation, cleanRoomWorld, closeOnlineModels, openOnlineModels, restOnlineModels } from './online-world-models'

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
  /** With onlineEnter: the session in it is a visitor's pass. */
  visitor?: boolean
  me: { name: string; color: string; avatar?: string }
  /** This seat's switches (6A), in the hello so they hold from the first frame. */
  sw?: CollabSwitches | null
}

export interface CollabChat { sid: string; name: string; color: string; text: string; at: number }

/** A pasted picture's line (8B): who sent it and its id on this room's server; the page fetches it from there. */
export interface CollabImageLine { id: string; sid: string; name: string; color: string; w: number; h: number; at: number }

/** One seat of the room as the room server lists it (the host sees every seat, ghosts flagged). */
export interface CollabSeat extends CollabVoiceSeatFields { sid: string; name: string; color: string; host: boolean; ghost: boolean; role?: 'installed' | 'visitor'; invited?: boolean; dm?: boolean }

export interface CollabHandlers {
  onPlayers: (players: MultiplayerRoomPlayer[]) => void
  onChat: (chat: CollabChat) => void
  onDirect?: (event: DirectEvent) => void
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
  onWorldMeta?: (world: OnlineWorldMeta, canEdit: boolean, canSpeak: boolean) => void
  /** Online Worlds: a line of this person was not passed on: the owner's rule, or too many at once. */
  onChatRefused?: (why: 'world' | 'slow') => void
  /** Online Worlds: something placed here names a file of this PC, and went out without it. */
  onKeptHere?: () => void
  /** Visitor: the room server has taken the renewed pass. */
  onPass?: () => void
  /** Online Oasis v1: server refused a live edit (read-only or over 1.5 MiB). */
  onMutRefused?: (why: 'read-only' | 'too big') => void
  /** Online Oasis v1: Online Missions list changed; refetch GET /collab/missions. */
  onMissionsChanged?: (rev: number) => void
  /** Online Worlds: the 24-body room cap trimmed this seat's agent list to `max`. */
  onAgentsCap?: (max: number, roomMax: number) => void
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
  onVoiceWake?: () => void
  onVoiceRefused?: (why: CollabVoiceRefusedWhy) => void
  onVoice?: (token: CollabVoiceToken) => void
  /** 8B voice: the seats that may hear this seat's mic, by their own "who can talk to me". */
  onVoiceAllow?: (sids: string[]) => void
  /** 8B voice: the room server took this seat out of voice (it turned ghost, or no token could be made). */
  onVoiceOff?: (why: CollabVoiceOffWhy) => void
}

export type DirectMode = 'free' | 'ask'
export const DIRECT_REFUSALS = {
  old: 'Their Oasis is too old for private messages.',
  world: 'This world limits who can write.',
  slow: 'Too many messages. Try again in a few seconds.',
  closed: 'This person is not accepting messages.',
  gone: 'This person is no longer here.',
  hidden: 'Show yourself before sending a message.',
  ask: 'This person has not allowed private messages from you yet.',
}
export type DirectEvent =
  | { t: 'dm'; from: string; to: string; text: string }
  | { t: 'dm-ask'; from: string }
  | { t: 'dm-open'; with: string }
  | { t: 'dm-muted'; list: string[] }
  | { t: 'dm-refused'; to: string; why: keyof typeof DIRECT_REFUSALS }
type DirectRequest =
  | { t: 'dm'; to: string; text: string }
  | { t: 'dm-ask'; to: string }
  | { t: 'dm-allow'; who: string; allow: boolean }

export interface CollabConnection extends MultiplayerRoomConnection {
  readonly host: boolean
  readonly online: boolean
  readonly dm?: DirectMode
  sendDirect?(request: DirectRequest): boolean
  readonly world?: OnlineWorldMeta
  /** Online Worlds: may this person write (false only when the server says so). */
  readonly canSpeak: boolean
  readonly canTalk: boolean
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
  sendVoiceWake(): void
  sendVoiceReady(): void
  /** Visitor: the renewed pass, in its first use. */
  sendPass(session: string): void
}

export class CollabDenied extends Error {
  readonly why?: string
  readonly retryAfterSec?: number
  constructor(why?: string, retryAfterSec?: number) {
    super('collab: the room said no (unknown room, wrong secret, or full)')
    this.why = why
    this.retryAfterSec = retryAfterSec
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
/** The world's card as the room sends it. What is left out here is unknown to the page: a field goes in with its server. */
export function sanitizeOnlineWorldMeta(raw: unknown): OnlineWorldMeta | null {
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
    visitorVoice: r.visitorVoice === true,
    ...((ONLINE_SPEAK as readonly unknown[]).includes(r.speak) ? { speak: r.speak as OnlineSpeak } : {}),
    ...((ONLINE_VOICE as readonly unknown[]).includes(r.voice) ? { voice: r.voice as OnlineVoice } : {}),
    hasPassword: r.hasPassword === true,
    mine: r.mine === true,
    code: typeof r.code === 'string' && r.code.length <= 12 ? r.code : null,
    live: typeof r.live === 'number' && Number.isFinite(r.live) ? Math.max(0, Math.floor(r.live)) : 0,
    createdAt: typeof r.createdAt === 'number' && Number.isFinite(r.createdAt) ? r.createdAt : 0,
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
    bytes: typeof r.bytes === 'number' && Number.isFinite(r.bytes) ? Math.max(0, Math.floor(r.bytes)) : 0,
    guessingLocked: r.guessingLocked === true,
    ...(Number.isSafeInteger(r.settingsRev) ? { settingsRev: r.settingsRev as number } : {}),
  }
}

/** Takes the files of this PC out of an edit for an Online World. True when there were any. */
function keepOwnFilesHere(m: { kind: string; payload: Record<string, unknown> }): boolean {
  const before = JSON.stringify(m.payload)
  if (m.kind === 'object_added') m.payload = (withPlainNames([m.payload]) as Record<string, unknown>[])[0]
  else if (m.kind === 'object_updated' && m.payload.updates) m.payload = { ...m.payload, updates: (withPlainNames([m.payload.updates]) as unknown[])[0] }
  withoutOwnFiles(m.payload)
  return JSON.stringify(m.payload) !== before
}

function sameSwitches(a: CollabSwitches | null, b: CollabSwitches | null): boolean {
  return !!a && !!b && a.ghost === b.ghost && a.talk === b.talk && a.cards === b.cards
}

function finite(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function playerFrom(raw: Record<string, unknown>, id: string, isAgent: boolean, ownerFallback?: string): MultiplayerRoomPlayer {
  const p = Array.isArray(raw.p) ? raw.p : []
  const avatar = typeof raw.avatar === 'string' && isSafeStaticPath(raw.avatar) ? raw.avatar : undefined
  const name = typeof raw.name === 'string' ? raw.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40) : ''
  const ownerSid = isAgent && typeof raw.ownerSid === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.ownerSid) ? raw.ownerSid : undefined
  const rawOwnerName = isAgent && typeof raw.ownerName === 'string'
    ? raw.ownerName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40)
    : ''
  const ownerName = isAgent ? (rawOwnerName || ownerFallback || undefined) : undefined
  return {
    sessionId: isAgent ? `${AGENT_PREFIX}${id}` : id,
    playerId: isAgent ? `${AGENT_PREFIX}${id}` : `collab:${id}`,
    displayName: name || (isAgent ? 'Agent' : 'Guest'),
    avatarUrl: avatar,
    ...(!isAgent && typeof raw.glb === 'string' && COLLAB_GLB_ID.test(raw.glb) ? { collabGlb: raw.glb } : {}),
    color: typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#38bdf8',
    position: [finite(p[0]), finite(p[1]), finite(p[2])],
    yaw: finite(raw.yaw),
    animState: typeof raw.anim === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(raw.anim) ? raw.anim : 'idle',
    updatedAt: Date.now(),
    ...(!isAgent && (raw.role === 'visitor' || raw.role === 'installed') ? { role: raw.role } : {}),
    ...(isAgent ? { isAgent: true, ...(ownerSid ? { agentOwnerSid: ownerSid } : {}), ...(ownerName ? { agentOwnerName: ownerName } : {}) } : {}),
  }
}

/** Opens the socket, says hello, and resolves at the welcome (rejects with CollabDenied, or on a drop before it). */
export function connectToCollabRoom(hello: CollabHello, handlers: CollabHandlers): Promise<CollabConnection> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket
    try { ws = new WebSocket(hello.endpoint) } catch (error) { reject(error); return }
    let welcomed = false
    let voiceOffered = false
    let voiceRoom: string | undefined
    let canTalk = false
    let denied = false
    let deniedWhy: string | undefined
    let deniedFor: number | undefined
    let busy = false
    let ended = false
    let sid = ''
    let host = false
    const peer = hello.role === 'peer'
    const isOnline = hello.role === 'online'
    const visitor = isOnline && hello.visitor === true
    let canEditOnline = false
    /** Fights: an Online World whose server knows them (its welcome says so). */
    let combat: OnlineCombat | null = null
    const endCombat = () => { combat?.stop(); combat = null }
    let dm: DirectMode | undefined
    const directMode = (mode: unknown) => isOnline && (mode === 'free' || mode === 'ask') ? mode : undefined
    const otherSeat = (who: unknown): who is string => typeof who === 'string' && who !== sid
      && /^[A-Za-z0-9_-]{1,64}$/.test(who)
      && people.some(p => p.sid === who && !p.ghost && (p.role === 'visitor' || p.role === 'installed'))
    let people: Record<string, unknown>[] = []
    let agents: Record<string, unknown>[] = []
    let snap: { v: number; n: number; parts: string[]; got: number } | null = null
    let hidden = 0
    let seat = ''
    let switchesAt = 0
    let switchesTimer: ReturnType<typeof setTimeout> | null = null
    let profileTimer: ReturnType<typeof setTimeout> | null = null
    let switchesNext: CollabSwitches | null = null
    /** What the room server holds (or will, once the last send lands): the page never sends it again. */
    let switchesHeld: CollabSwitches | null = null
    let tokens = CLIENT_BURST
    let tokensAt = Date.now()
    let currentName = hello.me.name
    let currentColor = hello.me.color
    let currentAvatar = hello.me.avatar && isSafeStaticPath(hello.me.avatar) ? hello.me.avatar : ''
    let sentName = currentName
    let sentColor = currentColor
    let sentAvatar = currentAvatar
    let pendingAvatarUpload: string | null = null

    const publish = () => {
      const list = people
        .filter(entry => entry.sid !== sid && typeof entry.sid === 'string')
        .map(entry => playerFrom(entry, entry.sid as string, false))
      const ownerNames = new Map<string, string>()
      for (const entry of people) {
        if (typeof entry.sid === 'string' && typeof entry.name === 'string') {
          const clean = entry.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40)
          if (clean) ownerNames.set(entry.sid, clean)
        }
      }
      for (const agent of agents) {
        if (typeof agent.id === 'string') {
          const fallback = typeof agent.ownerSid === 'string' ? ownerNames.get(agent.ownerSid) : undefined
          list.push(playerFrom(agent, agent.id, true, fallback))
        }
      }
      handlers.onPlayers(list)
      const seats: CollabSeat[] = []
      for (const entry of people) {
        if (typeof entry.sid !== 'string' || entry.sid === sid) continue
        const p = playerFrom(entry, entry.sid, false)
        const role = isOnline && (entry.role === 'visitor' || entry.role === 'installed') ? entry.role : undefined
        seats.push({
          ...(role ? { role, invited: entry.invited === true, dm: entry.dm === true } : {}),
          sid: entry.sid, name: p.displayName, color: p.color, host: entry.host === true, ghost: entry.ghost === true,
          ...sanitizeCollabVoiceSeat(entry, entry.sid),
        })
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

    const send = (message: unknown, optional = false): boolean => {
      if (ws.readyState !== WebSocket.OPEN || !budget(optional)) return false
      ws.send(JSON.stringify(message))
      return true
    }

    // The local send budget can run out just as a wake arrives. Coalesce
    // unsent control frames only. Never retry a request that reached the wire.
    type VoiceFrame = { t: 'voice'; on: boolean } | { t: 'voice-ready' | 'voice-wake' }
    const pendingVoice = new Map<string, VoiceFrame>()
    let voiceTimer: ReturnType<typeof setTimeout> | undefined
    const resetVoiceQueue = () => {
      clearTimeout(voiceTimer)
      voiceTimer = undefined
      pendingVoice.clear()
    }
    const flushVoice = () => {
      voiceTimer = undefined
      if (ended || ws.readyState !== WebSocket.OPEN) return resetVoiceQueue()
      for (const [key, frame] of pendingVoice) {
        if (frame.t === 'voice-wake' && !canTalk) { pendingVoice.delete(key); continue }
        if (!send(frame)) {
          voiceTimer = setTimeout(flushVoice, 50)
          return
        }
        pendingVoice.delete(key)
      }
    }
    const queueVoice = (frame: VoiceFrame) => {
      if (frame.t === 'voice' && !frame.on) resetVoiceQueue()
      pendingVoice.set(frame.t, frame)
      if (!voiceTimer) flushVoice()
    }

    const flushProfile = () => {
      profileTimer = null
      if (ended || ws.readyState !== WebSocket.OPEN) return
      const needsSend = currentName !== sentName || currentColor !== sentColor || currentAvatar !== sentAvatar
      if (!needsSend) {
        if (pendingAvatarUpload !== null) {
          const upload = pendingAvatarUpload
          pendingAvatarUpload = null
          void uploadOwnCollabAvatar(upload)
        }
        return
      }
      if (send({ t: 'me', me: { name: currentName, color: currentColor, avatar: currentAvatar } })) {
        sentName = currentName
        sentColor = currentColor
        sentAvatar = currentAvatar
        if (pendingAvatarUpload !== null) {
          const upload = pendingAvatarUpload
          pendingAvatarUpload = null
          void uploadOwnCollabAvatar(upload)
        }
        return
      }
      if (!ended && ws.readyState === WebSocket.OPEN && !profileTimer) {
        profileTimer = setTimeout(flushProfile, 50)
      }
    }

    ws.onopen = () => {
      const me = { name: currentName, color: currentColor, avatar: currentAvatar }
      sentName = currentName
      sentColor = currentColor
      sentAvatar = currentAvatar
      const swClean = sanitizeCollabSwitches(hello.sw)
      const sw = swClean ? { sw: swClean } : {}
      switchesHeld = { ...COLLAB_SWITCHES_DEFAULT, ...(swClean || {}) }
      // A rejoin token goes only without a host token (the room server never lets one make a host).
      const resume = !hello.hostToken && typeof hello.resume === 'string' && TOKEN.test(hello.resume) ? { resume: hello.resume } : {}
      if (isOnline && hello.onlineEnter) {
        const enter = hello.onlineEnter
        ws.send(JSON.stringify({
          t: 'enter', dm: true,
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
          if (welcomed || ended) return
          welcomed = true
          dm = directMode(msg.dm)
          sid = String(msg.sid || '')
          host = msg.host === true
          const room = String(msg.room || '')
          const hostToken = typeof msg.hostToken === 'string' ? msg.hostToken : undefined
          const resume = !host && typeof msg.resume === 'string' && TOKEN.test(msg.resume) ? msg.resume : undefined
          const worldMeta = isOnline ? sanitizeOnlineWorldMeta(msg.world) ?? undefined : undefined
          canEditOnline = isOnline && msg.canEdit === true
          if (worldMeta && sid && msg.combat === true) {
            combat = startOnlineCombat(sid, (message, optional) => { if (!ended) send(message, optional) })
            combat.setPvp(worldMeta.pvp === true)
          }
          // 4B: this seat's token for the avatar routes (a header, never a URL), then its own body if it is not a gallery one.
          seat = typeof msg.seat === 'string' ? msg.seat : ''
          setCollabAvatarAccess(hello.endpoint, seat)
          // 8B: pictures go both ways for legacy host and guests only; peers and Online Worlds (text-only v1) take no pictures.
          if (!peer && !isOnline) setCollabImageAccess(hello.endpoint, seat)
          // Slice 3B: this seat may fetch this world's own models, until it ends.
          if (worldMeta) openOnlineModels(hello.endpoint, seat, worldMeta.id)
          if (!visitor) void uploadOwnCollabAvatar(currentAvatar)
          const voice = !peer && msg.voice === true
          voiceOffered = voice
          canTalk = voice && sanitizeCollabCanTalk(msg)
          const connection: CollabConnection = {
            host,
            online: isOnline,
            get dm() { return dm },
            sendDirect(request) {
              if (!dm || ended || !welcomed || !sid) return false
              if (request.t === 'dm-allow') {
                return otherSeat(request.who) && send({ t: 'dm-allow', who: request.who, allow: request.allow === true })
              }
              if (!otherSeat(request.to) || !people.some(p => p.sid === request.to && p.dm === true)) return false
              if (request.t === 'dm-ask') return send({ t: 'dm-ask', to: request.to })
              const text = sanitizeChatDisplayText(request.text, 280)
              return !!text && send({ t: 'dm', to: request.to, text })
            },
            world: worldMeta,
            canSpeak: msg.canSpeak !== false,
            get canTalk() { return canTalk },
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
              // Nobody else has the files of this PC, and their paths and names are private (as on import).
              if (clean && isOnline && keepOwnFilesHere(clean) && clean.kind === 'object_added') handlers.onKeptHere?.()
              if (clean) send({ t: 'mut', m: clean }, clean.kind === 'stroke_pointed' || (clean.kind === 'object_grab' && (clean.payload as { active?: boolean })?.active === true))
            },
            sendCommand(): Promise<WorldEventEnvelope> {
              return Promise.reject(new Error('collab rooms take no world commands'))
            },
            sendProfile(profile: MultiplayerRoomProfile) {
              const hasAvatar = profile.avatarUrl !== undefined
              const trimmedName = typeof profile.displayName === 'string' ? profile.displayName.trim() : ''
              const trimmedColor = typeof profile.color === 'string' ? profile.color.trim() : ''
              currentName = trimmedName || currentName
              currentColor = trimmedColor || currentColor
              if (hasAvatar) {
                currentAvatar = profile.avatarUrl && isSafeStaticPath(profile.avatarUrl) ? profile.avatarUrl : ''
              }
              const needsSend = currentName !== sentName || currentColor !== sentColor || currentAvatar !== sentAvatar
              const sent = !needsSend || send({ t: 'me', me: { name: currentName, color: currentColor, avatar: currentAvatar } })
              if (sent) {
                sentName = currentName
                sentColor = currentColor
                sentAvatar = currentAvatar
                if (profileTimer) { clearTimeout(profileTimer); profileTimer = null }
              } else if (!ended && ws.readyState === WebSocket.OPEN && !profileTimer) {
                profileTimer = setTimeout(flushProfile, 50)
              }
              if (hasAvatar && !visitor) {
                const isCustomUpload = Boolean(currentAvatar) && !isShippedGalleryAvatar(currentAvatar)
                if (!isCustomUpload) {
                  pendingAvatarUpload = null
                  void uploadOwnCollabAvatar(undefined)
                } else if (sent) {
                  pendingAvatarUpload = null
                  void uploadOwnCollabAvatar(currentAvatar)
                } else {
                  if (currentAvatar !== sentAvatar) void uploadOwnCollabAvatar(undefined)
                  pendingAvatarUpload = currentAvatar
                }
              } else if (sent && pendingAvatarUpload !== null) {
                const upload = pendingAvatarUpload
                pendingAvatarUpload = null
                void uploadOwnCollabAvatar(upload)
              }
            },
            sendVitals() { /* a fight's health is the room's (collab-combat.ts) */ },
            async dispose() {
              ended = true; resetVoiceQueue(); endCombat()
              pendingAvatarUpload = null
              clearCollabAvatarAccess(seat)
              clearCollabImageAccess(seat)
              closeOnlineModels(seat)
              if (switchesTimer) { clearTimeout(switchesTimer); switchesTimer = null }
              if (profileTimer) { clearTimeout(profileTimer); profileTimer = null }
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
              if ((host || peer || isOnline) && !visitor) send({ t: 'agents', list: cards })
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
            sendVoiceWake() {
              if (voice && !ended && canTalk) queueVoice({ t: 'voice-wake' })
            },
            sendVoiceReady() {
              if (voice && !ended) queueVoice({ t: 'voice-ready' })
            },
            sendVoice(on: boolean) {
              if (voice && !ended) queueVoice({ t: 'voice', on: on === true })
            },
            sendPass(session: string) {
              if (visitor && !ended) send({ t: 'pass', session })
            },
          }
          resolve(connection)
          return
        }
        case 'denied':
          denied = true
          deniedWhy = typeof msg.why === 'string' ? msg.why : undefined
          deniedFor = typeof msg.retryAfterSec === 'number' && msg.retryAfterSec > 0 ? msg.retryAfterSec : undefined
          return
        case 'busy':
          busy = true
          return
        case 'players':
          people = Array.isArray(msg.list) ? msg.list.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : []
          hidden = Math.max(0, Math.min(99, Math.floor(finite(msg.hidden))))
          combat?.setPeople(people)
          publish()
          return
        case 'left':
          people = people.filter(entry => entry.sid !== msg.sid)
          combat?.setPeople(people)
          publish()
          return
        case 'bolt':
        case 'hit':
        case 'up':
          combat?.frame(msg)
          return
        case 'agents':
          agents = Array.isArray(msg.list) ? msg.list.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : []
          publish()
          return
        case 'agents-cap':
          if (isOnline && !visitor && welcomed && !ended) {
            const max = Math.max(0, Math.floor(finite(msg.max, 0)))
            const roomMax = Math.max(1, Math.floor(finite(msg.roomMax, 24)))
            handlers.onAgentsCap?.(max, roomMax)
          }
          return
        // Private traffic has its own sink. No public chat, agent input, avatar bubble or logging.
        case 'dm-muted':
          if (dm && welcomed && !ended && Array.isArray(msg.list)
            && msg.list.every(x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)))
            handlers.onDirect?.({ t: 'dm-muted', list: msg.list })
          return
        case 'dm':
        case 'dm-ask':
        case 'dm-open':
        case 'dm-refused': {
          if (!dm || !welcomed || ended || !sid) return
          if (msg.t === 'dm-ask') {
            if (otherSeat(msg.from)) handlers.onDirect?.({ t: 'dm-ask', from: msg.from })
          } else if (msg.t === 'dm-open') {
            if (otherSeat(msg.with)) handlers.onDirect?.({ t: 'dm-open', with: msg.with })
          } else if (msg.t === 'dm-refused') {
            if (otherSeat(msg.to) && typeof msg.why === 'string' && Object.prototype.hasOwnProperty.call(DIRECT_REFUSALS, msg.why))
              handlers.onDirect?.({ t: 'dm-refused', to: msg.to, why: msg.why as keyof typeof DIRECT_REFUSALS })
          } else if (typeof msg.from === 'string' && typeof msg.to === 'string' && typeof msg.text === 'string') {
            if (msg.from === sid ? !otherSeat(msg.to) : msg.to !== sid || !otherSeat(msg.from)) return
            const text = sanitizeChatDisplayText(msg.text, 280)
            if (text) handlers.onDirect?.({ t: 'dm', from: msg.from, to: msg.to, text })
          }
          return
        }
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
          if (peer || isOnline || !welcomed) return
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
          if (peer || isOnline || !Array.isArray(msg.ids)) return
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
          if (world && isOnline) cleanRoomWorld(world)
          if (world) handlers.onWorld?.(world)
          return
        }
        case 'mut': {
          // For legacy local-share rooms, host applies nothing except server-authored grab releases; for Online Worlds, server is truth and relays edits.
          const isHostServerRelease = host && !isOnline && msg.from === 'server'
          if ((host && !isOnline && !isHostServerRelease) || peer) return
          const clean = sanitizeCollabMutation(msg.m)
          if (!clean) return
          if (isHostServerRelease && (clean.kind !== 'object_grab' || clean.payload?.active !== false)) return
          if (isOnline) cleanRoomMutation(clean)
          handlers.onMutation?.(clean)
          return
        }
        case 'world': {
          if (!isOnline || !welcomed || ended) return
          const worldMeta = sanitizeOnlineWorldMeta(msg.world)
          if (!worldMeta) return
          canEditOnline = msg.canEdit === true
          dm = directMode(msg.dm)
          canTalk = voiceOffered && sanitizeCollabCanTalk(msg)
          combat?.setPvp(worldMeta.pvp === true)
          handlers.onWorldMeta?.(worldMeta, canEditOnline, msg.canSpeak !== false)
          return
        }
        case 'chat-refused':
          if (isOnline && welcomed && !ended) handlers.onChatRefused?.(msg.why === 'slow' ? 'slow' : 'world')
          return
        case 'pass':
          if (visitor && welcomed && !ended) handlers.onPass?.()
          return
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
        case 'voice-wake':
          if (voiceOffered && !ended) handlers.onVoiceWake?.()
          return
        case 'voice-refused': {
          const why = sanitizeCollabVoiceRefused(msg)
          if (voiceOffered && !ended && why) handlers.onVoiceRefused?.(why)
          return
        }
        case 'voice': {
          // A peer never holds voice; nothing counts before the welcome or after the room ended.
          if (!voiceOffered || ended) return
          const clean = sanitizeCollabVoice(msg)
          if (clean) {
            // A successful room move has no intervening voice-off. Playback
            // from the previous room cannot certify readiness in this one.
            if (voiceRoom !== clean.room) pendingVoice.delete('voice-ready')
            voiceRoom = clean.room
            handlers.onVoice?.(clean)
          }
          return
        }
        case 'voice-allow': {
          if (!voiceOffered || ended) return
          const sids = sanitizeCollabVoiceAllow(msg)
          if (sids) handlers.onVoiceAllow?.(sids)
          return
        }
        case 'voice-off':
          voiceRoom = undefined
          resetVoiceQueue()
          if (!voiceOffered || ended) return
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
          ended = true; resetVoiceQueue(); endCombat()
          // A visitor whose time is up, or whose room server restarts, comes in again (collab-presence.ts).
          if (visitor && (msg.why === 'expired' || msg.why === 'stopped')) restOnlineModels(seat)
          else closeOnlineModels(seat)
          handlers.onEnded(typeof msg.why === 'string' ? msg.why : 'ended')
          return
        case 'kicked':
          if (!welcomed || ended) return
          ended = true; resetVoiceQueue(); endCombat()
          closeOnlineModels(seat)
          handlers.onEnded('kicked')
          return
      }
    }

    ws.onclose = event => {
      resetVoiceQueue(); endCombat()
      if (!welcomed) {
        if (busy || event.code === 4503) {
          reject(new CollabBusy())
          return
        }
        reject(denied || event.code === 4403 ? new CollabDenied(deniedWhy, deniedFor) : new Error(`collab: closed before welcome (${event.code})`))
        return
      }
      if (switchesTimer) { clearTimeout(switchesTimer); switchesTimer = null }
      if (profileTimer) { clearTimeout(profileTimer); profileTimer = null }
      pendingAvatarUpload = null
      clearCollabAvatarAccess(seat)
      clearCollabImageAccess(seat)
      // Only a visitor's page dials again by itself; an installed Oasis goes back to its own world.
      if (visitor && !ended && event.code !== 4410 && event.code !== 4409) restOnlineModels(seat)
      else closeOnlineModels(seat)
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
