'use client'

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// PLAYER AVATAR — YOUR body in the Oasis
// ─═̷─═̷─ॐ─═̷─═̷─ Not a world object. Not deletable. YOU. ─═̷─═̷─ॐ─═̷─═̷─
//
// Three modes:
//   orbit:       decorative, stands idle at last position (visible but passive)
//   fps:         hidden (you ARE the camera, no body to see)
//   third-person: WASD moves avatar, camera orbits behind, mouse controls direction
//
// Uses same VRM loading + Mixamo retargeting pipeline as VRMCatalogRenderer.
// NOT stored in world data — per-user, ephemeral, always present.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { useCallback, useRef, useEffect, useState, useContext, useMemo, useSyncExternalStore, type MutableRefObject } from 'react'
import { geometryVersion, groundHeightAt, groundUnder, guardStep, openFloorKey } from '../../lib/forge/ground-guard'
import { groundingStep, lowestSole, MAX_SHIFT, measureSoleRest, type SoleRest } from '../../lib/forge/feet-on-ground'
import { sitShiftStep } from '../../lib/village/seat-fit'
import { setOwnerWalks } from '../../lib/village/owner-stand'
import { OWN_BODY } from '../../lib/village/clear-view'
import { ClearView } from '../village/ClearView'
import { sitFitThisFrame } from '../../lib/village/seat-measure'
import { clamp } from '../../lib/math'
import { isWorldTravelActive } from '../../lib/world-travel-exit'
import { canReturnAfterFall, FallReturn, fallHistoryKey, fallWorldId, guardWalkingEdge, launchFloor, terrainCarries } from '../../lib/forge/fall-return'
import { requestCompanionReturn } from '../../lib/village/travel-companions'
import { useFallCurtain } from './FallCurtain'
import { bodyStep, isAirborne, jumpPressedNow, type Body } from '../../lib/forge/jump'
import { carryJump } from '../../lib/forge/jump-carry'
import { encodePowerjumpAnim, POWERJUMP_HOLD_MS } from '../../lib/forge/powerjump-signal'
import { playSkyLeapLandSound } from '../../lib/forge/sky-leap-sound'
import { useSkyLeap } from './useSkyLeap'
import { followCameraY } from '../../lib/forge/camera-follow-y'
import { followBodyVisualY } from '../../lib/forge/avatar-visual-y'
import { STEP, WalkArrival, floorAt, moveWithSolids, solidsOn } from '../../lib/forge/solids'
import { avatarFrameFor } from '../../lib/forge/panel-height-hold'
import { phoneShoulderShift, phoneShoulderWeight } from '../../lib/forge/phone-camera'
import { followSlideCamera } from '../../lib/slide-walk-camera'
import { usePresentationState } from '../../lib/presentation-mode'
import { followRoomCamera, nearForView, setRoomCutaway } from '../../lib/forge/room-camera'
import { worldSolidIndex } from '../../lib/forge/world-solids'
import { renderedGroundPresetIds } from '../../lib/forge/ground-textures'
import { CraftWalk } from '../../lib/forge/craft-walk'
import { effectiveWorldSceneKey, useCollabSession } from '../../lib/collab/collab-session'
import { bodySolids, withBodySolids } from '../../lib/forge/body-solids'
import { getVillageAnchors, isTypingTarget } from '../village/village-actions'
import { matchesControl } from '../../lib/controls/keybindings'
import { isDragLookOn } from '../../lib/drag-look'
import { isFreeMouseHeld, isFreeMouseTurning } from '../../lib/free-mouse-turn'
import { angleDelta, easeTurn, offScreen, yawToward } from '../../lib/studio/station-turn'
import { bodyFacesAim, legsStrafe } from '../../lib/forge/body-facing'
import { firstPersonBlend, firstPersonBodyHidden, firstPersonCamera, zoomFloor } from '../../lib/camera-modes'
import { useFrame, useThree } from '@react-three/fiber'
import { useKeyboardControls } from '@react-three/drei'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRM, VRMUtils } from '@pixiv/three-vrm'
import { createHumanoidVRM, disposeHumanoidVRM, HUMANOID_GLB_ENVMAP_INTENSITY, isHumanoidGLBVRM } from '../../lib/forge/glb-humanoid-vrm'
import { applyVrmIblBeforeShown, applyVrmIblWhenReady, dropPendingVrmLook, wearsUnlitLook } from '../../lib/forge/vrm-ibl-materials'
import { picturesInWorker, startPictureWorker } from '../../lib/forge/worker-pictures'
import { applyLivingFaceFrame } from '../../lib/forge/living-faces'
import {
  cameraHeightScaleFrom,
  disposeOwnedBodyScene,
  easeAvatarCameraHeight,
  standInGaitPose,
  fetchBodyFile,
  startPlayerBodyLoad,
} from '../../lib/forge/player-body-loader'
import { useInputManager, consumeMouseLookDelta } from '../../lib/input-manager'
import { AnimationController } from '../../lib/animation-state-machine'
import { getDefaultPace, PACE_SPEED } from '../../lib/forge/locomotion-set'
import { coastGait, locomotionSpeed, PLAYER_IDLE_SPEED, playerGait, SLOW_WALK_MULT, SPRINT_MULT } from '../../lib/forge/move-speeds'
import { endAllIceChill, endIceChill, fellOutOfChill, iceChillActive } from '../../lib/forge/ice-chill'
import { IceFeet } from './bolts/ice-bolt/frozen-flame'
import type { Gait } from '../../lib/forge/stride-speed'
import { speedStatFrom } from '../../lib/forge/player-speed'
import { useAudioManager } from '../../lib/audio-manager'
import { localToWorldXZ } from '../../lib/forge/hips-motion'
import { startDanceMusic, stopDanceMusic, currentDanceMusic } from '../../lib/dance-music'
import { freeUalClips } from '../../lib/forge/ual-catalog'
import { ANIMATION_LIBRARY, loadAnimationClip } from '../../lib/forge/animation-library'
import { packagedView } from '../../lib/only-what-ships'
import { getMobileInputSnapshot, takeMobileJumpTap, useMobileControls } from '../../lib/mobile-controls'
import { getLipSync } from '../../lib/lip-sync'
import { sprintRef } from '../CameraController'
import { dashShake, dashViewIntensity } from '../../lib/forge/dash-feedback'
import { dashLoopSet } from '../../lib/sound-moments'
import { skyBringsLight } from '../../lib/sky-backgrounds'
import { SettingsContext } from '../scene-lib'
import {
  PLAYER_AVATAR_LIPSYNC_ID,
  consumeThirdPersonCameraRestored,
  getPlayerAvatarPose,
  LOCAL_PLAYER_OBJECT_NAME,
  getPlayerManaRecharging,
  getPlayerSpellCasting,
  markOnlineVisitArrival,
  requestPlayerAvatarTeleport,
  requestPlayerAvatarWorldSpawn,
  teleportHeight,
  setPlayerAnimationState,
  setPlayerAvatarPose,
  setPlayerCameraOrbit,
  setPlayerSpellCasting,
  subscribePlayerAvatarTeleport,
  subscribePlayerTurnToSee,
  getPlayerCinematic,
  subscribePlayerManaRecharging,
  subscribePlayerSpellCasting,
  type PlayerAvatarPlacement,
} from '../../lib/player-avatar-runtime'
import { MANA_RECHARGE_ANIMATION_ID, SPELL_CAST_ANIMATION_ID } from '../../lib/spell-casting'
import { PORTAL_REVEAL_ROLL_EVENT } from '../../lib/portal-transition-settings'
import { PORTAL_ROLL_M, QUEST_ZERO_WORLD_ID, ROOKIE_WIZARD_WORLD_ID } from '../../lib/portal-gates'
import { hasTerrainRelief, sampleTerrainHeightAt, TERRAIN_WORLD_SIZE } from '../../lib/forge/terrain-brush'
import { useOasisStore } from '../../store/oasisStore'
import { getCachedJson, loadCachedJson, subscribeCachedJson } from '../../lib/cached-json'
import { clipSideForStick, moveSideFor, stickWorldMove } from '../../lib/forge/move-side'
import {
  ALT_DEATH_CLIP,
  DEATH_CLIPS,
  DEFAULT_DEATH_CLIP,
  GUN_AIM_CLIP,
  INITIAL_ARMED_STANCE,
  INITIAL_KO_CLIP_STATE,
  REFERENCE_AVATAR_HEIGHT,
  STANCE_CLIPS,
  armedWeapon,
  castGestureFor,
  createGestureStanceRefs,
  createHeldGun,
  getPlayerAvatarHeight,
  gunAimPoint,
  markDeathClipFallback,
  measureAvatarHeight,
  resolveCombatPoseClip,
  setPlayerAvatarHeight,
  stancePreloadClips,
  stepCombatGestureAndStance,
  triggerCastGesture,
  type GestureStanceRefs,
  type KoClipState,
} from './combat-stance'
import { IDLE_DANCE_FLAGS, reconcileDancePlayback, type DancePlaybackFlags } from '../../lib/forge/emote-presets'
import { aimDirection, cursorAimNdc } from '@/lib/cursor-aim'
import { getLocalSessionId } from '../../lib/pvp-bridge'
import { getVillageCombatVersion, getVillageVitals, isFlinching, subscribeVillageCombat } from '../../lib/village/village-combat'
import { VillageCorpseDrop } from '../village/VillageCombatHud'
import { capMaterialTextures, PHONE_OWN_BODY_TEXTURE_MAX } from '../../lib/forge/texture-cap'
import { isProbablyMobileDevice } from '../../lib/mobile-controls'
import { PLAYER_PRESS_EVENT } from './station-panel-control'
import { cameraMovedAlong, cameraNeverPlaced, landingCameraOrbit } from '../../lib/landing-camera'
import { slideFloorAt, slideStageGoverns } from '../../lib/slide-stand-floor'
import { canStandForArrival, clearSuppressedSpawnTeleport, isSpawnTeleportSuppressed, spawnApplies, spawnPose, spawnWorldIdFor } from '../../lib/world-spawn'
import { takeLeftHome } from '../../lib/collab/left-home'
import { ArrivalStep, roomPlaces, withRoomBodies, worldRoomSeat } from '../../lib/collab/arrival-spot'
import { precompileArrivalShaders, precompileObject } from '../../lib/forge/scene-warmup'
import { RESUME_DONE_FLAG, RESUME_KEY, RESUME_PLACED_FLAG, readResume } from '../../lib/reload-resume'

// ═══════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════

interface PlayerAvatarProps {
  url: string
  controlMode: 'orbit' | 'noclip' | 'third-person' | 'third-person-free'
  moveSpeed?: number
  mouseSensitivity?: number
}

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════

const MAX_DELTA = 0.05
/** His press at a Studio station (UAL1 'Interact'). */
const PRESS_CLIP = 'ual-interact'
/** In the air (the guest's agent used the same clip; the guest liked it). */
const JUMP_CLIP = 'ual-jump-loop'
const GROUND_SIT_CLIP = 'ualpro-1-GroundSit_Idle_Loop'
const CAMERA_DISTANCE = 4.2
const PROFILE_JSON_URL = '/api/profile'
const TPS_MIN_CAMERA_DISTANCE = 1.2
const TPS_MAX_CAMERA_DISTANCE = 100
const TPS_ZOOM_CURVE = 1.35
const TPS_ZOOM_WHEEL_SENSITIVITY = 0.0012
const TPS_ZOOM_SMOOTHING = 10

/** The avatar camera zooms in third person, and also while a brush or a placement has handed the camera back to the
 *  avatar (the owner, 1 Dec: "in brush mode the camera will not zoom in"). */
export function avatarZoomAllowed(input: { inputState: string; _previousCameraState: string | null }): boolean {
  if (input.inputState === 'third-person') return true
  return (input.inputState === 'paint' || input.inputState === 'placement') && input._previousCameraState === 'third-person'
}
const TPS_CLOSE_CAMERA_HEIGHT_OFFSET = 1.65
// No over-the-shoulder shift: it put the avatar left of the crosshair, which read as a bug (owner
// feedback 2026-11-09). Centered, the crosshair floats just above the avatar's head instead.
const TPS_CLOSE_SHOULDER_OFFSET = 0
const TPS_CLOSE_LOOK_AHEAD = 0.45
const TPS_CLOSE_LOOK_TARGET_HEIGHT = 1.8
const CAMERA_HEIGHT_OFFSET = 1.85
const CAMERA_SHOULDER_OFFSET = 0
const CAMERA_LOOK_AHEAD = 0.5
const CAMERA_LOOK_TARGET_HEIGHT = 1.75
const ORBIT_GROUND_CLEARANCE = 0.15
const MIN_ELEVATION = -1.2 // Near ground level
const MAX_ELEVATION = 1.5  // Almost directly above
const PORTAL_ARRIVAL_TPS_CAMERA_ELEVATION = Math.PI / 4

// Scripted travel has no input gait. Keep its original thresholds when the body has no measured stride.
const TPS_BASE_SPEED = PACE_SPEED.jog
// Shift 4x faster, Z 4x slower (Space jumps since 6 Dec): shared with VR, whose left stick click runs at this same Shift speed (move-speeds.ts).
const TPS_SPRINT_MULT = SPRINT_MULT
const TPS_WALK_MULT = SLOW_WALK_MULT

/** Move a clipped camera toward the orbit pivot along its current viewing line. */
function pullOrbitCameraAboveGround(
  camera: THREE.Vector3,
  pivot: THREE.Vector3,
  groundAt: (x: number, z: number) => number,
): void {
  const floor = groundAt(camera.x, camera.z) + ORBIT_GROUND_CLEARANCE
  if (camera.y >= floor) return

  const dx = pivot.x - camera.x
  const dy = pivot.y - camera.y
  const dz = pivot.z - camera.z
  const clearAt = (t: number) => camera.y + dy * t >=
    groundAt(camera.x + dx * t, camera.z + dz * t) + ORBIT_GROUND_CLEARANCE

  // Find the first clear sample, then refine that crossing. A sculpted slope need not rise evenly.
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.5))
  for (let step = 1; step <= steps; step++) {
    let clear = step / steps
    if (!clearAt(clear)) continue
    let blocked = (step - 1) / steps
    for (let i = 0; i < 12; i++) {
      const mid = (blocked + clear) / 2
      if (clearAt(mid)) clear = mid
      else blocked = mid
    }
    camera.set(camera.x + dx * clear, camera.y + dy * clear, camera.z + dz * clear)
    return
  }

  // A sculpted surface can bury even the pivot. Clear the endpoint without changing the view angle.
  camera.y = floor
}

function normalizeAngle(angle: number): number {
  while (angle > Math.PI) angle -= Math.PI * 2
  while (angle < -Math.PI) angle += Math.PI * 2
  return angle
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return value < 0 ? 0 : value > 1 ? 1 : value
}

function smoothstep01(value: number): number {
  const t = clamp01(value)
  return t * t * (3 - 2 * t)
}

function tpsZoomToDistance(zoom: number): number {
  const shaped = Math.pow(clamp01(zoom), TPS_ZOOM_CURVE)
  return TPS_MIN_CAMERA_DISTANCE * Math.pow(TPS_MAX_CAMERA_DISTANCE / TPS_MIN_CAMERA_DISTANCE, shaped)
}

function distanceToTpsZoom(distance: number): number {
  const clamped = Math.max(TPS_MIN_CAMERA_DISTANCE, Math.min(TPS_MAX_CAMERA_DISTANCE, distance))
  const normalized = Math.log(clamped / TPS_MIN_CAMERA_DISTANCE) / Math.log(TPS_MAX_CAMERA_DISTANCE / TPS_MIN_CAMERA_DISTANCE)
  return Math.pow(clamp01(normalized), 1 / TPS_ZOOM_CURVE)
}

