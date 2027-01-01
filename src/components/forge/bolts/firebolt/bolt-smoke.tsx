'use client'
// ░▒▓ FIREBOLT SMOKE — grey-black smoke lifting off a firebolt's path for a second or two ▓▒░
// The owner, 5 Dec: "a smoke trail on the firebolt", with a graphics setting so phones can drop it. Every firebolt design
// leaves it (the comet's old puffs were one sphere mesh each and lived 1 s). Here all of it is one point cloud: one draw
// call, a fixed pool, no allocation per puff. Settings → Graphics → "Firebolt smoke" turns it off; on a phone, and with
// the flop saver's particles tier off, puffs come further apart and live shorter.

import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

import { FLOP_PARTICLE_SHARE } from '@/lib/flop-saver'
import { isProbablyMobileDevice } from '@/lib/mobile-controls'
import { useFlopCaps } from '@/lib/use-flop-caps'
import { VR_BOLT_SMOKE } from './vr-firebolt-look'

type Vec3 = [number, number, number]

const MAX_PUFFS = 320
const SPACING_M = 0.3
const LIFE_S = 1.7
const START_SIZE_M = 0.28
const END_SIZE_M = 1.05
const PEAK_ALPHA = 0.5

/** What the layer allows right now (set by <BoltSmoke>; off until it mounts). */
const config = {
  on: false,
  spacing: SPACING_M,
  life: LIFE_S,
  startSize: START_SIZE_M,
  endSize: END_SIZE_M,
  peakAlpha: PEAK_ALPHA,
  fadeInRate: 8,
}
/** How far each bolt has gone since its last puff. */
const carry = new Map<string, number>()

interface Pool {
  count: number
  pos: Float32Array
  vel: Float32Array
  age: Float32Array
  life: Float32Array
  opacity: Float32Array
  seed: Float32Array
}
const pool: Pool = {
  count: 0,
  pos: new Float32Array(MAX_PUFFS * 3),
  vel: new Float32Array(MAX_PUFFS * 3),
  age: new Float32Array(MAX_PUFFS),
  life: new Float32Array(MAX_PUFFS),
  opacity: new Float32Array(MAX_PUFFS),
  seed: new Float32Array(MAX_PUFFS),
}

function addPuff(x: number, y: number, z: number, opacity: number): void {
  // Full: the oldest goes (slot 0 is not always the oldest after swaps, but close enough for smoke).
  const i = pool.count < MAX_PUFFS ? pool.count++ : Math.floor(Math.random() * MAX_PUFFS)
  pool.pos[i * 3] = x + (Math.random() - 0.5) * 0.08
  pool.pos[i * 3 + 1] = y + (Math.random() - 0.5) * 0.08
  pool.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.08
  // It lifts and drifts a little.
  pool.vel[i * 3] = (Math.random() - 0.5) * 0.25
  pool.vel[i * 3 + 1] = 0.35 + Math.random() * 0.3
  pool.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.25
  pool.age[i] = 0
  pool.opacity[i] = opacity
  pool.life[i] = config.life * (0.8 + Math.random() * 0.4)
  pool.seed[i] = Math.random() * 100
}

/** A firebolt moved from `from` to `to` this frame: puffs along the way, one every `spacing` metres. */
export function emitBoltSmoke(boltId: string, from: Vec3, to: Vec3, opacity = 1): void {
  if (!config.on) return
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2]
  const length = Math.hypot(dx, dy, dz)
  if (length <= 0) return
  let along = config.spacing - (carry.get(boltId) ?? config.spacing)
  for (; along <= length; along += config.spacing) {
    const t = along / length
    addPuff(from[0] + dx * t, from[1] + dy * t, from[2] + dz * t, opacity)
  }
  carry.set(boltId, length - (along - config.spacing))
  if (carry.size > 64) carry.delete(carry.keys().next().value as string)
}

/** How many puffs are in the air (page probes). */
export function boltSmokeCount(): number { return pool.count }

/** The bolt is gone (it hit, or ran out). */
export function endBoltSmoke(boltId: string): void {
  carry.delete(boltId)
}

const VERTEX = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute float aSeed;
uniform float uHalfHeight;
varying float vAlpha;
varying float vSeed;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * projectionMatrix[1][1] * uHalfHeight / max(0.1, -mv.z);
  vAlpha = aAlpha;
  vSeed = aSeed;
}`
const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
varying float vSeed;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  // A lumpy edge, different per puff, so the trail does not read as a row of discs.
  float lump = sin(p.x * 5.0 + vSeed) * sin(p.y * 4.3 + vSeed * 1.7) * 0.18;
  float a = smoothstep(1.0, 0.15, r + lump) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor * (0.75 + 0.35 * (1.0 - r)), a);
}`

