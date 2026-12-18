'use client'

/**
 * Runs this page's Collab Room connection for MultiplayerPresenceLayer (in place of the Colyseus room while a collab
 * session is on, and always on the collab site, which has no other room server).
 *
 * Host: re-sends the cleaned world about 1.5 s after it changes (that covers the owner's edits and his local agents'
 * world tools alike) and on a guest's request, sends the owner's own edits as they happen, and shows the placed agents
 * as bodies. It applies nothing from the room but people and chat.
 * The host's room belongs to the world visit where Go Online was pressed: leaving that world ends the room, and Stop
 * ends it whatever the connection is doing (before the welcome, while reconnecting).
 * Guest: applies the host's world and edits (cleaned again), never saves, and sends only its pose, card and chat.
 * The guest fence (collab-session isCollabGuest) stays up until the page reloads; Leave reloads it.
 * Chat goes to the world chat line on screen only (lib/world-chat.ts), which no agent reads.
 */
import { useOasisStore } from '@/store/oasisStore'
import { worldMutationBus, type WorldMutation } from '@/lib/world-mutation-bus'
import { appendWorldChatMessage, setWorldChatSender, useWorldChat } from '@/lib/world-chat'
import type { MultiplayerRoomConnection, MultiplayerRoomPlayer } from '@/lib/multiplayer-room-client'
import type { WorldState } from '@/lib/forge/world-persistence'
import { CollabDenied, connectToCollabRoom, type CollabConnection } from './collab-client'
import {
  collabGuestEndpoint, collabHostEndpoint, collabVisitId, markCollabGuestSnapshot, takeCollabSecret, useCollabSession,
} from './collab-session'
import { collabAgentCards, collabWorldText } from './collab-world'

const WORLD_DEBOUNCE_MS = 1500
const AGENTS_EVERY_MS = 2000
const PUSH_GAP_MS = 1100

export interface CollabPresenceOptions {
  worldId: string
  me: () => { name: string; color: string; avatar?: string }
  setPlayers: (players: MultiplayerRoomPlayer[]) => void
  setConnection: (connection: MultiplayerRoomConnection | null) => void
  notice: (text: string) => void
}

let current: CollabConnection | null = null
/** The running host attempt's Stop hook: a welcome that arrives after Stop ends the room instead of joining it. */
let hostAttempt: { requestEnd: () => void } | null = null

/** A room close still owed (Stop or a departure while the network was down): kept for this tab, retried until the
 *  room is gone or its 15 min without a host have passed (the server ends it then by itself). */
interface PendingClose { room: string; hostToken: string; until: number }
const CLOSING_KEY = 'oasis-collab-closing'
const CLOSE_GIVE_UP_MS = 15 * 60 * 1000
const CLOSE_STILL_TRYING = 'Your room could not be closed yet (no connection). Still trying; it also closes by itself within 15 minutes.'
const closeTimers = new Map<string, number>()

function readPendingCloses(): PendingClose[] {
  try {
    const raw = window.sessionStorage.getItem(CLOSING_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list)
      ? list.filter((p): p is PendingClose => !!p && typeof p.room === 'string' && typeof p.hostToken === 'string' && typeof p.until === 'number')
      : []
  } catch { return [] }
}
function writePendingCloses(list: PendingClose[]): void {
  try {
    if (list.length) window.sessionStorage.setItem(CLOSING_KEY, JSON.stringify(list))
    else window.sessionStorage.removeItem(CLOSING_KEY)
  } catch { /* storage refused: the retries still run while this page is open */ }
}
function settleClose(room: string): void {
  writePendingCloses(readPendingCloses().filter(p => p.room !== room))
  const timer = closeTimers.get(room)
  if (timer !== undefined) window.clearTimeout(timer)
  closeTimers.delete(room)
  const session = useCollabSession.getState()
  if (!session.role && session.message === CLOSE_STILL_TRYING) session.setStatus('ended', 'Your room is closed.')
}

/** Ends a room this tab no longer has a live connection to, with its host token (Stop while connecting or reconnecting,
 *  or a host whose page left the shared world). Owed until it is done: a failed try is retried, also after a reload. */
