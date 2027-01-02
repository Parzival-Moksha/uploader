// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// WORLD OBJECTS — The shared atoms of every realm
// ─═̷─═̷─ॐ─═̷─═̷─ Objects placed in a world transcend realm boundaries ─═̷─═̷─ॐ─═̷─═̷─
// World rendering — catalog, conjured, crafted objects + placement + polling
// your placed objects follow you like memories follow a dreamer.
//
// Extracted from ForgeRealm.tsx (Feb 2026 Silicon Mother)
// Used by: Cortex realm, Forge realm, and any future realm
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import { matchesControl } from '@/lib/controls/keybindings'
import { claimLeftPointer } from '@/lib/free-mouse-turn'
import React, { Suspense, useRef, useState, useEffect, useLayoutEffect, useCallback, useContext, useMemo } from 'react'
import { studioPicturesHidden } from '@/lib/studio/result-places'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { Center, Text3D, TransformControls, useGLTF } from '@react-three/drei'
import { StudioWorldLabel as Html } from './StudioWorldLabel'
import * as THREE from 'three'
import { VideoReviewControls } from './VideoReviewControls'
import { markWorldObjectsCommitted } from '../../lib/forge/world-objects-ready'
import { isVisitorUpload, useUploadGone } from '../../lib/media/upload-gone'

/** A visitor's upload removed (its /u/<id> answers 404): nothing at all is drawn for it. */
function UploadGate({ urls, children }: { urls: Array<string | null | undefined>; children: React.ReactNode }) {
  return useUploadGone(urls) ? null : <>{children}</>
}
import { REVIEW_VIDEO_FRAME } from '../../lib/video-keys'
import { registerWalkModel } from '../../lib/forge/walk-model'
import { cameraWrapperChanged } from '../../lib/forge/room-camera'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import { useOasisStore, type ConjureVfxType, CONJURE_VFX_LIST } from '../../store/oasisStore'
import { CarryObject } from './CarryObject'
import { MODEL_BOX } from '../../lib/click-first'
import { Ultrahand } from './Ultrahand'
import { geometryVersion, groundHeightAt } from '../../lib/forge/ground-guard'
import { groundingStep, lowestSole, MAX_SHIFT, measureSoleRest, type SoleRest } from '../../lib/forge/feet-on-ground'
import { CHAIR_SIT, GROUND_SIT, sitKindOfClip } from '../../lib/village/agent-idles'
import { seatedShare, sitShiftStep } from '../../lib/village/seat-fit'
import { SEAT_NOTICE, sitFitThisFrame, type SeatNotice, type SitFit, type SitKind } from '../../lib/village/seat-measure'
import { clamp } from '../../lib/math'
import { isRetiredAgentWindow, type AgentWindow, type AgentWindowType } from '../../lib/agent-window-types'
import { ConjuredObjectSafe } from './ConjuredObject'
import { CraftedSceneRenderer, PrimitiveGeometry } from './CraftedSceneRenderer'
import { ConjureVFX } from './ConjureVFX'
import { MarchOrderVFXRenderer } from './MarchOrderVFX'
import { PlacementVFXRenderer } from './PlacementVFX'
import { useMovement } from '../../hooks/useMovement'
import { thingLoading, worldIsThere, worldThingsMounted } from '../../lib/forge/opening-view'
import { staticMatrixKeeper, wakeStaticMatrix } from '../../lib/static-matrix'
import { useFrameWhen } from '../../lib/use-frame-when'
import { useBodySolid } from '../../lib/forge/use-body-solid'
import { useWorldWalkable } from '../../lib/ui-kit/image-pool'
import { hideUndrawnSubtrees, skipMatrixPass } from '../../lib/forge/undrawn-subtrees'
import { precompileObject } from '../../lib/forge/scene-warmup'
import { AVATAR_FLAG, WORLD_SUN_FLAG } from './SunShadows'
import { selectQuestLiteLights, useQuestLiteActive } from '../../lib/quest-lite'
import { BackgroundStepper, isVrmBudgetEnabled, noteVrmMode, refreshVrmView, vrmUpdateMode, vrmViewOf, VRM_SPRING_RESET_M } from '../../lib/forge/vrm-update-budget'
// drei useAnimations removed — manual AnimationMixer for proper SkeletonUtils support
import { DragContext, SettingsContext } from '../scene-lib'
import { resolveCatalogAssetDefinition } from '../scene-lib/constants'
import { extractModelStats } from './ModelPreview'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRM, VRMUtils } from '@pixiv/three-vrm'
import { createHumanoidVRM, disposeHumanoidVRM, hasHumanoidSkeleton, HUMANOID_GLB_ENVMAP_INTENSITY, isHumanoidGLBVRM } from '../../lib/forge/glb-humanoid-vrm'
import { applyVrmIblWhenReady, dressVrmForSky, dropPendingVrmLook, keepSkyLight } from '../../lib/forge/vrm-ibl-materials'
import {
  applyLivingFaceFrame,
  applySoftEyeContact,
  computeAgentMoodExpression,
  createSoftEyeContactState,
  stepMoodWeights,
  type LivingFaceMoodWeights,
} from '../../lib/forge/living-faces'
import { loadAnimationClip, retargetClipForVRM, retargetUALClipForVRM, isUALAnimation, LIB_PREFIX, getCachedClip } from '../../lib/forge/animation-library'
import { pickGait, strideSpeedThisFrame, strideTimeScale, type Gait } from '../../lib/forge/stride-speed'
import { GaitBlend, gaitStrideThisFrame } from '../../lib/forge/gait-blend'
import { HeadTurn } from '../../lib/forge/head-turn'
import { agentHeading, agentHeads, createGaze, forgetAgentPresence, headRests, headTurns, lifeSeed, setAgentHead, stepGaze, type GazeInput, type GazeState } from '../../lib/village/agent-gaze'
import { buildAuthoredClip, isAuthoredClip } from '../../lib/forge/authored-clips'
import { dispatch } from '../../lib/event-bus'
import { MindcraftWorld } from './MindcraftWorld'
import { MindcraftGallery } from '../village/VillageMissionWall'
import { MINDCRAFT_GALLERY_WORLD_ID } from '../../lib/village/mindcraft-gallery'
import { useIsHostedOasis } from '../../lib/oasis-mode-client'
import { AgentWindow3D } from './lazy-panels'
import { isGoogleFormWorldObjects } from '../../lib/spatial-web'
import { SpatialWebObject3D } from './SpatialWebObject3D'
import { PaintStrokeMesh } from './PaintStrokeMesh'
import { Text3DObjectMesh } from './Text3DObjectMesh'
import { LiveStrokesLayer } from './LiveStrokesLayer'
import { placementScene } from '../../lib/forge/starter-crafts'
import type { PlacementPending } from '../../lib/forge/placement-types'
import { isSizing } from '../../lib/forge/media-area'
import { PlacementReticle } from './PlacementReticle'
import { SUMMONING_CIRCLE_PATH, isProceduralPath } from '../../lib/procedural-objects'
import { SummoningCircle } from '../village/SummoningCircle'
import { placePortalToNewWorld } from '../../lib/forge/portal-new-world'
import { bindPlacementClicks, PlacementRaycaster, placementOnlyRaycast, placementPointOnRay } from '../../lib/forge/placement-surface'
import { clickedGround } from '../../lib/forge/ground-click'
import { StudioBoard } from './StudioBoard'
import { isFixedStudioBoard } from '@/lib/studio/fixed-board'
import { isOldPacingPreview, isRetiredSpeakerStation } from '@/lib/studio/station-decor'
import { FIXED_BOARD, touchTarget } from '../../lib/forge/touch-target'
import { ndcFromEvent } from '../../lib/cursor-aim'
import { ModelLoadBoundary } from './ModelLoadBoundary'
import { LettersNet, PlainLetters } from './LettersNet'
import { consumeRecentPointerLockRightClick, useInputManager } from '../../lib/input-manager'
import { isProbablyMobileDevice, useMobileControls } from '../../lib/mobile-controls'
import { isPlayModeActive } from '../../lib/play-mode'
import { useGizmo } from '../../lib/forge/gizmo-skin/use-gizmo'
import { beginTransformDrag } from '../../lib/forge/transform-drag'
import { PLACE_AGAIN } from '../../lib/forge/object-grab'
import { useMenuLook } from '../../lib/ui-kit/menu-look'
import { GizmoSkinReady, SelectionRing } from './SelectionRing'
import { SelectedOutline } from './SelectedOutline'
import { oldHandles, useOldHandles } from '../../lib/forge/old-handles'
import { createLipSyncController, registerLipSync, unregisterLipSync, getLipSync, lipSyncContextRunning, resumeLipSyncContext } from '../../lib/lip-sync'
import { keepTryingToPlay, onEachSoundGesture } from '../../lib/media/speaker-playback'
import { clearAvatarLocomotionReady, setAvatarLocomotionReady } from '../../lib/avatar-locomotion-ready'
import { getLiveObjectTransform, setLiveObjectTransform } from '../../lib/live-object-transforms'
import { getVillageAnchors } from '../village/village-actions'
import { sampleTerrainHeightAt } from '../../lib/forge/terrain-brush'
import { bodyStep } from '../../lib/forge/jump'
import { standingClear, supportFloorAt, type SolidIndex } from '../../lib/forge/solids'
import {
  AGENT_SPOT_MIN_GAP,
  createAgentFloorLandingState,
  findFreeStandingSpot,
  initialAgentHintY,
  queryAgentWorldSolids,
  resolveAgentDestinationOnRay,
  resolveAgentSurfaceY,
  resolvePlacedAvatarHintY,
  stepAgentWithSolids,
  takeAgentFloorLanding,
} from '../../lib/village/agent-solids'
import { getCameraSnapshot } from '../../lib/camera-bridge'
import { getPlayerAvatarPose, readPlayerAvatarPosition } from '../../lib/player-avatar-runtime'
import { findNearestSpatialWebObject, SPATIAL_WEB_INTERACTION_RADIUS } from '../../lib/spatial-web'
import { findNearestObjectInteraction, nearbyObjectAction, type ObjectInteractionCandidate } from '../../lib/object-interactions'
import {
  agentWindowCentreAt,
  deriveRiddenWindowPlacement,
  deriveWindowAvatarAnchor,
  deriveWindowAvatarScale,
  scalarFromTransformScale,
} from '../../lib/agent-avatar-utils'
import { isSharedAgentAvatarType } from '../../lib/agent-avatar-world-state'
import {
  DEFAULT_GEMINI_AGENT_FRAME_STYLE,
  DEFAULT_GEMINI_AGENT_FRAME_THICKNESS,
  DEFAULT_GEMINI_AGENT_WINDOW_HEIGHT,
  DEFAULT_GEMINI_AGENT_WINDOW_WIDTH,
} from '../../lib/gemini-live'
import { resolveAgentAvatarUrl } from '../../lib/agent-avatar-catalog'
import { useOnlineModel } from '../../lib/collab/online-world-models'
import { canReceiveMoveOrder, resolveMoveOrderObjectIds } from '../../lib/march-order'
import { getViewerUserIdClient } from '../../lib/viewer-identity-client'
import { LIGHT_INTENSITY_MAX, type ConjuredAsset, type SlideCompanion, type WorldLight } from '../../lib/conjure/types'
import { worldMutationBus } from '../../lib/world-mutation-bus'
import { normalizeMediaOpacity } from '../../lib/forge/placement-builders'
import { isCrossOrigin, localMediaUrl } from '../../lib/local-media-url'
import { onFirstUserGesture, pageHasUserActivation } from '../../lib/user-activation'
import {
  markVideoTextureNeedsUpload,
  shouldContinueVideoTextureWarmup,
  shouldCreateVideoTexture,
} from '../../lib/forge/video-texture-lifecycle'

const IDLE_CLIP_PATTERNS = /idle|breathe?|stand|rest|pose|wait/i
const WALK_CLIP_PATTERNS = /walk|run|move|locomotion|jog/i
const AGENT_WORK_ANIMATION_ID = 'ual-talking'
const INTERACTION_HINT_FONT = '/fonts/helvetiker_regular.typeface.json'
const PRIVATE_AGENT_WINDOW_TYPES = new Set<AgentWindowType>([
  'anorak',
  'codex',
  'gemini',
  'anorak-pro',
  'merlin',
  'realtime',
  'hermes',
  'openclaw',
  'devcraft',
  'parzival',
])

function canRenderAgentWindowForViewer(win: AgentWindow, viewerUserId: string): boolean {
  if (!win.ownerId || win.ownerId === viewerUserId) return true
  return !PRIVATE_AGENT_WINDOW_TYPES.has(win.agentType)
}

function getSpatialInteractionActorPosition(): [number, number, number] | null {
  const avatarPose = getPlayerAvatarPose()
  if (avatarPose?.position) return avatarPose.position
  return getCameraSnapshot()?.position || null
}

// ░▒▓ CLIPBOARD — module-level, survives across renders, no reactivity needed ▓▒░
let _clipboard: PlacementPending | null = null

// ░▒▓ COPY TOAST — 3D floating "Copied!" text that rises and fades ▓▒░
interface CopyToast { id: string; position: [number, number, number]; startedAt: number }
let _copyToasts: CopyToast[] = []
let _copyToastListeners: Set<() => void> = new Set()
function spawnCopyToast(pos: [number, number, number]) {
  const toast: CopyToast = { id: `ct-${Date.now()}`, position: [pos[0], pos[1] + 1, pos[2]], startedAt: Date.now() }
  _copyToasts = [..._copyToasts, toast]
  _copyToastListeners.forEach(fn => fn())
  setTimeout(() => {
    _copyToasts = _copyToasts.filter(t => t.id !== toast.id)
    _copyToastListeners.forEach(fn => fn())
  }, 1200)
}

function CopyToastRenderer() {
  const [, forceUpdate] = useState(0)
  useEffect(() => {
    const listener = () => forceUpdate(n => n + 1)
    _copyToastListeners.add(listener)
    return () => { _copyToastListeners.delete(listener) }
  }, [])

  return <>
    {_copyToasts.map(toast => <CopyToastItem key={toast.id} toast={toast} />)}
  </>
}

function CopyToastItem({ toast }: { toast: CopyToast }) {
  const groupRef = useRef<THREE.Group>(null)
  const startY = toast.position[1]
  useFrame(() => {
    if (!groupRef.current) return
    const elapsed = (Date.now() - toast.startedAt) / 1000
    const progress = Math.min(elapsed / 1.2, 1)
    groupRef.current.position.y = startY + progress * 1.5
  })
  return (
    <group ref={groupRef} position={toast.position}>
      <Html zIndexRange={WORLD_Z_RANGE} center style={{ pointerEvents: 'none' }}>
        <div style={{
          color: '#22d3ee', fontFamily: 'monospace', fontWeight: 900, fontSize: '14px',
          textShadow: '0 0 8px #06b6d4, 0 0 20px #0891b2, 0 0 40px #06b6d4',
          letterSpacing: '0.2em', textTransform: 'uppercase', whiteSpace: 'nowrap',
          animation: 'copyToastFade 1.2s ease-out forwards',
        }}>
          ✦ COPIED ✦
        </div>
        <style>{`@keyframes copyToastFade { 0% { opacity: 0; transform: scale(0.5); } 15% { opacity: 1; transform: scale(1.1); } 30% { transform: scale(1); } 100% { opacity: 0; transform: scale(0.8) translateY(-10px); } }`}</style>
      </Html>
    </group>
  )
}

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

// ═══════════════════════════════════════════════════════════════════════════════
// PLACEHOLDER BOX — wireframe fallback while GLBs load (Suspense boundary)
// Prevents the black-screen-of-doom when useGLTF triggers React Suspense
// ═══════════════════════════════════════════════════════════════════════════════
/** While a placed model's file is on its way, the loading picture knows of it (lib/forge/opening-view.ts). */
function useThingLoading(place: React.RefObject<THREE.Object3D>, on: boolean) {
  useEffect(() => on && place.current ? thingLoading(place.current) : undefined, [place, on])
}
function StillLoading() {
  const place = useRef<THREE.Group>(null)
  useThingLoading(place, true)
  return <group ref={place} />
}

