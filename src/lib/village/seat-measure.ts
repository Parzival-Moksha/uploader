// Reads a body's seated shape from its drawn mesh, once per body (seat-fit.ts turns it into a chair or a shift).
//
// The body's own seated loop is posed on it with a mixer of its own, as stride-speed.ts does for walking, the skinned
// vertices are read, and the pose it had is put back before anything is drawn. The bones are asked from the VRM's
// humanoid, never by name: a body whose hip bone is called "mixamorigHips" or "Hips_01" gets its chair like any other.

import * as THREE from 'three'
import type { VRM, VRMHumanBoneName } from '@pixiv/three-vrm'
import { PART, Undersides, fitSeat, supportHeight, thighReachOf, type BodyPart, type SeatFit } from './seat-fit'

const PART_OF: Partial<Record<VRMHumanBoneName, BodyPart>> = {
  hips: PART.HIPS,
  leftUpperLeg: PART.THIGH, rightUpperLeg: PART.THIGH,
  leftLowerLeg: PART.SHIN, rightLowerLeg: PART.SHIN,
  leftFoot: PART.FOOT, rightFoot: PART.FOOT, leftToes: PART.FOOT, rightToes: PART.FOOT,
  spine: PART.TORSO, chest: PART.TORSO, upperChest: PART.TORSO,
  neck: PART.HEAD, head: PART.HEAD,
  leftShoulder: PART.TORSO, rightShoulder: PART.TORSO,
  leftUpperArm: PART.ARM, rightUpperArm: PART.ARM, leftLowerArm: PART.ARM, rightLowerArm: PART.ARM,
  leftHand: PART.ARM, rightHand: PART.ARM,
}
/** Extra bones that carry something hanging off the body, by the names riggers give them. */
const LOOSE_BONE = /hair|tail|wing|cape|cloak|skirt|cloth|coat|scarf|ribbon|strap|ear|horn|antenna|weapon|sword/i
/** Vertices read per body and pose: enough for every fold a chair could meet, a few milliseconds. */
const MAX_VERTICES = 4500
const POSES = 2

/** Which part each bone of the skeleton moves. */
function partOfBones(vrm: VRM): (bone: THREE.Object3D | null) => BodyPart {
  const human = new Map<THREE.Object3D, BodyPart>()
  for (const [name, part] of Object.entries(PART_OF)) {
    const node = vrm.humanoid.getRawBoneNode(name as VRMHumanBoneName)
    if (node) human.set(node, part)
  }
  const sprung = new Set<THREE.Object3D>()
  vrm.springBoneManager?.joints.forEach(joint => sprung.add(joint.bone))
  const known = new Map<THREE.Object3D, BodyPart>()
  return bone => {
    if (!bone) return PART.LOOSE
    const seen = known.get(bone)
    if (seen !== undefined) return seen
    let part: BodyPart = PART.LOOSE
    for (let node: THREE.Object3D | null = bone; node; node = node.parent) {
      const own = human.get(node)
      if (own !== undefined) { part = own; break }
      if (sprung.has(node) || LOOSE_BONE.test(node.name)) break
    }
    known.set(bone, part)
    return part
  }
}

interface Skin { mesh: THREE.Mesh; vertices: Uint32Array; parts: Uint8Array }

function readSkins(vrm: VRM): Skin[] {
  const partOf = partOfBones(vrm)
  const meshes: THREE.Mesh[] = []
  let total = 0
  // Not traverseVisible: the body itself is hidden until its shaders are ready.
  vrm.scene.traverse(object => {
    const mesh = object as THREE.Mesh
    const position = mesh.isMesh && mesh.visible ? mesh.geometry.getAttribute('position') : undefined
    if (!position || !position.count) return
    meshes.push(mesh)
    total += position.count
  })
  const stride = Math.max(1, Math.ceil(total / MAX_VERTICES))
  return meshes.map(mesh => {
    const skinned = mesh as THREE.SkinnedMesh
    const count = mesh.geometry.getAttribute('position').count
    const index = mesh.geometry.getAttribute('skinIndex')
    const weight = mesh.geometry.getAttribute('skinWeight')
    const size = Math.ceil(count / stride)
    const vertices = new Uint32Array(size)
    const parts = new Uint8Array(size)
    const rigid = skinned.isSkinnedMesh ? null : partOf(mesh.parent)
    for (let k = 0; k < size; k++) {
      const i = k * stride
      vertices[k] = i
      if (rigid !== null) { parts[k] = rigid; continue }
      let best = 0
      for (let c = 1; c < 4; c++) if (weight.getComponent(i, c) > weight.getComponent(i, best)) best = c
      parts[k] = partOf(skinned.skeleton.bones[index.getComponent(i, best)] ?? null)
    }
    return { mesh, vertices, parts }
  })
}

export interface SeatedPose {
  points: Float32Array
  parts: Uint8Array
  hip: THREE.Vector3
  neckY: number | null
}

/**
 * The body in `clip`, in the frame of the group it stands in, without the up or down shift it has now. Two moments of
 * the loop together, so a breath does not push the back through the backrest. Null when it has no hips or no mesh.
 */
