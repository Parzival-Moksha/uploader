'use client'

// ░▒▓ THE FORMS ALTAR, front-door edition (Architect, 15 Dec 2026) ▓▒░
// A marble pedestal with gold collars carries a floating glass slate: a link-portal. Its face shows a link glyph and a
// URL line, so a stranger reads "paste a link here" before reading a word. Below it a high-contrast call to action (a
// white key-cap on midnight blue; never gold on gold) always faces the camera. One point light, no textures, no models.
// The whole group also takes a click or tap (a generous invisible box), which opens the paste dialog.
import { useRef } from 'react'
import { Billboard, Center, RoundedBox, Text3D } from '@react-three/drei'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { keyShort, controlCode } from '@/lib/controls/keybindings'
import { isQuestLiteActive } from '@/lib/quest-lite'
import { LettersNet, PlainLetters } from './LettersNet'

const FONT = '/fonts/helvetiker_regular.typeface.json'
const GOLD = '#f2c35b'
const MARBLE = '#f1ece1'
const MIDNIGHT = '#070b1a'

function Label({ children, position, size, color, bold = false }: { children: string; position: [number, number, number]; size: number; color: string; bold?: boolean }) {
  return (
    <group position={position}>
      <LettersNet font={FONT} plain={<PlainLetters text={children} size={size} color={color} />}>
      <Center>
        <Text3D font={FONT} size={size} height={size * (bold ? 0.3 : 0.14)} bevelEnabled={false} curveSegments={2}>
          {children}
          <meshBasicMaterial attach="material-0" color={color} toneMapped={false} />
          <meshBasicMaterial attach="material-1" color={color} toneMapped={false} />
        </Text3D>
      </Center>
      </LettersNet>
    </group>
  )
}

function glowMaterial(color: string, intensity: number) {
  return { color, emissive: color, emissiveIntensity: intensity, roughness: 0.4, metalness: 0.3 }
}

