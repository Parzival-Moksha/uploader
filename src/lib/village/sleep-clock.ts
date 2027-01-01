// ░▒▓ SLEEP CLOCK — detects PC sleep / hibernation from a wall-clock jump ▓▒░
// Shared by the Oasis page server (work-vow-server.ts) and browser timers (work-vow-client.ts,
// useLiveWork.ts, own-mission.ts). A periodic heartbeat compares Date.now() to the last sample:
// normal awake work (even multi-hour calls) ticks steadily and records zero sleep; when the PC
// sleeps or hibernates, timers freeze and Date.now() jumps forward on wake, recording [lastAt, now].

export interface SleepSpan {
  from: number
  to: number
}

export const SLEEP_TICK_MS = 5_000
export const SLEEP_JUMP_MS = 30_000
export const CLIENT_SLEEP_JUMP_MS = 15_000
export const SLEEP_KEEP_MS = 7 * 86_400_000
export const SLEEP_MAX_SPANS = 200

/** Normalize and merge overlapping or touching sleep intervals `{ from, to }`. */
export function mergeSleepSpans(spans: ReadonlyArray<SleepSpan> | null | undefined): SleepSpan[] {
  if (!spans || !spans.length) return []
  const valid = spans
    .filter((s): s is SleepSpan =>
      Boolean(s)
      && typeof s.from === 'number'
      && typeof s.to === 'number'
      && Number.isFinite(s.from)
      && Number.isFinite(s.to)
      && s.to > s.from,
    )
    .map(s => ({ from: s.from, to: s.to }))
    .sort((a, b) => a.from - b.from || a.to - b.to)
  const out: SleepSpan[] = []
  for (const s of valid) {
    const prev = out[out.length - 1]
    if (prev && s.from <= prev.to) prev.to = Math.max(prev.to, s.to)
    else out.push({ from: s.from, to: s.to })
  }
  return out
}

/** Total ms of `[from, to]` covered by `sleeps`. */
export function sleepOverlapMs(from: number, to: number, sleeps: ReadonlyArray<SleepSpan> | null | undefined): number {
  if (!(to > from) || !sleeps || !sleeps.length) return 0
  let total = 0
  for (const s of mergeSleepSpans(sleeps)) {
    if (s.to <= from) continue
    if (s.from >= to) break
    total += Math.min(to, s.to) - Math.max(from, s.from)
  }
  return total
}

/** Awake ms inside `[from, to]` after excluding every sleep interval. */
export function awakeMsBetween(from: number, to: number, sleeps: ReadonlyArray<SleepSpan> | null | undefined): number {
  if (!(to > from)) return 0
  return Math.max(0, (to - from) - sleepOverlapMs(from, to, sleeps))
}

/** Awake sub-intervals of `[from, to]` with every sleep interval cut out, oldest first. */
export function awakeIntervals(from: number, to: number, sleeps: ReadonlyArray<SleepSpan> | null | undefined): SleepSpan[] {
  if (!(to > from)) return []
  const merged = mergeSleepSpans(sleeps)
  if (!merged.length) return [{ from, to }]
  const out: SleepSpan[] = []
  let cursor = from
  for (const s of merged) {
    if (s.to <= cursor) continue
    if (s.from >= to) break
    if (s.from > cursor) out.push({ from: cursor, to: s.from })
    cursor = Math.max(cursor, s.to)
  }
  if (cursor < to) out.push({ from: cursor, to })
  return out
}

/**
 * Wall-clock timestamp where `awakeTargetMs` of awake time have elapsed starting at `from`, skipping `sleeps`.
 * Used when a timed own mission ran out unanswered across a sleep window.
 */
export function advanceAwakeTime(from: number, awakeTargetMs: number, sleeps: ReadonlyArray<SleepSpan> | null | undefined): number {
  if (!(awakeTargetMs > 0)) return from
  let left = awakeTargetMs
  let cursor = from
  for (const s of mergeSleepSpans(sleeps)) {
    if (s.to <= cursor) continue
    if (s.from > cursor) {
      const gap = s.from - cursor
      if (gap >= left) return cursor + left
      left -= gap
    }
    cursor = Math.max(cursor, s.to)
  }
  return cursor + left
}

export interface SleepClockOptions {
  tickMs?: number
  jumpMs?: number
  keepMs?: number
  maxSpans?: number
  now?: () => number
  setInterval?: (fn: () => void, ms: number) => unknown
  clearInterval?: (handle: unknown) => void
  onSleep?: (span: SleepSpan, all: SleepSpan[]) => void
}

export class SleepClock {
  private readonly tickMs: number
  private readonly jumpMs: number
  private readonly keepMs: number
  private readonly maxSpans: number
  private readonly now: () => number
  private readonly setIntervalFn: (fn: () => void, ms: number) => unknown
  private readonly clearIntervalFn: (handle: unknown) => void
  private readonly onSleep?: (span: SleepSpan, all: SleepSpan[]) => void
  private lastAt: number | null = null
  private spans: SleepSpan[] = []
  private timer: unknown = null

  constructor(options: SleepClockOptions = {}) {
    this.tickMs = options.tickMs ?? SLEEP_TICK_MS
    this.jumpMs = Math.max(this.tickMs * 2, options.jumpMs ?? SLEEP_JUMP_MS)
    this.keepMs = options.keepMs ?? SLEEP_KEEP_MS
    this.maxSpans = options.maxSpans ?? SLEEP_MAX_SPANS
    this.now = options.now ?? (() => Date.now())
    this.setIntervalFn = options.setInterval ?? ((fn, ms) => setInterval(fn, ms))
    this.clearIntervalFn = options.clearInterval ?? (id => clearInterval(id as ReturnType<typeof setInterval>))
    this.onSleep = options.onSleep
  }

  start(): void {
    if (this.timer !== null) return
    if (this.lastAt === null) this.lastAt = this.now()
    const handle = this.setIntervalFn(() => { this.sample() }, this.tickMs)
    ;(handle as { unref?: () => void } | null)?.unref?.()
    this.timer = handle
  }

  stop(): void {
    if (this.timer !== null) this.clearIntervalFn(this.timer)
    this.timer = null
  }

  /** Sample the wall clock now; records `{ from: lastAt, to: at }` if it jumped forward past `jumpMs`. */
  sample(at = this.now()): SleepSpan | null {
    if (!Number.isFinite(at)) return null
    if (this.lastAt === null) {
      this.lastAt = at
      return null
    }
    const dt = at - this.lastAt
    if (dt < 0) {
      this.lastAt = at
      return null
    }
    if (dt > this.jumpMs) {
      const span: SleepSpan = { from: this.lastAt, to: at }
      this.lastAt = at
      this.record(span.from, span.to)
      this.onSleep?.(span, this.spans.map(s => ({ ...s })))
      return span
    }
    this.lastAt = at
    return null
  }

  record(from: number, to: number): void {
    if (!Number.isFinite(from) || !Number.isFinite(to) || !(to > from)) return
    this.spans = mergeSleepSpans([...this.spans, { from, to }])
    const cutoff = Math.max(this.lastAt ?? to, to) - this.keepMs
    this.spans = this.spans.filter(s => s.to > cutoff)
    if (this.spans.length > this.maxSpans) this.spans.splice(0, this.spans.length - this.maxSpans)
  }

  /** Recent sleep spans ending after `since` (samples first so an immediate wake request catches the jump). */
  recent(since = 0): SleepSpan[] {
    this.sample()
    return this.spans.filter(s => s.to > since).map(s => ({ from: s.from, to: s.to }))
  }
}
