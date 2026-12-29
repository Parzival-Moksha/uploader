'use client'

// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// REMOTE VRM AVATAR — Other players' bodies, seen across the wire
// ─═̷─═̷─ॐ─═̷─═̷─ Same pipeline as PlayerAvatar, but pose-driven ─═̷─═̷─ॐ─═̷─═̷─
//
// MultiplayerPresenceLayer owns the snapshot buffer + interpolation. It hands
// us an interpolated { position, yaw, speed } target each frame; we lerp the
// outer group toward it via the forwarded ref (parent does the lerp) and pick
// an animation state from the velocity magnitude.
//
// If avatarUrl is empty (no profile picture yet) OR the VRM fails to load, we
// fall back to the original pill capsule + sphere head so the remote player
// is always visible.
//
// Memory: each player gets its own VRM parse via a sessionId-keyed URL
// fragment. drei caches by URL; this gives each remote a fresh skeleton +
// expressionManager without us writing a custom VRM clone helper. With an
// expected 8-player ceiling this is fine; if we ever go higher we can swap in
// VRMUtils.deepCloneVrm when @pixiv/three-vrm ships it (3.5 does not).
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import React, { forwardRef, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Billboard, Html } from '@react-three/drei'
import { useFrame, useLoader } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRM, VRMUtils } from '@pixiv/three-vrm'
import { createHumanoidVRM, disposeHumanoidVRM, HUMANOID_GLB_ENVMAP_INTENSITY, isHumanoidGLBVRM } from '../../lib/forge/glb-humanoid-vrm'
import { worldSkyLight } from '../../lib/forge/environment-intensity-sync'
import { wearsUnlitLook } from '../../lib/forge/vrm-ibl-materials'
import { disposeOwnedBodyScene } from '../../lib/forge/player-body-loader'
import { applyVrmIblWhenReady, dropPendingVrmLook } from '../../lib/forge/vrm-ibl-materials'
import { precompileObject } from '../../lib/forge/scene-warmup'
import {
  applyLivingFaceFrame,
  applySoftEyeContact,
  computeRemotePlayerMood,
  createRemoteChatSpeechState,
  createSoftEyeContactState,
  peerBlinkOffset,
  sampleTextSpeechVisemes,
  stepMoodWeights,
  syncRemoteChatSpeech,
  type LivingFaceMoodWeights,
} from '../../lib/forge/living-faces'
import { getPlayerAvatarPose } from '../../lib/player-avatar-runtime'
import { getLipSync, type ExtraMouthWeights, type LipSyncState } from '../../lib/lip-sync'
import { collabVoiceLipSyncId } from '../../lib/collab/collab-voice'
import { isProbablyMobileDevice } from '../../lib/mobile-controls'
const PHONE = typeof window !== 'undefined' && isProbablyMobileDevice()
/** On a phone, a body further than this from the camera animates every third frame (Perf, 29 Nov: 16 bodies' mixers and
 *  spring bones every frame on a mid phone's main thread). Nearer bodies animate every frame. */
const PHONE_FAR_BODY_M = 15
const PHONE_FAR_BODY_EVERY = 3

import { AnimationController } from '../../lib/animation-state-machine'
import { badgeCandidatesForPlayer } from '../../lib/multiplayer-identity'
import { computeNameplateMetrics, drawRemoteNameplate, NAMEPLATE_FONT } from '../../lib/forge/remote-nameplate'
import { tagScale } from '../../lib/village/village-tags'
import { VillageCorpseDrop, useVillageCombatPose } from '../village/VillageCombatHud'
import { REMOTE_CAST_GESTURE_MS, getRemoteCast, isEventDrivenAnim } from '../../lib/remote-cast'
import { isPowerjumpAnim } from '../../lib/forge/powerjump-signal'
import { PLAYER_IDLE_SPEED, remoteGait } from '../../lib/forge/move-speeds'
import { IceFeet } from './bolts/ice-bolt/frozen-flame'
import { WORLD_Z_RANGE } from '@/lib/ui-kit/layers'
import { capMaterialTextures, PHONE_OTHER_BODY_TEXTURE_MAX } from '../../lib/forge/texture-cap'
import { useCollabGlb } from '../../lib/collab/collab-avatar-client'

// ═══════════════════════════════════════════════════════════════════════════
// PROPS
// ═══════════════════════════════════════════════════════════════════════════

