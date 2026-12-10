'use client'

// The chair under an agent whose rest is to sit on one (sit-chair.ts). It is built here, not loaded, so its
// seat top at scale 1 is the 0.45 m the scale math uses. The group is scaled from that body's standing hip
// height. Local +Z is the back: village VRMs face -Z (VRMUtils.rotateVRM0, and VRM 1 already faces -Z).

import { useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { useFrameWhen } from '../../lib/use-frame-when'
import { CHAIR_MESH, CHAIR_SEAT_TOP, chairOnGround, chairScaleForRestHip, lockRestHip } from '../../lib/village/sit-chair'

const HIPS = /(^|[^a-z])(hips|pelvis|hip)$/i

function findHips(root: THREE.Object3D): THREE.Object3D | null {
  let best: THREE.Object3D | null = null
  let bestLen = Infinity
  root.traverse(object => {
    if (!(object as THREE.Bone).isBone) return
    const name = object.name.replace(/^normalized_/i, '')
    if (!HIPS.test(name)) return
    if (name.length < bestLen) {
      best = object
      bestLen = name.length
    }
  })
  return best
}

const WOOD = new THREE.MeshStandardMaterial({ color: '#6b4328', roughness: 0.72, metalness: 0.02 })
const WOOD_DARK = new THREE.MeshStandardMaterial({ color: '#4e2f1c', roughness: 0.8, metalness: 0.02 })

const seatGeo = new THREE.BoxGeometry(CHAIR_MESH.seatW, CHAIR_MESH.seatT, CHAIR_MESH.seatD)
const backGeo = new THREE.BoxGeometry(CHAIR_MESH.seatW, CHAIR_MESH.backH, CHAIR_MESH.backT)
const legGeo = new THREE.BoxGeometry(CHAIR_MESH.leg, CHAIR_SEAT_TOP - CHAIR_MESH.seatT, CHAIR_MESH.leg)

const SEAT_Y = CHAIR_SEAT_TOP - CHAIR_MESH.seatT / 2
const BACK_Y = CHAIR_SEAT_TOP + CHAIR_MESH.backH / 2
const BACK_Z = CHAIR_MESH.seatD / 2 - CHAIR_MESH.backT / 2
const LEG_Y = (CHAIR_SEAT_TOP - CHAIR_MESH.seatT) / 2
const LEG_X = CHAIR_MESH.seatW / 2 - CHAIR_MESH.leg / 2 - 0.02
const LEG_Z = CHAIR_MESH.seatD / 2 - CHAIR_MESH.leg / 2 - 0.02

const NO_RAYCAST = () => {}

/** Shown while the chair-sit clips play. Hidden, and not measured, the rest of the time. `bodyKey` is the avatar:
 *  a new body throws away the previous hip, so a tall measure cannot stay on a shorter one. */
export function SitChair({ active, bodyKey, bodyRoot }: { active: boolean; bodyKey: string; bodyRoot: RefObject<THREE.Object3D | null> }) {
  const group = useRef<THREE.Group>(null)
  const restHip = useRef<number | null>(null)
  const hipBody = useRef<string | null>(null)
  const scratch = useRef(new THREE.Vector3())

  useFrameWhen(active, () => {
    const root = bodyRoot.current
    const chair = group.current
    if (!root || !chair) return
    const hips = findHips(root)
    if (!hips) {
      chair.visible = false
      return
    }
    root.worldToLocal(hips.getWorldPosition(scratch.current))
    const next = lockRestHip(restHip.current, scratch.current.y, bodyKey, hipBody.current)
    restHip.current = next.hip
    hipBody.current = next.body
    const scale = chairScaleForRestHip(next.hip ?? 0)
    const place = chairOnGround(scratch.current)
    chair.position.set(place.x, place.y, place.z)
    chair.scale.setScalar(scale)
    chair.visible = true
  })

  if (!active) return null
  return (
    <group ref={group} name="sit-chair" visible={false}>
      <mesh geometry={seatGeo} material={WOOD} position={[0, SEAT_Y, 0]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={backGeo} material={WOOD_DARK} position={[0, BACK_Y, BACK_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={legGeo} material={WOOD_DARK} position={[-LEG_X, LEG_Y, -LEG_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={legGeo} material={WOOD_DARK} position={[LEG_X, LEG_Y, -LEG_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={legGeo} material={WOOD_DARK} position={[-LEG_X, LEG_Y, LEG_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={legGeo} material={WOOD_DARK} position={[LEG_X, LEG_Y, LEG_Z]} castShadow receiveShadow raycast={NO_RAYCAST} />
    </group>
  )
}
