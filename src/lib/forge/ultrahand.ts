// ░▒▓ ULTRAHAND — hold a thing of any size at the end of a beam (Battlemage, 24 Dec 2026) ▓▒░
// G takes the thing he selected, or else what he points at. It hangs on the ray from his eye through the cursor (or the crosshair) at the depth it was
// taken, so walking and looking carry it. The wheel pushes and pulls, Ctrl and the wheel sizes, Q and E turn it round
// its own middle, Shift sets it on what is under it. This file moves the thing; keys and looks: components/forge/Ultrahand.tsx.

import * as THREE from 'three'
import { useOasisStore } from '../../store/oasisStore'
import { useInputManager } from '../input-manager'
import { isFormsFrontDoorAltar, isGoogleFormWorldObjects } from '../spatial-web'
import { collectPlacementSurfaces, placementSurfacePoint, PlacementRaycaster } from './placement-surface'
import { sampleTerrainHeightAt } from './terrain-brush'
import { aimedObject, holdObject, holdStands, letGo, type ObjectHold } from './object-grab'
import { objectRecord } from './object-record'
import { isHeldByPeer } from './ultrahand-bridge'
import { drawnBounds, FLOOR_WIDE, pointsAtGround, widthOf } from './world-ground'

/** Degrees a second at full speed, and the seconds it takes to get there, in a straight line. */
export const TURN_SPEED = 90
export const TURN_RAMP = 0.5
/** How far the beam reaches, and how far it can push a thing. */
export const REACH = 120
/** With nothing under the cursor: the nearest thing this close to him, as the small carry always did. */
export const NEAR = 2.6
const SMALLEST = 0.05
const LARGEST = 20

/** Degrees turned after `t` seconds of holding the key. */
export const turnedAfter = (t: number) => t < TURN_RAMP ? (TURN_SPEED * t * t) / (2 * TURN_RAMP) : TURN_SPEED * (t - TURN_RAMP / 2)
const ease = (from: number, to: number, speed: number, dt: number) => to + (from - to) * Math.exp(-speed * dt)
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

const UP = new THREE.Vector3(0, 1, 0)
const DOWN = new THREE.Vector3(0, -1, 0)

/** A Google Form's own pieces stay put while someone is answering it; in build mode (noclip, inspector, or already selected) they move as usual. */
export function isFormPartLocked(
  state: Pick<ReturnType<typeof useOasisStore.getState>, 'spatialWebObjects' | 'inspectedObjectId' | 'selectedObjectId'>,
  id: string,
  inputState: string = useInputManager.getState().inputState,
): boolean {
  if (!isGoogleFormWorldObjects(state.spatialWebObjects)) return false
  if (inputState === 'noclip' || state.inspectedObjectId === id || state.selectedObjectId === id) return false
  const googleFormIds = new Set<string>()
  let hasLobbyAltar = false
  for (const obj of state.spatialWebObjects) {
    if (isFormsFrontDoorAltar(obj)) {
      hasLobbyAltar = true
      if (obj.id === id) return true
    }
    if (obj.formId && obj.action?.type === 'submit_form' && obj.action.destination?.type === 'google_form') {
      googleFormIds.add(obj.formId)
    }
  }
  for (const obj of state.spatialWebObjects) {
    if (obj.id !== id) continue
    if (obj.formId && (googleFormIds.has(obj.formId) || (obj.formId.endsWith('-sign') && googleFormIds.has(obj.formId.slice(0, -5))))) {
      return true
    }
  }
  for (const fid of googleFormIds) {
    if (id.startsWith(`${fid}-`)) return true
  }
  if (hasLobbyAltar && id.startsWith('forms-lobby-')) return true
  if (googleFormIds.size > 0 && id.endsWith('-form-hall')) return true
  return false
}

