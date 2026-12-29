// A walk and a jog played in step with each other, so that a body has a stride for every speed.
//
// The free pack has a stroll (about 1 m/s) and a run (over 5 m/s) and nothing between. An agent beside a walking
// owner goes about 2 m/s: the stroll had to hurry, or the run played with its feet sweeping back at 5 m/s under a
// body doing 2. Mixed at the same moment of the step, the two give one stride that grows evenly from the first to
// the second, and a planted foot stays planted (measured on the pack: 2 to 9 % slip at every share).

import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'
import { mayMeasureNow } from './stride-speed'
import { measureDash, type DashTiming } from './dash-timing'

const SAMPLES = 96

/** What one loop does on the ground. */
export interface GaitStride {
  /** Metres the ground passes under a planted foot in one whole loop (two steps), in the body's own scale. */
  stride: number
  /** When the left foot passes under the body on its way back, as a fraction of the loop. */
  mid: number
  dash?: DashTiming
}

/**
 * Read it from the left and right foot's path through the loop (`along` = the walking line, `height` = up, same
 * number of samples each). `near`: how close to its lowest point a foot counts as planted. Null when it does not step.
 */
export function strideFromFeet(left: { along: number; height: number }[], right: { along: number; height: number }[], near: number): GaitStride | null {
  const read = (track: { along: number; height: number }[]) => {
    const n = track.length
    if (n < 8) return null
    const low = Math.min(...track.map(s => s.height))
    const speed = track.map((s, i) => (track[(i + 1) % n].along - s.along) * n)
    const planted = track.map((_, i) => i).filter(i => track[i].height < low + near)
    // Planted, the foot goes one way; a sample or two of the other way at either end is it landing or leaving.
    const way = Math.sign(planted.reduce((sum, i) => sum + speed[i], 0))
    const ground = planted.filter(i => speed[i] * way > 0)
    if (!way || !ground.length) return null
    const sorted = ground.map(i => Math.abs(speed[i])).sort((a, b) => a - b)
    // When it passes under the body on its way back: read from its whole swing to and fro, which is alike on every
    // body, and not from the few moments it is lowest (those differ with the shape of the foot, up to a third of a loop).
    let x = 0
    let y = 0
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; x += track[i].along * way * Math.cos(a); y += track[i].along * way * Math.sin(a) }
    return { stride: sorted[Math.floor(sorted.length / 2)], mid: (Math.atan2(y, x) / (Math.PI * 2) + 1.75) % 1 }
  }
  const l = read(left)
  const r = read(right)
  if (!l || !r) return null
  const stride = (l.stride + r.stride) / 2
  return stride > 0.15 && stride < 20 ? { stride, mid: l.mid } : null
}

const cache = new WeakMap<THREE.AnimationClip, { read: GaitStride | null }>()

/** The stride of a clip on this body. Null: it cannot be read. Undefined: not measured yet, ask again next frame. */
export function gaitStrideThisFrame(vrm: VRM, clip: THREE.AnimationClip): GaitStride | null | undefined {
  const known = cache.get(clip)
  if (known) return known.read
  if (!mayMeasureNow()) return undefined
  const read = measure(vrm, clip)
  cache.set(clip, { read })
  return read
}

function measure(vrm: VRM, clip: THREE.AnimationClip): GaitStride | null {
  const bone = (name: 'leftToes' | 'rightToes' | 'leftFoot' | 'rightFoot' | 'hips') => vrm.humanoid.getRawBoneNode(name)
  // The ball of the foot stays put for the whole step; the ankle already rolls forward over it.
  const toes = bone('leftToes') && bone('rightToes')
  const feet = [toes ? bone('leftToes') : bone('leftFoot'), toes ? bone('rightToes') : bone('rightFoot')]
  const hips = bone('hips')
  if (!feet[0] || !feet[1] || !hips || !(clip.duration > 0.1)) return null
  const mixer = new THREE.AnimationMixer(vrm.scene)
  const action = mixer.clipAction(clip)
  action.play()
  const inverse = new THREE.Matrix4()
  const p = new THREE.Vector3()
  const tracks: { x: number; y: number; z: number }[][] = [[], []]
  let hipsY = 0
  try {
    vrm.scene.updateWorldMatrix(true, true)
    inverse.copy(vrm.scene.matrixWorld).invert()
    for (let i = 0; i < SAMPLES; i++) {
      mixer.setTime((clip.duration * i) / SAMPLES)
      vrm.humanoid.update()
      vrm.scene.updateMatrixWorld(true)
      hipsY += hips.getWorldPosition(p).applyMatrix4(inverse).y / SAMPLES
      feet.forEach((foot, f) => {
        foot!.getWorldPosition(p).applyMatrix4(inverse)
        tracks[f].push({ x: p.x, y: p.y, z: p.z })
      })
    }
    // The local player may already have applied this frame's pose. Restore the raw bones too,
    // or the very last sample of this measurement will appear on screen for one frame.
    action.stop()
    vrm.humanoid.update()
  } catch {
    return null
  } finally {
    if (action.isScheduled()) action.stop()
    mixer.uncacheAction(clip)
    mixer.uncacheRoot(vrm.scene)
  }
  const all = tracks.flat()
  const range = (pick: (s: { x: number; z: number }) => number) => Math.max(...all.map(pick)) - Math.min(...all.map(pick))
  const line = range(s => s.z) >= range(s => s.x) ? 'z' : 'x'
  const footY = all.reduce((sum, s) => sum + s.y, 0) / all.length
  const up = hipsY >= footY ? 1 : -1
  const [left, right] = tracks.map(track => track.map(s => ({ along: s[line], height: up * s.y })))
  const step = strideFromFeet(left, right, Math.abs(hipsY - footY) * 0.025)
  if (step && clip.name === 'lib:ual-sprint') step.dash = measureDash(left, right, step.stride, step.mid)
  return step
}

