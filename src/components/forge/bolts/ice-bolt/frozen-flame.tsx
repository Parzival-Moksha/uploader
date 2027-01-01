// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// ICE B — Frozen Flame.
//
// Cold-fire projectile: render like a flame (tongue-like shape) but
// recolored to white-cyan core + frost-blue outer. Slower flicker than fire
// (~5Hz vs 15Hz). Trail = drifting snowflakes that "lock" into floating
// positions when their lifetime hits 50%. Impact = brief 1m radius white
// patch on the ground that fades over ~2s.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisVR } from '@/lib/vr-state'
import { frostFits } from '../ice-support'
import { prismFragment, prismVertex } from '../prism-shader'
import { iceChillActive, iceChillEnd } from '@/lib/forge/ice-chill'
import { getLocalSessionId } from '@/lib/pvp-bridge'
import { getVillageVitals, isFlinching } from '@/lib/village/village-combat'
import { getSnowflakeGeom } from './boreal-spiral'
import { VR_FROZEN_FLAME } from '../firebolt/vr-firebolt-look'

export type FrozenFlameProjectile = {
  id: string
  origin: [number, number, number]
  position: [number, number, number]
  velocity: [number, number, number]
  distance: number
  age: number
  ttl: number
  damage: number
  trailCarry: number
}

export type FrozenFlameSnowflake = {
  id: string
  position: [number, number, number]
  age: number
  ttl: number
  seed: number
  drift: [number, number, number]
}

export type FrozenFlameImpact = {
  id: string
  position: [number, number, number]
  age: number
  ttl: number
  seed: number
}

export const FROZEN_TRAIL_SPACING_M = 0.22

export function FrozenFlameMesh({ projectile, vr = false }: { projectile: FrozenFlameProjectile; vr?: boolean }) {
  const groupRef = useRef<THREE.Group>(null)
  const flickerRef = useRef<THREE.Group>(null)
  const direction = useMemo(() => new THREE.Vector3(...projectile.velocity).normalize(), [projectile.velocity])
  const orientation = useMemo(() => {
    const q = new THREE.Quaternion()
    q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction)
    return q
  }, [direction])

  useFrame(() => {
    if (flickerRef.current) {
      // 5Hz flicker (vs fire's 15Hz)
      const phase = projectile.age * Math.PI * 10
      flickerRef.current.scale.set(
        1 + Math.sin(phase) * 0.08,
        1 + Math.cos(phase * 0.8) * 0.06,
        1 + Math.sin(phase * 1.2) * 0.05,
      )
    }
  })

  const opacity = Math.max(0, Math.min(1, 1 - projectile.age / projectile.ttl))

  if (vr) {
    return (
      <group ref={groupRef} position={projectile.position} quaternion={orientation}>
        <mesh>
          <sphereGeometry args={[VR_FROZEN_FLAME.haloRadius, 14, 10]} />
          <meshBasicMaterial color={VR_FROZEN_FLAME.haloColor} transparent opacity={VR_FROZEN_FLAME.haloOpacity * opacity} depthWrite={false} />
        </mesh>
        <group ref={flickerRef}>
          <mesh scale={[0.14, 0.14, 0.28]}>
            <sphereGeometry args={[1, 14, 10]} />
            <meshBasicMaterial color={VR_FROZEN_FLAME.outerColor} transparent opacity={VR_FROZEN_FLAME.outerOpacity * opacity} depthWrite={false} />
          </mesh>
          <mesh position={[0, 0, VR_FROZEN_FLAME.coneOffsetZ]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[VR_FROZEN_FLAME.coneRadius, VR_FROZEN_FLAME.coneLength, 14]} />
            <meshBasicMaterial color={VR_FROZEN_FLAME.coneColor} transparent opacity={VR_FROZEN_FLAME.coneOpacity * opacity} depthWrite={false} />
          </mesh>
          <mesh scale={[0.085, 0.085, 0.2]}>
            <sphereGeometry args={[1, 12, 9]} />
            <meshBasicMaterial color={VR_FROZEN_FLAME.coreColor} transparent opacity={opacity} />
          </mesh>
          <mesh position={[0, 0, 0.15]} rotation={[Math.PI / 2, 0, 0]} scale={[0.065, 0.12, 0.065]}>
            <coneGeometry args={[1, 1, 12]} />
            <meshBasicMaterial color={VR_FROZEN_FLAME.tipColor} transparent opacity={VR_FROZEN_FLAME.tipOpacity * opacity} depthWrite={false} />
          </mesh>
        </group>
      </group>
    )
  }

  return (
    <group ref={groupRef} position={projectile.position} quaternion={orientation}>
      {/* Outer additive blue glow */}
      <mesh scale={1.3}>
        <sphereGeometry args={[0.4, 14, 10]} />
        <meshBasicMaterial color="#4f8bbf" transparent opacity={0.22 * opacity} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>

      {/* Flame body — stylized teardrop using stretched sphere + cone */}
      <group ref={flickerRef}>
        {/* outer flame */}
        <mesh scale={[0.18, 0.18, 0.36]}>
          <sphereGeometry args={[1, 14, 10]} />
          <meshBasicMaterial color="#4f8bbf" transparent opacity={0.55 * opacity} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, 0.3]}>
          <coneGeometry args={[0.16, 0.32, 14]} />
          <meshBasicMaterial color="#7faedb" transparent opacity={0.6 * opacity} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
        {/* inner white-cyan core */}
        <mesh scale={[0.1, 0.1, 0.25]}>
          <sphereGeometry args={[1, 12, 9]} />
          <meshStandardMaterial color="#e0f6ff" emissive="#e0f6ff" emissiveIntensity={3.4} transparent opacity={opacity} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, 0.18]} scale={[0.08, 0.08, 0.15]}>
          <coneGeometry args={[1, 1, 12]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.95 * opacity} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      </group>
    </group>
  )
}