export function FormsFrontDoorAltar3D({ canClickInteract, runInteraction }: { canClickInteract: boolean; runInteraction: () => void }) {
  const slateRef = useRef<THREE.Group>(null)
  const haloRef = useRef<THREE.Group>(null)
  const shardsRef = useRef<THREE.Group>(null)
  const scanRef = useRef<THREE.Mesh>(null)
  const signRef = useRef<THREE.Group>(null)
  const mobile = isProbablyMobileDevice()
  const key = keyShort(controlCode('focus')) || 'F'

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (slateRef.current) {
      slateRef.current.position.y = 1.28 + Math.sin(t * 1.1) * 0.06
      slateRef.current.rotation.y = Math.sin(t * 0.45) * 0.08
    }
    if (haloRef.current) haloRef.current.rotation.z = t * 0.18
    if (shardsRef.current) shardsRef.current.rotation.y = t * 0.35
    if (scanRef.current) scanRef.current.position.y = 0.5 - ((t * 0.32) % 1) * 1.0
    if (signRef.current) signRef.current.scale.setScalar(1 + Math.sin(t * 2.6) * 0.025)
  })

  const click = (event: ThreeEvent<MouseEvent>) => {
    if (!canClickInteract) return
    event.stopPropagation()
    runInteraction()
  }

  return (
    <group>
      {/* A generous invisible target: a tap anywhere on the altar counts. */}
      <mesh position={[0, 0.9, 0.3]} onClick={click}>
        <boxGeometry args={[3.6, 3.6, 2.8]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Pedestal: flared marble foot, tapering column, gold collars, a dark dish that holds the glow. */}
      <mesh position={[0, -0.64, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.62, 1.05, 0.36, 40]} />
        <meshStandardMaterial color={MARBLE} roughness={0.32} metalness={0.08} />
      </mesh>
      <mesh position={[0, -0.44, 0]}>
        <torusGeometry args={[0.66, 0.035, 10, 48]} />
        <meshStandardMaterial {...glowMaterial(GOLD, 0.7)} metalness={0.85} />
      </mesh>
      <mesh position={[0, -0.12, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.34, 0.5, 0.6, 40]} />
        <meshStandardMaterial color={MARBLE} roughness={0.3} metalness={0.1} />
      </mesh>
      <mesh position={[0, 0.2, 0]}>
        <torusGeometry args={[0.4, 0.03, 10, 48]} />
        <meshStandardMaterial {...glowMaterial(GOLD, 0.7)} metalness={0.85} />
      </mesh>
      <mesh position={[0, 0.26, 0]}>
        <cylinderGeometry args={[0.62, 0.42, 0.1, 40]} />
        <meshStandardMaterial color="#0c1428" roughness={0.25} metalness={0.5} emissive="#2a3d7a" emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[0, 0.315, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.55, 0.012, 8, 48]} />
        <meshBasicMaterial color="#fff2c8" toneMapped={false} />
      </mesh>

      {/* The glow that lifts off the dish into the slate. */}
      <mesh position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.8, 0.22, 0.74, 32, 1, true]} />
        <meshBasicMaterial color="#ffe7b0" transparent opacity={0.16} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>

      {/* The slate: a floating glass link-portal. */}
      <group ref={slateRef} position={[0, 1.28, 0]}>
        <RoundedBox args={[2.3, 1.42, 0.08]} radius={0.09} smoothness={3}>
          <meshStandardMaterial color="#0a1226" roughness={0.2} metalness={0.5} emissive="#233a7a" emissiveIntensity={0.3} />
        </RoundedBox>
        {/* gold frame */}
        <mesh position={[0, 0.7, 0.045]}><boxGeometry args={[2.3, 0.035, 0.03]} /><meshStandardMaterial {...glowMaterial(GOLD, 0.9)} /></mesh>
        <mesh position={[0, -0.7, 0.045]}><boxGeometry args={[2.3, 0.035, 0.03]} /><meshStandardMaterial {...glowMaterial(GOLD, 0.9)} /></mesh>
        <mesh position={[-1.135, 0, 0.045]}><boxGeometry args={[0.035, 1.42, 0.03]} /><meshStandardMaterial {...glowMaterial(GOLD, 0.9)} /></mesh>
        <mesh position={[1.135, 0, 0.045]}><boxGeometry args={[0.035, 1.42, 0.03]} /><meshStandardMaterial {...glowMaterial(GOLD, 0.9)} /></mesh>
        {/* the screen */}
        <mesh position={[0, 0, 0.042]}>
          <planeGeometry args={[2.16, 1.28]} />
          <meshBasicMaterial color="#0e1d44" toneMapped={false} />
        </mesh>
        <mesh ref={scanRef} position={[0, 0.5, 0.05]}>
          <planeGeometry args={[2.16, 0.06]} />
          <meshBasicMaterial color="#9fd0ff" transparent opacity={0.22} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        {/* the link glyph: two interlocked rings */}
        <group position={[0, 0.3, 0.06]} rotation={[0, 0, -0.6]} scale={[1.35, 0.8, 1]}>
          <mesh position={[-0.14, 0, 0]}><torusGeometry args={[0.15, 0.04, 10, 28]} /><meshBasicMaterial color={GOLD} toneMapped={false} /></mesh>
          <mesh position={[0.14, 0, 0]}><torusGeometry args={[0.15, 0.04, 10, 28]} /><meshBasicMaterial color="#fff2c8" toneMapped={false} /></mesh>
        </group>
        {/* the pretend field */}
        <RoundedBox args={[1.86, 0.3, 0.02]} radius={0.06} smoothness={2} position={[0, -0.14, 0.055]}>
          <meshBasicMaterial color="#e8f1ff" toneMapped={false} />
        </RoundedBox>
        <Label position={[0, -0.14, 0.075]} size={0.1} color="#16264f">https://forms.gle/…</Label>
        <Label position={[0, -0.47, 0.06]} size={0.082} color="#bcd6ff">PASTE YOUR GOOGLE FORM</Label>
      </group>

      {/* A halo and a few drifting shards round the slate. */}
      <group ref={haloRef} position={[0, 1.28, 0]}>
        <mesh><torusGeometry args={[1.62, 0.012, 8, 72]} /><meshBasicMaterial color="#ffe7b0" transparent opacity={0.55} toneMapped={false} /></mesh>
      </group>
      <group ref={shardsRef} position={[0, 1.28, 0]}>
        {Array.from({ length: 6 }, (_, i) => {
          const a = (i / 6) * Math.PI * 2
          return (
            <mesh key={i} position={[Math.cos(a) * 1.55, Math.sin(a * 2) * 0.35, Math.sin(a) * 1.55]} scale={0.1 + (i % 3) * 0.03}>
              <octahedronGeometry args={[1, 0]} />
              <meshBasicMaterial color={i % 2 ? '#fff2c8' : '#9fd0ff'} toneMapped={false} />
            </mesh>
          )
        })}
      </group>

      {!isQuestLiteActive() && <pointLight color="#ffe3a8" intensity={1.4} distance={8} position={[0, 1.2, 1]} />}

      {/* The call to action: big, white and midnight blue, always facing the camera, right below the slate. */}
      <Billboard position={[0, 0.2, 1.5]}>
        <group ref={signRef}>
          <RoundedBox args={[3.3, 0.8, 0.05]} radius={0.12} smoothness={3} position={[0, 0, -0.03]}>
            <meshBasicMaterial color="#ffffff" toneMapped={false} />
          </RoundedBox>
          <RoundedBox args={[3.18, 0.68, 0.06]} radius={0.1} smoothness={3}>
            <meshBasicMaterial color={MIDNIGHT} toneMapped={false} />
          </RoundedBox>
          {mobile ? (
            <>
              <RoundedBox args={[0.92, 0.5, 0.05]} radius={0.1} smoothness={3} position={[-1.05, 0, 0.05]}>
                <meshBasicMaterial color="#ffffff" toneMapped={false} />
              </RoundedBox>
              <Label position={[-1.05, 0, 0.09]} size={0.22} color={MIDNIGHT} bold>TAP</Label>
            </>
          ) : (
            <>
              <RoundedBox args={[0.5, 0.5, 0.05]} radius={0.1} smoothness={3} position={[-1.2, 0, 0.05]}>
                <meshBasicMaterial color="#ffffff" toneMapped={false} />
              </RoundedBox>
              <Label position={[-1.2, 0, 0.09]} size={0.3} color={MIDNIGHT} bold>{key.toUpperCase()}</Label>
            </>
          )}
          <Label position={[mobile ? 0.35 : 0.3, 0.1, 0.09]} size={0.2} color="#ffffff" bold>PASTE YOUR</Label>
          <Label position={[mobile ? 0.35 : 0.3, -0.16, 0.09]} size={0.2} color="#7fd0ff" bold>FORM LINK</Label>
        </group>
      </Billboard>
    </group>
  )
}
