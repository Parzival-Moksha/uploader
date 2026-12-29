import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'
import { gaitStrideThisFrame, mixGait, type GaitStride } from './gait-blend'
import type { Gait } from './stride-speed'
import { dashLegPhase, type DashTiming } from './dash-timing'

const LEGS = ['hips', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes'] as const

// With only the hips and legs mixed, the planted toe travelled closest to the ground speed at this
// correction across Eugenia, Two-Tails and Good Knight (compared with 0 and the full-body 0.08).
const LEG_BULGE = 0.04

/**
 * The local player's stock forward steps. The requested action still owns the body and its clock (including
 * footsteps). Lengthen a walk with a little of the jog, or shorten a jog with the walk, only below the waist.
 * Keep the two planted feet in phase even though the clips start at different points in the step.
 */
export class PlayerStride {
  private readonly legs = new Set<string>()
  private readonly layers = new Map<THREE.AnimationClip, THREE.AnimationAction>()
  private layer: THREE.AnimationAction | null = null
  private last: THREE.AnimationAction | null = null
  private dash: DashTiming | null = null
  private ratio = 1
  private frameTime = 1 / 60
  private stockShare = 0
  private mid = 0
  private readonly contacts = [0, 0]

  constructor(private vrm: VRM, private mixer: THREE.AnimationMixer) {
    for (const bone of LEGS) {
      const node = vrm.humanoid.getNormalizedBoneNode(bone)
      if (node) this.legs.add(node.name)
    }
  }

  private legAction(clip: THREE.AnimationClip): THREE.AnimationAction | null {
    const known = this.layers.get(clip)
    if (known) return known
    const tracks = clip.tracks.filter(t => this.legs.has(THREE.PropertyBinding.parseTrackName(t.name).nodeName))
    if (!tracks.length) return null
    // A separate clip, so fading this layer never stops the main action that uses those tracks.
    const action = this.mixer.clipAction(new THREE.AnimationClip(clip.name + '__legs', clip.duration, tracks))
    this.layers.set(clip, action)
    return action
  }

  contactsFor(action: THREE.AnimationAction): number[] | null {
    return this.last === action ? this.contacts : null
  }

  private align(action: THREE.AnimationAction, step: GaitStride, dash = false) {
    if (this.last && this.last !== action) {
      const phase = this.last.time / this.last.getClip().duration - this.mid
      action.time = ((phase + step.mid + 1) % 1) * action.getClip().duration
    }
    this.last = action
    this.mid = step.mid
    // On the stock clips the sole lands just before mid-stance, closer to mid-stance on the dash.
    // The ankle-height contacts of the unmixed clips can sound while both feet are in the air.
    this.contacts[0] = (step.mid + 1 - (dash ? 0 : 0.04)) % 0.5
    this.contacts[1] = this.contacts[0] + 0.5
  }

  /** Called after the usual speed fallback. A missing measurement or a different walk set keeps that fallback. */
  fit(action: THREE.AnimationAction, gait: Gait, speed: number, clips: ReadonlyMap<string, THREE.AnimationClip>) {
    const primary = action.getClip()
    if (gait === 'sprint') {
      if (primary.name !== 'lib:ual-sprint') return this.stop()
      const stride = gaitStrideThisFrame(this.vrm, primary)
      if (!stride) return this.stop()
      this.align(action, stride, true)
      const needed = speed / stride.stride
      // Avoid locking every footfall to the same ten frames at 60 Hz. Keep the speed floor
      // through braking. Both limits are for cadence, not how long the toe stays down.
      const timed = Math.max(0.75, Math.min(2.9, needed) * primary.duration)
      // On Two-Tails at 30 fps a single frame of Jog + Shift spans the whole planted
      // sweep (roughly 1/8 loop). Ease back to the existing dash if the landing is lost.
      const missedSweep = THREE.MathUtils.smoothstep(needed * this.frameTime, 0.125, 0.15)
      // At 40 fps there are still enough frames to see the landing, even on the boosted dash.
      this.stockShare = missedSweep * THREE.MathUtils.smoothstep(this.frameTime, 1 / 40, 1 / 30)
      action.timeScale = THREE.MathUtils.lerp(timed, action.timeScale, this.stockShare)
      const legs = stride.dash && this.legAction(primary)
      if (!legs || !stride.dash) return this.releaseLayer()
      if (this.layer !== legs) {
        this.releaseLayer()
        this.layer = legs
        this.dash = stride.dash
        legs.reset().play()
        legs.timeScale = 0
      }
      this.ratio = Math.max(0.65, Math.min(2.5, needed * primary.duration / action.timeScale))
      return
    }
    const walk = clips.get('walk'), jog = clips.get('run')
    if (walk?.name !== 'lib:ual-walk' || jog?.name !== 'lib:ual-jog' || primary !== clips.get(gait)) return this.stop()
    const ws = gaitStrideThisFrame(this.vrm, walk)
    const js = gaitStrideThisFrame(this.vrm, jog)
    if (!ws || !js || js.stride <= ws.stride * 1.2) return this.stop()
    const walking = gait === 'walk'
    const extra = this.legAction(walking ? jog : walk)
    if (!extra) return this.stop()
    const mix = mixGait(speed, ws.stride, js.stride, 1, LEG_BULGE)
    this.align(action, walking ? ws : js)
    action.timeScale = mix.rate * primary.duration
    if (this.layer !== extra) {
      this.releaseLayer()
      this.layer = extra
      extra.reset().play()
    }
    const other = extra.getClip()
    const phase = action.time / primary.duration - this.mid
    extra.time = ((phase + (walking ? js : ws).mid + 1) % 1) * other.duration
    extra.timeScale = mix.rate * other.duration
    // Three normalizes weights above one. The primary stays at one on all other bones.
    const share = Math.min(0.95, (walking ? mix.share : 1 - mix.share) * action.getEffectiveWeight())
    extra.setEffectiveWeight(share / (1 - share))
  }

  /** Sample only the legs at their adjusted phase. The main action and footstep clock stay in time. */
  beforeMix(dt: number) {
    // One long frame should not change the rhythm.
    if (dt > 0) this.frameTime += (Math.min(0.05, dt) - this.frameTime) * 0.1
    if (!this.dash || !this.last || !this.layer) return
    const duration = this.last.getClip().duration
    const phase = ((this.last.time + dt * this.last.timeScale) / duration) % 1
    this.layer.time = dashLegPhase(this.dash, this.ratio, phase) * duration
    // Let the incoming sprint fade in before its own leg tracks take over.
    const share = this.last.getEffectiveWeight() * (29 / 30) * (1 - this.stockShare)
    this.layer.setEffectiveWeight(share / (1 - share))
  }

  private releaseLayer() {
    if (this.dash) this.layer?.stop()
    else this.layer?.fadeOut(0.15)
    this.dash = null
    this.layer = null
  }

  stop() {
    this.releaseLayer()
    this.last = null
  }

  dispose() {
    this.stop()
    for (const layer of this.layers.values()) {
      layer.stop()
      this.mixer.uncacheAction(layer.getClip())
    }
    this.layers.clear()
  }
}
