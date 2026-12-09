'use client'

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// CAMERA CONTROLLER — ONE owner of all camera behavior
// ─═̷─═̷─ॐ─═̷─═̷─ The InputManager decides WHO owns input.
//                 The CameraController decides WHERE the camera goes. ─═̷─═̷─ॐ─═̷─═̷─
//
// Modes:
//   orbit       — drei OrbitControls (mounted always, enabled only in orbit)
//   noclip      — WASD + mouse look (pointer locked)
//   agent-focus — lerp to window, lock position + lookAt
//   third-person — handled by PlayerAvatar (CameraController yields)
//
// ONE useFrame runs the active mode. No fights. No races.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { useRef, useContext, useEffect, useMemo } from 'react'
import { controlCodes } from '@/lib/controls/keybindings'
import { useControlCodes } from '@/lib/controls/use-keybindings'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls, useKeyboardControls } from '@react-three/drei'
import * as THREE from 'three'

// ═══════════════════════════════════════════════════════════════════════════
// AUDIO LISTENER — singleton attached to camera for 3D spatial audio
// ═══════════════════════════════════════════════════════════════════════════
let _audioListener: THREE.AudioListener | null = null
export function getAudioListener(): THREE.AudioListener | null { return _audioListener }
import { useOasisStore } from '../store/oasisStore'
import { useInputManager, getInputCapabilities, consumeMouseLookDelta, wasUILayerClosedRecently } from '../lib/input-manager'
import { getMobileInputSnapshot, isProbablyMobileDevice } from '../lib/mobile-controls'
import { setCameraSnapshot } from '../lib/camera-bridge'
import { markThirdPersonCameraRestored } from '../lib/player-avatar-runtime'
import { sprintCanRun } from '../lib/post-effects'
import { setPointerReleaseNotifier } from '../lib/pointer-release'
import { isDragLookOn, setDragLookNotifier } from '../lib/drag-look'
import { showNotice } from './forge/GlobalNotice'
import { guardAudioListener } from '../lib/audio-listener-guard'
import { deriveAvatarAnchoredWindowPlacement, resolveAgentWindowRenderScale } from '../lib/agent-avatar-utils'
import { getLiveObjectTransform } from '../lib/live-object-transforms'
import { SettingsContext, DragContext } from './scene-lib'
import { useOasisVR } from '../lib/vr-state'

// ═══════════════════════════════════════════════════════════════════════════
// SPRINT STATE — shared with SprintParticles + PostProcessing
// ═══════════════════════════════════════════════════════════════════════════

export const sprintRef = { current: { intensity: 0, multiplier: 1 } }

// ═══════════════════════════════════════════════════════════════════════════
// KEYBOARD CONTROLS — FPS/noclip key enum + mapping
// ═══════════════════════════════════════════════════════════════════════════

export enum FPSControls {
  forward = 'forward',
  backward = 'backward',
  left = 'left',
  right = 'right',
  up = 'up',
  down = 'down',
  sprint = 'sprint',
  slow = 'slow',
  jump = 'jump',
  dance = 'dance',
}

/** The keyboard map from Settings > Controls (src/lib/controls/keybindings.ts); today's keys by default. */
export function buildFpsKeyboardMap() {
  return [
    { name: FPSControls.forward, keys: controlCodes('walk-forward') },
    { name: FPSControls.backward, keys: controlCodes('walk-back') },
    { name: FPSControls.left, keys: controlCodes('walk-left') },
    { name: FPSControls.right, keys: controlCodes('walk-right') },
    { name: FPSControls.up, keys: controlCodes('fly-up') },
    { name: FPSControls.down, keys: controlCodes('fly-down') },
    { name: FPSControls.sprint, keys: controlCodes('run') },
    { name: FPSControls.slow, keys: controlCodes('walk-slow') },
    { name: FPSControls.jump, keys: controlCodes('jump') },
    { name: FPSControls.dance, keys: controlCodes('dance') },
  ]
}

