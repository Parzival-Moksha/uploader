'use client'

// ░▒▓ POWERJUMP VFX (SkyLeapBurst) ▓▒░
// Three-phase original procedural VFX for Powerjump (spell id 'sky-leap'):
// 1. Take-off at the feet: electric cyan-gold double shockwave ring + rising thrust cone + streaking sparks.
// 2. Follows the body up: twin helical energy ribbons & wake sparks tracking the jumper's live feet (local or remote).
// 3. On landing: kinetic ground shockwave ring + radial impact sparks, scaled by impact speed.
// Pooled, zero per-frame React state, flop-saver aware, and shader-warmed before first cast (BoltWarmup pattern).
import { DRAWN_AT_ONCE } from '@/lib/forge/scene-warmup-parts'
import { memo, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { flopParticleAmount } from '@/lib/flop-saver'
import { precompileArrivalShaders } from '@/lib/forge/scene-warmup'
import { readPowerjumpTarget } from '@/lib/forge/powerjump-signal'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { useFlopCaps } from '@/lib/use-flop-caps'
import {
  createAscentHelixMaterial,
  createLandingShockMaterial,
  createSparkStreakMaterial,
  createTakeoffConeMaterial,
  createTakeoffShockMaterial,
} from './powerjump-shaders'
import type { SkyLeapEvent, SkyLeapLandEvent } from './useSkyLeap'

const TAKEOFF_LIFE_S = 0.65
const FIZZLE_LIFE_S = 0.36
const LAND_LIFE_S = 0.68
const BODY_TRAIL_MAX_S = 1.65
const POOL = 4
const TAKEOFF_SPARKS_MAX = 28
const LAND_SPARKS_MAX = 22
const WAKE_SPARKS_MAX = 24
const WARM_Y = -1000
const WARM_SHADER_WAIT_MS = 4000

const _dummy = new THREE.Object3D()
const _up = new THREE.Vector3(0, 1, 0)
const _dir = new THREE.Vector3()
const _quat = new THREE.Quaternion()

interface SparkState {
  px: number; py: number; pz: number
  vx: number; vy: number; vz: number
  age: number; ttl: number
  scale: number; mix: number
  active: boolean
}

interface TakeoffSlot {
  group: THREE.Group
  shock: THREE.Mesh
  shockMat: THREE.ShaderMaterial
  cone: THREE.Mesh
  coneMat: THREE.ShaderMaterial
  sparks: THREE.InstancedMesh
  sparkLife: THREE.InstancedBufferAttribute
  sparkMix: THREE.InstancedBufferAttribute
  particles: SparkState[]
  age: number
  ttl: number
  fizzle: boolean
}

interface BodyTrailSlot {
  group: THREE.Group
  helix: THREE.Mesh
  helixMat: THREE.ShaderMaterial
  sparks: THREE.InstancedMesh
  sparkLife: THREE.InstancedBufferAttribute
  sparkMix: THREE.InstancedBufferAttribute
  particles: SparkState[]
  sourceId: string
  active: boolean
  age: number
  emitAccum: number
  nextSpark: number
  lastX: number
  lastY: number
  lastZ: number
  fadeOut: boolean
  fadeAge: number
}

interface LandSlot {
  group: THREE.Group
  shock: THREE.Mesh
  shockMat: THREE.ShaderMaterial
  sparks: THREE.InstancedMesh
  sparkLife: THREE.InstancedBufferAttribute
  sparkMix: THREE.InstancedBufferAttribute
  particles: SparkState[]
  age: number
  strength: number
}

function makeSparkArray(count: number): SparkState[] {
  return Array.from({ length: count }, () => ({
    px: 0, py: 0, pz: 0,
    vx: 0, vy: 0, vz: 0,
    age: 1, ttl: 1,
    scale: 1, mix: 0,
    active: false,
  }))
}

function makeSparkGeo(): THREE.PlaneGeometry {
  return new THREE.PlaneGeometry(0.11, 0.42)
}

function createInstancedSparks(baseGeo: THREE.PlaneGeometry, mat: THREE.ShaderMaterial, count: number) {
  const geo = baseGeo.clone()
  const lifeArr = new Float32Array(count)
  const mixArr = new Float32Array(count)
  const sparkLife = new THREE.InstancedBufferAttribute(lifeArr, 1)
  const sparkMix = new THREE.InstancedBufferAttribute(mixArr, 1)
  geo.setAttribute('aLife', sparkLife)
  geo.setAttribute('aMix', sparkMix)
  const mesh = new THREE.InstancedMesh(geo, mat, count)
  mesh.frustumCulled = false
  mesh.count = count
  _dummy.position.set(0, 0, 0)
  _dummy.scale.set(0, 0, 0)
  _dummy.updateMatrix()
  for (let i = 0; i < count; i += 1) mesh.setMatrixAt(i, _dummy.matrix)
  mesh.instanceMatrix.needsUpdate = true
  return { mesh, sparkLife, sparkMix }
}

function resolveBodyPos(sourceId: string): [number, number, number] | null {
  const registered = readPowerjumpTarget(sourceId)
  if (registered) return registered
  if (sourceId === 'local') return getPlayerAvatarPose()?.position ?? null
  return null
}

/** Off-screen shader warmup matching Perf's BoltWarmup: compiles programs async, draws 3 frames, hides forever. */
const PowerjumpWarmup = memo(function PowerjumpWarmup({
  shockGeo,
  coneGeo,
  helixGeo,
  sparkGeo,
  sparkMat,
}: {
  shockGeo: THREE.PlaneGeometry
  coneGeo: THREE.CylinderGeometry
  helixGeo: THREE.CylinderGeometry
  sparkGeo: THREE.PlaneGeometry
  sparkMat: THREE.ShaderMaterial
}) {
  const groupRef = useRef<THREE.Group>(null)
  const mats = useMemo(() => {
    const takeoffShock = createTakeoffShockMaterial()
    takeoffShock.uniforms.uProgress.value = 0.25
    const cone = createTakeoffConeMaterial()
    cone.uniforms.uProgress.value = 0.25
    const helix = createAscentHelixMaterial()
    helix.uniforms.uTime.value = 0.2
    helix.uniforms.uIntensity.value = 0.8
    const landShock = createLandingShockMaterial()
    landShock.uniforms.uProgress.value = 0.25
    return { takeoffShock, cone, helix, landShock }
  }, [])

  const warmSparks = useMemo(() => {
    const built = createInstancedSparks(sparkGeo, sparkMat, 1)
    built.sparkLife.setX(0, 0.8)
    built.sparkLife.needsUpdate = true
    _dummy.position.set(0, 0.2, 0)
    _dummy.rotation.set(0, 0, 0)
    _dummy.scale.set(1, 1, 1)
    _dummy.updateMatrix()
    built.mesh.setMatrixAt(0, _dummy.matrix)
    built.mesh.instanceMatrix.needsUpdate = true
    return built
  }, [sparkGeo, sparkMat])

  useEffect(() => () => {
    mats.takeoffShock.dispose()
    mats.cone.dispose()
    mats.helix.dispose()
    mats.landShock.dispose()
    warmSparks.mesh.geometry.dispose()
  }, [mats, warmSparks])

  useEffect(() => {
    const g = groupRef.current
    if (!g) return
    let cancelled = false
    let raf = 0
    g.visible = false
    g.traverse(object => { object.frustumCulled = false })
    void precompileArrivalShaders(g, WARM_SHADER_WAIT_MS).then(() => {
      if (cancelled) return
      g.visible = true
      let frames = 0
      raf = requestAnimationFrame(function tick() {
        if (cancelled) return
        frames += 1
        if (frames < 4) { raf = requestAnimationFrame(tick); return }
        g.visible = false
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      g.visible = false
    }
  }, [])

  return (
    <group ref={groupRef} visible={false} name="powerjump-warmup" position={[0, WARM_Y, 0]}>
      <mesh geometry={shockGeo} material={mats.takeoffShock} />
      <mesh geometry={coneGeo} material={mats.cone} />
      <mesh geometry={helixGeo} material={mats.helix} />
      <mesh geometry={shockGeo} material={mats.landShock} />
      <primitive object={warmSparks.mesh} />
    </group>
  )
})

export function SkyLeapBurst() {
  const root = useRef<THREE.Group>(null)
  const takeoffSlots = useRef<TakeoffSlot[]>([])
  const trailSlots = useRef<BodyTrailSlot[]>([])
  const landSlots = useRef<LandSlot[]>([])
  const nextTakeoff = useRef(0)
  const nextTrail = useRef(0)
  const nextLand = useRef(0)
  const caps = useFlopCaps()
  const capsRef = useRef(caps)
  capsRef.current = caps

  const shared = useMemo(() => {
    const shockGeo = new THREE.PlaneGeometry(4.4, 4.4)
    shockGeo.rotateX(-Math.PI / 2)
    const coneGeo = new THREE.CylinderGeometry(0.15, 0.78, 1.85, 24, 1, true)
    coneGeo.translate(0, 0.925, 0)
    const helixGeo = new THREE.CylinderGeometry(0.56, 0.34, 1.75, 24, 1, true)
    helixGeo.translate(0, 0.9, 0)
    const sparkGeo = makeSparkGeo()
    const sparkMat = createSparkStreakMaterial()
    return { shockGeo, coneGeo, helixGeo, sparkGeo, sparkMat }
  }, [])

  useEffect(() => {
    const host = root.current
    if (!host) return

    const takeoffs: TakeoffSlot[] = []
    const trails: BodyTrailSlot[] = []
    const lands: LandSlot[] = []

    for (let i = 0; i < POOL; i += 1) {
      const group = new THREE.Group()
      group.visible = false
      const shockMat = createTakeoffShockMaterial()
      const shock = new THREE.Mesh(shared.shockGeo, shockMat)
      shock.frustumCulled = false
      shock.position.y = 0.04
      const coneMat = createTakeoffConeMaterial()
      const cone = new THREE.Mesh(shared.coneGeo, coneMat)
      cone.frustumCulled = false
      const sparksBuilt = createInstancedSparks(shared.sparkGeo, shared.sparkMat, TAKEOFF_SPARKS_MAX)
      group.add(shock, cone, sparksBuilt.mesh)
      host.add(group)
      takeoffs.push({
        group,
        shock,
        shockMat,
        cone,
        coneMat,
        sparks: sparksBuilt.mesh,
        sparkLife: sparksBuilt.sparkLife,
        sparkMix: sparksBuilt.sparkMix,
        particles: makeSparkArray(TAKEOFF_SPARKS_MAX),
        age: TAKEOFF_LIFE_S,
        ttl: TAKEOFF_LIFE_S,
        fizzle: false,
      })

      const tGroup = new THREE.Group()
      tGroup.visible = false
      const helixMat = createAscentHelixMaterial()
      const helix = new THREE.Mesh(shared.helixGeo, helixMat)
      helix.frustumCulled = false
      const tSparks = createInstancedSparks(shared.sparkGeo, shared.sparkMat, WAKE_SPARKS_MAX)
      tGroup.add(helix, tSparks.mesh)
      host.add(tGroup)
      trails.push({
        group: tGroup,
        helix,
        helixMat,
        sparks: tSparks.mesh,
        sparkLife: tSparks.sparkLife,
        sparkMix: tSparks.sparkMix,
        particles: makeSparkArray(WAKE_SPARKS_MAX),
        sourceId: '',
        active: false,
        age: 0,
        emitAccum: 0,
        nextSpark: 0,
        lastX: 0,
        lastY: 0,
        lastZ: 0,
        fadeOut: false,
        fadeAge: 0,
      })

      const lGroup = new THREE.Group()
      lGroup.visible = false
      const lShockMat = createLandingShockMaterial()
      const lShock = new THREE.Mesh(shared.shockGeo, lShockMat)
      lShock.frustumCulled = false
      lShock.position.y = 0.04
      const lSparks = createInstancedSparks(shared.sparkGeo, shared.sparkMat, LAND_SPARKS_MAX)
      lGroup.add(lShock, lSparks.mesh)
      host.add(lGroup)
      lands.push({
        group: lGroup,
        shock: lShock,
        shockMat: lShockMat,
        sparks: lSparks.mesh,
        sparkLife: lSparks.sparkLife,
        sparkMix: lSparks.sparkMix,
        particles: makeSparkArray(LAND_SPARKS_MAX),
        age: LAND_LIFE_S,
        strength: 1,
      })
    }

    takeoffSlots.current = takeoffs
    trailSlots.current = trails
    landSlots.current = lands

    const onLeap = (event: Event) => {
      const d = (event as CustomEvent<SkyLeapEvent>).detail
      if (!d) return
      const fizzle = Boolean(d.fizzle)
      const slot = takeoffSlots.current[nextTakeoff.current % POOL]
      nextTakeoff.current += 1
      slot.age = 0
      slot.ttl = fizzle ? FIZZLE_LIFE_S : TAKEOFF_LIFE_S
      slot.fizzle = fizzle
      slot.group.position.set(d.x, d.y, d.z)
      slot.group.visible = true
      slot.shock.rotation.y = Math.random() * Math.PI * 2
      slot.shockMat.uniforms.uProgress.value = 0
      slot.shockMat.uniforms.uFizzle.value = fizzle ? 1 : 0
      slot.cone.visible = !fizzle
      slot.cone.rotation.y = Math.random() * Math.PI * 2
      slot.coneMat.uniforms.uProgress.value = 0
      slot.coneMat.uniforms.uFizzle.value = fizzle ? 1 : 0

      const sparkBudget = fizzle
        ? Math.min(8, TAKEOFF_SPARKS_MAX)
        : Math.max(8, Math.min(TAKEOFF_SPARKS_MAX, flopParticleAmount(TAKEOFF_SPARKS_MAX, capsRef.current.particles)))
      for (let i = 0; i < TAKEOFF_SPARKS_MAX; i += 1) {
        const p = slot.particles[i]
        if (i >= sparkBudget) {
          p.active = false
          slot.sparkLife.setX(i, 0)
          continue
        }
        const a = (i / sparkBudget) * Math.PI * 2 + (Math.random() - 0.5) * 0.35
        const upward = !fizzle && i % 2 === 0
        const radial = fizzle ? (0.8 + Math.random() * 0.9) : upward ? (1.2 + Math.random() * 1.4) : (2.6 + Math.random() * 2.4)
        p.px = Math.cos(a) * 0.25
        p.py = 0.08 + Math.random() * 0.14
        p.pz = Math.sin(a) * 0.25
        p.vx = Math.cos(a) * radial
        p.vy = fizzle ? (-0.5 - Math.random() * 0.8) : upward ? (3.4 + Math.random() * 3.0) : (-0.7 + Math.random() * 1.4)
        p.vz = Math.sin(a) * radial
        p.age = 0
        p.ttl = fizzle ? (0.22 + Math.random() * 0.12) : (0.36 + Math.random() * 0.28)
        p.scale = fizzle ? 0.55 : (0.75 + Math.random() * 0.75)
        p.mix = upward ? 0.2 + Math.random() * 0.3 : 0.6 + Math.random() * 0.4
        p.active = true
      }

      if (fizzle) return

      // Attach or refresh a live-tracking ascending body trail for this jumper.
      const sourceId = d.sourceId || 'local'
      let trail = trailSlots.current.find(s => s.active && s.sourceId === sourceId)
      if (!trail) {
        trail = trailSlots.current[nextTrail.current % POOL]
        nextTrail.current += 1
        for (const p of trail.particles) p.active = false
      }
      trail.sourceId = sourceId
      trail.active = true
      trail.fadeOut = false
      trail.fadeAge = 0
      trail.age = 0
      trail.emitAccum = 0
      trail.lastX = d.x
      trail.lastY = d.y
      trail.lastZ = d.z
      trail.group.position.set(0, 0, 0)
      trail.helix.position.set(d.x, d.y, d.z)
      trail.helixMat.uniforms.uTime.value = 0
      trail.helixMat.uniforms.uIntensity.value = 1
      trail.group.visible = true
    }

    const onLand = (event: Event) => {
      const d = (event as CustomEvent<SkyLeapLandEvent>).detail
      if (!d) return
      const sourceId = d.sourceId || 'local'
      for (const t of trailSlots.current) {
        if (t.active && t.sourceId === sourceId) {
          t.fadeOut = true
          t.fadeAge = 0
        }
      }

      const slot = landSlots.current[nextLand.current % POOL]
      nextLand.current += 1
      const strength = Math.max(0.7, Math.min(1.35, (d.impactSpeed || 6) / 8))
      slot.age = 0
      slot.strength = strength
      slot.group.position.set(d.x, d.y, d.z)
      slot.group.visible = true
      slot.shock.rotation.y = Math.random() * Math.PI * 2
      slot.shock.scale.setScalar(1.0 + strength * 0.25)
      slot.shockMat.uniforms.uProgress.value = 0
      slot.shockMat.uniforms.uStrength.value = strength

      const sparkBudget = Math.max(8, Math.min(LAND_SPARKS_MAX, flopParticleAmount(LAND_SPARKS_MAX, capsRef.current.particles)))
      for (let i = 0; i < LAND_SPARKS_MAX; i += 1) {
        const p = slot.particles[i]
        if (i >= sparkBudget) {
          p.active = false
          slot.sparkLife.setX(i, 0)
          continue
        }
        const a = (i / sparkBudget) * Math.PI * 2 + (Math.random() - 0.5) * 0.3
        const spd = (2.2 + Math.random() * 2.4) * strength
        p.px = Math.cos(a) * 0.22
        p.py = 0.06
        p.pz = Math.sin(a) * 0.22
        p.vx = Math.cos(a) * spd
        p.vy = (1.2 + Math.random() * 2.0) * Math.min(1.2, strength)
        p.vz = Math.sin(a) * spd
        p.age = 0
        p.ttl = 0.32 + Math.random() * 0.22
        p.scale = (0.65 + Math.random() * 0.65) * Math.min(1.25, strength)
        p.mix = 0.45 + Math.random() * 0.55
        p.active = true
      }
    }

    window.addEventListener('oasis:sky-leap', onLeap)
    window.addEventListener('oasis:sky-leap-land', onLand)
    return () => {
      window.removeEventListener('oasis:sky-leap', onLeap)
      window.removeEventListener('oasis:sky-leap-land', onLand)
      for (const s of takeoffs) {
        host.remove(s.group)
        s.shockMat.dispose()
        s.coneMat.dispose()
        s.sparks.geometry.dispose()
      }
      for (const t of trails) {
        host.remove(t.group)
        t.helixMat.dispose()
        t.sparks.geometry.dispose()
      }
      for (const l of lands) {
        host.remove(l.group)
        l.shockMat.dispose()
        l.sparks.geometry.dispose()
      }
      takeoffSlots.current = []
      trailSlots.current = []
      landSlots.current = []
    }
  }, [shared])

  useEffect(() => () => {
    shared.shockGeo.dispose()
    shared.coneGeo.dispose()
    shared.helixGeo.dispose()
    shared.sparkGeo.dispose()
    shared.sparkMat.dispose()
  }, [shared])

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.08)

    // 1. Take-off shockwave, thrust cone, and radial/rising sparks.
    for (const s of takeoffSlots.current) {
      if (!s.group.visible) continue
      s.age += dt
      if (s.age >= s.ttl) { s.group.visible = false; continue }
      const t = s.age / s.ttl
      s.shockMat.uniforms.uProgress.value = t
      s.shock.scale.setScalar((s.fizzle ? 0.48 : 0.72) + t * (s.fizzle ? 0.45 : 0.9))

      if (!s.fizzle) {
        s.coneMat.uniforms.uProgress.value = t
        const coneEase = 1 - Math.pow(1 - t, 2.4)
        s.cone.scale.set(0.75 + coneEase * 0.65, 0.35 + coneEase * 1.25, 0.75 + coneEase * 0.65)
        s.cone.position.y = coneEase * 0.45
        s.cone.rotation.y += dt * 3.8
      }

      const damping = Math.exp(-3.4 * dt)
      for (let i = 0; i < TAKEOFF_SPARKS_MAX; i += 1) {
        const p = s.particles[i]
        if (!p.active) {
          s.sparkLife.setX(i, 0)
          continue
        }
        p.age += dt
        if (p.age >= p.ttl) {
          p.active = false
          s.sparkLife.setX(i, 0)
          continue
        }
        p.px += p.vx * dt
        p.py += p.vy * dt
        p.pz += p.vz * dt
        p.vx *= damping
        p.vz *= damping
        p.vy = p.vy * Math.exp(-1.8 * dt) + (s.fizzle ? -3.0 : 1.1) * dt
        const life = 1 - p.age / p.ttl
        _dummy.position.set(p.px, p.py, p.pz)
        _dir.set(p.vx, p.vy, p.vz)
        const spd = _dir.length()
        if (spd > 0.05) {
          _dir.divideScalar(spd)
          _quat.setFromUnitVectors(_up, _dir)
          _dummy.quaternion.copy(_quat)
        }
        const stretch = Math.min(2.4, 0.65 + spd * 0.25)
        _dummy.scale.set(p.scale * (0.4 + life * 0.6), p.scale * stretch * life, p.scale)
        _dummy.updateMatrix()
        s.sparks.setMatrixAt(i, _dummy.matrix)
        s.sparkLife.setX(i, life)
        s.sparkMix.setX(i, p.mix)
      }
      s.sparks.instanceMatrix.needsUpdate = true
      s.sparkLife.needsUpdate = true
      s.sparkMix.needsUpdate = true
    }

    // 2. Ascending body-following helix aura and wake sparks.
    const wakeBudget = Math.max(8, Math.min(WAKE_SPARKS_MAX, flopParticleAmount(WAKE_SPARKS_MAX, capsRef.current.particles)))
    for (const t of trailSlots.current) {
      if (!t.group.visible) continue
      t.age += dt
      const livePos = resolveBodyPos(t.sourceId)
      if (livePos) {
        t.lastX = livePos[0]
        t.lastY = livePos[1]
        t.lastZ = livePos[2]
      }
      t.helix.position.set(t.lastX, t.lastY, t.lastZ)
      t.helix.rotation.y += dt * 5.2

      if (t.age >= BODY_TRAIL_MAX_S && !t.fadeOut) {
        t.fadeOut = true
        t.fadeAge = 0
      }

      let helixPower = 0
      if (!t.fadeOut) {
        // Blazing bright on ascent, smoothly tapering over the arc.
        const riseT = Math.min(1, t.age / 0.95)
        helixPower = Math.max(0.22, 1 - riseT * 0.72) * (1 - Math.max(0, (t.age - 1.15) / 0.5))
      } else {
        t.fadeAge += dt
        helixPower = Math.max(0, 0.55 * (1 - t.fadeAge / 0.24))
      }

      t.helix.visible = helixPower > 0.01
      t.helixMat.uniforms.uTime.value = t.age
      t.helixMat.uniforms.uIntensity.value = helixPower
      t.helix.scale.set(0.92 + helixPower * 0.18, 0.88 + helixPower * 0.24, 0.92 + helixPower * 0.18)

      // Continuously shed luminous wake sparks from the rising feet/ankles.
      if (!t.fadeOut && t.age < 1.25) {
        t.emitAccum += dt * (wakeBudget * 1.4)
        while (t.emitAccum >= 1) {
          t.emitAccum -= 1
          const idx = t.nextSpark % wakeBudget
          t.nextSpark += 1
          const p = t.particles[idx]
          const a = Math.random() * Math.PI * 2
          const r = 0.16 + Math.random() * 0.28
          p.px = t.lastX + Math.cos(a) * r
          p.py = t.lastY + 0.1 + Math.random() * 0.5
          p.pz = t.lastZ + Math.sin(a) * r
          p.vx = Math.cos(a) * (0.4 + Math.random() * 0.55)
          p.vy = -1.2 - Math.random() * 1.3
          p.vz = Math.sin(a) * (0.4 + Math.random() * 0.55)
          p.age = 0
          p.ttl = 0.28 + Math.random() * 0.22
          p.scale = 0.55 + Math.random() * 0.55
          p.mix = Math.random()
          p.active = true
        }
      }

      let anySpark = false
      for (let i = 0; i < WAKE_SPARKS_MAX; i += 1) {
        const p = t.particles[i]
        if (!p.active) {
          t.sparkLife.setX(i, 0)
          continue
        }
        p.age += dt
        if (p.age >= p.ttl) {
          p.active = false
          t.sparkLife.setX(i, 0)
          continue
        }
        anySpark = true
        p.px += p.vx * dt
        p.py += p.vy * dt
        p.pz += p.vz * dt
        const life = 1 - p.age / p.ttl
        _dummy.position.set(p.px, p.py, p.pz)
        _dir.set(p.vx, p.vy, p.vz).normalize()
        _quat.setFromUnitVectors(_up, _dir)
        _dummy.quaternion.copy(_quat)
        _dummy.scale.set(p.scale * life, p.scale * 1.35 * life, p.scale)
        _dummy.updateMatrix()
        t.sparks.setMatrixAt(i, _dummy.matrix)
        t.sparkLife.setX(i, life)
        t.sparkMix.setX(i, p.mix)
      }
      t.sparks.instanceMatrix.needsUpdate = true
      t.sparkLife.needsUpdate = true
      t.sparkMix.needsUpdate = true

      if (t.fadeOut && helixPower <= 0.01 && !anySpark) {
        t.active = false
        t.group.visible = false
      }
    }

    // 3. Landing shockwave ring and ground-burst sparks.
    for (const l of landSlots.current) {
      if (!l.group.visible) continue
      l.age += dt
      if (l.age >= LAND_LIFE_S) { l.group.visible = false; continue }
      const t = l.age / LAND_LIFE_S
      l.shockMat.uniforms.uProgress.value = t

      const drag = Math.exp(-4.2 * dt)
      for (let i = 0; i < LAND_SPARKS_MAX; i += 1) {
        const p = l.particles[i]
        if (!p.active) {
          l.sparkLife.setX(i, 0)
          continue
        }
        p.age += dt
        if (p.age >= p.ttl) {
          p.active = false
          l.sparkLife.setX(i, 0)
          continue
        }
        p.px += p.vx * dt
        p.py = Math.max(0.02, p.py + p.vy * dt)
        p.pz += p.vz * dt
        p.vx *= drag
        p.vz *= drag
        p.vy -= 7.5 * dt
        const life = 1 - p.age / p.ttl
        _dummy.position.set(p.px, p.py, p.pz)
        _dir.set(p.vx, p.vy, p.vz)
        const spd = _dir.length()
        if (spd > 0.05) {
          _dir.divideScalar(spd)
          _quat.setFromUnitVectors(_up, _dir)
          _dummy.quaternion.copy(_quat)
        }
        _dummy.scale.set(p.scale * (0.45 + life * 0.55), p.scale * Math.min(2.0, 0.55 + spd * 0.22) * life, p.scale)
        _dummy.updateMatrix()
        l.sparks.setMatrixAt(i, _dummy.matrix)
        l.sparkLife.setX(i, life)
        l.sparkMix.setX(i, p.mix)
      }
      l.sparks.instanceMatrix.needsUpdate = true
      l.sparkLife.needsUpdate = true
      l.sparkMix.needsUpdate = true
    }
  })

  return (
    <group ref={root} name="powerjump-vfx-layer" userData={DRAWN_AT_ONCE}>
      <PowerjumpWarmup
        shockGeo={shared.shockGeo}
        coneGeo={shared.coneGeo}
        helixGeo={shared.helixGeo}
        sparkGeo={shared.sparkGeo}
        sparkMat={shared.sparkMat}
      />
    </group>
  )
}