export interface RemoteVRMAvatarProps {
  /** VRM URL. Empty string -> pill fallback. */
  avatarUrl: string
  /** Collab 4B: the seat's own GLB id on this page's room server; avatarUrl (a gallery body) shows until it is in and on any failure. */
  collabGlb?: string
  /** 2D profile picture shown beside the nameplate. */
  profileAvatarUrl?: string
  /** Stable identifier used to keep the per-player VRM cache entry unique. */
  cacheKey: string
  displayName: string
  /** Ring + nametag tint. */
  color: string
  /** m/s, inferred from position deltas by the parent. */
  speed: number
  /** Network animation state. Custom clips are encoded as custom:<animation-id>. */
  animState: string
  /** Party combat id (`pvp:<sessionId>`): room-decided hits flinch or knock this body down. */
  combatId?: string
  /** What this player said in the chat in the last few seconds: shown over the head. */
  chatBubble?: string
  /** Unique message id for `chatBubble` so repeated identical text still replays mouth movement. */
  chatBubbleId?: string
  /** Phone / link visitor cap: render only the floating nameplate with no VRM or pill mesh. */
  nameOnly?: boolean
}

// Fallback for senders without a gait or measured strides.
const RUN_SPEED = 4.2
const SPRINT_SPEED = 7.5
const CROSSFADE_SECONDS = 0.15

type RemoteClipRequest = { controller: AnimationController; state: string; once: boolean }

/** Repeated room frames share one request. A stop, another clip or another body retires it. */
export function stepRemoteAnimation(
  controllerRef: React.RefObject<AnimationController | null>,
  requestRef: React.MutableRefObject<RemoteClipRequest | null>,
  state: string,
  speed: number,
  once: boolean,
): void {
  const controller = controllerRef.current
  if (!controller) { requestRef.current = null; return }
  const previous = requestRef.current
  if (state.startsWith('custom:') && state !== 'custom:') {
    if (previous?.controller === controller && previous.state === state && previous.once === once) return
    const request = { controller, state, once }
    requestRef.current = request
    const id = state.slice('custom:'.length)
    void controller.preloadClip(id).then(ok => {
      if (ok && controllerRef.current === controller && requestRef.current === request) {
        controller.transitionTo('custom', id, { loop: !once })
      }
    })
    return
  }
  requestRef.current = null
  if (previous && controller.state === 'custom') controller.transitionTo('idle')
  // Snapshot timing can exaggerate a corner. Keep the sender's gait, but idle if snapshots stop.
  controller.updateFromVelocity(speed, remoteGait(state))
}

/**
 * Choose mouth animation for a remote player: live collab voice takes priority over text-chat bubble visemes
 * whenever the voice stream carries speech energy, falling back to chat visemes when silent.
 */
export function resolveRemoteAvatarLipSync(
  voiceLip: LipSyncState | null | undefined,
  voiceExtraMouth: ExtraMouthWeights | null | undefined,
  chatLip: LipSyncState | null | undefined,
): { lipState: LipSyncState | null; extraMouth: ExtraMouthWeights | null; voiceSpeaking: boolean } {
  const voiceSpeaking = Boolean(
    voiceLip && (
      voiceLip.aa > 0.01
      || voiceLip.ih > 0.01
      || voiceLip.ou > 0.01
      || voiceLip.ee > 0.01
      || voiceLip.oh > 0.01
    ),
  )
  if (voiceSpeaking && voiceLip) {
    return { lipState: voiceLip, extraMouth: voiceExtraMouth ?? null, voiceSpeaking: true }
  }
  return { lipState: chatLip ?? null, extraMouth: null, voiceSpeaking: false }
}

// ═══════════════════════════════════════════════════════════════════════════
// PILL FALLBACK — capsule + sphere head + ring + nametag
// Pulled out of the old RemotePresenceAvatar so both the empty-URL path and
// the VRM-failure path render identically.
// ═══════════════════════════════════════════════════════════════════════════

