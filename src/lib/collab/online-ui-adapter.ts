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
import { seedOnlineWorldPreview } from '@/lib/forge/world-preview'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { cachedJsonInFlight, invalidateCachedJson } from '@/lib/cached-json'
import { getAgentEngineClient } from '@/lib/agent-engine-client'
import { onlineApi, OnlineApiError, prepareImportSnapshot, type OnlineApiClient } from './collab-online-api'
import {
  collabInviteLink,
  collabVisitorLink,
  isCollabSite,
  isCollabWorldFenced,
  parseOnlineJoinInput,
  setCollabMissionsVisible,
  useCollabSession,
} from './collab-session'
import {
  classifyOnlineTravelFailure,
  getOnlineTravelTabId,
  resolveOnlineTravelTarget,
  runOnlineTravelArrivalHook,
  sortMineByCreatedAt,
  toSafeOnlineTravelWorld,
  type OnlineTravelBrought,
  type OnlineTravelOutcome,
  type OnlineTravelReply,
  type OnlineTravelRequest,
} from './online-travel'
import { noteLeftHome } from './left-home'
import { settingsChanged, type SettingsState } from './online-settings-state'
import { endCollabRoom, onCollabMissionsChanged } from './collab-presence'
import {
  anotherTabsTry, asItWasMade, begunHereOf, copiesAfter, copiesToGoOnWith, finishedCopy, finishedElsewhere, leftUnanswered, listModels, localSourceOf, newTryId, printOf, rememberBegunHere, rememberUnansweredImport, sentHere, settleImport, takenOver, THIS_PAGE, unansweredImportOf, type UnansweredImport, unfinishedCopyOf, type ChosenCopy, stillAsChosen, forgetSent, modelsToSend, rememberLocalSource, rememberSent, sendResultLine, sendWorldModels, staysHereLine, type ListedModel,
} from './online-world-upload'
import {
  cleanOnlineText,
  formatOnlineMissionPrompt,
  legacyVoiceRule,
  normalizeOnlinePassword,
  ONLINE_LIMITS,
  type OnlineMission as ServerOnlineMission,
  type OnlineMissionStatus,
  type OnlineSpeak,
  type OnlineVisibility,
  type OnlineVoice,
  type OnlineWorldMeta,
  type OnlineWorldPublicCard,
  type OnlineWorldRevision,
  type OnlineWorldSettingsPatch,
} from './collab-online-types'

// Mirrors Hipster's src/components/online/online-ui.tsx contract verbatim (zero import coupling until branches merge).
export interface AdapterWorldOptions {
  name: string
  visibility: OnlineVisibility
  anyoneCanEdit: boolean
  pvpEnabled: boolean
  speak?: OnlineSpeak
  voice?: OnlineVoice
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
  /** When it was made (ms). */
  madeAt?: number
  /** The number of the import that made it; undefined when the server does not say. */
  tryId?: string | null
  /** Which state of its settings this is. */
  settingsRev?: number
  doorCode?: string | null
  /** When something was last saved in it. */
  updatedAt?: number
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
  | { type: 'settings'; id: string; options: AdapterWorldOptions; password?: string | null; from?: SettingsState }
  | { type: 'list-revisions' | 'rotate-code'; id: string }
  | { type: 'restore-revision'; id: string; rev: number }
  | { type: 'delete-world'; id: string; expectedName?: string; expectedNeedsSuffix?: boolean }
  | { type: 'import'; localId: string; visibility?: 'private'; options?: AdapterWorldOptions; password?: string; models?: readonly string[]; /** After an import without an answer: the world that is its copy, as it stood when it was chosen, or 'new' when none is. */ copy?: 'new' | ChosenCopy }
  | { type: 'send-models'; id: string; models: readonly string[]; missing?: readonly string[] }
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
  /** The room server has a voice rule apart from text chat. */
  voiceRule?: boolean
  setMissionsVisible: (visible: boolean) => void
  busy?: string
  notice?: string
  /** Where the player is on the way to, from the click until the world is in. */
  going?: string
  /** Where the Go Online button leads. */
  to?: string
  /** What its last press still needs from the player: a password, or a world to put online. A new object each time. */
  asks?: { password: string } | { putOnline: true }
  /** The world made or imported last from this page. */
  fresh?: string
  worlds: readonly AdapterOnlineWorld[]
  missions: readonly AdapterOnlineMission[]
  canRunMissionAgent?: boolean
  room: { worldId: string; name: string; code?: string; inviteLink?: string; visitorLink?: string } | null
  run: (action: AdapterOnlineAction) => Promise<boolean>
  lookAgain?: () => Promise<void>
  unsure?: boolean
  listModels?: (of: { localId: string } | { worldId: string }) => Promise<ListedModel[] | null>
}

export const goingLine = (name: string) => `Going to ${name}…`

const LAST_VISITED_KEY = 'oasis-online-last-world'
const LAST_VISITED_NAME_KEY = 'oasis-online-last-world-name'
/** Kept on this PC only. */
export function lastOnlineWorld(): string | null {
  try { return window.localStorage.getItem(LAST_VISITED_KEY) } catch { return null }
}
export function rememberOnlineWorld(id: string, name: string): void {
  try {
    window.localStorage.setItem(LAST_VISITED_KEY, id)
    window.localStorage.setItem(LAST_VISITED_NAME_KEY, name)
  } catch { /* the list then keeps its own order */ }
}
/** For the button, before the lists are here. */
export function lastOnlineWorldName(): string | null {
  try { return window.localStorage.getItem(LAST_VISITED_NAME_KEY) } catch { return null }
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
  lastVisitedName?: () => string | null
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
  /** Active online world id when the tab already stands live inside an online world (for already-there detection). */
  currentOnlineWorldId?: () => string | null
  /** Current collab session epoch (bumped synchronously by startEnter). */
  currentSessionEpoch?: () => number
  /** Resolves once the tab actually stands in `targetWorldId` (`onlineWorldIn === true`), or fails/cancels cleanly. */
  waitForOnlineArrival?: (
    targetWorldId: string,
    expectedEpoch: number,
    signal: AbortSignal,
  ) => Promise<{ ok: true; visitEpoch: number } | { ok: false; outcome: OnlineTravelOutcome }>
  /** Optional Bring agents / followers arrival hook override (defaults to `runOnlineTravelArrivalHook`). */
  onOnlineTravelArrived?: (info: { worldId: string; worldName: string; visitEpoch: number; agentId: string }) => Promise<OnlineTravelBrought>
  /** Page-side deadline (ms) for an agent travel request so a hung sign-in/save can never enter after timeout. */
  travelTimeoutMs?: number
  now?: () => number
  onChange: () => void
}

/**
 * The world the player stands in, by the later of its two cards: the room's, or the one in the owner's list. The room's line
 * can be down without a word, so neither always wins, and the fields of one state never stand beside the number, the code or
 * the link of another (Hacker and Sol, 1 Jan 2027). A server from before the numbers says only when.
 */
