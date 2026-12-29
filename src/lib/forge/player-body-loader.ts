// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// PLAYER BODY LOADER — Non-suspending async body loader with backoff
// retry, strict cancellation/borrowed-env disposal, smooth camera height
// easing across swaps, and plain stand-in gait math.
//
// Keeps PlayerAvatar's single movement controller, collision body, and
// camera alive even while the chosen VRM/GLB downloads or fails to load.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import * as THREE from 'three'
import { VRMUtils } from '@pixiv/three-vrm'

/** Backoff schedule (ms) after consecutive failed body downloads. */
export const PLAYER_BODY_RETRY_DELAYS_MS = [2000, 4000, 8000, 15000] as const

/** Reference height (metres) matching combat-stance.ts REFERENCE_AVATAR_HEIGHT and the plain stand-in body. */
export const STAND_IN_AVATAR_HEIGHT = 1.65

/** Exponential ease rate (1/s) for camera framing height across stand-in ↔ real body swaps. */
const CAMERA_HEIGHT_EASE_RATE = 5

/** Delay before retrying after `failedAttempts` consecutive failures (1-based). */
export function playerBodyRetryDelay(failedAttempts: number): number {
  const index = Math.max(0, Math.min(PLAYER_BODY_RETRY_DELAYS_MS.length - 1, Math.floor(failedAttempts) - 1))
  return PLAYER_BODY_RETRY_DELAYS_MS[index]
}

/** A body's file, in one read. three's own loader streams it through a second copy: 0.5 s on a busy page (Perf, 28 Dec). */
export async function fetchBodyFile(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.arrayBuffer()
}

export interface PlayerBodyLoadOptions<T> {
  load: () => Promise<T | null>
  onReady: (body: T) => void
  onError?: (error: unknown, failedAttempts: number, nextRetryMs: number) => void
  disposeBody: (body: T) => void
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export interface PlayerBodyLoadHandle {
  /** Trigger an immediate retry if a retry timer is waiting (no-op if already loaded, in flight, or cancelled). */
  retryNow: () => void
  /** Cancel any in-flight load / pending timer and dispose the active body (idempotent). */
  cancel: () => void
}

/**
 * Start loading one player body URL with automatic backoff retries on failure and
 * guaranteed cleanup on cancellation (including late resolutions and throwing `onReady` prep).
 */
export function startPlayerBodyLoad<T>(options: PlayerBodyLoadOptions<T>): PlayerBodyLoadHandle {
  const schedule = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const unschedule = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))

  let cancelled = false
  let inFlight = false
  let failedAttempts = 0
  let retryHandle: unknown = null
  let activeBody: T | null = null
  let disposed = false

  const clearPendingRetry = () => {
    if (retryHandle !== null) {
      unschedule(retryHandle)
      retryHandle = null
    }
  }

  const disposeOnce = (body: T) => {
    if (body === activeBody) {
      if (disposed) return
      disposed = true
      activeBody = null
    }
    options.disposeBody(body)
  }

  const scheduleRetry = (error: unknown) => {
    if (cancelled) return
    failedAttempts += 1
    const delayMs = playerBodyRetryDelay(failedAttempts)
    options.onError?.(error, failedAttempts, delayMs)
    clearPendingRetry()
    retryHandle = schedule(() => {
      retryHandle = null
      attemptLoad()
    }, delayMs)
  }

  const attemptLoad = () => {
    if (cancelled || inFlight || activeBody !== null) return
    inFlight = true
    let pending: Promise<T | null>
    try {
      pending = Promise.resolve(options.load())
    } catch (error) {
      inFlight = false
      scheduleRetry(error)
      return
    }
    pending.then(
      (body) => {
        inFlight = false
        if (cancelled) {
          if (body !== null) {
            try { options.disposeBody(body) } catch {}
          }
          return
        }
        if (body === null) {
          scheduleRetry(new Error('Body file had no VRM or humanoid skeleton'))
          return
        }
        try {
          options.onReady(body)
        } catch (error) {
          try { options.disposeBody(body) } catch {}
          scheduleRetry(error)
          return
        }
        activeBody = body
        disposed = false
      },
      (error) => {
        inFlight = false
        scheduleRetry(error)
      },
    )
  }

  attemptLoad()

  return {
    retryNow() {
      if (cancelled || inFlight || activeBody !== null) return
      clearPendingRetry()
      attemptLoad()
    },
    cancel() {
      if (cancelled) return
      cancelled = true
      clearPendingRetry()
      if (activeBody !== null) disposeOnce(activeBody)
    },
  }
}

