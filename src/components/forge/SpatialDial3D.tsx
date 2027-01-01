'use client'
// ░▒▓ A spatial select drawn as a dial (visualStyle 'dial'; Studio, 1 Dec) ▓▒░
// The owner flips captions / pacing / music with E: the select already moves to its next option on a press
// (getNextSpatialWebValue), so this only draws that value: the options on an arc, the chosen one lit, a needle at it.
// Faces its local +z. Cheap: a disc, a rim, one sphere and one label per option, a needle; no per-frame work.

import { Text } from '@react-three/drei'
import { TextLoadGuard } from './TextLoadGuard'
import { useMemo } from 'react'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { dialNeedleAngle, dialOptionSpots } from '@/lib/spatial-dial'

const R = 0.62

export function SpatialDial3D({ object, accent, canClickInteract, runInteraction }: {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  runInteraction: () => void
}) {
  const options = useMemo(() => (object.options || []).map(option => ({ value: option.value, label: option.label })), [object.options])
  const spots = useMemo(() => dialOptionSpots(options, object.value, R * 0.8), [options, object.value])
  const needle = dialNeedleAngle(options, object.value)
  const lit = new THREE.Color(accent)
  return (
    <group
      onClick={(event) => {
        if (!canClickInteract) return
        event.stopPropagation()
        runInteraction()
      }}
    >
      {/* the face and its rim */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[R, R, 0.08, 48]} />
        <meshStandardMaterial color="#101018" metalness={0.6} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0, 0.03]}>
        <torusGeometry args={[R, 0.045, 12, 48]} />
        <meshStandardMaterial color="#3f3f5a" metalness={0.85} roughness={0.25} />
      </mesh>
      {/* the options: the chosen one lit */}
      {spots.map(spot => (
        <group key={spot.value}>
          <mesh position={[spot.x, spot.y, 0.06]}>
            <sphereGeometry args={[0.065, 16, 12]} />
            <meshStandardMaterial color={spot.lit ? lit : '#3a3a48'} emissive={spot.lit ? lit : '#000000'} emissiveIntensity={spot.lit ? 2.2 : 0} />
          </mesh>
          <TextLoadGuard>
            <Text
              position={[spot.x * 1.42, spot.y * 1.42, 0.06]}
              fontSize={0.12}
              anchorX="center"
              anchorY="middle"
              outlineWidth={0.006}
              outlineColor="#05050a"
            >
              {spot.label.toUpperCase()}
              <meshBasicMaterial color={spot.lit ? accent : '#6b6b80'} toneMapped={false} />
            </Text>
          </TextLoadGuard>
        </group>
      ))}
      {/* the needle, pointing at the chosen option */}
      <group position={[0, 0, 0.07]} rotation={[0, 0, -needle]}>
        <mesh position={[0, R * 0.32, 0]}>
          <boxGeometry args={[0.035, R * 0.64, 0.02]} />
          <meshStandardMaterial color={lit} emissive={lit} emissiveIntensity={1.4} />
        </mesh>
      </group>
      <mesh position={[0, 0, 0.08]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.07, 0.07, 0.03, 20]} />
        <meshStandardMaterial color={lit} emissive={lit} emissiveIntensity={0.9} />
      </mesh>
      {/* its name under the face */}
      <TextLoadGuard>
        <Text position={[0, -R - 0.2, 0.02]} fontSize={0.13} anchorX="center" anchorY="middle" outlineWidth={0.006} outlineColor="#05050a">
          {(object.label || '').toUpperCase()}
          <meshBasicMaterial color="#e5e7f5" toneMapped={false} />
        </Text>
      </TextLoadGuard>
    </group>
  )
}