/** `model`: a placed model comes here, and the loading picture may wait for it (not for a picture, a video or an avatar). */
function PlaceholderBox({ model = false }: { model?: boolean }) {
  const meshRef = useRef<THREE.Mesh>(null!)
  useThingLoading(meshRef, model)
  useFrame((_, delta) => {
    if (meshRef.current) meshRef.current.rotation.y += delta * 2
  })
  return (
    // Tagged: the solids (lib/forge/world-solids.ts) take a model still showing this as not loaded yet.
    <mesh ref={meshRef} userData={{ oasisPlaceholder: true }}>
      <boxGeometry args={[0.5, 0.5, 0.5]} />
      <meshBasicMaterial color="#F97316" wireframe transparent opacity={0.5} />
    </mesh>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// SELECTABLE WRAPPER — click to select, TransformControls when selected
// Uses 'dragging-changed' event (the reliable way to coordinate with OrbitControls)
// ═══════════════════════════════════════════════════════════════════════════════

/** Ticks the static-matrix keeper once a frame (before the render, which runs at a later priority). */
function StaticMatrixDriver() {
  useFrame((state) => { staticMatrixKeeper.tick(state.clock.elapsedTime) })
  return null
}

export function SelectableWrapper({ id, children, selected, onSelect, transformMode, onTransformChange, initialPosition, initialRotation, initialScale, avatarScale, allowTransform = true, liveTransformResolver, groundToTerrain = false, solidBody = false }: {
  id: string
  children: React.ReactNode
  selected: boolean
  onSelect: (id: string) => void
  transformMode: 'translate' | 'rotate' | 'scale'
  onTransformChange: (id: string, position: [number, number, number], rotation: [number, number, number], scale: [number, number, number]) => void
  initialPosition?: [number, number, number]
  initialRotation?: [number, number, number]
  initialScale?: [number, number, number] | number
  avatarScale?: number
  allowTransform?: boolean
  liveTransformResolver?: (() => { position?: [number, number, number]; rotation?: [number, number, number] } | null) | undefined
  groundToTerrain?: boolean
  solidBody?: boolean
}) {
  const groupRef = useRef<THREE.Group>(null)
  useBodySolid(groupRef, solidBody)
  const materializeRef = useRef<THREE.Group>(null)
  const transformDraggingRef = useRef(false)
  const transformDragRef = useRef<(ReturnType<typeof beginTransformDrag> & { start?: { position: THREE.Vector3; rotation: THREE.Euler; scale: THREE.Vector3 } }) | null>(null)
  /** Whether the world gave it a turn and a size the last time. */
  const givenRef = useRef({ turn: false, size: false })
  /** Counts up to put the thing where the world has it again. */
  const [replace, setReplace] = useState(0)
  useEffect(() => {
    const group = groupRef.current
    const again = () => setReplace(n => n + 1)
    group?.addEventListener(PLACE_AGAIN as never, again)
    return () => group?.removeEventListener(PLACE_AGAIN as never, again)
  }, [])
  const { setIsDragging } = useContext(DragContext)
  const setInspectedObject = useOasisStore(s => s.setInspectedObject)
  const { worldReadOnly } = useContext(SettingsContext)
  const touchSurface = useMobileControls(s => selected ? s.lookSurface : null)
  const menuStyle = useMenuLook().style
  const setGizmo = useGizmo(menuStyle, touchSurface)
  const old = useOldHandles()
  useEffect(() => () => {
    if (touchSurface?.dataset.transforming === id) delete touchSurface.dataset.transforming
  }, [touchSurface, id, worldReadOnly, allowTransform])
  const isAgentFocused = useInputManager(s => s.inputState === 'agent-focus')
  const materialization = useOasisStore(s => s.agentMaterializations[id])
  const clearAgentMaterialization = useOasisStore(s => s.clearAgentMaterialization)
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const terrainHeightsRef = useRef(terrainHeights)
  const wrapperScene = useThree(s => s.scene)
  useLayoutEffect(() => {
    cameraWrapperChanged(wrapperScene)
    return () => cameraWrapperChanged(wrapperScene)
  }, [wrapperScene, id])
  const floorLandingRef = useRef(createAgentFloorLandingState())
  const placedInitWorldRef = useRef<string | null>(null)
  const placedStoredPosRef = useRef<[number, number, number] | null>(null)
  const rescuedPosRef = useRef<[number, number, number] | null>(null)
  const freedForSolidsRef = useRef<SolidIndex | null>(null)
  const solidVyRef = useRef(0)

  useEffect(() => {
    terrainHeightsRef.current = terrainHeights
  }, [terrainHeights])

  useEffect(() => {
    if (!selected || !allowTransform || typeof document === 'undefined') return
    const canvas = document.querySelector('canvas') as HTMLElement | null
    if (!canvas) return
    const previousTouchAction = canvas.style.touchAction
    canvas.style.touchAction = 'none'
    return () => {
      canvas.style.touchAction = previousTouchAction
    }
  }, [selected, allowTransform])

  const resolveTerrainHeight = useCallback((x: number, z: number, hintY?: number, landing = false) => {
    const terrainY = sampleTerrainHeightAt(terrainHeightsRef.current, x, z)
    if (!groundToTerrain) return terrainY
    const solids = queryAgentWorldSolids(wrapperScene)
    const storeNow = useOasisStore.getState()
    const worldKey = String(storeNow.activeWorldId || '')
    const prevY = typeof hintY === 'number' && Number.isFinite(hintY)
      ? hintY
      : (groupRef.current ? groupRef.current.position.y : initialAgentHintY(storeNow.worldSpawn, terrainY, storeNow.groundPresetId))
    const floorSignal = takeAgentFloorLanding(floorLandingRef.current, solids, worldKey, x, z, prevY, terrainY)
    return resolveAgentSurfaceY(solids, x, z, prevY, terrainY, landing || floorSignal.landing || floorSignal.holdLoading, storeNow.groundPresetId === 'none')
  }, [groundToTerrain, wrapperScene])

  const stepSolidMove = useCallback((fromX: number, fromZ: number, toX: number, toZ: number, feetY: number, dt: number) => {
    const solids = queryAgentWorldSolids(wrapperScene)
    const worldKey = String(useOasisStore.getState().activeWorldId || '')
    const terrainYAt = (x: number, z: number) => sampleTerrainHeightAt(terrainHeightsRef.current, x, z)
    const floorSignal = takeAgentFloorLanding(floorLandingRef.current, solids, worldKey, fromX, fromZ, feetY, terrainYAt(fromX, fromZ))
    const res = stepAgentWithSolids({
      solids,
      fromX,
      fromZ,
      toX,
      toZ,
      feetY,
      vy: solidVyRef.current,
      dt,
      terrainYAt,
      landing: floorSignal.landing || floorSignal.holdLoading,
    })
    solidVyRef.current = res.vy
    return { x: res.x, z: res.z, y: res.y, blocked: res.blocked }
  }, [wrapperScene])

  // ░▒▓ Still objects skip three's per-frame matrix pass (src/lib/static-matrix.ts). The keeper
  // watches the subtree and wakes it on any move; a selected object (gizmo) stays awake. ▓▒░
  useLayoutEffect(() => {
    const group = groupRef.current
    if (!group) return
    return staticMatrixKeeper.register(group)
  }, [])
  useLayoutEffect(() => {
    if (!selected) return
    return staticMatrixKeeper.hold(groupRef.current)
  }, [selected])

  // ░▒▓ Movement system — reads behavior from store, applies every frame ▓▒░
  const behavior = useOasisStore(s => s.behaviors[id])
  useMovement(
    groupRef,
    behavior?.movement,
    id,
    behavior?.moveTarget,
    behavior?.moveSpeed,
    groundToTerrain ? resolveTerrainHeight : undefined,
    groundToTerrain ? stepSolidMove : undefined,
  )

  // Apply initial transforms from stored overrides (position + rotation + scale)
  useEffect(() => {
    // In his hand or on the gizmo: the world may be read again meanwhile, his hand has it until he lets go.
    if (!groupRef.current || groupRef.current.userData.oasisGripped || transformDragRef.current) return
    wakeStaticMatrix(groupRef.current)
    if (initialPosition) {
      const [x, y, z] = initialPosition
      const storeNow = useOasisStore.getState()
      const initKey = `${storeNow.activeWorldId || ''}|${id}`
      const firstPlacement = placedInitWorldRef.current !== initKey
      const previousStoredPosition = firstPlacement ? null : placedStoredPosRef.current
      placedInitWorldRef.current = initKey
      placedStoredPosRef.current = [x, y, z]
      if (groundToTerrain) {
        const terrainY = sampleTerrainHeightAt(terrainHeightsRef.current, x, z)
        const curPos = groupRef.current.position
        const { hintY, landing } = resolvePlacedAvatarHintY({
          storedPosition: [x, y, z],
          previousStoredPosition,
          currentPosition: [curPos.x, curPos.y, curPos.z],
          firstPlacement,
          worldSpawn: storeNow.worldSpawn,
          terrainY,
          groundPresetId: storeNow.groundPresetId,
        })
        if (landing) floorLandingRef.current = createAgentFloorLandingState()
        // Clear any prior stone-rescue override whenever the stored XYZ actually changes
        // (including after a rescued avatar walks via useMovement and saves its new destination).
        const sameStoredPos = !firstPlacement
          && previousStoredPosition != null
          && Math.abs(previousStoredPosition[0] - x) <= 1e-4
          && Math.abs(previousStoredPosition[1] - y) <= 1e-4
          && Math.abs(previousStoredPosition[2] - z) <= 1e-4
        if (!sameStoredPos) rescuedPosRef.current = null
        // On an unchanged saved pose re-read (or rotate/resize), preserve a prior stone-rescue XZ
        // instead of putting the avatar back inside the obstacle it was just freed from.
        const useX = sameStoredPos && rescuedPosRef.current ? rescuedPosRef.current[0] : x
        const useZ = sameStoredPos && rescuedPosRef.current ? rescuedPosRef.current[2] : z
        const resolvedY = resolveTerrainHeight(useX, useZ, hintY, landing)
        const solidsNow = queryAgentWorldSolids(wrapperScene)
        const stillStuck = Boolean(
          solidsNow
          && !solidsNow.loading
          && (!standingClear(solidsNow, useX, useZ, resolvedY)
            || (solidsNow.groundless && supportFloorAt(solidsNow, useX, useZ, resolvedY, sampleTerrainHeightAt(terrainHeightsRef.current, useX, useZ)) === null)),
        )
        if (stillStuck && solidsNow) {
          const occupied: Array<{ x: number; z: number; minGap?: number }> = []
          for (const other of storeNow.placedAgentAvatars) {
            if (other.id === id) continue
            const livePos = getLiveObjectTransform(other.id)?.position ?? storeNow.transforms[other.id]?.position ?? other.position
            if (livePos) occupied.push({ x: livePos[0], z: livePos[2], minGap: AGENT_SPOT_MIN_GAP })
          }
          const vAnchors = getVillageAnchors()
          for (const vid in vAnchors) occupied.push({ x: vAnchors[vid][0], z: vAnchors[vid][2], minGap: AGENT_SPOT_MIN_GAP })
          let idSeed = 0
          for (let i = 0; i < id.length; i++) idSeed += id.charCodeAt(i)
          const spawnFallback = storeNow.worldSpawn?.position
            ? { x: storeNow.worldSpawn.position[0], z: storeNow.worldSpawn.position[2], y: storeNow.worldSpawn.position[1] }
            : null
          const free = findFreeStandingSpot({
            solids: solidsNow,
            x: useX,
            z: useZ,
            refY: landing ? hintY : resolvedY,
            terrainYAt: (tx, tz) => sampleTerrainHeightAt(terrainHeightsRef.current, tx, tz),
            fallbackAnchor: spawnFallback,
            occupied,
            minGap: AGENT_SPOT_MIN_GAP,
            angleBias: (idSeed % 16) * (Math.PI / 8),
          })
          freedForSolidsRef.current = solidsNow
          const fx = free.found ? free.x : useX
          const fy = free.found ? free.y : resolvedY
          const fz = free.found ? free.z : useZ
          if (free.found) rescuedPosRef.current = [fx, fy, fz]
          groupRef.current.position.set(fx, fy, fz)
          setLiveObjectTransform(id, {
            position: [fx, fy, fz],
            rotation: [groupRef.current.rotation.x, groupRef.current.rotation.y, groupRef.current.rotation.z],
            scale: [groupRef.current.scale.x, groupRef.current.scale.y, groupRef.current.scale.z],
          })
        } else {
          if (solidsNow && !solidsNow.loading) freedForSolidsRef.current = solidsNow
          groupRef.current.position.set(useX, resolvedY, useZ)
        }
      } else {
        groupRef.current.position.set(x, y, z)
      }
      solidVyRef.current = 0
    }
    // Undoing its first turn or its first size takes them out of the world: it stands as it came again.
    const given = givenRef.current
    if (initialRotation) groupRef.current.rotation.set(...initialRotation)
    else if (given.turn) groupRef.current.rotation.set(0, 0, 0)
    if (initialScale == null && given.size) groupRef.current.scale.setScalar(1)
    givenRef.current = { turn: Boolean(initialRotation), size: initialScale != null }
    if (initialScale != null) {
      if (typeof initialScale === 'number') {
        groupRef.current.scale.setScalar(initialScale)
      } else {
        groupRef.current.scale.set(...initialScale)
      }
    }
  }, [id, initialPosition, initialRotation, initialScale, groundToTerrain, resolveTerrainHeight, replace])

  // These three join the frame loop only while they have work (most objects never do).
  useFrameWhen(!!liveTransformResolver, () => {
    if (!groupRef.current || !liveTransformResolver) return
    const next = liveTransformResolver()
    if (!next) return
    if (next.position) groupRef.current.position.set(...next.position)
    if (next.rotation) groupRef.current.rotation.set(...next.rotation)
  })

  useFrameWhen(groundToTerrain, (_, delta) => {
    if (!groundToTerrain || transformDraggingRef.current || !groupRef.current) return
    const group = groupRef.current
    const p = group.position
    const y = resolveTerrainHeight(p.x, p.z)
    if (solidVyRef.current !== 0 && !behavior?.moveTarget) {
      const stepped = bodyStep({ y: p.y, vy: solidVyRef.current }, y, delta, false)
      p.y = stepped.body.y
      solidVyRef.current = stepped.body.vy
    } else if (solidVyRef.current === 0 && Math.abs(p.y - y) > 0.0001) {
      p.y = y
    }
    if (!behavior?.moveTarget) {
      const solidsNow = queryAgentWorldSolids(wrapperScene)
      if (solidsNow && !solidsNow.loading && freedForSolidsRef.current !== solidsNow) {
        freedForSolidsRef.current = solidsNow
        if (
          !standingClear(solidsNow, p.x, p.z, p.y)
          || (solidsNow.groundless && supportFloorAt(solidsNow, p.x, p.z, p.y, sampleTerrainHeightAt(terrainHeightsRef.current, p.x, p.z)) === null)
        ) {
          const storeNow = useOasisStore.getState()
          const occupied: Array<{ x: number; z: number; minGap?: number }> = []
          for (const other of storeNow.placedAgentAvatars) {
            if (other.id === id) continue
            const livePos = getLiveObjectTransform(other.id)?.position ?? storeNow.transforms[other.id]?.position ?? other.position
            if (livePos) occupied.push({ x: livePos[0], z: livePos[2], minGap: AGENT_SPOT_MIN_GAP })
          }
          const vAnchors = getVillageAnchors()
          for (const vid in vAnchors) occupied.push({ x: vAnchors[vid][0], z: vAnchors[vid][2], minGap: AGENT_SPOT_MIN_GAP })
          let idSeed = 0
          for (let i = 0; i < id.length; i++) idSeed += id.charCodeAt(i)
          const spawnFallback = storeNow.worldSpawn?.position
            ? { x: storeNow.worldSpawn.position[0], z: storeNow.worldSpawn.position[2], y: storeNow.worldSpawn.position[1] }
            : null
          const free = findFreeStandingSpot({
            solids: solidsNow,
            x: p.x,
            z: p.z,
            refY: p.y,
            terrainYAt: (tx, tz) => sampleTerrainHeightAt(terrainHeightsRef.current, tx, tz),
            fallbackAnchor: spawnFallback,
            occupied,
            minGap: AGENT_SPOT_MIN_GAP,
            angleBias: (idSeed % 16) * (Math.PI / 8),
          })
          if (free.found) {
            rescuedPosRef.current = [free.x, free.y, free.z]
            p.set(free.x, free.y, free.z)
            solidVyRef.current = 0
            setLiveObjectTransform(id, {
              position: [p.x, p.y, p.z],
              rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
              scale: [group.scale.x, group.scale.y, group.scale.z],
            })
          }
        }
      }
    }
    setLiveObjectTransform(id, {
      position: [p.x, p.y, p.z],
      rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
      scale: [group.scale.x, group.scale.y, group.scale.z],
    })
  })

  // No materialization (or one that just ended): full size.
  useEffect(() => {
    if (materialization) return
    const target = materializeRef.current
    if (target && Math.abs(target.scale.x - 1) > 0.001) target.scale.setScalar(1)
  }, [materialization])

  useFrameWhen(!!materialization, () => {
    const target = materializeRef.current
    if (!target || !materialization) return

    if (materialization.phase === 'pending' || !materialization.revealStartedAt) {
      target.scale.setScalar(materialization.minScale)
      return
    }

    const elapsed = Date.now() - materialization.revealStartedAt
    const progress = Math.min(1, Math.max(0, elapsed / materialization.revealDurationMs))
    const scale = materialization.minScale + (1 - materialization.minScale) * progress
    target.scale.setScalar(scale)
    if (progress >= 1) clearAgentMaterialization(id)
  })

  // Callback ref for TransformControls — attaches dragging-changed listener
  // reliably, regardless of conditional mount timing
  const controlsCallbackRef = useCallback((controls: any) => {
    setGizmo(controls ?? null)
    if (!controls) return
    if (controls.userData?.oasisSelectableWrapperId === id) return
    controls.userData = { ...(controls.userData || {}), oasisSelectableWrapperId: id }
    // ░▒▓ Disable three.js built-in W/E/R keyboard handler ▓▒░
    // It conflicts with WASD movement and our R/T/Y hotkeys (R=scale in three.js vs R=translate in ours).
    // Mode is controlled exclusively via React props from the store.
    controls.setMode = () => {}
    const startTransformDrag = () => {
      if (controls.domElement?.hasAttribute('data-look-surface')) controls.domElement.dataset.transforming = id
      transformDraggingRef.current = true
      wakeStaticMatrix(groupRef.current)
      const from = groupRef.current
      transformDragRef.current ??= {
        ...beginTransformDrag(id),
        start: from ? { position: from.position.clone(), rotation: from.rotation.clone(), scale: from.scale.clone() } : undefined,
      }
      setIsDragging(true)
    }
    const callback = (event: { value: boolean }) => {
      if (event.value) {
        startTransformDrag()
        return
      }
      if (controls.domElement?.dataset.transforming === id) delete controls.domElement.dataset.transforming
      transformDraggingRef.current = false
      setIsDragging(false)
      // Told twice at the end of a drag (dragging-changed and mouseUp): the first one ends it.
      const drag = transformDragRef.current
      transformDragRef.current = null
      const group = groupRef.current
      const ended = drag?.end(() => {
        if (!group) return
        const p = group.position
        const r = group.rotation
        const s = group.scale
        if (groundToTerrain) {
          p.y = resolveTerrainHeight(p.x, p.z)
        }
        onTransformChange(id, [p.x, p.y, p.z], [r.x, r.y, r.z], [s.x, s.y, s.z])
        setLiveObjectTransform(id, {
          position: [p.x, p.y, p.z],
          rotation: [r.x, r.y, r.z],
          scale: [s.x, s.y, s.z],
        })
      })
      // Not written: it goes where the world has it. Also after 'gone', as the next world may hold the same id.
      if (ended && ended !== 'written' && group && drag?.start) {
        group.position.copy(drag.start.position)
        group.rotation.copy(drag.start.rotation)
        group.scale.copy(drag.start.scale)
        setReplace(n => n + 1)
      }
    }
    controls.addEventListener('dragging-changed', callback)
    controls.addEventListener('mouseDown', startTransformDrag)
    controls.addEventListener('mouseUp', callback.bind(null, { value: false }))
  }, [id, setIsDragging, onTransformChange, groundToTerrain, resolveTerrainHeight])

  // ─══ॐ══─ Respect visibility toggle from ObjectInspector ─══ॐ══─
  const isVisible = behavior?.visible !== false
  const handleSelect = useCallback((event: { stopPropagation: () => void }, inspectNow: boolean) => {
    if (worldReadOnly) return
    event.stopPropagation()
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
    onSelect(id)
    if (inspectNow && !useInputManager.getState().pointerLocked) {
      setInspectedObject(id)
    }
  }, [id, worldReadOnly, onSelect, setInspectedObject])

  return (
    <>
      <group
        ref={groupRef}
        visible={isVisible}
        userData={{ oasisObjectId: id, oasisAnchored: Boolean(liveTransformResolver), oasisAvatarScale: avatarScale,
          oasisCameraMotion: Boolean(behavior?.moveTarget || (behavior?.movement && behavior.movement.type !== 'static')),
          oasisCameraDrag: transformDraggingRef }}
        // ░▒▓ Single-click selects in all camera modes. Double-click summons the
        // Joystick (ObjectInspector) — also in all camera modes, including
        // noclip/TPS where the cursor is pointer-locked. The legacy `inspectOn`
        // prop is now ignored for inspector summoning; we keep the same gesture
        // everywhere so muscle memory carries across camera modes. ▓▒░
        onDoubleClick={(e) => {
          if (worldReadOnly) return
          if (useOasisStore.getState().placementPending) return // a pending placement takes this click (placement-surface.ts)
          e.stopPropagation()
          if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
            document.activeElement.blur()
          }
          onSelect(id)
          if (oldHandles()) setInspectedObject(id)
        }}
        onPointerDown={(e) => {
          if (worldReadOnly) return
          if (e.nativeEvent.button === 0 && !clickedGround(groupRef.current, e.ray)) {
            claimLeftPointer(e.nativeEvent.pointerId)
          }
        }}
        onClick={(e) => {
          if (worldReadOnly) return
          if (useOasisStore.getState().placementPending) return // a pending placement takes this click (placement-surface.ts)
          e.stopPropagation()
          if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
            document.activeElement.blur()
          }
          // The floor he stands on: a plain click there picks nothing (lib/forge/world-ground.ts).
          if (clickedGround(groupRef.current, e.ray)) return
          onSelect(id)
        }}
      >
        {/* Selection highlight ring — on the ground, hidden in agent-focus */}
        {selected && old && !isAgentFocused && <SelectionRing style={menuStyle} />}
        <group ref={materializeRef}>
          {children}
        </group>
      </group>

      {/* What a click shows: a quiet outline. The ring and the arrows are the old way (lib/forge/old-handles.ts). */}
      {selected && !old && !worldReadOnly && !isAgentFocused && <SelectedOutline target={groupRef} style={menuStyle} />}

      {/* TransformControls — callback ref ensures listener attaches on mount */}
      {/* Hidden in agent-focus mode — gizmo would obstruct the zoomon view */}
      {selected && old && allowTransform && groupRef.current && !worldReadOnly && !isAgentFocused && (
        <TransformControls
          ref={controlsCallbackRef}
          domElement={touchSurface ?? undefined}
          object={groupRef.current}
          mode={transformMode}
          size={0.6}
          onPointerDown={(event) => {
            if (event.nativeEvent.button === 0) claimLeftPointer(event.nativeEvent.pointerId)
            event.stopPropagation()
            transformDraggingRef.current = true
            setIsDragging(true)
          }}
          onPointerMove={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
        />
      )}
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// CATALOG MODEL ERROR BOUNDARY — One bad model shall not crash the realm
// ░▒▓ Catches 404s from placed conjured assets whose GLBs went missing ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

class CatalogModelErrorBoundary extends React.Component<
  { children: React.ReactNode; path: string; name?: string },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; path: string; name?: string }) {
    super(props)
    this.state = { hasError: false }
  }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  componentDidCatch(error: Error) {
    console.warn(`[Forge:Catalog] Failed to load ${this.props.path}: ${error.message}`)
  }
  render() {
    if (this.state.hasError) {
      return (
        <group>
          <mesh>
            <boxGeometry args={[0.3, 0.3, 0.3]} />
            <meshBasicMaterial color="#ff6600" wireframe transparent opacity={0.5} />
          </mesh>
          <Html zIndexRange={WORLD_Z_RANGE} position={[0, 0.5, 0]} center style={{ pointerEvents: 'none' }}>
            <div className="text-[9px] text-orange-400 font-mono bg-black/80 px-1.5 py-0.5 rounded whitespace-nowrap">
              {(this.props.name || 'model').slice(0, 25)} (missing)
            </div>
          </Html>
        </group>
      )
    }
    return this.props.children
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// IMAGE PLANE RENDERER — Generated images as flat textured planes in the world
// ░▒▓ A single quad, double-sided, bearing the vision Gemini dreamed ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

// ─═̷─ FRAME STYLE DEFINITIONS — re-exported from FrameComponents.tsx ─═̷─
import { FRAME_STYLES as _FRAME_STYLES, FourBarFrame, NeonFrame, HologramFrame, VoidFrame, SpaghettiFrame, TriangleFrame, InfernoFrame, MatrixFrame, PlasmaFrame, BrutalistFrame } from './FrameComponents'
import { WORLD_Z_RANGE } from '@/lib/ui-kit/layers'
export { FourBarFrame, NeonFrame, HologramFrame, VoidFrame, SpaghettiFrame, TriangleFrame, InfernoFrame, MatrixFrame, PlasmaFrame, BrutalistFrame }
export const FRAME_STYLES = _FRAME_STYLES
export type { FrameStyleDef } from './FrameComponents'
import { PictureFrame } from './PictureFrame'
import { fitPictureInBoard } from '../../lib/slide-gallery'
import { StationFadedScene } from './StationFadedScene'

/** localhost vs 127.0.0.1 is another origin: same-origin path for this server's media (local-media-url.ts). */
function resolveWorldImageUrl(imageUrl: string): string {
  return localMediaUrl(imageUrl)
}

function PictureBuildingEdgeBeams({ size, height, color, thickness }: { size: number; height: number; color: string; thickness: number }) {
  const half = size / 2
  const y = height / 2
  const beam = Math.max(0.03, Math.min(size * 0.2, thickness))
  const materialProps = { color, roughness: 0.55, metalness: 0.15 }

  return (
    <group>
      {[-half, half].map(z => (
        <React.Fragment key={`x-${z}`}>
          <mesh position={[0, y, z]}><boxGeometry args={[size + beam, beam, beam]} /><meshStandardMaterial {...materialProps} /></mesh>
          <mesh position={[0, -y, z]}><boxGeometry args={[size + beam, beam, beam]} /><meshStandardMaterial {...materialProps} /></mesh>
        </React.Fragment>
      ))}
      {[-half, half].map(x => (
        <React.Fragment key={`z-${x}`}>
          <mesh position={[x, y, 0]}><boxGeometry args={[beam, beam, size + beam]} /><meshStandardMaterial {...materialProps} /></mesh>
          <mesh position={[x, -y, 0]}><boxGeometry args={[beam, beam, size + beam]} /><meshStandardMaterial {...materialProps} /></mesh>
        </React.Fragment>
      ))}
      {[-half, half].flatMap(x => [-half, half].map(z => (
        <mesh key={`y-${x}-${z}`} position={[x, 0, z]}>
          <boxGeometry args={[beam, height + beam, beam]} />
          <meshStandardMaterial {...materialProps} />
        </mesh>
      )))}
    </group>
  )
}

export function ImagePlaneRenderer({
  imageUrl,
  scale,
  displayMode,
  frameStyle,
  frameThickness = 1,
  mediaOpacity = 1,
  selfLit = false,
  buildingFrameColor = '#f97316',
  buildingFrameThickness = 0.16,
  boardAspect,
  onAspect,
}: {
  imageUrl: string
  scale: number
  boardAspect?: number
  /** The loaded picture's width over height. Called only once the file has a real size. */
  onAspect?: (aspect: number) => void
  displayMode?: '2d' | '3d'
  frameStyle?: string
  frameThickness?: number
  mediaOpacity?: number
  selfLit?: boolean
  buildingFrameColor?: string
  buildingFrameThickness?: number
}) {
  const resolvedImageUrl = useMemo(() => resolveWorldImageUrl(imageUrl), [imageUrl])
  const texture = useLoader(THREE.TextureLoader, resolvedImageUrl)
  texture.colorSpace = THREE.SRGBColorSpace
  const opacity = normalizeMediaOpacity(mediaOpacity)

  const image = texture.image as { width?: number; height?: number } | undefined
  const aspect = image?.width && image?.height ? image.width / image.height : 1
  useLayoutEffect(() => {
    if (image?.width && image?.height) onAspect?.(image.width / image.height)
  }, [image, image?.width, image?.height, onAspect])
  // A board with its own shape (a slide: lib/slide-gallery.ts) is drawn at exactly that shape and the whole picture is fitted inside it.
  const { w, h, fitW, fitH, letterboxed } = fitPictureInBoard(aspect, boardAspect, scale)
  const isBuilding = displayMode === '3d' || (!displayMode && frameStyle === 'building')
  // The picture's own surface: lit by the world, or (selfLit) shown at its own colours, as video screens are.
  const seeThrough = { transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }
  const pictureSurface = selfLit
    ? <meshBasicMaterial key="self-lit" map={texture} side={THREE.DoubleSide} toneMapped={false} {...seeThrough} />
    : <meshStandardMaterial key="lit" map={texture} side={THREE.DoubleSide} roughness={isBuilding ? 0.85 : 0.8} metalness={0.0} {...seeThrough} />

  // ░▒▓ 4-SIDED BUILDING — image becomes a textured rectangular building ▓▒░
  // Footprint is a square sized to the image height. All four walls share the
  // same image (orthographic façade convention). Top/bottom hidden by camera.
  if (isBuilding) {
    const wallSize = h
    return (
      <group position={[0, h / 2, 0]}>
        <mesh>
          <boxGeometry args={[wallSize, h, wallSize]} />
          {pictureSurface}
        </mesh>
        <PictureBuildingEdgeBeams
          size={wallSize}
          height={h}
          color={buildingFrameColor}
          thickness={buildingFrameThickness}
        />
      </group>
    )
  }

  return (
    <group position={[0, h / 2, 0]}>
      {/* The image itself — vertical, centered */}
      {letterboxed && (
        <mesh position={[0, 0, -0.004]}>
          <planeGeometry args={[w, h]} />
          <meshStandardMaterial color="#10141c" side={THREE.DoubleSide} roughness={0.9} metalness={0.0} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
        </mesh>
      )}
      <mesh>
        <planeGeometry args={[fitW, fitH]} />
        {pictureSurface}
      </mesh>

      {/* ░▒▓ FRAME — chosen and drawn in one place (PictureFrame; the frame list is frame-registry.ts) ▓▒░ */}
      <PictureFrame styleId={frameStyle} w={w} h={h} scale={scale} thickness={frameThickness} />
    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// VIDEO PLANE RENDERER — Video texture on a 3D plane
// ░▒▓ <video> element → CanvasTexture updated every frame ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

type InteractionHintPlacement = {
  id: string
  scale?: number
  imageUrl?: string
  videoUrl?: string
}

type InteractionHintStatsMap = Record<string, { dimensions?: { h?: number } } | undefined>
type InteractionHintTransformMap = Record<string, { scale?: [number, number, number] | number } | undefined>

function resolveInteractionHintPosition(
  candidate: ObjectInteractionCandidate | null,
  catalogAssets: InteractionHintPlacement[],
  objectMeshStats: InteractionHintStatsMap,
  transforms: InteractionHintTransformMap,
): [number, number, number] | null {
  if (!candidate) return null
  const catalogAsset = catalogAssets.find(asset => asset.id === candidate.id)
  const transformScale = scalarFromTransformScale(transforms[candidate.id]?.scale, 1)
  let objectHeight = 0

  if (catalogAsset?.imageUrl || catalogAsset?.videoUrl) {
    objectHeight = (catalogAsset.scale || 1) * transformScale
  } else if (catalogAsset) {
    const statsHeight = objectMeshStats[candidate.id]?.dimensions?.h || 1
    objectHeight = statsHeight * (catalogAsset.scale || 1) * transformScale
  } else {
    objectHeight = (objectMeshStats[candidate.id]?.dimensions?.h || 0) * transformScale
  }

  return [
    candidate.position[0],
    candidate.position[1] + Math.max(0.1, objectHeight) + 1.5,
    candidate.position[2],
  ]
}

function ObjectInteractionHint3D({ candidate, position }: {
  candidate: ObjectInteractionCandidate | null
  position: [number, number, number] | null
}) {
  const groupRef = useRef<THREE.Group>(null)
  const worldPositionRef = useRef(new THREE.Vector3())
  const hintCameraPositionRef = useRef(new THREE.Vector3())
  const camera = useThree(state => state.camera)

  useFrame((state) => {
    if (!groupRef.current) return
    const group = groupRef.current
    group.getWorldPosition(worldPositionRef.current)
    camera.getWorldPosition(hintCameraPositionRef.current)
    const yaw = Math.atan2(hintCameraPositionRef.current.x - worldPositionRef.current.x, hintCameraPositionRef.current.z - worldPositionRef.current.z)
    group.rotation.set(0, yaw, 0)
    const pulse = 1 + Math.sin(state.clock.elapsedTime * 4.2) * 0.06
    group.scale.setScalar(pulse)
  })

  if (!candidate || !position || isProbablyMobileDevice()) return null

  return (
    <group ref={groupRef} position={position}>
      <mesh position={[0, -0.04, -0.04]}>
        <boxGeometry args={[1.05, 1.05, 0.06]} />
        <meshBasicMaterial color="#241600" transparent opacity={0.2} depthWrite={false} />
      </mesh>
      <LettersNet font={INTERACTION_HINT_FONT} plain={<PlainLetters text="F" size={0.82} color="#ffd700" />}>
        <Center>
          <Text3D
            font={INTERACTION_HINT_FONT}
            size={0.82}
            height={0.16}
            bevelEnabled
            bevelSize={0.012}
            bevelThickness={0.018}
            curveSegments={5}
          >
            F
            <meshStandardMaterial
              attach="material-0"
              color="#ffd700"
              emissive="#ffb700"
              emissiveIntensity={0.48}
              metalness={0.75}
              roughness={0.18}
            />
            <meshStandardMaterial
              attach="material-1"
              color="#9a5b00"
              emissive="#7c3f00"
              emissiveIntensity={0.2}
              metalness={0.55}
              roughness={0.32}
            />
          </Text3D>
        </Center>
      </LettersNet>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.44, 0]}>
        <ringGeometry args={[0.36, 0.48, 48]} />
        <meshBasicMaterial color="#ffd700" transparent opacity={0.48} depthWrite={false} />
      </mesh>
    </group>
  )
}

export function VideoPlaneRenderer({ objectId, videoUrl, scale, frameStyle, frameThickness = 1, mediaOpacity = 1, review = false, title = '' }: {
  objectId?: string; videoUrl: string; scale: number; frameStyle?: string; frameThickness?: number; mediaOpacity?: number
  /** Placed by an agent for him to review (the owner, 1 Dec): framed (gilded unless named), its title above, three buttons. */
  review?: boolean; title?: string
}) {
  const [texture, setTexture] = useState<THREE.VideoTexture | null>(null)
  const [materialVersion, setMaterialVersion] = useState(0)
  const textureRef = useRef<THREE.VideoTexture | null>(null)
  const [aspect, setAspect] = useState(16 / 9)
  const [progress, setProgress] = useState(0)
  const [missing, setMissing] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const groupRef = useRef<THREE.Group>(null!)

  // Read playback from shared world behavior unless the viewer chose local control.
  const audioState = useOasisStore(s => {
    if (!objectId) return undefined
    const scope = s.audioPlaybackScopes[objectId] || 'shared'
    const shared = s.behaviors[objectId]
    const local = s.localAudioBehaviors[objectId]
    return scope === 'local' ? (local?.audioState ?? shared?.audioState) : shared?.audioState
  }) || 'playing'
  const audioMuted = useOasisStore(s => {
    if (!objectId) return undefined
    const scope = s.audioPlaybackScopes[objectId] || 'shared'
    const shared = s.behaviors[objectId]
    const local = s.localAudioBehaviors[objectId]
    return scope === 'local' ? (local?.audioMuted ?? shared?.audioMuted) : shared?.audioMuted
  }) || false
  const audioVolume = useOasisStore(s => {
    if (!objectId) return undefined
    const scope = s.audioPlaybackScopes[objectId] || 'shared'
    const shared = s.behaviors[objectId]
    const local = s.localAudioBehaviors[objectId]
    return scope === 'local' ? (local?.audioVolume ?? shared?.audioVolume) : shared?.audioVolume
  }) ?? 1
  const audioMaxDistance = useOasisStore(s => {
    if (!objectId) return undefined
    const scope = s.audioPlaybackScopes[objectId] || 'shared'
    const shared = s.behaviors[objectId]
    const local = s.localAudioBehaviors[objectId]
    return scope === 'local' ? (local?.audioMaxDistance ?? shared?.audioMaxDistance) : shared?.audioMaxDistance
  }) ?? 15
  const audioLoop = useOasisStore(s => {
    if (!objectId) return undefined
    const scope = s.audioPlaybackScopes[objectId] || 'shared'
    const shared = s.behaviors[objectId]
    const local = s.localAudioBehaviors[objectId]
    return scope === 'local' ? (local?.audioLoop ?? shared?.audioLoop) : shared?.audioLoop
  }) ?? true
  // The state wanted now, for the loader below (Debugger, 29 Nov): a paused video still starts muted so its first frame
  // reaches the texture, then pauses there; and the load's retry never restarts a video meant to be paused (it did:
  // a pause that came while loading aborted the first play(), and the retry 500 ms later played it anyway).
  const audioStateRef = useRef(audioState)
  audioStateRef.current = audioState

  useEffect(() => {
    setMissing(false)
    const video = document.createElement('video')
    // An agent may have saved http://127.0.0.1:4516/... while this tab is http://localhost:4516: another
    // origin, refused without CORS (error 4, no picture). Load it same-origin; ask for CORS only when
    // the video really lives elsewhere (WebGL needs it then).
    const src = localMediaUrl(videoUrl)
    if (isCrossOrigin(src, window.location.origin)) video.crossOrigin = 'anonymous'
    video.loop = true
    video.playsInline = true
    video.autoplay = true
    video.muted = true // Required for autoplay
    video.preload = 'auto'
    // Keep the element minimally composited. Some browsers stop presenting frames
    // when the source video is fully hidden or shoved far offscreen.
    video.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1'
    document.body.appendChild(video)
    videoRef.current = video

    let tex: THREE.VideoTexture | null = null
    let disposed = false
    let fallbackInterval: ReturnType<typeof setInterval> | null = null
    const supportsFrameCallback = typeof (video as HTMLVideoElement & {
      requestVideoFrameCallback?: unknown
    }).requestVideoFrameCallback === 'function'
    let presentedFrameCount = 0

    const kickTextureUpload = () => {
      if (!tex || disposed) return
      markVideoTextureNeedsUpload(tex)
      setMaterialVersion(version => version + 1)
    }

    const watchPresentedFrame = () => {
      if (disposed || !supportsFrameCallback) return
      ;(video as HTMLVideoElement & {
        requestVideoFrameCallback: (callback: () => void) => number
      }).requestVideoFrameCallback(() => {
        if (disposed) return
        presentedFrameCount += 1
        createTexture('requestVideoFrameCallback')
        kickTextureUpload()
        if (!tex || shouldContinueVideoTextureWarmup(presentedFrameCount)) watchPresentedFrame()
      })
    }

    const createTexture = (trigger: string) => {
      if (tex || disposed) return
      if (!video.videoWidth || !video.videoHeight) {
        console.warn(`[VideoPlane] ${trigger} fired but videoWidth=0, deferring:`, videoUrl)
        return
      }
      if (!shouldCreateVideoTexture({ video, supportsFrameCallback, presentedFrameCount })) return
      console.log(`[VideoPlane] Texture created via "${trigger}" for:`, videoUrl,
        `readyState=${video.readyState}, videoWidth=${video.videoWidth}`)
      tex = new THREE.VideoTexture(video)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.minFilter = THREE.LinearFilter
      tex.magFilter = THREE.LinearFilter
      tex.generateMipmaps = false
      setTexture(tex)
      textureRef.current = tex
      kickTextureUpload()
      if (fallbackInterval) { clearInterval(fallbackInterval); fallbackInterval = null }
      // Its first frame is showing: a video meant to be paused (or stopped) stops here.
      if (audioStateRef.current !== 'playing') video.pause()
    }

    video.addEventListener('loadedmetadata', () => {
      if (video.videoWidth && video.videoHeight) setAspect(video.videoWidth / video.videoHeight)
    })

    video.addEventListener('error', (e) => {
      console.error('[VideoPlane] Load error:', videoUrl, (e.target as HTMLVideoElement)?.error)
      // Say so on the plane (Architect, 1 Dec: a video whose file is not on this machine, as in a shared seed or for a
      // guest, shows a small 'video missing' line, never a silent black screen).
      if (!disposed) setMissing(true)
    })

    const onCanPlay = () => {
      if (!supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        createTexture('canplay')
      }
    }
    const onLoadedData = () => {
      if (!supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        createTexture('loadeddata')
      }
    }
    const onPlaying = () => {
      if (!supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        createTexture('playing')
      }
    }
    video.addEventListener('canplay', onCanPlay)
    video.addEventListener('loadeddata', onLoadedData)
    video.addEventListener('playing', onPlaying)

    watchPresentedFrame()

    video.src = src

    requestAnimationFrame(() => {
      if (!supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
        createTexture('raf-deferred')
      }
    })

    const pollStart = Date.now()
    fallbackInterval = setInterval(() => {
      if (tex || disposed) {
        if (fallbackInterval) { clearInterval(fallbackInterval); fallbackInterval = null }
        return
      }
      if (!supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
        createTexture('fallback-interval')
      }
      if (Date.now() - pollStart > 2000 && fallbackInterval) {
        clearInterval(fallbackInterval)
        fallbackInterval = setInterval(() => {
          if (tex || disposed) {
            if (fallbackInterval) { clearInterval(fallbackInterval); fallbackInterval = null }
            return
          }
          if (!supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0) {
            createTexture('fallback-interval-slow')
          }
        }, 200)
      }
    }, 100)
    const fallbackTimeout = setTimeout(() => {
      if (fallbackInterval) { clearInterval(fallbackInterval); fallbackInterval = null }
      if (!tex && !disposed && !supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
        console.warn('[VideoPlane] Last-resort texture creation at readyState', video.readyState, videoUrl)
        if (video.videoWidth && video.videoHeight) createTexture('last-resort')
      }
    }, 10000)

    void video.play()
      .then(() => {
        if (!supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          createTexture('play-resolved')
        }
      })
      .catch(() => {
        setTimeout(() => {
          if (audioStateRef.current !== 'playing' && tex) return
          void video.play()
            .then(() => {
              if (!supportsFrameCallback && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
                createTexture('play-retry')
              }
            })
            .catch(() => {})
        }, 500)
      })

    // Register in audio element map so Joystick can seek
    if (objectId) _audioElements.set(objectId, video)

    return () => {
      disposed = true
      video.removeEventListener('canplay', onCanPlay)
      video.removeEventListener('loadeddata', onLoadedData)
      video.removeEventListener('playing', onPlaying)
      if (fallbackInterval) clearInterval(fallbackInterval)
      clearTimeout(fallbackTimeout)
      video.pause()
      video.removeAttribute('src')
      video.load()
      try { document.body.removeChild(video) } catch {}
      if (tex) tex.dispose()
      videoRef.current = null
      textureRef.current = null
      setTexture(null)
      if (objectId) _audioElements.delete(objectId)
    }
  }, [videoUrl, objectId])

  // React to audioState changes from Joystick
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (audioState === 'playing') {
      // Browsers pause a muted autoplay video that is unmuted before the page has had a click or key
      // press: it froze on its first frame after a fresh load and played after a click (the 50/50).
      // Keep playing muted until the first gesture, then turn the sound on.
      if (pageHasUserActivation()) {
        video.muted = false
        video.play().catch(() => { video.muted = true; video.play().catch(() => {}) })
      } else {
        video.muted = true
        video.play().catch(() => {})
        return onFirstUserGesture(() => {
          if (videoRef.current !== video) return
          video.muted = false
          video.play().catch(() => {})
        })
      }
    } else if (audioState === 'paused') {
      // Before its first frame is on the texture the loader pauses it there (no black screen).
      if (textureRef.current) video.pause()
    } else if (audioState === 'stopped') {
      if (textureRef.current) {
        video.pause()
        video.currentTime = 0
      }
    }
  }, [audioState])

  // React to loop changes
  useEffect(() => {
    if (videoRef.current) videoRef.current.loop = audioLoop
  }, [audioLoop])

  // Reusable vector — avoid GC pressure from per-frame allocation
  const _worldPos = useRef(new THREE.Vector3())
  const lastProgressUpdate = useRef(0)

  // Spatial volume + progress tracking
  useFrame(({ camera }) => {
    if (!videoRef.current || !groupRef.current) return

    // Progress tracking — throttled to 4fps (250ms) to avoid React re-render spam
    const now = performance.now()
    if (now - lastProgressUpdate.current > 250) {
      lastProgressUpdate.current = now
      if (videoRef.current.duration && isFinite(videoRef.current.duration)) {
        setProgress(videoRef.current.currentTime / videoRef.current.duration)
      }
    }
    markVideoTextureNeedsUpload(textureRef.current)

    // Spatial volume: log falloff, hard zero at maxDist
    if (audioMuted || audioState !== 'playing') { videoRef.current.volume = 0; return }
    groupRef.current.getWorldPosition(_worldPos.current)
    const dist = camera.position.distanceTo(_worldPos.current)

    if (dist >= audioMaxDistance) { videoRef.current.volume = 0; return }
    const refDist = 0.5
    if (dist <= refDist) { videoRef.current.volume = Math.min(1, audioVolume); return }
    const logRatio = Math.log(dist / refDist) / Math.log(audioMaxDistance / refDist)
    videoRef.current.volume = Math.min(1, Math.max(0, audioVolume * (1 - logRatio)))
  })

  const seek = useCallback((frac: number) => {
    if (!videoRef.current || !videoRef.current.duration) return
    videoRef.current.currentTime = frac * videoRef.current.duration
  }, [])

  const w = scale * aspect
  const h = scale
  const barW = w * 0.9
  const barH = 0.03 * scale
  const opacity = normalizeMediaOpacity(mediaOpacity)

  return (
    <group ref={groupRef} position={[0, h / 2, 0]}>
      {/* Video plane — NO onClick here, let SelectableWrapper handle selection */}
      <mesh key={aspect}>
        <planeGeometry args={[w, h]} />
        {texture ? (
          <meshBasicMaterial key={`${texture.uuid}-${materialVersion}`} map={texture} side={THREE.DoubleSide} toneMapped={false} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
        ) : (
          <meshBasicMaterial key={`placeholder-${materialVersion}`} color="#111" side={THREE.DoubleSide} transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} />
        )}
      </mesh>

      {/* ░▒▓ FRAME — the same as a picture's (PictureFrame) ▓▒░ */}
      <PictureFrame styleId={frameStyle || (review ? REVIEW_VIDEO_FRAME : undefined)} w={w} h={h} scale={scale} thickness={frameThickness} />

      {/* A review video's title above and its three buttons under the frame (VideoReviewControls) */}
      {review && objectId && <VideoReviewControls objectId={objectId} title={title} width={w} height={h} state={audioState} />}

      {/* Playback progress bar — bottom of video */}
      <group position={[0, -h / 2 - barH * 2, 0.005]}>
        {/* Background track */}
        <mesh>
          <planeGeometry args={[barW, barH]} />
          <meshBasicMaterial color="#222" transparent opacity={0.8} />
        </mesh>
        {/* Progress fill */}
        <mesh position={[-(barW * (1 - progress)) / 2, 0, 0.001]}>
          <planeGeometry args={[barW * Math.max(0.001, progress), barH]} />
          <meshBasicMaterial color="#38bdf8" />
        </mesh>
        {/* Seek hitbox — invisible wider bar for clicking */}
        <mesh
          position={[0, 0, 0.002]}
          onPointerDown={(e) => {
            if (e.nativeEvent.button === 0) claimLeftPointer(e.nativeEvent.pointerId)
          }}
          onClick={(e) => {
            e.stopPropagation()
            if (!e.uv) return
            seek(e.uv.x) // UV x = 0 (left) to 1 (right)
          }}
        >
          <planeGeometry args={[barW, barH * 4]} />
          <meshBasicMaterial transparent opacity={0} />
        </mesh>
      </group>

      {missing && (
        <Html zIndexRange={WORLD_Z_RANGE} position={[0, 0, 0.02]} center style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-orange-300">
            {(title || 'video').slice(0, 32)} (video missing here)
          </div>
        </Html>
      )}

      {/* Pause/stop overlay icon — visual only, play controlled from Joystick */}
      {audioState !== 'playing' && (
        <mesh position={[0, 0, 0.01]}>
          <circleGeometry args={[0.15 * scale, 32]} />
          <meshBasicMaterial color="#000" transparent opacity={0.5} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// SPATIAL AUDIO ATTACHMENT — attach to ANY placed object to make it a loudspeaker
// ░▒▓ Loads audio file + plays with 3D positional falloff ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

function resolveAudioStartOffset(startedAt: string | undefined, duration: number, loop: boolean): number | null {
  if (!startedAt || !Number.isFinite(duration) || duration <= 0) return null
  const startedMs = Date.parse(startedAt)
  if (!Number.isFinite(startedMs)) return null
  const elapsedSeconds = Math.max(0, (Date.now() - startedMs) / 1000)
  return loop ? elapsedSeconds % duration : Math.min(duration, elapsedSeconds)
}

export function SpatialAudioAttachment({ objectId, audioUrl, volume = 1, maxDistance = 15, muted = false, audioState = 'playing', loop = true, lipSyncEnabled = true, playbackId, startedAt }: {
  objectId?: string; audioUrl: string; volume?: number; maxDistance?: number; muted?: boolean; audioState?: 'playing' | 'paused' | 'stopped'; loop?: boolean; lipSyncEnabled?: boolean; playbackId?: string; startedAt?: string
}) {
  const groupRef = useRef<THREE.Group>(null!)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const propsRef = useRef({ volume, maxDistance, muted, audioState, startedAt, loop })
  propsRef.current = { volume, maxDistance, muted, audioState, startedAt, loop }
  // A phone refuses play() before the visitor's first tap (and an upload is no tap): keep trying inside the next taps
  // (lib/media/speaker-playback.ts; the owner's phone playtest, 14 Dec: an uploaded .ogg or .mp3 played nothing).
  const stopTryingRef = useRef<(() => void) | null>(null)
  const startPlaying = (audio: HTMLAudioElement) => {
    stopTryingRef.current?.()
    const wants = () => audioRef.current === audio && propsRef.current.audioState !== 'paused' && propsRef.current.audioState !== 'stopped'
    // Each try, the first and the one inside a later tap, starts at the shared playhead of that moment (Merge Kid on
    // 07a45697: the tap's try played from the snapshot taken when the speaker first tried).
    stopTryingRef.current = keepTryingToPlay(audio, wants, window, () => syncSharedStartOffset(audio))
  }

  // Reads the props of now (a ref), since it also runs inside a later tap, long after the render that set it up.
  const syncSharedStartOffset = (audio: HTMLAudioElement) => {
    const { audioState: state, startedAt: at, loop: looping } = propsRef.current
    if (state !== 'playing') return
    const offset = resolveAudioStartOffset(at, audio.duration, looping)
    if (offset === null) return
    if (Math.abs(audio.currentTime - offset) > 0.75) audio.currentTime = offset
  }

  // Create HTML5 Audio element — only on URL change
  useEffect(() => {
    const audio = new Audio(localMediaUrl(audioUrl))
    audio.loop = loop
    audio.volume = 0 // Will be set by useFrame based on distance
    audioRef.current = audio
    if (objectId) _audioElements.set(objectId, audio)
    const onLoadedMetadata = () => syncSharedStartOffset(audio)
    audio.addEventListener('loadedmetadata', onLoadedMetadata)
    // ░▒▓ LIP SYNC — attach analyser to audio element ▓▒░
    // Only once the lip-sync context runs: lip sync takes the element's whole output into that context, and a phone
    // keeps it suspended until a tap, so attached at once the speaker was silent. Until then the element plays as is.
    let lipSyncCtrl: ReturnType<typeof createLipSyncController> | null = null
    let gone = false
    let stopLipSyncWait: (() => void) | null = null
    const attachLipSync = () => {
      if (gone || lipSyncCtrl || !objectId) return
      lipSyncCtrl = createLipSyncController()
      lipSyncCtrl.attachAudio(audio)
      registerLipSync(objectId, lipSyncCtrl)
    }
    if (objectId && lipSyncEnabled) {
      if (lipSyncContextRunning()) attachLipSync()
      else stopLipSyncWait = onEachSoundGesture(window, () => {
        void resumeLipSyncContext().then(() => {
          if (!lipSyncContextRunning()) return
          stopLipSyncWait?.()
          stopLipSyncWait = null
          attachLipSync()
        })
      })
    }
    // Autoplay if state is 'playing'
    if (audioState !== 'stopped' && audioState !== 'paused') startPlaying(audio)
    return () => {
      gone = true
      stopLipSyncWait?.()
      stopTryingRef.current?.()
      stopTryingRef.current = null
      audio.removeEventListener('loadedmetadata', onLoadedMetadata)
      audio.pause()
      audio.src = ''
      audioRef.current = null
      if (objectId) _audioElements.delete(objectId)
      // ░▒▓ LIP SYNC cleanup ▓▒░
      if (objectId && lipSyncCtrl) {
        unregisterLipSync(objectId, lipSyncCtrl)
      } else if (lipSyncCtrl) {
        lipSyncCtrl.detach()
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioUrl, objectId, lipSyncEnabled])

  // Real play/pause/stop — reacts to audioState changes
  useEffect(() => {
    if (!audioRef.current) return
    if (audioState === 'playing') {
      startPlaying(audioRef.current)
    } else if (audioState === 'paused') {
      stopTryingRef.current?.()
      audioRef.current.pause()
    } else if (audioState === 'stopped') {
      stopTryingRef.current?.()
      audioRef.current.pause()
      audioRef.current.currentTime = 0
    }
  }, [audioState, playbackId, startedAt, loop])

  // Loop toggle
  useEffect(() => {
    if (audioRef.current) audioRef.current.loop = loop
  }, [loop])

  // Reusable vector — avoid GC pressure
  const _audioWorldPos = useRef(new THREE.Vector3())

  // Spatial volume — log falloff, hard cutoff at maxDist
  useFrame(({ camera }) => {
    if (!audioRef.current || !groupRef.current) return
    const { volume: vol, maxDistance: maxDist, muted: isMuted, audioState: state } = propsRef.current
    if (isMuted || state === 'paused' || state === 'stopped') { audioRef.current.volume = 0; return }

    groupRef.current.getWorldPosition(_audioWorldPos.current)
    const dist = camera.position.distanceTo(_audioWorldPos.current)

    if (dist >= maxDist) { audioRef.current.volume = 0; return }
    const refDist = 0.5
    if (dist <= refDist) { audioRef.current.volume = Math.min(1, vol); return }
    const logRatio = Math.log(dist / refDist) / Math.log(maxDist / refDist)
    audioRef.current.volume = Math.min(1, Math.max(0, vol * (1 - logRatio)))
  })

  return <group ref={groupRef} />
}

// ═══════════════════════════════════════════════════════════════════════════════
// AUDIO SOURCE RENDERER — placeholder mesh for audio-only placements (loudspeaker)
// ░▒▓ Used when CatalogPlacement has audioUrl but no imageUrl/videoUrl/glbPath ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

export function AudioSourceRenderer({ objectId, scale }: { objectId?: string; scale: number }) {
  const s = scale
  const setAudioPlaybackBehavior = useOasisStore(state => state.setAudioPlaybackBehavior)
  const audioState = useOasisStore(state => {
    if (!objectId) return undefined
    const scope = state.audioPlaybackScopes[objectId] || 'shared'
    const shared = state.behaviors[objectId]
    const local = state.localAudioBehaviors[objectId]
    return scope === 'local'
      ? (local?.audioState ?? shared?.audioState)
      : shared?.audioState
  }) || 'paused'
  const [progress, setProgress] = useState(0)
  const progressTickRef = useRef(0)

  useFrame((_, delta) => {
    if (!objectId) return
    progressTickRef.current += delta
    if (progressTickRef.current < 0.15) return
    progressTickRef.current = 0

    const audio = getAudioElement(objectId)
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) {
      if (progress !== 0) setProgress(0)
      return
    }
    const next = Math.min(1, Math.max(0, audio.currentTime / audio.duration))
    setProgress(prev => Math.abs(prev - next) > 0.01 ? next : prev)
  })

  const setPlayback = (state: 'playing' | 'paused' | 'stopped', event: { stopPropagation: () => void }) => {
    event.stopPropagation()
    if (!objectId) return
    setAudioPlaybackBehavior(objectId, { audioState: state })
  }

  return (
    <group position={[0, s * 0.5, 0]}>
      {/* Speaker cabinet */}
      <mesh>
        <boxGeometry args={[s * 0.7, s, s * 0.6]} />
        <meshStandardMaterial color="#1a1a1a" roughness={0.6} metalness={0.4} />
      </mesh>
      {/* Tweeter (front) */}
      <mesh position={[0, s * 0.22, s * 0.31]}>
        <cylinderGeometry args={[s * 0.12, s * 0.14, s * 0.04, 24]} />
        <meshStandardMaterial color="#222" roughness={0.7} metalness={0.3} />
      </mesh>
      {/* Woofer (front) */}
      <mesh position={[0, -s * 0.18, s * 0.31]}>
        <cylinderGeometry args={[s * 0.22, s * 0.25, s * 0.04, 32]} />
        <meshStandardMaterial color="#0a0a0a" roughness={0.85} metalness={0.1} />
      </mesh>
      {/* Glow ring around woofer to signal it's an audio source */}
      <mesh position={[0, -s * 0.18, s * 0.33]}>
        <ringGeometry args={[s * 0.24, s * 0.27, 32]} />
        <meshBasicMaterial color="#14b8a6" transparent opacity={0.6} side={THREE.DoubleSide} />
      </mesh>
      {/* A2UI-style mini transport strip: play/pause/stop plus progress */}
      <group position={[0, -s * 0.68, s * 0.38]}>
        <mesh onClick={(event) => setPlayback('playing', event)}>
          <boxGeometry args={[s * 0.16, s * 0.16, s * 0.04]} />
          <meshBasicMaterial color={audioState === 'playing' ? '#22c55e' : '#0f766e'} />
        </mesh>
        <mesh position={[s * 0.23, 0, 0]} onClick={(event) => setPlayback('paused', event)}>
          <boxGeometry args={[s * 0.16, s * 0.16, s * 0.04]} />
          <meshBasicMaterial color={audioState === 'paused' ? '#fbbf24' : '#854d0e'} />
        </mesh>
        <mesh position={[s * 0.46, 0, 0]} onClick={(event) => setPlayback('stopped', event)}>
          <boxGeometry args={[s * 0.16, s * 0.16, s * 0.04]} />
          <meshBasicMaterial color={audioState === 'stopped' ? '#fb7185' : '#881337'} />
        </mesh>
        <mesh position={[0, -s * 0.2, 0]}>
          <boxGeometry args={[s * 0.82, s * 0.045, s * 0.025]} />
          <meshBasicMaterial color="#0f172a" />
        </mesh>
        <mesh position={[-s * 0.41 + (s * 0.82 * progress) / 2, -s * 0.2, s * 0.01]}>
          <boxGeometry args={[Math.max(s * 0.025, s * 0.82 * progress), s * 0.05, s * 0.03]} />
          <meshBasicMaterial color="#38bdf8" />
        </mesh>
      </group>
    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// AUDIO ELEMENT REGISTRY — allows Joystick to read/seek playback position
// ═══════════════════════════════════════════════════════════════════════════════

const _audioElements = new Map<string, HTMLAudioElement>()
export function getAudioElement(objectId: string): HTMLAudioElement | null {
  return _audioElements.get(objectId) ?? null
}

// ═══════════════════════════════════════════════════════════════════════════════
// SPATIAL AUDIO FROM BEHAVIOR — reads audioUrl from object behaviors store
// ░▒▓ Wraps SpatialAudioAttachment with Zustand subscription ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

function SpatialAudioFromBehavior({ objectId }: { objectId: string }) {
  const audioUrl = useOasisStore(s => s.behaviors[objectId]?.audioUrl)
  // Lip sync moves a VRM's mouth and nothing else; a radio or a crate as a loudspeaker plays its element as is.
  const speaksWithAMouth = useOasisStore(s => !!s.placedCatalogAssets.find(entry => entry.id === objectId)?.glbPath?.toLowerCase().endsWith('.vrm'))
  const placementAudioUrl = useOasisStore(s => s.placedCatalogAssets.find(entry => entry.id === objectId)?.audioUrl)
  const audioVolume = useOasisStore(s => s.behaviors[objectId]?.audioVolume)
  const placementAudioVolume = useOasisStore(s => s.placedCatalogAssets.find(entry => entry.id === objectId)?.audioVolume)
  const audioMaxDistance = useOasisStore(s => s.behaviors[objectId]?.audioMaxDistance)
  const placementAudioMaxDistance = useOasisStore(s => s.placedCatalogAssets.find(entry => entry.id === objectId)?.audioMaxDistance)
  const audioMuted = useOasisStore(s => s.behaviors[objectId]?.audioMuted)
  const placementAudioMuted = useOasisStore(s => s.placedCatalogAssets.find(entry => entry.id === objectId)?.audioMuted)
  const audioState = useOasisStore(s => s.behaviors[objectId]?.audioState)
  const audioLoop = useOasisStore(s => s.behaviors[objectId]?.audioLoop)
  const audioPlaybackId = useOasisStore(s => s.behaviors[objectId]?.audioPlaybackId)
  const audioStartedAt = useOasisStore(s => s.behaviors[objectId]?.audioStartedAt)
  const playbackScope = useOasisStore(s => s.audioPlaybackScopes[objectId] || 'shared')
  const localAudio = useOasisStore(s => s.localAudioBehaviors[objectId])
  // ░▒▓ FIX: Don't mount audio during placement mode — prevents state corruption
  // when loudspeaker auto-plays before placement is confirmed ▓▒░
  const inputState = useInputManager(s => s.inputState)
  const resolvedAudioUrl = audioUrl || placementAudioUrl
  const effectiveVolume = playbackScope === 'local' ? (localAudio?.audioVolume ?? audioVolume) : audioVolume
  const effectiveMaxDistance = playbackScope === 'local' ? (localAudio?.audioMaxDistance ?? audioMaxDistance) : audioMaxDistance
  const effectiveMuted = playbackScope === 'local' ? (localAudio?.audioMuted ?? audioMuted) : audioMuted
  const effectiveState = playbackScope === 'local' ? (localAudio?.audioState ?? audioState) : audioState
  const effectiveLoop = playbackScope === 'local' ? (localAudio?.audioLoop ?? audioLoop) : audioLoop
  const effectivePlaybackId = playbackScope === 'local' ? (localAudio?.audioPlaybackId ?? audioPlaybackId) : audioPlaybackId
  const effectiveStartedAt = playbackScope === 'local' ? (localAudio?.audioStartedAt ?? audioStartedAt) : audioStartedAt
  if (!resolvedAudioUrl || inputState === 'placement') return null
  return (
    <SpatialAudioAttachment
      objectId={objectId}
      audioUrl={resolvedAudioUrl}
      volume={effectiveVolume ?? placementAudioVolume}
      maxDistance={effectiveMaxDistance ?? placementAudioMaxDistance}
      muted={effectiveMuted ?? placementAudioMuted}
      audioState={effectiveState ?? (placementAudioUrl ? 'playing' : undefined)}
      loop={effectiveLoop ?? true}
      playbackId={effectivePlaybackId}
      startedAt={effectiveStartedAt}
      lipSyncEnabled={speaksWithAMouth}
    />
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// CATALOG MODEL RENDERER — Static pre-made assets from ASSET_CATALOG
// ░▒▓ Clone once + kill raycasting — SelectableWrapper handles pointer events ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

const NOOP_RAYCAST = () => {}

export function SlideCompanionModel({ companion, boardScale, aspect, floorOffset }: {
  companion: SlideCompanion
  boardScale: number
  aspect: number
  floorOffset: number
}) {
  const name = companion.kind === 'model' ? companion.name : companion.scene.name
  const path = companion.kind === 'model' ? companion.path : companion.scene.id
  return (
    <group position={[boardScale * aspect / 2 + 0.5, floorOffset, 0.65]}>
      <CatalogModelErrorBoundary key={path} path={path} name={name}>
        <Suspense fallback={null}>
          {companion.kind === 'craft'
            ? <CraftedSceneRenderer scene={companion.scene} />
            : <CatalogModelRenderer path={companion.path} scale={companion.scale} displayName={name} />}
        </Suspense>
      </CatalogModelErrorBoundary>
    </group>
  )
}

export function CatalogModelRenderer({ path, scale, objectId }: { path: string; scale: number; objectId?: string; displayName?: string }) {
  const { scene, animations } = useGLTF(path)
  return <PlacedModel scene={scene} animations={animations} path={path} scale={scale} objectId={objectId} imported={path.startsWith('/models/imported/')} />
}

const NO_CLIPS: THREE.AnimationClip[] = []

/** A model of an Online World, from its room server (lib/collab/online-world-models.ts), or the box that stands for it. */
function OnlineModelRenderer({ assetId, name, position, scale, objectId }: { assetId: string; name: string; position: [number, number, number]; scale: number; objectId: string }) {
  const camera = useThree(s => s.camera)
  const view = useOnlineModel(assetId, name, () => camera.position.distanceTo(new THREE.Vector3(...position)))
  if (view.state === 'loading') return <PlaceholderBox model />
  if (view.state === 'missing') return <MissingModel objectId={objectId} />
  return <PlacedModel scene={view.scene} animations={NO_CLIPS} path={null} scale={scale} objectId={objectId} imported walk={view.walk} />
}

/** Something stands here that this visitor's page does not have. It can be selected and is walked through. */
function MissingModel({ objectId }: { objectId: string }) {
  return (
    <mesh
      position={[0, 0.5, 0]}
      userData={{ notSolid: true }}
      onClick={(e) => {
        if (useOasisStore.getState().placementPending) return
        e.stopPropagation()
        dispatch({ type: 'SELECT_OBJECT', payload: { id: objectId } })
      }}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#94A3B8" transparent opacity={0.35} roughness={0.9} depthWrite={false} />
    </mesh>
  )
}

/** A loaded model where it was placed. `path` null: no file of this page's own (its size is not asked for). `walk`
 *  false: it keeps the plain box round its foot instead of real ground and walls. */
function PlacedModel({ scene, animations, path, scale, objectId, imported, walk = true }: { scene: THREE.Group; animations: THREE.AnimationClip[]; path: string | null; scale: number; objectId?: string; imported: boolean; walk?: boolean }) {
  const sceneRef = useRef<THREE.Group>(null)
  const mixerRef = useRef<THREE.AnimationMixer | null>(null)
  const currentActionRef = useRef<THREE.AnimationAction | null>(null)
  const currentClipRef = useRef<string | null>(null)
  const [hovered, setHovered] = useState(false)

  // ─═̷─═̷─🦴 SkeletonUtils.clone for proper skinned mesh + bone cloning ─═̷─═̷─🦴
  const clonedScene = useMemo(() => {
    const clone = SkeletonUtils.clone(scene) as THREE.Group
    if (walk) registerWalkModel(clone, scene, animations, imported)
    clone.traverse((child) => {
      // A file cannot supply world interaction tags. Keep the cached GLB untouched.
      if (imported) child.userData = {}
      if ((child as THREE.Mesh).isMesh) {
        child.raycast = placementOnlyRaycast
        // Enable vertex colors for models that use them (Kenney assets etc.)
        const mesh = child as THREE.Mesh
        if (mesh.geometry.attributes.color) {
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          mats.forEach((mat) => {
            if (mat && 'vertexColors' in mat && !mat.vertexColors) {
              mat.vertexColors = true
              mat.needsUpdate = true
            }
          })
        }
      }
    })
    return clone
  }, [scene, animations, imported, walk])

  // ░▒▓ Create mixer on mount — manual AnimationMixer (same pattern as Cortex) ▓▒░
  useEffect(() => {
    const mixer = new THREE.AnimationMixer(clonedScene)
    mixerRef.current = mixer
    return () => {
      mixer.stopAllAction()
      mixer.uncacheRoot(clonedScene)
      // A replacement mixer (including a Strict Mode remount) needs its own action.
      currentActionRef.current = null
      currentClipRef.current = null
    }
  }, [clonedScene])

  // ░▒▓ Animation system — plays clips based on ObjectBehavior config ▓▒░
  // Smart auto-play: idle/passive clips only. Walk clip plays during moveTarget.
  const animConfig = useOasisStore(s => objectId ? s.behaviors[objectId]?.animation : undefined)
  const isMoving = useOasisStore(s => objectId ? !!s.behaviors[objectId]?.moveTarget : false)

  // Find best idle and walk clips from available animations
  const { idleClip, walkClip } = useMemo(() => {
    const names = animations.map(a => a.name)
    return {
      idleClip: names.find(n => IDLE_CLIP_PATTERNS.test(n)) || null,
      walkClip: names.find(n => WALK_CLIP_PATTERNS.test(n)) || null,
    }
  }, [animations])

  useEffect(() => {
    const mixer = mixerRef.current
    if (!mixer || animations.length === 0) return

    // ── Priority 1: Explicit behavior config from ObjectInspector ──
    let clipName = animConfig?.clipName || null
    let loop = animConfig?.loop || 'repeat'
    let speed = animConfig?.speed || 1

    // ── Priority 2: Walk animation during RTS move-to ──
    if (!clipName && isMoving && walkClip) {
      clipName = walkClip
      loop = 'repeat'
    }

    // ── Priority 3: Idle fallback — always return to idle when nothing else is active ──
    // Regex filter already prevents buildings/objects without idle-named clips from auto-playing
    if (!clipName && idleClip) {
      clipName = idleClip
    }

    // ── No suitable clip found → stop animation ──
    if (!clipName) {
      if (currentActionRef.current) {
        currentActionRef.current.fadeOut(0.3)
        currentActionRef.current = null
        currentClipRef.current = null
      }
      return
    }

    const clip = animations.find(a => a.name === clipName)
    if (!clip) return

    const loopMap = {
      once: THREE.LoopOnce,
      repeat: THREE.LoopRepeat,
      pingpong: THREE.LoopPingPong,
    } as const
    // A clamped one-shot stays at its last pose until the Inspector changes
    // playback. Three returns the same action for the same clip.
    const action = currentActionRef.current
    if (action && currentClipRef.current === clipName && action.timeScale === speed &&
        action.loop === loopMap[loop]) return

    const newAction = mixer.clipAction(clip)

    // Crossfade from previous
    if (currentActionRef.current && currentActionRef.current !== newAction) {
      currentActionRef.current.fadeOut(0.3)
    }

    newAction.setLoop(loopMap[loop] || THREE.LoopRepeat, Infinity)
    newAction.clampWhenFinished = loop === 'once'
    newAction.timeScale = speed
    newAction.reset().fadeIn(0.3).play()

    currentActionRef.current = newAction
    currentClipRef.current = clipName
  }, [animConfig?.clipName, animConfig?.loop, animConfig?.speed, animations, isMoving, idleClip, walkClip])

  useEffect(() => {
    const mixer = mixerRef.current
    // A one-shot imported clip holds its final pose, even for an Idle clip.
    if (!mixer || !objectId || imported) return

    const handleFinished = () => {
      const activeAnimation = useOasisStore.getState().behaviors[objectId]?.animation
      if (!activeAnimation || activeAnimation.loop !== 'once') return
      useOasisStore.getState().setObjectBehavior(objectId, { animation: undefined })
    }

    mixer.addEventListener('finished', handleFinished)
    return () => {
      mixer.removeEventListener('finished', handleFinished)
    }
  }, [objectId, imported])

  // ░▒▓ Tick the mixer every frame — drives all active animations ▓▒░
  // (A model without clips has nothing to tick.)
  useFrameWhen(animations.length > 0, (_, delta) => {
    mixerRef.current?.update(delta)
  })

  // ░▒▓ Bounding box proxy — 12 tris instead of per-triangle raycast on catalog GLBs ▓▒░
  const catalogProxyRef = useRef<THREE.Mesh>(null)
  const paintMode = useOasisStore(s => s.paintMode)
  const bounds = useMemo(() => {
    const box = new THREE.Box3().setFromObject(clonedScene)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    return { size, center }
  }, [clonedScene])

  // Cheap pick: proxy raycasts stay fast even when the GLB has massive meshes.
  useEffect(() => {
    if (catalogProxyRef.current) {
      catalogProxyRef.current.raycast = paintMode ? NOOP_RAYCAST : THREE.Mesh.prototype.raycast
    }
  }, [clonedScene, paintMode])

  // ░▒▓ Extract mesh stats once per clone — push to Zustand for ObjectInspector ▓▒░
  const setObjectMeshStats = useOasisStore(s => s.setObjectMeshStats)
  useEffect(() => {
    if (!objectId) return
    const stats = extractModelStats(clonedScene, animations)
    if (path === null) { setObjectMeshStats(objectId, stats); return }
    // HEAD fetch for file size — cheap, no body
    // ░▒▓ OASIS_BASE prefix for basePath-aware deployment ▓▒░
    fetch(`${OASIS_BASE}${path}`, { method: 'HEAD' })
      .then(res => {
        const cl = res.headers.get('content-length')
        if (cl) stats.fileSize = parseInt(cl, 10)
      })
      .catch(() => {})
      .finally(() => setObjectMeshStats(objectId, stats))
  }, [objectId, clonedScene, animations, path, setObjectMeshStats])

  return (
    <group ref={sceneRef}>
      {/* Transparent bounding proxy: cheap selection target for huge GLBs. */}
      <mesh
        ref={catalogProxyRef}
        userData={{ oasisSelectionProxy: true, [MODEL_BOX]: true }}
        position={[bounds.center.x * scale, bounds.center.y * scale, bounds.center.z * scale]}
        onClick={(e) => {
          if (useOasisStore.getState().placementPending) return // a pending placement takes this click (placement-surface.ts)
          e.stopPropagation()
          if (clickedGround(e.eventObject, e.ray)) return
          if (objectId) dispatch({ type: 'SELECT_OBJECT', payload: { id: objectId } })
        }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          if (objectId) {
            dispatch({ type: 'SELECT_OBJECT', payload: { id: objectId } })
            if (oldHandles()) dispatch({ type: 'INSPECT_OBJECT', payload: { id: objectId } })
          }
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          if (useInputManager.getState().pointerLocked) return
          setHovered(true)
        }}
        onPointerOut={(e) => {
          e.stopPropagation()
          if (useInputManager.getState().pointerLocked) return
          setHovered(false)
        }}
      >
        <boxGeometry args={[
          Math.max(bounds.size.x * scale, 1),
          Math.max(bounds.size.y * scale, 1),
          Math.max(bounds.size.z * scale, 1),
        ]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} visible={false} />
      </mesh>
      <primitive object={clonedScene} scale={scale} />

      {/* Hover glow ring */}
      {hovered && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]} userData={{ noPlacementSurface: true }}>
          <ringGeometry args={[0.8 * scale, 1 * scale, 32]} />
          <meshBasicMaterial color="#EAB308" transparent opacity={0.3} depthWrite={false} />
        </mesh>
      )}

    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// VRM CATALOG RENDERER — Alive NPCs with expressions, spring bones, blinking
// Uses @pixiv/three-vrm instead of useGLTF so VRM metadata (expressions,
// spring bones, lookAt) survives loading. Without this, placed avatars are
// frozen mannequins. With it, they LIVE — blink, sway, smile.
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * VRM scenes that have been posed by an animation at least once. A body that mounts again on a scene it already
 * wore (a hot reload, a remount: the loader hands back the same scene) keeps that pose until its new idle starts;
 * a scene never posed is hidden until its first clip has been applied, so nobody shows the T-pose.
 */
const posedVrmScenes = new WeakSet<THREE.Object3D>()
/** Longest a body waits for its shaders before it shows anyway. */
const SHADER_GATE_MAX_MS = 8000

/** Is this object hidden by itself or a parent (visible = false somewhere above it)? */
function hiddenByAncestor(object: THREE.Object3D | null): boolean {
  for (let o = object; o; o = o.parent) if (!o.visible) return true
  return false
}

/** A VRM body starts downloading once the world is walkable (Perf, 6 Dec): bodies are megabytes each and the first
 *  walkable frame needs none of them, so they don't share the first seconds with the ground (image-pool worldWalkable). */
export function VRMCatalogRenderer(props: Parameters<typeof VRMCatalogRendererLoaded>[0]) {
  return useWorldWalkable() ? <VRMCatalogRendererLoaded {...props} /> : null
}

function VRMCatalogRendererLoaded({ path, scale, objectId, displayName, activityAnimationId, activityOnce = false, activityFade, still = false, moving = false, lipSyncId, moodStatus, asking = false, speaking = false, combatMood = null, lifeId }: { path: string; scale: number; objectId?: string; displayName?: string; activityAnimationId?: string | null; /** Play the activity clip once and hold its last frame (a death, a flinch). */ activityOnce?: boolean; /** Seconds to blend into the activity clip (a spell's quick steps); default 0.3, 0.6 between two standing clips. */ activityFade?: number; /** Hold the pose it has (the Academy's stone trainees): no mixer, blink or spring bones. */ still?: boolean; /** Its owner is moving it (a village agent following the player): play the walk clip. */ moving?: boolean; /** Lip-sync registry key for a body that is not a world object (village agents). */ lipSyncId?: string; /** Optional agent status driving dynamic mood expressions (working, done, error, waiting, idle). */ moodStatus?: string; /** Agent is waiting on an owner decision/reply (attentive curious mood + extended eye contact). */ asking?: boolean; /** Agent is currently speaking (warm engaged mood + extended eye contact). */ speaking?: boolean; /** Combat hit/KO facial override. */ combatMood?: 'hit' | 'ko' | null; /** A village agent: its head looks about (agent-gaze.ts) and its clips run on its own clock. */ lifeId?: string }) {
  const groupRef = useRef<THREE.Group>(null)
  const vrmRef = useRef<VRM | null>(null)
  const moodStateRef = useRef<LivingFaceMoodWeights>({ happy: 0.1, angry: 0, sad: 0, surprised: 0, relaxed: 0.06 })
  const eyeStateRef = useRef(createSoftEyeContactState())
  const viewerEyeRef = useRef(new THREE.Vector3())
  // Its own life: where its head looks, and its place in a loop, so no two bodies move in step.
  const lifeRef = useRef<{ seed: number; gaze: GazeState; turn: HeadTurn | null; head: THREE.Vector3; facing: THREE.Vector3; look: GazeInput } | null>(null)
  if (lifeId && !lifeRef.current) {
    const seed = lifeSeed(lifeId)
    const head = new THREE.Vector3()
    // `look` is filled in again every frame: nothing new is made while the page runs.
    lifeRef.current = { seed, gaze: createGaze(seed), turn: null, head, facing: new THREE.Vector3(),
      look: { head, bodyYaw: 0, owner: viewerEyeRef.current, peers: agentHeads(), heading: null, engaged: false, busy: false } }
  }
  useEffect(() => lifeId ? () => forgetAgentPresence(lifeId) : undefined, [lifeId])
  // Feet on the ground (feet-on-ground.ts): how high its foot bones sit above its soles, and the shift it has now.
  const soleRestRef = useRef<SoleRest | null>(null)
  const groundShiftRef = useRef(0)
  /** The crafted floor's lift above the ground it stands on, last frame (stepping off a platform comes down). */
  const floorLiftRef = useRef(0)
  const groundAt = useRef({ place: new THREE.Vector3(), scale: new THREE.Vector3(), hip: new THREE.Vector3() })
  /** Sitting: its seated loop, and where that loop puts this body on the ground or a seat (seat-measure.ts). */
  const sitRef = useRef<{ kind: SitKind | null; clip: THREE.AnimationClip | null; fit: SitFit | null; settling: boolean }>({ kind: null, clip: null, fit: null, settling: false })
  const [vrm, setVrm] = useState<VRM | null>(null)
  const [hovered, setHovered] = useState(false)
  const catalogProxyRef = useRef<THREE.Mesh>(null)
  // A body shows only once its shaders are compiled and its textures are up (scene-warmup.ts): compiled at
  // first sight, 26 avatars froze the page for 12 s (24 Nov). The gate is the latest precompile; at most
  // SHADER_GATE_MAX_MS of waiting, then it shows anyway.
  const shaderGateRef = useRef<Promise<void> | null>(null)
  const sceneForGate = useThree(s => s.scene)
  const revealWhenReady = useCallback((body: THREE.Object3D) => {
    const started = performance.now()
    const tryShow = (gate: Promise<void> | null) => {
      if (vrmRef.current?.scene !== body) return
      if (!gate || performance.now() - started > SHADER_GATE_MAX_MS) { body.userData.oasisShown = true; body.visible = true; return }
      Promise.race([gate, new Promise<void>(resolve => window.setTimeout(resolve, SHADER_GATE_MAX_MS))]).then(() => {
        // A newer gate (the IBL material swap) may have replaced the one waited on.
        tryShow(shaderGateRef.current === gate ? null : shaderGateRef.current)
      })
    }
    tryShow(shaderGateRef.current)
  }, [])
  const paintMode = useOasisStore(s => s.paintMode)
  const iblMaterials = useRef<THREE.MeshStandardMaterial[]>([])
  // Dispose IBL-swapped materials on unmount
  useEffect(() => () => { iblMaterials.current.forEach(m => m.dispose()) }, [])
  // NOTE: RTS movement (useMovement) is handled by SelectableWrapper which wraps this component.
  // Do NOT call useMovement here — it would double-move a nested group causing drift.

  // Per-NPC blink offset — hash objectId so they don't all blink in creepy unison
  const blinkOffset = useMemo(() => {
    if (!objectId) return 0
    let hash = 0
    for (let i = 0; i < objectId.length; i++) hash = ((hash << 5) - hash + objectId.charCodeAt(i)) | 0
    return Math.abs(hash % 400) / 100 // 0-4s offset
  }, [objectId])

  // Load VRM via GLTFLoader + VRMLoaderPlugin
  // ░▒▓ #vrm suffix creates a separate cache key from useGLTF (ModelPreviewPanel) ▓▒░
  // Without this, the preview panel poisons the Three.js loader cache: it loads VRM
  // files with plain useGLTF (no VRM plugin), caching the result without VRM metadata.
  // Then VRMCatalogRenderer gets the cached non-VRM result → gltf.userData.vrm is undefined → invisible.
  // Hash fragments aren't sent to the server, so the same file is served.
  const vrmUrl = path + '#vrm'
  const gltf = useLoader(GLTFLoader, vrmUrl, (loader) => {
    loader.register((parser) => new VRMLoaderPlugin(parser))
  })

  // IBL: put on as the body loads, also while the sky's light is on its way; where none was expected and one comes, in useFrame
  const iblDoneRef = useRef<VRM | null>(null)
  const dressedRef = useRef<VRM | null>(null) // wears the lit look, with or without the light

  const displayNameRef = useRef(displayName)
  displayNameRef.current = displayName
  const isHumanoidGlb = useMemo(
    () => !gltf.userData.vrm && hasHumanoidSkeleton(gltf.scene),
    [gltf],
  )

  // A native VRM's scene is on the page from the first render (renderScene below), before the effect after this one runs.
  // An arrival fade that started in between took the old look with it (1 arrival in 20, 28 Dec): lit here, ahead of any frame.
  useLayoutEffect(() => {
    const native = gltf.userData.vrm as VRM | undefined
    if (native) dressVrmForSky(native, sceneForGate.environment, useOasisStore.getState().worldSkyBackground, iblMaterials.current)
  }, [gltf, sceneForGate])

  // Extract VRM (or per-instance rigged humanoid GLB adapter) + fix non-IBL materials
  useEffect(() => {
    const nativeVrm = gltf.userData.vrm as VRM | undefined
    const createdGlbVrm = nativeVrm ? null : createHumanoidVRM(gltf, path.split('/').pop())
    const loadedVrm = nativeVrm ?? createdGlbVrm ?? undefined
    if (!loadedVrm) {
      gltf.scene.userData.oasisShown = true // drawn as it is: an arrival need not wait for more
      setVrm(null)
      console.warn('[VRM:NPC] No VRM or humanoid skeleton in', path, '— rendering as static GLB fallback')
      return
    }
    VRMUtils.rotateVRM0(loadedVrm)

    // MToon GI + shadows + MeshBasicMaterial swap (the IBL envMap comes below, or in useFrame)
    loadedVrm.scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        mesh.raycast = () => {} // kill per-tri raycast — proxy box handles clicks
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const mat of mats) {
          const m = mat as unknown as Record<string, unknown>

          // MToon: GI equalization allows IBL to contribute
          if ('giEqualizationFactor' in m) m.giEqualizationFactor = 0.9

          // MeshBasicMaterial can't receive ANY light — swap to Standard
          if (mat.type === 'MeshBasicMaterial') {
            const basic = mat as THREE.MeshBasicMaterial
            mesh.material = new THREE.MeshStandardMaterial({
              color: basic.color, map: basic.map,
              transparent: basic.transparent, opacity: basic.opacity,
              side: basic.side, roughness: 0.8, metalness: 0.0,
              envMapIntensity: 1.5,
            })
            continue
          }

          if ('envMapIntensity' in m) {
            ;(mat as THREE.MeshStandardMaterial).envMapIntensity = isHumanoidGLBVRM(loadedVrm) ? HUMANOID_GLB_ENVMAP_INTENSITY : 1.5
          }
          mat.needsUpdate = true
        }
        mesh.castShadow = true
        mesh.receiveShadow = true
      }
    })
    // Bones and rig nodes draw nothing: keep the renderer's per-frame walk out of them.
    hideUndrawnSubtrees(loadedVrm.scene)
    loadedVrm.scene.userData[AVATAR_FLAG] = true // casts in "Shadows: Avatars only"
    // How high the hips stand, for the way down to a seat (seat-fit.ts). A body worn before may be loaded mid-sit: the
    // highest it was ever seen is the standing one.
    const hipsNode = loadedVrm.humanoid?.getRawBoneNode('hips')
    if (hipsNode) {
      loadedVrm.scene.updateMatrixWorld(true)
      const hipY = hipsNode.getWorldPosition(new THREE.Vector3()).y - loadedVrm.scene.getWorldPosition(new THREE.Vector3()).y
      loadedVrm.scene.userData.oasisStandingHipY = Math.max((loadedVrm.scene.userData.oasisStandingHipY as number | undefined) ?? 0, hipY)
    }
    // The normalized rig is animated through local rotations only; three-vrm fetches the one world position it needs itself.
    const rigRoot = loadedVrm.humanoid?.normalizedHumanBonesRoot
    if (rigRoot) skipMatrixPass(rigRoot)

    vrmRef.current = loadedVrm
    if (lifeRef.current) lifeRef.current.turn = new HeadTurn(loadedVrm)
    eyeStateRef.current.hasPrev = false
    soleRestRef.current = measureSoleRest(loadedVrm)
    groundShiftRef.current = 0
    sitRef.current = { kind: null, clip: null, fit: null, settling: false }
    // Lit before it comes on stage: changed there, a body fading in (VillageLeaveEffect) stayed unseen until the fade
    // ended and then got its old, unlit look back for good (27 Dec).
    const dressed = dressVrmForSky(loadedVrm, sceneForGate.environment, useOasisStore.getState().worldSkyBackground, iblMaterials.current)
    dressedRef.current = dressed ? loadedVrm : null
    iblDoneRef.current = dressed && sceneForGate.environment ? loadedVrm : null
    shaderGateRef.current = precompileObject(loadedVrm.scene) // with the materials it will be seen in
    // Out of sight before it is mounted: hidden one step later, a frame could show it whole (a late body popped, 28 Dec).
    if (!posedVrmScenes.has(loadedVrm.scene)) loadedVrm.scene.visible = false
    setVrm(loadedVrm)
    console.log(`[VRM:NPC] ${displayNameRef.current || path.split('/').pop()} — expressions: ${Object.keys(loadedVrm.expressionManager?.expressionMap || {}).length}, spring: ${loadedVrm.springBoneManager ? 'yes' : 'no'}`)
    return () => {
      dropPendingVrmLook(loadedVrm)
      if (createdGlbVrm) disposeHumanoidVRM(createdGlbVrm)
      if (vrmRef.current === loadedVrm) vrmRef.current = null
    }
  }, [gltf, path])

  // ░▒▓ ANIMATION SYSTEM — Load from library, retarget for VRM skeleton ▓▒░
  const mixerRef = useRef<THREE.AnimationMixer | null>(null)
  const currentActionRef = useRef<THREE.AnimationAction | null>(null)
  const activeAnimRef = useRef<'none' | 'idle' | 'walk' | 'behavior' | 'activity'>('none')
  const activeClipRef = useRef<THREE.AnimationClip | null>(null)
  const behaviorMoving = useOasisStore(s => objectId ? !!s.behaviors[objectId]?.moveTarget : false)
  const isMoving = behaviorMoving || moving
  const lipKey = objectId || lipSyncId
  const animConfig = useOasisStore(s => objectId ? s.behaviors[objectId]?.animation : undefined)
  const clipCacheKey = useMemo(() => `${objectId || 'vrm-npc'}::${path}`, [objectId, path])

  // Create mixer on VRM scene
  useEffect(() => {
    if (!vrm) return
    const mixer = new THREE.AnimationMixer(vrm.scene)
    mixerRef.current = mixer
    currentActionRef.current = null
    activeAnimRef.current = 'none'
    activeClipRef.current = null
    // Never posed yet: out of sight until the first clip is applied (the state machine below shows it), at most
    // a few seconds (a body whose clips never come still appears).
    let reveal: number | null = null
    if (!posedVrmScenes.has(vrm.scene)) {
      vrm.scene.visible = false
      reveal = window.setTimeout(() => revealWhenReady(vrm.scene), 4000)
    }
    return () => {
      if (reveal !== null) window.clearTimeout(reveal)
      // No stopAllAction: stopping puts every bone back to the bind pose (the T-pose), and a remount would show
      // that until the next idle faded in. The old mixer is simply dropped; the body keeps the pose it has.
      mixerRef.current = null
      currentActionRef.current = null
      activeAnimRef.current = 'none'
      activeClipRef.current = null
    }
  }, [vrm])

  // ░▒▓ Load walk + idle clips from Mixamo FBX library, retarget for THIS VRM ▓▒░
  // FBX pipeline maps 52/52 bones. GLTF characters use non-Mixamo names (4/34 = useless).
  // 'idle' = "Breathing Idle" if available, falls back to 'idle-fight' (snappy but better than T-pose).
  const [walkClip, setWalkClip] = useState<THREE.AnimationClip | null>(null)
  const [idleClip, setIdleClip] = useState<THREE.AnimationClip | null>(null)
  useEffect(() => {
    if (!vrm) return
    let cancelled = false
    setWalkClip(null)
    setIdleClip(null)
    const retargetFor = (clip: THREE.AnimationClip, animId: string, k: string) =>
      isUALAnimation(animId) ? retargetUALClipForVRM(clip, vrm, k) : retargetClipForVRM(clip, vrm, k)
    const retargetUsable = (clip: THREE.AnimationClip, animId: string, k: string): THREE.AnimationClip | null => {
      const retargeted = retargetFor(clip, animId, k)
      return retargeted.tracks.length > 0 ? retargeted : null
    }
    const cachedUalWalk = getCachedClip('ual-walk')
    const cachedWalk = cachedUalWalk || getCachedClip('walk')
    if (cachedWalk) {
      const animId = cachedUalWalk ? 'ual-walk' : 'walk'
      const retargeted = retargetUsable(cachedWalk, animId, clipCacheKey)
      if (retargeted) setWalkClip(retargeted)
    }
    const cachedIdle = getCachedClip('idle')
    if (cachedIdle) {
      setIdleClip(retargetFor(cachedIdle, 'idle', `${clipCacheKey}::idle`))
    }
    loadAnimationClip('ual-walk').then(clip => {
      if (cancelled) return null
      if (clip) {
        const retargeted = retargetUsable(clip, 'ual-walk', clipCacheKey)
        if (retargeted) {
          setWalkClip(retargeted)
          return null
        }
      }
      return loadAnimationClip('walk').then(fbxClip => {
        if (!fbxClip || cancelled) return
        const retargeted = retargetUsable(fbxClip, 'walk', clipCacheKey)
        if (retargeted) setWalkClip(retargeted)
      })
    })
    // Try proper idle first, fall back to idle-fight
    loadAnimationClip('idle').then(clip => {
      if (clip) {
        if (!cancelled) setIdleClip(retargetFor(clip, 'idle', `${clipCacheKey}::idle`))
        return
      }
      return loadAnimationClip('idle-fight').then(fbxClip => {
        if (fbxClip && !cancelled) setIdleClip(retargetFor(fbxClip, 'idle-fight', `${clipCacheKey}::idle`))
      })
    })
    return () => {
      cancelled = true
    }
  }, [clipCacheKey, vrm])

  // Load explicit behavior animation (from ObjectInspector — dance, combat, etc.)
  const [behaviorClip, setBehaviorClip] = useState<THREE.AnimationClip | null>(null)
  useEffect(() => {
    const clipName = animConfig?.clipName
    if (!clipName || !vrm) { setBehaviorClip(null); return }
    let cancelled = false
    setBehaviorClip(null)
    if (clipName.startsWith(LIB_PREFIX)) {
      const animId = clipName.replace(LIB_PREFIX, '')
      loadAnimationClip(animId).then(clip => {
        if (clip && !cancelled) {
          const retargeted = isUALAnimation(animId)
            ? retargetUALClipForVRM(clip, vrm, `${clipCacheKey}::behavior:${animId}`)
            : retargetClipForVRM(clip, vrm, `${clipCacheKey}::behavior:${animId}`)
          setBehaviorClip(retargeted)
        }
      })
    }
    return () => {
      cancelled = true
    }
  }, [animConfig?.clipName, clipCacheKey, vrm])

  // Sitting down, seated or getting up: the pelvis and legs carry the body, not its soles, so it is measured in its
  // seated loop. A chair comes only with an activity (the village puts one under it: SitChair.tsx).
  const behaviorClipName = animConfig?.clipName
  const sitKind: SitKind | null = isMoving ? null
    : behaviorClipName ? (sitKindOfClip(behaviorClipName.replace(LIB_PREFIX, '')) === 'floor' ? 'floor' : null)
    : sitKindOfClip(activityAnimationId)
  useEffect(() => {
    if (!vrm || !sitKind) return
    const sit = sitRef.current
    sit.kind = sitKind
    sit.clip = null
    sit.fit = null
    sit.settling = true
    let cancelled = false
    const loopId = sitKind === 'chair' ? CHAIR_SIT.loop : GROUND_SIT.loop
    loadAnimationClip(loopId).then(clip => {
      if (!clip || cancelled) return
      const retargeted = retargetUALClipForVRM(clip, vrm, `${clipCacheKey}::activity:${loopId}`)
      if (retargeted.tracks.length > 0) sit.clip = retargeted
    }).catch(() => {})
    return () => {
      cancelled = true
      sit.kind = null
      sit.clip = null
      sit.fit = null
      // The next sit may be on another floor: its chair must not take this one's height.
      delete vrm.scene.userData[SEAT_NOTICE]
    }
  }, [vrm, sitKind, clipCacheKey, scale])

  const [activityClip, setActivityClip] = useState<THREE.AnimationClip | null>(null)
  useEffect(() => {
    const animId = activityAnimationId || ''
    if (!animId || !vrm) { setActivityClip(null); return }
    let cancelled = false
    // Clips written in code (authored-clips.ts: standing and typing) are built for this body, no file to load.
    if (isAuthoredClip(animId)) {
      const built = buildAuthoredClip(animId, vrm)
      if (built && built.tracks.length > 0) setActivityClip(built)
      return
    }
    // The clip playing now stays until the next one is ready (an agent changing idles blends across, no dip to the
    // plain idle in between).
    loadAnimationClip(animId).then(clip => {
      if (!clip || cancelled) return
      const retargeted = isUALAnimation(animId)
        ? retargetUALClipForVRM(clip, vrm, `${clipCacheKey}::activity:${animId}`)
        : retargetClipForVRM(clip, vrm, `${clipCacheKey}::activity:${animId}`)
      if (retargeted.tracks.length > 0) setActivityClip(retargeted)
    }).catch(() => {
      if (!cancelled) setActivityClip(null)
    })
    return () => {
      cancelled = true
    }
  }, [activityAnimationId, clipCacheKey, vrm])

  useEffect(() => {
    if (!objectId) return
    setAvatarLocomotionReady(objectId, false)
    return () => {
      clearAvatarLocomotionReady(objectId)
    }
  }, [objectId, path])

  useEffect(() => {
    if (!objectId) return
    setAvatarLocomotionReady(objectId, Boolean(vrm && walkClip))
  }, [objectId, vrm, walkClip])

  // ░▒▓ Animation state machine — behavior > walk > idle ▓▒░
  // Deterministic: compute desired state, skip if already there, otherwise transition.
  useEffect(() => {
    const mixer = mixerRef.current
    if (!mixer) return

    // Determine what SHOULD play right now
    let target: 'behavior' | 'walk' | 'activity' | 'idle' | 'none' = 'none'
    let targetClip: THREE.AnimationClip | null = null
    if (isMoving && walkClip) { target = 'walk'; targetClip = walkClip }
    else if (behaviorClip) { target = 'behavior'; targetClip = behaviorClip }
    else if (activityClip) { target = 'activity'; targetClip = activityClip }
    else if (idleClip) { target = 'idle'; targetClip = idleClip }

    // Already playing same state AND same clip → no-op
    // (clip check catches behavior-to-behavior switches like dance→combat)
    if (target === activeAnimRef.current && targetClip === activeClipRef.current) return

    // Nothing playing yet in this mixer (a fresh mount): the first clip starts at full weight, no fade from the bind pose.
    const first = !currentActionRef.current
    // One standing clip into another (an agent's idles taking turns): a slower blend, so it reads as a change of pose.
    const fade = target === 'activity' && activityFade !== undefined ? activityFade
      : activeAnimRef.current === 'activity' && target === 'activity' ? 0.6 : 0.3
    // Fade out current action
    if (currentActionRef.current) {
      currentActionRef.current.fadeOut(fade)
      currentActionRef.current = null
    }

    // Resolve clip for target state
    let clip: THREE.AnimationClip | null = null
    if (target === 'behavior') clip = behaviorClip
    else if (target === 'walk') clip = walkClip
    else if (target === 'activity') clip = activityClip
    else if (target === 'idle') clip = idleClip

    if (clip) {
      const action = mixer.clipAction(clip)
      if (target === 'behavior') {
        const loop = animConfig?.loop || 'repeat'
        action.setLoop(loop === 'once' ? THREE.LoopOnce : loop === 'pingpong' ? THREE.LoopPingPong : THREE.LoopRepeat, Infinity)
        action.clampWhenFinished = loop === 'once'
        action.timeScale = animConfig?.speed || 1
      } else {
        const once = target === 'activity' && activityOnce
        action.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity)
        action.clampWhenFinished = once
        // Walk: 2x until the frame loop matches it to the real speed (walk pace, below); kept if the stride can't be read.
        if (target === 'walk') action.timeScale = 2
        if (target === 'activity') action.timeScale = 1
      }
      if (first) {
        action.reset().play()
        // Its first frame now, before anything is drawn, then it may be seen.
        mixer.update(0)
        const v = vrmRef.current
        v?.humanoid?.update()
        if (v) {
          revealWhenReady(v.scene)
          posedVrmScenes.add(v.scene)
        }
      } else action.reset().fadeIn(fade).play()
      // A group that starts one loop in the same moment would step and breathe as one: each its own place in it.
      // Not a sit's loop: it takes over exactly where the sitting down ends.
      const life = lifeRef.current
      if (life && target !== 'behavior' && !(target === 'activity' && (activityOnce || sitKindOfClip(activityAnimationId)))) {
        action.time = ((life.seed >>> 5) % 997) / 997 * clip.duration
        if (target !== 'walk') action.timeScale = 0.94 + ((life.seed >>> 15) % 101) / 100 * 0.12
      }
      currentActionRef.current = action
    }

    activeAnimRef.current = target
    activeClipRef.current = targetClip
    console.log(`[VRM:NPC] ${displayName || objectId} → anim: ${target}`)
  }, [isMoving, walkClip, idleClip, behaviorClip, activityClip, activityOnce, activityFade, activityAnimationId, animConfig?.loop, animConfig?.speed, displayName, objectId])

  useEffect(() => {
    const mixer = mixerRef.current
    if (!mixer || !objectId) return

    const handleFinished = () => {
      const activeAnimation = useOasisStore.getState().behaviors[objectId]?.animation
      if (!activeAnimation || activeAnimation.loop !== 'once') return
      useOasisStore.getState().setObjectBehavior(objectId, { animation: undefined })
    }

    mixer.addEventListener('finished', handleFinished)
    return () => {
      mixer.removeEventListener('finished', handleFinished)
    }
  }, [objectId])

  const stillForRef = useRef(0)
  const walkPaceRef = useRef<{ has: boolean; x: number; z: number; speed: number; gait: Gait; yaw: number; turning: number }>({ has: false, x: 0, z: 0, speed: 0, gait: 'walk', yaw: 0, turning: 0 })
  // The jog and the sprint (free UAL1 loops), retargeted for this body the first time it moves that fast.
  const gaitClipsRef = useRef<Partial<Record<'run' | 'sprint', THREE.AnimationClip | 'loading'>>>({})
  // A village agent's walk and jog in step with each other: a stride for every speed (gait-blend.ts).
  const gaitBlendRef = useRef<GaitBlend | null>(null)
  useEffect(() => { gaitClipsRef.current = {}; gaitBlendRef.current = null }, [vrm])
  const gaitClip = (gait: 'run' | 'sprint'): THREE.AnimationClip | null => {
    const have = gaitClipsRef.current[gait]
    if (have) return have === 'loading' ? null : have
    const v = vrmRef.current
    if (!v) return null
    gaitClipsRef.current[gait] = 'loading'
    const animId = gait === 'run' ? 'ual-jog' : 'ual-sprint'
    loadAnimationClip(animId).then(clip => {
      if (vrmRef.current !== v) return
      const retargeted = clip ? retargetUALClipForVRM(clip, v, `${clipCacheKey}::${animId}`) : null
      if (retargeted && retargeted.tracks.length > 0) gaitClipsRef.current[gait] = retargeted
      else delete gaitClipsRef.current[gait]
    }).catch(() => { delete gaitClipsRef.current[gait] })
    return null
  }
  const vrmBudgetRef = useRef<{
    stepper: BackgroundStepper; background: boolean; center: THREE.Vector3; restAt: THREE.Vector3
  } | null>(null)
  const budget = vrmBudgetRef.current ??= {
    stepper: new BackgroundStepper(), background: false, center: new THREE.Vector3(), restAt: new THREE.Vector3(),
  }

  // Animation tick — expressions + spring bones + mixer (drives idle/walk/behavior)
  useFrame((state, delta) => {
    const v = vrmRef.current
    if (!v) return

    // ░▒▓ IBL: swap MToon/Basic → Standard so IBL works (MToon is a ShaderMaterial, ignores scene.environment) ▓▒░
    if (iblDoneRef.current !== v && state.scene.environment) {
      const dressed = dressedRef.current === v
      // A dressed body only keeps the light, once no fade holds it: until then this asks again in the next frame.
      if (!dressed || keepSkyLight(v, state.scene.environment)) iblDoneRef.current = v
      // Any other keeps its old look until the new one's shaders are made, and for as long as a fade holds it.
      if (!dressed) void applyVrmIblWhenReady(v, state.scene.environment, { keep: iblMaterials.current }, body => (shaderGateRef.current = precompileObject(body)))
    }

    // Sitting: measured once per body, before anything else moves it (also out of view, so its chair is there when seen).
    const sit = sitRef.current
    if (sit.kind && sit.clip && !sit.fit) {
      const fit = sitFitThisFrame(sit.kind, `${path}|${scale}`, v, sit.clip)
      if (fit) {
        sit.fit = fit
        v.scene.userData[SEAT_NOTICE] = { seat: fit.seat, lift: floorLiftRef.current } satisfies SeatNotice
      } else if (fit === null) sit.clip = null
    }

    // Stone (Academy): once the idle clip has had a moment to take it out of the T-pose, it stops moving.
    if (still && currentActionRef.current) {
      stillForRef.current += delta
      if (stillForRef.current > 0.9) return
    } else if (!still) stillForRef.current = 0

    let backInView = false
    let headInView = true
    // ░▒▓ Budget: a body out of the camera's view runs its mixer ~10x a second and nothing else
    // (src/lib/forge/vrm-update-budget.ts). In view, speaking, or mid once-clip: everything, every frame. ▓▒░
    if (isVrmBudgetEnabled()) {
      refreshVrmView(state.camera, state.clock.elapsedTime)
      const world = v.scene.matrixWorld.elements
      budget.center.set(world[12], world[13] + 0.85 * scale, world[14])
      const view = vrmViewOf(budget.center, 1.2 * Math.max(scale, 0.1))
      // Nearby or talking bodies can have a full-rate mixer even behind the camera.
      headInView = view.inView
      const speaking = lipKey ? !!getLipSync(lipKey)?.isActive : false
      // A body hidden by a group above it (VR hides village bodies further than 25 m: OasisVR, vr-perf.ts) runs like one
      // out of view: its mixer ~10x a second, no spring bones (Perf, 5 Dec, for VR's first seconds in a full village).
      const mode = hiddenByAncestor(groupRef.current) ? 'background' : vrmUpdateMode({ inView: view.inView, distance: view.distance, speaking, onceClip: activityOnce && !!activityAnimationId })
      noteVrmMode(mode, state.clock.elapsedTime)
      if (mode === 'background') {
        if (!budget.background) {
          budget.background = true
          budget.restAt.copy(budget.center)
          if (lifeId) headRests(lifeId)
        }
        const xrTime = state.gl.xr.isPresenting ? state.clock.elapsedTime : undefined
        const step = budget.stepper.add(delta, xrTime)
        if (step > 0) {
          lifeRef.current?.turn?.undo()
          mixerRef.current?.update(step)
          v.humanoid?.update()
        }
        return
      }
      if (budget.background) {
        budget.background = false
        backInView = true
        const pending = budget.stepper.take()
        lifeRef.current?.turn?.undo()
        if (pending > 0) mixerRef.current?.update(pending)
        // It moved while its hair and cloth were not simulated: start them from rest, not with a whip.
        if (budget.restAt.distanceTo(budget.center) > VRM_SPRING_RESET_M) v.springBoneManager?.reset()
      }
    }

    // ░▒▓ Walk pace: the steps follow how fast the body really goes (its owner moves it: a follower, a moveTarget),
    // over each clip's stride measured on this body (stride-speed.ts); past a brisk walk it jogs, then sprints. ▓▒░
    const pace = walkPaceRef.current
    const moverAction = activeAnimRef.current === 'walk' ? currentActionRef.current : null
    // One new measure per frame across the page (strideSpeedThisFrame): a body still waiting keeps its pace a frame.
    const agentStride = lifeId && moverAction && walkClip ? gaitStrideThisFrame(v, walkClip) : null
    const walkNatural = moverAction && walkClip && agentStride === null ? strideSpeedThisFrame(v, walkClip) : null
    if (agentStride && moverAction && lifeRef.current && delta > 0) {
      const world = v.scene.matrixWorld.elements
      const size = Math.max(scale, 0.05)
      const blend = gaitBlendRef.current ??= new GaitBlend()
      const seed = lifeRef.current.seed
      const yaw = Math.atan2(world[8], world[10])
      if (!pace.has) { pace.has = true; pace.speed = 0; pace.turning = 0; blend.phase = ((seed >>> 7) % 2) / 2 }
      else {
        const quick = Math.min(1, delta * 16)
        pace.speed += (Math.min(15, Math.hypot(world[12] - pace.x, world[14] - pace.z) / delta) - pace.speed) * quick
        pace.turning += (Math.abs(Math.atan2(Math.sin(yaw - pace.yaw), Math.cos(yaw - pace.yaw))) / delta - pace.turning) * quick
      }
      pace.yaw = yaw
      pace.x = world[12]
      pace.z = world[14]
      const jogClip = gaitClip('run')
      const jogStride = jogClip ? gaitStrideThisFrame(v, jogClip) ?? null : null
      blend.play(moverAction, agentStride, jogClip && jogStride && mixerRef.current ? mixerRef.current.clipAction(jogClip) : null, jogStride,
        pace.speed / size, 0.96 + ((seed >>> 11) % 101) / 100 * 0.08, delta, pace.turning)
    } else if (moverAction && walkClip && walkNatural && delta > 0) {
      const world = v.scene.matrixWorld.elements
      const size = Math.max(scale, 0.05)
      if (!pace.has) { pace.has = true; pace.speed = walkNatural * size }
      else {
        const moved = Math.min(15, Math.hypot(world[12] - pace.x, world[14] - pace.z) / delta)
        pace.speed += (moved - pace.speed) * Math.min(1, delta * 6)
      }
      pace.x = world[12]
      pace.z = world[14]
      const gaits = gaitClipsRef.current
      const runNatural = gaits.run && gaits.run !== 'loading' ? strideSpeedThisFrame(v, gaits.run) ?? null : null
      const wanted = pickGait(pace.speed / size, pace.gait, { walk: walkNatural, run: runNatural }) ?? 'walk'
      let action = moverAction
      if (wanted !== pace.gait) {
        const clip = wanted === 'walk' ? walkClip : gaitClip(wanted)
        if (clip && mixerRef.current) {
          const next = mixerRef.current.clipAction(clip)
          next.reset().setLoop(THREE.LoopRepeat, Infinity)
          next.fadeIn(0.25).play()
          moverAction.fadeOut(0.25)
          currentActionRef.current = next
          pace.gait = wanted
          action = next
        }
      }
      const natural = action.getClip() === walkClip ? walkNatural : strideSpeedThisFrame(v, action.getClip()) ?? null
      action.timeScale = strideTimeScale(pace.speed, natural ? natural * size : null, action.timeScale)
    } else {
      pace.has = false
      pace.gait = 'walk'
      if (!moverAction) gaitBlendRef.current?.rest(delta)
    }

    v.update(delta)
    const life = lifeRef.current
    life?.turn?.undo()
    mixerRef.current?.update(delta)
    if (life?.turn && lifeId && groupRef.current && !still) {
      const head = v.humanoid?.getRawBoneNode('head')
      if (head) head.getWorldPosition(life.head)
      else life.head.setFromMatrixPosition(v.scene.matrixWorld).y += 1.5
      setAgentHead(lifeId, life.head.x, life.head.y, life.head.z)
      groupRef.current.getWorldDirection(life.facing)
      const bodyYaw = Math.atan2(life.facing.x, life.facing.z)
      if (!state.gl.xr.isPresenting && readPlayerAvatarPosition(viewerEyeRef.current)) viewerEyeRef.current.y += 1.52
      else state.camera.getWorldPosition(viewerEyeRef.current)
      const look = life.look
      look.bodyYaw = bodyYaw
      look.heading = agentHeading(lifeId)
      look.engaged = asking || speaking
      look.busy = moodStatus === 'working'
      // A fall, a flinch, a cast, sitting down, getting up: the clip has the whole body, the head goes softly back to it.
      const distance = headInView ? viewerEyeRef.current.distanceTo(life.head) : Infinity
      look.resting = !headTurns(lifeId, distance, state.clock.elapsedTime) || activityOnce || !!combatMood
      const gaze = stepGaze(life.gaze, look, delta)
      life.turn.lay(bodyYaw, gaze.yaw, gaze.pitch)
    }
    // Its soles on the ground that is really under it (a village agent on the plaza, a body placed on a step): the
    // ground its parent stands on, or a crafted floor within a step of it; eased up or down (feet-on-ground.ts).
    const soleRest = soleRestRef.current
    const parent = v.scene.parent
    if (soleRest && parent) {
      const { place, scale: parentScale } = groundAt.current
      parent.getWorldPosition(place)
      parent.getWorldScale(parentScale)
      const worldState = useOasisStore.getState()
      const geometryKey = `${worldState.activeWorldId}|${geometryVersion(worldState.craftedScenes, worldState.transforms)}`
      const floor = groundHeightAt(state.scene, geometryKey, place.x, place.z, place.y)
      const sole = lowestSole(soleRest)
      if (sole !== null && parentScale.y > 1e-3) {
        // The same rule as the player: when the floor under its feet drops, it comes down (nobody stays up).
        const groundNow = Math.max(place.y, floor ?? -Infinity)
        const lift = groundNow - place.y
        if (sit.fit || sit.settling) {
          // Its soles carry it while it stands, its pelvis or the seat once it is down; between the two, by how far down
          // the hips are. Kept a moment after it got up too: groundingStep would read a body still high as a jump.
          const standing = clamp(groundShiftRef.current + groundNow - sole, -MAX_SHIFT, MAX_SHIFT)
          let target = standing
          const hipsNode = sit.fit ? v.humanoid?.getRawBoneNode('hips') : null
          if (sit.fit && hipsNode) {
            const hipY = (hipsNode.getWorldPosition(groundAt.current.hip).y - place.y) / parentScale.y - v.scene.position.y
            const down = seatedShare(hipY, ((v.scene.userData.oasisStandingHipY as number | undefined) ?? 0) * 0.96, sit.fit.hipY)
            target = standing + (lift + sit.fit.shift * parentScale.y - standing) * down
            const notice = v.scene.userData[SEAT_NOTICE] as SeatNotice | undefined
            if (notice) notice.lift = lift / parentScale.y
          }
          groundShiftRef.current = sitShiftStep(groundShiftRef.current, target, backInView ? 1 : delta)
          sit.settling = Boolean(sit.kind) || Math.abs(groundShiftRef.current - target) > 0.01
        } else groundShiftRef.current = groundingStep(groundShiftRef.current, groundNow - sole, delta, floorLiftRef.current - lift)
        floorLiftRef.current = lift
        v.scene.position.y = groundShiftRef.current / parentScale.y
      }
    }

    const t = state.clock.elapsedTime + blinkOffset
    const expr = v.expressionManager
    const lipCtrl = lipKey ? getLipSync(lipKey) : null
    const lipActive = Boolean(lipCtrl?.isActive)
    const lipState = lipActive && lipCtrl ? lipCtrl.update() : null
    const extraMouth = lipActive && lipCtrl ? (lipCtrl.getMouthWeights?.() ?? null) : null
    const isSpeakingNow = Boolean(
      speaking || (lipState && (lipState.aa > 0.01 || lipState.ih > 0.01 || lipState.ou > 0.01 || lipState.ee > 0.01 || lipState.oh > 0.01)),
    )

    if (expr) {
      // Blink cycle — offset per NPC so they feel independent
      const blinkPhase = t % 4
      const blink = (blinkPhase > 3.7 && blinkPhase < 3.9) ? 1 : 0

      // Dynamic agent mood + layered ARKit mouth morphs (Joystick exprOverrides win when set)
      const exprOverrides = objectId ? useOasisStore.getState().behaviors[objectId]?.expressions : undefined
      const targetMood = computeAgentMoodExpression({
        status: moodStatus,
        speaking: isSpeakingNow,
        asking,
        combat: combatMood,
        t,
      })
      stepMoodWeights(moodStateRef.current, targetMood, delta)

      applyLivingFaceFrame(expr, {
        blink,
        lipState,
        extraMouth,
        mood: moodStateRef.current,
        overrides: exprOverrides,
      })
    }

    // Soft eye contact — eyes gently meet the player/headset when nearby & in front,
    // smoothly returning to relaxed forward idle gaze when far or behind.
    if (v.lookAt) {
      const viewerEye = viewerEyeRef.current
      if (!state.gl.xr.isPresenting && readPlayerAvatarPosition(viewerEye)) viewerEye.y += 1.52
      else state.camera.getWorldPosition(viewerEye)
      applySoftEyeContact(v.lookAt, eyeStateRef.current, viewerEye, t, delta, {
        engaged: isSpeakingNow || asking,
      })
    }
  })

  // ░▒▓ FIXED HUMANOID PROXY BOX — VRMs are always humanoid, skip Box3.setFromObject ▓▒░
  // Box3.setFromObject uses WORLD matrices → timing-dependent → unreliable for proxy placement.
  // All VRM avatars are ~1.5-1.8m tall humanoids. A fixed box is bulletproof.
  const bounds = useMemo(() => ({
    size: new THREE.Vector3(0.6, 1.7, 0.4),
    center: new THREE.Vector3(0, 0.85, 0),
  }), [])

  // Paint mode — disable proxy raycast so clicks pass through to ground
  useEffect(() => {
    if (!catalogProxyRef.current) return
    catalogProxyRef.current.raycast = paintMode ? () => {} : THREE.Mesh.prototype.raycast
  }, [paintMode])

  // Push mesh stats to Zustand for ObjectInspector
  const setObjectMeshStats = useOasisStore(s => s.setObjectMeshStats)
  useEffect(() => {
    const target = vrm ? vrm.scene : gltf.scene
    if (!objectId || !target) return
    let tris = 0, verts = 0, meshCount = 0
    target.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        meshCount++
        const geo = mesh.geometry
        if (geo.index) tris += geo.index.count / 3
        else if (geo.attributes.position) tris += geo.attributes.position.count / 3
        if (geo.attributes.position) verts += geo.attributes.position.count
      }
    })
    const box = new THREE.Box3().setFromObject(target)
    const dims = box.getSize(new THREE.Vector3())
    // boneCount:1 → AnimationLibrarySection visible; clips:[walk] → RTS right-click guard passes
    setObjectMeshStats(objectId, { triangles: Math.floor(tris), vertices: verts, meshCount, materialCount: 0, boneCount: 1, dimensions: { w: dims.x, h: dims.y, d: dims.z }, clips: [{ name: 'walk', duration: 1 }], fileSize: 0 })
  }, [objectId, vrm, gltf.scene, setObjectMeshStats])

  // The scene to render — VRM scene (or per-instance cloned GLB humanoid once created) or raw GLTF fallback.
  // Rigged humanoid GLBs stay unmounted until `vrm` is ready so two instances never mount the shared `gltf.scene`.
  const renderScene = vrm ? vrm.scene : (isHumanoidGlb ? null : gltf.scene)

  return (
    <group ref={groupRef}>
      {/* Keep the grip proxy for VR. VillageStation already handles the pointer on its moving
          body. A second listener here would swallow clicks with no placed object to select. */}
      <mesh
        userData={{ oasisAvatarGripProxy: true }}
        ref={catalogProxyRef}
        position={[bounds.center.x * scale, bounds.center.y * scale, bounds.center.z * scale]}
        onClick={lifeId ? undefined : (e) => {
          if (useOasisStore.getState().placementPending) return // a pending placement takes this click (placement-surface.ts)
          e.stopPropagation()
          if (objectId) dispatch({ type: 'SELECT_OBJECT', payload: { id: objectId } })
        }}
        onDoubleClick={lifeId ? undefined : (e) => {
          e.stopPropagation()
          if (objectId) {
            dispatch({ type: 'SELECT_OBJECT', payload: { id: objectId } })
            if (oldHandles()) dispatch({ type: 'INSPECT_OBJECT', payload: { id: objectId } })
          }
        }}
        onPointerOver={lifeId ? undefined : (e) => {
          e.stopPropagation()
          if (useInputManager.getState().pointerLocked) return
          setHovered(true)
        }}
        onPointerOut={lifeId ? undefined : (e) => {
          e.stopPropagation()
          if (useInputManager.getState().pointerLocked) return
          setHovered(false)
        }}
      >
        <boxGeometry args={[bounds.size.x * scale, bounds.size.y * scale, bounds.size.z * scale]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} visible={false} />
      </mesh>
      {renderScene && <primitive object={renderScene} scale={scale} />}

      {/* Hover glow ring */}
      {hovered && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <ringGeometry args={[0.8 * scale, 1 * scale, 32]} />
          <meshBasicMaterial color="#A855F7" transparent opacity={0.3} depthWrite={false} />
        </mesh>
      )}

    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// KEYBOARD SHORTCUTS for transform mode (R/T/Y — avoids WASD movement conflict)