const DEFAULT_TPS_CAMERA_ZOOM = distanceToTpsZoom(CAMERA_DISTANCE)

// The held rifle's aim, each frame (no allocation).
const _gunAimDir = new THREE.Vector3()
const _gunAimAt = new THREE.Vector3()
const _gunBodyFwd = new THREE.Vector3()

// Random dance clips: the Mixamo ones (on his machine only: they can't ship) and the shipped CC0 ones, so the dance key
// always does something (the owner, 26 Nov: "Backflip goes among the things my avatar does if I hit X", "I like
// Celebration"). A one-shot (the flip) plays once, without music, then back to standing.
const ONE_SHOT_MOVES = new Set(['ualpro-1-BackFlip'])
const DANCE_CLIPS = ['breakdance', 'hip-hop', 'capoeira', 'moonwalk', 'shuffling', 'thriller', 'twist', 'twirl', 'ual-dance', 'ualpro-1-Celebration', ...ONE_SHOT_MOVES]
// Where only what ships is offered (the package, the deployed Oasis since 28 Nov), the Mixamo dances (.fbx) are not
// there: the dance key picks among the shipped ones only, instead of asking for a file that answers 404 first.
const isMixamoClip = (id: string) => (ANIMATION_LIBRARY.find(a => a.id === id)?.filename ?? '').toLowerCase().endsWith('.fbx')
const danceChoices = () => (packagedView() ? DANCE_CLIPS.filter(id => !isMixamoClip(id)) : DANCE_CLIPS)
// The UAL packs' clips the library doesn't name (ualpro-1-BackFlip...), listed once so they load by id.
freeUalClips()

// ═══════════════════════════════════════════════════════════════════════════
// THE COMPONENT
// ═══════════════════════════════════════════════════════════════════════════

const WORLD_UP = new THREE.Vector3(0, 1, 0)

