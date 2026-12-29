import * as THREE from 'three'
import { nearForHeight } from './camera-range'
import type { ModelSurfaces } from './solids'

// A spring arm alone can put the camera inside the head when the player
// backs against a wall. Clip any foreground still left on the shortened arm.
const segment = new THREE.Box3()
const start = new THREE.Vector3(), end = new THREE.Vector3()
const origin = new THREE.Vector3(), forward = new THREE.Vector3()
const ray = new THREE.Ray(), hit = new THREE.Vector3()
const unit = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1))
type Wall = { bounds: THREE.Box3; inverse: THREE.Matrix4; broad: boolean; type: string }
type Room = { id: string; bounds: THREE.Box3; walls: Wall[] }

// The player and WorldObjects can finish loading in either order. Invalidate
// on a wrapper mount, not on every frame or on unrelated mesh animation.
const mounts = new WeakMap<THREE.Object3D, number>()
export function cameraWrapperChanged(scene: THREE.Object3D) {
  mounts.set(scene, cameraWrapperRevision(scene) + 1)
}

export function cameraWrapperRevision(scene: THREE.Object3D) {
  if (!mounts.has(scene)) {
    mounts.set(scene, 0)
    const changed = ({ child }: { child: THREE.Object3D }) => {
      if (child.userData.oasisObjectId) cameraWrapperChanged(scene)
    }
    scene.addEventListener('childadded', changed)
    scene.addEventListener('childremoved', changed)
  }
  return mounts.get(scene)!
}

// TransformControls edits the wrapper directly and commits only at mouse-up.
// Compare the local pose once per frame, without traversing any model meshes.
export class CameraPlacements {
  private entries: {
    group: THREE.Object3D; position: THREE.Vector3; rotation: THREE.Quaternion
    scale: THREE.Vector3; onMove: () => void; lastMove: number; moving: boolean; visible: boolean
  }[] = []

  constructor(private moving = new Set<string>()) {}

  watch(group: THREE.Object3D, onMove: () => void) {
    const moving = this.autonomous(group, false)
    if (moving) this.moving.add(group.userData.oasisObjectId)
    this.entries.push({ group, position: group.position.clone(), rotation: group.quaternion.clone(),
      scale: group.scale.clone(), onMove, lastMove: -Infinity, moving, visible: group.visible })
  }

  private autonomous(group: THREE.Object3D, continuous: boolean): boolean {
    const data = group.userData
    if (data.oasisGripped || data.oasisCameraDrag?.current) return false
    // Wrappers without a movement preset marker can still be procedural.
    // Repeated motion distinguishes them from a single placement edit.
    return data.oasisCameraMotion ?? continuous
  }

  refresh(now = Date.now()) {
    for (const e of this.entries) {
      if (e.visible !== e.group.visible || !e.group.parent) return false
      const { position, quaternion, scale } = e.group
      const changed = !e.position.equals(position) || !e.rotation.equals(quaternion) || !e.scale.equals(scale)
      const moving = this.autonomous(e.group, (e.moving || changed) && now - e.lastMove < 150)
      if (moving !== e.moving) {
        e.moving = moving
        if (moving) this.moving.add(e.group.userData.oasisObjectId)
        else this.moving.delete(e.group.userData.oasisObjectId)
      }
      if (!changed) continue
      e.lastMove = now
      e.position.copy(position)
      e.rotation.copy(quaternion)
      e.scale.copy(scale)
      e.onMove()
    }
    return true
  }
}

// TorusGeometry(0.4, 0.15, 16, 32). Bound each tube section with a sphere
// centred on the ring. Even the outer rim halfway between centres is < 0.158
// from one. Work in local space so a flat roof still has an open skylight.
const tube = Array.from({ length: 32 }, (_, i) => {
  const a = i * Math.PI / 16
  return new THREE.Sphere(new THREE.Vector3(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0), 0.16)
})
function ringContact(from: THREE.Vector3, to: THREE.Vector3) {
  ray.set(from, to.sub(from))
  const length = ray.direction.length()
  if (!length) return Infinity
  ray.direction.divideScalar(length)
  let distance = Infinity
  for (const ball of tube) {
    if (ball.containsPoint(from)) return 0
    if (ray.intersectSphere(ball, hit)) distance = Math.min(distance, hit.distanceTo(from))
  }
  return distance / length
}