function endRoomWithToken(room: string | null, hostToken: string | null, me: CollabPresenceOptions['me'] | null, tries = 0): void {
  if (!room || !hostToken || typeof window === 'undefined') return
  let pending = readPendingCloses().find(p => p.room === room)
  if (!pending) {
    pending = { room, hostToken, until: Date.now() + CLOSE_GIVE_UP_MS }
    writePendingCloses([...readPendingCloses(), pending])
  }
  const until = pending.until
  const timer = closeTimers.get(room)
  if (timer !== undefined) window.clearTimeout(timer)
  closeTimers.delete(room)
  connectToCollabRoom({
    role: 'host',
    endpoint: collabHostEndpoint(),
    room,
    hostToken,
    me: me ? me() : { name: 'Host', color: '#38bdf8' },
  }, {
    onPlayers() {}, onChat() {}, onWorld() {}, onMutation() {}, onNeedWorld() {}, onEnded() {}, onDropped() {},
  }).then(connection => {
    connection.end()
    void connection.dispose()
    settleClose(room)
  }).catch(error => {
    // Denied: the room is already gone (ended, expired, or this token no longer holds it).
    if (error instanceof CollabDenied || Date.now() >= until) { settleClose(room); return }
    const session = useCollabSession.getState()
    if (!session.role) session.setStatus('ended', CLOSE_STILL_TRYING)
    const delay = Math.min(15000, 1000 * 2 ** Math.min(tries, 4))
    closeTimers.set(room, window.setTimeout(() => {
      closeTimers.delete(room)
      endRoomWithToken(room, hostToken, me, tries + 1)
    }, delay))
  })
}

// A close owed from before a reload goes on from here.
if (typeof window !== 'undefined') {
  for (const pending of readPendingCloses()) {
    if (Date.now() < pending.until) endRoomWithToken(pending.room, pending.hostToken, null)
    else settleClose(pending.room)
  }
}
let lastMe: CollabPresenceOptions['me'] | null = null
const setWorldChatLocalSessionId = (sid: string | null) => useWorldChat.getState().setLocalSessionId(sid)

