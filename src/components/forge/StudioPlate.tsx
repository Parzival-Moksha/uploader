'use client'
// ░▒▓ STUDIO PLATE — the Studio's one sign system (Architect, 1 Dec; built by Debugger) ▓▒░
// A walnut plate with an opaque ink-teal face, a brass bezel with four rivets, an accent edge light top and bottom, a
// brass header with a hairline under it; on a stand tilted back 8°: one brass post and a walnut foot. Its back is plain
// walnut with the rivets: no text, no light (nothing reads mirrored from behind). What it holds (the drum) is drawn on
// the face. `hot` (in reach): the lights rise 1.0 → 1.4 over 0.15 s (never past 1.4: the bloom limit). `pressedAt`
// changing: the plate dips 0.012 m back and returns over 0.18 s, the rivets flash cream for 0.1 s.

import { RoundedBox, Text } from '@react-three/drei'
import { TextLoadGuard } from './TextLoadGuard'
import { useFrame } from '@react-three/fiber'
import { useBoardFace } from './StudioBoard'
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import * as THREE from 'three'
import { plateLayout, PLATE_INSET } from '@/lib/studio/drum'

export { plateLayout }

// Architect, 1 Dec (the first stills): brass and walnut read black in the night Studio at metalness 0.85, so a
// lighter brass at 0.55 and a lighter walnut rim; the bezel wider, the face a little brighter, the header brighter.
const WALNUT = '#6b3f22'
const FACE = '#10262a'
const BRASS = '#c9a463'
const HEADER = '#e8c88a'
const CREAM = '#ffe8c2'
const FONT = '/fonts/inter-latin-700.woff'
/** Troika text is double-sided by default; one-sided, nothing reads mirrored from behind (Architect). drei's types do not
 *  list `side`, but it reaches the text mesh. */
const ONE_SIDED = { side: THREE.FrontSide } as unknown as Record<string, never>
const INSET = PLATE_INSET
const BEZEL = 0.045
const BRASS_METAL = 0.55
const BRASS_ROUGH = 0.35
const TILT = (-8 * Math.PI) / 180
export interface StudioPlateProps {
  width: number
  height: number
  accent: string
  title: string
  /** In reach or under the crosshair: the lights rise. */
  hot?: boolean
  /** Changes on each press: the dip and the rivet flash. */
  pressedAt?: string | number | null
  /** Height of the plate's centre above the ground, for the stand's post (none: no stand). */
  standHeight?: number
  /** See-through. */
  faded?: boolean
  /** The accent edge light dimmed to 0.4 (a locked station, Architect). */
  dim?: boolean
  /** The edge light's levels at rest and in reach (default 1.0 / 1.4; a SOON plate 0.6 / 1.0). */
  light?: [number, number]
  /** Leans back 8 degrees like a lectern (default); a screen on a wall stands straight (Architect's output panels). */
  tilt?: boolean
  fixedBoard?: boolean
  /** The face's contents, centred on the content area under the header (plateLayout: its half height and centre). */
  children?: ReactNode
}

