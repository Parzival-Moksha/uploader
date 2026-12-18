'use client'

// The Sky Leap's air-burst: a pale ring that opens under the feet and a puff of motes that drift down and out, about
// half a second, additive and small so it stays subtle ("oasis:sky-leap", sent by useSkyLeap). A fizzle (no mana) is a
// dimmer, smaller ring that does not rise. A pool of three: a fast double press reuses the oldest.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { SkyLeapEvent } from './useSkyLeap'

const LIFE_S = 0.5
const POOL = 3
const MOTES = 14

interface Slot { group: THREE.Group; ring: THREE.Mesh; motes: THREE.Points; dirs: Float32Array; age: number; fizzle: boolean }

export function SkyLeapBurst() {
  const root = useRef<THREE.Group>(null)
  const slots = useRef<Slot[]>([])
  const next = useRef(0)

  const parts = useMemo(() => {
    const ringGeo = new THREE.RingGeometry(0.55, 0.7, 40)
    ringGeo.rotateX(-Math.PI / 2)
    const ringMat = new THREE.MeshBasicMaterial({ color: '#cfeaff', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    const moteGeo = new THREE.BufferGeometry()
    moteGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MOTES * 3), 3))
    const moteMat = new THREE.PointsMaterial({ color: '#e6f4ff', size: 0.09, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
    return { ringGeo, ringMat, moteGeo, moteMat }
  }, [])

  useEffect(() => {
    const host = root.current
    if (!host) return
    const made: Slot[] = []
    for (let i = 0; i < POOL; i += 1) {
      const group = new THREE.Group()
      group.visible = false
      const ring = new THREE.Mesh(parts.ringGeo, parts.ringMat.clone())
      const motes = new THREE.Points(parts.moteGeo.clone(), parts.moteMat.clone())
      motes.frustumCulled = false
      ring.frustumCulled = false
      group.add(ring, motes)
      host.add(group)
      made.push({ group, ring, motes, dirs: new Float32Array(MOTES * 3), age: LIFE_S, fizzle: false })
    }
    slots.current = made
    const onLeap = (event: Event) => {
      const d = (event as CustomEvent<SkyLeapEvent>).detail
      if (!d) return
      const slot = slots.current[next.current % POOL]
      next.current += 1
      slot.age = 0
      slot.fizzle = d.fizzle
      slot.group.position.set(d.x, d.y, d.z)
      slot.group.visible = true
      // Motes leave in a ring, a little downward (the air pushed under the feet).
      for (let i = 0; i < MOTES; i += 1) {
        const a = (i / MOTES) * Math.PI * 2 + Math.random() * 0.4
        const speed = 0.8 + Math.random() * 0.9
        slot.dirs[i * 3] = Math.cos(a) * speed
        slot.dirs[i * 3 + 1] = -0.5 - Math.random() * 0.9
        slot.dirs[i * 3 + 2] = Math.sin(a) * speed
      }
    }
    window.addEventListener('oasis:sky-leap', onLeap)
    return () => {
      window.removeEventListener('oasis:sky-leap', onLeap)
      for (const s of made) {
        host.remove(s.group)
        ;(s.ring.material as THREE.Material).dispose()
        s.motes.geometry.dispose()
        ;(s.motes.material as THREE.Material).dispose()
      }
      slots.current = []
    }
  }, [parts])

  useEffect(() => () => { parts.ringGeo.dispose(); parts.ringMat.dispose(); parts.moteGeo.dispose(); parts.moteMat.dispose() }, [parts])

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.1)
    for (const s of slots.current) {
      if (!s.group.visible) continue
      s.age += dt
      if (s.age >= LIFE_S) { s.group.visible = false; continue }
      const t = s.age / LIFE_S
      const strength = s.fizzle ? 0.35 : 1
      s.ring.scale.setScalar((s.fizzle ? 0.6 : 0.8) + t * (s.fizzle ? 1.0 : 2.2))
      ;(s.ring.material as THREE.MeshBasicMaterial).opacity = (1 - t) * (1 - t) * 0.7 * strength
      const pos = s.motes.geometry.getAttribute('position') as THREE.BufferAttribute
      for (let i = 0; i < MOTES; i += 1) {
        pos.setXYZ(i, s.dirs[i * 3] * s.age * (s.fizzle ? 0.5 : 1), s.dirs[i * 3 + 1] * s.age * (s.fizzle ? 0.2 : 1), s.dirs[i * 3 + 2] * s.age * (s.fizzle ? 0.5 : 1))
      }
      pos.needsUpdate = true
      ;(s.motes.material as THREE.PointsMaterial).opacity = (1 - t) * 0.8 * strength
    }
  })

  return <group ref={root} />
}
