'use client'

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { registerSlideCoverSubject } from '@/lib/slide-cover-draw'
import * as THREE from 'three'

import { getCameraSnapshot } from '@/lib/camera-bridge'
import { FirstPlace } from '@/lib/first-place'
import { wrapYaw } from '@/lib/wrap-yaw'
import { createRoomCommandSender } from '@/lib/world-commands/room-command-sender'
import { terrainResetEpoch } from '@/lib/forge/terrain-reset-epoch'
import { getPlayerAnimationState, getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import {
  connectToWorldRoom,
  isJoinRateLimited,
  isMultiplayerRoomConfigured,
  type MultiplayerRoomConnection,
  type MultiplayerRoomPlayer,
} from '@/lib/multiplayer-room-client'
import { worldMutationBus, type WorldMutation } from '@/lib/world-mutation-bus'
import { applyRemoteObjectGrab, clearPeerGrab, setLocalGrabHolder } from '@/lib/forge/ultrahand-bridge'
import { worldCommandToLegacyMutation } from '@/lib/world-commands/legacy-map'
import { colorForPlayerId as colorForId } from '@/lib/multiplayer-color'
import {
  getOrCreatePresencePlayerId,
  isPlaceholderDisplayName,
  readStoredPresenceName,
  rememberPresenceDisplayName,
  resolveRemotePlayerAvatarUrl,
  resolveVisitorDisplayName,
  visitorAvatarForSeed,
} from '@/lib/multiplayer-identity'
import { isShippedGalleryAvatar } from '@/lib/collab/collab-avatar-client'
import { ONLY_WHAT_SHIPS_CHANGED, resolvePackagedAvatarUrl } from '@/lib/only-what-ships'
import { withProfileAvatarBust } from '@/lib/profile-avatar-url'
import { DEFAULT_PROFILE_AVATAR_3D_URL } from '@/lib/profile-defaults'
import { readProfile } from '@/lib/profile-client'
import { showNotice } from './GlobalNotice'
import { hopFromFullCopy, isCopyFullError, useRoomChip } from '@/lib/room-chip'
import { createRoomRetry, useRoomWait } from '@/lib/room-rejoin'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { useOasisStore } from '@/store/oasisStore'
import { runWithoutQuestTracking } from '@/lib/quests'
import { collabSessionKey, isCollabSite, setCollabBodiesInScene, useCollabSession } from '@/lib/collab/collab-session'
import { noteWorldRoomSeat } from '@/lib/collab/arrival-spot'
import { startCollabPresence } from '@/lib/collab/collab-presence'
import { isLocalOasisPage } from '@/lib/oasis-profile'
import { villageCollabCards } from '@/components/village/village-collab-cards'
import { isGoogleFormWorldObjects } from '@/lib/spatial-web'
import { appendWorldChatMessage, recentChatBubbleBySession, sanitizeChatDisplayName, setWorldChatSender, useWorldChat, type RecentChatBubble } from '@/lib/world-chat'
import { getRemoteCast } from '../../lib/remote-cast'
import { RoomPersonPicker, type PersonBodies, type RemoteAgentBodies } from './RoomPersonPicker'
import { syncRoomAgents, useRoomPeople } from '@/lib/collab/room-people'
import { RemoteVRMAvatar } from './RemoteVRMAvatar'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { formatRemoteAgentLabel, PHONE_OR_VISITOR_MAX_AGENT_BODIES, pickNearestAgentBodyIds } from '@/lib/village/online-agents'
import {
  appendLiveStrokePoint,
  clearAllLiveStrokes,
  endLiveStroke,
  startLiveStroke,
} from '@/lib/forge/live-strokes'
import { sampleTerrainHeightAt } from '@/lib/forge/terrain-brush'
import { useBodySolid } from '@/lib/forge/use-body-solid'
import { createRemotePowerjumpTracker, registerPowerjumpTarget, resolveRemoteElevation } from '@/lib/forge/powerjump-signal'
import { playSkyLeapLandSound, playSkyLeapSound } from '@/lib/forge/sky-leap-sound'
import { setRemoteMapPlayers } from '@/lib/map/remote-players'

// 15 a second, the room's patch rate (28 Nov: 30 a second from each of 100 visitors saturated the deployed box).
const INPUT_SEND_INTERVAL_MS = 66
const INPUT_HEARTBEAT_INTERVAL_MS = 2000
// Position jitter epsilon for "did the player actually move?" — 5cm is well
// above VRM spring physics + camera bobbing noise but below any human walk
// step. Stricter values (2cm before) made stationary remotes get classified
// as walking on the receive side because their client kept emitting tiny
// drift positions. Height uses its own epsilon so terrain edits still sync
// without turning tiny ground-sampling noise into locomotion.
const INPUT_POSITION_EPSILON = 0.05
const INPUT_HEIGHT_EPSILON = 0.06
const INPUT_YAW_EPSILON = 0.04
const INPUT_IDLE_SPEED_EPSILON = 0.12
const REMOTE_RENDER_DELAY_MS = 120

function countLoadedObjects(state: ReturnType<typeof useOasisStore.getState>): number {
  return state.placedCatalogAssets.length
    + state.craftedScenes.length
    + (state.worldConjuredAssetIds?.length || 0)
    + (state.portalGates?.length || 0)
    + (state.spatialWebObjects?.length || 0)
}

function applyRemoteObjectRemoval(objectId: string, linkedAvatarIds: string[] = []): void {
  if (!objectId) return
  const removedAvatarIds = new Set([objectId, ...linkedAvatarIds])
  useOasisStore.setState(state => {
    const placedCatalogAssets = state.placedCatalogAssets.filter(entry => entry.id !== objectId)
    const craftedScenes = state.craftedScenes.filter(entry => entry.id !== objectId)
    const placedAgentAvatars = state.placedAgentAvatars.filter(entry => !removedAvatarIds.has(entry.id) && entry.linkedWindowId !== objectId)
    const placedAgentWindows = state.placedAgentWindows
      .filter(entry => entry.id !== objectId)
      .map(entry => removedAvatarIds.has(entry.linkedAvatarId || '')
        ? { ...entry, linkedAvatarId: undefined, anchorMode: 'detached' as const }
        : entry)
    const portalGates = state.portalGates.filter(entry => entry.id !== objectId)
    const spatialWebObjects = state.spatialWebObjects.filter(entry => entry.id !== objectId)
    const worldConjuredAssetIds = state.worldConjuredAssetIds.filter(id => id !== objectId)
    const worldLights = state.worldLights.filter(light => light.id !== objectId)
    const paintStrokes = state.paintStrokes.filter(stroke => stroke.id !== objectId)
    const text3dObjects = state.text3dObjects.filter(text => text.id !== objectId)
    const transforms = { ...state.transforms }
    delete transforms[objectId]
    for (const avatarId of linkedAvatarIds) delete transforms[avatarId]
    const { [objectId]: _removedBehavior, ...behaviors } = state.behaviors
    const audioPlaybackScopes = { ...state.audioPlaybackScopes }
    const localAudioBehaviors = { ...state.localAudioBehaviors }
    delete audioPlaybackScopes[objectId]
    delete localAudioBehaviors[objectId]
    for (const avatarId of linkedAvatarIds) {
      delete audioPlaybackScopes[avatarId]
      delete localAudioBehaviors[avatarId]
    }
    const liveAgentAvatarAudio = { ...state.liveAgentAvatarAudio }
    delete liveAgentAvatarAudio[objectId]
    for (const avatarId of linkedAvatarIds) delete liveAgentAvatarAudio[avatarId]
    return {
      placedCatalogAssets,
      craftedScenes,
      worldConjuredAssetIds,
      placedAgentAvatars,
      placedAgentWindows,
      portalGates,
      spatialWebObjects,
      worldLights,
      paintStrokes,
      text3dObjects,
      transforms,
      behaviors,
      audioPlaybackScopes,
      localAudioBehaviors,
      liveAgentAvatarAudio,
      focusedAgentWindowId: state.focusedAgentWindowId === objectId ? null : state.focusedAgentWindowId,
      selectedObjectId: removedAvatarIds.has(state.selectedObjectId || '') ? null : state.selectedObjectId,
      inspectedObjectId: removedAvatarIds.has(state.inspectedObjectId || '') ? null : state.inspectedObjectId,
      _loadedObjectCount: countLoadedObjects({
        ...state,
        placedCatalogAssets,
        craftedScenes,
        worldConjuredAssetIds,
        portalGates,
        spatialWebObjects,
      }),
    }
  })
}

type PortalMutationPayload = Extract<WorldMutation, { kind: 'portal_added' }>['payload']
type AgentWindowMutationPayload = Extract<WorldMutation, { kind: 'agent_window_added' }>['payload']
type AgentAvatarMutationPayload = Extract<WorldMutation, { kind: 'agent_avatar_added' }>['payload']

function upsertRemotePortalGate(portal: PortalMutationPayload): void {
  useOasisStore.setState(state => ({
    portalGates: state.portalGates.some(entry => entry.id === portal.id)
      ? state.portalGates.map(entry => entry.id === portal.id ? { ...entry, ...portal, id: entry.id } : entry)
      : [...state.portalGates, portal],
    _loadedObjectCount: state.portalGates.some(entry => entry.id === portal.id)
      ? state._loadedObjectCount
      : state._loadedObjectCount + 1,
  }))
}

function upsertRemoteAgentWindow(window: AgentWindowMutationPayload): void {
  useOasisStore.setState(state => ({
    placedAgentWindows: state.placedAgentWindows.some(entry => entry.id === window.id)
      ? state.placedAgentWindows.map(entry => entry.id === window.id ? { ...entry, ...window, id: entry.id } : entry)
      : [...state.placedAgentWindows, window],
  }))
}

function upsertRemoteAgentAvatar(avatar: AgentAvatarMutationPayload): void {
  useOasisStore.setState(state => ({
    placedAgentAvatars: state.placedAgentAvatars.some(entry => entry.id === avatar.id)
      ? state.placedAgentAvatars.map(entry => entry.id === avatar.id ? { ...entry, ...avatar, id: entry.id } : entry)
      : [...state.placedAgentAvatars, avatar],
  }))
}
const REMOTE_SNAPSHOT_BUFFER = 6
const REMOTE_POSITION_CATCHUP = 9
const REMOTE_YAW_CATCHUP = 9

/** Resolve the avatar URL this client should announce to peers so others see the same body this page renders. */
export function outboundPresenceAvatarUrl(
  avatarUrl: string | null | undefined,
  opts: { hosted: boolean; playerId: string; packaged?: boolean; standIns?: Readonly<Record<string, string>> | null },
): string {
  const raw = (typeof avatarUrl === 'string' ? avatarUrl.trim() : '')
    || (opts.hosted && opts.playerId ? visitorAvatarForSeed(opts.playerId) : DEFAULT_PROFILE_AVATAR_3D_URL)
  return resolvePackagedAvatarUrl(raw, opts.packaged, opts.standIns)
}

function makePresenceId(): string {
  return getOrCreatePresencePlayerId()
}

function makePresenceName(playerId: string): string {
  if (typeof window === 'undefined') return 'Visitor'
  return resolveVisitorDisplayName(playerId, { storedName: readStoredPresenceName() })
}

// (colorForId is imported above from @/lib/multiplayer-color — single source
// of truth shared with PaintCursor's wand-tip sparkler tint.)

function getLocalPose(): { position: [number, number, number]; yaw: number } | null {
  const avatarPose = getPlayerAvatarPose()
  // The walker's facing adds up every turn (PlayerAvatar never wraps it); the room clamped it at +-4 PI, so after a few
  // circles everyone else saw this body frozen facing one way, running backwards (the owner and Yuri, 16 Dec).
  if (avatarPose) return { position: avatarPose.position, yaw: wrapYaw(avatarPose.yaw) }
  const camera = getCameraSnapshot()
  if (!camera) return null
  const [fx, , fz] = camera.forward
  const groundY = sampleTerrainHeightAt(
    useOasisStore.getState().terrainHeights,
    camera.position[0],
    camera.position[2],
  )
  return {
    position: [camera.position[0], groundY, camera.position[2]],
    yaw: Math.atan2(fx, fz || 1),
  }
}

interface RemoteSnapshot {
  // Server-side updatedAt (Date.now() on the room) at the moment this pose
  // was last touched. Using server time instead of local arrival time
  // sidesteps the "React batches three WS messages into one tick → three
  // snapshots with identical local arrival time → interpolation collapses
  // and the avatar teleports" failure mode.
  serverTime: number
  position: [number, number, number]
  yaw: number
}

function shortAngle(target: number, current: number): number {
  let diff = target - current
  while (diff > Math.PI) diff -= Math.PI * 2
  while (diff < -Math.PI) diff += Math.PI * 2
  return diff
}

function animationStateForSpeed(speed: number): string {
  if (speed <= INPUT_IDLE_SPEED_EPSILON) return 'idle'
  if (speed > 6) return 'sprint'
  if (speed > 2.4) return 'run'
  return 'walk'
}

/** Someone a guest can talk to by walking up and pressing E: the LAN party's Djinn (scripts/party-djinn.mjs). */
const TALKABLE_PLAYER_PREFIX = 'party-djinn'
const TALK_RADIUS_M = 4

export function RemotePresenceAvatar({
  player,
  chatBubble,
  bodies,
  agents,
  nameOnly,
}: {
  player: MultiplayerRoomPlayer
  bodies: PersonBodies
  agents: RemoteAgentBodies
  chatBubble?: RecentChatBubble
  nameOnly?: boolean
}) {
  const groupRef = useRef<THREE.Group>(null)
  useEffect(() => {
    const group = groupRef.current
    if (!group) return
    return registerSlideCoverSubject(`remote:${player.sessionId}`, group)
  }, [player.sessionId])
  const hosted = useIsHostedOasis()
  useBodySolid(groupRef, !hosted && player.role !== 'visitor' && !player.isAgent)
  const bufferRef = useRef<RemoteSnapshot[]>([])
  const [firstPlace] = useState(() => new FirstPlace(!player.isAgent))
  // Server↔local time anchor. We compute serverNow as
  //   serverNow = performance.now() - firstLocalTime + firstServerTime
  // After this anchor is set on the first incoming snapshot, we render at
  // serverNow - REMOTE_RENDER_DELAY_MS, interpolating between two snapshots
  // bracketing that server time. Server clock drift over a session is fine
  // for a friend-server use case; rebase if drift becomes a real problem.
  const timeAnchorRef = useRef<{ firstLocal: number; firstServer: number } | null>(null)
  // Per-frame inferred speed in m/s — fed to RemoteVRMAvatar so its animation
  // state machine can pick idle/walk/run/sprint without us reaching into the
  // controller. Smoothed mildly so a single jittery snapshot doesn't pop the
  // state machine between idle and walk.
  const lastPosRef = useRef<THREE.Vector3>(new THREE.Vector3(player.position[0], player.position[1], player.position[2]))
  const smoothedSpeedRef = useRef<number>(0)
  const powerjumpTrackerRef = useRef(createRemotePowerjumpTracker())
  const [speed, setSpeed] = useState(0)
  const color = player.color || '#38bdf8'
  // 4B: a seat with its own GLB shows a gallery body until that file is in (and if it never is).
  const listedAvatarUrl = resolveRemotePlayerAvatarUrl(player)
  const avatarUrl = player.collabGlb && !isShippedGalleryAvatar(listedAvatarUrl)
    ? visitorAvatarForSeed(player.playerId || player.sessionId || 'remote-visitor')
    : listedAvatarUrl
  const badge = useCollabSession(s => {
    if (s.role !== 'online' && !s.visitor) return null
    if (player.playerId !== 'collab:' + player.sessionId) return null
    const seat = s.seats.find(p => p.sid === player.sessionId)
    if (!seat?.role || seat.ghost) return null
    return seat.host ? 'Owner' : seat.role === 'visitor' ? 'Visitor' : 'Installed'
  })
  useEffect(() => {
    if (!badge) return
    bodies.set(player.sessionId, groupRef)
    return () => { bodies.delete(player.sessionId) }
  }, [badge, bodies, player.sessionId])
  const onlineVisit = useCollabSession(s => s.role === 'online' || (s.role === 'guest' && s.visitor))
  useEffect(() => {
    if (!player.isAgent || !onlineVisit) return
    agents.set(player.sessionId, {
      ref: groupRef,
      agent: {
        id: player.sessionId,
        name: player.displayName || 'Agent',
        ownerName: player.agentOwnerName || '',
        color,
      },
    })
    return () => { agents.delete(player.sessionId) }
  }, [player.isAgent, player.sessionId, player.displayName, player.agentOwnerName, color, onlineVisit, agents])
  const displayName = player.isAgent
    ? formatRemoteAgentLabel(player.displayName, player.agentOwnerName)
    : resolveVisitorDisplayName(player.playerId || player.sessionId, {
        profileName: player.displayName,
      })

  // Unseen until the frame loop below has put it at its first place (lib/first-place.ts).
  useLayoutEffect(() => { if (groupRef.current) groupRef.current.visible = false }, [])

  useEffect(() => {
    const tracker = powerjumpTrackerRef.current
    tracker.reset()
    return registerPowerjumpTarget(player.sessionId, () => {
      const g = groupRef.current
      return g ? [g.position.x, g.position.y, g.position.z] : null
    })
  }, [player.sessionId])

  useEffect(() => {
    const localNow = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const last = bufferRef.current[bufferRef.current.length - 1]
    if (last
      && Math.abs(last.position[0] - player.position[0]) < 0.0001
      && Math.abs(last.position[1] - player.position[1]) < 0.0001
      && Math.abs(last.position[2] - player.position[2]) < 0.0001
      && Math.abs(last.yaw - player.yaw) < 0.0001) {
      return
    }
    // Anchor server↔local time on the first snapshot, and advance the anchor
    // whenever a newer snapshot arrives ahead of our estimated server clock
    // (a remote who joined before us starts with a stale updatedAt; without
    // advancing, renderTime stays permanently behind buffer[0] and freezes the
    // remote mid-arc whenever they stop moving or land from a Powerjump).
    const prevAnchor = timeAnchorRef.current
    const estimatedServerNow = prevAnchor ? (localNow - prevAnchor.firstLocal + prevAnchor.firstServer) : localNow
    const snapServerTime = player.updatedAt || estimatedServerNow
    if (!prevAnchor || snapServerTime > estimatedServerNow) {
      timeAnchorRef.current = { firstLocal: localNow, firstServer: snapServerTime }
    }
    bufferRef.current.push({
      serverTime: snapServerTime,
      position: [player.position[0], player.position[1], player.position[2]],
      yaw: player.yaw,
    })
    // Keep the buffer sorted by serverTime in case messages arrive out of
    // order during a network hiccup. Bubble-up since we usually append at
    // the end and only the last entry can be out of place.
    for (let i = bufferRef.current.length - 1; i > 0; i -= 1) {
      if (bufferRef.current[i].serverTime < bufferRef.current[i - 1].serverTime) {
        const tmp = bufferRef.current[i]
        bufferRef.current[i] = bufferRef.current[i - 1]
        bufferRef.current[i - 1] = tmp
      } else break
    }
    if (bufferRef.current.length > REMOTE_SNAPSHOT_BUFFER) {
      bufferRef.current.shift()
    }
  }, [player.position[0], player.position[1], player.position[2], player.yaw, player.updatedAt])

  useFrame((_, delta) => {
    const group = groupRef.current
    if (!group) return
    const buffer = bufferRef.current
    if (buffer.length === 0) return

    const localNow = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const { position: latestPlace, yaw: latestYaw } = buffer[buffer.length - 1]
    const first = firstPlace.next(latestPlace, latestYaw, localNow)
    group.visible = first !== 'unseen'
    if (first === 'unseen') return
    if (first === 'put') {
      buffer.splice(0, buffer.length - 1)
      const groundY = sampleTerrainHeightAt(useOasisStore.getState().terrainHeights, latestPlace[0], latestPlace[2])
      group.position.set(latestPlace[0], resolveRemoteElevation(latestPlace[1], groundY), latestPlace[2])
      group.rotation.y = latestYaw
      powerjumpTrackerRef.current.reset()
    }
    const anchor = timeAnchorRef.current
    const serverNow = anchor ? (localNow - anchor.firstLocal + anchor.firstServer) : localNow
    const renderTime = serverNow - REMOTE_RENDER_DELAY_MS

    let target: { position: [number, number, number]; yaw: number }
    if (buffer.length === 1 || renderTime >= buffer[buffer.length - 1].serverTime) {
      const last = buffer[buffer.length - 1]
      target = { position: last.position, yaw: last.yaw }
    } else if (renderTime <= buffer[0].serverTime) {
      const first = buffer[0]
      target = { position: first.position, yaw: first.yaw }
    } else {
      let lo = buffer[0]
      let hi = buffer[1]
      for (let i = 1; i < buffer.length; i += 1) {
        if (buffer[i].serverTime >= renderTime) {
          hi = buffer[i]
          lo = buffer[i - 1]
          break
        }
      }
      const span = hi.serverTime - lo.serverTime
      const alpha = span <= 0 ? 1 : (renderTime - lo.serverTime) / span
      const yawDiff = shortAngle(hi.yaw, lo.yaw)
      target = {
        position: [
          lo.position[0] + (hi.position[0] - lo.position[0]) * alpha,
          lo.position[1] + (hi.position[1] - lo.position[1]) * alpha,
          lo.position[2] + (hi.position[2] - lo.position[2]) * alpha,
        ],
        yaw: lo.yaw + yawDiff * alpha,
      }
    }

    const terrainY = sampleTerrainHeightAt(
      useOasisStore.getState().terrainHeights,
      target.position[0],
      target.position[2],
    )
    const resolvedY = resolveRemoteElevation(target.position[1], terrainY)
    if (resolvedY !== target.position[1]) {
      target = {
        position: [target.position[0], resolvedY, target.position[2]],
        yaw: target.yaw,
      }
    }

    const catchUp = 1 - Math.exp(-REMOTE_POSITION_CATCHUP * delta)
    group.position.x += (target.position[0] - group.position.x) * catchUp
    group.position.y += (target.position[1] - group.position.y) * catchUp
    group.position.z += (target.position[2] - group.position.z) * catchUp
    const yawCatch = 1 - Math.exp(-REMOTE_YAW_CATCHUP * delta)
    // Just cast a bolt (remote-cast.ts): face where it went, not where the last pose said.
    const cast = getRemoteCast(player.sessionId)
    group.rotation.y += shortAngle(cast ? cast.yaw : target.yaw, group.rotation.y) * yawCatch

    const pj = powerjumpTrackerRef.current.step(player.animState, group.position.y, localNow, delta)
    if (pj.tookOff) {
      const pos: [number, number, number] = [group.position.x, group.position.y, group.position.z]
      window.dispatchEvent(new CustomEvent('oasis:sky-leap', {
        detail: { x: pos[0], y: pos[1], z: pos[2], fizzle: false, sourceId: player.sessionId, remote: true },
      }))
      playSkyLeapSound(false, pos)
    } else if (pj.landed) {
      const pos: [number, number, number] = [group.position.x, group.position.y, group.position.z]
      window.dispatchEvent(new CustomEvent('oasis:sky-leap-land', {
        detail: { x: pos[0], y: pos[1], z: pos[2], impactSpeed: pj.impactSpeed, sourceId: player.sessionId, remote: true },
      }))
      playSkyLeapLandSound(pj.impactSpeed, pos)
    }

    // ── Infer ground-plane speed from the SNAPSHOT BUFFER's most recent two
    // entries (server-domain), not from the group's catch-up displacement.
    // The catch-up lerp is asymptotic so group-displacement is never quite
    // zero, which makes a STATIONARY remote read as perpetually walking.
    // Buffer-derived speed is 0 the instant new snapshots stop arriving.
    if (player.animState === 'idle') {
      smoothedSpeedRef.current = 0
      if (speed !== 0) setSpeed(0)
      lastPosRef.current.set(group.position.x, group.position.y, group.position.z)
      return
    }

    if (buffer.length >= 2) {
      const latest = buffer[buffer.length - 1]
      const prev = buffer[buffer.length - 2]
      const dt = (latest.serverTime - prev.serverTime) / 1000
      let targetSpeed = 0
      if (dt > 0.001) {
        const dx = latest.position[0] - prev.position[0]
        const dz = latest.position[2] - prev.position[2]
        targetSpeed = Math.sqrt(dx * dx + dz * dz) / dt
      }
      // Stale-snapshot guard: if the latest snapshot is more than 350ms old
      // in server time (anchor-adjusted), treat as idle. Prevents the avatar
      // from holding a walk animation when the network goes quiet.
      const anchorForGuard = timeAnchorRef.current
      if (anchorForGuard) {
        const serverNowGuard = localNow - anchorForGuard.firstLocal + anchorForGuard.firstServer
        if (serverNowGuard - latest.serverTime > 350) targetSpeed = 0
      }
      const smoothing = 1 - Math.exp(-12 * delta)
      smoothedSpeedRef.current += (targetSpeed - smoothedSpeedRef.current) * smoothing
      if (targetSpeed === 0 && smoothedSpeedRef.current < 0.08) {
        smoothedSpeedRef.current = 0
        if (speed !== 0) setSpeed(0)
      } else if (Math.abs(smoothedSpeedRef.current - speed) > 0.15) {
        setSpeed(smoothedSpeedRef.current)
      }
    } else if (speed !== 0) {
      smoothedSpeedRef.current = 0
      setSpeed(0)
    }
    lastPosRef.current.set(group.position.x, group.position.y, group.position.z)
  })

  return (
    <RemoteVRMAvatar
      ref={groupRef}
      avatarUrl={avatarUrl}
      // A shipped gallery body is never swapped for an uploaded file (Merge Kid's 4254): no file is even fetched.
      collabGlb={isShippedGalleryAvatar(listedAvatarUrl) ? undefined : player.collabGlb}
      profileAvatarUrl={player.profileAvatarUrl}
      cacheKey={player.sessionId}
      combatId={`pvp:${player.sessionId}`}
      displayName={player.isAgent ? displayName : (badge ? badge + ' · ' + (sanitizeChatDisplayName(displayName) || 'Player') : displayName)}
      color={color}
      speed={speed}
      animState={player.animState}
      chatBubble={chatBubble?.text}
      chatBubbleId={chatBubble?.id}
      nameOnly={nameOnly}
    />
  )
}

export function MultiplayerPresenceLayer() {
  // What each player just said, over their heads for a few seconds.
  const chatMessages = useWorldChat(state => state.messages)
  const people = useRef<PersonBodies>(new Map())
  const agentBodies = useRef<RemoteAgentBodies>(new Map())
  const onlinePeople = useCollabSession(s => s.role === 'online' || (s.role === 'guest' && s.visitor))
  const isVisitor = useCollabSession(s => s.visitor)
  const limitAgentBodies = isVisitor || (typeof window !== 'undefined' && isProbablyMobileDevice())
  const [nearestAgentBodyIds, setNearestAgentBodyIds] = useState<Set<string>>(() => new Set())
  const threads = useRoomPeople(s => s.threads)
  const [chatNow, setChatNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setChatNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const rawActiveWorldId = useOasisStore(s => s.viewingWorldId || s.activeWorldId)
  // On the hosted Oasis the placeholder world does not exist: until a deep link or the landing world sets the real one,
  // there is no room to join (Perf, 28 Nov: every demo visit first asked join-claim?worldId=forge-default and got a 404).
  const hostedOasis = useIsHostedOasis()
  const hostedOasisRef = useRef(hostedOasis)
  hostedOasisRef.current = hostedOasis
  const activeWorldId = hostedOasis && rawActiveWorldId === 'forge-default' ? '' : rawActiveWorldId
  const activeWorldPvpEnabled = useOasisStore(s => {
    const id = s.viewingWorldId || s.activeWorldId
    return s.worldRegistry.find(world => world.id === id)?.pvpEnabled === true
  })
  const activeWorldIsGoogleForm = useOasisStore(s => isGoogleFormWorldObjects(s.spatialWebObjects))
  const avatarUrl = useOasisStore(s => s.avatar3dUrl)
  // Latest avatarUrl read at connect time. After connect, we send profile
  // mutations on changes instead of reconnecting the whole room.
  const avatarUrlRef = useRef(avatarUrl)
  avatarUrlRef.current = avatarUrl
  const sentAvatarUrlRef = useRef<string | null>(null)
  const profileAvatarUrlRef = useRef('')
  const playerIdRef = useRef<string>('')
  const playerNameRef = useRef<string>('Visitor')
  const playerColorRef = useRef<string>('#38bdf8')
  // Latest computed max values from the user's profile. Set by the profile
  // fetch effect below; used at join time to seed the room's player state.
  const maxHpRef = useRef<number>(100)
  const manaRef = useRef<number>(20)
  const maxManaRef = useRef<number>(20)
  const connectionRef = useRef<MultiplayerRoomConnection | null>(null)
  const lastSentPoseRef = useRef<{ position: [number, number, number]; yaw: number } | null>(null)
  const previousPoseRef = useRef<{ position: [number, number, number]; yaw: number; time: number } | null>(null)
  const lastSentAnimStateRef = useRef<string | null>(null)
  const lastSentAtRef = useRef<number>(0)
  const [players, setPlayers] = useState<MultiplayerRoomPlayer[]>([])
  // After each commit: how many of a Collab Room's people and agents are in the scene (agent pictures wait for 0).
  useEffect(() => {
    setCollabBodiesInScene(players.filter(player => player.playerId.startsWith('collab:') || player.playerId.startsWith('collab-agent:')).length)
  }, [players])
  useEffect(() => () => setCollabBodiesInScene(0), [])
  const [reconnectTick, setReconnectTick] = useState(0)
  // A move to another room of this world (RoomChip): leave this room and rejoin the chosen one.
  const roomMoveTick = useRoomChip(s => s.moveTick)
  const setWorldChatWorldId = useWorldChat(state => state.setWorldId)
  const setWorldChatLocalSessionId = useWorldChat(state => state.setLocalSessionId)
  // Go Online (lib/collab): while this page hosts or joins a Collab Room, that room replaces the world room.
  const collabKey = useCollabSession(collabSessionKey)
  // Keep an Online World's presence identity decoupled from the underlying local activeWorldId (Merge Kid 4611 +
  // Merge Goat + Anorakdev): deleting or updating the home return world while Online must never restart the socket.
  const isOnlineVisit = Boolean(collabKey && collabKey.startsWith('online:'))
  const presenceWorldId = isOnlineVisit ? collabKey! : activeWorldId
  const presenceRawWorldId = isOnlineVisit ? collabKey! : rawActiveWorldId
  const presenceIsGoogleForm = isOnlineVisit ? false : activeWorldIsGoogleForm
  const presencePvpEnabled = isOnlineVisit ? false : activeWorldPvpEnabled
  const reconnectAttemptRef = useRef(0)
  /** The world whose copies were all full, once the person was told. */
  const toldFullRef = useRef<string | null>(null)
  // Tracks which world we last cleared live-strokes for, so transient WS
  // reconnects (which bump reconnectTick) don't wipe in-progress strokes.
  const clearedWorldIdRef = useRef<string | null>(null)
  const commandRejectRecoveryTimerRef = useRef<number | null>(null)

  const requestCommandRejectRecovery = () => {
    if (commandRejectRecoveryTimerRef.current !== null) return
    const fallbackWorldId = activeWorldId
    if (!fallbackWorldId) return
    commandRejectRecoveryTimerRef.current = window.setTimeout(() => {
      commandRejectRecoveryTimerRef.current = null
      const store = useOasisStore.getState()
      if (store.viewingWorldId === fallbackWorldId) {
        console.warn('[oasis-room] command rejected; reloading viewed world state from server for deterministic recovery')
        store.enterViewMode(fallbackWorldId, store.isViewModeEditable)
        return
      }
      if (store.activeWorldId !== fallbackWorldId) return
      console.warn('[oasis-room] command rejected; reloading world state from server for deterministic recovery')
      store.loadWorldState({ silent: true, remote: true })
    }, 15)
  }

  useEffect(() => {
    const playerId = makePresenceId()
    playerIdRef.current = playerId
    playerNameRef.current = makePresenceName(playerId)
    playerColorRef.current = colorForId(playerId)
    if (hostedOasis && !avatarUrlRef.current) {
      avatarUrlRef.current = visitorAvatarForSeed(playerId)
    }
  }, [hostedOasis])

  // Override the legacy `Visitor XXXX` localStorage name with the user's
  // actual profile.displayName once it loads, AND re-pull whenever the user
  // edits their profile mid-session (ProfileButton dispatches the
  // `oasis:profile-updated` event after a successful save).
  useEffect(() => {
    let cancelled = false
    let pendingProfile: { displayName?: string; profileAvatarUrl?: string } | null = null

    const sendProfilePatch = (patch: { displayName?: string; profileAvatarUrl?: string }) => {
      const connection = connectionRef.current
      if (connection) {
        connection.sendProfile(patch)
      } else {
        pendingProfile = { ...(pendingProfile || {}), ...patch }
      }
    }

    const apply = (fromProfile: string, profileAvatarUrl?: string | null) => {
      const avatarUrl = profileAvatarUrl || ''
      profileAvatarUrlRef.current = avatarUrl
      const patch: { displayName?: string; profileAvatarUrl?: string } = { profileAvatarUrl: avatarUrl }
      // Skip generic placeholders ("Player 1", "Brave", "Wanderer", "Visitor XXXX")
      // so strangers keep their fun Adjective + Animal default until they choose a name.
      if (!isPlaceholderDisplayName(fromProfile)) {
        playerNameRef.current = fromProfile
        rememberPresenceDisplayName(fromProfile)
        patch.displayName = fromProfile
      }
      sendProfilePatch(patch)
    }

    const refresh = (fresh = false) => {
      readProfile(fresh)
        .then((data: { displayName?: string; avatar_url?: string | null; mana?: number; maxHp?: number; maxMana?: number; stats?: { maxHp?: number; maxMana?: number } } | null) => {
          if (cancelled) return
          // PvP max values — prefer the explicit fields, fall back to stats.
          // These are used at the next room connect; mid-session changes
          // require a reconnect to take effect (rare — skills change rarely).
          const maxHp = typeof data?.maxHp === 'number'
            ? data.maxHp
            : (typeof data?.stats?.maxHp === 'number' ? data.stats.maxHp : null)
          const maxMana = typeof data?.maxMana === 'number'
            ? data.maxMana
            : (typeof data?.stats?.maxMana === 'number' ? data.stats.maxMana : null)
          if (maxHp !== null) maxHpRef.current = maxHp
          if (maxMana !== null) maxManaRef.current = maxMana
          if (typeof data?.mana === 'number') {
            manaRef.current = Math.max(0, Math.min(maxManaRef.current, data.mana))
          }
          if (!data) return
          const profileAvatarUrl = withProfileAvatarBust(data.avatar_url, Date.now()) || ''
          apply((data.displayName || '').trim(), profileAvatarUrl)
        })
        .catch(() => {})
    }

    refresh()

    const onProfileUpdated = () => refresh(true)
    window.addEventListener('oasis:profile-updated', onProfileUpdated)

    // Flush pending profile once the connection establishes (async after this
    // effect runs). Stops polling when consumed or unmount.
    const flushTimer = window.setInterval(() => {
      if (cancelled) return
      if (pendingProfile && connectionRef.current) {
        connectionRef.current.sendProfile(pendingProfile)
        pendingProfile = null
      }
    }, 250)

    return () => {
      cancelled = true
      window.removeEventListener('oasis:profile-updated', onProfileUpdated)
      window.clearInterval(flushTimer)
    }
  }, [])

  useEffect(() => {
    const store = useOasisStore.getState()
    return worldMutationBus.subscribe(mutation => runWithoutQuestTracking(() => {
      if (mutation.kind === 'object_added') {
        store.applyRemoteCatalogPlacement(mutation.payload)
      } else if (mutation.kind === 'object_updated') {
        store.applyRemoteCatalogUpdate(mutation.payload.id, mutation.payload.updates)
      } else if (mutation.kind === 'object_removed') {
        clearPeerGrab(mutation.payload.id)
        applyRemoteObjectRemoval(mutation.payload.id, mutation.payload.linkedAvatarIds)
      } else if (mutation.kind === 'object_transformed') {
        const { id, position, rotation, scale } = mutation.payload
        store.applyRemoteObjectTransform(id, { position, rotation, scale })
      } else if (mutation.kind === 'object_grab') {
        applyRemoteObjectGrab(mutation.payload)
      } else if (mutation.kind === 'crafted_scene_added') {
        store.applyRemoteCraftedScene(mutation.payload)
      } else if (mutation.kind === 'crafted_scene_updated') {
        store.applyRemoteCraftedSceneUpdate(mutation.payload.id, mutation.payload.updates)
      } else if (mutation.kind === 'portal_added') {
        upsertRemotePortalGate(mutation.payload)
      } else if (mutation.kind === 'spatial_web_added') {
        store.applyRemoteSpatialWebObject(mutation.payload)
      } else if (mutation.kind === 'spatial_web_updated') {
        store.applyRemoteSpatialWebUpdate(mutation.payload.id, mutation.payload.updates)
      } else if (mutation.kind === 'spatial_web_value_set') {
        store.applyRemoteSpatialWebValue(mutation.payload)
      } else if (mutation.kind === 'agent_window_added') {
        upsertRemoteAgentWindow(mutation.payload)
      } else if (mutation.kind === 'agent_avatar_added') {
        upsertRemoteAgentAvatar(mutation.payload)
      } else if (mutation.kind === 'placement_vfx') {
        store.spawnPlacementVfx(mutation.payload.position, mutation.payload.typeOverride)
      } else if (mutation.kind === 'march_order_vfx') {
        store.spawnMarchOrderVfx(mutation.payload.position)
      } else if (mutation.kind === 'sky_changed') {
        store.applyRemoteSkyChange(mutation.payload.skyBackgroundId)
      } else if (mutation.kind === 'spawn_changed') {
        store.applyRemoteSpawnChange(mutation.payload.spawn)
      } else if (mutation.kind === 'ground_changed') {
        store.applyRemoteGroundChange(mutation.payload.groundPresetId)
      } else if (mutation.kind === 'ground_painted') {
        const { cx, cz, presetId, size, stretch } = mutation.payload
        store.applyRemoteGroundPaint(cx, cz, presetId, size, stretch)
      } else if (mutation.kind === 'ground_tile_erased') {
        store.applyRemoteGroundTileErase(mutation.payload.x, mutation.payload.z)
      } else if (mutation.kind === 'ground_tiles_cleared') {
        store.applyRemoteGroundTilesClear()
      } else if (mutation.kind === 'terrain_brushed') {
        const { x, z, radius, intensity, direction, deltaSeconds } = mutation.payload
        store.applyRemoteTerrainBrush(x, z, radius, intensity, direction, deltaSeconds)
      } else if (mutation.kind === 'terrain_reset') {
        store.applyRemoteTerrainReset()
      } else if (mutation.kind === 'behavior_updated') {
        store.applyRemoteObjectBehavior(mutation.payload.id, mutation.payload.updates)
      } else if (mutation.kind === 'light_added') {
        store.applyRemoteLightAdded(mutation.payload.light)
      } else if (mutation.kind === 'light_removed') {
        clearPeerGrab(mutation.payload.id)
        store.applyRemoteLightRemoved(mutation.payload.id)
      } else if (mutation.kind === 'light_updated') {
        store.applyRemoteLightUpdated(mutation.payload.id, mutation.payload.updates)
      } else if (mutation.kind === 'stroke_started') {
        const { strokeId, authorId, authorColor, style } = mutation.payload
        startLiveStroke({ id: strokeId, authorId, authorColor, style })
      } else if (mutation.kind === 'stroke_pointed') {
        appendLiveStrokePoint(mutation.payload.strokeId, mutation.payload.point)
      } else if (mutation.kind === 'stroke_ended') {
        // Persist FIRST so the persistent mesh is mounted before we clear the
        // live preview — otherwise there's a one-frame blink between the live
        // stroke vanishing and the persisted PaintStrokeMesh appearing.
        store.applyRemotePaintStroke(mutation.payload.finalStroke)
        endLiveStroke(mutation.payload.strokeId)
      } else if (mutation.kind === 'stroke_updated') {
        store.applyRemotePaintStrokeUpdated(mutation.payload.id, mutation.payload.updates)
      } else if (mutation.kind === 'stroke_removed') {
        store.applyRemotePaintStrokeRemoval(mutation.payload.id)
      } else if (mutation.kind === 'text3d_added') {
        store.applyRemoteText3dAdded(mutation.payload)
      } else if (mutation.kind === 'text3d_updated') {
        store.applyRemoteText3dUpdated(mutation.payload.id, mutation.payload.updates)
      } else if (mutation.kind === 'text3d_removed') {
        store.applyRemoteText3dRemoved(mutation.payload.id)
      }
    }))
  }, [])

  // Another world, or another kind of room: that wait is over (a retry in the same world keeps it).
  useEffect(() => () => useRoomWait.getState().end(), [presenceWorldId, collabKey, presenceIsGoogleForm])

  useEffect(() => {
    if (!presenceWorldId) {
      setPlayers([])
      setWorldChatWorldId(null)
      setWorldChatSender(null)
      setWorldChatLocalSessionId(null)
      return
    }
    if (presenceIsGoogleForm) {
      // A form world joins no room: a peer that walks into one leaves it (the Join box is not offered there).
      if (useCollabSession.getState().role === 'peer') useCollabSession.getState().stop('You left the room: a form world does not join rooms.')
      setPlayers([])
      setWorldChatWorldId(null)
      setWorldChatSender(null)
      setWorldChatLocalSessionId(null)
      return
    }
    setWorldChatWorldId(presenceWorldId)
    const playerId = playerIdRef.current
    if (!playerId) return

    if (collabKey) {
      const resetPose = () => {
        lastSentPoseRef.current = null
        previousPoseRef.current = null
        lastSentAnimStateRef.current = null
        lastSentAtRef.current = 0
      }
      const stopCollab = startCollabPresence({
        // The store's own id (or stable online visit key so home-world changes never restart an Online World visit).
        worldId: presenceRawWorldId,
        me: () => {
          const avatar = outboundPresenceAvatarUrl(avatarUrlRef.current, {
            hosted: hostedOasisRef.current,
            playerId,
          })
          sentAvatarUrlRef.current = avatar
          return {
            name: playerNameRef.current,
            color: playerColorRef.current,
            avatar,
          }
        },
        setPlayers,
        setConnection: next => {
          connectionRef.current = next
          setLocalGrabHolder(next?.sessionId ?? null)
          resetPose()
          if (next) {
            // Flush any avatar change (e.g. /api/profile finishing) that happened while the socket was connecting.
            const latest = outboundPresenceAvatarUrl(avatarUrlRef.current, {
              hosted: hostedOasisRef.current,
              playerId: playerIdRef.current || playerId,
            })
            if (latest !== sentAvatarUrlRef.current) {
              sentAvatarUrlRef.current = latest
              next.sendProfile({ avatarUrl: latest })
            }
          }
        },
        notice: text => showNotice(text, 'info'),
        // A village page shows its village agents (name, body, place, a status word), not placed agent windows.
        agentCards: isLocalOasisPage() ? villageCollabCards : undefined,
      })
      return () => {
        stopCollab()
        connectionRef.current = null
        setLocalGrabHolder(null)
        resetPose()
      }
    }
    // The collab site has no world room: without an invite this page is alone.
    if (isCollabSite()) {
      setPlayers([])
      setWorldChatSender(null)
      setWorldChatLocalSessionId(null)
      return
    }

    // ░▒▓ Skip entirely when there's no configured room server (typical local
    // dev). Without this guard the client spams reconnect attempts at
    // ws://localhost:4519 every few seconds. Hosted has a real endpoint via
    // window.location.hostname/rooms; local needs explicit
    // NEXT_PUBLIC_OASIS_ROOM_URL to opt in.
    if (!isMultiplayerRoomConfigured()) {
      setPlayers([])
      setWorldChatSender(null)
      setWorldChatLocalSessionId(null)
      return
    }

    let disposed = false
    let connection: MultiplayerRoomConnection | null = null
    let worldGone = false

    setPlayers([])

    // One timer per failed connection, and the line for whoever waits longer than a moment (lib/room-rejoin.ts).
    const reconnect = createRoomRetry({ attempts: reconnectAttemptRef, retry: () => setReconnectTick(t => t + 1) })
    useRoomWait.getState().begin(activeWorldId)

    const initialWorldAvatar = outboundPresenceAvatarUrl(avatarUrlRef.current, {
      hosted: hostedOasisRef.current,
      playerId,
    })
    sentAvatarUrlRef.current = initialWorldAvatar
    connectToWorldRoom({
      worldId: activeWorldId,
      playerId,
      displayName: playerNameRef.current,
      avatarUrl: initialWorldAvatar,
      profileAvatarUrl: profileAvatarUrlRef.current || undefined,
      color: playerColorRef.current,
      pvpEnabled: activeWorldPvpEnabled,
      maxHp: maxHpRef.current,
      mana: manaRef.current,
      maxMana: maxManaRef.current,
      onPlayersChanged: (next, seat) => {
        if (disposed) return
        setPlayers(next)
        noteWorldRoomSeat({ worldId: activeWorldId, seat, others: next.map(p => p.position) })
      },
      onMutation: payload => {
        if (disposed) return
        const mutation = payload as WorldMutation
        if (!mutation || typeof mutation !== 'object' || typeof mutation.kind !== 'string') return
        worldMutationBus.applyIncoming(mutation)
      },
      onChat: message => {
        if (disposed) return
        appendWorldChatMessage(message)
      },
      onWorldEvent: event => {
        if (disposed || event.kind !== 'command.accepted' || !event.command) return
        if (event.command.clientId && event.command.clientId === connectionRef.current?.sessionId) return
        const mutation = worldCommandToLegacyMutation(event.command)
        if (!mutation) return
        worldMutationBus.applyIncoming(mutation)
      },
      onWorldDeleted: () => {
        // Before the world stands on this page the usual retry goes on, and is told again: a page that opens an old
        // address is still being taken somewhere else, and nobody deleted anything under its feet.
        if (disposed || !useOasisStore.getState()._worldReady) return
        // No way back into this room: no retry, no line about waiting. The store says so and goes to the first world.
        worldGone = true
        reconnect.end()
        useRoomWait.getState().end()
        useOasisStore.getState().leaveDeletedWorld(activeWorldId)
      },
      onRoomOverflow: info => {
        if (disposed) return
        // One plain line (the Innkeeper, 28 Nov): the world's first room is full, this page is in another one.
        showNotice(`This world is full (${info.fullRoomPlayers} here). You're in a second room with ${info.othersHere} other${info.othersHere === 1 ? '' : 's'}.`, 'info')
      },
      onWorldSnapshot: snapshot => {
        if (disposed || snapshot.worldId !== activeWorldId) return
        useOasisStore.getState().applyRoomWorldSnapshot(snapshot.worldId, snapshot.state, {
          revision: snapshot.revision,
          reason: snapshot.reason,
        })
      },
      onConnectionState: (state, detail) => {
        if (disposed) return
        if (state === 'connected') {
          reconnectAttemptRef.current = 0
          toldFullRef.current = null
          useRoomWait.getState().end()
        } else if (state === 'closed' || state === 'error') {
          console.warn('[oasis-room] connection lost:', state, detail || '')
          // Only the layer's reconnect path may null the sender. Guard so we
          // don't stomp a sender belonging to a newer connection.
          if (connection === connectionRef.current) {
            worldMutationBus.setSender(null)
            setWorldChatSender(null)
            setWorldChatLocalSessionId(null)
            setLocalGrabHolder(null)
            connectionRef.current = null
            useOasisStore.getState().setWorldCommandAuthority(null)
          }
          if (worldGone) return
          useRoomWait.getState().begin(activeWorldId)
          reconnect.lost()
        }
      },
    })
      .then(next => {
        if (disposed) {
          void next.dispose()
          return
        }
        connection = next
        connectionRef.current = next
        const latestWorldAvatar = outboundPresenceAvatarUrl(avatarUrlRef.current, {
          hosted: hostedOasisRef.current,
          playerId: playerIdRef.current || playerId,
        })
        if (latestWorldAvatar !== sentAvatarUrlRef.current) {
          sentAvatarUrlRef.current = latestWorldAvatar
          next.sendProfile({ avatarUrl: latestWorldAvatar })
        }
        // The room chip (RoomChip) shows which room of this world this is and lets you move to another.
        useRoomChip.getState().setRoom(activeWorldId, next.roomId, next.sessionId)
        setWorldChatLocalSessionId(next.sessionId)
        setLocalGrabHolder(next.sessionId)
        setWorldChatSender(input => next.sendChat(input))
        useOasisStore.getState().setWorldCommandAuthority({
          worldId: activeWorldId,
          sessionId: next.sessionId,
          canWrite: next.canWrite,
          connectedAt: Date.now(),
        })
        // Retries in order, nothing through a retired connection, no relief stamp after a reset:
        // lib/world-commands/room-command-sender.ts.
        worldMutationBus.setSender(createRoomCommandSender({
          worldId: activeWorldId,
          actorId: playerId,
          actorDisplayName: () => playerNameRef.current,
          clientId: next.sessionId,
          sendCommand: command => next.sendCommand(command),
          sendMutation: mutation => next.sendMutation(mutation),
          isLive: () => !disposed && connectionRef.current === next,
          markSubmitted: (commandId, kind) => useOasisStore.getState().markWorldCommandSubmitted(activeWorldId, commandId, kind),
          markSettled: (commandId, outcome, kind) => useOasisStore.getState().markWorldCommandSettled(activeWorldId, commandId, outcome, kind),
          saveWorldState: () => useOasisStore.getState().saveWorldState(),
          requestRecovery: requestCommandRejectRecovery,
          terrainResetEpoch,
          setTimer: (fn, ms) => window.setTimeout(fn, ms),
        }))
        lastSentPoseRef.current = null
        previousPoseRef.current = null
        lastSentAnimStateRef.current = null
        lastSentAtRef.current = 0
      })
      .catch(error => {
        console.warn('[oasis-room] connect rejected:', error)
        setWorldChatSender(null)
        setWorldChatLocalSessionId(null)
        if (isCopyFullError(error)) {
          // This commons copy's one room is full and no seat was held for us (the owner, 28 Nov: copies, not rooms):
          // go to a copy with a seat. None has one: say so and keep retrying here, so a seat that frees lets us in.
          void hopFromFullCopy(activeWorldId).then(went => {
            if (disposed || went) return
            if (toldFullRef.current !== activeWorldId) showNotice('This Oasis is full right now. You will join as soon as someone leaves.', 'info')
            toldFullRef.current = activeWorldId
            useRoomWait.getState().hush(activeWorldId)
            reconnect.lost()
          })
          return
        }
        reconnect.lost(isJoinRateLimited(error))
      })

    return () => {
      disposed = true
      reconnect.end()
      // Only null the sender if we're disposing the active connection — a
      // newer effect may have already wired its own sender.
      if (connection === connectionRef.current) {
        worldMutationBus.setSender(null)
        setWorldChatSender(null)
        setWorldChatLocalSessionId(null)
        setLocalGrabHolder(null)
        connectionRef.current = null
        useOasisStore.getState().setWorldCommandAuthority(null)
      }
      useRoomChip.getState().setRoom(null, null)
      noteWorldRoomSeat(null)
      if (connection) {
        void connection.dispose()
      }
      lastSentPoseRef.current = null
      previousPoseRef.current = null
      lastSentAnimStateRef.current = null
      lastSentAtRef.current = 0
      // Drop any in-progress remote strokes ONLY when the world id actually
      // changes. Reconnects (transient WS drops) bump reconnectTick but the
      // world is the same — clearing here would wipe the local user's
      // in-progress stroke mid-draw.
      if (clearedWorldIdRef.current !== activeWorldId) {
        clearAllLiveStrokes()
        clearedWorldIdRef.current = activeWorldId
      }
      if (commandRejectRecoveryTimerRef.current !== null) {
        window.clearTimeout(commandRejectRecoveryTimerRef.current)
        commandRejectRecoveryTimerRef.current = null
      }
    }
  }, [presenceWorldId, presenceIsGoogleForm, presencePvpEnabled, reconnectTick, roomMoveTick, setWorldChatLocalSessionId, setWorldChatWorldId, collabKey, presenceRawWorldId])

  // Push avatar/profile changes as a small mutation instead of reconnecting
  // the whole room. This decouples cosmetic changes from session lifecycle.
  useEffect(() => {
    const syncAvatar = () => {
      const connection = connectionRef.current
      if (!connection) return
      const nextAvatar = outboundPresenceAvatarUrl(avatarUrlRef.current, {
        hosted: hostedOasisRef.current,
        playerId: playerIdRef.current,
      })
      if (nextAvatar === sentAvatarUrlRef.current) return
      sentAvatarUrlRef.current = nextAvatar
      connection.sendProfile({ avatarUrl: nextAvatar })
    }
    syncAvatar()
    window.addEventListener(ONLY_WHAT_SHIPS_CHANGED, syncAvatar)
    return () => window.removeEventListener(ONLY_WHAT_SHIPS_CHANGED, syncAvatar)
  }, [avatarUrl])

  useFrame(() => {
    const connection = connectionRef.current
    if (!connection) return

    const pose = getLocalPose()
    if (!pose) return

    // Near the party's Djinn: the chat offers "E talk to the Djinn" (WorldChatOverlay).
    const talkable = players.find(p => p.playerId === TALKABLE_PLAYER_PREFIX)
    const near = Boolean(talkable
      && (talkable.position[0] - pose.position[0]) ** 2 + (talkable.position[2] - pose.position[2]) ** 2 < TALK_RADIUS_M ** 2)
    useWorldChat.getState().setTalkTarget(near && talkable ? { name: talkable.displayName || 'Djinn', prefix: 'djinn, ' } : null)

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const previousPose = previousPoseRef.current
    let vx = 0
    let vz = 0
    if (previousPose) {
      const dt = Math.max(0.001, (now - previousPose.time) / 1000)
      vx = (pose.position[0] - previousPose.position[0]) / dt
      vz = (pose.position[2] - previousPose.position[2]) / dt
    }
    const speed = Math.sqrt(vx * vx + vz * vz)
    const runtimeAnimState = getPlayerAnimationState()
    const animState = runtimeAnimState && runtimeAnimState !== 'idle'
      ? runtimeAnimState
      : animationStateForSpeed(speed)
    previousPoseRef.current = { position: [...pose.position], yaw: pose.yaw, time: now }

    if (now - lastSentAtRef.current < INPUT_SEND_INTERVAL_MS) return

    const last = lastSentPoseRef.current
    // Horizontal motion drives locomotion; Y only forces a pose send when the
    // terrain under a stationary avatar changes enough to matter.
    const moved = !last
      || Math.abs(pose.position[0] - last.position[0]) > INPUT_POSITION_EPSILON
      || Math.abs(pose.position[2] - last.position[2]) > INPUT_POSITION_EPSILON
      || Math.abs(pose.yaw - last.yaw) > INPUT_YAW_EPSILON
    const heightChanged = !last || Math.abs(pose.position[1] - last.position[1]) > INPUT_HEIGHT_EPSILON
    const animChanged = lastSentAnimStateRef.current !== animState
    const heartbeatDue = now - lastSentAtRef.current > INPUT_HEARTBEAT_INTERVAL_MS

    if (!moved && !heightChanged && !animChanged && !heartbeatDue) return

    connection.sendInput({
      x: pose.position[0],
      y: pose.position[1],
      z: pose.position[2],
      yaw: pose.yaw,
      vx,
      vz,
      animState,
    })
    lastSentPoseRef.current = { position: [...pose.position], yaw: pose.yaw }
    lastSentAnimStateRef.current = animState
    lastSentAtRef.current = now
  })

  // Publish live remote human players to the lightweight world-map bridge (zero frames when map is closed).
  useEffect(() => {
    const mapPeers = players
      .filter(p => !p.isAgent && Array.isArray(p.position) && Number.isFinite(p.position[0]) && Number.isFinite(p.position[2]))
      .map(p => ({
        id: p.sessionId,
        name: resolveVisitorDisplayName(p.playerId || p.sessionId, { profileName: p.displayName }),
        x: p.position[0],
        z: p.position[2],
        color: p.color || colorForId(p.playerId || p.sessionId),
      }))
    setRemoteMapPlayers(mapPeers)
  }, [players])

  useEffect(() => () => setRemoteMapPlayers([]), [])

  // Sync read-only remote agent card when agents enter/leave or slot identity changes, and cap VRM bodies to nearest 8 on phones & link visitors.
  useEffect(() => {
    const remoteAgents = players.filter(p => p.isAgent)
    syncRoomAgents(new Map(remoteAgents.map(a => [a.sessionId, { name: a.displayName || 'Agent', ownerName: a.agentOwnerName || '', color: a.color }])))
    if (!limitAgentBodies || remoteAgents.length <= PHONE_OR_VISITOR_MAX_AGENT_BODIES) {
      setNearestAgentBodyIds(prev => (prev.size === 0 ? prev : new Set()))
      return
    }
    const recompute = () => {
      const pose = getLocalPose()
      const next = pickNearestAgentBodyIds(remoteAgents, pose ? pose.position : null, PHONE_OR_VISITOR_MAX_AGENT_BODIES)
      setNearestAgentBodyIds(prev => {
        if (prev.size === next.size && [...next].every(id => prev.has(id))) return prev
        return next
      })
    }
    recompute()
    const timer = window.setInterval(recompute, 500)
    return () => window.clearInterval(timer)
  }, [players, limitAgentBodies])

  if (!presenceWorldId || players.length === 0) return null

  const bubbles = recentChatBubbleBySession(chatMessages, chatNow)
  const remoteAgentCount = limitAgentBodies ? players.reduce((n, p) => n + (p.isAgent ? 1 : 0), 0) : 0
  return (
    <group name="multiplayer-presence-layer">
      {onlinePeople && <RoomPersonPicker bodies={people.current} agents={agentBodies.current} />}
      {players.map(player => (
        <RemotePresenceAvatar
          key={player.sessionId}
          player={player}
          bodies={people.current}
          agents={agentBodies.current}
          nameOnly={limitAgentBodies && Boolean(player.isAgent) && remoteAgentCount > PHONE_OR_VISITOR_MAX_AGENT_BODIES && !nearestAgentBodyIds.has(player.sessionId)}
          chatBubble={threads.get(player.sessionId)?.muted ? undefined : bubbles.get(player.sessionId)}
        />
      ))}
    </group>
  )
}
