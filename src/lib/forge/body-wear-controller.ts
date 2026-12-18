export interface BodyWearControllerDeps {
  getCurrentAvatarUrl: () => string | null
  applyAvatarUrl: (url: string) => void
  closePicker: () => void
  invalidateProfile: () => void
  claimXp: (before: string | null, next: string) => void
  defaultAvatarUrl: string
  basePath?: string
  fetchImpl?: typeof fetch
}

export interface BodyWearController {
  wearLocalPath: (avatarUrl: string | null) => Promise<void>
  dispose: () => void
}

/**
 * Serialized, latest-choice-wins controller for Change Body / Avatar Gallery picks:
 * - Applies the newly picked body on screen immediately
 * - Keeps every already-sent `POST /api/profile/avatar3d` serialized through its actual
 *   HTTP response so an earlier slow request can never finish after a newer pick and
 *   overwrite the saved profile on disk
 * - Drops superseded queued picks before sending them and suppresses stale XP/profile refreshes
 */
export function createBodyWearController(getDeps: () => BodyWearControllerDeps): BodyWearController {
  let latestSeq = 0
  let chain: Promise<void> = Promise.resolve()

  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const run = chain.then(task, task)
    chain = run.then(() => undefined, () => undefined)
    return run
  }

  const wearLocalPath = (avatarUrl: string | null): Promise<void> => {
    const seq = ++latestSeq

    const deps = getDeps()
    const before = deps.getCurrentAvatarUrl()
    deps.applyAvatarUrl(avatarUrl || deps.defaultAvatarUrl)
    deps.closePicker()

    return enqueue(async () => {
      if (seq !== latestSeq) return
      const d = getDeps()
      const f = d.fetchImpl ?? fetch
      const base = d.basePath ?? ''
      let saved = false
      try {
        const response = await f(`${base}/api/profile/avatar3d`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: avatarUrl, urlType: avatarUrl ? 'localPath' : 'remove' }),
        })
        saved = response.ok
      } catch {
        /* body is on screen already; profile keeps the old one */
      }
      if (seq !== latestSeq) return
      d.invalidateProfile()
      if (saved && avatarUrl && avatarUrl !== before) {
        d.claimXp(before, avatarUrl)
      }
    })
  }

  return {
    wearLocalPath,
    dispose: () => {
      latestSeq += 1
    },
  }
}
