// Draws Present without a follower or a name tag over the current slide.
// The stage publishes the board. Village stations and remote players register
// their groups. The present camera's own frame hides whoever covers, and
// puts them back the moment they are clear. Walk and arrival do not.

import * as THREE from 'three'
import { usePresentationState } from './presentation-mode'
import {
  bodyCoverSamples,
  sampleCoversSlide,
  SLIDE_COVER_BODY_RADIUS,
  SLIDE_COVER_BODY_TOP,
  type CoverBoard,
  type CoverVec,
} from './slide-cover'

const subjects = new Map<string, THREE.Object3D>()
/** Visibility the group had before Present hid it. */
const hiddenWas = new Map<string, boolean>()
let board: CoverBoard | null = null

const _feet = new THREE.Vector3()
const _right = new THREE.Vector3()
const _cam = new THREE.Vector3()
const _corner = new THREE.Vector3()

export function setSlideCoverBoard(next: CoverBoard | null): void {
  board = next
}

export function getSlideCoverBoard(): CoverBoard | null {
  return board
}

/** `group` is the agent root: the village mover, or a remote player's group. */
export function registerSlideCoverSubject(id: string, group: THREE.Object3D): () => void {
  subjects.set(id, group)
  return () => {
    restoreOne(id, group)
    subjects.delete(id)
  }
}

function hangsUnder(group: THREE.Object3D, node: THREE.Object3D): boolean {
  let here: THREE.Object3D | null = node
  while (here) {
    if (here === group) return true
    here = here.parent
  }
  return false
}

function findBody(group: THREE.Object3D): THREE.Object3D {
  const cached = group.userData.oasisCoverBody as THREE.Object3D | undefined
  // An avatar swap detaches the old body. Measuring that leftover would hide the wrong place.
  if (cached && hangsUnder(group, cached)) return cached
  const walk = (node: THREE.Object3D): THREE.Object3D | null => {
    if (node !== group && node.userData?.oasisVillageBody) return node
    for (const child of node.children) {
      const found = walk(child)
      if (found) return found
    }
    return null
  }
  const body = walk(group)
  if (!body) return group
  group.userData.oasisCoverBody = body
  return body
}

function pushTag(group: THREE.Object3D, name: string, into: CoverVec[]): void {
  const mesh = group.getObjectByName(name) as THREE.Mesh | undefined
  const geo = mesh?.geometry
  if (!mesh || !geo) return
  if (!geo.boundingBox) geo.computeBoundingBox()
  const box = geo.boundingBox
  if (!box || box.isEmpty()) return
  mesh.updateWorldMatrix(true, false)
  const z = (box.min.z + box.max.z) / 2
  const midX = (box.min.x + box.max.x) / 2
  const midY = (box.min.y + box.max.y) / 2
  const corners: Array<[number, number, number]> = [
    [box.min.x, box.min.y, z],
    [box.max.x, box.min.y, z],
    [box.max.x, box.max.y, z],
    [box.min.x, box.max.y, z],
    [midX, midY, z],
  ]
  for (const corner of corners) {
    _corner.set(corner[0], corner[1], corner[2]).applyMatrix4(mesh.matrixWorld)
    into.push([_corner.x, _corner.y, _corner.z])
  }
}

function samplesOf(group: THREE.Object3D, right: CoverVec): CoverVec[] {
  const body = findBody(group)
  body.updateWorldMatrix(true, false)
  body.getWorldPosition(_feet)
  const feet: CoverVec = [_feet.x, _feet.y, _feet.z]
  const samples = bodyCoverSamples(feet, right, SLIDE_COVER_BODY_TOP, SLIDE_COVER_BODY_RADIUS)
  pushTag(group, 'village-tag-name', samples)
  pushTag(group, 'village-tag-status', samples)
  pushTag(group, 'remote-player-nameplate', samples)
  return samples
}

function restoreOne(id: string, group: THREE.Object3D): void {
  const was = hiddenWas.get(id)
  if (was === undefined) return
  group.visible = was
  hiddenWas.delete(id)
}