// One instance per scene — handles global key bindings
// ═══════════════════════════════════════════════════════════════════════════════

export function TransformKeyHandler() {
  const setTransformMode = useOasisStore(s => s.setTransformMode)

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const input = useInputManager.getState()
      const can = input.can()

      // ░▒▓ ESCAPE — always processed, regardless of state ▓▒░
      if (e.key === 'Escape') {
        const consumed = input.handleEscape()
        if (consumed) {
          // Sync oasis store — dispatch through EventBus for clean logging
          const newState = useInputManager.getState().inputState
          if (newState !== 'agent-focus') {
            dispatch({ type: 'UNFOCUS_AGENT_WINDOW' })
            dispatch({ type: 'UNFOCUS_IMAGE' })
          }
          if (newState !== 'paint' && useOasisStore.getState().paintMode) {
            dispatch({ type: 'EXIT_PAINT_MODE' })
          }
          if (newState !== 'placement' && useOasisStore.getState().placementPending) {
            dispatch({ type: 'CANCEL_PLACEMENT' })
          }
          return
        }
        // Not consumed → deselect
        dispatch({ type: 'SELECT_OBJECT', payload: { id: null } })
        dispatch({ type: 'INSPECT_OBJECT', payload: { id: null } })
        return
      }

      // ░▒▓ UI LAYER GUARD — when panels are open, keep core world navigation alive ▓▒░
      // Enter is needed for window/image zoomon, PgUp/PgDown for slides, and
      // Delete/Backspace still routes through the typing guard below.
      const key = e.key.toLowerCase()
      const isAgentWindowCycleKey = key === 'n'
      const isUndoRedoChord = (e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')
      const isWorldNavKey = ['Escape', 'Backspace', 'Enter'].includes(e.key) || matchesControl(e.code, 'delete') || matchesControl(e.code, 'picture-next') || matchesControl(e.code, 'picture-prev')
      if (useInputManager.getState().hasActiveUILayer() && !isUndoRedoChord && !isAgentWindowCycleKey && !isWorldNavKey) return

      // ░▒▓ ALL KEYS — check if typing in form element ▓▒░
      const NON_TEXT_INPUTS = new Set(['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'])
      const tag = (e.target as HTMLElement).tagName
      const isTyping = (
        (tag === 'INPUT' && !NON_TEXT_INPUTS.has((e.target as HTMLInputElement).type))
        || tag === 'TEXTAREA'
        || tag === 'SELECT'
        || (e.target as HTMLElement).isContentEditable
      )
      if (isTyping) return  // keys go to the form, not to us (including Ctrl+Z for native undo)

      if (!e.ctrlKey && !e.metaKey && !e.altKey && matchesControl(e.code, 'focus')) {
        const state = useOasisStore.getState()
        const actorPosition = getSpatialInteractionActorPosition()
        const nearestObject = nearbyObjectAction(state, actorPosition)
        if (nearestObject) {
          void state.interactObject(nearestObject.id)
          e.preventDefault()
          return
        }
        const nearest = findNearestSpatialWebObject(
          state.spatialWebObjects,
          actorPosition,
          state.transforms,
          SPATIAL_WEB_INTERACTION_RADIUS,
        )
        if (nearest) {
          void state.interactSpatialWebObject(nearest.id, 'press')
          e.preventDefault()
          return
        }
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && key === 'enter' && can.enterFocuses) {
        const id = useOasisStore.getState().selectedObjectId
        if (!id) return
        if (useOasisStore.getState().placedAgentWindows.some(w => w.id === id)) {
          dispatch({ type: 'FOCUS_AGENT_WINDOW', payload: { id } })
          e.preventDefault()
          return
        }
        if (useOasisStore.getState().placedCatalogAssets.some(a => a.id === id && (a.imageUrl || a.videoUrl))) {
          dispatch({ type: 'FOCUS_IMAGE', payload: { id } })
          e.preventDefault()
          return
        }
      }
      // The fields of the selected thing, now that a double click no longer opens them: Enter, or Shift + Enter on a
      // window or a picture, where Enter steps in. Enter on a focused button stays that button's press.
      if (!(e.target as Element).closest?.('button, a, summary, [role="button"]') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && !e.defaultPrevented && key === 'enter' && can.transformShortcuts && !isPlayModeActive()) {
        const id = useOasisStore.getState().selectedObjectId
        if (!id) return
        dispatch({ type: 'INSPECT_OBJECT', payload: { id } })
        e.preventDefault()
        return
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey && matchesControl(e.code, 'picture-next')) {
        dispatch({ type: 'NEXT_SLIDE' })
        e.preventDefault()
        return
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && matchesControl(e.code, 'picture-prev')) {
        dispatch({ type: 'PREV_SLIDE' })
        e.preventDefault()
        return
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && key === 'n' && (can.enterFocuses || input.inputState === 'agent-focus')) {
        dispatch({ type: e.shiftKey ? 'PREV_AGENT_WINDOW' : 'NEXT_AGENT_WINDOW' })
        e.preventDefault()
        return
      }

      // Block ALL edit shortcuts when the world is read-only
      if (isPlayModeActive()) return

      // ░▒▓ Ctrl+Z / Ctrl+Shift+Z — Undo/Redo via EventBus ▓▒░
      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault()
        dispatch(e.shiftKey ? { type: 'REDO' } : { type: 'UNDO' })
        return
      }
      if ((e.ctrlKey || e.metaKey) && key === 'y') {
        e.preventDefault()
        dispatch({ type: 'REDO' })
        return
      }

      // ░▒▓ Ctrl+C — copy (requires clipboardShortcuts capability) ▓▒░
      if ((e.ctrlKey || e.metaKey) && key === 'c' && can.clipboardShortcuts) {
        const state = useOasisStore.getState()
        const id = state.selectedObjectId
        if (!id) return
        const objPos = state.transforms[id]?.position || [0, 0, 0]
        const catalog = state.placedCatalogAssets.find(a => a.id === id)
        if (catalog) {
          _clipboard = {
            type: catalog.videoUrl ? 'video' : catalog.imageUrl ? 'image' : 'catalog',
            catalogId: catalog.catalogId,
            name: catalog.name,
            path: catalog.glbPath,
            defaultScale: catalog.scale,
            imageUrl: catalog.imageUrl,
            videoUrl: catalog.videoUrl,
            imageFrameStyle: catalog.imageFrameStyle,
            imageFrameThickness: catalog.imageFrameThickness,
            mediaOpacity: catalog.mediaOpacity,
            imageSelfLit: catalog.imageSelfLit,
          }
          spawnCopyToast(catalog.position || objPos as [number, number, number])
          e.preventDefault()
          return
        }
        const crafted = state.craftedScenes.find(s => s.id === id)
        if (crafted) {
          _clipboard = { type: 'crafted', name: crafted.name, sceneId: crafted.id }
          spawnCopyToast(crafted.position || objPos as [number, number, number])
          e.preventDefault()
          return
        }
        const conjuredAsset = state.conjuredAssets.find(a => a.id === id && a.glbPath)
        if (conjuredAsset) {
          _clipboard = { type: 'catalog', catalogId: conjuredAsset.id, name: conjuredAsset.displayName || conjuredAsset.prompt, path: conjuredAsset.glbPath!, defaultScale: 1 }
          spawnCopyToast(conjuredAsset.position || objPos as [number, number, number])
          e.preventDefault()
          return
        }
        return
      }
      // ░▒▓ Ctrl+V — paste (requires clipboardShortcuts capability) ▓▒░
      if ((e.ctrlKey || e.metaKey) && key === 'v' && can.clipboardShortcuts) {
        if (!_clipboard) return
        e.preventDefault()
        dispatch({ type: 'ENTER_PLACEMENT', payload: { pending: { ..._clipboard } } })
        input.transition('placement')
        return
      }

      // Skip all other shortcuts if a modifier is held
      if (e.ctrlKey || e.metaKey || e.altKey) return

      // Transform mode: the handle keys of Settings > Controls (R / T / Y by default).
      if (oldHandles() && matchesControl(e.code, 'handle-move')) { if (can.transformShortcuts) setTransformMode('translate'); return }
      if (oldHandles() && matchesControl(e.code, 'handle-turn')) { if (can.transformShortcuts) setTransformMode('rotate'); return }
      if (oldHandles() && matchesControl(e.code, 'handle-scale')) { if (can.transformShortcuts) setTransformMode('scale'); return }
      // The delete key as Settings > Controls has it (Delete by default; Backspace always); a Delete rebound away does nothing here.
      const deleteKey = matchesControl(e.code, 'delete') ? 'delete' : key === 'delete' ? '' : key
      switch (deleteKey) {

        // ░▒▓ Delete/Backspace — remove selected object via EventBus ▓▒░
        case 'delete':
        case 'backspace': {
          if (!can.deleteShortcut) break
          // Guard: block delete when user is typing in an input/textarea/contentEditable
          if (isTyping) break
          const id = useOasisStore.getState().selectedObjectId
          if (!id) break
          dispatch({ type: 'DELETE_OBJECT', payload: { id } })
          e.preventDefault()
          break
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [setTransformMode])

  return null
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORLD LOADER HOOK — ensures world state is loaded, then syncs conjure
// metadata only when the active world or an active job actually needs it.
// ═══════════════════════════════════════════════════════════════════════════════

const CONJURE_POLL_MS = 5000
const TERMINAL_CONJURE_STATES = ['ready', 'failed']

function shouldEagerLoadConjureRegistry(): boolean {
  if (process.env.NEXT_PUBLIC_OASIS_EAGER_CONJURE_REGISTRY === '1') return true
  if (typeof window === 'undefined') return false
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.get('conjureRegistry') === '1') return true
    return window.localStorage.getItem('oasis-eager-conjure-registry') === '1'
  } catch {
    return false
  }
}

