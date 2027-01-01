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
import { getFirstQuests, isWelcomeShoot } from '@/lib/first-quests/state'
import { SkyErrorBoundary } from './forge/SkyErrorBoundary'
import { SkyPictureIntent, SkyPictureSphere } from './forge/SkyPictureSphere'
import { WelcomeConnections } from './forge/first-quests/WelcomeConnections'
import { QuestXpStrike } from './forge/first-quests/QuestXpStrike'
import { LevelUpBanner } from './forge/LevelUpBanner'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { KeyboardControls, Stars, Grid, Environment, Html } from '@react-three/drei'
import React, { Fragment, Suspense, useState, useRef, useContext, useEffect, useMemo, useTransition, useCallback, useSyncExternalStore, memo } from 'react'
import * as THREE from 'three'
import '../lib/draco-path'
import '../lib/troika-font-config' // before any 3D <Text> requests a font
import '../lib/forge/float-bone-indices'
import '../lib/forge/safe-normals'
import '../lib/forge/centroid-vertex-colors' // before any material compiles

// ═══════════════════════════════════════════════════════════════════════════════
// ─═̷─═̷─🌐─═̷─═̷─{ BASEPATH ASSET RESOLVER }─═̷─═̷─🌐─═̷─═̷─
// Next.js basePath doesn't auto-prefix public/ file references.
// THREE.DefaultLoadingManager intercepts ALL asset fetches before they fire.
// ═══════════════════════════════════════════════════════════════════════════════
const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
/** For a helper that is only drawn: no ray ever meets it. */
const catchNoRay = () => {}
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
import { useSlideShow } from '@/lib/slide-show'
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
import { ObjectHtmlOverlay } from './forge/ObjectHtmlOverlay'
import { ActionLogPanel } from './forge/ActionLog'
import { ProfileButton } from './forge/ProfileButton'
import { OPENCLAW_CONNECTED_KEY } from './forge/openclaw-keys'
// The big panels as their own chunks, off the first load (Innkeeper, 4 Dec; forge/lazy-panels.tsx).
import {
  AgentSessionPanel,
  AgentWindowPortals,
  ConfigMenu,
  ConsolePanel,
  FormsFrontDoor,
  GeminiLivePanel,
  HelpPanel,
  ObjectInspector,
  PillDeckLayer,
  BooksScreen3D,
  PostEffectsRig,
  RealtimeCallPanel,
  SessionPicker,
  VillageWorld,
  VRMediaControls,
  WizardConsole,
} from './forge/lazy-panels'
import { LiveVideoSurfaces } from './realtime/LiveVideoSurfaces'
import { requestRealtimeCall } from '../lib/realtime/realtime-call-request'
import { useWorldLoader } from './forge/WorldObjects'
import { completeQuest, isQuestTrackingSuppressed, questsFromWorldChange } from '@/lib/quests'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { canFocusAgentWindowForViewer, isRetiredAgentWindow } from '@/lib/agent-window-types'
import { useInputManager, useUILayer, getMouseLookDebugState, isPointerLocked } from '@/lib/input-manager'
import { openSpelltabSoon } from '@/lib/open-spelltab-soon'
import { isCollabGuest, isCollabSite, roomChatOn, roomPlayOn, useCollabSession } from '@/lib/collab/collab-session'
import { CollabPlayback } from './collab/CollabPlayback'
import { CollabJoiningOverlay } from './collab/CollabJoiningOverlay'
import { CollabMindcraftButtons } from './collab/CollabMindcraftButtons'
import { EDIT_TOOL_SPELLS, editSpellRetry, editVisitKey, pickPutsAway, putAwaySurface, surfacesOf, watchActiveSpell, watchEditSpellWait, type WaitingEditSpell } from '@/lib/spell-exclusive'
import { FREE_MOUSE_ADOPTED_KEY, adoptFreeMouseDefault, baseCameraOf, cameraKeyAction, isFreeMouseMode, nextWalkingView, noclipToggle, type ControlMode } from '@/lib/camera-modes'
import { getPlayerAvatarPose, markPlayerWorldPlayable, requestPlayerAvatarWorldSpawn, type PlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { thirdPersonAimNear } from '@/lib/aim-near'
import { QUEST_ZERO_WORLD_ID, ROOKIE_WIZARD_WORLD_ID, WELCOME_HUB_WORLD_ID } from '@/lib/portal-gates'
import { preloadPortalRevealRoll } from '@/lib/portal-transition-settings'
import { sampleTerrainHeightAt } from '@/lib/forge/terrain-brush'
import { worldIsThere } from '@/lib/forge/opening-view'
import { dropFilesOnPage, dropRow } from '@/lib/forge/drop-on-page'
import { uploadMaxMb } from '@/lib/media/upload-limits'
import { getCameraSnapshot } from '@/lib/camera-bridge'
import { CameraController as CameraControllerComponent, sprintRef, useFpsKeyboardMap } from './CameraController'
import { preloadSoundUrl, useAudioManager } from '@/lib/audio-manager'
import { preloadSpellSoundManifest, spellSoundFor, spellSoundUrlsFor } from '@/lib/spell-sounds'
import { syncOnlyWhatShips } from '@/lib/only-what-ships'
import { UpgradeRailButton } from '@/components/forge/UpgradeRailButton'
import { writeBrowserStorage } from '@/lib/browser-storage'
import { isProbablyMobileDevice, useMobileControls } from '@/lib/mobile-controls'
import { clickFirst } from '@/lib/click-first'
import { bindStudioPress } from '@/lib/studio/board-press'
import { stationPanelOpen, STATION_PANEL_LAYER } from './forge/station-panel-control'
import { isFreeMouseHeld } from '@/lib/free-mouse-turn'
import { installHeldKeysRelease } from '@/lib/held-keys'
import { useIsHostedOasis, useOasisCapabilities } from '@/lib/oasis-mode-client'
import { isLocalOasisPage } from '@/lib/oasis-profile'
import { BackgroundMusic } from './BackgroundMusic'
import { BackgroundAmbience } from './BackgroundAmbience'
import { VillageIdentityGate } from './village/VillageIdentityGate'
import { VillageController } from './village/VillageController'
import { AgentEngineMount } from './village/AgentEngineMount'
import { VillageHud } from './village/VillageHud'
import { MazedCallHost, MazedResidentsSync } from './village/MazedVillage'
import { readLatestFps, trackFrame } from '../lib/fps-meter'
import { ReloadResume } from './forge/ReloadResume'
import { BrowserWindowFocus } from './forge/BrowserWindowFocus'
import { postEffectsNeeded } from '../lib/post-effects'
import { bloomDrawn, displayedDeckId, getDeckBloomHand, setDeckOnScreen, subscribeDeckBloom } from '@/lib/deck-bloom'
import { usePlaceMode } from '@/lib/slide-show'
import { VillageVoiceWidget } from './village/VillageVoiceWidget'
import { VillageScreenBackdrop } from './village/VillageScreenBackdrop'
import { ConnectionWarning } from './forge/ConnectionWarning'
import { getVillageScreen, openVillagePicker, subscribeVillageScreen } from './village/village-actions'
import { deriveWorldPlayOnly, setPlayModeActive, stripLegacyPlayModeSetting } from '../lib/play-mode'
import { openSummonMenu } from './village/summon-request'
import { openKeychain } from './village/keychain-store'
import { FEATURE_KEY_RULES, REALTIME_KEYCHAIN_ID } from '@/lib/feature-keys'
import { getFeatureKeyStates, hasFreshFeatureKeyStates, peekFeatureKeyState } from '@/lib/feature-keys-client'
import { useAcademyEnabled } from './village/academy-store'
import { installTestHarness } from '@/lib/test-harness'
import { HOSTED_LOCKED_SPELL_LINE, HOSTED_USER_LOCKED_SPELL_IDS, ONLINE_COMBAT_OFF_LINE, REALTIME_SPELL_ID, SPELL_DEFS, SUMMON_HARNESSES, hostedNotInBuild, isHostedUserLockedSpell, isOnlinePvpCombatSpell, isSpellId, onlineCombatRefusals, type SpellId } from '@/lib/spellbook'
import { isHostedServerLockedSpell } from '@/lib/spell-pick'
import { armCombatSpellSelection, createDeferredSpellSelection, playSpellSelectSoundSafe } from '@/lib/spell-select'
import { mediaUploadsOnNow, useMediaUploadsOn } from '@/lib/media-uploads-client'
import { useWorldEvents } from '@/hooks/useWorldEvents'
import { requestPortalGateReveal } from './forge/PortalGateLayer'
import { PortalZeroCanonicalButton } from './forge/PortalZeroCanonicalButton'
import { PortalTransitionOverlay } from './forge/PortalTransitionOverlay'
import { WorldLoadingBar } from './forge/WorldLoadingBar'
import { GroundTextureWindow, GroundElevationWindow } from './forge/GroundSpellWindows'
import { SkyPanel } from './forge/SkyPanel'
import { LightsPanel } from './forge/LightsPanel'
import { PaintBrushPanel } from './forge/PaintBrushPanel'
import { Text3DPanel } from './forge/Text3DPanel'
import { SpellTabHost } from './forge/spelltabs/SpellTabHost'
import { RoomChip } from './forge/RoomChip'
import { RoomWaitLine } from './forge/RoomWaitLine'
import { OnlineSign } from './online/OnlineSign'
import { WorldMenuHost } from './forge/WorldMenuHost'
import { WorldPreviewCapture } from './forge/WorldPreviewCapture'
import { PlaceMenuHost } from './forge/PlaceMenuHost'
import { GameMenuButton } from './forge/GameMenuButton'
import { GAME_HUD_TEXT, GameKeycap } from './forge/GameKeycap'
import { VoiceTypeMic } from './forge/VoiceTypeMic'
import { PerfHeartbeat } from './forge/PerfHeartbeat'
import { SunShadows, canvasShadows } from './forge/SunShadows'
import { RenderHygiene } from './forge/RenderHygiene'
import { FlopSaverDriver } from './forge/FlopSaverDriver'
import { CameraRange, SceneWarmup } from './forge/SceneWarmup'
import { FirstLight, SkyStandIn, WorldLookPrimer } from './forge/FirstLight'
import { AwayModeDriver, AwayOverlay, useAwayState } from './forge/AwayMode'
import { CameraBlackbox } from './forge/CameraBlackbox'
import { useFlopCaps } from '@/lib/use-flop-caps'
import { GameMenu, OPEN_CONFIG_EVENT, OPEN_HELP_EVENT } from './game-menu/GameMenu'
import { CharacterMenuHost } from './village/CharacterMenuHost'
import { GameMenuRailButton } from './game-menu/GameMenuRailButton'
import { WorldMapHost } from './forge/WorldMapHost'
import { CharacterRailButton } from './village/CharacterRailButton'
import { SpellsNudge } from './forge/SpellsNudge'
import { PhonePlacementBar } from './forge/PhonePlacementBar'
import { ControlsHint } from './forge/ControlsHint'
import { DemoCreditsChip } from './forge/DemoCreditsChip'
import { GameMenuCameraDrift } from './game-menu/GameMenuCameraDrift'
import { OasisVRHost } from './vr/OasisVRHost'
import { VREntryButton } from './vr/VREntryButton'
import { SmoothUiFlag } from './ui-kit/SmoothUiFlag'
import { publishVrVolumes, registerVrVolumeHandler } from '@/lib/vr/vr-sound-bridge'
import { DesktopHudCorner } from './forge/DesktopHudCorner'
import { useOasisVR } from '@/lib/vr-state'
import { ensureQuestLiteBoot, questLiteFlatDpr, readDevicePixelRatio, useQuestLiteActive, useQuestLiteBoot } from '@/lib/quest-lite'
import { FrameCapDriver, useFrameCapFps } from '@/components/forge/FrameCap'
import { TravelReadyDriver } from '@/components/forge/TravelReadyDriver'
import { AgentSelectionLayer } from './village/AgentSelectionLayer'
import { GameTooltip } from './forge/GameTooltip'
import { AnimationBrowser } from './forge/AnimationBrowser'
import { SkyTransition } from './forge/SkyTransition'
import { KitConfirmHost, useKitStyle } from './ui-kit'
import { settingsLookStyle, useSettingsLook } from '@/lib/settings-look'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { MobileOasisControls, useIsMobileOasis } from './forge/MobileOasisControls'
import { EmoteDanceButton } from './forge/EmoteDanceButton'
import { FormArrivalHint } from './forge/FormArrivalHint'
import { FormSubmittedBrowser3D } from './forge/FormSubmittedBrowser3D'
import { CombatBoltLayer } from './forge/CombatBoltLayer'
import { MediaKeysPrompt } from './forge/MediaKeysPrompt'
import { SkyLeapBurst } from './forge/SkyLeapBurst'
import { MachineGunLayer } from './forge/MachineGunLayer'
import { MeleeLayer } from './forge/MeleeLayer'
import { FirstMinuteLayer } from './forge/FirstMinuteLayer'
import { ThreeSpellsLoadWatch } from './forge/three-spells/ThreeSpellsLoadWatch'
import { ThreeSpellsOverlay } from './forge/three-spells/ThreeSpellsOverlay'
import { FirstQuestsLayer } from './forge/first-quests/FirstQuestsLayer'
import { KeepIt } from './forge/keep/KeepIt'
import { TargetDummy } from './forge/first-minute/TargetDummy'
import { resolveInitialShowKeyHints } from '@/lib/key-hints-default'
import { QuestWorldLayer } from './forge/first-quests/QuestWorldLayer'
import { FirstMinuteOverlay } from './forge/FirstMinuteOverlay'
import { PlayerVitalsHud } from './forge/PlayerVitalsHud'
import { PresentationLayer, useIsSlideDeckWorld, usePresenting } from './forge/PresentationLayer'
import { isPowerpointSite } from '@/lib/powerpoint-host'
import { PvPOverlay } from './forge/PvPOverlay'
import { ChatRailButton, WorldChatOverlay } from './forge/WorldChatOverlay'
import { RailPlateFit } from './forge/GameMenuButton'
import { PlayerSpellbookPanel } from './forge/PlayerSpellbookPanel'
import { GlobalNotice, showNotice } from './forge/GlobalNotice'
import { ForkWelcomeModal } from './forge/ForkWelcomeModal'
import { UploadPanel } from './forge/UploadPanel'
import { QuestProgressTracker } from './forge/QuestProgressTracker'
import { QuestZeroNpcExclamation } from './forge/QuestZeroNpcExclamation'
import { WORLD_Z_RANGE, isLayerOpen, layerZ, subscribeLayers, useLayer } from '@/lib/ui-kit/layers'
import { displayedWorldIdForPanels, usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { closeCharacter } from './village/character-store'
import { useGameMenu } from '@/lib/game-menu/menu-store'
import { useWorldChat } from '@/lib/world-chat'
import { CANVAS_START_CAMERA_POSITION } from '@/lib/landing-camera'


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
  React.useLayoutEffect(() => bindStudioPress(get().gl.domElement, () => {
    const state = get(), input = useInputManager.getState(), world = useOasisStore.getState()
    if (!state.events.enabled) return null
    if (input._uiLayerStack.length) {
      const editorId = stationPanelOpen()
      return editorId && input._uiLayerStack.at(-1) === STATION_PANEL_LAYER ? { editorId } : null
    }
    if (world.paintMode || world.placementPending || !['third-person', 'noclip', 'orbit'].includes(input.inputState)) return null
    return {
      scene: state.scene, camera: state.camera, layers: state.raycaster.layers.mask,
      feet: input.inputState === 'third-person' ? getPlayerAvatarPose()?.position ?? null : null,
      centre: isFreeMouseHeld() || document.pointerLockElement === state.gl.domElement,
    }
  }), [get])
  useEffect(() => {
    const currentEvents = get().events
    set({
      events: {
        ...currentEvents,
        filter: clickFirst,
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
    markPlayerWorldPlayable(worldId)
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

function mergeSettingsWithDefaults(deviceDefaults: OasisSettings, saved: Partial<OasisSettings> & { rp1Mode?: unknown }): OasisSettings {
  const savedSpellSounds = saved.spellSounds && typeof saved.spellSounds === 'object'
    ? saved.spellSounds
    : {}
  const cleanSaved = stripLegacyPlayModeSetting(saved)
  return {
    ...deviceDefaults,
    ...cleanSaved,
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
  return sky && 'backgroundPath' in sky ? `${OASIS_BASE}${sky.backgroundPath}` : null
}

function SkyBackgroundInner({ backgroundId }: { backgroundId: string }) {
  const skyConfig = SKY_BACKGROUNDS.find(s => s.id === backgroundId) || SKY_BACKGROUNDS[0]

  // A sharp picture for the background, on a sphere (an sRGB picture, not drei's half-float cube: Merge Kid, 14 Dec);
  // the same sky's small HDR lights the scene.
  if ('backgroundPath' in skyConfig) {
    return (
      <>
        <SkyPictureSphere url={`${OASIS_BASE}${skyConfig.backgroundPath}`} />
        <Environment files={`${OASIS_BASE}${skyConfig.envPath}`} />
      </>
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

// Wrapper: keeps old sky visible until new one loads (no black flash)
// SkyErrorBoundary catches CDN/file failures → falls back to procedural stars
function SkyBackground({ backgroundId }: { backgroundId: string }) {
  const [activeId, setActiveId] = useState(backgroundId)
  const [, startTransition] = useTransition()
  useEffect(() => {
    startTransition(() => setActiveId(backgroundId))
  }, [backgroundId])
  return (
    <SkyErrorBoundary sky={activeId} fallback={<Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={0.3} />}>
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
      // Arming the welcome Firebolt changes camera automatically. Keep the crosshair clear.
      if (inputState === 'third-person' && isWelcomeShoot(getFirstQuests())) {
        setVisible(false)
        return
      }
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
  const villageAgents = useOasisStore(s => s.agentEngine.order.length > 0)
  const hasSlides = useOasisStore(s => s.placedCatalogAssets.some(asset => Boolean(asset.imageUrl || asset.videoUrl)))
  const flopLevel = useFlopCaps().level
  const hudKit = useKitStyle()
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
        <span
          data-testid="oasis-flop-saver"
          data-kit-style={hudKit}
          className={`col-span-2 justify-self-end text-right text-[9.5px] leading-[15px] ${hudKit !== 'forged' ? 'px-2 py-0.5 font-bold uppercase tracking-[0.08em]' : ''}`}
          style={
            hudKit === 'parchment'
              ? { borderRadius: 3, border: '1px solid #6b4423', background: 'rgba(248,238,210,0.94)', color: '#7c2d12', fontFamily: "var(--font-cinzel), Georgia, serif", boxShadow: '0 2px 6px rgba(42,24,6,0.35)' }
              : hudKit === 'glass'
                ? { borderRadius: 7, border: '1px solid rgba(210,236,255,0.38)', background: 'rgba(12,20,34,0.68)', WebkitBackdropFilter: 'blur(4px)', backdropFilter: 'blur(4px)', color: '#fde68a', textShadow: '0 1px 2px rgba(0,0,0,0.9)', fontFamily: "var(--font-space-grotesk), 'Segoe UI', system-ui, sans-serif" }
                : hudKit === 'terminal'
                  ? { borderRadius: 0, border: '1px solid #fbbf24', background: '#050b07', color: '#fbbf24', fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace" }
                  : { ...GAME_HUD_TEXT, color: '#fbbf24' }
          }
        >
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
      {/* Top of the key list: E (talk / use), Space (jump), Shift (run), then camera and menus; Sit sits lower. */}
      {walking && hint(kb('use'), village && villageNearby && nearbyName ? `Talk · ${nearbyName}` : 'Talk / Use')}
      {walking && hint(kb('jump'), 'Jump')}
      {walking && hint(kb('run'), 'Run')}
      {/* C alone no longer changes the view: Shift+C does (lib/camera-modes.ts). With a free mouse there is no mouse to
          give back, so no Esc / Mouse hint. */}
      {kb('camera-mode') && hint(`Shift ${kb('camera-mode')}`, 'Camera')}
      {(village || (!freeMouse && pointerLocked)) && hint('Esc', village ? 'Back' : 'Mouse')}
      {village && villageNearby && hint(kb('talk'), nearbyName ? `Voice · ${nearbyName}` : 'Voice')}
      {!village && hint(kb('dance'), 'Dance')}
      {village
        ? villageAgents && hint(kb('next-agent'), 'Next Agent')
        : hasAgentWindows && enterFocus && hint('N', 'Focus Agent')}
      {boundKeys.map && hint(kb('map'), 'Map')}
      {hasSlides && hint(kb('picture-next'), 'Next Pic')}
      {village && academy && hint(kb('character'), 'Character', { accent: '#fbbf24' })}
      {canSit && hint(kb('sit'), 'Sit')}
      {boundKeys['key-hints'] && hint(kb('key-hints'), 'Hide keys')}
      </>}
    </div>
  )
}

function PostProcessing() {
  const vrActive = useOasisVR(s => s.active)
  const questLite = useQuestLiteActive()
  const { settings: saved } = useContext(SettingsContext)
  // Flop saver (src/lib/flop-saver.ts) holds post effects down while the frame rate is low.
  const caps = useFlopCaps()
  // The place stage, or a gallery deck that is presenting: bloom stays off until this visit flips it.
  // The flip is read for the displayed deck only, so the next deck does not inherit it.
  // saved.bloomEnabled is only read. Other worlds keep drawing that switch.
  const placesOn = usePlaceMode()
  const presenting = usePresenting()
  const deckOn = placesOn || presenting
  const displayedId = useOasisStore(displayedDeckId)
  const hand = useSyncExternalStore(subscribeDeckBloom, () => getDeckBloomHand(displayedId), () => null)
  useEffect(() => { setDeckOnScreen(deckOn, displayedId) }, [deckOn, displayedId])
  useEffect(() => () => { setDeckOnScreen(false) }, [])
  const bloomEnabled = bloomDrawn(deckOn, saved.bloomEnabled, hand, caps.bloom)
  const vignetteEnabled = saved.vignetteEnabled && caps.vignette
  const chromaticEnabled = saved.chromaticEnabled && caps.chromatic
  // Phones choke on the sprint boost (60 → 12 FPS the moment Dash fires): no boost there. A sprint only strengthens
  // an effect that is switched on; it never turns one on, nor starts the stack (lib/post-effects.ts, 24 Nov).
  const mobileOasis = useIsMobileOasis()

  const effectsOn = postEffectsNeeded({ bloom: bloomEnabled, vignette: vignetteEnabled, chromatic: chromaticEnabled })
  // Keep the linear render target after the effects first turn on. Draws to
  // the screen would change every lit shader's output color space at once.
  const [composerUsed, setComposerUsed] = useState(false)
  useEffect(() => {
    if (!vrActive && effectsOn) setComposerUsed(true)
  }, [vrActive, effectsOn])

  if (questLite || vrActive || (!effectsOn && (mobileOasis || !composerUsed))) return null

  return (
    <PostEffectsRig
      bloomEnabled={bloomEnabled}
      bloomIntensity={saved.bloomIntensity ?? 0.4}
      vignetteEnabled={vignetteEnabled}
      chromaticEnabled={chromaticEnabled}
      mobileOasis={mobileOasis}
    />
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
      className={`fixed top-4 right-4 z-[calc(var(--z-hud)_+_3)] font-mono font-bold pointer-events-none select-none ${mobileOasis ? '' : 'hidden max-[700px]:block'} max-[700px]:right-[10px] max-[700px]:top-[var(--oasis-mobile-top-right-clear,60px)] [@media(max-height:480px)_and_(pointer:coarse)]:right-[10px] [@media(max-height:480px)_and_(pointer:coarse)]:top-[var(--oasis-mobile-top-right-clear,46px)]`}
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
      if (isQuestTrackingSuppressed()) return
      for (const questId of questsFromWorldChange(prev, state)) {
        completeQuest(questId)
      }
    })
    return unsub
  }, [enabled])
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN SCENE
// ═══════════════════════════════════════════════════════════════════════════════

type QuickAgentType = 'hermes' | 'openclaw' | 'gemini' | 'anorak' | 'codex' | 'anorak-pro' | 'realtime'
type PlaceAgentType = QuickAgentType | 'browser'

// The label a placed agent window starts with (the quick launcher that also listed these is gone, One Oasis 19 Dec).
const QUICK_AGENT_LABELS: Record<QuickAgentType, string> = {
  hermes: 'Hermes', openclaw: 'OpenClaw', gemini: 'Gemini', anorak: 'Claude Code', codex: 'Codex', 'anorak-pro': 'Anorak Pro', realtime: 'Real-time',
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
    requestPlayerAvatarWorldSpawn(activeWorldId, pose)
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

// ═══════════════════════════════════════════════════════════════════════════════
// SCENE CANVAS — the world, apart from the HUD (Debt Ledger #19). A panel opening, the pointer locking or the input
// state changing re-renders Scene, not this: it draws again when one of these props changes. (R3F's Canvas also reads
// every context above it, so Scene keeps those values stable.) Nothing in here may count on Scene re-rendering it.
// ═══════════════════════════════════════════════════════════════════════════════

type OasisStoreState = ReturnType<typeof useOasisStore.getState>

interface SceneCanvasProps {
  vrActive: boolean
  awayResting: boolean
  capFps: ReturnType<typeof useFrameCapFps>
  selectObject: OasisStoreState['selectObject']
  worldSkyBackground: OasisStoreState['worldSkyBackground']
  skyAfterWalkable: boolean
  playableWorldReady: boolean
  playableWorldId: OasisStoreState['activeWorldId']
  slideDeck: boolean
  hostedMode: boolean
  oldOnboarding: boolean
  settings: OasisSettings
  worldReadOnly: boolean
  localOasis: boolean
  mobileOasis: boolean
  activeWorldIsGoogleForm: boolean
  collabPage: boolean
  activeWorldId: OasisStoreState['activeWorldId']
  questLite: boolean
}

const SceneCanvas = memo(function SceneCanvas({
  vrActive, awayResting, capFps, selectObject, worldSkyBackground, skyAfterWalkable, playableWorldReady, playableWorldId, slideDeck, hostedMode, oldOnboarding, settings, worldReadOnly, localOasis, mobileOasis, activeWorldIsGoogleForm, collabPage, activeWorldId, questLite,
}: SceneCanvasProps) {
  // Panels drawn in the world read the keys as they draw (controlCode), so a rebinding has to redraw the world.
  useControlCodes()
  const flopResolution = useFlopCaps().resolution
  const liveQuestLiteDpr = questLite ? questLiteFlatDpr(readDevicePixelRatio(), flopResolution) : undefined
  // Freeze the Canvas dpr prop while presenting in VR so entering VR never calls gl.setPixelRatio mid-session.
  const frozenVrDprRef = useRef<number | undefined>(liveQuestLiteDpr)
  if (!vrActive) frozenVrDprRef.current = liveQuestLiteDpr
  const canvasDpr = questLite ? (vrActive ? frozenVrDprRef.current : liveQuestLiteDpr) : undefined
  return (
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
      // Quest Lite caps flat DPR at 1.0 and honors FlopSaver resolution tiers (0.75 / 0.5) across Canvas re-renders
      // without touching XR framebuffer DPR while presenting. Standard omits dpr so FlopSaverDriver controls it.
      dpr={canvasDpr}
      gl={{ antialias: true, stencil: true }}
      shadows={canvasShadows}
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
        {/* A world without a sky picture is complete as it is: the first one it gets melts in like every later one. */}
        {!worldSkyBackground && skyAfterWalkable && playableWorldReady && <SkyShownSignal />}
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
        {/* Entry checks headset support. Heavy OasisVR rig lazy-loads only when a headset is available. */}
        <OasisVRHost />
        {/* -5s / Play / +15s over the nearest loudspeaker, music object or video, pressed with a controller ray. */}
        {vrActive && <VRMediaControls />}
        <PointerLockRaycaster />
        <ScenePlayableSignal worldReady={playableWorldReady} worldId={playableWorldId} />
        {skyAfterWalkable && !vrActive && !slideDeck && <WorldPreviewCapture hosted={hostedMode} />}
        <CameraSettledSignal />
        {oldOnboarding && <OnboardingSpawnPrimer controlMode={settings.controlMode} />}
        {settings.controlMode === 'noclip' && <SprintParticles />}

        {settings.showGrid && !worldReadOnly && !activeWorldIsGoogleForm && (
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
            // Only its shader lays it flat: to a ray it stands upright, a 50 m wall through the middle of the world.
            raycast={catchNoRay}
          />
        )}

        {/* ─═̷─═̷─🌍─═̷─═̷─ THE FORGE ─═̷─═̷─🌍─═̷─═̷─ */}
        <Suspense fallback={null}>
          <ForgeRealm />
          <FormSubmittedBrowser3D />
          {oldOnboarding && <RookieMerlinWorldPrompt />}
        </Suspense>
        {/* ─═̷─═̷─🏘 VILLAGE — engine agents at desks around the spawn point ─═̷─═̷─🏘 */}
        {localOasis && <VillageIdentityGate><VillageWorld /></VillageIdentityGate>}
        {/* The 3D Pill Deck: the world "ASI Pill <date>" shows that day's Daily Pill (local only; components/forge/pill-deck/). */}
        {!hostedMode && <PillDeckLayer enabled />}
        {/* Receipts & Books: the big screen beside the agent who keeps them (local only; components/books/). */}
        {localOasis && <BooksScreen3D />}
        {!vrActive && <WorldMapHost />}
        {/* ─═̷─═̷─⚔ Combat-bolt dispatcher — routes to the 10 designs in
            src/components/forge/bolts/ based on settings.{spell}Design.
            Enabled in non-form, non-slide worlds (writable and read-only) so arming
            a combat spell casts immediately with no Play/Build switch. ─═̷─═̷─⚔ */}
        <CombatBoltLayer enabled={!activeWorldIsGoogleForm && !slideDeck} settings={settings} warmOnLoad={!activeWorldIsGoogleForm && !slideDeck} />
        <SkyLeapBurst />
        <MediaKeysPrompt />
        {/* Hold-to-fire hitscan gun (spellbook → Combat → Machine Gun). */}
        <MachineGunLayer enabled={!activeWorldIsGoogleForm && !slideDeck} />
        <MeleeLayer enabled={!activeWorldIsGoogleForm && !slideDeck} />
        {/* The first-minute prototype (off unless ?first-minute=1): a straw dummy and a bolt in hand on landing. */}
        {!collabPage && <FirstMinuteLayer />}
        {/* Three spells to choose from (off unless its switch: src/lib/three-spells.ts): when the world has loaded. */}
        {!activeWorldIsGoogleForm && !collabPage && <ThreeSpellsLoadWatch />}
        {/* First quests on a fresh install (src/lib/first-quests/state.ts): decides once, ticks quests 1 to 3. */}
        {!activeWorldIsGoogleForm && !collabPage && <FirstQuestsLayer hosted={hostedMode} />}
        {/* "Keep it": the plaza is swept every night, so what a visitor built there can become a world of their own. */}
        {hostedMode && !collabPage && <KeepIt />}
        {/* Its target, the straw dummy you see (Wizard's; renders nothing until the switch places it). */}
        {!collabPage && <TargetDummy />}
        {/* The first quests' world side: the lit ring, the dummy's place, the summon circle (Wizard's; nothing unless the chain is on). */}
        {!activeWorldIsGoogleForm && !collabPage && <QuestWorldLayer />}
        {oldOnboarding && !collabPage && <QuestZeroNpcExclamation activeWorldId={activeWorldId} />}

        {/* ─═̷─═̷─📸─═̷─═̷─ PANORAMA CAPTURE (Ctrl+Shift+P) ─═̷─═̷─📸─═̷─═̷─ */}
        <PanoramaCapture />
        <ViewportScreenshotBridge />
        {!hostedMode && oldOnboarding && <PortalZeroCanonicalButton />}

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
})

export default function Scene() {
  const vrActive = useOasisVR(s => s.active)
  const hasActiveAgentWindows = useOasisStore(s => s.placedAgentWindows.some(w => !isRetiredAgentWindow(w)))
  // Away mode's rest drives the Canvas's frameloop (see the Canvas below).
  const awayResting = useAwayState().resting
  const skyAfterWalkable = useWorldWalkable()
  // The frame cap (FrameCap.tsx): with one, the Canvas waits ('never') and FrameCapDriver draws it when a frame is due.
  const capFps = useFrameCapFps()
  const hostedMode = useIsHostedOasis()
  // The public Oasis's upload spells follow the doorman's live switch (lib/media-uploads-client.ts).
  const mediaUploadsOn = useMediaUploadsOn(hostedMode)
  const hostedRefusals = useMemo(() => hostedNotInBuild(mediaUploadsOn), [mediaUploadsOn])
  // ─═̷─ Every local page is the One Oasis (19 Dec, lib/oasis-profile.ts), engine agents at desks; a hosted page never is. ─═̷─
  const localOasis = !hostedMode && isLocalOasisPage()
  // Room play (PvP) and world chat: who has them is decided in lib/collab/collab-session.ts.
  const collabRole = useCollabSession(s => s.role)
  const collabRestoringLocal = useCollabSession(s => s.restoringLocal)
  const collabOnlineCanEdit = useCollabSession(s => s.onlineCanEdit)
  const collabOnlineWorld = useCollabSession(s => s.onlineWorld)
  const onlineCombatOff = collabRole === 'online' && Boolean(collabOnlineWorld) && collabOnlineWorld?.pvp !== true
  const spellRefusals = useMemo(() => {
    if (!hostedMode && !onlineCombatOff) return undefined
    return { ...(hostedMode ? hostedRefusals : {}), ...onlineCombatRefusals(onlineCombatOff) }
  }, [hostedMode, hostedRefusals, onlineCombatOff])
  const roomPlay = roomPlayOn(localOasis, collabRole)
  const roomChat = roomChatOn(localOasis, collabRole)
  const capabilities = useOasisCapabilities()
  const mobileOasis = useIsMobileOasis()
  const isAdmin = capabilities.admin
  const canUseLocalPanels = capabilities.canUseLocalPanels
  const canUseFullWizard = capabilities.canUseFullWizard
  const [isDragging, setIsDragging] = useState(false)
  useWorldEvents()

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
          next.showKeyHints = resolveInitialShowKeyHints(saved)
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
          return { ...deviceDefaults, showKeyHints: resolveInitialShowKeyHints(null) }
        }
      }
      // A fresh start already has the counter on: record that now, so a later Off survives the next reload.
      if (isProbablyMobileDevice()) { try { localStorage.setItem(MOBILE_FPS_DEFAULT_KEY, String(1)) } catch {} }
      return adoptFreeMouse({ ...deviceDefaults, showKeyHints: resolveInitialShowKeyHints(null) }, undefined)
    }
    return deviceDefaults
  })
  // ─═̷─ The old onboarding chain: always on the deployed Oasis; on a local one only with Settings > Misc > Old onboarding. ─═̷─
  const oldOnboarding = !localOasis || settings.oldOnboarding === true
  // ─═̷─═̷─⚔️─═̷─═̷─{ QUEST TRACKER — auto-detect onboarding actions }─═̷─═̷─⚔️─═̷─═̷─
  useQuestTracker(oldOnboarding)
  const controlModeRef = useRef(settings.controlMode)

  useEffect(() => {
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
  const storedSky = useOasisStore(s => s.worldSkyBackground)
  // A place deck draws its own sky. A gallery deck keeps the world's sky, exactly as before.
  const placeSky = useSlideShow(s => s.skyId)
  const worldSkyBackground = placeSky || storedSky
  // InputManager is THE authority for what controls are active
  const inputState = useInputManager(s => s.inputState)
  const isAgentFocused = inputState === 'agent-focus'

  // ─═̷─═̷─🌍─═̷─═̷─{ WORLD LOADER — ensures conjured assets + world state loaded }─═̷─═̷─🌍─═̷─═̷─
  useWorldLoader()

  const isViewMode = useOasisStore(s => s.isViewMode)
  const isViewModeEditable = useOasisStore(s => s.isViewModeEditable)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldReady = useOasisStore(s => s._worldReady)
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  // Static form mode: a Google Form world has a clean HUD (Menu, World, Character) and no spells, vitals or quests.
  const activeWorldIsGoogleForm = useOasisStore(s => isGoogleFormWorldObjects(s.spatialWebObjects))
  // Mark form worlds on <html> so upright phones keep only MENU on the left rail (globals.css).
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (activeWorldIsGoogleForm) document.documentElement.setAttribute('data-form-world', '1')
    else document.documentElement.removeAttribute('data-form-world')
    return () => { document.documentElement.removeAttribute('data-form-world') }
  }, [activeWorldIsGoogleForm])
  // A slide-deck world (powerpoint door) or the dedicated powerpoint.04515.xyz host is a presentation:
  // only Menu stays on the rail from frame 1 (no demo credits or chrome flash before load), and while presenting there is no thumbstick.
  const powerpointSite = isPowerpointSite()
  const slideDeck = useIsSlideDeckWorld() || powerpointSite
  const presenting = usePresenting()
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (slideDeck) document.documentElement.setAttribute('data-slide-deck', '1')
    else document.documentElement.removeAttribute('data-slide-deck')
    return () => { document.documentElement.removeAttribute('data-slide-deck') }
  }, [slideDeck])

  const activeWorldMeta = worldRegistry.find(world => world.id === activeWorldId)
  // A Collab Room guest page is read-only for its whole life (lib/collab/collab-session.ts): play mode, no build tools.
  const collabGuest = isCollabGuest()
  // The collab site (guests only; without an invite OasisClient shows the invite card instead of this scene): no first
  // minute, three spells, first quests or welcome links, a guest comes to see the host's world (Anorakdev P0, 18 Dec).
  const collabPage = isCollabSite()
  const {
    canWrite: activeWorldCanWrite,
    writeKnown: activeWorldWriteKnown,
    playOnly: worldReadOnly,
  } = deriveWorldPlayOnly({
    collabGuest,
    isOnlineWorld: collabRole === 'online' || collabRestoringLocal,
    onlineWorldCanEdit: collabRole === 'online' && !collabRestoringLocal && collabOnlineCanEdit,
    homeMetaCanWrite: Boolean(activeWorldMeta?.canWrite),
    isViewMode,
    isViewModeEditable,
    hasActiveWorldMeta: Boolean(activeWorldMeta),
  })
  // What a click may select follows the world's edit right (lib/play-mode.ts, read by event-bus.ts).
  useEffect(() => {
    setPlayModeActive(worldReadOnly)
    if (!worldReadOnly) return
    const store = useOasisStore.getState()
    store.selectObject(null)
    store.setInspectedObject(null)
    if (store.placementPending) store.cancelPlacement()
    if (store.paintBrushPanelOpen) store.setPaintBrushPanelOpen(false)
    if (store.terrainBrushPanelOpen) store.setTerrainBrushPanelOpen(false)
    if (store.paintMode) store.exitPaintMode()
  }, [worldReadOnly])
  // Online, the active world is still the one this page came from: the Online World on screen is no welcome hub.
  const worldFromRoom = useOasisStore(s => s._worldFromRoom)
  const isPortalZeroWorld = activeWorldId === WELCOME_HUB_WORLD_ID && !worldFromRoom
  const playableWorldId = isViewMode ? (viewingWorldId || activeWorldId) : activeWorldId
  const playableWorldReady = useOasisStore(worldIsThere)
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
    worldReadOnly,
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
  const [helpOpen, setHelpOpen] = useState(false)
  // The rail is one stacking context with the menus it holds (Settings, World, Profile): on the HUD, so Mindcraft
  // covers its buttons (the owner, 2026-11-23); on the place layer while one of its menus is open, so that menu is
  // over the panels and Mindcraft.
  const railMenuOpen = useSyncExternalStore(subscribeLayers, () => RAIL_MENU_IDS.some(isLayerOpen), () => false)
  // The menu layer (src/lib/ui-kit/layers.ts), above the main menu that opens it: Esc closes Help first.
  useLayer('help', 'menu', helpOpen, () => setHelpOpen(false))
  usePhoneFullPanel(helpOpen, 'help-panel')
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
  const [geminiOpen, setGeminiOpen] = useState(false)
  const [spellbookOpen, setSpellbookOpen] = useState(false)
  const [deferredSpell] = useState(createDeferredSpellSelection)
  useEffect(() => () => deferredSpell.cancel(), [activeWorldId, deferredSpell])
  // Switching worlds (including hosted read-only visits via enterViewMode) closes any open large
  // panel so all phone screen furniture returns immediately in the new world.
  const displayedWorldId = displayedWorldIdForPanels({ isViewMode, viewingWorldId, activeWorldId })
  const prevWorldIdForPanelsRef = useRef<string | null>(displayedWorldId)
  useEffect(() => {
    if (prevWorldIdForPanelsRef.current && displayedWorldId && prevWorldIdForPanelsRef.current !== displayedWorldId) {
      setSpellbookOpen(false)
      setHelpOpen(false)
      closeCharacter()
      useGameMenu.getState().closeMenu()
      useWorldChat.getState().setOpen(false)
      window.dispatchEvent(new CustomEvent('oasis:close-config'))
    }
    if (displayedWorldId) prevWorldIdForPanelsRef.current = displayedWorldId
  }, [displayedWorldId])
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
  // On the deployed Oasis these panels mount 2 s after the world is walkable (or when they open, if sooner), so their
  // chunks stay off a stranger's first load (Innkeeper, 4 Dec; forge/lazy-panels.tsx) and they are listening before
  // anything can call them (Merge Goat on 3b0aca2d: Gemini Live hears 'oasis:gemini-live-prompt' from the test altar,
  // the Wizard console 'oasis:open-wizard-assets-tab', without being opened first). A local Oasis mounts them at once.
  const afterWalkable = useAfterWorldPlayable(2000)
  const wizardMounted = useOnceTrue(wizardOpen || afterWalkable)
  const geminiMounted = useOnceTrue(geminiOpen || afterWalkable)
  // The altar's tutor prompt shows the panel before its session starts: never an unseen session (Hacker, 19 Dec).
  const openGeminiPanel = useCallback(() => setGeminiOpen(true), [])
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
    const open = () => { setWizardOpen(true); completeQuest('open-wizard') }
    window.addEventListener('oasis:open-wizard', open)
    return () => window.removeEventListener('oasis:open-wizard', open)
  }, [])

  // New event hooks for the standalone Sky / Lights panels.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const openSky = () => { setSkyPanelOpen(true) }
    const openLights = () => { setLightsPanelOpen(true) }
    window.addEventListener('oasis:open-sky-panel', openSky)
    window.addEventListener('oasis:open-lights-panel', openLights)
    return () => {
      window.removeEventListener('oasis:open-sky-panel', openSky)
      window.removeEventListener('oasis:open-lights-panel', openLights)
    }
  }, [])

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
  const placeQuickAgentWindow = (agentType: PlaceAgentType) => {
    deferredSpell.cancel()
    useAudioManager.getState().play('place')
    const label = agentType === 'browser' ? 'Browser' : QUICK_AGENT_LABELS[agentType]
    useOasisStore.getState().enterPlacementMode({
      type: 'agent',
      name: label,
      agentType,
      agentRenderMode: 'live-html',
      ...(agentType === 'browser' ? { agentBrowserSurfaceMode: 'live-browser' as const, agentFrameStyle: 'baroque', agentFrameThickness: 7 } : {}),
    })
  }

  // Disarm any armed combat spell/gun immediately when entering an Online World with Fighting (PvP) off or when the owner turns it off.
  useEffect(() => {
    if (!onlineCombatOff) return
    const store = useOasisStore.getState()
    if (isOnlinePvpCombatSpell(store.selectedSpellId)) store.setSelectedSpellId(null)
  }, [onlineCombatOff])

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
  const [spellClosers] = useState(() => ({
    closeSky: () => setSkyPanelOpen(false),
    closeLights: () => setLightsPanelOpen(false),
    closeSpelltabs: () => window.dispatchEvent(new Event('oasis:close-spelltabs')),
  }))
  useEffect(() => watchActiveSpell(useOasisStore, spellClosers), [spellClosers])

  // An edit-tool spell picked before this page knows whether the world is writable (the world list is still coming): its window cannot
  // mount yet. Ask for the list and cast again once it has answered (or say so), instead of setting a window 'open' that nothing shows.
  const editVisitKeyNow = editVisitKey({ activeWorldId, isViewMode, viewingWorldId })
  const waitingEditSpell = useRef<(WaitingEditSpell & { timer: ReturnType<typeof setTimeout> }) | null>(null)
  const stopWaitingEditSpell = () => {
    if (waitingEditSpell.current) clearTimeout(waitingEditSpell.current.timer)
    waitingEditSpell.current = null
  }
  const handleSpellbookCast = (spellId: SpellId, skipHostedKeyWait = false) => {
    deferredSpell.cancel()
    stopWaitingEditSpell()
    const store = useOasisStore.getState()
    const isCombat = SPELL_DEFS[spellId]?.category === 'combat'
    // In Online Worlds with Fighting (PvP) off, combat spells and the gun are refused.
    if (onlineCombatOff && isOnlinePvpCombatSpell(spellId)) {
      playSpellbookSound(spellId)
      setSpellbookOpen(false)
      showNotice(ONLINE_COMBAT_OFF_LINE, 'info', { hint: true })
      return
    }
    const needsHostedKeyCheck = hostedMode && !canUseFullWizard && Object.hasOwn(FEATURE_KEY_RULES, spellId)
    const hostedUserLocked = !canUseFullWizard && (
      isHostedUserLockedSpell(spellId) ||
      isHostedServerLockedSpell(hostedMode, peekFeatureKeyState(spellId))
    )
    // The public Oasis offers no agent, browser window or upload (greyed in the book; this holds for any other way in).
    const refused = hostedMode ? hostedNotInBuild(mediaUploadsOnNow())[spellId] : undefined
    if (refused) {
      playSpellbookSound(spellId)
      setSpellbookOpen(false)
      showNotice(refused, 'warn', { hint: true })
      return
    }

    if (hostedUserLocked) {
      playSpellbookSound(spellId)
      setSpellbookOpen(false)
      showNotice(HOSTED_LOCKED_SPELL_LINE, 'warn', { hint: true })
      return
    }

    // On the public Oasis, wait for /api/keys/status before arming a keyed spell (e.g. Text to Music, Text to Pic)
    // while availability is pending or stale, so an unready spell never replaces the ready slot in flight.
    if (!skipHostedKeyWait && needsHostedKeyCheck && !hasFreshFeatureKeyStates()) {
      const worldId = store.activeWorldId
      void deferredSpell.run(getFeatureKeyStates(), keys => {
        if (useOasisStore.getState().activeWorldId !== worldId) return
        if (isHostedServerLockedSpell(hostedMode, keys[spellId])) {
          playSpellbookSound(spellId)
          setSpellbookOpen(false)
          showNotice(HOSTED_LOCKED_SPELL_LINE, 'warn', { hint: true })
          return
        }
        handleSpellbookCast(spellId, true)
      })
      return
    }

    if (isCombat) {
      // Combat: arm the spell and clear any pending placement.
      // Selection audio failures are caught inside armCombatSpellSelection so placement cancel still runs.
      armCombatSpellSelection({
        spellId,
        playSound: () => playSpellbookSoundRaw(spellId),
        setSelectedSpellId: id => store.setSelectedSpellId(id),
        closeSpellbook: () => setSpellbookOpen(false),
        cancelPlacement: () => store.cancelPlacement(),
      })
      return
    }

    // ─═̷─ Read-only world gate. When the player can't write to the active
    // world, every non-combat spell mutates state the world won't accept —
    // and worse, the spell's panel is unmounted by hideEditTools so it
    // would just look broken. Block at the spellbook level + flash a
    // notice instead without replacing the ready spell. Combat still flows
    // (visual-only, no world mutations).
    if (worldReadOnly && !isCombat) {
      playSpellbookSound(spellId)
      setSpellbookOpen(false)
      showNotice("You don't have write access to this world", 'warn', { hint: true })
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

    // ─═̷─ Defer cross-component window events one tick so React's pending
    // re-render (from setSpellbookOpen above) commits first and the listening
    // panel — PlaceMenu, UploadPanel, WizardConsole — is ready.
    const dispatchNextTick = (event: Event) => {
      setTimeout(() => window.dispatchEvent(event), 0)
    }

    const harness = SUMMON_HARNESSES.find(item => item.spellId === spellId)
    if (harness) {
      // Every local page summons through the Summoning Circle (the deployed Oasis refused the spell above).
      openSummonMenu(harness.kind, { here: true })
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

  // A pick in the dock or the book. A spell whose window is up already is put away by its own tile, as by the X and Esc (the owner, 22 Dec);
  // any other pick is the cast. (A cast from elsewhere, oasis:cast-spell, always opens.)
  const pickSpell = (spellId: SpellId) => {
    if (!pickPutsAway(spellId, isLayerOpen)) { handleSpellbookCast(spellId); return }
    deferredSpell.cancel()
    setSpellbookOpen(false)
    for (const surface of surfacesOf(spellId)) putAwaySurface(surface, useOasisStore.getState(), spellClosers)
    useOasisStore.getState().setSelectedSpellId(null)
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


  // Stable, so the settings context (and the Canvas, which reads every context above it) changes only with the settings.
  const updateSetting = useCallback(<K extends keyof OasisSettings>(key: K, value: OasisSettings[K]) => {
    // Sync InputManager when control mode changes
    if (key === 'controlMode') {
      useInputManager.getState().syncFromControlMode(value as ControlMode)
    }
    setSettings(prev => ({ ...prev, [key]: value }))
  }, [])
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
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && matchesControl(e.code, 'key-hints')) {
        if (useInputManager.getState().inputState === 'agent-focus') return
        e.preventDefault()
        setSettings(prev => ({ ...prev, showKeyHints: !prev.showKeyHints }))
        return
      }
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

  // Resolve Quest Lite ONCE before mounting SceneCanvas (synchronous on desktop/phone; single WebXR
  // isSessionSupported check on standalone Quest Browser in Auto mode so shadows/post-FX never flip mid-entry).
  const questLiteBoot = useQuestLiteBoot()
  useEffect(() => {
    if (!questLiteBoot.resolved) void ensureQuestLiteBoot()
  }, [questLiteBoot.resolved])

  // The two contexts above the Canvas keep one value until what they carry changes (see SceneCanvas).
  const settingsValue = useMemo(
    () => ({ settings, worldReadOnly, updateSetting }),
    [settings, worldReadOnly, updateSetting],
  )
  const dragValue = useMemo(() => ({ isDragging, setIsDragging }), [isDragging])
  const showCenterCrosshair = !slideDeck && (
    ((settings.controlMode === 'noclip' || baseCameraOf(settings.controlMode) === 'third-person') && (pointerLocked || mobileOasis)) ||
    inputState === 'paint'
  )
  const touchLookEnabled = !presenting && (settings.controlMode === 'noclip' || baseCameraOf(settings.controlMode) === 'third-person')

  return (
    <SettingsContext.Provider value={settingsValue}>
    <DragContext.Provider value={dragValue}>
      {/* The shipped CC0 tracks at Settings > Sound > Music; silent until the first click (src/lib/music.ts) */}
      <BackgroundMusic />
      {/* Wind, birds or a drone under everything, off unless chosen in Settings > Sound (src/lib/ambience.ts) */}
      <BackgroundAmbience />
      <KeyboardControls map={fpsKeyboardMap}>
        {questLiteBoot.resolved && (
          <SceneCanvas
            vrActive={vrActive}
            awayResting={awayResting}
            capFps={capFps}
            selectObject={selectObject}
            worldSkyBackground={worldSkyBackground}
            skyAfterWalkable={skyAfterWalkable}
            playableWorldReady={playableWorldReady}
            playableWorldId={playableWorldId}
            slideDeck={slideDeck}
            hostedMode={hostedMode}
            oldOnboarding={oldOnboarding}
            settings={settings}
            worldReadOnly={worldReadOnly}
            localOasis={localOasis}
            mobileOasis={mobileOasis}
            activeWorldIsGoogleForm={activeWorldIsGoogleForm}
            collabPage={collabPage}
            activeWorldId={activeWorldId}
            questLite={questLiteBoot.active}
          />
        )}
      </KeyboardControls>
      <MobileOasisControls
        enabled={mobileOasis && touchLookEnabled}
        lookEnabled={touchLookEnabled}
        readOnly={worldReadOnly}
        spellControlsEnabled={!activeWorldIsGoogleForm && !slideDeck}
      />
      {/* HP / mana / XP. In the village only while a combat spell is armed. */}
      <PlayerVitalsHud
        visible={!isPortalZeroWorld && !activeWorldIsGoogleForm && !slideDeck}
        combatOnly={localOasis}
        dockVisible={!isPortalZeroWorld && !activeWorldIsGoogleForm && !slideDeck}
        onCastSpell={pickSpell}
        // The hand: a Real-time key check still pending must not arm Real-time after it (the check answers later; cancel() makes it stale).
        onDisarmSpell={() => { deferredSpell.cancel(); useOasisStore.getState().setSelectedSpellId(null) }}
        readOnly={worldReadOnly}
        lockedSpellIds={!canUseFullWizard ? HOSTED_USER_LOCKED_SPELL_IDS : []}
        notInBuild={spellRefusals}
      />
      {!mobileOasis && !activeWorldIsGoogleForm && !slideDeck && <EmoteDanceButton variant="desktop" />}
      {roomPlay && <PvPOverlay visible={!isPortalZeroWorld && !activeWorldIsGoogleForm && !slideDeck} />}
      {roomChat && <WorldChatOverlay visible={Boolean(activeWorldId) && !activeWorldIsGoogleForm && !slideDeck} />}
      {/* The agent engine's socket: on every local page, whatever else mounts (One Oasis, 19 Dec). */}
      {/* Hardening (Hacker, 19 Dec): the village profile check carries the 04515.xyz hostname check too. */}
      {localOasis && <AgentEngineMount />}
      {localOasis && !slideDeck && (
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
        onCastSpell={pickSpell}
        readOnly={worldReadOnly}
        lockedSpellIds={!canUseFullWizard ? HOSTED_USER_LOCKED_SPELL_IDS : []}
        notInBuild={spellRefusals}
        canOpenWizard={canShowWizardConsole}
        onMakeOwnWorld={!collabGuest ? () => {
          setSpellbookOpen(false)
          useOasisStore.getState().createNewWorld('My World', '🌍')
        } : undefined}
      />
      {!hideEditTools && <PlaceMenuHost />}
      <GlobalNotice />
      {/* Red, at the top, while the Oasis server, the agent engine or the relay is offline. */}
      <ConnectionWarning local={!hostedMode} hideAgentEngine={activeWorldIsGoogleForm} />
      <ForkWelcomeModal />
      {oldOnboarding && !activeWorldIsGoogleForm && !slideDeck && <QuestProgressTracker activeWorldId={activeWorldId} />}

      {/* ─═̷─═̷─⚡ FPS DISPLAY ─═̷─═̷─⚡ */}
      <FPSDisplay enabled={settings.fpsCounterEnabled && !slideDeck} fontSize={settings.fpsCounterFontSize} />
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
      {!slideDeck && <MouseLookDebugOverlay />}
      {!slideDeck && !activeWorldIsGoogleForm && <ModeSwitchLabel />}
      {!slideDeck && <SmoothUiFlag />}
      {!slideDeck && !activeWorldIsGoogleForm && (
        <DesktopHudCorner>
          <VREntryButton />
          <DesktopKeyHints village={localOasis} fpsFontSize={settings.fpsCounterEnabled ? settings.fpsCounterFontSize : null} showKeys={settings.showKeyHints === true} />
        </DesktopHudCorner>
      )}
      <PortalTransitionOverlay />
      {/* The loading panel is a debugger: off unless Settings > Misc > Loading debugger (the owner, 28 Nov: 'by default, definitely off') */}
      {settings.loadingDebugger && <WorldLoadingBar />}
      {oldOnboarding && !slideDeck && (
        <RookieMerlinInteractionOverlay
          activeWorldId={activeWorldId}
          onTalk={startRookieTalk}
          onQuest={startRookieQuest}
          onPortalZero={openPortalZeroGate}
        />
      )}

      {/* Main game rail: bare in Google Form worlds (desktop hides the whole rail, Esc still opens Menu; phone keeps only Menu to leave). */}
      <div data-rail="" style={{ zIndex: railMenuOpen ? layerZ('place') : layerZ('hud', 50) }} className="fixed left-4 top-4 flex flex-col gap-2 select-none max-[700px]:left-2 max-[700px]:top-2 max-[700px]:gap-1.5 [@media(max-height:480px)_and_(pointer:coarse)]:left-2 [@media(max-height:480px)_and_(pointer:coarse)]:top-2 [@media(max-height:480px)_and_(pointer:coarse)]:gap-1">
        {/* Always on screen except desktop Google Form worlds (Esc opens GameMenu). */}
        {(!activeWorldIsGoogleForm || mobileOasis) && <GameMenuRailButton />}
        <ProfileButton hideRailButton />

        {!slideDeck && !activeWorldIsGoogleForm && (<>
        {/* The Wizard button left the rail: the console opens from Spells (and `oasis:open-wizard`). */}
        <WorldMenuHost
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
        {roomChat && Boolean(activeWorldId) && !activeWorldIsGoogleForm && <ChatRailButton />}
        </>)}
        <RailPlateFit />
        {/* The Spells nudge: a newcomer who has never opened Spells sees it glow, with "Cast a spell" leaning on it (SpellsNudge.tsx). */}
        {!activeWorldIsGoogleForm && !slideDeck && !collabPage && <SpellsNudge hosted={hostedMode} />}
        {!slideDeck && <PhonePlacementBar />}
        {!activeWorldIsGoogleForm && !slideDeck && !collabPage && <ControlsHint hosted={hostedMode} />}

        {/* The deployed Oasis's credits, always in view under the rail, taking no taps (DemoCreditsChip; hidden in Forms and slide decks where spells are hidden). */}
        {!activeWorldIsGoogleForm && !slideDeck && <DemoCreditsChip />}

        {/* A built, proven new version waits: one flashing button, press to switch and reload (src/lib/oasis-update-client.ts). */}
        {!hostedMode && !slideDeck && !activeWorldIsGoogleForm && <UpgradeRailButton />}

        <SettingsMenu opacity={settingsMenuOpacity}>
          <ConfigMenu
            menuOpacity={settingsMenuOpacity}
            onMenuOpacityChange={handleSettingsMenuOpacity}
            onLazyError={() => window.dispatchEvent(new CustomEvent('oasis:close-config'))}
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
          onLazyError={() => { setWizardOpen(false); setPendingWizardTab(undefined) }}
          variant={canUseFullWizard ? 'local' : 'hosted'}
        />
      )}

      {/* 🔍 Object Inspector — mounted only while an object is selected and editable (avoids 43 idle store subscriptions) */}
      {!hideEditTools && !!inspectedObjectId && !isAgentFocused && (
        <ObjectInspector
          isOpen
          onClose={() => setInspectedObject(null)}
          onLazyError={() => setInspectedObject(null)}
        />
      )}

      {!hideEditTools && <GroundTextureWindow />}{!hideEditTools && <GroundElevationWindow />}
      {!hideEditTools && <SkyPanel isOpen={skyPanelOpen} onClose={() => setSkyPanelOpen(false)} />}
      {!hideEditTools && <LightsPanel isOpen={lightsPanelOpen} onClose={() => setLightsPanelOpen(false)} />}
      {!hideEditTools && <PaintBrushPanel />}
      {!hideEditTools && <Text3DPanel />}

      {/* ─═̷─═̷─✨ PREMIUM SPELLTABS — Single host lazy-loads each SpellTab chunk on first cast ─═̷─═̷─✨ */}
      <SpellTabHost />
      {/* Which room of this world, and a way to a friend's (only while a room server is connected). */}
      {/* A slide deck is a presentation: the room chip would sit behind its Present button, and its rooms mean nothing there (the owner, 15 Dec). */}
      {!slideDeck && <RoomChip />}
      {!slideDeck && <RoomWaitLine />}
      {/* In an online world: its name, who is there, and Go Local. */}
      {!slideDeck && <OnlineSign />}

      {/* ⏪ Action Log */}
      {canUseLocalPanels && (
        <ActionLogPanel
          isOpen={actionLogOpen}
          onClose={() => setActionLogOpen(false)}
        />
      )}


      {/* Gemini Live, closed: the test altar's tutor review starts it through 'oasis:gemini-live-prompt' (store/oasisStore).
          The old 2D Hermes, OpenClaw and Realtime panels are gone (One Oasis, 19 Dec): nothing opened them any more. */}
      {(!hostedMode || geminiMounted) && (
        <GeminiLivePanel
          isOpen={geminiOpen}
          onClose={() => setGeminiOpen(false)}
          onLazyError={() => setGeminiOpen(false)}
          onRequestOpen={openGeminiPanel}
        />
      )}
      {/* The one realtime call panel: opens on 'oasis:open-realtime-call' or ?call=<provider>; never on the hosted door */}
      {!hostedMode && <RealtimeCallPanel />}
      {/* 🔮 Feedback — disabled in local mode (legacy from b7_oasis SaaS) */}

      {/* 📡 Console — Live Server Logs — admin only */}
      {(isAdmin || canUseLocalPanels) && consoleOpen && (
        <ConsolePanel
          isOpen
          onClose={() => setConsoleOpen(false)}
          onLazyError={() => setConsoleOpen(false)}
        />
      )}

      {/* ❓ Help Panel — Controls, Guide, Glossary */}
      {helpOpen && (
        <HelpPanel
          isOpen
          onClose={() => setHelpOpen(false)}
          onLazyError={() => setHelpOpen(false)}
        />
      )}

      {/* 🎙 Voice typing: a small mic on whichever text field has focus (needs the local agent engine). */}
      {!hostedMode && <VoiceTypeMic />}

      {/* A browser window in the world: E opens it, its page gets the keys and the wheel, Esc leaves at once. */}
      <BrowserWindowFocus />
      {/* One mode (Settings > Experiments, off by default): the bar naming what the keys act on, and its keys. */}
      {!slideDeck && <OneModeActionBar />}
      {/* First quests (a fresh install, ?quests=1, Help > Replay): one quest at a time, top right. */}
      {!slideDeck && !collabPage && <WelcomeConnections />}
      {!slideDeck && !activeWorldIsGoogleForm && !collabPage && <QuestTracker />}
      {/* A guest on the collab site: "Joining..." until the host's world is in, then the room's two Mindcraft buttons. */}
      {collabRole && <CollabPlayback />}
      {collabPage && collabGuest && <CollabJoiningOverlay />}
      {collabPage && collabGuest && <CollabMindcraftButtons />}
      {/* The reward moment: a bolt, +XP and a level line when a quest's XP is booked. */}
      {!slideDeck && !activeWorldIsGoogleForm && !collabPage && <QuestXpStrike />}
      {/* The level-up banner: two seconds, once per level reached, from any XP source. */}
      {!slideDeck && <LevelUpBanner />}

      <ObjectHtmlOverlay />

      {/* The world's edit right decides play vs build — no manual Play/Build switch. */}

      {/* ░▒▓ AGENT WINDOW PORTALS — offscreen DOM for 3D window textures (lazy-loaded when placed) ▓▒░ */}
      {hasActiveAgentWindows && <AgentWindowPortals />}

      {/* ░▒▓ IMAGE DROP ZONE — drag & drop images into the world ▓▒░ */}
      {canUseLocalPanels && (
        <ImageDropZone
          closed={!activeWorldWriteKnown ? 'The world is still opening. Drop it again in a moment.'
            : !activeWorldCanWrite ? 'You can only look around in this world, so nothing can be dropped here.' : null}
        />
      )}

      {/* 📤 Upload Panel — focused mp3/mp4/image upload triggered from spellbook */}
      <UploadPanel />

      {/* Main menu: Esc when nothing else is open. Renders nothing while closed. */}
      <GameMenu />
      {/* The player menu: Character, Skills, Keys (village/CharacterMenuHost.tsx lazy-loads CharacterMenu). */}
      <CharacterMenuHost />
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
// ░▒▓ Covers the whole page; what lands where, and what is said when it does not: lib/forge/drop-on-page.ts ▓▒░
// ═══════════════════════════════════════════════════════════════════════════════

/** `closed`: why nothing can be dropped here now (said at the drop). */
function ImageDropZone({ closed }: { closed: string | null }) {
  const doorRef = useRef({ closed })
  doorRef.current = { closed }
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

      const files = Array.from(e.dataTransfer?.files || [])
      if (files.length === 0) return
      if (doorRef.current.closed) { showNotice(doorRef.current.closed, 'warn', { hint: true }); return }

      setUploading(true)
      // The whole batch belongs to the world it was dropped in (lib/forge/place-media-here.ts).
      try {
        await dropFilesOnPage(files, {
          worldId: useOasisStore.getState().activeWorldId,
          // Before the player as they stand at the drop.
          row: count => {
            const input = useInputManager.getState()
            const mode = input.inputState === 'ui-focused' ? input._previousCameraState : input.inputState
            return dropRow(getCameraSnapshot(), mode === 'third-person' ? getPlayerAvatarPose()?.position ?? null : null, count, () => {
              const { placedCatalogAssets, transforms } = useOasisStore.getState()
              return placedCatalogAssets.map(a => transforms[a.id]?.position ?? a.position)
            })
          },
          tell: line => showNotice(line, 'warn', { sticky: true }),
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
            <div className="text-white/50 text-sm mt-2">Pictures, videos up to {uploadMaxMb('video')} MB, sounds up to {uploadMaxMb('audio')} MB. They stand in front of you.</div>
          </div>
        </div>
      )}

      {/* Upload progress */}
      {uploading && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[calc(var(--z-notice)_+_31)] bg-black/80 border border-sky-400/40 rounded-lg px-6 py-3 text-sky-400 text-sm pointer-events-none">
          Bringing it in…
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
  usePhoneFullPanel(isOpen, 'settings-menu')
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
          className="kit-panel fixed bottom-[104px] left-[10.25rem] right-4 top-4 z-[var(--z-place)] flex overflow-hidden text-white max-[700px]:bottom-2 max-[700px]:left-2 max-[700px]:right-2 max-[700px]:top-[108px] max-[700px]:w-auto [@media(max-height:500px)_and_(orientation:landscape)]:bottom-[102px] [@media(max-height:500px)_and_(orientation:landscape)]:left-[128px] [@media(max-height:500px)_and_(orientation:landscape)]:right-[132px] [@media(max-height:500px)_and_(orientation:landscape)]:top-2 [@media(max-height:480px)_and_(pointer:coarse)]:bottom-[102px] [@media(max-height:480px)_and_(pointer:coarse)]:left-[128px] [@media(max-height:480px)_and_(pointer:coarse)]:right-[132px] [@media(max-height:480px)_and_(pointer:coarse)]:top-2"
          // No shadow class of its own: Forged paints inside its box, and a shadow round the box left a pale square strip
          // outside the frame (Citizens, 24 Dec). Glass and Rune bring theirs.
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