function PillBody({ color, sign }: { color: string; sign: React.RefObject<THREE.Group> }) {
  useEffect(() => { sign.current?.position.setY(PILL_TAG_HEIGHT) }, [sign])
  const sky = worldSkyLight() ?? 1 // the world's own light from the start: at dusk it glowed until the next sync
  return (
    <group name="remote-pill-body">
      <mesh castShadow position={[0, 0.88, 0]} raycast={() => null}>
        <cylinderGeometry args={[0.22, 0.28, 0.9, 18]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.18} roughness={0.52} metalness={0.12} envMapIntensity={sky} />
      </mesh>
      <mesh castShadow position={[0, 1.46, 0]} raycast={() => null}>
        <sphereGeometry args={[0.22, 18, 12]} />
        <meshStandardMaterial color="#f8fafc" emissive={color} emissiveIntensity={0.08} roughness={0.48} metalness={0.08} envMapIntensity={sky} />
      </mesh>
      <mesh position={[0, 1.15, 0.28]} raycast={() => null}>
        <boxGeometry args={[0.42, 0.08, 0.06]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[0.34, 0.42, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.54} />
      </mesh>
    </group>
  )
}

/** A loading body mostly takes a moment: only the name until then, no stand-in that flashes up and goes (27 Dec). */
export const STAND_IN_AFTER_MS = 1000
/** Counted from when the player is seen: most of the loading can pass before their place is known (first-place.ts). */
export function StandInWhileLoading(props: React.ComponentProps<typeof PillBody>) {
  const place = useRef<THREE.Group>(null)
  const seenAt = useRef<number | null>(null)
  const [late, setLate] = useState(false)
  useFrame(() => {
    if (late) return
    for (let node: THREE.Object3D | null = place.current; node; node = node.parent) if (!node.visible) return
    seenAt.current ??= performance.now()
    if (performance.now() - seenAt.current >= STAND_IN_AFTER_MS) setLate(true)
  })
  return <group ref={place}>{late && <PillBody {...props} />}</group>
}

const PILL_TAG_HEIGHT = 1.9
/**
 * A player's one name sign. It stands from the first moment and stays while the body, or a stand-in, comes under it: with
 * a sign each, the name was gone for a tenth of a second in between (Citizens' film, 28 Dec). Whatever stands there moves
 * `sign` to its own height.
 */
function NameOver({ sign, ...tag }: { sign: React.RefObject<THREE.Group> } & Omit<React.ComponentProps<typeof NameTag>, 'height'>) {
  useLayoutEffect(() => { sign.current?.position.setY(PILL_TAG_HEIGHT) }, [sign])
  return <group ref={sign}><NameTag {...tag} height={0} /></group>
}

/** Above this body's head, not at one height for all (a tall body had the name across its face). Measured once. */
const tagHeights = new WeakMap<object, number>()
function nameTagHeight(vrm: VRM): number {
  const known = tagHeights.get(vrm)
  if (known !== undefined) return known
  const box = new THREE.Box3().setFromObject(vrm.scene)
  const origin = new THREE.Vector3()
  vrm.scene.getWorldPosition(origin)
  const top = box.isEmpty() ? 1.7 : box.max.y - origin.y
  const height = Math.min(3.6, Math.max(1.2, top + 0.26))
  tagHeights.set(vrm, height)
  return height
}

const NO_RAYCAST = () => {}
const _tagWorldPos = new THREE.Vector3()
const _tagCamPos = new THREE.Vector3()
const _tagCamDir = new THREE.Vector3()

function isCrossOriginUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false
  if (typeof window === 'undefined') return true
  try {
    return new URL(url, window.location.href).origin !== window.location.origin
  } catch {
    return true
  }
}

