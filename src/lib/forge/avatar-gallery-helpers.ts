// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// AVATAR GALLERY HELPERS — pure thumbnail batch scheduling so a cold
// thumb cache + delayed /api/avatars/list never cancels and strands
// conjured or stock avatar thumbnails, and unmount while loading
// cleanly fences late renders/PUTs before disposing the shared rig.
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

export interface ThumbBatchCandidate {
  id: string
  name: string
  file: string
  url?: string
}

/**
 * Return avatars that still need thumbnails generated.
 * Waits until BOTH the existing thumb list AND the disk/conjured scan have resolved
 * so a fast /api/avatar-thumbs response never starts a partial batch that gets cancelled
 * when /api/avatars/list arrives with conjured GLBs.
 */
export function selectMissingThumbAvatars<T extends ThumbBatchCandidate>(
  avatars: readonly T[],
  existingThumbIds: ReadonlySet<string>,
  attemptedIds: ReadonlySet<string>,
  thumbsLoaded: boolean,
  diskScanCompleted: boolean,
): T[] {
  if (!thumbsLoaded || !diskScanCompleted) return []
  return avatars.filter(a => !existingThumbIds.has(a.id) && !attemptedIds.has(a.id))
}

export interface ThumbBatchRunnerOptions<T extends ThumbBatchCandidate> {
  generateOne: (avatar: T, isDisposed: () => boolean) => Promise<boolean>
  onProgress?: (progress: { done: number; total: number; active: boolean }) => void
  onThumbSaved?: (id: string) => void
  onBatchEnd?: () => void
}

/**
 * Serializes thumbnail generation into one active rig at a time:
 * - Automatically re-checks for newly arrived avatars when a batch finishes.
 * - Keeps rig ownership with the active batch until an in-flight item settles,
 *   passing `isDisposed` so late awaits skip rendering and PUTs cleanly.
 * - Suppresses all progress/save callbacks once disposed.
 */
export function createThumbBatchRunner<T extends ThumbBatchCandidate>(
  options: ThumbBatchRunnerOptions<T>,
) {
  let disposed = false
  let running = false
  let pendingReschedule = false
  let latestAvatars: readonly T[] = []
  let latestThumbIds: ReadonlySet<string> = new Set()
  let latestThumbsLoaded = false
  let latestDiskScanCompleted = false
  const attempted = new Set<string>()
  let activeBatchDone: Promise<void> = Promise.resolve()
  const isDisposed = () => disposed

  const runNext = () => {
    if (disposed) return
    const missing = selectMissingThumbAvatars(
      latestAvatars,
      latestThumbIds,
      attempted,
      latestThumbsLoaded,
      latestDiskScanCompleted,
    )
    if (missing.length === 0) return

    if (running) {
      pendingReschedule = true
      return
    }

    running = true
    pendingReschedule = false
    options.onProgress?.({ done: 0, total: missing.length, active: true })

    activeBatchDone = (async () => {
      try {
        for (let i = 0; i < missing.length; i++) {
          if (disposed) break
          const avatar = missing[i]
          attempted.add(avatar.id)
          try {
            const ok = await options.generateOne(avatar, isDisposed)
            if (ok && !disposed) {
              options.onThumbSaved?.(avatar.id)
            }
          } catch {
            // Isolated per avatar; attempted prevents infinite retries on a broken file.
          }
          if (!disposed) {
            options.onProgress?.({ done: i + 1, total: missing.length, active: true })
          }
        }
      } finally {
        running = false
        options.onBatchEnd?.()
        if (!disposed) {
          options.onProgress?.({ done: missing.length, total: missing.length, active: false })
          if (pendingReschedule) {
            pendingReschedule = false
            runNext()
          }
        }
      }
    })()
  }

  return {
    sync(state: {
      avatars: readonly T[]
      existingThumbIds: ReadonlySet<string>
      thumbsLoaded: boolean
      diskScanCompleted: boolean
    }) {
      latestAvatars = state.avatars
      latestThumbIds = state.existingThumbIds
      latestThumbsLoaded = state.thumbsLoaded
      latestDiskScanCompleted = state.diskScanCompleted
      runNext()
    },
    waitIdle(): Promise<void> {
      return activeBatchDone.then(() => (running ? activeBatchDone : undefined))
    },
    dispose() {
      disposed = true
      pendingReschedule = false
      // When idle, free any lingering rig immediately; when busy, the active batch's
      // finally block owns onBatchEnd so the rig stays intact until the in-flight await settles.
      if (!running) {
        options.onBatchEnd?.()
      }
    },
  }
}