/**
 * Dispose a body scene owned by PlayerAvatar (geometries, materials, and body-owned textures)
 * WITHOUT disposing borrowed world `scene.environment` textures attached to materials for IBL.
 */
export function disposeOwnedBodyScene(
  scene: THREE.Object3D,
  borrowedEnvMaps?: WeakSet<THREE.Texture> | Set<THREE.Texture> | null,
): void {
  if (borrowedEnvMaps) {
    scene.traverse((child) => {
      const matField = (child as unknown as { material?: THREE.Material | THREE.Material[] }).material
      if (!matField) return
      const mats = Array.isArray(matField) ? matField : [matField]
      for (const mat of mats) {
        if (!mat) continue
        const rec = mat as unknown as Record<string, unknown>
        for (const key of Object.keys(rec)) {
          const val = rec[key]
          if (val && typeof val === 'object' && (val as THREE.Texture).isTexture && borrowedEnvMaps.has(val as THREE.Texture)) {
            rec[key] = null
          }
        }
        const shader = mat as unknown as { isShaderMaterial?: boolean; uniforms?: Record<string, { value?: unknown }> }
        if (shader.isShaderMaterial && shader.uniforms) {
          for (const uniform of Object.values(shader.uniforms)) {
            const val = uniform?.value
            if (val && typeof val === 'object' && (val as THREE.Texture).isTexture && borrowedEnvMaps.has(val as THREE.Texture)) {
              uniform.value = null
            }
          }
        }
      }
    })
  }
  VRMUtils.deepDispose(scene)
}

/**
 * Ease the camera's framing height smoothly from the stand-in body height (1.65 m) to the
 * real body's measured height across the swap, avoiding a single-frame camera jump.
 */
export function easeAvatarCameraHeight(currentHeight: number, targetHeight: number, delta: number): number {
  if (!Number.isFinite(targetHeight) || targetHeight <= 0) return currentHeight
  if (!Number.isFinite(currentHeight) || currentHeight <= 0) return targetHeight
  if (!(delta > 0)) return currentHeight
  const next = currentHeight + (targetHeight - currentHeight) * (1 - Math.exp(-CAMERA_HEIGHT_EASE_RATE * delta))
  return Math.abs(targetHeight - next) < 1e-4 ? targetHeight : next
}

/** Camera scale factor derived from the eased height, clamped identically to combat-stance.ts playerHeightScale(). */
export function cameraHeightScaleFrom(height: number): number {
  if (!Number.isFinite(height) || height <= 0) return 1
  return Math.max(0.6, Math.min(1.8, height / STAND_IN_AVATAR_HEIGHT))
}

export interface StandInGaitPose {
  /** Left/right leg pitch around X (radians; opposite signs). */
  legSwing: number
  /** Left/right arm pitch around X (radians; counter-phase to legs). */
  armSwing: number
  /** Subtle vertical torso bob (metres, >= 0). */
  bobY: number
}

/**
 * Pure walking pose for the plain stand-in body while the real VRM/GLB downloads or retries.
 * Returns neutral stance when speed <= 0.08 m/s or airborne.
 */
export function standInGaitPose(speed: number, phase: number, airborne = false): StandInGaitPose {
  if (airborne || !Number.isFinite(speed) || speed <= 0.08) {
    return { legSwing: 0, armSwing: 0, bobY: 0 }
  }
  const intensity = Math.min(1, speed / 4.5)
  const swing = Math.sin(phase) * (0.28 + 0.34 * intensity)
  const bobY = Math.abs(Math.sin(phase)) * (0.015 + 0.025 * intensity)
  return {
    legSwing: swing,
    armSwing: -swing * 0.7,
    bobY,
  }
}
