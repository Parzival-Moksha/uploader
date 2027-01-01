import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VR_WAND_REACH } from './vr-wand'
import {
  VR_HAND_FINGERTIP_Z,
  VR_HAND_GRIP_OFFSET,
  computeVrHandTargetPose,
  createNeutralHandPoseState,
  stepVrHandPose,
  vrRayLocalStartZ,
  vrSpellGlowColor,
  type FingerName,
  type VrHandPoseInput,
  type VrHandPoseState,
} from './vr-hands-pose'

export const VR_HANDS_MODEL_URL = '/models/vr/oasis-wizard-hands.glb'

export type VrHandSide = 'left' | 'right'

interface HandRigSlot {
  side: VrHandSide
  root: THREE.Group
  bones: Map<string, THREE.Object3D>
  baseQuats: Map<string, THREE.Quaternion>
  currentPose: VrHandPoseState
  targetPose: VrHandPoseState
  glowGroup: THREE.Group
  glowSprite: THREE.Sprite
  glowSpriteMat: THREE.SpriteMaterial
  glowCoreMat: THREE.MeshBasicMaterial
  wandGroup: THREE.Group | null
  wandNibMat: THREE.MeshBasicMaterial | null
  attachedController: THREE.Group | null
}

export interface VrHandFrameUpdate {
  controller: THREE.Group
  ray: THREE.Line
  hand: VrHandSide | null
  visible: boolean
  pose: VrHandPoseInput
  spellId: string | null
  wandColor?: string
}

export interface VrHandsHandle {
  /** Begin lazy loading of the VR hands GLB (called ONLY inside VR session start). */
  start: () => void
  /** Hide and detach hands cleanly on VR session end. */
  stop: () => void
  /** Update poses, fingertip beam start, spell glow, and paint wand every XR frame (zero allocations). */
  update: (updates: readonly VrHandFrameUpdate[], delta: number) => void
  /** Dispose all GPU geometry, materials, and textures on component unmount. */
  dispose: () => void
  /** Diagnostic snapshot for automated verification & tests. */
  snapshot: () => {
    loaded: boolean
    loading: boolean
    failed: boolean
    leftVisible: boolean
    rightVisible: boolean
    leftMode: VrHandPoseState['mode']
    rightMode: VrHandPoseState['mode']
    wandVisible: boolean
  }
}

const FINGER_NAMES: readonly FingerName[] = ['index', 'middle', 'ring', 'pinky']

