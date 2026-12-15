'use client'

// The chair under an agent whose rest is to sit on one (sit-chair.ts). It is built here, not loaded, so its
// seat top at scale 1 is the 0.45 m the scale math uses. Height scales from standing hip height; width, depth,
// and backrest height expand from the body's hip/shoulder bone spans and torso height so bulky avatars fit cleanly.
// Local -Z is the back: village VRMs (after VRMUtils.rotateVRM0 / VRM 1.0) and adapted GLBs face local +Z.

import { useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { useFrameWhen } from '../../lib/use-frame-when'
import {
  CHAIR_BACK_Z,
  CHAIR_MESH,
  CHAIR_SEAT_TOP,
  chairBackrestMeshTransform,
  chairOnGround,
  chairScaleForBody,
  lockRestHip,
  type ChairBodyMetrics,
} from '../../lib/village/sit-chair'

const HIPS = /(^|[^a-z])(hips|pelvis|hip)$/i
const LEFT_UPPER_LEG = /(left|l_?)(up|upper)?_?leg|j_bip_l_upperleg/i
const RIGHT_UPPER_LEG = /(right|r_?)(up|upper)?_?leg|j_bip_r_upperleg/i
const LEFT_UPPER_ARM = /(left|l_?)(upper)?_?arm|j_bip_l_upperarm/i
const RIGHT_UPPER_ARM = /(right|r_?)(upper)?_?arm|j_bip_r_upperarm/i
const HEAD = /(^|[^a-z])head$/i

function findBone(root: THREE.Object3D, pattern: RegExp): THREE.Object3D | null {
  let best: THREE.Object3D | null = null
  let bestLen = Infinity
  root.traverse(object => {
    if (!(object as THREE.Bone).isBone) return
    const name = object.name.replace(/^normalized_/i, '')
    if (!pattern.test(name)) return
    if (name.length < bestLen) {
      best = object
      bestLen = name.length
    }
  })
  return best
}

function findCachedChairFit(root: THREE.Object3D): ChairBodyMetrics | null {
  let found: ChairBodyMetrics | null = null
  root.traverse(object => {
    if (found) return
    const fit = object.userData?.oasisChairFit as ChairBodyMetrics | undefined
    if (fit && Number.isFinite(fit.restHipY) && fit.restHipY > 0.05) {
      found = fit
    }
  })
  return found
}

const WOOD = new THREE.MeshStandardMaterial({ color: '#6b4328', roughness: 0.72, metalness: 0.02 })
const WOOD_DARK = new THREE.MeshStandardMaterial({ color: '#4e2f1c', roughness: 0.8, metalness: 0.02 })

const seatGeo = new THREE.BoxGeometry(CHAIR_MESH.seatW, CHAIR_MESH.seatT, CHAIR_MESH.seatD)
const backGeo = new THREE.BoxGeometry(CHAIR_MESH.seatW, CHAIR_MESH.backH, CHAIR_MESH.backT)
const legGeo = new THREE.BoxGeometry(CHAIR_MESH.leg, CHAIR_SEAT_TOP - CHAIR_MESH.seatT, CHAIR_MESH.leg)

const SEAT_Y = CHAIR_SEAT_TOP - CHAIR_MESH.seatT / 2
const BACK_Y = CHAIR_SEAT_TOP + CHAIR_MESH.backH / 2
const LEG_Y = (CHAIR_SEAT_TOP - CHAIR_MESH.seatT) / 2
const LEG_X = CHAIR_MESH.seatW / 2 - CHAIR_MESH.leg / 2 - 0.02
const LEG_Z = CHAIR_MESH.seatD / 2 - CHAIR_MESH.leg / 2 - 0.02

const NO_RAYCAST = () => {}

/** Shown while the chair-sit clips play. Hidden, and not measured, the rest of the time. `bodyKey` is the avatar:
 *  a new body throws away the previous metrics, so a tall or wide measure cannot stay on a different avatar. */
export function SitChair({ active, bodyKey, bodyRoot }: { active: boolean; bodyKey: string; bodyRoot: RefObject<THREE.Object3D | null> }) {
  const group = useRef<THREE.Group>(null)
  const backrest = useRef<THREE.Mesh>(null)
  const restHip = useRef<number | null>(null)
  const hipBody = useRef<string | null>(null)
  const cachedMetrics = useRef<{ body: string; metrics: ChairBodyMetrics } | null>(null)
  const scratch = useRef(new THREE.Vector3())
  const scratchA = useRef(new THREE.Vector3())
  const scratchB = useRef(new THREE.Vector3())

  useFrameWhen(active, () => {
    const root = bodyRoot.current
    const chair = group.current
    if (!root || !chair) return
    const hips = findBone(root, HIPS)
    if (!hips) {
      chair.visible = false
      return
    }
    root.worldToLocal(hips.getWorldPosition(scratch.current))
    const next = lockRestHip(restHip.current, scratch.current.y, bodyKey, hipBody.current)
    restHip.current = next.hip
    hipBody.current = next.body

    // Prefer standing rest-pose metrics captured at VRM/GLB load time (WorldObjects.tsx),
    // falling back to live pose-invariant bone spans if not attached.
    let metrics: ChairBodyMetrics | null = cachedMetrics.current?.body === bodyKey ? cachedMetrics.current.metrics : null
    if (!metrics) {
      const fromUserData = findCachedChairFit(root)
      if (fromUserData) {
        metrics = fromUserData
      } else {
        const lUpLeg = findBone(root, LEFT_UPPER_LEG)
        const rUpLeg = findBone(root, RIGHT_UPPER_LEG)
        const lUpArm = findBone(root, LEFT_UPPER_ARM)
        const rUpArm = findBone(root, RIGHT_UPPER_ARM)
        const headBone = findBone(root, HEAD)
        const hipSpan = lUpLeg && rUpLeg
          ? lUpLeg.getWorldPosition(scratchA.current).distanceTo(rUpLeg.getWorldPosition(scratchB.current))
          : 0
        const shoulderSpan = lUpArm && rUpArm
          ? lUpArm.getWorldPosition(scratchA.current).distanceTo(rUpArm.getWorldPosition(scratchB.current))
          : 0
        const torsoHeight = headBone
          ? Math.max(0, root.worldToLocal(headBone.getWorldPosition(scratchA.current)).y - scratch.current.y)
          : 0
        metrics = { restHipY: next.hip ?? 0, hipSpan, shoulderSpan, torsoHeight }
      }
      if (metrics.restHipY > 0.05) {
        cachedMetrics.current = { body: bodyKey, metrics }
      }
    }

    const effectiveRestHip = Math.max(metrics.restHipY, next.hip ?? 0)
    const scale = chairScaleForBody({ ...metrics, restHipY: effectiveRestHip })
    const back = chairBackrestMeshTransform(scale.backHeightRatio)
    const place = chairOnGround(scratch.current, scale)
    chair.position.set(place.x, place.y, place.z)
    chair.scale.set(scale.x, scale.y, scale.z)
    if (backrest.current) {
      backrest.current.scale.set(1, back.scaleY, 1)
      backrest.current.position.set(0, back.y, CHAIR_BACK_Z)
    }
    chair.visible = true
  })

  if (!active) return null
  return (
    <group ref={group} name="sit-chair" visible={false}>
      <mesh geometry={seatGeo} material={WOOD} position={[0, SEAT_Y, 0]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh ref={backrest} geometry={backGeo} material={WOOD_DARK} position={[0, BACK_Y, CHAIR_BACK_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={legGeo} material={WOOD_DARK} position={[-LEG_X, LEG_Y, -LEG_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={legGeo} material={WOOD_DARK} position={[LEG_X, LEG_Y, -LEG_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={legGeo} material={WOOD_DARK} position={[-LEG_X, LEG_Y, LEG_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={legGeo} material={WOOD_DARK} position={[LEG_X, LEG_Y, LEG_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
    </group>
  )
}
