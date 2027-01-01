'use client'

// ░▒▓ VILLAGE GORE — blood for the village shooting gallery ▓▒░
// Every landed bolt sprays droplets along the shot (gravity, ground splats where they land) and a red
// mist puff; a knockout adds a bigger spray and a pool spreading under the body. Splats and pools dry
// up after a while. One instanced mesh per kind, capped, and no work at all while nothing is flying.

import { DRAWN_AT_ONCE } from '@/lib/forge/scene-warmup-parts'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { getVillageCorpseCenter, onVillageHit, type VillageHitEvent } from '@/lib/village/village-combat'
import { getPlayerAvatarPose } from '@/lib/player-avatar-runtime'
import { bloodMaterial, sprayFor } from './blood'
import { getVillageAnchors } from './village-actions'

const MAX_DROPS = 600
const MAX_SPLATS = 220
const MAX_PUFFS = 10
const MAX_POOLS = 8
const GRAVITY = -13
const SPLAT_LIFE_S = 45
const POOL_LIFE_S = 30
const PUFF_LIFE_S = 0.32
const ignoreRay = () => {}

interface Drop { alive: boolean; p: THREE.Vector3; v: THREE.Vector3; size: number; ground: number }
interface Splat { alive: boolean; x: number; y: number; z: number; size: number; rot: number; age: number; grow: number }
interface Puff { alive: boolean; p: THREE.Vector3; age: number; size: number }
interface Pool { alive: boolean; x: number; y: number; z: number; size: number; age: number; rot: number }

const _eye = new THREE.Vector3()
const _across = new THREE.Vector3()
const _normal = new THREE.Vector3()
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _dir = new THREE.Vector3()
const _zero = new THREE.Matrix4().makeScale(0, 0, 0)

const _down = new THREE.Raycaster()
const _from = new THREE.Vector3()
const DOWN = new THREE.Vector3(0, -1, 0)
const _hits: THREE.Intersection[] = []
const _stack: THREE.Object3D[] = []
/** The highest upward-facing world surface at (x, z) a little above `ground` (not bodies, not the gore itself). */
function surfaceUnder(scene: THREE.Object3D, x: number, z: number, ground: number, gore: ReadonlySet<THREE.Object3D>): number {
  _from.set(x, ground + 0.6, z)
  _down.set(_from, DOWN)
  _down.far = 1.2
  // Plain meshes only, walked by hand: instanced meshes (a forest, a crowd of rocks) would be tested instance by instance
  // on every hit, a machine-gun burst paying it each round (Merge Goat, 69c5eac1); hidden branches are skipped whole.
  _hits.length = 0
  _stack.length = 0
  _stack.push(...scene.children)
  while (_stack.length) {
    const o = _stack.pop()!
    if (!o.visible || gore.has(o)) continue
    const m = o as THREE.Mesh
    if (m.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) _down.intersectObject(o, false, _hits)
    for (const child of o.children) _stack.push(child)
  }
  _hits.sort((a, b) => a.distance - b.distance)
  for (const hit of _hits) {
    const n = hit.face?.normal
    if (n && hit.object.matrixWorld) {
      const up = n.clone().transformDirection(hit.object.matrixWorld).y
      if (up < 0.6) continue
    }
    if (hit.point.y > ground + 0.5) continue
    return Math.max(ground, hit.point.y)
  }
  return ground
}

