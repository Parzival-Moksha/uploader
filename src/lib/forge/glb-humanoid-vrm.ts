// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// GLB HUMANOID → VRM ADAPTER — Let rigged Mixamo / Tripo / Meshy / UE
// GLBs run the full VRM animation, locomotion, stride & grounding stack
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import * as THREE from 'three'
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js'
import { VRM, VRMHumanoid, type VRMHumanBoneName, type VRMHumanBones } from '@pixiv/three-vrm'
import { buildGLBExpressionManager, buildGLBLookAt } from './living-faces'

/** Target standing height (metres) for normalized rigged GLB avatars — matches stock VRM gallery median (1.72 m). */
export const TARGET_HUMANOID_HEIGHT = 1.72

/** True when an avatar URL points to a playable `.vrm` or `.glb` model, ignoring query/hash suffixes. */
export function isPlayableAvatarUrl(url: string | null | undefined): boolean {
  if (typeof url !== 'string') return false
  const clean = url.trim().split(/[?#]/, 1)[0].toLowerCase()
  return clean.endsWith('.vrm') || clean.endsWith('.glb')
}
const MIN_MEASURABLE_HEIGHT = 0.01
const MIN_HEIGHT_SCALE = 0.001
const MAX_HEIGHT_SCALE = 200

/** Minimum bones needed to treat a rigged GLB as a bipedal humanoid avatar. */
const REQUIRED_BIPED_BONES: readonly VRMHumanBoneName[] = [
  'hips',
  'leftUpperLeg',
  'rightUpperLeg',
  'leftUpperArm',
  'rightUpperArm',
]

/** Lowercased normalized bone name → VRM humanoid bone name. */
const BONE_NAME_TO_VRM: Record<string, VRMHumanBoneName> = (() => {
  const map: Record<string, VRMHumanBoneName> = {}
  const add = (aliases: string[], vrmBone: VRMHumanBoneName) => {
    for (const a of aliases) map[a.toLowerCase()] = vrmBone
  }

  // Core
  add(['hips', 'pelvis'], 'hips')
  add(['spine', 'spine_01', 'abdomen'], 'spine')
  add(['spine1', 'spine01', 'spine_02', 'chest', 'torso'], 'chest')
  add(['spine2', 'spine02', 'spine_03', 'upperchest'], 'upperChest')
  add(['neck', 'neck_01'], 'neck')
  add(['head'], 'head')

  // Arms
  add(['leftshoulder', 'clavicle_l', 'shoulderl'], 'leftShoulder')
  add(['leftarm', 'leftupperarm', 'upperarm_l', 'upperarml'], 'leftUpperArm')
  add(['leftforearm', 'leftlowerarm', 'lowerarm_l', 'lowerarml'], 'leftLowerArm')
  add(['lefthand', 'hand_l', 'handl'], 'leftHand')

  add(['rightshoulder', 'clavicle_r', 'shoulderr'], 'rightShoulder')
  add(['rightarm', 'rightupperarm', 'upperarm_r', 'upperarmr'], 'rightUpperArm')
  add(['rightforearm', 'rightlowerarm', 'lowerarm_r', 'lowerarmr'], 'rightLowerArm')
  add(['righthand', 'hand_r', 'handr'], 'rightHand')

  // Legs
  add(['leftupleg', 'leftupperleg', 'thigh_l', 'upperlegl'], 'leftUpperLeg')
  add(['leftleg', 'leftlowerleg', 'calf_l', 'lowerlegl'], 'leftLowerLeg')
  add(['leftfoot', 'foot_l', 'footl'], 'leftFoot')
  add(['lefttoebase', 'lefttoes', 'ball_l', 'toesl'], 'leftToes')

  add(['rightupleg', 'rightupperleg', 'thigh_r', 'upperlegr'], 'rightUpperLeg')
  add(['rightleg', 'rightlowerleg', 'calf_r', 'lowerlegr'], 'rightLowerLeg')
  add(['rightfoot', 'foot_r', 'footr'], 'rightFoot')
  add(['righttoebase', 'righttoes', 'ball_r', 'toesr'], 'rightToes')

  // Fingers (Mixamo, UE, Quaternius, VRM)
  for (const [side, sideCap, ueSide, qSide] of [
    ['left', 'Left', 'l', 'L'],
    ['right', 'Right', 'r', 'R'],
  ] as const) {
    add([`${sideCap}HandThumb1`, `thumb_01_${ueSide}`, `${side}ThumbMetacarpal`], `${side}ThumbMetacarpal` as VRMHumanBoneName)
    add([`${sideCap}HandThumb2`, `thumb_02_${ueSide}`, `Thumb2${qSide}`, `${side}ThumbProximal`], `${side}ThumbProximal` as VRMHumanBoneName)
    add([`${sideCap}HandThumb3`, `thumb_03_${ueSide}`, `Thumb3${qSide}`, `${side}ThumbDistal`], `${side}ThumbDistal` as VRMHumanBoneName)

    for (const [mixFinger, ueFinger, vrmFinger] of [
      ['Index', 'index', 'Index'],
      ['Middle', 'middle', 'Middle'],
      ['Ring', 'ring', 'Ring'],
      ['Pinky', 'pinky', 'Little'],
    ] as const) {
      add(
        [`${sideCap}Hand${mixFinger}1`, `${ueFinger}_01_${ueSide}`, `${mixFinger}2${qSide}`, `${side}${vrmFinger}Proximal`],
        `${side}${vrmFinger}Proximal` as VRMHumanBoneName,
      )
      add(
        [`${sideCap}Hand${mixFinger}2`, `${ueFinger}_02_${ueSide}`, `${mixFinger}3${qSide}`, `${side}${vrmFinger}Intermediate`],
        `${side}${vrmFinger}Intermediate` as VRMHumanBoneName,
      )
      add(
        [`${sideCap}Hand${mixFinger}3`, `${ueFinger}_03_${ueSide}`, `${mixFinger}4${qSide}`, `${side}${vrmFinger}Distal`],
        `${side}${vrmFinger}Distal` as VRMHumanBoneName,
      )
    }
  }

  return map
})()

/**
 * Resolve a raw bone name from a Mixamo / Tripo / Meshy / UE / Quaternius / VRM skeleton
 * to its VRM humanoid bone name, or null if unmapped.
 */
export function resolveHumanoidBoneName(rawName: string): VRMHumanBoneName | null {
  if (!rawName) return null
  // Strip hierarchy path ("Armature|mixamorig:Hips"), colons, and Mixamo prefix ("mixamorig1:")
  let clean = rawName
  if (clean.includes('|')) clean = clean.split('|').pop() || clean
  const noColon = clean.replace(/:/g, '')
  const direct = BONE_NAME_TO_VRM[noColon.toLowerCase()]
  if (direct) return direct

  const strippedMixamo = noColon.replace(/^mixamorig\d*/i, '')
  const fromMixamo = BONE_NAME_TO_VRM[strippedMixamo.toLowerCase()]
  if (fromMixamo) return fromMixamo

  // Blender/Quaternius dot suffix ("UpperArm.L" → "UpperArmL") or ".001" dedupe suffix
  const noDots = strippedMixamo.replace(/\.\d+$/, '').replace(/\./g, '')
  return BONE_NAME_TO_VRM[noDots.toLowerCase()] ?? null
}

/**
 * Compute the Y-axis rotation (radians) needed to orient the character so its
 * right→left shoulder vector aligns with +X (making it face +Z, matching VRM 1.0).
 * Snaps to the nearest 90° when within ~20° of a cardinal axis to avoid tiny mesh-asymmetry slants.
 */
export function computeFacingYaw(leftPos: THREE.Vector3, rightPos: THREE.Vector3): number {
  const dx = leftPos.x - rightPos.x
  const dz = leftPos.z - rightPos.z
  if (dx * dx + dz * dz < 1e-8) return 0
  const raw = Math.atan2(dz, dx)
  const snapped = Math.round(raw / (Math.PI / 2)) * (Math.PI / 2)
  return Math.abs(raw - snapped) < 0.35 ? snapped : raw
}

/** Rotate `bone` in place so the vector from `bone` to `child` points along `targetDir` in world space. */
function alignBoneToward(bone: THREE.Object3D | undefined, child: THREE.Object3D | undefined, targetDir: THREE.Vector3): void {
  if (!bone || !child || !bone.parent) return
  bone.updateWorldMatrix(true, true)
  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  bone.getWorldPosition(p0)
  child.getWorldPosition(p1)
  const cur = p1.sub(p0)
  if (cur.lengthSq() < 1e-8) return
  cur.normalize()
  if (cur.dot(targetDir) > 0.99999) return

  const deltaWorld = new THREE.Quaternion().setFromUnitVectors(cur, targetDir)
  const parentWorld = new THREE.Quaternion()
  bone.parent.getWorldQuaternion(parentWorld)
  const parentWorldInv = parentWorld.clone().invert()
  bone.quaternion.premultiply(parentWorld).premultiply(deltaWorld).premultiply(parentWorldInv).normalize()
  bone.updateMatrixWorld(true)
}

/** Collect humanoid bone nodes from a GLTF scene (both THREE.Bone nodes and SkinnedMesh skeleton joints). */
export function collectHumanoidBones(scene: THREE.Object3D): Partial<Record<VRMHumanBoneName, { node: THREE.Object3D }>> {
  const candidates = new Set<THREE.Object3D>()
  scene.traverse(obj => {
    if ((obj as THREE.Bone).isBone) candidates.add(obj)
    const mesh = obj as THREE.SkinnedMesh
    if (mesh.isSkinnedMesh && mesh.skeleton) {
      for (const bone of mesh.skeleton.bones) candidates.add(bone)
    }
  })

  const humanBones: Partial<Record<VRMHumanBoneName, { node: THREE.Object3D }>> = {}
  for (const node of candidates) {
    const vrmName = resolveHumanoidBoneName(node.name)
    if (vrmName && !humanBones[vrmName]) {
      humanBones[vrmName] = { node }
    }
  }
  return humanBones
}

function hasRequiredBipedBones(bones: Partial<Record<VRMHumanBoneName, { node: THREE.Object3D }>>): boolean {
  for (const req of REQUIRED_BIPED_BONES) {
    if (!bones[req]) return false
  }
  return true
}

/** Fast check (no cloning) for whether a GLTF scene has a bipedal humanoid skeleton. */
export function hasHumanoidSkeleton(scene: THREE.Object3D): boolean {
  return hasRequiredBipedBones(collectHumanoidBones(scene))
}

/**
 * Measure the vertical bounds `[minY, maxY]` of `root` in its current rest pose using
 * skinned mesh vertex transforms (`applyBoneTransform`) when available, falling back to
 * static mesh vertex positions if no skinned meshes exist.
 */
export function measureRestSkinnedBounds(root: THREE.Object3D): { minY: number; maxY: number; height: number } | null {
  root.updateWorldMatrix(true, true)
  const v = new THREE.Vector3()
  let minY = Infinity
  let maxY = -Infinity

  const scan = (skinnedOnly: boolean) => {
    root.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh || !mesh.geometry) return
      const skinned = obj as THREE.SkinnedMesh
      const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton)
      if (skinnedOnly !== isSkinned) return
      const pos = mesh.geometry.getAttribute('position')
      if (!pos || pos.count === 0) return

      const hasSkinAttrs =
        isSkinned &&
        Boolean(mesh.geometry.getAttribute('skinIndex')) &&
        Boolean(mesh.geometry.getAttribute('skinWeight'))
      if (hasSkinAttrs) skinned.skeleton.update()

      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i)
        if (hasSkinAttrs) skinned.applyBoneTransform(i, v)
        v.applyMatrix4(mesh.matrixWorld)
        if (!Number.isFinite(v.y)) continue
        if (v.y < minY) minY = v.y
        if (v.y > maxY) maxY = v.y
      }
    })
  }

  scan(true)
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) scan(false)
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return null
  const height = maxY - minY
  return height >= MIN_MEASURABLE_HEIGHT ? { minY, maxY, height } : null
}

