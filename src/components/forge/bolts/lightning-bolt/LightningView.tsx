import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { isQuestLiteActive } from '@/lib/quest-lite'
import { createBoltBatch } from '../bolt-batch'
import type { Beams } from './beam'
import { arcSound } from './beam-sound'

const vertex = `
attribute vec4 effect;
varying vec4 v;
varying vec2 p;
void main(){
  v=effect; p=uv;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const fragment = `
varying vec4 v;
varying vec2 p;
void main(){
  float r=abs(p.y);
  vec3 rim=mix(vec3(.085,.14,.95),vec3(.39,.075,.94),v.z);
  vec3 ion=mix(vec3(.32,.83,1.),vec3(.75,.55,1.),v.z);
  float core=1.-smoothstep(.014,.107,r);
  float glow=exp(-r*4.8);
  vec3 c=mix(rim,ion,glow);
  float a=core+.8*glow;
  a*=1.-smoothstep(.91,1.,abs(p.x))*.73*smoothstep(.04,.19,r);
  if(v.x>1.5){
    r=length(p);
    float spike=exp(-36.*min(abs(p.x),abs(p.y)))*exp(-4.*r);
    core=exp(-18.*r*r);
    a=exp(-5.*r)*.65+core*.52+spike;
    c=mix(rim,ion,core+spike*.3);
  } else if(v.x>.5){
    r=length(p);
    a=1.-smoothstep(.04,1.,r);
    c=mix(ion,vec3(1.,.61,.14),v.y);
  }
  c=mix(c,vec3(.71,.95,1.),core*.82);
  gl_FragColor=vec4(c,min(.98,a*v.w));
  #include <colorspace_fragment>
}`

function makeArc() {
  const batch = createBoltBatch(6400, 'lightning-channel', vertex, fragment)
  const vec = () => new THREE.Vector3()
  const side = vec(), axis = vec(), middle = vec(), eye = vec(), right = vec(), up = vec()
  const p = vec(), q = vec(), tip = vec(), last = vec(), bolt = vec(), u = vec(), v = vec()
  const filament = vec(), previous = vec()
  const sound = arcSound()
  let warm = false

  function stroke(a: THREE.Vector3, b: THREE.Vector3, width: number, style: number, alpha: number, spark = -1) {
    middle.lerpVectors(a, b, .5)
    axis.subVectors(b, a)
    const length = axis.length()
    if (length < .00001) return
    axis.divideScalar(length)
    side.subVectors(eye, middle).cross(axis).normalize()
    batch.quad(spark < 0 ? 0 : 1, middle, axis, side, length * .53, width, spark, style, alpha)
  }

  function draw(beams: Beams, camera: THREE.Camera, light: THREE.PointLight | null, full: boolean) {
    if (!warm) { warm = true; if (!beams.size) return }
    if (light) light.intensity = 0
    if (!beams.size) { batch.flush(); sound(0); return }
    const t = performance.now() * .001
    camera.getWorldPosition(eye)
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    up.setFromMatrixColumn(camera.matrixWorld, 1)
    let nearest = Infinity, level = 0, phase = 0
    for (const [id, { from, to, impact }] of beams) {
      const distance = eye.distanceTo(from)
      level = Math.max(level, !id ? 1 : Math.min(.6, 3 / (distance + 1)))
      bolt.subVectors(to, from)
      const length = bolt.length()
      if (length < .001) continue
      bolt.divideScalar(length)
      u.set(0, 1, 0)
      if (Math.abs(bolt.y) > .95) u.set(1, 0, 0)
      u.cross(bolt).normalize()
      v.crossVectors(bolt, u)
      // Re-strike in discrete steps. The branch points remain attached to
      // the same wandering filament, including during a fast sweep.
      let seed = (Math.floor(t * 23) + ++phase * 137) | 0
      const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296
      const count = Math.min(94, Math.ceil(length * 6) + 4)
      const amp = Math.min(.105, length * .036)
      last.copy(from)
      previous.copy(from)
      for (let j = 1; j <= count; j++) {
        const f = j / count, w = Math.sin(f * Math.PI)
        const swirl = f * 23 - t * 9
        p.lerpVectors(from, to, f)
          .addScaledVector(u, w*amp*(Math.sin(swirl) + rand()*1.7 - .85))
          .addScaledVector(v, w*amp*(Math.cos(swirl*.78) + rand()*1.7 - .85))
        const size = .115 + .041*Math.sin(44*f - t*34) + Math.min(.1, .003*eye.distanceTo(p))
        if (full && j > 1 && j < count - 2 && rand() < .17) {
          const angle = rand() * Math.PI * 2
          tip.copy(last)
          for (let k = 1; k <= 6; k++) {
            q.copy(tip).addScaledVector(bolt, amp * (.3 + rand()))
              .addScaledVector(u, amp * (.8*Math.cos(angle) + rand() - .5))
              .addScaledVector(v, amp * (.8*Math.sin(angle) + rand() - .5))
            stroke(tip, q, .062 - .007*k, .92, 1 - k*.12)
            tip.copy(q)
          }
        }
        if (full) {
          const braid = f * 47 + t * 19
          filament.copy(p).addScaledVector(u, w*amp*Math.cos(braid)).addScaledVector(v, w*amp*Math.sin(braid))
          stroke(previous, filament, .044, .8, .74)
          previous.copy(filament)
        }
        stroke(last, p, size, .12, 1)
        last.copy(p)
      }
      batch.quad(2, from, right, up, .38, .38, 0, .45, .96)
      if (!impact) continue
      tip.copy(to).addScaledVector(bolt, -.075)
      const near = eye.distanceToSquared(tip)
      if (near < nearest) {
        nearest = near
        if (light) {
          light.position.copy(tip).addScaledVector(bolt, -.32)
          light.intensity = 6.5 + 2.4*Math.sin(t*84)
        }
      }
      batch.quad(2, tip, right, up, .86, .86, 0, .18, 1)
      for (let k = 0; k < (full ? 24 : 9); k++) {
        const age = (k*.381966 + t*4) % 1, a = k*2.4 + phase
        axis.set(Math.cos(a), Math.sin(a*7), Math.sin(a)).normalize()
        if (axis.dot(bolt) > 0) axis.reflect(bolt)
        p.copy(tip).addScaledVector(axis, age*(.64+.85*Math.abs(Math.sin(k))))
        p.y -= .32*age*age
        q.copy(p).addScaledVector(axis, .18*(1-age))
        stroke(p, q, .019, .25, 1-age, k%4 === 0 ? 1 : 0)
      }
    }
    sound(level)
    batch.flush()
  }
  return { draw, mesh: batch.mesh, silence: () => sound(0), dispose() { sound(0); batch.dispose() } }
}

export function LightningView({ beams, full }: { beams: Beams; full: boolean }) {
  const arc = useMemo(makeArc, [])
  const light = useRef<THREE.PointLight>(null)
  useEffect(() => {
    // Suspended RAF cannot fade the sound on its own.
    window.addEventListener('blur', arc.silence)
    document.addEventListener('visibilitychange', arc.silence)
    return () => {
      window.removeEventListener('blur', arc.silence)
      document.removeEventListener('visibilitychange', arc.silence)
      arc.dispose()
    }
  }, [arc])
  const questLite = isQuestLiteActive()
  useFrame(({ camera }) => { if (questLite || light.current) arc.draw(beams, camera, light.current, full) })
  return <>
    <primitive object={arc.mesh} />
    {!questLite && <pointLight ref={light} color="#7abaff" intensity={0} distance={3.6} decay={2} />}
  </>
}
