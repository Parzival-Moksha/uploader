import { getCameraSnapshot } from './camera-bridge'

export interface PlayerAvatarPose {
  position: [number, number, number]
  yaw: number
  forward: [number, number, number]
  /** A teleport may bring the walking camera with it (a reload puts it back: lib/reload-resume.ts); else it goes behind. */
  camera?: PlayerCameraOrbit
  /** A world's spawn (lib/world-spawn.ts): the camera behind at the landing height, not a portal's arrival look-down. */
  landing?: boolean
  /** The height is a floor somebody has looked at, so it stays also at or below 0 on a world with a ground. */
  onFloor?: boolean
  /** True only while the avatar is standing on solid ground/floor (not jumping, falling, flying, or over a hole). */
  grounded?: boolean
  /** The portal this pose steps out of (a portal's arrival, PortalGateLayer): the arrival draws no gate of its own when
   *  that one stands in the world (lib/world-travel-exit.ts). */
  gateId?: string
}

export type PlayerAvatarPlacement = PlayerAvatarPose & { keepHeldMovement?: true }

/** The walking camera around the player: its angle round, its height angle, and the zoom (0..1). */
export interface PlayerCameraOrbit {
  azimuth: number
  elevation: number
  zoom: number
}

export interface CastSpawn {
  position: [number, number, number]
  rotation: [number, number, number]
}

export const PLAYER_AVATAR_LIPSYNC_ID = 'player-avatar'
/** The name of the local player's own avatar group in the scene: a check that must look past his own body finds it by this. */
export const LOCAL_PLAYER_OBJECT_NAME = 'oasis-local-player'

const DEFAULT_CAST_DISTANCE = 3
const DEFAULT_GROUND_Y = 0

let latestPlayerAvatarPose: PlayerAvatarPlacement | null = null
let latestOnlineVisitArrival: { visitKey: string; pose: PlayerAvatarPose; seq: number } | null = null
const onlineVisitArrivalListeners = new Set<() => void>()
let playerSpellCasting = false
let playerManaRecharging = false
let playerAnimationState = 'idle'
const spellListeners = new Set<() => void>()
const manaRechargeListeners = new Set<() => void>()
const animationStateListeners = new Set<(state: string) => void>()
const teleportListeners = new Set<(pose: PlayerAvatarPlacement) => void>()

function cloneVec3(value: [number, number, number]): [number, number, number] {
  return [value[0], value[1], value[2]]
}

function notifySpellListeners() {
  for (const listener of spellListeners) {
    listener()
  }
}

/** How many poses have been published so far (it only grows, whatever the clock does): a reader that must not act on a pose from before some
 *  event notes the count at that event and trusts only a pose whose count is higher. 0 while there is no pose. */
let publishedPoseCount = 0
let latestPlayerAvatarPoseSeq = 0
export function getPlayerAvatarPoseSeq(): number {
  return latestPlayerAvatarPose ? latestPlayerAvatarPoseSeq : 0
}
/** The count of poses published so far, pose or none: the mark a reader takes at an event. */
export function getPlayerAvatarPoseCount(): number {
  return publishedPoseCount
}

export function setPlayerAvatarPose(pose: PlayerAvatarPose | null): void {
  publishedPoseCount += 1
  latestPlayerAvatarPoseSeq = publishedPoseCount
  latestPlayerAvatarPose = pose
    ? {
        position: cloneVec3(pose.position),
        yaw: pose.yaw,
        forward: cloneVec3(pose.forward),
        ...(pose.grounded !== undefined ? { grounded: pose.grounded } : {}),
      }
    : null
}

/** Only where the avatar stands, into `out`: for what runs every frame for every body (no copy is made). False: no avatar. */
export function readPlayerAvatarPosition(out: { set(x: number, y: number, z: number): unknown }): boolean {
  const at = latestPlayerAvatarPose?.position
  if (!at) return false
  out.set(at[0], at[1], at[2])
  return true
}