export interface GLTFLike {
  scene: THREE.Group
  userData: Record<string, unknown>
}

interface HumanoidVRMResources {
  /** Original materials from the cached source GLTF (must never be disposed by instance teardown). */
  sharedMaterials: WeakSet<THREE.Material>
  /** Per-instance cloned materials created when this clone was built. */
  ownedMaterials: Set<THREE.Material>
  /** Foot/toe bone heights above the lowest sole vertex in the final straightened, normalized rest pose. */
  soleHeights: Map<THREE.Object3D, number> | null
}

const SOLE_BONE_NAMES: readonly VRMHumanBoneName[] = ['leftFoot', 'rightFoot', 'leftToes', 'rightToes']

/**
 * Gentler IBL & metalness ceilings for adapted Tripo/Meshy rigged GLB avatars.
 * Tripo H3.5 packs the whole avatar into one MeshStandardMaterial with a 2K metallicRoughnessTexture
 * whose low-roughness + stray metalness texels glaze skin/hair under Oasis Dusk HDRI when stamped
 * with the flat-matte VRM IBL intensity (1.2–1.5). Native VRMs are untouched.
 */
export const HUMANOID_GLB_ENVMAP_INTENSITY = 0.45
export const HUMANOID_GLB_METALNESS_CAP = 0.45
export const HUMANOID_GLB_NO_MAP_METALNESS_CAP = 0.35
export const HUMANOID_GLB_NO_MAP_ROUGHNESS_FLOOR = 0.55

