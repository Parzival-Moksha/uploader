'use client'

// Back into VR after an Upgrade (Anorak, 6 Dec: "after an Upgrade's reload the page offers Enter VR at once, big, so he
// is back in with one press"). The Upgrade press notes in this tab's sessionStorage that a VR session was running; the
// reloaded page reads the note once and opens the Enter VR panel with its big button. A browser cannot start an
// immersive session without a press, so one press is the least there can be. Only after a press made in VR: a desktop
// Upgrade keeps the small button (the owner, 28 Nov: no popup on load).

const KEY = 'oasis.vr.reenter'
/** An Upgrade's swap takes about ten seconds; a note older than this is from another time. */
export const VR_REENTER_MAX_MS = 5 * 60_000

/** True when a note written at `raw` (ms as text) is still fresh at `now`. */
export function vrReenterFresh(raw: string | null, now: number, maxMs = VR_REENTER_MAX_MS): boolean {
  if (!raw) return false
  const at = Number(raw)
  return Number.isFinite(at) && at <= now + 1000 && now - at <= maxMs
}

/** The Upgrade press: note the session if one is running. */
export function noteVrReenter(vrActive: boolean): void {
  if (!vrActive) return
  try { sessionStorage.setItem(KEY, String(Date.now())) } catch { /* storage off: the small button stays */ }
}

/** The reloaded page, once: was a VR session running when he pressed Upgrade? Clears the note. */
export function takeVrReenter(): boolean {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (raw === null) return false
    sessionStorage.removeItem(KEY)
    return vrReenterFresh(raw, Date.now())
  } catch { return false }
}
