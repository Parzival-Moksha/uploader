// ░▒▓ POWERJUMP SIGNAL & REMOTE TRACKING ▓▒░
// Pure helpers for syncing Powerjump across peers over the existing animState
// channel (works on both Colyseus WorldRoom and collab-hub Online Worlds, even
// when PvP is off) and for preserving remote vertical elevation in multi-level
// worlds like Upfall and mid-air Powerjump arcs.

export const POWERJUMP_ANIM_PREFIX = 'powerjump-'
/** Hold the broadcast tag long enough for several 15 Hz presence ticks. */
export const POWERJUMP_HOLD_MS = 450
/** Minimum interval between remote take-off triggers per player (stops 15 Hz tag-flip spam). */
export const REMOTE_MIN_TAKEOFF_INTERVAL_MS = 300
const REMOTE_MIN_AIR_MS = 220
const REMOTE_GROUNDED_FALLBACK_MS = 450
const REMOTE_STILL_LAND_MS = 110
const REMOTE_LEDGE_STILL_MS = 180
const REMOTE_MAX_STILL_STEP_MS = 60
const REMOTE_FALL_DROP_M = 0.4
const REMOTE_FALL_MIN_SPEED = 2.0
const REMOTE_MAX_AIR_MS = 4000
const REMOTE_MIN_Y = -2000
const REMOTE_MAX_Y = 5000

const GROUNDED_ANIMS = new Set(['idle', 'walk', 'run', 'sprint'])

/** Encode a Powerjump sequence (0..9) into an animState string accepted by both room servers. */
export function encodePowerjumpAnim(seq: number): string {
  const digit = ((Math.trunc(seq) % 10) + 10) % 10
  return `${POWERJUMP_ANIM_PREFIX}${digit}`
}

/** Extract the 0..9 Powerjump sequence from an animState, or null if it is not a Powerjump tag. */
export function parsePowerjumpAnim(state: string | null | undefined): number | null {
  if (typeof state !== 'string' || !state.startsWith(POWERJUMP_ANIM_PREFIX)) return null
  const tail = state.slice(POWERJUMP_ANIM_PREFIX.length)
  if (!/^[0-9]$/.test(tail)) return null
  return Number(tail)
}

export function isPowerjumpAnim(state: string | null | undefined): boolean {
  return parsePowerjumpAnim(state) !== null
}

/**
 * Keep a remote player's reported elevation instead of snapping heights > 0.75 m
 * down to bare terrainY (which broke elevated worlds like Upfall and mid-air Powerjumps).
 * Falls back to terrainY only for non-finite values.
 */
export function resolveRemoteElevation(reportedY: number, terrainY: number): number {
  if (!Number.isFinite(reportedY)) return Number.isFinite(terrainY) ? terrainY : 0
  return Math.max(REMOTE_MIN_Y, Math.min(REMOTE_MAX_Y, reportedY))
}

export type PowerjumpTargetGetter = () => [number, number, number] | null

const targets = new Map<string, PowerjumpTargetGetter>()

export function registerPowerjumpTarget(sourceId: string, getter: PowerjumpTargetGetter): () => void {
  if (!sourceId) return () => {}
  targets.set(sourceId, getter)
  return () => {
    if (targets.get(sourceId) === getter) targets.delete(sourceId)
  }
}

export function readPowerjumpTarget(sourceId: string | undefined): [number, number, number] | null {
  if (!sourceId) return null
  return targets.get(sourceId)?.() ?? null
}

export interface RemotePowerjumpStep {
  tookOff: boolean
  landed: boolean
  impactSpeed: number
}

export interface RemotePowerjumpTracker {
  step(animState: string | null | undefined, y: number, nowMs: number, dtSec: number): RemotePowerjumpStep
  reset(): void
}

/**
 * Tracks one remote player's Powerjump take-offs and landings from their
 * replicated animState and interpolated Y height.
 */
export function createRemotePowerjumpTracker(): RemotePowerjumpTracker {
  let initialized = false
  let lastSeq: number | null = null
  let lastTakeoffMs = -Infinity
  let inAir = false
  let startMs = 0
  let peakY = 0
  let prevY = 0
  let peakFallSpeed = 0
  let stillMs = 0

  return {
    reset() {
      initialized = false
      lastSeq = null
      lastTakeoffMs = -Infinity
      inAir = false
      startMs = 0
      peakY = 0
      prevY = 0
      peakFallSpeed = 0
      stillMs = 0
    },
    step(animState, y, nowMs, dtSec): RemotePowerjumpStep {
      const seq = parsePowerjumpAnim(animState)
      if (!initialized) {
        initialized = true
        lastSeq = seq
        prevY = y
        return { tookOff: false, landed: false, impactSpeed: 0 }
      }

      const dt = Math.max(0.001, Math.min(0.25, dtSec))
      const vy = (y - prevY) / dt
      prevY = y

      if (seq !== null && seq !== lastSeq) {
        lastSeq = seq
        if (nowMs - lastTakeoffMs >= REMOTE_MIN_TAKEOFF_INTERVAL_MS) {
          lastTakeoffMs = nowMs
          inAir = true
          startMs = nowMs
          peakY = y
          peakFallSpeed = 0
          stillMs = 0
          return { tookOff: true, landed: false, impactSpeed: 0 }
        }
      }

      if (!inAir) return { tookOff: false, landed: false, impactSpeed: 0 }

      if (y > peakY) peakY = y
      if (vy < -0.2) peakFallSpeed = Math.max(peakFallSpeed, -vy)

      const elapsed = nowMs - startMs
      if (elapsed >= REMOTE_MAX_AIR_MS) {
        inAir = false
        return { tookOff: false, landed: false, impactSpeed: 0 }
      }

      if (elapsed < REMOTE_MIN_AIR_MS) {
        return { tookOff: false, landed: false, impactSpeed: 0 }
      }

      const droppedFromPeak = peakY - y
      const groundedAnim = typeof animState === 'string' && GROUNDED_ANIMS.has(animState)
      if (Math.abs(vy) < 0.35) stillMs += Math.min(dt * 1000, REMOTE_MAX_STILL_STEP_MS)
      else stillMs = 0

      const fellClearly = droppedFromPeak > REMOTE_FALL_DROP_M && peakFallSpeed >= REMOTE_FALL_MIN_SPEED
      const settledByAnim = groundedAnim && Math.abs(vy) < 1.2 && (
        fellClearly || (elapsed >= REMOTE_GROUNDED_FALLBACK_MS && stillMs >= REMOTE_LEDGE_STILL_MS)
      )
      const settledByHeight = fellClearly && stillMs >= REMOTE_STILL_LAND_MS

      if (settledByAnim || settledByHeight) {
        inAir = false
        const impactSpeed = Math.max(4, Math.min(18, peakFallSpeed || Math.sqrt(Math.max(0, droppedFromPeak) * 28)))
        return { tookOff: false, landed: true, impactSpeed }
      }

      return { tookOff: false, landed: false, impactSpeed: 0 }
    },
  }
}
