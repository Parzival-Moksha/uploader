'use client'
// ░▒▓ A Studio station's off / on / auto console (visualStyle 'station'; Studio v2, 1 Dec) ▓▒░
// The owner, 11:57: not a wide bar; "a visual cue for when we change it... the entire object to wobble or pulse... an
// entire spell effect kind of thing". Debugger's select turns auto → off → on… with F or a click; this draws a compact
// console at hand height: the three states as big words (the chosen one lit and underlined, readable from 5 m; a detail
// like 'ON · CLEAN' under it), and on every change the console pops and a ring of light sweeps out over the plinth.
// Faces local +z. Per-frame work: the auto breath and, for a second after a change, the effect.

import { Text } from '@react-three/drei'
import { TextLoadGuard } from './TextLoadGuard'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { SpatialWebObject } from '@/lib/spatial-web'
import { autoPulse, stationLook, type StationMode } from '@/lib/studio/station-state'

const WORDS: Array<{ mode: StationMode; text: string; x: number }> = [
  { mode: 'auto', text: 'AUTO', x: -0.62 },
  { mode: 'off', text: 'OFF', x: 0.02 },
  { mode: 'on', text: 'ON', x: 0.6 },
]
const EFFECT_S = 1.1

export function SpatialStation3D({ object, accent, canClickInteract, runInteraction, interactionHint, keyLabel }: {
  object: SpatialWebObject
  accent: string
  canClickInteract: boolean
  runInteraction: () => void
  interactionHint: boolean
  keyLabel: string
}) {
  const look = useMemo(() => stationLook(object.value, object.options || []), [object.value, object.options])
  const lit = useMemo(() => new THREE.Color(accent), [accent])
  const body = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const ringMat = useRef<THREE.MeshBasicMaterial>(null)
  const underline = useRef<THREE.MeshStandardMaterial>(null)
  const changedAt = useRef<number | null>(null)
  const firstValue = useRef(object.value)

  // A change (not the first draw) starts the effect.
  useEffect(() => {
    if (object.value === firstValue.current) return
    firstValue.current = object.value
    changedAt.current = -1
  }, [object.value])

  useFrame(({ clock }) => {
    const now = clock.elapsedTime
    if (changedAt.current === -1) changedAt.current = now
    const since = changedAt.current === null ? Infinity : now - changedAt.current
    const t = since / EFFECT_S
    if (body.current) {
      // the pop: a quick swell and a wobble that settles
      const pop = t < 1 ? 1 + 0.22 * Math.sin(t * Math.PI) * (1 - t) : 1
      body.current.scale.setScalar(pop)
      body.current.rotation.z = t < 1 ? Math.sin(t * Math.PI * 6) * 0.08 * (1 - t) : 0
    }
    if (ring.current && ringMat.current) {
      ring.current.visible = t < 1
      if (t < 1) {
        const r = 0.4 + t * 2.6
        ring.current.scale.set(r, r, 1)
        ringMat.current.opacity = 0.85 * (1 - t)
      }
    }
    if (underline.current) {
      const b = look.mode === 'auto' ? autoPulse(now) : look.mode === 'on' ? 1 : 0.15
      underline.current.emissiveIntensity = 0.3 + b * 2.2
    }
    if (since > EFFECT_S + 0.5 && changedAt.current !== null) changedAt.current = null
  })

  const chosen = WORDS.find(w => w.mode === look.mode) ?? WORDS[0]
  return (
    <group
      onClick={(event) => {
        if (!canClickInteract) return
        event.stopPropagation()
        runInteraction()
      }}
    >
      <group ref={body}>
        {/* the console face, tilted up toward the reader */}
        <group rotation={[-0.45, 0, 0]}>
          <mesh>
            <boxGeometry args={[1.9, 0.56, 0.09]} />
            <meshStandardMaterial color="#111015" metalness={0.5} roughness={0.35} />
          </mesh>
          <mesh position={[0, 0, -0.02]}>
            <boxGeometry args={[1.98, 0.64, 0.05]} />
            <meshStandardMaterial color={lit} emissive={lit} emissiveIntensity={0.25} />
          </mesh>
          <TextLoadGuard>
            {WORDS.map(word => {
              const on = word.mode === look.mode
              return (
                <Text key={word.mode} position={[word.x, 0.05, 0.05]} fontSize={on ? 0.24 : 0.18} anchorX="center" anchorY="middle" outlineWidth={on ? 0.01 : 0} outlineColor="#05050a">
                  {word.text}
                  <meshBasicMaterial color={on ? '#ffffff' : '#4b5563'} toneMapped={false} />
                </Text>
              )
            })}
          </TextLoadGuard>
          <mesh position={[chosen.x, -0.12, 0.05]}>
            <boxGeometry args={[chosen.text.length * 0.13 + 0.1, 0.035, 0.01]} />
            <meshStandardMaterial ref={underline} color={lit} emissive={lit} emissiveIntensity={1.5} />
          </mesh>
          {look.mode === 'on' && look.label !== 'ON' && (
            <TextLoadGuard>
              <Text position={[0, -0.21, 0.05]} fontSize={0.09} anchorX="center" anchorY="middle">
                {look.label.replace(/^ON · /, '')}
                <meshBasicMaterial color={accent} toneMapped={false} />
              </Text>
            </TextLoadGuard>
          )}
        </group>
        {/* the stand */}
        <mesh position={[0, -0.45, -0.08]}>
          <boxGeometry args={[0.42, 0.62, 0.26]} />
          <meshStandardMaterial color="#1a1820" metalness={0.4} />
        </mesh>
      </group>
      {/* the change: a ring of light sweeping out over the plinth */}
      <mesh ref={ring} position={[0, -0.72, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.9, 1, 48]} />
        <meshBasicMaterial ref={ringMat} color={lit} transparent opacity={0} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
      {interactionHint && (
        <TextLoadGuard>
          <Text position={[0, 0.55, 0.05]} fontSize={0.2} anchorX="center" anchorY="middle" outlineWidth={0.012} outlineColor="#05050a">
            {keyLabel}
            <meshBasicMaterial color="#ffffff" toneMapped={false} />
          </Text>
        </TextLoadGuard>
      )}
    </group>
  )
}