/** The map rebuilt whenever a key is rebound (drei's KeyboardControls re-registers when its map changes). */
export function useFpsKeyboardMap() {
  const codes = useControlCodes()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => buildFpsKeyboardMap(), [codes])
}

const NOCLIP_SPRINT_MULT = 4
const NOCLIP_SLOW_MULT = 0.125

// ═══════════════════════════════════════════════════════════════════════════
// NOCLIP MODE — WASD movement + mouse look
// ═══════════════════════════════════════════════════════════════════════════

function useNoclipUpdate() {
  const [, getKeys] = useKeyboardControls<FPSControls>()
  const velocityRef = useRef(new THREE.Vector3())
  const multiplierRef = useRef(1)
  const baseFovRef = useRef(0)
  const elapsedRef = useRef(0)
  // Pre-allocated vectors — zero GC pressure in the game loop
  const directionRef = useRef(new THREE.Vector3())
  const cameraDirRef = useRef(new THREE.Vector3())
  const cameraRightRef = useRef(new THREE.Vector3())

  return (camera: THREE.PerspectiveCamera, delta: number, speed: number, settingsFov: number) => {
    // Always keep baseFov synced with settings (user can change FOV mid-flight)
    if (baseFovRef.current === 0 || Math.abs(baseFovRef.current - settingsFov) > 0.5) {
      baseFovRef.current = settingsFov
    }

    if (!getInputCapabilities().movement) {
      velocityRef.current.multiplyScalar(0.9)
      return
    }

    const { forward, backward, left, right, up, down, sprint, slow } = getKeys()
    const mobile = getMobileInputSnapshot()

    // Speed multiplier ramp
    const targetMultiplier = sprint || mobile.sprint ? NOCLIP_SPRINT_MULT : slow ? NOCLIP_SLOW_MULT : 1
    const rampLerp = 1 - Math.exp(-3 * delta)
    multiplierRef.current += (targetMultiplier - multiplierRef.current) * rampLerp

    // Sprint state for VFX
    const m = multiplierRef.current
    sprintRef.current.multiplier = m
    sprintRef.current.intensity = m > 1.05 ? (m - 1) / (NOCLIP_SPRINT_MULT - 1) : m < 0.95 ? (m - 1) / (1 - NOCLIP_SLOW_MULT) : 0

    // Direction from camera orientation (pre-allocated, zero GC)
    const direction = directionRef.current.set(0, 0, 0)
    const cameraDir = cameraDirRef.current
    camera.getWorldDirection(cameraDir)
    cameraDir.normalize()
    const cameraRight = cameraRightRef.current.setFromMatrixColumn(camera.matrixWorld, 0).normalize()

    const moveZ = (forward ? 1 : 0) - (backward ? 1 : 0) + mobile.moveZ
    const moveX = (right ? 1 : 0) - (left ? 1 : 0) + mobile.moveX
    direction.addScaledVector(cameraDir, moveZ)
    direction.addScaledVector(cameraRight, moveX)
    if (up) direction.y += 1
    if (down) direction.y -= 1
    direction.normalize()

    const effectiveSpeed = speed * multiplierRef.current
    const targetVelocity = direction.multiplyScalar(effectiveSpeed)
    velocityRef.current.lerp(targetVelocity, 1 - Math.exp(-5 * delta))
    camera.position.add(directionRef.current.copy(velocityRef.current).multiplyScalar(delta))

    // FOV ramp — sprint widens FOV relative to settings base
    const targetFov = baseFovRef.current + (multiplierRef.current - 1) * 5
    camera.fov += (targetFov - camera.fov) * rampLerp
    camera.updateProjectionMatrix()

    // Camera shake during sprint
    const si = Math.max(0, sprintRef.current.intensity)
    if (si > 0.05) {
      elapsedRef.current += delta
      const t = elapsedRef.current
      const shakeAmt = si * 0.018
      camera.position.x += Math.sin(t * 23.1) * Math.sin(t * 17.3) * shakeAmt
      camera.position.y += Math.sin(t * 19.7) * Math.cos(t * 13.8) * shakeAmt
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// MOUSE LOOK — raw mousemove for noclip camera rotation
// Uses Euler angles directly instead of PointerLockControls from drei
// ═══════════════════════════════════════════════════════════════════════════

function useMouseLook(sensitivity: number) {
  const eulerRef = useRef(new THREE.Euler(0, 0, 0, 'YXZ'))
  const yawRef = useRef(0)
  const pitchRef = useRef(0)
  const initializedRef = useRef(false)
  const sensRef = useRef(sensitivity)
  sensRef.current = sensitivity

  return (camera: THREE.PerspectiveCamera) => {
    const input = useInputManager.getState()
    const mobile = getMobileInputSnapshot()
    // Drag look (lib/drag-look.ts): a browser without pointer lock turns the camera by dragging.
    const lookDriven = input.pointerLocked || mobile.lookActive || isDragLookOn()
    // ─═̷─ Don't drive the camera here when the prior base mode was third-person.
    // In that case PlayerAvatar owns the camera; running this mouse-look would
    // flip the player into a noclip-style direct-camera-rotate during placement
    // or paint, which is jarring. PlayerAvatar's own placement-aware path reads
    // _previousCameraState and keeps the third-person orbit alive.
    const prevState = input._previousCameraState
    const isTransientFromTps = (input.inputState === 'placement' || input.inputState === 'paint') && prevState === 'third-person'
    if (!lookDriven || isTransientFromTps || (input.inputState !== 'noclip' && input.inputState !== 'placement' && input.inputState !== 'paint')) {
      initializedRef.current = false
      return
    }

    if (!initializedRef.current) {
      eulerRef.current.setFromQuaternion(camera.quaternion)
      yawRef.current = eulerRef.current.y
      pitchRef.current = eulerRef.current.x
      initializedRef.current = true
    }

    const delta = consumeMouseLookDelta()
    if (delta.x === 0 && delta.y === 0) return

    const sens = sensRef.current * 0.002
    yawRef.current -= delta.x * sens
    pitchRef.current -= delta.y * sens
    pitchRef.current = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, pitchRef.current))
    eulerRef.current.set(pitchRef.current, yawRef.current, 0)
    camera.quaternion.setFromEuler(eulerRef.current)
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// AGENT FOCUS — camera lerps to fill viewport with agent window
// ═══════════════════════════════════════════════════════════════════════════

function useAgentFocusUpdate() {
  const startPosRef = useRef<THREE.Vector3 | null>(null)
  const startTargetRef = useRef<THREE.Vector3 | null>(null)
  const goalPosRef = useRef<THREE.Vector3 | null>(null)
  const goalTargetRef = useRef<THREE.Vector3 | null>(null)
  const startTimeRef = useRef(0)
  const prevFocusedRef = useRef<string | null>(null)
  const savedCamPosRef = useRef<THREE.Vector3 | null>(null)
  const savedCamTargetRef = useRef<THREE.Vector3 | null>(null)
  const lockedPosRef = useRef<THREE.Vector3 | null>(null)
  const lockedTargetRef = useRef<THREE.Vector3 | null>(null)
  const DURATION = 1.2

  /**
   * Agent-focus ended (Esc, E, a click elsewhere): the camera goes back to exactly where it was before the zoom (the
   * owner, 26 Nov: "back to where he stood"). Flying / orbit: the saved pose, at once. Walking: PlayerAvatar keeps
   * the angle it had (it never moved during the focus) instead of working one out from the camera at the window,
   * which turned the view. Before, the return animation ran for one frame only and the view came back turned.
   */
  const release = (camera: THREE.PerspectiveCamera, next: string) => {
    const savedPos = savedCamPosRef.current
    const savedTarget = savedCamTargetRef.current
    const wasWorldFocus = prevFocusedRef.current !== null
    prevFocusedRef.current = null
    savedCamPosRef.current = null
    savedCamTargetRef.current = null
    lockedPosRef.current = null
    lockedTargetRef.current = null
    startPosRef.current = null
    startTargetRef.current = null
    goalPosRef.current = null
    goalTargetRef.current = null
    if (!wasWorldFocus || !savedPos) return
    if (next === 'third-person') {
      markThirdPersonCameraRestored()
      return
    }
    camera.position.copy(savedPos)
    if (savedTarget) camera.lookAt(savedTarget)
    camera.updateMatrixWorld()
  }

  const update = (camera: THREE.PerspectiveCamera, focusedId: string | null, viewport: { aspect: number }) => {
    const store = useOasisStore.getState()
    const { placedAgentWindows, placedCatalogAssets, placedAgentAvatars, transforms } = store

    // Detect focus change
    if (focusedId !== prevFocusedRef.current) {
      prevFocusedRef.current = focusedId
      startTimeRef.current = performance.now() / 1000

      if (focusedId) {
        savedCamPosRef.current = camera.position.clone()
        savedCamTargetRef.current = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position)

        // Look up the focused object — could be an agent window or an image
        const win = placedAgentWindows.find(w => w.id === focusedId)
        const img = !win ? placedCatalogAssets.find(a => a.id === focusedId && (a.imageUrl || a.videoUrl)) : null
        if (!win && !img) return

        const t = transforms[focusedId]
        const linkedAvatar = win
          ? (win.linkedAvatarId
              ? placedAgentAvatars.find(entry => entry.id === win.linkedAvatarId) || null
              : placedAgentAvatars.find(entry => entry.linkedWindowId === win.id) || null)
          : null
        const avatarTransform = linkedAvatar ? (getLiveObjectTransform(linkedAvatar.id) || transforms[linkedAvatar.id]) : undefined
        const derivedPlacement = win && linkedAvatar && win.anchorMode && win.anchorMode !== 'detached'
          ? deriveAvatarAnchoredWindowPlacement(win, linkedAvatar, avatarTransform, win.anchorMode, t)
          : null
        const pos = derivedPlacement?.position || t?.position || (win ? win.position : img!.position)
        const rot = derivedPlacement?.rotation || t?.rotation || (win ? win.rotation : img?.rotation || [0, 0, 0])

        const windowNormal = new THREE.Vector3(0, 0, 1)
        windowNormal.applyEuler(new THREE.Euler(rot[0], rot[1], rot[2]))

        let dist: number
        let focusOffset = new THREE.Vector3()
        if (win) {
          const renderScale = resolveAgentWindowRenderScale(win, t)
          const scaledWidth = (win.width || 800) * 0.02 * renderScale
          const scaledHeight = (win.height || 600) * 0.02 * renderScale
          const windowRight = new THREE.Vector3(1, 0, 0).applyEuler(new THREE.Euler(rot[0], rot[1], rot[2])).normalize()
          const avatarPosition = avatarTransform?.position || linkedAvatar?.position
          const avatarDirection = avatarPosition
            ? new THREE.Vector3(
                avatarPosition[0] - pos[0],
                avatarPosition[1] - pos[1],
                avatarPosition[2] - pos[2],
              )
            : null
          const avatarSide = avatarDirection ? Math.sign(avatarDirection.dot(windowRight)) || -1 : 0
          const avatarFocusWidth = linkedAvatar ? Math.max(scaledHeight * 0.42, scaledWidth * 0.18) : 0
          const framedWidth = scaledWidth + avatarFocusWidth
          const fovRad = (camera.fov * Math.PI) / 180
          const hFov = 2 * Math.atan(Math.tan(fovRad / 2) * viewport.aspect)
          const targetFill = 0.9
          const distV = (scaledHeight / 2) / Math.tan(fovRad / 2) / targetFill
          const distH = (framedWidth / 2) / Math.tan(hFov / 2) / targetFill
          dist = Math.max(distV, distH)
          if (avatarSide !== 0) {
            focusOffset = windowRight.multiplyScalar(scaledWidth * 0.15 * avatarSide)
          }
        } else {
          // Image/video: placement.scale = base height in world units.
          // Transform override t?.scale = group scale multiplier from SelectableWrapper.
          // Actual world height = placement.scale * groupScale.
          const baseScale = img!.scale || 1  // CatalogPlacement.scale (1 for images, 2 for videos)
          const groupScale = typeof t?.scale === 'number' ? t.scale : Array.isArray(t?.scale) ? t.scale[1] : 1
          const worldHeight = baseScale * groupScale
          const estAspect = img!.videoUrl ? 16 / 9 : 1
          const worldWidth = worldHeight * estAspect

          const fovRad = (camera.fov * Math.PI) / 180
          const hFov = 2 * Math.atan(Math.tan(fovRad / 2) * viewport.aspect)
          // Distance to fill 85% on the limiting axis
          const distV = (worldHeight / 2) / Math.tan(fovRad / 2) / 0.85
          const distH = (worldWidth / 2) / Math.tan(hFov / 2) / 0.85
          dist = Math.max(distV, distH)
          // A picture shown as a building (a cube as deep as it is tall): the face is half its depth nearer than the
          // centre this measures from, so frame the face (the owner, 27 Nov: Page Down "zooms on it way too close").
          const asBuilding = img!.imageDisplayMode === '3d' || (!img!.imageDisplayMode && img!.imageFrameStyle === 'building')
          if (asBuilding) dist += worldHeight / 2
        }

        const windowCenter = new THREE.Vector3(pos[0], pos[1], pos[2])
        // Image/video group is elevated by h/2 (both renderers use position={[0, h/2, 0]})
        // h = placement.scale * groupScale
        if (img) {
          const baseScale = img.scale || 1
          const groupScale = typeof t?.scale === 'number' ? t.scale : Array.isArray(t?.scale) ? t.scale[1] : 1
          windowCenter.y += (baseScale * groupScale) / 2
        }
        windowCenter.add(focusOffset)
        const cameraGoal = windowCenter.clone().add(windowNormal.clone().multiplyScalar(dist))

        startPosRef.current = camera.position.clone()
        startTargetRef.current = savedCamTargetRef.current!.clone()
        goalPosRef.current = cameraGoal
        goalTargetRef.current = windowCenter
      } else if (savedCamPosRef.current) {
        startPosRef.current = camera.position.clone()
        startTargetRef.current = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position)
        goalPosRef.current = savedCamPosRef.current
        goalTargetRef.current = savedCamTargetRef.current || new THREE.Vector3(0, 0, 0)
        savedCamPosRef.current = null
        savedCamTargetRef.current = null
        lockedPosRef.current = null
        lockedTargetRef.current = null
      }
    }

    // If no animation active, lock camera at last focused position (prevents drift)
    if (!goalPosRef.current || !startPosRef.current || !goalTargetRef.current || !startTargetRef.current) {
      if (focusedId && lockedPosRef.current && lockedTargetRef.current) {
        camera.position.copy(lockedPosRef.current)
        camera.lookAt(lockedTargetRef.current)
      }
      return
    }
    const now = performance.now() / 1000
    const t = Math.min(1, (now - startTimeRef.current) / DURATION)
    const ease = 1 - Math.pow(1 - t, 3)

    camera.position.lerpVectors(startPosRef.current, goalPosRef.current, ease)
    const lookTarget = new THREE.Vector3().lerpVectors(startTargetRef.current, goalTargetRef.current, ease)
    camera.lookAt(lookTarget)

    if (t >= 1) {
      if (focusedId) {
        // Animation done while focused — save final position for locking
        lockedPosRef.current = goalPosRef.current.clone()
        lockedTargetRef.current = goalTargetRef.current.clone()
      }
      // Clear animation state — allows fresh animation on next focus change
      startPosRef.current = null
      startTargetRef.current = null
      goalPosRef.current = null
      goalTargetRef.current = null
    }
  }

  /** A world focus (a window or a picture) the camera has not come back from yet. */
  const pending = () => prevFocusedRef.current !== null || savedCamPosRef.current !== null

  return { update, release, pending }
}

// ═══════════════════════════════════════════════════════════════════════════
// ORBIT TARGET SPHERE — visual pivot point indicator
// ═══════════════════════════════════════════════════════════════════════════

function OrbitTargetSphere({ controlsRef }: { controlsRef: React.RefObject<any> }) {
  const groupRef = useRef<THREE.Group>(null)
  useFrame(() => {
    if (!groupRef.current || !controlsRef.current) return
    const t = controlsRef.current.target
    groupRef.current.position.set(t.x, t.y, t.z)
  })
  return (
    <group ref={groupRef}>
      <mesh renderOrder={999}>
        <sphereGeometry args={[0.03, 16, 16]} />
        <meshStandardMaterial color="#d0d0e0" metalness={1.0} roughness={0.05} depthTest={false} />
      </mesh>
    </group>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// THE CAMERA CONTROLLER — ONE useFrame to rule them all
// ═══════════════════════════════════════════════════════════════════════════

export function CameraController() {
  const vrActive = useOasisVR(s => s.active)
  const { settings } = useContext(SettingsContext)
  const { isDragging } = useContext(DragContext)
  const inputState = useInputManager(s => s.inputState)
  const focusedAgentWindowId = useOasisStore(s => s.focusedAgentWindowId)
  const focusedImageId = useOasisStore(s => s.focusedImageId)
  const orbitControlsRef = useRef<any>(null)
  const prevInputStateRef = useRef<string>(inputState)
  const { camera, gl } = useThree()

  // ░▒▓ AUDIO LISTENER — attach to camera for 3D spatial audio ▓▒░
  useEffect(() => {
    if (_audioListener) return // Already created (HMR safe)
    // No Web Audio (switched off for privacy, a locked-down browser): no spatial sound, and the world goes on. three's
    // AudioListener makes an AudioContext without a guard; here it threw inside this effect and the whole page fell to
    // "Application error" (28 Nov, the demo in a browser without Web Audio). Every user of getAudioListener() already
    // takes null for "no sound".
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtor) return
    let listener: THREE.AudioListener
    try {
      listener = new THREE.AudioListener()
    } catch {
      return
    }
    // Without this, every camera.updateMatrixWorld() (drei <Html> does one per element per frame)
    // queues nine Web Audio ramps, and a suspended context never drains them: the frame rate
    // decayed to ~20 fps over 20 minutes until a reload (fps-decay mission, 2026-11-10).
    guardAudioListener(listener, THREE.Object3D.prototype.updateMatrixWorld, THREE.AudioListener.prototype.updateMatrixWorld)
    camera.add(listener)
    _audioListener = listener
    // Browsers start the context suspended until a gesture; the first key or click turns spatial audio on.
    const resumeAudio = () => {
      if (listener.context.state === 'suspended') void listener.context.resume().catch(() => {})
      if (listener.context.state === 'running') {
        window.removeEventListener('pointerdown', resumeAudio, true)
        window.removeEventListener('keydown', resumeAudio, true)
      }
    }
    window.addEventListener('pointerdown', resumeAudio, true)
    window.addEventListener('keydown', resumeAudio, true)
    return () => {
      window.removeEventListener('pointerdown', resumeAudio, true)
      window.removeEventListener('keydown', resumeAudio, true)
      camera.remove(listener)
      _audioListener = null
    }
  }, [camera])

  useEffect(() => {
    const perspectiveCamera = camera as THREE.PerspectiveCamera
    if (!perspectiveCamera.isPerspectiveCamera) return
    if (Math.abs(perspectiveCamera.fov - settings.fov) <= 0.1) return
    perspectiveCamera.fov = settings.fov
    perspectiveCamera.updateProjectionMatrix()
  }, [camera, settings.fov])

  // Mode-specific update functions (hooks, called unconditionally)
  const updateNoclip = useNoclipUpdate()
  const updateMouseLook = useMouseLook(settings.mouseSensitivity)
  const agentFocus = useAgentFocusUpdate()
  const updateAgentFocus = agentFocus.update

  // Click-to-lock pointer in noclip mode (replaces PointerLockControls from drei)
  // Also handles: clicking canvas while in ui-focused state to dismiss panels.
  useEffect(() => {
    const canvas = document.querySelector('#uploader-canvas') as HTMLCanvasElement
    if (!canvas) return

    const isCanvasControlTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null
      if (!el) return false
      if (el.closest('[data-ui-panel]')) return false
      return el.tagName === 'CANVAS' || Boolean(el.closest('#uploader-canvas'))
    }

    const maybeRequestLock = (target: EventTarget | null) => {
      if (gl.xr.isPresenting) return
      if (!isCanvasControlTarget(target)) return
      if (wasUILayerClosedRecently(220)) return
      // ░▒▓ Never pointer-lock on mobile. The touch-drag camera handler in
      // MobileOasisControls relies on receiving pointermove events; once the
      // browser engages pointer-lock the events go to the lock target and the
      // touch-camera goes dead. Mobile users keep the always-free-look path. ▓▒░
      if (isProbablyMobileDevice()) return
      const state = useInputManager.getState()
      if (state.can().canLockPointer && !state.pointerLocked) {
        state.requestPointerLock()
      }
    }

    // The lock is asked for on click only. It used to be asked on pointerdown too: two requests a click, and a
    // click on an agent locked on pointerdown and was unlocked a moment later when the agent took focus. Rapid
    // lock / unlock is where the browser can leave the cursor confined (owner, 2026-11-16). On click, the
    // scene's own handlers have run: a click that focused an agent is no longer in a lockable state.

    const onClick = (e: MouseEvent) => {
      const state = useInputManager.getState()

      // Canvas click should hand control back to the world even if a visible
      // panel left an active UI layer behind.
      const target = e.target as HTMLElement
      const isCanvas = target?.tagName === 'CANVAS' || target?.closest('#uploader-canvas')
      const isPanel = target?.closest('[data-ui-panel]')
      if ((state.inputState === 'ui-focused' || state.hasActiveUILayer()) && isCanvas && !isPanel) {
        // Clear all UI layers so the canvas click can become the active control surface.
        const layers = [...state._uiLayerStack]
        for (const id of layers) {
          state.popUILayer(id)
        }
        // If popUILayer didn't already trigger returnToPrevious (empty stack case),
        // force it now.
        if (useInputManager.getState().inputState === 'ui-focused') {
          state.returnToPrevious()
        }
        // Intent was "dismiss the panel", not "engage pointer-lock". Return
        // before the standard lock path so we don't lock the cursor on a UX
        // dismiss click.
        return
      }

      // Standard path: lock pointer in states that support it
      maybeRequestLock(e.target)
    }
    canvas.addEventListener('click', onClick)
    // When Escape had to stop a drag or a late lock, say so (lib/pointer-release.ts).
    // 'Mouse released (blur, …)' meant nothing to a stranger (Anorak, 2 Dec): one plain hint, never in the log.
    // In the free-mouse view (everyone's default since 3 Dec) a click does not look around: the right button held does.
    setPointerReleaseNotifier(() => showNotice(useInputManager.getState().freeMouse
      ? 'The mouse is free. Hold the right button and move the mouse to look around.'
      : 'The mouse is free again. Click the world to look around.', 'info', { hint: true }))
    setDragLookNotifier((text, tone) => showNotice(text, tone || 'info'))
    return () => {
      canvas.removeEventListener('click', onClick)
      setPointerReleaseNotifier(null)
      setDragLookNotifier(null)
    }
  }, [])

  // The ONE useFrame — delta from R3F, NOT state.clock.getDelta() (which double-consumes)
  useFrame((state, frameDelta) => {
    if (state.gl.xr.isPresenting) {
      if (orbitControlsRef.current) orbitControlsRef.current.enabled = false
      sprintRef.current.intensity = 0
      sprintRef.current.multiplier = 1
      return
    }
    const camera = state.camera as THREE.PerspectiveCamera
    const delta = Math.min(frameDelta, 0.1)
    setCameraSnapshot(camera)

    // ░▒▓ Leaving agent-focus: the camera back where it was (before the orbit sync below reads it), and
    // prevFocusedRef reset so the next focus of the same window animates again. ▓▒░
    // (A menu over the focus, ui-focused, is not leaving: the camera stays at the window under it.)
    if (inputState !== 'agent-focus' && inputState !== 'ui-focused' && agentFocus.pending()) {
      agentFocus.release(camera, inputState)
    }

    // Sync OrbitControls target when re-entering orbit from another mode
    // Without this, OrbitControls snaps to its stale internal target (the "camera snapping" bug)
    if (inputState === 'orbit' && prevInputStateRef.current !== 'orbit' && orbitControlsRef.current) {
      const dir = new THREE.Vector3()
      camera.getWorldDirection(dir)
      const dist = camera.position.distanceTo(orbitControlsRef.current.target)
      orbitControlsRef.current.target.copy(camera.position).add(dir.multiplyScalar(Math.max(5, dist)))
      orbitControlsRef.current.update()
    }
    prevInputStateRef.current = inputState

    // Only walking and flying write the sprint; anywhere else it would stay frozen where it was (E pressed during a
    // sprint kept the fringe, the darker vignette and the speed lines on in the panel). Let it go here.
    if (!sprintCanRun(inputState, useInputManager.getState()._previousCameraState)) {
      sprintRef.current.intensity = 0
      sprintRef.current.multiplier = 1
    }

    switch (inputState) {
      case 'orbit':
        // OrbitControls handles itself — we just ensure it's enabled
        if (orbitControlsRef.current) {
          orbitControlsRef.current.enabled = !isDragging
        }
        // Apply settings FOV (orbit doesn't have sprint ramp)
        if (Math.abs(camera.fov - settings.fov) > 0.1) {
          camera.fov = settings.fov
          camera.updateProjectionMatrix()
        }
        break

      case 'noclip':
      case 'placement':
      case 'paint': {
        // Disable OrbitControls so it doesn't fight
        if (orbitControlsRef.current) orbitControlsRef.current.enabled = false
        // ─═̷─ If prev base was third-person, PlayerAvatar owns the camera
        // during transient placement/paint — don't drive noclip controls here.
        const prevState = useInputManager.getState()._previousCameraState
        if ((inputState === 'placement' || inputState === 'paint') && prevState === 'third-person') {
          // Sprint FOV still wants to be reset; otherwise hands off.
          break
        }
        // Mouse look (only when pointer locked)
        updateMouseLook(camera)
        // WASD movement (noclip manages FOV internally for sprint ramp)
        updateNoclip(camera, delta, settings.moveSpeed, settings.fov)
        break
      }

      case 'agent-focus':
        // Disable OrbitControls
        if (orbitControlsRef.current) orbitControlsRef.current.enabled = false
        // Camera lerp to agent window or image
        updateAgentFocus(camera, focusedAgentWindowId || focusedImageId, state.viewport)
        break

      case 'third-person':
        // PlayerAvatar owns the full TPS camera, including sprint FOV
        if (orbitControlsRef.current) orbitControlsRef.current.enabled = false
        break

      case 'ui-focused':
        // Freeze camera — nothing updates
        if (orbitControlsRef.current) orbitControlsRef.current.enabled = false
        break
    }
  })

  return (
    <>
      <OrbitControls
        ref={orbitControlsRef}
        enabled={!vrActive}
        enablePan={!isDragging}
        enableZoom={!isDragging}
        enableRotate={!isDragging}
        enableDamping={false}
        minDistance={0.3}
        maxDistance={500}
      />
      {/* Orbit target sphere — visual indicator of pivot point */}
      {inputState === 'orbit' && settings.showOrbitTarget && (
        <OrbitTargetSphere controlsRef={orbitControlsRef} />
      )}
    </>
  )
}
