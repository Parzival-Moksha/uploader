// How long a slide deck that became a world is kept (Architect, 14 Dec 2026). No server-only imports: the /powerpoint
// page (a server component) reads it to tell visitors the truth, and slide-upload.ts uses it for the sweep.

export const SLIDE_USED_MAX_AGE_MS = 24 * 3_600_000 // what the demo sets, in hours, via OASIS_SLIDES_USED_MAX_AGE_HOURS

/**
 * Milliseconds a built deck's pictures are kept, counted from the build; 0 = for good.
 * Only OASIS_SLIDES_USED_MAX_AGE_HOURS sets a limit (unset, 0 or junk = for good). It is NOT tied to OASIS_MODE=hosted:
 * 04515.xyz is hosted too and keeps its presentations; the throwaway demo opts in (demo-server.mjs sets 24).
 */
export function usedMaxAgeMs(): number {
  const raw = process.env.OASIS_SLIDES_USED_MAX_AGE_HOURS
  if (raw !== undefined && raw.trim() !== '') {
    const hours = Number(raw)
    return Number.isFinite(hours) && hours > 0 ? hours * 3_600_000 : 0
  }
  return 0
}

/** The sentence the page shows about how long slide pictures stay; keepMs 0 = no limit. */
export function keepNote(keepMs: number): string {
  if (!(keepMs > 0)) return 'The slide pictures stay on our server as long as the world does; no expiry is set.'
  const hours = keepMs / 3_600_000
  const span = hours >= 1
    ? `${Number.isInteger(hours) ? hours : Math.round(hours * 10) / 10} hour${hours === 1 ? '' : 's'}`
    : `${Math.max(1, Math.round(hours * 60))} minutes`
  return `The slide pictures stop being shown ${span} after the world is built (a copy your browser already saved can last up to an hour longer) and are deleted by the next cleanup; the link keeps opening the world, but its boards go blank.`
}
