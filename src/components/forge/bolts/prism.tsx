import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { getCastingHandWorld } from '../combat-stance'
import { rayGroundDistance } from './aim'
import { createBoltBatch } from './bolt-batch'
import type { FlyingBolt, Vec3 } from './flight'
import { frostFits, iceRootHeight } from './ice-support'
import { supportsBoltDecal } from './terrain-support'
import { prismFragment, prismVertex } from './prism-shader'

const { min, max, sin, cos, exp } = Math
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1)
const upAxis = new THREE.Vector3(0, 1, 0)
const webRadius = 1.66
const down = new THREE.Vector3(0, -1, 0)
const enum Shape { Shard, Mist, Rime, Facet, Star }

interface Contact {
  at: THREE.Vector3
  floor: THREE.Vector3 | null
  age: number
  seed: number
  web: boolean
  roots: Float32Array
  ring: number
}
export interface PrismState {
  charge: { origin: THREE.Vector3; hand: boolean; start: number; duration: number } | null
  contacts: Contact[]
}
interface Flights { bolts: FlyingBolt[] }

// Sample terrain only at impact. A high air burst has no floor decal.
function stone(at: THREE.Vector3, drop: number) {
  const top = at.clone()
  top.y += .4
  const gap = rayGroundDistance(top, down, drop + .4)
  if (gap === null || gap < .01) return null
  top.y -= gap
  if (!supportsBoltDecal(top.x, top.y, top.z)) return null
  top.y += .026
  return top
}

function spoke(seed: number, i: number, pos: THREE.Vector3, center: THREE.Vector3) {
  const a = i * 2.4 + seed, d = .66 + .47 * sin(i * 3.78) ** 2
  pos.copy(center)
  pos.x += cos(a) * d
  pos.z += sin(a) * d
  return d
}

export function landPrism(state: PrismState, position: Vec3) {
  const at = new THREE.Vector3(...position)
  const floor = stone(at, 2.25)
  const seed = at.x * 17 + at.z * 31 + performance.now() * .004
  if (state.contacts.length >= 8) state.contacts.shift()
  // A painted tile can stop midway through the ring. Test each root
  // once at impact, not just the centre of the web.
  const roots = new Float32Array(13)
  const web = !!floor && frostFits(floor.x, floor.y - .026, floor.z, webRadius)
  let ring = 0
  if (floor) {
    const pos = new THREE.Vector3()
    for (let i = 0; i < 13; i++) {
      spoke(seed, i, pos, floor)
      const y = iceRootHeight(pos.x, pos.z)
      // No detached spires on another ledge below or above this strike.
      if (Math.abs(y - (floor.y - .026)) > .05 || !supportsBoltDecal(pos.x, y, pos.z)) continue
      roots[i] = y
      ring |= 1 << i
    }
  }
  state.contacts.push({ at, floor, seed, web, roots, ring, age: 0 })
}