function laterCard(room: OnlineWorldMeta | null, mine: readonly OnlineWorldMeta[]): OnlineWorldMeta | null {
  const listed = room?.mine ? mine.find(w => w.id === room.id) : undefined
  if (!room || !listed) return room
  const numbered = listed.settingsRev !== undefined || room.settingsRev !== undefined
  const later = numbered ? (listed.settingsRev ?? -1) > (room.settingsRev ?? -1) : listed.updatedAt > room.updatedAt
  return later ? listed : room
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
      voice: w.voice,
      visitorVoice: w.visitorVoice === true,
      owned: true,
      hasPassword: w.hasPassword,
      guessingLocked: w.guessingLocked,
      code: w.visibility === 'private' ? null : w.code,
      revisions: revisionsByWorld.get(w.id),
      canSendModels: localSourceOf(w.id) !== null,
      madeAt: w.createdAt,
      tryId: w.tryId,
      updatedAt: w.updatedAt,
      settingsRev: w.settingsRev,
      doorCode: w.code,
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
        voice: liveWorld.voice,
        visitorVoice: liveWorld.visitorVoice === true,
        owned: true,
        hasPassword: liveWorld.hasPassword,
        guessingLocked: liveWorld.guessingLocked,
        code: liveWorld.visibility === 'private' ? null : liveWorld.code,
        settingsRev: liveWorld.settingsRev,
        doorCode: liveWorld.code,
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
  let asks: AdapterOnlineUI['asks']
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
  /** It has a voice rule apart from text chat (said there too). */
  let voiceRule = false
  /** Never decided here: a world with the same name may be somebody's other world. Nothing is sent to it before the owner says so. */
  const askWhichCopy = 'The server did not answer, so it is not sure that your world is online. Something new is there: say below which one is the copy, or that none is.'
  const askChanged = 'That copy changed since you chose it, so nothing was done with it. Say below once more which one is the copy, or that none is.'
  const askGoOn = 'An earlier try is not finished, or another tab is still at it: say below which one is the copy, or that none is.'
  // In-memory only (Hacker note 2 / Goat note 1): if an older Oasis or restored backup drops onlineMissionXp,
  // reloading the page asks once and heals automatically; the local book replies 'duplicate' otherwise.
  const bookedByOrigin = new Map<string, Set<string>>()
  const cappedMissionIds = new Set<string>()
  const inFlightBooking = new Set<string>()
  let bookingQueue: Promise<void> = Promise.resolve()
  let cappedUntil = 0
  let failedUntil = 0
  let lastGoInFailure: 'save-blocked' | 'not-eligible' | 'cancelled' | null = null
  let activeTravel: {
    requestId: string | null
    abort: AbortController
    timedOut: boolean
    entered: boolean
    arrived: boolean
    expectedEpoch: number | null
    leftRoom: boolean
  } | null = null
  const clock = () => (deps.now ? deps.now() : Date.now())

  /** Race a promise against an AbortSignal so timeout/cancel settles immediately without waiting for hung I/O. */
  function raceAbort<T>(work: Promise<T>, signal?: AbortSignal): Promise<{ aborted: true } | { aborted: false; value: T }> {
    if (!signal) return work.then(value => ({ aborted: false as const, value }))
    if (signal.aborted) {
      work.catch(() => {})
      return Promise.resolve({ aborted: true as const })
    }
    return new Promise((resolve, reject) => {
      let settled = false
      const onAbort = () => {
        if (settled) return
        settled = true
        work.catch(() => {})
        resolve({ aborted: true })
      }
      signal.addEventListener('abort', onAbort, { once: true })
      work.then(
        value => {
          if (settled) return
          settled = true
          signal.removeEventListener('abort', onAbort)
          resolve({ aborted: false, value })
        },
        err => {
          if (settled) return
          settled = true
          signal.removeEventListener('abort', onAbort)
          reject(err)
        },
      )
    })
  }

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

  async function refreshLists(isStale?: () => boolean): Promise<void> {
    const [mine, pub, miss] = await Promise.all([
      deps.api.listMyWorlds(),
      deps.api.listPublicWorlds(0),
      deps.api.listMissions(),
    ])
    if (isStale?.()) return
    // Refresh Mine by creation time (newest created first; server still returns updated_at DESC).
    myWorlds = sortMineByCreatedAt(mine)
    unsure = false
    publicWorlds = pub.worlds
    missions = miss.missions
    listed = true
    scheduleXpBooking(missions)
  }

  /** Goes up with every press and every look: a list that was asked for before is older than what stands here. */
  let asOf = 0
  /** How each world was last shown; in a room that can be newer than the list. */
  let shownWorlds = new Map<string, AdapterOnlineWorld>()
  /** What a saving is based on. A server from before the rule does not say one and is told none. */
  const basedOn = (id: string, rev = Math.max(shownWorlds.get(id)?.settingsRev ?? -1, myWorlds.find(w => w.id === id)?.settingsRev ?? -1)) => rev >= 0 ? { base: rev } : {}
  /**
   * A server from before the numbers takes every saving, whatever it is based on. So the page looks first and does not send
   * one that was made from another state (`from`, or what was shown last) than what stands. True: changed since.
   */
  async function changedUnnumbered(id: string, from: SettingsState | undefined = shownWorlds.get(id)): Promise<boolean> {
    if (!from || from.settingsRev !== undefined) return false
    const mine = await deps.api.listMyWorlds()
    myWorlds = sortMineByCreatedAt(mine)
    const now = mergeWorlds(mine, [], revisionsByWorld, null).find(w => w.id === id)
    return now !== undefined && settingsChanged(from, now)
  }
  const changedSinceLine = 'Not saved: this world was changed in another window since. What you see now is how it stands. Change it again if you still want to.'
  const savedSince = (err: unknown) => err instanceof OnlineApiError && err.code === 'changed'
  let lookLater = false
  /** A look is on its way. A press takes its place, and then reads the list itself at its end. */
  let looking = false
  /** The last reading of the owner's list failed: what stands here may be older than what the server holds. */
  let unsure = false
  const notChecked = 'Could not check your online worlds just now: what stands here may be old.'
  /**
   * The page is looked at again. Another browser may have saved since, so the owner's list is read anew: nobody reads
   * "Private" here about a world the server holds open. During a press it waits for the end of it.
   */
  async function lookAgain(): Promise<void> {
    if (!connected || !listed) return
    if (busy) { lookLater = true; return }
    const at = ++asOf
    looking = true
    const mine = await deps.api.listMyWorlds().catch(() => null)
    if (at !== asOf) return
    looking = false
    if (mine) myWorlds = sortMineByCreatedAt(mine)
    unsure = !mine
    emit()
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

  /** Sends a local world's own models to its online copy and returns both the raw result and one-line summary. */
  async function sendModelsDetailed(worldId: string, state: Record<string, unknown>, chosen: readonly string[], only?: readonly string[]) {
    const result = await sendWorldModels(worldId, state, chosen, { api: deps.api, only }, (done, total) => {
      busy = done < total ? `Sending model ${done + 1} of ${total}…` : 'Putting the models in place…'
      emit()
    })
    return { result, line: sendResultLine(result) }
  }

  /** Sends a local world's own models to its online copy and says in one line how it went. */
  async function sendModels(worldId: string, state: Record<string, unknown>, chosen: readonly string[], only?: readonly string[]): Promise<string> {
    return (await sendModelsDetailed(worldId, state, chosen, only)).line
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

  /** Where "Go Online" leads: the world they were in last, as long as it can still be found; else their own that changed last. */
  function destination(): { id: string; asksPassword: boolean } | null {
    const last = deps.lastVisited?.()
    if (last && !myWorlds.some(w => w.id === last)) {
      const theirs = publicWorlds.find(w => w.id === last)
      if (theirs) return { id: last, asksPassword: theirs.hasPassword && !theirs.mine }
    }
    const own = myWorlds.find(w => w.id === last)
      ?? myWorlds.reduce<OnlineWorldMeta | undefined>((best, w) => !best || w.updatedAt > best.updatedAt ? w : best, undefined)
    return own ? { id: own.id, asksPassword: false } : null
  }

  async function signIn(isStale?: () => boolean): Promise<string> {
    const sess = await deps.api.ensureSession()
    if (isStale?.()) return ''
    connected = true
    creator = sess.creator
    visitorLinks = sess.visitorLink === true
    voiceRule = sess.voiceRule === true
    return sess.session
  }

  async function signInWithLists(isStale?: () => boolean): Promise<void> {
    await signIn(isStale)
    if (isStale?.()) return
    cappedUntil = 0
    failedUntil = 0
    cappedMissionIds.clear()
    generation += 1
    await refreshLists(isStale)
  }

  /** Takes the player into an online world. True once the page is on its way: the room answers after that. */
  async function goIn(
    where: { world?: string; code?: string; invite?: string; password?: string },
    name: string,
    signal?: AbortSignal,
    isStale?: () => boolean,
  ): Promise<boolean> {
    if (isStale?.()) return false
    lastGoInFailure = null
    if (signal?.aborted) { lastGoInFailure = 'cancelled'; return false }
    const before = checkJoinEligible()
    if (!before.ok) { lastGoInFailure = 'not-eligible'; notice = before.reason; return false }
    going = name
    busy = goingLine(name)
    emit()
    const signed = await raceAbort(signIn(isStale), signal)
    if (isStale?.()) return false
    if (signed.aborted || signal?.aborted) { lastGoInFailure = 'cancelled'; return false }
    const session = signed.value
    const mid = checkJoinEligible()
    if (!mid.ok) { lastGoInFailure = 'not-eligible'; notice = mid.reason; return false }
    let after: { ok: true; localWorldId: string } | null = null
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (isStale?.()) return false
      if (signal?.aborted) { lastGoInFailure = 'cancelled'; return false }
      if (deps.flushLocalSaves) {
        const racedFlush = await raceAbort(deps.flushLocalSaves(), signal)
        if (isStale?.()) return false
        if (racedFlush.aborted || signal?.aborted) { lastGoInFailure = 'cancelled'; return false }
        if (!racedFlush.value.ok) { lastGoInFailure = 'save-blocked'; notice = racedFlush.value.reason; return false }
      }
      const eligible = checkJoinEligible()
      if (!eligible.ok) { lastGoInFailure = 'not-eligible'; notice = eligible.reason; return false }
      // Same-tick check right before startEnter (no await between): never enter while a fresh edit or save is pending.
      if (!deps.flushLocalSaves || (!hasPendingWorldSave() && !hasInFlightWorldSave())) {
        after = eligible
        break
      }
    }
    if (isStale?.()) return false
    if (signal?.aborted) { lastGoInFailure = 'cancelled'; return false }
    if (!after) { lastGoInFailure = 'save-blocked'; notice = ONLINE_ENTER_SAVE_TIMEOUT_LINE; return false }
    // A manual entry is now committed to starting a new epoch: supersede any prior agent travel without calling leaveRoom on the new epoch (Merge Kid 5168 & 5169).
    if (!isStale && activeTravel) {
      activeTravel.leftRoom = true
      abortActiveTravel(activeTravel, false)
    }
    tripped = true
    deps.startEnter({ session, ...where }, after.localWorldId)
    return true
  }

  /** A world that has just come to be: in they go. It exists whatever the trip does, so the line about it stays. */
  async function goInNew(world: OnlineWorldMeta, said: string): Promise<true> {
    const went = await goIn({ world: world.id }, nameOf(world.id)).catch(err => safeFailure(err, 'Press Enter to go there.'))
    if (!went && !(activeTravel?.entered && !activeTravel.arrived)) going = undefined
    notice = went || !notice ? said : `${said} ${notice}`
    return true
  }

  async function run(action: AdapterOnlineAction): Promise<boolean> {
    const pendingAgentGoing = activeTravel?.entered && !activeTravel.arrived ? going : undefined
    const press = ++asOf
    if (looking) { looking = false; lookLater = true }
    /** What the server last answered about the world this press saved. */
    let saved: Pick<OnlineWorldMeta, 'id' | 'visibility'> | undefined
    /** The server did not take a saving, because somebody saved since. */
    let refused = false
    notice = undefined
    asks = undefined
    if (!pendingAgentGoing) going = undefined
    tripped = false
    try {
      switch (action.type) {
        case 'go-online': {
          busy = 'Connecting to Online Oasis…'
          emit()
          await signInWithLists()
          return true
        }
        // The button always leads somewhere: into a world, or to the one thing still missing for it. The list is for choosing another.
        case 'go-there': {
          busy = 'Finding your online worlds…'
          emit()
          await signInWithLists()
          const to = destination()
          if (to && !to.asksPassword) return await goIn({ world: to.id }, nameOf(to.id))
          if (to) asks = { password: to.id }
          else if (creator) asks = { putOnline: true }
          return true
        }
        case 'go-local': {
          busy = 'Returning to Local Oasis…'
          emit()
          if (activeTravel) {
            activeTravel.leftRoom = true
            abortActiveTravel(activeTravel, false)
          }
          deps.leaveRoom()
          await deps.api.revokeSession()
          connected = false
          creator = false
          fresh = undefined
          listed = false
          lookLater = unsure = false
          myWorlds = []
          publicWorlds = []
          missions = []
          revisionsByWorld.clear()
          cappedMissionIds.clear()
          generation += 1
          return true
        }
        case 'enter': {
          const went = await goIn({ world: action.id, ...(action.password ? { password: action.password } : {}) }, nameOf(action.id))
          // Open to others already: only the answer to that had been lost, so nothing was left to do.
          if (went && myWorlds.some(w => w.id === action.id && w.visibility !== 'private')) finishedCopy(action.id)
          return went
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
          const rawPassword = typeof action.password === 'string' ? action.password : ''
          const normalizedPassword = rawPassword.length > 0 ? normalizeOnlinePassword(rawPassword) : ''
          if (rawPassword.length > 0 && normalizedPassword === null) {
            notice = 'Use at most 128 characters for the password.'
            return false
          }
          busy = 'Importing local world…'
          emit()
          const loaded = await deps.loadLocalWorld(action.localId)
          if (!loaded) {
            notice = 'Could not read that local world.'
            return false
          }
          const targetName = cleanOnlineText(action.options?.name ?? '', ONLINE_LIMITS.name)?.trim()
            || loaded.meta?.name
            || 'Imported World'
          const targetVisibility: OnlineVisibility = action.options?.visibility ?? 'private'
          const targetEdit = action.options?.anyoneCanEdit === true
          const targetPvp = action.options?.pvpEnabled === true
          const targetSpeak: OnlineSpeak | undefined = action.options?.speak
          const targetVoice: OnlineVoice | undefined = action.options?.voice
          const targetVisitorVoice: boolean | undefined = !targetVoice && typeof action.options?.visitorVoice === 'boolean'
            ? action.options.visitorVoice
            : undefined
          const targetPassword = normalizedPassword || undefined

          // 1. Always create strictly private first so the world is never reachable before its rules and password land.
          // A try that stopped half way goes on with the copy it made. Without the server's own list nothing new is made.
          const print = printOf(prepareImportSnapshot(loaded.state))
          let asked = unansweredImportOf(action.localId)
          if (begunHereOf(action.localId) || unfinishedCopyOf(action.localId) || asked || !listed) myWorlds = [...await deps.api.listMyWorlds()]
          // Another tab went on with it and is done: this press is a second copy on purpose.
          if (asked && finishedElsewhere(asked, myWorlds)) { settleImport(action.localId, asked); asked = null }
          let again: OnlineWorldMeta | undefined
          if (action.copy === 'new') {
            // None of these: a try of its own, with a number of its own.
            rememberBegunHere(action.localId, null)
            asked = null
          } else {
            const { goOn, ask } = copiesToGoOnWith(action.localId, asked, myWorlds)
            const chosen = action.copy
            again = (chosen ? [...goOn ? [goOn] : [], ...ask].find(w => w.id === chosen.id) : goOn) ?? undefined
            if (!again && chosen && !ask.length) {
              notice = 'That copy was finished or deleted meanwhile, so nothing was changed. Press again to make a new one.'
              return false
            }
            if (again && chosen && !stillAsChosen(chosen, again)) { notice = askChanged; return false }
            if (!again && ask.length) { notice = asked && sentHere(action.localId, asked) ? askWhichCopy : askGoOn; return false }
          }
          const begunPrint = again && (localSourceOf(again.id)?.unfinished ?? (begunHereOf(action.localId)?.id === again.id ? begunHereOf(action.localId)?.print : undefined))
          let copy = again
          // This action looks for and clears away only what it sent itself: the shared note may be another tab's by then.
          let sent: UnansweredImport | null = null
          while (!copy) {
            // The same try sends the same number, so the server makes one world of it however often it arrives.
            const numbered = (await deps.api.ensureSession()).importTries === true
            const resent = numbered && asked?.tryId && !anotherTabsTry(action.localId, asked) ? asked : null
            // A number from another page may stand for a copy that page made: then it is not this page's to go on with.
            const own: boolean = !resent || sentHere(action.localId, resent)
            const tryId = resent?.tryId ?? (numbered ? newTryId() : undefined)
            sent = { ...(resent ?? { name: targetName, print, before: myWorlds.map(w => w.id) }), ...(tryId ? { tryId, sentAt: Date.now() } : {}) }
            rememberUnansweredImport(action.localId, sent)
            try {
              const { again: madeBefore, ...made } = await deps.api.importLocalWorld({ name: targetName, icon: loaded.meta?.icon, snapshot: loaded.state, ...(tryId ? { tryId } : {}) })
              // "Made" without saying which world: as good as no answer.
              if (typeof made.id !== 'string' || !made.id.trim()) throw new OnlineApiError(0, 'malformed', 'The server did not say which world it made.')
              copy = made
              if (madeBefore) again = made
              if (madeBefore && !(own && asItWasMade(made))) {
                leftUnanswered(action.localId, sent, own)
                myWorlds = [made, ...myWorlds.filter(w => w.id !== made.id)]
                notice = askWhichCopy
                return false
              }
            } catch (err) {
              // That try made a copy and its owner deleted it since. This press is a new try.
              if (resent && err instanceof OnlineApiError && err.status === 410) { asked = null; continue }
              // No answer does not mean no copy: the note stays, and the next press looks before anybody makes a second one.
              const noAnswer = !(err instanceof OnlineApiError) || err.status === 0 || err.status >= 500 || err.code === 'malformed'
              // A no to the second sending says nothing about the first.
              if (!noAnswer && !resent) { settleImport(action.localId, sent); throw err }
              leftUnanswered(action.localId, sent, own)
              if (!noAnswer) throw err
              const mine = await deps.api.listMyWorlds().catch(() => null)
              if (mine) myWorlds = [...mine]
              const found = copiesAfter(sent, myWorlds)
              copy = again = found.copy && own && asItWasMade(found.copy) ? found.copy : undefined
              if (copy) break
              if (!found.copy && !found.maybe.length) throw err
              notice = askWhichCopy
              return false
            }
          }
          const sentPrint = again ? begunPrint ?? (sent ?? asked)?.print ?? print : print
          const changedSince = sentPrint !== print
          let world: OnlineWorldMeta = copy
          // Going on with a begun copy settles no other try.
          const answered = sent ?? (asked && (asked.tryId && world.tryId ? asked.tryId === world.tryId : begunPrint === undefined) ? asked : null)
          if (answered) settleImport(action.localId, answered)
          const note = { id: world.id, print: sentPrint }
          /** Only from an answer to this page's own request, or from what the owner chose. A saving whose answer got lost makes the next press ask. */
          const know = (w: OnlineWorldMeta) => { saved = w; rememberBegunHere(action.localId, { ...note, known: w.updatedAt }) }
          know(world)
          // Seed the new online world's local preview cache immediately from the source local world's capture (if any).
          seedOnlineWorldPreview(getViewerUserIdClient(), action.localId, world.id)
          myWorlds = [world, ...myWorlds.filter(w => w.id !== world.id)]
          fresh = world.id
          const chosen = [...action.models ?? []]
          const own = modelsToSend(loaded.state).length > 0
          const written = rememberLocalSource(world.id, { from: action.localId, models: chosen, unfinished: note.print, by: THIS_PAGE })
          const noted = written || !own
          /** The owner sent another tab on with this copy while this one was at it: the last press counts. */
          const nowAnotherTabs = () => written && takenOver(world.id)

          // 2. Apply permissions, text chat, voice, PvP, and password WHILE STILL PRIVATE. Never set visibility here.
          const currentVoice = world.voice ?? legacyVoiceRule(world.speak ?? 'everyone', world.visitorVoice === true)
          const privatePatch: OnlineWorldSettingsPatch = {}
          if (targetEdit !== (world.anyoneCanEdit === true)) privatePatch.anyoneCanEdit = targetEdit
          if (targetPvp !== (world.pvp === true)) privatePatch.pvp = targetPvp
          if (targetSpeak && targetSpeak !== (world.speak ?? 'everyone')) privatePatch.speak = targetSpeak
          if (targetVoice && (targetVoice !== currentVoice || privatePatch.speak !== undefined)) {
            privatePatch.voice = targetVoice
          }
          if (typeof targetVisitorVoice === 'boolean' && targetVisitorVoice !== (world.visitorVoice === true)) {
            privatePatch.visitorVoice = targetVisitorVoice
          }
          if (targetPassword) privatePatch.password = targetPassword
          else if (again && world.hasPassword) privatePatch.password = null
          if (again && world.name !== targetName) privatePatch.name = targetName
          // Only when an earlier try got as far as opening it and the answer was lost: closed again while its rules change.
          if (world.visibility !== 'private' && (world.visibility !== targetVisibility || Object.keys(privatePatch).length > 0)) privatePatch.visibility = 'private'

          // Going on with a copy always saves once, also when nothing is different: a request of an earlier press that is
          // still on its way is based on the state before, and the server refuses it from here on. The same name again closes
          // no door and needs no signature.
          if (again && world.settingsRev !== undefined && !Object.keys(privatePatch).length) privatePatch.name = targetName
          const stopped = (name: string) => `"${name}" was changed in another window since, so this press stopped and left it as it is. Look at it, then choose again.`

          if (Object.keys(privatePatch).length > 0) {
            busy = 'Saving Online World settings…'
            emit()
            try {
              world = await deps.api.updateWorldSettings(world.id, { ...privatePatch, ...basedOn(world.id, world.settingsRev) })
              know(world)
              myWorlds = [world, ...myWorlds.filter(w => w.id !== world.id)]
            } catch (err) {
              if (savedSince(err)) { refused = true; notice = stopped(world.name); return false }
              const why = err instanceof OnlineApiError ? err.userMessage : 'Could not save its settings.'
              notice = world.visibility === 'private'
                ? `Created "${world.name}" as Private, but could not apply its settings (${why}) It stayed private — open Settings to finish.`
                : `Could not apply the settings of "${world.name}" (${why}) It is still ${world.visibility === 'public' ? 'Public' : 'With link'} — open Settings to check.`
              return false
            }
          }
          // Verify the final server state confirms every requested rule — including voice even when it initially
          // matched an inferred v5 default (a v5 server changing speak to 'nobody' also disables voice).
          const confirmedVoice = world.voice ?? legacyVoiceRule(world.speak ?? 'everyone', world.visitorVoice === true)
          const passwordMissing = Boolean(targetPassword) !== Boolean(world.hasPassword)
          const editMismatch = (world.anyoneCanEdit === true) !== targetEdit
          const pvpMismatch = (world.pvp === true) !== targetPvp
          const speakMismatch = Boolean(targetSpeak !== undefined && world.speak !== targetSpeak)
          const voiceRuleMismatch = Boolean(targetVoice !== undefined && confirmedVoice !== targetVoice)
          const voiceMismatch = privatePatch.visitorVoice !== undefined && (world.visitorVoice === true) !== privatePatch.visitorVoice
          if (passwordMissing || editMismatch || pvpMismatch || speakMismatch || voiceRuleMismatch || voiceMismatch) {
            notice = `Created "${world.name}" as Private, but could not confirm all settings on the server. It stayed private — open Settings to check.`
            return false
          }

          // 3. Upload ticked models WHILE STILL PRIVATE so visitors never land in a half-built world.
          const sentModels = await sendModelsDetailed(world.id, loaded.state, chosen)
          const models = sentModels.line || (own ? 'None of its models was sent.' : '')
          const later = noted ? '' : 'This PC could not note which world it came from (its browser storage is full or blocked), so its settings cannot send what is missing later.'
          const incompleteSelectedModels = sentModels.result.total > 0
            && (sentModels.result.sent < sentModels.result.total || sentModels.result.refused.length > 0 || sentModels.result.paused)
          if (targetVisibility !== 'private' && incompleteSelectedModels) {
            notice = [
              `Created "${world.name}" as Private, but not all selected models uploaded — it stayed private so visitors do not see a partial world.`,
              models,
              later,
              'Open Settings to send missing models or open who can come in.',
            ].filter(Boolean).join(' ')
            return false
          }

          if (nowAnotherTabs()) {
            notice = `Another tab went on with "${world.name}", so this one left it as it is.`
            return false
          }

          // 4. Open visibility LAST, only after rules, password, and selected models are in place.
          if (targetVisibility !== world.visibility) {
            const visLabel = targetVisibility === 'public' ? 'Public' : 'With link'
            busy = targetVisibility === 'public' ? 'Opening world to Public…' : 'Opening world with link…'
            emit()
            try {
              world = await deps.api.updateWorldSettings(world.id, { visibility: targetVisibility, ...basedOn(world.id, world.settingsRev) })
              know(world)
              myWorlds = [world, ...myWorlds.filter(w => w.id !== world.id)]
            } catch (err) {
              if (savedSince(err)) { refused = true; notice = stopped(world.name); return false }
              const why = err instanceof OnlineApiError ? err.userMessage : 'Could not change its visibility.'
              // Re-read authoritative settings before claiming whether it stayed private or actually opened.
              let confirmed: OnlineWorldMeta | null = null
              try {
                const mine = await deps.api.listMyWorlds()
                if (Array.isArray(mine)) {
                  myWorlds = mine
                  confirmed = mine.find(w => w.id === world.id) ?? null
                }
              } catch {
                confirmed = null
              }
              if (confirmed) {
                world = saved = confirmed
                myWorlds = [world, ...myWorlds.filter(w => w.id !== world.id)]
                if (confirmed.visibility === targetVisibility) {
                  notice = `The reply was lost, so we checked the server: "${world.name}" is now ${visLabel}. Press Enter to go there.`
                  return false
                }
                if (confirmed.visibility === 'private') {
                  notice = `Created "${world.name}" as Private, but could not open it to ${visLabel} (${why}) Confirmed it stayed private — open Settings to finish.`
                  return false
                }
                const actualLabel = confirmed.visibility === 'public' ? 'Public' : 'With link'
                notice = `The reply was lost, so we checked the server: "${world.name}" is currently ${actualLabel} — open Settings to check.`
                return false
              }
              notice = `Created "${world.name}", but the reply to opening it (${visLabel}) was lost and its visibility could not be confirmed (${why}) Refresh and check Settings.`
              return false
            }
            if (world.visibility !== targetVisibility) {
              const actual = world.visibility === 'private'
                ? 'Confirmed it stayed private'
                : `It is currently ${world.visibility === 'public' ? 'Public' : 'With link'}`
              notice = `Created "${world.name}", but could not confirm opening it to ${visLabel}. ${actual} — open Settings to check.`
              return false
            }
          }

          const head = world.visibility === 'private'
            ? `Imported "${world.name}" as Private.`
            : world.visibility === 'public'
              ? `Put "${world.name}" online (Public).`
              : `Put "${world.name}" online (With link).`
          finishedCopy(world.id)
          const old = changedSince ? 'It is the copy from your first try: what you changed here since then is not in it.' : ''
          return await goInNew(world, [head, old, models, later, staysHereLine(loaded.state)].filter(Boolean).join(' '))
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
          // A list of only the missing ones says nothing about the others: their ticks stay as they were.
          const { missing } = action
          const unseen = missing ? modelsToSend(loaded.state).filter(m => !m.placementIds.some(id => missing.includes(id))).map(m => m.path) : []
          rememberLocalSource(action.id, { ...source, models: [...(source.models ?? []).filter(path => unseen.includes(path)), ...chosen] })
          if (missing) forgetSent(action.id, missing)
          notice = await sendModels(action.id, loaded.state, chosen, missing)
            || (modelsToSend(loaded.state).length ? 'No model is ticked, so nothing was sent.' : 'Your local world has no models of its own to send.')
          return true
        }
        case 'settings': {
          busy = 'Saving Online World settings…'
          emit()
          lookLater = true
          if (await changedUnnumbered(action.id, action.from)) {
            saved = myWorlds.find(w => w.id === action.id)
            refused = true
            notice = changedSinceLine
            return false
          }
          saved = myWorlds.find(w => w.id === action.id)
          const world = saved = await deps.api.updateWorldSettings(action.id, {
            name: action.options.name,
            visibility: action.options.visibility,
            anyoneCanEdit: action.options.anyoneCanEdit,
            pvp: action.options.pvpEnabled,
            ...(action.options.voice ? { voice: action.options.voice } : {}),
            ...(!action.options.voice && typeof action.options.visitorVoice === 'boolean' ? { visitorVoice: action.options.visitorVoice } : {}),
            ...(action.options.speak ? { speak: action.options.speak } : {}),
            ...(action.password !== undefined ? { password: action.password } : {}),
            ...basedOn(action.id, action.from?.settingsRev),
          })
          myWorlds = myWorlds.map(w => (w.id === world.id ? world : w))
          // A server that does not know a rule answers yes and leaves it out: say so, never "saved".
          const { voice, visitorVoice, speak } = action.options
          if ((voice && world.voice !== voice) || (!voice && typeof visitorVoice === 'boolean' && speak && (world.visitorVoice === true) !== visitorVoice)) {
            notice = 'The server did not take the rule for who can talk. The rest is saved. Reopen Settings to see what counts.'
            return false
          }
          finishedCopy(action.id) // finished by hand
          notice = 'World settings saved.'
          return true
        }
        case 'rotate-code': {
          busy = 'Rotating room code…'
          emit()
          lookLater = true
          const world = await deps.api.updateWorldSettings(action.id, { rotateCode: true, ...basedOn(action.id) })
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
          notice = `Restored revision #${action.rev}.${localSourceOf(action.id) ? ' If models are missing in it, its settings offer to send them.' : ''}`
          return true
        }
        case 'delete-world': {
          // Hacker rule 2: refresh ownership and name before sending; if anything changed, cancel and ask again.
          const isValidMineList = (list: unknown): list is OnlineWorldMeta[] =>
            Array.isArray(list)
            && list.every(
              w => Boolean(w && typeof w === 'object' && typeof w.id === 'string' && w.id.trim().length > 0 && typeof w.name === 'string' && w.mine === true),
            )
          const asked = generation
          busy = 'Checking world before deleting…'
          emit()
          const [freshMine, freshPub] = await Promise.all([
            deps.api.listMyWorlds(),
            deps.api.listPublicWorlds(0),
          ])
          if (generation !== asked) {
            notice = 'Your sign-in changed while you were confirming, so nothing was deleted.'
            return false
          }
          if (!isValidMineList(freshMine)) {
            listed = false
            notice = 'Could not read your Online Worlds list. Refresh before trying again.'
            return false
          }
          myWorlds = freshMine
          unsure = false
          publicWorlds = freshPub.worlds
          listed = true
          const target = myWorlds.find(w => w.id === action.id)
          if (!target || !target.mine) {
            notice = 'You no longer own that Online World, or it was already removed. The list has been refreshed.'
            return false
          }
          const freshName = cleanOnlineText(target.name, ONLINE_LIMITS.name) ?? ''
          const expectedClean = action.expectedName !== undefined
            ? (cleanOnlineText(action.expectedName, ONLINE_LIMITS.name) ?? '')
            : undefined
          const freshKey = freshName.trim().toLowerCase()
          const freshNeedsSuffix = [...myWorlds, ...publicWorlds].some(
            w => w.id !== target.id && (cleanOnlineText(w.name, ONLINE_LIMITS.name) ?? '').trim().toLowerCase() === freshKey,
          )
          if (
            (expectedClean !== undefined && freshName !== expectedClean)
            || (action.expectedNeedsSuffix !== undefined && freshNeedsSuffix !== action.expectedNeedsSuffix)
          ) {
            notice = 'This world changed while you were confirming. Review its updated name and ID, then confirm again.'
            return false
          }

          busy = 'Deleting Online World…'
          emit()
          try {
            await deps.api.deleteWorld(action.id)
          } catch (err) {
            // Hacker rule 2: send once, no automatic retry; on a lost or malformed reply refresh the list first.
            const lostReply = !(err instanceof OnlineApiError)
              || err.status === 0
              || err.status >= 500
              || (err.status >= 200 && err.status < 300)
              || err.code === 'malformed'
            if (lostReply) {
              try {
                const afterMine = await deps.api.listMyWorlds()
                if (generation !== asked) return false
                if (!isValidMineList(afterMine)) {
                  listed = false
                  notice = 'The reply was lost and we could not verify the world list yet. Refresh before trying again.'
                  return false
                }
                const afterPub = await deps.api.listPublicWorlds(0).catch(() => null)
                if (generation !== asked) return false
                myWorlds = afterMine
                unsure = false
                if (afterPub) publicWorlds = afterPub.worlds
                listed = true
                if (!myWorlds.some(w => w.id === action.id)) {
                  publicWorlds = publicWorlds.filter(w => w.id !== action.id)
                  revisionsByWorld.delete(action.id)
                  rememberLocalSource(action.id, null)
                  if (fresh === action.id) fresh = undefined
                  notice = 'The reply was lost, so we checked the server: the Online World was deleted.'
                  return true
                }
                notice = 'The reply was lost. The list has been refreshed and the world is still there; try again if you still want to delete it.'
                return false
              } catch {
                listed = false
                notice = 'The reply was lost and we could not verify the world list yet. Refresh before trying again.'
                return false
              }
            }
            return safeFailure(err, 'Could not delete that Online World.')
          }
          myWorlds = myWorlds.filter(w => w.id !== action.id)
          publicWorlds = publicWorlds.filter(w => w.id !== action.id)
          revisionsByWorld.delete(action.id)
          rememberLocalSource(action.id, null)
          if (fresh === action.id) fresh = undefined
          notice = `“${freshName || 'Online World'}” deleted.`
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
      if (savedSince(err)) {
        refused = true
        notice = changedSinceLine
        return false
      }
      return safeFailure(err, 'Could not complete that Online Oasis action.')
    } finally {
      if (pendingAgentGoing && activeTravel?.entered && !activeTravel.arrived) {
        going = pendingAgentGoing
      }
      // The last thing a saving press does: what the server holds now, whoever saved last.
      if ((saved || lookLater) && connected && press === asOf) {
        lookLater = false
        const mine = await deps.api.listMyWorlds().catch(() => null)
        unsure = !mine
        if (mine) {
          myWorlds = sortMineByCreatedAt(mine)
          const now = mine.find(w => w.id === saved?.id)?.visibility
          const as = now === 'public' ? 'Public' : now === 'private' ? 'Private' : 'With link'
          if (now && (refused || now !== saved?.visibility)) notice = [notice, refused ? `It is ${as} now.` : `Changed in another window since then: it is ${as} now.`].filter(Boolean).join(' ')
        }
      }
      busy = undefined
      emit()
    }
    return false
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
    const standsIn = sessionState.role === 'online' ? laterCard(sessionState.onlineWorld, myWorlds) : null
    if (standsIn) {
      const w = standsIn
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
    const onTheWay = Boolean(busy && going) || (inRoom && (!sessionState.onlineWorld || sessionState.onlineWorldIn === false))
    const last = deps.lastVisited?.() ?? null
    const goes = listed ? destination() : null
    const to = goes ? nameOf(goes.id) : listed ? null : deps.lastVisitedName?.()
    const worlds = mergeWorlds(myWorlds, publicWorlds, revisionsByWorld, standsIn)
    shownWorlds = new Map(worlds.map(w => [w.id, w]))
    return {
      generation,
      connected,
      listed,
      creator,
      ...(voiceRule ? { voiceRule: true } : {}),
      setMissionsVisible: deps.setMissionsFence,
      busy,
      // Back in the local world the reason of a failed trip stays on the list until the next action, behind what was made before it.
      notice: [
        ...(tripped ? [notice, sessionState.message] : [notice || (sessionState.role === 'online' ? sessionState.message : undefined)]),
        connected && unsure ? notChecked : undefined,
      ].filter(Boolean).join(' ') || undefined,
      ...(connected && unsure ? { unsure: true } : {}),
      ...(onTheWay ? { going: (busy && going) ? going : (sessionState.onlineWorld?.name || going || 'the online world') } : {}),
      ...(fresh ? { fresh } : {}),
      ...(to ? { to } : {}),
      ...(asks ? { asks } : {}),
      worlds: worlds.sort((a, b) => Number(b.id === last) - Number(a.id === last)),
      missions: mapMissions(missions, cappedMissionIds),
      ...(deps.runOnlineMission ? { canRunMissionAgent: true } : {}),
      room,
      run,
      lookAgain,
      listModels: modelsOf,
    }
  }

  /** Only roll back a still-pending travel entry that has NOT arrived yet and is STILL on its own session epoch (Merge Kid 5168). */
  function canRollbackPendingVisit(target: NonNullable<typeof activeTravel>): boolean {
    if (!target.entered || target.arrived || target.leftRoom) return false
    if (target.expectedEpoch !== null && deps.currentSessionEpoch && deps.currentSessionEpoch() !== target.expectedEpoch) {
      return false
    }
    return true
  }

  function abortActiveTravel(target: NonNullable<typeof activeTravel>, timedOut: boolean): void {
    if (timedOut) target.timedOut = true
    const wasActive = activeTravel === target
    if (wasActive) activeTravel = null
    if (!target.abort.signal.aborted) target.abort.abort()
    if (wasActive) {
      if (canRollbackPendingVisit(target)) {
        target.leftRoom = true
        going = undefined
        deps.leaveRoom()
        emit()
      } else if (!target.entered) {
        going = undefined
        busy = undefined
        emit()
      }
    }
  }

  /**
   * Agent-driven Online Worlds travel (docs/missions/agents-online.md):
   * Refreshes Mine by creation time, resolves newest/query/worldId with zero local-gallery fallback,
   * shows Entering until the player stands in the target online world, enforces both engine cancel and
   * a page-side deadline (settling and releasing immediately while fencing late completions from any
   * replacement travel), and runs the arrival seam bound to the visit epoch.
   */
  async function travel(req: OnlineTravelRequest & { agentId?: string; requestId?: string }): Promise<OnlineTravelReply> {
    if (busy || activeTravel) return { ok: false, outcome: 'busy' }
    const abort = new AbortController()
    const state = {
      requestId: req.requestId || null,
      abort,
      timedOut: false,
      entered: false,
      arrived: false,
      expectedEpoch: null as number | null,
      leftRoom: false,
    }
    activeTravel = state
    const isCurrent = () => activeTravel === state && !abort.signal.aborted
    const isStale = () => !isCurrent()
    const timeoutMs = deps.travelTimeoutMs ?? PAGE_TRAVEL_TIMEOUT_MS
    const deadlineTimer = setTimeout(() => {
      if (activeTravel !== state || abort.signal.aborted) return
      abortActiveTravel(state, true)
    }, timeoutMs)
    notice = undefined
    tripped = false

    const finishTravel = () => {
      clearTimeout(deadlineTimer)
      if (activeTravel === state) activeTravel = null
    }
    const clearIfCurrent = (clearGoing = false) => {
      if (activeTravel !== state) return
      if (clearGoing) going = undefined
      busy = undefined
      emit()
    }
    const abortedOutcome = (): OnlineTravelOutcome => (state.timedOut ? 'timeout' : 'cancelled')

    if (req.action === 'list') {
      busy = 'Finding your online worlds…'
      emit()
      try {
        const listedRes = await raceAbort(signInWithLists(isStale), abort.signal)
        if (listedRes.aborted || isStale()) return { ok: false, outcome: abortedOutcome() }
        const candidates = sortMineByCreatedAt(myWorlds)
          .map(toSafeOnlineTravelWorld)
          .filter((w): w is NonNullable<typeof w> => w !== null)
        return { ok: true, outcome: 'listed', candidates }
      } catch (err) {
        if (isStale()) return { ok: false, outcome: abortedOutcome() }
        safeFailure(err, 'Could not refresh your online worlds right now.')
        return { ok: false, outcome: connected ? 'offline' : 'auth-failed' }
      } finally {
        clearIfCurrent(false)
        finishTravel()
        if (lookLater) { lookLater = false; void lookAgain() }
      }
    }

    const pre = checkJoinEligible()
    if (!pre.ok) {
      notice = pre.reason
      emit()
      finishTravel()
      return { ok: false, outcome: 'not-eligible' }
    }

    going = req.query ? (cleanOnlineText(req.query, 64) || 'the online world') : 'your newest online world'
    busy = 'Entering…'
    emit()

    try {
      const signed = await raceAbort(signInWithLists(isStale), abort.signal)
      if (signed.aborted || isStale()) {
        clearIfCurrent(true)
        finishTravel()
        return { ok: false, outcome: abortedOutcome() }
      }
    } catch (err) {
      if (isStale()) {
        finishTravel()
        return { ok: false, outcome: abortedOutcome() }
      }
      safeFailure(err, 'Could not sign in to Online Oasis right now.')
      clearIfCurrent(true)
      finishTravel()
      return { ok: false, outcome: connected ? 'offline' : 'auth-failed' }
    }

    const currentOnlineId = deps.currentOnlineWorldId?.() ?? null
    const resolved = resolveOnlineTravelTarget(myWorlds, {
      worldId: req.worldId,
      query: req.query,
      newest: req.newest,
      currentOnlineWorldId: currentOnlineId,
    })

    if (resolved.outcome === 'none') {
      clearIfCurrent(true)
      finishTravel()
      return { ok: true, outcome: 'none' }
    }
    if (resolved.outcome === 'not-found') {
      clearIfCurrent(true)
      finishTravel()
      return { ok: false, outcome: 'not-found' }
    }
    if (resolved.outcome === 'ambiguous') {
      clearIfCurrent(true)
      finishTravel()
      return { ok: true, outcome: 'ambiguous', candidates: resolved.candidates }
    }
    if (resolved.outcome === 'already-there') {
      clearIfCurrent(true)
      finishTravel()
      const epoch = deps.currentSessionEpoch?.()
      return {
        ok: true,
        outcome: 'already-there',
        world: resolved.world,
        ...(typeof epoch === 'number' ? { visitEpoch: epoch } : {}),
      }
    }

    const epochBefore = deps.currentSessionEpoch?.() ?? 0
    let started = false
    try {
      started = await goIn({ world: resolved.world.id }, resolved.world.name, abort.signal, isStale)
    } catch (err) {
      if (isStale()) {
        finishTravel()
        return { ok: false, outcome: abortedOutcome() }
      }
      safeFailure(err, 'Could not enter that online world right now.')
      clearIfCurrent(true)
      finishTravel()
      return { ok: false, outcome: 'failed' }
    }

    if (!started) {
      if (isStale()) {
        finishTravel()
        return { ok: false, outcome: abortedOutcome() }
      }
      const outcome: OnlineTravelOutcome = lastGoInFailure === 'cancelled'
        ? abortedOutcome()
        : lastGoInFailure === 'save-blocked'
          ? 'save-blocked'
          : 'not-eligible'
      clearIfCurrent(true)
      finishTravel()
      return { ok: false, outcome }
    }

    state.entered = true
    const expectedEpoch = deps.currentSessionEpoch ? deps.currentSessionEpoch() : epochBefore + 1
    state.expectedEpoch = expectedEpoch
    // Release `busy` now that `startEnter` is underway: `OnlineSign` keeps showing `Going to <name>…` until
    // `onlineWorldIn === true`, while Go Local remains clickable if the owner decides to cancel.
    clearIfCurrent(false)

    try {
      const arrival = deps.waitForOnlineArrival
        ? await deps.waitForOnlineArrival(resolved.world.id, expectedEpoch, abort.signal)
        : { ok: true as const, visitEpoch: expectedEpoch }

      if (!arrival.ok) {
        // Undo the pending entry (as Go Local does) ONLY if still on that pending visit epoch (Merge Goat #2 + Merge Kid 5168).
        if ((abort.signal.aborted || arrival.outcome === 'timeout') && canRollbackPendingVisit(state)) {
          state.leftRoom = true
          if (activeTravel === state) {
            going = undefined
            emit()
          }
          deps.leaveRoom()
        }
        return { ok: false, outcome: abort.signal.aborted ? abortedOutcome() : arrival.outcome }
      }

      // Visit has arrived: never roll back this (or any later manual) visit on a subsequent cancel.
      state.arrived = true
      const stillOnArrivedVisit = () =>
        !isStale()
        && (!deps.currentSessionEpoch || deps.currentSessionEpoch() === arrival.visitEpoch)
        && (!deps.currentOnlineWorldId || deps.currentOnlineWorldId() === resolved.world.id)

      if (!stillOnArrivedVisit()) return { ok: false, outcome: abortedOutcome() }

      const runBring = deps.onOnlineTravelArrived ?? runOnlineTravelArrivalHook
      const broughtRes = await raceAbort(
        runBring({
          worldId: resolved.world.id,
          worldName: resolved.world.name,
          visitEpoch: arrival.visitEpoch,
          agentId: req.agentId || '',
        }),
        abort.signal,
      )
      if (broughtRes.aborted || !stillOnArrivedVisit()) return { ok: false, outcome: abortedOutcome() }

      return {
        ok: true,
        outcome: 'entered',
        world: resolved.world,
        visitEpoch: arrival.visitEpoch,
        brought: broughtRes.value,
      }
    } catch {
      return { ok: false, outcome: abort.signal.aborted ? abortedOutcome() : 'failed' }
    } finally {
      finishTravel()
      if (lookLater) { lookLater = false; void lookAgain() }
    }
  }

  function cancelTravel(requestId?: string): void {
    if (!activeTravel) return
    if (requestId && activeTravel.requestId && activeTravel.requestId !== requestId) return
    abortActiveTravel(activeTravel, false)
  }

  return { run, travel, cancelTravel, snapshot, refreshMissionsOnly, lookAgain }
}

const TRAVEL_ARRIVAL_TIMEOUT_MS = 25_000
const PAGE_TRAVEL_TIMEOUT_MS = 28_000

/** Wait until the Zustand collab session actually stands inside `targetWorldId` for `expectedEpoch`. */
export function waitForCollabOnlineArrival(
  targetWorldId: string,
  expectedEpoch: number,
  signal: AbortSignal,
  timeoutMs = TRAVEL_ARRIVAL_TIMEOUT_MS,
): Promise<{ ok: true; visitEpoch: number } | { ok: false; outcome: OnlineTravelOutcome }> {
  return new Promise(resolve => {
    let settled = false
    let unsub: (() => void) | null = null
    let timer: ReturnType<typeof setTimeout> | null = null

    const finish = (res: { ok: true; visitEpoch: number } | { ok: false; outcome: OnlineTravelOutcome }) => {
      if (settled) return
      settled = true
      if (timer !== null) clearTimeout(timer)
      if (unsub) unsub()
      signal.removeEventListener('abort', onAbort)
      resolve(res)
    }

    const onAbort = () => finish({ ok: false, outcome: 'cancelled' })

    const inspect = () => {
      const s = useCollabSession.getState()
      if (s.epoch !== expectedEpoch) {
        finish({ ok: false, outcome: 'cancelled' })
        return
      }
      if (s.restoringLocal || s.role !== 'online') {
        finish({ ok: false, outcome: s.message ? classifyOnlineTravelFailure(s.message) : 'cancelled' })
        return
      }
      if (s.status === 'ended' || s.status === 'error') {
        finish({ ok: false, outcome: classifyOnlineTravelFailure(s.message) })
        return
      }
      if (s.status === 'live' && s.onlineWorldIn && s.onlineWorld) {
        if (s.onlineWorld.id === targetWorldId) {
          finish({ ok: true, visitEpoch: s.epoch })
        } else {
          finish({ ok: false, outcome: 'failed' })
        }
      }
    }

    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    timer = setTimeout(() => finish({ ok: false, outcome: 'timeout' }), timeoutMs)
    unsub = useCollabSession.subscribe(() => inspect())
    inspect()
  })
}

/** React hook producing the `OnlineUI` value for `<OnlineUIProvider value={...}>` on local Oasis pages. */
/** The window or the tab comes back to its owner. */
export function whenLookedAt(look: () => void): () => void {
  const shown = () => { if (document.visibilityState === 'visible') look() }
  window.addEventListener('focus', look)
  document.addEventListener('visibilitychange', shown)
  return () => { window.removeEventListener('focus', look); document.removeEventListener('visibilitychange', shown) }
}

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
        lastVisitedName: lastOnlineWorldName,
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
        currentOnlineWorldId: () => {
          const s = useCollabSession.getState()
          return s.role === 'online' && !s.restoringLocal && s.onlineWorldIn ? (s.onlineWorld?.id ?? null) : null
        },
        currentSessionEpoch: () => useCollabSession.getState().epoch,
        waitForOnlineArrival: (targetWorldId, expectedEpoch, signal) =>
          waitForCollabOnlineArrival(targetWorldId, expectedEpoch, signal),
        onChange: () => setTick(t => t + 1),
      }),
    [setMissionsFence],
  )

  useEffect(() => onCollabMissionsChanged(() => { void controller.refreshMissionsOnly() }), [controller])
  useEffect(() => whenLookedAt(() => { void controller.lookAgain() }), [controller])

  useEffect(() => {
    if (isCollabSite()) return
    const unregister = getAgentEngineClient().setOnlineTravelHandler(
      req => controller.travel({
        requestId: req.requestId,
        action: req.action,
        agentId: req.agentId,
        worldId: req.worldId,
        query: req.query,
        newest: req.newest,
      }),
      getOnlineTravelTabId(),
      requestId => controller.cancelTravel(requestId),
    )
    return () => {
      controller.cancelTravel()
      unregister()
    }
  }, [controller])

  const visited = role === 'online' && onlineWorldIn ? onlineWorld?.id : undefined
  const visitedName = visited ? onlineWorld?.name ?? '' : ''
  useEffect(() => { if (visited) rememberOnlineWorld(visited, visitedName) }, [visited, visitedName])

  return controller.snapshot({ role, restoringLocal, onlineWorld, onlineIsHost, room, message, onlineWorldIn })
}
