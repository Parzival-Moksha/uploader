'use client'

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// OASIS - Main 3D Scene
// The canvas upon which worlds are built
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { useWorldWalkable } from '@/lib/ui-kit/image-pool'
import { scheduleIdleWork } from '@/lib/schedule-idle-work'
import { keyShort, matchesControl, type ControlId } from '@/lib/controls/keybindings'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import { OneModeActionBar } from './forge/one-mode/OneModeActionBar'
import { QuestTracker } from './forge/first-quests/QuestTracker'
import { SkyPictureIntent, SkyPictureSphere } from './forge/SkyPictureSphere'
import { WelcomeConnections } from './forge/first-quests/WelcomeConnections'
import { QuestXpStrike } from './forge/first-quests/QuestXpStrike'
import { LevelUpBanner } from './forge/LevelUpBanner'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { KeyboardControls, Stars, Grid, Environment, Html, useProgress } from '@react-three/drei'
import { EffectComposer, Bloom, Vignette, ChromaticAberration } from '@react-three/postprocessing'
import { BlendFunction } from 'postprocessing'
import React, { Fragment, Suspense, useState, useRef, useContext, useEffect, useMemo, useTransition, useCallback, useSyncExternalStore } from 'react'
import * as THREE from 'three'

// ═══════════════════════════════════════════════════════════════════════════════
// ─═̷─═̷─🌐─═̷─═̷─{ BASEPATH ASSET RESOLVER }─═̷─═̷─🌐─═̷─═̷─
// Next.js basePath doesn't auto-prefix public/ file references.
// THREE.DefaultLoadingManager intercepts ALL asset fetches before they fire.
// ═══════════════════════════════════════════════════════════════════════════════
const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
const OPENCLAW_PANEL_OPEN_KEY = 'oasis-openclaw-panel-open'
if (OASIS_BASE) {
  THREE.DefaultLoadingManager.setURLModifier((url: string) => {
    if (url.startsWith('/') && !url.startsWith(OASIS_BASE)) {
      return OASIS_BASE + url
    }
    return url
  })
}

// Hook DefaultLoadingManager → React-subscribable world load state. Exposes
// progress to the loading bar UI and the portal transition gating logic.
import { installWorldLoadProgress } from '../lib/world-load-progress'
import { installLoadTracker } from '../lib/load-tracker'
installWorldLoadProgress()
// What loads now, bytes done of total, per kind (the loading bar), and one download per avatar or model file
installLoadTracker()

import { useOasisStore } from '../store/oasisStore'
import { isGoogleFormWorldObjects } from '../lib/spatial-web'

import type { OasisSettings } from './scene-lib'
import { defaultSettings, DEFAULT_SPELL_SOUNDS, SKY_BACKGROUNDS } from './scene-lib'
import { SettingsContext, DragContext } from './scene-lib'
import { ForgeRealm } from './realms/ForgeRealm'
import PanoramaCapture from './forge/PanoramaCapture'
import { ViewportScreenshotBridge } from './forge/ViewportScreenshotBridge'
import type { WizardMode } from './forge/WizardConsole'
import { WizardDockViewOffset } from './forge/WizardDockViewOffset'
// AssetExplorerWindow deleted — functionality lives in WizardConsole
import { ObjectInspector } from './forge/ObjectInspector'
import { ObjectHtmlOverlay } from './forge/ObjectHtmlOverlay'
import { MindcraftMissionWindowBridge } from './forge/MindcraftMissionWindowBridge'
import { ActionLogPanel } from './forge/ActionLog'
import { ProfileButton } from './forge/ProfileButton'
import { AnorakPanel } from './forge/AnorakPanel'
import { CodexPanel } from './forge/CodexPanel'
import { OPENCLAW_CONNECTED_KEY } from './forge/openclaw-keys'
// The big panels as their own chunks, off the first load (Innkeeper, 4 Dec; forge/lazy-panels.tsx).
import { AnorakProPanel, GeminiLivePanel, HermesPanel, LipSyncLabPanel, MerlinPanel, OpenclawPanel, RealtimeCallPanel, RealtimePanel, SessionPicker, VillageWorld, WizardConsole } from './forge/lazy-panels'
import { LiveVideoSurfaces } from './realtime/LiveVideoSurfaces'
import { requestRealtimeCall } from '../lib/realtime/realtime-call-request'
import { ParzivalPanel } from './forge/ParzivalPanel'
import dynamic from 'next/dynamic'
const DevcraftPanel = dynamic(() => import('./forge/DevcraftPanel'), { ssr: false })
import { HelpPanel } from './forge/HelpPanel'
import { ConsolePanel } from './forge/ConsolePanel'
import { useWorldLoader } from './forge/WorldObjects'
import { completeQuest } from '@/lib/quests'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { canFocusAgentWindowForViewer } from '@/lib/agent-window-types'
import { useInputManager, useUILayer, getMouseLookDebugState, isPointerLocked } from '@/lib/input-manager'
import { openSpelltabSoon } from '@/lib/open-spelltab-soon'
import { isCollabGuest, isCollabSite } from '@/lib/collab/collab-session'
import { CollabJoiningOverlay } from './collab/CollabJoiningOverlay'
import { CollabMindcraftButtons } from './collab/CollabMindcraftButtons'
import { EDIT_TOOL_SPELLS, editSpellRetry, editVisitKey, visitCanWrite, watchActiveSpell, watchEditSpellWait, type WaitingEditSpell } from '@/lib/spell-exclusive'
import { FREE_MOUSE_ADOPTED_KEY, adoptFreeMouseDefault, baseCameraOf, cameraKeyAction, isFreeMouseMode, nextWalkingView, noclipToggle, type ControlMode } from '@/lib/camera-modes'
import { getPlayerAvatarPose, requestPlayerAvatarTeleport, type PlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { thirdPersonAimNear } from '@/lib/aim-near'
import { QUEST_ZERO_WORLD_ID, ROOKIE_WIZARD_WORLD_ID, WELCOME_HUB_WORLD_ID } from '@/lib/portal-gates'
import { preloadPortalRevealRoll } from '@/lib/portal-transition-settings'
import { sampleTerrainHeightAt } from '@/lib/forge/terrain-brush'
import { placeDroppedMedia } from '@/lib/forge/place-media-here'
import { CameraController as CameraControllerComponent, sprintRef, useFpsKeyboardMap } from './CameraController'
import { preloadSoundUrl, useAudioManager } from '@/lib/audio-manager'
import { preloadSpellSoundManifest, spellSoundFor, spellSoundUrlsFor } from '@/lib/spell-sounds'
import { syncOnlyWhatShips } from '@/lib/only-what-ships'
import { UpgradeRailButton } from '@/components/forge/UpgradeRailButton'
import { writeBrowserStorage } from '@/lib/browser-storage'
import { runLocalStorageAgentCacheMigration } from '@/lib/localstorage-agent-cache-migration'
import { isProbablyMobileDevice, useMobileControls } from '@/lib/mobile-controls'
import { installHeldKeysRelease } from '@/lib/held-keys'
import { useIsHostedOasis, useOasisCapabilities } from '@/lib/oasis-mode-client'
import { isVillageProfileClient } from '@/lib/oasis-profile'
import { BackgroundMusic } from './BackgroundMusic'
import { BackgroundAmbience } from './BackgroundAmbience'
import { VillageIdentityGate } from './village/VillageIdentityGate'
import { VillageController } from './village/VillageController'
import { VillageHud } from './village/VillageHud'
import { AgentSessionPanel } from './village/AgentSessionPanel'
import { MazedCallHost, MazedResidentsSync } from './village/MazedVillage'
import { readLatestFps, trackFrame } from '../lib/fps-meter'
import { ReloadResume } from './forge/ReloadResume'
import { BrowserWindowFocus } from './forge/BrowserWindowFocus'
import { CHROMATIC_BASE, VIGNETTE_BASE, chromaticOffset, postEffectsNeeded, sprintCanRun, sprintEffect, vignetteDarkness } from '../lib/post-effects'
import { VillageVoiceWidget } from './village/VillageVoiceWidget'
import { VillageScreenBackdrop } from './village/VillageScreenBackdrop'
import { ConnectionWarning } from './forge/ConnectionWarning'
import { getVillageScreen, openVillagePicker, subscribeVillageScreen } from './village/village-actions'
import { setPlayModeActive } from '../lib/play-mode'
import { openSummonMenu } from './village/summon-request'
import { openKeychain } from './village/keychain-store'
import { REALTIME_KEYCHAIN_ID } from '@/lib/feature-keys'
import { getFeatureKeyStates } from '@/lib/feature-keys-client'
import { useAcademyEnabled } from './village/academy-store'
import { installTestHarness } from '@/lib/test-harness'
import { HOSTED_USER_LOCKED_SPELL_IDS, LEGACY_LOCAL_NOT_IN_BUILD, REALTIME_SPELL_ID, SPELL_DEFS, SUMMON_HARNESSES, hostedNotInBuild, isHostedUserLockedSpell, isSpellId, type SpellId } from '@/lib/spellbook'
import { armCombatSpellSelection, createDeferredSpellSelection, playSpellSelectSoundSafe } from '@/lib/spell-select'
import { mediaUploadsOnNow, useMediaUploadsOn } from '@/lib/media-uploads-client'
import { useWorldEvents } from '@/hooks/useWorldEvents'
import { AgentWindowPortals } from './forge/AgentWindowPortals'
import { requestPortalGateReveal } from './forge/PortalGateLayer'
import { PortalZeroCanonicalButton } from './forge/PortalZeroCanonicalButton'
import { PortalTransitionOverlay } from './forge/PortalTransitionOverlay'
import { WorldLoadingBar } from './forge/WorldLoadingBar'
import { GroundTextureWindow, GroundElevationWindow } from './forge/GroundSpellWindows'
import { SkyPanel } from './forge/SkyPanel'
import { LightsPanel } from './forge/LightsPanel'
import { PaintBrushPanel } from './forge/PaintBrushPanel'
import { Text3DPanel } from './forge/Text3DPanel'
import { CraftSpellTab } from './forge/spelltabs/CraftSpellTab'
import { GeneratePicSpellTab } from './forge/spelltabs/GeneratePicSpellTab'
import { GenerateMusicSpellTab } from './forge/spelltabs/GenerateMusicSpellTab'
import { GenerateVideoSpellTab } from './forge/spelltabs/GenerateVideoSpellTab'
import { PortalCraftSpellTab } from './forge/spelltabs/PortalCraftSpellTab'
import { MediaSpellTab } from './forge/spelltabs/MediaSpellTab'
import { ConjureSpellTab } from './forge/spelltabs/ConjureSpellTab'
import { RoomChip } from './forge/RoomChip'
import { WorldMenu } from './forge/WorldMenu'
import { PlaceMenu } from './forge/PlaceMenu'
import { GameMenuButton } from './forge/GameMenuButton'
import { GAME_HUD_TEXT, GameKeycap } from './forge/GameKeycap'
import { VoiceTypeMic } from './forge/VoiceTypeMic'
import { PerfHeartbeat } from './forge/PerfHeartbeat'
import { SunShadows } from './forge/SunShadows'
import { RenderHygiene } from './forge/RenderHygiene'
import { FlopSaverDriver } from './forge/FlopSaverDriver'
import { CameraRange, SceneWarmup } from './forge/SceneWarmup'
import { FirstLight, SkyStandIn, WorldLookPrimer } from './forge/FirstLight'
import { AwayModeDriver, AwayOverlay, useAwayState } from './forge/AwayMode'
import { CameraBlackbox } from './forge/CameraBlackbox'
import { useFlopCaps } from '@/lib/use-flop-caps'
import { GameMenu, OPEN_CONFIG_EVENT, OPEN_HELP_EVENT } from './game-menu/GameMenu'
import { CharacterMenu } from './village/CharacterMenu'
import { GameMenuRailButton } from './game-menu/GameMenuRailButton'
import { WorldMapLayer } from './forge/WorldMapLayer'
import { CharacterRailButton } from './village/CharacterRailButton'
import { SpellsNudge } from './forge/SpellsNudge'
import { PhonePlacementBar } from './forge/PhonePlacementBar'
import { DemoCreditsChip } from './forge/DemoCreditsChip'
import { GameMenuCameraDrift } from './game-menu/GameMenuCameraDrift'
import { OasisVR, VREntryButton } from './vr/OasisVR'
import { SmoothUiFlag } from './ui-kit/SmoothUiFlag'
import { publishVrVolumes, registerVrVolumeHandler } from '@/lib/vr/vr-sound-bridge'
import { VRMediaControls } from './vr/VRMediaControls'
import { DesktopHudCorner } from './forge/DesktopHudCorner'
import { useOasisVR } from '@/lib/vr-state'
import { FrameCapDriver, useFrameCapFps } from '@/components/forge/FrameCap'
import { TravelReadyDriver } from '@/components/forge/TravelReadyDriver'
import { AgentSelectionLayer } from './village/AgentSelectionLayer'
import { GameTooltip } from './forge/GameTooltip'
import { AnimationBrowser } from './forge/AnimationBrowser'
import { SkyTransition } from './forge/SkyTransition'
import { KitConfirmHost } from './ui-kit'
import { settingsLookStyle, useSettingsLook } from '@/lib/settings-look'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { MobileOasisControls, useIsMobileOasis } from './forge/MobileOasisControls'
import { EmoteDanceButton } from './forge/EmoteDanceButton'
import { FormArrivalHint } from './forge/FormArrivalHint'
import { FormsFrontDoor } from './forge/FormsFrontDoor'
import { CombatBoltLayer } from './forge/CombatBoltLayer'
import { MediaKeysPrompt } from './forge/MediaKeysPrompt'
import { SkyLeapBurst } from './forge/SkyLeapBurst'
import { PillDeckLayer } from './forge/pill-deck/PillDeckLayer'
import { MachineGunLayer } from './forge/MachineGunLayer'
import { MeleeLayer } from './forge/MeleeLayer'
import { FirstMinuteLayer } from './forge/FirstMinuteLayer'
import { ThreeSpellsLoadWatch } from './forge/three-spells/ThreeSpellsLoadWatch'
import { ThreeSpellsOverlay } from './forge/three-spells/ThreeSpellsOverlay'
import { FirstQuestsLayer } from './forge/first-quests/FirstQuestsLayer'
import { TargetDummy } from './forge/first-minute/TargetDummy'
import { QuestWorldLayer } from './forge/first-quests/QuestWorldLayer'
import { FirstMinuteOverlay } from './forge/FirstMinuteOverlay'
import { PlayerVitalsHud } from './forge/PlayerVitalsHud'
import { PresentationLayer, useIsSlideDeckWorld, usePresenting } from './forge/PresentationLayer'
import { PvPOverlay } from './forge/PvPOverlay'
import { ChatRailButton, WorldChatOverlay } from './forge/WorldChatOverlay'
import { RailPlateFit } from './forge/GameMenuButton'
import { PlayerSpellbookPanel } from './forge/PlayerSpellbookPanel'
import { GlobalNotice, showNotice } from './forge/GlobalNotice'
import { ForkWelcomeModal } from './forge/ForkWelcomeModal'
import { UploadPanel } from './forge/UploadPanel'
import { QuestProgressTracker } from './forge/QuestProgressTracker'
import { QuestZeroNpcExclamation } from './forge/QuestZeroNpcExclamation'
import { ConfigMenu } from './forge/config/ConfigMenu'
import { WORLD_Z_RANGE, isLayerOpen, layerZ, subscribeLayers, useLayer } from '@/lib/ui-kit/layers'
import { CANVAS_START_CAMERA_POSITION } from '@/lib/landing-camera'

const SHOW_LEGACY_DEVCRAFT_PANEL = false
const SHOW_LEGACY_PARZIVAL_PANEL = false

// ═══════════════════════════════════════════════════════════════════════════════
// ─═̷─═̷─🎮─═̷─═̷─{ QUAKE FPS CONTROLS - WASD + Q/E }─═̷─═̷─🎮─═̷─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

// useFpsKeyboardMap, sprintRef — imported from CameraController

// ─═̷─═̷─🎯─═̷─═̷─{ POINTER LOCK RAYCASTER OVERRIDE }─═̷─═̷─🎯─═̷─═̷─
// When pointer is locked (noclip/TPS), R3F's internal raycaster uses the stale mouse
// position from before lock was acquired. This forces raycasting from screen center (0,0)
// so selection/highlighting aligns with the crosshair, not an arbitrary offset.

/** Placement tracks its own pointer. Idle mouse-look also needs no scene hover. */
function pointerMoveNeedsNoRay(event: PointerEvent, locked: boolean): boolean {
  if (event.type !== 'pointermove' || event.buttons !== 0) return false
  const store = useOasisStore.getState()
  if (store.placementPending) return true
  if (!locked || store.paintMode || store.terrainBrushPanelOpen) return false
  // Dev switch for before/after measurements: window.__oasisKeepLockedHoverRays = true
  if ((window as unknown as { __oasisKeepLockedHoverRays?: boolean }).__oasisKeepLockedHoverRays) return false
  const input = useInputManager.getState().inputState
  return input === 'third-person' || input === 'noclip'
}

function PointerLockRaycaster() {
  const get = useThree(s => s.get)
  const set = useThree(s => s.set)
  useEffect(() => {
    const currentEvents = get().events
    set({
      events: {
        ...currentEvents,
        compute: (event, state) => {
          const locked = Boolean(document.pointerLockElement)
          // A null camera tells R3F to skip intersections for this event.
          if (pointerMoveNeedsNoRay(event as PointerEvent, locked)) {
            state.raycaster.camera = null as unknown as THREE.Camera
            return
          }
          // When pointer is locked, force raycasting from screen center (crosshair)
          if (locked) {
            state.pointer.set(0, 0)
          } else {
            // Default R3F behavior — compute NDC from event offset
            state.pointer.set(
              (event.offsetX / state.size.width) * 2 - 1,
              -(event.offsetY / state.size.height) * 2 + 1
            )
          }
          state.raycaster.setFromCamera(state.pointer, state.camera)
          // Third person: a click counts from his body, not the lens (lib/aim-near.ts; the owner, 21 Nov: a fern
          // behind him took the click, not the agent at his crosshair). Placing and painting have their own states.
          const feet = useInputManager.getState().inputState === 'third-person' ? getPlayerAvatarPose()?.position ?? null : null
          const { origin, direction } = state.raycaster.ray
          state.raycaster.near = thirdPersonAimNear([origin.x, origin.y, origin.z], [direction.x, direction.y, direction.z], feet, 0)
        },
      },
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Run once on mount — get/set are stable refs
  return null
}

// ─═̷─═̷─🌅─═̷─═̷─{ PLAYABLE SCENE SIGNAL }─═̷─═̷─🌅─═̷─═̷─
// Signals the splash only after world state has painted into the canvas.
/** 'The sky is on' for the deployed Oasis's intro (Perf, 4 Dec), when the full sky mounts. */
function SkyShownSignal() {
  useEffect(() => { window.dispatchEvent(new CustomEvent('oasis:sky-preview', { detail: { full: true } })) }, [])
  return null
}

/** Settle angle: the camera turned less than this (radians) a frame... */
const CAMERA_SETTLED_RAD = 0.0015
/** ...for this many frames in a row after the world is walkable: 'oasis:camera-settled' (the intro waits for it). */
const CAMERA_SETTLED_FRAMES = 10

/** Tells the deployed Oasis's intro when the camera has stopped settling behind it (Perf, 4 Dec: the film walk showed
 *  the camera still tilting into place in the first second after the intro). */
function CameraSettledSignal() {
  const state = useRef({ after: false, done: false, still: 0, last: new THREE.Quaternion(), has: false })
  useEffect(() => {
    const onPlayable = () => { state.current.after = true }
    window.addEventListener('oasis:world-playable', onPlayable)
    return () => window.removeEventListener('oasis:world-playable', onPlayable)
  }, [])
  useFrame(({ camera }) => {
    const s = state.current
    if (!s.after || s.done) return
    if (s.has && s.last.angleTo(camera.quaternion) < CAMERA_SETTLED_RAD) s.still += 1
    else s.still = 0
    s.last.copy(camera.quaternion); s.has = true
    if (s.still >= CAMERA_SETTLED_FRAMES) { s.done = true; window.dispatchEvent(new CustomEvent('oasis:camera-settled')) }
  })
  return null
}

function ScenePlayableSignal({ worldReady, worldId }: { worldReady: boolean; worldId: string }) {
  const dispatchedKeyRef = useRef<string | null>(null)
  const readyFrameCountRef = useRef(0)

  useEffect(() => {
    readyFrameCountRef.current = 0
  }, [worldId, worldReady])

  useFrame(() => {
    if (!worldReady) return
    if (dispatchedKeyRef.current === worldId) return
    readyFrameCountRef.current += 1
    if (readyFrameCountRef.current < 2) return
    dispatchedKeyRef.current = worldId
    window.dispatchEvent(new CustomEvent('oasis:world-playable', {
      detail: { worldId },
    }))
  })

  return null
}

// ─═̷─═̷─💨─═̷─═̷─{ SPRINT SPEED LINES }─═̷─═̷─💨─═̷─═̷─
// Instanced thin streaks that fly past the camera during sprint
function isMouseLookDebugEnabled(): boolean {
  if (typeof window === 'undefined') return false
  const flagWindow = window as typeof window & { __OASIS_MOUSE_DEBUG__?: boolean }
  return flagWindow.__OASIS_MOUSE_DEBUG__ === true || localStorage.getItem('oasis-mouse-debug') === '1'
}

function MouseLookDebugOverlay() {
  const [enabled, setEnabled] = useState(false)
  const [debug, setDebug] = useState(() => getMouseLookDebugState())

  useEffect(() => {
    const sync = () => {
      setEnabled(isMouseLookDebugEnabled())
      setDebug(getMouseLookDebugState())
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.altKey || event.code !== 'KeyM') return
      event.preventDefault()
      const next = !isMouseLookDebugEnabled()
      const flagWindow = window as typeof window & { __OASIS_MOUSE_DEBUG__?: boolean }
      flagWindow.__OASIS_MOUSE_DEBUG__ = next
      writeBrowserStorage('oasis-mouse-debug', next ? '1' : '0')
      sync()
    }

    sync()
    window.addEventListener('keydown', onKeyDown)
    const interval = window.setInterval(sync, 120)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.clearInterval(interval)
    }
  }, [])

  if (!enabled) return null

  return (
    <div
      className="fixed bottom-4 left-4 z-[calc(var(--z-hud)_+_5)] pointer-events-none rounded-lg border border-cyan-400/25 bg-black/70 px-3 py-2 text-[11px] font-mono text-cyan-100"
      style={{ minWidth: 270, backdropFilter: 'blur(6px)' }}
    >
      <div className="flex items-center justify-between gap-3 text-cyan-200">
        <span>mouse-look debug</span>
        <span className="text-cyan-100/60">Ctrl+Alt+M</span>
      </div>
      <div className="mt-1 text-cyan-100/80">
        mode: {debug.activeEventType} | queued: {debug.queuedSampleCount} | queueAge: {debug.lastQueueAgeMs.toFixed(1)}ms
      </div>
      <div className="text-cyan-100/80">
        pending: {debug.queuedDelta.x.toFixed(1)}, {debug.queuedDelta.y.toFixed(1)} | consumed: {debug.lastConsumedDelta.x.toFixed(1)}, {debug.lastConsumedDelta.y.toFixed(1)}
      </div>
      <div className="text-cyan-100/80">
        consumedSamples: {debug.lastConsumedSampleCount} | consumedAge: {debug.lastConsumedAgeMs.toFixed(1)}ms
      </div>
      <div className="text-cyan-100/80">
        dropped: {debug.droppedSampleCount} | droppedMag: {debug.droppedMagnitude.toFixed(1)}
      </div>
    </div>
  )
}

const SPRINT_LINE_COUNT = 80

function SprintParticles() {
  const meshRef = useRef<THREE.InstancedMesh>(null)
  const dummy = useRef(new THREE.Object3D())
  const _camDir = useRef(new THREE.Vector3())
  const _camRight = useRef(new THREE.Vector3())
  const _camUp = useRef(new THREE.Vector3())
  const particles = useRef<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }[]>([])

  // Init particle pool
  if (particles.current.length === 0) {
    particles.current = Array.from({ length: SPRINT_LINE_COUNT }, () => ({
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0,
    }))
  }

  useFrame((state, delta) => {
    const intensity = Math.max(0, sprintRef.current.intensity)
    const mesh = meshRef.current
    if (!mesh) return

    // Hide all when not sprinting
    if (intensity < 0.05) {
      mesh.visible = false
      return
    }
    mesh.visible = true

    const cam = state.camera
    const camDir = _camDir.current
    cam.getWorldDirection(camDir)

    const camRight = _camRight.current
    camRight.set(0, 1, 0)
    camRight.crossVectors(camDir, camRight).normalize()
    const camUp = _camUp.current
    camUp.crossVectors(camRight, camDir).normalize()

    particles.current.forEach((p, i) => {
      p.life -= delta

      if (p.life <= 0) {
        // Spawn in a ring around camera, biased to periphery
        const angle = Math.random() * Math.PI * 2
        const radius = 1.5 + Math.random() * 4
        const ahead = 8 + Math.random() * 12
        const spread = (Math.random() - 0.5) * 6

        p.x = cam.position.x + camDir.x * ahead + camRight.x * Math.cos(angle) * radius + camUp.x * (Math.sin(angle) * radius + spread)
        p.y = cam.position.y + camDir.y * ahead + camRight.y * Math.cos(angle) * radius + camUp.y * (Math.sin(angle) * radius + spread)
        p.z = cam.position.z + camDir.z * ahead + camRight.z * Math.cos(angle) * radius + camUp.z * (Math.sin(angle) * radius + spread)

        // Fly backward relative to camera
        const speed = 25 + Math.random() * 20
        p.vx = -camDir.x * speed
        p.vy = -camDir.y * speed
        p.vz = -camDir.z * speed
        p.life = 0.2 + Math.random() * 0.4
      }

      p.x += p.vx * delta
      p.y += p.vy * delta
      p.z += p.vz * delta

      dummy.current.position.set(p.x, p.y, p.z)
      dummy.current.lookAt(p.x + p.vx, p.y + p.vy, p.z + p.vz)
      const streakLen = 0.3 + intensity * 1.2
      dummy.current.scale.set(0.012, 0.012, streakLen)
      dummy.current.updateMatrix()
      mesh.setMatrixAt(i, dummy.current.matrix)
    })

    mesh.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, SPRINT_LINE_COUNT]} frustumCulled={false}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.25} depthWrite={false} />
    </instancedMesh>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// SETTINGS PANEL — Forge-relevant controls only
// ═══════════════════════════════════════════════════════════════════════════════

const SETTINGS_MENU_OPACITY_KEY = 'oasis-settings-menu-opacity'
const MOBILE_POSTFX_DEFAULTS_KEY = 'oasis-mobile-postfx-defaults-v1'
const MOBILE_FPS_DEFAULT_KEY = 'oasis-mobile-fps-default-v1'

function getDeviceDefaultSettings(): OasisSettings {
  // Hosted Oasis: visitors aren't building, they're hanging out. The helper
  // grid is a builder tool. Default it off in hosted so the lobby looks
  // like a place instead of a development scene. Local devs keep the grid.
  const hostedDefaults: Partial<OasisSettings> =
    typeof window !== 'undefined'
    && (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_OASIS_MODE === 'hosted'
      || /(?:^|\.)04515\.xyz$/.test(window.location.hostname || ''))
    ? { showGrid: false }
    : {}

  if (typeof window === 'undefined' || !isProbablyMobileDevice()) {
    return { ...defaultSettings, ...hostedDefaults }
  }
  return {
    ...defaultSettings,
    bloomEnabled: false,
    vignetteEnabled: false,
    // The frame counter is on from the start on a phone (the owner, 14 Dec: a phone player should see the frame rate).
    fpsCounterEnabled: true,
    ...hostedDefaults,
  }
}

function mergeSettingsWithDefaults(deviceDefaults: OasisSettings, saved: Partial<OasisSettings>): OasisSettings {
  const savedSpellSounds = saved.spellSounds && typeof saved.spellSounds === 'object'
    ? saved.spellSounds
    : {}
  return {
    ...deviceDefaults,
    ...saved,
    spellSounds: {
      ...DEFAULT_SPELL_SOUNDS,
      ...savedSpellSounds,
    },
  }
}

function readSettingsMenuOpacity(): number {
  if (typeof window === 'undefined') return 0.92
  const raw = window.localStorage.getItem(SETTINGS_MENU_OPACITY_KEY)
  const parsed = raw ? Number(raw) : 0.92
  return Number.isFinite(parsed) ? Math.max(0.5, Math.min(1, parsed)) : 0.92
}

function writeSettingsMenuOpacity(value: number) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(SETTINGS_MENU_OPACITY_KEY, String(value))
  } catch {}
}