export function getPlayerAvatarPose(): PlayerAvatarPlacement | null {
  if (!latestPlayerAvatarPose) return null
  return {
    position: cloneVec3(latestPlayerAvatarPose.position),
    yaw: latestPlayerAvatarPose.yaw,
    forward: cloneVec3(latestPlayerAvatarPose.forward),
    ...(latestPlayerAvatarPose.camera ? { camera: { ...latestPlayerAvatarPose.camera } } : {}),
    // A world's spawn asked for before the avatar listens (it mounts after the world is ready, as on a fresh copy's
    // first page) is read from here: without its landing flag the camera took a portal's 45-degree look-down instead of
    // the landing height (Hustler's gate on main c2c235ba, 3 Dec: pitch -42.9, 0.7.4 -19.1; lib/landing-camera.ts).
    ...(latestPlayerAvatarPose.landing ? { landing: true } : {}),
    ...(latestPlayerAvatarPose.keepHeldMovement ? { keepHeldMovement: true } : {}),
    ...(latestPlayerAvatarPose.grounded !== undefined ? { grounded: latestPlayerAvatarPose.grounded } : {}),
  }
}

// The walking camera as PlayerAvatar last left it (one object, written in place every frame: no garbage).
const latestCameraOrbit: PlayerCameraOrbit = { azimuth: Math.PI, elevation: 0.3, zoom: 0 }
let cameraOrbitKnown = false

export function setPlayerCameraOrbit(azimuth: number, elevation: number, zoom: number): void {
  latestCameraOrbit.azimuth = azimuth
  latestCameraOrbit.elevation = elevation
  latestCameraOrbit.zoom = zoom
  cameraOrbitKnown = true
}

export function getPlayerCameraOrbit(): PlayerCameraOrbit | null {
  return cameraOrbitKnown ? { ...latestCameraOrbit } : null
}

export function getPlayerSpellCasting(): boolean {
  return playerSpellCasting
}

export function setPlayerSpellCasting(active: boolean): void {
  if (playerSpellCasting === active) return
  playerSpellCasting = active
  notifySpellListeners()
}

export function subscribePlayerSpellCasting(listener: () => void): () => void {
  spellListeners.add(listener)
  return () => {
    spellListeners.delete(listener)
  }
}

function notifyManaRechargeListeners() {
  for (const listener of manaRechargeListeners) {
    listener()
  }
}

export function getPlayerManaRecharging(): boolean {
  return playerManaRecharging
}

export function setPlayerManaRecharging(active: boolean): void {
  if (playerManaRecharging === active) return
  playerManaRecharging = active
  notifyManaRechargeListeners()
}

export function getPlayerAnimationState(): string {
  return playerAnimationState
}

export function setPlayerAnimationState(state: string): void {
  const next = state || 'idle'
  if (next === playerAnimationState) return
  playerAnimationState = next
  for (const listener of animationStateListeners) {
    listener(next)
  }
}

export function subscribePlayerAnimationState(listener: (state: string) => void): () => void {
  animationStateListeners.add(listener)
  return () => {
    animationStateListeners.delete(listener)
  }
}

export function subscribePlayerManaRecharging(listener: () => void): () => void {
  manaRechargeListeners.add(listener)
  return () => {
    manaRechargeListeners.delete(listener)
  }
}

let thirdPersonCameraRestored = false

/**
 * Someone (the village camera rig) moved the camera away from third-person and then put it back
 * exactly where third-person left it. PlayerAvatar should keep its stored azimuth / elevation on
 * return instead of re-deriving them from the camera offset (shoulder bias of ~8° per visit).
 */
export function markThirdPersonCameraRestored(): void {
  thirdPersonCameraRestored = true
}

/** One-shot read of markThirdPersonCameraRestored(), used by PlayerAvatar on third-person entry. */
export function consumeThirdPersonCameraRestored(): boolean {
  const restored = thirdPersonCameraRestored
  thirdPersonCameraRestored = false
  return restored
}

