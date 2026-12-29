'use client'

// ░▒▓ THE SUMMONING CIRCLE — a mystical circle: runes turning, a glow that breathes, motes rising ▓▒░
// It idles (idleLook) where placed from the Object Gallery. A summon plays a separate sequence (castLook: the circle
// opens, an agent steps out and the light fades). Timing lives in lib/village/summon-circle-look.ts.
// Runes are drawn strokes on a canvas
// (no font to fetch), and everything but the dark floor disc is additive light, so it reads on any ground.

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { dispatch } from '../../lib/event-bus'
import { useOasisStore } from '../../store/oasisStore'
import { registerSummonCircle } from '../../lib/village/summon-reach'
import { CIRCLE_RADIUS_M, castLook, idleLook, moteSeeds, type CircleLook } from '../../lib/village/summon-circle-look'

const GREEN = '#34d399'
const TEAL = '#5eead4'
const GOLD = '#fde68a'
const MOTES = 48
const RISE_HEIGHT_M = 2.6

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, size: number) => void): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')
  if (!g) return null
  draw(g, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** A rune: a stem with a few branches, a different one for each index (deterministic, readable as writing, never a real script). */
function drawRune(g: CanvasRenderingContext2D, index: number, size: number) {
  const h = size / 2
  g.beginPath()
  g.moveTo(0, -h); g.lineTo(0, h)
  const branches = 1 + (index % 3)
  for (let b = 0; b < branches; b++) {
    const y = -h * 0.6 + ((index * 7 + b * 5) % 9) / 9 * h * 1.2
    const dir = (index + b) % 2 ? 1 : -1
    g.moveTo(0, y); g.lineTo(dir * h * 0.8, y + (((index + b) % 3) - 1) * h * 0.5)
  }
  g.stroke()
}

/** Two bands of runes between rings, a star inside. White on clear: tinted by the material. */
function runeRingTexture() {
  return canvasTexture(1024, (g, size) => {
    const c = size / 2
    g.translate(c, c)
    g.strokeStyle = '#fff'
    g.lineCap = 'round'
    g.lineWidth = 5
    for (const r of [c * 0.985, c * 0.9, c * 0.64, c * 0.58]) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke() }
    g.lineWidth = 3.5
    const bands: Array<[number, number, number]> = [[c * 0.945, 36, 15], [c * 0.77, 28, 18]]
    for (const [radius, count, runeSize] of bands) {
      for (let i = 0; i < count; i++) {
        g.save()
        g.rotate((i / count) * Math.PI * 2)
        g.translate(0, -radius)
        drawRune(g, i + (radius > c * 0.8 ? 0 : 5), runeSize * 2)
        g.restore()
      }
    }
    g.lineWidth = 4
    for (let i = 0; i < 36; i++) { g.save(); g.rotate((i / 36) * Math.PI * 2); g.beginPath(); g.moveTo(0, -c * 0.9); g.lineTo(0, -c * (i % 3 ? 0.92 : 0.96)); g.stroke(); g.restore() }
  })
}

/** A hexagram inside rings: the inner plate, turning the other way. */
function starTexture() {
  return canvasTexture(1024, (g, size) => {
    const c = size / 2
    g.translate(c, c)
    g.strokeStyle = '#fff'
    g.lineWidth = 6
    g.lineJoin = 'round'
    const r = c * 0.56
    for (const offset of [0, Math.PI / 3]) {
      g.beginPath()
      for (let i = 0; i < 3; i++) {
        const a = offset + (i / 3) * Math.PI * 2 - Math.PI / 2
        const x = Math.cos(a) * r, y = Math.sin(a) * r
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y)
      }
      g.closePath(); g.stroke()
    }
    g.lineWidth = 4
    g.beginPath(); g.arc(0, 0, c * 0.3, 0, Math.PI * 2); g.stroke()
    g.beginPath(); g.arc(0, 0, c * 0.08, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill()
  })
}