const cloneResources = new WeakMap<VRM, HumanoidVRMResources>()

/** True when `vrm` was created by `createHumanoidVRM` from a rigged GLB (false for native VRMs). */
export function isHumanoidGLBVRM(vrm: VRM | null | undefined): boolean {
  return Boolean(vrm && cloneResources.has(vrm))
}

/** Tame overly glossy / metallic PBR defaults on a cloned rigged-GLB material without mutating cached GLTFs. */
export function tameHumanoidGLBMaterial(mat: THREE.Material): void {
  const std = mat as THREE.MeshStandardMaterial
  if (!std.isMeshStandardMaterial) return
  if (typeof std.envMapIntensity === 'number') {
    std.envMapIntensity = Math.min(std.envMapIntensity, HUMANOID_GLB_ENVMAP_INTENSITY)
  }
  if (std.metalnessMap) {
    std.metalness = Math.min(std.metalness, HUMANOID_GLB_METALNESS_CAP)
  } else {
    std.metalness = Math.min(std.metalness, HUMANOID_GLB_NO_MAP_METALNESS_CAP)
  }
  if (!std.roughnessMap) {
    std.roughness = Math.max(std.roughness, HUMANOID_GLB_NO_MAP_ROUGHNESS_FLOOR)
  }
  std.needsUpdate = true
}

