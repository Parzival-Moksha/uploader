// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// COMBAT AIM — where a cast leaves from, where it goes, what it will hit. One function for
// every combat spell (bolts, lightning, ice, the machine gun) and every camera.
//
//   1. A ray from the camera through the crosshair meets the first real thing: a world
//      object's meshes (not a guessed sphere), a moving actor, the terrain or the ground.
//   2. The bolt leaves the hand in third person; in first person (third person zoomed in),
//      noclip and orbit it leaves just under the camera's centre. If the aimed point is not
//      in front of the hand (aiming at the ground at your feet, a wall at your shoulder),
//      it leaves from the camera too, so it can never fly back or up past the player.
//   3. A second ray from that origin to the aimed point catches anything in between.
// The old aim tested invisible spheres around each object (radius 0.9 x scale: a dune at
// scale 20 was an 18 m ball) — bolts flew at, and burst on, things nobody could see.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import * as THREE from 'three'

import { useInputManager } from '@/lib/input-manager'
import { aimDirection } from '@/lib/cursor-aim'
import { useOasisStore } from '@/store/oasisStore'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { REFERENCE_AVATAR_HEIGHT, getPlayerAvatarHeight } from '../combat-stance'
import { hasTerrainRelief, sampleTerrainHeightAt } from '@/lib/forge/terrain-brush'
import { getLatestPlayers, getLocalSessionId, getPvpEnabled } from '@/lib/pvp-bridge'
import { getVillageAnchors } from '@/components/village/village-actions'
import { VILLAGE_TARGET_HEIGHT, VILLAGE_TARGET_PREFIX, VILLAGE_TARGET_RADIUS, canHitVillageAgent } from '@/lib/village/village-combat'

import { BOLT_MAX_RANGE_M, segmentSphereEntry, type ActorTarget, type Vec3 } from './flight'
import { vrCastLeadFor } from './firebolt/vr-firebolt-look'
import { firstMinuteTargets } from '@/lib/first-minute'

export interface CombatAim {
  origin: THREE.Vector3
  direction: THREE.Vector3
  /** The point under the crosshair (or far along it when it meets nothing). */
  aimPoint: THREE.Vector3
  /** Distance from origin to the first world surface on the way; null when the shot meets nothing. */
  impactDistance: number | null
  impactObjectId: string | null
  /** Actor under the crosshair (lightning strikes use it). */
  aimedActor: ActorTarget | null
  fromHand: boolean
  /** VR controller tip, before the lead. Null for mouse, phone and an agent's cast. */
  hand: THREE.Vector3 | null
}

// ─═̷─ Moving targets ─═̷─
/** Village agents and PvP players, as chest spheres. `excludeLocal`: leave out this client's own capsule. */
export function collectActorTargets(excludeLocal = true): ActorTarget[] {
  const actors: ActorTarget[] = []
  if (getPvpEnabled()) {
    const localId = excludeLocal ? getLocalSessionId() : null
    for (const player of getLatestPlayers()) {
      if (!player.alive || player.sessionId === localId) continue
      // The same body as an agent's: at 0.7 the head of somebody standing was out of it, and a shot at it flew through.
      actors.push({ id: `pvp:${player.sessionId}`, center: [player.position[0], player.position[1] + VILLAGE_TARGET_HEIGHT, player.position[2]], radius: VILLAGE_TARGET_RADIUS })
    }
  }
  const now = Date.now()
  for (const [agentId, anchor] of Object.entries(getVillageAnchors())) {
    if (!canHitVillageAgent(agentId, now)) continue
    actors.push({ id: `${VILLAGE_TARGET_PREFIX}${agentId}`, center: [anchor[0], anchor[1] + VILLAGE_TARGET_HEIGHT, anchor[2]], radius: VILLAGE_TARGET_RADIUS })
  }
  // The first-minute dummy (prototype, only with its switch on: src/lib/first-minute.ts).
  for (const t of firstMinuteTargets(now)) actors.push(t)
  return actors
}

// ─═̷─ World meshes ─═̷─
interface MeshCache { scene: THREE.Object3D | null; at: number; meshes: THREE.Object3D[] }
const meshCache: MeshCache = { scene: null, at: 0, meshes: [] }
const MESH_CACHE_MS = 400

function isSolidMesh(object: THREE.Object3D): boolean {
  const mesh = object as THREE.Mesh
  if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return false
  if (mesh.userData?.oasisSelectionProxy) return false
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  return materials.some(m => m && m.visible !== false && !(m.transparent && m.opacity < 0.08))
}

