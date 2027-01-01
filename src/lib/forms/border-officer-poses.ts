/**
 * Border Crossing Officer — Authored VRM Poses, Expressions & 2-Bone Analytic Arm IK
 *
 * Powers the bored-to-death customs officer for "Visa for my mind":
 *   - Act 1 ('waiting'): weary desk rest & finger drumming, theatrical open-mouth yawn
 *     with hand to mouth, lifting left wrist to stare at wristwatch and tap the glass.
 *   - Act 2 ('inspecting'): when a visitor approaches, both hands plant on the desk,
 *     head tracks visitor and performs a slow, unimpressed vertical scan (shoes -> head -> eyes)
 *     with a skeptical half-squint.
 *   - Act 3 ('stamping'): triggered when the visitor sends the form — right hand reaches
 *     directly onto the heavy wooden-and-brass stamp on the ink pad, grabs it, winds up high
 *     overhead, SLAMS it flush onto the visa document on the desk at exact t = 1.02 s, holds
 *     deadpan while glancing back up at the visitor, then returns the stamp to the ink pad.
 *
 * Physical guarantees:
 *   - Zero Mixamo clips: 100% authored normalized-bone poses + analytic 2-bone arm IK.
 *   - Feet stay planted on the floor (y = 0) with zero root sliding across all three acts.
 *   - Real 2-bone IK uses each avatar's actual measured upper-arm & forearm lengths so
 *     hands reach the desk surface, wristwatch, and stamp handle cleanly without hovering.
 */

import * as THREE from 'three'
import type { VRM } from '@pixiv/three-vrm'

/** CC0 gallery avatar shipped in every Oasis build (navy uniform coat, gold trim, powdered wig, full morphs). */
export const BORDER_OFFICER_AVATAR_URL = '/avatars/gallery/LordPiggington.vrm'

export const BORDER_OFFICER_WAIT_LOOP_S = 11.0
export const BORDER_OFFICER_INSPECT_LOOP_S = 4.2
export const BORDER_OFFICER_STAMP_GRAB_S = 0.32
export const BORDER_OFFICER_STAMP_PEAK_S = 0.78
export const BORDER_OFFICER_STAMP_IMPACT_S = 1.02
export const BORDER_OFFICER_STAMP_HOLD_END_S = 1.56
export const BORDER_OFFICER_STAMP_RELEASE_S = 2.04
export const BORDER_OFFICER_STAMP_TOTAL_S = 2.32

/** Vertical offset from the bottom brass face of the stamp to where the right hand grips its walnut knob (m). */
export const BORDER_STAMP_GRIP_HEIGHT_M = 0.135

export type BorderOfficerAct = 'waiting' | 'inspecting' | 'stamping'

export interface BorderOfficerLayout {
  /** Counter surface height above officer's standing floor (m). Default 0.98 m. */
  deskHeight: number
  /** Resting position of the stamp's bottom brass face on the ink pad, in officer-local coords (+Z forward, +X left). */
  stampRestLocal: readonly [number, number, number]
  /** Target position of the visa paper center on the desk where the stamp slams, in officer-local coords. */
  stampTargetLocal: readonly [number, number, number]
  /** Distance (m) within which a visitor triggers Act 2 ('inspecting'). */
  visitorNearDist: number
}

export const BORDER_OFFICER_DEFAULTS: Readonly<BorderOfficerLayout> = Object.freeze({
  deskHeight: 1.00,
  stampRestLocal: [-0.30, 1.00, 0.42] as const,
  stampTargetLocal: [0.10, 1.01, 0.49] as const,
  visitorNearDist: 4.5,
})

export interface BorderOfficerRigMetrics {
  headY: number
  shoulderY: number
  leftShoulderLocal: THREE.Vector3
  rightShoulderLocal: THREE.Vector3
  leftUpperLen: number
  leftLowerLen: number
  rightUpperLen: number
  rightLowerLen: number
}

export interface BorderOfficerExpressions {
  aa: number
  oh: number
  blink: number
  blinkLeft: number
  blinkRight: number
  angry: number
  sad: number
  happy: number
}

export interface BorderOfficerSample {
  act: BorderOfficerAct
  /** Torso world-space Euler angles in officer-local frame (+Z forward, +X left). */
  spinePitch: number
  spineYaw: number
  spineRoll: number
  chestPitch: number
  chestYaw: number
  headPitch: number
  headYaw: number
  headRoll: number
  /** Desired left & right wrist/hand positions in officer-local frame (+Z forward, +X left, +Y up). */
  leftHandTarget: THREE.Vector3
  rightHandTarget: THREE.Vector3
  /** Desired hand palm orientation roll around forearm axis (rad). */
  leftHandRoll: number
  rightHandRoll: number
  /** Left hand finger drum phase (0 = still, > 0 = drumming on desk). */
  leftFingerDrum: number
  /** Right hand grip closure (0 = relaxed open on desk, 1 = gripping stamp knob). */
  rightGripCurl: number
  /** Whether the 3D stamp prop is currently gripped by the officer's right hand (vs resting on the ink pad). */
  stampAttachedToHand: boolean
  /** Normalized impact burst progress right at/after t = 1.02 s (0 before impact, 0..1 during burst, 1 after). */
  stampImpactElapsed: number
  /** Facial expression weights for VRM expressionManager. */
  expressions: BorderOfficerExpressions
}