// The ends of a barrel house can be a short cylinder on its side.
// Clip against the two caps and the same 32 sides as PrimitiveGeometry.
// In the padded local box, radius is 1 for a cylinder, (1-y)/2 for a cone.
const sides = Array.from({ length: 32 }, (_, i) => {
  const angle = (i + 0.5) * Math.PI / 16
  return { x: Math.cos(angle), z: Math.sin(angle) }
})
function roundContact(a: THREE.Vector3, b: THREE.Vector3, cone: boolean) {
  let first = 0, last = 1
  const dy = b.y - a.y
  if (dy === 0) {
    if (Math.abs(a.y) > 1) return Infinity
  } else {
    const bottom = (-1 - a.y) / dy, top = (1 - a.y) / dy
    first = Math.max(first, Math.min(bottom, top))
    last = Math.min(last, Math.max(bottom, top))
    if (first > last) return Infinity
  }
  const r0 = cone ? (1 - a.y) / 2 : 1, r1 = cone ? (1 - b.y) / 2 : 1
  for (const n of sides) {
    const u = a.x * n.x + a.z * n.z - r0
    const v = b.x * n.x + b.z * n.z - r1
    if (u > 0 && v > 0) return Infinity
    if (u > 0) first = Math.max(first, u / (u - v))
    else if (v > 0) last = Math.min(last, u / (u - v))
    if (first > last) return Infinity
  }
  return first
}

/** Built with the walking grid. A flag can hide the player without ever stopping a step.
 * Keep pitched walls in their own frame and reject whole scenes before testing pieces. */
export class RoomWalls {
  private rooms = new Map<string, Room>()
  readonly moving = new Set<string>()

  /** Keep authored rooms reusable. A preview replaces its whole entry
   * (remove, then add) and must never mutate the cached room. */
  forView() {
    const view = new RoomWalls()
    view.rooms = new Map(this.rooms)
    return view
  }

  remove(id: string) { this.rooms.delete(id) }

  add(id: string, type: string, transform: THREE.Matrix4, opacity = 1) {
    const ring = type === 'torus'
    const round = type === 'cylinder' || type === 'cone'
    if (type !== 'flag' && (opacity < 0.6 || (!ring && !round && type !== 'box' && type !== 'plane'))) return
    // FlagShader moves the free edge by up to 0.13 + 0.06 + 0.04 in Z and 0.015 in Y.
    const flag = type === 'flag'
    const half = new THREE.Vector3(0.5, flag ? 0.515 : 0.5, flag ? 0.23 : type === 'plane' ? 0.005 : 0.5)
    const size = new THREE.Vector3().setFromMatrixScale(transform)
    if (!transform.determinant()) return
    if (round && Math.min(size.x, size.z) < 0.76) return
    if (ring) {
      if (Math.min(size.x, size.y) < 2) return
      half.set(0.56, 0.56, 0.16)
    }
    // Leave small trim alone. A palm-sized piece is not a wall.
    const span = size.clone().multiply(half)
    if (Number(span.x >= 0.25) + Number(span.y >= 0.25) + Number(span.z >= 0.25) < 2) return
    // Judge width before padding: a diagonally viewed post should never
    // pull the camera towards the player's back.
    const broad = !flag && Number(span.x >= 0.38) + Number(span.y >= 0.38) + Number(span.z >= 0.38) >= 2
    // Extending a cone along its axis lowers the wide rim and narrows
    // the profile at the real base. Pad radially and keep its caps fixed.
    half.add(new THREE.Vector3(0.19, type === 'cone' ? 0 : 0.19, 0.19).divide(size))
    const matrix = transform.clone().scale(half)
    const bounds = unit.clone().applyMatrix4(matrix)
    let room = this.rooms.get(id)
    if (!room) {
      room = { id, bounds: new THREE.Box3(), walls: [] }
      this.rooms.set(id, room)
    }
    room.bounds.union(bounds)
    room.walls.push({ bounds, inverse: (ring ? transform.clone() : matrix).invert(), broad, type })
  }

