'use client'

import { useFrame, useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { isKeptDoor, KEEP_LINES } from '../../lib/keep/keep-it'
import { personalDoorActions } from '../../lib/forge/touch-target'
import { WORLD_Z_RANGE } from '../../lib/ui-kit/layers'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { endPlayerAvatarGateArrival, getPlayerAvatarPose, requestPlayerAvatarGateArrival, subscribePlayerAvatarTeleport, type PlayerAvatarPose } from '../../lib/player-avatar-runtime'
import { LANDING_TPS_CAMERA_ELEVATION } from '../../lib/landing-camera'
import { suspendFallReturn } from '../../lib/forge/fall-return'
import { holdKeysFor, isWorldTravelActive, openTravelExit } from '../../lib/world-travel-exit'
import { getVrPortalTravel } from '../../lib/vr/vr-world-travel'
import { resetTravelReady, waitTravelReady } from '../../lib/travel-ready'
/** The overlay's longest tunnel while the world still loads (PortalTransitionOverlay's LOAD_GATED_TUNNEL_MAX_S). */
const LOAD_GATED_TUNNEL_MAX_S = 18
import {
  DEFAULT_PORTAL_ACTIVATION_DEPTH,
  WELCOME_HUB_WORLD_ID,
  createPortalTriggerState,
  getPortalGateLabel,
  portalDisplayLabel,
  layoutPortalAreaGates,
  markPortalTriggered,
  portalRotationTowardCenter,
  resolvePortalAvailability,
  resolvePortalGateAction,
  shouldTriggerPortal,
  type PortalGate,
  type PortalTriggerState,
} from '../../lib/portal-gates'
import {
  PORTAL_ZERO_RETURN_GATE_ID,
  settleReturnPortal,
  upsertPortalZeroReturnGate,
  type ReturnSight,
} from '../../lib/portal-zero-return-gate'
import { deckReturnSights, readDeckLook } from '../../lib/powerpoint-presets'
import { slideDeckSlides } from '../../lib/presentation-mode'
import { readStandScale, type SlidePlace } from '../../lib/slide-place'
import { settledWorldId } from '../../lib/village/agent-selection'
import { openWorldDestination } from '../../lib/world-open'
import { createWorld, loadWorld, saveWorld, watchPortalWorldAvailability, type WorldState } from '../../lib/forge/world-persistence'
import {
  PORTAL_TRANSITION_READY_EVENT,
  PORTAL_TRANSITION_START_EVENT,
  preloadPortalRevealRoll,
  readPortalTransitionSettings,
  portalClock,
  waitPortalReveal,
  type PortalTransitionSettings,
} from '../../lib/portal-transition-settings'
import { useInputManager } from '../../lib/input-manager'
import { useOasisStore } from '../../store/oasisStore'
import { sampleTerrainHeightAt } from '../../lib/forge/terrain-brush'
import { PortalGateVisual, preloadPortalGateVisualAssets, refinePortalSkyOnApproach } from './PortalGateVisual'
import { precompileArrivalShaders } from '../../lib/forge/scene-warmup'
import { SelectableWrapper } from './WorldObjects'
import { KitButton, kitAlert, kitConfirm, kitPrompt } from '@/components/ui-kit'
import { normalizeWorldShortCode } from '@/lib/world-code-format'

const NO_GATES: PortalGate[] = []
const PORTAL_COOLDOWN_MS = 2500
const PORTAL_WORLD_SWITCH_TUNNEL_FRACTION = 0.56
const PORTAL_ARRIVAL_CAMERA_DISTANCE = 4.2
const PORTAL_ARRIVAL_CAMERA_ELEVATION = Math.PI / 4
const PORTAL_ARRIVAL_LOOK_AHEAD = 2.1
const PORTAL_ARRIVAL_LOOK_TARGET_HEIGHT = 1.75
const PORTAL_ARRIVAL_CAMERA_HEIGHT_OFFSET = 1.85
export const PORTAL_GATE_REVEAL_EVENT = 'oasis:portal-gate-reveal'

const revealedRuntimePortalIds = new Set<string>()

type PortalRevealBurst = {
  id: string
  gateId: string
  position: [number, number, number]
  rotationY: number
  age: number
  seed: number
}

export function requestPortalGateReveal(gateId: string) {
  if (typeof window === 'undefined' || !gateId) return
  preloadPortalGateVisualAssets()
  revealedRuntimePortalIds.add(gateId)
  window.dispatchEvent(new CustomEvent(PORTAL_GATE_REVEAL_EVENT, { detail: { gateId } }))
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => window.setTimeout(resolve, ms))
}


function portalCenter(gate: PortalGate): THREE.Vector3 {
  return new THREE.Vector3(gate.position[0], gate.position[1] + gate.height * 0.48, gate.position[2])
}

function portalFacingNormal(gate: PortalGate): THREE.Vector3 {
  const rotationY = gate.rotationY ?? 0
  return new THREE.Vector3(Math.sin(rotationY), 0, Math.cos(rotationY)).normalize()
}

function emitPortalTransitionStart(gate: PortalGate, settings: PortalTransitionSettings, targetWorldName?: string) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(PORTAL_TRANSITION_START_EVENT, {
    detail: {
      settings,
      gateLabel: getPortalGateLabel(gate),
      targetWorldName,
      variant: gate.variant,
    },
  }))
}

function emitPortalTransitionReady() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(PORTAL_TRANSITION_READY_EVENT))
}