export function VillageGore() {
  const dropsRef = useRef<THREE.InstancedMesh>(null)
  const splatsRef = useRef<THREE.InstancedMesh>(null)
  const poolsRef = useRef<THREE.InstancedMesh>(null)
  const puffRefs = useRef<Array<THREE.Mesh | null>>([])
  const scene = useThree(state => state.scene)

  const sim = useMemo(() => ({
    drops: Array.from({ length: MAX_DROPS }, (): Drop => ({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), size: 0, ground: 0 })),
    splats: Array.from({ length: MAX_SPLATS }, (): Splat => ({ alive: false, x: 0, y: 0, z: 0, size: 0, rot: 0, age: 0, grow: 0 })),
    puffs: Array.from({ length: MAX_PUFFS }, (): Puff => ({ alive: false, p: new THREE.Vector3(), age: 0, size: 0 })),
    pools: Array.from({ length: MAX_POOLS }, (): Pool => ({ alive: false, x: 0, y: 0, z: 0, size: 0, age: 0, rot: 0 })),
    nextDrop: 0, nextSplat: 0, nextPuff: 0, nextPool: 0,
    active: false,
  }), [])

  const geometries = useMemo(() => ({
    drop: new THREE.PlaneGeometry(2, 2),
    blob: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    puff: new THREE.PlaneGeometry(2, 2),
  }), [])
  const materials = useMemo(() => ({
    drop: bloodMaterial('jet'), splat: bloodMaterial('stain'), pool: bloodMaterial('pool'),
  }), [])
  const puffMaterials = useMemo(() => Array.from({ length: MAX_PUFFS }, () => bloodMaterial('mist')), [])

  // Instances start as identity matrices (a unit blob at the origin): hide them all until used.
  useLayoutEffect(() => {
    for (const [mesh, count] of [[dropsRef.current, MAX_DROPS], [splatsRef.current, MAX_SPLATS], [poolsRef.current, MAX_POOLS]] as const) {
      if (!mesh) continue
      for (let i = 0; i < count; i++) mesh.setMatrixAt(i, _zero)
      mesh.instanceMatrix.needsUpdate = true
    }
  }, [])

  useEffect(() => () => {
    Object.values(geometries).forEach(geometry => geometry.dispose())
    Object.values(materials).forEach(material => material.dispose())
    puffMaterials.forEach(material => material.dispose())
  }, [geometries, materials, puffMaterials])

  useEffect(() => {
    const addSplat = (x: number, y: number, z: number, size: number, grow = 0) => {
      const s = sim.splats[sim.nextSplat]
      sim.nextSplat = (sim.nextSplat + 1) % MAX_SPLATS
      Object.assign(s, { alive: true, x, y: y + 0.004 + Math.random() * 0.006, z, size, rot: Math.random() * Math.PI * 2, age: 0, grow })
    }

    const spray = (event: VillageHitEvent) => {
      // A village agent stands at its desk; a party player has no desk: its feet are under the wound.
      const anchor: [number, number, number] | undefined = getVillageAnchors()[event.agentId]
        ?? (event.at ? [event.at[0], event.ground ?? event.at[1] - 1.05, event.at[2]] : undefined)
      if (!anchor) return
      // The top surface under the wound, not the ground's own height: the plaza's disc lies ~5 cm above the ground, and
      // blood laid under it showed or hid as the view turned (the owner, 5 Dec). Found once per hit.
      const gore = new Set<THREE.Object3D>([dropsRef.current, splatsRef.current, poolsRef.current, ...puffRefs.current].filter((m): m is THREE.Mesh => Boolean(m)))
      const ground = surfaceUnder(scene, anchor[0], anchor[2], anchor[1], gore)
      const at = event.at ? new THREE.Vector3(...event.at) : new THREE.Vector3(anchor[0], anchor[1] + 1.1, anchor[2])
      // The shot's direction: from the shooter to the wound; blood leaves through the back.
      const pose = getPlayerAvatarPose()
      if (event.from) _dir.set(at.x - event.from[0], 0, at.z - event.from[2])
      else if (pose) _dir.set(at.x - pose.position[0], 0, at.z - pose.position[2])
      else _dir.set(0, 0, 1)
      if (_dir.lengthSq() < 1e-4) _dir.set(0, 0, 1)
      _dir.normalize()
      const { count, radius, extra, speed: maxSpeed, spread, mist, stain } = sprayFor(event.amount, event.lethal)
      if (!count) return
      for (let i = 0; i < count; i++) {
        const d = sim.drops[sim.nextDrop]
        sim.nextDrop = (sim.nextDrop + 1) % MAX_DROPS
        // Mostly out the back, a fan of it sideways and up; a little spits back towards the shooter, slowly.
        const backwards = Math.random() < 0.08
        const speed = backwards ? 1 + Math.random() * 1.5 : 1.5 + Math.random() * (maxSpeed - 1.5)
        const back = backwards ? -.5 : 1
        const jet = i % 5
        const wobble = .22 + .76 * Math.random()
        const side = spread * ((jet - 2) * .19 + wobble * (Math.random() - .5))
        d.v.set(_dir.x * back + _dir.z * side, .12 + .95 * Math.random(), _dir.z * back - _dir.x * side)
        d.v.normalize().multiplyScalar(speed)
        d.p.set(at.x + (Math.random() - .5) * .12, at.y + (Math.random() - .5) * .16, at.z + (Math.random() - .5) * .12)
        d.size = radius + Math.random() ** 1.6 * extra
        d.ground = ground
        d.alive = true
      }
      for (let i = 0; i < (event.lethal ? 3 : 1); i++) {
        const puff = sim.puffs[sim.nextPuff]
        sim.nextPuff = (sim.nextPuff + 1) % MAX_PUFFS
        puff.alive = true
        puff.age = -i * 0.06
        puff.size = mist * (1 + i * 0.4)
        puff.p.copy(at).addScaledVector(_dir, 0.15 + i * 0.25)
      }
      // A splash right under the wound, and on a knockout a pool spreading under the body.
      addSplat(at.x + _dir.x * 0.5, ground, at.z + _dir.z * 0.5, stain * 1.48)
      if (event.lethal) {
        const dirX = _dir.x
        const dirZ = _dir.z
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2
          const r = 0.8 + Math.random() * 2.2
          addSplat(anchor[0] + dirX * 1.2 + Math.cos(a) * r, ground, anchor[2] + dirZ * 1.2 + Math.sin(a) * r, 0.2 + Math.random() * 0.45)
        }
        // The pool spreads from under the body once it has landed (VillageCorpseDrop reports where).
        window.setTimeout(() => {
          const center = getVillageCorpseCenter(event.agentId)
          const pool = sim.pools[sim.nextPool]
          sim.nextPool = (sim.nextPool + 1) % MAX_POOLS
          const x = center ? center[0] : anchor[0] + dirX * 0.75
          const z = center ? center[2] : anchor[2] + dirZ * 0.75
          Object.assign(pool, { alive: true, x, y: ground + 0.012, z, size: 2.04 + Math.random() * .58, age: 0, rot: Math.random() * Math.PI * 2 })
          sim.active = true
        }, 1100)
      }
      sim.active = true
    }

    ;(sim as unknown as { addSplat: typeof addSplat }).addSplat = addSplat
    return onVillageHit(spray)
  }, [sim, scene])

  const warm = useRef(true)
  useFrame(({ camera }, rawDelta) => {
    // Prewarm the mist offscreen and submit degenerate instances once.
    if (warm.current) {
      warm.current = false
      const puff = puffRefs.current[0]
      if (puff && !sim.active) {
        puff.visible = true
        puff.scale.setScalar(0)
        sim.active = true
        return
      }
    }
    if (!sim.active) return
    const delta = Math.min(rawDelta, 0.05)
    const drops = dropsRef.current
    const splats = splatsRef.current
    const pools = poolsRef.current
    if (!drops || !splats || !pools) return
    const addSplat = (sim as unknown as { addSplat?: (x: number, y: number, z: number, size: number) => void }).addSplat
    let anything = false

    let dropCount = 0, splatCount = 0, poolCount = 0
    _eye.setFromMatrixPosition(camera.matrixWorld)
    // Droplets: fly, fall, and leave a splat where some of them land.
    for (let i = 0; i < MAX_DROPS; i++) {
      const d = sim.drops[i]
      if (!d.alive) continue
      anything = true
      d.v.y += GRAVITY * delta
      d.v.multiplyScalar(1 - 0.6 * delta)
      d.p.addScaledVector(d.v, delta)
      if (d.p.y <= d.ground + 0.01) {
        d.alive = false
        if (addSplat && Math.random() < 0.6) addSplat(d.p.x, d.ground, d.p.z, .065 + d.size * (5 + 9 * Math.random()))
        continue
      }
      // Stretch along the velocity: streaks, not beads.
      const speed = d.v.length()
      _dir.copy(d.v).normalize()
      _normal.subVectors(_eye, d.p).normalize()
      _across.crossVectors(_dir, _normal)
      const projected = _across.length()
      if (projected < .0001) _across.setFromMatrixColumn(camera.matrixWorld, 0)
      else _across.multiplyScalar(1 / projected)
      _dir.crossVectors(_normal, _across).normalize()
      _m.makeBasis(_across, _dir, _normal)
      _s.set(d.size * 1.27, d.size + Math.min(.195, speed * projected * .022), 1)
      _m.scale(_s).setPosition(d.p)
      drops.setMatrixAt(dropCount++, _m)
    }
    drops.count = dropCount
    drops.instanceMatrix.needsUpdate = true

    // Mist puffs.
    for (let i = 0; i < MAX_PUFFS; i++) {
      const puff = sim.puffs[i]
      const mesh = puffRefs.current[i]
      if (!mesh) continue
      if (!puff.alive) { mesh.visible = false; continue }
      puff.age += delta
      if (puff.age >= PUFF_LIFE_S) { puff.alive = false; mesh.visible = false; continue }
      anything = true
      const t = Math.max(0, puff.age) / PUFF_LIFE_S
      mesh.visible = puff.age >= 0
      mesh.quaternion.copy(camera.quaternion)
      mesh.position.copy(puff.p)
      mesh.scale.setScalar(puff.size * (0.4 + t * 1.3))
      puffMaterials[i].uniforms.age.value = t
    }

    // Splats: pop in, sit, then shrink away.
    for (let i = 0; i < MAX_SPLATS; i++) {
      const s = sim.splats[i]
      if (!s.alive) continue
      anything = true
      s.age += delta
      if (s.age >= SPLAT_LIFE_S) { s.alive = false; continue }
      const popIn = Math.min(1, s.age / 0.12)
      const fade = s.age > SPLAT_LIFE_S - 4 ? (SPLAT_LIFE_S - s.age) / 4 : 1
      const size = s.size * popIn * fade
      _q.setFromAxisAngle(_up, s.rot)
      _s.set(size, 1, size * 0.85)
      _m.compose(_dir.set(s.x, s.y, s.z), _q, _s)
      splats.setMatrixAt(splatCount++, _m)
    }
    splats.count = splatCount
    splats.instanceMatrix.needsUpdate = true

    // Pools: spread over two seconds, then dry up at the end.
    for (let i = 0; i < MAX_POOLS; i++) {
      const p = sim.pools[i]
      if (!p.alive) continue
      anything = true
      p.age += delta
      if (p.age >= POOL_LIFE_S) { p.alive = false; continue }
      const spread = 1 - Math.pow(1 - Math.min(1, p.age / 2.2), 3)
      const fade = p.age > POOL_LIFE_S - 5 ? (POOL_LIFE_S - p.age) / 5 : 1
      const size = p.size * spread * fade
      _q.setFromAxisAngle(_up, p.rot)
      _s.set(size, 1, size * 0.8)
      _m.compose(_dir.set(p.x, p.y, p.z), _q, _s)
      pools.setMatrixAt(poolCount++, _m)
    }
    pools.count = poolCount
    pools.instanceMatrix.needsUpdate = true

    if (!anything) sim.active = false
  })

  return (
    <group name="village-gore" userData={DRAWN_AT_ONCE}>
      <instancedMesh ref={dropsRef} args={[geometries.drop, materials.drop, MAX_DROPS]} raycast={ignoreRay} frustumCulled={false} renderOrder={2} />
      <instancedMesh ref={splatsRef} args={[geometries.blob, materials.splat, MAX_SPLATS]} raycast={ignoreRay} frustumCulled={false} renderOrder={1} />
      <instancedMesh ref={poolsRef} args={[geometries.blob, materials.pool, MAX_POOLS]} raycast={ignoreRay} frustumCulled={false} renderOrder={1} />
      {puffMaterials.map((material, i) => (
        <mesh key={i} ref={el => { puffRefs.current[i] = el }} raycast={ignoreRay} frustumCulled={false} geometry={geometries.puff} material={material} visible={false} renderOrder={3} />
      ))}
    </group>
  )
}
