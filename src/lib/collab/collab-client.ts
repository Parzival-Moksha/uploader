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
import { isSafeStaticPath, sanitizeCollabMutation, sanitizeCollabStats, sanitizeCollabWorld, type CollabStats } from '../../../packages/oasis-room-server/src/collab-sanitize'
import { chunkCollabText, type CollabAgentCard } from './collab-world'
import type { CollabRole } from './collab-session'

export interface CollabHello {
  role: CollabRole
  endpoint: string
  /** Host, first time: the creation secret. */
  secret?: string | null
  /** Join (guest, or host coming back). */
  room?: string | null
  hostToken?: string | null
  me: { name: string; color: string; avatar?: string }
}

export interface CollabChat { sid: string; name: string; color: string; text: string; at: number }

export interface CollabHandlers {
  onPlayers: (players: MultiplayerRoomPlayer[]) => void
  onChat: (chat: CollabChat) => void
  /** Guests: a whole cleaned world from the host. */
  onWorld?: (world: Record<string, unknown>) => void
  /** Guests: one cleaned edit from the host. */
  onMutation?: (mutation: { kind: string; payload: Record<string, unknown> }) => void
  /** Host: a guest is waiting for the world. */
  onNeedWorld?: () => void
  /** Guests: the host's Company Mindcraft numbers, cleaned again (null: the host turned them off). */
  onStats?: (stats: CollabStats | null) => void
  /** The room ended (the host stopped it, it expired, or the host was gone too long). */
  onEnded: (why: string) => void
  /** The socket dropped without the room ending. */
  onDropped: (code: number) => void
}

export interface CollabConnection extends MultiplayerRoomConnection {
  readonly host: boolean
  readonly hostToken?: string
  sendWorldText(text: string): void
  sendAgents(cards: CollabAgentCard[]): void
  /** Host: the Company Mindcraft numbers for the room (null takes them down). */
  sendStats(stats: CollabStats | null): void
  end(): void
}

export class CollabDenied extends Error {
  constructor() { super('collab: the room said no (unknown room, wrong secret, or full)') }
}

const AGENT_PREFIX = 'collab-agent:'
const CLIENT_RATE_PER_SECOND = 30
const CLIENT_BURST = 60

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
    let ended = false
    let sid = ''
    let host = false
    const peer = hello.role === 'peer'
    let people: Record<string, unknown>[] = []
    let agents: Record<string, unknown>[] = []
    let snap: { v: number; n: number; parts: string[]; got: number } | null = null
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
      if (hello.role === 'host' && hello.secret) ws.send(JSON.stringify({ t: 'create', secret: hello.secret, me }))
      else if (peer) ws.send(JSON.stringify({ t: 'join', room: hello.room || '', peer: true, me }))
      else ws.send(JSON.stringify({ t: 'join', room: hello.room || '', ...(hello.hostToken ? { host: hello.hostToken } : {}), me }))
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
          const connection: CollabConnection = {
            host,
            hostToken,
            sessionId: sid,
            roomId: room,
            canWrite: false,
            sendInput(input: MultiplayerRoomInput) {
              send({ t: 'pose', p: [finite(input.x), finite(input.y), finite(input.z)], yaw: finite(input.yaw), anim: input.animState || 'idle' }, true)
            },
            sendChat(input: MultiplayerRoomChatInput) {
              if (peer) return
              const text = String(input.text || '').slice(0, 280)
              if (text) send({ t: 'chat', text })
            },
            sendMutation(payload: unknown) {
              if (!host) return
              const clean = sanitizeCollabMutation(payload)
              if (clean) send({ t: 'mut', m: clean }, clean.kind === 'stroke_pointed')
            },
            sendCommand(): Promise<WorldEventEnvelope> {
              return Promise.reject(new Error('collab rooms take no world commands'))
            },
            sendProfile(profile: MultiplayerRoomProfile) {
              const avatar = profile.avatarUrl && isSafeStaticPath(profile.avatarUrl) ? profile.avatarUrl : ''
              send({ t: 'me', me: { name: profile.displayName || hello.me.name, color: profile.color || hello.me.color, avatar } })
            },
            sendVitals() { /* no combat in a collab room */ },
            async dispose() {
              ended = true
              try { ws.close(1000, 'bye') } catch { /* already closed */ }
            },
            sendWorldText(text: string) {
              if (!host) return
              if (ws.readyState !== WebSocket.OPEN) return
              // A world's chunks go out whole (the server caps worlds, not their chunks, for the host).
              const parts = chunkCollabText(text)
              parts.forEach((d, i) => ws.send(JSON.stringify({ t: 'snap', i, n: parts.length, d })))
            },
            sendAgents(cards: CollabAgentCard[]) {
              if (host || peer) send({ t: 'agents', list: cards })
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
          }
          resolve(connection)
          return
        }
        case 'denied':
          denied = true
          return
        case 'players':
          people = Array.isArray(msg.list) ? msg.list.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : []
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
        case 'stats': {
          if (host || peer) return
          if (msg.s === null) { handlers.onStats?.(null); return }
          const clean = sanitizeCollabStats(msg.s)
          if (clean) handlers.onStats?.(clean)
          return
        }
        case 'need-snap':
          if (host) handlers.onNeedWorld?.()
          return
        case 'snap': {
          if (host || peer) return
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
          // The host applies nothing from the room; a guest applies the host's edits, cleaned again.
          if (host || peer) return
          const clean = sanitizeCollabMutation(msg.m)
          if (clean) handlers.onMutation?.(clean)
          return
        }
        case 'ended':
          ended = true
          handlers.onEnded(typeof msg.why === 'string' ? msg.why : 'ended')
          return
      }
    }

    ws.onclose = event => {
      if (!welcomed) {
        reject(denied || event.code === 4403 ? new CollabDenied() : new Error(`collab: closed before welcome (${event.code})`))
        return
      }
      if (ended || event.code === 4410) return
      handlers.onDropped(event.code)
    }
    ws.onerror = () => { /* onclose follows */ }
  })
}

export function isCollabAgentSession(sessionId: string): boolean {
  return sessionId.startsWith(AGENT_PREFIX)
}
