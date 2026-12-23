'use client'

/**
 * Online Oasis v1 UI Adapter — binds our collab session, REST client, perception fence, and reversible local-world
 * viewport swap to Hipster's OnlineUI contract (src/components/online/online-ui.tsx).
 *
 * Pure controller (`createOnlineUIController`) is framework-free and unit-tested directly; a thin React hook
 * (`useOnlineUIValue`) turns it into the `OnlineUI` object passed to `<OnlineUIProvider value={...}>`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useOasisStore } from '@/store/oasisStore'
import {
  hasInFlightWorldSave,
  hasPendingWorldSave,
  inFlightWorldIds,
  loadWorld,
  saveHadFailure,
  waitForWorldSaves,
} from '@/lib/forge/world-persistence'
import { isGoogleFormWorldObjects } from '@/lib/spatial-web'
import { cachedJsonInFlight, invalidateCachedJson } from '@/lib/cached-json'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import { onlineApi, OnlineApiError, type OnlineApiClient } from './collab-online-api'
import {
  collabInviteLink,
  collabVisitorLink,
  isCollabWorldFenced,
  parseOnlineJoinInput,
  setCollabMissionsVisible,
  useCollabSession,
} from './collab-session'
import { noteLeftHome } from './left-home'
import { endCollabRoom, onCollabMissionsChanged } from './collab-presence'
import {
  listModels, localSourceOf, modelsToSend, rememberLocalSource, rememberSent, sendResultLine, sendWorldModels, staysHereLine, type ListedModel,
} from './online-world-upload'
import {
  cleanOnlineText,
  formatOnlineMissionPrompt,
  ONLINE_LIMITS,
  type OnlineMission as ServerOnlineMission,
  type OnlineMissionStatus,
  type OnlineSpeak,
  type OnlineVisibility,
  type OnlineWorldMeta,
  type OnlineWorldPublicCard,
  type OnlineWorldRevision,
} from './collab-online-types'

// Mirrors Hipster's src/components/online/online-ui.tsx contract verbatim (zero import coupling until branches merge).
export interface AdapterWorldOptions {
  name: string
  visibility: OnlineVisibility
  anyoneCanEdit: boolean
  pvpEnabled: boolean
  speak?: OnlineSpeak
  visitorVoice?: boolean
}

export interface AdapterOnlineWorld extends AdapterWorldOptions {
  id: string
  icon?: string
  thumbnailUrl?: string | null
  owned: boolean
  hasPassword: boolean
  guessingLocked?: boolean
  /** Imported from a world on this PC: its models can be sent from here. */
  canSendModels?: boolean
  code?: string | null
  revisions?: readonly OnlineWorldRevision[]
}

export interface AdapterOnlineMission {
  id: string
  num?: number
  title: string
  notes: string
  status: OnlineMissionStatus
  assigneeName?: string | null
  createdByName?: string
  claimCode?: string | null
  prNumber?: number | null
  landedByGithub?: string | null
  xpAwarded?: number
  xpPendingCap?: boolean
  updatedAt?: number
  canClaim: boolean
  canSetStatus: boolean
}

export type AdapterOnlineAction =
  | { type: 'go-online' | 'go-there' | 'go-local' }
  | { type: 'join'; invite: string; password?: string }
  | { type: 'enter'; id: string; password?: string }
  | { type: 'create'; options: AdapterWorldOptions; password?: string }
  | { type: 'settings'; id: string; options: AdapterWorldOptions; password?: string | null }
  | { type: 'list-revisions' | 'rotate-code'; id: string }
  | { type: 'restore-revision'; id: string; rev: number }
  | { type: 'delete-world'; id: string }
  | { type: 'import'; localId: string; visibility: 'private'; models?: readonly string[] }
  | { type: 'send-models'; id: string; models: readonly string[] }
  | { type: 'add-mission'; title: string; notes: string }
  | { type: 'claim'; id: string }
  | { type: 'status'; id: string; status: OnlineMissionStatus }
  | {
      type: 'run-mission-agent'
      id: string
      num: number
      expectedUpdatedAt: number
      expectedTitle: string
      expectedNotes: string
      expectedAuthor: string
      confirmedPrompt: string
    }

export interface AdapterOnlineUI {
  generation: number
  connected: boolean
  /** False: signed in or not, the lists are still to come. */
  listed?: boolean
  creator: boolean
  setMissionsVisible: (visible: boolean) => void
  busy?: string
  notice?: string
  /** Where the player is on the way to, from the click until the world is in. */
  going?: string
  /** The world made or imported last from this page. */
  fresh?: string
  worlds: readonly AdapterOnlineWorld[]
  missions: readonly AdapterOnlineMission[]
  canRunMissionAgent?: boolean
  room: { worldId: string; name: string; code?: string; inviteLink?: string; visitorLink?: string } | null
  run: (action: AdapterOnlineAction) => Promise<boolean>
  listModels?: (of: { localId: string } | { worldId: string }) => Promise<ListedModel[] | null>
}

export const goingLine = (name: string) => `Going to ${name}…`

