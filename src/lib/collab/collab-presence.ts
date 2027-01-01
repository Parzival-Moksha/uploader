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
 * Chat goes to the world chat line on screen only (lib/world-chat.ts), which no agent reads; so do pasted pictures
 * (8B, collab-image-client.ts), fetched by id from the room's own server and shown through this page's blob: URLs.
 * Peer (a local Oasis that joined with Join room): stays in its own world. It sends its pose and its agents' cards
 * (at most 4, one list in a bit over 2 s) and shows the people and agents of the room; nothing else of the room
 * reaches its store, its world chat, its agents or its saves. Leave just disconnects.
 * Visitor (a guest page opened by a visitor link): gets a pass first, enters its Online World with it and keeps it alive;
 * sends its pose, its card and chat, takes the world, its edits and its models. A pass that ran out is asked for again once.
 */
import { useOasisStore } from '@/store/oasisStore'
import { worldMutationBus, type WorldMutation } from '@/lib/world-mutation-bus'
import { noteRoomPlaces } from './arrival-spot'
import { appendWorldChatImage, appendWorldChatMessage, noteWorldChatRefused, setWorldChatImageRemover, setWorldChatImageSender, setWorldChatSender, useWorldChat } from '@/lib/world-chat'
import type { MultiplayerRoomConnection, MultiplayerRoomPlayer } from '@/lib/multiplayer-room-client'
import type { WorldState } from '@/lib/forge/world-persistence'
import { CollabBusy, CollabDenied, connectToCollabRoom, type CollabConnection } from './collab-client'
import { useRoomPeople, isMuted, receiveDirect, startRoomPeople, stopRoomPeople, syncRoomPeople } from './room-people'
import { onlineApi } from './collab-online-api'
import { setCollabAvatarNotice } from './collab-avatar-client'
import { closeRestingModels, setOnlineModelNotice } from './online-world-models'
import {
  COLLAB_VOICE_STOPPED_LINE, keepVisitPassword, takeVisitPassword, visitAdmitted, visitTarget, collabGuestEndpoint, collabHostEndpoint, collabResumeFor, collabVisitId, keepCollabResume, markCollabGuestSnapshot,
  markCollabOnlineSnapshot, takeCollabSecret, takeOnlineEnterPayload, useCollabSession, type OnlineEnterPayload,
} from './collab-session'
import { collabAgentCards, collabWorldText, type CollabAgentCard } from './collab-world'
import { onlineSeatAgentLimit } from '../village/online-agents'
import { visitorPass } from './visitor-pass'
import { VISIT_LINES, type VisitQuestion } from './visit-lines'
import { chatRefusedLine } from './speak'
import { loadCollabImage, sendCollabImage } from './collab-image-client'
import { create } from 'zustand'
import { watchVoiceFocus, createCollabVoiceCall, type TalkStatus, type CollabVoiceCall } from './collab-voice'
import { collabStatsFromBoard, useCollabStats, type CollabStats } from './collab-stats'
import type { CompanyBoard } from '../village/company-mindcraft'

const WORLD_DEBOUNCE_MS = 1500
const AGENTS_EVERY_MS = 2000
/** A peer's agents: the server takes one list in 2 s per peer and at most 4 agents. */
const PEER_AGENTS_EVERY_MS = 2100
const PEER_AGENTS_MAX = 4
const PUSH_GAP_MS = 1100
/** The room takes one Mindcraft board in 10 s; the host reads its own board this often while sharing. */
const STATS_GAP_MS = 10_500
const STATS_READ_MS = 30_000

const VISIT_TEND_MS = 30_000

export interface CollabPresenceOptions {
  worldId: string
  me: () => { name: string; color: string; avatar?: string }
  setPlayers: (players: MultiplayerRoomPlayer[]) => void
  setConnection: (connection: MultiplayerRoomConnection | null) => void
  notice: (text: string) => void
  /** This page's agents as cards (a village page: its village agents), in place of the world's placed agents. */
  agentCards?: (max: number) => CollabAgentCard[]
}

let current: CollabConnection | null = null
/** 8B: this page's voice in the live room (host or guest only), for the panel's Voice button. */
let currentVoice: CollabVoiceCall | null = null
export const useRoomSpeakers = create<string[]>(() => [])
export const useRoomTalk = create<TalkStatus>(() => ({ phase: 'idle', locked: false, waiting: 0 }))
export const roomTalk = {
  press: () => currentVoice?.press(),
  lock: () => currentVoice?.lock(),
  cancel: () => currentVoice?.cancel(),
}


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
const missionsListeners = new Set<(rev: number) => void>()

/** Subscribe to server `{t:'missions-changed', rev}` notifications (debounced at most once per second). */
export function onCollabMissionsChanged(listener: (rev: number) => void): () => void {
  missionsListeners.add(listener)
  return () => { missionsListeners.delete(listener) }
}

/** Controlled local-world restoration after leaving an Online World: keeps the save fence UP until local load finishes.
 *  Merge Kid PAGE HOLD 4304: always clears view mode cleanly and loads the owned local activeWorldId (never a read-only viewingWorldId). */