/** Visible meshes of world objects (groups tagged userData.oasisObjectId). Skinned meshes are skipped: costly to ray-test. */
function worldMeshes(scene: THREE.Object3D): THREE.Object3D[] {
  const now = performance.now()
  if (meshCache.scene === scene && now - meshCache.at < MESH_CACHE_MS) return meshCache.meshes
  const meshes = collectWorldMeshes(scene)
  meshCache.scene = scene
  meshCache.at = now
  meshCache.meshes = meshes
  return meshes
}

function collectWorldMeshes(scene: THREE.Object3D, updateTransforms = false): THREE.Object3D[] {
  const meshes: THREE.Object3D[] = []
  const visit = (object: THREE.Object3D) => {
    if (!object.visible) return
    if (object.name === 'combat-bolt-layer') return
    if (object.userData?.oasisObjectId) {
      // A contact timer can run between mounting a wall and its first rendered frame.
      if (updateTransforms) object.updateWorldMatrix(true, true)
      object.traverseVisible(child => { if (isSolidMesh(child)) meshes.push(child) })
      return
    }
    for (const child of object.children) visit(child)
  }
  visit(scene)
  return meshes
}

function objectIdOf(object: THREE.Object3D | null): string | null {
  for (let o = object; o; o = o.parent) {
    const id = o.userData?.oasisObjectId
    if (typeof id === 'string') return id
  }
  return null
}

function groundHeightAt(x: number, z: number): number {
  const heights = useOasisStore.getState().terrainHeights
  return heights && heights.length > 0 && hasTerrainRelief(heights) ? sampleTerrainHeightAt(heights, x, z) : 0
}

/** Distance along a ray to the ground or terrain, marching coarse then refining; null if none within maxDistance. */
export function rayGroundDistance(origin: THREE.Vector3, dir: THREE.Vector3, maxDistance: number): number | null {
  const heightAt = (t: number) => origin.y + dir.y * t - groundHeightAt(origin.x + dir.x * t, origin.z + dir.z * t)
  const heights = useOasisStore.getState().terrainHeights
  if (!heights || heights.length === 0 || !hasTerrainRelief(heights)) {
    if (dir.y >= -1e-4) return null
    const t = -origin.y / dir.y
    return t >= 0 && t <= maxDistance ? t : null
  }
  if (heightAt(0) <= 0) return 0
  const step = 0.75
  let prev = 0
  for (let t = step; t <= maxDistance + step; t += step) {
    const tt = Math.min(t, maxDistance)
    if (heightAt(tt) <= 0) {
      let lo = prev
      let hi = tt
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2
        if (heightAt(mid) <= 0) hi = mid
        else lo = mid
      }
      return hi
    }
    prev = tt
    if (tt >= maxDistance) break
  }
  return null
}

const raycaster = new THREE.Raycaster()

type GroundSupport = (x: number, y: number, z: number) => boolean
interface RayHit { distance: number; objectId: string | null }

/** First solid thing along a ray: world meshes, then terrain/ground. */
function castWorld(meshes: THREE.Object3D[], origin: THREE.Vector3, dir: THREE.Vector3, maxDistance: number, near = 0.05, supported?: GroundSupport): RayHit | null {
  raycaster.set(origin, dir)
  raycaster.near = near
  raycaster.far = maxDistance
  let best: RayHit | null = null
  const hits = raycaster.intersectObjects(meshes, false)
  if (hits.length > 0) best = { distance: hits[0].distance, objectId: objectIdOf(hits[0].object) }
  const ground = rayGroundDistance(origin, dir, best ? best.distance : maxDistance)
  if (ground !== null && (!best || ground < best.distance) && (!supported ||
    supported(origin.x + dir.x * ground, origin.y + dir.y * ground, origin.z + dir.z * ground))) {
    best = { distance: ground, objectId: null }
  }
  return best
}

/** One fresh snapshot per impact, and no traversal if nobody is in reach.
 * The bolt cache can predate a wall added or removed during the wind-up. */
export function meleeBlocker(scene: THREE.Object3D, origin: THREE.Vector3) {
  let meshes: THREE.Object3D[] | undefined
  const direction = new THREE.Vector3()
  return (unitDirection: Vec3, centreDistance: number): boolean => {
    meshes ??= collectWorldMeshes(scene, true)
    // Include walls inside an overlapping target sphere, right up to the origin.
    return castWorld(meshes, origin, direction.fromArray(unitDirection), centreDistance, 0) !== null
  }
}