// ═══════════════════════════════════════════════════════════════════════════════
// SettingsContent + SoundSettings — REMOVED. The Config menu is now a tabbed
// game-style panel in src/components/forge/config/ConfigMenu.tsx.
// ═══════════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════════════
// SKY BACKGROUND — procedural stars or HDRI panorama
// ═══════════════════════════════════════════════════════════════════════════════

// The sharp sky picture a sky draws on a sphere (SkyPictureSphere), or null.
function skyPictureUrl(backgroundId: string): string | null {
  const sky = SKY_BACKGROUNDS.find(s => s.id === backgroundId)
  return sky && 'preset' in sky && sky.preset && 'backgroundPath' in sky && sky.backgroundPath ? `${OASIS_BASE}${sky.backgroundPath}` : null
}

function SkyBackgroundInner({ backgroundId }: { backgroundId: string }) {
  const skyConfig = SKY_BACKGROUNDS.find(s => s.id === backgroundId) || SKY_BACKGROUNDS[0]

  // drei built-in preset (CDN-hosted HDR) — sets both background AND environment (IBL)
  // NOTE: CDN presets (forest, city, dawn, sunset) can fail if CDN is unreachable.
  // ErrorBoundary in SkyBackground catches this — falls back to procedural stars.
  if ('preset' in skyConfig && skyConfig.preset) {
    const preset = skyConfig.preset
    // A sharp picture for the background where there is one, on a sphere (an sRGB picture, not drei's half-float
    // cube: Merge Kid, 14 Dec); the preset's small HDR still lights the scene.
    if ('backgroundPath' in skyConfig && skyConfig.backgroundPath) {
      return (
        <>
          <SkyPictureSphere url={`${OASIS_BASE}${skyConfig.backgroundPath}`} />
          <Environment preset={preset as any} />
        </>
      )
    }
    return (
      <Environment
        preset={preset as any}
        background
        backgroundBlurriness={0}
        backgroundIntensity={1}
      />
    )
  }

  // Procedural stars — no IBL environment
  if (!skyConfig.path) {
    return <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={0.3} />
  }

  // Generated sky: sharp jpg for the background, small linear .hdr for lighting
  if ('envPath' in skyConfig && skyConfig.envPath) {
    return (
      <>
        <Environment
          files={`${OASIS_BASE}${skyConfig.path}`}
          background="only"
          backgroundBlurriness={0}
          backgroundIntensity={1}
        />
        <Environment files={`${OASIS_BASE}${skyConfig.envPath}`} />
      </>
    )
  }

  // Local HDRI file — sets both background AND environment (IBL)
  return (
    <Environment
      files={`${OASIS_BASE}${skyConfig.path}`}
      background
      backgroundBlurriness={0}
      backgroundIntensity={1}
    />
  )
}

// Error boundary for sky loading failures (CDN down, missing HDR, etc.)
class SkyErrorBoundary extends React.Component<{ children: React.ReactNode; fallback: React.ReactNode }, { hasError: boolean }> {
  state = { hasError: false }
  static getDerivedStateFromError() { return { hasError: true } }
  componentDidCatch(error: Error) { console.warn('[Sky] Failed to load sky background, falling back to stars:', error.message) }
  render() { return this.state.hasError ? this.fallback : this.props.children }
  get fallback() { return this.props.fallback }
}

