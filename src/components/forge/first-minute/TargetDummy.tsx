'use client'
// ░▒▓ THE TARGET — a straw dummy for the first minute (prototype, behind Battlemage's switch) ▓▒░
// Anorak, 29 Nov: a newcomer lands on empty floor with the nearest thing 18 m away; option A ("land holding a bolt")
// needs something in front of them that means a hit. This draws Battlemage's dummy (src/lib/first-minute.ts: where it
// stands, its hits, its fall) as a thing you see: a straw dummy on a post that bursts and reels on a hit, shows the
// hit count big above it, falls on the third hit and stands up again. Cheap on a phone: a dozen primitives, flat
// materials, no textures, one instanced burst, and per-frame work only while something moves.
// Its size follows the dummy's hit sphere (centre height, radius), so what you see is what a bolt hits.

import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Billboard, Text } from '@react-three/drei'
import * as THREE from 'three'
import {
  DUMMY_CENTER_HEIGHT_M,
  DUMMY_DOWN_MS,
  DUMMY_RADIUS_M,
  getFirstMinuteState,
  subscribeFirstMinute,
  type FirstMinuteState,
} from '@/lib/first-minute'
import { dummyPose, hitCountFor } from './target-dummy-motion'

// The hit count must work even when the external Unicode font resolver is unavailable.
const HIT_FONT = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/fonts/inter-latin-700.woff`
const HIT_GLYPHS = '0123hits'

/** Fill the same Troika font and glyph cache that the visible hit counter will use. */
export function TargetDummyFontWarmup() {
  return (
    <Suspense fallback={null}>
      <Text visible={false} font={HIT_FONT} characters={HIT_GLYPHS}>{''}</Text>
    </Suspense>
  )
}

const BURST_COUNT = 18
const BURST_MS = 700

const STRAW = '#d9b45b'
const BURLAP = '#b08a55'
const WOOD = '#5b3a1e'
const RING = '#e23c2b'

function useFirstMinuteDummy(): FirstMinuteState['dummy'] {
  const [dummy, setDummy] = useState(() => getFirstMinuteState().dummy)
  useEffect(() => subscribeFirstMinute(() => setDummy(getFirstMinuteState().dummy)), [])
  return dummy
}

/** Nothing until the switch is on and the newcomer has landed (Battlemage's FirstMinuteLayer places the dummy). */
export function TargetDummy() {
  const dummy = useFirstMinuteDummy()
  if (!dummy) return null
  return <DummyBody position={dummy.position} yaw={dummy.yaw} lastHitAt={dummy.lastHitAt} downAt={dummy.downAt} count={hitCountFor(dummy, 0)} />
}

function DummyBody({ position, yaw, lastHitAt, downAt, count }: { position: [number, number, number]; yaw: number; lastHitAt: number; downAt: number | null; count: number }) {
  const root = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const burst = useRef<THREE.InstancedMesh>(null)
  const flash = useRef<THREE.MeshStandardMaterial>(null)
  const temp = useMemo(() => new THREE.Object3D(), [])
  // One random direction per straw bit, chosen once.
  const directions = useMemo(() => Array.from({ length: BURST_COUNT }, (_, i) => {
    const a = (i / BURST_COUNT) * Math.PI * 2 + Math.random() * 0.4
    const up = 0.6 + Math.random() * 0.9
    const out = 1.2 + Math.random() * 1.4
    return new THREE.Vector3(Math.cos(a) * out, up * 2.2, Math.sin(a) * out)
  }), [])

  const scale = DUMMY_RADIUS_M / 0.55
  const torsoY = DUMMY_CENTER_HEIGHT_M

  useFrame(() => {
    const now = Date.now()
    const pose = dummyPose(now, lastHitAt, downAt, DUMMY_DOWN_MS)
    if (body.current) body.current.rotation.x = -pose.tilt
    if (flash.current) flash.current.emissiveIntensity = pose.flash * 1.6
    const mesh = burst.current
    if (mesh) {
      const t = lastHitAt ? (now - lastHitAt) / BURST_MS : 1
      mesh.visible = t >= 0 && t < 1
      if (mesh.visible) {
        for (let i = 0; i < BURST_COUNT; i += 1) {
          const d = directions[i]
          temp.position.set(d.x * t, torsoY + d.y * t - 4.9 * t * t * 0.5, d.z * t)
          temp.rotation.set(t * 9 + i, t * 7, 0)
          const s = (1 - t) * 0.09
          temp.scale.set(s, s * 0.35, s)
          temp.updateMatrix()
          mesh.setMatrixAt(i, temp.matrix)
        }
        mesh.instanceMatrix.needsUpdate = true
      }
    }
  })

  return (
    // Its front (+z, the ring) faces where the newcomer landed (the state's yaw).
    <group ref={root} position={position} rotation={[0, yaw, 0]}>
      {/* the post */}
      <mesh position={[0, 0.8, -0.05]}>
        <cylinderGeometry args={[0.05, 0.06, 1.6, 8]} />
        <meshStandardMaterial color={WOOD} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.02, -0.05]}>
        <cylinderGeometry args={[0.35, 0.4, 0.04, 12]} />
        <meshStandardMaterial color={WOOD} roughness={0.95} />
      </mesh>
      {/* the dummy pivots at its foot when it reels or falls */}
      <group ref={body} position={[0, 0.25, 0]}>
        <group position={[0, -0.25, 0]} scale={scale}>
          {/* torso, a bound sheaf of straw */}
          <mesh position={[0, torsoY / scale, 0]}>
            <cylinderGeometry args={[0.26, 0.3, 0.75, 10]} />
            <meshStandardMaterial ref={flash} color={STRAW} roughness={0.95} emissive="#ffb347" emissiveIntensity={0} />
          </mesh>
          {/* the target ring on its chest, facing the visitor */}
          <mesh position={[0, torsoY / scale + 0.05, 0.29]}>
            <ringGeometry args={[0.1, 0.17, 20]} />
            <meshBasicMaterial color={RING} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, torsoY / scale + 0.05, 0.291]}>
            <circleGeometry args={[0.05, 16]} />
            <meshBasicMaterial color={RING} side={THREE.DoubleSide} />
          </mesh>
          {/* rope bands */}
          {[-0.25, 0.25].map(y => (
            <mesh key={y} position={[0, torsoY / scale + y, 0]}>
              <torusGeometry args={[0.285, 0.018, 6, 16]} />
              <meshStandardMaterial color={WOOD} roughness={0.9} />
            </mesh>
          ))}
          {/* arms, one cross-stick */}
          <mesh position={[0, torsoY / scale + 0.3, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.045, 0.045, 1.05, 8]} />
            <meshStandardMaterial color={STRAW} roughness={0.95} />
          </mesh>
          {/* head, a burlap sack */}
          <mesh position={[0, torsoY / scale + 0.58, 0]}>
            <sphereGeometry args={[0.18, 12, 10]} />
            <meshStandardMaterial color={BURLAP} roughness={1} />
          </mesh>
        </group>
      </group>
      {/* the burst: straw bits flying out on a hit */}
      <instancedMesh ref={burst} args={[undefined, undefined, BURST_COUNT]} visible={false} frustumCulled={false}>
        <boxGeometry args={[1, 1, 1]} />
        <meshBasicMaterial color={STRAW} />
      </instancedMesh>
      {/* the count, big enough to read from where you land */}
      <Suspense fallback={null}>
        <Billboard position={[0, torsoY + 1.25, 0]}>
          <Text font={HIT_FONT} characters={HIT_GLYPHS} fontSize={0.55} anchorX="center" anchorY="middle" outlineWidth={0.035} outlineColor="#1a0f05">
            {String(count)}
            <meshBasicMaterial color={count > 0 ? '#ffe08a' : '#fff4d6'} toneMapped={false} />
          </Text>
          <Text font={HIT_FONT} characters={HIT_GLYPHS} position={[0, -0.42, 0]} fontSize={0.16} anchorX="center" anchorY="middle" outlineWidth={0.012} outlineColor="#1a0f05">
            {count === 1 ? 'hit' : 'hits'}
            <meshBasicMaterial color="#fff4d6" toneMapped={false} />
          </Text>
        </Billboard>
      </Suspense>
    </group>
  )
}
