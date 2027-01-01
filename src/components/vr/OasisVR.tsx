'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { advance, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { useInputManager } from '@/lib/input-manager'
import { getPlayerAvatarPose, requestPlayerAvatarTeleport, setPlayerAnimationState, setPlayerAvatarPose, type PlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { FOLLOW } from '@/lib/village/village-follow'
import { rigForward, setOwnerWalks, setTrackedOwnerStand } from '@/lib/village/owner-stand'
import { hasTerrainRelief, sampleTerrainHeightAt } from '@/lib/forge/terrain-brush'
import { renderedGroundPresetIds } from '@/lib/forge/ground-textures'
import { geometryVersion } from '@/lib/forge/ground-guard'
import { solidsOn, WalkArrival } from '@/lib/forge/solids'
import { CraftWalk } from '@/lib/forge/craft-walk'
import { effectiveWorldSceneKey, useCollabSession } from '@/lib/collab/collab-session'
import { bodySolids, withBodySolids } from '@/lib/forge/body-solids'
import { setCameraSnapshot } from '@/lib/camera-bridge'
import { nextShadows, nextViewDistance, type VrConfigPage } from '@/lib/vr/vr-settings'
import { getVrVolumes, stepVrVolume } from '@/lib/vr/vr-sound-bridge'
import { VrDomTestPlane } from '@/lib/vr/vr-dom-test-plane'
import { hudStart, stepHudFollow, type HudFollow } from '@/lib/vr/vr-hud-follow'
import { useOasisVR, checkVRSupport, vrBrowserCanUseHeadset, vrFailureMessage } from '@/lib/vr-state'
import { isQuestLiteActive } from '@/lib/quest-lite'
import { takeVrReenter } from '@/lib/vr-reenter'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import {
  VR_GRIP, VR_STICK_CLICK, VR_TELEPORT_MAX_M, VR_WALK_SPEED, VR_WALK_STILL, vrFaceAction, vrFeetOnSpot, vrScrollAxis, vrTurnAxis, vrStepAgainstSolids, vrStick,
  vrStickScrollsPanel, vrTeleportAllowed, vrTeleportRigY, vrThreadScroll, vrWalkRampStep, type VrWalkVelocity,
} from '@/lib/vr-controls'
import { moveThreadDrag, startThreadDrag, type ThreadBounds, type ThreadDrag } from '@/lib/vr/vr-thread-drag'
import { bodyStep } from '@/lib/forge/jump'
import { loadPlayerSpeedStat, playerSprintSpeed } from '@/lib/forge/player-speed'
import { locomotionSpeed } from '@/lib/forge/move-speeds'
import { endIceChill, fellOutOfChill, iceChillActive } from '@/lib/forge/ice-chill'
import { getLocalSessionId } from '@/lib/pvp-bridge'
import { getVillageAnchors, getVillageStation, leaveVillageFocus } from '../village/village-actions'
import { getOlderHistoryState, loadOlderHistory, retryOlderHistory } from '../village/village-history'
import { selectAttentionQueue, selectHistoryCursor, selectNextAgentForN } from '@/store/slices/agentEngineSlice'
import { beginTake, discardTake, keepTake, sendTake, takeState, voiceMessageList, type PendingTake, type TakeHandle } from '../village/VoiceMessage'
import { openMicrophone } from '@/lib/voice/mic-device'
import { createVrGpuTimer, profileVrShadowPass, vrDrawBreakdownOf, vrFramebufferScale, vrNextPicture, vrFpsColor, VrFrameMeter, VrFrameTiming, VrHookTimer, vrBodies, vrBodyDrawn } from '@/lib/vr-perf'
import { getGraphicsPrefs, setGraphicsPref } from '@/lib/graphics-prefs'
import { capGraphicsPrefs, capsForLevel, getFlopLevel } from '@/lib/flop-saver'
import { useSavedGraphicsPrefs } from '@/lib/use-graphics-prefs'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { vrLog, vrLogEnd, vrLogFlush, vrLogFrame, vrLogNow, vrLogOnce, vrLogStart } from '@/lib/vr-log'
import { getAwayState } from '@/lib/away-mode'
import { installVrFrameBridge } from '@/lib/vr-frame-bridge'
import { withVrBaseLayer } from '@/lib/vr-base-layer'
import { precompileForHeadset } from '@/lib/forge/scene-warmup'
import { VrInputSession, vrAnnounceInputSources, vrCurrentSource, vrPanelCanInteract } from '@/lib/vr-input-session'
import { vrDraftBar, vrTakeEndsOn, vrVoiceView } from '@/lib/vr/vr-voice-view'
import { getTalkMode } from '@/lib/village/village-talk-setting'
import { drawVrAgentSettings, type VrAgentSettingsHitId } from '@/lib/vr/vr-agent-settings-draw'
import { speedLabel, stepKey, stepSpeed } from '@/lib/vr/vr-agent-settings'
import { VILLAGE_VOICES, localVillageVoices, villageVoice } from '@/lib/village/village-voices'
import { agentVoiceChosenBy, getAgentVoiceSettings, setAgentVoice, setAgentVoiceSpeed, speakVillageAgent } from '../village/village-companion'
import { getVillageAgentSkin, setVillageAgentSkin } from '@/lib/village/village-memory'
import { AGENT_AVATAR_CATALOG, agentAvatarLabel } from '@/lib/agent-avatar-catalog'
import { villageAgentKey } from '@/lib/village/village-layout'
import { agentEngineFileUrl, getAgentEngineClient } from '@/lib/agent-engine-client'
import { createVrFileSession } from '@/lib/vr/vr-agent-file-session'
import { forgedImage, loadForgedKit } from '@/lib/ui-kit/forged-canvas'
import { VR_REC_PILL_SIZE, VR_REC_PILL_WORLD, drawVrRecPill, type VrRecPillHitId } from '@/lib/vr/vr-rec-pill-draw'
import { VR_AGENT_PANEL_SIZE, VR_AGENT_PANEL_WORLD, drawVrAgentPanel, loadVrAgentPanelLook, vrTranscriptRows, type VrAgentPanelHitId, type VrAgentPanelState } from '@/lib/vr/vr-agent-panel-draw'
import { vrAgentPanelSpot } from '@/lib/vr/vr-agent-panel-place'
import { cwdLabel, modelLabel, statusColor, statusLabel } from '../village/village-status'
import { drawVrMenu, loadVrMenuLook, type VrMenuHitId, type VrMenuView } from '@/lib/vr/vr-menu-draw'
import { vrMenuAction, vrMenuShortcut } from '@/lib/vr-menu-state'
import { FULL_OASIS_AGENT_SENTENCE, INVITE_TEXT } from '@/lib/game-menu/invite-text'
import { drawVrRail, drawVrRailPage, loadVrRailLook, vrRailItems, VR_RAIL_SIZE, type VrRailId, type VrRailPageId } from '@/lib/vr/vr-rail-draw'
import { drawVrWorldPage, loadVrWorldPageLook, vrWorldLists, type VrWorldHitId } from '@/lib/vr/vr-world-page-draw'
import { drawVrAgentsPage, loadVrAgentsPageLook, vrAgentRows, vrAgentsScroll, type VrAgentsHitId } from '@/lib/vr/vr-agents-page-draw'
import { libraryTools, vrSpellLibrary, type LibraryPage } from '@/lib/vr/vr-spell-library'
import { vrMic } from '@/lib/vr/vr-mic'
import { vrWords } from '@/lib/vr/vr-words'
import { shelfRows, shelves, spellShelf, type Shelf } from '@/lib/vr/vr-spell-shelf'
import { makeVrObjectGrab } from '@/lib/vr/vr-object-grab'
import { makeVrWand, vrEditWorld, VR_WAND_REACH } from '@/lib/vr/vr-wand'
import { createVrHands, type VrHandFrameUpdate } from '@/lib/vr/vr-hands'
import { drawVrWand, VR_INKS, type WandHit } from '@/lib/vr/vr-wand-draw'
import { drawVrSpellsPage, loadVrSpellsPageLook, vrSpellRows, vrSpellsScroll, type VrSpellsHitId } from '@/lib/vr/vr-spells-page-draw'
import { HOSTED_NOT_IN_BUILD, HOSTED_USER_LOCKED_SPELL_IDS, SPELL_DEFS, type SpellId } from '@/lib/spellbook'
import { VR_WORLD_PAGE_START, vrWorldArrival, vrWorldPress } from '@/lib/vr/vr-world-page-state'
import { waitForTravelOutcome, type TravelOutcome } from '@/lib/world-travel'
import { isWorldTravelActive } from '@/lib/world-travel-exit'
import { registerVrPortalTravel } from '@/lib/vr/vr-world-travel'
import { pressVrTriggerThing, vrTriggerThingNow } from './vr-trigger-press'
import { claimVrWorldPress, releaseVrWorldPress, vrWorldButtonUnder } from '@/lib/vr/vr-world-buttons'
import { createVrWormhole, waitForVrWormholeFrame } from '@/lib/vr/vr-wormhole'
import { readPortalTransitionSettings } from '@/lib/portal-transition-settings'
import { WELCOME_HUB_WORLD_ID } from '@/lib/portal-gates'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { useOasisUpdate } from '@/lib/oasis-update-client'
import { setVrGunRay } from '@/lib/vr-gun-ray'
import { vrUpgradeView } from '@/lib/vr-rail-state'
import { getFirstMinuteState, resetFirstMinute, startFirstMinute } from '@/lib/first-minute'
import {
  VR_HOSTED_HINT_SIZE, VR_HOSTED_HINT_WORLD, VrHostedHintTracker,
  drawVrHostedHint, loadVrHostedHintLook, markVrSpellPicked, readVrSpellPicked,
  vrFpsPlateY, vrHostedEntrySpell, vrHostedHintSpot,
} from '@/lib/vr/vr-hosted-first-minute'

const WIDTH = 1536
/** Canvas pixels one scroll notch moves the agent panel's conversation (about one line of its text). */
const VR_SCROLL_PX = 60
const HEIGHT = 1024
const UP = new THREE.Vector3(0, 1, 0)
const groundAt = (x: number, z: number) => sampleTerrainHeightAt(useOasisStore.getState().terrainHeights, x, z)
const currentWorldId = () => {
  const { viewingWorldId, activeWorldId } = useOasisStore.getState()
  return viewingWorldId || activeWorldId
}
type PanelButtonId = VrMenuHitId | VrWorldHitId | VrAgentsHitId | VrSpellsHitId | WandHit | VrAgentPanelHitId | VrAgentSettingsHitId | VrRecPillHitId
type PanelButton = { id?: PanelButtonId; railId?: VrRailId; pill?: boolean; key: string; x: number; y: number; w: number; h: number; action: () => void }
type PanelHit = { button?: PanelButton; pill?: boolean; distance: number; x: number; y: number }
type ThreadCapture = { controller: THREE.Group; epoch: number; thread: string; take: number; drag: ThreadDrag }
/** The machine gun held on a controller stops: the trigger's release, a lost controller, lost focus, the session's end. */
function stopVrGunFire(controllers: THREE.Object3D[]): void {
  if (!controllers.some(c => c.userData.xrGunFiring)) return
  const lightning = controllers.some(c => c.userData.xrGunFiring && c.userData.xrLightning)
  controllers.forEach(c => { c.userData.xrGunFiring = false; c.userData.xrLightning = false })
  setVrGunRay(null)
  window.dispatchEvent(new CustomEvent(lightning ? 'oasis:lightning-trigger' : 'oasis:machine-gun-trigger', { detail: { down: false } }))
}
const vrPageContext = (frameloop: string) => ({ frameloop, awayResting: getAwayState().resting,
  visibility: document.visibilityState, focus: document.hasFocus() })

// The desktop's Enter VR button lives in its own file (the Forged kit look); Scene and the tests still import it from here.
export { VREntryButton } from './VREntryButton'

/** Same scene and local engine, with an XR rig and WebGL UI. No DOM-overlay dependency. */
/**
 * A panel picture seen from a step back: mipmaps and anisotropic filtering, so small text does not shimmer as the head moves
 * (the owner, 14 Dec, Quest 3S: the panel "looks pixelated / vibrating when stepping back"). Linear magnification stays.
 */
export function smoothPanelTexture(texture: THREE.CanvasTexture, gl: { capabilities?: { getMaxAnisotropy?: () => number } }): void {
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = Math.max(1, Math.min(8, gl.capabilities?.getMaxAnisotropy?.() ?? 1))
}

export function OasisVR() {
  const hosted = useIsHostedOasis()
  const { gl, camera: baseCamera, scene } = useThree()
  const getCanvas = useThree(state => state.get)
  const camera = baseCamera as THREE.PerspectiveCamera
  const runtime = useMemo(() => {
    const rig = new THREE.Group()
    rig.name = 'Oasis VR rig'
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }))
    panel.name = 'Oasis VR panel'
    panel.visible = false
    const canvas = document.createElement('canvas')
    canvas.width = WIDTH; canvas.height = HEIGHT
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    smoothPanelTexture(texture, gl)
    panel.material.map = texture
    // The agent surface is its own square picture (VR_AGENT_PANEL_SIZE) shown on this same plane, scaled to VR_AGENT_PANEL_WORLD while it is up;
    // the menu surfaces keep 1536 x 1024 on 1.8 x 1.2 m. draw() swaps the map and the scale; the rail (menu only) never sees the scale.
    const agentCanvas = document.createElement('canvas')
    agentCanvas.width = VR_AGENT_PANEL_SIZE.width; agentCanvas.height = VR_AGENT_PANEL_SIZE.height
    const agentTexture = new THREE.CanvasTexture(agentCanvas)
    agentTexture.colorSpace = THREE.SRGBColorSpace
    smoothPanelTexture(agentTexture, gl)
    const railCanvas = document.createElement('canvas')
    railCanvas.width = VR_RAIL_SIZE.vertical.width; railCanvas.height = VR_RAIL_SIZE.vertical.height
    const railTexture = new THREE.CanvasTexture(railCanvas)
    railTexture.colorSpace = THREE.SRGBColorSpace
    smoothPanelTexture(railTexture, gl)
    const rail = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 1.2),
      new THREE.MeshBasicMaterial({ map: railTexture, transparent: true, side: THREE.DoubleSide, toneMapped: false }))
    rail.name = 'Oasis VR shortcuts'
    rail.position.set(-1.155, 0, 0.01)
    rail.visible = false
    panel.add(rail)
    const controllers = [gl.xr.getController(0), gl.xr.getController(1)]
    const rays = controllers.map((controller, i) => {
      const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
        new THREE.LineBasicMaterial({ color: i === 0 ? '#c4b5fd' : '#67e8f9', toneMapped: false }))
      ray.scale.z = VR_TELEPORT_MAX_M
      return ray
    })
    // The frame-rate line (vr-perf.ts): below the line of sight, opt out in VR Settings.
    const fpsCanvas = document.createElement('canvas')
    fpsCanvas.width = 256; fpsCanvas.height = 80
    const fpsTexture = new THREE.CanvasTexture(fpsCanvas)
    fpsTexture.colorSpace = THREE.SRGBColorSpace
    const fpsPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.075),
      new THREE.MeshBasicMaterial({ map: fpsTexture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }))
    fpsPlate.name = 'Oasis VR frame rate'
    fpsPlate.renderOrder = 10_000
    fpsPlate.position.set(0.65, -0.4, -2)
    fpsPlate.visible = false
    // The floating REC pill (vr-rec-pill-draw.ts): a head-locked plate, low in the view, while a Voice Message take lives with the panel closed.
    const recCanvas = document.createElement('canvas')
    recCanvas.width = VR_REC_PILL_SIZE.width; recCanvas.height = VR_REC_PILL_SIZE.height
    const recTexture = new THREE.CanvasTexture(recCanvas)
    recTexture.colorSpace = THREE.SRGBColorSpace
    recTexture.minFilter = THREE.LinearFilter
    const recPill = new THREE.Mesh(new THREE.PlaneGeometry(VR_REC_PILL_WORLD.width, VR_REC_PILL_WORLD.height),
      new THREE.MeshBasicMaterial({ map: recTexture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }))
    recPill.name = 'Oasis VR recording'
    recPill.renderOrder = 10_001
    recPill.position.set(0, -0.46, -1.25)
    recPill.visible = false
    // Both plates ride a lazy-follow frame (vr-hud-follow.ts), not the camera: glued to the head they swam against the reprojected world.
    const hud = new THREE.Group()
    hud.name = 'Oasis VR HUD'; hud.rotation.order = 'YXZ'
    hud.add(fpsPlate, recPill)
    const domTest = new VrDomTestPlane(document)
    // Hosted VR first-minute hint card (3 short lines, low and to the side so The Sun's Keyhole stays clear).
    const hintCanvas = document.createElement('canvas')
    hintCanvas.width = VR_HOSTED_HINT_SIZE.width; hintCanvas.height = VR_HOSTED_HINT_SIZE.height
    const hintTexture = new THREE.CanvasTexture(hintCanvas)
    hintTexture.colorSpace = THREE.SRGBColorSpace
    smoothPanelTexture(hintTexture, gl)
    const hintCard = new THREE.Mesh(
      new THREE.PlaneGeometry(VR_HOSTED_HINT_WORLD.width, VR_HOSTED_HINT_WORLD.height),
      new THREE.MeshBasicMaterial({ map: hintTexture, transparent: true, side: THREE.DoubleSide, toneMapped: false }),
    )
    hintCard.name = 'Oasis VR first-minute hint'
    hintCard.visible = false
    return {
      configPage: 'picture' as VrConfigPage, domTest, hud, hudState: null as HudFollow | null, hudGaze: new THREE.Vector3(),
      hintCanvas, hintTexture, hintCard, hint: new VrHostedHintTracker(), hintLookAsked: false, hostedEntryPending: false, vrPlacedDummy: false, vrDummyWorldId: null as string | null, vrHintWorldId: null as string | null, spellPickedBefore: false,
      recCanvas, recTexture, recPill, recButtons: [] as PanelButton[], recSig: '', recHover: null as VrRecPillHitId | null, recPressed: null as VrRecPillHitId | null,
      rig, panel, canvas, texture, agentCanvas, agentTexture, rail, railCanvas, railTexture, controllers, rays,
      exitReason: '', endMessage: '', entryFrames: 0,
      input: new VrInputSession(vrLog), scale: 0.8,
      // What the agent panel last uploaded (Perf, 6 Dec: it was re-uploaded 4 times a second unchanged; with it up, Blank
      // Slate fell from 60 to 34 fps). '' = the texture holds something else (menu, a rail page): the next agent draw uploads.
      agentSig: '',
      timing: new VrFrameTiming(), renderTiming: new VrFrameTiming(), gpuTimer: null as ReturnType<typeof createVrGpuTimer>,
      panelNormal: new THREE.Vector3(), panelOffset: new THREE.Vector3(),
      fpsCanvas, fpsTexture, fpsPlate, meter: new VrFrameMeter(), fpsText: '' as string,
      gazeRay: new THREE.Ray(), gazeSphere: new THREE.Sphere(new THREE.Vector3(), 0.55),
      raycaster: new THREE.Raycaster(), origin: new THREE.Vector3(), direction: new THREE.Vector3(),
      head: new THREE.Vector3(), forward: new THREE.Vector3(), quat: new THREE.Quaternion(),
      headQuaternion: new THREE.Quaternion(), snapshotCamera: new THREE.PerspectiveCamera(),
      worldId: null as string | null, lastPose: null as PlayerAvatarPose | null,
      normal: new THREE.Vector3(), normalMatrix: new THREE.Matrix3(),
      sphere: new THREE.Sphere(new THREE.Vector3(), 0.85), hit: new THREE.Vector3(),
      shownAgentId: null as string | null, buttons: [] as PanelButton[], pointed: null as string | null, recording: null as string | null,
      // The VR take by its exact handle (VoiceMessage beginTake, quest-vr.md): a desktop take is never adopted or sent.
      take: null as TakeHandle | null, pendingTake: null as PendingTake | null,
      voicePending: false, voiceToken: 0,
      scroll: 0, scrollLimit: 0, paintedScroll: 0,
      agentView: 'thread' as 'thread' | 'settings', character: { id: '', state: 'loading' as 'loading' | 'none' | 'ready', role: '', who: '' }, hearing: false, settingsNotice: '', characterGen: 0, thumbWait: null as string | null, settingsAgent: null as string | null,
      threadBounds: null as ThreadBounds | null, threadCapture: null as ThreadCapture | null,
      dragPlane: new THREE.Plane(),
      surface: 'agent' as 'agent' | 'menu', menuView: 'tiles' as VrMenuView,
      railPage: null as VrRailPageId | null, railButtons: [] as PanelButton[],
      railHover: null as VrRailId | null, railPressed: null as VrRailId | null,
      menuLookAsked: false,
      surfaceEpoch: 0,
      hover: null as PanelButtonId | null, pressed: null as PanelButtonId | null,
      // The rail's World page (Hipster's drawing, Debugger's presses): tab, scroll, the world a trip is on its way to.
      world: VR_WORLD_PAGE_START,
      wormhole: null as ReturnType<typeof createVrWormhole> | null,
      // The rail's Agents page (Hipster's drawing; never on the hosted Oasis: names and tasks are private): its scroll.
      agentsOffset: 0, agentsNotice: '', agentsDrawnAt: 0,
      shelf: null as Shelf | null, shelfWorld: null as string | null, shelfOffset: 0,
      spellsOffset: 0, grab: makeVrObjectGrab(), wand: makeVrWand(), wandEquipped: false, wandPage: false, wandClear: false,
      hands: createVrHands(), handCastPulse: 0,
      handUpdates: controllers.map((controller, i): VrHandFrameUpdate => ({
        controller, ray: rays[i], hand: null, visible: false, spellId: null, wandColor: '#38bdf8',
        pose: { trigger: 0, grip: 0, pointing: false, casting: false, fireGlow: 0, wandEquipped: false, grabbing: false },
      })),
      lastDraw: 0, lastScroll: 0, shownAgent: '',
      notice: '',
      feetY: 0, verticalSpeed: 0, jumping: false, walkVelocity: { ...VR_WALK_STILL } as VrWalkVelocity, arrival: new WalkArrival(), craftWalk: new CraftWalk(),
    }
  }, [gl])
  const actions = useRef<{ draw: () => void; openPanel: () => void; reopen: () => void; startHostedEntry: () => void; toggleMenu: () => void; back: () => void;
    releaseSpellMics: () => void; closePanel: () => void; disarm: (userChoice?: boolean) => void; next: () => void; keepVoice: (reason: string) => void; drawPill: () => void;
    dragThread: (controller: THREE.Group, hit: PanelHit | null) => void
    panelHit: (controller: THREE.Group) => PanelHit | null; scrollSpells: (by: 1 | -1) => void } | null>(null)
  const headPose = useCallback(() => {
    // XR's ArrayCamera has no parent. Its getWorldPosition() would overwrite the rig transform.
    runtime.rig.updateMatrixWorld(true)
    gl.xr.updateCamera(camera)
    const matrix = gl.xr.getCamera().matrixWorld
    runtime.head.setFromMatrixPosition(matrix)
    runtime.headQuaternion.setFromRotationMatrix(matrix)
    runtime.forward.set(0, 0, -1).applyQuaternion(runtime.headQuaternion).setY(0).normalize()
  }, [gl, camera, runtime])

  const publishTrackedPose = useCallback((gaze: string | null = null, pointed: string | null = null) => {
    const { head } = runtime
    if (runtime.worldId !== currentWorldId()) return
    // Where he stands is the tracked head. Where followers treat him as facing is the rig, the way he walks,
    // not the head look: a glance is not a turn, or they walk through him to get behind the look.
    const facing = rigForward(runtime.rig.rotation.y)
    const feetY = Number.isFinite(runtime.feetY) ? runtime.feetY : groundAt(head.x, head.z)
    runtime.lastPose = {
      position: [head.x, feetY, head.z],
      yaw: Math.atan2(facing.x, facing.z),
      forward: [facing.x, 0, facing.z],
    }
    setPlayerAvatarPose(runtime.lastPose)
    setTrackedOwnerStand({ x: head.x, z: head.z, forwardX: facing.x, forwardZ: facing.z, gaze, pointed })
  }, [runtime])

  // The desktop walk's solids (PlayerAvatar): crafted pieces, placed models, and the same body cylinders.
  const playerSolids = () => {
    if (!solidsOn()) return null
    const store = useOasisStore.getState()
    const world = effectiveWorldSceneKey(store.activeWorldId, useCollabSession.getState())
    runtime.craftWalk.update(world, store.craftedScenes, store.transforms, runtime.head.x, runtime.feetY, runtime.head.z)
    return withBodySolids(
      runtime.craftWalk.index({
        world, scene, groundPresetId: store.groundPresetId,
        groundTiles: store.groundTiles,
        terrainRelief: hasTerrainRelief(store.terrainHeights),
        renderedGroundPresets: renderedGroundPresetIds(store.customGroundPresets),
        craftedScenes: store.craftedScenes,
        placedCatalogAssets: store.placedCatalogAssets,
        worldConjuredAssetIds: store.worldConjuredAssetIds,
        transforms: store.transforms,
        version: geometryVersion,
      }),
      bodySolids(world, Object.values(getVillageAnchors())),
    )
  }
  // Head at the feet plus the headset height. A solid does not add a rise on top.
  const placeHeadAt = (feetY: number) => {
    const r = runtime
    r.origin.copy(r.head).sub(r.rig.position)
    const headAboveRig = r.origin.y
    r.origin.applyQuaternion(r.quat.copy(r.rig.quaternion).invert())
    return vrTeleportRigY(feetY, r.origin.y, headAboveRig)
  }

  useEffect(() => {
    const r = runtime
    let disposed = false
    let agentLookAsked = false
    let activeSession: XRSession | null = null
    let tracing = false
    let frameTimer = 0
    let shadowPass: ReturnType<typeof profileVrShadowPass> | null = null
    let stopRenderSetup: (() => void) | null = null
    let renderSetupTiming = new VrFrameTiming()
    // Which per-frame hooks cost the processor's time, and what each part of the scene draws (Perf, 6 Dec: Oasis Dusk
    // sits at 30 fps in VR; Anorak's plan for 60: measure both halves in his real session first). vr-perf.ts.
    const hooks = new VrHookTimer()
    let hookFrames = 0
    let renders = 0
    let stopFrameBridge: (() => void) | null = null
    let nativeProbe: number | null = null
    let watching = true
    const isXrDraw = () => gl.xr.enabled && gl.xr.isPresenting &&
      (gl.getRenderTarget() as (THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean }) | null)?.isXRRenderTarget === true
    const renderBefore = scene.onBeforeRender
    const renderAfter = scene.onAfterRender
    const before: typeof scene.onBeforeRender = function (...args) {
      if (watching && tracing && isXrDraw()) {
        if (!hosted) {
          const now = performance.now()
          renderSetupTiming.end(now)
          r.renderTiming.begin(now)
        }
        const target = gl.getRenderTarget()
        vrLogOnce('first-render-begin', { width: target?.width, height: target?.height,
          background: scene.background instanceof THREE.Texture ? 'texture' : scene.background ? 'color' : 'none', near: camera.near, far: camera.far })
      }
      renderBefore.apply(scene, args)
    }
    const after: typeof scene.onAfterRender = function (...args) {
      if (watching && isXrDraw()) {
        if (!hosted) { r.timing.end(performance.now()); r.renderTiming.end(performance.now()) }
        try { r.gpuTimer?.end() } catch { r.gpuTimer = null }
        renders++; vrLogOnce('first-render-end')
      }
      renderAfter.apply(scene, args)
    }
    scene.onBeforeRender = before
    scene.onAfterRender = after
    const stopFrameWatch = () => {
      window.clearInterval(frameTimer); hooks.unwrap()
      shadowPass?.stop()
      shadowPass = null
      stopRenderSetup?.()
      stopRenderSetup = null
    }
    const startFrameWatch = () => {
      if (hosted) return
      stopFrameWatch()
      shadowPass = profileVrShadowPass(gl.shadowMap, () => gl.info.render,
        shadowScene => watching && tracing && shadowScene === scene && isXrDraw())
      // Three updates world and XR camera matrices before calling scene.onBeforeRender.
      // Keep that setup distinct from the existing colour and shadow render interval.
      renderSetupTiming = new VrFrameTiming()
      const render = gl.render
      const withSetupTiming: typeof gl.render = function (this: THREE.WebGLRenderer, targetScene, targetCamera) {
        if (watching && tracing && targetScene === scene && isXrDraw()) renderSetupTiming.begin(performance.now())
        return render.call(this, targetScene, targetCamera)
      }
      gl.render = withSetupTiming
      stopRenderSetup = () => { if (gl.render === withSetupTiming) gl.render = render }
      renders = 0
      let seconds = 0
      let previousRenders = 0
      const start = performance.now()
      frameTimer = window.setInterval(() => {
        const shadowMode = gl.shadowMap.enabled ? capGraphicsPrefs(getGraphicsPrefs(), capsForLevel(getFlopLevel())).shadows : 'off'
        vrLog('XR heartbeat', { seconds: ++seconds, elapsedMs: Math.round(performance.now() - start),
          frameloop: getCanvas().frameloop, active: useOasisVR.getState().active, presenting: gl.xr.isPresenting,
          renders: renders - previousRenders, calls: gl.info.render.calls, triangles: gl.info.render.triangles,
          programs: gl.info.programs?.length, contextLost: gl.getContext().isContextLost(), shadowMode,
          ...shadowPass?.report() })
        const cpu = r.timing.report(), render = r.renderTiming.report(), setup = renderSetupTiming.report()
        let gpu: ReturnType<NonNullable<typeof r.gpuTimer>['take']> | null = null
        try { gpu = r.gpuTimer?.take() ?? null } catch { r.gpuTimer = null }
        vrLog('XR timing', { ...cpu, renderCpuAvgMs: render.cpuAvgMs, renderCpuP95Ms: render.cpuP95Ms,
          renderSetupFrames: setup.frames, renderSetupCpuAvgMs: setup.cpuAvgMs, renderSetupCpuP95Ms: setup.cpuP95Ms,
          gpuMs: gpu?.gpuFrames ? gpu.gpuAvgMs : null, gpuFrames: gpu?.gpuFrames ?? 0, scale: r.scale })
        vrLog('input-state', { ...r.input.snapshot(), recording: r.recording, voicePending: r.voicePending,
          recordingOrigin: r.recording ? 'panel' : null, worldId: currentWorldId(), panelVisible: r.panel.visible,
          surface: r.surface, menuView: r.surface === 'menu' ? r.menuView : null,
          head: [r.head.x, r.head.y, r.head.z],
          controllers: Array.from(activeSession?.inputSources ?? []).map(source => ({ hand: source.handedness,
            axes: source.gamepad ? Array.from(source.gamepad.axes) : [],
            pressed: source.gamepad ? source.gamepad.buttons.map(button => button.pressed) : [],
            connected: source.gamepad?.connected ?? false, profiles: source.profiles })) })
        // The hooks are wrapped from second 5 (again each second: a re-render brings a fresh callback); at second 10 and
        // every 60 s after: the costliest hooks per frame drawn since the last report, and the draw breakdown by part.
        if (seconds >= 5) { try { hooks.wrap(getCanvas().internal.subscribers) } catch { /* never into the XR loop */ } }
        if (seconds > 5) hookFrames += renders - previousRenders
        if (seconds === 10 || (seconds > 10 && (seconds - 10) % 60 === 0)) {
          try { vrLog('frame hooks', hooks.report(hookFrames)) } catch { /* logging only */ }
          hookFrames = 0
          try { vrLog('draw breakdown', vrDrawBreakdownOf(scene, gl.xr.getCamera())) } catch { /* logging only */ }
        }
        previousRenders = renders
        vrLogFlush()
      }, 1000)
    }
    let saved: { parent: THREE.Object3D | null; position: THREE.Vector3; quaternion: THREE.Quaternion; near: number; far: number; fov: number; zoom: number; aspect: number } | null = null
    const selected = () => useOasisStore.getState().agentEngine.focusedAgentId
    // Opening another agent changes the view. Only r.take owns the recording destination.
    const panelAgent = () => selected() || r.recording
    const setSelected = (id: string | null) => {
      // Focus only: desktop framing must never move a VR user's head.
      useOasisStore.getState().agentEngineDispatch({ type: 'focus', agentId: id })
    }
    let draftId: string | null = null, confirmDiscard: string | null = null
    let draftPresentation: string | null = null
    const drawHint = () => {
      const ctx = r.hintCanvas.getContext('2d')
      if (!ctx) return
      drawVrHostedHint(ctx)
      r.hintTexture.needsUpdate = true
    }
    const hideHint = () => {
      r.hint.dismiss()
      r.hintCard.visible = false
      r.vrHintWorldId = null
    }
    const clearVrDummy = () => {
      if (r.vrPlacedDummy) { resetFirstMinute(); r.vrPlacedDummy = false }
      r.vrDummyWorldId = null
    }
    const startHostedEntry = () => {
      r.hostedEntryPending = false
      const worldNow = currentWorldId()
      headPose()
      const spot = vrHostedHintSpot([r.head.x, r.head.y, r.head.z], [r.forward.x, r.forward.y, r.forward.z])
      r.hintCard.position.set(spot[0], spot[1], spot[2])
      r.hintCard.lookAt(r.head)
      drawHint()
      r.hint.show()
      r.hintCard.visible = true
      r.vrHintWorldId = worldNow
      if (!r.hintLookAsked) {
        r.hintLookAsked = true
        loadVrHostedHintLook(() => { if (!disposed && r.hintCard.visible) drawHint() })
      }
      // Reuse the client-local straw dummy in view without writing to the shared world.
      if (!getFirstMinuteState().dummy) {
        const feetY = Number.isFinite(r.feetY) ? r.feetY : groundAt(r.head.x, r.head.z)
        startFirstMinute([r.head.x, feetY, r.head.z], [r.forward.x, 0, r.forward.z])
        r.vrPlacedDummy = true
        r.vrDummyWorldId = worldNow
      }
    }
    const placePanel = (surface: 'agent' | 'menu', inFront = false) => {
      if (hosted) hideHint()
      stopVrGunFire(r.controllers)
      r.grab.cancel()
      r.wand.finish()
      if (surface !== 'menu') resetShelf()
      headPose()
      confirmDiscard = null
      r.threadCapture = null
      ++r.surfaceEpoch
      r.surface = surface; r.hover = null; r.pressed = null; r.railHover = null; r.railPressed = null
      if (surface === 'agent' && !inFront) r.agentView = 'thread'
      // The agent panel stands beside the chosen agent (vr-agent-panel-place.ts); the menu, and an agent with no place here, stay in front of the head.
      const id = surface === 'agent' && !hosted ? panelAgent() : null
      const anchor = id && !inFront ? (getVillageStation(id)?.anchor || getVillageAnchors()[id] || null) : null
      const spot = vrAgentPanelSpot([r.head.x, r.head.y, r.head.z], [r.forward.x, r.forward.y, r.forward.z], anchor, VR_AGENT_PANEL_WORLD.width)
      r.panel.position.set(spot.position[0], spot.position[1], spot.position[2])
      r.panel.lookAt(r.head)
      r.panel.visible = true
      draw()
      drawPill()
    }
    const openPanel = () => placePanel('agent')
    const reopen = () => placePanel(r.surface)
    const toggleMenu = () => {
      if (r.panel.visible && r.surface === 'menu') { closePanel(); vrLog('menu-close', { reason: 'button' }); return }
      if (!r.menuLookAsked) {
        r.menuLookAsked = true
        // Lazy, nonblocking: a visitor who never opens the XR menu downloads no extra menu art.
        loadVrMenuLook(() => { if (!disposed && r.panel.visible && r.surface === 'menu') draw() })
        loadVrRailLook(() => { if (!disposed && r.panel.visible && r.surface === 'menu') draw() })
      }
      r.menuView = 'tiles'; r.railPage = null; r.notice = ''
      placePanel('menu')
      vrLog('menu-open', { view: 'tiles' })
    }
    // Closing a surface is independent of microphone ownership.
    const closePanel = () => {
      resetShelf()
      r.threadCapture = null
      r.panel.visible = false
      ++r.surfaceEpoch
      // A video or reader stays open no longer than its panel; a sound goes on and its card shows it again.
      leaveViewer()
      drawPill()
    }
    const closeSettings = () => {
      r.agentView = 'thread'; r.settingsAgent = null; ++r.surfaceEpoch; ++r.characterGen; r.hover = null; r.pressed = null; r.settingsNotice = ''
      draw()
    }
    const openSettings = () => {
      confirmDiscard = null
      const id = selected()
      if (!id || r.recording || hosted) return
      r.agentView = 'settings'; r.settingsAgent = id; ++r.surfaceEpoch; r.hover = null; r.pressed = null; r.settingsNotice = ''
      r.character = { id, state: 'loading', role: '', who: '' }
      // Each opening is its own request: a reply to an earlier one (Back, then the gear again) must not overwrite this card.
      const gen = ++r.characterGen
      // The engine's card, read fresh each time the view opens (as the desktop's Character section does).
      void Promise.resolve().then(() => getAgentEngineClient().getCharacter(id)).then(reply => {
        const data = (reply as { data?: { role?: string; who?: string } })?.data || (reply as { role?: string; who?: string })
        if (disposed || gen !== r.characterGen || r.character.id !== id) return
        r.character = { id, state: 'ready', role: String(data?.role || ''), who: String(data?.who || '') }
        if (r.panel.visible && r.surface === 'agent' && r.agentView === 'settings') draw()
      }).catch(() => {
        if (disposed || gen !== r.characterGen || r.character.id !== id) return
        r.character = { id, state: 'none', role: '', who: '' }
        if (r.panel.visible && r.surface === 'agent' && r.agentView === 'settings') draw()
      })
      draw()
    }
    const settingsPress = (hit: VrAgentSettingsHitId) => {
      if (hit === 'settings-back') { closeSettings(); return }
      if (hit === 'settings-close') { closePanel(); return }
      // The view belongs to the agent it was opened for: if the focus moved, nothing is written to the one now in front.
      const id = r.settingsAgent
      if (!id || id !== (r.recording || selected())) { closeSettings(); return }
      const agent = useOasisStore.getState().agentEngine.agents[id]
      if (!agent) { closeSettings(); return }
      const key = villageAgentKey({ id: agent.id, sessionId: agent.sessionId, identity: agent.identity })
      if (hit === 'avatar-prev' || hit === 'avatar-next') {
        const next = stepKey(AGENT_AVATAR_CATALOG, entry => entry.path, getVillageAgentSkin(key).skin, hit === 'avatar-next' ? 1 : -1)
        if (next) setVillageAgentSkin(key, next.path)
      } else if (hit === 'avatar-auto') setVillageAgentSkin(key, null)
      else if (agent.owned) {
        const settings = getAgentVoiceSettings(key, agent.name, agent.voiceChoice)
        if (hit === 'voice-prev' || hit === 'voice-next') {
          const next = stepKey([...VILLAGE_VOICES, ...localVillageVoices()], voice => voice.key, settings.voice, hit === 'voice-next' ? 1 : -1)
          if (next) setAgentVoice(key, next.key)
        } else if (hit === 'speed-down' || hit === 'speed-up') setAgentVoiceSpeed(key, stepSpeed(settings.speed, hit === 'speed-up' ? 1 : -1))
        else if (hit === 'voice-hear' && !r.hearing) {
          r.hearing = true; r.settingsNotice = ''
          void speakVillageAgent(agent.id, `Hello, I am ${agent.name}. This is how I sound.`, settings, true)
            .then(played => { if (!played) r.settingsNotice = 'Could not play the voice.' })
            .catch(() => { r.settingsNotice = 'Could not play the voice.' })
            .finally(() => { r.hearing = false; if (!disposed && r.panel.visible && r.agentView === 'settings') draw() })
        }
      }
      draw()
    }
    const back = () => {
      if (r.surface === 'menu' && r.railPage === 'spells' && r.shelf) { spellsPress('menu-back'); return }
      if (r.surface === 'menu' && r.railPage === 'spells' && r.wandPage) { wandPress('wand-back'); return }
      // B inside an agent's settings goes back to its thread (the Back arrow does the same).
      if (r.panel.visible && r.surface === 'agent' && r.agentView === 'settings' && !r.recording) { closeSettings(); return }
      if (r.recording && r.surface === 'agent') { closePanel(); return }
      if (r.panel.visible && r.surface === 'menu' && (r.menuView !== 'tiles' || r.railPage)) {
        r.menuView = 'tiles'; r.railPage = null; ++r.surfaceEpoch; r.notice = ''; r.hover = null; r.pressed = null; draw(); return
      }
      closePanel()
      useOasisStore.getState().agentEngineDispatch({ type: 'focus', agentId: null })
    }
    const menuPress = (id: VrMenuHitId) => {
      if (!r.input.canInteract || r.surface !== 'menu') return
      const action = vrMenuAction(id, r.railPage || r.menuView, hosted)
      vrLog('menu-action', { id, view: r.railPage || r.menuView, action: action?.kind || 'ignored' })
      if (!action) return
      r.hover = null; r.pressed = null; r.notice = ''
      if (action.kind === 'continue') { r.panel.visible = false; ++r.surfaceEpoch; return }
      if (action.kind === 'agent') { openPanel(); return }
      if (action.kind === 'exit') { r.exitReason = 'menu-exit'; void activeSession?.end(); return }
      if (action.kind === 'page') { r.menuView = action.view; r.railPage = null; r.configPage = 'picture'; ++r.surfaceEpoch }
      if (action.kind === 'config-page') r.configPage = action.page
      if (action.kind === 'shadows') setGraphicsPref('shadows', nextShadows(getGraphicsPrefs().shadows))
      if (action.kind === 'view-distance') setGraphicsPref('viewDistance', nextViewDistance(getGraphicsPrefs().viewDistance))
      if (action.kind === 'volume') stepVrVolume(action.key, action.dir)
      if (action.kind === 'fps') r.input.setShowFps(!r.input.showFps)
      if (action.kind === 'dom-test') {
        if (r.domTest.on) r.domTest.hide()
        else {
          // The plane appears in the sightline the menu was in: close the menu so the first thing seen is the test (Y brings it back).
          r.domTest.show(r.head, r.forward)
          r.panel.visible = false; ++r.surfaceEpoch
        }
        vrLog('dom-test', { on: r.domTest.on })
      }
      if (action.kind === 'always-sprint') r.input.setAlwaysSprint(!r.input.alwaysSprint)
      if (action.kind === 'turning') r.input.setTurnMode(r.input.turnMode === 'snap' ? 'smooth' : 'snap')
      if (action.kind === 'picture') {
        const next = vrNextPicture(getGraphicsPrefs().vrSharpness)
        setGraphicsPref('vrSharpness', next)
        vrLog('quality-selected', { sharpness: next, activeScale: r.scale, nextScale: vrFramebufferScale(getGraphicsPrefs()), applies: 'next-entry' })
      }
      if (action.kind === 'copy-invite' || action.kind === 'copy-own') {
        const own = action.kind === 'copy-own'
        const copyView = own ? 'own' : 'invite'
        const copyEpoch = r.surfaceEpoch
        r.notice = own ? 'Copying the install sentence…' : 'Copying the invitation to the desktop clipboard…'
        const copied = (ok: boolean) => {
          if (disposed || !gl.xr.isPresenting || r.surface !== 'menu' || r.menuView !== copyView || copyEpoch !== r.surfaceEpoch) return
          r.notice = own
            ? (ok ? 'Copied. Paste it into Claude Code or Codex.' : 'Exit VR and choose Your own Oasis on the desktop to copy the sentence.')
            : (ok ? 'Invitation copied. Nothing was sent.' : 'Clipboard unavailable here. Exit VR to copy the invitation on the desktop.')
          draw()
        }
        if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(own ? FULL_OASIS_AGENT_SENTENCE : INVITE_TEXT).then(() => copied(true), () => copied(false))
        else copied(false)
      }
      draw()
    }
    const railPress = (id: VrRailId) => {
      if (!r.input.canInteract || r.surface !== 'menu') return
      if (hosted && (id === 'agents' || id === 'upgrade')) return
      ++r.surfaceEpoch
      r.railPage = null; r.menuView = id === 'character' ? 'character' : 'tiles'
      if (id !== 'menu' && id !== 'character') r.railPage = id
      r.hover = null; r.pressed = null; r.railHover = null; r.railPressed = null; r.notice = ''
      if (id === 'world') {
        loadVrWorldPageLook(() => { if (!disposed && r.panel.visible && r.railPage === 'world') draw() })
        if (!r.world.loading) r.world = { ...r.world, notice: '' }
      }
      if (id === 'agents') {
        loadVrAgentsPageLook(() => { if (!disposed && r.panel.visible && r.railPage === 'agents') draw() })
        r.agentsNotice = ''
      }
      if (id === 'spells') {
        resetShelf()
        r.shelf = null; r.shelfWorld = null
        r.spellsOffset = 0; r.wandPage = false; r.wandClear = false
        loadVrSpellsPageLook(() => { if (!disposed && r.panel.visible && r.surface === 'menu' && r.railPage === 'spells') draw() })
      }
      vrLog('rail-action', { id, view: r.railPage || r.menuView })
      draw()
    }
    // ── The World page: the desktop's own lists, and a world loads inside the running session ──
    // The owner, 6 Dec, out of the headset: "worlds are unavailable... that sucked". A trip here is the plain switch
    // (store.switchWorld) with travelToWorld's own checks (not the world he is in, not while a trip is on, only ids the
    // page drew); never the portal walk, which drives the desktop camera, the avatar and a page overlay (none of it
    // shown in VR). The session is not tied to a world, so it stays up; when the new world is ready he stands at its
    // landing (worldSpawn, else (0, 0, 3) facing +z), facing its way.
    const worldLists = () => {
      const s = useOasisStore.getState()
      return vrWorldLists(s.worldRegistry, { activeWorldId: currentWorldId(), local: !hosted, viewerUserId: getViewerUserIdClient(), hubId: WELCOME_HUB_WORLD_ID })
    }
    const worldName = (id: string | null) => useOasisStore.getState().worldRegistry.find(w => w.id === id)?.name || 'that world'
    const landInWorld = (arrival?: PlayerAvatarPose | null) => {
      const spawn = useOasisStore.getState().worldSpawn
      // A portal's return pose wins. The world's spawn, then (0, 0, 3), is the fallback. Same turn about the head.
      const gateLanding = arrival && [arrival.position[0], arrival.position[2], arrival.yaw].every(Number.isFinite)
        ? {
          x: arrival.position[0],
          y: Number.isFinite(arrival.position[1]) ? arrival.position[1] : null,
          z: arrival.position[2],
          yaw: arrival.yaw,
        }
        : null
      const spawnY = !gateLanding && spawn && Number.isFinite(spawn.position[1]) ? spawn.position[1] : null
      const target: [number, number, number] = gateLanding
        ? [gateLanding.x, gateLanding.y ?? 0, gateLanding.z]
        : spawn ? [spawn.position[0], spawnY ?? 0, spawn.position[2]] : [0, 0, 3]
      const targetYaw = gateLanding ? gateLanding.yaw : spawn ? spawn.yaw : 0
      headPose()
      // Face the landing's way: turn the rig about the head (as a snap turn does), then put the head over the spot.
      const turn = targetYaw - Math.atan2(r.forward.x, r.forward.z)
      r.origin.copy(r.head).sub(r.rig.position).applyAxisAngle(UP, turn)
      r.rig.position.copy(r.head).sub(r.origin)
      r.rig.rotation.y += turn
      headPose()
      const groundY = groundAt(target[0], target[2])
      const explicitY = gateLanding ? gateLanding.y : spawnY
      const solidFeetY = vrFeetOnSpot(playerSolids(), explicitY ?? groundY, target[0], target[2], groundY, true)
      r.arrival.begin(target[0], target[2])
      r.verticalSpeed = 0
      r.walkVelocity = { ...VR_WALK_STILL }
      r.feetY = explicitY !== null ? Math.max(explicitY, solidFeetY) : solidFeetY
      const landedY = placeHeadAt(r.feetY)
      r.rig.position.x += target[0] - r.head.x
      r.rig.position.z += target[2] - r.head.z
      r.rig.position.y = landedY
      headPose()
      r.worldId = currentWorldId()
      publishTrackedPose()
    }
    // One trip at a time, whether the menu or a portal started it. Set before the first await.
    let tripOn = false
    let tripWorld: string | null = null
    let tripSequence = 0
    let worldNavigationEpoch = 0
    let worldUnloadEpoch = 0
    const readPortalPose = (): PlayerAvatarPose | null => {
      if (disposed || !gl.xr.isPresenting || !r.input.canInteract || tripOn || r.wormhole || isWorldTravelActive()) return null
      if (!useOasisStore.getState()._worldReady || r.worldId !== currentWorldId()) return null
      return r.lastPose
    }
    const goWorld = async (worldId: string, resolveArrival?: () => PlayerAvatarPose | null) => {
      const store = useOasisStore.getState()
      const origin = currentWorldId()
      if (!origin || worldId === origin) {
        r.world = { ...r.world, loading: null, notice: r.world.notice }
        draw(); return
      }
      if (tripOn || r.wormhole || isWorldTravelActive()) {
        // The menu marks the row Loading before this runs. A desktop trip did not start here, so that mark
        // comes off or every row stays disabled after it ends. A headset trip already in flight keeps its own mark.
        const notice = 'Another trip is on its way. Try again in a moment.'
        const keepLoading = tripOn && r.world.loading === tripWorld
        r.world = keepLoading ? { ...r.world, notice } : { ...r.world, loading: null, notice }
        if (!disposed && r.panel.visible && r.surface === 'menu') draw()
        return
      }
      vrLog('world-trip', { from: origin, to: worldId })
      // Whatever throws (the switch, the wait, the landing), the Loading row clears and the page says so: a stuck
      // Loading would refuse every later trip until he left VR (Merge Goat's LOW on 01f4e48f).
      tripWorld = worldId
      tripOn = true
      const sequence = ++tripSequence
      const session = activeSession
      const departureNavigation = worldNavigationEpoch
      const departureUnload = worldUnloadEpoch
      const stillHere = () => !disposed && gl.xr.isPresenting && session === activeSession && sequence === tripSequence
      let wormhole: ReturnType<typeof createVrWormhole> | null = null
      let outcome: TravelOutcome | 'skipped' = 'skipped'
      try {
        // A trip can begin on foot with an active spell. Finish in the old world
        // before the cover takes the controls, even if travel is cancelled.
        r.grab.cancel()
        r.wand.finish()
        r.walkVelocity = { ...VR_WALK_STILL }
        releaseSpellMics()
        let covered = true
        if (readPortalTransitionSettings().enabled) {
          headPose()
          const yaw = Math.atan2(-r.forward.x, -r.forward.z)
          const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
          wormhole = createVrWormhole(scene, r.head, yaw, reducedMotion, worldName(worldId))
          r.wormhole = wormhole
          r.threadCapture = null
          ++r.surfaceEpoch
          for (const controller of r.controllers) {
            delete controller.userData.xrUiHeld
            delete controller.userData.xrSelectPress
          }
          stopVrGunFire(r.controllers)
          covered = (await waitForVrWormholeFrame(wormhole.covered, 2000)) === true
        }
        if (!stillHere()) return
        const source = useOasisStore.getState()
        const here = source.viewingWorldId || source.activeWorldId
        // The cover must still belong to the origin that began the trip.
        if (!covered || here !== origin || worldNavigationEpoch !== departureNavigation || worldUnloadEpoch !== departureUnload) {
          if (!covered) { wormhole?.dispose(); r.wormhole = null }
          r.world = vrWorldArrival(r.world, 'skipped', { target: worldName(worldId), here: worldName(here) })
          return
        }
        wormhole?.loading()
        // The switch may leave a public view and select a new active world. Any further navigation
        // invalidates this trip, even if it happens before the first ready poll sees the destination.
        const navigationEpoch = departureNavigation + Number(source.activeWorldId !== worldId) +
          Number(Boolean(source.isViewMode || source.viewingWorldId))
        const expectedUnload = departureUnload + Number(source._worldReady)
        store.switchWorld(worldId)
        const unloadEpoch = worldUnloadEpoch
        const ownsDestination = () => {
          const { activeWorldId, viewingWorldId, isViewMode } = useOasisStore.getState()
          return worldNavigationEpoch === navigationEpoch && unloadEpoch <= expectedUnload && worldUnloadEpoch === unloadEpoch &&
            activeWorldId === worldId && !viewingWorldId && !isViewMode
        }
        outcome = await waitForTravelOutcome({
          read: () => useOasisStore.getState(), target: worldId, origin,
          // Let a ready rollback report its usual load failure. Stop waiting on a different pending load.
          skipped: () => !stillHere() || (!ownsDestination() && !useOasisStore.getState()._worldReady),
          now: () => performance.now(), wait: ms => new Promise(done => setTimeout(done, ms)), issuedAt: performance.now(),
        })
        if (outcome === 'arrived' && stillHere()) {
          const destinationStillReady = () => ownsDestination() && useOasisStore.getState()._worldReady
          if (wormhole && destinationStillReady()) await waitForVrWormholeFrame(wormhole.arrive(), 900)
          if (!stillHere()) return
          if (!destinationStillReady()) outcome = 'skipped'
        }
        vrLog('world-trip-end', { to: worldId, outcome, now: currentWorldId() })
        if (!stillHere()) return
        if (outcome === 'arrived') {
          clearVrDummy()
          landInWorld(resolveArrival?.() ?? null)
          if (hosted) {
            hideHint()
            if (r.panel.visible) closePanel()
          }
        }
        r.world = vrWorldArrival(r.world, outcome, { target: worldName(worldId), here: worldName(currentWorldId()) })
      } catch (error) {
        if (!stillHere()) return
        outcome = 'failed'
        vrLog('world-trip-error', { to: worldId, message: error instanceof Error ? error.message : String(error).slice(0, 200) })
        r.world = vrWorldArrival(r.world, 'failed', { target: worldName(worldId), here: worldName(currentWorldId()) })
      } finally {
        if (sequence === tripSequence) {
          if (wormhole && wormhole === r.wormhole) {
            headPose()
            wormhole.reveal(r.head, Math.atan2(-r.forward.x, -r.forward.z), outcome)
          }
          tripOn = false
          tripWorld = null
          if (r.world.loading === worldId) r.world = { ...r.world, loading: null }
          if (!disposed && r.panel.visible && r.surface === 'menu') draw()
        }
      }
    }
    const worldPress = (id: VrWorldHitId) => {
      if (!r.input.canInteract || r.surface !== 'menu' || r.railPage !== 'world') return
      const result = vrWorldPress(r.world, id, worldLists(), Date.now())
      r.world = result.model
      r.hover = null; r.pressed = null
      vrLog('world-press', { id, go: result.go ?? null, nav: result.nav ?? null })
      if (result.nav === 'back') { back(); return }
      if (result.nav === 'exit') { r.exitReason = 'menu-exit'; void activeSession?.end(); return }
      if (result.nav === 'agent') { openPanel(); return }
      draw()
      if (result.go) void goWorld(result.go)
    }
    // ── The Agents page (Hipster's 4e14dd43): the agents standing here, those needing him first, as N orders them ──
    // Never on the hosted Oasis: the rail hides it there and this page draws and answers nothing (names, tasks private).
    const agentRowsNow = () => {
      const engine = useOasisStore.getState().agentEngine
      const here = engine.order.filter(id => getVillageStation(id))
      const agents = here.map(id => engine.agents[id]).filter(Boolean)
      return vrAgentRows(agents, { selectedId: selected(), attention: selectAttentionQueue({ ...engine, order: here }) })
    }
    const agentsPress = (id: VrAgentsHitId) => {
      if (hosted || !r.input.canInteract || r.surface !== 'menu' || r.railPage !== 'agents') return
      r.hover = null; r.pressed = null
      vrLog('agents-press', { id })
      if (id === 'menu-back') { back(); return }
      if (id === 'exit-vr') { r.exitReason = 'menu-exit'; void activeSession?.end(); return }
      if (id === 'agent-panel') { openPanel(); return }
      if (id === 'agents-up' || id === 'agents-down') {
        r.agentsOffset = vrAgentsScroll(r.agentsOffset, agentRowsNow().length, id === 'agents-up' ? -1 : 1); draw(); return
      }
      const agentId = id.slice('agent:'.length)
      // Only an agent the page drew (standing here now).
      if (!agentRowsNow().some(row => row.hit === id)) { r.agentsNotice = 'That agent has left the village.'; draw(); return }
      setSelected(agentId)
      openPanel()
    }
    const next = () => {
      if (hosted) return
      const engine = useOasisStore.getState().agentEngine
      const here = engine.order.filter(id => getVillageStation(id))
      const attention = selectNextAgentForN({ ...engine, order: here })
      const id = attention || here[(here.indexOf(selected() || '') + 1) % Math.max(1, here.length)]
      if (id) setSelected(id)
      openPanel()
    }
    // A take owns its recipient, never the world controls. A press cannot span two takes.
    const advanceTake = () => {
      stopVrGunFire(r.controllers)
      return ++r.voiceToken
    }
    const voice = (start: boolean) => {
      const origin = 'panel'
      if (hosted) return
      if (start && !r.input.canInteract) { r.notice = r.input.statusLine; draw(); return }
      if (start) {
        const id = selected() || r.pointed || useOasisStore.getState().agentEngine.nearbyAgentId
        if (r.recording || voiceMessageList().some(t => t.phase === 'recording')) return
        if (!id) { r.notice = 'Select an agent with right trigger before recording.'; openPanel(); return }
        setSelected(id)
        // The engine refuses every message to an agent it could not build: say so before a take is spoken for nothing.
        if (useOasisStore.getState().agentEngine.agents[id]?.unbuilt) { r.notice = 'This agent could not start, so it takes no message.'; openPanel(); return }
        r.notice = ''
        // Claim the microphone before awaiting permission. Another trigger cannot replace this take.
        r.recording = id
        r.voicePending = true
        const token = advanceTake()
        const pending = beginTake(id, 'xr-panel')
        r.pendingTake = pending; r.take = pending.take
        vrLog('voice-start', { agentId: id, origin, take: pending.take.id, visibility: r.input.visibility })
        void pending.started.then(result => {
          if (token !== r.voiceToken || r.take?.id !== pending.take.id) return
          r.voicePending = false; r.pendingTake = null
          if (!result.ok) {
            r.recording = null; r.take = null; advanceTake()
            if (result.reason !== 'aborted') r.notice = 'Microphone unavailable. Exit VR and use Check mic before re-entering.'
          }
          // Both surfaces change at once: a Cancel pressed while waiting must not find a Keep under it before the next frame.
          draw(); drawPill()
        }).catch(() => {
          if (token !== r.voiceToken) return
          keepVoice('start-error'); r.notice = 'Microphone unavailable. Exit VR and use Check mic before re-entering.'; draw()
        })
        openPanel()
      } else if (r.recording) {
        if (r.voicePending || activeSession?.visibilityState !== 'visible') return
        const take = r.take
        const live = Boolean(take && takeState(take).phase === 'recording')
        vrLog('voice-release', { agentId: r.recording, origin, take: take?.id ?? null, send: live, visibility: r.input.visibility })
        if (take && live) sendTake(take)
        r.recording = null; r.take = null; advanceTake()
      }
      draw()
    }
    const keepVoice = (reason: string) => {
      if (!r.recording) return
      // The Quest system menu interrupts input, not the user's Voice Message.
      if (!vrTakeEndsOn('panel', reason)) { vrLog('voice-continues', { reason, agentId: r.recording, origin: 'panel' }); return }
      const pending = r.pendingTake, take = r.take
      vrLog('voice-keep', { reason, agentId: r.recording, take: take?.id ?? null, origin: 'panel', pending: Boolean(pending) })
      r.recording = null; r.take = null; r.pendingTake = null; r.voicePending = false; advanceTake()
      // Still waiting for the microphone: nothing is recorded at all. Recording: exactly this take is kept as a draft.
      if (pending) pending.abort()
      else if (take) keepTake(take)
    }
    const spellRowsNow = () => vrSpellRows({
      selectedId: useOasisStore.getState().selectedSpellId,
      locked: hosted ? HOSTED_USER_LOCKED_SPELL_IDS : undefined,
      notInBuild: hosted ? HOSTED_NOT_IN_BUILD : undefined,
    })
    const redrawShelf = () => {
      if (!disposed && r.panel.visible && r.surface === 'menu' && r.railPage === 'spells' && r.shelf) draw()
    }
    const words = vrWords(hosted, redrawShelf)
    const library = vrSpellLibrary(redrawShelf)
    const micBusy = () => !!r.recording || r.voicePending || voiceMessageList().some(t => t.phase === 'recording')
    const mic = vrMic(hosted, micBusy, changed => {
      if (disposed || !r.panel.visible || r.surface !== 'menu' || r.railPage !== 'spells' || r.shelf !== 'mic') return
      if (changed) { ++r.surfaceEpoch; r.pressed = null; r.hover = null }
      redrawShelf()
    })
    // Tracking loss can leave XR visible but no Stop button usable. Release both spell
    // mics while keeping review text or a stopped sound. Agent voice has its own lifecycle.
    const releaseSpellMics = () => { words.release(); mic.leave() }
    const resetShelf = () => { words.reset(); library.cancel(); mic.leave() }
    const currentShelf = () => r.shelf ? spellShelf(r.shelf, useOasisStore.getState(), r.shelfWorld, hosted,
      () => words.page(useOasisStore.getState(), micBusy()), library, () => mic.page(useOasisStore.getState(), r.shelfWorld!)) : null
    const openShelf = (page: Shelf | null) => {
      resetShelf()
      r.shelf = page; r.shelfWorld = page ? r.worldId : null; r.shelfOffset = 0
      if (page && r.worldId && r.worldId === vrEditWorld(useOasisStore.getState()) &&
          (libraryTools.some(tool => tool.id === page) || page.startsWith('group:'))) void library.load(page as LibraryPage)
      r.hover = null; r.pressed = null; ++r.surfaceEpoch
      draw()
    }
    const scrollSpells = (by: 1 | -1) => {
      const shelf = currentShelf()
      if (shelf) {
        const offset = vrSpellsScroll(r.shelfOffset, shelf.rows.length, by)
        if (offset !== r.shelfOffset) {
          r.shelfOffset = offset; ++r.surfaceEpoch; r.hover = null; r.pressed = null
          draw()
        }
        return
      }
      const offset = vrSpellsScroll(r.spellsOffset, spellRowsNow().length + shelfRows.length, by)
      if (offset === r.spellsOffset) return
      r.spellsOffset = offset; ++r.surfaceEpoch
      r.hover = null; r.pressed = null
      draw()
    }
    const disarm = (userChoice = false) => {
      if (hosted && userChoice) { r.spellPickedBefore = true; markVrSpellPicked() }
      r.grab.cancel()
      const store = useOasisStore.getState()
      r.wand.finish()
      stopVrGunFire(r.controllers)
      // A held trigger belongs to the old tool. Its release must not select an agent
      // or re-arm a spell from the menu after a quick disarm.
      for (const controller of r.controllers) {
        const press = controller.userData.xrSelectPress
        if (!press?.panel || press.key?.startsWith('spells:')) delete controller.userData.xrSelectPress
      }
      // Even if already in Hand, a spell row could have a trigger down.
      if (!store.selectedSpellId) return
      store.setSelectedSpellId(null)
      vrLog('spells-hand', {})
    }
    const wandDisabled = () => vrEditWorld(useOasisStore.getState()) !== r.worldId || !r.worldId ? 'Choose a world you can edit to start drawing.' : ''
    const wandPress = (id: WandHit) => {
      if (!r.input.canInteract || !r.panel.visible || r.surface !== 'menu' || r.railPage !== 'spells' || !r.wandPage) return
      const s = useOasisStore.getState()
      if (id === 'wand-back') r.wandPage = false
      else if (id === 'wand-draw' && !wandDisabled()) {
        disarm()
        if (hosted) { r.spellPickedBefore = true; markVrSpellPicked() }
        r.wandEquipped = true
        s.setSelectedSpellId('brush-wand')
        closePanel()
        return
      } else if (id === 'wand-undo' || (id === 'wand-confirm' && r.wandClear)) {
        r.wand.erase(id === 'wand-confirm')
      } else if (id === 'wand-less' || id === 'wand-more') {
        const size = Math.round(s.paintBrushSettings.thickness * 1000) + (id === 'wand-less' ? -5 : 5)
        s.updatePaintBrushSettings({ thickness: Math.min(200, Math.max(5, size)) / 1000 })
      } else if (id.startsWith('ink:')) s.updatePaintBrushSettings({ color: VR_INKS[Number(id.slice(4))] })
      r.wandClear = id === 'wand-clear'
      ++r.surfaceEpoch
      r.hover = null; r.pressed = null
      draw()
    }
    const spellsPress = (id: VrSpellsHitId) => {
      if (!r.input.canInteract || !r.panel.visible || r.surface !== 'menu' || r.railPage !== 'spells') return
      if (id === 'hand') { disarm(true); closePanel(); return }
      if (id === 'spells-up' || id === 'spells-down') { scrollSpells(id === 'spells-up' ? -1 : 1); return }
      const shelf = currentShelf()
      if (shelf && id === 'menu-back') { openShelf(shelf.back ?? null); return }
      if (id === 'menu-back' || id === 'agent-panel' || id === 'exit-vr') { menuPress(id); return }
      if (shelf) {
        if (r.shelfWorld !== r.worldId || !r.lastPose) return
        const row = shelf.rows.find(item => item.hit === id && !item.disabled)
        if (row?.next) { openShelf(row.next); return }
        if (row?.run) { ++r.surfaceEpoch; row.run(); return }
        if (!row?.apply) return
        headPose()
        const direction = r.forward.lengthSq() > 0.1 ? r.forward : rigForward(r.rig.rotation.y)
        const x = r.head.x + 3 * direction.x, z = r.head.z + 3 * direction.z
        // Use the floor the player can walk on from this height, including decks above terrain.
        const solids = playerSolids(), feet = r.feetY
        const surfaceAt = (x: number, z: number) => vrFeetOnSpot(solids, feet, x, z, groundAt(x, z))
        disarm()
        row.apply({ position: [x, surfaceAt(x, z), z], surfaceAt, yaw: Math.atan2(-direction.x, -direction.z) })
        closePanel()
        return
      }
      const page = shelves.find(item => id === 'shelf:' + item.id)
      if (page) { openShelf(page.id); return }
      if (!spellRowsNow().some(row => row.hit === id && !row.disabled)) return
      if (id === 'spell:brush-wand') {
        r.wandPage = true; r.wandClear = false; ++r.surfaceEpoch
        r.hover = null; r.pressed = null
        draw()
        return
      }
      const spellId = id.slice('spell:'.length) as SpellId
      // Combat only. The page sets the spell itself: the desktop listener also does, but its sound runs first,
      // and a throw there used to leave the gun unselected.
      if (SPELL_DEFS[spellId]?.category !== 'combat') return
      if (hosted) { r.spellPickedBefore = true; markVrSpellPicked() }
      useOasisStore.getState().setSelectedSpellId(spellId)
      r.hover = null; r.pressed = null
      stopVrGunFire(r.controllers)
      // The open plate swallows the next trigger. Hide it before the event, so a throw in that listener
      // still leaves this spell in hand and the plate gone.
      r.panel.visible = false
      ++r.surfaceEpoch
      vrLog('spells-press', { spellId, selected: true })
      window.dispatchEvent(new CustomEvent('oasis:cast-spell', { detail: { spellId } }))
    }
    // The log is immutable. Rebuild the rows on a new message, not every frame as the stick moves.
    let cachedLog: readonly unknown[] | undefined, cachedName = '', cachedTalk = '', requestedPage = ''
    let rows: VrAgentPanelState['rows'] = [], live = '', revision = 0
    // Files an agent sent (the owner, 14 Dec: click an MP3, a video or a .md in the thread inside VR as on the desktop): one sound, one viewer over the thread.
    let threadScroll = 0
    const files = createVrFileSession({
      url: agentEngineFileUrl,
      readText: id => getAgentEngineClient().readFile(id),
      audio: url => new Audio(url),
      video: () => document.createElement('video'),
      image: () => new Image(),
      changed: () => { if (!disposed && r.panel.visible && r.surface === 'agent' && r.agentView === 'thread') draw() },
      notice: text => { r.notice = text },
    })
    const openFile = (id: string) => {
      const row = rows.find(item => item.kind === 'files' && item.files.some(file => file.id === id))
      const file = row?.kind === 'files' ? row.files.find(item => item.id === id) : undefined
      if (!file || r.recording) return
      if (!files.viewer()) threadScroll = r.scroll
      files.press(file)
      // A reader starts at its first line (the drawing clamps this to the top); a picture or video needs no scroll.
      if (file.kind === 'text') r.scroll = 1e6 / VR_SCROLL_PX
      else if (file.kind !== 'audio') r.scroll = 0
    }
    // Back: the thread's reading place goes back BEFORE the thread is drawn, or the reader's offset (a long file at its top) pages history for one frame.
    const leaveViewer = () => {
      if (!files.viewer()) return false
      r.scroll = threadScroll
      files.back()
      return true
    }
    const closeViewer = () => { if (leaveViewer()) draw() }
    // Send and Keep: one handler for the panel's plates and the floating pill's, so a press means the same on both.
    // The press token's key. Cancel (the microphone not ready) and Keep (a live take) are one handler at overlapping places, so a press that
    // starts on Cancel must not finish on Keep once the microphone comes up: the pending one has its own key (Merge Kid, 14 Dec).
    const voiceKey = (id: string, phase: string) => 'agent:' + id + (phase === 'waiting-mic' ? ':wait' : '')
    // A plate drawn while the microphone was starting is stale once it is ready: its press does nothing (the plate under it is Keep now).
    const staleWait = (phase: string) => phase === 'waiting-mic' && !r.voicePending
    const voiceAction = (hit: 'send-voice' | 'stop-voice'): (() => void) => hit === 'send-voice'
      ? () => { if (!r.voicePending) voice(false) }
      : () => {
        const recipient = r.recording
        const kept = !r.voicePending && r.take
        keepVoice('panel-stop')
        if (recipient && kept) {
          draftId = kept.id
          setSelected(recipient)
          if (!r.panel.visible || r.surface !== 'agent' || r.shownAgentId !== recipient) placePanel('agent', true)
        }
        draw(); drawPill()
      }
    // The pill follows the recording across the menu and other agents' panels.
    const drawPill = () => {
      if (r.recording && !r.voicePending && (!r.take || takeState(r.take).phase !== 'recording')) {
        vrLog('voice-ended-outside-panel', { agentId: r.recording, take: r.take?.id ?? null })
        r.recording = null; r.take = null; advanceTake()
      }
      const show = Boolean(r.recording) && (!r.panel.visible || r.surface !== 'agent' || r.shownAgentId !== r.recording)
      // Clear the menu and the other agent's thread when both surfaces are up.
      r.recPill.position.y = r.panel.visible ? -0.78 : -0.46
      if (r.recPill.visible !== show) {
        r.recPill.visible = show
        if (!show) { r.recButtons = []; r.recSig = ''; r.recHover = null; r.recPressed = null }
      }
      if (!show || !r.recording) return
      const id = r.recording
      const view = vrVoiceView(voiceMessageList(), id, Date.now())
      const seconds = view?.live ? Math.floor((view.live.beforeMs + Math.max(0, Date.now() - view.live.startedAt)) / 1000) : 0
      const phase = r.voicePending ? 'waiting-mic' : 'recording'
      const agentName = useOasisStore.getState().agentEngine.agents[id]?.name || ''
      const sig = [phase, seconds, agentName, r.recHover, r.recPressed].join('|')
      if (sig === r.recSig) return
      const ctx = r.recCanvas.getContext('2d')
      if (!ctx) return
      const hits = drawVrRecPill(ctx, { agentName, phase, seconds, hover: r.recHover, pressed: r.recPressed })
      r.recButtons = hits.map(hit => ({ ...hit, pill: true, key: 'pill:' + voiceKey(hit.id, phase), action: () => {
        if (staleWait(phase) || r.recording !== id) return
        vrLog('panel-button', { label: hit.id, pill: true, ...r.input.snapshot() })
        if (hit.id === 'open-recording') {
          setSelected(id)
          placePanel('agent', true)
        } else voiceAction(hit.id)()
      } }))
      r.recSig = sig; r.recTexture.needsUpdate = true
    }
    const draw = () => {
      if (r.surface !== 'menu' || r.railPage !== 'spells' || !r.panel.visible) resetShelf()
      const agentSurface = r.surface === 'agent'
      const ctx = (agentSurface ? r.agentCanvas : r.canvas).getContext('2d')
      if (!ctx) return
      r.rail.visible = r.surface === 'menu'
      const map = agentSurface ? r.agentTexture : r.texture
      if (r.panel.material.map !== map) r.panel.material.map = map
      r.panel.scale.set(agentSurface ? VR_AGENT_PANEL_WORLD.width / 1.8 : 1, agentSurface ? VR_AGENT_PANEL_WORLD.height / 1.2 : 1, 1)
      if (r.surface === 'menu') {
        const upgrade = vrUpgradeView(useOasisUpdate.getState().status)
        const railContext = r.railCanvas.getContext('2d')
        if (railContext) {
          const active: VrRailId = r.railPage || (r.menuView === 'character' ? 'character' : 'menu')
          const items = vrRailItems({ upgrade: { label: upgrade.buttonLabel, sublabel: upgrade.sublabel, attention: upgrade.ready } }, hosted)
            .map(item => ({ ...item, active: item.id === active }))
          r.railButtons = drawVrRail(railContext, { items, hover: r.railHover, pressed: r.railPressed }).hits
            .map(hit => ({ ...hit, id: undefined, railId: hit.id, key: `rail:${hit.id}`, action: () => railPress(hit.id) }))
          r.railTexture.needsUpdate = true
        }
        const notice = !r.input.canInteract ? r.input.statusLine : r.notice || r.input.statusLine
        if (r.railPage === 'agents') {
          // Hosted: the rail never offers this page; if it is ever set, it draws as the menu's tiles instead.
          if (hosted) { r.railPage = null }
          else {
            const agentHits = drawVrAgentsPage(ctx, { rows: agentRowsNow(), offset: r.agentsOffset,
              notice: !r.input.canInteract ? r.input.statusLine : r.agentsNotice,
              hover: r.hover as VrAgentsHitId | null, pressed: r.pressed as VrAgentsHitId | null }).hits
            r.buttons = agentHits.map(hit => ({ ...hit, key: `agents:${hit.id}`, action: () => agentsPress(hit.id) }))
            r.agentsDrawnAt = performance.now()
            r.agentSig = ''; r.texture.needsUpdate = true
            return
          }
        }
        if (r.railPage === 'world') {
          const worldHits = drawVrWorldPage(ctx, { tab: r.world.tab, ...worldLists(), offset: r.world.offset, loading: r.world.loading,
            notice: !r.input.canInteract ? r.input.statusLine : r.world.notice, hosted,
            hover: r.hover as VrWorldHitId | null, pressed: r.pressed as VrWorldHitId | null }).hits
          r.buttons = worldHits.map(hit => ({ ...hit, key: `world:${hit.id}`, action: () => worldPress(hit.id) }))
          r.agentSig = ''; r.texture.needsUpdate = true
          return
        }
        if (r.railPage === 'spells') {
          if (r.wandPage) {
            const hits = drawVrWand(ctx, {
              ...useOasisStore.getState().paintBrushSettings, count: r.wand.count(), confirm: r.wandClear,
              hover: r.hover, pressed: r.pressed, disabled: wandDisabled(),
            })
            r.buttons = hits.map(hit => ({ ...hit, key: 'spells:' + hit.id, action: () => wandPress(hit.id) }))
            r.agentSig = ''; r.texture.needsUpdate = true
            return
          }
          const shelf = currentShelf()
          const spellHits = drawVrSpellsPage(ctx, { title: shelf?.title, rows: shelf?.rows ?? [...spellRowsNow(), ...shelfRows],
            offset: shelf ? r.shelfOffset : r.spellsOffset, hosted,
            notice: !r.input.canInteract ? r.input.statusLine : shelf?.notice ?? 'Press the right stick anytime to return to Hand.',
            hover: r.hover as VrSpellsHitId | null, pressed: r.pressed as VrSpellsHitId | null }).hits
          r.buttons = spellHits.map(hit => ({ ...hit, key: `spells:${hit.id}`, action: () => spellsPress(hit.id) }))
          r.agentSig = ''; r.texture.needsUpdate = true
          return
        }
        const { hits } = r.railPage ? drawVrRailPage(ctx, { id: r.railPage, hosted, hover: r.hover as VrMenuHitId | null, pressed: r.pressed as VrMenuHitId | null,
          notice, upgradeReady: upgrade.ready, upgradeLabel: upgrade.label, upgradeButtonLabel: upgrade.buttonLabel }) :
          drawVrMenu(ctx, { view: r.menuView, hosted, hover: r.hover as VrMenuHitId | null, pressed: r.pressed as VrMenuHitId | null,
          sharpness: getGraphicsPrefs().vrSharpness, activeScale: r.scale, showFps: r.input.showFps, domTest: r.domTest.on, domLine: r.domTest.line(), configPage: r.configPage, shadows: getGraphicsPrefs().shadows, viewDistance: getGraphicsPrefs().viewDistance, volumes: getVrVolumes(), alwaysSprint: r.input.alwaysSprint, turning: r.input.turnMode,
          controls: ['Left stick: move. Click or hold left grip to sprint.', 'Right stick: turn or scroll. Press to return to Hand.',
            `Left trigger: teleport up to ${VR_TELEPORT_MAX_M} m or press a panel control`, 'Right trigger: select an agent or panel control',
            ...(hosted ? [] : ['Agent panel: drag to read. Press REC to return to the recording.', 'X: next agent needing you']),
            'Y / left Menu: Oasis menu (Menu if Link exposes it)', 'A: jump',
            'B: back'],
          notice })
        r.buttons = hits.map(hit => ({ ...hit, key: `panel:${hit.id}`, action: () => menuPress(hit.id) }))
        r.agentSig = ''; r.texture.needsUpdate = true
        return
      }
      const engine = useOasisStore.getState().agentEngine
      const clips = voiceMessageList()
      if (r.recording && !r.voicePending && (!r.take || takeState(r.take).phase !== 'recording')) {
        vrLog('voice-ended-outside-panel', { agentId: r.recording, take: r.take?.id ?? null })
        r.recording = null; r.take = null; advanceTake()
      }
      if (!agentLookAsked) { agentLookAsked = true; loadVrAgentPanelLook([], () => { if (!disposed && r.panel.visible && r.surface === 'agent') { cachedLog = undefined; r.agentSig = ''; draw() } }) }
      const id = panelAgent()
      const agent = !hosted && id ? engine.agents[id] : null
      const thread = id ? id + ':' + agent?.threadSeq : ''
      if (thread !== r.shownAgent) {
        r.scroll = 0; r.shownAgent = thread; requestedPage = ''
        files.reset()
        draftId = null; confirmDiscard = null
      }
      r.shownAgentId = id
      // Another agent came into focus (desktop focus, attention) while the view was up: back to the thread, and every held press is void.
      if (r.agentView === 'settings' && r.settingsAgent !== id) { r.agentView = 'thread'; r.settingsAgent = null; ++r.surfaceEpoch; ++r.characterGen; r.hover = null; r.pressed = null }
      if (r.agentView === 'settings' && (r.recording || !agent || !id)) r.agentView = 'thread'
      if (r.agentView === 'settings' && agent && id) {
        const key = villageAgentKey({ id: agent.id, sessionId: agent.sessionId, identity: agent.identity })
        const voiceSettings = agent.owned ? getAgentVoiceSettings(key, agent.name, agent.voiceChoice) : null
        const voiceInfo = voiceSettings ? villageVoice(voiceSettings.voice) : null
        const skin = getVillageAgentSkin(key)
        const look = agentAvatarLabel(skin.skin)
        const state = {
          agent: { name: agent.name, detail: [modelLabel(agent), cwdLabel(agent.cwd)].filter(Boolean).join(' · ') },
          character: r.character.id === id ? r.character : { id, state: 'loading' as const, role: '', who: '' },
          voice: voiceSettings ? { name: voiceInfo?.name || voiceSettings.voice, sound: voiceInfo?.sound || '', speed: speedLabel(voiceSettings.speed),
            by: agentVoiceChosenBy(key, agent.voiceChoice), hearing: r.hearing } : null,
          avatar: { name: look.name, thumb: look.thumb, picked: skin.picked },
          notice: r.settingsNotice,
          hover: r.hover as VrAgentSettingsHitId | null, pressed: r.pressed as VrAgentSettingsHitId | null,
        }
        const hits = drawVrAgentSettings(ctx, state)
        // The thread's reading offset is kept for Back; only its drag and stick scroll are off here.
        r.threadBounds = null
        r.buttons = hits.map(hit => ({ ...hit, key: 'settings:' + hit.id, action: () => { vrLog('panel-button', { label: hit.id, settings: true, ...r.input.snapshot() }); settingsPress(hit.id) } }))
        // The avatar's picture decodes after the first draw: repaint and upload when it is in (the signature carries whether it is).
        const thumbReady = !look.thumb || Boolean(forgedImage(look.thumb))
        if (!thumbReady && look.thumb && r.thumbWait !== look.thumb) {
          const wanted = look.thumb
          r.thumbWait = wanted
          loadForgedKit([wanted], () => {
            if (disposed || r.thumbWait !== wanted) return
            r.thumbWait = null
            if (r.panel.visible && r.surface === 'agent' && r.agentView === 'settings') draw()
          })
        }
        if (thumbReady) r.thumbWait = null
        const settingsSig = JSON.stringify({ ...state, settings: true, thumbReady, canInteract: r.input.canInteract })
        if (settingsSig !== r.agentSig) { r.agentSig = settingsSig; r.agentTexture.needsUpdate = true }
        return
      }
      const history = id && agent ? getOlderHistoryState(id) : null
      const historyNote = history?.loading ? 'Loading earlier messages…' : history?.error ? 'Press ▲ to retry earlier messages.' : ''
      const view = !hosted && id ? vrVoiceView(clips, id, Date.now()) : null
      const phase = r.recording && r.recording === id ? (r.voicePending ? 'waiting-mic' : 'recording') :
        r.recording || clips.some(t => t.phase === 'recording') ? 'blocked' : view?.sending.length ? 'sending' : 'idle'
      const draft = view && phase === 'idle' ? vrDraftBar(view.drafts, draftId, confirmDiscard) : null
      if (confirmDiscard !== draft?.take.id) confirmDiscard = null
      // Invalidate held actions even when Next cycles back or Discard is cancelled and reopened.
      const presentation = draft?.row.actions[0].id ?? null
      if (draftPresentation !== presentation) { draftPresentation = presentation; ++r.surfaceEpoch }
      const seconds = view?.live ? Math.floor((view.live.beforeMs + Math.max(0, Date.now() - view.live.startedAt)) / 1000) : 0
      const decision = agent?.decisions.length ? 'Decision waiting. Exit VR to review the full request.' : null
      const name = agent?.name || ''
      const talkMode = getTalkMode()
      if (agent?.log !== cachedLog || name !== cachedName || talkMode !== cachedTalk) {
        cachedLog = agent?.log
        cachedName = name
        cachedTalk = talkMode
        rows = agent ? vrTranscriptRows(agent.log, name, agent.log.length, talkMode) : []
        ++revision
      }
      const reply = agent?.live?.text || ''
      if (live !== reply) { live = reply; ++revision }
      const state: VrAgentPanelState = {
        hosted,
        settings: Boolean(agent) && !r.recording && phase !== 'blocked',
        agent: agent ? {
          name: agent.name,
          status: statusLabel(agent) + (agent.unseen ? ' · new message' : ''),
          statusColor: statusColor(agent.status),
          detail: [modelLabel(agent), cwdLabel(agent.cwd)].filter(Boolean).join(' · '),
        } : null,
        rows, live,
        drafts: draft ? [draft.row] : undefined,
        scroll: r.scroll * VR_SCROLL_PX,
        playing: files.playing(), viewer: files.viewer(), tick: files.tick(),
        voice: { phase, seconds, note: view?.desk.line || (phase === 'blocked' && !r.recording ? 'Finish the existing recording first.' : undefined) },
        decision,
        notice: (!r.input.canInteract ? r.input.statusLine : r.notice || historyNote || r.input.statusLine).slice(0, 64),
        hover: r.hover as VrAgentPanelHitId | null, pressed: r.pressed as VrAgentPanelHitId | null,
        controls: hosted ? [
          'Left stick: move. Click or hold left grip to sprint.', 'Right stick: turn. Press to return to Hand.',
          `Left trigger: teleport up to ${VR_TELEPORT_MAX_M} m or press a control`, 'Right trigger: select a pointed agent or panel button',
          'A: jump', 'Y: Oasis menu with settings, worlds and the way out'] : undefined,
      }
      // Only a revision number goes in the signature, even for a very long conversation.
      // The viewer holds media elements: the signature takes what shows of them, not the elements.
      const shown = state.viewer
      const viewerSig = shown && { kind: shown.kind, name: shown.name, error: shown.error, text: shown.kind === 'text' ? shown.text?.length ?? -1 : undefined,
        ready: shown.kind === 'image' ? Boolean(shown.image) : shown.kind === 'video' ? [shown.picture, shown.playing, Math.floor(shown.seconds), Math.floor(shown.length), shown.video?.readyState] : undefined }
      const sig = JSON.stringify({ ...state, viewer: viewerSig, rows: revision, live: undefined, canInteract: r.input.canInteract })
      const panelLayout = drawVrAgentPanel(ctx, state)
      r.threadBounds = panelLayout
      const { hits, maxScroll, scroll } = panelLayout
      r.scrollLimit = maxScroll / VR_SCROLL_PX
      r.scroll = scroll / VR_SCROLL_PX
      r.paintedScroll = r.scroll
      // The desktop loader owns in-flight deduplication and rejects stale replies after a thread change.
      // A file viewer's scroll bounds are the file's, not the thread's: older messages load only while the thread itself is in view.
      const threadInView = !state.viewer
      if (threadInView && id && agent && r.panel.visible && r.input.canInteract && engine.connection.status === 'open' &&
        maxScroll - scroll < 320 && !history?.loading && !history?.error) {
        const cursor = selectHistoryCursor(agent)
        const page = JSON.stringify(cursor)
        if (cursor && page !== requestedPage) {
          requestedPage = page
          void loadOlderHistory(id)
        }
      } else if (threadInView && (maxScroll - scroll >= 320 || engine.connection.status !== 'open')) requestedPage = ''
      const press = (hit: VrAgentPanelHitId): (() => void) => {
        if (draft && hit.startsWith('draft:')) return () => {
          const { take } = draft
          // A redraw, another controller or the desktop can change the target while the trigger is down.
          if (hosted || r.recording || !r.input.canInteract || activeSession?.visibilityState !== 'visible' ||
              selected() !== take.agentId || takeState(take).phase !== 'unsent') return
          if (!draft.row.actions.some(item => hit === 'draft:' + item.id)) return
          const confirmed = confirmDiscard === take.id
          confirmDiscard = null
          if (hit === 'draft:next:' + take.id) draftId = draft.next
          else if (hit === 'draft:discard:' + take.id) confirmDiscard = take.id
          else if (hit === 'draft:confirm:' + take.id && confirmed) discardTake(take)
          else if (hit === 'draft:send:' + take.id) sendTake(take)
          draw()
        }
        switch (hit) {
          case 'voice': return () => voice(true)
          case 'send-voice':
          case 'stop-voice': return voiceAction(hit)
          case 'close-panel': return closePanel
          case 'viewer-back': return closeViewer
          case 'viewer-toggle': return () => { files.toggle() }
          case 'open-settings': return openSettings
          case 'scroll-up': return () => {
            if (!files.viewer() && id && getOlderHistoryState(id).error) retryOlderHistory(id)
            r.scroll = Math.min(r.scrollLimit, r.scroll + 3); draw()
          }
          case 'scroll-down': return () => { r.scroll = Math.max(0, r.scroll - 3); draw() }
          default: return hit.startsWith('file:') ? () => openFile(hit.slice(5)) : () => {}
        }
      }
      r.buttons = hits.map(hit => ({ ...hit, key: voiceKey(hit.id, phase), action: () => { if (staleWait(phase)) return; vrLog('panel-button', { label: hit.id, ...r.input.snapshot() }); press(hit.id)() } }))
      if (sig !== r.agentSig) { r.agentSig = sig; r.agentTexture.needsUpdate = true }
    }
    const setRay = (controller: THREE.Group) => {
      controller.getWorldPosition(r.origin); controller.getWorldQuaternion(r.quat)
      r.direction.set(0, 0, -1).applyQuaternion(r.quat).normalize()
      r.raycaster.set(r.origin, r.direction); r.raycaster.far = 12
    }
    const aimedAgentHit = () => {
      // A trigger can arrive between frames. Test the current head, not last frame's body visibility.
      headPose()
      let nearest = 12
      let id: string | null = null
      for (const [candidate, anchor] of Object.entries(getVillageAnchors())) {
        const live = getVillageStation(candidate)?.anchor || anchor
        if (!vrBodyDrawn(r.head.x, r.head.z, live[0], live[2], r.head.y - live[1])) continue
        r.sphere.center.set(live[0], live[1] + 1.2, live[2])
        if (!r.raycaster.ray.intersectSphere(r.sphere, r.hit)) continue
        const distance = r.origin.distanceTo(r.hit)
        if (distance < nearest) { nearest = distance; id = candidate }
      }
      return id ? { id, distance: nearest } : null
    }
    // The pill's plates are hit-tested on the pill itself: a ray that lands on its body is the pill's (it swallows a teleport or a select).
    const pillButton = (controller: THREE.Group): PanelHit | null => {
      if (!r.recPill.visible) return null
      setRay(controller)
      r.recPill.updateWorldMatrix(true, false)
      const hit = r.raycaster.intersectObject(r.recPill, false)[0]
      if (!hit?.uv) return null
      const x = hit.uv.x * r.recCanvas.width, y = (1 - hit.uv.y) * r.recCanvas.height
      return { pill: true, button: r.recButtons.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h), distance: hit.distance, x, y }
    }
    const panelButton = (controller: THREE.Group) => {
      const onPill = pillButton(controller)
      if (onPill) return onPill
      if (!r.panel.visible) return null
      setRay(controller)
      r.panel.getWorldDirection(r.panelNormal)
      if (!vrPanelCanInteract(r.panelOffset.copy(r.head).sub(r.panel.position).dot(r.panelNormal))) return null
      r.panel.updateWorldMatrix(true, true)
      const hit = r.raycaster.intersectObjects(r.rail.visible ? [r.panel, r.rail] : [r.panel], false)[0]
      if (!hit?.uv) return null
      const rail = hit.object === r.rail
      const surfaceCanvas = r.surface === 'agent' ? r.agentCanvas : r.canvas
      const x = hit.uv.x * (rail ? r.railCanvas.width : surfaceCanvas.width), y = (1 - hit.uv.y) * (rail ? r.railCanvas.height : surfaceCanvas.height)
      const button = (rail ? r.railButtons : r.buttons).find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
      // Transparent space between rail plates does not swallow a teleport or an agent selection.
      return rail && !button ? null : { button, distance: hit.distance, x, y }
    }
    const dragThread = (controller: THREE.Group, hit: PanelHit | null) => {
      const capture = r.threadCapture
      if (!capture || capture.controller !== controller) return
      if (!r.input.canInteract || !r.panel.visible || r.surface !== 'agent' || !r.threadBounds ||
          capture.epoch !== r.surfaceEpoch || capture.thread !== r.shownAgent || capture.take !== r.voiceToken) {
        r.threadCapture = null
        return
      }
      let y = hit?.pill ? undefined : hit?.y
      if (y === undefined) {
        // Keep a thumb captured when the ray slips sideways off the narrow edge of the panel.
        // panelButton already updated the ray and normal for this controller.
        r.dragPlane.setFromNormalAndCoplanarPoint(r.panelNormal, r.panel.position)
        if (!r.raycaster.ray.intersectPlane(r.dragPlane, r.hit)) return
        const local = r.panel.worldToLocal(r.hit)
        y = (0.5 - local.y / r.panel.geometry.parameters.height) * r.agentCanvas.height
      }
      r.scroll = moveThreadDrag(capture.drag, r.threadBounds, r.scroll * VR_SCROLL_PX, y) / VR_SCROLL_PX
    }
    actions.current = { releaseSpellMics, closePanel, disarm, dragThread, draw, drawPill, openPanel, reopen, startHostedEntry, toggleMenu, back, next, keepVoice, panelHit: panelButton, scrollSpells }
    const stopUpdateWatch = useOasisUpdate.subscribe((state, previous) => {
      if (state.status !== previous.status && r.panel.visible && r.surface === 'menu') draw()
    })
    // The World page follows the desktop's lists: redrawn when the registry, the active world or its readiness changes.
    // The Agents page follows the agents (status, todos): at most about 3 redraws a second, the last change always shown.
    let agentsRedraw: ReturnType<typeof setTimeout> | null = null
    const stopWorldWatch = useOasisStore.subscribe((state, previous) => {
      const activeWorldChanged = state.activeWorldId !== previous.activeWorldId
      const viewChanged = state.viewingWorldId !== previous.viewingWorldId || state.isViewMode !== previous.isViewMode
      const readinessChanged = state._worldReady !== previous._worldReady
      worldNavigationEpoch += Number(activeWorldChanged) + Number(viewChanged)
      // Going from loading to ready is expected. Losing readiness again means the loaded instance was replaced.
      if (readinessChanged && !state._worldReady) ++worldUnloadEpoch
      if (activeWorldChanged || viewChanged || readinessChanged) r.walkVelocity = { ...VR_WALK_STILL }
      if (activeWorldChanged || viewChanged) {
        clearVrDummy()
        if (hosted) {
          r.hostedEntryPending = false
          hideHint()
        }
      }
      if (r.grab.active && (state.selectedSpellId || vrEditWorld(state) !== r.worldId)) r.grab.cancel()
      if (vrEditWorld(state) !== vrEditWorld(previous)) { mic.reset(); resetShelf() }
      if (activeWorldChanged || viewChanged || readinessChanged || state.isViewModeEditable !== previous.isViewModeEditable) r.wand.reset()
      else if (previous.selectedSpellId === 'brush-wand' && state.selectedSpellId !== previous.selectedSpellId) r.wand.finish()
      if (!r.panel.visible || r.surface !== 'menu') return
      if (r.railPage === 'spells' && r.shelf && (state.worldRegistry !== previous.worldRegistry ||
          state.conjuredAssets !== previous.conjuredAssets || state.generatedImages !== previous.generatedImages ||
          state.sceneLibrary !== previous.sceneLibrary || state.worldLights !== previous.worldLights || state.customGroundPresets !== previous.customGroundPresets ||
          state.groundPresetId !== previous.groundPresetId || state.worldSkyBackground !== previous.worldSkyBackground ||
          vrEditWorld(state) !== vrEditWorld(previous))) { ++r.surfaceEpoch; draw() }
      if (r.railPage === 'spells' && (state.selectedSpellId !== previous.selectedSpellId ||
          (r.wandPage && (state.paintStrokes !== previous.paintStrokes || state.paintBrushSettings !== previous.paintBrushSettings ||
            vrEditWorld(state) !== vrEditWorld(previous))))) draw()
      if (r.railPage === 'agents' && !hosted && state.agentEngine !== previous.agentEngine) {
        const wait = 330 - (performance.now() - r.agentsDrawnAt)
        if (wait <= 0) draw()
        else if (!agentsRedraw) agentsRedraw = setTimeout(() => { agentsRedraw = null; if (!disposed && r.panel.visible && r.railPage === 'agents') draw() }, wait)
        return
      }
      if (r.railPage !== 'world') return
      if (state.worldRegistry !== previous.worldRegistry || state.activeWorldId !== previous.activeWorldId || state._worldReady !== previous._worldReady) draw()
    })
    const gunRay = (controller: THREE.Group, spell: string) => {
      if (!r.input.canInteract || !controller.visible || r.wormhole || r.panel.visible ||
          useOasisStore.getState().selectedSpellId !== spell || pillButton(controller) ||
          vrWorldButtonUnder(controller)) return null
      setRay(controller)
      if (r.recording && !hosted && aimedAgentHit()) return null
      return { origin: r.origin.clone(), direction: r.direction.clone() }
    }
    const select = (controller: THREE.Group) => {
      if (!r.input.canInteract) { vrLog('select-ignored', r.input.snapshot()); return }
      setRay(controller)
      // A combat bolt in hand: the right trigger casts it along this controller's ray, as the left mouse button does on
      // the desktop (an agent pointed at is a target then, not a pick). CombatBoltLayer reads the ray from the detail.
      const spell = useOasisStore.getState().selectedSpellId
      const agent = hosted ? null : aimedAgentHit()
      // During REC a gold agent is still a conversation, even with a spell in hand.
      // Changing focus cannot change the active take's immutable recipient.
      if (spell && r.recording && agent) { setSelected(agent.id); openPanel(); return }
      // The machine gun fires while the trigger is held (selectstart / selectend below), not on its release.
      if (spell === 'machine-gun' || spell === 'lightning-bolt') return
      if (spell === 'kick' || spell === 'punch') {
        if (hosted && r.hint.noteShot()) r.hintCard.visible = false
        window.dispatchEvent(new CustomEvent('oasis:melee', { detail: { spell, origin: r.origin.toArray(), direction: r.direction.toArray() } }))
        return
      }
      const castEvent = spell === 'firebolt' ? 'oasis:cast-firebolt'
        : spell === 'ice-bolt' ? 'oasis:cast-ice-bolt'
        : null
      if (castEvent) {
        r.handCastPulse = 1
        if (hosted && r.hint.noteShot()) r.hintCard.visible = false
        window.dispatchEvent(new CustomEvent(castEvent, { detail: { origin: r.origin.toArray(), direction: r.direction.toArray() } }))
        vrLog('cast', { spell })
        return
      }
      if (spell) return
      const thing = vrTriggerThingNow(scene, r.origin, r.direction, agent)
      if (!thing) return
      if (pressVrTriggerThing(thing)) { vrLog('world-thing', { kind: thing.kind, id: thing.id }); return }
      setSelected(thing.id); openPanel()
    }
    const teleport = (controller: THREE.Group) => {
      if (!r.input.canInteract || !r.lastPose || r.worldId !== currentWorldId()) {
        vrLog('teleport-ignored', { ...r.input.snapshot(), entryWorld: r.worldId, worldId: currentWorldId() }); return
      }
      setRay(controller)
      r.raycaster.far = VR_TELEPORT_MAX_M
      const hit = r.raycaster.intersectObjects(scene.children, true).find(hit => {
        if (hit.object === r.panel || hit.object === r.rail || !hit.face || !(hit.object as THREE.Mesh).isMesh) return false
        for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) if (!o.visible || o === r.rig) return false
        return true
      })
      if (!hit?.face) return
      const terrainY = groundAt(hit.point.x, hit.point.z)
      r.normal.copy(hit.face.normal).applyMatrix3(r.normalMatrix.getNormalMatrix(hit.object.matrixWorld)).normalize()
      headPose()
      if (!vrTeleportAllowed(r.head.distanceTo(hit.point), r.normal.y, hit.point.y, terrainY)) return
      // Put the head above the destination even if the user is standing away from the tracking origin.
      // The same body solids as the desktop walk stop the teleport on x and z.
      // The sweep height is only the floor reference. The feet are the floor under the stop, or the ground.
      const solids = playerSolids()
      const fromFeet = Number.isFinite(r.feetY) ? r.feetY : groundAt(r.head.x, r.head.z)
      const step = vrStepAgainstSolids(solids, r.head.x, r.head.z, hit.point.x, hit.point.z, fromFeet)
      const feet = vrFeetOnSpot(solids, step.sweepY, step.x, step.z, groundAt(step.x, step.z))
      // Collision resolution and a drop from a tall platform can change the actual step.
      const travel = Math.hypot(step.x - r.head.x, feet - fromFeet, step.z - r.head.z)
      if (!Number.isFinite(travel) || travel > VR_TELEPORT_MAX_M) return
      // End on the old side of the discontinuity. Only a fresh trigger begins another stroke.
      r.grab.cancel()
      r.wand.finish()
      r.verticalSpeed = 0
      r.walkVelocity = { ...VR_WALK_STILL }
      r.arrival.end()
      r.feetY = feet
      const landedY = placeHeadAt(feet)
      r.rig.position.x += step.x - r.head.x
      r.rig.position.z += step.z - r.head.z
      r.rig.position.y = landedY
      headPose()
      if (hosted && r.hint.noteTeleport()) r.hintCard.visible = false
      publishTrackedPose()
      vrLog('teleport', { x: r.head.x, y: r.head.y, z: r.head.z })
    }
    const controllerCleanups = r.controllers.map(controller => {
      const connected = (event: { data: XRInputSource }) => {
        if (r.grab.owns(controller)) r.grab.cancel()
        if (r.threadCapture?.controller === controller) r.threadCapture = null
        delete controller.userData.xrUiHeld
        controller.userData.xrInput = event.data
        controller.userData.xrHand = event.data.handedness
        if (event.data.handedness === 'left') r.walkVelocity = { ...VR_WALK_STILL }
        r.input.sourceChanged(event.data.handedness)
        vrLog('controller-connected', { hand: event.data.handedness, profiles: event.data.profiles,
          gamepad: Boolean(event.data.gamepad), mapping: event.data.gamepad?.mapping, buttons: event.data.gamepad?.buttons.length })
      }
      const disconnected = () => {
        if (r.grab.owns(controller)) r.grab.cancel()
        if (r.wand.owns(controller)) r.wand.finish()
        // The controller gone (or its input source removed) with the trigger held: no selectend will come.
        if (controller.userData.xrGunFiring) stopVrGunFire([controller])
        const hand = (controller.userData.xrInput as XRInputSource | undefined)?.handedness || controller.userData.xrHand || 'none'
        vrLog('controller-disconnected', { hand })
        if (hand === 'left') {
          r.walkVelocity = { ...VR_WALK_STILL }
          keepVoice('controller-disconnected')
        }
        if (r.threadCapture?.controller === controller) r.threadCapture = null
        delete controller.userData.xrSelectPress
        delete controller.userData.xrUiHeld
        delete controller.userData.xrInput
        r.input.sourceChanged(hand)
      }
      const onSelect = () => {
        if (r.wormhole) return
        const source = controller.userData.xrInput as XRInputSource | undefined
        const press = controller.userData.xrSelectPress as { surface: string; view: string; epoch: number; take: number; panel: boolean; key?: string; world?: string | null } | undefined
        delete controller.userData.xrSelectPress
        if (!source || !r.input.selectAllowed(source.handedness)) {
          vrLog('select-without-current-press', { hand: source?.handedness || 'none', ...r.input.snapshot() }); return
        }
        // A release can arrive after the other hand started, sent or stopped a recording.
        // A world press needs the same fence as a panel press, even if it missed every surface.
        if (!press || press.take !== r.voiceToken || r.grab.active) return
        const pressed = press.panel ? press : null
        const target = panelButton(controller)
        if (pressed || target) {
          const sameButton = Boolean(pressed && target?.button && pressed.epoch === r.surfaceEpoch && pressed.surface === r.surface && pressed.view === r.menuView && pressed.key === target.button.key)
          // A trigger that leaves that row, or the plate, still arms the spell it went down on.
          // A release on a different button stays a cancel, and a missing row does not fall through to a world cast.
          const slippedSpell = !sameButton && pressed && !target?.button && pressed.epoch === r.surfaceEpoch && pressed.surface === r.surface && pressed.view === r.menuView && pressed.key?.startsWith('spells:spell:')
          if (sameButton) target?.button?.action()
          else if (slippedSpell) {
            const held = r.buttons.find(b => b.key === pressed.key)
            if (held) held.action()
            else vrLog('panel-press-cancelled', { hand: source.handedness, from: pressed.key, to: target?.button?.key })
          } else vrLog('panel-press-cancelled', { hand: source.handedness, from: pressed?.key, to: target?.button?.key })
          return
        }
        // A press that went down on a floating world button (VR media -5s / Play / +15s) stays that button's:
        // it runs if the ray is still on it, and never becomes a teleport, a cast or a pick (lib/vr/vr-world-buttons.ts).
        if (press.world) {
          const ran = press.epoch === r.surfaceEpoch && releaseVrWorldPress(controller, press.world)
          vrLog('world-button', { key: press.world, ran })
          return
        }
        if (press.epoch !== r.surfaceEpoch) return
        if (source?.handedness === 'left') {
          teleport(controller)
        }
        else if (source?.handedness === 'right') select(controller)
      }
      // Left grip is sampled alongside movement. Neither squeeze controls the microphone.
      const logged = (['selectstart', 'selectend', 'select', 'squeezestart', 'squeezeend', 'squeeze'] as const).map(type => {
        const handler = () => {
          const hand = controller.userData.xrHand || 'none'
          if (type === 'selectstart') {
            if (r.wormhole || r.grab.active) return
            r.input.armSelect(hand)
            const target = r.input.canInteract ? panelButton(controller) : null
            const drag = target && !target.pill && !target.button && r.panel.visible && r.surface === 'agent' && r.agentView === 'thread' && r.threadBounds
              ? startThreadDrag(r.threadBounds, target.x, target.y) : null
            if (drag && !r.threadCapture) {
              r.threadCapture = { controller, epoch: r.surfaceEpoch, thread: r.shownAgent, take: r.voiceToken, drag }
            }
            controller.userData.xrUiHeld = Boolean(target?.button || drag)
            // A floating world button under the ray (and no panel in front of it) claims the press before any world action.
            const world = !target && r.input.canInteract ? claimVrWorldPress(controller) : null
            if (world) vrLog('world-button-claim', { key: world })
            controller.userData.xrSelectPress = {
              surface: r.surface, view: r.menuView, epoch: r.surfaceEpoch,
              take: r.voiceToken, panel: !!target, key: target?.button?.key, world,
            }
            if (target?.pill) {
              r.recPressed = (target.button?.id as VrRecPillHitId) || null; drawPill()
            } else if (r.input.canInteract && r.panel.visible) {
              r.pressed = target?.button?.id || null; r.railPressed = target?.button?.railId || null; draw()
            }
            // Hold tools claim their own press away from the menu. A paint release never triggers world Select.
            if (hand === 'right' && !target && !world && r.input.canInteract && useOasisStore.getState().selectedSpellId === 'brush-wand') {
              // Hit-test this press even between frames. Leave the token for Select
              // when the user points at an agent while recording.
              if (r.recording && !hosted) {
                setRay(controller)
                if (aimedAgentHit()) return
              }
              delete controller.userData.xrSelectPress
              if (!r.panel.visible && controller.visible && r.lastPose) r.wand.begin(controller, r.worldId)
            }
            const weapon = useOasisStore.getState().selectedSpellId
            if (hand === 'right' && !target && !world && r.input.canInteract && (weapon === 'machine-gun' || weapon === 'lightning-bolt')) {
              if (!gunRay(controller, weapon)) return
              setVrGunRay(() => {
                // Check at the actual round as well as in the earlier XR frame.
                const live = gunRay(controller, weapon)
                if (!live) stopVrGunFire([controller])
                return live
              })
              controller.userData.xrGunFiring = true
              if (hosted && r.hint.noteShot()) r.hintCard.visible = false
              controller.userData.xrLightning = weapon === 'lightning-bolt'
              if (controller.userData.xrLightning) window.dispatchEvent(new CustomEvent('oasis:lightning-trigger', { detail: { down: true, vr: true } }))
              else window.dispatchEvent(new CustomEvent('oasis:machine-gun-trigger', { detail: { down: true } }))
            }
          }
          if (type === 'selectend' || type === 'select') {
            if (r.wand.owns(controller)) {
              if (r.input.canInteract && controller.visible) r.wand.sample(controller, true)
              r.wand.finish()
            }
            delete controller.userData.xrUiHeld
            // Some XR runtimes send select first. Sample once on either release order, including a fast flick between frames.
            if (r.threadCapture?.controller === controller) {
              dragThread(controller, panelButton(controller))
              r.threadCapture = null
              if (r.panel.visible && r.paintedScroll !== r.scroll) draw()
            }
          }
          if (type === 'selectend' && controller.userData.xrGunFiring) stopVrGunFire([controller])
          if (type === 'selectend' && (r.pressed || r.railPressed)) { r.pressed = null; r.railPressed = null; draw() }
          if (type === 'selectend' && r.recPressed) { r.recPressed = null; drawPill() }
          vrLog('controller-event', { type, hand, ...r.input.snapshot() })
        }
        controller.addEventListener(type, handler)
        return () => controller.removeEventListener(type, handler)
      })
      controller.addEventListener('connected', connected)
      controller.addEventListener('disconnected', disconnected)
      controller.addEventListener('select', onSelect)
      return () => {
        logged.forEach(off => off())
        controller.removeEventListener('connected', connected); controller.removeEventListener('disconnected', disconnected)
        controller.removeEventListener('select', onSelect)
      }
    })
    const onStart = () => {
      vrLog('sessionstart', { ...vrPageContext(getCanvas().frameloop), presenting: gl.xr.isPresenting })
      vrLogFlush()
      r.entryFrames = 0
      if (!hosted) void loadPlayerSpeedStat().catch(() => {})
      startFrameWatch()
      const pose = getPlayerAvatarPose()
      r.worldId = currentWorldId()
      r.lastPose = null
      saved = { parent: camera.parent, position: camera.position.clone(), quaternion: camera.quaternion.clone(), near: camera.near,
        far: camera.far, fov: camera.fov, zoom: camera.zoom, aspect: camera.aspect }
      leaveVillageFocus()
      // A desktop book or menu left open keeps a UI layer, and then no headset cast lands.
      // Pop each id once. The last real pop already leaves ui-focused. Return only when that did not happen
      // (agent-focus never auto-returns, and a mock pop that leaves the state stuck).
      const desktopInput = () => useInputManager.getState() as {
        inputState?: string
        _uiLayerStack?: readonly string[]
        popUILayer?: (id: string) => void
        returnToPrevious?: () => void
      }
      const beforeLayers = desktopInput()
      const openLayers = beforeLayers._uiLayerStack ? [...beforeLayers._uiLayerStack] : []
      if (typeof beforeLayers.popUILayer === 'function') {
        for (const id of openLayers) beforeLayers.popUILayer(id)
      }
      const afterLayers = desktopInput()
      const layersLeft = afterLayers._uiLayerStack?.length ?? 0
      const focusStuck = afterLayers.inputState === 'ui-focused' || afterLayers.inputState === 'agent-focus'
      if (layersLeft === 0 && focusStuck && typeof afterLayers.returnToPrevious === 'function') afterLayers.returnToPrevious()
      const store = useOasisStore.getState()
      if (store.focusedAgentWindowId) store.focusAgentWindow(null)
      if (store.focusedImageId) store.focusImage(null)
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      useInputManager.getState().releasePointerLock()
      vrLog('start-focus-released')
      r.rig.position.set(pose?.position[0] ?? camera.position.x, 0, pose?.position[2] ?? camera.position.z)
      const entryGroundY = groundAt(r.rig.position.x, r.rig.position.z)
      const entryPoseY = pose && Number.isFinite(pose.position[1]) ? pose.position[1] : null
      const entrySolidY = vrFeetOnSpot(playerSolids(), entryPoseY ?? entryGroundY, r.rig.position.x, r.rig.position.z, entryGroundY, true)
      r.verticalSpeed = 0
      r.walkVelocity = { ...VR_WALK_STILL }
      r.arrival.begin(r.rig.position.x, r.rig.position.z)
      r.feetY = entryPoseY !== null ? Math.max(entryPoseY, entrySolidY) : entrySolidY
      r.rig.position.y = r.feetY
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(saved.quaternion)
      r.rig.rotation.order = 'YXZ'
      r.rig.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0)
      r.rig.add(camera); camera.position.set(0, 0, 0); camera.quaternion.identity()
      vrLog('start-camera-attached')
      scene.add(r.hud, r.domTest.mesh, r.hintCard); r.hudState = null
      r.hint.dismiss(); r.hintCard.visible = false
      r.fpsPlate.visible = false; r.fpsText = ''; r.meter.reset()
      r.recPill.visible = false; r.recSig = ''; r.recButtons = []
      camera.near = 0.05; camera.updateProjectionMatrix()
      r.rig.updateMatrixWorld(true)
      for (const controller of r.controllers) delete controller.userData.xrUiHeld
      r.threadCapture = null
      r.input.start(activeSession?.visibilityState || 'visible', { defaultShowFps: !hosted })
      r.handCastPulse = 0
      r.hands.start()
      if (hosted) r.fpsPlate.position.y = vrFpsPlateY(false)
      r.fpsPlate.visible = r.input.showFps
      r.timing = new VrFrameTiming(); r.renderTiming = new VrFrameTiming()
      try { r.gpuTimer = hosted ? null : createVrGpuTimer(gl.getContext()) } catch { r.gpuTimer = null }
      r.lastScroll = 0; r.notice = ''
      r.surface = 'agent'; r.menuView = 'tiles'; ++r.surfaceEpoch; r.hover = null; r.pressed = null
      if (hosted) {
        const hadSpell = Boolean(store.selectedSpellId)
        r.spellPickedBefore = r.spellPickedBefore || readVrSpellPicked() || hadSpell
        if (hadSpell) markVrSpellPicked()
        const entrySpell = vrHostedEntrySpell(store.selectedSpellId, r.spellPickedBefore)
        if (entrySpell && !store.selectedSpellId) {
          store.setSelectedSpellId(entrySpell)
          window.dispatchEvent(new CustomEvent('oasis:cast-spell', { detail: { spellId: entrySpell } }))
        }
        r.hostedEntryPending = true
      } else {
        r.hostedEntryPending = false
      }
      const rates = activeSession as (XRSession & { frameRate?: number; supportedFrameRates?: ArrayLike<number> }) | null
      vrLogNow('session-frame-rate', { frameRate: rates?.frameRate ?? null,
        supportedFrameRates: rates?.supportedFrameRates ? Array.from(rates.supportedFrameRates) : null, scale: r.scale })
      useOasisVR.setState({ active: true, message: 'VR is running. A jumps. Hold left grip to sprint.' })
      vrLog('start-store-active', { active: useOasisVR.getState().active, frameloop: getCanvas().frameloop })
      const state = getCanvas()
      if (state.frameloop !== 'always') state.setFrameloop('always')
      stopFrameBridge?.()
      stopFrameBridge = installVrFrameBridge(gl.xr, getCanvas, advance, error => {
        r.exitReason = 'frame-error'
        r.endMessage = 'VR stopped while drawing the world. The error was saved in the VR log. Try again from Blank Slate.'
        vrLogNow('xr-frame-error', { name: error instanceof Error ? error.name : 'Error', message: error instanceof Error ? error.message : String(error).slice(0, 300) })
        void activeSession?.end().catch(() => {})
      }, current => vrLogOnce('three-xr-frame', { frameloop: current.frameloop, presenting: current.gl.xr.isPresenting }))
      vrLogNow('xr-frame-bridge-installed', { frameloop: getCanvas().frameloop })
      if (activeSession) {
        // One independent callback, no GL work: distinguishes browser frame delivery from the Three/Fiber handoff.
        nativeProbe = activeSession.requestAnimationFrame(() => {
          nativeProbe = null
          vrLogNow('native-xr-frame', { visibility: activeSession?.visibilityState })
        })
      }
      // The first XR frame supplies the real head pose; then place the panel (local) or the hosted first-minute card.
      r.lastDraw = hosted ? 0 : -1
    }
    const onEnd = () => {
      ++tripSequence
      tripOn = false
      tripWorld = null
      if (r.world.loading) r.world = { ...r.world, loading: null }
      mic.reset()
      resetShelf()
      r.grab.cancel()
      r.wand.reset()
      r.walkVelocity = { ...VR_WALK_STILL }
      r.handCastPulse = 0
      r.hands.stop()
      if (r.wandEquipped && useOasisStore.getState().selectedSpellId === 'brush-wand') disarm()
      r.wandEquipped = false
      stopFrameBridge?.(); stopFrameBridge = null
      // Leaving VR with the trigger held: the gun stops (no selectend comes after the session).
      stopVrGunFire(r.controllers)
      if (nativeProbe !== null && activeSession) activeSession.cancelAnimationFrame(nativeProbe)
      nativeProbe = null
      if (tracing) vrLog('sessionend', { reason: r.exitReason || 'runtime-or-user-end', frameloop: getCanvas().frameloop })
      tracing = false
      stopFrameWatch()
      keepVoice('session-end')
      r.threadCapture = null
      // A sound or video must not play on in the desktop page after the headset comes off (OasisVR stays mounted).
      files.reset()
      r.input.setVisibility('hidden')
      if (!hosted) vrLogEnd(r.exitReason || 'runtime-or-user-end')
      try { r.gpuTimer?.dispose() } catch { /* telemetry must not prevent exit */ }
      r.gpuTimer = null
      activeSession = null
      r.hostedEntryPending = false
      hideHint()
      clearVrDummy()
      r.panel.visible = false
      r.wormhole?.dispose()
      r.wormhole = null
      r.domTest.hide(); scene.remove(r.hud, r.domTest.mesh, r.hintCard); r.hudState = null
      r.fpsPlate.visible = false
      r.recPill.visible = false; r.recSig = ''; r.recButtons = []
      // Hidden bodies come back for the desktop view.
      for (const body of vrBodies(scene)) body.visible = true
      // Effect cleanup also runs on ordinary desktop mounts (React StrictMode / hot reload).
      if (!saved) return
      setPlayerAnimationState('idle')
      // Drop VR focus before restoring desktop cameras and input state.
      useOasisStore.getState().agentEngineDispatch({ type: 'focus', agentId: null })
      r.rig.remove(camera); (saved.parent || scene).add(camera)
      camera.position.copy(saved.position); camera.quaternion.copy(saved.quaternion)
      camera.near = saved.near; camera.far = saved.far; camera.fov = saved.fov
      camera.zoom = saved.zoom; camera.aspect = saved.aspect; camera.updateProjectionMatrix()
      saved = null
      // The desktop avatar keeps its own position and only takes a new one through the teleport event.
      // Followers go back to that avatar; the headset stand must not keep winning after the session.
      setTrackedOwnerStand(null)
      setOwnerWalks(false)
      if (r.lastPose && r.worldId === currentWorldId()) {
        requestPlayerAvatarTeleport(r.lastPose)
      }
      r.lastPose = null
      useOasisVR.setState({ active: false, message: r.endMessage || 'VR ended. You can enter again.' })
    }
    const enter = async () => {
      if (!navigator.xr || activeSession) return
      if (!useOasisStore.getState()._worldReady) {
        useOasisVR.setState({ message: 'Wait for the world to finish loading, then try again.' })
        return
      }
      if (['placement', 'paint'].includes(useInputManager.getState().inputState)) {
        useOasisVR.setState({ message: 'Finish or cancel placement or painting before entering VR.' })
        return
      }
      let session: XRSession | null = null
      try {
        if (!hosted) vrLogStart()
        tracing = true; r.exitReason = ''; r.endMessage = ''
        r.scale = vrFramebufferScale(getGraphicsPrefs())
        vrLog('enter-button', { worldId: currentWorldId(), ...vrPageContext(getCanvas().frameloop), scale: r.scale })
        const context = gl.getContext()
        if (!hosted && !isQuestLiteActive()) {
          try {
            const debug = context.getExtension('WEBGL_debug_renderer_info')
            vrLog('context', { contextLost: context.isContextLost(),
              renderer: debug ? String(context.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : 'unavailable' })
          } catch { vrLog('context-details-unavailable') }
        }
        useOasisVR.setState({ message: hosted ? 'Starting VR. Check the headset for any prompt.' :
          'Connecting to the headset. This Link setup has taken about 35 seconds. Please wait for it to finish connecting.' })
        vrLog('request-session-begin')
        vrLogFlush()
        session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] })
        vrLog('request-session-resolved', { visibility: session.visibilityState })
        if (disposed) { await session.end(); return }
        activeSession = session
        session.addEventListener('visibilitychange', () => {
          if (disposed || session !== activeSession) return
          vrLog('session-visibility', { visibility: session?.visibilityState || 'ended' })
          if (r.input.setVisibility(session?.visibilityState || 'hidden')) {
            r.walkVelocity = { ...VR_WALK_STILL }
            if (session?.visibilityState !== 'visible') {
              setOwnerWalks(false)
              setPlayerAnimationState('idle')
              for (const controller of r.controllers) {
                delete controller.userData.xrUiHeld
                delete controller.userData.xrSelectPress
              }
              confirmDiscard = null
              r.pressed = null; r.recPressed = null; r.railPressed = null
              r.threadCapture = null
              r.grab.cancel()
              r.wand.finish()
              releaseSpellMics()
              keepVoice('xr-focus-lost'); stopVrGunFire(r.controllers)
            }
            else if (r.panel.visible) r.lastDraw = -1
            draw()
          }
        })
        session.addEventListener('inputsourceschange', event => {
          if (disposed || session !== activeSession) return
          vrLog('input-sources-change', { added: Array.from(event.added).map(source => source.handedness),
            removed: Array.from(event.removed).map(source => source.handedness) })
          r.threadCapture = null
          for (const controller of r.controllers) delete controller.userData.xrUiHeld
          if (Array.from(event.removed).some(source => source.handedness === 'right')) { r.grab.cancel(); r.wand.finish() }
          r.walkVelocity = { ...VR_WALK_STILL }
          r.input.reset('input-sources-change')
          if (Array.from(event.removed).some(source => source.handedness === 'left')) keepVoice('input-source-removed')
        })
        // The headset shows its own waiting room until the first frame. Ready the shaders now, with this page still
        // running: made inside the first frame they froze page and headset together (Oasis Dusk, 27 Dec).
        let ended = false
        session.addEventListener('end', () => { ended = true })
        useOasisVR.setState({ message: 'Getting this world ready for the headset…' })
        vrLogNow('shaders-begin')
        // The effects' buffer holds tone mapping off while it is up; leaving it for the headset brings the Canvas's back.
        const tone = gl.toneMapping === THREE.NoToneMapping ? THREE.ACESFilmicToneMapping : gl.toneMapping
        const readied = await precompileForHeadset(tone, () => ended || disposed)
        vrLogNow('shaders-ready', { objects: readied, ended })
        if (disposed || ended) {
          activeSession = null
          tracing = false
          if (!hosted) vrLogEnd('ended-before-start')
          if (!ended) await session.end()
          if (!disposed) useOasisVR.setState({ message: 'VR ended. You can enter again.' })
          return
        }
        gl.xr.setReferenceSpaceType('local-floor')
        gl.xr.enabled = true
        gl.xr.setFramebufferScaleFactor(r.scale)
        if (typeof gl.xr.setFoveation === 'function') gl.xr.setFoveation(1)
        vrLog('renderer-set-session-begin', { frameloop: getCanvas().frameloop })
        vrLogFlush()
        // Three awaits this native GPU/context migration before it creates the XR layer. Log that boundary
        // separately: even Blank Slate hung on the first attempt, so shader count alone cannot explain it.
        const compatible = context.makeXRCompatible
        let wrapped: typeof compatible | null = null
        try {
          if (compatible) {
            wrapped = function () {
              vrLog('make-xr-compatible-begin'); vrLogFlush()
              return compatible.call(context).then(() => { vrLog('make-xr-compatible-resolved'); vrLogFlush() }, error => {
                vrLog('make-xr-compatible-error', { message: String(error).slice(0, 300) }); vrLogFlush()
                throw error
              })
            }
            try { context.makeXRCompatible = wrapped } catch { wrapped = null }
          }
          const baseLayer = /Windows/i.test(navigator.userAgent)
          vrLogNow('layer-compatibility', { baseLayer, scope: 'Windows desktop', reason: 'native XR frames absent with projection layer' })
          await withVrBaseLayer(session, baseLayer, () => {
            const started = gl.xr.setSession(session)
            vrAnnounceInputSources(session!)
            return started
          })
          const reference = gl.xr.getReferenceSpace()
          reference?.addEventListener('reset', () => {
            if (disposed || session !== activeSession) return
            r.threadCapture = null
            for (const controller of r.controllers) delete controller.userData.xrUiHeld
            stopVrGunFire(r.controllers)
            r.grab.cancel()
            r.wand.finish()
            releaseSpellMics()
            r.walkVelocity = { ...VR_WALK_STILL }
            r.input.reset('reference-space-reset')
            keepVoice('reference-space-reset')
            if (r.panel.visible) r.lastDraw = -1
            vrLogNow('reference-space-reset', { x: r.head.x, y: r.head.y, z: r.head.z })
          })
        } finally {
          if (wrapped && context.makeXRCompatible === wrapped) context.makeXRCompatible = compatible
        }
        vrLog('renderer-set-session-resolved', { frameloop: getCanvas().frameloop, presenting: gl.xr.isPresenting,
          layer: gl.xr.getBaseLayer()?.constructor.name, enabledFeatures: session.enabledFeatures })
        vrLogFlush()
        const listener = camera.children.find(c => c.type === 'AudioListener') as THREE.AudioListener | undefined
        if (listener?.context.state === 'suspended') void listener.context.resume().catch(() => {})
      } catch (error) {
        vrLog('entry-error', { name: error instanceof Error ? error.name : 'Error', message: error instanceof Error ? error.message : String(error).slice(0, 300) }); r.exitReason = 'entry-error'
        if (!hosted) vrLogEnd('entry-error')
        if (session) { try { await session.end() } catch { /* already ended */ } }
        activeSession = null
        tracing = false
        stopFrameWatch()
        if (!disposed) useOasisVR.setState({ message: vrFailureMessage(error, false, { hosted }) })
      }
    }
    gl.xr.addEventListener('sessionstart', onStart)
    gl.xr.addEventListener('sessionend', onEnd)
    r.controllers.forEach((controller, i) => { controller.add(r.rays[i]); r.rig.add(controller) })
    scene.add(r.rig, r.panel)
    let checkingSupport = false
    const check = async () => {
      if (disposed || activeSession || checkingSupport) return
      checkingSupport = true
      useOasisVR.setState({ checking: true, message: 'Checking for a VR headset…' })
      const result = await checkVRSupport({
        secure: window.isSecureContext, xr: navigator.xr, userAgent: navigator.userAgent,
        mobile: isProbablyMobileDevice(), hosted,
      })
      checkingSupport = false
      if (!disposed) useOasisVR.setState({ ...result, checking: false })
    }
    const exit = async () => {
      if (!activeSession) return
      r.exitReason = 'desktop-exit'
      try { await activeSession.end() } catch { /* already ending */ }
    }
    useOasisVR.setState({ enter, exit, check })
    if (!useOasisVR.getState().available) void check()
    const unregisterPortalTravel = registerVrPortalTravel({
      readPose: readPortalPose,
      go: (id, resolveArrival) => { void goWorld(id, resolveArrival) },
    })
    return () => {
      unregisterPortalTravel()
      stopUpdateWatch()
      stopWorldWatch()
      if (agentsRedraw) clearTimeout(agentsRedraw)
      disposed = true
      files.reset()
      r.exitReason = 'component-cleanup'
      if (activeSession) void activeSession.end().catch(() => {})
      onEnd()
      watching = false
      if (scene.onBeforeRender === before) scene.onBeforeRender = renderBefore
      if (scene.onAfterRender === after) scene.onAfterRender = renderAfter
      controllerCleanups.forEach(off => off())
      gl.xr.removeEventListener('sessionstart', onStart); gl.xr.removeEventListener('sessionend', onEnd)
      scene.remove(r.rig, r.panel)
      useOasisVR.setState({ enter: null, exit: null, check: null, available: false })
      actions.current = null
    }
  }, [gl, camera, scene, runtime, headPose, publishTrackedPose, hosted, getCanvas])

  // Earliest callback: distinguishes no XR driver, tracking loss, a later callback failure and a stalled render.
  useFrame(state => {
    if (!gl.xr.isPresenting || hosted) return
    runtime.timing.begin(performance.now())
    try { runtime.gpuTimer?.begin() } catch { runtime.gpuTimer = null }
    vrLogOnce('first-xr-callback', { frameloop: state.frameloop, presenting: true, priority: state.internal.priority })
    if (++runtime.entryFrames <= 5) vrLogNow(`XR frame ${runtime.entryFrames}`, { ...vrPageContext(state.frameloop), priority: state.internal.priority })
    vrLogFrame()
  }, -1000)

  // Follow the head's position exactly and ease yaw and pitch outside the gaze dead zone.
  const followHud = (delta: number) => {
    const r = runtime
    const g = r.hudGaze.set(0, 0, -1).applyQuaternion(r.headQuaternion)
    const yaw = Math.atan2(-g.x, -g.z), pitch = Math.asin(Math.max(-1, Math.min(1, g.y)))
    r.hudState = r.hudState ? stepHudFollow(r.hudState, yaw, pitch, delta) : hudStart(yaw, pitch)
    r.hud.position.copy(r.head)
    r.hud.rotation.set(r.hudState.pitch, r.hudState.yaw, 0, 'YXZ')
    r.hud.updateMatrixWorld(true)
  }

  // Before the ordinary scene callbacks; desktop camera writers yield while gl.xr.isPresenting.
  useFrame((state, delta, frame) => {
    if (!gl.xr.isPresenting) return
    const r = runtime
    const referenceSpace = gl.xr.getReferenceSpace()
    // Lost tracking can leave the XR camera's last matrix in place, including across sessions.
    const tracked = Boolean(referenceSpace && frame?.getViewerPose(referenceSpace))
    r.wand.tip.visible = false
    if (r.input.setTracked(tracked)) {
      if (!tracked) {
        r.walkVelocity = { ...VR_WALK_STILL }
        for (const controller of r.controllers) delete controller.userData.xrUiHeld
        r.threadCapture = null
        stopVrGunFire(r.controllers)
        r.grab.cancel()
        r.wand.finish()
        actions.current?.releaseSpellMics()
        actions.current?.keepVoice('tracking-lost')
      }
      if (r.panel.visible) actions.current?.draw()
    }
    if (!tracked) {
      for (const hu of r.handUpdates) hu.visible = false
      r.hands.update(r.handUpdates, delta)
      setOwnerWalks(false); setPlayerAnimationState('idle'); return
    }
    vrLogOnce('first-tracked-frame')
    vrLogOnce('head-pose-begin')
    headPose()
    vrLogOnce('head-pose-end', { x: r.head.x, y: r.head.y, z: r.head.z })
    if (r.wormhole) {
      r.walkVelocity = { ...VR_WALK_STILL }
      if (r.wormhole.frame(delta)) {
        setOwnerWalks(false)
        setPlayerAnimationState('idle')
        followHud(delta)
        for (const [index, controller] of r.controllers.entries()) {
          r.rays[index].visible = false
          const hu = r.handUpdates[index]
          hu.visible = false
          const source = controller.userData.xrInput as XRInputSource | undefined
          if (source?.gamepad) r.input.buttons(source.handedness, source.gamepad.buttons)
        }
        r.hands.update(r.handUpdates, delta)
        return
      }
      r.wormhole = null
    }
    const yaw = Math.atan2(-r.forward.x, -r.forward.z)
    r.pointed = null
    let pointingAtUi = false
    if (r.panel.visible) {
      r.panel.getWorldDirection(r.panelNormal)
      if (!vrPanelCanInteract(r.panelOffset.copy(r.head).sub(r.panel.position).dot(r.panelNormal))) {
        r.threadCapture = null
        actions.current?.closePanel()
        vrLog('panel-hidden-near-head', { ...r.input.snapshot() })
      }
    }
    let dx = 0, dz = 0, hasLeft = false, wantsJump = false
    let running = false, walked = false
    let menuHover: PanelButtonId | null = null
    let railHover: VrRailId | null = null
    let pillHover: VrRecPillHitId | null = null
    r.handCastPulse = Math.max(0, r.handCastPulse - delta * 2.8)
    const handStore = useOasisStore.getState()
    const handSpellId = handStore.selectedSpellId
    const handWandColor = handStore.paintBrushSettings?.color ?? '#38bdf8'
    const isCombatSpell = handSpellId === 'firebolt' || handSpellId === 'ice-bolt' || handSpellId === 'lightning-bolt' || handSpellId === 'machine-gun'
    for (const [controllerIndex, controller] of r.controllers.entries()) {
      const hu = r.handUpdates[controllerIndex]
      hu.hand = null
      hu.visible = false
      hu.spellId = handSpellId
      hu.wandColor = handWandColor
      hu.pose.trigger = 0; hu.pose.grip = 0; hu.pose.pointing = false; hu.pose.casting = false
      hu.pose.fireGlow = 0; hu.pose.wandEquipped = false; hu.pose.grabbing = false
      const previousSource = controller.userData.xrInput as XRInputSource | undefined
      const source = vrCurrentSource(previousSource, controller.userData.xrHand, controllerIndex, gl.xr.getSession()?.inputSources ?? [])
      if (r.grab.owns(controller) && (source !== previousSource || !source?.gamepad || !controller.visible ||
          !r.input.canInteract || r.panel.visible)) r.grab.cancel()
      if (r.wand.owns(controller) && (source !== previousSource || !controller.visible || !r.input.canInteract || r.panel.visible)) r.wand.finish()
      if (controller.userData.xrGunFiring && (source !== previousSource || !controller.visible || !r.input.canInteract)) stopVrGunFire([controller])
      if (source !== previousSource) {
        if (r.threadCapture?.controller === controller) r.threadCapture = null
        if (previousSource?.handedness === 'left' || source?.handedness === 'left') r.walkVelocity = { ...VR_WALK_STILL }
        if (previousSource?.handedness === 'left') actions.current?.keepVoice('controller-source-changed')
        delete controller.userData.xrUiHeld
        delete controller.userData.xrSelectPress
        controller.userData.xrInput = source
        if (source) controller.userData.xrHand = source.handedness
        r.input.sourceChanged(source?.handedness || controller.userData.xrHand || 'none')
        vrLog('controller-rebound', { hand: source?.handedness || controller.userData.xrHand || 'none', connected: Boolean(source) })
      }
      r.rays[controllerIndex].visible = Boolean(source && r.input.canInteract)
      if (source?.handedness === 'left' && (!r.panel.visible || r.surface !== 'menu')) {
        r.rays[controllerIndex].scale.z = VR_TELEPORT_MAX_M; r.rays[controllerIndex].material.color.set('#c4b5fd')
      }
      if (!source?.gamepad) continue
      const rising = r.input.buttons(source.handedness, source.gamepad.buttons)
      if (!r.input.canInteract) continue
      if (source.handedness === 'right') {
        if (rising.includes(VR_STICK_CLICK)) actions.current?.disarm(true)
        if (r.rig.rotation.order !== 'YXZ') r.rig.rotation.order = 'YXZ'
        // A mostly horizontal push turns even if the thumb drifts above the Y deadzone.
        // Leave the near-diagonal band to scrolling so reading never twists the view.
        const axes = source.gamepad.axes
        if (rising.includes(VR_GRIP) && !rising.includes(VR_STICK_CLICK) && controller.visible && !r.panel.visible &&
            r.lastPose && !r.controllers.some(c => c.userData.xrSelectPress || c.userData.xrUiHeld) &&
            !actions.current?.panelHit(controller)) {
          r.grab.start(state.scene, controller, r.worldId)
        }
        const manipulating = r.grab.step(controller, Boolean(source.gamepad.buttons[VR_GRIP]?.pressed), axes, delta)
        const vertical = manipulating ? 0 : vrScrollAxis(axes)
        const y = Math.abs(vertical) >= 0.8 * Math.abs(vrTurnAxis(axes)) ? vertical : 0
        const threadOpen = r.panel.visible && r.surface === 'agent' && r.agentView === 'thread' &&
          !!r.threadBounds?.thread && !r.threadCapture && r.scrollLimit > 0
        const pagingSpells = r.surface === 'menu' && r.railPage === 'spells' && !r.wandPage &&
          vrStickScrollsPanel(r.panel.visible, y) && r.buttons.some(b => b.id === 'spells-up' || b.id === 'spells-down')
        // The entire scroll deflection owns the stick, including the pause between spell pages.
        const turn = r.input.turnStep(source.gamepad.axes, delta, manipulating || (threadOpen && y !== 0) || pagingSpells)
        if (turn) {
          if (r.input.turnMode === 'snap') r.wand.finish()
          // Turn around the head, not the centre of the user's real room.
          r.origin.copy(r.head).sub(r.rig.position).applyAxisAngle(UP, turn)
          r.rig.position.copy(r.head).sub(r.origin)
          r.rig.rotation.y += turn
          headPose()
          if (r.input.turnMode === 'snap') vrLog('snap-turn', { radians: turn })
        }
        if (threadOpen) {
          if (!r.threadCapture) r.scroll = vrThreadScroll(r.scroll, r.scrollLimit, y, delta)
        } else if (pagingSpells && state.clock.elapsedTime - r.lastScroll > 0.18) {
          r.lastScroll = state.clock.elapsedTime
          actions.current?.scrollSpells(y < 0 ? -1 : 1)
        }
        controller.getWorldPosition(r.origin); controller.getWorldQuaternion(r.quat)
        r.direction.set(0, 0, -1).applyQuaternion(r.quat)
        r.raycaster.set(r.origin, r.direction)
        let nearest = 12
        for (const [id, anchor] of Object.entries(getVillageAnchors())) {
          const live = getVillageStation(id)?.anchor || anchor
          if (!vrBodyDrawn(r.head.x, r.head.z, live[0], live[2], r.head.y - live[1])) continue
          r.sphere.center.set(live[0], live[1] + 1.2, live[2])
          if (r.raycaster.ray.intersectSphere(r.sphere, r.hit)) {
            const distance = r.origin.distanceTo(r.hit)
            if (controller.visible && distance < nearest) { nearest = distance; r.pointed = id }
          }
        }
        if (controller.userData.xrGunFiring && (r.panel.visible || (r.recording && r.pointed) ||
            actions.current?.panelHit(controller) || vrWorldButtonUnder(controller))) stopVrGunFire([controller])
        const ray = r.rays[r.controllers.indexOf(controller)]
        ray.scale.z = nearest
        ray.material.color.set(r.pointed ? '#fcd34d' : '#67e8f9')
        if (r.grab.owns(controller)) {
          r.pointed = null
          ray.scale.z = r.grab.distance
          ray.material.color.set('#65f5ac')
        }
        const store = useOasisStore.getState()
        // Once ink starts, crossing an agent continues the stroke until release.
        const goldAgent = r.recording && !hosted && r.pointed && !r.wand.owns(controller)
        if (!goldAgent && !r.panel.visible && controller.visible && store.selectedSpellId === 'brush-wand' &&
            r.worldId && r.worldId === vrEditWorld(store)) {
          r.wand.showTip(controller)
          r.wand.sample(controller)
          ray.scale.z = VR_WAND_REACH
          ray.material.color.copy(r.wand.tip.material.color)
        } else if (r.wand.owns(controller)) r.wand.finish()
      } else if (source.handedness === 'left' && r.input.canWalk) {
        const [x, y] = vrStick(source.gamepad.axes)
        running = r.input.runStep(rising.includes(VR_STICK_CLICK), x !== 0 || y !== 0,
          Boolean(source.gamepad.buttons[VR_GRIP]?.pressed))
        hasLeft = true
        const me = getLocalSessionId()
        const metres = locomotionSpeed(running ? playerSprintSpeed() : VR_WALK_SPEED, false, Boolean(me) && iceChillActive(me))
        const ramped = vrWalkRampStep(r.walkVelocity, x, y, yaw, delta, metres)
        r.walkVelocity = ramped.velocity
        dx = ramped.dx
        dz = ramped.dz
      }
      if (r.panel.visible || r.recPill.visible) {
        const hit = actions.current?.panelHit(controller)
        const dragging = r.threadCapture?.controller === controller
        if (source.handedness === 'right') pointingAtUi = Boolean(hit || dragging)
        if (dragging) actions.current?.dragThread(controller, hit ?? null)
        const button = dragging ? undefined : hit?.button
        if (button?.pill) {
          if (source.handedness === 'right' || !pillHover) pillHover = button.id as VrRecPillHitId
        } else if (button && (source.handedness === 'right' || (!menuHover && !railHover))) {
          menuHover = button.id || null; railHover = button.railId || null
        }
        // Preserve a gold station ray when the controller misses every visible surface.
        if (hit) {
          const ray = r.rays[controllerIndex]
          ray.scale.z = hit.distance
          ray.material.color.set(button ? '#fcd34d' : source.handedness === 'left' ? '#c4b5fd' : '#67e8f9')
        }
      }
      if (vrMenuShortcut(source, rising)) actions.current?.toggleMenu()
      for (const index of rising) {
        const intent = vrFaceAction(source.handedness, index, { recording: !!r.recording, menuOpen: r.panel.visible })
        if (intent === 'next') actions.current?.next()
        if (intent === 'back') actions.current?.back()
        if (intent === 'jump') wantsJump = true
      }
      if (source.handedness === 'left' || source.handedness === 'right') {
        const btns = source.gamepad.buttons
        const trigBtn = btns[0]
        const gripBtn = btns[VR_GRIP]
        const isRight = source.handedness === 'right'
        hu.hand = source.handedness
        hu.visible = Boolean(controller.visible && r.input.canInteract)
        hu.pose.trigger = trigBtn ? (typeof trigBtn.value === 'number' && trigBtn.value > 0 ? trigBtn.value : (trigBtn.pressed ? 1 : 0)) : 0
        hu.pose.grip = gripBtn ? (typeof gripBtn.value === 'number' && gripBtn.value > 0 ? gripBtn.value : (gripBtn.pressed ? 1 : 0)) : 0
        hu.pose.grabbing = r.grab.owns(controller)
        hu.pose.wandEquipped = isRight && r.wand.tip.visible
        hu.pose.casting = isRight && isCombatSpell && !r.panel.visible && !hu.pose.wandEquipped
        hu.pose.fireGlow = isRight && hu.pose.casting ? Math.max(r.handCastPulse, controller.userData.xrGunFiring ? 1 : 0) : 0
        hu.pose.pointing = Boolean(
          (r.panel.visible || r.recPill.visible)
          || (isRight && r.pointed)
        )
      }
    }
    r.hands.update(r.handUpdates, delta)
    if (!r.input.canWalk || !hasLeft) r.walkVelocity = { ...VR_WALK_STILL }
    // Step exactly once, in either controller order and even with just the right hand.
    if (r.input.canWalk && (hasLeft || wantsJump || r.verticalSpeed !== 0 || r.arrival.waiting)) {
      const solids = playerSolids()
      if (!Number.isFinite(r.feetY)) r.feetY = groundAt(r.head.x, r.head.z)
      const step = vrStepAgainstSolids(solids, r.head.x, r.head.z, r.head.x + dx, r.head.z + dz, r.feetY)
      const movedX = step.x - r.head.x
      const movedZ = step.z - r.head.z
      if (dx !== 0 && Math.abs(movedX) < 1e-6) r.walkVelocity = { ...r.walkVelocity, vx: 0 }
      if (dz !== 0 && Math.abs(movedZ) < 1e-6) r.walkVelocity = { ...r.walkVelocity, vz: 0 }
      if (r.walkVelocity.vx === 0 && r.walkVelocity.vz === 0) r.walkVelocity = { ...VR_WALK_STILL }
      const floor = r.arrival.floor(solids, step.x, step.z, step.sweepY, groundAt(step.x, step.z), r.verticalSpeed)
      const jump = wantsJump && !r.controllers.some(c => c.userData.xrUiHeld)
      const { body, tookOff } = bodyStep({ y: r.feetY, vy: r.verticalSpeed }, floor, delta, jump)
      r.jumping = body.vy !== 0 && (tookOff || r.jumping)
      const me = getLocalSessionId()
      if (me && fellOutOfChill(body.vy !== 0 || body.y > floor + 1e-4, r.jumping, body.vy)) endIceChill(me)
      const rigY = placeHeadAt(body.y)
      r.feetY = body.y
      r.verticalSpeed = body.vy
      walked = (dx !== 0 || dz !== 0) && (movedX !== 0 || movedZ !== 0)
      if (hosted && walked && r.hint.visible && r.hint.noteStep(Math.hypot(movedX, movedZ))) {
        r.hintCard.visible = false
      }
      r.rig.position.x += movedX
      r.rig.position.z += movedZ
      r.rig.position.y = rigY
      headPose()
      if (tookOff) window.dispatchEvent(new Event('oasis:player-jump'))
    }
    // PlayerAvatar yields to XR. Publish the stick's actual walk or sprint, including a momentary grip.
    setPlayerAnimationState(walked ? (running ? 'sprint' : 'walk') : 'idle')
    setOwnerWalks(dx !== 0 || dz !== 0)
    if (r.panel.visible && (menuHover !== r.hover || railHover !== r.railHover)) {
      r.hover = menuHover; r.railHover = railHover; actions.current?.draw()
    }
    r.recHover = pillHover
    actions.current?.drawPill()
    if (r.vrPlacedDummy && currentWorldId() !== r.vrDummyWorldId) {
      resetFirstMinute(); r.vrPlacedDummy = false; r.vrDummyWorldId = null
    }
    if (hosted && r.hintCard.visible && r.vrHintWorldId !== null && currentWorldId() !== r.vrHintWorldId) {
      r.hint.dismiss(); r.hintCard.visible = false; r.vrHintWorldId = null
    }
    if (hosted && r.hostedEntryPending) actions.current?.startHostedEntry()
    if (r.lastDraw === -1) { actions.current?.reopen(); r.lastDraw = state.clock.elapsedTime }
    else if (r.panel.visible && r.surface === 'agent') {
      // Integrate every XR frame, but bound large texture uploads while the text moves.
      const period = r.paintedScroll !== r.scroll ? 1 / 30 : 0.25
      if (state.clock.elapsedTime - r.lastDraw >= period) { actions.current?.draw(); r.lastDraw = state.clock.elapsedTime }
    }
    headPose()
    followHud(delta)
    r.domTest.suppress(r.panel.visible)
    r.domTest.paint(state.clock.elapsedTime)
    // Upload a new texture only when the rounded reading changes.
    r.meter.frame(delta)
    if (hosted) r.fpsPlate.position.y = vrFpsPlateY(r.panel.visible)
    const fpsLine = r.input.showFps ? r.meter.line() : ''
    if (fpsLine !== r.fpsText) {
      r.fpsText = fpsLine
      if (fpsLine) {
        const ctx = r.fpsCanvas.getContext('2d')
        if (ctx) {
          ctx.clearRect(0, 0, r.fpsCanvas.width, r.fpsCanvas.height)
          ctx.fillStyle = 'rgba(2, 6, 23, 0.78)'; ctx.fillRect(0, 0, r.fpsCanvas.width, r.fpsCanvas.height)
          ctx.fillStyle = vrFpsColor(r.meter.fps()); ctx.font = 'bold 46px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
          ctx.fillText(fpsLine, r.fpsCanvas.width / 2, r.fpsCanvas.height / 2)
          r.fpsTexture.needsUpdate = true
        }
      }
      r.fpsPlate.visible = Boolean(fpsLine)
    }
    // Head gaze and the gold selection ray stop their own targets. Neither steers the formation.
    const attending = r.input.canInteract
    const gaze = r.gazeRay
    gaze.origin.copy(r.head)
    gaze.direction.set(0, 0, -1).applyQuaternion(r.headQuaternion)
    let looking: string | null = null
    let nearest = Infinity
    if (r.panel.visible) {
      r.raycaster.set(gaze.origin, gaze.direction)
      nearest = (r.raycaster.intersectObject(r.panel, false)[0]?.distance ?? Infinity) ** 2
    }
    for (const body of vrBodies(scene)) {
      const id = body.userData.oasisVillageAgentId
      const feet = getVillageStation(id)?.anchor
      if (!feet) { body.visible = true; continue }
      body.visible = vrBodyDrawn(r.head.x, r.head.z, feet[0], feet[2], r.head.y - feet[1])
      if (!attending || !body.visible || Math.hypot(feet[0] - r.head.x, feet[2] - r.head.z) > FOLLOW.lookReach) continue
      r.gazeSphere.center.set(feet[0], feet[1] + 1.35, feet[2])
      if (!gaze.intersectSphere(r.gazeSphere, r.hit)) continue
      const d = r.head.distanceToSquared(r.hit)
      if (d < nearest) { nearest = d; looking = id }
    }
    publishTrackedPose(looking, attending && !pointingAtUi ? r.pointed : null)
    r.snapshotCamera.position.copy(r.head); r.snapshotCamera.quaternion.copy(r.headQuaternion)
    setCameraSnapshot(r.snapshotCamera)
    vrLogOnce('vr-callback-end')
  }, -0.5)

  useEffect(() => () => {
    runtime.panel.geometry.dispose(); runtime.panel.material.dispose(); runtime.texture.dispose(); runtime.agentTexture.dispose()
    runtime.rail.geometry.dispose(); runtime.rail.material.dispose(); runtime.railTexture.dispose()
    runtime.recPill.geometry.dispose(); runtime.recPill.material.dispose(); runtime.recTexture.dispose()
    runtime.domTest.dispose()
    runtime.hintCard.geometry.dispose(); runtime.hintCard.material.dispose(); runtime.hintTexture.dispose()
    runtime.fpsPlate.geometry.dispose(); runtime.fpsPlate.material.dispose(); runtime.fpsTexture.dispose()
    runtime.wand.dispose()
    runtime.hands.dispose()
    runtime.rays.forEach((ray, i) => { runtime.controllers[i].remove(ray); ray.geometry.dispose(); ray.material.dispose() })
  }, [runtime])
  return null
}
