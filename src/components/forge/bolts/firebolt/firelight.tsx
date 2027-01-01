import { createBoltBatch } from '../bolt-batch'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { getCastingHandWorld } from '../../combat-stance'
import { rayGroundDistance } from '../aim'
import { supportsBoltDecal } from '../terrain-support'
import type { FlyingBolt, Vec3 } from '../flight'
import { fireFragment, fireVertex } from './firelight-shader'

type Charge = { origin: THREE.Vector3; hand: boolean; start: number; duration: number }
type Burst = { at: Vec3; ground: boolean; age: number; seed: number }
export interface FireState {
  charge: Charge | null
  bursts: Burst[]
}

// Both ends of a duel draw the same flight and hit. The VR versions have
// separate rules for clearance at the controller.
export function drawsFire(bolt: FlyingBolt, vr: boolean) {
  return bolt.spell === 'firebolt' && !vr
}

const down = new THREE.Vector3(0, -1, 0)
const MAX_BURSTS = 6

export function landFire(fire: FireState, at: Vec3, actor: boolean) {
  // A floor mark on a chest, wall or raised prop would hang in mid-air.
  const above = new THREE.Vector3(...at)
  above.y += .1
  const gap = actor ? null : rayGroundDistance(above, down, .15)
  const ground = gap !== null && Math.abs(gap - .1) < .035 && supportsBoltDecal(...at)
  if (fire.bursts.length >= MAX_BURSTS) fire.bursts.shift()
  fire.bursts.push({ at, ground, age: 0, seed: at[0] * 7 + at[2] * 3 + performance.now() * .001 })
}

const { sin, cos, min, max } = Math
const X = new THREE.Vector3(1, 0, 0)
const Z = new THREE.Vector3(0, 0, 1)
const TAU = Math.PI * 2
// Each fresh burst uses at most 124 quads including the cinder glows.
// The combat layer retains 24 projectiles. Even a full set of fresh hits
// must leave space for every flying core (42 quads maximum per bolt).
const LIMIT = MAX_BURSTS * 128 + 24 * 42 + 12
const enum Shape { Core, Wake, Front, Char, Spark, Glow }