async function loadConjureRegistry(setConjuredAssets: (assets: ConjuredAsset[]) => void): Promise<void> {
  const res = await fetch(`${OASIS_BASE}/api/conjure`)
  const data = await res.json()
  const assets = Array.isArray(data) ? data : data.assets
  if (Array.isArray(assets)) {
    setConjuredAssets(assets as ConjuredAsset[])
  }
}

export function useWorldLoader() {
  const initWorlds = useOasisStore(s => s.initWorlds)
  const setConjuredAssets = useOasisStore(s => s.setConjuredAssets)
  const worldConjuredAssetIds = useOasisStore(s => s.worldConjuredAssetIds)
  const hasActiveConjureJobs = useOasisStore(s => s.conjuredAssets.some(asset => !TERMINAL_CONJURE_STATES.includes(asset.status)))
  const needsAutoPipelineChildDiscovery = useOasisStore(s => {
    const worldIds = new Set(worldConjuredAssetIds)
    return s.conjuredAssets.some(asset => {
      if (!worldIds.has(asset.id)) return false
      if (!asset.autoRig && !asset.autoAnimate) return false
      return !s.conjuredAssets.some(child => child.sourceAssetId === asset.id)
    })
  })
  const worldConjuredAssetIdsKey = worldConjuredAssetIds.join('|')
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const discoveryTickRef = useRef(0)

  // ░▒▓ Initial world hydration ▓▒░
  useEffect(() => {
    initWorlds()
  }, [initWorlds])

  useEffect(() => {
    if (worldConjuredAssetIds.length === 0 && !shouldEagerLoadConjureRegistry()) return
    let cancelled = false
    loadConjureRegistry(assets => {
      if (!cancelled) setConjuredAssets(assets)
    })
      .catch(err => console.error('[World] Failed to load conjured assets:', err))
    return () => { cancelled = true }
  }, [setConjuredAssets, worldConjuredAssetIds.length, worldConjuredAssetIdsKey])

  useEffect(() => {
    const handleDemand = () => {
      void loadConjureRegistry(setConjuredAssets)
        .catch(err => console.error('[World] Failed to load requested conjured assets:', err))
    }
    window.addEventListener('oasis:load-conjure-registry', handleDemand)
    return () => window.removeEventListener('oasis:load-conjure-registry', handleDemand)
  }, [setConjuredAssets])

  // ░▒▓ Poll active conjurations only while there is progress to follow ▓▒░
  // The interval reads from getState() directly, so it avoids dependency churn.
  useEffect(() => {
    if (!hasActiveConjureJobs && !needsAutoPipelineChildDiscovery && !shouldEagerLoadConjureRegistry()) return
    if (pollRef.current) return  // already polling (e.g. from Scene.tsx mount)

    pollRef.current = setInterval(async () => {
      const currentAssets = useOasisStore.getState().conjuredAssets

      // ░▒▓ Child discovery — find server-created rig/animate children not yet in store ▓▒░
      // Auto-rig pipeline creates child assets server-side. The poller only polls existing
      // store assets, so children would never appear without this discovery mechanism.
      // Runs every 3rd tick (~15s) to keep it cheap.
      discoveryTickRef.current++
      if (discoveryTickRef.current % 3 === 0) {
        try {
          const discoveryRes = await fetch(`${OASIS_BASE}/api/conjure`, { cache: 'no-store' })
          if (discoveryRes.ok) {
            const discoveryData = await discoveryRes.json()
            const serverAssets = Array.isArray(discoveryData) ? discoveryData : discoveryData.assets
            if (Array.isArray(serverAssets)) {
              const storeIds = new Set(currentAssets.map(a => a.id))
              const newChildren = serverAssets.filter((a: { id: string }) => !storeIds.has(a.id))
              if (newChildren.length > 0) {
                console.log(`[Forge:Poller] Discovered ${newChildren.length} new child asset(s): ${newChildren.map((a: { id: string }) => a.id).join(', ')}`)
                // Merge into store — spread current (preserves client positions) + append new
                useOasisStore.getState().setConjuredAssets([...currentAssets, ...newChildren])
                // ░▒▓ WORLD ISOLATION — only auto-place children whose PARENT is in this world ▓▒░
                // Without this, multi-tab scenarios auto-place children into whatever world
                // is active in EACH tab, causing assets to spawn in the wrong world.
                const currentWorldIds = useOasisStore.getState().worldConjuredAssetIds
                const newWorldIds = newChildren
                  .filter((a: { id: string; sourceAssetId?: string }) => {
                    if (currentWorldIds.includes(a.id)) return false  // already placed
                    // Only auto-place if parent is in this world (or if no parent, it's a root asset from this tab)
                    if (a.sourceAssetId) return currentWorldIds.includes(a.sourceAssetId)
                    return false  // root assets are placed by useConjure, not auto-discovery
                  })
                  .map((a: { id: string }) => a.id)
                if (newWorldIds.length > 0) {
                  useOasisStore.setState(state => ({
                    worldConjuredAssetIds: [...state.worldConjuredAssetIds, ...newWorldIds],
                  }))
                  // Offset children from origin so they don't stack on parent
                  for (let i = 0; i < newWorldIds.length; i++) {
                    const child = newChildren.find((a: { id: string }) => a.id === newWorldIds[i]) as { id: string; position?: [number, number, number] } | undefined
                    if (child?.position) {
                      dispatch({ type: 'SET_OBJECT_TRANSFORM', payload: { id: newWorldIds[i], transform: {
                        position: [child.position[0] + (i + 1) * 2, child.position[1], child.position[2]],
                      } } })
                    }
                  }
                  setTimeout(() => dispatch({ type: 'SAVE_WORLD' }), 200)
                  console.log(`[Forge:Poller] Auto-placed ${newWorldIds.length} child(ren) in world`)
                }
              }
            }
          }
        } catch { /* discovery is best-effort — don't break the poller */ }
      }

      const active = currentAssets.filter(a => !TERMINAL_CONJURE_STATES.includes(a.status))

      if (active.length === 0) return

      for (const asset of active) {
        try {
          const res = await fetch(`${OASIS_BASE}/api/conjure/${asset.id}`, {
            cache: 'no-store',  // ░▒▓ Never cache — we need real-time progress ▓▒░
          })
          if (!res.ok) {
            console.warn(`[Forge:Poller] ${asset.id} returned ${res.status}`)
            continue
          }
          const data = await res.json()
          if (data.asset) {
            // ░▒▓ Diagnostic: log progress updates so we can trace the wire ▓▒░
            const prev = useOasisStore.getState().conjuredAssets.find(a => a.id === asset.id)
            if (prev && data.asset.progress !== prev.progress) {
              console.log(`[Forge:Poller] ${asset.id} progress: ${prev.progress}% → ${data.asset.progress}%`)
            }
            // ░▒▓ Strip transform fields — position/scale/rotation are client-owned ▓▒░
            // Server sets random positions; poller must NOT overwrite client placement
            const { position: _p, scale: _s, rotation: _r, ...safeUpdates } = data.asset
            // ░▒▓ Diagnostic: log when asset transitions to ready with glbPath ▓▒░
            if (data.asset.status === 'ready' && data.asset.glbPath && asset.status !== 'ready') {
              console.log(`[Forge:Poller] ${asset.id} READY — glbPath: ${data.asset.glbPath}`)
            }
            dispatch({ type: 'UPDATE_CONJURED_ASSET', payload: { id: asset.id, updates: safeUpdates } })
          }
        } catch (err) {
          console.warn(`[Forge:Poller] fetch failed for ${asset.id}:`, err)
        }
      }
    }, CONJURE_POLL_MS)

    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current)
        pollRef.current = null
      }
    }
  }, [hasActiveConjureJobs, needsAutoPipelineChildDiscovery])
}