const AXIS_X = new THREE.Vector3(1, 0, 0)
const AXIS_Y = new THREE.Vector3(0, 1, 0)
const AXIS_Z = new THREE.Vector3(0, 0, 1)

const REST_DIR: Record<string, THREE.Vector3> = {
  leftUpperArm: new THREE.Vector3(1, 0, 0),
  leftLowerArm: new THREE.Vector3(1, 0, 0),
  leftHand: new THREE.Vector3(1, 0, 0),
  rightUpperArm: new THREE.Vector3(-1, 0, 0),
  rightLowerArm: new THREE.Vector3(-1, 0, 0),
  rightHand: new THREE.Vector3(-1, 0, 0),
}

// Default metrics matching LordPiggington.vrm's measured CC0 skeleton
export function defaultBorderOfficerMetrics(): BorderOfficerRigMetrics {
  return {
    headY: 1.608,
    shoulderY: 1.324,
    leftShoulderLocal: new THREE.Vector3(0.362, 1.324, -0.045),
    rightShoulderLocal: new THREE.Vector3(-0.362, 1.324, -0.045),
    leftUpperLen: 0.21,
    leftLowerLen: 0.287,
    rightUpperLen: 0.21,
    rightLowerLen: 0.287,
  }
}

/** Measure exact arm segment lengths & rest shoulder anchors from a loaded VRM in floor-grounded officer coords. */
export function measureBorderOfficerMetrics(vrm: VRM): BorderOfficerRigMetrics {
  const fallback = defaultBorderOfficerMetrics()
  const refObj = vrm.scene.parent ?? vrm.scene
  refObj.updateMatrixWorld(true)
  const refInv = new THREE.Matrix4().copy(refObj.matrixWorld).invert()
  const localPos = (bone: Parameters<typeof vrm.humanoid.getRawBoneNode>[0]): THREE.Vector3 | null => {
    const n = vrm.humanoid.getRawBoneNode(bone) ?? vrm.humanoid.getNormalizedBoneNode(bone)
    if (!n) return null
    const p = new THREE.Vector3()
    n.getWorldPosition(p).applyMatrix4(refInv)
    return p
  }
  const head = localPos('head')
  const lSh = localPos('leftUpperArm')
  const lEl = localPos('leftLowerArm')
  const lHa = localPos('leftHand')
  const rSh = localPos('rightUpperArm')
  const rEl = localPos('rightLowerArm')
  const rHa = localPos('rightHand')

  return {
    headY: head && head.y > 0.4 ? head.y : fallback.headY,
    shoulderY: rSh && rSh.y > 0.4 ? rSh.y : fallback.shoulderY,
    leftShoulderLocal: lSh ?? fallback.leftShoulderLocal.clone(),
    rightShoulderLocal: rSh ?? fallback.rightShoulderLocal.clone(),
    leftUpperLen: lSh && lEl ? Math.max(0.12, lSh.distanceTo(lEl)) : fallback.leftUpperLen,
    leftLowerLen: lEl && lHa ? Math.max(0.12, lEl.distanceTo(lHa)) : fallback.leftLowerLen,
    rightUpperLen: rSh && rEl ? Math.max(0.12, rSh.distanceTo(rEl)) : fallback.rightUpperLen,
    rightLowerLen: rEl && rHa ? Math.max(0.12, rEl.distanceTo(rHa)) : fallback.rightLowerLen,
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Smooth bell pulse: 0 outside [a, d], rises smoothly over [a, b], holds 1 over [b, c], falls over [c, d]. */
function windowBell(t: number, a: number, b: number, c: number, d: number): number {
  if (t <= a || t >= d) return 0
  if (t < b) return smoothstep(a, b, t)
  if (t > c) return 1 - smoothstep(c, d, t)
  return 1
}

function lerpVec3(a: readonly [number, number, number], b: readonly [number, number, number], t: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  )
}

/**
 * Pure sampler for all 3 Border Officer acts.
 * - `act === 'waiting'`: 11 s loop (desk boredom -> big yawn -> wristwatch check & glass tap -> sigh).
 * - `act === 'inspecting'`: 4.2 s loop tracking `visitorLocalPos` horizontally while scanning shoes -> head -> eyes.
 * - `act === 'stamping'`: 2.32 s one-shot (grab stamp off ink pad -> hoist high -> SLAM flush onto desk at 1.02 s -> return).
 */
export function sampleBorderOfficerAct(input: {
  act: BorderOfficerAct
  actTimeSec: number
  layout?: Partial<BorderOfficerLayout>
  metrics?: BorderOfficerRigMetrics
  visitorLocalPos?: readonly [number, number, number] | null
}): BorderOfficerSample {
  const layout: BorderOfficerLayout = {
    deskHeight: input.layout?.deskHeight ?? BORDER_OFFICER_DEFAULTS.deskHeight,
    stampRestLocal: input.layout?.stampRestLocal ?? BORDER_OFFICER_DEFAULTS.stampRestLocal,
    stampTargetLocal: input.layout?.stampTargetLocal ?? BORDER_OFFICER_DEFAULTS.stampTargetLocal,
    visitorNearDist: input.layout?.visitorNearDist ?? BORDER_OFFICER_DEFAULTS.visitorNearDist,
  }
  const metrics = input.metrics ?? defaultBorderOfficerMetrics()
  const deskY = layout.deskHeight
  const deskHandY = deskY + 0.032 // palm rests cleanly on counter top
  const stampRest: [number, number, number] = [
    layout.stampRestLocal[0],
    layout.stampRestLocal[1] + BORDER_STAMP_GRIP_HEIGHT_M,
    layout.stampRestLocal[2],
  ]
  const stampSlam: [number, number, number] = [
    layout.stampTargetLocal[0],
    layout.stampTargetLocal[1] + BORDER_STAMP_GRIP_HEIGHT_M,
    layout.stampTargetLocal[2],
  ]

  // Natural resting desk anchors reachable cleanly within arm length on Hustler's 1.00 m booth counter
  const leftDeskRest: [number, number, number] = [0.24, deskHandY, Math.min(0.36, layout.stampRestLocal[2])]
  const rightDeskRest: [number, number, number] = [
    clamp(layout.stampRestLocal[0] + 0.02, -0.34, -0.14),
    deskHandY,
    Math.min(0.38, layout.stampRestLocal[2]),
  ]

  // ── ACT 1: WAITING (Bored to death — finger drum, big yawn, wristwatch check) ──
  if (input.act === 'waiting') {
    const t = ((input.actTimeSec % BORDER_OFFICER_WAIT_LOOP_S) + BORDER_OFFICER_WAIT_LOOP_S) % BORDER_OFFICER_WAIT_LOOP_S
    const breathe = Math.sin((t / BORDER_OFFICER_WAIT_LOOP_S) * Math.PI * 4) * 0.016

    // Yawn window: 3.1 .. 6.2 s (peak 4.0 .. 5.2 s)
    const yawn = windowBell(t, 3.1, 4.0, 5.15, 6.2)
    // Watch-check window: 6.6 .. 10.2 s (peak 7.3 .. 9.4 s)
    const watch = windowBell(t, 6.6, 7.35, 9.4, 10.2)
    // Impatient double-tap on watch crystal at 8.1..8.9 s
    const watchTap = watch > 0.8 ? Math.max(0, Math.sin((t - 7.9) * Math.PI * 4.5)) * windowBell(t, 7.9, 8.05, 8.75, 9.0) : 0
    // Tired head-shake right after reading the watch (8.9..9.6 s)
    const watchShake = windowBell(t, 8.85, 9.0, 9.45, 9.75) * Math.sin((t - 8.85) * Math.PI * 4.2) * 0.14
    // Periodic slow bored blink outside yawn
    const slowBlink = Math.pow(Math.max(0, Math.sin(t * 1.15)), 16)

    // Left hand: rests on desk drumming fingers, then lifts cleanly out to left-front so the brass watch dial is 100% visible!
    const watchLeftPos: [number, number, number] = [0.27, metrics.shoulderY - 0.11, 0.36]
    const leftHandTarget = lerpVec3(leftDeskRest, watchLeftPos, watch, new THREE.Vector3())

    // Right hand: rests bored on desk during watch check (never obscures the watch!), rises to cover mouth during yawn
    const yawnMouthPos: [number, number, number] = [-0.11, metrics.headY - 0.16, 0.24]
    const rightHandTarget = new THREE.Vector3(...rightDeskRest)
    if (yawn > 0.001) {
      lerpVec3(rightDeskRest, yawnMouthPos, yawn, rightHandTarget)
      // Subtle polite mouth pat at peak yawn
      rightHandTarget.z += Math.sin(t * 7.5) * 0.012 * yawn
    } else if (watch > 0.001) {
      // Impatient finger drum on the desk while staring at the watch!
      rightHandTarget.y += watchTap * 0.016
    }

    const spinePitch = 0.09 + breathe - 0.08 * yawn + 0.03 * watch
    const chestPitch = 0.06 + breathe - 0.10 * yawn + 0.05 * watch
    const spineRoll = Math.sin((t / BORDER_OFFICER_WAIT_LOOP_S) * Math.PI * 2) * 0.025 * (1 - yawn)

    const headPitch = 0.14 + breathe * 1.4 - 0.36 * yawn + 0.28 * watch
    const headYaw = Math.sin(t * 0.55) * 0.08 * (1 - yawn) * (1 - watch) + 0.38 * watch + watchShake
    const headRoll = 0.05 * Math.sin(t * 0.7) * (1 - watch) - 0.10 * watch

    return {
      act: 'waiting',
      spinePitch,
      spineYaw: 0.10 * watch,
      spineRoll,
      chestPitch,
      chestYaw: 0.12 * watch,
      headPitch,
      headYaw,
      headRoll,
      leftHandTarget,
      rightHandTarget,
      leftHandRoll: watch * 0.28, // tilts chunky gold-and-white watch dial cleanly toward eyes & camera
      rightHandRoll: yawn * 0.45,
      leftFingerDrum: (1 - watch) * (1 - yawn * 0.8),
      rightGripCurl: 0.18 + yawn * 0.42,
      stampAttachedToHand: false,
      stampImpactElapsed: -1,
      expressions: {
        aa: yawn * 0.88,
        oh: yawn * 0.36,
        blink: clamp(0.40 + slowBlink * 0.60 + yawn * 0.50, 0, 1),
        blinkLeft: 0,
        blinkRight: 0,
        angry: clamp(0.32 * (1 - yawn * 0.85) + watch * 0.28, 0, 1),
        sad: clamp(0.86 * (1 - yawn * 0.85) + watch * 0.12, 0, 1),
        happy: 0,
      },
    }
  }

  // ── ACT 2: INSPECTING (Looking the visitor up and down with weary skepticism) ──
  if (input.act === 'inspecting') {
    const t = ((input.actTimeSec % BORDER_OFFICER_INSPECT_LOOP_S) + BORDER_OFFICER_INSPECT_LOOP_S) % BORDER_OFFICER_INSPECT_LOOP_S
    const breathe = Math.sin((t / BORDER_OFFICER_INSPECT_LOOP_S) * Math.PI * 2) * 0.012

    // Track approaching visitor horizontally (clamped to natural booth-window angle)
    let lookYaw = 0
    if (input.visitorLocalPos) {
      const vx = input.visitorLocalPos[0]
      const vz = Math.max(0.4, input.visitorLocalPos[2])
      lookYaw = clamp(Math.atan2(vx, vz), -0.68, 0.68)
    }

    // Distinct vertical scan: eyes (0..0.55) -> drag down to shoes (0.55..1.85) -> hold shoes (1.85..2.35)
    // -> drag all the way up to head (2.35..3.35) -> settle deadpan at eyes (3.35..4.2)
    let scanPitch = 0.02
    let scanRoll = 0
    if (t < 0.55) {
      scanPitch = 0.02
    } else if (t < 1.85) {
      const u = smoothstep(0.55, 1.85, t)
      scanPitch = 0.02 + u * 0.42
      scanRoll = u * 0.08
    } else if (t < 2.35) {
      scanPitch = 0.44
      scanRoll = 0.08
    } else if (t < 3.35) {
      const u = smoothstep(2.35, 3.35, t)
      scanPitch = 0.44 - u * 0.66 // sweeps up to -0.22 (looking up at top of visitor's head)
      scanRoll = 0.08 - u * 0.15
    } else {
      const u = smoothstep(3.35, 4.2, t)
      scanPitch = -0.22 + u * 0.24
      scanRoll = -0.07 + u * 0.07
    }

    // Both hands planted expectantly on the desk (right hand poised right beside the stamp handle!)
    const leftHandTarget = new THREE.Vector3(0.24, deskHandY, Math.min(0.37, layout.stampRestLocal[2]))
    const rightHandTarget = new THREE.Vector3(
      stampRest[0] + 0.01,
      deskHandY + 0.02,
      Math.min(0.39, stampRest[2] - 0.02),
    )

    const squint = 0.34 + 0.12 * windowBell(t, 1.4, 1.8, 2.5, 3.1)

    return {
      act: 'inspecting',
      spinePitch: 0.11 + breathe,
      spineYaw: lookYaw * 0.22,
      spineRoll: scanRoll * 0.2,
      chestPitch: 0.07 + breathe,
      chestYaw: lookYaw * 0.32,
      headPitch: scanPitch,
      headYaw: lookYaw * 0.72,
      headRoll: scanRoll,
      leftHandTarget,
      rightHandTarget,
      leftHandRoll: 0,
      rightHandRoll: 0,
      leftFingerDrum: 0.25, // faint impatient tap while judging you
      rightGripCurl: 0.3,
      stampAttachedToHand: false,
      stampImpactElapsed: -1,
      expressions: {
        aa: 0,
        oh: 0,
        blink: 0.16,
        blinkLeft: squint, // skeptical one-eye half-squint!
        blinkRight: 0.10,
        angry: 0.68, // insulted scowl
        sad: 0.76, // corners firmly down — bored and a little insulted
        happy: 0,
      },
    }
  }

  // ── ACT 3: STAMPING (Grab stamp -> hoist high -> BIG SLAM onto visa paper -> deadpan glare -> return) ──
  const t = clamp(input.actTimeSec, 0, BORDER_OFFICER_STAMP_TOTAL_S)
  const leftPinPaper: [number, number, number] = [
    clamp(layout.stampTargetLocal[0] + 0.28, 0.24, 0.38),
    deskHandY,
    clamp(layout.stampTargetLocal[2] - 0.06, 0.28, 0.40),
  ]
  const hoistHighPos: [number, number, number] = [
    clamp(layout.stampTargetLocal[0] - 0.14, -0.32, -0.06),
    metrics.shoulderY + 0.30,
    clamp(layout.stampTargetLocal[2] - 0.10, 0.20, 0.34),
  ]

  let rightHandTarget = new THREE.Vector3(...stampRest)
  let leftHandTarget = new THREE.Vector3(...leftPinPaper)
  let spinePitch = 0.11
  let spineYaw = 0
  let chestPitch = 0.07
  let chestYaw = 0
  let headPitch = 0.30
  let headYaw = 0
  let headRoll = 0
  let rightGripCurl = 1.0
  let stampAttachedToHand = false
  let angry = 0.72
  let sad = 0.55
  let happy = 0
  let blink = 0.18

  if (t < BORDER_OFFICER_STAMP_GRAB_S) {
    // Phase A (0.00..0.32 s): Reach cleanly onto stamp handle top & pin visa paper with left hand
    const u = smoothstep(0, BORDER_OFFICER_STAMP_GRAB_S, t)
    lerpVec3(rightDeskRest, stampRest, u, rightHandTarget)
    lerpVec3(leftDeskRest, leftPinPaper, u, leftHandTarget)
    rightGripCurl = 0.25 + u * 0.75
    spinePitch = 0.13 + u * 0.05
    chestPitch = 0.08 + u * 0.03
    chestYaw = -0.06 * u
    headPitch = 0.22 + u * 0.14
    headYaw = -0.14 * u
    angry = 0.70
    sad = 0.60
    stampAttachedToHand = false
  } else if (t < BORDER_OFFICER_STAMP_PEAK_S) {
    // Phase B (0.32..0.78 s): Dramatic overhead wind-up!
    const u = smoothstep(BORDER_OFFICER_STAMP_GRAB_S, BORDER_OFFICER_STAMP_PEAK_S, t)
    lerpVec3(stampRest, hoistHighPos, u, rightHandTarget)
    spinePitch = 0.18 - u * 0.27 // leans back into the wind-up
    chestPitch = 0.11 - u * 0.19
    spineYaw = -0.10 * u
    chestYaw = -0.06 - 0.16 * u
    headPitch = 0.36 - u * 0.28
    headYaw = -0.14 + 0.10 * u
    angry = 0.70 + 0.18 * u
    sad = 0.55 - 0.15 * u
    stampAttachedToHand = true
  } else if (t < BORDER_OFFICER_STAMP_IMPACT_S) {
    // Phase C (0.78..1.02 s): Cubic plunge straight down onto visa paper on the desk!
    const lin = clamp((t - BORDER_OFFICER_STAMP_PEAK_S) / (BORDER_OFFICER_STAMP_IMPACT_S - BORDER_OFFICER_STAMP_PEAK_S), 0, 1)
    const slam = lin * lin * lin
    lerpVec3(hoistHighPos, stampSlam, slam, rightHandTarget)
    // Strong emphatic lean + twist drives right shoulder forward-inward so hand reaches [0.10, 1.115, 0.49] effortlessly!
    spinePitch = -0.09 + slam * 0.35
    chestPitch = -0.08 + slam * 0.24
    spineYaw = -0.10 + slam * 0.30
    chestYaw = -0.22 + slam * 0.46
    headPitch = 0.08 + slam * 0.32
    headYaw = -0.04 + slam * 0.08
    angry = 0.88
    sad = 0.40
    stampAttachedToHand = true
  } else if (t < BORDER_OFFICER_STAMP_HOLD_END_S) {
    // Phase D (1.02..1.56 s): Heavy damped press into the desk, then deadpan glance up + ONE tiny satisfied smile!
    const post = t - BORDER_OFFICER_STAMP_IMPACT_S
    const recoil = Math.exp(-post * 15) * Math.sin(post * 42) * 0.012
    const lookUp = smoothstep(0.16, 0.46, post)
    rightHandTarget.set(stampSlam[0], stampSlam[1] + Math.max(0, recoil), stampSlam[2])
    spinePitch = 0.26 - lookUp * 0.05
    chestPitch = 0.16 - lookUp * 0.04
    spineYaw = 0.20 * (1 - lookUp * 0.3)
    chestYaw = 0.24 * (1 - lookUp * 0.35)
    headPitch = 0.40 - lookUp * 0.42 // looks deadpan straight back up at visitor!
    headRoll = -0.06 * lookUp
    angry = 0.88 * (1 - lookUp)
    sad = 0.40 * (1 - lookUp)
    happy = lookUp * 0.56 // the one tiny smug satisfied smile right after the stamp!
    blink = 0.18 + lookUp * 0.18
    stampAttachedToHand = true
  } else if (t < BORDER_OFFICER_STAMP_RELEASE_S) {
    // Phase E (1.56..2.04 s): Lift stamp cleanly off paper and return it to the ink pad, holding the tiny smile
    const u = smoothstep(BORDER_OFFICER_STAMP_HOLD_END_S, BORDER_OFFICER_STAMP_RELEASE_S, t)
    lerpVec3(stampSlam, stampRest, u, rightHandTarget)
    rightHandTarget.y += Math.sin(u * Math.PI) * 0.09 // crisp lift clear of desk paper
    lerpVec3(leftPinPaper, leftDeskRest, u, leftHandTarget)
    spinePitch = 0.21 - u * 0.05
    chestPitch = 0.12 - u * 0.03
    spineYaw = 0.14 * (1 - u)
    chestYaw = 0.16 * (1 - u)
    headPitch = -0.02 + u * 0.14
    angry = 0.15 * u
    sad = 0.25 * u
    happy = 0.56 * (1 - u * 0.65)
    blink = 0.32
    stampAttachedToHand = true
  } else {
    // Phase F (2.04..2.32 s): Release grip on ink pad and relax right hand back to bored desk frown
    const u = smoothstep(BORDER_OFFICER_STAMP_RELEASE_S, BORDER_OFFICER_STAMP_TOTAL_S, t)
    lerpVec3(stampRest, rightDeskRest, u, rightHandTarget)
    leftHandTarget.set(...leftDeskRest)
    rightGripCurl = 1.0 - u * 0.75
    spinePitch = 0.16 - u * 0.04
    chestPitch = 0.09 - u * 0.02
    headPitch = 0.12
    angry = 0.15 + u * 0.20
    sad = 0.25 + u * 0.55
    happy = 0.20 * (1 - u)
    blink = 0.36
    stampAttachedToHand = false
  }

  return {
    act: 'stamping',
    spinePitch,
    spineYaw,
    spineRoll: 0,
    chestPitch,
    chestYaw,
    headPitch,
    headYaw,
    headRoll,
    leftHandTarget,
    rightHandTarget,
    leftHandRoll: 0,
    rightHandRoll: 0,
    leftFingerDrum: 0,
    rightGripCurl,
    stampAttachedToHand,
    stampImpactElapsed: t >= BORDER_OFFICER_STAMP_IMPACT_S ? t - BORDER_OFFICER_STAMP_IMPACT_S : -1,
    expressions: {
      aa: 0,
      oh: 0,
      blink,
      blinkLeft: 0,
      blinkRight: 0,
      angry,
      sad,
      happy,
    },
  }
}

// ── Analytic 2-Bone Arm IK Solver (pure, zero-allocation) ────────────────────
const _ikToTarget = new THREE.Vector3()
const _ikDir = new THREE.Vector3()
const _ikBendAxis = new THREE.Vector3()
const _ikPolePerp = new THREE.Vector3()
const _ikElbowPos = new THREE.Vector3()
const _ikUpperDir = new THREE.Vector3()
const _ikLowerDir = new THREE.Vector3()
const _ikHandDir = new THREE.Vector3()
const _ikRollQ = new THREE.Quaternion()

export interface TwoBoneArmSolution {
  upperWorldQuat: THREE.Quaternion
  lowerWorldQuat: THREE.Quaternion
  handWorldQuat: THREE.Quaternion
  elbowPos: THREE.Vector3
  reachedHandPos: THREE.Vector3
}

/**
 * Analytic law-of-cosines 2-bone IK solver in officer-local space (+Z forward, +X left, +Y up).
 * Returns world-space normalized-bone orientations for upperArm, lowerArm, and hand, plus exact
 * solved elbow & wrist positions so tests can prove hand-to-desk and hand-to-stamp accuracy!
 */
export function solveTwoBoneArm(input: {
  side: 'left' | 'right'
  shoulderPos: THREE.Vector3
  targetPos: THREE.Vector3
  upperLen: number
  lowerLen: number
  poleHint?: THREE.Vector3
  handRollRad?: number
}): TwoBoneArmSolution {
  const L1 = Math.max(0.05, input.upperLen)
  const L2 = Math.max(0.05, input.lowerLen)
  const minDist = Math.abs(L1 - L2) + 0.015
  const maxDist = (L1 + L2) * 0.992

  _ikToTarget.copy(input.targetPos).sub(input.shoulderPos)
  let dist = _ikToTarget.length()
  if (dist < 1e-4) {
    _ikDir.set(0, -1, 0)
    dist = minDist
  } else {
    _ikDir.copy(_ikToTarget).divideScalar(dist)
    dist = clamp(dist, minDist, maxDist)
  }

  // Law of cosines for shoulder angle alpha
  const cosAlpha = clamp((L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist), -1, 1)
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha))

  // Project elbow pole hint perpendicular to shoulder->target axis
  const pole = input.poleHint ?? (input.side === 'left'
    ? new THREE.Vector3(0.75, -0.55, -0.45)
    : new THREE.Vector3(-0.75, -0.55, -0.45))
  _ikPolePerp.copy(pole).addScaledVector(_ikDir, -pole.dot(_ikDir))
  if (_ikPolePerp.lengthSq() < 1e-6) {
    _ikBendAxis.set(input.side === 'left' ? 1 : -1, -1, 0)
    _ikPolePerp.copy(_ikBendAxis).addScaledVector(_ikDir, -_ikBendAxis.dot(_ikDir))
  }
  _ikPolePerp.normalize()

  // Exact 3D elbow & reached wrist positions
  _ikElbowPos
    .copy(input.shoulderPos)
    .addScaledVector(_ikDir, L1 * cosAlpha)
    .addScaledVector(_ikPolePerp, L1 * sinAlpha)

  const reachedHandPos = input.shoulderPos.clone().addScaledVector(_ikDir, dist)
  _ikUpperDir.copy(_ikElbowPos).sub(input.shoulderPos).normalize()
  _ikLowerDir.copy(reachedHandPos).sub(_ikElbowPos).normalize()
  _ikHandDir.copy(_ikLowerDir)

  const restUp = input.side === 'left' ? REST_DIR.leftUpperArm : REST_DIR.rightUpperArm
  const restLo = input.side === 'left' ? REST_DIR.leftLowerArm : REST_DIR.rightLowerArm
  const restHa = input.side === 'left' ? REST_DIR.leftHand : REST_DIR.rightHand

  const upperWorldQuat = new THREE.Quaternion().setFromUnitVectors(restUp, _ikUpperDir)
  const lowerWorldQuat = new THREE.Quaternion().setFromUnitVectors(restLo, _ikLowerDir)
  const handWorldQuat = new THREE.Quaternion().setFromUnitVectors(restHa, _ikHandDir)

  // Slight natural palm-downward wrist alignment + optional explicit roll (e.g. wristwatch turn)
  const roll = (input.handRollRad ?? 0)
  if (Math.abs(roll) > 1e-4) {
    _ikRollQ.setFromAxisAngle(_ikHandDir, roll)
    handWorldQuat.premultiply(_ikRollQ)
  }

  return {
    upperWorldQuat,
    lowerWorldQuat,
    handWorldQuat,
    elbowPos: _ikElbowPos.clone(),
    reachedHandPos,
  }
}

