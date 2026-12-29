// When a screenshot may be taken: the world has loaded and no model or texture has been loading for a moment.

const POLL_MS = 100
const QUIET_MS = 600
/** The tool gives up after 20 s, settle and delivery included. */
const MAX_WAIT_MS = 12_000

/**
 * False only when the world itself never loaded. A world whose files never stop loading is pictured
 * at the end of the wait, as before.
 */
export async function waitForSettledScene(
  worldLoaded: () => boolean,
  filesLoading: () => boolean,
  now: () => number = Date.now,
  sleep: (ms: number) => Promise<unknown> = ms => new Promise(resolve => setTimeout(resolve, ms)),
): Promise<boolean> {
  const start = now()
  let quietSince: number | null = null
  while (now() - start < MAX_WAIT_MS) {
    if (worldLoaded() && !filesLoading()) {
      quietSince ??= now()
      if (now() - quietSince >= QUIET_MS) return true
    } else {
      quietSince = null
    }
    await sleep(POLL_MS)
  }
  return worldLoaded()
}
