'use client'

// ░▒▓ THE PLAZA SIGN — "The village is empty", as a sign that stands in the world (Hipster, 4 Dec) ▓▒░
// The owner's install film (4 Dec, 08:11): the card "draws over all the rest of the scene... an ugly HTML... not relevant
// for this world" (the Studio). It was a page element (drei Html): always on top of every station, and it grew as he
// walked closer. Now it is a sign made of the scene's own stuff: a dark panel and outlined troika text, hidden behind
// whatever stands in front of it, the same size at any distance in the world (it shrinks with distance like any object),
// turning on its vertical axis to face the camera. Its button is a mesh (R3F pointer events). Not shown in the Studio.

import { Suspense, useRef, useState } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { pressedWorldButton } from '@/lib/first-quests/outside-press'
import { Text } from '@react-three/drei'
import * as THREE from 'three'

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''
/** The village tags' font (Inter Bold, served from here). */
const FONT = `${BASE}/fonts/inter-latin-700.woff`

const W = 2.4

export interface PlazaSign3DLine { text: string; size?: number; color?: string; opacity?: number }

/**
 * title: the top line; lines: what follows, wrapped to the panel; button: a pressable plate under the title.
 * The panel's height follows its content (estimated from the line lengths, no layout pass).
 */
export function PlazaSign3D({ position, title, titleColor = '#a7f3d0', button, lines }: {
  position: [number, number, number]
  title: string
  titleColor?: string
  button?: { label: string; onPress: () => void }
  lines: PlazaSign3DLine[]
}) {
  const group = useRef<THREE.Group>(null)
  const [hover, setHover] = useState(false)
  // Turn on the vertical axis only, toward the camera (no allocation per frame).
  useFrame(({ camera }) => {
    const g = group.current
    if (!g) return
    const p = g.getWorldPosition(TMP)
    g.rotation.y = Math.atan2(camera.position.x - p.x, camera.position.z - p.z)
  })

  // Heights: about 1.25 line heights per wrapped line (Inter at these sizes holds about 2.1 / size characters per metre).
  const wrapWidth = W - 0.3
  const rows = lines.map(line => {
    const size = line.size ?? 0.1
    const perRow = Math.max(8, Math.floor(wrapWidth / (size * 0.52)))
    return { ...line, size, h: Math.ceil(line.text.length / perRow) * size * 1.3 }
  })
  const titleH = 0.2
  const buttonH = button ? 0.34 : 0
  const gap = 0.1
  const H = 0.18 + titleH + (button ? buttonH + gap : 0) + rows.reduce((sum, r) => sum + r.h + gap, 0) + 0.08
  let y = H / 2 - 0.16

  const stop = (event: ThreeEvent<PointerEvent | MouseEvent>) => event.stopPropagation()
  const elements: JSX.Element[] = []
  elements.push(
    <Text key="title" font={FONT} position={[0, y - titleH / 2, 0.01]} fontSize={0.13} letterSpacing={0.18} color={titleColor} anchorX="center" anchorY="middle" outlineWidth={0.004} outlineColor="#020617">
      {title.toUpperCase()}
    </Text>,
  )
  y -= titleH + gap
  if (button) {
    const cy = y - buttonH / 2
    elements.push(
      <group key="button" position={[0, cy, 0.012]}>
        <mesh
          onClick={(event) => { stop(event); button.onPress() }}
          onPointerDown={(event) => { stop(event); pressedWorldButton(event.nativeEvent) }}
          onPointerOver={(event) => { stop(event); setHover(true); document.body.style.cursor = 'pointer' }}
          onPointerOut={() => { setHover(false); document.body.style.cursor = '' }}
        >
          <planeGeometry args={[1.3, buttonH]} />
          <meshBasicMaterial color={hover ? '#047857' : '#064e3b'} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, -0.002]}>
          <planeGeometry args={[1.34, buttonH + 0.04]} />
          <meshBasicMaterial color="#34d399" transparent opacity={hover ? 0.9 : 0.55} toneMapped={false} />
        </mesh>
        <Text font={FONT} position={[0, 0, 0.004]} fontSize={0.13} color="#ecfdf5" anchorX="center" anchorY="middle">
          {button.label}
        </Text>
      </group>,
    )
    y -= buttonH + gap
  }
  for (const [i, row] of rows.entries()) {
    elements.push(
      <Text key={i} font={FONT} position={[0, y - row.h / 2, 0.01]} fontSize={row.size} maxWidth={wrapWidth} lineHeight={1.25} textAlign="center" color={row.color ?? '#e2e8f0'} fillOpacity={row.opacity ?? 0.85} anchorX="center" anchorY="middle">
        {row.text}
      </Text>,
    )
    y -= row.h + gap
  }

  return (
    <group position={position}>
      <group ref={group}>
        {/* The panel and its thin emerald edge: part of the scene, behind anything in front of it. */}
        <mesh position={[0, 0, -0.004]}>
          <planeGeometry args={[W + 0.05, H + 0.05]} />
          <meshBasicMaterial color="#34d399" transparent opacity={0.35} toneMapped={false} />
        </mesh>
        <mesh onPointerDown={stop}>
          <planeGeometry args={[W, H]} />
          <meshBasicMaterial color="#020617" transparent opacity={0.88} toneMapped={false} />
        </mesh>
        {/* Its own boundary: while the font loads only the words wait, never the scene. */}
        <Suspense fallback={null}>{elements}</Suspense>
      </group>
    </group>
  )
}

const TMP = new THREE.Vector3()