/** Where a teleport puts the feet: at its own height when that is known to be a floor or there is no ground, else a height above 0, else the terrain. */
export function teleportHeight(pose: PlayerAvatarPose, groundless: boolean, terrainY: () => number): number {
  const y = pose.position[1]
  return Number.isFinite(y) && (pose.onFloor || groundless || y > 0) ? y : terrainY()
}

// Some initial placements run before the first playable frame, including a spawn sent before the avatar mounts.
// A late-mounting avatar still gets that one arrival. Subsequent visits and explicit teleports require release.
const initialArrival = { placedFor: null as string | null, playableFor: null as string | null, closed: false }

export function markPlayerWorldPlayable(worldId: string): void {
  initialArrival.playableFor ??= worldId
  if (initialArrival.playableFor !== worldId || initialArrival.placedFor !== null) initialArrival.closed = true
}

/**
 * Where a trip through a gate puts the player in a world. The world's own spawn is meant to come before it, but on a slow
 * line it comes later (the trip waits 1.8 s for the world): it used to win then, and the roll out of the gate began there,
 * facing another way (27 Dec, a world 2.5 s late). A late spawn of the same world now lands them at the gate's place.
 */
let gateArrival: { worldId: string; pose: PlayerAvatarPose } | null = null
export function requestPlayerAvatarGateArrival(worldId: string, pose: PlayerAvatarPose): void {
  requestPlayerAvatarTeleport(pose)
  gateArrival = { worldId, pose }
}
/** The trip is over and its world stands: from now on that world's spawn is a new arrival. */
export function endPlayerAvatarGateArrival(): void { gateArrival = null }

export function requestPlayerAvatarWorldSpawn(worldId: string, spawn: PlayerAvatarPose): void {
  const pose = gateArrival?.worldId === worldId ? gateArrival.pose : spawn
  gateArrival = null
  const keepHeldMovement = !initialArrival.closed
    && (initialArrival.placedFor === null || initialArrival.placedFor === worldId)
    && (initialArrival.playableFor === null || initialArrival.playableFor === worldId)
  initialArrival.placedFor ??= worldId
  if (!keepHeldMovement || initialArrival.playableFor !== null) initialArrival.closed = true
  publishPlayerAvatarTeleport(pose, keepHeldMovement)
}

export function requestPlayerAvatarTeleport(pose: PlayerAvatarPose): void {
  gateArrival = null
  initialArrival.closed = true
  publishPlayerAvatarTeleport(pose, false)
}

export function markOnlineVisitArrival(visitKey: string, pose: PlayerAvatarPose): void {
  latestOnlineVisitArrival = {
    visitKey,
    pose: {
      position: cloneVec3(pose.position),
      yaw: pose.yaw,
      forward: cloneVec3(pose.forward),
    },
    seq: publishedPoseCount,
  }
  for (const listener of onlineVisitArrivalListeners) listener()
}

export function getOnlineVisitArrivalPose(visitKey: string): PlayerAvatarPose | null {
  if (!latestOnlineVisitArrival || latestOnlineVisitArrival.visitKey !== visitKey) return null
  if (latestPlayerAvatarPose && publishedPoseCount > latestOnlineVisitArrival.seq) {
    return {
      position: cloneVec3(latestPlayerAvatarPose.position),
      yaw: latestPlayerAvatarPose.yaw,
      forward: cloneVec3(latestPlayerAvatarPose.forward),
    }
  }
  return {
    position: cloneVec3(latestOnlineVisitArrival.pose.position),
    yaw: latestOnlineVisitArrival.pose.yaw,
    forward: cloneVec3(latestOnlineVisitArrival.pose.forward),
  }
}

export function subscribeOnlineVisitArrival(listener: () => void): () => void {
  onlineVisitArrivalListeners.add(listener)
  return () => { onlineVisitArrivalListeners.delete(listener) }
}