export function PlayerAvatar({
  url,
  controlMode: _controlMode,
  moveSpeed: _moveSpeed = 6,
  mouseSensitivity = 1,
}: PlayerAvatarProps) {
  const { settings } = useContext(SettingsContext)
  const inputState = useInputManager(s => s.inputState)
  const previousCameraState = useInputManager(s => s._previousCameraState)
  const pointerLocked = useInputManager(s => s.pointerLocked)
  const terrainHeights = useOasisStore(s => s.terrainHeights)
  const terrainHasRelief = useMemo(() => hasTerrainRelief(terrainHeights), [terrainHeights])
  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldReady = useOasisStore(s => s._worldReady)
  // A previewed (view-only) world is never "ready" for saves, but its own spawn still places him once it has loaded.
  const isViewMode = useOasisStore(s => s.isViewMode)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  useEffect(() => { endAllIceChill() }, [activeWorldId, viewingWorldId])
  const viewingMeta = useOasisStore(s => s.viewingWorldMeta)
  // ─═̷─ Third-person camera logic also runs during transient placement / paint
  // when the base camera was third-person — otherwise CameraController would
  // hijack and the player feels like they got teleported to noclip mid-spell.
  // One snapshot decides the frame: walking, held up by a panel, or set on the terrain (lib/forge/panel-height-hold.ts).
  // The hold once read the live store while this check read the render: on a menu's close the two disagreed for a
  // frame and he dropped to the terrain (Merge Kid, 19 Dec).
  const avatarFrame = avatarFrameFor({ inputState, _previousCameraState: previousCameraState })
  const isThirdPersonActive = avatarFrame === 'walk'
  const groupRef = useRef<THREE.Group>(null)
  const vrmRef = useRef<VRM | null>(null)
  // Feet on the ground (feet-on-ground.ts): how high its foot bones sit above its soles, and the shift it has now.
  const soleRestRef = useRef<SoleRest | null>(null)
  const groundShiftRef = useRef(0)
  /** The crafted floor's lift above the terrain under the feet, last frame (so stepping off a platform comes down). */
  const floorLiftRef = useRef(0)
  /** Sitting on the ground, or just up from it: the pelvis carries the body, not the soles (seat-measure.ts). */
  const sitSettlingRef = useRef(false)
  // The jump (lib/forge/jump.ts): the key last frame, whether it was in the air, and which animation controller has
  // the jump clip loaded.
  // Since the solid things (lib/forge/solids.ts) also the feet's height over the ground under them (the terrain or a
  // top they stand on), that ground, and where the step ended last frame (a jump in place = a teleport: re-seat).
  const bodyRef = useRef<Body>({ y: 0, vy: 0 })
  const groundRef = useRef(0)
  const standingSupportRef = useRef(false)
  const arrival = useMemo(() => new WalkArrival(), [])
  const craftWalk = useMemo(() => new CraftWalk(), [])
  const fall = useMemo(() => new FallReturn(), [])
  const returningRef = useRef(false)
  const onlineArrival = useMemo(() => new ArrivalStep(), [])
  const firstArrival = useMemo(() => new ArrivalStep(), [])
  /** The world this page opened in, until it is left. */
  const firstWorldRef = useRef<string | null>(null)
  const lastXZRef = useRef<[number, number] | null>(null)
  // Has the walker been on the open floor in this world since arriving (ground-guard.ts; the fall return asks too)
  const openFloorRef = useRef({ world: '', walked: false, raise: 0 })
  const jumpKeyDownRef = useRef(false)
  const jumpingRef = useRef(false)
  const keyTapRef = useRef(false)
  const skyLeap = useSkyLeap() // the Powerjump spell (id 'sky-leap'): a Space press already in the air leaps again (lib/forge/air-jump.ts)
  const powerjumpAirborneRef = useRef(false)
  const powerjumpPeakFallRef = useRef(0)
  const powerjumpBroadcastRef = useRef<{ seq: number; untilMs: number }>({ seq: 0, untilMs: 0 })
  const wasAirborneRef = useRef(false)
  const jumpClipLoadedForRef = useRef<object | null>(null)
  const [vrm, setVrm] = useState<VRM | null>(null)
  const [avatarPoseReady, setAvatarPoseReady] = useState(false)
  const firstAvatarShadersRef = useRef(false)

  // ── Camera orbit state (third-person) ──────────────────────────────
  const cameraAzimuth = useRef(Math.PI) // Start behind avatar (facing +Z)
  const cameraElevation = useRef(0.3)   // Slightly above horizontal
  const cameraZoomTarget = useRef(DEFAULT_TPS_CAMERA_ZOOM)
  const phoneCamera = useMemo(() => isProbablyMobileDevice(), [])
  const cameraZoom = useRef(DEFAULT_TPS_CAMERA_ZOOM)
  const _fpFeet = useRef(new THREE.Vector3())
  const _fpPos = useRef(new THREE.Vector3())
  const _fpLook = useRef(new THREE.Vector3())
  const slideFollow = useRef({ reach: Infinity })
  const roomFollow = useRef({ shift: 0, hold: 0, clearance: 0 })
  const frameCameraRef = useRef<THREE.Camera | null>(null)
  const wasThirdPersonActiveRef = useRef(false)
  const wasDashing = useRef(false)
  const gaitRef = useRef<Gait>()
  const dashOffset = useRef(new THREE.Vector3())
  // ─═̷─ When TPS yields to a frozen state ('ui-focused'), the camera position
  // stays exactly where PlayerAvatar last placed it. On return, re-deriving
  // azimuth/elevation from the camera-vs-avatar offset is lossy because the
  // baked-in shoulder shift biases atan2 — yielding a deterministic ~8° azimuth
  // drift + minor elevation drop on every menu close. Track whether the avatar
  // owned the camera continuously through the menu so we can skip that
  // reconstruction and trust the stored azimuth/elevation. ─═̷─
  const avatarOwnsCameraRef = useRef(false)
  const teleportCameraResetPendingRef = useRef(false)
  const movementSuppressedUntilReleaseRef = useRef(false)

  // ── Movement state ─────────────────────────────────────────────────
  const positionRef = useRef(new THREE.Vector3(0, 0, 3))
  const velocityRef = useRef(new THREE.Vector3())
  const facingAngle = useRef(0) // Y rotation avatar faces
  const isMovingRef = useRef(false)
  /** Keys, touch or stick ask for a step in this frame; isMovingRef stays on while the body coasts after that. */
  const wantsToMoveRef = useRef(false)
  const terrainHeightsRef = useRef(terrainHeights)
  const defaultSpawnAppliedForWorldRef = useRef<string | null>(null)
  // Pre-allocated temp vectors (avoid per-frame allocation)
  const _camFwd = useRef(new THREE.Vector3())
  const _camRt = useRef(new THREE.Vector3())
  const _moveDir = useRef(new THREE.Vector3())
  const _cameraOffset = useRef(new THREE.Vector3())
  const _lookTarget = useRef(new THREE.Vector3())
  const _tempVec = useRef(new THREE.Vector3())
  // The height the third-person camera looks at and stands over: eases to the body's height (stairs), never the angles.
  const cameraFocusRef = useRef(new THREE.Vector3())
  const cameraFocusYRef = useRef<number | null>(null)
  // The height the body is DRAWN at (eases on stairs; the real height, positionRef.y, stays exact) and how far that is
  // from the real one: the feet-on-ground below aims at the drawn ground, so it does not fight the ease.
  const visualYRef = useRef<number | null>(null)
  const visualOffsetYRef = useRef(0)
  const _zeroVec = useRef(new THREE.Vector3())

  // ── Animation Controller (state machine) ──────────────────────────
  const animControllerRef = useRef<AnimationController | null>(null)
  const footstepTimerRef = useRef(0)
  // The camera follows a dance's hand-over of position softly instead of in the same instant.
  const cameraLagRef = useRef(new THREE.Vector3())
  const danceKeyDownRef = useRef(false)
  const sitKeyPressedRef = useRef(false)
  const pendingSitRef = useRef<AnimationController | null>(null)
  // Leaning into a turn while jogging: how fast the body turns (rad/s, smoothed), and the side it leans to now.
  const turnRef = useRef({ last: null as number | null, rate: 0, side: null as 'left' | 'right' | null })
  /** Dance playback flags (music vs root-motion hip travel kept independent, sharing the same interruption guards). */
  const dancePlaybackRef = useRef<DancePlaybackFlags>(IDLE_DANCE_FLAGS)
  const rootFacingRef = useRef<number | null>(null)
  const previewSeqRef = useRef(0)
  const previewOneShotTimerRef = useRef<number | null>(null)
  useEffect(() => () => {
    stopDanceMusic()
    if (previewOneShotTimerRef.current !== null) {
      window.clearTimeout(previewOneShotTimerRef.current)
      previewOneShotTimerRef.current = null
    }
  }, [])
  // The animation browser (Settings > Experiments) & quick Emote/Dance menu:
  // play any clip on this avatar, optionally turning to face the camera, with optional dance music or one-shot return.
  useEffect(() => {
    const clearOneShot = () => {
      if (previewOneShotTimerRef.current !== null) {
        window.clearTimeout(previewOneShotTimerRef.current)
        previewOneShotTimerRef.current = null
      }
    }
    const onPreview = (event: Event) => {
      const detail = (event as CustomEvent<{
        animId: string | null
        faceCamera?: boolean
        music?: boolean
        rootMotion?: boolean
        oneShot?: boolean
      }>).detail
      const controller = animControllerRef.current
      if (!controller) return
      const seq = ++previewSeqRef.current
      clearOneShot()
      pendingSitRef.current = null
      gestureStanceRefs.current.armedStance = INITIAL_ARMED_STANCE
      gestureStanceRefs.current.pendingMelee.length = 0
      if (!detail?.animId) {
        dancePlaybackRef.current = IDLE_DANCE_FLAGS
        controller.rootMotionEnabled = false
        stopDanceMusic()
        controller.transitionTo('idle')
        return
      }
      if (detail.faceCamera) facingAngle.current = cameraAzimuth.current
      const id = detail.animId
      const wantsMusic = Boolean(detail.music)
      const wantsRoot = Boolean(detail.rootMotion)
      const isOneShot = Boolean(detail.oneShot)
      void controller.preloadClip(id).then(ok => {
        if (!ok || seq !== previewSeqRef.current) return
        const now = animControllerRef.current
        if (!now || now !== controller) return
        gestureStanceRefs.current.armedStance = INITIAL_ARMED_STANCE
        gestureStanceRefs.current.pendingMelee.length = 0
        now.rootMotionEnabled = wantsRoot
        dancePlaybackRef.current = { music: wantsMusic, rootMotion: wantsRoot }
        now.transitionTo('custom', id, isOneShot ? { loop: false, restart: true } : { restart: true })
        if (isOneShot) {
          const ms = Math.max(400, (now.getClipDuration(id) ?? 1.8) * 1000)
          previewOneShotTimerRef.current = window.setTimeout(() => {
            previewOneShotTimerRef.current = null
            const c = animControllerRef.current
            if (c && c.state === 'custom' && c.customAnimationId === id) {
              dancePlaybackRef.current = IDLE_DANCE_FLAGS
              c.rootMotionEnabled = false
              c.transitionTo('idle')
            }
          }, ms)
        }
      })
    }
    const onLocomotion = () => animControllerRef.current?.reloadClips(['walk', 'run', 'sprint'])
    window.addEventListener('oasis:player-preview-animation', onPreview)
    window.addEventListener('oasis:locomotion-set-changed', onLocomotion)
    return () => {
      clearOneShot()
      window.removeEventListener('oasis:player-preview-animation', onPreview)
      window.removeEventListener('oasis:locomotion-set-changed', onLocomotion)
    }
  }, [])
  const spellAnimationActiveRef = useRef(false)
  // The Speed stat (Character menu: 7% a point), read from the profile and kept fresh when a point is spent.
  const moveSpeedMulRef = useRef(1)
  useEffect(() => {
    const read = () => {
      // The same reading VR's run uses (lib/forge/player-speed.ts).
      moveSpeedMulRef.current = speedStatFrom(getCachedJson(PROFILE_JSON_URL))
    }
    read()
    void loadCachedJson(PROFILE_JSON_URL).then(read)
    return subscribeCachedJson(PROFILE_JSON_URL, read)
  }, [])
  // Armed with a weapon (combat-stance.ts): the shoulder camera blends in, the gun shows in the right hand.
  const aimBlendRef = useRef(0)
  const heldGunRef = useRef<ReturnType<typeof createHeldGun> | null>(null)
  const lastArmedRef = useRef<string | null>(null)
  const lastSpellIdRef = useRef<string | null>(null)
  const gestureStanceRefs = useRef<GestureStanceRefs>(createGestureStanceRefs())
  const koClipStateRef = useRef<KoClipState>(INITIAL_KO_CLIP_STATE)
  const animClockMsRef = useRef(0)
  useEffect(() => {
    if (!vrm) return
    const gun = createHeldGun(vrm)
    heldGunRef.current = gun
    lastArmedRef.current = null
    lastSpellIdRef.current = null
    gestureStanceRefs.current = createGestureStanceRefs()
    koClipStateRef.current = { ...koClipStateRef.current, fallbackPinned: false }
    return () => { gun.dispose(); if (heldGunRef.current === gun) heldGunRef.current = null }
  }, [vrm])
  // One throw/swing per cast, squeezed into its cast/recovery time and started from t=0 at full weight
  // (snappy 40 ms fade-in so fast punches hit full extension on every tap; repeat melee taps during windup
  // queue instead of clipping the active punch; completion follows the mixer's own clock).
  useEffect(() => {
    const onGesture = (event: Event) => {
      const detail = (event as CustomEvent<{ spell?: string; ms?: number }>).detail
      const controller = animControllerRef.current
      if (!controller || !detail?.spell) return
      const spell = detail.spell
      const { clip } = castGestureFor(spell)
      if (controller.getClipDuration(clip) !== null) {
        triggerCastGesture(controller, gestureStanceRefs.current, { spell, ms: detail.ms }, animClockMsRef.current)
        return
      }
      void controller.preloadClip(clip).then(ok => {
        if (!ok || animControllerRef.current !== controller) return
        triggerCastGesture(controller, gestureStanceRefs.current, { spell, ms: detail.ms }, animClockMsRef.current)
      })
    }
    window.addEventListener('oasis:cast-gesture', onGesture)
    return () => window.removeEventListener('oasis:cast-gesture', onGesture)
  }, [])
  const combatClipRef = useRef<string | null>(null)
  const manaRechargeAnimationActiveRef = useRef(false)
  const portalRollTimeoutRef = useRef<number | null>(null)
  // Reveal-roll forward motion: avatar slides 3m in its facing direction during
  // the ual-roll clip so the roll reads as physical forward momentum.
  const rollMotionRef = useRef<{
    startPos: THREE.Vector3
    forward: THREE.Vector3
    distance: number
    startMs: number
    durationMs: number
  } | null>(null)
  const [playerSpellCasting, setPlayerSpellCastingState] = useState(() => getPlayerSpellCasting())
  const [playerManaRecharging, setPlayerManaRechargingState] = useState(() => getPlayerManaRecharging())

  // ── IBL one-shot flag + borrowed world envMap ledger ──────────────
  // Tracks shared `scene.environment` textures attached to body materials so
  // body disposal never disposes the world's shared environment texture.
  const appliedEnvRef = useRef<THREE.Texture | null>(null)
  const borrowedEnvMapsRef = useRef(new WeakSet<THREE.Texture>())
  // Measured height of the loaded body (applied to combat-stance & camera only once posed & visible,
  // then eased in useFrame so swapping from the 1.65 m stand-in to a tall/short body never snaps the camera).
  const measuredHeightRef = useRef(REFERENCE_AVATAR_HEIGHT)
  const cameraHeightRef = useRef(REFERENCE_AVATAR_HEIGHT)

  // ── Keyboard input (from drei KeyboardControls wrapping Canvas) ────
  const [subscribeKeys, getKeys] = useKeyboardControls()
  // Keep the rising edge of the mapped key even if it is released between frames.
  useEffect(() => subscribeKeys(s => s.jump, down => {
    if (down && isThirdPersonActive && !isTypingTarget(document.activeElement)) keyTapRef.current = true
  }), [subscribeKeys, isThirdPersonActive])

  useEffect(() => {
    const onSit = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
        || isTypingTarget(event.target) || !matchesControl(event.code, 'sit')) return
      const input = useInputManager.getState()
      if (input.inputState === 'third-person' && input._uiLayerStack.length === 0) {
        sitKeyPressedRef.current = !sitKeyPressedRef.current
      }
    }
    window.addEventListener('keydown', onSit)
    return () => window.removeEventListener('keydown', onSit)
  }, [])

  useEffect(() => {
    terrainHeightsRef.current = terrainHeights
  }, [terrainHeights])

  // A world's own spawn (lib/world-spawn.ts; Anorak 2 Dec 15:02): once per arrival, when the world is ready, unless a
  // reload's resume is still to come here; a portal's arrival, a travel or a resume come later and win.
  // Online Worlds keep the local activeWorldId underneath, so each Online World visit uses its own spawn identity
  // (`online:<worldId>:<epoch>`) once its snapshot has arrived, and returning to Local re-lands cleanly.
  const worldSpawn = useOasisStore(s => s.worldSpawn)
  // A visitor by link is in an Online World like an installed Oasis (its page holds the world as a guest's page does).
  const onlineRole = useCollabSession(s => (s.visitor && s.role === 'guest' ? 'online' : s.role))
  const onlineWorldId = useCollabSession(s => s.onlineWorld?.id ?? null)
  const onlineWorldIn = useCollabSession(s => s.onlineWorldIn || (s.visitor && s.guestWorldIn))
  const onlineEpoch = useCollabSession(s => s.epoch)
  const restoringLocal = useCollabSession(s => s.restoringLocal)
  const spawnAppliedForRef = useRef<string | null>(null)
  useEffect(() => {
    if (onlineRole === 'online') {
      if (!onlineWorldIn || !worldReady || !onlineWorldId) { onlineArrival.end(); return }
      const onlineSpawnId = `online:${onlineWorldId}:${onlineEpoch}`
      if (spawnAppliedForRef.current === onlineSpawnId) return
      spawnAppliedForRef.current = onlineSpawnId
      const landing = worldSpawn ?? { position: [0, 0, 3] as [number, number, number], yaw: 0 }
      const landedPose = spawnPose(landing)
      requestPlayerAvatarTeleport(landedPose)
      markOnlineVisitArrival(onlineSpawnId, landedPose)
      // Somebody on the spawn already: a step aside, once the floor there is known (the frame loop below).
      onlineArrival.begin(landing)
      return
    }
    onlineArrival.end()
    if (restoringLocal) return
    const cameFromOnline = Boolean(spawnAppliedForRef.current?.startsWith('online:'))
    const spawnWorldId = spawnWorldIdFor({ isViewMode, viewingWorldId, viewingMeta, spawn: worldSpawn, worldReady, activeWorldId })
    if (!spawnWorldId) {
      if (!cameFromOnline) spawnAppliedForRef.current = null
      clearSuppressedSpawnTeleport()
      return
    }
    if (!isSpawnTeleportSuppressed(spawnWorldId)) clearSuppressedSpawnTeleport()
    else {
      spawnAppliedForRef.current = spawnWorldId
      return
    }
    // Only the page's first landing steps to its seat's place: a trip rolls out of a portal that stands at its landing.
    if (firstWorldRef.current === null) firstWorldRef.current = spawnWorldId
    else if (firstWorldRef.current !== spawnWorldId) { firstWorldRef.current = ''; firstArrival.end() }
    if (cameFromOnline) {
      spawnAppliedForRef.current = spawnWorldId
      requestPlayerAvatarTeleport(takeLeftHome(spawnWorldId) ?? spawnPose(worldSpawn ?? { position: [0, 0, 3], yaw: 0 }))
      return
    }
    let resumePending = false
    const flags = globalThis as unknown as Record<string, unknown>
    // A reload's resume put him back in a world: there its spawn waits until he has been somewhere else.
    if (flags[RESUME_PLACED_FLAG] && flags[RESUME_PLACED_FLAG] !== spawnWorldId) delete flags[RESUME_PLACED_FLAG]
    const resumedHere = flags[RESUME_PLACED_FLAG] === spawnWorldId
    try {
      const done = Boolean(flags[RESUME_DONE_FLAG])
      resumePending = !done && readResume(window.sessionStorage.getItem(RESUME_KEY), Date.now(), spawnWorldId) !== null
    } catch { /* no storage */ }
    if (!spawnApplies({ worldReady: true, worldId: spawnWorldId, spawn: worldSpawn, appliedFor: spawnAppliedForRef.current, resumePending, resumedHere })) return
    spawnAppliedForRef.current = spawnWorldId
    requestPlayerAvatarWorldSpawn(spawnWorldId, spawnPose(worldSpawn!))
    // In a room of the demo: to this seat's own place beside the landing (the frame loop below).
    if (firstWorldRef.current === spawnWorldId) firstArrival.begin(worldSpawn!)
  }, [activeWorldId, worldReady, worldSpawn, isViewMode, viewingWorldId, viewingMeta, onlineRole, onlineWorldId, onlineWorldIn, onlineEpoch, restoringLocal])

  useEffect(() => {
    if (activeWorldId !== ROOKIE_WIZARD_WORLD_ID && activeWorldId !== QUEST_ZERO_WORLD_ID) {
      if (defaultSpawnAppliedForWorldRef.current === ROOKIE_WIZARD_WORLD_ID || defaultSpawnAppliedForWorldRef.current === QUEST_ZERO_WORLD_ID) {
        defaultSpawnAppliedForWorldRef.current = null
      }
      return
    }
    if (!worldReady) return
    if (defaultSpawnAppliedForWorldRef.current === activeWorldId) return
    defaultSpawnAppliedForWorldRef.current = activeWorldId
    requestPlayerAvatarWorldSpawn(activeWorldId, {
      position: [0, 0, -17.6],
      yaw: 0,
      forward: [0, 0, 1],
    })
  }, [activeWorldId, worldReady])

  useEffect(() => {
    // floor: third person, free mouse goes on past the closest third person into the eyes (lib/camera-modes.ts).
    const applyZoomDelta = (delta: number, floor = 0) => {
      if (!Number.isFinite(delta) || delta === 0) return
      cameraZoomTarget.current = Math.max(floor, Math.min(1, cameraZoomTarget.current + delta))
    }

    const handleWheel = (event: WheelEvent) => {
      const input = useInputManager.getState()
      if (!avatarZoomAllowed(input)) return
      if (input.hasActiveUILayer()) return

      const target = event.target as HTMLElement | null
      if (target?.closest('[data-ui-panel]')) return

      const deltaScale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 240 : 1
      const wheelDelta = event.deltaY * deltaScale
      if (!Number.isFinite(wheelDelta) || wheelDelta === 0) return

      applyZoomDelta(wheelDelta * TPS_ZOOM_WHEEL_SENSITIVITY, zoomFloor(input.freeMouse, isProbablyMobileDevice()))
      event.preventDefault()
    }

    const handleMobileZoom = (event: Event) => {
      const input = useInputManager.getState()
      if (!avatarZoomAllowed(input)) return
      if (input.hasActiveUILayer()) return
      const detail = (event as CustomEvent<{ delta?: number }>).detail
      applyZoomDelta(detail?.delta ?? 0)
    }

    window.addEventListener('wheel', handleWheel, { passive: false })
    window.addEventListener('oasis:tps-zoom-delta', handleMobileZoom as EventListener)
    return () => {
      window.removeEventListener('wheel', handleWheel)
      window.removeEventListener('oasis:tps-zoom-delta', handleMobileZoom as EventListener)
    }
  }, [])

  // A read-only look for page probes (website/docs/developer/free-mouse-camera.md): where the walking camera is, where
  // the body is, whether it shows, and what the input manager holds. Reads refs only when called.
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>
    const look = () => {
      const cam = frameCameraRef.current
      const im = useInputManager.getState()
      return {
        azimuth: cameraAzimuth.current, elevation: cameraElevation.current, zoom: cameraZoom.current, zoomTarget: cameraZoomTarget.current,
        camera: cam ? [cam.position.x, cam.position.y, cam.position.z] : null,
        forward: cam ? cam.getWorldDirection(new THREE.Vector3()).toArray() : null,
        feet: [positionRef.current.x, positionRef.current.y, positionRef.current.z],
        // The way the body faces (radians; forward = sin, cos): whether it stays while the view turns (body-facing.ts).
        yaw: facingAngle.current,
        height: getPlayerAvatarHeight(), bodyVisible: groupRef.current?.visible ?? null,
        inputState: im.inputState, freeMouse: im.freeMouse, pointerLocked: im.pointerLocked, turnLock: im._turnLock, layers: [...im._uiLayerStack],
      }
    }
    w.__oasisPlayerCamera = look
    return () => { if (w.__oasisPlayerCamera === look) delete w.__oasisPlayerCamera }
  }, [])

  useEffect(() => {
    return subscribePlayerSpellCasting(() => {
      setPlayerSpellCastingState(getPlayerSpellCasting())
    })
  }, [])

  useEffect(() => {
    return subscribePlayerManaRecharging(() => {
      setPlayerManaRechargingState(getPlayerManaRecharging())
    })
  }, [])

  // Before the body is shown: the look the sky lights, also while that light is still on its way. Shown in its old, unlit
  // look it stood white in a dusk world for up to 4.6 s (Pirate, 27 Dec). A sky without light leaves the body as it came.
  const stage = useThree(s => s.scene)
  const dressForSky = useCallback((body: VRM) => {
    const light = stage.environment
    if (!light && !skyBringsLight(useOasisStore.getState().worldSkyBackground)) return
    if (applyVrmIblBeforeShown(body, light, [], borrowedEnvMapsRef.current)) appliedEnvRef.current = light
  }, [stage])

  // ═══════════════════════════════════════════════════════════════════
  // VRM LOADING — non-suspending async loader with backoff retry
  // Never suspends or throws out of PlayerAvatar: the single movement
  // controller + camera stay alive on a plain walking body while the
  // chosen file downloads or recovers from a failed download.
  // ═══════════════════════════════════════════════════════════════════

  useEffect(() => {
    vrmRef.current = null
    soleRestRef.current = null
    groundShiftRef.current = 0
    appliedEnvRef.current = null
    measuredHeightRef.current = REFERENCE_AVATAR_HEIGHT
    setAvatarPoseReady(false)
    setVrm(null)

    interface LoadedPlayerBody {
      vrm: VRM
      sourceScene: THREE.Group
      createdGlbVrm: VRM | null
      soleRest: SoleRest | null
      measuredHeight: number
    }

    const disposeCandidate = ({ vrm: oldVrm, sourceScene, createdGlbVrm }: { vrm: VRM; sourceScene: THREE.Group; createdGlbVrm: VRM | null }) => {
      dropPendingVrmLook(oldVrm)
      try {
        if (createdGlbVrm) {
          disposeHumanoidVRM(createdGlbVrm)
          disposeOwnedBodyScene(sourceScene, borrowedEnvMapsRef.current)
        } else {
          disposeOwnedBodyScene(oldVrm.scene, borrowedEnvMapsRef.current)
        }
      } catch {}
      if (vrmRef.current === oldVrm) vrmRef.current = null
    }

    const handle = startPlayerBodyLoad<LoadedPlayerBody>({
      load: async () => {
        const loader = new GLTFLoader()
        loader.register((parser) => new VRMLoaderPlugin(parser))
        loader.register(picturesInWorker)
        startPictureWorker() // while the file is on its way, like the clip it will stand in
        void loadAnimationClip('idle')
        const gltf = await loader.parseAsync(await fetchBodyFile(url), THREE.LoaderUtils.extractUrlBase(url))
        const nativeVrm = gltf.userData.vrm as VRM | undefined
        const createdGlbVrm = nativeVrm ? null : createHumanoidVRM(gltf, url.split('/').pop())
        const loadedVrm = nativeVrm ?? createdGlbVrm ?? null
        if (!loadedVrm) {
          disposeOwnedBodyScene(gltf.scene, borrowedEnvMapsRef.current)
          return null
        }

        // Prepare materials, orientation, soles, and height inside the guarded load step so any
        // error disposes this candidate cleanly and stays retryable.
        try {
          VRMUtils.rotateVRM0(loadedVrm)

          // Material fixes — MToon GI, MeshBasic→Standard swap, shadows
          // On a phone your own body's textures are drawn at most 1024 px (texture-cap.ts; Perf, 29 Nov).
          const phone = isProbablyMobileDevice()
          const cappedTextures = new Set<THREE.Texture>()
          loadedVrm.scene.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
              if (phone) capMaterialTextures(mats, PHONE_OWN_BODY_TEXTURE_MAX, cappedTextures)
              for (const mat of mats) {
                const m = mat as unknown as Record<string, unknown>
                if ('giEqualizationFactor' in m) m.giEqualizationFactor = 0.9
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

          loadedVrm.scene.userData.oasisAvatar = true // casts in "Shadows: Avatars only" (SunShadows)
          const soleRest = measureSoleRest(loadedVrm)
          const measuredHeight = measureAvatarHeight(loadedVrm)
          return { vrm: loadedVrm, sourceScene: gltf.scene, createdGlbVrm, soleRest, measuredHeight }
        } catch (prepError) {
          disposeCandidate({ vrm: loadedVrm, sourceScene: gltf.scene, createdGlbVrm })
          throw prepError
        }
      },
      onReady: ({ vrm: loadedVrm, soleRest, measuredHeight }) => {
        vrmRef.current = loadedVrm
        soleRestRef.current = soleRest
        groundShiftRef.current = 0
        measuredHeightRef.current = measuredHeight
        setAvatarPoseReady(false)
        appliedEnvRef.current = null
        dressForSky(loadedVrm)
        setVrm(loadedVrm)
        console.log(`[PlayerAvatar] Loaded: ${url.split('/').pop()}`)
      },
      onError: (err, attempt, nextRetryMs) => {
        // Keep the stand-in body's height registered so load-watchers (e.g. ThreeSpellsLoadWatch) don't stall.
        measuredHeightRef.current = REFERENCE_AVATAR_HEIGHT
        setPlayerAvatarHeight(REFERENCE_AVATAR_HEIGHT)
        if (attempt === 1) {
          console.warn(`[PlayerAvatar] Failed to load ${url}; using plain walking body (retrying in ${nextRetryMs}ms):`, err)
        }
      },
      disposeBody: disposeCandidate,
    })

    window.addEventListener('online', handle.retryNow)
    return () => {
      window.removeEventListener('online', handle.retryNow)
      handle.cancel()
    }
  }, [url, dressForSky])

  // ═══════════════════════════════════════════════════════════════════
  // ANIMATION CONTROLLER — state machine for idle/walk/run transitions
  // ═══════════════════════════════════════════════════════════════════

  useEffect(() => {
    if (!vrm) return
    const controller = new AnimationController(vrm, {
      playerStride: true,
      crossfadeDuration: 0.3,
      walkSpeedThreshold: PLAYER_IDLE_SPEED,
      runSpeedThreshold: TPS_BASE_SPEED * 1.4,
      sprintSpeedThreshold: TPS_BASE_SPEED * 2.5,
      runTimeScale: 0.7,
      sprintTimeScale: 1.6,
    })
    animControllerRef.current = controller
    const firstBody = !firstAvatarShadersRef.current
    firstAvatarShadersRef.current = true
    const shadersReady = firstBody ? precompileArrivalShaders(vrm.scene) : Promise.resolve()
    // Publish the real body's measured height only once it is posed and ready to display
    // (avoiding a camera jump while the stand-in is still on screen).
    const revealBody = () => {
      // The world's sky became known only while the body got ready.
      if (!appliedEnvRef.current && wearsUnlitLook(vrm)) dressForSky(vrm)
      setPlayerAvatarHeight(measuredHeightRef.current)
      setAvatarPoseReady(true)
    }
    Promise.all([controller.preloadClip('idle'), shadersReady]).then(([ok]) => {
      if (animControllerRef.current !== controller) return
      if (ok) {
        controller.transitionTo('idle')
        controller.update(0)
        revealBody()
        return
      }
      const startedAt = performance.now()
      const waitForConstructorPreload = () => {
        if (animControllerRef.current !== controller) return
        if (controller.ready) {
          controller.transitionTo('idle')
          controller.update(0)
          revealBody()
          return
        }
        if (performance.now() - startedAt > 2400) {
          console.warn('[PlayerAvatar] Idle animation did not finish loading; revealing avatar fallback.')
          revealBody()
          return
        }
        requestAnimationFrame(waitForConstructorPreload)
      }
      requestAnimationFrame(waitForConstructorPreload)
    })
    return () => { controller.dispose(); animControllerRef.current = null }
  }, [vrm, dressForSky])

  useEffect(() => {
    const onPortalRevealRoll = () => {
      const controller = animControllerRef.current
      if (!controller) return
      if (controller.state === 'custom') return
      if (portalRollTimeoutRef.current) window.clearTimeout(portalRollTimeoutRef.current)
      controller.preloadClip('ual-roll').then(ok => {
        const currentController = animControllerRef.current
        if (!ok || !currentController) return
        const durationMs = Math.max(450, (currentController.getClipDuration('ual-roll') ?? 1.45) * 1000)
        velocityRef.current.set(0, 0, 0)
        isMovingRef.current = false
        // Capture spawn pose + facing direction; slide 3m forward over the roll
        // duration in useFrame. positionRef.current is the avatar's spawn after
        // the portal teleport; forward is yaw-derived (x = sin, z = cos).
        rollMotionRef.current = {
          startPos: positionRef.current.clone(),
          forward: new THREE.Vector3(Math.sin(facingAngle.current), 0, Math.cos(facingAngle.current)),
          distance: PORTAL_ROLL_M,
          startMs: performance.now(),
          durationMs,
        }
        currentController.transitionTo('custom', 'ual-roll', { loop: false })
        portalRollTimeoutRef.current = window.setTimeout(() => {
          rollMotionRef.current = null
          const nextController = animControllerRef.current
          if (!nextController || nextController.state !== 'custom') return
          nextController.transitionTo('idle')
        }, durationMs + 90)
      })
    }

    window.addEventListener(PORTAL_REVEAL_ROLL_EVENT, onPortalRevealRoll)
    return () => {
      window.removeEventListener(PORTAL_REVEAL_ROLL_EVENT, onPortalRevealRoll)
      if (portalRollTimeoutRef.current) window.clearTimeout(portalRollTimeoutRef.current)
      portalRollTimeoutRef.current = null
      rollMotionRef.current = null
    }
  }, [])

  // A press at a Studio station (its panel, E, F): his nearest "press a button" movement, once, standing only (show
  // worlds, step 2; the owner 2 Dec 14:06). Walking cancels it (the state machine); it hands back to idle when done.
  useEffect(() => {
    const onPress = () => {
      const controller = animControllerRef.current
      if (!controller || controller.state !== 'idle') return
      void controller.preloadClip(PRESS_CLIP).then(ok => {
        const c = animControllerRef.current
        if (!ok || !c || c.state !== 'idle') return
        c.transitionTo('custom', PRESS_CLIP, { loop: false })
        const ms = (c.getClipDuration(PRESS_CLIP) ?? 1.2) * 1000
        window.setTimeout(() => {
          const now = animControllerRef.current
          if (now && now.state === 'custom' && now.customAnimationId === PRESS_CLIP) now.transitionTo('idle')
        }, ms)
      })
    }
    window.addEventListener(PLAYER_PRESS_EVENT, onPress)
    return () => window.removeEventListener(PLAYER_PRESS_EVENT, onPress)
  }, [])

  // E at a Studio station whose panel is off his screen (lib/studio/station-turn.ts; Anorak, 4 Dec): him and the view
  // to it, eased over a third of a second; his right button held (now or during it) leaves it to his hand.
  const cameraShoulder = useRef(0)
  const stationTurnRef = useRef<{
    fromFacing: number; dFacing: number; fromAz: number; dAz: number; start: number; ms: number
    placement?: { elevation: number; endElevation: number; world: string | null; elapsed: number }
  } | null>(null)
  useEffect(() => subscribePlayerTurnToSee((target, ms, source) => {
    const camera = frameCameraRef.current as THREE.PerspectiveCamera | null
    if (!camera || useInputManager.getState().inputState !== 'third-person') return false
    if (isFreeMouseHeld() || isFreeMouseTurning() || getPlayerCinematic()) return false
    camera.updateMatrixWorld()
    const view = new THREE.Vector3(target[0], target[1], target[2]).applyMatrix4(camera.matrixWorldInverse)
    if (source !== 'craft' && !offScreen(view, camera.fov || 60, camera.aspect || 16 / 9)) return false
    const at = positionRef.current
    const toFacing = yawToward([at.x, at.z], [target[0], target[2]])
    // The view ray runs parallel to the user's facing, displaced by the shoulder.
    const distance = Math.hypot(target[0] - at.x, target[2] - at.z)
    const correction = source && distance > Math.abs(cameraShoulder.current) ? Math.asin(cameraShoulder.current / distance) : 0
    const endElevation = source === 'words' && firstPersonBodyHidden(firstPersonBlend(cameraZoom.current))
      ? Math.atan2(camera.position.y - target[1], Math.hypot(camera.position.x - target[0], camera.position.z - target[2]))
      : 0
    stationTurnRef.current = {
      fromFacing: facingAngle.current,
      dFacing: angleDelta(facingAngle.current, toFacing),
      fromAz: cameraAzimuth.current,
      dAz: angleDelta(cameraAzimuth.current, toFacing + Math.PI + correction),
      placement: source ? { elevation: cameraElevation.current, endElevation, world: useOasisStore.getState().activeWorldId, elapsed: 0 } : undefined,
      start: performance.now(),
      ms: Math.max(1, ms),
    }
    return true
  }), [])

  useEffect(() => {
    const applyTeleportPose = (pose: PlayerAvatarPlacement) => {
      jumpingRef.current = false
      if (!returningRef.current) fall.reset()
      const [x, , z] = pose.position
      const before = { at: positionRef.current.toArray(), yaw: cameraAzimuth.current }
      const y = teleportHeight(pose, useOasisStore.getState().groundPresetId === 'none', () => sampleTerrainHeightAt(terrainHeightsRef.current, x, z))
      positionRef.current.set(x, y, z)
      lastXZRef.current = null
      facingAngle.current = pose.yaw
      // A reload brings the walking camera back as it was (lib/reload-resume.ts); any other teleport puts it behind.
      const orbit = pose.camera
      // A world's spawn lands the camera behind him at the landing height (lib/world-spawn.ts), not looking down.
      const landing = !orbit && pose.landing ? landingCameraOrbit(pose.yaw) : null
      cameraAzimuth.current = normalizeAngle(orbit ? orbit.azimuth : pose.yaw + Math.PI)
      cameraElevation.current = orbit
        ? Math.max(MIN_ELEVATION, Math.min(MAX_ELEVATION, orbit.elevation))
        : landing ? landing.elevation : PORTAL_ARRIVAL_TPS_CAMERA_ELEVATION
      cameraZoomTarget.current = orbit ? clamp01(orbit.zoom) : DEFAULT_TPS_CAMERA_ZOOM
      cameraZoom.current = cameraZoomTarget.current
      roomFollow.current.shift = roomFollow.current.hold = roomFollow.current.clearance = 0
      teleportCameraResetPendingRef.current = true
      cameraFocusYRef.current = null // a teleport, near or far, is not a stair: the camera stands at the new place at once
      // Under an open menu the camera stands still, so it would show the old place until the menu closes (Enter in the
      // World menu, 23 Dec): it is moved along once. Closing the menu places it exactly, as ever.
      const held = frameCameraRef.current
      if (held && avatarOwnsCameraRef.current && useInputManager.getState().inputState === 'ui-focused') {
        const moved = cameraMovedAlong([held.position.x, held.position.y, held.position.z], before, { at: positionRef.current.toArray(), yaw: cameraAzimuth.current })
        held.position.set(...moved.position)
        held.rotateOnWorldAxis(WORLD_UP, moved.turn)
      }
      visualYRef.current = null // and the body is drawn there at once
      visualOffsetYRef.current = 0 // the group is written below with no offset, so the next grounding pass must not still correct for one
      movementSuppressedUntilReleaseRef.current = !pose.keepHeldMovement
      velocityRef.current.set(0, 0, 0)
      isMovingRef.current = false
      if (groupRef.current) {
        groupRef.current.position.copy(positionRef.current)
        groupRef.current.rotation.y = facingAngle.current
      }
    }
    const latestPose = getPlayerAvatarPose()
    if (latestPose) applyTeleportPose(latestPose)
    return subscribePlayerAvatarTeleport(applyTeleportPose)
  }, [fall])

  useEffect(() => {
    return () => {
      if (frameCameraRef.current) setRoomCutaway(frameCameraRef.current, 0)
      setPlayerAvatarPose(null)
    }
  }, [])

  // ═══════════════════════════════════════════════════════════════════
  // POINTER LOCK — managed by InputManager
  // Click canvas → InputManager.requestPointerLock() (checks state)
  // ═══════════════════════════════════════════════════════════════════

  // ═══════════════════════════════════════════════════════════════════
  // MOUSE LOOK — raw mousemove for camera azimuth/elevation
  // ═══════════════════════════════════════════════════════════════════

  // ═══════════════════════════════════════════════════════════════════
  // THE FRAME LOOP — movement, camera, animation, VRM update
  // ═══════════════════════════════════════════════════════════════════

  useFrame((state, rawDelta) => {
    wantsToMoveRef.current = false
    frameCameraRef.current = state.camera
    if (avatarFrame === 'terrain' || state.gl.xr.isPresenting || inputState === 'agent-focus') {
      roomFollow.current.shift = roomFollow.current.hold = roomFollow.current.clearance = 0
      setRoomCutaway(state.camera, 0)
    }
    const keyTap = keyTapRef.current
    keyTapRef.current = false
    if (avatarFrame === 'terrain' || state.gl.xr.isPresenting) jumpingRef.current = false
    if (avatarFrame === 'terrain' || state.gl.xr.isPresenting || settings.returnAfterFall === false) fall.reset()
    else if (!isThirdPersonActive) fall.pause()
    const group = groupRef.current
    if (group) group.visible = !state.gl.xr.isPresenting
    if (!isThirdPersonActive || state.gl.xr.isPresenting) { if (wasDashing.current) dashLoopSet(false); wasDashing.current = false }
    if (state.gl.xr.isPresenting) {
      cameraFocusYRef.current = null // the headset drives the view: the walking camera starts at the body when it comes back
      visualYRef.current = null // (visualOffsetYRef stays: it is what group.position still carries, and the first pass after the headset reads it)
      sitKeyPressedRef.current = false
      pendingSitRef.current = null
      return
    }
    const v = vrmRef.current
    if (!group) return

    const delta = Math.min(rawDelta, MAX_DELTA)

    // Landed in an Online World where somebody stands: one step aside, or none (lib/collab/arrival-spot.ts). Landed in
    // the demo: to the place of this page's seat, once its room has said which.
    const demoSeat = firstArrival.waiting && !onlineArrival.waiting ? worldRoomSeat(firstWorldRef.current) : null
    if ((onlineArrival.waiting || demoSeat) && avatarFrame !== 'terrain') {
      const at = positionRef.current.toArray()
      const s = useOasisStore.getState()
      const world = effectiveWorldSceneKey(s.activeWorldId, useCollabSession.getState())
      const shapes = solidsOn()
        ? worldSolidIndex({ world, scene: state.scene, craftedScenes: s.craftedScenes, placedCatalogAssets: s.placedCatalogAssets,
            worldConjuredAssetIds: s.worldConjuredAssetIds, transforms: s.transforms, groundPresetId: s.groundPresetId,
            groundTiles: s.groundTiles, terrainRelief: hasTerrainRelief(s.terrainHeights),
            renderedGroundPresets: renderedGroundPresetIds(s.customGroundPresets), version: geometryVersion })
        : null
      const aside = (demoSeat ? firstArrival : onlineArrival).next(at, demoSeat ? demoSeat.others : roomPlaces(), shapes && {
        shapes,
        withBodies: withBodySolids(shapes, bodySolids(world, Object.values(getVillageAnchors()))),
        terrainYAt: (x, z) => sampleTerrainHeightAt(terrainHeightsRef.current, x, z),
        ...(demoSeat ? { gates: s.portalGates.filter(g => !g.hidden && !g.inert).map(g => s.transforms[g.id]?.position ?? g.position) } : {}),
      }, performance.now(), demoSeat?.seat)
      if (aside) {
        requestPlayerAvatarTeleport({
          position: aside, onFloor: true, yaw: facingAngle.current, forward: [Math.sin(facingAngle.current), 0, Math.cos(facingAngle.current)],
          camera: { azimuth: cameraAzimuth.current, elevation: cameraElevation.current, zoom: cameraZoomTarget.current },
        })
      }
    }

    // ── IBL one-shot — swap MToon/Basic → Standard so IBL works ──
    if (v && state.scene.environment && appliedEnvRef.current !== state.scene.environment) {
      void applyVrmIblWhenReady(v, state.scene.environment, { borrowedEnvMaps: borrowedEnvMapsRef.current }, precompileObject)
      appliedEnvRef.current = state.scene.environment
    }

    // ── Animation mixer first, THEN VRM (spring bones react to new pose) ──
    animControllerRef.current?.update(delta)
    animClockMsRef.current += delta * 1000
    // Root motion: a dance carries the character, and a dance cut short leaves it where it stands.
    const rootMotion = animControllerRef.current?.consumeRootMotion(delta)
    if (rootMotion && (rootMotion.x !== 0 || rootMotion.z !== 0)) {
      const moved = localToWorldXZ(rootMotion.x, rootMotion.z, facingAngle.current)
      positionRef.current.x += moved.x
      positionRef.current.z += moved.z
      if (rootMotion.shiftX !== 0 || rootMotion.shiftZ !== 0) {
        const shift = localToWorldXZ(rootMotion.shiftX, rootMotion.shiftZ, facingAngle.current)
        cameraLagRef.current.x -= shift.x
        cameraLagRef.current.z -= shift.z
      }
    }
    // The camera's aim eases towards where the body is: the character's place plus where a dance holds the hips.
    const held = dancePlaybackRef.current.rootMotion || rootMotion?.shiftX || rootMotion?.shiftZ ? animControllerRef.current?.getRootResidual() : null
    const aim = held ? localToWorldXZ(held.x, held.z, facingAngle.current) : null
    const ease = 1 - Math.exp(-delta / 0.45)
    cameraLagRef.current.x += ((aim ? aim.x : 0) - cameraLagRef.current.x) * ease
    cameraLagRef.current.z += ((aim ? aim.z : 0) - cameraLagRef.current.z) * ease
    if (!aim && cameraLagRef.current.lengthSq() < 1e-8) cameraLagRef.current.set(0, 0, 0)
    v?.update(delta)
    // The rifle in hand points where the shots go, on any body (combat-stance.ts; the owner, 5 Dec, on his VRM0).
    if (heldGunRef.current) {
      aimDirection(state.camera, cursorAimNdc(), _gunAimDir)
      state.camera.getWorldPosition(_gunAimAt).addScaledVector(_gunAimDir, 30)
      _gunBodyFwd.set(Math.sin(facingAngle.current), 0, Math.cos(facingAngle.current))
      heldGunRef.current.aim(gunAimPoint(_gunAimAt), _gunBodyFwd)
    }
    // Its soles on the ground that is really under it: the terrain, or a crafted floor (the plaza, a step) within a
    // step of the feet; the body eased up or down so its lowest sole stands there (feet-on-ground.ts).
    // Only run once v.scene is mounted inside `group` (avatarPoseReady) so bone world positions include group's y.
    const worldState = useOasisStore.getState()
    const sceneWorldKey = effectiveWorldSceneKey(worldState.activeWorldId, useCollabSession.getState())
    craftWalk.update(sceneWorldKey, worldState.craftedScenes, worldState.transforms,
      positionRef.current.x, bodyRef.current.y, positionRef.current.z)
    const soleRest = soleRestRef.current
    if (v && avatarPoseReady && soleRest) {
      const geometryKey = `${worldState.activeWorldId}|${geometryVersion(worldState.craftedScenes, worldState.transforms)}`
      // Mid-jump the floor is the one under the take-off height, not the body's: a jump is not a floor dropping away.
      const baseY = Math.min(positionRef.current.y, groundRef.current)
      // The visual sole ray sees even a step we are still walking out of. Use the actual walk floor then.
      const floor = craftWalk.passing ? null : groundHeightAt(state.scene, geometryKey, positionRef.current.x, positionRef.current.z, baseY)
      const sole = lowestSole(soleRest)
      if (sole !== null) {
        // Height from what is under the feet NOW: when that floor drops (stepped off a platform) the body comes down.
        const groundNow = Math.max(baseY, floor ?? -Infinity)
        const lift = groundNow - baseY
        const controller = animControllerRef.current
        const sitClip = controller?.customAnimationId === GROUND_SIT_CLIP ? controller.getClip(GROUND_SIT_CLIP) : null
        const sitFit = sitClip ? sitFitThisFrame('floor', `player:${v.scene.uuid}`, v, sitClip) : null
        if (sitFit) sitSettlingRef.current = true
        if (sitSettlingRef.current) {
          // Getting up, it goes back to its soles the same way: groundingStep would read a body still high as a jump.
          const inAir = positionRef.current.y > groundRef.current + 0.05
          const standing = inAir ? lift : clamp(groundShiftRef.current + groundNow + visualOffsetYRef.current - sole, -MAX_SHIFT, MAX_SHIFT)
          const target = sitFit ? lift + sitFit.shift : standing
          groundShiftRef.current = sitShiftStep(groundShiftRef.current, target, delta)
          if (!sitFit && !inAir && Math.abs(groundShiftRef.current - target) < 0.01) sitSettlingRef.current = false
        } else groundShiftRef.current = groundingStep(groundShiftRef.current, groundNow + visualOffsetYRef.current - sole, delta, floorLiftRef.current - lift)
        floorLiftRef.current = lift
        v.scene.position.y = groundShiftRef.current
      }
    }

    if (isThirdPersonActive && !wasThirdPersonActiveRef.current) {
      // The village rig restores the exact pre-focus pose: trust the stored azimuth like a menu close.
      const cameraRestored = consumeThirdPersonCameraRestored()
      if (teleportCameraResetPendingRef.current) {
        teleportCameraResetPendingRef.current = false
      } else if (!avatarOwnsCameraRef.current && !cameraRestored && cameraNeverPlaced(state.camera.position)) {
        // A fresh page: the camera still stands where the canvas started it, so its angle to the avatar means nothing
        // (it faced a fresh install's newcomer at the floor, away from the first quest). Behind the avatar's own facing
        // instead (lib/landing-camera.ts; Anorak 2 Dec 06:21).
        const landing = landingCameraOrbit(facingAngle.current)
        cameraAzimuth.current = landing.azimuth
        cameraElevation.current = landing.elevation
      } else if (!avatarOwnsCameraRef.current && !cameraRestored) {
        // ─═̷─ Re-anchor only when something else moved the camera while we were
        // away. If the only thing that happened was a 'ui-focused' interlude
        // (menu open/close), the camera position is byte-identical to the last
        // TPS frame, but reconstructing azimuth from offset.atan2 introduces a
        // shoulder-offset bias of ~atan(shoulder/dist) ≈ 8° per close. Skip it.
        const entryOffset = _tempVec.current.copy(state.camera.position).sub(positionRef.current)
        const horizontalDistance = Math.hypot(entryOffset.x, entryOffset.z)
        if (horizontalDistance > 0.001 || Math.abs(entryOffset.y) > 0.001) {
          cameraAzimuth.current = normalizeAngle(Math.atan2(entryOffset.x, entryOffset.z))
          cameraElevation.current = Math.max(
            MIN_ELEVATION,
            Math.min(MAX_ELEVATION, Math.atan2(entryOffset.y - CAMERA_HEIGHT_OFFSET, Math.max(horizontalDistance, 0.0001)))
          )
        }
      }
    } else if (isThirdPersonActive && teleportCameraResetPendingRef.current) {
      teleportCameraResetPendingRef.current = false
    }
    wasThirdPersonActiveRef.current = isThirdPersonActive
    // Ownership ledger: TPS-active sets the flag; 'ui-focused' (frozen camera)
    // leaves it alone, so we still trust avatar-stored azimuth on return; any
    // other state (orbit/noclip/agent-focus) clears it because that state drove
    // the camera somewhere new and we must re-derive on return.
    if (isThirdPersonActive) {
      avatarOwnsCameraRef.current = true
    } else if (inputState !== 'ui-focused') {
      avatarOwnsCameraRef.current = false
    }

    const mobile = getMobileInputSnapshot()

    // Drag look (lib/drag-look.ts): a browser without pointer lock turns the camera by dragging.
    // Third person, free mouse: a right-button turn looks too, before its lock lands (lib/free-mouse-turn.ts).
    if (isThirdPersonActive && (pointerLocked || mobile.lookActive || isDragLookOn() || isFreeMouseTurning())) {
      const mouseDelta = consumeMouseLookDelta()
      // A cinematic (world travel) holds the camera: the look input is dropped, not saved for later.
      if (!getPlayerCinematic() && (mouseDelta.x !== 0 || mouseDelta.y !== 0)) {
        if (stationTurnRef.current?.placement) stationTurnRef.current = null
        const sens = mouseSensitivity * 0.003
        cameraAzimuth.current = normalizeAngle(cameraAzimuth.current - mouseDelta.x * sens)
        cameraElevation.current = Math.max(
          MIN_ELEVATION,
          Math.min(MAX_ELEVATION, cameraElevation.current + mouseDelta.y * sens)
        )
      }
    }

    // E's turn to a station (above): eased; his right button or a cinematic ends it where it is.
    const stationTurn = stationTurnRef.current
    if (stationTurn) {
      if (!isThirdPersonActive || isFreeMouseHeld() || isFreeMouseTurning() || getPlayerCinematic()
        || (stationTurn.placement && (stationTurn.placement.world !== activeWorldId || mobile.lookActive))) {
        stationTurnRef.current = null
      } else {
        // A slow frame while the craft starts must not skip the entire camera turn.
        if (stationTurn.placement) stationTurn.placement.elapsed += Math.min(90, rawDelta * 1000)
        const k = Math.min(1, (stationTurn.placement?.elapsed ?? (performance.now() - stationTurn.start)) / stationTurn.ms)
        const e = easeTurn(k)
        facingAngle.current = normalizeAngle(stationTurn.fromFacing + stationTurn.dFacing * e)
        cameraAzimuth.current = normalizeAngle(stationTurn.fromAz + stationTurn.dAz * e)
        if (stationTurn.placement) cameraElevation.current = THREE.MathUtils.lerp(stationTurn.placement.elevation, stationTurn.placement.endElevation, e)
        if (k >= 1) stationTurnRef.current = null
      }
    }

    // ── Blink + subtle smile + layered ARKit mouth morphs ───────
    const t = state.clock.elapsedTime
    const expr = v?.expressionManager
    if (expr) {
      const lipCtrl = getLipSync(PLAYER_AVATAR_LIPSYNC_ID)
      const lipActive = Boolean(lipCtrl?.isActive)
      const lipState = lipActive && lipCtrl ? lipCtrl.update() : null
      const extraMouth = lipActive && lipCtrl ? (lipCtrl.getMouthWeights?.() ?? null) : null
      const blinkPhase = t % 4
      const blink = (blinkPhase > 3.7 && blinkPhase < 3.9) ? 1 : 0
      const smileAmount = Math.max(0, Math.sin(t * 0.3) * 0.15 + 0.1)

      applyLivingFaceFrame(expr, {
        blink,
        lipState,
        extraMouth,
        mood: { happy: smileAmount, angry: 0, sad: 0, surprised: 0, relaxed: 0.06 },
      })
    }

    // ── Third-person movement + camera ───────────────────────────
    // Zero velocity when not in TPS (prevents stale run animation on view switch)
    if (!isThirdPersonActive) {
      useMobileControls.getState().clearJumpQueue() // a tap made where nothing jumps must not fire on coming back
      velocityRef.current.set(0, 0, 0)
      isMovingRef.current = false
    }

    if (isThirdPersonActive) {
      const keys = getKeys() as Record<string, boolean>
      let { forward, backward, left, right, sprint, slow } = keys
      let mobileMoveX = mobile.moveX
      let mobileMoveZ = mobile.moveZ
      let mobileSprint = mobile.sprint
      const staleMoveHeld = Boolean(forward || backward || left || right || Math.abs(mobileMoveX) > 0.03 || Math.abs(mobileMoveZ) > 0.03)
      if (movementSuppressedUntilReleaseRef.current) {
        if (staleMoveHeld) {
          forward = false
          backward = false
          left = false
          right = false
          sprint = false
          mobileMoveX = 0
          mobileMoveZ = 0
          mobileSprint = false
        } else {
          movementSuppressedUntilReleaseRef.current = false
        }
      }

      // A cinematic (world travel, world-travel.ts): the keys do nothing; the page walks the avatar.
      const cinematic = getPlayerCinematic()
      if (cinematic) {
        forward = false
        backward = false
        left = false
        right = false
        sprint = false
        slow = false
        mobileMoveX = 0
        mobileMoveZ = 0
        mobileSprint = false
      }

      // Party combat: knocked down by another player, you lie still until you get up (PartyCombatLayer).
      if (localCombatPose()?.down) {
        forward = false
        backward = false
        left = false
        right = false
        sprint = false
        mobileMoveX = 0
        mobileMoveZ = 0
        mobileSprint = false
      }

      const pace = getDefaultPace()
      const speedMult = sprint || mobileSprint ? TPS_SPRINT_MULT : slow ? TPS_WALK_MULT : 1
      const me = getLocalSessionId()
      if (me && (cinematic || isWorldTravelActive())) endIceChill(me)
      const chilled = Boolean(me) && iceChillActive(me)
      const currentSpeed = cinematic
        ? cinematic.speed
        : locomotionSpeed(PACE_SPEED[pace] * speedMult * moveSpeedMulRef.current, false, chilled)

      // Camera forward, and the move, from the same basis the clip choice uses (move-side.ts).
      const az = cameraAzimuth.current
      const moveZ = (forward ? 1 : 0) - (backward ? 1 : 0) + mobileMoveZ
      const moveX = (right ? 1 : 0) - (left ? 1 : 0) + mobileMoveX
      const stick = stickWorldMove(moveX, moveZ, az)
      const camForward = _camFwd.current.set(stick.fx, 0, stick.fz)
      const camRight = _camRt.current.set(-camForward.z, 0, camForward.x) // perpendicular right
      const moveDir = _moveDir.current.set(stick.x, 0, stick.z)
      if (cinematic?.target) {
        const toX = cinematic.target[0] - positionRef.current.x
        const toZ = cinematic.target[1] - positionRef.current.z
        const away = Math.hypot(toX, toZ)
        if (away > 0.08) moveDir.set(toX / away, 0, toZ / away)
      }

      const wantsToMove = moveDir.lengthSq() > 0.001
      wantsToMoveRef.current = wantsToMove
      const dashing = wantsToMove && (sprint || mobileSprint)
      // Coast in the last requested gait when the keys come up together, never in slow motion (coastGait, below, once this frame's speed is final). A scripted trip sets its own speed.
      if (cinematic) gaitRef.current = undefined
      else if (wantsToMove) gaitRef.current = playerGait(pace, dashing, slow)
      if (dashing !== wasDashing.current) dashLoopSet(dashing)
      // The first quests' Dash step listens (FirstQuestsLayer): a dash begun, moving with Dash or Shift held.
      if (dashing && !wasDashing.current) window.dispatchEvent(new Event('oasis:player-dash'))
      wasDashing.current = dashing
      const targetIntensity = dashing ? (TPS_SPRINT_MULT - 1) / 3 : 0
      sprintRef.current.multiplier = speedMult
      // Armed, the body keeps facing the aim and its legs go the way it moves (backwards on S, sideways on A and D:
      // move-side.ts). The owner, 30 Nov, Firebolt in hand: holding S the walk and the aim turned the body opposite
      // ways every frame and it settled sideways, "walking left... even though it's actually coming towards the
      // camera". Without the directional clips (not loaded yet) the body turns to where it walks instead; never both.
      // Only with 'Lock on to the aim' (off by default): otherwise armed moves and turns like unarmed (body-facing.ts).
      const armedLegs = !!armedWeapon()
      const lockOn = settings.combatLockOn === true
      const legsController = animControllerRef.current
      if (armedLegs && lockOn) legsController?.preloadMoveClips()
      const faceAim = legsStrafe({ armed: armedLegs, lockOn, directionalClips: !!legsController?.moveClipsReady() })
      // The stick's own axes (a phone pull-back, or S). A cinematic has replaced moveDir with its target, so that
      // direction wins; otherwise the tested chooser (clipSideForStick) so a small sideways bias stays the back jog.
      const stickSide = cinematic?.target
        ? moveSideFor(Math.atan2(moveDir.x, moveDir.z), Math.atan2(camForward.x, camForward.z))
        : clipSideForStick(moveX, moveZ, az)
      legsController?.setMoveSide(faceAim && wantsToMove ? stickSide : null)
      if (wantsToMove && getPlayerSpellCasting()) {
        setPlayerSpellCasting(false)
      }
      if (wantsToMove) {
        moveDir.normalize()
        const targetVelocity = _tempVec.current.copy(moveDir).multiplyScalar(currentSpeed)
        velocityRef.current.lerp(targetVelocity, 1 - Math.exp(-8 * delta))
        isMovingRef.current = true

        // Face movement direction (smooth rotation); armed with its directional clips, it faces the aim (below).
        if (!faceAim) {
          const targetAngle = Math.atan2(moveDir.x, moveDir.z)
          let angleDiff = targetAngle - facingAngle.current
          while (angleDiff > Math.PI) angleDiff -= Math.PI * 2
          while (angleDiff < -Math.PI) angleDiff += Math.PI * 2
          facingAngle.current += angleDiff * Math.min(10 * delta, 1)
        }
      } else {
        velocityRef.current.lerp(_zeroVec.current.set(0, 0, 0), 1 - Math.exp(-8 * delta))
        if (velocityRef.current.lengthSq() < 0.001) velocityRef.current.set(0, 0, 0)
        isMovingRef.current = velocityRef.current.lengthSq() > 0.01
      }
      // Armed: the body turns to where the camera looks (a shooter's stance) while it moves on its directional clips and
      // while it casts; moving without them it faces where it walks (above), so the two turns never fight. Standing still
      // it stays, and turning the view orbits around it (the owner, 5 Dec: 'I would see myself when I rotated around, and
      // my avatar would stay'; lib/forge/body-facing.ts).
      if (bodyFacesAim({ armed: armedLegs, lockOn, directionalClips: faceAim, moving: wantsToMove, casting: getPlayerSpellCasting() })) {
        const aimAngle = Math.atan2(camForward.x, camForward.z)
        let aimDiff = aimAngle - facingAngle.current
        while (aimDiff > Math.PI) aimDiff -= Math.PI * 2
        while (aimDiff < -Math.PI) aimDiff += Math.PI * 2
        facingAngle.current += aimDiff * Math.min(12 * delta, 1)
      }

      // The jump (Space by default): one press, off the ground only when standing on it; not in a cinematic, knocked
      // down or mid-roll. The body keeps its run in the air and lands on whatever is under it (lib/forge/jump.ts).
      const jumpHeld = Boolean(keys.jump)
      const jumpTap = takeMobileJumpTap() || keyTap
      let jumpPressed = jumpPressedNow(jumpHeld, jumpKeyDownRef.current, jumpTap) && !cinematic && !localCombatPose()?.down && !rollMotionRef.current
      jumpKeyDownRef.current = jumpHeld

      // Apply velocity to position
      const stepFromX = positionRef.current.x
      const stepFromZ = positionRef.current.z
      // Use the ordinary collision path. Keep the extra reach out of the walking velocity.
      const stepVelocity = _tempVec.current.copy(velocityRef.current)
      const jumping = isAirborne(bodyRef.current, groundRef.current) ? jumpingRef.current : jumpPressed
      const carry = jumping && wantsToMove && !dashing && !cinematic && !rollMotionRef.current &&
        carryJump(stepVelocity, moveDir, currentSpeed)
      positionRef.current.addScaledVector(stepVelocity, delta)
      // A world without ground (Floating Isle, Neon Harbor): no stepping off its surfaces into the sky or the sea
      // (lib/forge/ground-guard.ts). Along an edge the player slides; the blocked part of the speed is dropped.
      const geometry = solidsOn()
        ? craftWalk.index({ world: sceneWorldKey, scene: state.scene, craftedScenes: worldState.craftedScenes,
            placedCatalogAssets: worldState.placedCatalogAssets, worldConjuredAssetIds: worldState.worldConjuredAssetIds,
            transforms: worldState.transforms, groundPresetId: worldState.groundPresetId,
            groundTiles: worldState.groundTiles, terrainRelief: terrainHasRelief,
            renderedGroundPresets: renderedGroundPresetIds(worldState.customGroundPresets), version: geometryVersion })
        : null
      const solids = geometry ? withBodySolids(geometry, bodySolids(sceneWorldKey, Object.values(getVillageAnchors()))) : null
      // A live slide stage owns the floor. Inside the stage and the stand's margin,
      // that height is the support. Past both, a saved base is not. The stage calls the return.
      const world = (solids?.groundless || slideStageGoverns()) && canReturnAfterFall(settings.returnAfterFall, isThirdPersonActive,
        state.gl.xr.isPresenting, Boolean(cinematic || rollMotionRef.current || isWorldTravelActive()))
        ? fallWorldId(worldState) : null
      const history = world && fallHistoryKey(world, useCollabSession.getState())
      const recovery = history && solids ? {
        world: history, course: worldState, relief: terrainHasRelief,
        solids: history === world ? solids : withRoomBodies(solids),
      } : null
      const walking = worldState.groundPresetId === 'none' && guardWalkingEdge(bodyRef.current, groundRef.current, jumpPressed)
      // Only a settled jump course can trade the island lip for a checked return.
      const courseStep = walking && worldState.worldZoneStarts?.length && !solids?.loading && !arrival.waiting
        ? recovery : null
      if (walking && !courseStep &&
          (positionRef.current.x !== stepFromX || positionRef.current.z !== stepFromZ)) {
        // Every change of the crafted scenes, not their count: a scene removed and re-made kept the count and the old
        // answers (the owner boxed in on the Studio's floor, 1 Dec).
        const key = `${sceneWorldKey}|${geometryVersion(worldState.craftedScenes, worldState.transforms)}`
        const feetY = positionRef.current.y
        const open = openFloorRef.current
        const openKey = openFloorKey(sceneWorldKey)
        if (open.world !== openKey) Object.assign(open, { world: openKey, walked: false })
        open.raise = bodyRef.current.y - sampleTerrainHeightAt(terrainHeightsRef.current, stepFromX, stepFromZ)
        const step = guardStep(stepFromX, stepFromZ, positionRef.current.x, positionRef.current.z, (x, z) => {
          if (slideFloorAt(x, z) !== null) return true
          if (solids?.surfaces) {
            if (solids.surfaces.floor(x, z, feetY + STEP) !== null) return true
            return groundUnder(state.scene, key, x, z, feetY) ?? false
          }
          return groundUnder(state.scene, key, x, z, feetY)
        }, solids?.loading ? undefined : open) // a floor still loading is not the open floor
        if (step.blocked) {
          if (step.x !== positionRef.current.x) velocityRef.current.x = 0
          if (step.z !== positionRef.current.z) velocityRef.current.z = 0
          positionRef.current.x = step.x
          positionRef.current.z = step.z
        }
      }

      // Reveal-roll forward slide: avatar tweens 3m in facing direction over
      // the roll clip's duration. Eased so the slide feels natural (faster at
      // start, slower at end). Cleared automatically when the roll completes.
      const rm = rollMotionRef.current
      if (rm) {
        const elapsed = performance.now() - rm.startMs
        const t = Math.min(1, elapsed / Math.max(1, rm.durationMs))
        // easeOutCubic — most of the slide happens early, settles smoothly
        const ease = 1 - Math.pow(1 - t, 3)
        positionRef.current.x = rm.startPos.x + rm.forward.x * rm.distance * ease
        positionRef.current.z = rm.startPos.z + rm.forward.z * rm.distance * ease
        if (t >= 1) rollMotionRef.current = null
      }

      // Moved more than any step since last frame (a teleport, a world switch, a portal): the feet start where it was put.
      const last = lastXZRef.current
      const landed = !last || Math.hypot(stepFromX - last[0], stepFromZ - last[1]) > 2
      if (landed) {
        openFloorRef.current.walked = false
        bodyRef.current = { y: positionRef.current.y, vy: 0 }
        powerjumpAirborneRef.current = false
        powerjumpPeakFallRef.current = 0
        powerjumpBroadcastRef.current.untilMs = 0
        arrival.begin(stepFromX, stepFromZ)
      } else if (solids?.loading) {
        const under = sampleTerrainHeightAt(terrainHeightsRef.current, stepFromX, stepFromZ)
        arrival.holdLostFloor(solids, stepFromX, stepFromZ, bodyRef.current.y, under, !isAirborne(bodyRef.current, groundRef.current),
          terrainCarries(worldState.groundTiles, terrainHasRelief, stepFromX, stepFromZ, under, renderedGroundPresetIds(worldState.customGroundPresets)))
      }
      // Solid things (lib/forge/solids.ts; the owner 27 Nov and 6 Dec): the step slides along walls and steps up onto
      // tops within a step; straight into a wall, the speed into it is dropped so the body stands instead of running.
      if (solids) {
        let moved = moveWithSolids(solids, stepFromX, stepFromZ, positionRef.current.x, positionRef.current.z, bodyRef.current.y)
        if (courseStep && (moved.x !== stepFromX || moved.z !== stepFromZ)) {
          moved = fall.guardCourseStep(courseStep, stepFromX, stepFromZ, bodyRef.current.y, moved, solids)
        }
        if (moved.blocked && delta > 0) {
          velocityRef.current.x = (moved.x - stepFromX) / delta
          velocityRef.current.z = (moved.z - stepFromZ) / delta
          if (carry) velocityRef.current.clampLength(0, currentSpeed)
        }
        positionRef.current.x = moved.x
        positionRef.current.z = moved.z
        if (moved.feetY > bodyRef.current.y && bodyRef.current.vy === 0) bodyRef.current = { y: moved.feetY, vy: 0 }
      }
      // Measure the horizontal step after the edge guard and wall slide, before any teleport.
      const travelled = dashing ? Math.hypot(positionRef.current.x - stepFromX, positionRef.current.z - stepFromZ) : 0
      sprintRef.current.intensity = dashViewIntensity(sprintRef.current.intensity, targetIntensity, delta, travelled, currentSpeed * delta)
      lastXZRef.current = [positionRef.current.x, positionRef.current.z]
      const terrainY = sampleTerrainHeightAt(terrainHeightsRef.current, positionRef.current.x, positionRef.current.z)
      const fromFloor = groundRef.current
      groundRef.current = arrival.floor(solids, positionRef.current.x, positionRef.current.z,
        bodyRef.current.y, terrainY, bodyRef.current.vy)

      if (world && recovery) {
        const now = performance.now()
        const result = fall.step({
          ...recovery,
          x: positionRef.current.x, z: positionRef.current.z, yaw: facingAngle.current,
          body: bodyRef.current, dt: delta, ground: groundRef.current, terrainY,
          waiting: arrival.waiting, openFloor: openFloorRef.current.walked,
        }, now)
        groundRef.current = result.ground
        if (result.back) {
          returningRef.current = true
          try { requestPlayerAvatarTeleport(spawnPose(result.back)) }
          finally { returningRef.current = false }
          bodyRef.current = { y: result.ground, vy: 0 }
          powerjumpAirborneRef.current = false
          powerjumpPeakFallRef.current = 0
          powerjumpBroadcastRef.current.untilMs = 0
          rollMotionRef.current = null
          jumpPressed = false
          requestCompanionReturn(world, result.back, now)
        }
      } else {
        fall.reset()
      }
      if (solids?.groundless && !landed) {
        groundRef.current = launchFloor(bodyRef.current, fromFloor, groundRef.current, jumpPressed)
      }
      // Armed with Powerjump ('sky-leap') and already in the air, the press is a fresh take-off (a mana point); on the ground it is the plain jump below.
      const leapt = skyLeap({ pressed: jumpPressed, body: bodyRef.current, ground: groundRef.current, x: positionRef.current.x, z: positionRef.current.z })
      if (leapt) bodyRef.current = leapt
      if (leapt) {
        powerjumpAirborneRef.current = true
        powerjumpPeakFallRef.current = 0
        powerjumpBroadcastRef.current = {
          seq: (powerjumpBroadcastRef.current.seq + 1) % 10,
          untilMs: performance.now() + POWERJUMP_HOLD_MS,
        }
      }
      const prevVy = bodyRef.current.vy
      const jumpStep = bodyStep(bodyRef.current, groundRef.current, delta, jumpPressed)
      bodyRef.current = jumpStep.body
      const nowAirborne = isAirborne(jumpStep.body, groundRef.current)
      if (powerjumpAirborneRef.current && prevVy < 0) {
        powerjumpPeakFallRef.current = Math.max(powerjumpPeakFallRef.current, -prevVy)
      }
      if (powerjumpAirborneRef.current && !nowAirborne) {
        const impactSpeed = Math.max(4, powerjumpPeakFallRef.current)
        powerjumpAirborneRef.current = false
        powerjumpPeakFallRef.current = 0
        powerjumpBroadcastRef.current.untilMs = 0
        window.dispatchEvent(new CustomEvent('oasis:sky-leap-land', {
          detail: { x: positionRef.current.x, y: jumpStep.body.y, z: positionRef.current.z, impactSpeed, sourceId: 'local' },
        }))
        playSkyLeapLandSound(impactSpeed)
      }
      jumpingRef.current = nowAirborne && (jumpStep.tookOff || Boolean(leapt) || jumpingRef.current)
      if (me && fellOutOfChill(nowAirborne, jumpingRef.current, jumpStep.body.vy)) endIceChill(me)
      // The first quests' Jump step listens (FirstQuestsLayer): only a real take-off, not a press that could not jump.
      if (jumpStep.tookOff) window.dispatchEvent(new Event('oasis:player-jump'))
      positionRef.current.y = bodyRef.current.y
      {
        const px = positionRef.current.x
        const pz = positionRef.current.z
        const inBounds = Math.abs(px) <= TERRAIN_WORLD_SIZE / 2 && Math.abs(pz) <= TERRAIN_WORLD_SIZE / 2
        const solidFloor = solids ? floorAt(solids, px, pz, bodyRef.current.y) : null
        const terrainSupports = worldState.groundPresetId !== 'none'
          ? inBounds
          : terrainCarries(worldState.groundTiles, terrainHasRelief, px, pz, terrainY)
        standingSupportRef.current = !arrival.waiting && !solids?.loading && (solidFloor !== null || terrainSupports)
      }

      // ── Position camera behind avatar using spherical coords ───
      // Below 0 is the first-person end, only with a free mouse: leaving that mode brings the camera back out.
      if (cameraZoomTarget.current < 0 && !useInputManager.getState().freeMouse) cameraZoomTarget.current = 0
      cameraZoom.current += (cameraZoomTarget.current - cameraZoom.current) * (1 - Math.exp(-TPS_ZOOM_SMOOTHING * delta))
      const zoomFraming = smoothstep01(cameraZoom.current / DEFAULT_TPS_CAMERA_ZOOM)
      const el = cameraElevation.current
      // Heights follow the avatar's own height; the camera sits over the right shoulder, a little closer, so the
      // crosshair is beside the head, not on it (combat-stance.ts). Always, armed or not: it used to slide over only
      // when armed, so the demo's preview (Firebolt in hand on landing) and the commons (nothing armed) framed the
      // same player two ways (the owner, 30 Nov: "which one is the real one?"; he prefers the shoulder). Zoomed all
      // the way in: centred.
      const targetCameraHeight = v && avatarPoseReady ? measuredHeightRef.current : REFERENCE_AVATAR_HEIGHT
      cameraHeightRef.current = easeAvatarCameraHeight(cameraHeightRef.current, targetCameraHeight, delta)
      const k = cameraHeightScaleFrom(cameraHeightRef.current)
      aimBlendRef.current += (1 - aimBlendRef.current) * (1 - Math.exp(-6 * delta))
      const aim = aimBlendRef.current
      const dist = tpsZoomToDistance(cameraZoom.current) * THREE.MathUtils.lerp(1, 0.82, aim * zoomFraming)
      const heightOffset = THREE.MathUtils.lerp(TPS_CLOSE_CAMERA_HEIGHT_OFFSET, CAMERA_HEIGHT_OFFSET, zoomFraming) * k
      const shoulderWeight = phoneCamera ? zoomFraming * phoneShoulderWeight(dist) : zoomFraming
      const shoulder = THREE.MathUtils.lerp(TPS_CLOSE_SHOULDER_OFFSET, CAMERA_SHOULDER_OFFSET, shoulderWeight) + 0.95 * k * aim * shoulderWeight
      const shoulderOffset = phoneCamera && state.camera instanceof THREE.PerspectiveCamera
        ? phoneShoulderShift(shoulder, dist * Math.cos(el), state.camera.fov, state.camera.aspect)
        : shoulder
      const lookAhead = THREE.MathUtils.lerp(TPS_CLOSE_LOOK_AHEAD, CAMERA_LOOK_AHEAD, zoomFraming)
      const lookTargetHeight = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(TPS_CLOSE_LOOK_TARGET_HEIGHT, CAMERA_LOOK_TARGET_HEIGHT, zoomFraming) * k,
        1.6 * k,
        aim,
      )
      const offset = _cameraOffset.current.set(
        Math.sin(az) * Math.cos(el) * dist,
        Math.sin(el) * dist + heightOffset,
        Math.cos(az) * Math.cos(el) * dist,
      )
      cameraShoulder.current = shoulderOffset
      offset.addScaledVector(camRight, shoulderOffset)

      // The camera's own focus: the body's place, with its height eased so a stair's step is not a jump of the view.
      // Yaw and pitch (az, el) are used above exactly as the mouse set them: no lag there.
      cameraFocusYRef.current = followCameraY(cameraFocusYRef.current, positionRef.current.y, delta, isAirborne(bodyRef.current, groundRef.current))
      const focus = cameraFocusRef.current.copy(positionRef.current)
      focus.y = cameraFocusYRef.current
      const lookTarget = _lookTarget.current.copy(focus).add(cameraLagRef.current)
      lookTarget.addScaledVector(camRight, shoulderOffset)
      lookTarget.addScaledVector(camForward, lookAhead)
      lookTarget.y += lookTargetHeight

      state.camera.position.copy(focus).add(cameraLagRef.current).add(offset)
      // The first-person end of the zoom (third person, free mouse; lib/camera-modes.ts): the camera goes to the
      // eyes, a little in front of them, looking where the third-person camera looked; the body is hidden from halfway
      // in, so the camera never shows the inside of the head.
      const fp = firstPersonBlend(cameraZoom.current)
      if (fp > 0) {
        const feet = _fpFeet.current.copy(focus).add(cameraLagRef.current)
        const eye = firstPersonCamera(feet, cameraHeightRef.current, az, el, k)
        state.camera.position.lerp(_fpPos.current.set(eye.position.x, eye.position.y, eye.position.z), fp)
        lookTarget.lerp(_fpPos.current.addScaledVector(_fpLook.current.set(eye.look.x, eye.look.y, eye.look.z), 10), fp)
        if (firstPersonBodyHidden(fp)) group.visible = false
      }
      state.camera.lookAt(lookTarget)

      // ── Sprint VFX: FOV ramp + camera shake (same feel as noclip) ──
      const si = Math.max(0, sprintRef.current.intensity)
      const cam = state.camera as THREE.PerspectiveCamera
      if (cam.isPerspectiveCamera) {
        const baseFov = settings.fov
        const targetFov = baseFov + si * 15  // sprint widens FOV
        cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-3 * delta))
        if (wantsToMove && si > 0.05) {
          cam.position.add(dashShake(dashOffset.current, state.clock.elapsedTime, si))
        }
      }

      if (fp < 1) {
        const continuousGround = terrainHasRelief || worldState.groundPresetId !== 'none'
        const halfSize = TERRAIN_WORLD_SIZE / 2
        pullOrbitCameraAboveGround(state.camera.position, lookTarget, (x, z) => {
          if (Math.abs(x) > halfSize || Math.abs(z) > halfSize) return -Infinity
          const ty = terrainHasRelief ? sampleTerrainHeightAt(terrainHeightsRef.current, x, z) : 0
          if (!continuousGround && !terrainCarries(worldState.groundTiles, terrainHasRelief, x, z, ty, renderedGroundPresetIds(worldState.customGroundPresets))) return -Infinity
          return ty
        })
      }
      if (cam.isPerspectiveCamera) {
        let cut = 0
        if (geometry?.walls && !fp && !cinematic && !isWorldTravelActive()) {
          cut = followRoomCamera(cam, positionRef.current, cameraHeightRef.current, roomFollow.current, delta,
            geometry.walls, geometry.surfaces)
        } else {
          roomFollow.current.shift = roomFollow.current.hold = roomFollow.current.clearance = 0
        }
        if (fp < 1 && !cinematic && !isWorldTravelActive() && usePresentationState.getState().phase === 'walking') {
          if (followSlideCamera(cam.position, positionRef.current, k, slideFollow.current, delta)) group.visible = false
        } else {
          slideFollow.current.reach = Infinity
        }
        setRoomCutaway(cam, cut)
        cam.near = nearForView(cam)
        cam.updateProjectionMatrix()
      }
    }

    if (!isThirdPersonActive) {
      cameraFocusYRef.current = null // the next time the camera follows, it starts at the body
      visualYRef.current = null
      visualOffsetYRef.current = 0
      // Held down in a menu and still down when it closes is no fresh press: he does not jump on coming back.
      jumpKeyDownRef.current = Boolean(getKeys().jump)
      lastXZRef.current = null
      // A menu or a panel over the third-person view is a pause: the body keeps its height (on a roof, a stair, a
      // crafted floor) instead of dropping to the terrain under it (avatarFrame 'hold'; Tyler, 19 Dec).
      if (avatarFrame === 'terrain') {
        standingSupportRef.current = false
        positionRef.current.y = sampleTerrainHeightAt(
          terrainHeightsRef.current,
          positionRef.current.x,
          positionRef.current.z,
        )
      }
    }

    // ── Sync group transform to position ref ─────────────────────
    // While a cut-short dance is still handing its place over, a turn must pivot about the hips,
    // in the same frame as the turn,
    // not about the character's origin (a half turn would throw the body a metre in one frame).
    const residual = animControllerRef.current?.getRootResidual()
    if (residual && rootFacingRef.current !== null && rootFacingRef.current !== facingAngle.current && (residual.x !== 0 || residual.z !== 0)) {
      const before = localToWorldXZ(residual.x, residual.z, rootFacingRef.current)
      const after = localToWorldXZ(residual.x, residual.z, facingAngle.current)
      positionRef.current.x += before.x - after.x
      positionRef.current.z += before.z - after.z
      cameraLagRef.current.x -= before.x - after.x
      cameraLagRef.current.z -= before.z - after.z
    }
    rootFacingRef.current = facingAngle.current
    // Drawn height: eased on foot (a stair is not a pop), exact in every other mode; the real position is untouched.
    visualYRef.current = isThirdPersonActive
      ? followBodyVisualY(visualYRef.current, positionRef.current.y, delta, isAirborne(bodyRef.current, groundRef.current))
      : null
    visualOffsetYRef.current = visualYRef.current === null ? 0 : visualYRef.current - positionRef.current.y
    group.position.set(positionRef.current.x, positionRef.current.y + visualOffsetYRef.current, positionRef.current.z)
    group.rotation.y = facingAngle.current
    setPlayerAvatarPose({
      position: [positionRef.current.x, positionRef.current.y, positionRef.current.z],
      yaw: facingAngle.current,
      forward: [Math.sin(facingAngle.current), 0, Math.cos(facingAngle.current)],
      grounded: canStandForArrival({
        avatarFrame,
        bodyY: bodyRef.current.y,
        bodyVy: bodyRef.current.vy,
        groundY: groundRef.current,
        supported: standingSupportRef.current,
        rolling: Boolean(rollMotionRef.current),
        powerjumpAirborne: powerjumpAirborneRef.current,
      }),
    })
    setOwnerWalks(wantsToMoveRef.current)
    setPlayerCameraOrbit(cameraAzimuth.current, cameraElevation.current, cameraZoomTarget.current)

    // ── Animation state machine ──
    if (animControllerRef.current) {
      const speed = velocityRef.current.length()
      // No key held: by the speed it has now, braked and stopped by walls, so not one frame of a slow sprint is shown or sent.
      if (!wantsToMoveRef.current && gaitRef.current) gaitRef.current = coastGait(gaitRef.current, speed, animControllerRef.current.naturalSpeed(gaitRef.current))
      // Warm the full jump pack once walking starts. A first jump can still request its clip directly.
      // In the air: use the jump clip and no gait (moving would cancel the clip); landed, back
      // to standing and the next frame picks the walk or run. A cast, the mana dance or a hit keeps its own clip.
      const jumpController = animControllerRef.current
      const worldLoaded = isViewMode ? viewingMeta?.id === viewingWorldId : worldReady
      if (worldLoaded && speed > PLAYER_IDLE_SPEED && jumpClipLoadedForRef.current !== jumpController) {
        jumpClipLoadedForRef.current = jumpController
        requestAnimationFrame(() => {
          if (animControllerRef.current === jumpController) void jumpController.preloadClip(JUMP_CLIP)
        })
      }
      const airborne = isAirborne(bodyRef.current, groundRef.current)
      // A jump, or a real fall (not a short step down): the air clip.
      const flying = airborne && (bodyRef.current.vy > 0 || bodyRef.current.y - groundRef.current > 0.4)
      if (flying && !wasAirborneRef.current && !getPlayerSpellCasting() && !getPlayerManaRecharging() && !localCombatPose()) {
        void jumpController.preloadClip(JUMP_CLIP).then(ok => {
          if (ok && isAirborne(bodyRef.current, groundRef.current)) animControllerRef.current?.transitionTo('custom', JUMP_CLIP)
        })
      }
      wasAirborneRef.current = flying
      if (!airborne && jumpController.state === 'custom' && jumpController.customAnimationId === JUMP_CLIP) jumpController.transitionTo('idle')
      if (!airborne) jumpController.updateFromVelocity(speed, gaitRef.current)
      // Jogging into a turn, it leans into it (the owner, 26 Nov: the jog's lean left and right). Its facing angle
      // growing turns it to its left (checked headless: the curve's middle is then on its left). A margin either way
      // so it doesn't flicker on a straight run.
      const turn = turnRef.current
      if (turn.last !== null && delta > 0) {
        const rate = normalizeAngle(facingAngle.current - turn.last) / delta
        turn.rate += (rate - turn.rate) * Math.min(1, delta * 8)
      }
      turn.last = facingAngle.current
      const side = Math.abs(turn.rate) > (turn.side ? 0.6 : 1.2) ? (turn.rate > 0 ? 'left' : 'right') : null
      if (side !== turn.side) { turn.side = side; animControllerRef.current.setLean(side) }

      // Party combat: a hit from another player flinches you, a lethal one knocks you down (Death 02 default, alternating with Death 01).
      const combatPose = localCombatPose()
      const resolvedPose = resolveCombatPoseClip(koClipStateRef.current, combatPose, COMBAT_FLINCH_CLIP)
      koClipStateRef.current = resolvedPose.state
      const combatClip = resolvedPose.clip
      if (combatClip !== combatClipRef.current) {
        combatClipRef.current = combatClip
        const controller = animControllerRef.current
        if (combatClip) {
          void controller.preloadClip(combatClip).then(ok => {
            if (ok && combatClipRef.current === combatClip) {
              animControllerRef.current?.transitionTo('custom', combatClip, { loop: false })
            } else if (!ok && combatClip === DEFAULT_DEATH_CLIP && combatClipRef.current === combatClip) {
              // Pin fallback for this KO (and body) so subsequent frames never re-request Death 02 or re-transition.
              koClipStateRef.current = markDeathClipFallback(koClipStateRef.current)
              combatClipRef.current = ALT_DEATH_CLIP
              void controller.preloadClip(ALT_DEATH_CLIP).then(altOk => {
                if (altOk && combatClipRef.current === ALT_DEATH_CLIP) {
                  animControllerRef.current?.transitionTo('custom', ALT_DEATH_CLIP, { loop: false })
                }
              })
            }
          })
        } else if (controller.state === 'custom') {
          controller.transitionTo('idle')
        }
      }
      // Never left lying: no knock-down and no flinch, yet the body still plays one of them (a clip that finished
      // loading late, a pose set elsewhere): stand up. (The owner, 28 Nov: lay there until his next cast.)
      if (!combatClip && animControllerRef.current.state === 'custom') {
        const playing = animControllerRef.current.customAnimationId
        if ((playing && DEATH_CLIPS.has(playing)) || playing === COMBAT_FLINCH_CLIP) animControllerRef.current.transitionTo('idle')
      }

      let spellCastJustEnded = false
      if (playerSpellCasting) {
        if (!spellAnimationActiveRef.current) {
          spellAnimationActiveRef.current = true
          manaRechargeAnimationActiveRef.current = false
          // Each spell its own gesture (combat-stance.ts): a hurled fireball, an ice punch, the gun's recoil.
          const gesture = castGestureFor(useOasisStore.getState().selectedSpellId)
          const gestureClip = gesture.clip || SPELL_CAST_ANIMATION_ID
          // The machine gun plays no clip: the held aim pose stays (legs walking) and each round kicks the rifle
          // itself (combat-stance.ts gunKick). Looping the pistol clip gave one slow 0.6 s arm swing per seven
          // rounds (the owner, 5 Dec: "only the shot part", not the raise).
          if (armedWeapon() !== 'gun') animControllerRef.current.preloadClip(gestureClip).then(ok => {
            if (ok && getPlayerSpellCasting()) {
              animControllerRef.current?.transitionTo('custom', gestureClip, { loop: gesture.loop })
            }
          })
        }
      } else if (spellAnimationActiveRef.current) {
        spellAnimationActiveRef.current = false
        spellCastJustEnded = true
      }

      // Mana recharge borrows the capoeira clip until we have a bespoke ritual animation.
      if (playerManaRecharging && !playerSpellCasting) {
        if (!manaRechargeAnimationActiveRef.current) {
          manaRechargeAnimationActiveRef.current = true
          animControllerRef.current.preloadClip(MANA_RECHARGE_ANIMATION_ID).then(ok => {
            if (ok && getPlayerManaRecharging() && !getPlayerSpellCasting()) {
              animControllerRef.current?.transitionTo('custom', MANA_RECHARGE_ANIMATION_ID)
            }
          })
        }
      } else if (manaRechargeAnimationActiveRef.current) {
        manaRechargeAnimationActiveRef.current = false
        if (speed < 0.05 && !playerSpellCasting) {
          animControllerRef.current.transitionTo('idle')
        }
      }

      // ── Armed weapon & combat stances (Fire/Ice single-hand, Lightning two-hand, Kick/Punch melee, Machine Gun) ──
      const selectedSpell = useOasisStore.getState().selectedSpellId
      const armedNow = armedWeapon()
      if (armedNow !== lastArmedRef.current) {
        heldGunRef.current?.set(armedNow === 'gun')
        // The rifle held up in both hands while standing, walking and running (the walk keeps the legs); the shot's
        // recoil (a custom clip) has its own arms. The owner, 30 Nov: walking, "they don't hold the gun".
        // The held frame is the shot's first one (ual-pistol-shoot), so holding and firing look alike; the rifle's
        // own orientation in the hand is combat-stance.ts's MODEL_FIX (measured in this pose, 30 Nov).
        animControllerRef.current.setUpperHold(armedNow === 'gun' ? 'ual-pistol-shoot' : null, 0.05)
        if (animControllerRef.current.state === 'custom' && animControllerRef.current.customAnimationId === GUN_AIM_CLIP) {
          animControllerRef.current.transitionTo('idle')
        }
        lastArmedRef.current = armedNow
      }
      if (selectedSpell !== lastSpellIdRef.current) {
        lastSpellIdRef.current = selectedSpell
        for (const clipId of stancePreloadClips(selectedSpell)) {
          void animControllerRef.current.preloadClip(clipId)
        }
      }

      // Standing armed stance & cast/melee gesture lifecycle (combat-stance.ts: stepCombatGestureAndStance).
      const stanceCtrl = animControllerRef.current
      stepCombatGestureAndStance(stanceCtrl, gestureStanceRefs.current, {
        selectedSpell,
        playerSpellCasting: Boolean(playerSpellCasting),
        spellCastJustEnded,
        canStandBase: !airborne && speed <= 0.1 && !isMovingRef.current && !rollMotionRef.current
          && !combatPose && !playerManaRecharging && !getPlayerCinematic(),
        animNowMs: animClockMsRef.current,
        isControllerCurrent: () => animControllerRef.current === stanceCtrl,
      })

      // A seated player keeps the pose while opening a conversation. Movement, a jump or another pose ends it.
      const controller = animControllerRef.current
      const current = controller.customAnimationId
      const sitting = current === GROUND_SIT_CLIP
      const dancing = current !== null && DANCE_CLIPS.includes(current)
      const inArmedStance = current !== null && STANCE_CLIPS.has(current)
      const sitPressed = sitKeyPressedRef.current
      sitKeyPressedRef.current = false
      const canSit = !airborne && !isMovingRef.current && !getPlayerCinematic() && !rollMotionRef.current
        && !combatPose && !playerSpellCasting && !playerManaRecharging
      const readyToSit = inputState === 'third-person' && canSit && (current === null || dancing || inArmedStance)
      if (!readyToSit) pendingSitRef.current = null
      if (sitting && (!canSit || sitPressed)) controller.transitionTo('idle')
      if (sitPressed && readyToSit) {
        if (pendingSitRef.current === controller) {
          pendingSitRef.current = null
        } else {
          pendingSitRef.current = controller
          void controller.preloadClip(GROUND_SIT_CLIP).then(ok => {
            if (!ok && pendingSitRef.current === controller) pendingSitRef.current = null
          })
        }
      }
      if (pendingSitRef.current === controller && controller.getClipDuration(GROUND_SIT_CLIP) !== null) {
        pendingSitRef.current = null
        gestureStanceRefs.current.armedStance = INITIAL_ARMED_STANCE
        gestureStanceRefs.current.pendingMelee.length = 0
        controller.transitionTo('custom', GROUND_SIT_CLIP)
      }

      // Random dance, one per press.
      if (isThirdPersonActive) {
        const { dance } = getKeys() as Record<string, boolean>
        // Press again while dancing to pick another clip.
        const pressed = Boolean(dance) && !danceKeyDownRef.current
        danceKeyDownRef.current = Boolean(dance)
        if (pressed && !sitPressed && !pendingSitRef.current && !playerSpellCasting && !playerManaRecharging && (current === null || dancing || sitting || inArmedStance)) {
          // In a random order; one that cannot load (a Mixamo file not on this machine) gives its turn to the next.
          const choices = danceChoices().filter(id => id !== current).sort(() => Math.random() - 0.5)
          const tryDance = (index: number): void => {
            const controller = animControllerRef.current
            const move = choices[index]
            if (!controller || !move) return
            void controller.preloadClip(move).then(ok => {
              if (!ok) { tryDance(index + 1); return }
              const now = animControllerRef.current
              if (now !== controller || pendingSitRef.current || (now.customAnimationId === GROUND_SIT_CLIP && !sitting)) return
              // Enabled before the switch, so a dance already playing hands its place over.
              gestureStanceRefs.current.armedStance = INITIAL_ARMED_STANCE
              gestureStanceRefs.current.pendingMelee.length = 0
              now.rootMotionEnabled = true
              const once = ONE_SHOT_MOVES.has(move)
              now.transitionTo('custom', move, once ? { loop: false } : undefined)
              dancePlaybackRef.current = { music: !once, rootMotion: true }
              // The flip lands, then it stands again (unless something else has taken over meanwhile).
              if (once) {
                const ms = (now.getClipDuration(move) ?? 1.9) * 1000
                window.setTimeout(() => {
                  const c = animControllerRef.current
                  if (c && c.state === 'custom' && c.customAnimationId === move) c.transitionTo('idle')
                }, ms)
              }
            })
          }
          tryDance(0)
        }
      }

      // Music & hip root-motion travel for dances/flips, kept independent with the same interruption guards.
      const dancingNow = animControllerRef.current.state === 'custom' ? animControllerRef.current.customAnimationId : null
      const danceStep = reconcileDancePlayback(dancePlaybackRef.current, {
        playingClip: dancingNow,
        isDanceClip: Boolean(dancingNow && DANCE_CLIPS.includes(dancingNow)),
        isOneShot: Boolean(dancingNow && ONE_SHOT_MOVES.has(dancingNow)),
        manaRecharging: manaRechargeAnimationActiveRef.current,
        spellCasting: Boolean(playerSpellCasting),
      })
      dancePlaybackRef.current = danceStep.flags
      animControllerRef.current.rootMotionEnabled = danceStep.rootMotionEnabled
      const musicFor = danceStep.musicFor
      if (musicFor !== currentDanceMusic()) {
        if (musicFor) startDanceMusic(musicFor)
        else stopDanceMusic()
      }

      // Footstep sounds — play at intervals when walking/running/sprinting
      const animState = animControllerRef.current.state
      // Even if this body is still loading its clip, peers can play the requested gait on theirs.
      const movingGait = !airborne && speed >= PLAYER_IDLE_SPEED ? gaitRef.current : undefined
      const powerjumpAnim = airborne && performance.now() < powerjumpBroadcastRef.current.untilMs
        ? encodePowerjumpAnim(powerjumpBroadcastRef.current.seq)
        : null
      setPlayerAnimationState(powerjumpAnim ?? (animState === 'custom' && animControllerRef.current.customAnimationId
        ? `custom:${animControllerRef.current.customAnimationId}`
        : movingGait ?? animState))
      // The owner, 25 Nov: footsteps out of sync with the steps. They now play when a foot comes down in the clip
      // that plays (its contacts are read with its stride, stride-speed.ts), at whatever rate it plays; the old
      // fixed timer only for a clip whose feet could not be read.
      const steps = animControllerRef.current.consumeFootsteps()
      if (animState === 'walk' || animState === 'run' || animState === 'sprint') {
        if (steps !== null) {
          if (steps > 0) useAudioManager.getState().playFootstep()
          footstepTimerRef.current = 0
        } else {
          footstepTimerRef.current += delta
          const interval = animState === 'sprint' ? 0.25 : animState === 'run' ? 0.45 : 0.7
          if (footstepTimerRef.current >= interval) {
            footstepTimerRef.current = 0
            useAudioManager.getState().playFootstep()
          }
        }
      } else {
        footstepTimerRef.current = 0
      }
    } else {
      // Plain stand-in body active (while VRM downloads or retries): keep animation state + footsteps alive.
      const speed = velocityRef.current.length()
      const airborne = isAirborne(bodyRef.current, groundRef.current)
      const standInState = airborne && performance.now() < powerjumpBroadcastRef.current.untilMs
        ? encodePowerjumpAnim(powerjumpBroadcastRef.current.seq)
        : airborne || speed < PLAYER_IDLE_SPEED
          ? 'idle'
          : gaitRef.current ?? (speed > TPS_BASE_SPEED * 2.5 ? 'sprint' : speed > TPS_BASE_SPEED * 1.4 ? 'run' : 'walk')
      setPlayerAnimationState(standInState)
      if (!airborne && standInState !== 'idle') {
        footstepTimerRef.current += delta
        const interval = standInState === 'sprint' ? 0.25 : standInState === 'run' ? 0.45 : 0.7
        if (footstepTimerRef.current >= interval) {
          footstepTimerRef.current = 0
          useAudioManager.getState().playFootstep()
        }
      } else {
        footstepTimerRef.current = 0
      }
    }
  })

  const curtain = useFallCurtain(fall)
  const showRealVrm = Boolean(vrm && avatarPoseReady)

  return (
    <>
      <group ref={groupRef} name={LOCAL_PLAYER_OBJECT_NAME}>
        <ClearView id={OWN_BODY}>
        <LocalCorpseDrop>
          {showRealVrm && vrm ? (
            <primitive object={vrm.scene} scale={1} />
          ) : (
            <PlainPlayerBody velocityRef={velocityRef} bodyRef={bodyRef} groundRef={groundRef} />
          )}
        </LocalCorpseDrop>
        <IceFeet who="self" />
        </ClearView>
      </group>
      {curtain}
    </>
  )
}

