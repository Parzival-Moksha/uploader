// ░▒▓ PLAN PACE — time-progress indicator for 5-hour and weekly usage bars ▓▒░
// Computes where "now" stands within an active usage window (start = resetsAt - duration),
// formats the plain caption ("Now: 1 hr 42 min of 5 hr", "Now: day 6 of 7"), and decides
// when usage is over pace (red when > 10 points ahead of the time line or > 90% used).
// Pure math only — no timers, no DOM, no identity data.

export const FIVE_HOUR_MS = 5 * 60 * 60_000
export const WEEK_MS = 7 * 24 * 60 * 60_000
const CLOCK_SKEW_TOLERANCE_MS = 60_000

export type PaceWindowKind = '5h' | 'week' | 'other'

export interface WindowPace {
  kind: PaceWindowKind
  /** Elapsed time through the window as 0..100 percent (marker position on the bar). */
  percent: number
  /** Plain caption shown under the bar, e.g. "Now: 1 hr 42 min of 5 hr" or "Now: day 6 of 7". */
  caption: string
  durationMs: number
  elapsedMs: number
}

/** Resolve a window label ("5 hours", "Week", "3 days", ...) to its duration in ms, or null if unknown. */
export function windowDurationForLabel(label: string): { kind: PaceWindowKind; durationMs: number } | null {
  const clean = label.trim().toLowerCase()
  if (/^(?:5\s*h(?:ours?)?|five[-_ ]?hours?|session(?:\s*\(5\s*h\))?)$/.test(clean)) {
    return { kind: '5h', durationMs: FIVE_HOUR_MS }
  }
  if (/^(?:week(?:\b.*)?|7\s*d(?:ays?)?|seven[-_ ]?days?)$/.test(clean)) {
    return { kind: 'week', durationMs: WEEK_MS }
  }
  const days = /^(\d+)\s*days?$/.exec(clean)
  if (days) {
    const d = Number(days[1])
    if (d > 0) return { kind: d === 7 ? 'week' : 'other', durationMs: d * 24 * 60 * 60_000 }
  }
  const hours = /^(\d+)\s*hours?$/.exec(clean)
  if (hours) {
    const h = Number(hours[1])
    if (h > 0) return { kind: h === 5 ? '5h' : 'other', durationMs: h * 60 * 60_000 }
  }
  return null
}

/** Format elapsed time for the bar caption: "Now: 1 hr 42 min of 5 hr" or "Now: day 6 of 7". */
export function formatPaceCaption(kind: PaceWindowKind, elapsedMs: number, durationMs: number): string {
  const clamped = Math.max(0, Math.min(durationMs, elapsedMs))
  if (kind === '5h') {
    const totalMinutes = Math.floor(clamped / 60_000)
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60
    if (hours <= 0) return `Now: ${minutes} min of 5 hr`
    if (minutes === 0) return `Now: ${hours} hr of 5 hr`
    return `Now: ${hours} hr ${minutes} min of 5 hr`
  }
  if (kind === 'week') {
    const day = Math.min(7, Math.max(1, Math.floor(clamped / 86_400_000) + 1))
    return `Now: day ${day} of 7`
  }
  const totalDays = Math.round(durationMs / 86_400_000)
  if (totalDays >= 2 && durationMs % 86_400_000 === 0) {
    const day = Math.min(totalDays, Math.max(1, Math.floor(clamped / 86_400_000) + 1))
    return `Now: day ${day} of ${totalDays}`
  }
  const totalHours = Math.round(durationMs / 3_600_000)
  const totalMinutes = Math.floor(clamped / 60_000)
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  return h > 0 ? `Now: ${h} hr ${m} min of ${totalHours} hr` : `Now: ${m} min of ${totalHours} hr`
}

/**
 * Compute where `now` sits inside the window `[resetsAt - duration, resetsAt]`.
 * Returns `null` when reset time is unknown, already past, or outside a valid window (no guess).
 */
export function computeWindowPace(
  label: string,
  resetsAt: number | null | undefined,
  now: number,
): WindowPace | null {
  if (typeof resetsAt !== 'number' || !Number.isFinite(resetsAt) || resetsAt <= now) return null
  const spec = windowDurationForLabel(label)
  if (!spec) return null

  const startAt = resetsAt - spec.durationMs
  const rawElapsed = now - startAt
  // Reset farther than one full window ahead (beyond small clock skew): do not guess
  if (rawElapsed < -CLOCK_SKEW_TOLERANCE_MS) return null

  const elapsedMs = Math.max(0, Math.min(spec.durationMs, rawElapsed))
  const percent = (elapsedMs / spec.durationMs) * 100
  return {
    kind: spec.kind,
    percent,
    caption: formatPaceCaption(spec.kind, elapsedMs, spec.durationMs),
    durationMs: spec.durationMs,
    elapsedMs,
  }
}

/** True strictly when usage is ahead of the time-progress line by more than 10 percentage points. */
export function isAheadOfPace(usedPercent: number, pace: WindowPace | null): boolean {
  if (!Number.isFinite(usedPercent) || pace === null) return false
  return usedPercent - pace.percent > 10
}

/**
 * Bar turns red when usage is ahead of the time-progress line by more than 10 points
 * OR above 90% used; otherwise stays its normal colour.
 */
export function isUsageOverPace(usedPercent: number, pace: WindowPace | null): boolean {
  if (!Number.isFinite(usedPercent)) return false
  if (usedPercent > 90) return true
  return isAheadOfPace(usedPercent, pace)
}