/** The nearest thing beside him that can be held: agents stay free to walk, and the floor he stands on stays put. */
function nearestObject(scene: THREE.Object3D, from: readonly [number, number, number]): THREE.Object3D | null {
  const s = useOasisStore.getState()
  let best: THREE.Object3D | null = null
  let nearest = NEAR
  const at = new THREE.Vector3()
  scene.traverseVisible(node => {
    const id = node.userData.oasisObjectId
    if (typeof id !== 'string' || node.userData.oasisAnchored || node.userData.oasisGripped || isAgent(node) || isHeldByPeer(id) || isFormPartLocked(s, id) || !objectRecord(s, id)) return
    const box = drawnBounds(node)
    if (box.isEmpty() || widthOf(box) >= FLOOR_WIDE) return
    box.getCenter(at)
    const distance = Math.hypot(at.x - from[0], at.z - from[2])
    if (distance < nearest) { nearest = distance; best = node }
  })
  return best
}

function canHoldNode(node: THREE.Object3D): boolean {
  const id = node.userData.oasisObjectId
  const s = useOasisStore.getState()
  if (typeof id !== 'string' || !node.parent || node.userData.oasisAnchored || node.userData.oasisGripped || isAgent(node) || isHeldByPeer(id) || isFormPartLocked(s, id)) return false
  return Boolean(objectRecord(s, id))
}

/** The thing he selected, when it can be held and lies before him: G takes that one, wherever the cursor is now, because
 *  the sign at it says so. */
function selectedNode(scene: THREE.Object3D, ray?: THREE.Ray): THREE.Object3D | null {
  const id = useOasisStore.getState().selectedObjectId
  if (!id) return null
  let found: THREE.Object3D | null = null
  scene.traverseVisible(node => { if (!found && node.userData.oasisObjectId === id) found = node })
  const node = found as THREE.Object3D | null
  if (!node || !canHoldNode(node)) return null
  if (!ray) return node
  const box = drawnBounds(node)
  const middle = box.isEmpty() ? new THREE.Vector3().setFromMatrixPosition(node.matrixWorld) : box.getCenter(new THREE.Vector3())
  return middle.sub(ray.origin).normalize().dot(ray.direction) > 0.2 ? node : null
}

/** Whether G can move the thing he selected (the sign at it). */
export const canHoldSelected = (scene: THREE.Object3D): boolean => selectedNode(scene) !== null

/** Shared target selection for both mobile Grab prompt (`canTake`) and actual grab (`take`), so prompt and tap never disagree. */
function pickTarget(scene: THREE.Object3D, aim: UltrahandAim): { node: THREE.Object3D | null; hit: ReturnType<typeof aimedObject>; beside: boolean } {
  const s = useOasisStore.getState()
  const caster = new PlacementRaycaster(aim.ray.origin, aim.ray.direction, 0, REACH)
  const hit = aimedObject(scene, caster, aim.body)
  const hitId = typeof hit?.node.userData.oasisObjectId === 'string' ? hit.node.userData.oasisObjectId : null
  // The ground of a world comes only when he selected it before, on purpose.
  const underfoot = hit && hitId !== s.selectedObjectId &&
    pointsAtGround(hit.node, aim.ray, aim.player ? aim.player[1] : null)
  const lockedForm = hitId !== null && isFormPartLocked(s, hitId)
  const aimed = hit && !underfoot && !lockedForm && !isAgent(hit.node) ? hit.node : null
  const chosen = selectedNode(scene, aim.ray)
  if (chosen && chosen !== aimed) return { node: chosen, hit: null, beside: false }
  if (aimed) return { node: aimed, hit, beside: false }
  const near = aim.player ? nearestObject(scene, aim.player) : null
  return { node: near, hit: null, beside: Boolean(near) }
}

const isAgent = (node: THREE.Object3D) => useOasisStore.getState().placedAgentAvatars.some(a => a.id === node.userData.oasisObjectId)