/** Build a lightweight additive radial-glow canvas texture (64x64) for the fingertip spell spark. */
function createSpellGlowTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 64
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30)
  g.addColorStop(0, 'rgba(255, 250, 225, 1.0)')
  g.addColorStop(0.28, 'rgba(255, 210, 120, 0.85)')
  g.addColorStop(0.62, 'rgba(255, 150, 40, 0.30)')
  g.addColorStop(1, 'rgba(255, 120, 20, 0.0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 64, 64)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Build a sleek carved walnut-and-gold Oasis wizard paint wand (~160 tris) whose shaft passes
 * directly through the right hand's curled thumb-index grip cavity `(-0.022, -0.012, -0.020)`
 * and tapers straight to the exact ink tip at `(0, 0, -VR_WAND_REACH)`.
 */
function createWizardWandMesh(): { group: THREE.Group; nibMat: THREE.MeshBasicMaterial } {
  const group = new THREE.Group()
  group.name = 'Oasis VR paint wand'
  group.visible = false

  // Anchor the wand along the exact line from the curled grip center through to (0, 0, -VR_WAND_REACH).
  const tipPos = new THREE.Vector3(0, 0, -VR_WAND_REACH)
  const gripPos = new THREE.Vector3(-0.022, -0.012, -0.020)
  const dir = tipPos.clone().sub(gripPos).normalize()
  const pommelBack = 0.080 // 8 cm behind grip center (sits neatly across the palm heel)
  const distGripToTip = tipPos.distanceTo(gripPos)
  const totalLen = pommelBack + distGripToTip
  const pommelPos = gripPos.clone().addScaledVector(dir, -pommelBack)

  // Local sub-group aligned so local -Z runs from pommel -> grip -> tipPos!
  const axisGroup = new THREE.Group()
  axisGroup.position.copy(pommelPos)
  axisGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir)
  group.add(axisGroup)

  const woodMat = new THREE.MeshStandardMaterial({
    color: '#4c2f1f',
    emissive: new THREE.Color('#2c1a10'),
    emissiveIntensity: 0.40,
    roughness: 0.50,
    metalness: 0.05,
  })
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#e0ad4f',
    emissive: new THREE.Color('#b88228'),
    emissiveIntensity: 0.36,
    roughness: 0.30,
    metalness: 0.68,
  })
  const nibMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    toneMapped: false,
  })

  const nibLen = 0.020
  const shaftLen = Math.max(0.10, totalLen - nibLen)

  // Tapered carved hardwood wand shaft along local -Z
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0032, 0.0078, shaftLen, 10, 1), woodMat)
  shaft.rotation.x = -Math.PI / 2
  shaft.position.set(0, 0, -shaftLen * 0.5)
  shaft.raycast = () => {}
  axisGroup.add(shaft)

  // Forged antique-gold grip collar sitting right between thumb & index finger
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.0090, 0.0094, 0.018, 12, 1), goldMat)
  collar.rotation.x = -Math.PI / 2
  collar.position.set(0, 0, -(pommelBack + 0.012))
  collar.raycast = () => {}
  axisGroup.add(collar)

  // Antique-gold pommel cap at the palm heel
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.0090, 10, 8), goldMat)
  pommel.position.set(0, 0, 0)
  pommel.raycast = () => {}
  axisGroup.add(pommel)

  // Gold brush ferrule just behind the glowing arcane nib
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0046, 0.0040, 0.024, 10, 1), goldMat)
  ferrule.rotation.x = -Math.PI / 2
  ferrule.position.set(0, 0, -(shaftLen - 0.008))
  ferrule.raycast = () => {}
  axisGroup.add(ferrule)

  // Glowing arcane nib cone ending right at tipPos = (0, 0, -VR_WAND_REACH)
  const nib = new THREE.Mesh(new THREE.ConeGeometry(0.0052, nibLen, 10), nibMat)
  nib.rotation.x = -Math.PI / 2
  nib.position.set(0, 0, -(totalLen - nibLen * 0.5))
  nib.raycast = () => {}
  axisGroup.add(nib)

  return { group, nibMat }
}

/** Strip Three.js GLTFLoader duplicate-node suffixes (`_1`, `.001`) so left & right hands share one bone map. */
export function normalizeVrHandBoneName(rawName: string): string {
  return rawName.replace(/(?:[._]\d+)+$/, '')
}

/**
 * Update the visible ray Line's start vertex in-place so the beam emerges directly from the
 * live index fingertip in every pose while `ray.scale.z` and the far aim point `(0, 0, -scale.z)`
 * stay completely unchanged.
 */
export function applyRayFingerStart(
  ray: THREE.Line,
  fingerStartMeters: number,
  tipX = 0,
  tipY = 0,
): void {
  const posAttr = ray.geometry.getAttribute('position') as THREE.BufferAttribute | undefined
  if (!posAttr || posAttr.count < 2) return
  const targetX = fingerStartMeters > 0 ? tipX : 0
  const targetY = fingerStartMeters > 0 ? tipY : 0
  const targetZ = fingerStartMeters > 0 ? vrRayLocalStartZ(ray.scale.z, fingerStartMeters) : 0
  if (
    Math.abs(posAttr.getX(0) - targetX) > 1e-4
    || Math.abs(posAttr.getY(0) - targetY) > 1e-4
    || Math.abs(posAttr.getZ(0) - targetZ) > 1e-4
  ) {
    posAttr.setXYZ(0, targetX, targetY, targetZ)
    posAttr.needsUpdate = true
  }
}

