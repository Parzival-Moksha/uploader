'use client'

/**
 * BorderOfficer3D — Drop-in 3D Customs Officer for "Visa for my mind".
 *
 * Mount anywhere in a Three.js / R3F scene (for example inside Hustler's border booth):
 *   <BorderOfficer3D position={[x, floorY, z]} rotationY={yaw} deskHeight={0.98} />
 *
 * Features:
 * - Uses CC0 /avatars/gallery/LordPiggington.vrm (navy & gold coat, magistrate wig, full morphs).
 * - Automatically grounds soles flush onto y = 0 (zero floating, zero sinking, zero foot sliding).
 * - Drives all three acts smoothly with real 2-bone analytic arm IK:
 *     1. Waiting: weary finger drumming on desk, open-mouth yawn with hand to mouth, wristwatch check.
 *     2. Inspecting: leans on desk and scans approaching visitor slowly up and down with skeptical squint.
 *     3. Stamping: grabs the 3D wooden-and-brass VISA stamp off the ink pad, hoists it overhead, and
 *        SLAMS it flush onto the visa paper on the desk at t = 1.02 s with an APPROVED crimson mark,
 *        golden-crimson ink burst, and heavy wooden-desk thud sound.
 * - Listens automatically for `window` events `'oasis:visa-stamp'` and `'oasis:form-submitted'`, or
 *   explicit `stampTriggeredAt` prop / `window.__oasisBorderOfficer` handle.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import {
  BORDER_OFFICER_AVATAR_URL,
  BORDER_OFFICER_DEFAULTS,
  BORDER_OFFICER_STAMP_IMPACT_S,
  BORDER_OFFICER_STAMP_TOTAL_S,
  BORDER_STAMP_GRIP_HEIGHT_M,
  applyBorderOfficerSampleToVrm,
  defaultBorderOfficerMetrics,
  measureBorderOfficerMetrics,
  sampleBorderOfficerAct,
  type BorderOfficerAct,
  type BorderOfficerLayout,
  type BorderOfficerRigMetrics,
} from '@/lib/forms/border-officer-poses'

export interface BorderOfficer3DProps {
  /** World-space position of the officer's feet on the booth floor. */
  position?: [number, number, number]
  /** Facing Y rotation in radians (0 = faces +Z). */
  rotationY?: number
  /** Optional custom VRM avatar URL (defaults to CC0 LordPiggington.vrm). */
  avatarUrl?: string
  /** Desk surface height above the officer's feet floor (m). Default 0.98. */
  deskHeight?: number
  /** Resting stamp position on the ink pad in officer-local coordinates. */
  stampRestLocal?: [number, number, number]
  /** Target visa paper spot on the desk in officer-local coordinates. */
  stampTargetLocal?: [number, number, number]
  /** Distance (m) at which an approaching visitor triggers Act 2 ('inspecting'). Default 4.5. */
  visitorNearDist?: number
  /** Optional external visitor world position (defaults to live player avatar pose). */
  visitorWorldPos?: [number, number, number] | null
  /** Pre-submitted reload state: shows APPROVED paper cleanly without replaying the slam on mount. */
  stamped?: boolean
  /** Incrementing timestamp/token that fires Act 3 (the big stamp). */
  stampTriggeredAt?: number
  /** Optional forced act override (e.g. for filming or choreographed demo preview). */
  forcedAct?: BorderOfficerAct | null
  /** Optional callback fired at exact stamp impact (t = 1.02 s) so a barrier gate can lift in sync! */
  onStampImpact?: () => void
  /** Optional formId filter so two forms in the same world never stamp each other. */
  formId?: string
  /** Whether to render the desk props (ink pad, visa paper, 3D VISA stamp). Default true. */
  showDeskProps?: boolean
  /** Whether to render the officer's own flat visa paper mesh (set false when the booth renders its own live visa easel). Default true. */
  showVisaPaper?: boolean
}

const SPARK_DIRS: ReadonlyArray<[number, number]> = [
  [1, 0], [0.86, 0.5], [0.5, 0.86], [0, 1],
  [-0.5, 0.86], [-0.86, 0.5], [-1, 0], [-0.86, -0.5],
  [-0.5, -0.86], [0, -1], [0.5, -0.86], [0.86, -0.5],
]