// Wrapper: keeps old sky visible until new one loads (no black flash)
// SkyErrorBoundary catches CDN/file failures → falls back to procedural stars
function SkyBackground({ backgroundId }: { backgroundId: string }) {
  const [activeId, setActiveId] = useState(backgroundId)
  const [, startTransition] = useTransition()
  useEffect(() => {
    startTransition(() => setActiveId(backgroundId))
  }, [backgroundId])
  return (
    <SkyErrorBoundary fallback={<Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={0.3} />}>
      <SkyBackgroundInner backgroundId={activeId} />
    </SkyErrorBoundary>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// ORBIT TARGET GIZMO — metallic armillary sphere pivot point
// ═══════════════════════════════════════════════════════════════════════════════

// OrbitTargetSphere + CameraLerp + AgentWindowFocus + FPSMovement — all in CameraController.tsx

// ═══════════════════════════════════════════════════════════════════════════════
// MODE SWITCH LABEL — shows mode name on Ctrl+Alt+C with fade-out
// ═══════════════════════════════════════════════════════════════════════════════

const MODE_NAMES: Record<string, string> = {
  orbit: 'ORBIT',
  noclip: 'NOCLIP',
  'third-person': 'THIRD PERSON',
}

function ModeSwitchLabel() {
  const inputState = useInputManager(s => s.inputState)
  const [visible, setVisible] = useState(false)
  const [label, setLabel] = useState('')
  const prevState = useRef(inputState)

  useEffect(() => {
    if (inputState !== prevState.current) {
      prevState.current = inputState
      const name = MODE_NAMES[inputState]
      if (name) {
        setLabel(name)
        setVisible(true)
        const t = setTimeout(() => setVisible(false), 1500)
        return () => clearTimeout(t)
      }
    }
  }, [inputState])

  if (!visible) return null

  return (
    <div className="fixed inset-0 pointer-events-none z-[calc(var(--z-hud)_+_2)] flex items-center justify-center">
      <div
        className="text-3xl font-black tracking-[0.3em] font-mono select-none"
        style={{
          color: 'rgba(255,255,255,0.7)',
          textShadow: '0 0 40px rgba(56,189,248,0.5), 0 0 80px rgba(56,189,248,0.2)',
          animation: 'modeFadeOut 1.5s ease-out forwards',
        }}
      >
        {label}
      </div>
      <style>{`
        @keyframes modeFadeOut {
          0% { opacity: 1; transform: scale(1.1); }
          30% { opacity: 1; transform: scale(1); }
          100% { opacity: 0; transform: scale(0.95) translateY(-10px); }
        }
      `}</style>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// POST-PROCESSING EFFECTS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * The FPS reading, refreshed 5 times a second while the counter is on (lib/fps-meter.ts).
 * Black-outlined so it reads over any background.
 */
function useFpsReading(enabled: boolean): number | null {
  const [fps, setFps] = useState<number | null>(null)
  useEffect(() => {
    if (!enabled) return
    setFps(readLatestFps())
    const interval = setInterval(() => setFps(readLatestFps()), 200)
    return () => clearInterval(interval)
  }, [enabled])
  return fps
}

const fpsColor = (fps: number | null) => fps === null ? '#94a3b8' : fps >= 55 ? '#22c55e' : fps >= 30 ? '#facc15' : '#ef4444'
/** A black outline (eight 1.5 px shadows and a soft one): readable over sky, snow and night alike. */
const FPS_OUTLINE = '-1.5px -1.5px 0 #000, 0 -1.5px 0 #000, 1.5px -1.5px 0 #000, 1.5px 0 0 #000, 1.5px 1.5px 0 #000, 0 1.5px 0 #000, -1.5px 1.5px 0 #000, -1.5px 0 0 #000, 0 0 4px #000'

// The key hints at the top right. With the FPS counter on, its reading is the first row, in the same columns
// (the separate counter only shows on phones and narrow windows, where these hints are hidden). While an agent's
// full screen (F) is open the hints step aside (it covers that corner; HTML in the 3D view can't be drawn over
// them), all but the FPS row.
function DesktopKeyHints({ village = false, fpsFontSize = null, showKeys = true }: { village?: boolean; fpsFontSize?: number | null; showKeys?: boolean }) {
  // The keys as Settings > Controls has them now.
  const boundKeys = useControlCodes()
  // '' for an action whose key was cleared in Settings > Controls (keyShort would print a dash): such a row is not drawn.
  const kb = (id: ControlId) => boundKeys[id] ? keyShort(boundKeys[id]) : ''
  const mobileOasis = useIsMobileOasis()
  const fps = useFpsReading(fpsFontSize !== null && !mobileOasis)
  const agentScreenOpen = useSyncExternalStore(subscribeVillageScreen, () => getVillageScreen() !== null, () => false)
  const pointerLocked = useInputManager(s => s.pointerLocked)
  const freeMouse = useInputManager(s => s.freeMouse)
  // Sit works on a walking body with no panel open (PlayerAvatar's own gate).
  const canSit = useInputManager(s => s.inputState === 'third-person' && s._uiLayerStack.length === 0)
  // N goes to a window this viewer can focus (the store's navigateAgentWindow filter) and only where entering focus is allowed (WorldObjects' N gate).
  const enterFocus = useInputManager(s => s.can().enterFocuses || s.inputState === 'agent-focus')
  const walking = useInputManager(s => s.inputState === 'third-person')
  const selectedObjectId = useOasisStore(s => s.selectedObjectId)
  const hasAgentWindows = useOasisStore(s => {
    const viewer = getViewerUserIdClient()
    return s.placedAgentWindows.some(window => s.behaviors[window.id]?.visible !== false && canFocusAgentWindowForViewer(window, viewer))
  })
  const villageNearby = useOasisStore(s => Boolean(s.agentEngine.nearbyAgentId))
  // Which agent T / E / F go to (the one they float over): its name next to Talk (the owner, 27 Nov: "when there are
  // many agents, I want to see which one is ... the closest to me").
  const nearbyName = useOasisStore(s => (s.agentEngine.nearbyAgentId && s.agentEngine.agents[s.agentEngine.nearbyAgentId]?.name) || '')
  const filmMode = useContext(SettingsContext).settings.villageFilmMode === true
  const villageAgents = useOasisStore(s => s.agentEngine.order.length > 0)
  const hasSlides = useOasisStore(s => s.placedCatalogAssets.some(asset => Boolean(asset.imageUrl || asset.videoUrl)))
  const flopLevel = useFlopCaps().level
  // The Academy's way in: K opens the Character menu (level, skills, keys).
  const academy = useAcademyEnabled()
  if (mobileOasis) return null
  if (agentScreenOpen && fpsFontSize === null) return null
  // Settings > Controls > Show keyboard shortcuts (off by default): off hides only the key list; the FPS row and the flop saver notice stay as chosen.
  const keys = !agentScreenOpen && showKeys
  if (!keys && fpsFontSize === null && flopLevel === 0) return null

  // Game-style key prompts: a chunky keycap and an outlined label, no boxes. Dim = not usable here.
  const hint = (key: string, label: string, options: { dim?: boolean; accent?: string } = {}) => !key.trim() ? null : (
    <Fragment key={`${key}-${label}`}>
      <span className="text-right text-[9.5px] leading-[19px]" style={{ ...GAME_HUD_TEXT, opacity: options.dim ? 0.45 : 0.92 }}>
        {label}
      </span>
      <span className="justify-self-start" style={{ opacity: options.dim ? 0.55 : 1 }}>
        <GameKeycap dim={options.dim} accent={options.accent}>{key}</GameKeycap>
      </span>
    </Fragment>
  )

  return (
    <div
      data-oasis-key-hints
      className="pointer-events-none grid max-w-full grid-cols-[auto_auto] items-center gap-x-1.5 gap-y-[5px] rounded-bl-2xl py-2 pl-5 pr-2 max-[700px]:hidden"
      style={{ background: keys ? 'radial-gradient(120% 100% at 100% 0%, rgba(2,6,23,0.55), rgba(2,6,23,0.25) 55%, transparent 80%)' : undefined }}
    >
      {fpsFontSize !== null && (
        <>
          <span className="text-right text-[9.5px] leading-[19px]" style={{ ...GAME_HUD_TEXT, opacity: 0.92 }}>FPS</span>
          <span
            data-testid="oasis-fps-display"
            className="justify-self-start font-mono font-bold leading-none tabular-nums select-none"
            style={{ fontSize: fpsFontSize, color: fpsColor(fps), textShadow: FPS_OUTLINE }}
          >
            {fps === null ? '--' : fps}
          </span>
        </>
      )}
      {flopLevel > 0 && (
        <span data-testid="oasis-flop-saver" className="col-span-2 text-right text-[9.5px] leading-[15px]" style={{ ...GAME_HUD_TEXT, color: '#fbbf24' }}>
          Flop saver {flopLevel}/5
        </span>
      )}
      {keys && <>
      {selectedObjectId && (
        <span className="col-span-2 mb-0.5 text-right text-[8.5px]" style={{ ...GAME_HUD_TEXT, color: '#a5f3fc' }}>
          Selected
        </span>
      )}
      {selectedObjectId && hint(kb('handle-move'), 'Move')}
      {selectedObjectId && hint(kb('handle-turn'), 'Rotate')}
      {selectedObjectId && hint(kb('handle-scale'), 'Size')}
      {/* C alone no longer changes the view: Shift+C does (lib/camera-modes.ts). With a free mouse there is no mouse to
          give back, so no Esc / Mouse hint. */}
      {kb('camera-mode') && hint(`Shift ${kb('camera-mode')}`, 'Camera')}
      {/* A shortcut that cannot do anything now is not listed (the owner, 13 Dec: no Focus agent with no agents, no Next pic with no pictures). */}
      {walking && hint(kb('run'), 'Sprint')}
      {canSit && hint(kb('sit'), 'Sit')}
      {(village || (!freeMouse && pointerLocked)) && hint('Esc', village ? 'Back' : 'Mouse')}
      {village && villageNearby && hint(kb('talk'), nearbyName ? `Talk · ${nearbyName}` : 'Talk')}
      {village && filmMode && (
        <span className="col-span-2 text-right text-[8.5px]" style={{ ...GAME_HUD_TEXT, color: '#fbbf24' }} title="Settings > Agents > Film mode">
          Film mode: no keys over agents
        </span>
      )}
      {!village && hint(kb('dance'), 'Dance')}
      {village
        ? villageAgents && hint(kb('next-agent'), 'Next Agent')
        : hasAgentWindows && enterFocus && hint('N', 'Focus Agent')}
      {boundKeys.map && hint(kb('map'), 'Map')}
      {hasSlides && hint(kb('picture-next'), 'Next Pic')}
      {village && academy && hint(kb('character'), 'Character', { accent: '#fbbf24' })}
      </>}
    </div>
  )
}

function PostProcessing() {
  const vrActive = useOasisVR(s => s.active)
  const { settings: saved } = useContext(SettingsContext)
  // Flop saver (src/lib/flop-saver.ts) holds post effects down while the frame rate is low.
  const caps = useFlopCaps()
  const settings = {
    ...saved,
    bloomEnabled: saved.bloomEnabled && caps.bloom,
    vignetteEnabled: saved.vignetteEnabled && caps.vignette,
    chromaticEnabled: saved.chromaticEnabled && caps.chromatic,
  }
  const chromaticRef = useRef<any>(null)
  const vignetteRef = useRef<any>(null)
  const _offsetVec = useRef(new THREE.Vector2())
  // Phones choke on the sprint boost (60 → 12 FPS the moment Dash fires): no boost there. A sprint only strengthens
  // an effect that is switched on; it never turns one on, nor starts the stack (lib/post-effects.ts, 24 Nov).
  const mobileOasis = useIsMobileOasis()

  useFrame(() => {
    const input = useInputManager.getState()
    const si = sprintEffect(sprintRef.current.intensity, sprintCanRun(input.inputState, input._previousCameraState))

    // Imperatively update effect uniforms — no re-renders needed
    if (chromaticRef.current) {
      const val = chromaticOffset(settings.chromaticEnabled, si, !mobileOasis)
      chromaticRef.current.offset = _offsetVec.current.set(val, val)
    }
    if (vignetteRef.current) {
      const target = vignetteDarkness(settings.vignetteEnabled, si, !mobileOasis)
      const u = vignetteRef.current.uniforms?.get?.('darkness')
      if (u) u.value = target
      else if ('darkness' in vignetteRef.current) (vignetteRef.current as any).darkness = target
    }
  })

  if (vrActive || !postEffectsNeeded({ bloom: settings.bloomEnabled, vignette: settings.vignetteEnabled, chromatic: settings.chromaticEnabled })) return null

  return (
    // An effect that is off is not in the stack at all (not there at strength 0).
    <EffectComposer>
      {settings.bloomEnabled ? (
        <Bloom
          intensity={settings.bloomIntensity ?? 0.4}
          luminanceThreshold={0.85}
          luminanceSmoothing={0.4}
        />
      ) : <></>}
      {settings.vignetteEnabled ? (
        <Vignette
          ref={vignetteRef}
          offset={0.3}
          darkness={VIGNETTE_BASE}
          blendFunction={BlendFunction.NORMAL}
        />
      ) : <></>}
      {settings.chromaticEnabled ? (
        <ChromaticAberration
          ref={chromaticRef}
          offset={[CHROMATIC_BASE, CHROMATIC_BASE] as any}
          radialModulation
          modulationOffset={0.5}
        />
      ) : <></>}
    </EffectComposer>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// FPS COUNTER
// ═══════════════════════════════════════════════════════════════════════════════

// The meter itself is lib/fps-meter.ts (shared on globalThis: a hot reload of this file used to leave the counter
// reading a meter nobody fed, a gray "-- FPS").
function FPSTracker() {
  useFrame(() => trackFrame())
  return null
}

// Phones and narrow windows only: on a desktop the reading is the first row of the key hints (DesktopKeyHints).
function FPSDisplay({ enabled, fontSize }: { enabled: boolean; fontSize: number }) {
  const mobileOasis = useIsMobileOasis()
  const fps = useFpsReading(enabled)
  if (!enabled) return null

  return (
    <div
      data-testid="oasis-fps-display"
      className={`fixed top-4 right-4 z-[calc(var(--z-hud)_+_3)] font-mono font-bold pointer-events-none select-none ${mobileOasis ? '' : 'hidden max-[700px]:block'} max-[700px]:right-[10px] max-[700px]:top-[56px] [@media(max-height:480px)_and_(pointer:coarse)]:right-[10px] [@media(max-height:480px)_and_(pointer:coarse)]:top-[46px]`}
      style={{
        fontSize: `${fontSize}px`,
        color: fpsColor(fps),
        textShadow: FPS_OUTLINE,
      }}
    >
      {fps === null ? '--' : fps} FPS
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// QUEST TRACKER — subscribes to store, auto-completes onboarding quests
// ═══════════════════════════════════════════════════════════════════════════════

function useQuestTracker(enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const unsub = useOasisStore.subscribe((state, prev) => {
      // Quest: Place an object
      if (state.placedCatalogAssets.length > prev.placedCatalogAssets.length) {
        completeQuest('place-object')
      }
      // Quest: Select an object. After the gesture-pair change (single-click
      // selects, double-click inspects), new users who only single-click
      // would never complete this if it gated on inspectedObjectId.
      // selectedObjectId is the canonical "I picked something" signal.
      if (state.selectedObjectId && !prev.selectedObjectId) {
        completeQuest('select-object')
      }
      // Quest: Add a light
      if (state.worldLights.length > prev.worldLights.length) {
        completeQuest('add-light')
      }
      // Quest: Change sky background
      if (state.worldSkyBackground !== prev.worldSkyBackground && prev.worldSkyBackground) {
        completeQuest('set-sky')
      }
      // Quest: Change ground preset
      if (state.groundPresetId !== prev.groundPresetId && prev.groundPresetId !== undefined) {
        completeQuest('set-ground')
      }
    })
    return unsub
  }, [enabled])
}

// ═══════════════════════════════════════════════════════════════════════════════
// DEVCRAFT MINI BAR — shows when DevCraft is minimized but a mission is running
// ═══════════════════════════════════════════════════════════════════════════════

function DevcraftMiniBar({ onExpand }: { onExpand: () => void }) {
  const [mission, setMission] = useState<{ name: string; startedAt: string; isPaused: boolean; pausedAt: string | null; totalPausedMs: number; actualSeconds: number; targetSeconds: number | null; horizon: string | null } | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [pos, setPos] = useState({ x: 0, y: 0 }) // 0,0 = centered (default)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  useEffect(() => {
    if (!dragging) return
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return
      setPos({
        x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
        y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
      })
    }
    const onUp = () => { setDragging(false); dragRef.current = null }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
  }, [dragging])

  useEffect(() => {
    let cancelled = false
    let timeoutId: ReturnType<typeof setTimeout> | null = null

    const scheduleNext = () => {
      if (cancelled) return
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
      const delay = hidden ? 60000 : mission ? 30000 : 15000
      timeoutId = setTimeout(() => { void poll() }, delay)
    }

    const poll = async () => {
      try {
        const res = await fetch('/api/missions?status=wip&limit=1')
        if (!res.ok) return
        const data = await res.json()
        const wip = Array.isArray(data) ? data[0] : null
        setMission(wip)
      } catch {}
      finally {
        scheduleNext()
      }
    }
    void poll()
    return () => {
      cancelled = true
      if (timeoutId) clearTimeout(timeoutId)
    }
  }, [mission])

  useEffect(() => {
    if (!mission?.startedAt) return
    const tick = () => {
      const accumulated = mission.actualSeconds || 0
      if (mission.isPaused) {
        // When paused, show accumulated + time before pause
        const preP = mission.pausedAt
          ? Math.floor((new Date(mission.pausedAt).getTime() - new Date(mission.startedAt).getTime() - (mission.totalPausedMs || 0)) / 1000)
          : 0
        setElapsed(accumulated + Math.max(0, preP))
      } else {
        const currentMs = Date.now() - new Date(mission.startedAt).getTime() - (mission.totalPausedMs || 0)
        setElapsed(accumulated + Math.max(0, Math.floor(currentMs / 1000)))
      }
    }
    tick()
    if (mission.isPaused) return // Don't tick when paused, but DO set the elapsed
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [mission?.startedAt, mission?.isPaused, mission?.pausedAt, mission?.totalPausedMs, mission?.actualSeconds])

  if (!mission) return null

  const h = Math.floor(elapsed / 3600)
  const m = Math.floor((elapsed % 3600) / 60)
  const s = elapsed % 60
  const timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  const progress = mission.targetSeconds ? Math.min(100, (elapsed / mission.targetSeconds) * 100) : null

  return (
    <div
      style={{
        position: 'fixed',
        bottom: pos.y === 0 ? 8 : undefined,
        top: pos.y !== 0 ? pos.y : undefined,
        left: pos.x === 0 ? '50%' : pos.x,
        transform: pos.x === 0 && pos.y === 0 ? 'translateX(-50%)' : undefined,
        zIndex: 'calc(var(--z-hud) + 20)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '6px 16px',
        background: 'rgba(0,0,0,0.9)',
        border: '1px solid rgba(0,255,65,0.3)',
        borderRadius: 10,
        cursor: dragging ? 'grabbing' : 'grab',
        fontFamily: 'monospace',
        fontSize: 13,
        boxShadow: '0 0 15px rgba(0,255,65,0.1)',
        userSelect: 'none',
      }}
      onMouseDown={e => {
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
        dragRef.current = { startX: e.clientX, startY: e.clientY, origX: rect.left, origY: rect.top }
        setPos({ x: rect.left, y: rect.top })
        setDragging(true)
      }}
      onMouseUp={e => {
        if (dragRef.current) {
          const dx = Math.abs(e.clientX - dragRef.current.startX)
          const dy = Math.abs(e.clientY - dragRef.current.startY)
          if (dx < 5 && dy < 5) onExpand() // Click (no drag) → expand
        }
      }}
    >
      <span style={{ color: '#00ff41', fontWeight: 700, textShadow: '0 0 8px #00ff41' }}>{timeStr}</span>
      {progress !== null && (
        <div style={{ width: 120, height: 6, background: '#111', borderRadius: 3, overflow: 'hidden', flexShrink: 0 }}>
          <div style={{ width: `${Math.min(100, Math.max(0, progress))}%`, height: '100%', background: progress > 90 ? '#ff4040' : '#00ff41', transition: 'width 1s' }} />
        </div>
      )}
      <span style={{ color: '#888', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {mission.name}
      </span>
      {mission.isPaused && <span style={{ color: '#ff9900', fontSize: 11 }}>⏸</span>}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN SCENE
// ═══════════════════════════════════════════════════════════════════════════════

type AgentLauncherMode = '2d' | '3d'
type QuickAgentType = 'hermes' | 'openclaw' | 'gemini' | 'anorak' | 'codex' | 'anorak-pro' | 'realtime'
type PlaceAgentType = QuickAgentType | 'browser'

function GeminiAgentIcon() {
  return (
    <svg viewBox="0 0 65 65" aria-hidden="true" className="h-5 w-5">
      <defs>
        <linearGradient id="oasis-quick-gemini-gradient" x1="8" y1="54" x2="58" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#4285f4" />
          <stop offset="0.25" stopColor="#34a853" />
          <stop offset="0.52" stopColor="#fbbc04" />
          <stop offset="0.76" stopColor="#ea4335" />
          <stop offset="1" stopColor="#a142f4" />
        </linearGradient>
      </defs>
      <path
        fill="url(#oasis-quick-gemini-gradient)"
        d="M32.447 0c.68 0 1.273.465 1.439 1.125a38.904 38.904 0 0 0 1.999 5.905c2.152 5 5.105 9.376 8.854 13.125 3.751 3.75 8.126 6.703 13.125 8.855a38.98 38.98 0 0 0 5.906 1.999c.66.166 1.124.758 1.124 1.438 0 .68-.464 1.273-1.125 1.439a38.902 38.902 0 0 0-5.905 1.999c-5 2.152-9.375 5.105-13.125 8.854-3.749 3.751-6.702 8.126-8.854 13.125a38.973 38.973 0 0 0-2 5.906 1.485 1.485 0 0 1-1.438 1.124c-.68 0-1.272-.464-1.438-1.125a38.913 38.913 0 0 0-2-5.905c-2.151-5-5.103-9.375-8.854-13.125-3.75-3.749-8.125-6.702-13.125-8.854a38.973 38.973 0 0 0-5.905-2A1.485 1.485 0 0 1 0 32.448c0-.68.465-1.272 1.125-1.438a38.903 38.903 0 0 0 5.905-2c5-2.151 9.376-5.104 13.125-8.854 3.75-3.749 6.703-8.125 8.855-13.125a38.972 38.972 0 0 0 1.999-5.905A1.485 1.485 0 0 1 32.447 0z"
      />
    </svg>
  )
}

function CodexAgentIcon() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className="h-5 w-5">
      <rect x="4" y="5" width="24" height="22" rx="5" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M11 12l-4 4 4 4M21 12l4 4-4 4M18.5 10.5l-5 11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M9 26h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
    </svg>
  )
}

const QUICK_AGENT_ITEMS: Array<{
  type: QuickAgentType
  label: string
  icon: React.ReactNode
  accent: string
  shadow: string
  localOnly?: boolean
}> = [
  { type: 'hermes', label: 'Hermes', icon: '🧿', accent: '#FACC15', shadow: 'rgba(250,204,21,0.45)' },
  { type: 'openclaw', label: 'OpenClaw', icon: '🦾', accent: '#22D3EE', shadow: 'rgba(34,211,238,0.42)' },
  { type: 'gemini', label: 'Gemini', icon: <GeminiAgentIcon />, accent: '#67E8F9', shadow: 'rgba(103,232,249,0.36)' },
  { type: 'anorak', label: 'Claude Code', icon: '💻', accent: '#38BDF8', shadow: 'rgba(56,189,248,0.34)', localOnly: true },
  { type: 'codex', label: 'Codex', icon: <CodexAgentIcon />, accent: '#34D399', shadow: 'rgba(52,211,153,0.34)', localOnly: true },
  { type: 'anorak-pro', label: 'Anorak Pro', icon: '🔮', accent: '#14B8A6', shadow: 'rgba(20,184,166,0.34)', localOnly: true },
  { type: 'realtime', label: 'Real-time', icon: '📡', accent: '#C084FC', shadow: 'rgba(192,132,252,0.34)' },
]

function AgentQuickLauncher({
  isOpen,
  mode,
  onToggle,
  onClose,
  onMode,
  onOpen2d,
  onPlace3d,
  canUseLocalAgents,
  hideRailButton = false,
}: {
  isOpen: boolean
  mode: AgentLauncherMode
  onToggle: () => void
  onClose: () => void
  onMode: (mode: AgentLauncherMode) => void
  onOpen2d: (agentType: QuickAgentType) => void
  onPlace3d: (agentType: QuickAgentType) => void
  canUseLocalAgents: boolean
  /** Hide the standalone rail button. Spellbook covers agent summoning now. */
  hideRailButton?: boolean
}) {
  const menuRef = useRef<HTMLDivElement>(null)
  useUILayer('agents-menu', isOpen)
  const playHover = () => useAudioManager.getState().play('buttonHover')
  const playClick = () => useAudioManager.getState().play('buttonClick')
  const handleMode = (nextMode: AgentLauncherMode) => {
    playClick()
    onMode(nextMode)
  }
  useRailMenuExclusion('agents', isOpen, onClose)

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      const target = event.target as HTMLElement | null
      if (target && target.closest('[data-rail-menu="agents"]')) return
      onClose()
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen, onClose])

  if (hideRailButton && !isOpen) return null

  return (
    <div ref={menuRef} className="relative select-none">
      {!hideRailButton && (
        <GameMenuButton
          onClick={() => { playClick(); onToggle() }}
          label="Agents"
          marker="AI"
          accent="#F472B6"
          active={isOpen}
          aria-label="Agents menu"
        />
      )}

      {isOpen && (
        <div
          data-rail-menu="agents"
          className="fixed left-[10.25rem] top-4 z-[var(--z-place)] max-h-[calc(100vh-2rem)] w-[260px] overflow-y-auto rounded-lg border border-white/10 bg-black/[0.92] p-3 shadow-[0_0_54px_rgba(0,0,0,0.65),0_0_38px_rgba(244,114,182,0.18)] backdrop-blur-md max-[700px]:left-2 max-[700px]:right-2 max-[700px]:top-[58px] max-[700px]:w-auto max-[700px]:max-h-[calc(100vh-70px)] max-[700px]:p-2"
        >
          <div className="grid grid-cols-2 gap-2">
            {(['2d', '3d'] as const).map(option => (
              <button
                key={option}
                onClick={() => handleMode(option)}
                onMouseEnter={playHover}
                className="rounded-md border px-3 py-2 text-center text-[11px] font-black uppercase tracking-[0.18em] transition hover:scale-[1.03]"
                style={{
                  borderColor: mode === option ? 'rgba(255,255,255,0.72)' : 'rgba(255,255,255,0.14)',
                  background: mode === option ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.05)',
                  color: mode === option ? '#fff' : 'rgba(255,255,255,0.66)',
                  boxShadow: mode === option ? '0 0 22px rgba(255,255,255,0.14)' : 'none',
                }}
              >
                {option.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-2">
            {QUICK_AGENT_ITEMS
              .filter(agent => !agent.localOnly || canUseLocalAgents)
              .map(agent => (
              <button
                key={agent.type}
                onClick={() => {
                  playClick()
                  if (mode === '2d') onOpen2d(agent.type)
                  else onPlace3d(agent.type)
                }}
                onMouseEnter={playHover}
                className="group relative flex min-h-[48px] w-full items-center gap-3 overflow-hidden rounded-lg border px-3 text-left transition hover:-translate-y-0.5 hover:scale-[1.015]"
                style={{
                  borderColor: `${agent.accent}66`,
                  background: `linear-gradient(105deg, ${agent.accent}22, rgba(255,255,255,0.05), rgba(236,72,153,0.12))`,
                  boxShadow: `0 0 24px ${agent.shadow}`,
                }}
              >
                <span className="absolute inset-0 opacity-0 transition group-hover:opacity-100" style={{ background: `radial-gradient(circle at 18% 40%, ${agent.accent}88, transparent 36%)` }} />
                <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-black/30 text-lg" style={{ borderColor: `${agent.accent}55`, color: agent.accent }}>
                  {agent.icon}
                </span>
                <span className="relative block min-w-0 flex-1 truncate text-[13px] font-black uppercase tracking-[0.18em] text-white">
                  {agent.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const ROOKIE_MERLIN_POSITION: [number, number, number] = [0, 0, 10.2]
const ROOKIE_MERLIN_INTERACTION_RADIUS = 2.75
const ROOKIE_MERLIN_AVATAR_ID = 'agent-avatar-merlin'
const ROOKIE_MERLIN_WINDOW_ID = 'agent-npc-rookie-merlin'
const ROOKIE_PORTAL_ZERO_GATE_ID = 'rookie-to-portal-zero'
const ROOKIE_QUEST_ZERO_GATE_ID = 'rookie-to-quest-zero'
const ONBOARDING_PLAYER_SPAWN: PlayerAvatarPose = {
  position: [0, 0, -17.6],
  yaw: 0,
  forward: [0, 0, 1],
}
const ONBOARDING_PRELOAD_ASSETS = [
  '/avatars/gallery/VIPE_Hero__2902.vrm',
  '/avatars/gallery/EYE_Diviner.vrm',
  '/avatars/gallery/EvilPendra.vrm',
]

function isOnboardingWorld(worldId: string): boolean {
  return worldId === ROOKIE_WIZARD_WORLD_ID || worldId === QUEST_ZERO_WORLD_ID
}

function preloadOnboardingResources() {
  void preloadPortalRevealRoll()
  for (const assetUrl of ONBOARDING_PRELOAD_ASSETS) {
    const url = OASIS_BASE && assetUrl.startsWith('/') ? `${OASIS_BASE}${assetUrl}` : assetUrl
    fetch(url, { cache: 'force-cache' }).catch(() => {})
  }
}

function frameOnboardingSpawnCamera(
  camera: THREE.Camera,
  terrainHeights: number[],
  pose: PlayerAvatarPose,
): void {
  const [x, , z] = pose.position
  const groundY = sampleTerrainHeightAt(terrainHeights, x, z)
  const position = new THREE.Vector3(x, groundY, z)
  const forward = new THREE.Vector3(pose.forward[0], 0, pose.forward[2]).normalize()
  const distance = 4.2
  const elevation = Math.PI / 4
  const horizontalDistance = Math.cos(elevation) * distance
  const cameraHeight = Math.sin(elevation) * distance + 1.85
  const cameraPosition = position.clone()
    .addScaledVector(forward, -horizontalDistance)
    .add(new THREE.Vector3(0, cameraHeight, 0))
  const lookTarget = position.clone()
    .addScaledVector(forward, 2.1)
    .add(new THREE.Vector3(0, 1.75, 0))

  camera.position.copy(cameraPosition)
  camera.lookAt(lookTarget)
  if (camera instanceof THREE.PerspectiveCamera) {
    camera.updateProjectionMatrix()
  }
}

function OnboardingSpawnPrimer({ controlMode }: { controlMode: OasisSettings['controlMode'] }) {
  const { camera } = useThree()
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldReady = useOasisStore(s => s._worldReady)
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const appliedKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (!worldReady || !isOnboardingWorld(activeWorldId)) return
    const key = `${activeWorldId}:${controlMode}:${worldReady ? 1 : 0}`
    if (appliedKeyRef.current === key) return
    appliedKeyRef.current = key

    const pose: PlayerAvatarPose = {
      position: [
        ONBOARDING_PLAYER_SPAWN.position[0],
        ONBOARDING_PLAYER_SPAWN.position[1],
        ONBOARDING_PLAYER_SPAWN.position[2],
      ],
      yaw: ONBOARDING_PLAYER_SPAWN.yaw,
      forward: [
        ONBOARDING_PLAYER_SPAWN.forward[0],
        ONBOARDING_PLAYER_SPAWN.forward[1],
        ONBOARDING_PLAYER_SPAWN.forward[2],
      ],
    }
    requestPlayerAvatarTeleport(pose)
    if (baseCameraOf(controlMode) !== 'third-person') return

    frameOnboardingSpawnCamera(camera, terrainHeights, pose)
    window.requestAnimationFrame(() => frameOnboardingSpawnCamera(camera, useOasisStore.getState().terrainHeights, pose))
    window.setTimeout(() => frameOnboardingSpawnCamera(camera, useOasisStore.getState().terrainHeights, pose), 120)
  }, [activeWorldId, camera, controlMode, terrainHeights, worldReady])

  return null
}

function isWorldTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'].includes(type)
  }
  return tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

function readRookieMerlinPosition(activeWorldId: string): [number, number, number] | null {
  if (activeWorldId !== ROOKIE_WIZARD_WORLD_ID) return null
  const state = useOasisStore.getState()
  const merlin = state.placedAgentAvatars.find(avatar => avatar.id === ROOKIE_MERLIN_AVATAR_ID)
    || state.placedAgentAvatars.find(avatar => avatar.agentType === 'merlin')
  if (!merlin) return null
  const transform = state.transforms[merlin.id]
  return transform?.position || merlin.position || null
}

function readRookieMerlinDistance(activeWorldId: string): number | null {
  const merlinPosition = readRookieMerlinPosition(activeWorldId)
  if (!merlinPosition) return null
  const pose = getPlayerAvatarPose()
  if (!pose) return null
  const dx = pose.position[0] - merlinPosition[0]
  const dz = pose.position[2] - merlinPosition[2]
  return Math.hypot(dx, dz)
}

function useRookieMerlinPresence(activeWorldId: string): { nearby: boolean; position: [number, number, number] } {
  const [nearby, setNearby] = useState(false)
  const [position, setPosition] = useState<[number, number, number]>(ROOKIE_MERLIN_POSITION)
  useEffect(() => {
    let cancelled = false
    const update = () => {
      if (cancelled) return
      const distance = readRookieMerlinDistance(activeWorldId)
      const merlinPosition = readRookieMerlinPosition(activeWorldId)
      if (merlinPosition) setPosition(merlinPosition)
      setNearby(distance !== null && distance <= ROOKIE_MERLIN_INTERACTION_RADIUS)
    }
    update()
    const interval = window.setInterval(update, 180)
    return () => {
      cancelled = true
      window.clearInterval(interval)
    }
  }, [activeWorldId])
  return { nearby, position }
}

function RookieMerlinWorldPrompt() {
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const { nearby, position } = useRookieMerlinPresence(activeWorldId)
  if (!nearby) return null
  return (
    <group position={[position[0], position[1] + 3.05, position[2]]}>
      <Html zIndexRange={WORLD_Z_RANGE} transform sprite center distanceFactor={8} style={{ pointerEvents: 'none' }}>
        <div className="rounded-md border border-amber-200/35 bg-black/75 px-3 py-2 text-center shadow-[0_0_22px_rgba(251,191,36,0.18)] backdrop-blur-md">
          <div className="text-[10px] font-black uppercase tracking-[0.22em] text-amber-100">Merlin</div>
          <div className="mt-1 flex gap-1.5 text-[10px] font-mono text-white/90">
            <span className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5">F Talk</span>
            <span className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5">Q Quest</span>
            <span className="rounded border border-white/15 bg-white/10 px-1.5 py-0.5">P Portal</span>
          </div>
        </div>
      </Html>
    </group>
  )
}

function RookieMerlinInteractionOverlay({
  activeWorldId,
  onTalk,
  onQuest,
  onPortalZero,
}: {
  activeWorldId: string
  onTalk: () => void
  onQuest: () => void
  onPortalZero: () => void
}) {
  const { nearby } = useRookieMerlinPresence(activeWorldId)

  useEffect(() => {
    if (!nearby) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (isWorldTypingTarget(event.target)) return
      if (useInputManager.getState().hasActiveUILayer()) return
      if (matchesControl(event.code, 'focus')) {
        event.preventDefault()
        onTalk()
      } else if (event.code === 'KeyQ') {
        event.preventDefault()
        onQuest()
      } else if (event.code === 'KeyP') {
        event.preventDefault()
        onPortalZero()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [nearby, onPortalZero, onQuest, onTalk])

  if (!nearby) return null
  return (
    <div className="fixed bottom-5 right-5 z-[calc(var(--z-hud)_+_20)] flex max-w-[min(380px,calc(100vw-32px))] flex-col gap-2 rounded-lg border border-amber-200/20 bg-slate-950/90 p-3 text-white shadow-[0_18px_50px_rgba(0,0,0,0.42)] backdrop-blur-xl max-[700px]:bottom-4 max-[700px]:right-3 max-[700px]:left-3">
      <div className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-100/85">Merlin awaits</div>
      <div className="grid grid-cols-3 gap-2">
        <button type="button" onClick={onTalk} className="rounded-md border border-sky-300/25 bg-sky-400/10 px-2 py-2 text-[11px] font-black uppercase tracking-[0.12em] text-sky-100 transition hover:bg-sky-400/20">
          F Talk
        </button>
        <button type="button" onClick={onQuest} className="rounded-md border border-violet-300/25 bg-violet-400/10 px-2 py-2 text-[11px] font-black uppercase tracking-[0.12em] text-violet-100 transition hover:bg-violet-400/20">
          Q Quest
        </button>
        <button type="button" onClick={onPortalZero} className="rounded-md border border-emerald-300/25 bg-emerald-400/10 px-2 py-2 text-[11px] font-black uppercase tracking-[0.12em] text-emerald-100 transition hover:bg-emerald-400/20">
          P Portal
        </button>
      </div>
    </div>
  )
}

/** The menus that open inside the rail's box (their layer ids). */
const RAIL_MENU_IDS = ['settings', 'world-menu', 'profile', 'avatar-gallery']

/** True from delayMs after the page's first 'oasis:world-playable' on (Scene's ScenePlayableSignal). */
function useAfterWorldPlayable(delayMs: number): boolean {
  const [after, setAfter] = useState(false)
  useEffect(() => {
    if (after) return
    let timer: number | null = null
    const onPlayable = () => { if (timer === null) timer = window.setTimeout(() => setAfter(true), delayMs) }
    window.addEventListener('oasis:world-playable', onPlayable)
    return () => { window.removeEventListener('oasis:world-playable', onPlayable); if (timer !== null) window.clearTimeout(timer) }
  }, [after, delayMs])
  return after
}

/** True from the first time flag is true on (a panel mounted once stays mounted, keeping its state). */
function useOnceTrue(flag: boolean): boolean {
  const [seen, setSeen] = useState(flag)
  useEffect(() => { if (flag && !seen) setSeen(true) }, [flag, seen])
  return seen || flag
}

export default function Scene() {
  const vrActive = useOasisVR(s => s.active)
  // Away mode's rest drives the Canvas's frameloop (see the Canvas below).
  const awayResting = useAwayState().resting
  const skyAfterWalkable = useWorldWalkable()
  // The frame cap (FrameCap.tsx): with one, the Canvas waits ('never') and FrameCapDriver draws it when a frame is due.
  const capFps = useFrameCapFps()
  const hostedMode = useIsHostedOasis()
  // The public Oasis's upload spells follow the doorman's live switch (lib/media-uploads-client.ts).
  const mediaUploadsOn = useMediaUploadsOn(hostedMode)
  const hostedRefusals = useMemo(() => hostedNotInBuild(mediaUploadsOn), [mediaUploadsOn])
  // ─═̷─ Village profile (?profile=village or NEXT_PUBLIC_OASIS_PROFILE=village): engine agents at
  // desks; hosted / combat / quest / realtime-NPC / forms / multiplayer layers stay unmounted. ─═̷─
  const villageProfile = !hostedMode && isVillageProfileClient()
  const capabilities = useOasisCapabilities()
  const mobileOasis = useIsMobileOasis()
  const isAdmin = capabilities.admin
  const canUseAgentPanels = capabilities.canUseAgentPanels
  const canUseLocalPanels = capabilities.canUseLocalPanels
  const canUseHermesPanel = canUseLocalPanels || hostedMode
  const canUseFullWizard = capabilities.canUseFullWizard
  const [isDragging, setIsDragging] = useState(false)
  useWorldEvents()

  // ─═̷─═̷─⚔️─═̷─═̷─{ QUEST TRACKER — auto-detect onboarding actions }─═̷─═̷─⚔️─═̷─═̷─
  useQuestTracker(!villageProfile)

  // ─═̷─═̷─💾─═̷─═̷─{ SETTINGS PERSISTENCE }─═̷─═̷─💾─═̷─═̷─
  const [settings, setSettings] = useState<OasisSettings>(() => {
    const deviceDefaults = getDeviceDefaultSettings()
    // The free mouse as everyone's default, switched once per browser (lib/camera-modes.ts adoptFreeMouseDefault): a
    // saved mouse-look third person becomes the free mouse the first time; after that what he picks stays picked.
    const adoptFreeMouse = (next: OasisSettings, savedMode: unknown): OasisSettings => {
      let adopted = false
      try { adopted = localStorage.getItem(FREE_MOUSE_ADOPTED_KEY) === '1' } catch { /* storage off */ }
      const decided = adoptFreeMouseDefault(savedMode, adopted)
      if (decided.adopt) { try { localStorage.setItem(FREE_MOUSE_ADOPTED_KEY, '1') } catch { /* storage off */ } }
      return decided.mode ? { ...next, controlMode: decided.mode } : next
    }
    if (typeof window !== 'undefined') {
      // Clean up Parzival-era key — start fresh with Oasis defaults
      if (localStorage.getItem('uploader-settings')) localStorage.removeItem('uploader-settings')
      const saved = localStorage.getItem('oasis-settings')
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Partial<OasisSettings>
          const next = adoptFreeMouse(mergeSettingsWithDefaults(deviceDefaults, parsed), parsed.controlMode)
          if (isProbablyMobileDevice() && localStorage.getItem(MOBILE_POSTFX_DEFAULTS_KEY) !== '1') {
            next.bloomEnabled = false
            next.vignetteEnabled = false
            localStorage.setItem(MOBILE_POSTFX_DEFAULTS_KEY, '1')
          }
          // Once, a phone that saved the counter off before it was on by default gets it on; a later choice sticks.
          if (isProbablyMobileDevice() && localStorage.getItem(MOBILE_FPS_DEFAULT_KEY) !== '1') {
            next.fpsCounterEnabled = true
            localStorage.setItem(MOBILE_FPS_DEFAULT_KEY, '1')
          }
          return next
        } catch {
          return deviceDefaults
        }
      }
      // A fresh start already has the counter on: record that now, so a later Off survives the next reload.
      if (isProbablyMobileDevice()) { try { localStorage.setItem(MOBILE_FPS_DEFAULT_KEY, String(1)) } catch {} }
      return adoptFreeMouse(deviceDefaults, undefined)
    }
    return deviceDefaults
  })
  const controlModeRef = useRef(settings.controlMode)
  const autoBuildWorldRef = useRef<string | null>(null)
  /** Writable worlds he set to play this session. Coming back does not force build. */
  const ownerPlayWorldsRef = useRef<Set<string>>(new Set())
  const ownerModeWorldRef = useRef<string | null>(null)

  useEffect(() => {
    void runLocalStorageAgentCacheMigration()
    void syncOnlyWhatShips()
  }, [])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      writeBrowserStorage('oasis-settings', JSON.stringify(settings))
    }
    controlModeRef.current = settings.controlMode
  }, [settings])

  const selectObject = useOasisStore(s => s.selectObject)
  const selectedObjectId = useOasisStore(s => s.selectedObjectId)
  const inspectedObjectId = useOasisStore(s => s.inspectedObjectId)
  const setInspectedObject = useOasisStore(s => s.setInspectedObject)
  const worldSkyBackground = useOasisStore(s => s.worldSkyBackground)
  const _focusedAgentWindowId = useOasisStore(s => s.focusedAgentWindowId)
  // InputManager is THE authority for what controls are active
  const inputState = useInputManager(s => s.inputState)
  const isAgentFocused = inputState === 'agent-focus'

  // ─═̷─═̷─🌍─═̷─═̷─{ WORLD LOADER — ensures conjured assets + world state loaded }─═̷─═̷─🌍─═̷─═̷─
  useWorldLoader()

  const isViewMode = useOasisStore(s => s.isViewMode)
  const isViewModeEditable = useOasisStore(s => s.isViewModeEditable)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  const viewingWorldMeta = useOasisStore(s => s.viewingWorldMeta)
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldReady = useOasisStore(s => s._worldReady)
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  // Static form mode: a Google Form world has a clean HUD (Menu, World, Character) and no spells, vitals or quests.
  const activeWorldIsGoogleForm = useOasisStore(s => isGoogleFormWorldObjects(s.spatialWebObjects))
  // A slide-deck world (powerpoint door) is a presentation: only Menu stays on the rail, and while presenting there is no thumbstick.
  const slideDeck = useIsSlideDeckWorld()
  const presenting = usePresenting()

  const activeWorldMeta = worldRegistry.find(world => world.id === activeWorldId)
  // A Collab Room guest page is read-only for its whole life (lib/collab/collab-session.ts): play mode, no build tools.
  const collabGuest = isCollabGuest()
  // The collab site (guests only; without an invite OasisClient shows the invite card instead of this scene): no first
  // minute, three spells, first quests or welcome links, a guest comes to see the host's world (Anorakdev P0, 18 Dec).
  const collabPage = isCollabSite()
  const activeWorldCanWrite = !collabGuest && visitCanWrite({ isAdmin, homeMetaCanWrite: Boolean(activeWorldMeta?.canWrite), isViewMode, isViewModeEditable })
  const activeWorldWriteKnown = collabGuest || Boolean(activeWorldMeta) || isViewMode
  const readOnlyForcesRp1 = Boolean(activeWorldWriteKnown && !activeWorldCanWrite)
  const effectiveRp1Mode = settings.rp1Mode || readOnlyForcesRp1
  // Play mode hides the build tools: every way into building leaves play first (the spellbook does it per spell).
  const rp1ModeRef = useRef(settings.rp1Mode)
  rp1ModeRef.current = settings.rp1Mode
  const leavePlayForBuilding = useCallback(() => {
    setSettings(prev => prev.rp1Mode ? { ...prev, rp1Mode: false } : prev)
  }, [])
  // What a click may select follows the mode (lib/play-mode.ts, read by event-bus.ts).
  useEffect(() => {
    setPlayModeActive(effectiveRp1Mode)
    if (!effectiveRp1Mode) return
    const store = useOasisStore.getState()
    store.selectObject(null)
    store.setInspectedObject(null)
    if (store.placementPending) store.cancelPlacement()
    if (store.paintBrushPanelOpen) store.setPaintBrushPanelOpen(false)
    if (store.terrainBrushPanelOpen) store.setTerrainBrushPanelOpen(false)
    if (store.paintMode) store.exitPaintMode()
  }, [effectiveRp1Mode])
  const isPortalZeroWorld = activeWorldId === WELCOME_HUB_WORLD_ID
  const playableWorldId = isViewMode ? (viewingWorldId || activeWorldId) : activeWorldId
  const playableWorldReady = isViewMode
    ? Boolean(viewingWorldMeta?.id || (isViewModeEditable && worldReady))
    : worldReady
  const armedSpell = useOasisStore(s => s.selectedSpellId)
  const armedSound = armedSpell ? settings.spellSounds?.[armedSpell] : undefined
  useEffect(() => {
    if (!skyAfterWalkable || !playableWorldReady) return
    if (!armedSpell || armedSpell === 'text-to-pic' || activeWorldIsGoogleForm) return
    if (armedSpell === 'firebolt' || armedSpell === 'lightning-bolt' || armedSpell === 'ice-bolt') return
    let cancelled = false
    const warmSound = () => {
      if (!cancelled) spellSoundUrlsFor(armedSpell, armedSound).forEach(preloadSoundUrl)
    }
    warmSound()
    void preloadSpellSoundManifest().then(warmSound)
    return () => { cancelled = true }
  }, [skyAfterWalkable, playableWorldReady, activeWorldIsGoogleForm, armedSpell, armedSound])

  useEffect(() => {
    if (!skyAfterWalkable || !playableWorldReady || !isOnboardingWorld(playableWorldId)) return
    return scheduleIdleWork(preloadOnboardingResources)
  }, [skyAfterWalkable, playableWorldReady, playableWorldId])

  // Hide mutation surfaces unless the active world explicitly says this session can write.
  // Settings stays separate: camera/UI preferences are always available.
  const hideEditTools = Boolean(
    !activeWorldWriteKnown ||
    (activeWorldWriteKnown && !activeWorldCanWrite) ||
    effectiveRp1Mode,
  )
  const canShowWizardConsole = Boolean(!hideEditTools && canUseFullWizard)
  // While the edit tools are unmounted (world access not known yet, a read-only world, play mode) no spell window may be left 'open' in the
  // store: it would stay set and all pop up together the moment the tools came back (the owner on the demo, 16 Dec: Elevation and Texture
  // showed nothing, then opening Portal Craft brought every one of them up at once).
  useEffect(() => {
    if (!hideEditTools) return
    const store = useOasisStore.getState()
    if (store.paintBrushPanelOpen) store.setPaintBrushPanelOpen(false)
    if (store.terrainBrushPanelOpen) store.setTerrainBrushPanelOpen(false)
    if (store.text3dPanelOpen) store.setText3dPanelOpen(false)
    setSkyPanelOpen(false)
    setLightsPanelOpen(false)
  }, [hideEditTools])

  // ─═̷─═̷─✨─═̷─═̷─{ WIZARD CONSOLE + ASSET EXPLORER STATE }─═̷─═̷─✨─═̷─═̷─
  const [wizardOpen, setWizardOpen] = useState(false)
  const [pendingWizardTab, setPendingWizardTab] = useState<WizardMode | undefined>(undefined)
  // Asset Explorer removed — merged into WizardConsole
  const [actionLogOpen, setActionLogOpen] = useState(false)
  const [merlinOpen, setMerlinOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  // The rail is one stacking context with the menus it holds (Settings, World, Profile): on the HUD, so Mindcraft
  // covers its buttons (the owner, 2026-11-23); on the place layer while one of its menus is open, so that menu is
  // over the panels and Mindcraft.
  const railMenuOpen = useSyncExternalStore(subscribeLayers, () => RAIL_MENU_IDS.some(isLayerOpen), () => false)
  // The menu layer (src/lib/ui-kit/layers.ts), above the main menu that opens it: Esc closes Help first.
  useLayer('help', 'menu', helpOpen, () => setHelpOpen(false))
  // The main menu's Help tile opens it; Escape closes it (before Escape means the main menu again).
  useEffect(() => {
    const open = () => setHelpOpen(true)
    window.addEventListener(OPEN_HELP_EVENT, open)
    return () => window.removeEventListener(OPEN_HELP_EVENT, open)
  }, [])
  useEffect(() => {
    if (!helpOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopImmediatePropagation()
      setHelpOpen(false)
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [helpOpen])
  const [claudeCodeOpen, setClaudeCodeOpen] = useState(false)
  const [codexOpen, setCodexOpen] = useState(false)
  const [anorakProOpen, setAnorakProOpen] = useState(false)
  const [devcraftOpen, setDevcraftOpen] = useState(false)
  const [hermesOpen, setHermesOpen] = useState(false)
  const [openclawOpen, setOpenclawOpen] = useState(false)
  const [geminiOpen, setGeminiOpen] = useState(false)
  const [agentLauncherOpen, setAgentLauncherOpen] = useState(false)
  const [agentLauncherMode, setAgentLauncherMode] = useState<AgentLauncherMode>('3d')
  const [spellbookOpen, setSpellbookOpen] = useState(false)
  const [deferredSpell] = useState(createDeferredSpellSelection)
  useEffect(() => () => deferredSpell.cancel(), [activeWorldId, deferredSpell])
  // oasis:open-spellbook opens the book (its detail.page, if any, is read by the book); the book's opening is told
  // back as oasis:spellbook-opened (the first-minute prototype ends its guided part on it).
  useEffect(() => {
    const onOpen = () => setSpellbookOpen(true)
    window.addEventListener('oasis:open-spellbook', onOpen)
    return () => window.removeEventListener('oasis:open-spellbook', onOpen)
  }, [])
  useEffect(() => {
    if (spellbookOpen) window.dispatchEvent(new Event('oasis:spellbook-opened'))
  }, [spellbookOpen])
  // A phone: the moment something is chosen to place, every spell window closes so the world shows (the owner's guests,
  // 28 Nov: "as soon as they tap the object... the text-to-3D window should just disappear"); PhonePlacementBar says
  // what to do next. They come back when Spells opens again.
  useEffect(() => useOasisStore.subscribe((state, prev) => {
    if (!state.placementPending || prev.placementPending || !isProbablyMobileDevice()) return
    window.dispatchEvent(new CustomEvent('oasis:close-spelltabs'))
    setSpellbookOpen(false)
    setWizardOpen(false)
  }), [])
  const [realtimeOpen, setRealtimeOpen] = useState(false)
  // On the deployed Oasis these panels mount 2 s after the world is walkable (or when they open, if sooner), so their
  // chunks stay off a stranger's first load (Innkeeper, 4 Dec; forge/lazy-panels.tsx) and they are listening before
  // anything can call them (Merge Goat on 3b0aca2d: Realtime hears 'oasis:realtime-start-talking', Gemini Live
  // 'oasis:gemini-live-prompt', the Wizard console 'oasis:open-wizard-assets-tab' without being opened first). A local
  // Oasis mounts them at once, as before.
  const afterWalkable = useAfterWorldPlayable(2000)
  const wizardMounted = useOnceTrue(wizardOpen || afterWalkable)
  const openclawMounted = useOnceTrue(openclawOpen || afterWalkable)
  const geminiMounted = useOnceTrue(geminiOpen || afterWalkable)
  const realtimeMounted = useOnceTrue(realtimeOpen || afterWalkable)
  const [lipSyncLabOpen, setLipSyncLabOpen] = useState(false)
  const [parzivalOpen, setParzivalOpen] = useState(false)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [settingsMenuOpacity, setSettingsMenuOpacity] = useState(() => readSettingsMenuOpacity())
  // Standalone scene-panel state. WorldMenu fires CustomEvents to open these
  // instead of the full WizCon — sky/lights visitors only need their specific
  // selector, not the whole forge surface.
  const [skyPanelOpen, setSkyPanelOpen] = useState(false)
  const [lightsPanelOpen, setLightsPanelOpen] = useState(false)
  const focusRookieMerlinWindow = useCallback(() => {
    const store = useOasisStore.getState()
    const existing = store.placedAgentWindows.find(window => window.id === ROOKIE_MERLIN_WINDOW_ID)
    if (!existing) {
      store.addAgentWindow({
        id: ROOKIE_MERLIN_WINDOW_ID,
        agentType: 'npc',
        npcId: 'rookie-wizard-merlin',
        linkedAvatarId: ROOKIE_MERLIN_AVATAR_ID,
        anchorMode: 'next-to',
        position: [1.8, 2.35, 10.15],
        rotation: [0, Math.PI, 0],
        scale: 0.16,
        width: 470,
        height: 680,
        label: 'Merlin',
        renderMode: 'live-html',
        frameStyle: 'hologram',
        frameThickness: 5,
        windowOpacity: 0.92,
        windowBlur: 8,
      })
    }
    store.focusAgentWindow(ROOKIE_MERLIN_WINDOW_ID)
  }, [])

  useEffect(() => {
    if (!hostedMode || !worldReady || !activeWorldCanWrite || typeof window === 'undefined') return
    let openclawConnected = false
    try {
      openclawConnected = window.localStorage.getItem(OPENCLAW_CONNECTED_KEY) === '1'
    } catch {
      openclawConnected = false
    }
    if (!openclawConnected) return

    const store = useOasisStore.getState()
    if (store.placedAgentWindows.some(window => window.agentType === 'openclaw')) return

    const pose = getPlayerAvatarPose()
    const base = pose?.position || [0, 0, 0]
    const forward = pose?.forward || [0, 0, -1]
    const length = Math.hypot(forward[0], forward[2]) || 1
    const fx = forward[0] / length
    const fz = forward[2] / length
    const x = base[0] + fx * 5
    const z = base[2] + fz * 5
    const yawTowardPlayer = Math.atan2(base[0] - x, base[2] - z)

    store.addAgentWindow({
      id: `agent-openclaw-${Date.now()}`,
      agentType: 'openclaw',
      position: [x, 2.4, z],
      rotation: [0, yawTowardPlayer, 0],
      scale: 0.16,
      width: 750,
      height: 850,
      label: 'OpenClaw',
      renderMode: 'live-html',
      frameStyle: 'void',
      frameThickness: 7,
      windowOpacity: 0.92,
      windowBlur: 8,
    })
  }, [activeWorldCanWrite, activeWorldId, hostedMode, worldReady])

  const recordRookieQuestStep = useCallback((stepId: string) => {
    void fetch('/api/player/progression', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'complete_step', questId: 'quest-zero', stepId }),
    })
      .then(response => response.json().catch(() => null))
      .then(data => {
        if (data?.progression) {
          window.dispatchEvent(new CustomEvent('oasis:player-progression', { detail: data.progression }))
        }
        if (data?.result?.xp) {
          window.dispatchEvent(new CustomEvent('oasis:xp-awarded', { detail: data.result.xp }))
        }
      })
      .catch(() => {})
  }, [])

  const startRookieTalk = useCallback(() => {
    useAudioManager.getState().play('buttonClick')
    focusRookieMerlinWindow()
    recordRookieQuestStep('meet-merlin')
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('oasis:realtime-start-talking'))
    }, 80)
  }, [focusRookieMerlinWindow, recordRookieQuestStep])
  const startRookieQuest = useCallback(() => {
    useAudioManager.getState().play('buttonClick')
    void fetch('/api/player/progression', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'start_quest', questId: 'quest-zero' }),
    }).catch(() => {})
    recordRookieQuestStep('meet-merlin')
    requestPortalGateReveal(ROOKIE_QUEST_ZERO_GATE_ID)
  }, [recordRookieQuestStep])
  const openPortalZeroGate = useCallback(() => {
    useAudioManager.getState().play('buttonClick')
    requestPortalGateReveal(ROOKIE_PORTAL_ZERO_GATE_ID)
  }, [])

  // WorldMenu's Scene buttons (sky/ground/lights) fire this custom event to
  // ask Scene to open WizCon. Legacy listener — kept so any other dispatcher
  // (deeplinks, future agents) still reaches WizCon.
  useEffect(() => {
    if (typeof window === 'undefined') return
    // Also what completes the first quest, now that the Wizard button on the rail is gone.
    const open = () => { leavePlayForBuilding(); setWizardOpen(true); completeQuest('open-wizard') }
    window.addEventListener('oasis:open-wizard', open)
    return () => window.removeEventListener('oasis:open-wizard', open)
  }, [])

  // New event hooks for the standalone Sky / Lights panels.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const openSky = () => { leavePlayForBuilding(); setSkyPanelOpen(true) }
    const openLights = () => { leavePlayForBuilding(); setLightsPanelOpen(true) }
    window.addEventListener('oasis:open-sky-panel', openSky)
    window.addEventListener('oasis:open-lights-panel', openLights)
    return () => {
      window.removeEventListener('oasis:open-sky-panel', openSky)
      window.removeEventListener('oasis:open-lights-panel', openLights)
    }
  }, [])

  // The Place menu is not mounted in play (hideEditTools): a request for it in play leaves play and is sent again
  // once the menu is there, instead of opening nothing (Battlemage's "click does nothing", 24 Nov).
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onPlace = (event: Event) => {
      const detail = (event as CustomEvent<Record<string, unknown> | undefined>).detail
      if (!rp1ModeRef.current || detail?.afterLeavingPlay) return
      leavePlayForBuilding()
      window.setTimeout(() => window.dispatchEvent(new CustomEvent('oasis:open-place-menu', { detail: { ...(detail || {}), afterLeavingPlay: true } })), 60)
    }
    window.addEventListener('oasis:open-place-menu', onPlace)
    return () => window.removeEventListener('oasis:open-place-menu', onPlace)
  }, [])

  useEffect(() => {
    if (!hostedMode) return
    if (typeof window === 'undefined') return
    try {
      setOpenclawOpen(window.localStorage.getItem(OPENCLAW_PANEL_OPEN_KEY) === '1')
    } catch {
      setOpenclawOpen(false)
    }
  }, [hostedMode])

  // Panel toggle with sound
  const togglePanel = (setter: React.Dispatch<React.SetStateAction<boolean>>) => {
    setter(prev => {
      useAudioManager.getState().play(prev ? 'panelClose' : 'panelOpen')
      return !prev
    })
  }
  const handleSettingsMenuOpacity = (opacity: number) => {
    const next = Math.max(0.5, Math.min(1, opacity))
    setSettingsMenuOpacity(next)
    writeSettingsMenuOpacity(next)
  }
  const toggleOpenclawPanel = () => {
    setOpenclawOpen(prev => {
      const next = !prev
      useAudioManager.getState().play(prev ? 'panelClose' : 'panelOpen')
      if (hostedMode && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(OPENCLAW_PANEL_OPEN_KEY, next ? '1' : '0')
        } catch {
          // Ignore storage failures; the button still works for this tab.
        }
      }
      return next
    })
  }
  const closeOpenclawPanel = () => {
    setOpenclawOpen(false)
    if (hostedMode && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(OPENCLAW_PANEL_OPEN_KEY, '0')
      } catch {
        // Ignore storage failures.
      }
    }
  }
  const withRealtimeKey = (onReady: () => void) => {
    const { activeWorldId: worldId, placementPending } = useOasisStore.getState()
    return deferredSpell.run(getFeatureKeyStates(), keys => {
      const current = useOasisStore.getState()
      if (current.activeWorldId !== worldId || current.placementPending !== placementPending) return
      const key = keys[REALTIME_SPELL_ID]
      if (key?.ready) onReady()
      else if (key) openKeychain(key.keychainKey || REALTIME_KEYCHAIN_ID)
      else showNotice('Could not check the OpenAI API key. Try again.', 'warn', { hint: true })
    })
  }
  const openQuickAgentPanel = (agentType: QuickAgentType) => {
    deferredSpell.cancel()
    if (agentType === 'hermes') setHermesOpen(true)
    else if (agentType === 'gemini') setGeminiOpen(true)
    else if (agentType === 'openclaw') setOpenclawOpen(true)
    else if (agentType === 'anorak') setClaudeCodeOpen(true)
    else if (agentType === 'codex') setCodexOpen(true)
    else if (agentType === 'anorak-pro') setAnorakProOpen(true)
    // Off the hosted door the one realtime call panel opens (any provider, voice or video); hosted keeps the OpenAI panel.
    else if (agentType === 'realtime') {
      if (hostedMode) void withRealtimeKey(() => setRealtimeOpen(true))
      else requestRealtimeCall()
    }
    setAgentLauncherOpen(false)
  }
  const placeQuickAgentWindow = (agentType: PlaceAgentType) => {
    deferredSpell.cancel()
    useAudioManager.getState().play('place')
    const label = agentType === 'browser' ? 'Browser' : QUICK_AGENT_ITEMS.find(agent => agent.type === agentType)?.label || agentType
    useOasisStore.getState().enterPlacementMode({
      type: 'agent',
      name: label,
      agentType,
      agentRenderMode: 'live-html',
      ...(agentType === 'browser' ? { agentBrowserSurfaceMode: 'live-browser' as const, agentFrameStyle: 'baroque', agentFrameThickness: 7 } : {}),
    })
    setAgentLauncherOpen(false)
  }

  const playSpellbookSoundRaw = (spellId: SpellId) => {
    const audio = useAudioManager.getState()
    // The owner (14 Dec): Text to Pic has no sound at all, in any context. Not a pick, not a saved choice, not the click.
    if (spellId === 'text-to-pic') return
    if (spellId === 'firebolt' || spellId === 'lightning-bolt' || spellId === 'ice-bolt') {
      audio.play('buttonClick')
      return
    }
    // The owner's own sound for it, else the shipped pick for this spell (public/audio/spells-cc0/manifest.json).
    const sound = spellSoundFor(spellId, settings.spellSounds?.[spellId])
    if (sound) audio.playUrl(sound.url, 0.82 * sound.volume)
    else audio.play('buttonClick')
  }

  const playSpellbookSound = (spellId: SpellId) => playSpellSelectSoundSafe(() => playSpellbookSoundRaw(spellId))

  // One active spell (lib/spell-exclusive.ts): the moment another spell, or the hand, is picked, the old one is put away: its tool off, its
  // window shut. Runs on the store change itself, so every way of picking (dock, book, cards, keys, VR) obeys it, local and hosted.
  useEffect(() => watchActiveSpell(useOasisStore, {
    closeSky: () => setSkyPanelOpen(false),
    closeLights: () => setLightsPanelOpen(false),
    closeSpelltabs: () => window.dispatchEvent(new Event('oasis:close-spelltabs')),
  }), [])

  // An edit-tool spell picked before this page knows whether the world is writable (the world list is still coming): its window cannot
  // mount yet. Ask for the list and cast again once it has answered (or say so), instead of setting a window 'open' that nothing shows.
  const editVisitKeyNow = editVisitKey({ activeWorldId, isViewMode, viewingWorldId })
  const waitingEditSpell = useRef<(WaitingEditSpell & { timer: ReturnType<typeof setTimeout> }) | null>(null)
  const stopWaitingEditSpell = () => {
    if (waitingEditSpell.current) clearTimeout(waitingEditSpell.current.timer)
    waitingEditSpell.current = null
  }
  const handleSpellbookCast = (spellId: SpellId) => {
    deferredSpell.cancel()
    stopWaitingEditSpell()
    const store = useOasisStore.getState()
    const isCombat = SPELL_DEFS[spellId]?.category === 'combat'
    const hostedUserLocked = !canUseFullWizard && isHostedUserLockedSpell(spellId)
    // The public Oasis offers no agent, browser window or upload (greyed in the book; this holds for any other way in).
    const refused = hostedMode ? hostedNotInBuild(mediaUploadsOnNow())[spellId]
      : villageProfile ? undefined : LEGACY_LOCAL_NOT_IN_BUILD[spellId]
    if (refused) {
      playSpellbookSound(spellId)
      store.setSelectedSpellId(spellId)
      setSpellbookOpen(false)
      showNotice(refused, 'warn', { hint: true })
      return
    }

    if (hostedUserLocked) {
      playSpellbookSound(spellId)
      store.setSelectedSpellId(spellId)
      setSpellbookOpen(false)
      showNotice('That spell is local/admin only for now', 'warn', { hint: true })
      return
    }

    if (isCombat) {
      // Combat: arm the spell, enable RP1 so LMB / VR trigger casts, and clear any pending placement.
      // Selection audio failures are caught inside armCombatSpellSelection so RP1 and placement cancel still run.
      armCombatSpellSelection({
        spellId,
        playSound: () => playSpellbookSoundRaw(spellId),
        setSelectedSpellId: id => store.setSelectedSpellId(id),
        closeSpellbook: () => setSpellbookOpen(false),
        readOnlyForcesRp1,
        enableRp1: () => setSettings(prev => prev.rp1Mode ? prev : { ...prev, rp1Mode: true }),
        cancelPlacement: () => store.cancelPlacement(),
      })
      return
    }

    playSpellbookSound(spellId)
    store.setSelectedSpellId(spellId)
    setSpellbookOpen(false)

    if (EDIT_TOOL_SPELLS.has(spellId) && !activeWorldWriteKnown && !isViewMode) {
      store.refreshWorldRegistry()
      showNotice('Checking whether you can edit this world…', 'info', { hint: true })
      waitingEditSpell.current = {
        spellId,
        visitKey: editVisitKeyNow,
        timer: setTimeout(() => {
          if (waitingEditSpell.current?.spellId !== spellId) return
          waitingEditSpell.current = null
          showNotice("Couldn't check whether you can edit this world. Try again in a moment.", 'warn', { hint: true })
        }, 8000),
      }
      return
    }

    // ─═̷─ Read-only world gate. When the player can't write to the active
    // world, every non-combat spell mutates state the world won't accept —
    // and worse, the spell's panel is unmounted by hideEditTools so it
    // would just look broken. Block at the spellbook level + flash a
    // notice instead. Combat still flows (visual-only, no world mutations).
    // Also short-circuits the elevation-brush-mode-without-panel leak: the
    // store side-effects don't run at all here. ─═̷─
    if (readOnlyForcesRp1 && !isCombat) {
      showNotice("You don't have write access to this world", 'warn', { hint: true })
      return
    }

    // ─═̷─ RP1 exit gate. RP1 hides every edit/creation panel via hideEditTools
    // (Scene.tsx ~line 1641: hideEditTools = ... || effectiveRp1Mode). If the
    // player is in RP1 and clicks a creation spell, WizCon / TerrainBrushPanel /
    // SkyPanel etc would all be invisible → spell appears to "do nothing /
    // throws you back to third person." Toggle RP1 off here for every
    // non-combat spell. Combat spells (firebolt/lightning/ice) need RP1 ON
    // so the LMB cast pipeline fires — those are handled below.
    if (!isCombat && settings.rp1Mode && !readOnlyForcesRp1) {
      setSettings(prev => prev.rp1Mode ? { ...prev, rp1Mode: false } : prev)
    }

    // ─═̷─ Defer cross-component window events one tick so React's pending
    // re-render (from updateSetting/setSpellbookOpen above) commits first
    // and the listening panel — PlaceMenu, UploadPanel, WizardConsole — has
    // actually mounted before the event fires. Without this, exiting RP1
    // unmasks a panel via hideEditTools toggling, but the dispatchEvent
    // races ahead of the panel's useEffect registering its listener and
    // the event is lost. That's the "click does nothing" complaint.
    const dispatchNextTick = (event: Event) => {
      setTimeout(() => window.dispatchEvent(event), 0)
    }

    const harness = SUMMON_HARNESSES.find(item => item.spellId === spellId)
    if (harness) {
      if (villageProfile) openSummonMenu(harness.kind, { here: true })
      else if (harness.legacyWindow) placeQuickAgentWindow(harness.legacyWindow)
      return
    }

    switch (spellId) {
      // ─═̷─ Recipe / catalog ─═̷─
      case 'catalog-place':
        dispatchNextTick(new CustomEvent('oasis:open-place-menu'))
        return

      // ─═̷─ Creative + world-root dedicated panels ─═̷─
      case 'brush-wand':
        store.setPaintBrushPanelOpen(true)
        return
      case 'sky-background':
        setSkyPanelOpen(true)
        return
      case 'ground-texture':
        store.setTerrainBrushPanelOpen(true)
        store.setTerrainBrushMode('texture')
        return
      case 'ground-elevation':
        store.setTerrainBrushPanelOpen(true)
        store.setTerrainBrushMode('sculpt')
        return
      case 'lights':
        setLightsPanelOpen(true)
        return
      case 'text-3d':
        store.setText3dPanelOpen(true)
        return

      // ─═̷─ Premium standalone spelltabs (Agent B builds these) ─═̷─
      case 'text-to-3d':
      case 'text-to-pic':
      case 'text-to-music':
      case 'text-to-video':
        openSpelltabSoon(spellId)
        return

      // ─═̷─ Text to 3D Level 2 and Pic to 3D: their own windows (the owner, 27 Nov), no longer the Wizard Console ─═̷─
      case 'meshy-object':
      case 'pic-to-3d':
        openSpelltabSoon(spellId)
        return
      // Its own window, not the placing palette (the owner, 27 Nov: "a custom Select Portal pop-up").
      case 'portal-create':
        openSpelltabSoon(spellId)
        return

      // ─═̷─ Media: MP3, MP4, JPEG, each its own window (an upload button and the library; the owner, 27 Nov) ─═̷─
      case 'own-audio-upload':
      case 'own-video-upload':
      case 'own-image-upload':
        openSpelltabSoon(spellId)
        return

      case 'browser':
        placeQuickAgentWindow('browser')
        return
      case REALTIME_SPELL_ID:
        // Off the hosted door the spell opens the one realtime call panel (any provider, voice or video; it asks
        // for its own keys). Hosted keeps the placed OpenAI voice window, which the new panel never replaces there.
        if (!hostedMode) requestRealtimeCall()
        else void withRealtimeKey(() => placeQuickAgentWindow('realtime'))
        return

      default:
        return
    }
  }

  // oasis:cast-spell { spellId }: a spell cast through the book's own path from elsewhere (three spells' cards).
  const castSpellRef = useRef(handleSpellbookCast)
  castSpellRef.current = handleSpellbookCast
  // Fenced from the moment of the pick: a Select, another spell, or any change of visit (even a there-and-back that never renders the
  // other world) drops it at once.
  useEffect(() => watchEditSpellWait(useOasisStore, () => waitingEditSpell.current, stopWaitingEditSpell), [])
  // The world list answered: the spell that was waiting for it goes ahead, but only in the visit it was picked in and while it is still the
  // armed spell; a Select, another spell or another world (a preview) drops it, and its timer with it.
  useEffect(() => {
    const waiting = waitingEditSpell.current
    if (!waiting) return
    const verdict = editSpellRetry(waiting, { selectedSpellId: armedSpell, visitKey: editVisitKeyNow, writeKnown: activeWorldWriteKnown })
    if (verdict === 'wait') return
    stopWaitingEditSpell()
    if (verdict === 'resume') castSpellRef.current(waiting.spellId)
  }, [activeWorldWriteKnown, worldRegistry, armedSpell, editVisitKeyNow])
  useEffect(() => stopWaitingEditSpell, [activeWorldId])
  useEffect(() => {
    const onCast = (event: Event) => {
      const id = (event as CustomEvent<{ spellId?: string }>).detail?.spellId
      if (isSpellId(id)) castSpellRef.current(id)
    }
    window.addEventListener('oasis:cast-spell', onCast)
    return () => window.removeEventListener('oasis:cast-spell', onCast)
  }, [])


  ownerModeWorldRef.current = activeWorldCanWrite && !readOnlyForcesRp1 ? (playableWorldId || activeWorldId || null) : null
  const noteOwnerMode = (play: boolean) => {
    const worldKey = ownerModeWorldRef.current
    if (!worldKey) return
    if (play) ownerPlayWorldsRef.current.add(worldKey)
    else ownerPlayWorldsRef.current.delete(worldKey)
  }
  const updateSetting = <K extends keyof OasisSettings>(key: K, value: OasisSettings[K]) => {
    // Sync InputManager when control mode changes
    if (key === 'controlMode') {
      useInputManager.getState().syncFromControlMode(value as ControlMode)
    }
    if (key === 'rp1Mode' && typeof value === 'boolean') noteOwnerMode(value)
    setSettings(prev => ({ ...prev, [key]: value }))
  }
  // VR Settings > Sound reads and sets the four levels through a small bridge (the R3F canvas cannot see this React state).
  useEffect(() => {
    publishVrVolumes({ master: settings.masterVolume, music: settings.musicVolume, ambient: settings.ambientVolume, sfx: settings.sfxVolume })
  }, [settings.masterVolume, settings.musicVolume, settings.ambientVolume, settings.sfxVolume])
  useEffect(() => {
    const off = registerVrVolumeHandler((key, value) => {
      const setting = { master: 'masterVolume', music: 'musicVolume', ambient: 'ambientVolume', sfx: 'sfxVolume' } as const
      setSettings(prev => ({ ...prev, [setting[key]]: value }))
    })
    return () => { off(); publishVrVolumes(null) }
  }, [])

  useEffect(() => {
    if (!playableWorldReady || !activeWorldCanWrite || readOnlyForcesRp1) return
    const worldKey = playableWorldId || activeWorldId
    if (!worldKey || autoBuildWorldRef.current === worldKey) return
    autoBuildWorldRef.current = worldKey
    // A writable world starts in build, so a click selects the object. A hosted read-only world never
    // reaches here and stays in play. A world he already set to play this session stays in play.
    if (ownerPlayWorldsRef.current.has(worldKey)) {
      setSettings(prev => prev.rp1Mode ? prev : { ...prev, rp1Mode: true })
      return
    }
    setSettings(prev => prev.rp1Mode ? { ...prev, rp1Mode: false } : prev)
  }, [activeWorldCanWrite, activeWorldId, playableWorldId, playableWorldReady, readOnlyForcesRp1])

  useEffect(() => {
    const handleMobileCameraMode = (event: Event) => {
      const detail = (event as CustomEvent<{ mode?: string; rp1Mode?: boolean }>).detail
      const mode = detail?.mode
      if (mode !== 'orbit' && mode !== 'noclip' && mode !== 'third-person' && mode !== 'third-person-free') return
      useInputManager.getState().syncFromControlMode(mode)
      controlModeRef.current = mode
      if (typeof detail?.rp1Mode === 'boolean') noteOwnerMode(detail.rp1Mode)
      setSettings(prev => ({
        ...prev,
        controlMode: mode,
        ...(typeof detail?.rp1Mode === 'boolean' ? { rp1Mode: detail.rp1Mode } : {}),
      }))
    }
    window.addEventListener('oasis:set-camera-mode', handleMobileCameraMode)
    return () => window.removeEventListener('oasis:set-camera-mode', handleMobileCameraMode)
  }, [])

  // ─═̷─═̷─🎮─═̷─═̷─{ CAMERA KEYS: Shift+C cycles the walking views, Ctrl+Shift+C toggles noclip }─═̷─═̷─🎮─═̷─═̷─
  // The owner, 3 Dec 2026: C alone no longer cycles the views ("not something you accidentally hit and you're in
  // noclip"); Shift+C goes third person free mouse -> third person mouse-look -> orbit; noclip keeps its own key and
  // goes back to the view it left (lib/camera-modes.ts). Orbit is skipped while the paint wand is held.
  const noclipBeforeRef = useRef<ControlMode | null>(null)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null
      if (!el) return false
      const tag = el.tagName
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type
        return !['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'].includes(type)
      }
      return tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || isTypingTarget(e.target) || useInputManager.getState().hasActiveUILayer()) return
      const action = cameraKeyAction({ cameraKey: matchesControl(e.code, 'camera-mode'), shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey })
      if (!action) return
      e.preventDefault()
      let next: ControlMode
      if (action === 'noclip') {
        const toggled = noclipToggle(controlModeRef.current, noclipBeforeRef.current)
        noclipBeforeRef.current = toggled.before
        next = toggled.next
      } else {
        next = nextWalkingView(controlModeRef.current, useOasisStore.getState().paintHeldActive)
        noclipBeforeRef.current = null
      }
      controlModeRef.current = next
      useInputManager.getState().syncFromControlMode(next)
      useAudioManager.getState().play('modeSwitch')
      setSettings(prev => ({ ...prev, controlMode: next }))
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // ─═̷─═̷─🪄─═̷─═̷─{ PAINT WAND: orbit → noclip auto-flip when armed }─═̷─═̷─🪄─═̷─═̷─
  // Subscribe to the paint-armed flag. When it flips on while we're in orbit,
  // switch to noclip so the wand actually works. Leaving paint mode does NOT
  // automatically restore orbit — the user is free to stay in noclip / TP.
  useEffect(() => {
    const unsubscribe = useOasisStore.subscribe(
      (state, prev) => {
        if (state.paintHeldActive && !prev?.paintHeldActive && controlModeRef.current === 'orbit') {
          controlModeRef.current = 'noclip'
          const input = useInputManager.getState()
          input.syncFromControlMode('noclip')
          input.requestPointerLock()
          setSettings(prev => ({ ...prev, controlMode: 'noclip' }))
        }
      },
    )
    return () => unsubscribe()
  }, [])

  const deleteSelectedObject = useCallback(() => {
    if (hideEditTools) return false

    const store = useOasisStore.getState()
    const id = store.selectedObjectId
    if (!id) return false

    const isPortal = store.portalGates.some(gate => gate.id === id)
    const isCatalog = store.placedCatalogAssets.some(asset => asset.id === id)
    const isCrafted = store.craftedScenes.some(scene => scene.id === id)
    const isConjured = store.worldConjuredAssetIds.includes(id)
    const isLight = store.worldLights.some(light => light.id === id)
    const isAgentWindow = store.placedAgentWindows.some(win => win.id === id)
    const isAgentAvatar = store.placedAgentAvatars.some(av => av.id === id)
    const isSpatialWeb = store.spatialWebObjects.some(object => object.id === id)
    const isPaintStroke = store.paintStrokes.some(stroke => stroke.id === id)
    const isText3D = store.text3dObjects.some(text => text.id === id)
    if (!isPortal && !isCatalog && !isCrafted && !isConjured && !isLight && !isAgentWindow && !isAgentAvatar && !isSpatialWeb && !isPaintStroke && !isText3D) return false

    if (isPortal) store.removePortalGate(id)
    else if (isCatalog) store.removeCatalogAsset(id)
    else if (isCrafted) store.removeCraftedScene(id)
    else if (isConjured) store.removeConjuredAssetFromWorld(id)
    else if (isLight) store.removeWorldLight(id)
    else if (isAgentWindow) store.removeAgentWindow(id)
    else if (isAgentAvatar) {
      const avatar = store.placedAgentAvatars.find(av => av.id === id)
      const linkedWindow = store.placedAgentWindows.find(win => win.linkedAvatarId === id || win.id === avatar?.linkedWindowId)
      if (linkedWindow) store.removeAgentWindow(linkedWindow.id)
      else store.removeAgentAvatar(id)
    }
    else if (isSpatialWeb) store.removeSpatialWebObject(id)
    else if (isPaintStroke) store.removePaintStroke(id)
    else if (isText3D) store.removeText3dObject(id)

    store.selectObject(null)
    store.setInspectedObject(null)
    useAudioManager.getState().play('delete')
    return true
  }, [hideEditTools])

  // ─═̷─═̷─🎯─═̷─═̷─{ POINTER LOCK — owned by InputManager }─═̷─═̷─🎯─═̷─═̷─
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null
      if (!el) return false
      const tag = el.tagName
      if (tag === 'INPUT') {
        const type = (el as HTMLInputElement).type
        return !['range', 'color', 'checkbox', 'radio', 'file', 'button', 'image', 'reset', 'submit'].includes(type)
      }
      return tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
    }
    const handleDeleteKey = (event: KeyboardEvent) => {
      if (!matchesControl(event.code, 'delete') && event.code !== 'Backspace') return
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
      if (isTypingTarget(event.target)) return
      if (!deleteSelectedObject()) return

      event.preventDefault()
      event.stopPropagation()
    }

    window.addEventListener('keydown', handleDeleteKey)
    return () => window.removeEventListener('keydown', handleDeleteKey)
  }, [deleteSelectedObject])

  const pointerLocked = useInputManager(s => s.pointerLocked)

  useEffect(() => {
    return useInputManager.getState().initGlobalListeners()
  }, [])

  // ─═̷─═̷─🔄─═̷─═̷─{ INITIAL SYNC — InputManager must match loaded settings on mount }─═̷─═̷─🔄─═̷─═̷─
  useEffect(() => {
    // Direct set (not syncFromControlMode) — don't auto-request pointer lock on page load. The free-mouse mode is the
    // third-person state with the free-mouse rule (lib/camera-modes.ts).
    const im = useInputManager.getState()
    const base = baseCameraOf(settings.controlMode)
    const freeMouse = isFreeMouseMode(settings.controlMode)
    if (im.inputState !== base || im.freeMouse !== freeMouse) {
      useInputManager.setState({ inputState: base, freeMouse })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []) // Only on mount — settings.controlMode is the initial value from localStorage

  useEffect(() => {
    const im = useInputManager.getState()
    const current = im.inputState
    const isBaseCamera = current === 'orbit' || current === 'noclip' || current === 'third-person'
    const base = baseCameraOf(settings.controlMode)
    if (isBaseCamera && current !== base) {
      useInputManager.setState({ inputState: base })
    }
    const freeMouse = isFreeMouseMode(settings.controlMode)
    if (im.freeMouse !== freeMouse) useInputManager.setState({ freeMouse })
  }, [inputState, settings.controlMode])

  // ─═̷─═̷─🧪─═̷─═̷─{ TEST HARNESS — Parzival's Hands }─═̷─═̷─🧪─═̷─═̷─
  useEffect(() => { installTestHarness() }, [])
  // A movement key is never left down after its release was lost: focus gone (Alt-Tab, an iframe), tab hidden, or a
  // keyup stopped on its way (lib/held-keys.ts; the owner, 28 Nov: "my avatar is gliding now. I'm not pushing W").
  const fpsKeyboardMap = useFpsKeyboardMap()
  useEffect(() => installHeldKeysRelease(window, fpsKeyboardMap.flatMap(entry => entry.keys), {
    doc: document,
    onLetGo: () => useMobileControls.getState().reset(),
  }), [fpsKeyboardMap])

  // ─═̷─═̷─🎮─═̷─═̷─{ CANVAS }─═̷─═̷─🎮─═̷─═̷─
  const CanvasContent = (
    <Canvas
      id="uploader-canvas"
      // The visible viewport, the same box as the crosshair (fixed, inset 0): R3F's own inline size (100% of a
      // 100vh parent) ran behind a phone browser's bars, so shots and bolts (along the camera's centre) landed
      // below the drawn crosshair (the owner, 28 Nov, on his phone: "it doesn't shoot where the crosshair is").
      style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, width: 'auto', height: 'auto' }}
      // Away mode: R3F's Canvas re-applies its frameloop (default 'always') on every render, which undid a rest
      // AwayModeDriver set (frames kept drawing under 'Resting', 2026-11-21). The Canvas follows the rest itself.
      frameloop={vrActive ? 'always' : awayResting || capFps !== null ? 'never' : 'always'}
      // The start position also tells the avatar's camera it was never placed (lib/landing-camera.ts).
      camera={{ position: [...CANVAS_START_CAMERA_POSITION], fov: 50, near: 0.1, far: 500 }}
      // No dpr prop: R3F re-applies it on every render of this Canvas, undoing FlopSaver's resolution steps (the
      // canvas then resized back and forth). The phone cap (1.5 device pixels per CSS pixel) is in FlopSaverDriver.
      gl={{ antialias: true, stencil: true }}
      onCreated={({ gl }) => {
        // Initial startup is signaled by ScenePlayableSignal after
        // the world state is ready and the canvas has rendered that state.
        gl.domElement.addEventListener?.('webglcontextrestored', () => {
          window.dispatchEvent(new CustomEvent('oasis:world-playable', {
            detail: { worldId: useOasisStore.getState().activeWorldId },
          }))
        }, { once: true })
      }}
      onPointerMissed={() => {
        if (isPointerLocked()) return  // Noclip/TPS mode — click locks pointer, not deselects
        selectObject(null)
      }}
    >
        <color attach="background" args={['#07111a']} />

        {/* The sky has its own boundary: loading it must never suspend the whole scene (black for a minute, 24 Nov). */}
        {/* The full sky (0.4 MB picture + 0.5 MB light) waits until the world is walkable; the tiny preview stands in
            until then, so it doesn't share the first seconds with the ground (Perf, 6 Dec, the Innkeeper's cold load). */}
        {worldSkyBackground && skyAfterWalkable ? (
          <>
            {/* Outside the boundary: keeps the newest sky's picture through its whole suspension and lets it go
                when this sky goes, committed or not (lib/sky-sphere.ts). */}
            <SkyPictureIntent url={skyPictureUrl(worldSkyBackground)} />
            <Suspense fallback={<SkyStandIn backgroundId={worldSkyBackground} />}>
              <SkyBackground backgroundId={worldSkyBackground} />
              {/* Mounts only once the full sky is in: the same 'sky on' signal as the preview (a cached sky skips it). */}
              <SkyShownSignal />
            </Suspense>
          </>
        ) : <SkyStandIn backgroundId={worldSkyBackground || undefined} />}
        {/* A sky light and a sun until the world's own lights have arrived */}
        <FirstLight />
        {/* The sky and ground a world had last time, shown before its data arrives */}
        <WorldLookPrimer />
        {/* One sky melts, rips or glitches into the next (Settings > VFX > Sky change). */}
        <SkyTransition />

        {/* ─═̷─═̷─🎮 CAMERA CONTROLLER — ONE owner, ONE useFrame, ZERO fights ─═̷─═̷─🎮 */}
        <CameraControllerComponent />
        {/* After a reload: back where he was, the agent view he had open again (lib/reload-resume.ts). */}
        <ReloadResume />
        {/* The docked Wizard console: the view centre moves into what the panel leaves (forge/wizard-dock.ts). */}
        {!vrActive && <WizardDockViewOffset />}
        {/* Entry checks headset support. Hosted VR provides exploration without local agent controls. */}
        <OasisVR />
        {/* -5s / Play / +15s over the nearest loudspeaker, music object or video, pressed with a controller ray. */}
        {vrActive && <VRMediaControls />}
        <PointerLockRaycaster />
        <ScenePlayableSignal worldReady={playableWorldReady} worldId={playableWorldId} />
        <CameraSettledSignal />
        {!villageProfile && <OnboardingSpawnPrimer controlMode={settings.controlMode} />}
        {settings.controlMode === 'noclip' && <SprintParticles />}

        {settings.showGrid && !effectiveRp1Mode && (
          <Grid
            position={[0, 0, 0]}
            args={[50, 50]}
            cellSize={1}
            cellThickness={0.5}
            cellColor="#1a1a2e"
            sectionSize={5}
            sectionThickness={1}
            sectionColor="#2a2a4e"
            fadeDistance={50}
            fadeStrength={1}
            infiniteGrid
          />
        )}

        {/* ─═̷─═̷─🌍─═̷─═̷─ THE FORGE ─═̷─═̷─🌍─═̷─═̷─ */}
        <Suspense fallback={null}>
          <ForgeRealm />
          {!villageProfile && <RookieMerlinWorldPrompt />}
        </Suspense>
        {/* ─═̷─═̷─🏘 VILLAGE — engine agents at desks around the spawn point ─═̷─═̷─🏘 */}
        {villageProfile && <VillageIdentityGate><VillageWorld /></VillageIdentityGate>}
        {/* The 3D Pill Deck: the world "ASI Pill <date>" shows that day's Daily Pill (local only; components/forge/pill-deck/). */}
        <PillDeckLayer enabled={!hostedMode} />
        {!vrActive && !mobileOasis && <WorldMapLayer />}
        {/* ─═̷─═̷─⚔ Combat-bolt dispatcher — replaces the legacy FireboltLayer
            and routes to the 10 designs in src/components/forge/bolts/ based
            on settings.{spell}Design. Mounted only when RP1/exploration mode
            is active. In the village too: bolts hit the agents there (cosmetic HP, village-combat.ts). ─═̷─═̷─⚔ */}
        <CombatBoltLayer enabled={effectiveRp1Mode} settings={settings} warmOnLoad={!activeWorldIsGoogleForm && !slideDeck} />
        <SkyLeapBurst />
        <MediaKeysPrompt />
        {/* Hold-to-fire hitscan gun (spellbook → Combat → Machine Gun). */}
        <MachineGunLayer enabled={effectiveRp1Mode} />
        <MeleeLayer enabled={effectiveRp1Mode} />
        {/* The first-minute prototype (off unless ?first-minute=1): a straw dummy and a bolt in hand on landing. */}
        {!collabPage && <FirstMinuteLayer />}
        {/* Three spells to choose from (off unless its switch: src/lib/three-spells.ts): when the world has loaded. */}
        {!activeWorldIsGoogleForm && !collabPage && <ThreeSpellsLoadWatch />}
        {/* First quests on a fresh install (src/lib/first-quests/state.ts): decides once, ticks quests 1 to 3. */}
        {!activeWorldIsGoogleForm && !collabPage && <FirstQuestsLayer hosted={hostedMode} />}
        {/* Its target, the straw dummy you see (Wizard's; renders nothing until the switch places it). */}
        {!collabPage && <TargetDummy />}
        {/* The first quests' world side: the lit ring, the dummy's place, the summon circle (Wizard's; nothing unless the chain is on). */}
        {!activeWorldIsGoogleForm && !collabPage && <QuestWorldLayer />}
        {!villageProfile && !collabPage && <QuestZeroNpcExclamation activeWorldId={activeWorldId} />}

        {/* ─═̷─═̷─📸─═̷─═̷─ PANORAMA CAPTURE (Ctrl+Shift+P) ─═̷─═̷─📸─═̷─═̷─ */}
        <PanoramaCapture />
        <ViewportScreenshotBridge />
        {!hostedMode && !villageProfile && <PortalZeroCanonicalButton />}

        <PostProcessing />
        <FPSTracker />
        {!hostedMode && <PerfHeartbeat readFps={readLatestFps} />}
        {/* Soft shadows from the world's sun (Config → Graphics → Shadows) */}
        <SunShadows />
        {/* Scene-wide three.js cost fixes (see-through flat meshes drawn in one pass) */}
        <RenderHygiene />
        {/* Flop saver: effects off by tiers while the frame rate stays under 30 (Settings → Graphics) */}
        <FlopSaverDriver />
        {!vrActive && !awayResting && capFps !== null && <FrameCapDriver fps={capFps} />}
        {/* Shaders, textures and geometry readied between frames, so turning around never meets them first */}
        {!vrActive && <SceneWarmup />}
        {/* Tells the wormhole when the next world draws steadily (travel-ready.ts). */}
        <TravelReadyDriver />
        {/* Near plane by height (no flicker from high up), far plane = Settings → Graphics → View distance */}
        {!vrActive && <CameraRange />}
        {/* Away mode: the world stops drawing while the owner is away (Settings → Graphics → Rest when away, F8) */}
        {!vrActive && <AwayModeDriver />}
        {/* Last: the camera black box records where every frame left the camera (saved on a spin). */}
        <CameraBlackbox />
        {/* The camera's slow drift behind the main menu (Esc). No frame callback while the menu is closed. */}
        {!vrActive && <GameMenuCameraDrift />}
        {/* The selected agent's effect and right-click-to-send. Nothing mounted while no agent is selected. */}
        <AgentSelectionLayer />
        {/* A realtime call's live video, on a surface above the avatar that speaks for it */}
        <LiveVideoSurfaces />
    </Canvas>
  )
  const showCenterCrosshair = (
    ((settings.controlMode === 'noclip' || baseCameraOf(settings.controlMode) === 'third-person') && (pointerLocked || mobileOasis)) ||
    inputState === 'paint'
  )

  return (
    <SettingsContext.Provider value={{ settings, effectiveRp1Mode, rp1Locked: readOnlyForcesRp1, updateSetting }}>
    <DragContext.Provider value={{ isDragging, setIsDragging }}>
      {/* The shipped CC0 tracks at Settings > Sound > Music; silent until the first click (src/lib/music.ts) */}
      <BackgroundMusic />
      {/* Wind, birds or a drone under everything, off unless chosen in Settings > Sound (src/lib/ambience.ts) */}
      <BackgroundAmbience />
      <KeyboardControls map={fpsKeyboardMap}>
        {CanvasContent}
      </KeyboardControls>
      <MobileOasisControls
        enabled={mobileOasis && !presenting && (settings.controlMode === 'noclip' || baseCameraOf(settings.controlMode) === 'third-person')}
        spellControlsEnabled={effectiveRp1Mode && !activeWorldIsGoogleForm && !slideDeck}
      />
      {/* HP / mana / XP. In the village only while a combat spell is armed. */}
      <PlayerVitalsHud
        visible={effectiveRp1Mode && !isPortalZeroWorld && !activeWorldIsGoogleForm && !slideDeck}
        combatOnly={villageProfile}
        dockVisible={!isPortalZeroWorld && !activeWorldIsGoogleForm && !slideDeck}
        onCastSpell={handleSpellbookCast}
        // The hand: a Real-time key check still pending must not arm Real-time after it (the check answers later; cancel() makes it stale).
        onDisarmSpell={() => { deferredSpell.cancel(); useOasisStore.getState().setSelectedSpellId(null) }}
        readOnly={readOnlyForcesRp1}
        lockedSpellIds={!canUseFullWizard ? HOSTED_USER_LOCKED_SPELL_IDS : []}
        notInBuild={hostedMode ? hostedRefusals : villageProfile ? undefined : LEGACY_LOCAL_NOT_IN_BUILD}
      />
      {!mobileOasis && !activeWorldIsGoogleForm && !slideDeck && <EmoteDanceButton variant="desktop" />}
      {!villageProfile && <PvPOverlay visible={effectiveRp1Mode && !isPortalZeroWorld && !activeWorldIsGoogleForm && !slideDeck} />}
      {!villageProfile && <WorldChatOverlay visible={Boolean(activeWorldId) && !activeWorldIsGoogleForm && !slideDeck} />}
      {villageProfile && (
        <>
          <VillageController />
          <VillageHud />
          {/* Dictation / a voice message that goes on after Esc: who for, a timer, the last words, Send, Stop. */}
          <VillageVoiceWidget />
          <VillageScreenBackdrop />
          {/* XR uses the same focused agent. Mounting the desktop chat as well would
              push village-session onto the input stack and block casts after closing the XR panel. */}
          <MazedResidentsSync />
          <MazedCallHost />
          {!vrActive && <AgentSessionPanel />}
          <SessionPicker />
        </>
      )}
      {!slideDeck && !collabPage && <FirstMinuteOverlay />}
      <FormArrivalHint active={activeWorldIsGoogleForm} mobile={mobileOasis} />
      {activeWorldIsGoogleForm && <FormsFrontDoor mobile={mobileOasis} />}
      {!activeWorldIsGoogleForm && !slideDeck && !collabPage && <ThreeSpellsOverlay />}
      <PresentationLayer />
      <PlayerSpellbookPanel
        visible={!activeWorldIsGoogleForm && !slideDeck}
        isOpen={spellbookOpen && !slideDeck}
        onOpenChange={setSpellbookOpen}
        onCastSpell={handleSpellbookCast}
        readOnly={readOnlyForcesRp1}
        lockedSpellIds={!canUseFullWizard ? HOSTED_USER_LOCKED_SPELL_IDS : []}
        notInBuild={hostedMode ? hostedRefusals : villageProfile ? undefined : LEGACY_LOCAL_NOT_IN_BUILD}
        canOpenWizard={canShowWizardConsole}
      />
      {!hideEditTools && <PlaceMenu />}
      <GlobalNotice />
      {/* Red, at the top, while the Oasis server, the agent engine or the relay is offline. */}
      <ConnectionWarning local={!hostedMode} />
      <ForkWelcomeModal />
      {!villageProfile && !activeWorldIsGoogleForm && !slideDeck && <QuestProgressTracker activeWorldId={activeWorldId} />}

      {/* ─═̷─═̷─⚡ FPS DISPLAY ─═̷─═̷─⚡ */}
      <FPSDisplay enabled={settings.fpsCounterEnabled} fontSize={settings.fpsCounterFontSize} />
      <AwayOverlay />

      {/* ─═̷─═̷─🎯 CROSSHAIR — Noclip + TPS when pointer locked (desktop) OR
          always on mobile in those modes, since mobile can't pointer-lock but
          still needs a center target indicator for SELECT / placement / cast. ─═̷─═̷─🎯 */}
      {showCenterCrosshair && (
        <div data-oasis-crosshair className="fixed inset-0 pointer-events-none z-[calc(var(--z-hud)_+_2)] flex items-center justify-center">
          <div className="relative w-5 h-5">
            <div className="absolute top-1/2 left-0 w-full h-px bg-white/40" />
            <div className="absolute left-1/2 top-0 h-full w-px bg-white/40" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-1 rounded-full bg-white/60" />
          </div>
        </div>
      )}

      {/* ─═̷─═̷─🎮 MODE SWITCH LABEL ─═̷─═̷─🎮 */}
      <MouseLookDebugOverlay />
      <ModeSwitchLabel />
      <SmoothUiFlag />
      <DesktopHudCorner>
        <VREntryButton />
        <DesktopKeyHints village={villageProfile} fpsFontSize={settings.fpsCounterEnabled ? settings.fpsCounterFontSize : null} showKeys={settings.showKeyHints === true} />
      </DesktopHudCorner>
      <PortalTransitionOverlay />
      {/* The loading panel is a debugger: off unless Settings > Misc > Loading debugger (the owner, 28 Nov: 'by default, definitely off') */}
      {settings.loadingDebugger && <WorldLoadingBar />}
      {!villageProfile && !slideDeck && (
        <RookieMerlinInteractionOverlay
          activeWorldId={activeWorldId}
          onTalk={startRookieTalk}
          onQuest={startRookieQuest}
          onPortalZero={openPortalZeroGate}
        />
      )}

      {/* Main game rail: the HUD layer; the place layer while Settings, World or Profile is open (src/lib/ui-kit/layers.ts). */}
      <div data-rail="" style={{ zIndex: railMenuOpen ? layerZ('place') : layerZ('hud', 50) }} className="fixed left-4 top-4 flex flex-col gap-2 select-none max-[700px]:left-2 max-[700px]:top-2 max-[700px]:gap-1.5 [@media(max-height:480px)_and_(pointer:coarse)]:left-2 [@media(max-height:480px)_and_(pointer:coarse)]:top-2 [@media(max-height:480px)_and_(pointer:coarse)]:gap-1">
        {/* Always on screen: Menu, World, Spells, Character, Agents. Profile, Settings and Help open from the main menu. */}
        <GameMenuRailButton />
        <ProfileButton hideRailButton />

        {!slideDeck && (<>
        {/* The Wizard button left the rail: the console opens from Spells (and `oasis:open-wizard`). */}
        <WorldMenu
          actionLogControl={canUseLocalPanels && !hideEditTools ? (
            <button
              type="button"
              onClick={() => togglePanel(setActionLogOpen)}
              className="group flex w-full items-center gap-3 rounded-md border border-amber-300/20 bg-black/30 px-3 py-2 text-left transition hover:border-amber-200/50 hover:bg-amber-300/10"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-amber-300/25 bg-amber-300/10 text-[10px] font-black uppercase text-amber-100">
                LOG
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] font-black uppercase tracking-[0.14em] text-amber-100">Action Log</span>
                <span className="mt-0.5 block text-[9px] uppercase tracking-[0.1em] text-white/40">
                  {actionLogOpen ? 'open' : 'closed'}
                </span>
              </span>
            </button>
          ) : undefined}
        />

        {!activeWorldIsGoogleForm && (
          <GameMenuButton
            label="Spells"
            marker="B"
            accent="#FBBF24"
            active={spellbookOpen}
            aria-label="Spells menu"
            data-oasis-tooltip="Spells"
            className="oasis-tooltip"
            onClick={() => {
              useAudioManager.getState().play(spellbookOpen ? 'panelClose' : 'panelOpen')
              setSpellbookOpen(open => !open)
            }}
          />
        )}

        {/* The Character menu's own button, always on screen like a game's char button (K); on the demo too (the owner, 28 Nov). */}
        <CharacterRailButton />
        {!villageProfile && Boolean(activeWorldId) && !activeWorldIsGoogleForm && <ChatRailButton />}
        </>)}
        <RailPlateFit />
        {/* The Spells nudge: a newcomer who has never opened Spells sees it glow, with "Cast a spell" leaning on it (SpellsNudge.tsx). */}
        {!activeWorldIsGoogleForm && !slideDeck && !collabPage && <SpellsNudge hosted={hostedMode} />}
        <PhonePlacementBar />

        {/* The deployed Oasis's credits, always in view under the rail, taking no taps (DemoCreditsChip; nothing elsewhere). */}
        <DemoCreditsChip />

        {/* A built, proven new version waits: one flashing button, press to switch and reload (src/lib/oasis-update-client.ts). */}
        {!hostedMode && <UpgradeRailButton />}

        {/* ─═̷─ AgentQuickLauncher rail button retired 2026-05-20.
            All agent summoning lives in the Spellbook now (B key,
            "Agents" page). Component kept mounted (open=false) so it
            can still be opened via legacy event listeners / deep links;
            its onToggle is wired to the spellbook handler instead. ─═̷─ */}
        {/* No quick agent launcher on the public Oasis: no agent runs there (the owner, 28 Nov). */}
        {!villageProfile && !hostedMode && !slideDeck && (
          <AgentQuickLauncher
            isOpen={agentLauncherOpen}
            mode={agentLauncherMode}
            onToggle={() => setAgentLauncherOpen(open => !open)}
            onClose={() => setAgentLauncherOpen(false)}
            onMode={mode => setAgentLauncherMode(mode)}
            onOpen2d={openQuickAgentPanel}
            onPlace3d={type => {
              // The launcher only shows off the hosted door: Real-time opens the one realtime call panel there too.
              if (type === 'realtime') {
                setAgentLauncherOpen(false)
                requestRealtimeCall()
              } else placeQuickAgentWindow(type)
            }}
            canUseLocalAgents={!hostedMode && canUseAgentPanels && !hideEditTools}
            hideRailButton
          />
        )}

        <SettingsMenu opacity={settingsMenuOpacity}>
          <ConfigMenu
            menuOpacity={settingsMenuOpacity}
            onMenuOpacityChange={handleSettingsMenuOpacity}
            consoleControl={(isAdmin || canUseLocalPanels) ? (
              <button
                type="button"
                onClick={() => togglePanel(setConsoleOpen)}
                className="group flex w-full items-center gap-3 rounded-md border border-amber-300/20 bg-black/30 px-3 py-2 text-left transition hover:border-amber-200/50 hover:bg-amber-300/10"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-amber-300/25 bg-amber-300/10 text-[10px] font-black uppercase text-amber-100">
                  LOG
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-black uppercase tracking-[0.14em] text-amber-100">Console</span>
                  <span className="mt-0.5 block text-[9px] uppercase tracking-[0.1em] text-white/40">
                    {consoleOpen ? 'open' : 'closed'}
                  </span>
                </span>
              </button>
            ) : undefined}
          />
        </SettingsMenu>

      </div>

      {/* ✨ Wizard Console — hidden in view mode */}
      {canShowWizardConsole && (!hostedMode || wizardMounted) && (
        <WizardConsole
          isOpen={wizardOpen}
          initialTab={pendingWizardTab}
          onClose={() => { setWizardOpen(false); setPendingWizardTab(undefined) }}
          variant={canUseFullWizard ? 'local' : 'hosted'}
        />
      )}

      {/* 🔍 Object Inspector — hidden in view mode + during agent-focus (zoomon fills viewport) */}
      {!hideEditTools && (
        <ObjectInspector
          isOpen={!!inspectedObjectId && !isAgentFocused}
          onClose={() => setInspectedObject(null)}
        />
      )}

      {!hideEditTools && <GroundTextureWindow />}{!hideEditTools && <GroundElevationWindow />}
      {!hideEditTools && <SkyPanel isOpen={skyPanelOpen} onClose={() => setSkyPanelOpen(false)} />}
      {!hideEditTools && <LightsPanel isOpen={lightsPanelOpen} onClose={() => setLightsPanelOpen(false)} />}
      {!hideEditTools && <PaintBrushPanel />}
      {!hideEditTools && <Text3DPanel />}

      {/* ─═̷─═̷─✨ PREMIUM SPELLTABS — Standalone popups for cast spells ─═̷─═̷─✨
          Each spelltab listens for `oasis:open-spelltab` { spellId } and only opens
          for its own spell. Mounted ungated so the spellbook can cast from any
          mode. Mobile renders them as a top-right strip so the world center
          (where the user targets) stays unobstructed. ─═̷─═̷─ */}
      <CraftSpellTab />
      <GeneratePicSpellTab />
      <GenerateMusicSpellTab />
      <GenerateVideoSpellTab />
      <PortalCraftSpellTab />
      <MediaSpellTab spellId="own-audio-upload" />
      <MediaSpellTab spellId="own-video-upload" />
      <MediaSpellTab spellId="own-image-upload" />
      <ConjureSpellTab spellId="meshy-object" />
      <ConjureSpellTab spellId="pic-to-3d" />
      {/* Which room of this world, and a way to a friend's (only while a room server is connected). */}
      {/* A slide deck is a presentation: the room chip would sit behind its Present button, and its rooms mean nothing there (the owner, 15 Dec). */}
      {!slideDeck && <RoomChip />}

      {/* 📋 Mindcraft 3D — Mission Window (outside Canvas, bridged via Zustand) */}
      {canUseLocalPanels && !villageProfile && <MindcraftMissionWindowBridge />}

      {/* ⏪ Action Log */}
      {canUseLocalPanels && (
        <ActionLogPanel
          isOpen={actionLogOpen}
          onClose={() => setActionLogOpen(false)}
        />
      )}


      {/* 🧙 Merlin — AI World Builder — hidden in view mode */}
      {/* ─═̷─ The village replaces the per-turn Claude Code panels (Merlin / Anorak / Codex /
          Anorak Pro) and the realtime-NPC / bridge panels with engine agents. Not deleted yet. ─═̷─ */}
      {canUseAgentPanels && !hideEditTools && !villageProfile && (
        <MerlinPanel
          isOpen={merlinOpen}
          onClose={() => setMerlinOpen(false)}
        />
      )}

      {/* 💻 Anorak — Claude Code Agent — admin only */}
      {canUseAgentPanels && !villageProfile && (
        <AnorakPanel
          isOpen={claudeCodeOpen}
          onClose={() => setClaudeCodeOpen(false)}
        />
      )}
      {/* 🔮 Anorak Pro — Autonomous dev pipeline — admin only */}
      {canUseAgentPanels && !villageProfile && (
        <CodexPanel
          isOpen={codexOpen}
          onClose={() => setCodexOpen(false)}
        />
      )}
      {canUseAgentPanels && !villageProfile && (
        <AnorakProPanel
          isOpen={anorakProOpen}
          onClose={() => setAnorakProOpen(false)}
        />
      )}

      {/* 🧿 Parzival — Autonomous Brain */}
      {canUseHermesPanel && !villageProfile && (
        <HermesPanel
          isOpen={hermesOpen}
          onClose={() => setHermesOpen(false)}
        />
      )}
      {!villageProfile && (!hostedMode || openclawMounted) && (
        <OpenclawPanel
          isOpen={openclawOpen}
          onClose={closeOpenclawPanel}
        />
      )}
      {!villageProfile && (!hostedMode || geminiMounted) && (
        <GeminiLivePanel
          isOpen={geminiOpen}
          onClose={() => setGeminiOpen(false)}
        />
      )}
      {/* The one realtime call panel: opens on 'oasis:open-realtime-call' or ?call=<provider>; never on the hosted door */}
      {!hostedMode && <RealtimeCallPanel />}
      {!villageProfile && (!hostedMode || realtimeMounted) && (
        <RealtimePanel
          isOpen={realtimeOpen}
          onClose={() => setRealtimeOpen(false)}
        />
      )}
      {canUseLocalPanels && !villageProfile && (
        <LipSyncLabPanel
          isOpen={lipSyncLabOpen}
          onClose={() => setLipSyncLabOpen(false)}
        />
      )}
      {SHOW_LEGACY_PARZIVAL_PANEL && canUseLocalPanels && (
        <ParzivalPanel
          isOpen={parzivalOpen}
          onClose={() => setParzivalOpen(false)}
        />
      )}

      {/* ⚡ DevCraft — Productivity Terminal */}
      {SHOW_LEGACY_DEVCRAFT_PANEL && canUseLocalPanels && (devcraftOpen ? (
        <div
          style={{
            position: 'fixed',
            top: 40, left: 40, bottom: 40, right: 40,
            zIndex: 'var(--z-panel)',
            borderRadius: 16,
            overflow: 'hidden',
            boxShadow: '0 0 40px rgba(0,255,65,0.15), 0 8px 32px rgba(0,0,0,0.5)',
            border: '1px solid rgba(0,255,65,0.2)',
            backdropFilter: 'blur(2px)',
          }}
        >
          <DevcraftPanel onClose={() => setDevcraftOpen(false)} />
        </div>
      ) : (
        <DevcraftMiniBar onExpand={() => setDevcraftOpen(true)} />
      ))}

      {/* 🔮 Feedback — disabled in local mode (legacy from b7_oasis SaaS) */}

      {/* 📡 Console — Live Server Logs — admin only */}
      {(isAdmin || canUseLocalPanels) && (
        <ConsolePanel
          isOpen={consoleOpen}
          onClose={() => setConsoleOpen(false)}
        />
      )}

      {/* ❓ Help Panel — Controls, Guide, Glossary */}
      <HelpPanel
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
      />

      {/* 🎙 Voice typing: a small mic on whichever text field has focus (needs the local agent engine). */}
      {!hostedMode && <VoiceTypeMic />}

      {/* A browser window in the world: E opens it, its page gets the keys and the wheel, Esc leaves at once. */}
      <BrowserWindowFocus />
      {/* One mode (Settings > Experiments, off by default): the bar naming what the keys act on, and its keys. */}
      <OneModeActionBar />
      {/* First quests (a fresh install, ?quests=1, Help > Replay): one quest at a time, top right. */}
      {!collabPage && <WelcomeConnections />}
      {!activeWorldIsGoogleForm && !collabPage && <QuestTracker />}
      {/* A guest on the collab site: "Joining..." until the host's world is in, then the room's two Mindcraft buttons. */}
      {collabPage && collabGuest && <CollabJoiningOverlay />}
      {collabPage && collabGuest && <CollabMindcraftButtons />}
      {/* The reward moment: a bolt, +XP and a level line when a quest's XP is booked. */}
      {!activeWorldIsGoogleForm && !collabPage && <QuestXpStrike />}
      {/* The level-up banner: two seconds, once per level reached, from any XP source. */}
      <LevelUpBanner />

      <ObjectHtmlOverlay />

      {/* No play/build button on the screen (the owner, 24 Nov: "remove the build mode from the main screen"):
          play is the default, the switch is in the World menu (Build / Play), and every way into placing or moving
          things (a creation spell, Place, Wizard, Sky, Lights) leaves play by itself. */}

      {/* ░▒▓ LOADING OVERLAY — removed. WorldLoadingBar (subscribe via
          THREE.DefaultLoadingManager, mounted further up the tree) covers
          the same data with less visual noise and no double-counting.
          OasisLoader's useProgress() hook was reading the SAME aggregate
          and rendering a parallel "channeling bytes" pill, which is why
          both appeared simultaneously after a state-sync. ▓▒░ */}

      {/* ░▒▓ AGENT WINDOW PORTALS — offscreen DOM for 3D window textures ▓▒░ */}
      <AgentWindowPortals />

      {/* ░▒▓ IMAGE DROP ZONE — drag & drop images into the world ▓▒░ */}
      {canUseLocalPanels && !hideEditTools && <ImageDropZone />}

      {/* 📤 Upload Panel — focused mp3/mp4/image upload triggered from spellbook */}
      <UploadPanel />

      {/* Main menu: Esc when nothing else is open. Renders nothing while closed. */}
      <GameMenu />
      {/* The player menu: Character, Skills, Keys (village/CharacterMenu.tsx). */}
      <CharacterMenu />
      {/* Every `title` tooltip in the Oasis's own material instead of the browser's grey box. */}
      <GameTooltip />
      {/* Every clip we may ship, played on your avatar (Settings > Experiments > Animations). */}
      <AnimationBrowser />
      {/* kitConfirm(): the Oasis's own yes/no dialog (src/components/ui-kit). */}
      <KitConfirmHost />

      {/* OnboardingModal nuked — profile setup lives in ProfileButton */}

      {/* ░▒▓ ANONYMOUS CTA — conversion hook ▓▒░ */}
    </DragContext.Provider>
    </SettingsContext.Provider>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// IMAGE DROP ZONE — drag & drop images into the Oasis world