function glowTexture() {
  return canvasTexture(256, (g, size) => {
    const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, 'rgba(255,255,255,0.55)')
    gradient.addColorStop(0.55, 'rgba(255,255,255,0.16)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gradient
    g.fillRect(0, 0, size, size)
  })
}

function beamTexture() {
  return canvasTexture(64, (g, size) => {
    const gradient = g.createLinearGradient(0, size, 0, 0)
    gradient.addColorStop(0, 'rgba(255,255,255,0.7)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gradient
    g.fillRect(0, 0, size, size)
  })
}

/** Light, not a thing: the walking collider (lib/forge/world-solids.ts) leaves every one of these meshes out. */
const NOT_SOLID = { notSolid: true }

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const

export function SummoningCircle({ radius = CIRCLE_RADIUS_M, castAt, held, floor = true, objectId }: {
  radius?: number
  /** performance.now() when a summon sequence began on this circle; omit for the idle circle. */
  castAt?: number
  /** ms the sequence has waited for its body by now: it stays open that much longer. */
  held?: (now: number) => number
  /** The dark disc under the light (off for a circle on a floor that is dark already). */
  floor?: boolean
  /** Only a placed object can be selected or open the picker. Ghosts and arrival effects omit this. */
  objectId?: string
}) {
  const textures = useMemo(() => ({ rune: runeRingTexture(), star: starTexture(), glow: glowTexture(), beam: beamTexture() }), [])
  const seeds = useMemo(() => moteSeeds(MOTES), [])
  const root = useRef<THREE.Group>(null)
  const runes = useRef<THREE.Mesh>(null)
  const star = useRef<THREE.Mesh>(null)
  const glow = useRef<THREE.Mesh>(null)
  const rim = useRef<THREE.Mesh>(null)
  const beam = useRef<THREE.Mesh>(null)
  const disc = useRef<THREE.Mesh>(null)
  const motes = useRef<THREE.Points>(null)
  const turn = useRef(0)
  const motePositions = useMemo(() => new Float32Array(MOTES * 3), [])

  useEffect(() => () => { Object.values(textures).forEach(texture => texture?.dispose()) }, [textures])

  useLayoutEffect(() => {
    if (objectId && root.current) return registerSummonCircle(root.current, radius)
  }, [objectId, radius])

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime
    const now = performance.now()
    const look: CircleLook | null = castAt === undefined ? idleLook(t) : castLook((now - castAt) / 1000, (held?.(now) ?? 0) / 1000)
    if (root.current) root.current.visible = Boolean(look)
    if (!look || !root.current) return
    turn.current += look.spin * Math.min(delta, 0.05)
    root.current.scale.setScalar(look.scale)
    const set = (mesh: THREE.Mesh | null, opacity: number) => { if (mesh) (mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, Math.min(1, opacity)) }
    if (runes.current) runes.current.rotation.z = turn.current
    if (star.current) star.current.rotation.z = -turn.current * 1.6
    set(runes.current, 0.85 * look.opacity * Math.min(1, look.glow))
    set(star.current, 0.75 * look.opacity * Math.min(1, look.glow))
    set(glow.current, 0.5 * look.opacity * look.glow)
    set(rim.current, (0.55 + 0.3 * look.glow) * look.opacity)
    set(disc.current, 0.22 * look.opacity)
    if (beam.current) {
      beam.current.visible = look.beam > 0.01
      set(beam.current, look.beam * 0.3)
    }
    const points = motes.current
    if (points) {
      const speed = 0.35 + look.rise
      for (let i = 0; i < MOTES; i++) {
        const seed = seeds[i]
        const life = (t * speed * seed.speed + seed.phase) % 1
        const sway = Math.sin(t * 1.2 + seed.angle * 3) * 0.08
        motePositions[i * 3] = Math.cos(seed.angle + turn.current * 0.2) * seed.radius * radius * 0.92 + sway
        motePositions[i * 3 + 1] = 0.06 + life * RISE_HEIGHT_M * (0.6 + 0.6 * look.rise)
        motePositions[i * 3 + 2] = Math.sin(seed.angle + turn.current * 0.2) * seed.radius * radius * 0.92 + sway
      }
      const attribute = points.geometry.getAttribute('position') as THREE.BufferAttribute
      attribute.needsUpdate = true
      ;(points.material as THREE.PointsMaterial).opacity = Math.min(1, 0.35 + 0.5 * look.rise) * look.opacity
    }
  })

  return (
    <group ref={root}>
      {floor && (
        <mesh ref={disc} rotation-x={-Math.PI / 2} position={[0, 0.048, 0]} raycast={() => {}} userData={NOT_SOLID}>
          <circleGeometry args={[radius, 72]} />
          <meshBasicMaterial color="#0f172a" transparent opacity={0.22} depthWrite={false} />
        </mesh>
      )}
      <mesh ref={glow} rotation-x={-Math.PI / 2} position={[0, 0.05, 0]} raycast={() => {}} userData={NOT_SOLID}>
        <planeGeometry args={[radius * 2.7, radius * 2.7]} />
        <meshBasicMaterial map={textures.glow} color={GREEN} opacity={0.5} {...additive} />
      </mesh>
      <mesh ref={rim} rotation-x={-Math.PI / 2} position={[0, 0.052, 0]} raycast={() => {}} userData={NOT_SOLID}>
        <ringGeometry args={[radius, radius * 1.022, 96]} />
        <meshBasicMaterial color={TEAL} opacity={0.6} {...additive} />
      </mesh>
      <mesh ref={runes} rotation-x={-Math.PI / 2} position={[0, 0.054, 0]} raycast={() => {}} userData={NOT_SOLID}>
        <planeGeometry args={[radius * 2, radius * 2]} />
        <meshBasicMaterial map={textures.rune} color={GREEN} opacity={0.85} {...additive} />
      </mesh>
      <mesh ref={star} rotation-x={-Math.PI / 2} position={[0, 0.056, 0]} raycast={() => {}} userData={NOT_SOLID}>
        <planeGeometry args={[radius * 2, radius * 2]} />
        <meshBasicMaterial map={textures.star} color={GOLD} opacity={0.75} {...additive} />
      </mesh>
      <mesh ref={beam} position={[0, 1.7, 0]} visible={false} renderOrder={40} raycast={() => {}} userData={NOT_SOLID}>
        <cylinderGeometry args={[radius * 0.55, radius * 0.8, 3.4, 48, 1, true]} />
        <meshBasicMaterial map={textures.beam} color={TEAL} side={THREE.DoubleSide} opacity={0} {...additive} />
      </mesh>
      {objectId && (
        // The pick surface of a placed circle: all else here is additive light a ray cannot be told from. Clear, flat on the
        // floor, flagged oasisSelectionProxy so it is never a surface to place on, to stand on, or to aim a bolt at.
        <mesh
          rotation-x={-Math.PI / 2}
          position={[0, 0.06, 0]}
          userData={{ oasisSelectionProxy: true }}
          onClick={event => {
            if (useOasisStore.getState().placementPending) return // a pending placement takes this click (placement-surface.ts)
            event.stopPropagation()
            dispatch({ type: 'SELECT_OBJECT', payload: { id: objectId } })
          }}
          onDoubleClick={event => {
            event.stopPropagation()
            dispatch({ type: 'SELECT_OBJECT', payload: { id: objectId } })
            dispatch({ type: 'INSPECT_OBJECT', payload: { id: objectId } })
          }}
        >
          <circleGeometry args={[radius, 48]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
        </mesh>
      )}
      <points ref={motes} frustumCulled={false} raycast={() => {}} userData={NOT_SOLID}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" array={motePositions} count={MOTES} itemSize={3} />
        </bufferGeometry>
        <pointsMaterial map={textures.glow} color={GOLD} size={0.28} sizeAttenuation opacity={0.75} {...additive} />
      </points>
    </group>
  )
}