export function FrozenFlameSnowflakeMesh({ flake, vr = false }: { flake: FrozenFlameSnowflake; vr?: boolean }) {
  const t = Math.max(0, Math.min(1, flake.age / flake.ttl))
  const opacity = Math.max(0, (vr ? VR_FROZEN_FLAME.flakePeakOpacity : 0.85) * Math.pow(1 - t, 1.4))
  const scale = 0.05 * (1 - t * 0.3)
  // First 50%: drift; second 50%: lock in place
  const lockT = Math.min(0.5, t)
  const dx = flake.drift[0] * lockT
  const dy = flake.drift[1] * lockT
  const dz = flake.drift[2] * lockT
  const spin = flake.seed + t * Math.PI * 1.5
  if (vr) {
    return (
      <mesh
        position={[flake.position[0] + dx, flake.position[1] + dy, flake.position[2] + dz]}
        rotation={[0, 0, spin]}
        scale={scale}
      >
        <octahedronGeometry args={[1, 0]} />
        <meshBasicMaterial color={VR_FROZEN_FLAME.flakeColor} transparent opacity={opacity} depthWrite={false} />
      </mesh>
    )
  }
  return (
    <mesh
      position={[flake.position[0] + dx, flake.position[1] + dy, flake.position[2] + dz]}
      rotation={[0, 0, spin]}
      scale={scale}
    >
      <octahedronGeometry args={[1, 0]} />
      <meshBasicMaterial color="#e0f6ff" transparent opacity={opacity} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </mesh>
  )
}

/** A filled snowflake from the bolt's line splinters, so the arms have width at ten metres. The source geometry stays the bolt's. */
function ribbonFromSnowflake(variant: number, halfWidth: number): THREE.BufferGeometry {
  const pos = getSnowflakeGeom(variant).getAttribute('position')
  const positions: number[] = []
  const indices: number[] = []
  for (let i = 0; i + 1 < pos.count; i += 2) {
    const ax = pos.getX(i)
    const ay = pos.getY(i)
    const bx = pos.getX(i + 1)
    const by = pos.getY(i + 1)
    const dx = bx - ax
    const dy = by - ay
    const span = Math.hypot(dx, dy) || 1
    const px = (-dy / span) * halfWidth
    const py = (dx / span) * halfWidth
    const base = positions.length / 3
    positions.push(ax + px, ay + py, 0, ax - px, ay - py, 0, bx + px, by + py, 0, bx - px, by - py, 0)
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
  }
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geom.setIndex(indices)
  return geom
}