function playBorderStampThud(): void {
  if (typeof window === 'undefined') return
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(145, now)
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.24)
    gain.gain.setValueAtTime(0.5, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.30)
    osc.connect(gain).connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.32)
    setTimeout(() => { void ctx.close().catch(() => {}) }, 450)
  } catch { /* audio autoplay blocked */ }
}

function createVisaPaperTexture(approved: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 384
  const ctx = canvas.getContext('2d')!
  // Warm cream official visa card stock
  ctx.fillStyle = '#f6eedc'
  ctx.fillRect(0, 0, 512, 384)
  ctx.strokeStyle = '#3b2f24'
  ctx.lineWidth = 8
  ctx.strokeRect(14, 14, 484, 356)
  ctx.strokeStyle = '#b45309'
  ctx.lineWidth = 2
  ctx.strokeRect(24, 24, 464, 336)

  ctx.fillStyle = '#1f2937'
  ctx.font = 'bold 30px Georgia, serif'
  ctx.textAlign = 'center'
  ctx.fillText('MIND ENTRY VISA', 256, 72)

  ctx.strokeStyle = '#9ca3af'
  ctx.lineWidth = 2
  for (let y = 115; y <= 245; y += 42) {
    ctx.beginPath()
    ctx.moveTo(48, y)
    ctx.lineTo(464, y)
    ctx.stroke()
  }
  ctx.fillStyle = '#6b7280'
  ctx.font = 'bold 16px sans-serif'
  ctx.textAlign = 'left'
  ctx.fillText('PURPOSE:  [ X ]  I FOLLOWED A LINK', 54, 108)
  ctx.fillText('HUMAN?:   [ X ]  MOSTLY', 54, 150)
  ctx.fillText('OPEN TABS:  487 (SCALE BROKEN)', 54, 192)
  ctx.fillText('DECLARE:  READY FOR THE OASIS', 54, 234)

  if (approved) {
    ctx.save()
    ctx.translate(292, 274)
    ctx.rotate(-0.16)
    ctx.strokeStyle = '#b91c1c'
    ctx.lineWidth = 9
    ctx.strokeRect(-146, -44, 292, 88)
    ctx.lineWidth = 3
    ctx.strokeRect(-138, -36, 276, 72)
    ctx.fillStyle = '#b91c1c'
    ctx.font = '900 44px Impact, Arial Black, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('APPROVED', 0, 2)
    ctx.restore()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** Chunky readable brass wristwatch attached cleanly outside the cuff on the officer's left wrist. */
function buildWristwatchMesh(): THREE.Group {
  const g = new THREE.Group()
  g.name = 'border-officer-wristwatch'
  const strap = new THREE.Mesh(
    new THREE.TorusGeometry(0.064, 0.013, 10, 22),
    new THREE.MeshStandardMaterial({ color: '#3b2414', roughness: 0.72 }),
  )
  strap.rotation.y = Math.PI / 2
  g.add(strap)

  const caseMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.044, 0.044, 0.018, 20),
    new THREE.MeshStandardMaterial({ color: '#d4a348', metalness: 0.88, roughness: 0.20 }),
  )
  caseMesh.position.set(0, 0.066, 0)
  g.add(caseMesh)

  const dial = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.036, 0.006, 20),
    new THREE.MeshStandardMaterial({ color: '#fffbeb', emissive: '#fef3c7', emissiveIntensity: 0.35, roughness: 0.25 }),
  )
  dial.position.set(0, 0.076, 0)
  g.add(dial)

  // Crisp dark clock hands (5 o'clock!)
  const hourHand = new THREE.Mesh(
    new THREE.BoxGeometry(0.006, 0.004, 0.020),
    new THREE.MeshBasicMaterial({ color: '#111827' }),
  )
  hourHand.position.set(0.005, 0.080, 0.006)
  hourHand.rotation.y = 0.6
  g.add(hourHand)

  const minHand = new THREE.Mesh(
    new THREE.BoxGeometry(0.004, 0.004, 0.028),
    new THREE.MeshBasicMaterial({ color: '#111827' }),
  )
  minHand.position.set(-0.004, 0.081, -0.008)
  minHand.rotation.y = -0.35
  g.add(minHand)
  return g
}

const _tmpV = new THREE.Vector3()
const _tmpHandWorld = new THREE.Vector3()
const _tmpRootInv = new THREE.Matrix4()