export function createPrism() {
  // At most 24 flying spears and eight simultaneous impacts.
  const batch = createBoltBatch(3072, 'ice-prisms', prismVertex, prismFragment)
  batch.mesh.material.uniforms.body = { value: new THREE.Vector4(0, 0, 0, 0) }
  const { quad } = batch
  const light = new THREE.PointLight(0x71daff, 0, 3.8, 0)
  const right = new THREE.Vector3(), up = new THREE.Vector3(), eye = new THREE.Vector3()
  const at = new THREE.Vector3(), cross = new THREE.Vector3()
  const pos = new THREE.Vector3(), dir = new THREE.Vector3()
  const view = new THREE.Vector3()
  let first = true, best = 0

  function illuminate(p: THREE.Vector3, power: number) {
    const score = power / (1 + eye.distanceToSquared(p))
    if (score <= best) return
    best = score
    light.position.copy(p)
    light.intensity = power
  }
  function sprite(shape: Shape, p: THREE.Vector3, size: number, alpha: number, age = 0) {
    quad(shape, p, right, up, size, size, age, 0, alpha)
  }
  function blade(p: THREE.Vector3, along: THREE.Vector3, length: number, width: number, alpha: number) {
    view.subVectors(eye, p).normalize()
    cross.crossVectors(view, along).normalize()
    if (cross.lengthSq() < .001) cross.copy(right)
    quad(Shape.Shard, p, along, cross, length, width, 0, 0, alpha)
    sprite(Shape.Star, p, width * .75, .67 * alpha)
  }

  const radial = new THREE.Vector3(), edge = new THREE.Vector3(), tangent = new THREE.Vector3()
  const base = new THREE.Vector3(), centre = new THREE.Vector3(), axis = new THREE.Vector3()
  const spin = new THREE.Vector3(), ortho = new THREE.Vector3()
  // Five gleaming faces around an off-centre waist, each running to a
  // long point in front and a short one behind. Rotate in world space.
  function lance(p: THREE.Vector3, along: THREE.Vector3, length: number, width: number, roll: number, alpha: number) {
    if (alpha <= 0 || length < .001) return
    tangent.crossVectors(along, Math.abs(along.y) < .96 ? upAxis : X).normalize()
    ortho.crossVectors(along, tangent)
    for (let i = 0; i < 5; i++) {
      const a = i * 2 * Math.PI / 5 + roll
      radial.copy(tangent).multiplyScalar(cos(a)).addScaledVector(ortho, sin(a))
      edge.crossVectors(along, radial)
      base.copy(p).addScaledVector(along, -.46 * length).addScaledVector(radial, width * .809017)
      for (let side = -1; side <= 1; side += 2) {
        axis.copy(p).addScaledVector(along, side * length).sub(base).multiplyScalar(.5)
        centre.copy(base).add(axis)
        view.subVectors(eye, centre).normalize()
        cross.crossVectors(edge, axis).multiplyScalar(side).normalize()
        if (cross.dot(view) < 0) continue
        const sheen = .5 + .5 * (cross.y * .78 - cross.x * .53 + cross.z * .3)
        quad(Shape.Facet, centre, axis, edge, 1, width * .587785, sheen, side, alpha)
      }
    }
  }

  function charge(c: NonNullable<PrismState['charge']>) {
    const t = min(1, max(0, (performance.now() - c.start) / c.duration))
    at.copy(c.origin)
    if (c.hand && getCastingHandWorld(pos) && pos.distanceToSquared(at) < 2.25) at.lerp(pos, 1 - t ** 4)
    const s = c.hand ? 1 : .22
    sprite(Shape.Mist, at, s * .55, .81, t)
    for (let i = 0; i < 6; i++) {
      const f = i * Math.PI / 3 + t * .83
      dir.copy(right).multiplyScalar(cos(f)).addScaledVector(up, sin(f))
      pos.copy(at).addScaledVector(dir, (.39 - t * .23) * s)
      blade(pos, dir, s * t * .14, .052 * s, .95)
    }
    spin.copy(up).addScaledVector(right, .26 * sin(7 * t)).normalize()
    lance(at, spin, (.028 + t * .17) * s, .083 * s, 4 * t, 1)
    illuminate(at, t * 3)
  }

  function flight(b: FlyingBolt, full: boolean) {
    const t = b.age, fade = min(1, (b.ttl - t) * 5)
    at.fromArray(b.position)
    dir.fromArray(b.velocity).normalize()
    illuminate(at, 5 * fade)
    const spiral = b.design === 'C', fan = b.design === 'B'
    for (let i = 0; i < (full ? 17 : 9); i++) {
      const f = (i * .618 + t * 5) % 1, angle = i * 2.4 + t * 5
      const spread = (.12 + .45 * f) * (spiral ? 1.36 : .78)
      pos.copy(at).addScaledVector(dir, -f * min(b.distance, 3.5))
      pos.addScaledVector(right, spread * cos(angle)).addScaledVector(up, spread * sin(angle))
      sprite(Shape.Mist, pos, .24 + f * .38, (1 - f) * .52 * fade, f)
      if (i % 4 === 0) {
        spin.copy(dir).addScaledVector(up, sin(angle + t*17)).addScaledVector(right, cos(angle - t*12)).normalize()
        lance(pos, spin, .17 * (1 - f), .046, angle, (1 - f) * fade)
      } else {
        blade(pos, dir, (fan ? .35 : .14) * (1 - f), .027, (1 - f) * fade)
        sprite(Shape.Star, pos, .045, .92 * fade * sin(angle * 4) ** 2)
      }
    }
    lance(at, dir, fan ? .78 : .98, fan ? .225 : .174, t * 13, fade)
    pos.copy(at).addScaledVector(dir, fan ? .74 : .94)
    sprite(Shape.Star, pos, .12, fade)
  }

  function freeze(h: Contact, full: boolean) {
    const t = h.age, fade = min(1, (1.72 - t) * 2)
    if (h.floor) {
      if (h.web) quad(Shape.Rime, h.floor, X, Z, webRadius, webRadius, t, 0, fade)
      for (let i = 0; i < (full ? 13 : 7); i++) {
        if (!(h.ring & (1 << i))) continue
        const a = i * 2.4 + h.seed, d = spoke(h.seed, i, pos, h.floor)
        const rise = min(1, max(0, (t - d * .115) * 9))
        const size = (.17 + .39 * sin(i * 8) ** 2) * rise * fade
        if (size <= 0) continue
        dir.set(.52 * cos(a), 1, .52 * sin(a)).normalize()
        pos.y = h.roots[i]
        pos.addScaledVector(dir, size * .82)
        blade(pos, dir, size, size * .34, .94 * fade)
      }
    }
    if (t >= 1.15) return
    illuminate(h.at, 8 * exp(-4 * t))
    for (let i = 0; i < (full ? 36 : 18); i++) {
      const a = i * 2.4 + h.seed, f = (i * .71) % 1
      dir.set(cos(a), f * 1.75 - .35, sin(a)).normalize()
      pos.copy(h.at).addScaledVector(dir, (.39 + f * 1.38) * (1 - exp(-t * 6)))
      if (i % 3 === 0) {
        pos.y += t * .3
        sprite(Shape.Mist, pos, .24 + .71 * t, .42 * (1 - t / 1.15), t + i)
      } else {
        pos.y -= 2.8 * t * t
        if (h.floor && pos.y < h.floor.y) continue
        spin.copy(dir).addScaledVector(right, sin(a + 13*t)).addScaledVector(up, cos(a - 9*t)).normalize()
        if (i % 4 === 1) {
          lance(pos, spin, .15 * (1 - t), .056, a + 10*t, 1 - t)
          sprite(Shape.Star, pos, .072, 1 - t)
        } else blade(pos, spin, .23 * (1 - t), .068, 1 - t)
      }
    }
  }

  function draw(state: PrismState, fx: Flights, camera: THREE.Camera, dt: number, vr: boolean, full: boolean) {
    if (first) { first = false; return }
    if (!batch.mesh.visible && !state.charge && !state.contacts.length && !fx.bolts.length) return
    light.intensity = best = 0
    eye.setFromMatrixPosition(camera.matrixWorld)
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    up.setFromMatrixColumn(camera.matrixWorld, 1)
    if (vr) state.contacts.length = 0
    else {
      for (let i = 0; i < state.contacts.length;) {
        const h = state.contacts[i]
        if (h.age >= 1.72) { state.contacts.splice(i, 1); continue }
        freeze(h, full)
        h.age += dt
        i++
      }
      for (const b of fx.bolts) if (b.spell === 'ice-bolt') flight(b, full)
      if (state.charge) charge(state.charge)
    }
    batch.flush()
  }
  return { batch, light, draw }
}

export function Prism({ state, fx, vr, full }: { state: PrismState; fx: Flights; vr: boolean; full: boolean }) {
  const look = useMemo(createPrism, [])
  useEffect(() => look.batch.dispose, [look])
  useFrame(({ camera }, dt) => look.draw(state, fx, camera, min(.1, dt), vr, full))
  return <><primitive object={look.light} /><primitive object={look.batch.mesh} /></>
}