const LAST_VISITED_KEY = 'oasis-online-last-world'
/** Kept on this PC only. */
export function lastOnlineWorld(): string | null {
  try { return window.localStorage.getItem(LAST_VISITED_KEY) } catch { return null }
}
export function rememberOnlineWorld(id: string): void {
  try { window.localStorage.setItem(LAST_VISITED_KEY, id) } catch { /* the list then keeps its own order */ }
}

export const ONLINE_XP_BATCH_MAX = 50
export const FAILED_XP_BACKOFF_MS = 60_000
const CAPPED_BACKOFF_MS = 10 * 60_000

/** Refresh /api/profile after booking XP without delaying the booking call: if an older GET is in flight, wait for it then re-fetch. */
export function refreshProfileCacheAfterXp(url = '/api/profile'): void {
  const pending = cachedJsonInFlight(url)
  if (pending) {
    void pending.finally(() => { void invalidateCachedJson(url) })
    return
  }
  void invalidateCachedJson(url)
}

export interface OnlineXpBookResult {
  bookedIds: string[]
  cappedIds?: string[]
  xpAwarded: number
  capped?: boolean
}

export const ONLINE_ENTER_SAVE_TIMEOUT_MS = 8000
const ONLINE_ENTER_SAVE_FAIL_LINE = 'Could not save your last local changes before going online. Stayed in your local world.'
const ONLINE_ENTER_SAVE_TIMEOUT_LINE = 'Your local world took too long to save. Stayed in your local world.'

/**
 * Sends any waiting local edit (including 100 ms delayed store timers) and waits for ALL in-flight local world save
 * chains to settle before entering an Online World (Anorakdev + Hacker 8/8b + Merge Goat #2). Keeps the save fence
 * strict (never loosens it) and stays local if any flushed or waited-on world save fails, is refused, or times out.
 */
export async function flushLocalSavesBeforeOnline(timeoutMs = ONLINE_ENTER_SAVE_TIMEOUT_MS): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (isCollabWorldFenced()) return { ok: true }
  const deadline = Date.now() + Math.max(50, timeoutMs)
  const trackedWorlds = new Set<string>()
  for (let pass = 0; pass < 4; pass += 1) {
    if (isCollabWorldFenced()) return { ok: true }
    const store = useOasisStore.getState()
    const localId = store.isViewMode
      ? (store.isViewModeEditable ? store.viewingWorldId : null)
      : store.activeWorldId
    if (localId) trackedWorlds.add(localId)
    for (const wid of inFlightWorldIds()) trackedWorlds.add(wid)
    const writableLocal = store.isViewMode
      ? Boolean(store.isViewModeEditable && store.viewingWorldId)
      : Boolean(store.activeWorldId) && (
          store.worldRegistry.length === 0
          || store.worldRegistry.some(w => w.id === store.activeWorldId && w.canWrite === true)
        )
    const shouldFlush = writableLocal && store._worldReady && (
      hasPendingWorldSave()
      || (pass === 0 && Boolean(localId && saveHadFailure(localId)))
    )
    if (shouldFlush && localId) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) return { ok: false, reason: ONLINE_ENTER_SAVE_TIMEOUT_LINE }
      let timer: ReturnType<typeof setTimeout> | null = null
      const outcome = await Promise.race([
        store.saveWorldNow().then(res => ({ kind: 'done' as const, res })),
        new Promise<{ kind: 'timeout' }>(resolve => { timer = setTimeout(() => resolve({ kind: 'timeout' }), remaining) }),
      ])
      if (timer !== null) clearTimeout(timer)
      if (outcome.kind === 'timeout') return { ok: false, reason: ONLINE_ENTER_SAVE_TIMEOUT_LINE }
      if (!outcome.res || outcome.res.conflict || outcome.res.saved === false) {
        return { ok: false, reason: ONLINE_ENTER_SAVE_FAIL_LINE }
      }
    }
    // Wait for ALL in-flight world save chains (not only the active world — Merge Goat #2: a slow save of a
    // recently-left world A must finish before the fence drops it).
    for (const wid of inFlightWorldIds()) trackedWorlds.add(wid)
    if (hasInFlightWorldSave()) {
      const remaining = deadline - Date.now()
      if (remaining <= 0) return { ok: false, reason: ONLINE_ENTER_SAVE_TIMEOUT_LINE }
      const waited = await waitForWorldSaves(undefined, remaining)
      if (waited === 'timeout') return { ok: false, reason: ONLINE_ENTER_SAVE_TIMEOUT_LINE }
    }
    // Check EVERY tracked world before returning ok, even when none remain in flight (Hacker order test: A failed
    // first while B was flushing, then B succeeded leaving zero in-flight chains).
    for (const wid of trackedWorlds) {
      if (saveHadFailure(wid)) return { ok: false, reason: ONLINE_ENTER_SAVE_FAIL_LINE }
    }
    if (!hasPendingWorldSave() && !hasInFlightWorldSave()) return { ok: true }
  }
  return { ok: false, reason: ONLINE_ENTER_SAVE_TIMEOUT_LINE }
}