export function animatePortalCameraSwallow(camera: THREE.Camera, gate: PortalGate, settings: PortalTransitionSettings): Promise<void> {
  if (!(camera instanceof THREE.PerspectiveCamera)) return Promise.resolve()
  const durationMs = Math.max(80, settings.swallowSeconds * 1000)
  const startMs = performance.now()
  const startPosition = camera.position.clone()
  const center = portalCenter(gate)
  const normal = portalFacingNormal(gate)
  const pull = Math.min(1, Math.max(0, settings.cameraPull))
  // Final camera position: 0.5m IN FRONT of the portal plane (along its
  // facing normal), regardless of gate width. Old behavior was a width-scaled
  // distance that often left the camera ~1m+ short of the plane.
  const targetDistance = 0.5
  const targetPosition = center.clone().add(normal.multiplyScalar(targetDistance)).add(new THREE.Vector3(0, gate.height * 0.02, 0))
  const originalFov = camera.fov
  const targetFov = Math.min(105, originalFov + settings.fovBoost)

  return new Promise(resolve => {
    const frame = () => {
      const progress = Math.min(1, (performance.now() - startMs) / durationMs)
      // Pure quadratic accel — no ease-in-out. The camera starts slow and
      // keeps accelerating toward the portal until the exact moment the
      // swallow phase ends. No deceleration coast.
      const eased = progress * progress
      camera.position.lerpVectors(startPosition, targetPosition, eased * pull)
      camera.fov = THREE.MathUtils.lerp(originalFov, targetFov, eased)
      camera.lookAt(center)
      camera.updateProjectionMatrix()

      if (progress < 1) {
        requestAnimationFrame(frame)
      } else {
        resolve()
      }
    }
    requestAnimationFrame(frame)
  })
}

function transformScaleScalar(scale: number | [number, number, number] | undefined): number {
  if (typeof scale === 'number') return scale
  if (Array.isArray(scale)) return (scale[0] + scale[1] + scale[2]) / 3
  return 1
}

function portalYawFromRotation(rotation: [number, number, number] | undefined, fallback = 0): number {
  if (!rotation) return fallback
  const euler = new THREE.Euler(rotation[0], rotation[1], rotation[2], 'XYZ')
  const forward = new THREE.Vector3(0, 0, 1).applyEuler(euler)
  if (Math.abs(forward.x) < 0.0001 && Math.abs(forward.z) < 0.0001) return fallback
  return Math.atan2(forward.x, forward.z)
}

function applyPortalTransform(
  gate: PortalGate,
  transform: { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number } | undefined,
): PortalGate {
  const scale = transformScaleScalar(transform?.scale ?? gate.scale)
  return {
    ...gate,
    position: transform?.position || gate.position,
    rotationY: portalYawFromRotation(transform?.rotation, gate.rotationY ?? 0),
    scale,
    width: gate.width * scale,
    height: gate.height * scale,
  }
}

interface DemoAssignmentPayload {
  ok?: boolean
  worldId?: string
  worldName?: string
  shortCode?: string | null
  href?: string
  error?: string
}

function normalizePathname(pathname: string): string {
  const normalized = pathname.replace(/\/+$/, '')
  return normalized || '/'
}

function isSameOriginDemoRouterUrl(url: URL): boolean {
  if (typeof window === 'undefined') return false
  if (url.origin !== window.location.origin) return false
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '')
  const candidates = ['/ab12', '/ai', '/demo'].map(path => normalizePathname(`${basePath}${path}`.replace(/\/{2,}/g, '/')))
  return candidates.includes(normalizePathname(url.pathname))
}

async function fetchDemoAssignment(url: URL): Promise<DemoAssignmentPayload | null> {
  const requestUrl = new URL(url.toString())
  requestUrl.searchParams.set('json', '1')
  const response = await fetch(requestUrl.toString(), {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  })
  const payload = await response.json().catch(() => null) as DemoAssignmentPayload | null
  if (!response.ok || !payload?.ok || !payload.worldId) {
    throw new Error(payload?.error || `Demo router failed (${response.status}).`)
  }
  return payload
}

function rememberAssignedWorldShortCode(worldId: string, shortCode?: string | null): void {
  const code = normalizeWorldShortCode(shortCode)
  if (typeof window === 'undefined' || !code) return
  const scopedWindow = window as typeof window & { __oasisWorldShortCodes?: Record<string, string> }
  scopedWindow.__oasisWorldShortCodes = {
    ...(scopedWindow.__oasisWorldShortCodes || {}),
    [worldId]: code,
  }
}

function resolvePortalDisplayLabel(
  gate: PortalGate,
  worldRegistry: Array<{ id?: string; name?: string }>,
): string {
  const action = resolvePortalGateAction(gate)
  const registryName = action.type === 'load_world'
    ? worldRegistry.find(world => world.id === action.worldId)?.name
    : undefined
  return portalDisplayLabel(gate, registryName)
}

// Out of any gate you look ahead, with the landing camera, not down at the floor (Anorakdev, 24 and 25 Dec).
function derivePortalArrivalPose(
  gate: PortalGate,
  transforms?: Record<string, { position?: [number, number, number]; rotation?: [number, number, number]; scale?: [number, number, number] | number } | undefined>,
): PlayerAvatarPose {
  const placedGate = applyPortalTransform(gate, transforms?.[gate.id])
  if (gate.spawnPose?.position) {
    const yaw = gate.spawnPose.rotationY ?? placedGate.rotationY ?? 0
    return {
      position: gate.spawnPose.position,
      yaw,
      forward: [Math.sin(yaw), 0, Math.cos(yaw)],
      gateId: gate.id,
      landing: true,
    }
  }
  const normal = portalFacingNormal(placedGate)
  const arrivalDistance = Math.max(DEFAULT_PORTAL_ACTIVATION_DEPTH + 0.65, 1.15)
  const position: [number, number, number] = [
    placedGate.position[0] + normal.x * arrivalDistance,
    placedGate.position[1],
    placedGate.position[2] + normal.z * arrivalDistance,
  ]
  const yaw = placedGate.rotationY ?? 0
  return {
    position,
    yaw,
    forward: [normal.x, 0, normal.z],
    gateId: gate.id,
    landing: true,
  }
}