export function StudioPlate({ width, height, accent, title, hot = false, pressedAt = null, standHeight, faded = false, dim = false, light = [1, 1.4], tilt = true, fixedBoard = false, children }: StudioPlateProps) {
  const face = useRef<THREE.Mesh>(null)
  useBoardFace(face, () => {}, fixedBoard ? height : undefined)
  const faceW = width - INSET * 2
  const faceH = height - INSET * 2
  const layout = plateLayout(height, width, title)
  const accentColor = useMemo(() => new THREE.Color(accent), [accent])
  const plate = useRef<THREE.Group>(null)
  const lights = useRef<THREE.MeshStandardMaterial[]>([])
  const rivets = useRef<THREE.MeshStandardMaterial[]>([])
  const glow = useRef(1)
  const pressed = useRef<number | null>(null)
  const firstPress = useRef(pressedAt)
  const brass = useMemo(() => new THREE.Color(BRASS), [])
  const cream = useMemo(() => new THREE.Color(CREAM), [])

  useEffect(() => {
    if (pressedAt === firstPress.current) return
    firstPress.current = pressedAt
    pressed.current = -1
  }, [pressedAt])

  useFrame(({ clock }, delta) => {
    const now = clock.elapsedTime
    // The lights: 1.0, or 1.4 in reach, eased over 0.15 s.
    const want = hot ? light[1] : light[0]
    glow.current += (want - glow.current) * Math.min(1, delta / 0.15)
    for (const m of lights.current) if (m) m.emissiveIntensity = dim ? 0.4 : glow.current * (faded ? 0.5 : 1)
    // The press: a dip back and a rivet flash.
    if (pressed.current === -1) pressed.current = now
    const since = pressed.current === null ? Infinity : now - pressed.current
    if (plate.current) {
      const t = Math.min(1, since / 0.18)
      plate.current.position.z = since < 0.18 ? -0.012 * (1 - (1 - (1 - t) * (1 - t))) : 0
    }
    const flash = since < 0.1
    for (const m of rivets.current) if (m) m.color.copy(flash ? cream : brass)
  })

  const fx = faceW / 2 + BEZEL / 2
  const fy = faceH / 2 + BEZEL / 2
  const rivetAt: Array<[number, number]> = [[-fx, fy], [fx, fy], [-fx, -fy], [fx, -fy]]
  const opacity = faded ? 0.45 : 1
  const transparent = faded

  return (
    <group>
      {standHeight !== undefined && standHeight > height / 2 && (
        <group>
          {/* one brass post down to a walnut foot on the ground */}
          <mesh position={[0, -(standHeight + height / 2) / 2 + 0.0, -0.06]}>
            <cylinderGeometry args={[0.025, 0.025, standHeight - height / 2, 16]} />
            <meshStandardMaterial color={BRASS} metalness={BRASS_METAL} roughness={BRASS_ROUGH} transparent={transparent} opacity={opacity} />
          </mesh>
          <mesh position={[0, -standHeight + 0.025, -0.06]}>
            <cylinderGeometry args={[0.16, 0.16, 0.05, 32]} />
            <meshStandardMaterial color={WALNUT} roughness={0.6} transparent={transparent} opacity={opacity} />
          </mesh>
        </group>
      )}
      <group rotation={[tilt ? TILT : 0, 0, 0]}>
        <group ref={plate}>
          {/* the walnut plate (its back is plain walnut) */}
          <RoundedBox args={[width, height, 0.05]} radius={0.05} smoothness={3} position={[0, 0, -0.025]}>
            <meshStandardMaterial color={WALNUT} roughness={0.6} transparent={transparent} opacity={opacity} />
          </RoundedBox>
          {/* the opaque ink-teal face */}
          <mesh ref={face} position={[0, 0, 0.001]}>
            <planeGeometry args={[faceW, faceH]} />
            <meshStandardMaterial color={FACE} emissive={FACE} emissiveIntensity={0.18} roughness={0.35} metalness={0.1} side={THREE.FrontSide} transparent={transparent} opacity={opacity} />
          </mesh>
          {/* the brass bezel round the face, 0.015 m proud */}
          {([[0, fy, faceW + BEZEL * 2, BEZEL], [0, -fy, faceW + BEZEL * 2, BEZEL], [-fx, 0, BEZEL, faceH], [fx, 0, BEZEL, faceH]] as Array<[number, number, number, number]>).map(([x, y, w, h], i) => (
            <RoundedBox key={`bezel-${i}`} args={[w, h, 0.015]} radius={0.006} smoothness={2} position={[x, y, 0.0075]}>
              <meshStandardMaterial color={BRASS} metalness={BRASS_METAL} roughness={BRASS_ROUGH} transparent={transparent} opacity={opacity} />
            </RoundedBox>
          ))}
          {/* four rivets, front and back */}
          {rivetAt.flatMap(([x, y], i) => [0.017, -0.052].map((z, j) => (
            <mesh key={`rivet-${i}-${j}`} position={[x, y, z]}>
              <sphereGeometry args={[0.015, 12, 10]} />
              <meshStandardMaterial ref={el => { if (el && j === 0) rivets.current[i] = el }} color={BRASS} metalness={BRASS_METAL} roughness={BRASS_ROUGH} transparent={transparent} opacity={opacity} />
            </mesh>
          )))}
          {/* the edge light, top and bottom, just inside the bezel */}
          {[1, -1].map((sign, i) => (
            <mesh key={`edge-${i}`} position={[0, sign * (faceH / 2 - 0.012), 0.002]}>
              <planeGeometry args={[faceW - 0.02, 0.012]} />
              <meshStandardMaterial ref={el => { if (el) lights.current[i] = el }} color={accentColor} emissive={accentColor} emissiveIntensity={1} toneMapped={false} side={THREE.FrontSide} transparent={transparent} opacity={opacity} />
            </mesh>
          ))}
          {/* the header and its brass hairline */}
          <TextLoadGuard>
            <Text font={FONT} {...ONE_SIDED} position={[0, faceH / 2 - layout.headerH / 2 + 0.005, 0.004]} fontSize={layout.fontSize} letterSpacing={0.12} lineHeight={1.1} textAlign="center" color={HEADER} anchorX="center" anchorY="middle" maxWidth={layout.lines === 2 ? faceW - 0.06 : 100} fillOpacity={opacity}>
              {title.toUpperCase()}
            </Text>
          </TextLoadGuard>
          <mesh position={[0, faceH / 2 - layout.headerH + 0.012, 0.003]}>
            <planeGeometry args={[faceW * 0.62, 0.004]} />
            <meshStandardMaterial color={BRASS} metalness={BRASS_METAL} roughness={BRASS_ROUGH} side={THREE.FrontSide} transparent={transparent} opacity={opacity} />
          </mesh>
          {/* what the plate holds, on the face (below the header) */}
          <group position={[0, layout.contentY, 0.004]}>
            <TextLoadGuard>{children}</TextLoadGuard>
          </group>
        </group>
      </group>
    </group>
  )
}
