// ░▒▓ DOES THIS OASIS TAKE UPLOADS? — the page's side of the doorman's switch (lib/media-library.ts mediaUploadsOn,
// server-side): GET /api/media/list answers `uploads`. On the deployed Oasis it is the Innkeeper's live switch (the
// owner, 1 Dec 23:30: strangers may upload while it is on). Read through the shared cache (lib/cached-json.ts), so the
// spell book, its cast and the three cards ask once. Closed until read: a page that has not heard yet refuses. ▓▒░

import { getCachedJson, useCachedJson } from './cached-json'

export const MEDIA_LIST_URL = '/api/media/list'

/** The last answer: uploads open (false until it is read, and on any refusal). */
export function mediaUploadsOnNow(): boolean {
  return getCachedJson<{ uploads?: unknown }>(MEDIA_LIST_URL)?.uploads === true
}

/** The same for a component, read when it mounts and again every minute while `enabled` (the switch is live). */
export function useMediaUploadsOn(enabled: boolean): boolean {
  const answer = useCachedJson<{ uploads?: unknown }>(enabled ? MEDIA_LIST_URL : null, 30_000, 60_000)
  return enabled && answer?.uploads === true
}

/** How long the three cards wait for the switch before they come without it. */
export const UPLOADS_READ_MS = 1500

/**
 * The switch read now, past the cache, in a bounded time: a slow or stalled answer counts as closed, so nothing that
 * waits for it can hang (Merge Kid, 11 Dec: a stalled read kept the next three cards away for good).
 */
export async function readMediaUploadsOn(limitMs = UPLOADS_READ_MS): Promise<boolean> {
  const stop = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const tooSlow = new Promise<boolean>(resolve => {
    timer = setTimeout(() => { resolve(false); stop.abort() }, limitMs)
  })
  const read = (async () => {
    try {
      const response = await fetch(MEDIA_LIST_URL, { cache: 'no-store', signal: stop.signal })
      if (!response.ok) return false
      return (await response.json() as { uploads?: unknown } | null)?.uploads === true
    } catch { return false }
  })()
  try { return await Promise.race([read, tooSlow]) } finally { clearTimeout(timer) }
}
