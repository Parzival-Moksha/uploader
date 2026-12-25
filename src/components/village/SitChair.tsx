'use client'

// The chair under an agent whose rest is to sit on one. The body measures itself in its seated pose (seat-measure.ts,
// from WorldObjects) and leaves the result on its scene; this builds the chair that fits it (chair-mesh.ts) and stands
// it on the ground there. It stays put: the body comes down onto it, it does not slide along under the hips.

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import * as THREE from 'three'
import { useFrameWhen } from '../../lib/use-frame-when'
import { buildChairGeometry, disposeChairGeometry } from '../../lib/village/chair-mesh'
import type { SeatFit } from '../../lib/village/seat-fit'
import { SEAT_NOTICE, type SeatNotice } from '../../lib/village/seat-measure'

const CLOTH = new THREE.MeshStandardMaterial({ color: '#1d5c5a', roughness: 0.86, metalness: 0 })
const WOOD = new THREE.MeshStandardMaterial({ color: '#4a2c1a', roughness: 0.42, metalness: 0.04 })
const BRASS = new THREE.MeshStandardMaterial({ color: '#c79a4b', roughness: 0.28, metalness: 0.9 })
const NO_RAYCAST = () => {}
/** Seconds the chair takes to grow in, just before the body comes down on it. */
const GROW_S = 0.28

/** The seated body's scene, once it has left its measurements there. */
function findSeated(root: THREE.Object3D): THREE.Object3D | null {
  let found: THREE.Object3D | null = null
  root.traverse(object => { if (!found && (object.userData[SEAT_NOTICE] as SeatNotice | undefined)?.seat) found = object })
  return found
}

/** Shown while the chair-sit clips play. Mount it with the body as its key: another body gets another chair. */
export function SitChair({ active, bodyRoot }: { active: boolean; bodyRoot: RefObject<THREE.Object3D | null> }) {
  const group = useRef<THREE.Group>(null)
  const seated = useRef<THREE.Object3D | null>(null)
  const age = useRef(0)
  const [seat, setSeat] = useState<SeatFit | null>(null)
  const chair = useMemo(() => (seat ? buildChairGeometry(seat) : null), [seat])
  useEffect(() => () => { if (chair) disposeChairGeometry(chair) }, [chair])
  useEffect(() => { if (!active) { seated.current = null; age.current = 0 } }, [active])

  useFrameWhen(active, (_, delta) => {
    // Looked for until it is there: the body measures itself once its seated clip has loaded.
    let notice = seated.current?.userData[SEAT_NOTICE] as SeatNotice | undefined
    if (!notice?.seat) {
      seated.current = bodyRoot.current ? findSeated(bodyRoot.current) : null
      notice = seated.current?.userData[SEAT_NOTICE] as SeatNotice | undefined
    }
    if (!notice?.seat) return
    setSeat(notice.seat)
    const stand = group.current
    if (!stand) return
    stand.position.y = notice.lift
    age.current = Math.min(GROW_S, age.current + delta)
    const left = 1 - age.current / GROW_S
    stand.scale.setScalar(Math.max(0.01, 1 - left * left * left))
  })

  if (!active || !chair) return null
  return (
    <group ref={group} name="sit-chair" scale={0.01}>
      <mesh geometry={chair.cloth} material={CLOTH} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={chair.wood} material={WOOD} castShadow receiveShadow raycast={NO_RAYCAST} />
      <mesh geometry={chair.brass} material={BRASS} castShadow receiveShadow raycast={NO_RAYCAST} />
    </group>
  )
}
