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

// ── which picture a card shows ──

const normThumb = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * The gallery picture of each avatar: `<id>.jpg` when there is one, else the picture named after the avatar's own
 * file (`Crustybutt_da_king.vrm` -> `crustybuttdaking`-like names). The package and the deployed Oasis ship a
 * portrait by its body's file name, the gallery made them by catalog id; either one counts, so a shipped picture is
 * never shown as missing (the owner's phone playtest, 14 Dec: Gary Grifter, Crustybutt and Grifter Squaddie blank).
 * Returns avatar id -> thumb id (the file name without .jpg) for the avatars that have one.
 */
export function thumbIdsByAvatar(
  avatars: readonly { id: string; file: string }[],
  thumbIds: ReadonlySet<string>,
): Map<string, string> {
  const byStem = new Map<string, string>()
  for (const t of thumbIds) if (!byStem.has(normThumb(t))) byStem.set(normThumb(t), t)
  const out = new Map<string, string>()
  for (const avatar of avatars) {
    if (thumbIds.has(avatar.id)) { out.set(avatar.id, avatar.id); continue }
    const stem = normThumb(avatar.file.replace(/\.[^.]+$/, ''))
    const hit = stem ? byStem.get(stem) : undefined
    if (hit) out.set(avatar.id, hit)
  }
  return out
}

/** One showing of a body in Change Body's preview: a new one each time a body is chosen, even one shown before. */
export interface PreviewRequest { readonly id: string }

/** A fresh request for the chosen body (null when none). Never reuse one across choices: picking A, then B, then A
 *  again must wait for A's new load (Merge Kid on 95b532d6: an old "A is ready" hid A's picture over an empty stage). */
export function previewRequestFor(id: string | null | undefined): PreviewRequest | null {
  return id ? { id } : null
}

/** The live body of this very request has drawn: the picture standing in for it may go. */
export function previewReady(loaded: PreviewRequest | null, current: PreviewRequest | null): boolean {
  return current !== null && loaded === current
}
