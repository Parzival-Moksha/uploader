'use client'

// The ground melts into the next one, like the sky (the owner, 2026-11-20: "it would be super cool if it could
// be the same as for changing the sky where it kind of melts from one to the other"). BaseGround mounts this for
// 3 s with the OLD ground texture on a plane over the new one; a noise mask in world space eats it away, with
// a hot rim on each patch (Glitch: square blocks). The style follows Settings > VFX > Sky change; Off skips.
// Lit like the ground (a MeshStandardMaterial with a discard added), so the old ground does not jump in brightness.

import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import type { SkyTransitionStyle } from './SkyTransition'
import { HORIZON_FRAGMENT, HORIZON_UNIFORMS, HORIZON_VARYING, HORIZON_VERTEX } from '../../lib/forge/horizon-ground'
import { GROUND_FADE_END, GROUND_FADE_START } from '../../lib/forge/ground-span'

// 3 s, as long as the sky change and its sound.
const DURATION = 3.0

// The Ground texture spell's bucket (Full paint) fills from where it was clicked: the next melt rolls out from that
// point as a wave, its edge still the noisy burning rim (Anorak, 1 Dec: "the brush nuke made legible"). Taken by the
// next melt that starts within 2 s; any other ground change melts as before.
let nextOrigin: { x: number; z: number; at: number } | null = null
export function setNextGroundFadeOrigin(x: number, z: number): void { nextOrigin = { x, z, at: performance.now() } }
function takeGroundFadeOrigin(): { x: number; z: number } | null {
  const o = nextOrigin
  nextOrigin = null
  return o && performance.now() - o.at < 2000 ? { x: o.x, z: o.z } : null
}

export function GroundFade({ texture, color, size, y, style, onDone, camXZ = null }: {
  texture: THREE.Texture | null
  color: string
  size: number
  y: number
  style: Exclude<SkyTransitionStyle, 'off'>
  onDone: () => void
  /** Set on the slide stage, so the melt fades out with the ground instead of ending in a line. */
  camXZ?: THREE.Vector2 | null
}) {
  const start = useRef(performance.now())
  const origin = useMemo(() => takeGroundFadeOrigin(), [])
  const uniforms = useMemo(() => ({ uProgress: { value: 0 }, uStyle: { value: style === 'glitch' ? 1 : 0 }, uOrigin: { value: new THREE.Vector2(origin?.x ?? 0, origin?.z ?? 0) }, uWave: { value: origin ? 1 : 0 }, uFade0: { value: GROUND_FADE_START }, uFade1: { value: GROUND_FADE_END } }), [style, origin])
  const material = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ map: texture, color: texture ? '#ffffff' : color, roughness: 1, metalness: 0, envMapIntensity: 0.15, side: THREE.DoubleSide, transparent: Boolean(camXZ), depthWrite: !camXZ })
    m.onBeforeCompile = shader => {
      shader.uniforms.uProgress = uniforms.uProgress
      shader.uniforms.uStyle = uniforms.uStyle
      shader.uniforms.uOrigin = uniforms.uOrigin
      shader.uniforms.uWave = uniforms.uWave
      if (camXZ) {
        shader.uniforms.uFade0 = uniforms.uFade0
        shader.uniforms.uFade1 = uniforms.uFade1
        shader.uniforms.uCamXZ = { value: camXZ }
      }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nvarying vec2 vGroundXZ;${camXZ ? `\n${HORIZON_VARYING}` : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;${camXZ ? `\n${HORIZON_VERTEX}` : ''}`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec2 vGroundXZ;
uniform float uProgress;
uniform float uStyle;
uniform vec2 uOrigin;
uniform float uWave;${camXZ ? `\n${HORIZON_VARYING}\n${HORIZON_UNIFORMS}` : ''}
float gfHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gfNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gfHash(i), gfHash(i + vec2(1.0, 0.0)), u.x), mix(gfHash(i + vec2(0.0, 1.0)), gfHash(i + vec2(1.0, 1.0)), u.x), u.y); }
float gfFbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * gfNoise(p); p *= 2.03; a *= 0.5; } return v; }`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
{
  float n = uStyle < 0.5 ? gfFbm(vGroundXZ * 0.12) : gfHash(floor(vGroundXZ / 2.0)) * 0.6 + 0.2;
  // A wave from the bucket's click: near points go first, the noise keeps the edge ragged.
  if (uWave > 0.5) n = mix(n, clamp(distance(vGroundXZ, uOrigin) / 75.0, 0.0, 1.0) * 0.7 + 0.2, 0.75);
  float t = mix(0.2, 0.86, clamp(uProgress, 0.0, 1.0));
  if (n < t) discard;
  float rim = 1.0 - smoothstep(0.0, 0.03, n - t);
  gl_FragColor.rgb += (uStyle < 0.5 ? vec3(1.0, 0.55, 0.15) : vec3(0.3, 1.0, 0.9)) * rim * 1.6;
}${camXZ ? `\n${HORIZON_FRAGMENT}` : ''}`)
    }
    return m
  }, [texture, color, uniforms, camXZ])
  useEffect(() => () => material.dispose(), [material])

  useFrame(() => {
    const p = (performance.now() - start.current) / 1000 / DURATION
    if (p >= 1) { onDone(); return }
    uniforms.uProgress.value = p * p * (3 - 2 * p)
  })

  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, y, 0]} material={material} raycast={() => null} receiveShadow>
      <planeGeometry args={[size, size]} />
    </mesh>
  )
}
