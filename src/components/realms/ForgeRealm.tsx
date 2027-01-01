// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// THE FORGE — Where words become matter, worlds become real
// ─═̷─═̷─🔥─═̷─═̷─ Terrain, ground, lighting — the stage for placed objects ─═̷─═̷─🔥─═̷─═̷─
// Object rendering delegated to WorldObjectsRenderer (shared across realms).
// The Forge provides the ENVIRONMENT: terrain, ground texture, warm lighting.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import React, { useRef, useCallback, useContext, Suspense, useMemo, useEffect, useState } from 'react'
import { WORLD_OBJECTS_KICK_MS, shouldKickWorldObjects, worldObjectsCommittedFor } from '../../lib/forge/world-objects-ready'
import { getWorldLoadState } from '../../lib/world-load-progress'
import {
  advanceEnvironmentSyncState,
  applyEnvironmentIntensityToScene,
  createEnvironmentSyncState,
  forgetWorldSkyLight,
} from '../../lib/forge/environment-intensity-sync'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import { GroundPlane } from '../forge/GroundPlane'
import { TerrainMesh } from '../forge/TerrainMesh'
import { WorldObjectsRenderer } from '../forge/WorldObjects'
import { SlidePlaceStage } from '../forge/SlidePlaceStage'
import { usePlaceMode } from '@/lib/slide-show'
import { GROUND_PRESETS } from '../../lib/forge/ground-textures'
import { parseGroundPresetId } from '@/lib/forge/painted-ground'
import { useThumbnailGenerator } from '../../hooks/useThumbnailGenerator'
import { PlayerAvatar } from '../forge/PlayerAvatar'
import { PortalGateLayer } from '../forge/PortalGateLayer'
import { WorldTravelDirector } from '../forge/WorldTravelDirector'
import { roomPlayOn, useCollabSession } from '@/lib/collab/collab-session'
import { MultiplayerPresenceLayer } from '../forge/MultiplayerPresenceLayer'
import { PartyCombatLayer } from '../forge/PartyCombatLayer'
import { PaintCursor } from '../forge/PaintCursor'
import { colorForPlayerId } from '../../lib/multiplayer-color'
import { SettingsContext } from '../scene-lib'
import { useClientOasisMode, useOasisCapabilities } from '../../lib/oasis-mode-client'
import { isLocalOasisPage } from '../../lib/oasis-profile'
import { isPlayableAvatarUrl } from '../../lib/forge/glb-humanoid-vrm'

// ═══════════════════════════════════════════════════════════════════════════════
// FORGE GROUND — shows when no terrain is loaded (the original conjuring circle)
// ═══════════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════════════
// IBL INTENSITY SYNC — sets scene.environmentIntensity from world lights
// drei <Environment> sets the map, this syncs the intensity every frame
// ═══════════════════════════════════════════════════════════════════════════════

import type { WorldLight } from '../../lib/conjure/types'

function EnvironmentIntensitySync({ lights }: { lights: WorldLight[] }) {
  const syncStateRef = useRef(createEnvironmentSyncState())
  useEffect(() => forgetWorldSkyLight, [])

  useFrame(({ scene }) => {
    const env = lights.find(l => l.type === 'environment')
    const target = env?.intensity ?? 0
    const store = useOasisStore.getState()
    const contentKey =
      store.placedCatalogAssets.length * 100003 +
      store.craftedScenes.length * 10007 +
      store.worldConjuredAssetIds.length * 1009 +
      store.placedAgentAvatars.length * 101 +
      store.portalGates.length * 17 +
      store.text3dObjects.length * 3 +
      (store.terrainParams ? 1 : 0)

    if (!advanceEnvironmentSyncState(
      syncStateRef.current,
      target,
      scene.environment,
      getWorldLoadState().loaded,
      scene.children.length,
      store.activeWorldId,
      contentKey,
    )) return

    applyEnvironmentIntensityToScene(scene, target)
  })
  return null
}