  /** First contact from body to lens, as a fraction of that segment. */
  contact(from: THREE.Vector3, to: THREE.Vector3, rigid = false): number {
    let fraction = Infinity
    segment.min.copy(from).min(to)
    segment.max.copy(from).max(to)
    for (const room of this.rooms.values()) {
      if (!room.bounds.intersectsBox(segment)) continue
      if (rigid && this.moving.has(room.id)) continue
      for (const wall of room.walls) {
        if ((rigid && !wall.broad) || !wall.bounds.intersectsBox(segment)) continue
        start.copy(from).applyMatrix4(wall.inverse)
        end.copy(to).applyMatrix4(wall.inverse)
        if (wall.type === 'cylinder' || wall.type === 'cone') {
          fraction = Math.min(fraction, roundContact(start, end, wall.type === 'cone'))
          continue
        }
        if (wall.type === 'torus') {
          fraction = Math.min(fraction, ringContact(start, end))
          continue
        }
        if (unit.containsPoint(start)) return 0
        // Unnormalised direction: Ray.intersectBox returns a point on the infinite ray.
        ray.set(start, end.sub(start))
        if (!ray.intersectBox(unit, hit)) continue
        const t = hit.sub(start).dot(end) / end.lengthSq()
        if (t <= 1 && t < fraction) fraction = t
      }
    }
    return fraction
  }
}

const right = new THREE.Vector3(), up = new THREE.Vector3(), sideEye = new THREE.Vector3()
const pivot = new THREE.Vector3(), arm = new THREE.Vector3(), orbit = new THREE.Vector3()
export type RoomFollow = { shift: number; hold: number; clearance: number; edge?: number }

/** How wide the cover before the player is, in steps of about half a metre: 2 for a door
 * frame or a pier, 4 or more for a wall. A flag or a narrow post must never wind the camera in. */
function coverWidth(camera: THREE.Camera, feet: THREE.Vector3, height: number, walls: RoomWalls, models?: ModelSurfaces) {
  right.set(1, 0, 0).applyQuaternion(camera.quaternion)
  const hits = (from: THREE.Vector3, to: THREE.Vector3) => walls.contact(from, to, true) <= 1
    || (models?.cameraContact?.(from, to, walls.moving) ?? Infinity) <= 1
  const covered = (side: number) => {
    sideEye.copy(camera.position).addScaledVector(right, side)
    for (const h of [height + 0.24, height * 0.63]) {
      pivot.copy(feet).setY(feet.y + h)
      origin.copy(pivot).addScaledVector(right, side)
      // A wall at the player's side hides what is behind it from this ray.
      if (hits(pivot, origin) || hits(origin, sideEye)) return true
    }
    return false
  }
  let sides = 0
  for (const side of [-0.55, 0.55, -1.1, 1.1, -1.8, 1.8]) if (covered(side)) sides++
  return sides
}

/** Would clearing the player this deep leave a wall or a ceiling cut open inside the
 * picture? Only what crosses the cutting plane does: something that lies wholly
 * before it is gone without a trace, and the lens can stay where it is. */
function opensWall(camera: THREE.PerspectiveCamera, near: number, walls: RoomWalls, models?: ModelSurfaces) {
  const high = near * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), wide = high * camera.aspect
  for (const [x, y, x2, y2] of SECTIONS) {
    sideEye.set(x * wide, y * high, -near).applyQuaternion(camera.quaternion).add(camera.position)
    origin.set(x2 * wide, y2 * high, -near).applyQuaternion(camera.quaternion).add(camera.position)
    if (walls.contact(sideEye, origin, true) <= 1 || (models?.cameraContact?.(sideEye, origin, walls.moving) ?? Infinity) <= 1) return true
  }
  return false
}
/** Lines across the picture, from one point to another, -1 to 1. */
const SECTIONS = [[-0.95, 0, 0.95, 0], [-0.95, 0.8, 0.95, 0.8], [-0.8, -0.5, -0.8, 0.95], [0.8, -0.5, 0.8, 0.95], [0, 0.1, 0, 0.95]] as const

/** How far the lens can stand from the player's head on this sightline with a
 * hand's width free around it, so no wall touches the edge of the picture. */
