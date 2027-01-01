// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// VR FIREBOLT LOOK — real flame in headset without bloom.
//
// In VR, post-processing bloom is off (Flop Saver tier 2). Un-tonemapped
// emissive cores (> 1.0) plus stacked AdditiveBlending halos/cones clip to
// flat white over bright ground, and grey smoke right at the spawn turns the
// near trail into a solid white-grey cone in front of the player's eyes.
//
// Pure constants and segment math here so every VR rule is unit-tested and
// desktop/phone visuals remain untouched.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import type { Vec3 } from '../flight'

/** How far ahead of the VR controller tip a bolt leaves (keeps the flame clear of the face). */
export const VR_CAST_LEAD_M = 0.75
/** Minimum lead when shooting a wall or target right in front of the hand. */
export const VR_CAST_MIN_LEAD_M = 0.15
/** Clearance kept in front of a close target so the bolt never spawns behind it. */
export const VR_CAST_TARGET_MARGIN_M = 0.25

/** Distance from the bolt's origin in VR before any smoke puff may appear. */
export const VR_FIREBOLT_SMOKE_LEAD_M = 0.5
/** Offset placing VR smoke puffs behind the flame core so smoke never covers the light core. */
export const VR_FIREBOLT_SMOKE_BEHIND_M = 0.28

/** Thin, dark VR smoke settings (desktop/phone keep BoltSmoke's original constants). */
export const VR_BOLT_SMOKE = {
  color: '#1b1715',
  startSize: 0.11,
  endSize: 0.34,
  peakAlpha: 0.2,
  spacingMul: 1.5,
  lifeMul: 0.65,
  fadeInRate: 3.5,
} as const

/** Warm non-clipping VR flame palettes and compact scales for Firebolt designs A, B, C. */
export const VR_COMET_TAIL = {
  haloRadius: 0.22,
  haloColor: '#e8410c',
  haloOpacity: 0.22,
  shellRadius: 0.145,
  shellColor: '#ff6b14',
  shellOpacity: 0.86,
  coreRadius: 0.09,
  coreColor: '#ffd94a',
  tailOffsets: [0.16, 0.30, 0.45, 0.62] as readonly number[],
  tailRadii: [0.1, 0.08, 0.058, 0.038] as readonly number[],
  tailColors: ['#ffad2e', '#ff7014', '#e03c0a', '#9e1e08'] as readonly string[],
  tailOpacities: [0.78, 0.58, 0.4, 0.24] as readonly number[],
} as const

export const VR_SOLAR_FLARE = {
  haloRadius: 0.23,
  haloScale: 1.08,
  haloColor: '#e8480c',
  haloOpacity: 0.2,
  coreRadius: 0.125,
  coreColor: '#ffd23a',
  rimRadius: 0.16,
  rimColor: '#ff6e14',
  rimOpacity: 0.48,
  ringInner: 0.145,
  ringOuter: 0.225,
  ringColor: '#ff9618',
  ringOpacity: 0.62,
  arcOffset: 0.21,
  arcRadius: 0.115,
  arcTube: 0.026,
  arcEmissiveIntensity: 0.85,
  arcOpacity: 0.84,
  arcHues: ['#ff841a', '#e8430c'] as readonly [string, string],
  coneRadius: 0.09,
  coneLength: 0.26,
  coneOffsetZ: -0.21,
  coneColor: '#ff5c0c',
  coneOpacity: 0.58,
  trailRadius: 0.075,
  trailEarlyColor: '#ffae2b',
  trailLateColor: '#e0420c',
  trailPeakOpacity: 0.42,
} as const

export const VR_PHOENIX_FEATHER = {
  haloRadius: 0.15,
  haloColor: '#e84a0c',
  haloOpacity: 0.24,
  mainEmissive: '#ff6a00',
  mainEmissiveIntensity: 0.85,
  mirrorEmissive: '#b8240c',
  mirrorEmissiveIntensity: 0.65,
  mirrorOpacity: 0.78,
  emberEarlyColor: '#ffb72b',
  emberLateColor: '#ff5500',
  emberPeakOpacity: 0.85,
} as const

/** Same no-bloom white-clip fix for Ice Bolt B (Frozen Flame): keeps cyan/frost-blue saturation in VR. */
export const VR_FROZEN_FLAME = {
  haloRadius: 0.23,
  haloColor: '#1d7ed6',
  haloOpacity: 0.2,
  outerColor: '#2494e8',
  outerOpacity: 0.72,
  coneRadius: 0.12,
  coneLength: 0.26,
  coneOffsetZ: 0.22,
  coneColor: '#38bdf8',
  coneOpacity: 0.72,
  coreColor: '#9be8ff',
  tipColor: '#6cd6ff',
  tipOpacity: 0.88,
  flakeColor: '#38bdf8',
  flakePeakOpacity: 0.8,
} as const

/** Same no-bloom white-clip fix for Lightning Bolt B (Tesla Coil): keeps copper rings and violet arcs distinct in VR. */
export const VR_TESLA_COIL = {
  ringColor: '#ff7a18',
  ringEmissive: '#e85d0c',
  ringEmissiveIntensity: 0.85,
  haloColor: '#ffae2b',
  haloOpacity: 0.28,
  arcColor: '#a855f7',
  arcOpacity: 0.9,
  coreColor: '#ff8a2c',
  coreOpacity: 0.45,
  trailColor: '#9333ea',
  trailPeakOpacity: 0.36,
} as const

/**
 * How far ahead of the VR controller tip a bolt spawns. Normal shots start 0.75 m
 * out along the ray (well clear of the face); close-range shots clamp back so the
 * bolt never starts behind a nearby wall or target.
 */
export function vrCastLeadFor(aimDistance: number): number {
  if (!Number.isFinite(aimDistance)) return VR_CAST_LEAD_M
  const targetLead = Math.max(VR_CAST_MIN_LEAD_M, Math.min(VR_CAST_LEAD_M, aimDistance - VR_CAST_TARGET_MARGIN_M))
  return Math.max(0, Math.min(targetLead, aimDistance - 0.05))
}

/**
 * Computes the sub-segment along which VR smoke may be emitted for a bolt step:
 * - Never emits within `leadM` (default 0.5 m) of the bolt's origin.
 * - Always trails `behindM` (default 0.28 m) behind the flame head so smoke
 *   never covers the light core.
 * - Adjacent steps produce contiguous, non-overlapping smoke intervals.
 */
export function vrSmokeSegment(
  distanceBefore: number,
  from: Vec3,
  to: Vec3,
  leadM = VR_FIREBOLT_SMOKE_LEAD_M,
  behindM = VR_FIREBOLT_SMOKE_BEHIND_M,
): { from: Vec3; to: Vec3 } | null {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const dz = to[2] - from[2]
  const stepLen = Math.hypot(dx, dy, dz)
  if (stepLen <= 1e-6) return null
  const distanceAfter = distanceBefore + stepLen
  const endDist = distanceAfter - behindM
  const startDist = Math.max(leadM, distanceBefore - behindM)
  if (endDist <= startDist) return null
  const ux = dx / stepLen, uy = dy / stepLen, uz = dz / stepLen
  const sOffset = startDist - distanceBefore
  const eOffset = endDist - distanceBefore
  return {
    from: [from[0] + ux * sOffset, from[1] + uy * sOffset, from[2] + uz * sOffset],
    to: [from[0] + ux * eOffset, from[1] + uy * eOffset, from[2] + uz * eOffset],
  }
}