export function restoreLocalWorldAfterOnline(): void {
  const session = useCollabSession.getState()
  const store = useOasisStore.getState()
  // Clear any undo/redo/batch entries from the Online World before restoring local state.
  store.clearUndoHistory()
  // Never replace activeWorldId with a read-only viewingWorldId if one was somehow stashed; fall back to store.activeWorldId.
  const stashed = session.returnLocalWorldId
  const returnId = stashed && !(store.isViewMode && stashed === store.viewingWorldId && store.activeWorldId && store.activeWorldId !== stashed)
    ? stashed
    : store.activeWorldId
  if (!returnId) {
    if (session.restoringLocal) session.finishRestoreLocal()
    return
  }
  if (store.activeWorldId !== returnId || store.isViewMode || store.viewingWorldId) {
    useOasisStore.setState({
      activeWorldId: returnId,
      isViewMode: false,
      isViewModeEditable: false,
      viewingWorldId: null,
      viewingWorldMeta: null,
      _worldReady: false,
    })
  }
  useOasisStore.getState().loadWorldState({ restoreFromOnline: true })
}
let lastMe: CollabPresenceOptions['me'] | null = null
const setWorldChatLocalSessionId = (sid: string | null) => useWorldChat.getState().setLocalSessionId(sid)
let chatRoomId: string | null = null
/** A welcome from a room other than the one this page's chat holds lines of: the box closes and those lines go
 *  (Merge Kid, 19 Dec: room A's text reopened in room B). A reconnect to the same room keeps them. */
export function takeRoomChat(roomId: string): void {
  if (chatRoomId === roomId) return
  chatRoomId = roomId
  useWorldChat.getState().leaveRoom()
}

/** Leaving a room (Leave, End, the room closing) takes its chat with it at once, not at the next room's welcome
 *  (Merge Kid's page hold 4222: room A's lines and open composer stayed up while room B's welcome was held).
 *  A drop and reconnect to the same room is not a leave: the session keeps its role and the lines stay. */
export function releaseRoomChat(): void {
  stopRoomPeople()
  if (chatRoomId === null) return
  chatRoomId = null
  useWorldChat.getState().leaveRoom()
}
useCollabSession.subscribe((next, prev) => {
  // A new session (Leave, End, or a new room started straight from this one) bumps the epoch; a reconnect does not.
  if (prev.role !== null && (next.role === null || next.epoch !== prev.epoch)) releaseRoomChat()
})

/** The store fields the shared world is built from: a push is due only when one of them changed. */
const WORLD_FIELDS = [
  'terrainParams', 'terrainHeights', 'groundPresetId', 'groundTiles', 'craftedScenes', 'placedCatalogAssets', 'transforms',
  'worldLights', 'worldSkyBackground', 'worldSpawn', 'worldZoneStarts', 'paintStrokes', 'text3dObjects',
] as const

/**
 * Which incoming room mutations a Collab seat applies locally.
 * Guests and Online World seats apply all room mutations; a local-share host owns its own world and ignores
 * incoming world mutations EXCEPT server-authored grab releases (`object_grab` with `active: false`), so a 5 s
 * lease timeout or auto-release still clears the host's held Ultrahand state.
 */
export function shouldApplyCollabMutation(
  role: string | null | undefined,
  mutation: { kind?: unknown; payload?: unknown } | null | undefined,
): boolean {
  if (!mutation || typeof mutation !== 'object') return false
  if (role === 'guest' || role === 'online') return true
  if (role === 'host') {
    return mutation.kind === 'object_grab' && (mutation.payload as { active?: unknown } | undefined)?.active === false
  }
  return false
}