function freeArm(camera: THREE.Camera, length: number, walls: RoomWalls, models?: ModelSurfaces) {
  right.set(1, 0, 0).applyQuaternion(camera.quaternion)
  up.set(0, 1, 0).applyQuaternion(camera.quaternion)
  let t = 1
  for (const [x, y] of PROBES) {
    sideEye.copy(camera.position).addScaledVector(right, x).addScaledVector(up, y)
    t = Math.min(t, walls.contact(pivot, sideEye, true), models?.cameraContact?.(pivot, sideEye, walls.moving) ?? Infinity)
  }
  return t < 1 ? length * t - 0.2 : length
}
const PROBES = [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.2], [0, -0.2]] as const
/** Nearer than this the body fills the picture. A wall right behind the player is cut away instead. */
const MIN_ARM = 1
/** Outside a room the lens does not come nearer than this. */
const OPEN_ARM = 1.3
/** Seconds of room before the lens moves out again. */
const HOLD_S = 1.5

/** A small roofed room: a roof over the player's head, a smoke hole aside, and walls on half the sides or more. */
function inRoom(walls: RoomWalls, models?: ModelSurfaces) {
  const hit = (x: number, y: number, z: number) => {
    sideEye.set(pivot.x + x, pivot.y + y, pivot.z + z)
    return walls.contact(pivot, sideEye, true) <= 1 || (models?.cameraContact?.(pivot, sideEye, walls.moving) ?? Infinity) <= 1
  }
  let roof = 0, sides = 0
  for (const [x, z] of [[3, 3], [3, -3], [-3, 3], [-3, -3]]) if (hit(x, ROOM_M, z)) roof++
  if (roof < 3) return false
  for (let i = 0; i < 8; i++) if (hit(Math.sin(i * Math.PI / 4) * ROOM_M, 0, Math.cos(i * Math.PI / 4) * ROOM_M)) sides++
  return sides >= 4
}
/** How far from the player the walls and the roof of a small room can be, in metres. */
const ROOM_M = 8

/** Share of the picture filled by something within a metre beyond the cutting plane, seen
 * from the lens moved this far in: a sign beside the lens, or the inside of a cut wall. */
function filled(camera: THREE.PerspectiveCamera, shift: number, near: number, length: number, walls: RoomWalls, models?: ModelSurfaces) {
  const high = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), wide = high * camera.aspect
  let hits = 0
  for (const x of GRID_X) for (const y of GRID_Y) {
    up.set(x * wide, y * high, -1).applyQuaternion(camera.quaternion)
    origin.copy(orbit).addScaledVector(arm, shift / length).addScaledVector(up, near)
    sideEye.copy(origin).addScaledVector(up, 1)
    if (walls.contact(origin, sideEye, true) <= 1 || (models?.cameraContact?.(origin, sideEye, walls.moving) ?? Infinity) <= 1) hits++
  }
  return hits / (GRID_X.length * GRID_Y.length)
}
const GRID_X = [-0.9, -0.6, -0.3, 0.3, 0.6, 0.9] as const, GRID_Y = [-0.6, 0, 0.6] as const

/** The avatar rebuilds the requested orbit every frame. Slide along the line to
 * the head, which keeps the player at the same place in the picture. */