export interface UltrahandAim {
  ray: THREE.Ray
  /** Where he stands, if he has a body. */
  player: readonly [number, number, number] | null
  /** His own body, which the ray looks past. */
  body: THREE.Object3D | null
}

export function createUltrahand() {
  let hold: ObjectHold | null = null
  let depth = 0, depthGoal = 0, nearLimit = 0
  let sizeGoal = 1
  let spin = 0, turning = 0, turnTime = 0
  let below = 0, sunk = 0
  let stepped = false
  let floors: THREE.Object3D[] | null = null
  const world = new THREE.Matrix4()
  const home = new THREE.Vector3()
  const offset = new THREE.Vector3()
  const centre = new THREE.Vector3()
  const half = new THREE.Vector3()
  const grip = new THREE.Vector3()
  const goal = new THREE.Vector3()
  const keys = { left: false, right: false, pull: false, push: false, floor: false }
  const down = new PlacementRaycaster()

  const ground = (x: number, z: number) => {
    const s = useOasisStore.getState()
    return s.groundPresetId === 'none' ? null : sampleTerrainHeightAt(s.terrainHeights, x, z)
  }

  /** The top of whatever is under it: a table, a roof, the relief, the ground. */
  function floorUnder(g: ObjectHold, x: number, z: number, top: number): number | null {
    if (!floors) {
      floors = []
      const own = new Set<THREE.Object3D>()
      g.node.traverse(o => { own.add(o) })
      for (const mesh of collectPlacementSurfaces(g.scene)) if (!own.has(mesh)) floors.push(mesh)
    }
    const earth = ground(x, z)
    down.ray.origin.set(x, Math.max(top, earth ?? -Infinity) + 0.05, z)
    down.ray.direction.copy(DOWN)
    const found = placementSurfacePoint(down, g.scene, floors)
    return found ? Math.max(found[1], earth ?? -Infinity) : earth
  }

  function place(g: ObjectHold) {
    // The start, moved so that its middle is at `centre`, turned and sized round that middle.
    const m = new THREE.Matrix4().makeTranslation(centre).multiply(new THREE.Matrix4().makeRotationY(spin))
      .multiply(new THREE.Matrix4().makeScale(g.factor, g.factor, g.factor))
      .multiply(new THREE.Matrix4().makeTranslation(-home.x, -home.y, -home.z)).multiply(world)
    g.parent.worldToLocal(g.node.position.setFromMatrixPosition(m))
    if (spin) {
      const parent = g.parent.getWorldQuaternion(new THREE.Quaternion())
      const upright = Math.abs(g.turn.x) + Math.abs(g.turn.z) < 1e-6 && Math.abs(Math.abs(parent.w) - 1) < 1e-9
      // Upright things keep a plain heading, not the half turns round X and Z that say the same past 90 degrees.
      if (upright) g.node.rotation.set(g.turn.x, wrap(g.turn.y + spin), g.turn.z)
      else g.node.quaternion.setFromEuler(g.turn).premultiply(parent.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(UP, spin)).multiply(parent))
    } else g.node.rotation.copy(g.turn)
    g.node.scale.copy(g.size).multiplyScalar(g.factor)
    g.node.updateMatrixWorld(true)
  }

  return {
    keys,
    get held() { return hold },
    /** Lights have no front and no size. */
    get turns() { return Boolean(hold && !hold.light) },
    get depth() { return depth },
    get centre() { return centre },
    /** Half its width and height now. */
    get extent() { return { wide: Math.max(half.x, half.z) * (hold?.factor ?? 1), high: half.y * (hold?.factor ?? 1) } },
    /** Which way it is turning now: -1 for Q, 1 for E. */
    get turning() { return turning },
    /** Where the beam holds it: the very spot he took it by. */
    gripPoint(out: THREE.Vector3) { return hold ? hold.node.localToWorld(out.copy(grip)) : out },

    /** Current world transform of the held object for live peer broadcasts. */
    liveTransform(): { id: string; position: [number, number, number]; rotation: [number, number, number]; scale: [number, number, number] | number } | null {
      const g = hold
      if (!g) return null
      const scale: [number, number, number] | number = g.avatarScale === null
        ? [g.node.scale.x, g.node.scale.y, g.node.scale.z]
        : g.avatarScale * g.factor
      return {
        id: g.id,
        position: [g.node.position.x, g.node.position.y, g.node.position.z],
        rotation: [g.node.rotation.x, g.node.rotation.y, g.node.rotation.z],
        scale,
      }
    },

    /** The id of the grabbable object currently in front of or beside the player, or null when nothing can be grabbed. */
    canTake(scene: THREE.Object3D, aim: UltrahandAim): string | null {
      if (hold) return hold.id
      const { node } = pickTarget(scene, aim)
      if (!node || !canHoldNode(node)) return null
      return typeof node.userData.oasisObjectId === 'string' ? node.userData.oasisObjectId : null
    },

    take(scene: THREE.Object3D, aim: UltrahandAim, worldId: string): 'held' | 'nothing' | 'refused' {
      if (hold) return 'held'
      const { node, hit, beside } = pickTarget(scene, aim)
      if (!node) return 'nothing'
      const box = drawnBounds(node)
      const taken = holdObject(scene, node, worldId)
      if (!taken) return 'refused'
      hold = taken
      world.copy(node.matrixWorld)
      if (box.isEmpty()) box.setFromCenterAndSize(home.setFromMatrixPosition(world), new THREE.Vector3(0.3, 0.3, 0.3))
      box.getCenter(home)
      box.getSize(half).multiplyScalar(0.5)
      centre.copy(home)
      // Selected, with the cursor somewhere else: it stays where it is and follows the cursor from there.
      const apart = !beside && !hit
      depth = depthGoal = hit ? hit.distance : home.distanceTo(aim.ray.origin)
      const point = hit ? hit.point : apart ? aim.ray.at(depth, new THREE.Vector3()) : home.clone()
      grip.copy(node.worldToLocal((apart ? home : point).clone()))
      offset.copy(home).sub(point)
      // Never pulled in behind his own back, where he could not see it. What was taken nearer stays where it was.
      const eye = aim.player ? Math.hypot(aim.ray.origin.x - aim.player[0], aim.ray.origin.z - aim.player[2]) : 0
      nearLimit = Math.min(depth, eye + 0.8)
      below = half.y
      const earth = ground(home.x, home.z)
      // It does not sink into the ground by accident, but one that stood half in it may stay so.
      sunk = earth === null ? 0 : Math.min(0, box.min.y - earth)
      sizeGoal = 1
      spin = turning = turnTime = 0
      floors = null
      stepped = false
      keys.left = keys.right = keys.pull = keys.push = keys.floor = false
      return 'held'
    },

    /** One notch of the wheel is 100. Away from him pushes, or makes it bigger. */
    scroll(amount: number, sizes: boolean) {
      if (!hold) return
      const by = Math.exp(THREE.MathUtils.clamp(-amount, -400, 400) * 0.0012)
      if (!sizes) depthGoal = THREE.MathUtils.clamp(nearLimit - 1 + (depthGoal - nearLimit + 1) * by, nearLimit, REACH)
      else if (!hold.light) sizeGoal = THREE.MathUtils.clamp(sizeGoal * by, SMALLEST, LARGEST)
    },

    /** False when it was lost: somebody else moved, changed or removed the thing. */
    step(ray: THREE.Ray, seconds: number): boolean {
      const g = hold
      if (!g) return false
      if (!holdStands(g)) { this.release(false); return false }
      const dt = Number.isFinite(seconds) ? THREE.MathUtils.clamp(seconds, 0, 0.1) : 0
      const moveDepth = Number(keys.push) - Number(keys.pull)
      if (moveDepth) {
        const rate = Math.exp(moveDepth * 1.15 * dt)
        depthGoal = THREE.MathUtils.clamp(nearLimit - 1 + (depthGoal - nearLimit + 1) * rate, nearLimit, REACH)
      }
      depth = ease(depth, depthGoal, 12, dt)
      g.factor = Math.exp(ease(Math.log(g.factor), Math.log(sizeGoal), 12, dt))
      const way = g.light ? 0 : Number(keys.right) - Number(keys.left)
      if (way !== turning) { turning = way; turnTime = 0 }
      if (way) {
        spin += way * THREE.MathUtils.degToRad(turnedAfter(turnTime + dt) - turnedAfter(turnTime))
        turnTime += dt
      }
      ray.at(depth, goal).addScaledVector(offset, g.factor)
      // Sized from its foot: a tree that stands keeps standing, bigger or smaller.
      const bottom = below * g.factor
      goal.y += (g.factor - 1) * (below - offset.y)
      const earth = ground(goal.x, goal.z)
      if (keys.floor) {
        const floor = floorUnder(g, goal.x, goal.z, goal.y + bottom)
        if (floor !== null) goal.y = floor + bottom
      } else if (earth !== null) goal.y = Math.max(goal.y, earth + sunk + bottom)
      centre.lerp(goal, 1 - Math.exp(-18 * dt))
      if (!Number.isFinite(centre.lengthSq())) { this.release(false); return false }
      stepped = true
      // On the ground is on the ground: no millimetre left to ease when he lets go.
      if (keys.floor && Math.abs(centre.y - goal.y) < 0.01) centre.y = goal.y
      place(g)
      return true
    },

    /** Lets go: here (one undo step), or back where it was. True when the world has it in a new place. */
    release(keep: boolean): boolean {
      const g = hold
      // Set down with Shift held: right on it, also when it was still on its way.
      if (g && keep && keys.floor && stepped) { centre.y = goal.y; place(g) }
      hold = null
      floors = null
      turning = 0
      return g ? letGo(g, keep) : false
    },
  }
}