function publishPlayerAvatarTeleport(pose: PlayerAvatarPose, keepHeldMovement: boolean): void {
  const next: PlayerAvatarPlacement = {
    position: cloneVec3(pose.position),
    yaw: pose.yaw,
    forward: cloneVec3(pose.forward),
    ...(pose.camera ? { camera: { ...pose.camera } } : {}),
    ...(pose.landing ? { landing: true } : {}),
    ...(pose.onFloor ? { onFloor: true } : {}),
    ...(keepHeldMovement ? { keepHeldMovement: true } : {}),
  }
  latestPlayerAvatarPose = next
  if (latestOnlineVisitArrival) {
    latestOnlineVisitArrival.pose = {
      position: cloneVec3(next.position),
      yaw: next.yaw,
      forward: cloneVec3(next.forward),
    }
  }
  for (const listener of teleportListeners) {
    listener(next)
  }
}

type TurnToSeeListener = (target: [number, number, number], ms: number, source?: 'craft' | 'words') => boolean
const turnToSeeListeners = new Set<TurnToSeeListener>()

/**
 * E at a Studio station whose panel he cannot see (lib/studio/station-turn.ts): PlayerAvatar turns him and the view to
 * `target` over `ms`, eased. True when it does: walking in third person, the point off his screen, the right button not
 * held, no cinematic. A station already in view stays put. Craft asks to frame
 * the build site even if it is just inside the edge of the current view.
 */
export function requestPlayerTurnToSee(target: [number, number, number], ms: number, source?: 'craft' | 'words'): boolean {
  let started = false
  for (const listener of turnToSeeListeners) started = listener(target, ms, source) || started
  return started
}

export function subscribePlayerTurnToSee(listener: TurnToSeeListener): () => void {
  turnToSeeListeners.add(listener)
  return () => {
    turnToSeeListeners.delete(listener)
  }
}

export function subscribePlayerAvatarTeleport(listener: (pose: PlayerAvatarPlacement) => void): () => void {
  teleportListeners.add(listener)
  return () => {
    teleportListeners.delete(listener)
  }
}

export function derivePlayerCastSpawn(distance = DEFAULT_CAST_DISTANCE): CastSpawn {
  const pose = getPlayerAvatarPose()
  if (pose) {
    const [px, py, pz] = pose.position
    let [fx, , fz] = pose.forward
    const forwardLength = Math.hypot(fx, fz)
    if (forwardLength > 0.0001) {
      fx /= forwardLength
      fz /= forwardLength
    } else {
      fx = Math.sin(pose.yaw)
      fz = Math.cos(pose.yaw)
    }
    return {
      position: [px + fx * distance, py, pz + fz * distance],
      rotation: [0, pose.yaw, 0],
    }
  }

  const camera = getCameraSnapshot()
  if (camera) {
    const [cx, , cz] = camera.position
    let [fx, , fz] = camera.forward
    const forwardLength = Math.hypot(fx, fz)
    if (forwardLength > 0.0001) {
      fx /= forwardLength
      fz /= forwardLength
    } else {
      fx = 0
      fz = 1
    }
    const yaw = Math.atan2(fx, fz || 1)
    return {
      position: [cx + fx * distance, DEFAULT_GROUND_Y, cz + fz * distance],
      rotation: [0, yaw, 0],
    }
  }

  return {
    position: [0, DEFAULT_GROUND_Y, distance],
    rotation: [0, 0, 0],
  }
}

// ── Cinematic: the page walks the avatar (world travel through a portal, world-travel.ts) ──
// While set, the keys and mouse-look do nothing; with a target, the avatar walks to it at `speed` (metres a second).

export interface PlayerCinematic {
  target: [number, number] | null
  speed: number
}

let cinematic: PlayerCinematic | null = null

export function setPlayerCinematic(next: PlayerCinematic | null): void {
  cinematic = next
}

export function getPlayerCinematic(): PlayerCinematic | null {
  return cinematic
}