export function readSeatedPose(vrm: VRM, clip: THREE.AnimationClip): SeatedPose | null {
  const hips = vrm.humanoid.getRawBoneNode('hips')
  const neck = vrm.humanoid.getRawBoneNode('neck') ?? vrm.humanoid.getRawBoneNode('head')
  if (!hips) return null
  const skins = readSkins(vrm)
  const count = skins.reduce((sum, skin) => sum + skin.vertices.length, 0)
  if (!count) return null
  const points = new Float32Array(count * POSES * 3)
  const parts = new Uint8Array(count * POSES)
  const hip = new THREE.Vector3()
  let neckY: number | null = null
  const scene = vrm.scene
  const toFrame = new THREE.Matrix4()
  const v = new THREE.Vector3()
  const mixer = new THREE.AnimationMixer(scene)
  const action = mixer.clipAction(clip)
  let at = 0
  try {
    action.play()
    // Wings and hair at rest, not wherever they were swinging: the same body gets the same chair every time.
    vrm.springBoneManager?.reset()
    for (let pose = 0; pose < POSES; pose++) {
      mixer.setTime((clip.duration * pose) / POSES)
      vrm.humanoid.update()
      scene.updateWorldMatrix(true, false)
      // Not updateWorldMatrix for the children: only this one brings a skinned mesh's bind matrix along.
      scene.updateMatrixWorld(true)
      if (scene.parent) toFrame.copy(scene.parent.matrixWorld).invert()
      else toFrame.identity()
      const shift = scene.position.y
      hip.add(hips.getWorldPosition(v).applyMatrix4(toFrame))
      hip.y -= shift
      if (neck) neckY = neck.getWorldPosition(v).applyMatrix4(toFrame).y - shift
      for (const { mesh, vertices, parts: skinParts } of skins) {
        const position = mesh.geometry.getAttribute('position')
        const skinned = mesh as THREE.SkinnedMesh
        for (let k = 0; k < vertices.length; k++) {
          v.fromBufferAttribute(position, vertices[k])
          if (skinned.isSkinnedMesh) skinned.applyBoneTransform(vertices[k], v)
          v.applyMatrix4(mesh.matrixWorld).applyMatrix4(toFrame)
          points[at * 3] = v.x
          points[at * 3 + 1] = v.y - shift
          points[at * 3 + 2] = v.z
          parts[at++] = skinParts[k]
        }
      }
    }
  } catch {
    return null
  } finally {
    // Back to the pose it had: the body's own mixer writes every bone again on its next update.
    action.stop()
    mixer.uncacheAction(clip)
    mixer.uncacheRoot(scene)
    vrm.humanoid.update()
    scene.updateMatrixWorld(true)
  }
  hip.divideScalar(POSES)
  return { points, parts, hip, neckY }
}

export interface FloorFit {
  /** How far a body sitting on the ground moves so that it touches it. */
  shift: number
  hipY: number
}

/** Sitting on the ground: the pelvis and the legs carry it, not the soles. */
export function fitFloor(pose: Pick<SeatedPose, 'points' | 'parts' | 'hip'>): FloorFit | null {
  const { points, parts, hip } = pose
  const undersides = new Undersides(hip)
  let legsLow = Infinity
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] > PART.FOOT) continue
    const y = points[i * 3 + 1]
    undersides.add(points[i * 3], y, points[i * 3 + 2])
    if (parts[i] === PART.SHIN || parts[i] === PART.FOOT) legsLow = Math.min(legsLow, y)
  }
  const support = supportHeight(undersides.list(), hip.z, thighReachOf(points, parts, hip.z))
  if (!support) return null
  // Ribbons may go into the ground, legs may not.
  const under = support.hangs ? Math.min(support.under, Math.max(support.lowest, legsLow)) : support.under
  return { shift: -under, hipY: hip.y }
}

export type SitKind = 'chair' | 'floor'
export interface SitFit { seat: SeatFit | null; shift: number; hipY: number }

const fits = new Map<string, SitFit | null>()

/** Measured once per body and way of sitting, for the page: a second agent on the same body costs nothing. */
export function sitFitFor(kind: SitKind, bodyKey: string, vrm: VRM, clip: THREE.AnimationClip): SitFit | null {
  const key = `${kind}|${bodyKey}`
  const known = fits.get(key)
  if (known !== undefined) return known
  let fit: SitFit | null = null
  try {
    const pose = readSeatedPose(vrm, clip)
    if (pose && kind === 'chair') {
      const seat = fitSeat({ points: pose.points, parts: pose.parts, hip: pose.hip, neckY: pose.neckY })
      if (seat) fit = { seat, shift: seat.shift, hipY: pose.hip.y }
    } else if (pose) {
      const floor = fitFloor(pose)
      if (floor) fit = { seat: null, shift: floor.shift, hipY: floor.hipY }
    }
  } catch {
    // An odd mesh: this body sits as it always did, and is not asked again every frame.
  }
  fits.set(key, fit)
  return fit
}

let lastMeasureAt = -Infinity

/** The same, at most one new measure per frame across the page (a village waking up seats many at once). Undefined: ask again. */
export function sitFitThisFrame(kind: SitKind, bodyKey: string, vrm: VRM, clip: THREE.AnimationClip): SitFit | null | undefined {
  const known = fits.get(`${kind}|${bodyKey}`)
  if (known !== undefined) return known
  const now = performance.now()
  if (now - lastMeasureAt < 12) return undefined
  const fit = sitFitFor(kind, bodyKey, vrm, clip)
  lastMeasureAt = performance.now()
  return fit
}

/** What a seated body tells the chair under it (SitChair.tsx), on its scene's userData. */
export interface SeatNotice { seat: SeatFit | null; /** A crafted floor under it, above the ground its group stands on. */ lift: number }
export const SEAT_NOTICE = 'oasisSeat'