// ── the first three times ───────────────────────────────────────────────────────────────────────────

export const HINT_GRABS = 3
const HINT_KEY = 'oasis-ultrahand-grabs'

/** Counts this grab; true while all the hints show (his first three grabs in this browser; later only how to size, let go and snap). */
export function countGrab(storage: Pick<Storage, 'getItem' | 'setItem'> | null): boolean {
  if (!storage) return false
  try {
    const before = Math.max(0, Math.floor(Number(storage.getItem(HINT_KEY)) || 0))
    if (before >= HINT_GRABS) return false
    storage.setItem(HINT_KEY, String(before + 1))
    return true
  } catch { return false }
}

/** The plates, two above the thing and two below. How to size it, let go and set it down always stand there (the owner, 1 Jan
 *  2027: "we need is first of all getting rid of the fucking arrows, but then how do we scale it?", and nothing told them that
 *  G lets go and Shift snaps); the other two only on the first grabs. Q and E, which turn it, stand at its sides. */
export function grabHints(key: string, all: boolean): Array<string | null> {
  const main = `[${key}] to release   [Shift] to snap to the ground`
  return [all ? '[Wheel] farther or nearer' : null, '[Ctrl] + [Wheel] bigger or smaller', main, all ? '[Esc] put it back' : null]
}

/** The sign at a thing he just clicked: one line, how to grab it. With the old arrows on, their keys too. '' = cleared key. */
export function selectedHints(keys: { grab: string; move: string; turn: string; scale: string }, old: boolean): string[] {
  const ways = old ? ([[keys.move, 'move'], [keys.turn, 'turn'], [keys.scale, 'size']] as const).filter(([key]) => key) : []
  return [keys.grab ? `[${keys.grab}] to grab` : '', ways.map(([key, word]) => `[${key}] ${word}`).join('   ')].filter(Boolean)
}