// ═══════════════════════════════════════════════════════════════════════════════
// GHOST PREVIEW — Actual transparent model at cursor during placement mode
// ░▒▓ See exactly WHAT you're placing and WHERE it will land ▓▒░
//
// For catalog objects: loads GLB, renders with ghostly transparent materials
// For crafted/library: renders primitives with transparency
// Subtle ground ring underneath for spatial anchoring
// ═══════════════════════════════════════════════════════════════════════════════

const GHOST_OPACITY = 0.35
const NOOP_RAYCAST_GHOST = () => {}

/** ░▒▓ Ghost GLB — loads model, makes every material transparent ▓▒░ */
function GhostGLB({ path, scale }: { path: string; scale: number }) {
  const { scene } = useGLTF(path)

  const ghostScene = useMemo(() => {
    const clone = scene.clone()
    clone.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.raycast = NOOP_RAYCAST_GHOST
        const isMulti = Array.isArray(child.material)
        const mats = isMulti ? child.material : [child.material]
        const ghostMats = mats.map((mat: THREE.Material) => {
          if (!mat) return mat
          const ghost = mat.clone()
          ghost.transparent = true
          ghost.opacity = GHOST_OPACITY
          ghost.depthWrite = false
          // Enable vertex colors for Kenney-style models
          if (child.geometry.attributes.color && 'vertexColors' in ghost) {
            ghost.vertexColors = true
          }
          return ghost
        })
        // Preserve original material shape — single or array
        child.material = isMulti ? ghostMats : ghostMats[0]
      }
    })
    return clone
  }, [scene])

  // Dispose cloned materials on unmount (NOT geometries — those are shared via useGLTF cache)
  useEffect(() => {
    return () => {
      ghostScene.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const mats = Array.isArray(child.material) ? child.material : [child.material]
          mats.forEach(m => m?.dispose())
        }
      })
    }
  }, [ghostScene])

  return <primitive object={ghostScene} scale={scale} />
}