// Gates are scenery, not people. Test their rendered bounds against the
// finite pyramid from the current eye to the four corners of the picture.
// This includes the rim and sign, even when the centre ray misses the door.
const portals = new Set<(eye?: THREE.Vector3, picture?: CoverBoard) => void>()
const corners = Array.from({ length: 4 }, () => new THREE.Vector3())
const triangle = new THREE.Triangle()
const middle = new THREE.Vector3()

function coversPicture(box: THREE.Box3, eye: THREE.Vector3, picture: CoverBoard): boolean {
  if (box.isEmpty()) return false
  const [x, y, z] = picture.position
  const half = picture.height * picture.aspect / 2
  const dx = half * Math.cos(picture.yaw), dz = -half * Math.sin(picture.yaw)
  const [a, b, c, d] = corners
  a.set(x - dx, y, z - dz)
  b.set(x + dx, y, z + dz)
  c.set(b.x, y + picture.height, b.z)
  d.set(a.x, c.y, a.z)
  for (let i = 0; i < 4; i++) {
    if (box.intersectsTriangle(triangle.set(eye, corners[i], corners[(i + 1) % 4]))) return true
  }
  if (box.intersectsTriangle(triangle.set(a, b, c)) || box.intersectsTriangle(triangle.set(a, c, d))) return true
  // A small gate entirely inside the pyramid touches none of its faces.
  box.getCenter(middle)
  return sampleCoversSlide([eye.x, eye.y, eye.z], [middle.x, middle.y, middle.z], picture)
}

/** The dedicated visual group and its optional HTML action. No change to a
 * gate's transport, transforms or saved placement, including in a room. */
export function registerSlidePortal(group: THREE.Group, action?: { readonly current: HTMLElement | null }): () => void {
  const box = new THREE.Box3()
  const measured = new THREE.Matrix4()
  let before: boolean | undefined
  const update = (eye?: THREE.Vector3, picture?: CoverBoard) => {
    let hide = false
    if (eye && picture && group.parent) {
      group.updateWorldMatrix(true, false)
      // Do not traverse a stone arch's meshes every frame. Remeasure after
      // Walk or XR, or whenever the parent wrapper moves or scales the gate.
      if (box.isEmpty() || !measured.equals(group.matrixWorld)) {
        box.setFromObject(group)
        measured.copy(group.matrixWorld)
      }
      hide = coversPicture(box, eye, picture)
    } else box.makeEmpty()
    if (hide) {
      before ??= group.visible
      group.visible = false
    } else if (before != null) {
      group.visible = before
      before = undefined
    }
    const label = action?.current
    if (label && label.hidden !== hide) label.hidden = hide
  }
  portals.add(update)
  return () => {
    update()
    portals.delete(update)
  }
}

function restoreAll(): void {
  for (const update of portals) update()
  for (const [id, group] of subjects) restoreOne(id, group)
}

/** Hide whoever covers `board` from this camera. Anyone clear is put back. */
export function applySlideCover(camera: THREE.Camera): void {
  if (usePresentationState.getState().phase !== 'presenting' || !board) {
    restoreAll()
    return
  }
  camera.updateMatrixWorld()
  camera.getWorldPosition(_cam)
  _right.setFromMatrixColumn(camera.matrixWorld, 0)
  if (_right.lengthSq() < 1e-8) _right.set(1, 0, 0)
  else _right.normalize()
  const cam: CoverVec = [_cam.x, _cam.y, _cam.z]
  const right: CoverVec = [_right.x, _right.y, _right.z]
  const shown = board
  for (const update of portals) update(_cam, shown)
  for (const [id, group] of subjects) {
    if (!group.parent) continue
    const cover = samplesOf(group, right).some(sample => sampleCoversSlide(cam, sample, shown))
    if (cover) {
      if (!hiddenWas.has(id)) hiddenWas.set(id, group.visible)
      group.visible = false
    } else {
      restoreOne(id, group)
    }
  }
}

/** Put a hidden avatar back. The board stays, so the next desktop frame can test it again. */
export function releaseSlideCoverHides(): void {
  restoreAll()
}

export function restoreSlideCover(): void {
  restoreAll()
  board = null
}

/** Tests only. Puts every registered group back and drops the list. */
export function resetSlideCoverForTests(): void {
  restoreAll()
  subjects.clear()
  portals.clear()
  hiddenWas.clear()
  board = null
}