export function BorderOfficer3D({
  position = [0, 0, 0],
  rotationY = 0,
  avatarUrl = BORDER_OFFICER_AVATAR_URL,
  deskHeight = BORDER_OFFICER_DEFAULTS.deskHeight,
  stampRestLocal = [...BORDER_OFFICER_DEFAULTS.stampRestLocal] as [number, number, number],
  stampTargetLocal = [...BORDER_OFFICER_DEFAULTS.stampTargetLocal] as [number, number, number],
  visitorNearDist = BORDER_OFFICER_DEFAULTS.visitorNearDist,
  visitorWorldPos = null,
  stamped = false,
  stampTriggeredAt = 0,
  forcedAct = null,
  onStampImpact,
  formId,
  showDeskProps = true,
  showVisaPaper = true,
}: BorderOfficer3DProps) {
  const rootRef = useRef<THREE.Group>(null)
  const avatarSlotRef = useRef<THREE.Group>(null)
  const stampPropRef = useRef<THREE.Group>(null)
  const shockRef = useRef<THREE.Mesh>(null)
  const sparksRef = useRef<THREE.Group>(null)

  const vrmRef = useRef<VRM | null>(null)
  const metricsRef = useRef<BorderOfficerRigMetrics>(defaultBorderOfficerMetrics())
  const [visaStamped, setVisaStamped] = useState(stamped)

  useEffect(() => {
    if (stamped) setVisaStamped(true)
  }, [stamped])

  const stateRef = useRef<{
    act: BorderOfficerAct
    actTimeSec: number
    clockSec: number
    stampImpacted: boolean
    lastStampToken: number
    impactCount: number
  }>({
    act: 'waiting',
    actTimeSec: 0,
    clockSec: 0,
    stampImpacted: false,
    lastStampToken: stampTriggeredAt,
    impactCount: 0,
  })

  const onStampImpactRef = useRef(onStampImpact)
  onStampImpactRef.current = onStampImpact

  const visaTexBlank = useMemo(() => (typeof document !== 'undefined' ? createVisaPaperTexture(false) : null), [])
  const visaTexApproved = useMemo(() => (typeof document !== 'undefined' ? createVisaPaperTexture(true) : null), [])
  useEffect(() => () => {
    visaTexBlank?.dispose()
    visaTexApproved?.dispose()
  }, [visaTexBlank, visaTexApproved])

  // Load VRM once per avatarUrl, rotate VRM 0.x to +Z forward, ground soles flush at y = 0, attach wristwatch!
  useEffect(() => {
    let cancelled = false
    const loader = new GLTFLoader()
    loader.register((parser) => new VRMLoaderPlugin(parser))

    loader.load(
      avatarUrl,
      (gltf) => {
        if (cancelled) return
        const vrm = gltf.userData.vrm as VRM | undefined
        if (!vrm) return
        VRMUtils.removeUnnecessaryVertices(gltf.scene)
        VRMUtils.removeUnnecessaryJoints(gltf.scene)
        VRMUtils.rotateVRM0(vrm)

        vrm.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true
            obj.receiveShadow = true
            obj.frustumCulled = false
          }
        })

        // Ground soles flush onto y = 0.000 m (no floating, no sinking!)
        vrm.scene.position.set(0, 0, 0)
        vrm.scene.updateMatrixWorld(true)
        const box = new THREE.Box3().setFromObject(vrm.scene)
        if (Number.isFinite(box.min.y)) {
          vrm.scene.position.y = -box.min.y
        }

        // Attach 3D brass wristwatch onto left wrist/forearm so Act 1 watch-check shows a real watch
        const wristNode = vrm.humanoid.getRawBoneNode('leftHand') ?? vrm.humanoid.getRawBoneNode('leftLowerArm')
        if (wristNode) {
          const watch = buildWristwatchMesh()
          watch.position.set(0, 0, 0)
          wristNode.add(watch)
        }

        metricsRef.current = measureBorderOfficerMetrics(vrm)
        vrmRef.current = vrm
        if (avatarSlotRef.current) {
          avatarSlotRef.current.clear()
          avatarSlotRef.current.add(vrm.scene)
        }
      },
      undefined,
      (err) => {
        console.warn('[BorderOfficer3D] VRM load failed:', avatarUrl, err)
      },
    )

    return () => {
      cancelled = true
      if (avatarSlotRef.current) avatarSlotRef.current.clear()
      if (vrmRef.current) {
        VRMUtils.deepDispose(vrmRef.current.scene)
        vrmRef.current = null
      }
    }
  }, [avatarUrl])

  // Trigger Act 3 (big stamp) from prop change OR standard window form events
  useEffect(() => {
    if (stampTriggeredAt && stampTriggeredAt !== stateRef.current.lastStampToken) {
      stateRef.current.lastStampToken = stampTriggeredAt
      stateRef.current.act = 'stamping'
      stateRef.current.actTimeSec = 0
      stateRef.current.stampImpacted = false
    }
  }, [stampTriggeredAt])

  useEffect(() => {
    const triggerStamp = (event?: Event) => {
      const detail = (event as CustomEvent<{ formId?: string }> | undefined)?.detail
      if (formId && detail?.formId && detail.formId !== formId) return
      stateRef.current.act = 'stamping'
      stateRef.current.actTimeSec = 0
      stateRef.current.stampImpacted = false
    }
    window.addEventListener('oasis:form-stamped', triggerStamp)
    window.addEventListener('oasis:visa-stamped', triggerStamp)
    window.addEventListener('oasis:visa-stamp', triggerStamp)
    window.addEventListener('oasis:form-submitted', triggerStamp)

    // Debug/choreography hook for preview & verification scripts
    ;(window as unknown as { __oasisBorderOfficer?: unknown }).__oasisBorderOfficer = {
      setAct: (act: BorderOfficerAct, timeSec = 0) => {
        stateRef.current.act = act
        stateRef.current.actTimeSec = timeSec
        if (act === 'stamping') stateRef.current.stampImpacted = false
      },
      triggerStamp,
      resetPaper: () => setVisaStamped(false),
      snapshot: () => {
        const vrm = vrmRef.current
        const root = rootRef.current
        let feet: { left: number[]; right: number[] } | null = null
        let hands: { left: number[]; right: number[] } | null = null
        if (vrm && root) {
          root.updateMatrixWorld(true)
          const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
          const posOf = (b: Parameters<typeof vrm.humanoid.getRawBoneNode>[0]) => {
            const n = vrm.humanoid.getRawBoneNode(b)
            if (!n) return [0, 0, 0]
            const p = new THREE.Vector3()
            n.getWorldPosition(p).applyMatrix4(inv)
            return [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)]
          }
          feet = { left: posOf('leftFoot'), right: posOf('rightFoot') }
          hands = { left: posOf('leftHand'), right: posOf('rightHand') }
        }
        return {
          loaded: Boolean(vrm),
          act: stateRef.current.act,
          actTimeSec: +stateRef.current.actTimeSec.toFixed(3),
          impactCount: stateRef.current.impactCount,
          feet,
          hands,
        }
      },
    }

    return () => {
      window.removeEventListener('oasis:form-stamped', triggerStamp)
      window.removeEventListener('oasis:visa-stamped', triggerStamp)
      window.removeEventListener('oasis:visa-stamp', triggerStamp)
      window.removeEventListener('oasis:form-submitted', triggerStamp)
      delete (window as unknown as { __oasisBorderOfficer?: unknown }).__oasisBorderOfficer
    }
  }, [])

  const layoutObj = useMemo<BorderOfficerLayout>(
    () => ({ deskHeight, stampRestLocal, stampTargetLocal, visitorNearDist }),
    [deskHeight, stampRestLocal, stampTargetLocal, visitorNearDist],
  )

  useFrame((_, rawDelta) => {
    const vrm = vrmRef.current
    const root = rootRef.current
    if (!vrm || !root) return

    const dt = Math.min(rawDelta, 0.05)
    const st = stateRef.current
    st.clockSec += dt
    st.actTimeSec += dt

    // Compute visitor position in officer-local coordinates (+Z forward, +X left)
    let visitorLocal: [number, number, number] | null = null
    let visitorDist = Infinity
    const vWorld = visitorWorldPos ?? getPlayerAvatarPose()?.position ?? null
    if (vWorld) {
      root.updateMatrixWorld(true)
      _tmpRootInv.copy(root.matrixWorld).invert()
      _tmpV.set(vWorld[0], vWorld[1], vWorld[2]).applyMatrix4(_tmpRootInv)
      visitorDist = Math.hypot(_tmpV.x, _tmpV.z)
      visitorLocal = [_tmpV.x, _tmpV.y, _tmpV.z]
    }

    // State transitions: an active 'stamping' slam always finishes cleanly before yielding to forcedAct/idle!
    if (st.act === 'stamping') {
      if (st.actTimeSec >= BORDER_OFFICER_STAMP_TOTAL_S) {
        st.act = forcedAct ?? (visitorDist <= visitorNearDist ? 'inspecting' : 'waiting')
        st.actTimeSec = 0
      }
    } else if (forcedAct) {
      if (st.act !== forcedAct) {
        st.act = forcedAct
        st.actTimeSec = 0
        if (forcedAct === 'stamping') st.stampImpacted = false
      }
    } else {
      const wantAct: BorderOfficerAct = visitorDist <= visitorNearDist ? 'inspecting' : 'waiting'
      if (st.act !== wantAct) {
        st.act = wantAct
        st.actTimeSec = 0
      }
    }

    const sample = sampleBorderOfficerAct({
      act: st.act,
      actTimeSec: st.actTimeSec,
      layout: layoutObj,
      metrics: metricsRef.current,
      visitorLocalPos: visitorLocal,
    })

    applyBorderOfficerSampleToVrm(vrm, sample, metricsRef.current, st.clockSec)
    vrm.update(dt)

    // Fire exact stamp impact FX & sound at t = 1.02 s!
    if (st.act === 'stamping' && st.actTimeSec >= BORDER_OFFICER_STAMP_IMPACT_S && !st.stampImpacted) {
      st.stampImpacted = true
      st.impactCount += 1
      setVisaStamped(true)
      playBorderStampThud()
      onStampImpactRef.current?.()
    }

    // Position the 3D heavy wooden-and-brass VISA stamp:
    // Either gripped flush in the officer's right hand (Act 3, 0.32..2.04 s) OR resting on the desk ink pad!
    if (stampPropRef.current) {
      if (sample.stampAttachedToHand) {
        const rHand = vrm.humanoid.getRawBoneNode('rightHand')
        if (rHand) {
          root.updateMatrixWorld(true)
          _tmpRootInv.copy(root.matrixWorld).invert()
          rHand.getWorldPosition(_tmpHandWorld).applyMatrix4(_tmpRootInv)
          // Clamp bottom brass face cleanly at deskHeight so the stamp never clips through the counter!
          const stampBottomY = Math.max(deskHeight, _tmpHandWorld.y - BORDER_STAMP_GRIP_HEIGHT_M)
          stampPropRef.current.position.set(_tmpHandWorld.x, stampBottomY, _tmpHandWorld.z)
          stampPropRef.current.rotation.set(0, 0, 0)
        }
      } else {
        stampPropRef.current.position.set(stampRestLocal[0], stampRestLocal[1] + 0.014, stampRestLocal[2])
        stampPropRef.current.rotation.set(0, 0, 0)
      }
    }

    // Ink burst shockwave + spark crystals right on the visa document at impact!
    const impEl = sample.stampImpactElapsed
    if (shockRef.current && sparksRef.current) {
      if (impEl >= 0 && impEl < 0.60) {
        const u = impEl / 0.60
        shockRef.current.visible = true
        shockRef.current.scale.setScalar(0.18 + u * 1.45)
        const mat = shockRef.current.material as THREE.MeshBasicMaterial
        mat.opacity = Math.max(0, (1 - u) * 0.92)

        sparksRef.current.visible = true
        sparksRef.current.children.forEach((child, idx) => {
          const [dx, dz] = SPARK_DIRS[idx % SPARK_DIRS.length]
          const rad = 0.05 + u * 0.38
          child.position.set(dx * rad, 0.02 + Math.sin(u * Math.PI) * 0.16, dz * rad)
          child.scale.setScalar(Math.max(0.01, (1 - u) * 1.1))
        })
      } else {
        shockRef.current.visible = false
        sparksRef.current.visible = false
      }
    }
  })

  return (
    <group ref={rootRef} name="border-officer-root" position={position} rotation={[0, rotationY, 0]}>
      {/* Grounded VRM avatar slot */}
      <group ref={avatarSlotRef} name="border-officer-avatar" />

      {showDeskProps && (
        <group name="border-officer-desk-props">
          {/* Crimson Ink Pad under the stamp's rest spot */}
          <group position={[stampRestLocal[0], stampRestLocal[1], stampRestLocal[2]]}>
            <mesh position={[0, 0.008, 0]} castShadow receiveShadow>
              <boxGeometry args={[0.13, 0.016, 0.10]} />
              <meshStandardMaterial color="#1f2937" metalness={0.55} roughness={0.35} />
            </mesh>
            <mesh position={[0, 0.017, 0]}>
              <boxGeometry args={[0.11, 0.004, 0.08]} />
              <meshStandardMaterial color="#991b1b" roughness={0.85} />
            </mesh>
          </group>

          {/* Official Mind Entry Visa document on the counter */}
          {showVisaPaper && visaTexBlank && visaTexApproved && (
            <mesh
              position={[stampTargetLocal[0], stampTargetLocal[1] + 0.004, stampTargetLocal[2]]}
              rotation={[-Math.PI / 2, 0, 0.04]}
              receiveShadow
            >
              <planeGeometry args={[0.30, 0.22]} />
              <meshStandardMaterial
                map={visaStamped ? visaTexApproved : visaTexBlank}
                roughness={0.78}
              />
            </mesh>
          )}

          {/* Heavy 3D Wooden-and-Brass VISA Stamp (chunky & unmistakable in film, origin at bottom rubber face y = 0!) */}
          <group
            ref={stampPropRef}
            name="border-officer-stamp"
            position={[stampRestLocal[0], stampRestLocal[1] + 0.014, stampRestLocal[2]]}
          >
            {/* Crimson rubber plate */}
            <mesh position={[0, 0.008, 0]} castShadow>
              <boxGeometry args={[0.125, 0.016, 0.090]} />
              <meshStandardMaterial color="#991b1b" roughness={0.68} />
            </mesh>
            {/* Forged brass base collar */}
            <mesh position={[0, 0.028, 0]} castShadow>
              <boxGeometry args={[0.135, 0.028, 0.098]} />
              <meshStandardMaterial color="#d4a348" metalness={0.88} roughness={0.20} />
            </mesh>
            {/* Turned walnut stem */}
            <mesh position={[0, 0.084, 0]} castShadow>
              <cylinderGeometry args={[0.020, 0.032, 0.088, 16]} />
              <meshStandardMaterial color="#4a2810" roughness={0.46} metalness={0.1} />
            </mesh>
            {/* Big brass-ringed walnut grip knob (centered at y = BORDER_STAMP_GRIP_HEIGHT_M = 0.135 m!) */}
            <mesh position={[0, BORDER_STAMP_GRIP_HEIGHT_M, 0]} castShadow>
              <sphereGeometry args={[0.040, 16, 14]} />
              <meshStandardMaterial color="#5c3214" roughness={0.40} metalness={0.12} />
            </mesh>
            <mesh position={[0, BORDER_STAMP_GRIP_HEIGHT_M - 0.022, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.027, 0.005, 8, 18]} />
              <meshStandardMaterial color="#f59e0b" metalness={0.92} roughness={0.18} />
            </mesh>
          </group>

          {/* Impact shockwave ring & ink-gold spark burst on the desk */}
          <mesh
            ref={shockRef}
            visible={false}
            position={[stampTargetLocal[0], stampTargetLocal[1] + 0.012, stampTargetLocal[2]]}
            rotation={[-Math.PI / 2, 0, 0]}
          >
            <ringGeometry args={[0.10, 0.145, 28]} />
            <meshBasicMaterial color="#dc2626" transparent opacity={0.9} side={THREE.DoubleSide} />
          </mesh>
          <group
            ref={sparksRef}
            visible={false}
            position={[stampTargetLocal[0], stampTargetLocal[1] + 0.015, stampTargetLocal[2]]}
          >
            {SPARK_DIRS.map((_, idx) => (
              <mesh key={idx}>
                <octahedronGeometry args={[0.018, 0]} />
                <meshBasicMaterial color={idx % 2 === 0 ? '#ef4444' : '#fde047'} />
              </mesh>
            ))}
          </group>
        </group>
      )}
    </group>
  )
}
