// One pace for every Claude start this engine makes (Anorakdev, 25 Dec 2026). After many starts at once, new outside
// connections from this PC timed out for two to three minutes, in every program: Telegram, npm, the account check. The
// engine's log puts it on the number of Claude starts, whatever they were for: 24 to 28 within a minute passed about
// thirty times (24 failed once), 32 and more stalled every time. One start opens 8 to 10 connections. Cause not proven,
// router suspected; on a hotel's Wi-Fi or a phone the limit may be lower, so the budget is one setting.
//
// So: at most `perTwoMinutes` starts in any two minutes, counted across all reasons (restart, account change, moves
// between apps, the summaries those moves write, account checks). Whoever wants one waits in line. What the owner asks
// for goes at once, outside the line, and is counted.
import fs from 'node:fs';
import path from 'node:path';

export const START_BUDGET = 12;
/** A move to Claude takes up to five: its summary asks two questions of two models, and then the agent itself starts. */
export const SUMMARY_STARTS = 4;
export const MIN_BUDGET = SUMMARY_STARTS + 1;
export const MAX_BUDGET = 60;
export const START_WINDOW_MS = 2 * 60_000;
/** A place taken and never used is given up after this long (a move's summary takes up to about a minute). */
const UNUSED_MS = 5 * 60_000;

/** data/agent-engine.claude-starts.local.json, beside the roster: { "perTwoMinutes": 12 }. Read at every use: no restart needed. */
export const startBudgetFileFor = (rosterFile) => path.join(path.dirname(rosterFile), 'agent-engine.claude-starts.local.json');
export function readStartBudget(file, env = process.env) {
  let n = Number(env.OASIS_CLAUDE_STARTS || NaN);
  if (!Number.isFinite(n) && file) { try { n = Number(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')).perTwoMinutes ?? NaN); } catch { /* none: the default */ } }
  return Number.isFinite(n) ? Math.min(MAX_BUDGET, Math.max(MIN_BUDGET, Math.floor(n))) : START_BUDGET;
}

export class StartPace {
  constructor({ budget = () => START_BUDGET, windowMs = START_WINDOW_MS, now = () => performance.now(), later = (fn, ms) => setTimeout(fn, ms) } = {}) {
    Object.assign(this, { budget, windowMs, now, later });
    this.places = []; // { key, at, used }: starts of the last two minutes, and places taken for one that comes now
    this.line = []; // { key, go }
    this.timer = null;
    this.closed = false;
  }

  free() {
    const t = this.now();
    this.places = this.places.filter((p) => t - p.at < (p.used ? this.windowMs : UNUSED_MS));
    return this.budget() - this.places.length;
  }

  /** A Claude process starts now (claude.js spawnClaude, every one of them): on the place taken for it, else on one more. */
  started(key = 'engine') {
    const at = this.now();
    const place = this.places.find((p) => !p.used && p.key === key);
    if (place) { place.used = true; place.at = at; } else this.places.push({ key, at, used: true });
  }

  /** Resolves when it is this one's turn, first come first served; its place is taken by then. ahead: before all in line. -> false: no start (the engine closes, or it is gone) */
  turn(key, { ahead = false } = {}) {
    if (this.closed) return Promise.resolve(false);
    if (!this.line.length && this.free() > 0) { this.#take(key); return Promise.resolve(true); }
    return new Promise((go) => { this.line[ahead ? 'unshift' : 'push']({ key, go }); this.#look(); });
  }

  /** True while it stands in line. */
  waits(key) { return this.line.some((w) => w.key === key); }

  /** A place for one that goes now, budget or not. */
  take(key) { this.#take(key); }

  /** The owner wrote to it: out of the line it goes now, budget or not, and is counted. */
  first(key) { this.#leaveLine(key, true); }

  /** It is gone, or needs no start any more: out of the line, and an unused place is free again. */
  drop(key) {
    this.#leaveLine(key, false);
    this.places = this.places.filter((p) => p.used || p.key !== key);
    this.#look();
  }

  /** n places at once for work that starts several, or null when they are not free. -> gives back what was not used */
  reserve(key, n) {
    if (this.closed || this.line.length || this.free() < n) return null;
    for (let i = 0; i < n; i++) this.#take(key);
    return () => this.drop(key);
  }

  /** The engine closes: nobody waits any longer, and nobody who waited may start. */
  close() {
    this.closed = true;
    for (const w of this.line.splice(0)) w.go(false);
  }

  #take(key) { this.places.push({ key, at: this.now(), used: false }); }
  #leaveLine(key, taking) {
    for (const w of this.line.filter((x) => x.key === key)) {
      this.line.splice(this.line.indexOf(w), 1);
      if (taking) this.#take(key);
      w.go(taking);
    }
  }

  #look() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    while (this.line.length && this.free() > 0) {
      const w = this.line.shift();
      this.#take(w.key);
      w.go(true);
    }
    if (!this.line.length) return;
    // The oldest start leaves the two minutes next; a place not used yet tells when it is, or is given back. Never more
    // than 5 s: the budget is read anew, he may have raised it.
    const used = this.places.filter((p) => p.used).map((p) => p.at + this.windowMs - this.now());
    this.timer = this.later(() => { this.timer = null; this.#look(); }, Math.max(20, Math.min(5000, ...used)));
    this.timer?.unref?.();
  }
}

/**
 * Does a Claude agent that comes back after a restart need its process now? Not without a cut-off turn, a waiting message
 * or a running build. last: the one he wrote to last starts anyway, he most likely goes on there.
 */
export function restsAtStart(entry, { resume = false, waiting = 0, last = false } = {}) {
  return !resume && !waiting && !last && Boolean(entry?.sessionId) && !(entry.building && !entry.building.endedAt);
}

/** The engine's own: index.js gives it the budget; claude.js counts every start on it. */
export const claudeStarts = new StartPace();