function framePortalArrivalCamera(camera: THREE.Camera, pose: PlayerAvatarPose): void {
  const [x, , z] = pose.position
  const { terrainHeights } = useOasisStore.getState()
  const groundY = sampleTerrainHeightAt(terrainHeights, x, z)
  const avatarPosition = new THREE.Vector3(x, groundY, z)
  const forward = new THREE.Vector3(pose.forward[0], 0, pose.forward[2])
  if (forward.lengthSq() < 0.0001) {
    forward.set(Math.sin(pose.yaw), 0, Math.cos(pose.yaw))
  }
  forward.normalize()

  const elevation = pose.landing ? LANDING_TPS_CAMERA_ELEVATION : PORTAL_ARRIVAL_CAMERA_ELEVATION
  const horizontalDistance = Math.cos(elevation) * PORTAL_ARRIVAL_CAMERA_DISTANCE
  const cameraHeight = Math.sin(elevation) * PORTAL_ARRIVAL_CAMERA_DISTANCE + PORTAL_ARRIVAL_CAMERA_HEIGHT_OFFSET
  const cameraPosition = avatarPosition.clone()
    .addScaledVector(forward, -horizontalDistance)
    .add(new THREE.Vector3(0, cameraHeight, 0))
  const lookTarget = avatarPosition.clone()
    .addScaledVector(forward, PORTAL_ARRIVAL_LOOK_AHEAD)
    .add(new THREE.Vector3(0, PORTAL_ARRIVAL_LOOK_TARGET_HEIGHT, 0))

  camera.position.copy(cameraPosition)
  camera.lookAt(lookTarget)
  if (camera instanceof THREE.PerspectiveCamera) {
    camera.updateProjectionMatrix()
  }
}

export function settlePortalArrivalCamera(camera: THREE.Camera, pose: PlayerAvatarPose): void {
  framePortalArrivalCamera(camera, pose)
  if (typeof window === 'undefined') return

  window.requestAnimationFrame(() => framePortalArrivalCamera(camera, pose))
  window.setTimeout(() => framePortalArrivalCamera(camera, pose), 90)
}

/** Kept while the world is still on its way: its own spawn comes with it. */
function endGateArrivalIn(worldId: string | undefined): void {
  const arrived = settledWorldId(useOasisStore.getState())
  if (arrived && (!worldId || arrived === worldId)) endPlayerAvatarGateArrival()
}

async function waitForWorldReady(worldId: string, timeoutMs = 1800): Promise<void> {
  const start = performance.now()
  while (performance.now() - start < timeoutMs) {
    if (settledWorldId(useOasisStore.getState()) === worldId) return
    await sleep(40)
  }
}

function sightsForWorld(state: {
  slideAlignment?: unknown
  slideStandScale?: unknown
  slidePlaces?: SlidePlace[] | null
  catalogPlacements?: { id: string; imageUrl?: string }[] | null
  placedCatalogAssets?: { id: string; imageUrl?: string }[] | null
}): ReturnSight[] {
  const alignment = readDeckLook(state).alignment
  const slides = slideDeckSlides(state.catalogPlacements || state.placedCatalogAssets)
  if (alignment === 'places') {
    const places = slides.flatMap(slide => {
      const place = state.slidePlaces?.find(row => row.slideId === slide.id)
      return place ? [place] : []
    })
    return deckReturnSights(alignment, places.length, places, readStandScale(state.slideStandScale))
  }
  return deckReturnSights(alignment, slides.length, undefined, readStandScale(state.slideStandScale))
}

async function saveSettledReturn(
  worldId: string,
  targetState: WorldState,
  settled: { gates: PortalGate[]; transforms: WorldState['transforms'] | undefined; changed: boolean },
): Promise<void> {
  if (!settled.changed) return
  const { version: _version, savedAt, ...targetSaveState } = targetState
  await saveWorld({
    ...targetSaveState,
    portalGates: settled.gates,
    transforms: settled.transforms ?? targetSaveState.transforms,
  }, worldId, savedAt ? { clientLoadedAt: savedAt } : {}).catch(() => null)
}

function findReturnGate(targetGates: PortalGate[], sourceGate: PortalGate, sourceWorldId: string, targetWorldId: string) {
  return targetGates.find(gate =>
    gate.linkedPortalId === sourceGate.id ||
    gate.id === sourceGate.linkedPortalId ||
    (
      gate.direction === 'two-way' &&
      gate.sourceWorldId === targetWorldId &&
      gate.targetWorldId === sourceWorldId
    ) ||
    gate.targetWorldId === sourceWorldId ||
    (gate.action?.type === 'load_world' && gate.action.worldId === sourceWorldId) ||
    (
      sourceWorldId === WELCOME_HUB_WORLD_ID &&
      (
        gate.id === PORTAL_ZERO_RETURN_GATE_ID ||
        gate.targetWorldId === WELCOME_HUB_WORLD_ID ||
        (gate.action?.type === 'load_world' && gate.action.worldId === WELCOME_HUB_WORLD_ID)
      )
    )
  )
}