export interface OnlineUIControllerDeps {
  api: OnlineApiClient
  loadLocalWorld: (localId: string) => Promise<{ meta?: { name?: string; icon?: string }; state: Record<string, unknown> } | null>
  currentLocalWorldId: () => string | null
  /** Checked before AND again right after ensureSession() (a player may enter a Google Form or lose their local world mid-handshake). */
  canEnterOnline?: () => { ok: true } | { ok: false; reason: string }
  /** The online world this PC was in last. It stands on top, and "Go Online" knows it. */
  lastVisited?: () => string | null
  /** Flush any waiting local edit and wait for in-flight saves before raising the online save fence. */
  flushLocalSaves?: () => Promise<{ ok: true } | { ok: false; reason: string }>
  localDisplayName: () => string
  startEnter: (payload: { session: string; world?: string; code?: string; invite?: string; password?: string }, returnLocalWorldId: string | null) => void
  leaveRoom: () => void
  setMissionsFence: (visible: boolean) => void
  /** Books a batch (<= 50) of server-verified landed PR awards into the local work book. */
  bookOnlineMissions?: (input: { origin: string; missionIds: string[] }) => Promise<OnlineXpBookResult>
  /** Spawns a fresh isolated Claude builder in a clean git-archive copy via the local engine WebSocket. */
  runOnlineMission?: (input: { num: number; title: string; notes: string; author: string; confirmedPrompt: string }) => Promise<{ agentId: string; name: string; cwd: string; commit?: string }>
  now?: () => number
  onChange: () => void
}

function mergeWorlds(
  mine: readonly OnlineWorldMeta[],
  pub: readonly OnlineWorldPublicCard[],
  revisionsByWorld: ReadonlyMap<string, readonly OnlineWorldRevision[]>,
  liveWorld: OnlineWorldMeta | null,
): AdapterOnlineWorld[] {
  const byId = new Map<string, AdapterOnlineWorld>()
  for (const w of mine) {
    byId.set(w.id, {
      id: w.id,
      name: w.name,
      icon: w.icon,
      visibility: w.visibility,
      anyoneCanEdit: w.anyoneCanEdit,
      pvpEnabled: w.pvp,
      speak: w.speak,
      visitorVoice: w.visitorVoice === true,
      owned: true,
      hasPassword: w.hasPassword,
      guessingLocked: w.guessingLocked,
      code: w.visibility === 'private' ? null : w.code,
      revisions: revisionsByWorld.get(w.id),
      canSendModels: localSourceOf(w.id) !== null,
    })
  }
  for (const w of pub) {
    if (byId.has(w.id)) continue
    byId.set(w.id, {
      id: w.id,
      name: w.name,
      icon: w.icon,
      visibility: 'public',
      anyoneCanEdit: w.anyoneCanEdit,
      pvpEnabled: w.pvp,
      owned: w.mine,
      hasPassword: w.hasPassword,
    })
  }
  // Reconcile live metadata from WS `{t:'world'}` so changes made in another session update the directory & owner row at once.
  if (liveWorld) {
    const existing = byId.get(liveWorld.id)
    if (liveWorld.mine) {
      byId.set(liveWorld.id, {
        ...(existing || {}),
        id: liveWorld.id,
        name: liveWorld.name,
        icon: liveWorld.icon,
        visibility: liveWorld.visibility,
        anyoneCanEdit: liveWorld.anyoneCanEdit,
        pvpEnabled: liveWorld.pvp,
        speak: liveWorld.speak,
        visitorVoice: liveWorld.visitorVoice === true,
        owned: true,
        hasPassword: liveWorld.hasPassword,
        guessingLocked: liveWorld.guessingLocked,
        code: liveWorld.visibility === 'private' ? null : liveWorld.code,
        revisions: revisionsByWorld.get(liveWorld.id) ?? existing?.revisions,
      })
    } else if (liveWorld.visibility === 'public') {
      byId.set(liveWorld.id, {
        ...(existing || {}),
        id: liveWorld.id,
        name: liveWorld.name,
        icon: liveWorld.icon,
        visibility: 'public',
        anyoneCanEdit: liveWorld.anyoneCanEdit,
        pvpEnabled: liveWorld.pvp,
        owned: false,
        hasPassword: liveWorld.hasPassword,
      })
    } else if (existing && !existing.owned) {
      // A public world switched to private/unlisted by its owner drops out of a non-owner's public directory.
      byId.delete(liveWorld.id)
    }
  }
  return [...byId.values()]
}

function mapMissions(list: readonly ServerOnlineMission[], cappedIds?: ReadonlySet<string>): AdapterOnlineMission[] {
  return list.map(m => {
    const xpAwarded = typeof m.xpAwarded === 'number' && Number.isFinite(m.xpAwarded) && m.xpAwarded > 0 ? m.xpAwarded : 0
    const sealed = xpAwarded > 0 || (typeof m.xpAwardedAt === 'number' && Number.isFinite(m.xpAwardedAt) && m.xpAwardedAt > 0)
    return {
      id: m.id,
      num: typeof m.num === 'number' && Number.isFinite(m.num) && m.num > 0 ? m.num : undefined,
      title: m.title,
      notes: m.notes,
      status: m.status,
      assigneeName: m.assigneeName ?? null,
      createdByName: m.createdByName,
      claimCode: typeof m.claimCode === 'string' ? m.claimCode : null,
      prNumber: typeof m.prNumber === 'number' && Number.isFinite(m.prNumber) && m.prNumber > 0 ? m.prNumber : null,
      landedByGithub: typeof m.landedByGithub === 'string' ? m.landedByGithub : null,
      xpAwarded,
      xpPendingCap: Boolean(cappedIds?.has(m.id)),
      updatedAt: typeof m.updatedAt === 'number' && Number.isFinite(m.updatedAt) ? m.updatedAt : undefined,
      // Hipster + Goat (M): third player cannot claim an already-assigned mission; sealed/awarded missions cannot change.
      canClaim: !sealed && !m.claimedByMe && m.status !== 'done' && (m.assigneeName == null || m.mine),
      canSetStatus: !sealed && (m.mine || m.claimedByMe),
    }
  })
}