const NOOP_RAYCAST = () => {}

/**
 * Bundled plain walking body (1.65 m tall, soles on y = 0, facing +Z) shown while the player's
 * chosen VRM/GLB downloads or recovers from a failed download. Swaps cleanly inside the same
 * PlayerAvatar group once the real body is posed and ready.
 */
function PlainPlayerBody({
  velocityRef,
  bodyRef,
  groundRef,
}: {
  velocityRef: MutableRefObject<THREE.Vector3>
  bodyRef: MutableRefObject<Body>
  groundRef: MutableRefObject<number>
}) {
  const rootRef = useRef<THREE.Group>(null)
  const leftLegRef = useRef<THREE.Group>(null)
  const rightLegRef = useRef<THREE.Group>(null)
  const leftArmRef = useRef<THREE.Group>(null)
  const rightArmRef = useRef<THREE.Group>(null)
  const phaseRef = useRef(0)

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, MAX_DELTA)
    const speed = velocityRef.current.length()
    const airborne = isAirborne(bodyRef.current, groundRef.current)
    if (!airborne && speed > 0.08) {
      phaseRef.current += dt * Math.min(14, 4.5 + speed * 1.8)
    } else {
      phaseRef.current = 0
    }
    const pose = standInGaitPose(speed, phaseRef.current, airborne)
    const ease = 1 - Math.exp(-14 * dt)
    if (rootRef.current) rootRef.current.position.y += (pose.bobY - rootRef.current.position.y) * ease
    if (leftLegRef.current) leftLegRef.current.rotation.x += (pose.legSwing - leftLegRef.current.rotation.x) * ease
    if (rightLegRef.current) rightLegRef.current.rotation.x += (-pose.legSwing - rightLegRef.current.rotation.x) * ease
    if (leftArmRef.current) leftArmRef.current.rotation.x += (pose.armSwing - leftArmRef.current.rotation.x) * ease
    if (rightArmRef.current) rightArmRef.current.rotation.x += (-pose.armSwing - rightArmRef.current.rotation.x) * ease
  })

  return (
    <group name="plain-player-body" userData={{ oasisAvatar: true }}>
      <group ref={rootRef}>
        {/* Torso (y = 0.78 .. 1.32) */}
        <mesh castShadow receiveShadow position={[0, 1.05, 0]} raycast={NOOP_RAYCAST}>
          <cylinderGeometry args={[0.19, 0.16, 0.54, 16]} />
          <meshStandardMaterial color="#38bdf8" roughness={0.55} metalness={0.1} />
        </mesh>
        {/* Head (center 1.49, radius 0.16 → top at 1.65 m) */}
        <mesh castShadow receiveShadow position={[0, 1.49, 0]} raycast={NOOP_RAYCAST}>
          <sphereGeometry args={[0.16, 16, 12]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.5} metalness={0.05} />
        </mesh>
        {/* Forward visor on +Z so facing direction reads clearly */}
        <mesh position={[0, 1.50, 0.13]} raycast={NOOP_RAYCAST}>
          <boxGeometry args={[0.20, 0.06, 0.06]} />
          <meshStandardMaterial color="#0f172a" roughness={0.3} metalness={0.4} />
        </mesh>
        {/* Left leg (pivot at hip y = 0.78, sole at y = 0) */}
        <group ref={leftLegRef} position={[0.10, 0.78, 0]}>
          <mesh castShadow receiveShadow position={[0, -0.39, 0]} raycast={NOOP_RAYCAST}>
            <cylinderGeometry args={[0.075, 0.065, 0.78, 12]} />
            <meshStandardMaterial color="#1e293b" roughness={0.65} metalness={0.08} />
          </mesh>
        </group>
        {/* Right leg */}
        <group ref={rightLegRef} position={[-0.10, 0.78, 0]}>
          <mesh castShadow receiveShadow position={[0, -0.39, 0]} raycast={NOOP_RAYCAST}>
            <cylinderGeometry args={[0.075, 0.065, 0.78, 12]} />
            <meshStandardMaterial color="#1e293b" roughness={0.65} metalness={0.08} />
          </mesh>
        </group>
        {/* Left arm (pivot at shoulder y = 1.26) */}
        <group ref={leftArmRef} position={[0.25, 1.26, 0]}>
          <mesh castShadow receiveShadow position={[0, -0.26, 0]} raycast={NOOP_RAYCAST}>
            <cylinderGeometry args={[0.055, 0.05, 0.52, 10]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.55} metalness={0.05} />
          </mesh>
        </group>
        {/* Right arm */}
        <group ref={rightArmRef} position={[-0.25, 1.26, 0]}>
          <mesh castShadow receiveShadow position={[0, -0.26, 0]} raycast={NOOP_RAYCAST}>
            <cylinderGeometry args={[0.055, 0.05, 0.52, 10]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.55} metalness={0.05} />
          </mesh>
        </group>
      </group>
      {/* Subtle ground ring at feet (y = 0.015) */}
      <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NOOP_RAYCAST}>
        <ringGeometry args={[0.28, 0.35, 28]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.45} />
      </mesh>
    </group>
  )
}

// ─── party combat: this player's own flinch and knock-down (the room decides; PartyCombatLayer shows) ───
const COMBAT_FLINCH_CLIP = 'ual-hit-knockback'

/** This player's combat pose right now, or null (no room, no hit). */
function localCombatPose(): { down: boolean } | null {
  const sessionId = getLocalSessionId()
  if (!sessionId) return null
  const id = `pvp:${sessionId}`
  const now = Date.now()
  const vitals = getVillageVitals(id, now)
  if (vitals.downAt !== null) return { down: true }
  if (isFlinching(vitals, now)) return { down: false }
  return null
}

/** Lays this player's own body on the ground while knocked down (the Death clip leaves the hips up). */
function LocalCorpseDrop({ children }: { children: React.ReactNode }) {
  useSyncExternalStore(subscribeVillageCombat, getVillageCombatVersion, () => 0)
  const sessionId = getLocalSessionId()
  return <VillageCorpseDrop agentId={sessionId ? `pvp:${sessionId}` : ''}>{children}</VillageCorpseDrop>
}
