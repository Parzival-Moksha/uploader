'use client'

// ░▒▓ THE PLACEMENT RETICLE — where the thing will land: a glowing Oasis target, not a flat ring and a rod ▓▒░
// The owner, 16 Dec 19:40: placing an agent showed a flat orange circle and a 5 m rod. This is the same family as the summoning
// circle (SummoningCircle.tsx): thin rings with four ticks turning, a counter-turning inner ring, a soft glow, all additive light
// flat on the ground. Light enough for the placement path that runs on every pointer move: three planes, two textures drawn
// once and shared, two rotations a frame, no allocation, nothing raycastable. Without a model to show (an agent window, a
// light) a small diamond hovers over it instead of the old rod.

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

export const RETICLE_RADIUS_M = 0.8

let cached: { outer: THREE.CanvasTexture | null; inner: THREE.CanvasTexture | null; glow: THREE.CanvasTexture | null } | null = null

function draw(size: number, paint: (g: CanvasRenderingContext2D, c: number) => void): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')
  if (!g) return null
  paint(g, size / 2)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** Shared by every reticle: drawn on first use. White on clear; the material tints it. */
function textures() {
  if (cached) return cached
  cached = {
    // A ring broken into four arcs, a tick between each, at the rim.
    outer: draw(256, (g, c) => {
      g.translate(c, c)
      g.strokeStyle = '#fff'
      g.lineCap = 'round'
      g.lineWidth = 5
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2
        g.beginPath(); g.arc(0, 0, c * 0.86, a + 0.28, a + Math.PI / 2 - 0.28); g.stroke()
        g.save(); g.rotate(a + Math.PI / 4); g.beginPath(); g.moveTo(0, -c * 0.97); g.lineTo(0, -c * 0.76); g.stroke(); g.restore()
      }
    }),
    // A thinner inner ring with eight small dashes, and the centre dot.
    inner: draw(256, (g, c) => {
      g.translate(c, c)
      g.strokeStyle = '#fff'
      g.fillStyle = '#fff'
      g.lineCap = 'round'
      g.lineWidth = 3
      g.beginPath(); g.arc(0, 0, c * 0.5, 0, Math.PI * 2); g.stroke()
      for (let i = 0; i < 8; i++) { g.save(); g.rotate((i / 8) * Math.PI * 2); g.beginPath(); g.moveTo(0, -c * 0.6); g.lineTo(0, -c * 0.7); g.stroke(); g.restore() }
      g.beginPath(); g.arc(0, 0, c * 0.07, 0, Math.PI * 2); g.fill()
    }),
    glow: draw(128, (g, c) => {
      const gradient = g.createRadialGradient(c, c, 0, c, c, c)
      gradient.addColorStop(0, 'rgba(255,255,255,0.5)')
      gradient.addColorStop(0.6, 'rgba(255,255,255,0.12)')
      gradient.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gradient
      g.fillRect(0, 0, c * 2, c * 2)
    }),
  }
  return cached
}

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const

export function PlacementReticle({ color, marker = false }: {
  color: string
  /** Nothing else shows where it will stand: a small diamond hovers over the reticle. */
  marker?: boolean
}) {
  const tex = useMemo(textures, [])
  const outer = useRef<THREE.Mesh>(null)
  const inner = useRef<THREE.Mesh>(null)
  const diamond = useRef<THREE.Mesh>(null)
  useFrame(({ clock }, delta) => {
    const step = Math.min(delta, 0.05)
    if (outer.current) outer.current.rotation.z += step * 0.5
    if (inner.current) inner.current.rotation.z -= step * 0.9
    if (diamond.current) {
      diamond.current.rotation.y += step * 1.4
      diamond.current.position.y = 1.15 + Math.sin(clock.elapsedTime * 2) * 0.06
    }
  })
  return (
    <group userData={{ placementGhost: true }}>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.03, 0]} raycast={() => {}}>
        <planeGeometry args={[RETICLE_RADIUS_M * 3.2, RETICLE_RADIUS_M * 3.2]} />
        <meshBasicMaterial map={tex.glow} color={color} opacity={0.55} {...additive} />
      </mesh>
      <mesh ref={outer} rotation-x={-Math.PI / 2} position={[0, 0.034, 0]} raycast={() => {}}>
        <planeGeometry args={[RETICLE_RADIUS_M * 2, RETICLE_RADIUS_M * 2]} />
        <meshBasicMaterial map={tex.outer} color={color} opacity={0.95} {...additive} />
      </mesh>
      <mesh ref={inner} rotation-x={-Math.PI / 2} position={[0, 0.038, 0]} raycast={() => {}}>
        <planeGeometry args={[RETICLE_RADIUS_M * 2, RETICLE_RADIUS_M * 2]} />
        <meshBasicMaterial map={tex.inner} color={color} opacity={0.8} {...additive} />
      </mesh>
      {marker && (
        <mesh ref={diamond} position={[0, 1.15, 0]} scale={[0.16, 0.26, 0.16]} raycast={() => {}}>
          <octahedronGeometry args={[1, 0]} />
          <meshBasicMaterial color={color} opacity={0.55} {...additive} />
        </mesh>
      )}
    </group>
  )
}