/**
 * Return the sole rest heights captured from a cloned GLB humanoid's final straightened,
 * height-normalized rest pose (so live grounding matches the final pose rather than the
 * pre-straightening bind pose). Returns null for native VRMs or unmeasured clones.
 */
export function getHumanoidSoleRest(vrm: VRM): { heights: Map<THREE.Object3D, number> } | null {
  const heights = cloneResources.get(vrm)?.soleHeights
  return heights && heights.size > 0 ? { heights } : null
}

/**
 * Dispose per-instance resources owned by a cloned GLB humanoid VRM:
 * - Every cloned `SkinnedMesh.skeleton` (frees its GPU `boneTexture`)
 * - Every instance-owned material (cloned materials + any replacement materials attached during setup)
 *
 * Leaves all shared geometries, shared textures, and cached source-GLTF materials intact so other
 * mounted instances (and future mounts from the loader cache) continue rendering safely.
 */
export function disposeHumanoidVRM(vrm: VRM | null | undefined): void {
  if (!vrm) return
  const res = cloneResources.get(vrm)
  if (!res) return
  cloneResources.delete(vrm)

  const disposedSkeletons = new Set<THREE.Skeleton>()
  const disposedMaterials = new Set<THREE.Material>()

  vrm.scene.traverse(obj => {
    const skinned = obj as THREE.SkinnedMesh
    if (skinned.isSkinnedMesh && skinned.skeleton && !disposedSkeletons.has(skinned.skeleton)) {
      disposedSkeletons.add(skinned.skeleton)
      skinned.skeleton.dispose()
    }
    const mesh = obj as THREE.Mesh
    if (mesh.isMesh && mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) {
        if (mat && !res.sharedMaterials.has(mat) && !disposedMaterials.has(mat)) {
          disposedMaterials.add(mat)
          mat.dispose()
        }
      }
    }
  })

  // Also dispose any cloned material that was swapped out (e.g. MeshBasicMaterial → MeshStandardMaterial)
  for (const mat of res.ownedMaterials) {
    if (!res.sharedMaterials.has(mat) && !disposedMaterials.has(mat)) {
      disposedMaterials.add(mat)
      mat.dispose()
    }
  }
  res.ownedMaterials.clear()
}

/**
 * Create a fresh, per-instance VRM wrapper around a rigged bipedal GLB (Tripo `mixamorig:*`,
 * Meshy `Hips`, UE `pelvis`, Quaternius, etc.).
 *
 * Clones `gltf.scene` with `SkeletonUtils.clone`, clones per-instance material wrappers
 * (sharing geometries and GPU textures with the cached GLTF), and never mutates `gltf.scene`
 * or caches on `gltf.userData`, so multiple avatars sharing one GLB URL each get an independent
 * scene, skeleton, materials, VRMHumanoid, and AnimationMixer.
 *
 * Call `disposeHumanoidVRM(vrm)` on teardown to release the clone's skeletons (GPU bone textures)
 * and instance-owned materials without disturbing cached GLTF resources.
 *
 * Returns null if `gltf` already carries native VRM metadata (`gltf.userData.vrm`) or if
 * `gltf.scene` does not contain a bipedal humanoid skeleton.
 */
