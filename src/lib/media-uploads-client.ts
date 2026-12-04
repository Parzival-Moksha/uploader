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