/** ░▒▓ Ghost crafted scene — primitives rendered transparent ▓▒░ */
function GhostCraftedScene({ sceneId }: { sceneId: string }) {
  const found = useOasisStore(s => placementScene(s, sceneId))
  if (!found) return null
  return (
    <group>
      {found.objects.map((prim, i) => (
        <mesh
          key={`ghost-${i}`}
          position={prim.position}
          rotation={prim.rotation || [0, 0, 0]}
          scale={prim.scale}
        >
          <PrimitiveGeometry type={prim.type} />
          <meshStandardMaterial
            color={prim.color}
            metalness={prim.metalness ?? 0}
            roughness={prim.roughness ?? 0.7}
            transparent
            opacity={GHOST_OPACITY}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  )
}

/** ░▒▓ Subtle ground ring — spatial anchor beneath the ghost ▓▒░ */
function GhostSpatialWebObject({ object }: { object: NonNullable<PlacementPending['spatialWebObject']> }) {
  const accent = object.accentColor || '#22d3ee'
  const width = object.width ?? (object.type === 'button' ? 2.2 : 2.6)
  const height = object.height ?? (object.type === 'output' || object.type === 'text' ? 1.05 : 0.82)
  const y = object.position?.[1] ?? 1.15
  return (
    <group position={[0, y, 0]}>
      <mesh>
        <boxGeometry args={[width, height, 0.16]} />
        <meshStandardMaterial
          color={accent}
          emissive={accent}
          emissiveIntensity={0.45}
          transparent
          opacity={GHOST_OPACITY}
          depthWrite={false}
        />
      </mesh>
      {object.type === 'slider' && (
        <mesh position={[0, -height * 0.23, 0.14]}>
          <boxGeometry args={[width * 0.72, 0.08, 0.08]} />
          <meshBasicMaterial color={accent} transparent opacity={0.55} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
}

/** ░▒▓ GHOST PREVIEW — composites model + ground ring at cursor ▓▒░ */
function GhostPreview({ root, pending }: {
  root: React.Ref<THREE.Group>
  pending: PlacementPending
}) {
  // Soft light colours, in the summoning circle's family (never the old hard orange).
  const color = pending.type === 'catalog' ? '#fde68a'
    : pending.type === 'library' || pending.type === 'crafted' ? '#7dd3fc'
    : pending.type === 'image' ? '#f9a8d4'
    : pending.type === 'spatialWeb' ? pending.spatialWebObject?.accentColor || '#22d3ee'
    : '#5eead4'

  return (
    <group ref={root} visible={false} userData={{ placementGhost: true }}>
      {/* The target on the ground (PlacementReticle.tsx); with nothing else to show where it will stand, a small diamond over it. */}
      <PlacementReticle color={color} marker={!pending.path && !pending.sceneId && !pending.spatialWebObject} />

      {/* Catalog / conjured → GLB ghost */}
      {pending.path === SUMMONING_CIRCLE_PATH && <group scale={pending.defaultScale || 1}><SummoningCircle floor={false} /></group>}
      {pending.path && !isProceduralPath(pending.path) && (
        <ModelLoadBoundary path={pending.path}>
          <Suspense fallback={<PlaceholderBox />}>
            <GhostGLB path={pending.path} scale={pending.defaultScale || 1} />
          </Suspense>
        </ModelLoadBoundary>
      )}

      {/* Library / crafted → primitive ghost */}
      {pending.sceneId && !pending.path && (
        <GhostCraftedScene sceneId={pending.sceneId} />
      )}

      {pending.spatialWebObject && !pending.path && !pending.sceneId && (
        <GhostSpatialWebObject object={pending.spatialWebObject} />
      )}

    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// PLACEMENT OVERLAY — One surface query for the preview and the final click
// ═══════════════════════════════════════════════════════════════════════════════

function PlacementOverlay() {
  const placementPending = useOasisStore(s => s.placementPending)
  const placeCatalogAssetAt = useOasisStore(s => s.placeCatalogAssetAt)
  const placeImageAt = useOasisStore(s => s.placeImageAt)
  const placeVideoAt = useOasisStore(s => s.placeVideoAt)
  const placeLibrarySceneAt = useOasisStore(s => s.placeLibrarySceneAt)
  const placePortalGateAt = useOasisStore(s => s.placePortalGateAt)
  const placeLightAt = useOasisStore(s => s.placeLightAt)
  const placeSpatialWebObjectAt = useOasisStore(s => s.placeSpatialWebObjectAt)
  const cancelPlacement = useOasisStore(s => s.cancelPlacement)
  const camera = useThree(s => s.camera)
  const scene = useThree(s => s.scene)
  const canvas = useThree(s => s.gl.domElement)
  const surfaceRay = useMemo(() => new PlacementRaycaster(), [])
  const cursorNdc = useMemo(() => new THREE.Vector2(), [])
  const pointer = useRef<{ clientX: number; clientY: number } | null>(null)
  const lastPreview = useMemo(() => ({ ray: new THREE.Ray(), at: -Infinity }), [])
  const ghost = useRef<THREE.Group>(null)

  const placeAtPosition = useCallback((pos: [number, number, number]) => {
    if (!placementPending || useOasisStore.getState().placementPending !== placementPending) return
    if (isSizing(placementPending)) return // a picture or video still reading its shape: its size is not final (a few hundred ms, 3 s at most)

    if (placementPending.type === 'catalog' && placementPending.catalogId && placementPending.path) {
      const placedId = placeCatalogAssetAt(placementPending.catalogId, placementPending.name, placementPending.path, placementPending.defaultScale || 1, pos, placementPending.audioUrl)
      // This visitor's own placement is done (three spells counts its random object by it, not by what a peer adds).
      if (placedId) window.dispatchEvent(new CustomEvent('oasis:own-placed', { detail: { catalogId: placementPending.catalogId, spellToken: placementPending.spellToken ?? null } }))
      if (placementPending.audioUrl && placedId) {
        useOasisStore.getState().setObjectBehavior(placedId, {
          audioUrl: placementPending.audioUrl,
          audioLoop: true,
          audioMuted: false,
          audioState: 'playing',
        })
      }
    } else if (placementPending.type === 'conjured' && placementPending.path) {
      // ░▒▓ Conjured multi-placement — uses catalog placement system with conjured GLB path ▓▒░
      const conjId = `conjured-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      placeCatalogAssetAt(conjId, placementPending.name, placementPending.path, placementPending.defaultScale || 1, pos)
    } else if (placementPending.type === 'image' && placementPending.imageUrl) {
      placeImageAt(
        placementPending.name, placementPending.imageUrl, pos, placementPending.imageFrameStyle,
        placementPending.imageFrameThickness, placementPending.mediaOpacity, placementPending.imagePlacement,
        false, placementPending.imageSelfLit,
      )
    } else if (placementPending.type === 'video' && placementPending.videoUrl) {
      placeVideoAt(placementPending.name, placementPending.videoUrl, pos, placementPending.imageFrameStyle, placementPending.imageFrameThickness, placementPending.mediaOpacity, placementPending.imagePlacement)
    } else if ((placementPending.type === 'library' || placementPending.type === 'crafted') && placementPending.sceneId) {
      placeLibrarySceneAt(placementPending.sceneId, pos)
    } else if (placementPending.type === 'portal' && placementPending.portalVariant && placementPending.portalNewWorld) {
      void placePortalToNewWorld({ variant: placementPending.portalVariant, world: placementPending.portalNewWorld, position: pos })
    } else if (placementPending.type === 'portal' && placementPending.portalVariant) {
      placePortalGateAt({
        variant: placementPending.portalVariant,
        action: placementPending.portalAction,
        targetWorldId: placementPending.portalTargetWorldId,
        targetWorldName: placementPending.portalTargetWorldName,
        direction: placementPending.portalDirection || 'two-way',
        position: pos,
      })
    } else if (placementPending.type === 'light' && placementPending.lightType) {
      // Raise y slightly off the ground so the light isn't flush with the plane
      placeLightAt(placementPending.lightType, [pos[0], pos[1] + 3, pos[2]])
    } else if (placementPending.type === 'spatialWeb' && placementPending.spatialWebObject) {
      placeSpatialWebObjectAt(placementPending.spatialWebObject, pos)
    } else if (placementPending.type === 'agent' && placementPending.agentType) {
      // ░▒▓ Agent window placement — create 3D interactive panel ▓▒░
      const isHermesAgent = placementPending.agentType === 'hermes'
      const isGeminiAgent = placementPending.agentType === 'gemini'
      const isRealtimeAgent = placementPending.agentType === 'realtime'
      const isNpcAgent = placementPending.agentType === 'npc'
      const isOpenclawAgent = placementPending.agentType === 'openclaw'
      const defaultWindowScale = 0.15
      const defaultWindowSize = placementPending.agentType === 'anorak-pro'
        ? { width: 960, height: 720 }
        : placementPending.agentType === 'browser'
          ? { width: 1280, height: 820 }
          : isNpcAgent
            ? { width: 470, height: 720 }
          : isOpenclawAgent
            ? { width: 750, height: 850 }
          : isGeminiAgent
            ? { width: DEFAULT_GEMINI_AGENT_WINDOW_WIDTH, height: DEFAULT_GEMINI_AGENT_WINDOW_HEIGHT }
          : isRealtimeAgent
            ? { width: 700, height: 800 }
            : { width: 800, height: 600 }
      const defaultWindowWorldHeight = defaultWindowSize.height * (8 / 400)
      const browserDefaults = placementPending.agentType === 'browser'
        ? {
            browserSurfaceMode: placementPending.agentBrowserSurfaceMode || ('live-browser' as const),
            surfaceUrl: placementPending.agentSurfaceUrl || '',
          }
        : {}
      const agentWindow = {
        id: `agent-${placementPending.agentType}-${Date.now()}`,
        agentType: placementPending.agentType as import('../../store/oasisStore').AgentWindowType,
        // ─═̷─ Default agent-window vertical anchor. Was 1.0m of ground
        // clearance + the half-window-height; that placed the bottom of the
        // panel comically high (~chest-level for a TPS avatar). 0.5m feels
        // human-scale: panel bottom sits about waist-high. ─═̷─
        position: agentWindowCentreAt(pos, defaultWindowWorldHeight * defaultWindowScale),
        rotation: [0, 0, 0] as [number, number, number],
        scale: defaultWindowScale,
        width: defaultWindowSize.width,
        height: defaultWindowSize.height,
        sessionId: placementPending.agentSessionId,
        npcId: placementPending.npcId,
        label: placementPending.name,
        renderMode: placementPending.agentRenderMode,
        frameStyle: placementPending.agentFrameStyle || (placementPending.agentType === 'browser' ? 'baroque' : isOpenclawAgent ? 'void' : isGeminiAgent ? DEFAULT_GEMINI_AGENT_FRAME_STYLE : isRealtimeAgent ? 'void' : isHermesAgent || isNpcAgent ? 'fire' : undefined),
        frameThickness: placementPending.agentFrameThickness ?? (placementPending.agentType === 'browser' ? 7 : isOpenclawAgent ? 7 : isGeminiAgent ? DEFAULT_GEMINI_AGENT_FRAME_THICKNESS : isRealtimeAgent ? 8 : isHermesAgent || isNpcAgent ? 6 : undefined),
        ...browserDefaults,
      }
      dispatch({
        type: 'ADD_AGENT_WINDOW',
        payload: {
          agentType: agentWindow.agentType,
          position: agentWindow.position,
          sessionId: agentWindow.sessionId,
          npcId: agentWindow.npcId,
          label: agentWindow.label,
          renderMode: agentWindow.renderMode,
          width: agentWindow.width,
          height: agentWindow.height,
          scale: agentWindow.scale,
          frameStyle: agentWindow.frameStyle,
          frameThickness: agentWindow.frameThickness,
          browserSurfaceMode: agentWindow.browserSurfaceMode,
          surfaceUrl: agentWindow.surfaceUrl,
        },
      })
    } else {
      cancelPlacement()
    }
  }, [placementPending, placeCatalogAssetAt, placeImageAt, placeLightAt, placePortalGateAt, placeSpatialWebObjectAt, placeVideoAt, placeLibrarySceneAt, cancelPlacement])

  const aim = useCallback((cursor: { clientX: number; clientY: number } | null) => {
    if (cursor && !useInputManager.getState().pointerLocked && !isProbablyMobileDevice()) {
      const { x, y } = ndcFromEvent(cursor, canvas.getBoundingClientRect())
      cursorNdc.set(x, y)
    } else {
      cursorNdc.set(0, 0)
    }
    surfaceRay.setFromCamera(cursorNdc, camera)
  }, [camera, canvas, cursorNdc, surfaceRay])

  // Track the cursor even when a foreground object stops R3F propagation.
  useEffect(() => {
    if (!placementPending) return
    const clear = () => { pointer.current = null }
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || useInputManager.getState().pointerLocked) return
      pointer.current = { clientX: event.clientX, clientY: event.clientY }
    }
    lastPreview.at = -Infinity
    canvas.addEventListener('pointermove', move, true)
    canvas.addEventListener('pointerleave', clear)
    canvas.addEventListener('pointercancel', clear)
    document.addEventListener('pointerlockchange', clear)
    return () => {
      clear()
      canvas.removeEventListener('pointermove', move, true)
      canvas.removeEventListener('pointerleave', clear)
      canvas.removeEventListener('pointercancel', clear)
      document.removeEventListener('pointerlockchange', clear)
    }
  }, [canvas, placementPending, lastPreview])

  useEffect(() => {
    if (!placementPending) return
    const commit = (cursor: MouseEvent | null) => {
      aim(cursor)
      placeAtPosition(placementPointOnRay(surfaceRay, scene))
    }
    const unbind = bindPlacementClicks(canvas, commit, cancelPlacement)
    const onPlaceAtCrosshair = () => commit(null)
    window.addEventListener('oasis:place-at-crosshair', onPlaceAtCrosshair)
    return () => {
      unbind()
      window.removeEventListener('oasis:place-at-crosshair', onPlaceAtCrosshair)
    }
  }, [aim, canvas, scene, surfaceRay, placeAtPosition, placementPending, cancelPlacement])

  // Sample the latest pointer and camera once per frame. A stationary ray still
  // checks occasionally for a model finishing its load under the cursor.
  useFrame(() => {
    if (!placementPending || !ghost.current) return
    aim(pointer.current)
    const now = performance.now()
    if (now - lastPreview.at < 250 && lastPreview.ray.equals(surfaceRay.ray)) return
    lastPreview.ray.copy(surfaceRay.ray)
    lastPreview.at = now
    ghost.current.position.set(...placementPointOnRay(surfaceRay, scene))
    ghost.current.visible = true
  })

  if (!placementPending) return null
  const phone = isProbablyMobileDevice()

  return (
    <>
      {/* Ghost preview at cursor — actual transparent model */}
      <GhostPreview root={ghost} pending={placementPending} />

      {/* Placement mode HUD. A phone has neither key nor right button, and its own bar at the top (PhonePlacementBar). */}
      {!phone && <Html zIndexRange={WORLD_Z_RANGE} position={[0, 3, 0]} center style={{ pointerEvents: 'none' }}>
        <div className="text-[11px] font-mono text-yellow-400/80 bg-black/70 px-3 py-1 rounded whitespace-nowrap select-none animate-pulse">
          Click to place {placementPending.name} | ESC or R-click to cancel
        </div>
      </Html>}
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// CONJURE PREVIEW — demo a conjure spell without actually conjuring
// ─═̷─═̷─👁─═̷─═̷─ Auto-cycles progress 0→100 over 6 seconds then clears
// ═══════════════════════════════════════════════════════════════════════════════

function ConjurePreviewEffect() {
  const conjurePreview = useOasisStore(s => s.conjurePreview)
  const clearConjurePreview = useOasisStore(s => s.clearConjurePreview)
  const [progress, setProgress] = useState(0)
  const startRef = useRef(0)
  // Resolve 'random' ONCE per preview start — same issue as CraftingInProgressVFX.
  // Inline Math.random() re-rolls on every RAF-driven re-render → cycling glitch.
  const resolvedPreviewRef = useRef<Exclude<ConjureVfxType, 'random'>>('realitystorm')

  useEffect(() => {
    if (!conjurePreview) { setProgress(0); return }
    startRef.current = performance.now()
    resolvedPreviewRef.current = conjurePreview.type === 'random'
      ? CONJURE_VFX_LIST[Math.floor(Math.random() * CONJURE_VFX_LIST.length)]
      : conjurePreview.type
    const PREVIEW_DURATION = 6000 // 6 seconds to show full cycle
    let rafId: number

    const tick = () => {
      const elapsed = performance.now() - startRef.current
      const p = Math.min(100, (elapsed / PREVIEW_DURATION) * 100)
      setProgress(p)
      if (p >= 100) {
        clearConjurePreview()
      } else {
        rafId = requestAnimationFrame(tick)
      }
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [conjurePreview, clearConjurePreview])

  if (!conjurePreview) return null

  return (
    <ConjureVFX
      position={[0, 0, 0]}
      prompt="preview spell demonstration"
      progress={progress}
      vfxType={resolvedPreviewRef.current}
    />
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// CRAFTING VFX — Plays at origin while LLM weaves JSON primitives from tokens
// ░▒▓ Reuses the conjure VFX system — crafting is just conjuring in a lower key ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

function CraftingInProgressVFX() {
  const craftingInProgress = useOasisStore(s => s.craftingInProgress)
  const craftingPrompt = useOasisStore(s => s.craftingPrompt)
  const craftingPosition = useOasisStore(s => s.craftingPosition)
  const conjureVfxType = useOasisStore(s => s.conjureVfxType)
  const allConjuredAssets = useOasisStore(s => s.conjuredAssets)
  const [progress, setProgress] = useState(0)
  const startRef = useRef(0)
  // ░▒▓ RANDOM — resolved ONCE per craft start, stored in ref.
  // Without this, re-renders (60fps from progress tick) would re-pick a new random
  // type every frame, causing the infamous 50ms VFX cycling glitch.
  const resolvedVfxRef = useRef<Exclude<ConjureVfxType, 'random'>>('realitystorm')

  useEffect(() => {
    if (!craftingInProgress) { setProgress(0); return }
    startRef.current = performance.now()
    // Resolve random VFX once at craft start — stable for the entire craft duration
    resolvedVfxRef.current = conjureVfxType === 'random'
      ? CONJURE_VFX_LIST[Math.floor(Math.random() * CONJURE_VFX_LIST.length)]
      : conjureVfxType
    let rafId: number
    const tick = () => {
      // Asymptotic progress — never reaches 100, slows as it approaches
      const elapsed = (performance.now() - startRef.current) / 1000
      const p = Math.min(95, 100 * (1 - Math.exp(-elapsed / 8)))
      setProgress(p)
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [craftingInProgress, conjureVfxType])

  if (!craftingInProgress) return null

  // Where the craft is being made (the owner, 1 Dec: "the conjuration effect was 10 metres away in the middle of the
  // world"). Only a craft started without a place falls back to the old spot beside the origin.
  const activeConjures = allConjuredAssets.filter(a => !['ready', 'failed'].includes(a.status)).length
  const craftX = activeConjures * 4 + (activeConjures > 0 ? 4 : 0)  // offset past all active conjurations

  return (
    <ConjureVFX
      position={craftingPosition ?? [craftX, 0, 0]}
      prompt={craftingPrompt || 'crafting...'}
      progress={progress}
      vfxType={resolvedVfxRef.current}
    />
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// LIGHT HELPER ORB — Visual representation of a placed light source
// ─═̷─═̷─💡─═̷─═̷─ Click to select, drag to move. The orb IS the light. ─═̷─═̷─💡─═̷─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

const LIGHT_TYPE_EMOJI: Record<string, string> = {
  point: '💡', spot: '🔦', directional: '☀️', ambient: '🌤️', hemisphere: '🌗',
}

function renderLightIntensity(light: WorldLight): number {
  return Math.min(light.intensity, LIGHT_INTENSITY_MAX[light.type] ?? light.intensity)
}

function LightHelperOrb({ light, suppressEmission = false }: { light: WorldLight; suppressEmission?: boolean }) {
  const orbRef = useRef<THREE.Mesh>(null)
  const ringRef = useRef<THREE.Mesh>(null)
  const [hovered, setHovered] = useState(false)
  // The orb, ring and cone are a builder's handle. The spell in hand is the mode (the owner, 29 Nov): with a
  // combat spell armed, or in a world one can only visit, nobody is building, so only the light is drawn.
  const isFormWorld = useOasisStore(s => isGoogleFormWorldObjects(s.spatialWebObjects))
  const { worldReadOnly } = useContext(SettingsContext)
  const building = !worldReadOnly && !isFormWorld
  // A helper removed under the pointer gets no pointer-out: without this its label would come back with it.
  useEffect(() => { if (!building) setHovered(false) }, [building])

  // ░▒▓ Subtle pulse animation — light orbs breathe ▓▒░
  useFrame((_, delta) => {
    if (ringRef.current) {
      ringRef.current.rotation.z += delta * 0.5
    }
  })

  if (light.visible === false) return null

  const orbSize = light.type === 'directional' ? 0.4 : light.type === 'ambient' || light.type === 'hemisphere' ? 0.5 : 0.3
  const intensity = renderLightIntensity(light)

  return (
    <group
      onPointerOver={(e) => {
        e.stopPropagation()
        if (useInputManager.getState().pointerLocked) return
        setHovered(true)
      }}
      onPointerOut={(e) => {
        e.stopPropagation()
        if (useInputManager.getState().pointerLocked) return
        setHovered(false)
      }}
    >
      {/* The actual Three.js light — Quest Lite keeps the builder handle while skipping point/spot illumination */}
      {!suppressEmission && light.type === 'point' && (
        <pointLight color={light.color} intensity={intensity} />
      )}
      {!suppressEmission && light.type === 'spot' && (() => {
        const tgt = light.target || [0, -1, 0]
        // Target in LOCAL space (group already positioned at light.position)
        return (
          <spotLight
            ref={(spot: THREE.SpotLight | null) => {
              if (spot) {
                spot.target.position.set(tgt[0] * 10, tgt[1] * 10, tgt[2] * 10)
                if (!spot.target.parent) spot.parent?.add(spot.target)
              }
            }}
            color={light.color}
            intensity={intensity}
            angle={(light.angle || 45) * Math.PI / 180}
            penumbra={0.5}
          />
        )
      })()}
      {light.type === 'directional' && (
        <directionalLight color={light.color} intensity={intensity} />
      )}
      {light.type === 'ambient' && (
        <ambientLight color={light.color} intensity={intensity} />
      )}
      {light.type === 'hemisphere' && (
        <hemisphereLight args={[light.color, light.groundColor || '#3a5f0b', intensity]} />
      )}

      {/* Visual helper — cone for spot (shows direction), sphere for others */}
      {!building ? null : light.type === 'spot' ? (() => {
        // Cone points along -Y by default. We need to rotate it to face the target direction.
        const tgt = light.target || [0, -1, 0]
        const dir = new THREE.Vector3(tgt[0], tgt[1], tgt[2]).normalize()
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir)
        const euler = new THREE.Euler().setFromQuaternion(q)
        const halfAngle = ((light.angle || 45) * Math.PI / 180) / 2
        const coneHeight = 2.0
        const coneRadius = Math.tan(halfAngle) * coneHeight
        return (
          <group rotation={[euler.x, euler.y, euler.z]}>
            {/* Wireframe cone showing beam direction + angle */}
            <mesh position={[0, -coneHeight / 2, 0]}>
              <coneGeometry args={[coneRadius, coneHeight, 16, 1, true]} />
              <meshBasicMaterial color={light.color} wireframe transparent opacity={0.5} />
            </mesh>
            {/* Solid tip orb */}
            <mesh ref={orbRef}>
              <sphereGeometry args={[0.15, 8, 8]} />
              <meshBasicMaterial color={light.color} />
            </mesh>
          </group>
        )
      })() : (
        <>
          <mesh ref={orbRef}>
            <sphereGeometry args={[orbSize, 16, 16]} />
            <meshBasicMaterial color={light.color} transparent opacity={0.7} />
          </mesh>
          {/* Glow ring */}
          <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
            <ringGeometry args={[orbSize * 1.3, orbSize * 1.6, 32]} />
            <meshBasicMaterial color={light.color} transparent opacity={0.25} side={THREE.DoubleSide} />
          </mesh>
        </>
      )}
      {/* Light type label — hover-only, styled to match Forge aesthetic */}
      {building && hovered && (
        <Html zIndexRange={WORLD_Z_RANGE} position={[0, orbSize + 0.4, 0]} center style={{ pointerEvents: 'none' }}>
          <div
            className="text-[10px] font-mono px-2 py-1 rounded-md whitespace-nowrap select-none"
            style={{
              background: 'rgba(8, 8, 12, 0.88)',
              border: '1px solid rgba(250, 204, 21, 0.15)',
              backdropFilter: 'blur(8px)',
            }}
          >
            <span className="text-yellow-300">{LIGHT_TYPE_EMOJI[light.type]} {light.type}</span>
            <span className="text-gray-400 ml-1">int {intensity.toFixed(1)}</span>
          </div>
        </Html>
      )}
    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORLD OBJECTS RENDERER — The shared soul of placed objects
// ─═̷─═̷─🌍─═̷─═̷─ Renders ALL Zustand-tracked objects: conjured, crafted, catalog
// + PlacementOverlay for click-to-place + PlacementVFX for spell effects
// Used by any realm that wants to show the user's placed creations
// ═══════════════════════════════════════════════════════════════════════════════

/** The owner's world "Mindcraft" of 29 March: the only world the old 3D mission map (MindcraftWorld) shows in. */
const OLD_MINDCRAFT_MAP_WORLD_ID = 'world-1774823035369-jjqw'

export function WorldObjectsRenderer(_props: { kick?: number } = {}) {
  const allConjuredAssets = useOasisStore(s => s.conjuredAssets)
  const worldConjuredAssetIds = useOasisStore(s => s.worldConjuredAssetIds)
  const craftedScenes = useOasisStore(s => s.craftedScenes)
  const removeCraftedScene = useOasisStore(s => s.removeCraftedScene)
  const conjureVfxType = useOasisStore(s => s.conjureVfxType)
  const selectedObjectId = useOasisStore(s => s.selectedObjectId)
  const selectObject = useOasisStore(s => s.selectObject)
  const transformMode = useOasisStore(s => s.transformMode)
  const setObjectTransform = useOasisStore(s => s.setObjectTransform)
  const transforms = useOasisStore(s => s.transforms)
  const behaviors = useOasisStore(s => s.behaviors)
  const placedCatalogAssets = useOasisStore(s => s.placedCatalogAssets)
  const catalogAssets = useMemo(() => placedCatalogAssets.filter(asset => !isRetiredSpeakerStation(asset) && asset.id !== 'studio-art-shorts'), [placedCatalogAssets])
  const hiddenByResults = useMemo(() => studioPicturesHidden(catalogAssets.map(a => a.id)), [catalogAssets])
  const portalGates = useOasisStore(s => s.portalGates)
  const spatialWebObjects = useOasisStore(s => s.spatialWebObjects)
  const text3dObjects = useOasisStore(s => s.text3dObjects)
  const worldLights = useOasisStore(s => s.worldLights)
  const spawnPlacementVfx = useOasisStore(s => s.spawnPlacementVfx)
  const spawnMarchOrderVfx = useOasisStore(s => s.spawnMarchOrderVfx)
  const hasAgentFocus = useOasisStore(s => !!s.focusedAgentWindowId)
  const placedAgentWindows = useOasisStore(s => s.placedAgentWindows)
  const placedAgentAvatars = useOasisStore(s => s.placedAgentAvatars)
  const [nearestSpatialWebObjectId, setNearestSpatialWebObjectId] = useState<string | null>(null)
  const [nearestObjectInteraction, setNearestObjectInteraction] = useState<ObjectInteractionCandidate | null>(null)
  const nearestSpatialWebObjectIdRef = useRef<string | null>(null)
  const nearestObjectInteractionKeyRef = useRef<string | null>(null)
  const spatialInteractionHintTickRef = useRef(0)

  const hosted = useIsHostedOasis()
  // Committed for this world, its objects loaded (a first load commits empty before they arrive): ForgeRealm stops
  // re-rendering us a few kicks after this has run (lib/forge/world-objects-ready.ts).
  const committedWorldId = useOasisStore(s => s.activeWorldId)
  const roomWorld = useOasisStore(s => s._worldFromRoom)
  const committedWorldReady = useOasisStore(s => s._worldReady)
  useEffect(() => { if (committedWorldReady) markWorldObjectsCommitted(committedWorldId) }, [committedWorldId, committedWorldReady])
  const shownWorldId = useOasisStore(s => s.isViewMode ? s.viewingWorldId : s.activeWorldId)
  const shownWorldThere = useOasisStore(worldIsThere)
  useEffect(() => shownWorldThere ? worldThingsMounted() : undefined, [shownWorldId, shownWorldThere])

  // Per-world filtering: only show conjured assets placed in THIS world
  const worldAssets = allConjuredAssets.filter(a => worldConjuredAssetIds.includes(a.id))
  const readyAssets = worldAssets.filter(a => a.status === 'ready' && a.glbPath)
  const activeAssets = worldAssets.filter(a => !['ready', 'failed'].includes(a.status))

  // ░▒▓ Track conjured asset status transitions → fire VFX on !ready→ready ▓▒░
  // Also preload GLBs when assets become ready — primes Three.js cache before
  // the component mounts, preventing 404 cache poisoning from Next.js static
  // file latency (the "invisible until F5" bug).
  const prevStatusRef = useRef<Record<string, string>>({})
  useEffect(() => {
    for (const asset of worldAssets) {
      const prev = prevStatusRef.current[asset.id]
      if (prev && prev !== 'ready' && asset.status === 'ready') {
        if (asset.position) spawnPlacementVfx(asset.position)
        // ░▒▓ Preload GLB — clear any cached 404, then prime the loader ▓▒░
        if (asset.glbPath) {
          const url = `${OASIS_BASE}${asset.glbPath}`
          useGLTF.clear(url)
          useGLTF.preload(url)
          console.log(`[Forge:Preload] ${asset.id} — primed useGLTF cache: ${url}`)
        }
      }
      prevStatusRef.current[asset.id] = asset.status
    }
  }, [worldAssets, spawnPlacementVfx])

  useFrame((_, delta) => {
    spatialInteractionHintTickRef.current += delta
    if (spatialInteractionHintTickRef.current < 0.15) return
    spatialInteractionHintTickRef.current = 0

    const actorPosition = getSpatialInteractionActorPosition()
    const nearest = findNearestSpatialWebObject(
      spatialWebObjects,
      actorPosition,
      transforms,
      SPATIAL_WEB_INTERACTION_RADIUS,
    )
    const nextId = nearest?.id || null
    if (nearestSpatialWebObjectIdRef.current !== nextId) {
      nearestSpatialWebObjectIdRef.current = nextId
      setNearestSpatialWebObjectId(nextId)
    }

    const nearestObject = findNearestObjectInteraction({
      actorPosition,
      behaviors,
      transforms,
      catalogPlacements: catalogAssets,
      craftedScenes,
      conjuredAssets: allConjuredAssets,
      worldConjuredAssetIds,
      portalGates,
      spatialWebObjects,
      text3dObjects,
      agentWindows: placedAgentWindows,
      agentAvatars: placedAgentAvatars,
      worldLights,
    })
    const nextObjectKey = nearestObject
      ? `${nearestObject.id}:${nearestObject.position.map(value => value.toFixed(2)).join(',')}`
      : null
    if (nearestObjectInteractionKeyRef.current !== nextObjectKey) {
      nearestObjectInteractionKeyRef.current = nextObjectKey
      setNearestObjectInteraction(nearestObject)
    }
  })

  // Persist transform changes to per-world localStorage
  const handleTransformChange = useCallback((id: string, position: [number, number, number], rotation: [number, number, number], scale: [number, number, number]) => {
    setObjectTransform(id, { position, rotation, scale })
  }, [setObjectTransform])

  // RTS move-to: right-click on ground sends selected object to position
  // ░▒▓ Only works for assets with walk/run animations — buildings stay put ▓▒░
  const setMoveTarget = useOasisStore(s => s.setMoveTarget)
  const paintMode = useOasisStore(s => s.paintMode)
  const placementPending = useOasisStore(s => s.placementPending)
  const objectMeshStats = useOasisStore(s => s.objectMeshStats)
  const objectInteractionHintPosition = useMemo(
    () => resolveInteractionHintPosition(nearestObjectInteraction, catalogAssets, objectMeshStats, transforms),
    [catalogAssets, nearestObjectInteraction, objectMeshStats, transforms],
  )
  const camera = useThree(s => s.camera)
  const scene = useThree(s => s.scene)
  const gl = useThree(s => s.gl)
  const crosshairRaycasterRef = useRef(new THREE.Raycaster())
  const crosshairPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0))
  const crosshairPointRef = useRef(new THREE.Vector3())
  const lastGroundMoveOrderAtRef = useRef(0)
  const walkableAvatarIds = useMemo(
    () => placedAgentAvatars
      .map(avatar => avatar.id)
      .filter(id => canReceiveMoveOrder(objectMeshStats[id])),
    [objectMeshStats, placedAgentAvatars],
  )
  const moveOrderObjectIds = useMemo(
    () => resolveMoveOrderObjectIds(selectedObjectId, walkableAvatarIds, objectMeshStats),
    [objectMeshStats, selectedObjectId, walkableAvatarIds],
  )

  const handleRTSRightClick = useCallback((e: any) => {
    if (paintMode || placementPending || moveOrderObjectIds.length === 0) return
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    if (now - lastGroundMoveOrderAtRef.current < 120) return
    lastGroundMoveOrderAtRef.current = now
    e.stopPropagation()
    e.nativeEvent?.preventDefault?.()
    e.preventDefault?.()
    const storeState = useOasisStore.getState()
    const solids = queryAgentWorldSolids(scene)
    let target: [number, number, number]
    if (consumeRecentPointerLockRightClick()) {
      const hit = resolveAgentDestinationOnRay({
        ndc: new THREE.Vector2(0, 0),
        camera,
        scene,
        solids,
        startY: initialAgentHintY(storeState.worldSpawn, 0, storeState.groundPresetId),
        terrainHeights: storeState.terrainHeights,
      })
      if (hit) {
        target = [hit.x, hit.y, hit.z]
      } else {
        const raycaster = crosshairRaycasterRef.current
        const plane = crosshairPlaneRef.current
        const pt = crosshairPointRef.current
        raycaster.setFromCamera(new THREE.Vector2(0, 0), camera)
        if (!raycaster.ray.intersectPlane(plane, pt)) return
        target = [pt.x, pt.y, pt.z]
      }
    } else {
      const point = e.point as THREE.Vector3
      const terrainY = sampleTerrainHeightAt(storeState.terrainHeights, point.x, point.z)
      const y = resolveAgentSurfaceY(solids, point.x, point.z, point.y, terrainY, true)
      target = [point.x, y, point.z]
    }
    moveOrderObjectIds.forEach((id) => setMoveTarget(id, target))
    spawnMarchOrderVfx(target)
  }, [camera, moveOrderObjectIds, paintMode, placementPending, scene, setMoveTarget, spawnMarchOrderVfx])

  useEffect(() => {
    if (paintMode || placementPending || moveOrderObjectIds.length === 0) return
    const handleLockedRightClick = (event: MouseEvent) => {
      if (event.button !== 2) return
      if (!useInputManager.getState().pointerLocked) return
      event.preventDefault()
      const storeState = useOasisStore.getState()
      const solids = queryAgentWorldSolids(scene)
      const hit = resolveAgentDestinationOnRay({
        ndc: new THREE.Vector2(0, 0),
        camera,
        scene,
        solids,
        startY: initialAgentHintY(storeState.worldSpawn, 0, storeState.groundPresetId),
        terrainHeights: storeState.terrainHeights,
      })
      if (!hit) return
      const target: [number, number, number] = [hit.x, hit.y, hit.z]
      moveOrderObjectIds.forEach((id) => setMoveTarget(id, target))
      spawnMarchOrderVfx(target)
    }
    window.addEventListener('mousedown', handleLockedRightClick, true)
    return () => window.removeEventListener('mousedown', handleLockedRightClick, true)
  }, [camera, moveOrderObjectIds, paintMode, placementPending, scene, setMoveTarget, spawnMarchOrderVfx])

  useEffect(() => {
    const resolvePointerNdc = (event: Event): THREE.Vector2 => {
      const detail = (event as CustomEvent<{ clientX?: number; clientY?: number }>).detail
      if (typeof detail?.clientX !== 'number' || typeof detail?.clientY !== 'number') {
        return new THREE.Vector2(0, 0)
      }
      const rect = gl.domElement.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return new THREE.Vector2(0, 0)
      return new THREE.Vector2(
        ((detail.clientX - rect.left) / rect.width) * 2 - 1,
        -(((detail.clientY - rect.top) / rect.height) * 2 - 1),
      )
    }
    const handleCrosshairSelect = (event: Event) => {
      if (paintMode || placementPending || isPlayModeActive()) return
      const raycaster = crosshairRaycasterRef.current
      raycaster.setFromCamera(resolvePointerNdc(event), camera)
      const hits = raycaster.intersectObjects(scene.children, true)
      for (const hit of hits) {
        const target = touchTarget(hit.object)
        if (target === FIXED_BOARD) return
        if (!target) continue
        if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
        if (typeof target === 'function') target()
        else if (!clickedGround(hit.object, raycaster.ray)) selectObject(target)
        return
      }
      selectObject(null)
    }
    window.addEventListener('oasis:select-at-crosshair', handleCrosshairSelect)
    return () => window.removeEventListener('oasis:select-at-crosshair', handleCrosshairSelect)
  }, [camera, gl, paintMode, placementPending, scene, selectObject])

  return (
    <group>
      {/* W/E/R keyboard shortcuts for transform modes + ESC for placement cancel */}
      <TransformKeyHandler />
      <StaticMatrixDriver />
      <GizmoSkinReady />
      {/* ░▒▓ "COPIED!" floating 3D toasts ▓▒░ */}
      <CopyToastRenderer />

      {/* ░▒▓ Click-to-place overlay — only active during placement mode ▓▒░ */}
      <PlacementOverlay />

      {/* ░▒▓ RTS move-to — right-click ground sends selected object walking ▓▒░ */}
      {!paintMode && !placementPending && moveOrderObjectIds.length > 0 && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.0005, 0]}
          onPointerDown={(event) => {
            if (event.button !== 2) return
            handleRTSRightClick(event)
          }}
          onContextMenu={handleRTSRightClick}
        >
          <planeGeometry args={[200, 200]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      )}

      {/* ░▒▓ Placement spell VFX — self-removing golden effects ▓▒░ */}
      <PlacementVFXRenderer />
      <MarchOrderVFXRenderer />

      {/* Mindcraft uses exact world IDs so renaming a world cannot change its content. */}
      {hosted && !roomWorld && committedWorldId === OLD_MINDCRAFT_MAP_WORLD_ID && <MindcraftWorld />}
      {!hosted && !roomWorld && committedWorldId === MINDCRAFT_GALLERY_WORLD_ID && <MindcraftGallery />}

      {/* ░▒▓ Conjured objects — text-to-3D manifestations ▓▒░ */}
      {readyAssets.map(asset => {
        const t = transforms[asset.id]
        return (
          <SelectableWrapper
            key={asset.id}
            id={asset.id}
            selected={selectedObjectId === asset.id}
            onSelect={selectObject}
            transformMode={transformMode}
            onTransformChange={handleTransformChange}
            initialPosition={t?.position || asset.position}
            initialRotation={t?.rotation || asset.rotation}
            initialScale={t?.scale}
          >
            <Suspense fallback={<PlaceholderBox model />}>
              <ConjuredObjectSafe asset={asset} />
              <SpatialAudioFromBehavior objectId={asset.id} />
            </Suspense>
          </SelectableWrapper>
        )
      })}

      {/* VFX for in-progress conjurations */}
      {activeAssets.map((asset, i) => {
        // ░▒▓ RANDOM — resolve to a stable VFX type per asset (hash-seeded by index) ▓▒░
        const resolvedVfx = conjureVfxType === 'random'
          ? CONJURE_VFX_LIST[i % CONJURE_VFX_LIST.length]
          : conjureVfxType
        return (
          <ConjureVFX
            key={`vfx-${asset.id}`}
            position={asset.position}
            prompt={asset.prompt}
            progress={asset.progress}
            vfxType={resolvedVfx}
          />
        )
      })}

      {/* ░▒▓ Spell preview — click a spell card to demo it at origin ▓▒░ */}
      <ConjurePreviewEffect />

      {/* ░▒▓ Crafting VFX — LLM is weaving geometry from tokens ▓▒░ */}
      <CraftingInProgressVFX />

      {/* ░▒▓ The thing he carries (G), from this world or another ▓▒░ */}
      <CarryObject />
      {/* ░▒▓ The thing he holds at the end of the beam (G) ▓▒░ */}
      <Ultrahand />

      {/* ░▒▓ Crafted scenes — LLM-procedural geometry ▓▒░ */}
      {craftedScenes.map(scene => {
        if (isRetiredSpeakerStation(scene)) return null
        const t = transforms[scene.id]
        return (
          <SelectableWrapper
            key={scene.id}
            id={scene.id}
            selected={selectedObjectId === scene.id}
            onSelect={selectObject}
            transformMode={transformMode}
            onTransformChange={handleTransformChange}
            initialPosition={t?.position || scene.position}
            initialRotation={t?.rotation}
            initialScale={t?.scale}
          >
            {/* A Studio station whose skill is not had yet draws semi-transparent (StationFadedScene); others as before.
                Its own boundaries: a scene still loading (a font, a texture) or broken hides only itself, never the world. */}
            <CatalogModelErrorBoundary path={scene.id} name={scene.name}>
              <Suspense fallback={<StillLoading />}>
                <StationFadedScene scene={scene} onDelete={removeCraftedScene} />
              </Suspense>
            </CatalogModelErrorBoundary>
          </SelectableWrapper>
        )
      })}

      {/* ░▒▓ Catalog assets — pre-made models from ASSET_CATALOG ▓▒░ */}
      {catalogAssets.map(ca => {
        // A Studio picture a Make Video result covers (the Shorts wall's art, the first thumbnail sample) is hidden
        // while that result is there (Architect, 4 Dec; lib/studio/result-places.ts).
        if (hiddenByResults.has(ca.id) || isOldPacingPreview(ca)) return null
        const t = transforms[ca.id]
        const catalogDefinition = resolveCatalogAssetDefinition(ca.catalogId)
        const resolvedGlbPath = ca.imageUrl || ca.videoUrl || ca.audioUrl
          ? (ca.glbPath || '')
          : (catalogDefinition?.path || ca.glbPath || '')
        const renderAsset = resolvedGlbPath !== ca.glbPath
          ? { ...ca, glbPath: resolvedGlbPath, scale: ca.scale || catalogDefinition?.defaultScale || 1 }
          : ca
        const node = (
          <SelectableWrapper
            key={renderAsset.id}
            id={renderAsset.id}
            selected={selectedObjectId === renderAsset.id}
            onSelect={selectObject}
            transformMode={transformMode}
            onTransformChange={handleTransformChange}
            initialPosition={t?.position || renderAsset.position}
            initialRotation={t?.rotation || renderAsset.rotation}
            initialScale={t?.scale}
          >
            <CatalogModelErrorBoundary path={renderAsset.imageUrl || renderAsset.glbPath} name={renderAsset.name}>
              <Suspense fallback={<PlaceholderBox model={!renderAsset.imageUrl && !renderAsset.videoUrl} />}>
                {renderAsset.onlineAssetId
                  ? <OnlineModelRenderer assetId={renderAsset.onlineAssetId} name={renderAsset.name} position={t?.position || renderAsset.position} scale={renderAsset.scale} objectId={renderAsset.id} />
                  : renderAsset.videoUrl
                  ? <VideoPlaneRenderer objectId={renderAsset.id} videoUrl={renderAsset.videoUrl} scale={renderAsset.scale} frameStyle={renderAsset.imageFrameStyle} frameThickness={renderAsset.imageFrameThickness} mediaOpacity={renderAsset.mediaOpacity} review={renderAsset.reviewControls === true} title={renderAsset.name} />
                  : renderAsset.imageUrl
                    ? (
                      <ImagePlaneRenderer
                        imageUrl={renderAsset.imageUrl}
                        scale={renderAsset.scale}
                        displayMode={renderAsset.imageDisplayMode}
                        frameStyle={renderAsset.imageFrameStyle}
                        frameThickness={renderAsset.imageFrameThickness}
                        boardAspect={renderAsset.imageBoardAspect}
                        mediaOpacity={renderAsset.mediaOpacity}
                        selfLit={renderAsset.imageSelfLit === true}
                        buildingFrameColor={renderAsset.imageBuildingFrameColor}
                        buildingFrameThickness={renderAsset.imageBuildingFrameThickness}
                      />
                    )
                    : !renderAsset.glbPath && renderAsset.audioUrl
                      ? <AudioSourceRenderer objectId={renderAsset.id} scale={renderAsset.scale} />
                      : !renderAsset.glbPath
                        ? <MissingModel objectId={renderAsset.id} />
                      : renderAsset.glbPath === SUMMONING_CIRCLE_PATH
                        ? <group scale={renderAsset.scale || 1}><SummoningCircle objectId={renderAsset.id} /></group>
                      : renderAsset.glbPath.endsWith('.vrm')
                        ? <VRMCatalogRenderer path={renderAsset.glbPath} scale={renderAsset.scale} objectId={renderAsset.id} displayName={renderAsset.name} />
                        : <CatalogModelRenderer path={renderAsset.glbPath} scale={renderAsset.scale} objectId={renderAsset.id} displayName={renderAsset.name} />
                }
                {/* ░▒▓ SPATIAL AUDIO — read from behaviors store ▓▒░ */}
                {renderAsset.slideCompanion && (
                  <SlideCompanionModel companion={renderAsset.slideCompanion} boardScale={renderAsset.scale} aspect={renderAsset.imageBoardAspect ?? 1.6} floorOffset={-(t?.position ?? renderAsset.position)[1]} />
                )}
                <SpatialAudioFromBehavior objectId={renderAsset.id} />
              </Suspense>
            </CatalogModelErrorBoundary>
          </SelectableWrapper>
        )
        // A visitor's upload (the deployed Oasis, /u/<id>): drawn only while its file is there (lib/media/upload-gone.ts).
        const uploadUrls = [ca.imageUrl, ca.videoUrl, ca.audioUrl]
        return uploadUrls.some(isVisitorUpload) ? <UploadGate key={renderAsset.id} urls={uploadUrls}>{node}</UploadGate> : node
      })}

      {/* Spatial web primitives - buttons, sliders, selectors, text, and outputs */}
      {spatialWebObjects.map(object => {
        if (isRetiredSpeakerStation(object)) return null
        const t = transforms[object.id]
        const content = (
          <CatalogModelErrorBoundary path={object.id} name={object.label}>
            <Suspense fallback={null}>
              <SpatialWebObject3D object={object} interactionHint={nearestSpatialWebObjectId === object.id} />
            </Suspense>
          </CatalogModelErrorBoundary>
        )
        if (isFixedStudioBoard(object)) return <StudioBoard key={object.id} object={object}>{content}</StudioBoard>
        return (
          <SelectableWrapper
            key={object.id}
            id={object.id}
            selected={selectedObjectId === object.id}
            onSelect={selectObject}
            transformMode={transformMode}
            onTransformChange={handleTransformChange}
            initialPosition={t?.position || object.position}
            initialRotation={t?.rotation || object.rotation}
            initialScale={t?.scale ?? object.scale}
          >
            {content}
          </SelectableWrapper>
        )
      })}

      {/* ░▒▓ Agent windows — 3D Claude Code / Merlin / DevCraft panels ▓▒░ */}
      <AgentWindowsSection
        selectedObjectId={selectedObjectId}
        selectObject={selectObject}
        transformMode={transformMode}
        onTransformChange={handleTransformChange}
      />

      <AgentAvatarsSection
        selectedObjectId={selectedObjectId}
        selectObject={selectObject}
        transformMode={transformMode}
        onTransformChange={handleTransformChange}
      />

      {/* ░▒▓ World lights — user-placed light sources with visual orbs ▓▒░ */}
      <WorldLightsSection
        selectedObjectId={selectedObjectId}
        selectObject={selectObject}
        transformMode={transformMode}
      />

      {/* ░▒▓ Paint strokes — wizardry tubes / lines drawn in 3-space ▓▒░ */}
      <PaintStrokesSection />

      {/* ░▒▓ 3D text — extruded shiny words ▓▒░ */}
      {/* Its own boundary: the font file loading must not hold up the world's other objects. */}
      <Suspense fallback={null}><Text3DSection /></Suspense>

      {!hasAgentFocus && (
        <ObjectInteractionHint3D
          candidate={nearestObjectInteraction}
          position={objectInteractionHintPosition}
        />
      )}

      {/* ░▒▓ Live (in-progress) strokes — local + remote, with sparkler tip ▓▒░ */}
      <LiveStrokesLayer />
    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// PAINT STROKES SECTION — persisted strokes from oasisStore
// Includes playback ticker so the play button on the Joystick animates the
// stroke from start to end over the chosen duration.
// ═══════════════════════════════════════════════════════════════════════════════

function PaintStrokesSection() {
  const paintStrokes = useOasisStore(s => s.paintStrokes)
  const selectedObjectId = useOasisStore(s => s.selectedObjectId)
  const selectObject = useOasisStore(s => s.selectObject)
  return (
    <>
      <PaintStrokePlaybackTicker />
      {paintStrokes.map(stroke => (
        <PersistedPaintStroke
          key={stroke.id}
          stroke={stroke}
          selected={selectedObjectId === stroke.id}
          onSelect={selectObject}
        />
      ))}
    </>
  )
}

// Per-stroke wrapper. Each one subscribes ONLY to its own playback entry so a
// single stroke's per-frame progress update doesn't re-render every other
// stroke in the world. Strokes skip SelectableWrapper entirely — they have
// no single anchor for TransformControls (their geometry is point-anchored)
// and the ground-ring highlight makes no sense for in-air ribbons. Selection
// happens via the inner PaintStrokeMesh's own onClick / onDoubleClick.
function PersistedPaintStroke({ stroke, selected, onSelect }: {
  stroke: import('@/lib/forge/paint-stroke').PaintStroke
  selected: boolean
  onSelect: (id: string | null) => void
}) {
  const playback = useOasisStore(s => s.paintStrokePlayback?.[stroke.id])
  const setInspectedObject = useOasisStore(s => s.setInspectedObject)
  const { worldReadOnly } = useContext(SettingsContext)
  return (
    <PaintStrokeMesh
      strokeId={stroke.id}
      points={stroke.points}
      color={stroke.color}
      thickness={stroke.thickness}
      shininess={stroke.shininess}
      mode={stroke.mode}
      varyByVelocity={stroke.varyByVelocity}
      progress={playback?.progress}
      showLeadingSparkler={playback !== undefined && (playback.progress ?? 0) < 1}
      leadingSparklerColor={stroke.authorColor || stroke.color}
      selected={selected}
      onSelect={worldReadOnly ? undefined : () => onSelect(stroke.id)}
      onInspect={worldReadOnly ? undefined : () => { onSelect(stroke.id); if (oldHandles()) setInspectedObject(stroke.id) }}
    />
  )
}

function PaintStrokePlaybackTicker() {
  const setProgress = useOasisStore(s => s.setPaintStrokePlaybackProgress)
  const playStroke = useOasisStore(s => s.playPaintStroke)
  const stopPlayback = useOasisStore(s => s.stopPaintStrokePlayback)
  useFrame(() => {
    const entries = Object.entries(useOasisStore.getState().paintStrokePlayback || {})
    if (entries.length === 0) return
    const now = performance.now()
    for (const [id, { startedAt, durationSec, progress, loop }] of entries) {
      const elapsed = (now - startedAt) / 1000
      const next = elapsed / Math.max(0.001, durationSec)
      if (next >= 1) {
        if (loop) {
          playStroke(id, durationSec, true)
          continue
        }
        // Hold "fully revealed" for half a second, then clear. Skip the no-op
        // setProgress write when we're already at 1.0 — otherwise we burn
        // 30+ frames of re-renders for nothing.
        if (elapsed > durationSec + 0.5) stopPlayback(id)
        else if (progress !== 1) setProgress(id, 1)
      } else {
        setProgress(id, next)
      }
    }
  })
  return null
}

// ═══════════════════════════════════════════════════════════════════════════════
// TEXT 3D SECTION — persisted 3D text from oasisStore
// ═══════════════════════════════════════════════════════════════════════════════

function Text3DSection() {
  const text3dObjects = useOasisStore(s => s.text3dObjects)
  const selectedObjectId = useOasisStore(s => s.selectedObjectId)
  const inspectedObjectId = useOasisStore(s => s.inspectedObjectId)
  const selectObject = useOasisStore(s => s.selectObject)
  const setObjectTransform = useOasisStore(s => s.setObjectTransform)
  const transforms = useOasisStore(s => s.transforms)
  const transformMode = useOasisStore(s => s.transformMode)
  if (text3dObjects.length === 0) return null
  return (
    <>
      {text3dObjects.map(object => {
        const t = transforms[object.id]
        return (
          <SelectableWrapper
            key={object.id}
            id={object.id}
            selected={selectedObjectId === object.id}
            onSelect={selectObject}
            transformMode={transformMode}
            onTransformChange={(id, position, rotation, scale) => setObjectTransform(id, { position, rotation, scale })}
            initialPosition={t?.position || object.position}
            initialRotation={object.billboard ? [0, 0, 0] : (t?.rotation || object.rotation)}
            initialScale={t?.scale ?? 1}
            allowTransform={inspectedObjectId === object.id}
          >
            <Text3DObjectMesh object={object} />
          </SelectableWrapper>
        )
      })}
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// WORLD LIGHTS SECTION — renders all per-world lights with SelectableWrapper
// Separate component to keep WorldObjectsRenderer clean + isolate light subscriptions
// ═══════════════════════════════════════════════════════════════════════════════

function WorldLightsSection({ selectedObjectId, selectObject, transformMode }: {
  selectedObjectId: string | null
  selectObject: (id: string | null) => void
  transformMode: 'translate' | 'rotate' | 'scale'
}) {
  const worldLights = useOasisStore(s => s.worldLights)
  const setWorldLightTransform = useOasisStore(s => s.setWorldLightTransform)
  const questLite = useQuestLiteActive()

  const handleLightTransformChange = useCallback((id: string, position: [number, number, number], _rotation: [number, number, number], _scale: [number, number, number]) => {
    setWorldLightTransform(id, position)
  }, [setWorldLightTransform])

  if (worldLights.length === 0) return null

  // Split: positional lights (point/spot) get orbs + SelectableWrapper
  // Scene lights (ambient/hemisphere/directional) are non-positional — just render the light
  const positionalLights = worldLights.filter(l => l.type === 'point' || l.type === 'spot')
  const sceneLights = worldLights.filter(l => l.type === 'ambient' || l.type === 'hemisphere' || l.type === 'directional')
  const questLitePlan = questLite ? selectQuestLiteLights(worldLights) : null

  return (
    <>
      {/* ░▒▓ Positional lights — point/spot: 3D orbs you can click + move (Quest Lite preserves handles without light emission) ▓▒░ */}
      {positionalLights.map(light => (
        <SelectableWrapper
          key={light.id}
          id={light.id}
          selected={selectedObjectId === light.id}
          onSelect={selectObject}
          transformMode={transformMode}
          onTransformChange={handleLightTransformChange}
          initialPosition={light.position}
        >
          <LightHelperOrb light={light} suppressEmission={questLite} />
        </SelectableWrapper>
      ))}
      {/* ░▒▓ Scene lights — Quest Lite keeps 1 directional + 1 readable hemisphere; Standard renders all ▓▒░ */}
      {questLitePlan ? (
        <>
          <hemisphereLight
            key={questLitePlan.hemisphere.id}
            args={[questLitePlan.hemisphere.color, questLitePlan.hemisphere.groundColor, questLitePlan.hemisphere.intensity]}
          />
          {questLitePlan.directional && (
            <directionalLight
              key={questLitePlan.directional.id}
              position={questLitePlan.directional.position}
              color={questLitePlan.directional.color}
              intensity={renderLightIntensity(questLitePlan.directional)}
              userData={{ [WORLD_SUN_FLAG]: questLitePlan.directional.position }}
            />
          )}
        </>
      ) : (
        sceneLights.map(light => (
          <group key={light.id}>
            {light.visible !== false && light.type === 'ambient' && (
              <ambientLight color={light.color} intensity={renderLightIntensity(light)} />
            )}
            {light.visible !== false && light.type === 'hemisphere' && (
              <hemisphereLight args={[light.color, light.groundColor || '#3a5f0b', renderLightIntensity(light)]} />
            )}
            {light.visible !== false && light.type === 'directional' && (
              // userData: SunShadows casts the world's shadows from this light (and needs its stored position).
              <directionalLight position={light.position} color={light.color} intensity={renderLightIntensity(light)} userData={{ [WORLD_SUN_FLAG]: light.position }} />
            )}
          </group>
        ))
      )}
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// AGENT WINDOWS SECTION — renders 3D Claude Code / Merlin / DevCraft panels
// ═══════════════════════════════════════════════════════════════════════════════

function AgentWindowsSection({ selectedObjectId, selectObject, transformMode, onTransformChange }: {
  selectedObjectId: string | null
  selectObject: (id: string | null) => void
  transformMode: 'translate' | 'rotate' | 'scale'
  onTransformChange: (id: string, position: [number, number, number], rotation: [number, number, number], scale: [number, number, number]) => void
}) {
  const placedAgentWindows = useOasisStore(s => s.placedAgentWindows)
  const placedAgentAvatars = useOasisStore(s => s.placedAgentAvatars)
  const transforms = useOasisStore(s => s.transforms)
  const behaviors = useOasisStore(s => s.behaviors)
  const viewerUserId = getViewerUserIdClient()

  const avatarMap = useMemo(
    () => new Map(placedAgentAvatars.map(avatar => [avatar.id, avatar])),
    [placedAgentAvatars],
  )

  if (placedAgentWindows.length === 0) return null

  return (
    <>
      {placedAgentWindows.filter(win => behaviors[win.id]?.visible !== false && !isRetiredAgentWindow(win) && canRenderAgentWindowForViewer(win, viewerUserId)).map(win => {
        const t = transforms[win.id]
        const linkedAvatar = win.linkedAvatarId
          ? avatarMap.get(win.linkedAvatarId)
          : placedAgentAvatars.find(entry => entry.linkedWindowId === win.id)
        const avatarTransform = linkedAvatar ? (getLiveObjectTransform(linkedAvatar.id) || transforms[linkedAvatar.id]) : undefined
        const derivedPlacement = deriveRiddenWindowPlacement(win, linkedAvatar, avatarTransform, t)
        return (
          <SelectableWrapper
            key={win.id}
            id={win.id}
            selected={selectedObjectId === win.id}
            onSelect={selectObject}
            transformMode={transformMode}
            onTransformChange={onTransformChange}
            initialPosition={derivedPlacement?.position || t?.position || win.position}
            initialRotation={derivedPlacement?.rotation || t?.rotation || win.rotation}
            initialScale={t?.scale ?? 1}
            allowTransform={win.anchorMode === 'detached' || !linkedAvatar}
            liveTransformResolver={linkedAvatar && win.anchorMode && win.anchorMode !== 'detached'
              ? () => {
                  const currentAvatarTransform = getLiveObjectTransform(linkedAvatar.id) || transforms[linkedAvatar.id]
                  return deriveRiddenWindowPlacement(win, linkedAvatar, currentAvatarTransform, transforms[win.id])
                }
              : undefined}
          >
            <AgentWindow3D window={win} />
          </SelectableWrapper>
        )
      })}
    </>
  )
}

function agentAvatarOwnerKey(ownerId?: string): string {
  return ownerId?.trim() || 'legacy'
}

function agentAvatarRenderGroupKey(avatar: { agentType: string; ownerId?: string }): string {
  return `${avatar.agentType}::${agentAvatarOwnerKey(avatar.ownerId)}`
}

function AgentAvatarsSection({ selectedObjectId, selectObject, transformMode, onTransformChange }: {
  selectedObjectId: string | null
  selectObject: (id: string | null) => void
  transformMode: 'translate' | 'rotate' | 'scale'
  onTransformChange: (id: string, position: [number, number, number], rotation: [number, number, number], scale: [number, number, number]) => void
}) {
  const placedAgentAvatars = useOasisStore(s => s.placedAgentAvatars)
  const placedAgentWindows = useOasisStore(s => s.placedAgentWindows)
  const transforms = useOasisStore(s => s.transforms)
  const liveAgentAvatarAudio = useOasisStore(s => s.liveAgentAvatarAudio)
  const agentActivity = useOasisStore(s => s.agentActivity)

  useEffect(() => {
    // The shipped clips only: the Mixamo walk and fight idle are fallbacks for when these fail, loaded then
    // (preloading them asked every stranger's Oasis for two files the package leaves out: Hustler, 27 Nov).
    void loadAnimationClip('ual-walk')
    void loadAnimationClip('idle')
    void loadAnimationClip(AGENT_WORK_ANIMATION_ID)
  }, [])

  const windowMap = useMemo(
    () => new Map(placedAgentWindows.map(window => [window.id, window])),
    [placedAgentWindows],
  )
  const sharedAvatarWinnerByGroup = useMemo(() => {
    const winners = new Map<string, string>()
    const scores = new Map<string, number>()
    for (const avatar of placedAgentAvatars) {
      const isSharedAvatarType = isSharedAgentAvatarType(avatar.agentType)
      if (!isSharedAvatarType) continue
      const key = agentAvatarRenderGroupKey(avatar)
      const score = (avatar.linkedWindowId ? 0 : 100) + (transforms[avatar.id] ? 20 : 0)
      const currentScore = scores.get(key) ?? Number.NEGATIVE_INFINITY
      if (score > currentScore) {
        scores.set(key, score)
        winners.set(key, avatar.id)
      }
    }
    return winners
  }, [placedAgentAvatars, transforms])

  if (placedAgentAvatars.length === 0) return null

  return (
    <>
      {placedAgentAvatars.map(avatar => {
        const isSharedAvatarType = isSharedAgentAvatarType(avatar.agentType)
        if (isSharedAvatarType && sharedAvatarWinnerByGroup.get(agentAvatarRenderGroupKey(avatar)) !== avatar.id) return null
        if (!avatar.avatar3dUrl) return null
        const renderAvatarUrl = resolveAgentAvatarUrl(avatar.avatar3dUrl).url

        const avatarTransform = transforms[avatar.id]
        const linkedWindow = avatar.linkedWindowId ? windowMap.get(avatar.linkedWindowId) : undefined
        const linkedWindowTransform = linkedWindow ? transforms[linkedWindow.id] : undefined
        const usesSharedAvatarPose = isSharedAvatarType
        const windowDrivesAvatar = linkedWindow && !usesSharedAvatarPose && (linkedWindow.anchorMode === 'detached' || !linkedWindow.anchorMode)
        const derivedAnchor = linkedWindow && windowDrivesAvatar && !avatarTransform
          ? deriveWindowAvatarAnchor(linkedWindow, linkedWindowTransform)
          : null
        const derivedScale = linkedWindow && windowDrivesAvatar && !avatarTransform
          ? deriveWindowAvatarScale(linkedWindow, linkedWindowTransform)
          : avatar.scale
        const renderScale = scalarFromTransformScale(avatarTransform?.scale, derivedScale)
        const audio = liveAgentAvatarAudio[avatar.id]
        const activity = agentActivity[avatar.agentType]
        const showWorkAnimation = activity?.confidence === 'explicit'
          && (activity.state === 'working' || activity.state === 'tooling')

        return (
          <SelectableWrapper
            key={`${avatar.id}:${renderAvatarUrl}`}
            id={avatar.id}
            selected={selectedObjectId === avatar.id}
            onSelect={selectObject}
            transformMode={transformMode}
            onTransformChange={onTransformChange}
            initialPosition={avatarTransform?.position || derivedAnchor?.position || avatar.position}
            initialRotation={avatarTransform?.rotation || derivedAnchor?.rotation || avatar.rotation}
            avatarScale={renderScale}
            groundToTerrain
            solidBody
          >
            <Suspense fallback={<PlaceholderBox />}>
              <VRMCatalogRenderer
                path={renderAvatarUrl}
                scale={renderScale}
                objectId={avatar.id}
                displayName={avatar.label || 'Agent Avatar'}
                activityAnimationId={showWorkAnimation ? AGENT_WORK_ANIMATION_ID : null}
              />
              {audio?.url && (
                // liveAgentAvatarAudio only plays the looped spell-cast SFX (useWorldEvents.ts) and shares avatar.id
                // with Gemini Live / Realtime / Openclaw voice lip-sync; keep lipSyncEnabled false so casts never steal or clear voice.
                <SpatialAudioAttachment
                  key={`${avatar.id}-${audio.playbackId || audio.url}`}
                  objectId={avatar.id}
                  audioUrl={audio.url}
                  volume={audio.volume}
                  maxDistance={audio.maxDistance}
                  muted={audio.muted}
                  audioState={audio.state}
                  loop={audio.loop ?? false}
                  lipSyncEnabled={false}
                />
              )}
            </Suspense>
          </SelectableWrapper>
        )
      })}
    </>
  )
}

// ▓▓▓▓【W̸O̸R̸L̸D̸】▓▓▓▓ॐ▓▓▓▓【O̸B̸J̸E̸C̸T̸S̸】▓▓▓▓ॐ▓▓▓▓【S̸H̸A̸R̸E̸D̸】▓▓▓▓