// ░▒▓ Covers full viewport, uploads via /api/media/upload, places at camera target ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

function ImageDropZone() {
  const [dropping, setDropping] = useState(false)
  const [uploading, setUploading] = useState(false)
  const dragCountRef = useRef(0)

  useEffect(() => {
    // Screen-wide dragdrop is suppressed when UploadPanel is open — the panel's
    // own drop zone is the obvious visible target, so a stray drop here would
    // be a footgun.
    const isUploadPanelOpen = () => useInputManager.getState()._uiLayerStack.includes('upload-panel')

    // Document-level drag listeners — NO intercepting divs that block clicks
    const handleDragEnter = (e: DragEvent) => {
      if (isUploadPanelOpen()) return
      e.preventDefault()
      dragCountRef.current++
      if (e.dataTransfer?.types.includes('Files')) setDropping(true)
    }
    const handleDragLeave = (e: DragEvent) => {
      if (isUploadPanelOpen()) return
      e.preventDefault()
      dragCountRef.current--
      if (dragCountRef.current <= 0) { setDropping(false); dragCountRef.current = 0 }
    }
    const handleDragOver = (e: DragEvent) => {
      if (isUploadPanelOpen()) return
      e.preventDefault()
    }
    const handleDrop = async (e: DragEvent) => {
      if (isUploadPanelOpen()) return
      e.preventDefault()
      setDropping(false)
      dragCountRef.current = 0

      const mediaFiles = Array.from(e.dataTransfer?.files || []).filter(f => f.type.startsWith('image/') || f.type.startsWith('video/'))
      if (mediaFiles.length === 0) return

      setUploading(true)
      // The whole batch belongs to the world it was dropped in (lib/forge/place-media-here.ts).
      try {
        await placeDroppedMedia(mediaFiles, async file => {
          const formData = new FormData()
          formData.append('file', file as File)
          const res = await fetch('/api/media/upload', { method: 'POST', body: formData })
          if (!res.ok) { console.error('[Drop] Upload failed:', await res.text()); return null }
          return await res.json()
        })
      } finally {
        setUploading(false)
      }
    }

    document.addEventListener('dragenter', handleDragEnter)
    document.addEventListener('dragleave', handleDragLeave)
    document.addEventListener('dragover', handleDragOver)
    document.addEventListener('drop', handleDrop)
    return () => {
      document.removeEventListener('dragenter', handleDragEnter)
      document.removeEventListener('dragleave', handleDragLeave)
      document.removeEventListener('dragover', handleDragOver)
      document.removeEventListener('drop', handleDrop)
    }
  }, [])

  return (
    <>
      {/* Visual overlay when dragging — pointer-events:none so it doesn't intercept */}
      {dropping && (
        <div className="fixed inset-0 z-[calc(var(--z-notice)_+_30)] flex items-center justify-center bg-black/60 backdrop-blur-sm border-4 border-dashed border-sky-400/60 pointer-events-none">
          <div className="text-center">
            <div className="text-6xl mb-4">🖼️</div>
            <div className="text-sky-400 text-2xl font-bold tracking-wide">Drop media into the Oasis</div>
            <div className="text-white/50 text-sm mt-2">Images (PNG, JPG, WebP, GIF) + Videos (MP4, WebM) — up to 100MB</div>
          </div>
        </div>
      )}

      {/* Upload progress */}
      {uploading && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[calc(var(--z-notice)_+_31)] bg-black/80 border border-sky-400/40 rounded-lg px-6 py-3 text-sky-400 text-sm pointer-events-none">
          Uploading media...
        </div>
      )}
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// ANONYMOUS CTA — "Sign up to build your own world" conversion banner
// ═══════════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════════════
// SETTINGS MENU — game-HUD shell for the old settings content
// ═══════════════════════════════════════════════════════════════════════════════

function SettingsMenu({ children, opacity }: { children: React.ReactNode; opacity: number }) {
  const [isOpen, setIsOpen] = useState(false)
  const settingsLook = useSettingsLook()
  const menuRef = useRef<HTMLDivElement>(null)
  useUILayer('settings-menu', isOpen)
  const close = useCallback(() => setIsOpen(false), [])
  useRailMenuExclusion('settings', isOpen, close)
  // The place layer (src/lib/ui-kit/layers.ts): Esc closes Settings when it is the topmost thing.
  useLayer('settings', 'place', isOpen, close)
  // The main menu's Config tile.
  useEffect(() => {
    const open = () => setIsOpen(true)
    const close = () => setIsOpen(false)
    window.addEventListener(OPEN_CONFIG_EVENT, open)
    window.addEventListener('oasis:close-config', close)
    return () => {
      window.removeEventListener(OPEN_CONFIG_EVENT, open)
      window.removeEventListener('oasis:close-config', close)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      // Also include the fixed-position menu body in the "inside" check —
      // it's a sibling of menuRef on desktop now (fixed-positioned), so a
      // straight `menuRef.contains` would miss clicks inside the menu.
      const target = event.target as HTMLElement | null
      if (target && target.closest('[data-rail-menu="settings"]')) return
      setIsOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  return (
    <div ref={menuRef} className="absolute left-0 top-0 select-none">
      {isOpen && (
        <div
          data-ui-panel
          data-rail-menu="settings"
          data-kit-style={settingsLook.style}
          className="kit-panel fixed bottom-[104px] left-[10.25rem] right-4 top-4 z-[var(--z-place)] flex overflow-hidden text-white shadow-[0_0_54px_rgba(0,0,0,0.68)] max-[700px]:bottom-2 max-[700px]:left-2 max-[700px]:right-2 max-[700px]:top-[58px] max-[700px]:w-auto [@media(max-height:480px)_and_(pointer:coarse)]:bottom-2 [@media(max-height:480px)_and_(pointer:coarse)]:left-[128px] [@media(max-height:480px)_and_(pointer:coarse)]:top-2"
          // A kit panel: the menu style, and for Glass the see-through, blur and colour, from its top right (ui-kit). It reaches
          // all the way to the right (the owner, 3 Dec: "it could extend all the way to the right"); it was 960 px at most.
          onMouseDown={event => event.stopPropagation()}
        >
          {children}
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// OASIS LOADER — "channeling bytes" with REAL data units
// ═══════════════════════════════════════════════════════════════════════════════

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`
  if (bytesPerSec < 1048576) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`
  return `${(bytesPerSec / 1048576).toFixed(1)} MB/s`
}

const OASIS_LOADER_FIRST_LOAD_STALL_TIMEOUT_MS = 18000

function OasisLoader() {
  const { progress, active, loaded, total } = useProgress()
  const [show, setShow] = useState(true)
  const hasCompletedFirstLoad = useRef(false)

  const [byteInfo, setByteInfo] = useState({ loaded: 0, total: 0, speed: 0 })
  const normalizedProgress = Number.isFinite(progress)
    ? Math.max(0, Math.min(progress, 100))
    : total > 0 && loaded >= total
      ? 100
      : 0
  const hasByteData = byteInfo.total > 0
  const isSettled = normalizedProgress >= 100
    || (total > 0 && loaded >= total)
    || (hasByteData && byteInfo.loaded >= byteInfo.total)

  useEffect(() => {
    const origOpen = XMLHttpRequest.prototype.open as any
    const origSend = XMLHttpRequest.prototype.send as any
    const activeXhr = new Map<XMLHttpRequest, { loaded: number; total: number }>()
    let prevLoaded = 0
    let prevTime = performance.now()
    let smoothSpeed = 0
    let rafId = 0

    XMLHttpRequest.prototype.open = function(this: any, ...args: any[]) {
      const url = String(args[1] || '')
      if (/\.(glb|gltf|hdr|exr|bin|jpg|png|ktx2)(\?|$)/i.test(url)) {
        this._oasisTrack = true
      }
      return origOpen.apply(this, args)
    }

    XMLHttpRequest.prototype.send = function(this: any, ...args: any[]) {
      if (this._oasisTrack) {
        activeXhr.set(this, { loaded: 0, total: 0 })
        this.addEventListener('progress', (e: ProgressEvent) => {
          if (e.lengthComputable) {
            activeXhr.set(this, { loaded: e.loaded, total: e.total })
          }
        })
        const cleanup = () => activeXhr.delete(this)
        this.addEventListener('loadend', cleanup)
        this.addEventListener('error', cleanup)
        this.addEventListener('abort', cleanup)
      }
      return origSend.apply(this, args)
    }

    const tick = () => {
      let tLoaded = 0
      let tTotal = 0
      activeXhr.forEach(({ loaded: l, total: t }) => { tLoaded += l; tTotal += t })

      const now = performance.now()
      const dt = (now - prevTime) / 1000
      if (dt >= 0.2) {
        const instantSpeed = Math.max(0, (tLoaded - prevLoaded) / dt)
        smoothSpeed = smoothSpeed * 0.6 + instantSpeed * 0.4
        prevLoaded = tLoaded
        prevTime = now
      }

      setByteInfo({ loaded: tLoaded, total: tTotal, speed: smoothSpeed })
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)

    return () => {
      XMLHttpRequest.prototype.open = origOpen
      XMLHttpRequest.prototype.send = origSend
      cancelAnimationFrame(rafId)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const timer = window.setTimeout(() => {
      if (hasCompletedFirstLoad.current) return
      console.warn('[OasisLoader] First load timed out; hiding loader so the world remains usable.')
      hasCompletedFirstLoad.current = true
      setShow(false)
    }, OASIS_LOADER_FIRST_LOAD_STALL_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (isSettled) {
      const timer = setTimeout(() => {
        setShow(false)
        hasCompletedFirstLoad.current = true
      }, 800)
      return () => clearTimeout(timer)
    }
    if (active && !hasCompletedFirstLoad.current) setShow(true)
  }, [active, isSettled])

  if (!show) return null

  return (
    <div
      style={{
        position: 'fixed',
        bottom: '24px',
        left: '50%',
        transform: 'translateX(-50%)',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        padding: '8px 20px',
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        borderRadius: '8px',
        border: '1px solid rgba(168, 85, 247, 0.25)',
        zIndex: 'var(--z-splash)',
        transition: 'opacity 0.6s ease',
        opacity: active ? 1 : 0,
        pointerEvents: 'none',
      }}
    >
      <span style={{ color: '#A855F7', fontSize: '12px', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
        channeling bytes
      </span>

      <div style={{
        width: '120px', height: '3px', background: 'rgba(168,85,247,0.2)',
        borderRadius: '2px', overflow: 'hidden', flexShrink: 0,
      }}>
        <div style={{
          width: `${normalizedProgress}%`, height: '100%',
          background: 'linear-gradient(90deg, #A855F7, #06B6D4)',
          transition: 'width 0.3s ease',
          borderRadius: '2px',
        }} />
      </div>

      <div style={{
        color: '#666', fontSize: '11px', fontFamily: 'monospace',
        display: 'flex', gap: '6px', alignItems: 'center', whiteSpace: 'nowrap',
      }}>
        {hasByteData ? (
          <>
            <span style={{ color: '#888' }}>
              {formatBytes(byteInfo.loaded)} / {formatBytes(byteInfo.total)}
            </span>
            {byteInfo.speed > 1024 && (
              <>
                <span style={{ color: '#444' }}>|</span>
                <span style={{ color: '#06B6D4' }}>{formatSpeed(byteInfo.speed)}</span>
              </>
            )}
          </>
        ) : (
          <span>{loaded}/{total} | {Math.round(normalizedProgress)}%</span>
        )}
      </div>
    </div>
  )
}