/** Loops (two steps each) a second at a speed, for a body with the pack's own 1.31 m walking stride. */
const TEMPO: readonly (readonly [number, number])[] = [[0, 0.6], [0.8, 0.68], [1.4, 0.92], [2, 1.1], [3, 1.3], [5, 1.45], [7, 1.6], [9, 1.75]]
const PACK_STRIDE = 1.31
/** Halfway between the two, the mixed stride is this much of their difference longer than the straight line says. */
const BULGE = 0.08
/** Loops for every radian it turns while it hardly moves: a step for about a third of a circle. */
const TURN_STEPS = 0.25
/** The walk keeps a trace, so that its fade (which carries both) can always be read. */
const MOST = 0.98

export interface GaitMix {
  /** 0 = the walk alone, up to nearly 1 = the jog. */
  share: number
  /** Loops a second, both clips alike: with this share's stride it makes exactly the body's speed. */
  rate: number
}

/** How to mix them for a speed (m/s in the body's own scale). `tempo`: this body's own quickness, about 1. */
export function mixGait(speed: number, walk: number, jog: number | null, tempo = 1, bulge = BULGE): GaitMix {
  if (!(speed > 0) || !(walk > 0)) return { share: 0, rate: 0 }
  // Short legs step quicker, long legs slower, as pendulums do.
  const legs = Math.sqrt(Math.min(2.5, Math.max(0.3, walk / PACK_STRIDE)))
  const v = speed / legs
  let i = 1
  while (i < TEMPO.length - 1 && v > TEMPO[i][0]) i++
  const [v0, r0] = TEMPO[i - 1]
  const [v1, r1] = TEMPO[i]
  const wanted = (r0 + (r1 - r0) * Math.min(1, (v - v0) / (v1 - v0))) / legs * tempo
  const share = jog && jog > walk * 1.2 ? Math.min(MOST, Math.max(0, (speed / wanted - walk) / (jog - walk))) : 0
  const stride = walk + (jog ? (jog - walk) * (share + bulge * 4 * share * (1 - share)) : 0)
  return { share, rate: Math.min(3, speed / stride) }
}

/** The two actions of one body, and where in the step it is. */
export class GaitBlend {
  /** 0 = the left foot in the middle of its time on the ground. */
  phase = 0
  share = 0
  private rate = 0
  private walk: THREE.AnimationAction | null = null
  private jog: THREE.AnimationAction | null = null
  private walkMid = 0
  private jogMid = 0

  /** This frame's mix, before the mixer runs. `turning`: how fast the body turns (radians a second). `walk` is the action the page fades in and out: the jog goes with it. */
  play(walk: THREE.AnimationAction, walkStride: GaitStride, jog: THREE.AnimationAction | null, jogStride: GaitStride | null, speed: number, tempo: number, dt: number, turning = 0) {
    if (this.jog && this.jog !== jog) this.jog.stop()
    this.walk = walk
    this.walkMid = walkStride.mid
    this.jog = jogStride ? jog : null
    this.jogMid = jogStride?.mid ?? 0
    const mix = mixGait(speed, walkStride.stride, this.jog && jogStride ? jogStride.stride : null, tempo)
    this.share += (mix.share - this.share) * Math.min(1, dt * 10)
    // Turning on the spot takes steps too, or it would spin on one leg held in the air.
    this.rate = Math.max(mix.rate, Math.min(0.9, turning * TURN_STEPS))
    this.pose(dt)
  }

  /** It stands again: what is left of the steps goes out with the walk's own fade. */
  rest(dt: number) {
    if (!this.walk) return
    // Not isRunning(): that is never true at the timeScale of 0 these two are kept at. A finished fade disables it.
    if (this.walk.enabled && this.walk.getEffectiveWeight() > 0.001) {
      this.rate *= Math.max(0, 1 - dt * 8)
      this.pose(dt)
    } else this.end()
  }

  end() {
    this.jog?.stop()
    if (this.walk) { this.walk.weight = 1; this.walk.timeScale = 1 }
    this.walk = this.jog = null
    this.share = this.rate = 0
  }

  private pose(dt: number) {
    const walk = this.walk!
    const fade = walk.weight > 0 ? Math.min(1, walk.getEffectiveWeight() / walk.weight) : 1
    this.phase = (this.phase + this.rate * dt) % 1
    this.place(walk, this.walkMid)
    walk.weight = 1 - this.share
    const jog = this.jog
    if (!jog) return
    if (!jog.isScheduled()) jog.reset().setLoop(THREE.LoopRepeat, Infinity).play()
    this.place(jog, this.jogMid)
    jog.enabled = true
    jog.setEffectiveWeight(this.share * fade)
  }

  private place(action: THREE.AnimationAction, mid: number) {
    action.time = ((this.phase + mid) % 1) * action.getClip().duration
    // The time is set here, for both alike; the mixer only reads it.
    action.timeScale = 0
  }
}
