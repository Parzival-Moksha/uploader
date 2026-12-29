// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// ENVIRONMENT INTENSITY SYNC — event-driven IBL envMapIntensity updater
// Replaces the legacy 60-frame polling scene.traverse() in ForgeRealm.
// Syncs immediately on intensity, environment, world, load, or content
// changes (with a short settle pass for same-frame avatar overrides and
// async Suspense commits), plus a slow fallback net every 300 frames
// (~5s @ 60fps, 5x fewer steady-state traversals than main).
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

import type * as THREE from 'three'

export interface EnvironmentSyncState {
  intensity: number | null
  environment: THREE.Texture | null | undefined
  loadedCount: number
  childCount: number
  worldId: string | null
  contentKey: number
  settleFrames: number
  framesSinceSync: number
}

/** Trailing settle delay for same-frame avatar IBL swaps (PlayerAvatar/RemoteVRMAvatar set 1.2 after sync). */
export const ENVIRONMENT_SYNC_ENV_SETTLE_FRAMES = 2
/** Trailing settle delay for async R3F <Suspense> commits after load/content changes. */
export const ENVIRONMENT_SYNC_SETTLE_FRAMES = 10
/** Slow fallback net (~5s @ 60fps) for cached bodies/meshes arriving without bumping any watched signal. */
export const ENVIRONMENT_SYNC_FALLBACK_FRAMES = 300

export function createEnvironmentSyncState(): EnvironmentSyncState {
  return {
    intensity: null,
    environment: undefined,
    loadedCount: -1,
    childCount: -1,
    worldId: null,
    contentKey: -1,
    settleFrames: 0,
    framesSinceSync: 0,
  }
}

/**
 * Pure O(1) check — mutates `state` in place (zero per-frame heap allocations)
 * and returns true only when a scene traversal is needed:
 *  - environment intensity or scene.environment changed (environment change arms
 *    a short settle pass to catch same-frame PlayerAvatar/RemoteVRMAvatar swaps)
 *  - world/load/content counters changed (arms a 10-frame settle pass for Suspense)
 *  - an armed trailing settle pass expires
 *  - slow fallback safety net expires after ENVIRONMENT_SYNC_FALLBACK_FRAMES
 */
export function advanceEnvironmentSyncState(
  state: EnvironmentSyncState,
  intensity: number,
  environment: THREE.Texture | null,
  loadedCount: number,
  childCount: number,
  worldId: string | null,
  contentKey: number,
): boolean {
  const intensityChanged = state.intensity !== intensity
  const environmentChanged = state.environment !== environment
  const sceneChanged =
    state.loadedCount !== loadedCount ||
    state.childCount !== childCount ||
    state.worldId !== worldId ||
    state.contentKey !== contentKey

  if (intensityChanged || environmentChanged || sceneChanged) {
    state.intensity = intensity
    state.environment = environment
    state.loadedCount = loadedCount
    state.childCount = childCount
    state.worldId = worldId
    state.contentKey = contentKey
    state.framesSinceSync = 0
    if (sceneChanged) {
      state.settleFrames = Math.max(state.settleFrames, ENVIRONMENT_SYNC_SETTLE_FRAMES)
    } else if (environmentChanged) {
      state.settleFrames = Math.max(state.settleFrames, ENVIRONMENT_SYNC_ENV_SETTLE_FRAMES)
    }
    return true
  }

  state.framesSinceSync += 1

  if (state.settleFrames > 0) {
    state.settleFrames -= 1
    if (state.settleFrames === 0) {
      state.framesSinceSync = 0
      return true
    }
  }

  if (state.framesSinceSync >= ENVIRONMENT_SYNC_FALLBACK_FRAMES) {
    state.framesSinceSync = 0
    return true
  }

  return false
}

let skyLight: number | null = null
/** How strong the sky lights things in the world on screen; null when nobody keeps it. For a body that dresses between two
 *  syncs: with a value of its own it glowed orange at dusk until the next one, up to 5 s (Citizens' films, 27 Dec). */
export const worldSkyLight = (): number | null => skyLight
export function forgetWorldSkyLight(): void { skyLight = null }

export function applyEnvironmentIntensityToScene(
  scene: Pick<THREE.Object3D, 'traverse'>,
  target: number,
): number {
  skyLight = target
  let updated = 0
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial
      if (std && std.envMapIntensity !== undefined && std.envMapIntensity !== target) {
        std.envMapIntensity = target
        updated += 1
      }
    }
  })
  return updated
}