async function ensureReturnPortalForArrival(args: {
  sourceGate: PortalGate
  sourceWorldId: string
  sourceWorldName: string
  targetWorldId: string
  targetWorldName?: string
}): Promise<PlayerAvatarPose | null> {
  const { sourceGate, sourceWorldId, sourceWorldName, targetWorldId } = args

  const targetState = await loadWorld(targetWorldId)
  if (!targetState) return null
  const targetGates = targetState.portalGates || []
  const existingReturnGate = findReturnGate(targetGates, sourceGate, sourceWorldId, targetWorldId)

  if (existingReturnGate) {
    const sights = sightsForWorld(targetState)
    if (sights.length > 0) {
      const settled = settleReturnPortal(targetGates, targetState.transforms, targetWorldId, sights)
      await saveSettledReturn(targetWorldId, targetState, settled)
      const poseGate = settled.gates.find(gate => gate.id === existingReturnGate.id) || existingReturnGate
      return derivePortalArrivalPose(poseGate, settled.transforms)
    }
    return derivePortalArrivalPose(existingReturnGate, targetState.transforms)
  }

  if (sourceWorldId === WELCOME_HUB_WORLD_ID && targetWorldId !== WELCOME_HUB_WORLD_ID) {
    const sights = sightsForWorld(targetState)
    const nextPortalGates = upsertPortalZeroReturnGate(targetGates, targetWorldId, sights)
    const returnGate = nextPortalGates.find(gate => gate.id === PORTAL_ZERO_RETURN_GATE_ID)
      || nextPortalGates.find(gate => gate.targetWorldId === WELCOME_HUB_WORLD_ID)
    if (returnGate && nextPortalGates !== targetGates) {
      const { version: _version, savedAt: _savedAt, ...targetSaveState } = targetState
      // Saved only if the world is still as loaded (a save without its loaded time could overwrite a newer one).
      await saveWorld({
        ...targetSaveState,
        portalGates: nextPortalGates,
      }, targetWorldId, targetState.savedAt ? { clientLoadedAt: targetState.savedAt } : {}).catch(() => null)
    }
    return returnGate ? derivePortalArrivalPose(returnGate, targetState.transforms) : null
  }

  if (sourceGate.direction !== 'two-way') return null

  const returnPosition: [number, number, number] = [30, 0, 0]
  const returnGate: PortalGate = {
    id: sourceGate.linkedPortalId || `${sourceGate.id}-return`,
    variant: sourceGate.variant,
    label: sourceWorldName,
    position: returnPosition,
    rotationY: portalRotationTowardCenter(returnPosition),
    scale: sourceGate.scale ?? 1,
    width: sourceGate.width || 2.4,
    height: sourceGate.height || 3.2,
    direction: 'two-way',
    sourceWorldId: targetWorldId,
    targetWorldId: sourceWorldId,
    targetWorldName: sourceWorldName,
    action: { type: 'load_world', worldId: sourceWorldId, worldName: sourceWorldName },
    linkedPortalId: sourceGate.id,
    autoLayout: 'portal-area',
  }
  const nextPortalGates = layoutPortalAreaGates([...targetGates, returnGate], targetState.transforms)
  const savedReturnGate = nextPortalGates.find(gate => gate.id === returnGate.id) || returnGate
  const { version: _version, savedAt: _savedAt, ...targetSaveState } = targetState
  await saveWorld({
    ...targetSaveState,
    portalGates: nextPortalGates,
  }, targetWorldId, targetState.savedAt ? { clientLoadedAt: targetState.savedAt } : {})

  return derivePortalArrivalPose(savedReturnGate, targetState.transforms)
}

async function ensurePortalZeroReturnGateForNewWorld(worldId: string): Promise<PlayerAvatarPose | null> {
  const targetState = await loadWorld(worldId)
  if (!targetState) return null

  const existingGates = targetState.portalGates || []
  const sights = sightsForWorld(targetState)
  const nextGates = upsertPortalZeroReturnGate(existingGates, worldId, sights)
  const returnGate = nextGates.find(gate => gate.id === PORTAL_ZERO_RETURN_GATE_ID)
    || nextGates.find(gate => gate.targetWorldId === WELCOME_HUB_WORLD_ID)
  if (!returnGate) return null

  if (nextGates !== existingGates) {
    const { version: _version, savedAt: _savedAt, ...targetSaveState } = targetState
    await saveWorld({
      ...targetSaveState,
      portalGates: nextGates,
    }, worldId, targetState.savedAt ? { clientLoadedAt: targetState.savedAt } : {})
  }

  return derivePortalArrivalPose(returnGate, targetState.transforms)
}

function PortalRevealBurstMesh({ burst }: { burst: PortalRevealBurst }) {
  const t = Math.min(1, burst.age / 1.35)
  const fade = Math.max(0, 1 - t)
  const particles = useMemo(() => {
    return Array.from({ length: 16 }, (_, index) => {
      const a = burst.seed * 0.017 + index * 2.399
      const r = 0.42 + ((index * 37 + burst.seed) % 100) / 130
      return {
        x: Math.cos(a) * r,
        y: Math.sin(a * 1.7) * 0.42,
        z: Math.sin(a) * 0.06,
        s: 0.035 + ((index * 19 + burst.seed) % 100) / 2200,
      }
    })
  }, [burst.seed])

  return (
    <group position={burst.position} rotation={[0, burst.rotationY, 0]}>
      <mesh position={[0, 1.62, 0.08]} scale={[1 + t * 1.2, 1 + t * 1.2, 1]}>
        <torusGeometry args={[0.78, 0.026, 14, 96]} />
        <meshBasicMaterial color="#fde68a" transparent opacity={0.52 * fade} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 1.62, 0.095]} scale={[0.82 + t * 0.82, 1.18 + t * 1.42, 1]}>
        <ringGeometry args={[0.68, 0.73, 96]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.24 * fade} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <mesh position={[0, 1.62, 0.11]} scale={[0.28 + t * 1.45, 1.3 + t * 1.9, 1]}>
        <circleGeometry args={[1, 72]} />
        <meshBasicMaterial color="#8b5cf6" transparent opacity={0.16 * fade} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      {particles.map((particle, index) => (
        <mesh
          key={index}
          position={[
            particle.x * (0.8 + t * 1.5),
            1.62 + particle.y * (1 + t * 1.35) + t * 0.48,
            0.18 + particle.z,
          ]}
          scale={particle.s * (1 + t * 1.8)}
        >
          <sphereGeometry args={[1, 8, 8]} />
          <meshBasicMaterial color={index % 3 === 0 ? '#fbbf24' : index % 3 === 1 ? '#60a5fa' : '#c084fc'} transparent opacity={0.72 * fade} depthWrite={false} />
        </mesh>
      ))}
    </group>
  )
}