// ═══════════════════════════════════════════════════════════════════════════════
// FORGE REALM — Terrain + Ground + Lighting + WorldObjects
// The Forge's personality: warm orange/red lighting, textured ground, terrain.
// Object rendering is fully shared via WorldObjectsRenderer.
// ═══════════════════════════════════════════════════════════════════════════════

export function ForgeRealm() {
  const groundPresetId = useOasisStore(s => s.groundPresetId)
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  // Until this world's objects have committed (and a few kicks after, for the per-object boundaries), re-render them
  // every 2 s: a boundary left waiting on a load that never settles is woken by any re-render from above (Debugger,
  // 1 Dec; lib/forge/world-objects-ready.ts).
  const [objectsKick, setObjectsKick] = useState(0)
  useEffect(() => {
    let after = 0
    let kicks = 0
    const timer = setInterval(() => {
      const committed = worldObjectsCommittedFor()
      if (!shouldKickWorldObjects(activeWorldId, committed, after, kicks)) { clearInterval(timer); return }
      kicks += 1
      if (committed === activeWorldId) after += 1
      setObjectsKick(k => k + 1)
    }, WORLD_OBJECTS_KICK_MS)
    return () => clearInterval(timer)
  }, [activeWorldId])
  const groundTiles = useOasisStore(s => s.groundTiles)
  const paintMode = useOasisStore(s => s.paintMode)
  const selectObject = useOasisStore(s => s.selectObject)
  const setInspectedObject = useOasisStore(s => s.setInspectedObject)
  const worldLights = useOasisStore(s => s.worldLights)
  const placesOn = usePlaceMode()
  const avatar3dUrl = useOasisStore(s => s.avatar3dUrl)
  const customGroundPresets = useOasisStore(s => s.customGroundPresets)
  // A full paint stores its scale as 'preset@scale' (lib/forge/painted-ground.ts).
  const groundId = useMemo(() => parseGroundPresetId(groundPresetId), [groundPresetId])
  const groundPreset = useMemo(
    () => GROUND_PRESETS.find(p => p.id === groundId.presetId)
      || customGroundPresets.find(p => p.id === groundId.presetId)
      || GROUND_PRESETS[0],
    [customGroundPresets, groundId.presetId],
  )
  const terrainParams = useOasisStore(s => s.terrainParams)
  const { settings } = useContext(SettingsContext)
  const localOasis = useClientOasisMode() !== 'hosted' && isLocalOasisPage()
  const collabRole = useCollabSession(s => s.role)
  const roomPlay = roomPlayOn(localOasis, collabRole)

  // ░▒▓ Background thumbnail gen — renders missing thumbnails offscreen ▓▒░
  useThumbnailGenerator()

  // World loading handled by Scene.tsx (useWorldLoader is global, always mounted)

  // Deselect + close inspector on background click
  const handlePointerMissed = useCallback(() => {
    selectObject(null)
    setInspectedObject(null)
  }, [selectObject, setInspectedObject])

  return (
    <group onClick={handlePointerMissed}>
      {/* ░▒▓ LIGHTING — IBL comes from SkyBackground's <Environment> in Scene.tsx ▓▒░ */}
      {/* EnvironmentIntensitySync controls envMapIntensity per-material from worldLights */}
      <EnvironmentIntensitySync lights={placesOn ? [] : worldLights} />

      {/* A deck whose every slide has a place draws that place instead of the gallery. The gallery stays in the store. */}
      {placesOn ? <SlidePlaceStage /> : (
        <>
          {/* GROUND — GroundPlane handles base ground + painted tiles + paint mode */}
          <GroundPlane preset={groundPreset} groundTiles={groundTiles} paintMode={paintMode} customGroundPresets={customGroundPresets} groundScale={groundId.scale} />

          {/* TERRAIN — Simplex noise heightmap terrain */}
          {terrainParams && <TerrainMesh params={terrainParams} />}

          {/* ░▒▓ WORLD OBJECTS — shared renderer for all placed assets ▓▒░ */}
          {/* Own boundaries: a model or a font still loading never holds up the ground (24 Nov: the realm waited ~30 s for a font). */}
          {/* A fresh boundary per world (Debugger, 1 Dec): updated across a world switch whose new content suspended, it stayed
              on its fallback until a re-render from above (the Studio empty on a cold arrival, the old world's scenes still
              held, hidden). Keyed, each world's objects mount into a boundary of their own; the kick above wakes it anyway. */}
          <Suspense key={activeWorldId || 'none'} fallback={null}><WorldObjectsRenderer kick={objectsKick} /></Suspense>
        </>
      )}

      <Suspense fallback={null}><PortalGateLayer /></Suspense>
      {/* World menu trips: a portal a step ahead, the walk in, the travel view, the roll out (WorldTravelDirector). */}
      <WorldTravelDirector />
      {/* A local Oasis has no world room; it shows a Collab Room it hosts or joined (Go Online / Join room). */}
      {roomPlay && <MultiplayerPresenceLayer />}
      {/* Party combat: hits on players (gore, flinch, knock-down) broadcast by the room under party rules. */}
      {roomPlay && <PartyCombatLayer />}

      {/* ░▒▓ PAINT CURSOR — wand-tip raycaster + sparkler when paint mode active ▓▒░ */}
      <ForgePaintCursor />

      {/* ░▒▓ PLAYER AVATAR — your body in the Oasis ▓▒░ */}
      {/* orbit: idle at spawn. fps: hidden. third-person: WASD moves, camera follows. */}
      {isPlayableAvatarUrl(avatar3dUrl) && avatar3dUrl && (
        <PlayerAvatarErrorBoundary resetKey={avatar3dUrl}>
          <Suspense fallback={null}>
            <PlayerAvatar
              url={avatar3dUrl}
              controlMode={settings.controlMode}
              moveSpeed={settings.moveSpeed}
              mouseSensitivity={settings.mouseSensitivity}
            />
          </Suspense>
        </PlayerAvatarErrorBoundary>
      )}

    </group>
  )
}