/** Shin crystals, the same frost cubes and spear flakes the ice bolt already draws, grown large enough to read at ten metres. */
const SHIN_CRYSTALS: Array<{ position: [number, number, number]; rotation: [number, number, number]; scale: number; box: boolean }> = [
  { position: [-0.18, 0.34, 0.12], rotation: [0.5, 0.2, 0.7], scale: 0.34, box: false },
  { position: [0.18, 0.46, 0.04], rotation: [0.3, 0.9, 0.4], scale: 0.28, box: false },
  { position: [-0.06, 0.56, 0.16], rotation: [0.8, 0.2, 0.3], scale: 0.2, box: true },
  { position: [0.1, 0.24, 0.14], rotation: [0.4, 0.5, 1.0], scale: 0.24, box: false },
]

/** Snowflake splinters from the boreal bolt, plus one flat frost rune. The rune lies on the ground; the others stand on the body. */
const SNOW_SPLINTERS: Array<{ variant: number; position: [number, number, number]; rotation: [number, number, number]; scale: number }> = [
  { variant: 0, position: [0.05, 1.15, 0.22], rotation: [0.1, 0.3, 0.15], scale: 6 },
  { variant: 1, position: [-0.22, 0.82, 0.1], rotation: [0.5, 0.8, 0.2], scale: 4.8 },
  { variant: 2, position: [0.2, 1.42, 0], rotation: [0.2, 0.4, 0.9], scale: 4.2 },
  { variant: 3, position: [0, 0.06, 0], rotation: [-Math.PI / 2, 0, 0.3], scale: 5.5 },
]

/** How long the shimmer and the crystals take to grow back once the body is standing. */
const ICE_GROW_MS = 250
/** The own body keeps more of itself: the phone picture was almost only blue. */
const OWN_BLUE = 0.55

/** Flat on the ground while the body is thrown down. The rune (the last splinter) already lies there. */
const GROUND_FLAKES: Array<{ position: [number, number, number]; rotation: [number, number, number]; scale: number }> = [
  { position: [0.34, 0.05, 0.12], rotation: [-Math.PI / 2, 0, 0.4], scale: 3.2 },
  { position: [-0.28, 0.05, 0.18], rotation: [-Math.PI / 2, 0, 1.1], scale: 2.6 },
  { position: [0.04, 0.05, -0.3], rotation: [-Math.PI / 2, 0, 0.7], scale: 2.4 },
]

/** A knockback or a knockdown. Players are stored as pvp:<session>; village agents under their own id. */
function bodyIsDown(id: string, now: number): boolean {
  const keys = id.startsWith('pvp:') ? [id] : [id, `pvp:${id}`]
  for (const key of keys) {
    const vitals = getVillageVitals(key, now)
    if (vitals.downAt !== null || isFlinching(vitals, now)) return true
  }
  return false
}

// This is the same shader as the prewarmed impact batch. The body uniform
// replaces the per-quad attributes for these two avatar-bound surfaces.
const profile = [[.44, .015], [.33, .39], [.32, .78], [.265, .94], [.415, 1.28], [.295, 1.55]]
  .map(([r, y]) => new THREE.Vector2(r, y))

function iceSurface(kind: number) {
  const body = new THREE.Vector4(kind, 0, 0, 0)
  const material = new THREE.ShaderMaterial({
    uniforms: { body: { value: body } }, vertexShader: prismVertex, fragmentShader: prismFragment,
    transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  })
  material.forceSinglePass = true
  Object.assign(material.defaultAttributeValues, { effect: [0, 0, 0, 0] })
  return { material, body }
}