export function createFirelight() {
  const batch = createBoltBatch(LIMIT, 'firebolt-flame', fireVertex, fireFragment)
  const { quad } = batch
  const point = new THREE.PointLight(0xff7623, 0, 3.4, 0)
  point.name = 'firebolt-light'
  const right = new THREE.Vector3(), up = new THREE.Vector3(), eye = new THREE.Vector3()
  const at = new THREE.Vector3(), pos = new THREE.Vector3(), axis = new THREE.Vector3()
  const dir = new THREE.Vector3(), side = new THREE.Vector3(), high = new THREE.Vector3()
  const across = new THREE.Vector3()
  let first = true
  // Share one light. Prefer the strongest nearby source regardless of
  // packet order, so a distant incoming bolt cannot steal a close impact.
  let strongest = 0
  function flare(power: number, radius: number, camera: THREE.Camera) {
    const score = power / (1 + camera.position.distanceToSquared(at))
    if (score <= strongest) return
    strongest = score
    point.position.copy(at)
    point.intensity = power
    point.distance = radius
  }
  function streak(length: number, width: number, alpha: number, phase = 0, curl = 0) {
    across.crossVectors(eye, axis).normalize()
    quad(Shape.Spark, pos, axis, across, length, width, phase, curl, alpha)
  }

  function windup(c: Charge, now: number, camera: THREE.Camera) {
    const t = min(1, max(0, (now - c.start) / c.duration))
    at.copy(c.origin)
    if (c.hand && getCastingHandWorld(pos) && pos.distanceToSquared(at) < 2.25) {
      at.lerp(pos, 1 - t ** 4)
    }
    const size = c.hand ? 1 : .24
    const radius = (.06 + .24 * t) * size
    quad(Shape.Glow, at, right, up, radius * 2.5, radius * 2.5, t, 0, .66)
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4 + t * 2.3
      const r = (.53 - .36 * t) * size * (i % 2 ? .82 : 1)
      pos.copy(at).addScaledVector(right, r * cos(a)).addScaledVector(up, r * sin(a))
      axis.copy(right).multiplyScalar(-sin(a + .6)).addScaledVector(up, cos(a + .6))
      streak(.11 * size, .031 * size, .9, t, 1)
    }
    quad(Shape.Core, at, right, up, radius, radius, t, 0, 1)
    flare(1.2 + t * 3.8, 1.65, camera)
  }

  function flight(b: FlyingBolt, full: boolean, camera: THREE.Camera) {
    at.fromArray(b.position)
    dir.fromArray(b.velocity).normalize()
    eye.subVectors(camera.position, at).normalize()
    side.crossVectors(eye, dir)
    if (side.lengthSq() < .0001) side.copy(up)
    else side.normalize()
    high.crossVectors(dir, side).normalize()
    const style = b.design === 'C' ? 2 : b.design === 'B' ? 1 : 0
    const t = b.age, fade = min(1, max(0, (b.ttl - t) * 5))
    const near = min(1, camera.position.distanceTo(at) * .43)
    const radius = near * (.39 + .028 * sin(39 * t))
    const length = min(b.distance, style === 2 ? 3.3 : 2.6)
    pos.copy(at).addScaledVector(dir, -.5 * length)
    quad(Shape.Wake, pos, dir, side, length * .5, radius * (style === 2 ? 2.4 : 1.5), t, style, fade)
    // The solar strands orbit the core. The phoenix fans two swept wings.
    const strands = style === 2 ? 12 : style === 1 ? 8 : 3
    for (let i = 0; i < strands; i++) {
      const a = TAU * i / strands + t * 12
      const wing = (i % 2 ? -1 : 1) * (1 - .055 * i)
      axis.copy(dir).multiplyScalar(-1)
      if (style === 2) axis.addScaledVector(side, wing * (1.1 + .26 * sin(t * 22)))
      else {
        const spread = style === 1 ? .78 : .4
        axis.addScaledVector(side, spread * cos(a)).addScaledVector(high, spread * sin(a))
      }
      axis.normalize()
      const reach = min(length * .45, style === 2 ? .57 + .025 * i : .45 + .1 * i)
      pos.copy(at).addScaledVector(axis, reach * .86)
      streak(reach, radius * (style === 1 ? .13 : .21), fade * .93, a, 1)
    }
    for (let i = 0; i < (full ? 26 : 10); i++) {
      const f = (i * .618 + t * 6) % 1, a = i * 2.4
      const spread = radius * (.42 + f * (i % 3 + 1) * .68)
      pos.copy(at).addScaledVector(dir, -length * f).addScaledVector(side, spread * sin(a)).addScaledVector(high, spread * cos(a))
      axis.copy(dir)
      streak(.05 + .19 * (1 - f), .012 + .009 * (i % 3), fade * (1 - f))
    }
    quad(Shape.Glow, at, right, up, 2 * radius, 2 * radius, t, 0, fade * .65)
    quad(Shape.Core, at, right, up, radius, radius, t, style, fade)
    flare(5.5 * fade, 2.75, camera)
  }

  function burst(b: Burst, full: boolean, camera: THREE.Camera) {
    const t = b.age
    at.fromArray(b.at)
    eye.subVectors(camera.position, at).normalize()
    if (b.ground) {
      at.y += .018
      const r = 1.18 * min(1, .2 + t * 6)
      quad(Shape.Char, at, X, Z, r, r, t, 0, min(1, (1.75 - t) * 1.6))
      at.y += .08
    }
    const open = 1 - Math.exp(-t * 13)
    const wave = b.ground ? .22 + open * 2 : .94 + open * .81
    if (t < .45) {
      const fade = (1 - t / .45) ** 1.45
      quad(Shape.Front, at, right, up, wave, wave, t * 2, 0, b.ground ? fade : fade * .73)
      if (b.ground) quad(Shape.Front, at, X, Z, wave * 1.28, wave * 1.28, t * 1.7, 0, fade)
      quad(Shape.Glow, at, right, up, wave * 1.6, wave * 1.6, t, 0, .67 * fade)
      if (b.ground) quad(Shape.Core, at, right, up, .48, .48, t, 0, 1 - t * 11)
    }
    // A fast fan of curved blades breaks into slower, gravity-bound cinders.
    for (let i = 0; i < (full ? 66 : 30); i++) {
      const blade = i < 14
      const a = i * 2.4 + b.seed
      const h = (i * .723 + .12) % 1
      const life = blade ? .24 + h * .21 : .52 + .85 * h
      if (t >= life) continue
      const f = t / life
      const speed = 1.3 + ((.47 * i) % 1) * 3.6
      const vertical = (b.ground ? .18 : -.77) + h * 1.75
      axis.set(cos(a), vertical, sin(a)).normalize()
      const travel = blade ? .44 + open * (.35 + h * .68) : speed * (1 - Math.exp(-2.6 * t)) * .56
      pos.copy(at).addScaledVector(axis, travel)
      if (!blade) {
        pos.y -= 3.8 * t * t
        axis.y -= 5 * t / speed
        axis.normalize()
        if (b.ground && pos.y < b.at[1] + .02) {
          pos.y = b.at[1] + .025
          axis.copy(right)
        }
      }
      const fade = 1 - f
      const length = blade ? .46 * fade : .012 + .075 * fade ** 3
      const width = blade ? (b.ground ? .15 : .088) * fade : .019 * (1 - .5 * f)
      const alpha = !b.ground && blade ? .8 : 1
      streak(length, width, alpha * min(1, 2 * fade), a + t * 5, blade ? 1 : 0)
      if (!blade && full) quad(Shape.Glow, pos, right, up, .11, .11, t, 0, .63 * fade)
    }
    if (t < .6) flare(9 * (1 - t / .6) ** 2, 3.45, camera)
  }

  function draw(fire: FireState, bolts: FlyingBolt[], camera: THREE.Camera, dt: number, vr: boolean, full: boolean) {
    if (first) { first = false; return }
    if (!batch.mesh.visible && !fire.charge && !fire.bursts.length && !bolts.length) return
    strongest = 0
    point.intensity = 0
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    up.setFromMatrixColumn(camera.matrixWorld, 1)
    for (let i = 0; i < fire.bursts.length;) {
      const hit = fire.bursts[i]
      if (hit.age >= 1.75 || vr) fire.bursts.splice(i, 1)
      else { burst(hit, full, camera); hit.age += dt; i++ }
    }
    for (const b of bolts) if (drawsFire(b, vr)) flight(b, full, camera)
    if (fire.charge && !vr) {
      eye.setFromMatrixColumn(camera.matrixWorld, 2)
      windup(fire.charge, performance.now(), camera)
    }
    batch.flush()
  }
  return { batch, point, draw }
}

export function Firelight({ fire, fx, vr, full }: { fire: FireState; fx: { bolts: FlyingBolt[] }; vr: boolean; full: boolean }) {
  // Keep the number of scene lights fixed, including between casts. Changing
  // it on impact would recompile every lit material in the world.
  const look = useMemo(createFirelight, [])
  useEffect(() => look.batch.dispose, [look])
  useFrame(({ camera }, dt) => look.draw(fire, fx.bolts, camera, min(.1, dt), vr, full))
  return <><primitive object={look.point} /><primitive object={look.batch.mesh} /></>
}