export function createVrHands(): VrHandsHandle {
  let loaded = false
  let loading = false
  let failed = false
  let disposed = false
  let active = false
  let gltfRoot: THREE.Object3D | null = null
  let glowTexture: THREE.CanvasTexture | null = null

  const slots: Record<VrHandSide, HandRigSlot | null> = { left: null, right: null }

  // Pre-allocated scratch math objects (zero GC pressure inside XR useFrame!)
  const tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ')
  const tmpQuat = new THREE.Quaternion()
  const tmpVec = new THREE.Vector3()
  const tmpTargetPose = createNeutralHandPoseState()

  function buildSlot(side: VrHandSide, handNode: THREE.Object3D): HandRigSlot {
    const root = new THREE.Group()
    root.name = `Oasis VR hand (${side})`
    root.visible = false

    const off = VR_HAND_GRIP_OFFSET[side]
    handNode.position.set(off[0], off[1], off[2])
    root.add(handNode)

    const bones = new Map<string, THREE.Object3D>()
    const baseQuats = new Map<string, THREE.Quaternion>()
    handNode.traverse(obj => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh
        mesh.raycast = () => {}
        mesh.castShadow = false
        mesh.receiveShadow = false
        mesh.frustumCulled = false
        // Give the wizard glove materials a gentle ambient lift so midnight leather, gold Keyhole
        // emblem, stitching, and cuff bands remain crisp at 30 cm even in dark night/dusk skies!
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) {
          if (!m || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) continue
          const std = m as THREE.MeshStandardMaterial
          if (std.name === 'OasisWizardGloveMat' && std.map) {
            std.emissive.set('#ffffff')
            std.emissiveMap = std.map
            std.emissiveIntensity = 0.58
          } else if (std.name === 'OasisForgedGoldMat') {
            std.emissive.set('#c48a2c')
            std.emissiveIntensity = 0.42
            std.metalness = 0.62
            std.roughness = 0.30
          } else if (std.name === 'OasisGauntletLeatherMat') {
            std.emissive.set('#263250')
            std.emissiveIntensity = 0.52
          } else if (std.name === 'OasisWizardSleeveMat') {
            std.emissive.set('#162038')
            std.emissiveIntensity = 0.44
          }
        }
      }
      const cleanName = normalizeVrHandBoneName(obj.name)
      if (cleanName && !bones.has(cleanName)) {
        bones.set(cleanName, obj)
        baseQuats.set(cleanName, obj.quaternion.clone())
      }
    })

    // Lightweight spell-cast fingertip glow: camera-facing additive halo sprite + bright inner ember core
    if (!glowTexture) glowTexture = createSpellGlowTexture()
    const glowGroup = new THREE.Group()
    glowGroup.name = `Oasis VR spell glow (${side})`
    glowGroup.visible = false

    const glowSpriteMat = new THREE.SpriteMaterial({
      color: '#ff9b26',
      map: glowTexture,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const glowSprite = new THREE.Sprite(glowSpriteMat)
    glowSprite.raycast = () => {}
    glowGroup.add(glowSprite)

    const glowCoreMat = new THREE.MeshBasicMaterial({
      color: '#fff3c4',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })
    const glowCore = new THREE.Mesh(new THREE.SphereGeometry(0.011, 10, 8), glowCoreMat)
    glowCore.raycast = () => {}
    glowGroup.add(glowCore)
    root.add(glowGroup)

    // Paint wand visual sits inside the right hand (attached to root so its nib always hits -VR_WAND_REACH)
    let wandGroup: THREE.Group | null = null
    let wandNibMat: THREE.MeshBasicMaterial | null = null
    if (side === 'right') {
      const wand = createWizardWandMesh()
      wandGroup = wand.group
      wandNibMat = wand.nibMat
      root.add(wandGroup)
    }

    return {
      side,
      root,
      bones,
      baseQuats,
      currentPose: createNeutralHandPoseState(),
      targetPose: createNeutralHandPoseState(),
      glowGroup,
      glowSprite,
      glowSpriteMat,
      glowCoreMat,
      wandGroup,
      wandNibMat,
      attachedController: null,
    }
  }

  function applyPoseToBones(slot: HandRigSlot): void {
    const sign = slot.side === 'right' ? 1 : -1
    const p = slot.currentPose

    // Apply hierarchical finger flexion (-X curls inward toward palm on both left & right hands)
    for (const f of FINGER_NAMES) {
      const ang = p[f]
      const b1 = slot.bones.get(`${f}-finger-phalanx-proximal`)
      const b2 = slot.bones.get(`${f}-finger-phalanx-intermediate`)
      const b3 = slot.bones.get(`${f}-finger-phalanx-distal`)
      if (b1) {
        b1.quaternion.copy(slot.baseQuats.get(`${f}-finger-phalanx-proximal`)!)
        tmpEuler.set(-ang.proximal, 0, 0)
        tmpQuat.setFromEuler(tmpEuler)
        b1.quaternion.multiply(tmpQuat)
      }
      if (b2) {
        b2.quaternion.copy(slot.baseQuats.get(`${f}-finger-phalanx-intermediate`)!)
        tmpEuler.set(-ang.intermediate, 0, 0)
        tmpQuat.setFromEuler(tmpEuler)
        b2.quaternion.multiply(tmpQuat)
      }
      if (b3) {
        b3.quaternion.copy(slot.baseQuats.get(`${f}-finger-phalanx-distal`)!)
        tmpEuler.set(-ang.distal, 0, 0)
        tmpQuat.setFromEuler(tmpEuler)
        b3.quaternion.multiply(tmpQuat)
      }
    }

    // Apply thumb opposition & flexion
    const th = p.thumb
    const bm = slot.bones.get('thumb-metacarpal')
    const bp = slot.bones.get('thumb-phalanx-proximal')
    const bd = slot.bones.get('thumb-phalanx-distal')
    if (bm) {
      bm.quaternion.copy(slot.baseQuats.get('thumb-metacarpal')!)
      tmpEuler.set(-th.metaX, sign * th.metaY, sign * th.metaZ)
      tmpQuat.setFromEuler(tmpEuler)
      bm.quaternion.multiply(tmpQuat)
    }
    if (bp) {
      bp.quaternion.copy(slot.baseQuats.get('thumb-phalanx-proximal')!)
      tmpEuler.set(-th.proximal, 0, 0)
      tmpQuat.setFromEuler(tmpEuler)
      bp.quaternion.multiply(tmpQuat)
    }
    if (bd) {
      bd.quaternion.copy(slot.baseQuats.get('thumb-phalanx-distal')!)
      tmpEuler.set(-th.distal, 0, 0)
      tmpQuat.setFromEuler(tmpEuler)
      bd.quaternion.multiply(tmpQuat)
    }
  }

  function start(): void {
    if (disposed) return
    active = true
    if (loaded || loading) return
    if (typeof window === 'undefined' || !window.location?.origin || window.location.origin === 'null') {
      failed = true
      return
    }
    loading = true
    failed = false
    const loader = new GLTFLoader()
    loader.load(
      VR_HANDS_MODEL_URL,
      gltf => {
        loading = false
        if (disposed) {
          disposeObject3D(gltf.scene)
          return
        }
        gltfRoot = gltf.scene
        const leftNode = gltf.scene.getObjectByName('OasisHand_left')
        const rightNode = gltf.scene.getObjectByName('OasisHand_right')
        if (leftNode) slots.left = buildSlot('left', leftNode)
        if (rightNode) slots.right = buildSlot('right', rightNode)
        loaded = Boolean(slots.left || slots.right)
      },
      undefined,
      () => {
        loading = false
        failed = true
      },
    )
  }

  function stop(): void {
    active = false
    for (const side of ['left', 'right'] as const) {
      const slot = slots[side]
      if (!slot) continue
      slot.root.visible = false
      if (slot.wandGroup) slot.wandGroup.visible = false
      slot.glowGroup.visible = false
      slot.root.removeFromParent()
      slot.attachedController = null
    }
  }

  function update(updates: readonly VrHandFrameUpdate[], delta: number): void {
    if (!active || disposed) return
    let leftSeen = false
    let rightSeen = false

    for (const u of updates) {
      const side = u.hand
      const slot = side ? slots[side] : null
      if (!slot || !loaded) {
        applyRayFingerStart(u.ray, 0)
        continue
      }
      if (side === 'left') leftSeen = true
      else rightSeen = true

      if (slot.attachedController !== u.controller) {
        slot.root.removeFromParent()
        u.controller.add(slot.root)
        slot.attachedController = u.controller
      }
      slot.root.visible = u.visible
      if (!u.visible) {
        if (slot.wandGroup) slot.wandGroup.visible = false
        slot.glowGroup.visible = false
        applyRayFingerStart(u.ray, 0)
        continue
      }

      computeVrHandTargetPose(u.pose, tmpTargetPose)
      stepVrHandPose(slot.currentPose, tmpTargetPose, delta)
      applyPoseToBones(slot)

      // Resolve live index fingertip in controller space so both spell glow and beam start touch the tip in every pose
      const idxTip = slot.bones.get('index-finger-tip')
      let hasLiveTip = false
      let liveTipForward = VR_HAND_FINGERTIP_Z
      if (idxTip) {
        idxTip.updateWorldMatrix(true, false)
        idxTip.getWorldPosition(tmpVec)
        slot.root.worldToLocal(tmpVec)
        if (Number.isFinite(tmpVec.x) && Number.isFinite(tmpVec.y) && Number.isFinite(tmpVec.z)) {
          hasLiveTip = true
          liveTipForward = Math.max(0.02, -tmpVec.z)
        }
      }

      if (hasLiveTip && slot.currentPose.spellGlow > 0.02 && !u.pose.wandEquipped) {
        slot.glowGroup.position.copy(tmpVec)
        const g = slot.currentPose.spellGlow
        const spriteSize = 0.068 + 0.072 * g
        slot.glowSprite.scale.set(spriteSize, spriteSize, 1)
        slot.glowSpriteMat.color.set(vrSpellGlowColor(u.spellId))
        slot.glowSpriteMat.opacity = Math.min(1, 0.45 + 0.55 * g)
        slot.glowCoreMat.opacity = Math.min(1, 0.40 + 0.60 * g)
        slot.glowGroup.visible = true
      } else {
        slot.glowGroup.visible = false
      }

      // Paint wand sits cleanly in the right hand when brush-wand is active
      if (slot.wandGroup && slot.wandNibMat) {
        slot.wandGroup.visible = Boolean(u.pose.wandEquipped)
        if (u.pose.wandEquipped && u.wandColor) {
          slot.wandNibMat.color.set(u.wandColor)
        }
      }

      // Start the visible ray beam directly at the live index fingertip (or wand tip while painting)
      if (u.pose.wandEquipped) {
        applyRayFingerStart(u.ray, VR_WAND_REACH)
      } else if (hasLiveTip) {
        applyRayFingerStart(u.ray, liveTipForward, tmpVec.x, tmpVec.y)
      } else {
        applyRayFingerStart(u.ray, VR_HAND_FINGERTIP_Z)
      }
    }

    if (!leftSeen && slots.left) slots.left.root.visible = false
    if (!rightSeen && slots.right) slots.right.root.visible = false
  }

  function disposeObject3D(obj: THREE.Object3D): void {
    obj.traverse(child => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        mesh.geometry?.dispose()
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) {
          if (!m) continue
          const std = m as THREE.MeshStandardMaterial
          std.map?.dispose()
          std.normalMap?.dispose()
          std.roughnessMap?.dispose()
          std.metalnessMap?.dispose()
          std.aoMap?.dispose()
          m.dispose()
        }
      }
    })
  }

  function dispose(): void {
    disposed = true
    stop()
    for (const side of ['left', 'right'] as const) {
      const slot = slots[side]
      if (!slot) continue
      disposeObject3D(slot.root)
      slots[side] = null
    }
    if (gltfRoot) {
      disposeObject3D(gltfRoot)
      gltfRoot = null
    }
    if (glowTexture) {
      glowTexture.dispose()
      glowTexture = null
    }
    loaded = false
    loading = false
  }

  return {
    start,
    stop,
    update,
    dispose,
    snapshot: () => ({
      loaded,
      loading,
      failed,
      leftVisible: Boolean(slots.left?.root.visible),
      rightVisible: Boolean(slots.right?.root.visible),
      leftMode: slots.left?.currentPose.mode ?? 'rest',
      rightMode: slots.right?.currentPose.mode ?? 'rest',
      wandVisible: Boolean(slots.right?.wandGroup?.visible),
    }),
  }
}