/** Cold over a chilled body. One shimmer is 60 frames. The mist thins through the last half second; the shimmer and crystals stay until the chill ends. */
export function IceFeet({ who }: { who: string }) {
  const root = useRef<THREE.Group>(null)
  const legacy = useRef<THREE.Group>(null)
  const shimmer = useRef<THREE.MeshBasicMaterial>(null)
  const shell = useMemo(() => iceSurface(7), [])
  const breath = useMemo(() => iceSurface(8), [])
  const foot = useMemo(() => new THREE.Vector3(), [])
  const feet = useMemo(() => iceSurface(2), [])
  const frostAt = useRef<number | null>(null)
  useEffect(() => () => { shell.material.dispose(); breath.material.dispose(); feet.material.dispose() }, [shell, breath, feet])
  const mistA = useRef<THREE.MeshBasicMaterial>(null)
  const mistB = useRef<THREE.MeshBasicMaterial>(null)
  const crystals = useRef<THREE.Group>(null)
  const flakes = useRef<THREE.Group>(null)
  const wasDown = useRef(false)
  const stoodAt = useRef(0)
  const snow = useMemo(() => [0, 1, 2, 3].map(variant => ribbonFromSnowflake(variant, 0.02)), [])

  useEffect(() => {
    // Same as the remote body: cosmetic meshes must not catch a VR teleport.
    root.current?.traverse(obj => {
      const mesh = obj as THREE.Mesh
      if (mesh.isMesh) mesh.raycast = () => {}
    })
  }, [])

  useFrame(state => {
    const id = who === 'self' ? getLocalSessionId() : who
    const on = Boolean(id) && iceChillActive(id)
    if (root.current) root.current.visible = on
    if (!on) { frostAt.current = null; return }
    const now = Date.now()
    const vr = useOasisVR.getState().active
    if (frostAt.current === null) frostAt.current = now
    const age = (now - frostAt.current) * .001
    const down = bodyIsDown(id, now)
    let grow = 1
    if (down) {
      wasDown.current = true
      grow = 0
    } else if (wasDown.current) {
      wasDown.current = false
      stoodAt.current = now
      grow = 0
    } else if (stoodAt.current > 0) {
      grow = Math.min(1, (now - stoodAt.current) / ICE_GROW_MS)
      if (grow >= 1) stoodAt.current = 0
    }
    const end = iceChillEnd(id)
    const left = end === null ? 0 : end - now
    const mist = left >= 500 ? 1 : Math.max(0, left / 500)
    const frame = Math.floor(state.clock.elapsedTime * 60) % 60
    const fade = frame < 30 ? frame / 30 : (60 - frame) / 30
    const blue = who === 'self' ? OWN_BLUE : 1
    // Chilling again extends the existing coat without making it blink.
    const rise = vr ? grow : Math.min(grow, age * 2.45)
    const thaw = Math.min(1, Math.max(0, left / 340))
    if (!vr) root.current?.getWorldPosition(foot)
    // The feet rotate with the avatar. Cover the diagonal of the 1.56 m square.
    const scale = root.current?.matrixWorld.getMaxScaleOnAxis() ?? 1
    feet.material.visible = !vr && frostFits(foot.x, foot.y, foot.z, Math.SQRT2 * .78 * scale)
    feet.body.set(2, age, 0, thaw * .81)
    shell.material.visible = !vr && !down
    breath.material.visible = !vr && !down && who !== 'self'
    shell.body.set(7, age, rise * 1.06, .68 * thaw * blue)
    breath.body.set(8, age, 0, .97 * rise * mist)
    if (legacy.current) legacy.current.visible = vr
    if (!vr) return
    if (shimmer.current) shimmer.current.opacity = (0.34 + fade * 0.16) * blue
    if (mistA.current) mistA.current.opacity = .28 * mist
    if (mistB.current) mistB.current.opacity = .2 * mist
    const veil = legacy.current?.children[0] as THREE.Mesh | undefined
    if (veil) {
      const fit = who === 'self' ? 0.82 : 1
      veil.scale.set(0.48 * grow * fit, 0.84 * grow * fit, 0.48 * grow * fit)
      veil.visible = grow > 0.02
    }
    if (crystals.current) {
      crystals.current.visible = grow > 0.02
      crystals.current.scale.setScalar(Math.max(grow, 0.001))
      crystals.current.rotation.y = state.clock.elapsedTime * 0.45
      crystals.current.traverse(obj => {
        const mat = (obj as THREE.Mesh).material
        if (mat && !Array.isArray(mat) && mat instanceof THREE.MeshStandardMaterial) mat.emissiveIntensity = 1.5 + fade * 1.1
      })
    }
    if (flakes.current) {
      flakes.current.rotation.y = down ? 0 : state.clock.elapsedTime * 0.25
      for (let i = 0; i < GROUND_FLAKES.length; i++) {
        const mesh = flakes.current.children[i] as THREE.Mesh | undefined
        const stand = SNOW_SPLINTERS[i]
        const flat = GROUND_FLAKES[i]
        if (!mesh || !stand) continue
        const t = grow
        mesh.position.set(
          flat.position[0] + (stand.position[0] - flat.position[0]) * t,
          flat.position[1] + (stand.position[1] - flat.position[1]) * t,
          flat.position[2] + (stand.position[2] - flat.position[2]) * t,
        )
        mesh.rotation.set(
          flat.rotation[0] + (stand.rotation[0] - flat.rotation[0]) * t,
          flat.rotation[1] + (stand.rotation[1] - flat.rotation[1]) * t,
          flat.rotation[2] + (stand.rotation[2] - flat.rotation[2]) * t,
        )
        mesh.scale.setScalar(flat.scale + (stand.scale - flat.scale) * t)
      }
    }
  })

  return (
    <group ref={root} name="ice-chill-body" visible={false}>
      <mesh material={feet.material} position={[0, .028, 0]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={2}>
        <planeGeometry args={[1.56, 1.56]} />
      </mesh>
      <mesh material={shell.material} renderOrder={2}>
        <latheGeometry args={[profile, 16]} />
      </mesh>
      <mesh position={[0, 1.55, 0]} material={breath.material} renderOrder={3}>
        <planeGeometry args={[1.3, .7]} />
      </mesh>
      <group ref={legacy} visible={false}>
        <mesh position={[0, 0.9, 0]} scale={[0.48, 0.84, 0.48]} renderOrder={2}>
          <sphereGeometry args={[1, 18, 14]} />
          <meshBasicMaterial ref={shimmer} color="#1560d4" transparent opacity={0.4} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
        <group ref={crystals}>
          {SHIN_CRYSTALS.map((crystal, index) => (
            <mesh key={index} position={crystal.position} rotation={crystal.rotation} scale={crystal.scale} renderOrder={3}>
              {crystal.box ? <boxGeometry args={[1, 1.45, 1]} /> : <octahedronGeometry args={[1, 0]} />}
              <meshStandardMaterial color="#e8f6ff" emissive="#8ec8ff" emissiveIntensity={2} metalness={0.35} roughness={0.12} toneMapped={false} />
            </mesh>
          ))}
        </group>
        <group ref={flakes}>
          {SNOW_SPLINTERS.map(flake => (
            <mesh key={flake.variant} geometry={snow[flake.variant]} position={flake.position} rotation={flake.rotation} scale={flake.scale} renderOrder={3}>
              <meshBasicMaterial color={flake.variant % 2 ? '#f4fbff' : '#b9e4ff'} side={THREE.DoubleSide} toneMapped={false} />
            </mesh>
          ))}
        </group>
        <mesh position={[-0.12, 0.3, 0]} scale={[0.72, 0.38, 0.72]} renderOrder={2}>
          <sphereGeometry args={[1, 12, 8]} />
          <meshBasicMaterial ref={mistA} color="#6aafd4" transparent opacity={0.26} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
        <mesh position={[0.16, 0.46, 0.06]} scale={[0.55, 0.32, 0.55]} renderOrder={2}>
          <sphereGeometry args={[1, 12, 8]} />
          <meshBasicMaterial ref={mistB} color="#9fd0ea" transparent opacity={0.18} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      </group>
    </group>
  )
}

export function FrozenFlameImpactMesh({ impact }: { impact: FrozenFlameImpact }) {
  const t = Math.max(0, Math.min(1, impact.age / impact.ttl))
  // Ground patch fade
  const patchAlpha = Math.max(0, (1 - t) * 0.5)
  const patchScale = 1 + t * 0.3
  // Initial burst quick
  const burstT = Math.min(1, t * 4)
  const burstAlpha = Math.max(0, 1 - burstT)

  return (
    <group position={impact.position}>
      {/* Quick frost burst */}
      <mesh scale={0.6 + burstT * 2.6}>
        <sphereGeometry args={[0.3, 14, 10]} />
        <meshBasicMaterial color="#e0f6ff" transparent opacity={burstAlpha * 0.8} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      {/* Cold ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} scale={0.5 + burstT * 2.4}>
        <ringGeometry args={[0.5, 0.65, 36]} />
        <meshBasicMaterial color="#4f8bbf" transparent opacity={burstAlpha * 0.6} depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      {/* Persistent white frost ground patch (lasts ~2s) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} scale={patchScale}>
        <circleGeometry args={[1, 32]} />
        <meshBasicMaterial color="#e0f6ff" transparent opacity={patchAlpha} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]} scale={patchScale * 0.6}>
        <circleGeometry args={[1, 32]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={patchAlpha * 0.8} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}