/** The first world surface along a given path (remote PvP bolts: their caster sent origin + direction). */
export function worldImpactAlong(scene: THREE.Object3D, origin: THREE.Vector3, direction: THREE.Vector3, maxDistance = BOLT_MAX_RANGE_M, supported?: GroundSupport): { distance: number; objectId: string | null } | null {
  return castWorld(worldMeshes(scene), origin, direction.clone().normalize(), maxDistance, .05, supported)
}

function firstActorOnRay(origin: THREE.Vector3, dir: THREE.Vector3, maxDistance: number, actors: ActorTarget[]): { actor: ActorTarget; distance: number } | null {
  const o: Vec3 = [origin.x, origin.y, origin.z]
  const d: Vec3 = [dir.x, dir.y, dir.z]
  let best: { actor: ActorTarget; distance: number } | null = null
  for (const actor of actors) {
    const t = segmentSphereEntry(o, d, maxDistance, actor.center, actor.radius)
    if (t !== null && t > 0.3 && (!best || t < best.distance)) best = { actor, distance: t }
  }
  return best
}

/** The camera is this close to the avatar's head: treat third person as first person. */
const FIRST_PERSON_CAMERA_DISTANCE_M = 1.7
/** The aimed point must be at least this far in front of the hand, or the shot leaves from the camera. */
const MIN_AHEAD_OF_HAND_M = 1.2

/**
 * Where a cast leaves from, for a target `aimDistance` along the crosshair: the hand in third
 * person, else (first person, noclip, orbit, or a target not in front of the hand) just under the
 * camera's centre. No raycasts: the machine gun calls it every round.
 */
export function castOrigin(camera: THREE.Camera, aimDistance: number): { origin: THREE.Vector3; fromHand: boolean } {
  const camPos = new THREE.Vector3()
  const camDir = new THREE.Vector3()
  camera.getWorldPosition(camPos)
  camera.getWorldDirection(camDir).normalize()
  const pose = getPlayerAvatarPose()
  if (pose && useInputManager.getState().inputState === 'third-person') {
    const [px, py, pz] = pose.position
    // Heights follow the avatar's own (combat-stance.ts): a tall avatar casts from a higher hand.
    const h = getPlayerAvatarHeight() / REFERENCE_AVATAR_HEIGHT
    const head = new THREE.Vector3(px, py + 1.55 * h, pz)
    if (camPos.distanceTo(head) > FIRST_PERSON_CAMERA_DISTANCE_M * Math.max(1, h)) {
      const forward = new THREE.Vector3(pose.forward[0], 0, pose.forward[2])
      if (forward.lengthSq() < 1e-6) forward.set(camDir.x, 0, camDir.z)
      forward.normalize()
      const poseRight = new THREE.Vector3(-forward.z, 0, forward.x)
      const hand = new THREE.Vector3(px, py + 1.25 * h, pz).addScaledVector(forward, 0.45 * h).addScaledVector(poseRight, 0.3 * h)
      const handAlongView = hand.clone().sub(camPos).dot(camDir)
      if (aimDistance - handAlongView >= MIN_AHEAD_OF_HAND_M) return { origin: hand, fromHand: true }
    }
  }
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize()
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize()
  return { origin: camPos.addScaledVector(camDir, 0.55).addScaledVector(up, -0.14).addScaledVector(right, 0.1), fromHand: false }
}

/** How far off (seen from above) the crosshair may be and still send the bolt to the tutorial dummy. */
const DUMMY_AIM_HELP_RAD = (18 * Math.PI) / 180

/** A ray a cast is aimed along instead of the camera's: a VR controller's (it leaves from the controller's tip). */
export interface CastRay { origin: THREE.Vector3; direction: THREE.Vector3 }

/** The ray in a cast event's detail ({ origin: [x,y,z], direction: [x,y,z] }, sent by the VR controllers), or null. */
export function castRayFromDetail(detail: unknown): CastRay | null {
  const d = detail as { origin?: unknown; direction?: unknown } | null | undefined
  const ok = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n))
  if (!d || !ok(d.origin) || !ok(d.direction)) return null
  const direction = new THREE.Vector3(...d.direction)
  if (direction.lengthSq() < 1e-8) return null
  return { origin: new THREE.Vector3(...d.origin), direction: direction.normalize() }
}

