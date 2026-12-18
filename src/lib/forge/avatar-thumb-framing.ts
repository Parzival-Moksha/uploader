import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'

/** Canonical avatar gallery thumbnail dimensions (square, px). */
export const AVATAR_THUMB_SIZE = 320
/** Studio backdrop shared by gallery tiles and rendered avatar thumbnails. */
export const AVATAR_THUMB_BACKGROUND = '#1d1b27'
/** Vertical field of view (degrees) for the hero full-body avatar portrait camera. */
export const AVATAR_THUMB_FOV = 30
/** Target fraction of the frame spanned by the avatar's projected bounding box. */
export const AVATAR_THUMB_FILL_RATIO = 0.85
/** Hero camera direction: slightly from the right (+X) and above (+Y), looking at the avatar's front (+Z). */
export const AVATAR_THUMB_VIEW_DIRECTION = new THREE.Vector3(0.42, 0.32, 1).normalize()

export interface AvatarFramePose {
  aim: THREE.Vector3
  position: THREE.Vector3
  distance: number
  near: number
  far: number
}

const WORLD_UP = new THREE.Vector3(0, 1, 0)

/**
 * Measure the exact world-space bounding box of a posed avatar (including skinned vertex deformation
 * after an idle clip has been applied and `vrm.update(0)` has flushed the skeleton).
 */
export function measurePosedAvatarBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true)
  root.traverse((obj) => {
    const skinned = obj as THREE.SkinnedMesh
    if (skinned.isSkinnedMesh) {
      skinned.skeleton?.update()
    }
  })
  const box = new THREE.Box3().setFromObject(root, true)
  if (!box.isEmpty()) {
    const size = box.getSize(new THREE.Vector3())
    if (Number.isFinite(size.x + size.y + size.z) && Math.max(size.x, size.y, size.z) > 1e-4) {
      return box
    }
  }
  const fallback = new THREE.Box3()
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    if (mesh.geometry.boundingBox) {
      fallback.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
    }
  })
  return fallback
}

/**
 * Frame a full-body avatar box from the canonical hero angle (slightly above and to the side) so all
 * 8 corners of the posed skinned bounds project cleanly inside `fillRatio` of the viewport without
 * clipping tall hats/horns, feet, or wide bodies (e.g. LilTeddy, CoolCroissant, Devil, Two-Tails).
 */
export function frameAvatarBox(
  box: THREE.Box3,
  options?: {
    fovDeg?: number
    aspect?: number
    fillRatio?: number
    viewDirection?: THREE.Vector3
  },
): AvatarFramePose {
  const fovDeg = options?.fovDeg ?? AVATAR_THUMB_FOV
  const aspect = options?.aspect ?? 1
  const fillRatio = THREE.MathUtils.clamp(options?.fillRatio ?? AVATAR_THUMB_FILL_RATIO, 0.4, 0.95)
  const view = (options?.viewDirection ? options.viewDirection.clone() : AVATAR_THUMB_VIEW_DIRECTION.clone()).normalize()

  if (box.isEmpty()) {
    const aim = new THREE.Vector3(0, 0.85, 0)
    const distance = 3.2
    return {
      aim,
      position: aim.clone().addScaledVector(view, distance),
      distance,
      near: 0.05,
      far: 100,
    }
  }

  const center = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3())
  const maxDim = Math.max(size.x, size.y, size.z)
  if (!(maxDim > 1e-4) || !Number.isFinite(size.x + size.y + size.z + center.x + center.y + center.z)) {
    const aim = Number.isFinite(center.x + center.y + center.z) ? center : new THREE.Vector3(0, 0.85, 0)
    const distance = 3.2
    return {
      aim,
      position: aim.clone().addScaledVector(view, distance),
      distance,
      near: 0.05,
      far: 100,
    }
  }

  const right = new THREE.Vector3().crossVectors(WORLD_UP, view)
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0)
  else right.normalize()
  const up = new THREE.Vector3().crossVectors(view, right).normalize()

  const corners: THREE.Vector3[] = []
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let nearest = -Infinity
  const rel = new THREE.Vector3()
  for (let i = 0; i < 8; i++) {
    const c = new THREE.Vector3(
      i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y,
      i & 4 ? box.max.z : box.min.z,
    )
    corners.push(c)
    rel.subVectors(c, center)
    const x = rel.dot(right)
    const y = rel.dot(up)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    const depth = rel.dot(view)
    if (depth > nearest) nearest = depth
  }

  const aim = center
    .clone()
    .addScaledVector(right, (minX + maxX) / 2)
    .addScaledVector(up, (minY + maxY) / 2)

  const vHalfRad = THREE.MathUtils.degToRad(fovDeg) / 2
  const tanV = Math.tan(vHalfRad)
  const tanH = tanV * Math.max(0.25, aspect)
  const halfW = Math.max((maxX - minX) / 2, maxDim * 0.04)
  const halfH = Math.max((maxY - minY) / 2, maxDim * 0.04)

  let distance = nearest + Math.max(halfH / tanV, halfW / tanH) / fillRatio

  const probe = new THREE.PerspectiveCamera(fovDeg, aspect, 0.01, 100)
  const projected = new THREE.Vector3()
  for (let pass = 0; pass < 5; pass++) {
    probe.near = Math.max(0.01, distance / 200)
    probe.far = Math.max(100, distance * 4)
    probe.updateProjectionMatrix()
    probe.position.copy(aim).addScaledVector(view, distance)
    probe.lookAt(aim)
    probe.updateMatrixWorld(true)

    let maxReach = 0
    for (const c of corners) {
      projected.copy(c).project(probe)
      if (!Number.isFinite(projected.x + projected.y)) continue
      maxReach = Math.max(maxReach, Math.abs(projected.x), Math.abs(projected.y))
    }
    if (!(maxReach > 0) || !Number.isFinite(maxReach)) break
    distance = Math.max(nearest * 1.08, nearest + ((distance - nearest) * maxReach) / fillRatio)
  }

  const near = Math.max(0.01, distance / 200)
  const far = Math.max(100, distance * 4)
  return {
    aim,
    position: aim.clone().addScaledVector(view, distance),
    distance,
    near,
    far,
  }
}

/**
 * Fallback relaxed standing pose when an idle animation clip cannot be loaded, so thumbnail
 * generation never falls back to a stiff T-pose.
 */
export function applyNaturalFallbackPose(vrm: VRM): void {
  const humanoid = vrm.humanoid
  if (!humanoid) return
  const isVRM0 = (vrm.meta as { metaVersion?: string } | undefined)?.metaVersion === '0'
  const sign = isVRM0 ? -1 : 1
  const lUpper = humanoid.getNormalizedBoneNode('leftUpperArm')
  const rUpper = humanoid.getNormalizedBoneNode('rightUpperArm')
  const lLower = humanoid.getNormalizedBoneNode('leftLowerArm')
  const rLower = humanoid.getNormalizedBoneNode('rightLowerArm')
  if (lUpper) lUpper.rotation.z = -1.12 * sign
  if (rUpper) rUpper.rotation.z = 1.12 * sign
  if (lLower) lLower.rotation.y = -0.22
  if (rLower) rLower.rotation.y = 0.22
}