function NameTag({
  displayName,
  avatarUrl,
  profileAvatarUrl,
  color,
  height = 1.9,
  bubble,
}: {
  displayName: string
  avatarUrl?: string
  profileAvatarUrl?: string
  color: string
  height?: number
  bubble?: string
}) {
  const scaleGroupRef = useRef<THREE.Group>(null)
  const [badgeImage, setBadgeImage] = useState<HTMLImageElement | null>(null)
  const candidatesKey = useMemo(
    () => badgeCandidatesForPlayer({ profileAvatarUrl, avatarUrl }).join('\u0001'),
    [profileAvatarUrl, avatarUrl],
  )

  useEffect(() => {
    const candidates = candidatesKey ? candidatesKey.split('\u0001') : []
    if (candidates.length === 0 || typeof Image === 'undefined') {
      setBadgeImage(null)
      return
    }
    let cancelled = false
    setBadgeImage(null)

    const tryIndex = (index: number) => {
      if (cancelled || index >= candidates.length) {
        if (!cancelled) setBadgeImage(null)
        return
      }
      const url = candidates[index]
      const img = new Image()
      if (isCrossOriginUrl(url)) img.crossOrigin = 'anonymous'
      img.referrerPolicy = 'no-referrer'
      img.onload = () => {
        if (!cancelled) setBadgeImage(img)
      }
      img.onerror = () => {
        if (!cancelled) tryIndex(index + 1)
      }
      img.src = url
    }

    tryIndex(0)
    return () => { cancelled = true }
  }, [candidatesKey])

  const plate = useMemo(() => {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.font = NAMEPLATE_FONT
    const metrics = computeNameplateMetrics(displayName, text => ctx.measureText(text).width)
    canvas.width = metrics.canvasWidth
    canvas.height = metrics.canvasHeight
    drawRemoteNameplate(ctx, { displayName, color, badgeImage, metrics })
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.generateMipmaps = false
    texture.needsUpdate = true
    return { texture, worldWidth: metrics.worldWidth, worldHeight: metrics.worldHeight }
  }, [displayName, color, badgeImage])

  useEffect(() => {
    return () => {
      plate?.texture.dispose()
    }
  }, [plate])

  useFrame(({ camera }) => {
    const group = scaleGroupRef.current
    if (!group) return
    group.getWorldPosition(_tagWorldPos)
    camera.getWorldPosition(_tagCamPos)
    camera.getWorldDirection(_tagCamDir)
    const distance = _tagWorldPos.distanceTo(_tagCamPos)
    const depth = _tagWorldPos.sub(_tagCamPos).dot(_tagCamDir)
    const s = Math.min(2.4, tagScale(distance, depth))
    if (Math.abs(group.scale.x - s) > 0.002) {
      group.scale.setScalar(s)
    }
  })

  return (
    <Billboard position={[0, height, 0]}>
      <group ref={scaleGroupRef}>
        {bubble && (
          <Html position={[0, 0.34, 0]} center distanceFactor={9} style={{ pointerEvents: 'none' }} zIndexRange={WORLD_Z_RANGE}>
            <div style={{ maxWidth: 260, width: 'max-content', padding: '6px 10px', borderRadius: 10, background: 'rgba(2,6,23,0.86)', border: '1px solid rgba(245,201,106,0.55)', color: '#fff7e0', font: '600 13px/1.35 system-ui, sans-serif', textAlign: 'center', boxShadow: '0 4px 14px rgba(0,0,0,0.45)' }}>
              {bubble.length > 160 ? `${bubble.slice(0, 157)}…` : bubble}
            </div>
          </Html>
        )}
        {plate && (
          <mesh name="remote-player-nameplate" raycast={NO_RAYCAST}>
            <planeGeometry args={[plate.worldWidth, plate.worldHeight]} />
            <meshBasicMaterial map={plate.texture} transparent depthTest depthWrite={false} toneMapped={false} />
          </mesh>
        )}
      </group>
    </Billboard>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// VRM BODY — actual three-vrm rendering + animation
// Suspends on first load via useLoader; the parent wraps us in Suspense with
// a pill fallback.
// ═══════════════════════════════════════════════════════════════════════════

function VRMBodyFrom({
  gltf,
  onNoBody,
  avatarUrl,
  cacheKey,
  color,
  sign,
  speedRef,
  animStateRef,
  animOnceRef,
  combatMoodRef,
  bubble,
  bubbleId,
}: {
  gltf: GLTF
  /** Called when the file holds no VRM and no humanoid skeleton (a room seat's own GLB then shows a gallery body). */
  onNoBody?: () => void
  avatarUrl: string
  cacheKey: string
  color: string
  /** The name sign (NameOver); this body moves it above its head once it is seen. */
  sign: React.RefObject<THREE.Group>
  speedRef: React.MutableRefObject<number>
  animStateRef: React.MutableRefObject<string>
  animOnceRef?: React.MutableRefObject<boolean>
  combatMoodRef?: React.MutableRefObject<'hit' | 'ko' | null>
  bubble?: string
  bubbleId?: string
}) {
  const vrmRef = useRef<VRM | null>(null)
  const farClock = useRef({ pending: 0, frame: 0, at: new THREE.Vector3() })
  const animControllerRef = useRef<AnimationController | null>(null)
  const clipRequestRef = useRef<RemoteClipRequest | null>(null)
  const lastCastAtRef = useRef<number | null>(null)
  const blinkOffset = useMemo(() => peerBlinkOffset(cacheKey), [cacheKey])
  const moodStateRef = useRef<LivingFaceMoodWeights>({ happy: 0.1, angry: 0, sad: 0, surprised: 0, relaxed: 0.06 })
  const eyeStateRef = useRef(createSoftEyeContactState())
  const viewerEyeRef = useRef(new THREE.Vector3())
  const bubbleRef = useRef<string | undefined>(bubble)
  bubbleRef.current = bubble
  const chatSpeechRef = useRef(createRemoteChatSpeechState())
  useEffect(() => {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    syncRemoteChatSpeech(chatSpeechRef.current, bubble, bubbleId, nowMs)
  }, [bubble, bubbleId])
  // Tracks which scene.environment was last baked into the materials. Re-runs
  // the IBL pass when the environment identity changes (e.g. mid-session HDRI
  // swap via SkyPanel's now-live sky_changed mutation). Without this, remote
  // VRMs keep the previous environment cubemap baked into their materials
  // after a sky swap.
  const appliedEnvRef = useRef<THREE.Texture | null>(null)
  const borrowedEnvMapsRef = useRef(new WeakSet<THREE.Texture>())
  const [vrm, setVrm] = useState<VRM | null>(null)
  /** Its first clip has posed it; the frame loop shows it as soon as it wears the sky's light too. */
  const posedRef = useRef(false)
  const ringRef = useRef<THREE.Mesh>(null)

  useEffect(() => {
    const nativeVrm = gltf.userData.vrm as VRM | undefined
    const createdGlbVrm = nativeVrm ? null : createHumanoidVRM(gltf, avatarUrl.split('/').pop())
    const loaded = nativeVrm ?? createdGlbVrm ?? undefined
    if (!loaded) {
      setVrm(null)
      console.warn('[RemoteVRMAvatar] No VRM or humanoid skeleton in', avatarUrl)
      onNoBody?.()
      return
    }

    VRMUtils.rotateVRM0(loaded)

    // Material fixes — match PlayerAvatar so lighting + shadows look right.
    // On a phone other people's body textures are drawn at most 512 px (texture-cap.ts; Perf, 29 Nov).
    const cappedTextures = new Set<THREE.Texture>()
    loaded.scene.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return
      const mesh = child as THREE.Mesh
      mesh.raycast = () => {}
      if (PHONE) capMaterialTextures(Array.isArray(mesh.material) ? mesh.material : [mesh.material], PHONE_OTHER_BODY_TEXTURE_MAX, cappedTextures)
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) {
        const m = mat as unknown as Record<string, unknown>
        if ('giEqualizationFactor' in m) m.giEqualizationFactor = 0.9
        if (mat.type === 'MeshBasicMaterial') {
          const basic = mat as THREE.MeshBasicMaterial
          mesh.material = new THREE.MeshStandardMaterial({
            color: basic.color,
            map: basic.map,
            transparent: basic.transparent,
            opacity: basic.opacity,
            side: basic.side,
            roughness: 0.8,
            metalness: 0.0,
            envMapIntensity: 1.5,
          })
          continue
        }
        if ('envMapIntensity' in m) {
          ;(mat as THREE.MeshStandardMaterial).envMapIntensity = isHumanoidGLBVRM(loaded) ? HUMANOID_GLB_ENVMAP_INTENSITY : 1.5
        }
        mat.needsUpdate = true
      }
      // Other people's bodies cast no shadow on a phone (Perf, 28 Nov: each is a second skinned draw in the shadow pass).
      mesh.castShadow = !PHONE
      mesh.receiveShadow = true
    })

    nameTagHeight(loaded) // measured as it was loaded, before a clip bends it and before it stands anywhere
    // Hidden from its first frame: the effect that waits for the idle clip runs only after this body was drawn once.
    loaded.scene.visible = false
    posedRef.current = false
    vrmRef.current = loaded
    appliedEnvRef.current = null
    eyeStateRef.current.hasPrev = false
    setVrm(loaded)

    const nameSign = sign.current
    // Cleanup: dispose the parsed VRM + GPU resources when this peer leaves
    // (sessionId churn, world swap, or remount). Without this, drei's
    // useLoader cache balloons across peer joins — each one's geometries,
    // textures, and material maps stay resident. Per-player cache fragment
    // ensures we're not stomping a VRM another peer still uses.
    return () => {
      try {
        nameSign?.position.setY(PILL_TAG_HEIGHT) // no longer above this body: a tall one's name hung high over nobody
        dropPendingVrmLook(loaded)
        if (createdGlbVrm) disposeHumanoidVRM(createdGlbVrm)
        else disposeOwnedBodyScene(loaded.scene, borrowedEnvMapsRef.current)
      } catch {}
      if (vrmRef.current === loaded) vrmRef.current = null
    }
  }, [gltf, avatarUrl])

  // Animation controller — task spec thresholds. AnimationController accepts
  // them via config so we don't fork the state machine.
  useEffect(() => {
    if (!vrm) return
    const controller = new AnimationController(vrm, {
      gaitSource: 'remote',
      crossfadeDuration: CROSSFADE_SECONDS,
      walkSpeedThreshold: PLAYER_IDLE_SPEED,
      runSpeedThreshold: RUN_SPEED,
      sprintSpeedThreshold: SPRINT_SPEED,
    })
    animControllerRef.current = controller
    // Kick off idle so the avatar isn't a T-pose while clips stream in. The body stays hidden until its first clip
    // plays (the owner, 28 Nov: "a long T-pose before the first animation"); 8 s at most, then shown anyway.
    vrm.scene.visible = false
    const reveal = window.setTimeout(() => { vrm.scene.visible = true }, 8000)
    controller.preloadClip('idle').then(ok => {
      if (animControllerRef.current !== controller) return
      if (ok) {
        // The controller starts idle itself. Its download can finish after a requested gesture.
        // One frame for the mixer to pose the skeleton before it is seen.
        requestAnimationFrame(() => { if (animControllerRef.current === controller) posedRef.current = true })
      } else {
        vrm.scene.visible = true
      }
    }).catch(() => {
      if (animControllerRef.current === controller) vrm.scene.visible = true
    })
    return () => {
      window.clearTimeout(reveal)
      controller.dispose()
      if (animControllerRef.current === controller) {
        animControllerRef.current = null
        clipRequestRef.current = null
      }
    }
  }, [vrm])

  useFrame((state, rawDelta) => {
    const v = vrmRef.current
    if (!v) return
    const delta = Math.min(rawDelta, 0.05)

    // ── IBL one-shot — mirror PlayerAvatar: swap MToon/Basic → Standard with
    // the scene's HDRI envMap attached so the remote VRM picks up environment
    // lighting. The loader-time material pass couldn't see scene.environment
    // (no R3F state in a useEffect), so without this remote players render
    // as silhouettes against a lit world.
    if (state.scene.environment && appliedEnvRef.current !== state.scene.environment) {
      void applyVrmIblWhenReady(v, state.scene.environment, { borrowedEnvMaps: borrowedEnvMapsRef.current }, precompileObject)
      appliedEnvRef.current = state.scene.environment
    }

    if (posedRef.current && !(state.scene.environment && wearsUnlitLook(v))) {
      posedRef.current = false
      v.scene.visible = true
    }
    if (ringRef.current) ringRef.current.visible = v.scene.visible
    // The parent is VillageCorpseDrop's group: the name sinks with a body that is knocked down.
    if (v.scene.visible) sign.current?.position.setY(nameTagHeight(v) + (v.scene.parent?.position.y ?? 0))

    const controller = animControllerRef.current
    // A far body on a phone animates every third frame with the time gathered since (PHONE_FAR_BODY_M).
    let step = delta
    if (PHONE) {
      farClock.current.pending += delta
      v.scene.getWorldPosition(farClock.current.at)
      const far = farClock.current.at.distanceToSquared(state.camera.position) > PHONE_FAR_BODY_M * PHONE_FAR_BODY_M
      farClock.current.frame = (farClock.current.frame + 1) % PHONE_FAR_BODY_EVERY
      if (far && farClock.current.frame !== 0) step = 0
      else { step = Math.min(farClock.current.pending, 0.15); farClock.current.pending = 0 }
    }
    const castNow = getRemoteCast(cacheKey)
    const isCastingNow = Boolean(castNow && performance.now() - castNow.at < REMOTE_CAST_GESTURE_MS)

    if (step > 0) {
      controller?.update(step)

      // Living faces for remote players: blink + live collab voice lip-sync (priority) or chat-bubble speech lip-sync + contextual mood + soft eye contact.
      const t = state.clock.elapsedTime + blinkOffset
      const expr = v.expressionManager
      const voiceCtrl = getLipSync(collabVoiceLipSyncId(cacheKey))
      const voiceActive = Boolean(voiceCtrl?.isActive)
      const voiceLip = voiceActive && voiceCtrl ? voiceCtrl.update() : null
      const voiceExtraMouth = voiceActive && voiceCtrl ? (voiceCtrl.getMouthWeights?.() ?? null) : null
      let chatLip: LipSyncState | null = null
      if (chatSpeechRef.current.timeline) {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
        const elapsedSec = (nowMs - chatSpeechRef.current.startedAt) / 1000
        chatLip = sampleTextSpeechVisemes(chatSpeechRef.current.timeline, elapsedSec)
      }
      const { lipState, extraMouth, voiceSpeaking } = resolveRemoteAvatarLipSync(voiceLip, voiceExtraMouth, chatLip)
      if (expr) {
        const blinkPhase = t % 4
        const blink = (blinkPhase > 3.7 && blinkPhase < 3.9) ? 1 : 0
        const targetMood = computeRemotePlayerMood({
          chatBubble: bubbleRef.current,
          casting: isCastingNow,
          combat: combatMoodRef?.current ?? null,
          animState: animStateRef.current,
          t,
        })
        stepMoodWeights(moodStateRef.current, targetMood, step)
        applyLivingFaceFrame(expr, {
          blink,
          lipState,
          extraMouth,
          mood: moodStateRef.current,
        })
      }
      if (v.lookAt) {
        const viewerEye = viewerEyeRef.current
        const playerPose = state.gl.xr.isPresenting ? null : getPlayerAvatarPose()
        if (playerPose) {
          viewerEye.set(playerPose.position[0], playerPose.position[1] + 1.52, playerPose.position[2])
        } else {
          state.camera.getWorldPosition(viewerEye)
        }
        applySoftEyeContact(v.lookAt, eyeStateRef.current, viewerEye, t, step, {
          engaged: Boolean(voiceSpeaking || lipState || bubbleRef.current),
        })
      }

      v.update(step)
    }
    let networkAnimState = animStateRef.current || 'idle'
    if (isPowerjumpAnim(networkAnimState)) networkAnimState = 'custom:ual-jump-loop'
    let once = Boolean(animOnceRef?.current)
    // A cast that just arrived from this player (remote-cast.ts) plays its gesture once, unless a hit pose rules.
    if (!once && castNow && isCastingNow) {
      networkAnimState = `custom:${castNow.clip}`
      once = true
      if (lastCastAtRef.current !== castNow.at) {
        // A new cast restarts the gesture, even the same one again.
        lastCastAtRef.current = castNow.at
        clipRequestRef.current = null
      }
    }
    stepRemoteAnimation(animControllerRef, clipRequestRef, networkAnimState, speedRef.current, once)
  })

  if (!vrm) return null

  return (
    <>
      <primitive object={vrm.scene} />
      {/* Foot ring stays — tints the floor under the remote player so they
          read as "another presence" even when crowded. */}
      <mesh ref={ringRef} visible={false} position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[0.34, 0.42, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.4} />
      </mesh>
    </>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// ERROR BOUNDARY — falls back to the pill if useLoader throws (404, malformed
// VRM, etc.). Without this, a single bad avatarUrl crashes the whole scene.
// ═══════════════════════════════════════════════════════════════════════════

interface VRMBoundaryProps {
  fallback: React.ReactNode
  children: React.ReactNode
  avatarUrl: string
}

class VRMErrorBoundary extends React.Component<VRMBoundaryProps, { hasError: boolean }> {
  constructor(props: VRMBoundaryProps) {
    super(props)
    this.state = { hasError: false }
  }
  static getDerivedStateFromError() {
    return { hasError: true }
  }
  componentDidCatch(error: Error) {
    console.warn(`[RemoteVRMAvatar] VRM load failed for ${this.props.avatarUrl}: ${error.message}`)
  }
  render() {
    if (this.state.hasError) return this.props.fallback
    return this.props.children
  }
}

type VRMBodyProps = Omit<React.ComponentProps<typeof VRMBodyFrom>, 'gltf'>

/** A gallery (or this Oasis's own) body: loaded by URL, suspending on first load. */
function VRMBody(props: VRMBodyProps) {
  // Per-player cache fragment — appended as a URL hash, never sent to server.
  // Forces drei's useLoader to give each remote a fresh parsed GLTF (own
  // skeleton + expressionManager). NOTE: we previously appended a per-mount
  // useId() suffix to defeat the same-sessionId-rejoin race, but that turned
  // drei's URL-keyed cache into an unbounded leak — every remount created a
  // new cache entry the loader never evicts. The cache-stomp race is narrow;
  // the memory leak was the real bug. Stable cacheKey wins.
  const vrmUrl = props.avatarUrl + '#vrm-remote-' + props.cacheKey
  const gltf = useLoader(GLTFLoader, vrmUrl, (loader) => {
    loader.register((parser) => new VRMLoaderPlugin(parser))
  })
  return <VRMBodyFrom {...props} gltf={gltf} />
}

// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC COMPONENT — forwardRef so the parent's interpolation can lerp the
// group's position/rotation directly into our ref.
// ═══════════════════════════════════════════════════════════════════════════

export const RemoteVRMAvatar = forwardRef<THREE.Group, RemoteVRMAvatarProps>(function RemoteVRMAvatar(
  { avatarUrl, collabGlb, profileAvatarUrl, cacheKey, displayName, color, speed, animState, chatBubble, chatBubbleId, combatId, nameOnly },
  ref,
) {
  // 4B: a room seat's own body, fetched and checked from this page's room server; null until then and on any failure.
  const loadedGlb = useCollabGlb(nameOnly ? undefined : collabGlb)
  const [noBodyGlb, setNoBodyGlb] = useState<string | null>(null)
  const [noBodyUrl, setNoBodyUrl] = useState<string | null>(null)
  const custom = !nameOnly && loadedGlb && noBodyGlb !== collabGlb ? loadedGlb : null
  const galleryFailed = Boolean(avatarUrl) && noBodyUrl === avatarUrl
  // Party combat: a hit on this player (decided by the room) flinches or knocks the body down.
  const combatPose = useVillageCombatPose(combatId || '')
  const animOnceRef = useRef(false)
  animOnceRef.current = Boolean(combatPose?.once)
  const combatMoodRef = useRef<'hit' | 'ko' | null>(null)
  combatMoodRef.current = combatPose ? (/death/i.test(combatPose.animationId) ? 'ko' : 'hit') : null
  // Speed mirror — the body's useFrame reads from a ref so we don't re-render
  // the entire VRM subtree on every speed change.
  const speedRef = useRef(0)
  // A stop can arrive one render before the snapshot speed is cleared.
  speedRef.current = animState === 'idle' ? 0 : speed
  const animStateRef = useRef('idle')
  const sign = useRef<THREE.Group>(null)
  // Hit poses come from this screen's own hit events, casts from the bolts (remote-cast.ts); the same names sent over
  // the network are ignored, so a player stuck in one on their own screen is not shown stuck here.
  animStateRef.current = combatPose ? `custom:${combatPose.animationId}` : (animState && !isEventDrivenAnim(animState) ? animState : 'idle')

  // Beyond the phone / visitor nearest-8 body cap: show only the floating nameplate, loading no VRM.
  if (nameOnly) {
    return (
      <group ref={ref}>
        <NameTag displayName={displayName} color={color} height={1.65} />
      </group>
    )
  }

  const pill = { color, sign }
  const pillFallback = <PillBody {...pill} />

  const bodyProps: VRMBodyProps = {
    avatarUrl,
    cacheKey,
    color,
    sign,
    speedRef,
    animStateRef,
    animOnceRef,
    combatMoodRef,
    bubble: chatBubble,
    bubbleId: chatBubbleId,
  }
  const galleryBody = avatarUrl && !galleryFailed ? (
    <VRMErrorBoundary key={avatarUrl} fallback={pillFallback} avatarUrl={avatarUrl}>
      <Suspense fallback={<StandInWhileLoading {...pill} />}>
        <VillageCorpseDrop agentId={combatId || ''}>
          <VRMBody {...bodyProps} onNoBody={() => setNoBodyUrl(avatarUrl)} />
        </VillageCorpseDrop>
      </Suspense>
    </VRMErrorBoundary>
  ) : pillFallback // no address: straight to the pill

  return (
    <group ref={ref}>
      <NameOver sign={sign} displayName={displayName} avatarUrl={avatarUrl} profileAvatarUrl={profileAvatarUrl} color={color} bubble={chatBubble} />
      {custom ? (
        <VRMErrorBoundary key={collabGlb} fallback={galleryBody} avatarUrl="collab-glb">
          <VillageCorpseDrop agentId={combatId || ''}>
            <VRMBodyFrom {...bodyProps} gltf={custom} onNoBody={() => setNoBodyGlb(collabGlb ?? null)} />
          </VillageCorpseDrop>
        </VRMErrorBoundary>
      ) : galleryBody}
      <IceFeet who={combatId?.startsWith('pvp:') ? combatId.slice(4) : ''} />
    </group>
  )
})