/** The store fields the shared world is built from: a push is due only when one of them changed. */
const WORLD_FIELDS = [
  'terrainParams', 'terrainHeights', 'groundPresetId', 'groundTiles', 'craftedScenes', 'placedCatalogAssets', 'transforms',
  'worldLights', 'worldSkyBackground', 'worldSpawn', 'paintStrokes', 'text3dObjects',
] as const
/** Starts (and keeps up) the connection for the current session. Returns the stop. */
export function startCollabPresence(options: CollabPresenceOptions): () => void {
  const session = useCollabSession.getState()
  const role = session.role
  options.setPlayers([])
  if (!role) return () => {}
  lastMe = options.me

  if (role === 'host' && (!session.hostWorldId || session.hostWorldId !== options.worldId)) {
    // This tab's room shares another world visit (the page came back into a different world): end it.
    endRoomWithToken(session.room, session.hostToken(), options.me)
    const text = 'You left the shared world, so your room closed.'
    session.stop(text)
    options.notice(text)
    return () => {}
  }

  let stopped = false
  let connection: CollabConnection | null = null
  let retryTimer: number | null = null
  let worldTimer: number | null = null
  let agentsTimer: number | null = null
  let attempt = 0
  let lastWorldText = ''
  let lastAgentsText = ''
  let endRequested = false
  let unsubscribeVisit: (() => void) | null = null
  /** This attempt may still act: not stopped, the session is still this role, and the page is still in the visit. */
  const stillOurs = () => !stopped
    && useCollabSession.getState().role === role
    && collabVisitId(useOasisStore.getState()) === options.worldId
  // Stop is final at once: nothing this attempt does later (a welcome, a retry, a push) goes out or comes back live.
  const halt = () => {
    stopped = true
    clearTimers()
    unsubscribeVisit?.()
    unsubscribeVisit = null
  }
  const attempt_ = role === 'host' ? { requestEnd: () => { endRequested = true; halt() } } : null
  if (attempt_) hostAttempt = attempt_

  const clearTimers = () => {
    if (retryTimer !== null) window.clearTimeout(retryTimer)
    if (worldTimer !== null) window.clearTimeout(worldTimer)
    if (agentsTimer !== null) window.clearInterval(agentsTimer)
    retryTimer = worldTimer = agentsTimer = null
  }

  const detach = () => {
    clearTimers()
    if (connection) {
      worldMutationBus.setSender(null)
      setWorldChatSender(null)
      setWorldChatLocalSessionId(null)
      options.setConnection(null)
      void connection.dispose()
      if (current === connection) current = null
      connection = null
    }
    options.setPlayers([])
  }

  let lastPushAt = 0
  let toldTooBig = false
  const pushWorld = (force: boolean) => {
    if (!connection?.host || !stillOurs()) return
    // The server takes one world a second from the host: closer pushes wait their turn.
    const wait = lastPushAt + PUSH_GAP_MS - Date.now()
    if (wait > 0) {
      if (worldTimer === null) worldTimer = window.setTimeout(() => { worldTimer = null; pushWorld(force) }, wait)
      return
    }
    const text = collabWorldText(useOasisStore.getState() as unknown as Parameters<typeof collabWorldText>[0])
    if (text === null) {
      if (!toldTooBig) options.notice('This world is too big to share online.')
      toldTooBig = true
      return
    }
    toldTooBig = false
    if (!force && text === lastWorldText) return
    lastWorldText = text
    lastPushAt = Date.now()
    connection.sendWorldText(text)
  }

  const pushAgents = () => {
    if (!connection?.host || !stillOurs()) return
    const cards = collabAgentCards(useOasisStore.getState() as unknown as Parameters<typeof collabAgentCards>[0])
    const text = JSON.stringify(cards)
    if (text === lastAgentsText) return
    lastAgentsText = text
    connection.sendAgents(cards)
  }

  // At most one push per WORLD_DEBOUNCE_MS, and only after a world field changed (the store also changes for
  // things that are not the world, many times a second).
  const scheduleWorld = (next: Record<string, unknown>, prev: Record<string, unknown>) => {
    if (stopped) return
    if (collabVisitId(next as { viewingWorldId?: string; activeWorldId?: string }) !== options.worldId) {
      // A guest's page settling its own landing world restarts this effect with the new id; only a host's departure
      // ends a room.
      if (role !== 'host') return
      // The host left the shared world (travel, a portal, a world picked in the menu): the room ends with the visit,
      // also when its welcome has not come yet (the welcome then ends it) or a reconnect is waiting.
      endRequested = true
      halt()
      const live = connection
      const session = useCollabSession.getState()
      if (live?.host) live.end()
      else endRoomWithToken(session.room, session.hostToken(), options.me)
      const text = 'You left the shared world, so your room closed.'
      session.stop(text)
      options.notice(text)
      return
    }
    if (!connection?.host) return
    if (worldTimer !== null) return
    if (!WORLD_FIELDS.some(key => next[key] !== prev[key])) return
    worldTimer = window.setTimeout(() => { worldTimer = null; pushWorld(false) }, WORLD_DEBOUNCE_MS)
  }

  const retry = () => {
    if (stopped) return
    attempt += 1
    const delay = Math.min(15000, 1000 * 2 ** Math.min(attempt - 1, 4))
    useCollabSession.getState().setStatus('connecting', 'Connection lost, trying again...')
    retryTimer = window.setTimeout(() => { retryTimer = null; open() }, delay)
  }

  const open = () => {
    if (stopped) return
    const state = useCollabSession.getState()
    const secret = role === 'host' && !state.room ? takeCollabSecret() : null
    const hostToken = role === 'host' ? state.hostToken() : null
    // A create's welcome after this attempt stopped would leave a room nobody holds the token for: it is ended.
    const creating = role === 'host' && !state.room
    if (role === 'host' && !secret && !hostToken) {
      state.stop('Paste the room secret to go online again.')
      return
    }
    const me = options.me()
    connectToCollabRoom({
      role,
      endpoint: role === 'host' ? collabHostEndpoint() : collabGuestEndpoint(),
      secret,
      room: state.room,
      hostToken,
      me,
    }, {
      onPlayers: players => {
        if (stopped) return
        options.setPlayers(players)
        useCollabSession.getState().setPeople(players.filter(p => p.playerId.startsWith('collab:')).length)
      },
      onChat: chat => {
        if (stopped) return
        appendWorldChatMessage({
          id: `collab-${chat.sid}-${chat.at}-${chat.text.length}`,
          worldId: options.worldId,
          sessionId: chat.sid,
          displayName: chat.name,
          color: chat.color,
          text: chat.text,
          createdAt: Date.now(),
        })
      },
      onWorld: world => {
        if (stopped || role !== 'guest') return
        const store = useOasisStore.getState()
        if (collabVisitId(store) !== options.worldId) return
        store.applyRoomWorldSnapshot(options.worldId, world as unknown as WorldState, { revision: 0, reason: 'refresh' })
        markCollabGuestSnapshot()
      },
      onMutation: mutation => {
        if (stopped || role !== 'guest') return
        worldMutationBus.applyIncoming(mutation as unknown as WorldMutation)
      },
      onNeedWorld: () => { if (!stopped) pushWorld(true) },
      onEnded: why => {
        if (stopped) return
        detach()
        const text = role === 'host'
          ? 'Your room is closed.'
          : why === 'expired' ? 'This room has closed.' : 'The host closed this room.'
        useCollabSession.getState().stop(text)
        options.notice(text)
      },
      onDropped: () => {
        if (stopped) return
        detach()
        retry()
      },
    }).then(next => {
      if (!stillOurs()) {
        // Stop pressed or the visit left before this welcome came: the room is ended, not left running without its
        // host. (A plain restart of this effect leaves a known room for the next attempt to take back.)
        if ((endRequested || creating) && next.host) next.end()
        void next.dispose()
        return
      }
      attempt = 0
      connection = next
      current = next
      useCollabSession.getState().welcomed(next.roomId, next.hostToken)
      options.setConnection(next)
      setWorldChatLocalSessionId(next.sessionId)
      setWorldChatSender(input => { if (stillOurs()) next.sendChat(input) })
      if (next.host) {
        // The owner's own edits go out at once; everything (his agents' too) follows in the next world push.
        worldMutationBus.setSender(mutation => { if (stillOurs()) next.sendMutation(mutation) })
        lastWorldText = ''
        lastAgentsText = ''
        pushWorld(true)
        pushAgents()
        agentsTimer = window.setInterval(pushAgents, AGENTS_EVERY_MS)
      } else {
        worldMutationBus.setSender(null)
      }
    }).catch(error => {
      if (stopped) return
      if (error instanceof CollabDenied) {
        const text = role === 'host'
          ? (state.room ? 'That room is gone. Go online again to open a new one.' : 'The room secret was not accepted.')
          : 'This invite link no longer works. Ask the host for a new one.'
        useCollabSession.getState().stop(text)
        options.notice(text)
        return
      }
      retry()
    })
  }

  // The visit watch runs before the first dial: a world change while the welcome is out already counts.
  unsubscribeVisit = useOasisStore.subscribe((nextState, prevState) => scheduleWorld(nextState as unknown as Record<string, unknown>, prevState as unknown as Record<string, unknown>))
  if (role === 'host' && collabVisitId(useOasisStore.getState()) !== options.worldId) {
    scheduleWorld(useOasisStore.getState() as unknown as Record<string, unknown>, useOasisStore.getState() as unknown as Record<string, unknown>)
    return () => { stopped = true; if (hostAttempt === attempt_) hostAttempt = null; unsubscribeVisit?.() }
  }
  open()

  return () => {
    stopped = true
    if (hostAttempt === attempt_) hostAttempt = null
    unsubscribeVisit?.()
    unsubscribeVisit = null
    detach()
  }
}

/**
 * Host: ends the room for everyone, whatever the connection is doing (live, waiting for its welcome, reconnecting).
 * Guest: leaves, and the page reloads into the lobby so nothing of the host's world stays in it.
 */
export function endCollabRoom(): void {
  const state = useCollabSession.getState()
  if (state.role === 'guest') {
    state.stop()
    if (typeof window !== 'undefined') window.location.replace(window.location.pathname || '/')
    return
  }
  if (state.role === 'host') {
    hostAttempt?.requestEnd()
    if (current?.host) current.end()
    else endRoomWithToken(state.room, state.hostToken(), lastMe)
  }
  state.stop()
}