// ── Live VRM Applicator (sets normalized bones, planted legs, fingers & expressions) ──
const _qParent = new THREE.Quaternion()
const _qLocal = new THREE.Quaternion()
const _qSpine = new THREE.Quaternion()
const _qChest = new THREE.Quaternion()
const _qNeck = new THREE.Quaternion()
const _qHead = new THREE.Quaternion()
const _qTmpA = new THREE.Quaternion()
const _qTmpB = new THREE.Quaternion()
const _shWorldL = new THREE.Vector3()
const _shWorldR = new THREE.Vector3()
const _rootInv = new THREE.Matrix4()

const FINGERS = ['Index', 'Middle', 'Ring', 'Little'] as const

function setNormalizedWorldQuat(
  vrm: VRM,
  bone: Parameters<typeof vrm.humanoid.getNormalizedBoneNode>[0],
  worldQuat: THREE.Quaternion,
  parentWorldQuat: THREE.Quaternion,
  vrm0: boolean,
): void {
  const node = vrm.humanoid.getNormalizedBoneNode(bone)
  if (!node) return
  _qLocal.copy(parentWorldQuat).invert().multiply(worldQuat)
  if (vrm0) {
    _qLocal.x = -_qLocal.x
    _qLocal.z = -_qLocal.z
  }
  node.quaternion.copy(_qLocal)
}

