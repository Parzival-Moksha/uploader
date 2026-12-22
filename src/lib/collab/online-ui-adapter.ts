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
import { loadWorld } from '@/lib/forge/world-persistence'
import { isGoogleFormWorldObjects } from '@/lib/spatial-web'
import { onlineApi, OnlineApiError, type OnlineApiClient } from './collab-online-api'
import {
  collabInviteLink,
  parseOnlineJoinInput,
  setCollabMissionsVisible,
  useCollabSession,
} from './collab-session'
import { endCollabRoom, onCollabMissionsChanged } from './collab-presence'
import type {
  OnlineMission as ServerOnlineMission,
  OnlineMissionStatus,
  OnlineVisibility,
  OnlineWorldMeta,
  OnlineWorldPublicCard,
  OnlineWorldRevision,
} from './collab-online-types'

// Mirrors Hipster's src/components/online/online-ui.tsx contract verbatim (zero import coupling until branches merge).
export interface AdapterWorldOptions {
  name: string
  visibility: OnlineVisibility
  anyoneCanEdit: boolean
  pvpEnabled: boolean
}

export interface AdapterOnlineWorld extends AdapterWorldOptions {
  id: string
  icon?: string
  thumbnailUrl?: string | null
  owned: boolean
  hasPassword: boolean
  guessingLocked?: boolean
  code?: string | null
  revisions?: readonly OnlineWorldRevision[]
}

export interface AdapterOnlineMission {
  id: string
  title: string
  notes: string
  status: OnlineMissionStatus
  assigneeName?: string | null
  canClaim: boolean
  canSetStatus: boolean
}

export type AdapterOnlineAction =
  | { type: 'go-online' | 'go-local' }
  | { type: 'join'; invite: string; password?: string }
  | { type: 'enter'; id: string; password?: string }
  | { type: 'create'; options: AdapterWorldOptions; password?: string }
  | { type: 'settings'; id: string; options: AdapterWorldOptions; password?: string | null }
  | { type: 'list-revisions' | 'rotate-code'; id: string }
  | { type: 'restore-revision'; id: string; rev: number }
  | { type: 'delete-world'; id: string }
  | { type: 'import'; localId: string; visibility: 'private' }
  | { type: 'add-mission'; title: string; notes: string }
  | { type: 'claim'; id: string }
  | { type: 'status'; id: string; status: OnlineMissionStatus }

export interface AdapterOnlineUI {
  generation: number
  connected: boolean
  creator: boolean
  setMissionsVisible: (visible: boolean) => void
  busy?: string
  notice?: string
  worlds: readonly AdapterOnlineWorld[]
  missions: readonly AdapterOnlineMission[]
  room: { worldId: string; name: string; code?: string; inviteLink?: string } | null
  run: (action: AdapterOnlineAction) => Promise<boolean>
}