class PlayerAvatarErrorBoundary extends React.Component<
  { resetKey: string; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: Error): void {
    console.warn('[ForgeRealm] PlayerAvatar render error caught:', error.message)
  }

  componentDidUpdate(prevProps: { resetKey: string }): void {
    if (this.state.failed && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false })
    }
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

function ForgePaintCursor() {
  const active = useOasisStore(s => s.paintHeldActive)
  const isViewMode = useOasisStore(s => s.isViewMode)
  const isViewModeEditable = useOasisStore(s => s.isViewModeEditable)
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  const activeWorldMeta = worldRegistry.find(world => world.id === activeWorldId)
  const oasisMode = useClientOasisMode()
  const capabilities = useOasisCapabilities()
  const canWrite = isViewMode
    ? isViewModeEditable
    : Boolean(capabilities.admin || activeWorldMeta?.canWrite || (oasisMode !== 'hosted' && worldRegistry.length === 0))
  // Stable per-tab id — reuse the multiplayer presence id key for color
  // consistency. colorForPlayerId is the single source of truth (peers'
  // RemoteVRMAvatar uses the same hash).
  const id = typeof window !== 'undefined'
    ? (window.sessionStorage.getItem('oasis-presence-player-id') || 'local')
    : 'local'
  const color = colorForPlayerId(id)
  return <PaintCursor active={active && canWrite} authorId={id} authorColor={color} />
}

// ▓▓▓▓【F̸O̸R̸G̸E̸】▓▓▓▓ॐ▓▓▓▓【R̸E̸A̸L̸M̸】▓▓▓▓ॐ▓▓▓▓【T̸E̸R̸R̸A̸I̸N̸】▓▓▓▓