export function createOnlineUIController(deps: OnlineUIControllerDeps) {
  let generation = 0
  let connected = false
  let creator = false
  let busy: string | undefined
  let notice: string | undefined
  let going: string | undefined
  let fresh: string | undefined
  /** The lists have come since the sign-in. A sign-in can stand while they failed. */
  let listed = false
  /** The last trip's failure or drop is still to be said here (the session holds the sentence). */
  let tripped = false
  let myWorlds: OnlineWorldMeta[] = []
  let publicWorlds: OnlineWorldPublicCard[] = []
  let missions: ServerOnlineMission[] = []
  const revisionsByWorld = new Map<string, readonly OnlineWorldRevision[]>()
  let lastRoomInfo: AdapterOnlineUI['room'] = null
  /** The room server takes visitors by link (it says so at the sign-in). */
  let visitorLinks = false
  // In-memory only (Hacker note 2 / Goat note 1): if an older Oasis or restored backup drops onlineMissionXp,
  // reloading the page asks once and heals automatically; the local book replies 'duplicate' otherwise.
  const bookedByOrigin = new Map<string, Set<string>>()
  const cappedMissionIds = new Set<string>()
  const inFlightBooking = new Set<string>()
  let bookingQueue: Promise<void> = Promise.resolve()
  let cappedUntil = 0
  let failedUntil = 0
  const clock = () => (deps.now ? deps.now() : Date.now())

  const emit = () => deps.onChange()

  function bookedSetFor(origin: string): Set<string> {
    let set = bookedByOrigin.get(origin)
    if (!set) {
      set = new Set<string>()
      bookedByOrigin.set(origin, set)
    }
    return set
  }

  function scheduleXpBooking(list: readonly ServerOnlineMission[]): void {
    const booker = deps.bookOnlineMissions
    if (!booker || !connected) return
    const now = clock()
    if (now < cappedUntil || now < failedUntil) return
    const sess = deps.api.peekSession()
    const origin = sess?.origin
    if (!origin) return
    const booked = bookedSetFor(origin)
    const eligible: string[] = []
    for (const m of list) {
      if (
        m.claimedByMe === true
        && typeof m.prNumber === 'number' && Number.isFinite(m.prNumber) && m.prNumber > 0
        && typeof m.xpAwarded === 'number' && Number.isFinite(m.xpAwarded) && m.xpAwarded > 0
        && typeof m.xpAwardedAt === 'number' && Number.isFinite(m.xpAwardedAt) && m.xpAwardedAt > 0
        && !booked.has(m.id)
        && !inFlightBooking.has(m.id)
      ) {
        eligible.push(m.id)
      }
    }
    if (!eligible.length) return
    const runGen = generation
    const chunks: string[][] = []
    for (let i = 0; i < eligible.length; i += ONLINE_XP_BATCH_MAX) {
      chunks.push(eligible.slice(i, i + ONLINE_XP_BATCH_MAX))
    }
    for (const id of eligible) inFlightBooking.add(id)
    bookingQueue = bookingQueue.then(async () => {
      let stopped = false
      for (const chunk of chunks) {
        const t = clock()
        if (stopped || !connected || generation !== runGen || t < cappedUntil || t < failedUntil) {
          for (const id of chunk) inFlightBooking.delete(id)
          continue
        }
        try {
          const res = await booker({ origin, missionIds: chunk })
          const chunkSet = new Set(chunk)
          const confirmed = Array.isArray(res?.bookedIds)
            ? res.bookedIds.filter(id => typeof id === 'string' && chunkSet.has(id))
            : []
          const newlyCapped = Array.isArray(res?.cappedIds)
            ? res.cappedIds.filter(id => typeof id === 'string' && chunkSet.has(id))
            : []
          let capChanged = false
          for (const id of confirmed) {
            booked.add(id)
            if (cappedMissionIds.delete(id)) capChanged = true
          }
          for (const id of newlyCapped) {
            if (!cappedMissionIds.has(id)) {
              cappedMissionIds.add(id)
              capChanged = true
            }
          }
          if (capChanged) emit()
          if (res?.capped || newlyCapped.length > 0) {
            cappedUntil = clock() + CAPPED_BACKOFF_MS
            stopped = true
          }
        } catch {
          // Transient error / non-2xx: leave every ID unbooked and pause 60 s so mission refreshes do not burn sign-in limits.
          failedUntil = clock() + FAILED_XP_BACKOFF_MS
          stopped = true
        } finally {
          for (const id of chunk) inFlightBooking.delete(id)
        }
      }
    }).catch(() => {})
  }

  async function refreshLists(): Promise<void> {
    const [mine, pub, miss] = await Promise.all([
      deps.api.listMyWorlds(),
      deps.api.listPublicWorlds(0),
      deps.api.listMissions(),
    ])
    myWorlds = mine
    publicWorlds = pub.worlds
    missions = miss.missions
    listed = true
    scheduleXpBooking(missions)
  }

  async function refreshMissionsOnly(): Promise<void> {
    if (!connected) return
    try {
      const miss = await deps.api.listMissions()
      missions = miss.missions
      scheduleXpBooking(missions)
      emit()
    } catch { /* next action or notification refreshes */ }
  }

  function safeFailure(err: unknown, fallback: string): false {
    notice = err instanceof OnlineApiError ? err.userMessage : fallback
    return false
  }

  function checkJoinEligible(): { ok: true; localWorldId: string } | { ok: false; reason: string } {
    const custom = deps.canEnterOnline?.()
    if (custom && !custom.ok) return custom
    const localWorldId = deps.currentLocalWorldId()
    if (!localWorldId) return { ok: false, reason: 'Open a local world before entering an Online World.' }
    return { ok: true, localWorldId }
  }

  /** Sends a local world's own models to its online copy and says in one line how it went. */
  async function sendModels(worldId: string, state: Record<string, unknown>, chosen: readonly string[]): Promise<string> {
    const result = await sendWorldModels(worldId, state, chosen, { api: deps.api }, (done, total) => {
      busy = done < total ? `Sending model ${done + 1} of ${total}…` : 'Putting the models in place…'
      emit()
    })
    return sendResultLine(result)
  }

  /** The models of a local world, or of the one an online world came from, for the owner to tick. */
  async function modelsOf(of: { localId: string } | { worldId: string }): Promise<ListedModel[] | null> {
    const source = 'worldId' in of ? localSourceOf(of.worldId) : null
    const localId = 'localId' in of ? of.localId : source?.from
    const loaded = localId ? await deps.loadLocalWorld(localId).catch(() => null) : null
    return loaded && listModels(loaded.state, source && (source.models ?? []))
  }

  const nameOf = (id: string) => {
    const world = [...myWorlds, ...publicWorlds].find(w => w.id === id)
    return (world && cleanOnlineText(world.name, 64)) || 'the online world'
  }

  /** The worlds "Go Online" may mean: the player's own, and the last one they were in. */
  function destinations(): string[] {
    const last = deps.lastVisited?.()
    const ids = new Set(myWorlds.map(w => w.id))
    if (last && publicWorlds.some(w => w.id === last)) ids.add(last)
    return [...ids]
  }

  async function signIn(): Promise<string> {
    const sess = await deps.api.ensureSession()
    connected = true
    creator = sess.creator
    visitorLinks = sess.visitorLink === true
    return sess.session
  }

  async function signInWithLists(): Promise<void> {
    await signIn()
    cappedUntil = 0
    failedUntil = 0
    cappedMissionIds.clear()
    generation += 1
    await refreshLists()
  }

  /** Takes the player into an online world. True once the page is on its way: the room answers after that. */
  async function goIn(where: { world?: string; code?: string; invite?: string; password?: string }, name: string): Promise<boolean> {
    const before = checkJoinEligible()
    if (!before.ok) { notice = before.reason; return false }
    going = name
    busy = goingLine(name)
    emit()
    const session = await signIn()
    const mid = checkJoinEligible()
    if (!mid.ok) { notice = mid.reason; return false }
    let after: { ok: true; localWorldId: string } | null = null
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (deps.flushLocalSaves) {
        const flushed = await deps.flushLocalSaves()
        if (!flushed.ok) { notice = flushed.reason; return false }
      }
      const eligible = checkJoinEligible()
      if (!eligible.ok) { notice = eligible.reason; return false }
      // Same-tick check right before startEnter (no await between): never enter while a fresh edit or save is pending.
      if (!deps.flushLocalSaves || (!hasPendingWorldSave() && !hasInFlightWorldSave())) {
        after = eligible
        break
      }
    }
    if (!after) { notice = ONLINE_ENTER_SAVE_TIMEOUT_LINE; return false }
    tripped = true
    deps.startEnter({ session, ...where }, after.localWorldId)
    return true
  }

  /** A world that has just come to be: in they go. It exists whatever the trip does, so the line about it stays. */
  async function goInNew(world: OnlineWorldMeta, said: string): Promise<true> {
    const went = await goIn({ world: world.id }, nameOf(world.id)).catch(err => safeFailure(err, 'Press Enter to go there.'))
    if (!went) going = undefined
    notice = went || !notice ? said : `${said} ${notice}`
    return true
  }

  async function run(action: AdapterOnlineAction): Promise<boolean> {
    notice = undefined
    going = undefined
    tripped = false
    try {
      switch (action.type) {
        case 'go-online': {
          busy = 'Connecting to Online Oasis…'
          emit()
          await signInWithLists()
          return true
        }
        // The button. With one place to go it goes; otherwise the list is on screen and asks.
        case 'go-there': {
          busy = 'Finding your online worlds…'
          emit()
          await signInWithLists()
          const [only, ...others] = destinations()
          const asksPassword = !myWorlds.some(w => w.id === only) && publicWorlds.some(w => w.id === only && w.hasPassword)
          return !only || others.length || asksPassword ? true : await goIn({ world: only }, nameOf(only))
        }
        case 'go-local': {
          busy = 'Returning to Local Oasis…'
          emit()
          deps.leaveRoom()
          await deps.api.revokeSession()
          connected = false
          creator = false
          fresh = undefined
          listed = false
          myWorlds = []
          publicWorlds = []
          missions = []
          revisionsByWorld.clear()
          cappedMissionIds.clear()
          generation += 1
          return true
        }
        case 'enter': {
          return await goIn({ world: action.id, ...(action.password ? { password: action.password } : {}) }, nameOf(action.id))
        }
        case 'join': {
          const parsed = parseOnlineJoinInput(action.invite)
          if (!parsed) {
            notice = 'Enter a valid 6-character code or invite link.'
            return false
          }
          return await goIn({ ...parsed, ...(action.password ? { password: action.password } : {}) }, 'the online world')
        }
        case 'create': {
          busy = 'Creating Online World…'
          emit()
          const world = await deps.api.createWorld({
            name: action.options.name,
            visibility: action.options.visibility,
            anyoneCanEdit: action.options.anyoneCanEdit,
            pvp: action.options.pvpEnabled,
            ...(action.password ? { password: action.password } : {}),
          })
          myWorlds = [world, ...myWorlds.filter(w => w.id !== world.id)]
          fresh = world.id
          return await goInNew(world, `Created "${world.name}".`)
        }
        case 'import': {
          busy = 'Importing local world…'
          emit()
          const loaded = await deps.loadLocalWorld(action.localId)
          if (!loaded) {
            notice = 'Could not read that local world.'
            return false
          }
          const world = await deps.api.importLocalWorld({
            name: loaded.meta?.name || 'Imported World',
            icon: loaded.meta?.icon,
            snapshot: loaded.state,
          })
          myWorlds = [world, ...myWorlds.filter(w => w.id !== world.id)]
          fresh = world.id
          const chosen = [...action.models ?? []]
          const own = modelsToSend(loaded.state).length > 0
          const noted = rememberLocalSource(world.id, { from: action.localId, models: chosen }) || !own
          const models = await sendModels(world.id, loaded.state, chosen) || (own ? 'None of its models was sent.' : '')
          const later = noted ? '' : 'This PC could not note which world it came from (its browser storage is full or blocked), so its settings have no Send models.'
          return await goInNew(world, [`Imported "${world.name}" as Private.`, models, later, staysHereLine(loaded.state)].filter(Boolean).join(' '))
        }
        case 'send-models': {
          busy = 'Reading your local world…'
          emit()
          const source = localSourceOf(action.id)
          const loaded = source ? await deps.loadLocalWorld(source.from) : null
          if (!source || !loaded) {
            notice = 'The local world this one came from is not on this PC any more.'
            return false
          }
          // Only what was ticked just now. The note of it is where the list starts next time, and never a permission.
          const chosen = [...action.models ?? []]
          rememberLocalSource(action.id, { from: source.from, models: chosen })
          notice = await sendModels(action.id, loaded.state, chosen)
            || (modelsToSend(loaded.state).length ? 'No model is ticked, so nothing was sent.' : 'Your local world has no models of its own to send.')
          return true
        }
        case 'settings': {
          busy = 'Saving Online World settings…'
          emit()
          const world = await deps.api.updateWorldSettings(action.id, {
            name: action.options.name,
            visibility: action.options.visibility,
            anyoneCanEdit: action.options.anyoneCanEdit,
            pvp: action.options.pvpEnabled,
            ...(typeof action.options.visitorVoice === 'boolean' ? { visitorVoice: action.options.visitorVoice } : {}),
            ...(action.options.speak ? { speak: action.options.speak } : {}),
            ...(action.password !== undefined ? { password: action.password } : {}),
          })
          myWorlds = myWorlds.map(w => (w.id === world.id ? world : w))
          notice = 'World settings saved.'
          return true
        }
        case 'rotate-code': {
          busy = 'Rotating room code…'
          emit()
          const world = await deps.api.updateWorldSettings(action.id, { rotateCode: true })
          myWorlds = myWorlds.map(w => (w.id === world.id ? world : w))
          notice = 'New room code created. The old code no longer works.'
          return true
        }
        case 'list-revisions': {
          busy = 'Loading revisions…'
          emit()
          const revs = await deps.api.listRevisions(action.id)
          revisionsByWorld.set(action.id, revs)
          return true
        }
        case 'restore-revision': {
          busy = 'Restoring revision…'
          emit()
          const world = await deps.api.restoreRevision(action.id, action.rev)
          myWorlds = myWorlds.map(w => (w.id === world.id ? world : w))
          rememberSent(action.id, null)
          notice = `Restored revision #${action.rev}.${localSourceOf(action.id) ? ' If models are missing in it, press Send models.' : ''}`
          return true
        }
        case 'delete-world': {
          busy = 'Deleting Online World…'
          emit()
          await deps.api.deleteWorld(action.id)
          myWorlds = myWorlds.filter(w => w.id !== action.id)
          publicWorlds = publicWorlds.filter(w => w.id !== action.id)
          revisionsByWorld.delete(action.id)
          rememberLocalSource(action.id, null)
          notice = 'Online World deleted.'
          return true
        }
        case 'add-mission': {
          busy = 'Adding mission…'
          emit()
          const mission = await deps.api.createMission({
            title: action.title,
            notes: action.notes,
            createdByName: deps.localDisplayName(),
          })
          missions = [mission, ...missions.filter(m => m.id !== mission.id)]
          return true
        }
        case 'claim': {
          busy = 'Claiming mission…'
          emit()
          const res = await deps.api.updateMission(action.id, {
            claim: true,
            assigneeName: deps.localDisplayName(),
          })
          if (res.mission) missions = missions.map(m => (m.id === action.id ? res.mission! : m))
          return true
        }
        case 'status': {
          busy = 'Updating mission…'
          emit()
          const res = await deps.api.updateMission(action.id, { status: action.status })
          if (res.mission) missions = missions.map(m => (m.id === action.id ? res.mission! : m))
          return true
        }
        case 'run-mission-agent': {
          if (!deps.runOnlineMission) {
            notice = 'Local agent engine is not available here.'
            return false
          }
          // Merge Kid PAGE HOLD 4427: bind confirmation synchronously to the reviewed mission snapshot so a board
          // refresh between preview and Confirm (even before React repaints) can never send unreviewed text.
          const live = missions.find(m => m.id === action.id)
          if (!live) {
            notice = 'That mission is no longer on the board.'
            return false
          }
          const liveTitle = cleanOnlineText(live.title, ONLINE_LIMITS.missionTitle, false) ?? ''
          const liveNotes = cleanOnlineText(live.notes, ONLINE_LIMITS.missionNotes, true) ?? ''
          const liveAuthor = (cleanOnlineText(live.createdByName || '', ONLINE_LIMITS.personName, false) || 'Unknown').replace(/"/g, "'").replace(/\]/g, ')')
          const liveNum = typeof live.num === 'number' && Number.isSafeInteger(live.num) ? live.num : 0
          const formatted = formatOnlineMissionPrompt({ num: liveNum, title: liveTitle, notes: liveNotes, author: liveAuthor })
          if (
            !formatted.ok
            || liveNum !== action.num
            || live.updatedAt !== action.expectedUpdatedAt
            || liveTitle !== action.expectedTitle
            || liveNotes !== action.expectedNotes
            || liveAuthor !== action.expectedAuthor
            || (action.confirmedPrompt !== formatted.stamped && action.confirmedPrompt !== formatted.prompt)
          ) {
            notice = 'That mission changed while you were reviewing it. Review the updated text before starting.'
            return false
          }
          busy = `Starting isolated builder for #${liveNum}…`
          emit()
          try {
            const started = await deps.runOnlineMission({
              num: liveNum,
              title: liveTitle,
              notes: liveNotes,
              author: liveAuthor,
              confirmedPrompt: formatted.stamped,
            })
            const q = "'" + started.cwd.replace(/['\u2018-\u201b]/g, '$&$&') + "'"
            notice = `Started isolated builder "${started.name}" in ${started.cwd}. Review every change by running (1) git -C ${q} add -A -f and, once that succeeds, (2) git -C ${q} diff --cached --text`
            return true
          } catch (err) {
            notice = err instanceof Error && err.message && err.message.length <= 160
              ? err.message
              : 'Could not start an isolated builder right now.'
            return false
          }
        }
      }
    } catch (err) {
      return safeFailure(err, 'Could not complete that Online Oasis action.')
    } finally {
      busy = undefined
      emit()
    }
  }

  function snapshot(sessionState: {
    role: string | null
    restoringLocal: boolean
    onlineWorld: OnlineWorldMeta | null
    onlineIsHost: boolean
    room: string | null
    message: string | null
    onlineWorldIn?: boolean
  }): AdapterOnlineUI {
    let room: AdapterOnlineUI['room'] = null
    if (sessionState.role === 'online' && sessionState.onlineWorld) {
      const w = sessionState.onlineWorld
      const canShare = sessionState.onlineIsHost && w.mine
      const visitorLink = canShare && visitorLinks ? collabVisitorLink(w, sessionState.room) : null
      room = {
        worldId: w.id,
        name: w.name,
        ...(canShare && w.visibility !== 'private' && w.code ? { code: w.code } : {}),
        ...(canShare && sessionState.room ? { inviteLink: collabInviteLink(sessionState.room) } : {}),
        ...(visitorLink ? { visitorLink } : {}),
      }
      lastRoomInfo = room
    } else if (sessionState.restoringLocal && lastRoomInfo) {
      // Hold room non-null until local world restore finishes and local saves are safe again.
      room = lastRoomInfo
    } else {
      lastRoomInfo = null
    }

    const inRoom = sessionState.role === 'online'
    const onTheWay = inRoom ? !sessionState.onlineWorld || sessionState.onlineWorldIn === false : Boolean(busy && going)
    const last = deps.lastVisited?.() ?? null
    const worlds = mergeWorlds(myWorlds, publicWorlds, revisionsByWorld, inRoom ? sessionState.onlineWorld : null)
    return {
      generation,
      connected,
      listed,
      creator,
      setMissionsVisible: deps.setMissionsFence,
      busy,
      // Back in the local world the reason of a failed trip stays on the list until the next action, behind what was made before it.
      notice: tripped ? [notice, sessionState.message].filter(Boolean).join(' ') || undefined
        : notice || (sessionState.role === 'online' ? sessionState.message || undefined : undefined),
      ...(onTheWay ? { going: sessionState.onlineWorld?.name || going || 'the online world' } : {}),
      ...(fresh ? { fresh } : {}),
      worlds: worlds.sort((a, b) => Number(b.id === last) - Number(a.id === last)),
      missions: mapMissions(missions, cappedMissionIds),
      ...(deps.runOnlineMission ? { canRunMissionAgent: true } : {}),
      room,
      run,
      listModels: modelsOf,
    }
  }

  return { run, snapshot, refreshMissionsOnly }
}

/** React hook producing the `OnlineUI` value for `<OnlineUIProvider value={...}>` on local Oasis pages. */
export function useOnlineUIAdapter(localDisplayName: () => string): AdapterOnlineUI {
  const [, setTick] = useState(0)
  const role = useCollabSession(s => s.role)
  const restoringLocal = useCollabSession(s => s.restoringLocal)
  const onlineWorld = useCollabSession(s => s.onlineWorld)
  const onlineIsHost = useCollabSession(s => s.onlineIsHost)
  const room = useCollabSession(s => s.room)
  const message = useCollabSession(s => s.message)
  const onlineWorldIn = useCollabSession(s => s.onlineWorldIn)
  const nameRef = useRef(localDisplayName)
  nameRef.current = localDisplayName

  const setMissionsFence = useCallback((visible: boolean) => {
    setCollabMissionsVisible(visible)
  }, [])

  const controller = useMemo(
    () =>
      createOnlineUIController({
        api: onlineApi,
        loadLocalWorld: async localId => {
          const state = await loadWorld(localId)
          if (!state) return null
          const meta = useOasisStore.getState().worldRegistry.find(w => w.id === localId)
          return {
            meta: meta ? { name: meta.name, icon: meta.icon } : undefined,
            state: state as unknown as Record<string, unknown>,
          }
        },
        // Merge Kid PAGE HOLD 4304: always stash the user's owned local activeWorldId, NEVER a read-only viewingWorldId.
        currentLocalWorldId: () => useOasisStore.getState().activeWorldId || null,
        canEnterOnline: () => {
          const state = useOasisStore.getState()
          if (isGoogleFormWorldObjects(state.spatialWebObjects)) {
            return { ok: false, reason: 'Leave the form world before entering an Online World.' }
          }
          if (!state.activeWorldId) {
            return { ok: false, reason: 'Open a local world before entering an Online World.' }
          }
          return { ok: true }
        },
        lastVisited: lastOnlineWorld,
        flushLocalSaves: () => flushLocalSavesBeforeOnline(),
        localDisplayName: () => nameRef.current() || 'Player',
        startEnter: (payload, returnLocalId) => {
          const session = useCollabSession.getState()
          const store = useOasisStore.getState()
          // From one online world into another, or while still on the way home, the first note stands.
          if (session.role !== 'online' && !session.restoringLocal) noteLeftHome(store.isViewMode ? null : returnLocalId)
          session.startEnteringOnline(payload, returnLocalId)
        },
        leaveRoom: () => endCollabRoom(),
        setMissionsFence,
        bookOnlineMissions: async ({ origin, missionIds }) => {
          const res = await fetch('/api/xp/online-mission', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ origin, missionIds }),
          })
          if (!res.ok) throw new Error(`online-mission xp failed (${res.status})`)
          const data = (await res.json()) as { bookedIds?: unknown; cappedIds?: unknown; xpAwarded?: unknown; capped?: unknown }
          const bookedIds = Array.isArray(data.bookedIds) ? data.bookedIds.filter((x): x is string => typeof x === 'string') : []
          const cappedIds = Array.isArray(data.cappedIds) ? data.cappedIds.filter((x): x is string => typeof x === 'string') : []
          const xpAwarded = typeof data.xpAwarded === 'number' && Number.isFinite(data.xpAwarded) ? data.xpAwarded : 0
          if (xpAwarded > 0) refreshProfileCacheAfterXp('/api/profile')
          return { bookedIds, cappedIds, xpAwarded, capped: data.capped === true }
        },
        runOnlineMission: async payload => getAgentEngineClient().cmd('runOnlineMission', payload),
        onChange: () => setTick(t => t + 1),
      }),
    [setMissionsFence],
  )

  useEffect(() => onCollabMissionsChanged(() => { void controller.refreshMissionsOnly() }), [controller])

  const visited = role === 'online' && onlineWorldIn ? onlineWorld?.id : undefined
  useEffect(() => { if (visited) rememberOnlineWorld(visited) }, [visited])

  return controller.snapshot({ role, restoringLocal, onlineWorld, onlineIsHost, room, message, onlineWorldIn })
}