export interface OnlineUIControllerDeps {
  api: OnlineApiClient
  loadLocalWorld: (localId: string) => Promise<{ meta?: { name?: string; icon?: string }; state: Record<string, unknown> } | null>
  currentLocalWorldId: () => string | null
  /** Checked before AND again right after ensureSession() (a player may enter a Google Form or lose their local world mid-handshake). */
  canEnterOnline?: () => { ok: true } | { ok: false; reason: string }
  localDisplayName: () => string
  startEnter: (payload: { session: string; world?: string; code?: string; invite?: string; password?: string }, returnLocalWorldId: string | null) => void
  leaveRoom: () => void
  setMissionsFence: (visible: boolean) => void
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
      owned: true,
      hasPassword: w.hasPassword,
      guessingLocked: w.guessingLocked,
      code: w.visibility === 'private' ? null : w.code,
      revisions: revisionsByWorld.get(w.id),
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

function mapMissions(list: readonly ServerOnlineMission[]): AdapterOnlineMission[] {
  return list.map(m => ({
    id: m.id,
    title: m.title,
    notes: m.notes,
    status: m.status,
    assigneeName: m.assigneeName,
    // Hipster + Goat (M): third player cannot claim an already-assigned mission; creator or unclaimed only.
    canClaim: !m.claimedByMe && m.status !== 'done' && (m.assigneeName === null || m.mine),
    canSetStatus: m.mine || m.claimedByMe,
  }))
}

export function createOnlineUIController(deps: OnlineUIControllerDeps) {
  let generation = 0
  let connected = false
  let creator = false
  let busy: string | undefined
  let notice: string | undefined
  let myWorlds: OnlineWorldMeta[] = []
  let publicWorlds: OnlineWorldPublicCard[] = []
  let missions: ServerOnlineMission[] = []
  const revisionsByWorld = new Map<string, readonly OnlineWorldRevision[]>()
  let lastRoomInfo: { worldId: string; name: string; code?: string; inviteLink?: string } | null = null

  const emit = () => deps.onChange()

  async function refreshLists(): Promise<void> {
    const [mine, pub, miss] = await Promise.all([
      deps.api.listMyWorlds(),
      deps.api.listPublicWorlds(0),
      deps.api.listMissions(),
    ])
    myWorlds = mine
    publicWorlds = pub.worlds
    missions = miss.missions
  }

  async function refreshMissionsOnly(): Promise<void> {
    if (!connected) return
    try {
      const miss = await deps.api.listMissions()
      missions = miss.missions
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

  async function run(action: AdapterOnlineAction): Promise<boolean> {
    notice = undefined
    try {
      switch (action.type) {
        case 'go-online': {
          busy = 'Connecting to Online Oasis…'
          emit()
          const sess = await deps.api.ensureSession()
          connected = true
          creator = sess.creator
          generation += 1
          await refreshLists()
          return true
        }
        case 'go-local': {
          busy = 'Returning to Local Oasis…'
          emit()
          deps.leaveRoom()
          await deps.api.revokeSession()
          connected = false
          creator = false
          myWorlds = []
          publicWorlds = []
          missions = []
          revisionsByWorld.clear()
          generation += 1
          return true
        }
        case 'enter': {
          const before = checkJoinEligible()
          if (!before.ok) { notice = before.reason; return false }
          busy = 'Entering Online World…'
          emit()
          const sess = await deps.api.ensureSession()
          connected = true
          creator = sess.creator
          const after = checkJoinEligible()
          if (!after.ok) { notice = after.reason; return false }
          deps.startEnter(
            { session: sess.session, world: action.id, ...(action.password ? { password: action.password } : {}) },
            after.localWorldId,
          )
          return true
        }
        case 'join': {
          const parsed = parseOnlineJoinInput(action.invite)
          if (!parsed) {
            notice = 'Enter a valid 6-character code or invite link.'
            return false
          }
          const before = checkJoinEligible()
          if (!before.ok) { notice = before.reason; return false }
          busy = 'Joining Online World…'
          emit()
          const sess = await deps.api.ensureSession()
          connected = true
          creator = sess.creator
          const after = checkJoinEligible()
          if (!after.ok) { notice = after.reason; return false }
          deps.startEnter(
            { session: sess.session, ...parsed, ...(action.password ? { password: action.password } : {}) },
            after.localWorldId,
          )
          return true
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
          notice = `Created "${world.name}".`
          return true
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
          notice = `Imported "${world.name}" as Private.`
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
          notice = `Restored revision #${action.rev}.`
          return true
        }
        case 'delete-world': {
          busy = 'Deleting Online World…'
          emit()
          await deps.api.deleteWorld(action.id)
          myWorlds = myWorlds.filter(w => w.id !== action.id)
          publicWorlds = publicWorlds.filter(w => w.id !== action.id)
          revisionsByWorld.delete(action.id)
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
  }): AdapterOnlineUI {
    let room: AdapterOnlineUI['room'] = null
    if (sessionState.role === 'online' && sessionState.onlineWorld) {
      const w = sessionState.onlineWorld
      const canShare = sessionState.onlineIsHost && w.mine
      room = {
        worldId: w.id,
        name: w.name,
        ...(canShare && w.visibility !== 'private' && w.code ? { code: w.code } : {}),
        ...(canShare && sessionState.room ? { inviteLink: collabInviteLink(sessionState.room) } : {}),
      }
      lastRoomInfo = room
    } else if (sessionState.restoringLocal && lastRoomInfo) {
      // Hold room non-null until local world restore finishes and local saves are safe again.
      room = lastRoomInfo
    } else {
      lastRoomInfo = null
    }

    return {
      generation,
      connected,
      creator,
      setMissionsVisible: deps.setMissionsFence,
      busy,
      notice: notice || (sessionState.role === 'online' ? sessionState.message || undefined : undefined),
      worlds: mergeWorlds(myWorlds, publicWorlds, revisionsByWorld, sessionState.role === 'online' ? sessionState.onlineWorld : null),
      missions: mapMissions(missions),
      room,
      run,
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
        localDisplayName: () => nameRef.current() || 'Player',
        startEnter: (payload, returnLocalId) => useCollabSession.getState().startEnteringOnline(payload, returnLocalId),
        leaveRoom: () => endCollabRoom(),
        setMissionsFence,
        onChange: () => setTick(t => t + 1),
      }),
    [setMissionsFence],
  )

  useEffect(() => onCollabMissionsChanged(() => { void controller.refreshMissionsOnly() }), [controller])

  return controller.snapshot({ role, restoringLocal, onlineWorld, onlineIsHost, room, message })
}