export function createHumanoidVRM(gltf: GLTFLike, nameHint?: string): VRM | null {
  if (gltf.userData.vrm) return null

  // Cheap check before cloning: skip static / non-humanoid GLBs without allocating a clone.
  if (!hasHumanoidSkeleton(gltf.scene)) return null

  // Track source materials so teardown can never accidentally dispose a cached material.
  const sharedMaterials = new WeakSet<THREE.Material>()
  gltf.scene.traverse(obj => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of mats) if (mat) sharedMaterials.add(mat)
  })

  const cloned = SkeletonUtils.clone(gltf.scene)
  const scene = cloned instanceof THREE.Group ? cloned : (() => {
    const group = new THREE.Group()
    group.add(cloned)
    return group
  })()

  // Clone material instances so per-avatar material tweaks (envMap, IBL swap) never mutate
  // the cached GLTF's materials; GPU textures and BufferGeometries remain shared.
  const ownedMaterials = new Set<THREE.Material>()
  const cloneMap = new Map<THREE.Material, THREE.Material>()
  const cloneMat = (mat: THREE.Material): THREE.Material => {
    const existing = cloneMap.get(mat)
    if (existing) return existing
    const copy = mat.clone()
    tameHumanoidGLBMaterial(copy)
    cloneMap.set(mat, copy)
    ownedMaterials.add(copy)
    return copy
  }
  scene.traverse(obj => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || !mesh.material) return
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(m => (m ? cloneMat(m) : m))
      : cloneMat(mesh.material)
  })

  const humanBones = collectHumanoidBones(scene)
  if (!hasRequiredBipedBones(humanBones)) {
    for (const mat of ownedMaterials) mat.dispose()
    scene.traverse(obj => {
      const skinned = obj as THREE.SkinnedMesh
      if (skinned.isSkinnedMesh && skinned.skeleton) skinned.skeleton.dispose()
    })
    return null
  }

  // Wrap cloned children in a child group so `scene` stays at identity transform
  // (VRMHumanoidRig attaches normalizedHumanBonesRoot directly under `scene`).
  const contentRoot = new THREE.Group()
  contentRoot.name = '__oasisHumanoidContent'
  while (scene.children.length > 0) {
    contentRoot.add(scene.children[0])
  }
  scene.add(contentRoot)
  scene.updateMatrixWorld(true)

  // 1. Align facing direction so right→left = +X and character faces +Z (VRM 1.0 convention).
  const leftPos = new THREE.Vector3()
  const rightPos = new THREE.Vector3()
  humanBones.leftUpperArm!.node.getWorldPosition(leftPos)
  humanBones.rightUpperArm!.node.getWorldPosition(rightPos)
  const yaw = computeFacingYaw(leftPos, rightPos)
  if (Math.abs(yaw) > 1e-4) {
    contentRoot.rotation.y = yaw
    scene.updateMatrixWorld(true)
  }

  // 2. Normalize A-pose limbs into T-pose BEFORE measuring bounds and constructing VRMHumanoid
  //    so any bent-leg/A-stance adjustment moves foot-weighted vertices before height & floor grounding.
  const posX = new THREE.Vector3(1, 0, 0)
  const negX = new THREE.Vector3(-1, 0, 0)
  const negY = new THREE.Vector3(0, -1, 0)
  alignBoneToward(humanBones.leftUpperArm?.node, humanBones.leftLowerArm?.node, posX)
  alignBoneToward(humanBones.leftLowerArm?.node, humanBones.leftHand?.node, posX)
  alignBoneToward(humanBones.rightUpperArm?.node, humanBones.rightLowerArm?.node, negX)
  alignBoneToward(humanBones.rightLowerArm?.node, humanBones.rightHand?.node, negX)
  alignBoneToward(humanBones.leftUpperLeg?.node, humanBones.leftLowerLeg?.node, negY)
  alignBoneToward(humanBones.leftLowerLeg?.node, humanBones.leftFoot?.node, negY)
  alignBoneToward(humanBones.rightUpperLeg?.node, humanBones.rightLowerLeg?.node, negY)
  alignBoneToward(humanBones.rightLowerLeg?.node, humanBones.rightFoot?.node, negY)

  // 3. Measure the final posed skinned bounds, normalize height to match stock VRM agent bodies (~1.72 m),
  //    honoring optional Avatar Locker height/width proportion hints stamped in node extras,
  //    and seat soles on y = 0 BEFORE constructing VRMHumanoid so normalized bones, stride speed,
  //    hip motion, name tags, and click targets all stay in sync.
  let lockerHeightMult = 1
  let lockerWidthMult = 1
  const readLockerMeta = (obj: THREE.Object3D) => {
    const ud = obj.userData as { oasisLockerHeight?: unknown; oasisLockerWidth?: unknown } | undefined
    if (lockerHeightMult === 1 && typeof ud?.oasisLockerHeight === 'number' && Number.isFinite(ud.oasisLockerHeight)) {
      lockerHeightMult = Math.max(0.75, Math.min(1.35, ud.oasisLockerHeight))
    }
    if (lockerWidthMult === 1 && typeof ud?.oasisLockerWidth === 'number' && Number.isFinite(ud.oasisLockerWidth)) {
      lockerWidthMult = Math.max(0.75, Math.min(1.35, ud.oasisLockerWidth))
    }
  }
  readLockerMeta(scene)
  contentRoot.traverse(readLockerMeta)

  const restBounds = measureRestSkinnedBounds(contentRoot)
  let soleHeights: Map<THREE.Object3D, number> | null = null
  if (restBounds) {
    const desiredHeight = TARGET_HUMANOID_HEIGHT * lockerHeightMult
    const heightScale = Math.max(MIN_HEIGHT_SCALE, Math.min(MAX_HEIGHT_SCALE, desiredHeight / restBounds.height))
    contentRoot.scale.set(
      contentRoot.scale.x * heightScale * lockerWidthMult,
      contentRoot.scale.y * heightScale,
      contentRoot.scale.z * heightScale * lockerWidthMult,
    )
    contentRoot.position.y -= restBounds.minY * heightScale
    scene.updateMatrixWorld(true)

    // Capture foot/toe heights above the grounded sole plane (y = 0) in this final straightened rest pose,
    // so live grounding (feet-on-ground.ts) uses the post-straightening offsets rather than bind-pose offsets.
    const captured = new Map<THREE.Object3D, number>()
    const p = new THREE.Vector3()
    for (const boneName of SOLE_BONE_NAMES) {
      const node = humanBones[boneName]?.node
      if (!node) continue
      node.getWorldPosition(p)
      if (Number.isFinite(p.y)) captured.set(node, p.y)
    }
    if (captured.size > 0) soleHeights = captured
  }

  // 4. Build VRMHumanoid and sanitize normalized bone names:
  //    VRMHumanoidRig names proxies `"Normalized_" + rawBone.name`, which keeps colons
  //    (e.g. "Normalized_mixamorig:Hips"). THREE.PropertyBinding strips/parses colons and
  //    fails to bind tracks, so give every normalized proxy a clean VRM-keyed name.
  const humanoid = new VRMHumanoid(humanBones as VRMHumanBones, { autoUpdateHumanBones: true })
  for (const boneName of Object.keys(humanBones) as VRMHumanBoneName[]) {
    const normNode = humanoid.getNormalizedBoneNode(boneName)
    if (normNode) normNode.name = `Normalized_${boneName}`
  }
  scene.add(humanoid.normalizedHumanBonesRoot)
  scene.updateMatrixWorld(true)

  // 5. Bind ARKit 52 + Oculus viseme morph targets (if present on the cloned GLB meshes)
  //    into a genuine VRMExpressionManager + VRMLookAt so adapted GLBs blink, emote,
  //    lip-sync, and make eye contact just like native VRMs.
  const expressionManager = buildGLBExpressionManager(scene)
  const lookAt = buildGLBLookAt(humanoid, expressionManager)

  const vrm = new VRM({
    scene,
    humanoid,
    ...(expressionManager ? { expressionManager } : {}),
    ...(lookAt ? { lookAt } : {}),
    meta: {
      metaVersion: '1',
      name: nameHint || scene.name || 'GLB Humanoid',
      authors: ['GLB Humanoid'],
      licenseUrl: '',
    },
  })
  cloneResources.set(vrm, { sharedMaterials, ownedMaterials, soleHeights })
  return vrm
}