function PortalGateWarmup({ gates }: { gates: PortalGate[] }) {
  if (gates.length === 0) return null
  return (
    <group name="portal-gate-warmup" position={[0, -90, 0]} scale={0.01} frustumCulled={false}>
      {gates.slice(0, 6).map((gate, index) => (
        <PortalGateVisual
          key={`warmup-${gate.id}`}
          gate={{
            ...gate,
            id: `warmup-${gate.id}`,
            label: '',
            position: [index * 4, 0, 0],
            rotationY: 0,
            scale: 1,
            inert: true,
            hidden: false,
          }}
        />
      ))}
    </group>
  )
}

export function PortalGateLayer() {
  const { camera } = useThree()
  const activeWorldId = useOasisStore(s => s.viewingWorldId || s.activeWorldId)
  const persistentPortalGates = useOasisStore(s => s.portalGates)
  const slideAlignment = useOasisStore(s => s.slideAlignment)
  const slideStandScale = useOasisStore(s => s.slideStandScale)
  const slidePlaces = useOasisStore(s => s.slidePlaces)
  const placedCatalogAssets = useOasisStore(s => s.placedCatalogAssets)
  const personalGates = useOasisStore(s => s.localPortalGates)
  const roomWorld = useOasisStore(s => s._worldFromRoom)
  // A personal portal belongs to the local world it was made in, not to the room's world that stands here now.
  const localPortalGates = roomWorld ? NO_GATES : personalGates
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  const transforms = useOasisStore(s => s.transforms)
  const selectedObjectId = useOasisStore(s => s.selectedObjectId)
  const transformMode = useOasisStore(s => s.transformMode)
  const selectObject = useOasisStore(s => s.selectObject)
  const setObjectTransform = useOasisStore(s => s.setObjectTransform)
  const switchWorld = useOasisStore(s => s.switchWorld)
  const refreshWorldRegistry = useOasisStore(s => s.refreshWorldRegistry)
  const triggerStatesRef = useRef<Record<string, PortalTriggerState>>({})
  const xrTriggerStatesRef = useRef<Record<string, PortalTriggerState>>({})
  const activePortalActionRef = useRef<string | null>(null)
  const [unavailableTargets, setUnavailableTargets] = useState<{ worldId: string; key: string; ids: ReadonlySet<string> } | null>(null)
  const gatesRef = useRef<PortalGate[]>([])
  const gateGroupRef = useRef<THREE.Group>(null)
  const firstGateShadersRef = useRef(false)
  const [, setRuntimeRevealVersion] = useState(0)
  const [revealBursts, setRevealBursts] = useState<PortalRevealBurst[]>([])

  const returnSights = useMemo(
    () => sightsForWorld({ slideAlignment, slideStandScale, slidePlaces, placedCatalogAssets }),
    [placedCatalogAssets, slideAlignment, slidePlaces, slideStandScale],
  )
  const settledPersistent = useMemo(() => {
    if (!activeWorldId || roomWorld || returnSights.length === 0) {
      return { gates: persistentPortalGates, transforms, changed: false }
    }
    return settleReturnPortal(persistentPortalGates, transforms, activeWorldId, returnSights)
  }, [activeWorldId, persistentPortalGates, returnSights, roomWorld, transforms])
  const portalGates = useMemo(() => {
    const activeLocalGates = localPortalGates.filter(gate => !gate.sourceWorldId || gate.sourceWorldId === activeWorldId)
    return [...settledPersistent.gates, ...activeLocalGates]
  }, [activeWorldId, localPortalGates, settledPersistent.gates])
  const shownTransforms = settledPersistent.transforms ?? transforms

  const handleTransformChange = useCallback((
    id: string,
    position: [number, number, number],
    rotation: [number, number, number],
    scale: [number, number, number],
  ) => {
    setObjectTransform(id, { position, rotation, scale })
  }, [setObjectTransform])

  useLayoutEffect(() => {
    triggerStatesRef.current = {}
    xrTriggerStatesRef.current = {}
    // A world can place the player more than once (Quest Zero's spawn, then
    // the menu arrival). Never join the two poses into a step through a gate.
    return subscribePlayerAvatarTeleport(() => {
      for (const state of Object.values(triggerStatesRef.current)) state.lastPlayerPosition = null
    })
  }, [activeWorldId])

  useEffect(() => { preloadPortalGateVisualAssets() }, [activeWorldId])

  useEffect(() => {
    const onReveal = (event: Event) => {
      const gateId = (event as CustomEvent<{ gateId?: string }>).detail?.gateId
      if (gateId) {
        revealedRuntimePortalIds.add(gateId)
        const gate = gatesRef.current.find(candidate => candidate.id === gateId)
        if (gate) {
          setRevealBursts(current => [
            ...current.filter(burst => burst.gateId !== gateId),
            {
              id: `${gateId}-${Date.now()}`,
              gateId,
              position: [...gate.position],
              rotationY: gate.rotationY ?? 0,
              age: 0,
              seed: Math.abs(Array.from(gateId).reduce((sum, char) => sum + char.charCodeAt(0), 0)),
            },
          ])
        }
      }
      setRuntimeRevealVersion(version => version + 1)
    }
    window.addEventListener(PORTAL_GATE_REVEAL_EVENT, onReveal)
    return () => window.removeEventListener(PORTAL_GATE_REVEAL_EVENT, onReveal)
  }, [])

  const unknownTargetKey = useMemo(() => {
    const known = new Set(worldRegistry.map(world => world.id))
    const unknown = new Set<string>()
    for (const gate of portalGates) {
      const action = resolvePortalGateAction(gate)
      if (action.type === 'load_world' && action.worldId && !known.has(action.worldId)) unknown.add(action.worldId)
    }
    return JSON.stringify([...unknown].sort())
  }, [portalGates, worldRegistry])

  // A registry refresh also rechecks links whose ids stay outside the discovery list.
  useEffect(() => {
    const ids: string[] = JSON.parse(unknownTargetKey)
    return watchPortalWorldAvailability(ids, (id, missing) => {
      setUnavailableTargets(current => {
        const previous = current?.key === unknownTargetKey && current.worldId === activeWorldId ? current.ids : undefined
        if ((previous?.has(id) ?? false) === missing) return current
        const confirmed = new Set(previous)
        if (missing) confirmed.add(id)
        else confirmed.delete(id)
        return { key: unknownTargetKey, worldId: activeWorldId, ids: confirmed }
      })
    })
  }, [activeWorldId, unknownTargetKey, worldRegistry])

  const gates = useMemo(() => {
    const unavailable = unavailableTargets?.key === unknownTargetKey && unavailableTargets.worldId === activeWorldId
      ? unavailableTargets.ids
      : new Set<string>()
    return portalGates.map(gate => resolvePortalAvailability(applyPortalTransform(gate, shownTransforms[gate.id]), unavailable))
  }, [activeWorldId, portalGates, shownTransforms, unavailableTargets, unknownTargetKey])

  useEffect(() => {
    gatesRef.current = gates
    preloadPortalGateVisualAssets()
  }, [gates])

  const visibleGates = gates.filter(gate => !gate.hidden || revealedRuntimePortalIds.has(gate.id))
  const hiddenWarmupGates = gates.filter(gate => gate.hidden && !revealedRuntimePortalIds.has(gate.id))
  const hasVisibleGates = visibleGates.length > 0
  useLayoutEffect(() => {
    const group = gateGroupRef.current
    if (!hasVisibleGates || !group || firstGateShadersRef.current) return
    firstGateShadersRef.current = true
    group.visible = false
    const reveal = () => { group.visible = true }
    void precompileArrivalShaders(group).then(reveal)
    return reveal
  }, [hasVisibleGates])

  const runWorldTransition = useCallback(async (
    gate: PortalGate,
    targetWorldName: string | undefined,
    switcher: () => void | string | Promise<void | string>,
    options?: { targetWorldId?: string; arrivalPosePromise?: Promise<PlayerAvatarPose | null> },
  ) => {
    const settings = readPortalTransitionSettings()
    if (!settings.enabled) {
      const arrivalPose = options?.arrivalPosePromise
        ? await options.arrivalPosePromise.catch(() => null)
        : derivePortalArrivalPose(gate)
      const switchedWorldId = await switcher()
      const targetWorldId = typeof switchedWorldId === 'string' ? switchedWorldId : options?.targetWorldId
      if (targetWorldId) await waitForWorldReady(targetWorldId)
      if (arrivalPose) {
        requestPlayerAvatarGateArrival(targetWorldId ?? useOasisStore.getState().activeWorldId, arrivalPose)
        settlePortalArrivalCamera(camera, arrivalPose)
        window.setTimeout(() => endGateArrivalIn(targetWorldId), 1500)
      }
      return
    }

    const perspectiveCamera = camera instanceof THREE.PerspectiveCamera ? camera : null
    const originalFov = perspectiveCamera?.fov
    const inputManager = useInputManager.getState()
    const shouldManageInput = inputManager.inputState !== 'ui-focused' && inputManager.inputState !== 'agent-focus'
    if (shouldManageInput) inputManager.enterUIFocus()

    if (settings.rollReveal) void preloadPortalRevealRoll()
    const tripStartedAt = portalClock()
    emitPortalTransitionStart(gate, settings, targetWorldName)
    let inputReturned = false
    let releaseKeys: (() => void) | null = null

    const switchDelayMs = Math.max(0, (settings.swallowSeconds + settings.tunnelSeconds * PORTAL_WORLD_SWITCH_TUNNEL_FRACTION) * 1000)
    const remainingTunnelMs = Math.max(0, settings.tunnelSeconds * (1 - PORTAL_WORLD_SWITCH_TUNNEL_FRACTION) * 1000)
    const revealMs = Math.max(0, settings.revealSeconds * 1000)

    try {
      void animatePortalCameraSwallow(camera, gate, settings)
      await sleep(switchDelayMs)
      const arrivalPose = options?.arrivalPosePromise
        ? await options.arrivalPosePromise.catch(() => null)
        : derivePortalArrivalPose(gate)
      const switchedWorldId = await switcher()
      // From here the flag judges the NEW world (as the World menu's trip does at its step 4): lowered at the trip's start,
      // it went up again during the swallow while the old world was still on screen and steady, so neither the tunnel
      // nor the roll waited for the new world (the rig proof, 3 Dec: the roll fired under the tunnel).
      resetTravelReady()
      emitPortalTransitionReady()
      const targetWorldId = typeof switchedWorldId === 'string' ? switchedWorldId : options?.targetWorldId
      if (targetWorldId) {
        await waitForWorldReady(targetWorldId)
      }
      if (arrivalPose) {
        requestPlayerAvatarGateArrival(targetWorldId ?? useOasisStore.getState().activeWorldId, arrivalPose)
        settlePortalArrivalCamera(camera, arrivalPose)
      }
      await sleep(remainingTunnelMs)
      // The roll out of the gate starts when the new world is drawn, not when the arrival was decided (the owner, 3 Dec
      // 16:38: "the animation of my arrival, when I roll out of the portal gate, didn't play... synchronize me rolling out
      // with when we actually load the map"). The tunnel overlay holds until the world draws steadily (travel-ready.ts);
      // the roll used to start on its own clock under it. Now it waits for the overlay's own reveal (the page proof on this
      // PC, 4 Dec: with a file still loading the tunnel held past the 'drawn' wait's cap and the roll ran under it), at
      // most as long as the overlay holds its tunnel, then the drawn flag as before.
      await waitPortalReveal((LOAD_GATED_TUNNEL_MAX_S + settings.swallowSeconds + 2) * 1000, tripStartedAt)
      await waitTravelReady(500)
      if (settings.rollReveal) {
        // Controls back to the body first (its keys still held by the cinematic), so the roll's slide is drawn as it
        // happens; then the same exit as a trip from the World menu (world-travel-exit.ts): a portal at his back if
        // none stands there, the roll out of it, the portal closing.
        if (shouldManageInput && useInputManager.getState().inputState === 'ui-focused') {
          useInputManager.getState().returnToPrevious()
          inputReturned = true
        }
        // Keys held for the roll; let go on the release below, or by the hold's own timer whatever happens.
        releaseKeys = holdKeysFor(revealMs + 1500, () => {
          openTravelExit(arrivalPose ?? getPlayerAvatarPose(), targetWorldId ?? useOasisStore.getState().activeWorldId, { gateId: gate.id, targetWorldName })
        })
      }
      await sleep(revealMs)
      endGateArrivalIn(targetWorldId)
    } finally {
      releaseKeys?.()
      if (perspectiveCamera && typeof originalFov === 'number') {
        perspectiveCamera.fov = originalFov
        perspectiveCamera.updateProjectionMatrix()
      }
      const currentInputManager = useInputManager.getState()
      if (shouldManageInput && !inputReturned && currentInputManager.inputState === 'ui-focused') {
        currentInputManager.returnToPrevious()
      }
    }
  }, [camera])

  const handlePortalAction = useCallback(async (gate: PortalGate) => {
    if (activePortalActionRef.current) return
    activePortalActionRef.current = gate.id
    // Include the interval before the world changes even with portal VFX turned off.
    const release = suspendFallReturn()
    try {
      const action = resolvePortalGateAction(gate)
      if (action.type === 'load_world') {
        if (action.worldId) {
          const id = action.worldId
          const targetWorldName = worldRegistry.find(world => world.id === id)?.name
          const sourceWorldName = worldRegistry.find(world => world.id === activeWorldId)?.name || 'This world'
          const arrivalPosePromise = ensureReturnPortalForArrival({
            sourceGate: gate,
            sourceWorldId: activeWorldId,
            sourceWorldName,
            targetWorldId: id,
            targetWorldName,
          })
          await runWorldTransition(gate, targetWorldName, () => {
            // As for a direct /w/ link, a hosted destination outside the registry opens as a visit.
            openWorldDestination(id)
            return id
          }, {
            targetWorldId: id,
            arrivalPosePromise,
          })
        }
        return
      }

      if (action.type === 'create_world') {
        const fallbackName = action.name || 'New Oasis World'
        const requestedName = action.promptForName === false
          ? fallbackName
          : await kitPrompt({ title: 'Name this new world', defaultValue: fallbackName, confirm: 'Create' })
        const name = requestedName?.trim()
        if (!name) return
        const nextWorldName = name.slice(0, 50)
        const metaPromise = createWorld(nextWorldName, action.icon || 'UI', {
          visibility: action.visibility || 'private',
          // A template brings its own ground.
          ground: !action.templateWorldId,
        })
        const sourceWorldId = activeWorldId
        const sourceWorldName = worldRegistry.find(world => world.id === activeWorldId)?.name || 'This world'
        const fromPortalZero = sourceWorldId === WELCOME_HUB_WORLD_ID
        const preparedMetaPromise = metaPromise.then(async meta => {
          if (!action.templateWorldId) return meta
          const template = await loadWorld(action.templateWorldId)
          if (template) {
            const { version: _version, savedAt: _savedAt, ...templateState } = template
            const sights = fromPortalZero ? sightsForWorld(templateState) : []
            await saveWorld({
              ...templateState,
              portalGates: fromPortalZero ? upsertPortalZeroReturnGate(templateState.portalGates, meta.id, sights) : templateState.portalGates,
            }, meta.id, { clientLoadedAt: meta.lastSavedAt })
          }
          return meta
        })
        // The way back: to the world he came from (from Portal Zero that is Portal Zero, as before).
        const arrivalPosePromise = preparedMetaPromise.then(meta => fromPortalZero
          ? ensurePortalZeroReturnGateForNewWorld(meta.id)
          : ensureReturnPortalForArrival({
            sourceGate: { ...gate, direction: 'two-way' },
            sourceWorldId,
            sourceWorldName,
            targetWorldId: meta.id,
            targetWorldName: nextWorldName,
          }))
        await runWorldTransition(gate, nextWorldName, async () => {
          const meta = await preparedMetaPromise
          refreshWorldRegistry()
          switchWorld(meta.id)
          return meta.id
        }, {
          arrivalPosePromise,
        })
        return
      }

      if (action.type === 'external_url') {
        const nextUrl = new URL(action.url, window.location.href)
        if (nextUrl.protocol !== 'http:' && nextUrl.protocol !== 'https:') {
          await kitAlert({ title: 'This portal cannot open that', body: 'A portal opens only http or https addresses.' })
          return
        }
        if (action.returnUrl && !nextUrl.searchParams.has('returnUrl')) {
          const returnUrl = action.returnUrl === 'current' ? window.location.href : action.returnUrl
          nextUrl.searchParams.set('returnUrl', returnUrl)
        }
        if (action.requiresConfirm && !(await kitConfirm({ title: `Open ${action.label || nextUrl.hostname}?`, body: nextUrl.toString(), confirm: 'Open' }))) return
        if (isSameOriginDemoRouterUrl(nextUrl)) {
          const assignment = await fetchDemoAssignment(nextUrl)
          if (assignment?.worldId) {
            rememberAssignedWorldShortCode(assignment.worldId, assignment.shortCode)
            await runWorldTransition(gate, assignment.worldName || 'Demo world', () => {
              switchWorld(assignment.worldId!)
              return assignment.worldId!
            }, {
              targetWorldId: assignment.worldId,
            })
            return
          }
        }
        window.location.assign(nextUrl.toString())
        return
      }

      await kitAlert({ title: action.message })
    } catch (error) {
      console.error('[PortalGateLayer] Portal action failed:', error)
      void kitAlert({ title: 'The portal did not open', body: error instanceof Error ? error.message : 'Portal action failed.', danger: true })
    } finally {
      release()
      window.setTimeout(() => {
        if (activePortalActionRef.current === gate.id) activePortalActionRef.current = null
      }, 750)
    }
  }, [activeWorldId, refreshWorldRegistry, runWorldTransition, switchWorld, worldRegistry])

  useFrame(({ gl }) => {
    if (visibleGates.length === 0) return
    if (gateGroupRef.current?.visible === false || isWorldTravelActive() || activePortalActionRef.current) {
      // Neither a hidden gate nor an automated arrival roll is a walk into a portal.
      for (const states of [triggerStatesRef.current, xrTriggerStatesRef.current]) {
        for (const state of Object.values(states)) state.lastPlayerPosition = null
      }
      return
    }
    const immersive = gl.xr.isPresenting
    const xrTravel = immersive ? getVrPortalTravel() : null
    const pose = immersive ? xrTravel?.readPose() : getPlayerAvatarPose()
    if (!immersive || !pose) {
      // A fresh XR entry or recovered tracking must sample a new starting side of the gate.
      for (const state of Object.values(xrTriggerStatesRef.current)) state.lastPlayerPosition = null
    }
    if (!pose) return

    const triggerStates = immersive ? xrTriggerStatesRef.current : triggerStatesRef.current
    const nowMs = Date.now()
    for (const gate of visibleGates) {
      // Creation and external links open desktop UI. Only world links can travel in XR.
      const xrAction = xrTravel ? resolvePortalGateAction(gate) : null
      if (xrAction && (xrAction.type !== 'load_world' || !xrAction.worldId || xrAction.worldId === activeWorldId)) continue
      const state = triggerStates[gate.id] || createPortalTriggerState()
      refinePortalSkyOnApproach(gate, state.lastPlayerPosition, pose.position)
      if (!shouldTriggerPortal(pose.position, gate, state, {
        nowMs,
        cooldownMs: PORTAL_COOLDOWN_MS,
        oneShot: false,
        activationDepth: DEFAULT_PORTAL_ACTIVATION_DEPTH,
      })) {
        triggerStates[gate.id] = state
        continue
      }

      triggerStates[gate.id] = markPortalTriggered(state, nowMs)
      if (xrTravel && xrAction?.type === 'load_world') {
        const target = xrAction.worldId
        xrTravel.go(target, () => {
          // Reuse a return gate in the loaded destination, settled to the same clear pose rendered on screen.
          const destination = useOasisStore.getState()
          const sights = destination._worldFromRoom ? [] : sightsForWorld(destination)
          const settled = sights.length > 0
            ? settleReturnPortal(destination.portalGates, destination.transforms, target, sights)
            : { gates: destination.portalGates, transforms: destination.transforms }
          const returnGate = findReturnGate(settled.gates, gate, activeWorldId, target)
          return returnGate ? derivePortalArrivalPose(returnGate, settled.transforms ?? destination.transforms) : null
        })
      } else {
        void handlePortalAction(gate)
      }
      break
    }
  })

  useFrame((_, delta) => {
    if (revealBursts.length === 0) return
    setRevealBursts(current => current
      .map(burst => ({ ...burst, age: burst.age + delta }))
      .filter(burst => burst.age < 1.35))
  })

  if (visibleGates.length === 0 && hiddenWarmupGates.length === 0 && revealBursts.length === 0) return null

  return (
    <group ref={gateGroupRef} name="portal-gate-layer">
      <PortalGateWarmup gates={hiddenWarmupGates} />
      {revealBursts.map(burst => (
        <PortalRevealBurstMesh key={burst.id} burst={burst} />
      ))}
      {visibleGates.map(gate => {
        const baseGate = portalGates.find(portal => portal.id === gate.id) || gate
        const isLocalGate = localPortalGates.some(portal => portal.id === gate.id)
        const label = resolvePortalDisplayLabel(gate, worldRegistry)
        const childGate: PortalGate = {
          ...gate,
          label,
          position: [0, 0, 0],
          rotationY: 0,
          width: baseGate.width,
          height: baseGate.height,
          scale: 1,
        }
        // A visitor's personal door is a way home. Both its sign and its surface take the same trip as walking through it.
        if (isKeptDoor(baseGate, localPortalGates, activeWorldId)) {
          const enter = () => {
            const s = useOasisStore.getState()
            if (s.placementPending || s._worldFromRoom || useInputManager.getState().pointerLocked) return
            if (!s.worldRegistry.some(w => w.id === gate.targetWorldId && w.ownedByViewer)) return
            void handlePortalAction(gate)
          }
          return (
            <group key={gate.id} position={gate.position} rotation={[0, gate.rotationY ?? 0, 0]} scale={gate.scale ?? 1}
              ref={group => { if (group) personalDoorActions.set(group, enter) }}
              onClick={e => {
                e.stopPropagation()
                if (e.button === 0 && e.delta <= 6) enter()
              }}>
              <PortalGateVisual gate={childGate} />
              <Html position={[0, 1.4, 0]} center zIndexRange={WORLD_Z_RANGE}>
                <KitButton variant="primary" data-film-hide="" data-kept-door="" onClick={event => { event.stopPropagation(); enter() }}
                  style={{ whiteSpace: 'nowrap', letterSpacing: '0.03em', fontSize: 13 }}>
                  {KEEP_LINES.door}
                </KitButton>
              </Html>
            </group>
          )
        }
        return (
          <SelectableWrapper
            key={gate.id}
            id={gate.id}
            selected={selectedObjectId === gate.id}
            onSelect={selectObject}
            transformMode={transformMode}
            onTransformChange={handleTransformChange}
            initialPosition={gate.position}
            initialRotation={[0, gate.rotationY ?? 0, 0]}
            initialScale={gate.scale ?? 1}
            allowTransform={!isLocalGate}
          >
            <PortalGateVisual gate={childGate} />
          </SelectableWrapper>
        )
      })}
    </group>
  )
}
