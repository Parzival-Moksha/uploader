'use client'
// Forms v2 (Architect, 13 Dec 2026): a form choice drawn as a floating orb on a pedestal, and the slim plate that shows a
// select's current answer. Both are cheap: a few meshes, one troika label, one bob in a frame loop. The orb is a button
// whose set_value action writes the select (google-form-hall.ts); it is lit while the select holds its value.
// Faces its local +z. The invisible hit box is bigger than the orb so a tap at the screen centre finds it on a phone.

import { Text } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useRef, useState } from 'react'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { useAudioManager } from '@/lib/audio-manager'

const ORB_Y = 1.0

export function isAnswerOrb(object: SpatialWebObject): boolean {
  return object.visualStyle === 'answer-orb' && object.type === 'button'
}

export function isAnswerReadout(object: SpatialWebObject): boolean {
  return object.visualStyle === 'answer-readout' && (object.type === 'select' || object.type === 'multiselect' || object.type === 'output')
}

/** The text a select shows for its value (a string, or a list joined). */
export function answerText(value: SpatialWebObject['value']): string {
  if (Array.isArray(value)) return value.join(', ')
  if (value === null || value === undefined) return ''
  return String(value)
}

export function SpatialAnswerOrb3D({ object, accent, canClickInteract, runInteraction, interactionHint }: {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  runInteraction: () => void
  interactionHint: boolean
}) {
  const targetId = object.action?.targetObjectId
  const target = useOasisStore(s => (targetId ? s.spatialWebObjects.find(entry => entry.id === targetId) : undefined))
  // A checkbox field's orbs are cut gems that toggle on their own; a radio field's are round and the last one wins.
  const isCheckbox = target?.type === 'multiselect'
  const mine = object.action?.value
  const chosen = mine !== undefined && mine !== null && (
    Array.isArray(target?.value)
      ? target.value.map(String).includes(String(mine))
      : answerText(target?.value as SpatialWebObject['value']) === answerText(mine)
  )
  const [hover, setHover] = useState(false)
  const orbRef = useRef<THREE.Mesh>(null)
  const ringRef = useRef<THREE.Mesh>(null)
  const lit = chosen || hover || interactionHint

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (orbRef.current) {
      orbRef.current.position.y = ORB_Y + Math.sin(t * 1.6 + object.position[0]) * 0.05 + (chosen ? 0.12 : 0)
      const s = chosen ? 1.18 : hover ? 1.08 : 1
      orbRef.current.scale.setScalar(THREE.MathUtils.lerp(orbRef.current.scale.x, s, 0.18))
    }
    if (ringRef.current) ringRef.current.rotation.z = t * (chosen ? 1.6 : 0.4)
  })

  const color = new THREE.Color(accent)
  return (
    <group
      onClick={(event) => {
        if (!canClickInteract) return
        event.stopPropagation()
        runInteraction()
      }}
      onPointerOver={() => {
        if (!canClickInteract) return
        setHover(true)
        try { useAudioManager.getState().play('buttonHover') } catch { /* sound is a nicety */ }
      }}
      onPointerOut={() => setHover(false)}
    >
      <mesh position={[0, 0.9, 0]} visible={false}>
        <boxGeometry args={[Math.min(1.5, object.width ?? 1.5), 1.9, 1.2]} />
        <meshBasicMaterial />
      </mesh>
      <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.44, 0.56, 0.5, 32]} />
        <meshStandardMaterial color="#3a2c1b" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, 0.51, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.3, 0.4, 48]} />
        <meshBasicMaterial color={accent} transparent opacity={lit ? 0.95 : 0.45} toneMapped={false} />
      </mesh>
      <mesh ref={ringRef} position={[0, ORB_Y, 0]} rotation={[Math.PI / 2.4, 0, 0]}>
        <torusGeometry args={[0.55, 0.014, 8, 56]} />
        <meshBasicMaterial color={accent} transparent opacity={chosen ? 0.95 : 0.35} toneMapped={false} />
      </mesh>
      <mesh ref={orbRef} position={[0, ORB_Y, 0]} castShadow>
        {isCheckbox ? <octahedronGeometry args={[0.44, 0]} /> : <sphereGeometry args={[0.38, 32, 24]} />}
        <meshStandardMaterial
          color={chosen ? '#ffffff' : color.clone().multiplyScalar(0.6)}
          emissive={color}
          emissiveIntensity={chosen ? 2.6 : hover || interactionHint ? 1.5 : 0.6}
          roughness={0.2}
          metalness={0.1}
        />
      </mesh>
      <Text
        position={[0, 1.72, 0]}
        fontSize={0.17}
        maxWidth={1.5}
        lineHeight={1.15}
        textAlign="center"
        anchorX="center"
        anchorY="bottom"
        outlineWidth={0.012}
        outlineColor="#05050a"
      >
        {object.label}
        <meshBasicMaterial color={chosen ? '#ffffff' : '#e5e7eb'} toneMapped={false} />
      </Text>
    </group>
  )
}

export function SpatialAnswerReadout3D({ object, accent }: { object: SpatialWebObject; accent: string }) {
  const width = object.width ?? 4.2
  const height = object.height ?? 0.5
  const text = answerText(object.value)
  // An output is the question itself: its label is the small "Question 2 of 5" line, its value the big text.
  const isQuestion = object.type === 'output'
  return (
    <group>
      <mesh>
        <boxGeometry args={[width, height, 0.05]} />
        <meshStandardMaterial color="#241b14" metalness={0.3} roughness={0.5} emissive={accent} emissiveIntensity={isQuestion || text ? 0.35 : 0.08} />
      </mesh>
      <mesh position={[0, -height / 2 + 0.03, 0.03]}>
        <boxGeometry args={[width - 0.1, 0.035, 0.02]} />
        <meshBasicMaterial color={accent} toneMapped={false} />
      </mesh>
      {isQuestion ? (
        <Text position={[0, height / 2 - 0.13, 0.04]} fontSize={0.12} anchorX="center" anchorY="middle" letterSpacing={0.12}>
          {object.label.toUpperCase()}
          <meshBasicMaterial color={accent} toneMapped={false} />
        </Text>
      ) : null}
      <Text
        position={[0, isQuestion ? -0.08 : 0, 0.04]}
        fontSize={isQuestion ? (text.length > 60 ? 0.19 : 0.26) : 0.2}
        maxWidth={width - 0.5}
        lineHeight={1.1}
        textAlign="center"
        anchorX="center"
        anchorY="middle"
        outlineWidth={0.008}
        outlineColor="#05050a"
      >
        {text || 'choose below'}
        <meshBasicMaterial color={isQuestion || text ? '#ffffff' : '#7c7a94'} toneMapped={false} />
      </Text>
    </group>
  )
}
