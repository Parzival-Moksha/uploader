// ░▒▓ SLEEP CLOCK — detects PC sleep / hibernation from a wall-clock jump ▓▒░
// A periodic heartbeat compares Date.now() against the previous sample. While the PC is awake,
// even a multi-hour tool call ticks normally every few seconds and records zero sleep. When the
// PC sleeps or hibernates, timers freeze and Date.now() jumps on wake; the jump [lastAt, now] is
// recorded as a sleep interval and subtracted from every work span that straddles it.

export const SLEEP_TICK_MS = 5_000;
export const SLEEP_JUMP_MS = 30_000;
export const SLEEP_KEEP_MS = 7 * 86_400_000;
export const SLEEP_MAX_SPANS = 500;

/** Normalize and merge overlapping or touching sleep intervals `{ from, to }`. */
export function mergeSleepSpans(spans) {
  const valid = (Array.isArray(spans) ? spans : [])
    .filter((s) => s && typeof s.from === 'number' && typeof s.to === 'number' && Number.isFinite(s.from) && Number.isFinite(s.to) && s.to > s.from)
    .map((s) => ({ from: s.from, to: s.to }))
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const out = [];
  for (const s of valid) {
    const prev = out[out.length - 1];
    if (prev && s.from <= prev.to) prev.to = Math.max(prev.to, s.to);
    else out.push({ from: s.from, to: s.to });
  }
  return out;
}

/** Total ms of `[from, to]` covered by `sleeps`. */
export function sleepOverlapMs(from, to, sleeps) {
  if (!(to > from) || !Array.isArray(sleeps) || !sleeps.length) return 0;
  let total = 0;
  for (const s of mergeSleepSpans(sleeps)) {
    if (s.to <= from) continue;
    if (s.from >= to) break;
    total += Math.min(to, s.to) - Math.max(from, s.from);
  }
  return total;
}

/** Awake sub-intervals of `[from, to]` with every sleep interval cut out. */
export function awakeSegments(from, to, sleeps) {
  if (!(to > from)) return [];
  const merged = mergeSleepSpans(sleeps);
  const out = [];
  let cursor = from;
  for (const s of merged) {
    if (s.to <= cursor) continue;
    if (s.from >= to) break;
    if (s.from > cursor) out.push({ from: cursor, to: s.from });
    cursor = Math.max(cursor, s.to);
  }
  if (cursor < to) out.push({ from: cursor, to });
  return out;
}

/**
 * Cut sleep intervals out of `MissionState.between()` pieces `[{ mission, how, from, to }]`.
 * Every returned piece is strictly awake and ends at its awake end time, so a turn that spanned
 * sleep never bleeds work hours or XP into sleeping clock hours.
 */
export function subtractSleepsFromPieces(pieces, sleeps) {
  if (!Array.isArray(pieces) || !pieces.length) return [];
  const merged = mergeSleepSpans(sleeps);
  if (!merged.length) return pieces.filter((p) => p.to > p.from);
  const out = [];
  for (const p of pieces) {
    if (!(p.to > p.from)) continue;
    for (const seg of awakeSegments(p.from, p.to, merged)) {
      out.push({ ...p, from: seg.from, to: seg.to });
    }
  }
  return out;
}

export class SleepClock {
  /**
   * @param {{ tickMs?: number, jumpMs?: number, keepMs?: number, maxSpans?: number,
   *           now?: () => number, setInterval?: typeof setInterval, clearInterval?: typeof clearInterval,
   *           onSleep?: ((span: { from: number, to: number }, all: Array<{ from: number, to: number }>) => void) | null }} o
   */
  constructor(o = {}) {
    this.tickMs = o.tickMs ?? SLEEP_TICK_MS;
    this.jumpMs = Math.max(this.tickMs * 2, o.jumpMs ?? SLEEP_JUMP_MS);
    this.keepMs = o.keepMs ?? SLEEP_KEEP_MS;
    this.maxSpans = o.maxSpans ?? SLEEP_MAX_SPANS;
    this.now = o.now || (() => Date.now());
    this.setIntervalFn = o.setInterval || ((fn, ms) => setInterval(fn, ms));
    this.clearIntervalFn = o.clearInterval || ((id) => clearInterval(id));
    this.onSleep = typeof o.onSleep === 'function' ? o.onSleep : null;
    this.lastAt = null;
    this.spans = [];
    this.timer = null;
  }

  start() {
    if (this.timer) return;
    if (this.lastAt === null) this.lastAt = this.now();
    this.timer = this.setIntervalFn(() => this.sample(), this.tickMs);
    this.timer?.unref?.();
  }

  stop() {
    if (this.timer) this.clearIntervalFn(this.timer);
    this.timer = null;
  }

  /**
   * Sample the wall clock now. If it jumped forward past `jumpMs`, record `{ from: lastAt, to: at }`.
   * Called both by the periodic heartbeat AND right before reading `recent()`, so a wake-up event
   * that arrives before the next interval tick still sees the sleep window immediately.
   */
  sample(at = this.now()) {
    if (typeof at !== 'number' || !Number.isFinite(at)) return null;
    if (this.lastAt === null) {
      this.lastAt = at;
      return null;
    }
    const dt = at - this.lastAt;
    if (dt < 0) {
      // Backwards clock adjustment (NTP / DST): never a sleep span.
      this.lastAt = at;
      return null;
    }
    if (dt > this.jumpMs) {
      const span = { from: this.lastAt, to: at };
      this.lastAt = at;
      this.record(span.from, span.to);
      this.onSleep?.(span, this.spans.map((s) => ({ ...s })));
      return span;
    }
    this.lastAt = at;
    return null;
  }

  /** Record a sleep interval directly (merged and bounded). */
  record(from, to) {
    if (!(typeof from === 'number' && typeof to === 'number' && Number.isFinite(from) && Number.isFinite(to) && to > from)) return;
    this.spans = mergeSleepSpans([...this.spans, { from, to }]);
    const cutoff = Math.max(this.lastAt ?? to, to) - this.keepMs;
    this.spans = this.spans.filter((s) => s.to > cutoff);
    if (this.spans.length > this.maxSpans) this.spans.splice(0, this.spans.length - this.maxSpans);
  }

  /** Recent sleep spans ending after `since` (samples the clock first so a fresh wake jump is never missed). */
  recent(since = 0) {
    this.sample();
    return this.spans.filter((s) => s.to > since).map((s) => ({ from: s.from, to: s.to }));
  }
}