/** Starts (and keeps up) the connection for the current session. Returns the stop. */
export function startCollabPresence(options: CollabPresenceOptions): () => void {
  const session = useCollabSession.getState()
  const role = session.role
  const visitor = role === 'guest' && session.visitor
  /** This page is in an Online World, as an installed Oasis or as a visitor. */
  const online = role === 'online' || visitor
  options.setPlayers([])
  if (!role) return () => {}
  if (role === 'online' || role === 'guest') useOasisStore.getState().clearUndoHistory()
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
  let agentsPushTimer: number | null = null
  let statsTimer: number | null = null
  let statsReadTimer: number | null = null
  let passTimer: number | null = null
  let unsubscribeStats: (() => void) | null = null
  let unsubscribeSwitches: (() => void) | null = null
  /** 8B voice of this attempt's live connection (never for a peer). */
  let voiceCall: CollabVoiceCall | null = null
  let stopMuteWatch: (() => void) | undefined
  let stopVoiceFocus: (() => void) | undefined
  let lastStatsText = ''
  let lastStatsAt = 0
  let pendingStats: CollabStats | null = null
  let attempt = 0
  let lastWorldText = ''
  let lastAgentsText = ''
  let lastAgentsAt = 0
  let endRequested = false
  let unsubscribeVisit: (() => void) | null = null
  /** Online Oasis v1: one-shot enter payload held for this connection attempt (cleared after welcome or stop). */
  let pendingEnter: OnlineEnterPayload | null = role === 'online' ? takeOnlineEnterPayload() : null
  let lastMissionsNotifyAt = 0
  let missionsTimer: number | null = null
  let pendingMissionsRev: number | null = null
  /** 8B: picture fetches in flight (a detach aborts them) and ids the room already took back. */
  let imageFetches = new AbortController()
  const goneImages = new Set<string>()
  const sessionEpoch = useCollabSession.getState().epoch
  /** This attempt may still act: not stopped, the session is still this role, and (for non-online roles) still in the same local visit. */
  const stillOurs = () => !stopped
    && useCollabSession.getState().role === role
    && (role === 'online'
      ? useCollabSession.getState().epoch === sessionEpoch
      : collabVisitId(useOasisStore.getState()) === options.worldId)
  /**
   * The session this attempt was started for is over or another one: Enter on world B sets it at once, while this attempt's
   * room is still open until the old effect is taken down. An end or a drop of the old room then says nothing about B.
   * (Only the session, not the local visit: a room that closes while its host is elsewhere must still end.)
   */
  const superseded = () => {
    const now = useCollabSession.getState()
    return stopped || now.role !== role || (role === 'online' && now.epoch !== sessionEpoch)
  }
  // Stop is final at once: nothing this attempt does later (a welcome, a retry, a push) goes out or comes back live.
  const halt = () => {
    stopped = true
    clearTimers()
    if (role === 'guest') useCollabStats.getState().setGuestStats(null)
    unsubscribeVisit?.()
    unsubscribeVisit = null
  }
  const attempt_ = role === 'host' ? { requestEnd: () => { endRequested = true; halt() } } : null
  if (attempt_) hostAttempt = attempt_

  const clearTimers = () => {
    if (retryTimer !== null) window.clearTimeout(retryTimer)
    if (worldTimer !== null) window.clearTimeout(worldTimer)
    if (agentsTimer !== null) window.clearInterval(agentsTimer)
    if (agentsPushTimer !== null) window.clearTimeout(agentsPushTimer)
    if (statsTimer !== null) window.clearTimeout(statsTimer)
    if (statsReadTimer !== null) window.clearInterval(statsReadTimer)
    if (passTimer !== null) window.clearInterval(passTimer)
    if (missionsTimer !== null) window.clearTimeout(missionsTimer)
    unsubscribeStats?.()
    unsubscribeStats = null
    unsubscribeSwitches?.()
    unsubscribeSwitches = null
    retryTimer = worldTimer = agentsTimer = agentsPushTimer = statsTimer = statsReadTimer = passTimer = missionsTimer = null
  }

  const detach = () => {
    clearTimers()
    if (voiceCall) {
      stopMuteWatch?.()
      stopVoiceFocus?.()
      voiceCall.dispose()
      if (currentVoice === voiceCall) currentVoice = null
      voiceCall = null
      const session = useCollabSession.getState()
      if (session.voiceOffered || session.voice !== 'off') {
        useCollabSession.setState({ voiceOffered: false, voice: 'off', voiceLine: session.voice === 'off' ? session.voiceLine : COLLAB_VOICE_STOPPED_LINE })
      }
    }
    // A guest's board is only what the live room says: an end, a drop or this effect's cleanup takes it down.
    if (role === 'guest') useCollabStats.getState().setGuestStats(null)
    imageFetches.abort()
    imageFetches = new AbortController()
    if (connection) {
      stopRoomPeople(connection)
      worldMutationBus.setSender(null)
      setWorldChatSender(null)
      setWorldChatImageSender(null)
      setWorldChatImageRemover(null)
      setCollabAvatarNotice(null)
      setOnlineModelNotice(null)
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

  const scheduleAgentsPush = (delayMs: number) => {
    if (agentsPushTimer !== null) window.clearTimeout(agentsPushTimer)
    agentsPushTimer = window.setTimeout(() => { agentsPushTimer = null; pushAgents() }, Math.max(0, delayMs))
  }

  const pushAgents = () => {
    if (!connection || (!connection.host && role !== 'peer' && role !== 'online') || !stillOurs()) return
    const sess = useCollabSession.getState()
    if (role === 'online' && !sess.onlineWorldIn) return
    const max = role === 'online'
      ? onlineSeatAgentLimit(sess.onlineIsHost, sess.onlineAgentsRoomCap)
      : role === 'peer'
        ? PEER_AGENTS_MAX
        : 12
    const cards = options.agentCards
      ? options.agentCards(max)
      : collabAgentCards(useOasisStore.getState() as unknown as Parameters<typeof collabAgentCards>[0]).slice(0, max)
    const text = JSON.stringify(cards)
    if (text === lastAgentsText) return
    if (role === 'online' || role === 'peer') {
      const wait = lastAgentsAt > 0 ? lastAgentsAt + PEER_AGENTS_EVERY_MS - Date.now() : 0
      if (wait > 0) {
        if (agentsPushTimer === null) scheduleAgentsPush(wait)
        return
      }
    }
    lastAgentsText = text
    lastAgentsAt = Date.now()
    connection.sendAgents(cards)
  }

  // The host's Company Mindcraft numbers (collab-stats.ts): only while the switch is on, at most one board in 10 s,
  // and taken down at once when it goes off.
  const sendStatsNow = () => {
    if (!connection?.host || !stillOurs() || !pendingStats) return
    const wait = lastStatsAt + STATS_GAP_MS - Date.now()
    if (wait > 0) {
      if (statsTimer === null) statsTimer = window.setTimeout(() => { statsTimer = null; sendStatsNow() }, wait)
      return
    }
    const text = JSON.stringify(pendingStats)
    pendingStats = null
    if (text === lastStatsText) return
    lastStatsText = text
    lastStatsAt = Date.now()
    connection.sendStats(JSON.parse(text) as CollabStats)
  }
  const readStats = async () => {
    if (!connection?.host || !stillOurs() || !useCollabStats.getState().share) return
    try {
      const response = await fetch('/api/village/company', { cache: 'no-store' })
      if (!response.ok) return
      const body = await response.json().catch(() => null) as { board?: CompanyBoard } | null
      const stats = collabStatsFromBoard(body?.board)
      if (!stats || !useCollabStats.getState().share || stopped) return
      pendingStats = stats
      sendStatsNow()
    } catch { /* the next read tries again */ }
  }
  const startStats = () => {
    lastStatsText = ''
    pendingStats = null
    const apply = (share: boolean) => {
      if (statsReadTimer !== null) window.clearInterval(statsReadTimer)
      if (statsTimer !== null) window.clearTimeout(statsTimer)
      statsReadTimer = statsTimer = null
      pendingStats = null
      if (share) {
        void readStats()
        statsReadTimer = window.setInterval(() => { void readStats() }, STATS_READ_MS)
      } else if (lastStatsText) {
        lastStatsText = ''
        if (connection?.host && stillOurs()) connection.sendStats(null)
      }
    }
    apply(useCollabStats.getState().share)
    unsubscribeStats = useCollabStats.subscribe((next, prev) => { if (next.share !== prev.share) apply(next.share) })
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

  // ── A visitor: the pass comes before the socket. ──
  /** The last answer was to wait: "Try again" is the same visit, in a new attempt. */
  let asksAgain = false
  const askVisitor = (question: VisitQuestion, waitSec?: number) => {
    detach()
    // A full world or a wait keeps what stands here. A door that asks who comes shows nothing of the world behind it.
    asksAgain = question === 'full' || question === 'crowd' || question === 'slow'
    if (!asksAgain) closeRestingModels()
    useCollabSession.setState({ visitQuestion: question, visitWaitSec: waitSec ?? null, status: 'idle', message: null })
  }
  const endVisit = (why: string) => {
    detach()
    closeRestingModels()
    const text = VISIT_LINES[why] ?? VISIT_LINES.gone
    useCollabSession.getState().stop(text)
    options.notice(text)
  }
  /** Still the visit this attempt began for. Leave and a new link end it at once; the cleanup of this attempt comes later. */
  const sameVisit = () => {
    const now = useCollabSession.getState()
    return !stopped && now.role === 'guest' && now.visitor && now.epoch === sessionEpoch
  }
  const openVisit = async () => {
    if (!sameVisit() || useCollabSession.getState().visitQuestion) return
    const kept = visitorPass.current()
    if (kept) { open(kept, false); return }
    const target = visitTarget()
    if (!target) { endVisit('gone'); return }
    const password = takeVisitPassword()
    const got = await visitorPass.get(target, password)
    if (!sameVisit()) return
    if (got.ok) { visitAdmitted(); open(got, true); return }
    const { why } = got
    if (why === 'busy' || why === 'network') { keepVisitPassword(password); retry() }
    else if (why === 'no-key' || why === 'off' || why === 'denied' || why === 'removed') endVisit(why)
    else askVisitor(why, got.retryAfterSec)
  }

  const open = (visit?: { session: string; worldId: string }, freshPass = false) => {
    if (stopped) return
    if (visitor && !visit) { void openVisit(); return }
    const state = useCollabSession.getState()
    const secret = role === 'host' && !state.room ? takeCollabSecret() : null
    const hostToken = role === 'host' ? state.hostToken() : null
    const onlineEnter = visit ? { session: visit.session, world: visit.worldId } : role === 'online' ? pendingEnter : null
    // A create's welcome after this attempt stopped would leave a room nobody holds the token for: it is ended.
    const creating = role === 'host' && !state.room
    if (role === 'host' && !secret && !hostToken) {
      state.stop('Paste the room secret to go online again.')
      return
    }
    if (role === 'online' && !onlineEnter) {
      state.beginRestoreLocal('Connection closed. Re-enter the Online World to reconnect.', { keepOnlineVisitTalk: true })
      restoreLocalWorldAfterOnline()
      return
    }
    const me = options.me()
    const helloSwitches = state.switches
    // Whose name travels with a shared body (a credit licence) is said before its first upload.
    setCollabAvatarNotice(text => { if (!stopped) options.notice(text) })
    setOnlineModelNotice(text => { if (!stopped) options.notice(text) })
    noteRoomPlaces(null)
    // A previous socket can still deliver a last frame after a reconnect.
    let source: CollabConnection | null = null
    connectToCollabRoom({
      role: visitor ? 'online' : role,
      visitor,
      // A peer or Online World visit is a local Oasis like the host's: it dials the public collab site.
      endpoint: role === 'guest' ? collabGuestEndpoint() : collabHostEndpoint(),
      secret,
      room: state.room,
      hostToken,
      onlineEnter,
      // A guest, peer, or non-host Online seat comes back to its own seat on its rejoin token.
      resume: role === 'host' ? null : collabResumeFor(visit?.worldId || state.room || state.onlineWorld?.id || null),
      me,
      sw: helloSwitches,
    }, {
      onPlayers: players => {
        if (stopped) return
        options.setPlayers(players)
        // Keep remote agents out of player arrival occupancy and solid body recovery lists (Merge Kid 5173).
        const people = players.filter(p => !p.isAgent)
        noteRoomPlaces(people.map(p => p.position), people.filter(p => p.role !== 'visitor').map(p => p.position))
        useCollabSession.getState().setPeople(people.filter(p => p.playerId.startsWith('collab:')).length)
      },
      onDirect: event => {
        if (source && source === connection && stillOurs()) receiveDirect(source, event)
      },
      onChat: chat => {
        // A peer takes no chat in: nothing of the room reaches its world chat (and so no agent's turn).
        if (stopped || role === 'peer') return
        // Filter incoming chat against our current talk switch (closes in-transit guest lines right after a
        // disconnected code-rotation welcome restores Nobody), while always preserving the player's own echo.
        const sess = useCollabSession.getState()
        const selfSid = connection?.sessionId || useWorldChat.getState().localSessionId
        const isOwn = Boolean(selfSid && chat.sid === selfSid)
        if (!isOwn) {
          if (online && isMuted(chat.sid)) return
          if (sess.switches.talk === 'none') return
          if (
            sess.switches.talk === 'host'
            && chat.sid !== 'agent'
            && sess.seats.some(s => s.sid === chat.sid && !s.host)
          ) return
        }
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
      onImage: image => {
        // Peers and Online Worlds (text-only v1: Hacker + Anorakdev) refuse pictures before loading any bytes.
        if (stopped || role === 'peer' || online || goneImages.has(image.id)) return
        const room = chatRoomId
        const signal = imageFetches.signal
        void loadCollabImage(image.id, signal).then(url => {
          if (!url) return
          // Stopped, left, another room, or the room took it back while it loaded: the URL goes at once.
          if (stopped || signal.aborted || chatRoomId !== room || goneImages.has(image.id)) { URL.revokeObjectURL(url); return }
          appendWorldChatImage({
            id: `collab-image-${image.id}`,
            worldId: options.worldId,
            sessionId: image.sid,
            displayName: image.name,
            color: image.color,
            text: 'sent a picture',
            createdAt: Date.now(),
          }, { id: image.id, url, w: image.w, h: image.h })
        })
      },
      onImagesGone: ids => {
        if (stopped || role === 'peer' || online) return
        for (const id of ids) goneImages.add(id)
        useWorldChat.getState().dropImages(ids)
      },
      onWorld: world => {
        if (stopped || (role !== 'guest' && role !== 'online')) return
        if (!stillOurs()) return
        const store = useOasisStore.getState()
        store.applyRoomWorldSnapshot(options.worldId, world as unknown as WorldState, { revision: 0, reason: 'refresh' })
        if (role === 'guest') markCollabGuestSnapshot()
        if (role === 'online') markCollabOnlineSnapshot()
      },
      onMutation: mutation => {
        if (stopped || !shouldApplyCollabMutation(role, mutation)) return
        worldMutationBus.applyIncoming(mutation as unknown as WorldMutation)
      },
      onWorldMeta: (worldMeta, canEdit, canSpeak) => {
        if (stopped || !online || !stillOurs()) return
        if (source && source !== connection) return
        useCollabSession.getState().setOnlineWorldMeta(worldMeta, canEdit, canSpeak)
        if (source) syncRoomPeople(source)
        voiceCall?.refresh()
        if (connection && !visitor) {
          worldMutationBus.setSender(canEdit ? (mutation => { if (stillOurs()) connection?.sendMutation(mutation) }) : null)
        }
      },
      onChatRefused: why => {
        if (stopped || !online) return
        const line = chatRefusedLine(why, useCollabSession.getState().onlineWorld?.speak)
        noteWorldChatRefused(line)
        if (!useWorldChat.getState().open) options.notice(line)
      },
      onKeptHere: () => { if (!stopped) options.notice('That is a file on this PC, so the others don’t see it here.') },
      onPass: () => visitorPass.confirmed(),
      onMutRefused: why => {
        if (stopped || role !== 'online') return
        options.notice(why === 'too big' ? 'Edit refused: Online World reached the 1.5 MB limit.' : 'This Online World is read-only right now.')
      },
      onMissionsChanged: rev => {
        if (stopped || role !== 'online') return
        const notify = (r: number) => {
          lastMissionsNotifyAt = Date.now()
          for (const listener of missionsListeners) {
            try { listener(r) } catch { /* listener error isolated */ }
          }
        }
        const wait = lastMissionsNotifyAt + 1000 - Date.now()
        if (wait <= 0) {
          pendingMissionsRev = null
          notify(rev)
        } else {
          pendingMissionsRev = rev
          if (missionsTimer === null) {
            missionsTimer = window.setTimeout(() => {
              missionsTimer = null
              if (!stopped && pendingMissionsRev !== null) {
                const nextRev = pendingMissionsRev
                pendingMissionsRev = null
                notify(nextRev)
              }
            }, wait)
          }
        }
      },
      onAgentsCap: max => {
        if (!stopped && role === 'online' && stillOurs()) {
          const sess = useCollabSession.getState()
          const prevCap = sess.onlineAgentsRoomCap
          const seatCap = onlineSeatAgentLimit(sess.onlineIsHost)
          const nextCap = max >= seatCap ? null : max
          const prevEff = prevCap === null ? seatCap : Math.min(seatCap, prevCap)
          const nextEff = nextCap === null ? seatCap : Math.min(seatCap, nextCap)
          // Allowance reopened: the server trimmed our previous send, so invalidate lastAgentsText
          // and let pushAgents schedule/send at the normal 2 s pace even if our card list looks unchanged (Merge Kid 5176).
          if (nextEff > prevEff) lastAgentsText = ''
          sess.setOnlineAgentsRoomCap(nextCap)
          if (nextEff > prevEff) pushAgents()
        }
      },
      onNeedWorld: () => { if (!stopped && role === 'host') pushWorld(true) },
      onStats: stats => { if (!stopped && role === 'guest') useCollabStats.getState().setGuestStats(stats) },
      onEnded: why => {
        if (superseded()) return
        if (visitor) {
          // The time is up, or the room server restarts: in again, with a new pass if this one is over.
          if (why === 'expired' || why === 'stopped') {
            detach()
            retry()
          } else endVisit(why)
          return
        }
        detach()
        const text = role === 'host'
          ? 'Your room is closed.'
          : why === 'deleted' ? 'This Online World was deleted by its owner.'
          : why === 'kicked' ? 'The host removed you from this room.'
          : why === 'elsewhere' ? 'You are in this room in another tab now.'
          : why === 'expired' ? 'This room has closed.' : 'The host closed this room.'
        if (role === 'online') {
          useCollabSession.getState().beginRestoreLocal(text)
          restoreLocalWorldAfterOnline()
        } else {
          useCollabSession.getState().stop(text)
        }
        options.notice(text)
      },
      onDropped: () => {
        if (superseded()) return
        detach()
        if (role === 'online' && !pendingEnter) {
          // A dropped connection does NOT end the Online World visit: keep the visit's talk switch for re-entry.
          useCollabSession.getState().beginRestoreLocal('Connection lost. Re-enter the Online World to reconnect.', { keepOnlineVisitTalk: true })
          restoreLocalWorldAfterOnline()
          return
        }
        retry()
      },
      onRoster: (seats, hidden) => {
        if (stopped || (source && source !== connection)) return
        useCollabSession.getState().setSeats(seats, hidden)
        if (source && online) syncRoomPeople(source)
        // Hacker Option (a) MUST #2: publishers MUST re-apply setTrackSubscriptionPermissions on EVERY players message.
        voiceCall?.refresh()
      },
      onVoiceWake: () => {
        if (stillOurs() && !useCollabSession.getState().switches.ghost) voiceCall?.wake()
      },
      onVoice: token => { if (stillOurs()) voiceCall?.token(token) },
      onVoiceAllow: sids => { if (stillOurs()) voiceCall?.allow(sids) },
      onVoiceRefused: why => { if (stillOurs()) voiceCall?.refused(why) },
      onVoiceOff: why => { if (stillOurs()) voiceCall?.off(why) },
      onSwitches: sw => {
        // The room server's echo of what it enforces: the panel shows that (the client sends nothing back for it).
        if (!stillOurs()) return
        const now = useCollabSession.getState().switches
        if (now.ghost !== sw.ghost || now.talk !== sw.talk || now.cards !== sw.cards) useCollabSession.getState().setSwitches(sw)
      },
      onInvite: room => {
        if (!stillOurs()) return
        const before = useCollabSession.getState().room
        useCollabSession.getState().rotated(room)
        // Still the same room under its new id: a reconnect's welcome keeps its chat.
        if (before && chatRoomId === before) chatRoomId = room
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
      source = next
      connection = next
      current = next
      if (role === 'online') {
        // Forget one-shot password immediately after welcome; keep world id + session only if needed for reconnect.
        pendingEnter = null
        if (next.world) {
          useCollabSession.getState().onlineWelcomed(next.world, next.canWrite, next.host, next.roomId, next.canSpeak)
        } else {
          useCollabSession.getState().welcomed(next.roomId, next.hostToken)
        }
        keepCollabResume(next.world?.id || next.roomId, next.resume, role)
      } else {
        useCollabSession.getState().welcomed(next.roomId, next.hostToken)
        keepCollabResume(next.roomId, next.resume, role)
        if (visitor) {
          visitorPass.confirmed()
          if (next.world) useCollabSession.getState().setOnlineWorldMeta(next.world, false, next.canSpeak)
          passTimer = window.setInterval(() => {
            void visitorPass.tend().then(session => { if (session && stillOurs()) connection?.sendPass(session) })
          }, VISIT_TEND_MS)
        }
      }
      options.setConnection(next)
      // Each room starts with an empty chat: nothing of an earlier room in this world shows here.
      takeRoomChat(next.roomId)
      if (online) startRoomPeople(next)
      // The switches (6A) follow the panel; one changed while the welcome was out goes now.
      if (useCollabSession.getState().switches !== helloSwitches) next.sendSwitches(useCollabSession.getState().switches)
      unsubscribeSwitches?.()
      unsubscribeSwitches = useCollabSession.subscribe((now, before) => {
        if (now.switches !== before.switches && stillOurs()) next.sendSwitches(now.switches)
        if (role === 'online' && stillOurs()) {
          if (now.onlineWorldIn && !before.onlineWorldIn) {
            // Wait one commit tick so VillageWorld's layout effect registers the online stations first.
            scheduleAgentsPush(50)
          } else if (
            now.onlineWorldIn !== before.onlineWorldIn
            || now.onlineIsHost !== before.onlineIsHost
            || now.onlineAgentsRoomCap !== before.onlineAgentsRoomCap
            || now.switches.cards !== before.switches.cards
          ) {
            pushAgents()
          }
        }
        // 8B: who this page hears follows the latest seats and its own talk switch at once; a ghost leaves voice.
        if (!voiceCall) return
        if (now.switches.ghost && !before.switches.ghost) voiceCall.off('ghost')
        else if (now.seats !== before.seats || now.switches.talk !== before.switches.talk) voiceCall.refresh()
      })
      if (role !== 'peer' && next.voice) {
        voiceCall = createCollabVoiceCall({
          seats: () => useCollabSession.getState().seats.map(seat => isMuted(seat.sid) ? { ...seat, muted: true } : seat),
          talk: () => useCollabSession.getState().switches.talk,
          sendWake: () => { if (stillOurs()) next.sendVoiceWake() },
          onSpeakers: names => useRoomSpeakers.setState(names, true),
          onTalk: status => useRoomTalk.setState(status, true),
          canTalk: () => stillOurs() && next.canTalk && !useCollabSession.getState().switches.ghost,
          ready: () => { if (stillOurs()) next.sendVoiceReady() },
          ask: on => { if (stillOurs()) next.sendVoice(on) },
          onState: (voice, line) => { if (stillOurs()) useCollabSession.getState().setVoice(voice, line) },
        })
        currentVoice = voiceCall
        stopVoiceFocus = watchVoiceFocus(voiceCall)
        stopMuteWatch = useRoomPeople.subscribe((now, before) => {
          if (now.threads !== before.threads && stillOurs()) voiceCall?.refresh()
        })
        useCollabSession.setState({ voiceOffered: true, voice: 'off', voiceLine: null })
      } else if (useCollabSession.getState().voiceLine !== null) {
        // A room without voice (or a peer seat) after one that had it: the old room's stopped line goes.
        useCollabSession.setState({ voiceLine: null })
      }
      if (role === 'peer') {
        // Pose (through the layer) and agents' cards only: no chat sender, no world edits out.
        worldMutationBus.setSender(null)
        setWorldChatSender(null)
        setWorldChatImageSender(null)
        lastAgentsText = ''
        lastAgentsAt = 0
        pushAgents()
        agentsTimer = window.setInterval(pushAgents, PEER_AGENTS_EVERY_MS)
        return
      }
      setWorldChatLocalSessionId(next.sessionId)
      setWorldChatSender(input => { if (stillOurs()) next.sendChat(input) })
      if (online) {
        // Online Worlds are text-only for now (Hacker + Anorakdev): never enable pasted picture sending or removal.
        setWorldChatImageSender(null)
        setWorldChatImageRemover(null)
      } else {
        setWorldChatImageSender(file => (stillOurs() ? sendCollabImage(file, stillOurs) : Promise.resolve('Pictures go to a room only.')))
        setWorldChatImageRemover(next.host ? sid => { if (stillOurs()) next.dropImagesOf(sid) } : null)
      }
      if (role === 'online') {
        // Online Oasis v1: server holds the snapshot; page NEVER sends snap, only live muts when canEdit is true,
        // plus sanitized local agent cards (up to 8 for owner, 4 per guest, 24 room cap) once the world is in.
        worldMutationBus.setSender(next.canWrite ? (mutation => { if (stillOurs()) next.sendMutation(mutation) }) : null)
        lastAgentsText = ''
        lastAgentsAt = 0
        if (useCollabSession.getState().onlineWorldIn) pushAgents()
        agentsTimer = window.setInterval(pushAgents, PEER_AGENTS_EVERY_MS)
      } else if (next.host) {
        // The owner's own edits go out at once; everything (his agents' too) follows in the next world push.
        worldMutationBus.setSender(mutation => { if (stillOurs()) next.sendMutation(mutation) })
        lastWorldText = ''
        lastAgentsText = ''
        lastAgentsAt = 0
        pushWorld(true)
        pushAgents()
        agentsTimer = window.setInterval(pushAgents, AGENTS_EVERY_MS)
        startStats()
      } else {
        worldMutationBus.setSender(null)
      }
    }).catch(error => {
      if (stopped) return
      if (visitor) {
        if (!(error instanceof CollabDenied)) { retry(); return }
        if (error.why === 'full' || error.why === 'crowd' || error.why === 'blocked') { askVisitor(error.why, error.retryAfterSec); return }
        // The pass is over (or the doors changed): once more with a new one, for which the server says why if it says no.
        visitorPass.spend()
        if (freshPass) askVisitor('again')
        else open()
        return
      }
      if (error instanceof CollabBusy) {
        pendingEnter = null
        const text = 'Online Oasis is busy checking passwords — try again in a few seconds.'
        if (role === 'online') {
          useCollabSession.getState().beginRestoreLocal(text, { keepOnlineVisitTalk: true })
          restoreLocalWorldAfterOnline()
        } else {
          useCollabSession.getState().stop(text)
        }
        options.notice(text)
        return
      }
      if (error instanceof CollabDenied) {
        pendingEnter = null
        if (role === 'online' && error.why === 'session') onlineApi.clearSession()
        const text = role === 'host'
          ? (state.room ? 'That room is gone. Go online again to open a new one.' : 'The room secret was not accepted.')
          : role === 'online'
            ? (error.why === 'session'
                ? 'Your online session expired — click Go Online again to reconnect.'
                : error.why === 'full'
                  ? 'That Online World is full right now.'
                  : 'Could not enter that Online World (check the code, link, or password).')
          : role === 'peer' ? 'That room is not open (closed, full, or a wrong link).' : 'This invite link no longer works. Ask the host for a new one.'
        if (role === 'online') {
          useCollabSession.getState().beginRestoreLocal(text, { keepOnlineVisitTalk: true })
          restoreLocalWorldAfterOnline()
        } else {
          useCollabSession.getState().stop(text)
        }
        options.notice(text)
        return
      }
      if (role === 'online') {
        pendingEnter = null
        const text = 'Could not connect to Online Oasis right now.'
        useCollabSession.getState().beginRestoreLocal(text, { keepOnlineVisitTalk: true })
        restoreLocalWorldAfterOnline()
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
    // Try again after a wait goes on with what stands here. Every other end of this attempt lets it go.
    const now = useCollabSession.getState()
    if (!(asksAgain && now.role === 'guest' && now.visitor && now.epoch === sessionEpoch + 1 && !now.visitQuestion)) closeRestingModels()
  }
}

/** 8B: the panel's Voice button (host or guest in a live room that offers voice). */
export function setCollabVoice(on: boolean): void {
  const session = useCollabSession.getState()
  if (!currentVoice || !session.voiceOffered || session.role === 'peer') return
  if (on && session.switches.ghost) { session.setVoice('off', 'Voice is off while you are a ghost.'); return }
  currentVoice.want(on)
}

/** Host: a new invite link; the old one stops working for anyone not already in (the room server enforces it). */
export function rotateCollabInvite(): void {
  if (current?.host) current.rotateInvite()
}

/** Host: removes one seat from the room; the room server closes it and gives the others a new invite. */
export function kickCollabSeat(sid: string): void {
  if (current?.host) current.kick(sid)
}

/**
 * Host: ends the room for everyone, whatever the connection is doing (live, waiting for its welcome, reconnecting).
 * Guest: leaves, and the page reloads into the lobby so nothing of the host's world stays in it.
 */
export function endCollabRoom(): void {
  const state = useCollabSession.getState()
  if (state.role === 'guest') {
    if (state.visitor) visitorPass.signOut()
    state.stop()
    if (typeof window !== 'undefined') window.location.replace(window.location.pathname || '/')
    return
  }
  if (state.role === 'online') {
    if (current) void current.dispose()
    state.beginRestoreLocal()
    restoreLocalWorldAfterOnline()
    return
  }
  if (state.role === 'host') {
    hostAttempt?.requestEnd()
    if (current?.host) current.end()
    else endRoomWithToken(state.room, state.hostToken(), lastMe)
  }
  state.stop()
}