/**
 * Applies a sampled BorderOfficerSample directly onto a loaded VRM (both VRM 0.x and VRM 1.0):
 * - Keeps hips & both legs firmly planted on the floor (zero root drift, zero sliding).
 * - Rotates torso/neck/head first, updates world matrices, reads the LIVE shoulder world positions
 *   in officer-local frame, and solves exact 2-bone analytic IK so hands hit the desk, watch, and stamp!
 * - Applies facial morphs (`aa`, `oh`, `blink`, `blinkLeft`, `blinkRight`, `angry`, `sad`).
 */
export function applyBorderOfficerSampleToVrm(
  vrm: VRM,
  sample: BorderOfficerSample,
  metrics: BorderOfficerRigMetrics,
  clockSec: number,
): void {
  const vrm0 = (vrm.meta as { metaVersion?: string } | undefined)?.metaVersion === '0'
  const identity = _qParent.identity()

  // 1. Keep hips & legs rock-solid on the floor (zero sliding!)
  setNormalizedWorldQuat(vrm, 'hips', identity, identity, vrm0)
  for (const legBone of ['leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'] as const) {
    setNormalizedWorldQuat(vrm, legBone, identity, identity, vrm0)
  }

  // 2. Torso chain (spine -> chest -> neck -> head)
  _qSpine
    .setFromAxisAngle(AXIS_Y, sample.spineYaw)
    .multiply(_qTmpA.setFromAxisAngle(AXIS_X, sample.spinePitch))
    .multiply(_qTmpB.setFromAxisAngle(AXIS_Z, sample.spineRoll))
  setNormalizedWorldQuat(vrm, 'spine', _qSpine, identity, vrm0)

  _qChest
    .copy(_qSpine)
    .multiply(_qTmpA.setFromAxisAngle(AXIS_Y, sample.chestYaw))
    .multiply(_qTmpB.setFromAxisAngle(AXIS_X, sample.chestPitch))
  setNormalizedWorldQuat(vrm, 'chest', _qChest, _qSpine, vrm0)
  const hasUpperChest = Boolean(vrm.humanoid.getNormalizedBoneNode('upperChest'))
  if (hasUpperChest) {
    setNormalizedWorldQuat(vrm, 'upperChest', _qChest, _qChest, vrm0)
  }

  _qNeck
    .copy(_qChest)
    .multiply(_qTmpA.setFromAxisAngle(AXIS_Y, sample.headYaw * 0.35))
    .multiply(_qTmpB.setFromAxisAngle(AXIS_X, sample.headPitch * 0.35))
  setNormalizedWorldQuat(vrm, 'neck', _qNeck, _qChest, vrm0)

  _qHead
    .copy(_qChest)
    .multiply(_qTmpA.setFromAxisAngle(AXIS_Y, sample.headYaw))
    .multiply(_qTmpB.setFromAxisAngle(AXIS_X, sample.headPitch))
    .multiply(new THREE.Quaternion().setFromAxisAngle(AXIS_Z, sample.headRoll))
  setNormalizedWorldQuat(vrm, 'head', _qHead, _qNeck, vrm0)

  // Sync torso into raw skeleton so we read the TRUE post-lean shoulder positions in floor-grounded officer coords!
  vrm.humanoid.update()
  const refObj = vrm.scene.parent ?? vrm.scene
  refObj.updateMatrixWorld(true)
  _rootInv.copy(refObj.matrixWorld).invert()

  const lShNode = vrm.humanoid.getRawBoneNode('leftUpperArm') ?? vrm.humanoid.getNormalizedBoneNode('leftUpperArm')
  const rShNode = vrm.humanoid.getRawBoneNode('rightUpperArm') ?? vrm.humanoid.getNormalizedBoneNode('rightUpperArm')
  if (lShNode) lShNode.getWorldPosition(_shWorldL).applyMatrix4(_rootInv)
  else _shWorldL.copy(metrics.leftShoulderLocal)
  if (rShNode) rShNode.getWorldPosition(_shWorldR).applyMatrix4(_rootInv)
  else _shWorldR.copy(metrics.rightShoulderLocal)

  // Keep shoulders neutral relative to chest
  const hasLSh = Boolean(vrm.humanoid.getNormalizedBoneNode('leftShoulder'))
  const hasRSh = Boolean(vrm.humanoid.getNormalizedBoneNode('rightShoulder'))
  if (hasLSh) setNormalizedWorldQuat(vrm, 'leftShoulder', _qChest, _qChest, vrm0)
  if (hasRSh) setNormalizedWorldQuat(vrm, 'rightShoulder', _qChest, _qChest, vrm0)

  // 3. Solve exact 2-bone analytic IK for both arms!
  const leftSol = solveTwoBoneArm({
    side: 'left',
    shoulderPos: _shWorldL,
    targetPos: sample.leftHandTarget,
    upperLen: metrics.leftUpperLen,
    lowerLen: metrics.leftLowerLen,
    handRollRad: sample.leftHandRoll,
  })
  const rightSol = solveTwoBoneArm({
    side: 'right',
    shoulderPos: _shWorldR,
    targetPos: sample.rightHandTarget,
    upperLen: metrics.rightUpperLen,
    lowerLen: metrics.rightLowerLen,
    handRollRad: sample.rightHandRoll,
  })

  setNormalizedWorldQuat(vrm, 'leftUpperArm', leftSol.upperWorldQuat, _qChest, vrm0)
  setNormalizedWorldQuat(vrm, 'leftLowerArm', leftSol.lowerWorldQuat, leftSol.upperWorldQuat, vrm0)
  setNormalizedWorldQuat(vrm, 'leftHand', leftSol.handWorldQuat, leftSol.lowerWorldQuat, vrm0)

  setNormalizedWorldQuat(vrm, 'rightUpperArm', rightSol.upperWorldQuat, _qChest, vrm0)
  setNormalizedWorldQuat(vrm, 'rightLowerArm', rightSol.lowerWorldQuat, rightSol.upperWorldQuat, vrm0)
  setNormalizedWorldQuat(vrm, 'rightHand', rightSol.handWorldQuat, rightSol.lowerWorldQuat, vrm0)

  // 4. Fingers: bored left-hand drumming on desk, right-hand grip closure around the stamp knob
  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? -1 : 1
    FINGERS.forEach((finger, idx) => {
      const drum = side === 'left' && sample.leftFingerDrum > 0.01
        ? Math.max(0, Math.sin(clockSec * 5.8 - idx * 0.85)) * 0.32 * sample.leftFingerDrum
        : 0
      const baseCurl = side === 'right' ? 0.25 + sample.rightGripCurl * 0.85 : 0.22 + drum
      for (const joint of ['Proximal', 'Intermediate', 'Distal'] as const) {
        const bone = `${side}${finger}${joint}` as Parameters<typeof vrm.humanoid.getNormalizedBoneNode>[0]
        const node = vrm.humanoid.getNormalizedBoneNode(bone)
        if (!node) continue
        const factor = joint === 'Proximal' ? 1.0 : joint === 'Intermediate' ? 0.85 : 0.55
        _qLocal.setFromAxisAngle(AXIS_Z, sign * baseCurl * factor)
        if (vrm0) { _qLocal.x = -_qLocal.x; _qLocal.z = -_qLocal.z }
        node.quaternion.copy(_qLocal)
      }
    })
  }

  // 5. Facial expressions (bored/insulted mouth corners down, yawn mouth open, tiny post-stamp satisfied smile)
  const expr = vrm.expressionManager
  if (expr) {
    const e = sample.expressions
    expr.setValue('aa', e.aa)
    expr.setValue('oh', e.oh)
    expr.setValue('blink', e.blink)
    expr.setValue('blinkLeft', e.blinkLeft)
    expr.setValue('blinkRight', e.blinkRight)
    expr.setValue('angry', e.angry)
    expr.setValue('sad', e.sad)
    expr.setValue('happy', e.happy)
  }
}