/** Mounted once in the bolt layer. */
export function BoltSmoke({ enabled, vr = false }: { enabled: boolean; vr?: boolean }) {
  const { particles } = useFlopCaps()
  const size = useThree(state => state.size)
  const dpr = useThree(state => state.viewport.dpr)
  const points = useMemo(() => {
    const geometry = new THREE.BufferGeometry()
    const attr = (array: Float32Array, n: number) => new THREE.BufferAttribute(array, n).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('position', attr(new Float32Array(MAX_PUFFS * 3), 3))
    geometry.setAttribute('aSize', attr(new Float32Array(MAX_PUFFS), 1))
    geometry.setAttribute('aAlpha', attr(new Float32Array(MAX_PUFFS), 1))
    geometry.setAttribute('aSeed', attr(new Float32Array(MAX_PUFFS), 1))
    geometry.setDrawRange(0, 0)
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uColor: { value: new THREE.Color('#3a3633') }, uHalfHeight: { value: 360 } },
      transparent: true,
      depthWrite: false,
    })
    const cloud = new THREE.Points(geometry, material)
    cloud.name = 'firebolt-smoke'
    cloud.frustumCulled = false
    return cloud
  }, [])

  useEffect(() => () => { points.geometry.dispose(); (points.material as THREE.Material).dispose() }, [points])

  useEffect(() => {
    const phone = isProbablyMobileDevice()
    const thin = (phone ? 1.6 : 1) * (particles ? 1 : 1 / FLOP_PARTICLE_SHARE) * (vr ? VR_BOLT_SMOKE.spacingMul : 1)
    config.on = enabled
    config.spacing = SPACING_M * thin
    config.life = LIFE_S * (vr ? VR_BOLT_SMOKE.lifeMul : (phone || !particles ? 0.7 : 1))
    config.startSize = vr ? VR_BOLT_SMOKE.startSize : START_SIZE_M
    config.endSize = vr ? VR_BOLT_SMOKE.endSize : END_SIZE_M
    config.peakAlpha = vr ? VR_BOLT_SMOKE.peakAlpha : PEAK_ALPHA
    config.fadeInRate = vr ? VR_BOLT_SMOKE.fadeInRate : 8
    ;(points.material as THREE.ShaderMaterial).uniforms.uColor.value.set(vr ? VR_BOLT_SMOKE.color : '#3a3633')
    if (!enabled) { pool.count = 0; carry.clear() }
    return () => { config.on = false }
  }, [enabled, particles, vr, points])

  useEffect(() => {
    ;(points.material as THREE.ShaderMaterial).uniforms.uHalfHeight.value = (size.height * dpr) / 2
  }, [points, size.height, dpr])

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1)
    const geometry = points.geometry
    if (pool.count === 0) { geometry.setDrawRange(0, 0); return }
    const position = geometry.getAttribute('position') as THREE.BufferAttribute
    const sizeAttr = geometry.getAttribute('aSize') as THREE.BufferAttribute
    const alpha = geometry.getAttribute('aAlpha') as THREE.BufferAttribute
    const seed = geometry.getAttribute('aSeed') as THREE.BufferAttribute
    const p = position.array as Float32Array, s = sizeAttr.array as Float32Array, a = alpha.array as Float32Array, sd = seed.array as Float32Array
    let i = 0
    while (i < pool.count) {
      pool.age[i] += delta
      if (pool.age[i] >= pool.life[i]) {
        // Swap the last one in.
        const last = --pool.count
        if (i !== last) {
          for (let k = 0; k < 3; k++) { pool.pos[i * 3 + k] = pool.pos[last * 3 + k]; pool.vel[i * 3 + k] = pool.vel[last * 3 + k] }
          pool.age[i] = pool.age[last]; pool.life[i] = pool.life[last]; pool.seed[i] = pool.seed[last]
          pool.opacity[i] = pool.opacity[last]
        }
        continue
      }
      const drag = 1 - 0.9 * delta
      pool.vel[i * 3] *= drag; pool.vel[i * 3 + 2] *= drag
      pool.pos[i * 3] += pool.vel[i * 3] * delta
      pool.pos[i * 3 + 1] += pool.vel[i * 3 + 1] * delta
      pool.pos[i * 3 + 2] += pool.vel[i * 3 + 2] * delta
      const t = pool.age[i] / pool.life[i]
      p[i * 3] = pool.pos[i * 3]; p[i * 3 + 1] = pool.pos[i * 3 + 1]; p[i * 3 + 2] = pool.pos[i * 3 + 2]
      s[i] = config.startSize + (config.endSize - config.startSize) * Math.sqrt(t)
      // In quickly (it starts inside the flame on desktop, gentler behind the flame in VR), then thins away.
      a[i] = config.peakAlpha * pool.opacity[i] * Math.min(1, t * config.fadeInRate) * Math.pow(1 - t, 1.6)
      sd[i] = pool.seed[i]
      i++
    }
    geometry.setDrawRange(0, pool.count)
    position.needsUpdate = true; sizeAttr.needsUpdate = true; alpha.needsUpdate = true; seed.needsUpdate = true
  })

  return <primitive object={points} />
}