export function followRoomCamera(
  camera: THREE.PerspectiveCamera, feet: THREE.Vector3, height: number, follow: RoomFollow,
  dt: number, walls: RoomWalls, models?: ModelSurfaces,
) {
  // Clip moving foreground but measure the orbit only against rigid
  // surfaces, even when a spinning sign passes in front of a real wall.
  let cut = roomCutaway(camera, feet, height, walls, models)
  const rigid = cut && roomCutaway(camera, feet, height, walls, models, true)
  const opens = rigid > 0 && opensWall(camera, rigid, walls, models)
  const width = rigid > 0 ? coverWidth(camera, feet, height, walls, models) : 0
  // A branch or a cord slips past in a few frames; a wall stays. A lantern or
  // a pier that is cut away without a trace leaves the lens where it is.
  follow.edge = opens ? (follow.edge ?? 0) + dt : 0
  const blocked = width === 6 || (opens && (width >= 2 || follow.edge > 0.1))
  orbit.copy(camera.position)
  pivot.copy(feet).setY(feet.y + height * 0.92)
  arm.subVectors(pivot, orbit)
  const length = arm.length()
  let needed = blocked ? Math.max(0, length - Math.max(MIN_ARM, freeArm(camera, length, walls, models))) : 0
  if (needed) {
    // The closer picture must not be worse than the cut: a sign or a lantern beside the lens can fill more
    // of it, and the player himself does from very near. Only a wall in a small room always brings the lens
    // in, because there the cut shows the outside.
    const near = filled(camera, needed, 0, length, walls, models) - (follow.shift ? 0.15 : 0)
    const worse = length - needed < OPEN_ARM || near > filled(camera, 0, rigid, length, walls, models)
    if (worse && (width < 4 || !inRoom(walls, models))) needed = 0
  }
  // Stay close until there has been room for a moment. Following every post
  // and window along a wall would make the picture breathe.
  if (needed && needed > follow.shift - 0.05) follow.hold = HOLD_S
  else follow.hold = Math.max(0, follow.hold - dt)
  const target = follow.hold > 0 ? Math.max(needed, follow.shift) : needed
  follow.shift = easeRoomShift(target, follow.shift, length, dt)
  if (follow.shift) {
    camera.position.addScaledVector(arm, follow.shift / length)
    // Whatever still stands before the player while the lens catches up is cut away.
    cut = roomCutaway(camera, feet, height, walls, models)
  }
  // Once the lens sees the head, a beam or a lamp cord above it, or a desk
  // before the legs, stays whole: cutting that deep would only open the room.
  if (blocked && cut && cut <= rigid + 1e-6 && freeArm(camera, 1, walls, models) === 1) cut = 0
  const moved = sideEye.subVectors(camera.position, orbit).dot(forward)
  // A pair of adjacent panels may leave a hairline gap. Keep the reveal
  // continuous across that seam, bounded by the current zoom and pitch.
  const ceiling = origin.subVectors(feet, camera.position).dot(forward) + Math.min(0, height * forward.y) - 0.28 + moved
  follow.clearance = Math.max(cut && cut + moved, Math.min(ceiling, follow.clearance - 6 * dt))
  return Math.max(0, follow.clearance - moved)
}

/** In within about a second at any zoom, out slowly: along a wall with posts the lens stays in instead of pumping. */
function easeRoomShift(target: number, previous: number, length: number, dt: number) {
  const available = Math.max(0, length - MIN_ARM)
  const goal = Math.min(available, target)
  const eased = goal + (previous - goal) * Math.exp(-(goal > previous ? 10 : 1.5) * dt)
  const shift = Math.min(available, THREE.MathUtils.clamp(eased, previous - length * 0.25 * dt, previous + length * 0.85 * dt))
  return shift < 0.004 ? 0 : shift
}

export function roomCutaway(
  camera: THREE.PerspectiveCamera, feet: THREE.Vector3, height: number,
  walls: RoomWalls, models?: ModelSurfaces, rigid = false,
): number {
  const lens = camera.position
  forward.set(0, 0, -1).applyQuaternion(camera.quaternion)
  const depth = origin.subVectors(feet, lens).dot(forward)
  // Never slice the player's head when looking down, or feet when looking up.
  const limit = depth + Math.min(0, height * forward.y) - 0.28
  if (limit <= 0) return 0
  let near = 0
  // Check both the torso and the line just above the head. A lintel can
  // cover most of the picture while a ray to the spine still sees daylight.
  for (let i = 0; i < 2; i++) {
    const h = i === 0 ? height * 0.63 : height + 0.24
    origin.copy(feet)
    origin.y += h
    const t = Math.min(walls.contact(origin, lens, rigid),
      models?.cameraContact?.(origin, lens, rigid ? walls.moving : undefined) ?? Infinity)
    if (t <= 1) near = Math.max(near, (depth + h * forward.y) * (1 - t) + 0.4)
  }
  return Math.min(near, limit)
}

// CameraRange and PlayerAvatar can mount in either order. Only the exact
// walking view owns the cutaway: another camera pose uses the ordinary range.
const cuts = new WeakMap<THREE.Camera, { pos: THREE.Vector3; rot: THREE.Quaternion; near: number }>()
export function setRoomCutaway(camera: THREE.Camera, near: number) {
  if (!near) { cuts.delete(camera); return }
  let cut = cuts.get(camera)
  if (!cut) {
    cut = { pos: new THREE.Vector3(), rot: new THREE.Quaternion(), near }
    cuts.set(camera, cut)
  }
  cut.pos.copy(camera.position)
  cut.rot.copy(camera.quaternion)
  cut.near = near
}

export function nearForView(camera: THREE.Camera) {
  const base = nearForHeight(camera.position.y)
  const cut = cuts.get(camera)
  return cut && cut.pos.equals(camera.position) && cut.rot.equals(camera.quaternion) ? Math.max(base, cut.near) : base
}