export function resolveCombatAim(camera: THREE.Camera, scene: THREE.Object3D, maxDistance = BOLT_MAX_RANGE_M, aimNdc: { x: number; y: number } | null = null, ray: CastRay | null = null, supported?: GroundSupport): CombatAim {
  camera.updateMatrixWorld()
  const camPos = new THREE.Vector3()
  const camDir = new THREE.Vector3()
  camera.getWorldPosition(camPos)
  // Through the cursor in third person, free mouse (lib/cursor-aim.ts); else the camera's centre (the crosshair).
  aimDirection(camera, aimNdc, camDir)
  // A VR controller: its own ray, from its tip.
  if (ray) { camPos.copy(ray.origin); camDir.copy(ray.direction) }

  // 1. What the crosshair is on.
  const actors = collectActorTargets(true)
  const meshes = worldMeshes(scene)
  const worldHit = castWorld(meshes, camPos, camDir, maxDistance, .05, supported)
  let actorHit = firstActorOnRay(camPos, camDir, worldHit ? worldHit.distance : maxDistance, actors)
  // Aim help for the tutorial dummy only (first quests and the demo's first minute, while it stands): the landing
  // camera looks at the floor 3 m ahead, so its centre ray never reaches chest height at the dummy (Wizard, 30 Nov).
  // Facing roughly its way (within 18 degrees, seen from above) the bolt goes to its centre. No other aiming changes.
  let helpedPoint: THREE.Vector3 | null = null
  if (!actorHit) {
    const dummy = firstMinuteTargets()[0]
    if (dummy) {
      const to = new THREE.Vector3(dummy.center[0] - camPos.x, dummy.center[1] - camPos.y, dummy.center[2] - camPos.z)
      const flatAngle = Math.abs(Math.atan2(camDir.x * to.z - camDir.z * to.x, camDir.x * to.x + camDir.z * to.z))
      if (flatAngle < DUMMY_AIM_HELP_RAD && to.length() < maxDistance) {
        helpedPoint = new THREE.Vector3(...dummy.center)
        actorHit = { actor: dummy, distance: to.length() }
      }
    }
  }
  const aimDistance = actorHit ? actorHit.distance : worldHit ? worldHit.distance : maxDistance
  const aimPoint = helpedPoint ?? camPos.clone().addScaledVector(camDir, aimDistance)

  // 2. Where it leaves from (a VR controller: further out along the ray so bolts never bloom in the player's face,
  //    clamped against BOTH aimDistance and the first real world hit so aim-help never spawns a bolt past a near wall;
  //    desktop/phone use castOrigin unchanged).
  const leadBound = worldHit ? Math.min(aimDistance, worldHit.distance) : aimDistance
  const hand = ray ? ray.origin.clone() : null
  const { origin, fromHand } = ray
    ? { origin: ray.origin.clone().addScaledVector(ray.direction, vrCastLeadFor(leadBound)), fromHand: true }
    : castOrigin(camera, aimDistance)
  const toAim = aimPoint.clone().sub(origin)
  const reach = toAim.length()
  const direction = reach > 1e-4 ? toAim.divideScalar(reach) : camDir.clone()

  // 3. What it meets on its own path (the hand sees past corners the camera does not).
  let impactDistance: number | null = null
  let impactObjectId: string | null = null
  // Aimed at a wall: up to it. Aimed at an actor or the sky: all the way, so a dodging actor's wall still stops the bolt.
  const pathHit = castWorld(meshes, origin, direction, worldHit && !actorHit ? reach + 0.25 : maxDistance, .05, supported)
  if (pathHit) {
    impactDistance = pathHit.distance
    impactObjectId = pathHit.objectId
  } else if (worldHit && !actorHit) {
    impactDistance = reach
    impactObjectId = worldHit.objectId
  }

  return { origin, direction, aimPoint, impactDistance, impactObjectId, aimedActor: actorHit?.actor ?? null, fromHand, hand }
}

/** Ground point under an aim (lightning strikes from the sky land here). */
export function strikePointFor(aim: CombatAim): THREE.Vector3 {
  if (aim.aimedActor) {
    const [x, , z] = aim.aimedActor.center
    return new THREE.Vector3(x, groundHeightAt(x, z), z)
  }
  // The surface it hits (ground, a roof, a wall); aimed at the sky: the ground 8 m ahead.
  if (aim.impactDistance !== null) return aim.origin.clone().addScaledVector(aim.direction, aim.impactDistance)
  const flat = new THREE.Vector3(aim.direction.x, 0, aim.direction.z)
  if (flat.lengthSq() < 1e-6) flat.set(0, 0, -1)
  const p = aim.origin.clone().addScaledVector(flat.normalize(), 8)
  return p.setY(groundHeightAt(p.x, p.z))
}
