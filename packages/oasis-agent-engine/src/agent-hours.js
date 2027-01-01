// ░▒▓ AGENT HOURS — the engine books the agents' working time in the Mindcraft work book ▓▒░
// The owner (2026-11-20) asked whether he can close the Oasis window when he is away. Until now the open page
// relayed each turn's end to /api/village/work, so with no Oasis tab open (or one the browser had slowed down),
// the agents' hours stopped or thinned out. The engine sees every turn and every helper start and end, so it
// books them itself; the page only shows them. His own hours stay counted by the page: they are about him
// being there.
//
// What an agent-hour is (same rule as the page used, src/lib/village/work-vow.ts in the Oasis):
//   a turn's length (the CLI's duration_ms) minus the time it only waited on its own foreground helpers (helpers
//   at once are one wait), plus each helper's running time in full, booked under its parent. A background helper
//   (the default) is not waited on: the parent works on beside it, and both count (27 Nov: a background upload
//   had cut the parent's own work out of its turn).
//   Time spent waiting on the owner is never work (Anorak, 27 Nov: the Innkeeper sat 7.2 hours on one unanswered
//   permission prompt and the book counted it): from a permission request (a tool to allow, a question, a plan)
//   to its answer or cancel, the wait is cut out of whoever waits: the agent's own turn, or the one helper whose tool
//   asked (known from the tool's parent). A helper running on its own never stops for the parent's question.
// Reports go in small batches; one that fails is kept and sent with the next (bounded). The work book books
// each (agent, kind, time) once, so a report that also arrives from an older page is not counted twice.

import fs from 'node:fs';
import path from 'node:path';

import { splitSpan } from './mission-credit.js';
import { awakeSegments, SleepClock, subtractSleepsFromPieces } from './sleep-clock.js';

/**
 * A helper's tokens: Claude's task notice gives { total_tokens, tool_uses, duration_ms } (no input/output split), ACP
 * runtimes may give input/output. Null when neither (Citizens' note on 9513c0c2).
 */
export function helperTokens(usage) {
  if (!usage || typeof usage !== 'object') return null;
  if (typeof usage.input === 'number' || typeof usage.output === 'number') return { in: usage.input ?? null, out: usage.output ?? null, cacheRead: usage.cacheRead ?? null, cacheWrite: usage.cacheCreation ?? null };
  const total = usage.total_tokens ?? usage.totalTokens;
  return typeof total === 'number' ? { total } : null;
}

/** Own time in a turn: its length minus the union of the spans (helpers, waits on the owner) inside it. */
export function ownTurnMs(durationMs, endTs, helpers) {
  const from = endTs - durationMs;
  const spans = helpers
    .map((h) => [Math.max(from, h.start), Math.min(endTs, h.end ?? endTs)])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let waited = 0;
  let cursor = from;
  for (const [a, b] of spans) {
    if (b <= cursor) continue;
    waited += b - Math.max(a, cursor);
    cursor = b;
  }
  return Math.max(0, durationMs - waited);
}

const MAX_QUEUE = 2000;

export class AgentHours {
  /**
   * @param {{ webUrl?: string, headers?: () => Record<string,string>, fetch?: typeof fetch, flushMs?: number,
   *           heartbeatMs?: number, log?: (...a: any[]) => void, enabled?: boolean,
   *           ledger?: { credit: (line: any) => any } | null, missions?: { get: (agentId: string) => ({ mission: string, how: string } | null) } | null,
   *           spoolFile?: string | null, sleepClock?: SleepClock | null }} o
   */
  constructor(o = {}) {
    this.webUrl = (o.webUrl || process.env.OASIS_WEB_URL || 'http://127.0.0.1:4516').replace(/\/+$/, '');
    this.headers = o.headers || (() => ({}));
    this.fetch = o.fetch || ((...a) => fetch(...a));
    this.flushMs = o.flushMs ?? 3000;
    this.heartbeatMs = o.heartbeatMs ?? 5 * 60_000;
    this.log = o.log || (() => {});
    this.enabled = o.enabled !== false;
    /** The mission credit (mission-credit.js): `ledger` writes the lines, `missions.get(agentId)` says what an agent is on. Both optional. */
    this.ledger = o.ledger || null;
    this.missions = o.missions || null;
    /** Clock-jump sleep detector: time while the PC sleeps or hibernates counts for nobody. */
    this.ownsSleepClock = o.sleepClock === undefined;
    this.sleepClock = o.sleepClock === undefined ? new SleepClock() : o.sleepClock;
    /** agentId -> Map(helper id -> { start, end }) */
    this.spans = new Map();
    /** agentId -> Map(permission request id -> { start, end, helper }): waits on the owner's answer; helper = whose */
    this.waits = new Map();
    /** agentId -> Map(tool use id -> the helper's tool use id), for tools a helper calls */
    this.helperTools = new Map();
    /** agentId -> { open: Map(tool use id -> start), done: [[start, end]] }: the agent's own tool calls, for the inference estimate */
    this.tools = new Map();
    this.queue = [];
    this.timer = null;
    this.beat = null;
    this.sending = false;
    /**
     * Reports not booked yet when the engine stops are written here and sent at the next start (Gina, 9 Dec: two of
     * Harness Parity's turns, cut off by the shutdowns of 8 Dec 13:14 and 9 Dec 00:07, were in the mission ledger,
     * written at once, but never in the work book: the queue died with the engine). The work book books each
     * (agent, kind, time) once, so a report that did arrive before the stop is not counted twice.
     */
    this.spoolFile = o.spoolFile || null;
  }

  /** Keep what is not booked yet on disk (synchronous: it runs on the way out). Nothing waiting: nothing written. */
  spill() {
    // Off (a spare engine, a test): never touch the file, which belongs to the engine that books.
    if (!this.spoolFile || !this.enabled || !this.queue.length) return 0;
    try {
      fs.mkdirSync(path.dirname(this.spoolFile), { recursive: true });
      fs.writeFileSync(this.spoolFile, JSON.stringify(this.queue.slice(-MAX_QUEUE)));
      return this.queue.length;
    } catch (error) {
      this.log(`agent hours: could not keep ${this.queue.length} report(s) for the next start (${error.message})`);
      return 0;
    }
  }

  /** What the last run left unbooked goes first in the queue; the file is removed once read. */
  unspill() {
    if (!this.spoolFile) return 0;
    let kept = [];
    let text;
    try { text = fs.readFileSync(this.spoolFile, 'utf8'); } catch { return 0; }
    // Removed once read, broken or not (a broken one would only be read again at every start).
    try { fs.rmSync(this.spoolFile, { force: true }); } catch { /* sent anyway; the marks keep it once */ }
    try { kept = JSON.parse(text); } catch { this.log('agent hours: the reports left from the last run could not be read'); return 0; }
    const valid = (Array.isArray(kept) ? kept : []).filter((r) => r && typeof r === 'object' && typeof r.key === 'string' && typeof r.kind === 'string' && typeof r.ts === 'number' && typeof r.ms === 'number');
    if (valid.length) {
      this.queue = [...valid, ...this.queue].slice(-MAX_QUEUE);
      this.log(`agent hours: ${valid.length} report(s) left from the last run go out now`);
    }
    return valid.length;
  }

  start() {
    if (!this.enabled || this.beat) return;
    if (this.ownsSleepClock) this.sleepClock?.start();
    this.unspill();
    // An empty report now and then tells the Oasis the engine is booking, so open pages stop relaying.
    this.beat = setInterval(() => this.flush(true), this.heartbeatMs);
    this.beat.unref?.();
    this.flush(true);
  }

  stop() {
    if (this.ownsSleepClock) this.sleepClock?.stop();
    if (this.beat) clearInterval(this.beat);
    if (this.timer) clearTimeout(this.timer);
    this.beat = null;
    this.timer = null;
  }

  /** Sleep intervals overlapping `[from, to]` (samples the clock first so an immediate wake event catches the jump). */
  sleepsIn(from, to) {
    if (!this.sleepClock || !(to > from)) return [];
    return this.sleepClock.recent(from).filter((s) => s.from < to && s.to > from);
  }

  /**
   * When a span crossed one or more PC sleep windows, split its awake `ms` across the intervals that
   * remain after cutting out all non-work spans (owner waits, foreground helpers, and PC sleeps) so
   * hours, days, and missions never credit time to a pre-sleep wait or sleeping hour.
   */
  awakeSegmentsFor(start, end, ms, excluded) {
    if (!excluded.length || !(ms > 0) || !(end > start)) return null;
    const parts = awakeSegments(start, end, excluded);
    if (!parts.length) return [];
    const totalAwake = parts.reduce((sum, p) => sum + (p.to - p.from), 0);
    if (!(totalAwake > 0)) return [];
    let left = Math.round(ms);
    const out = [];
    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      const last = i === parts.length - 1;
      const partMs = last ? left : Math.max(0, Math.min(left, Math.round(ms * ((p.to - p.from) / totalAwake))));
      left -= partMs;
      if (partMs > 0) out.push({ end: p.to, ms: partMs });
    }
    return out;
  }

  /** Every event the engine emits; `agent` is the agent it belongs to (for its session and name). */
  onEvent(event, agent) {
    if (!this.enabled || !event || !agent) return;
    const { kind, agentId, ts } = event;
    if (typeof ts !== 'number') return;
    if (kind === 'tool.start' || kind === 'tool.end') {
      // Tool time of the agent itself (a helper's tools are its helper's), for the net inference estimate.
      if (typeof event.toolUseId === 'string' && event.toolUseId && !event.parentToolUseId) {
        let t = this.tools.get(agentId);
        if (!t) this.tools.set(agentId, (t = { open: new Map(), done: [] }));
        if (kind === 'tool.start') { t.open.set(event.toolUseId, ts); if (t.open.size > 500) t.open.delete(t.open.keys().next().value); }
        else if (t.open.has(event.toolUseId)) { t.done.push([t.open.get(event.toolUseId), ts]); t.open.delete(event.toolUseId); if (t.done.length > 500) t.done.shift(); }
      }
    }
    if (kind === 'tool.start') {
      if (typeof event.parentToolUseId !== 'string' || !event.parentToolUseId || typeof event.toolUseId !== 'string') return;
      let tools = this.helperTools.get(agentId);
      if (!tools) this.helperTools.set(agentId, (tools = new Map()));
      tools.set(event.toolUseId, event.parentToolUseId);
      if (tools.size > 5000) tools.delete(tools.keys().next().value);
      return;
    }
    if (kind === 'permission.request' || kind === 'permission.resolved') {
      const id = event.requestId;
      if (typeof id !== 'string' || !id) return;
      let waits = this.waits.get(agentId);
      if (!waits) this.waits.set(agentId, (waits = new Map()));
      if (kind === 'permission.request') {
        // A page reload re-announces nothing here, but a repeat must not move the start: keep the first.
        const helper = (typeof event.toolUseId === 'string' && this.helperTools.get(agentId)?.get(event.toolUseId)) || null;
        if (!waits.has(id)) waits.set(id, { start: typeof event.askedAt === 'number' ? Math.min(event.askedAt, ts) : ts, end: null, helper });
      } else {
        const wait = waits.get(id);
        if (wait && wait.end === null) wait.end = ts;
      }
      return;
    }
    if (kind !== 'turn.end' && kind !== 'subagent.start' && kind !== 'subagent.end') return;
    const who = { key: agent.identity || agent.sessionId || agent.id || agentId, name: agent.name || agentId };
    let spans = this.spans.get(agentId);
    if (!spans) this.spans.set(agentId, (spans = new Map()));
    const waits = this.waits.get(agentId) || new Map();
    const ids = [event.toolUseId, event.taskId].filter((id) => typeof id === 'string' && id);
    if (kind === 'subagent.start') {
      // A resumed helper (SendMessage) starts a new span under the same id.
      if (ids[0]) spans.set(ids[0], { start: ts, end: null, other: ids[1] || null, background: event.background === true });
      return;
    }
    if (kind === 'subagent.end') {
      let span = null;
      for (const id of ids) span ||= spans.get(id) || [...spans.values()].find((s) => s.other === id) || null;
      let spanId = null;
      for (const [id, s] of spans) if (s === span) spanId = id;
      if (!span || span.end !== null) return;
      span.end = ts;
      // A helper counts in full, less any time it stood still on the owner's answer to its own tool or PC sleep.
      const own = [...waits.values()].filter((w) => w.helper && (w.helper === spanId || w.helper === span.other || ids.includes(w.helper)));
      const sleeps = this.sleepsIn(span.start, ts);
      const sleepIntervals = sleeps.map((s) => ({ start: s.from, end: s.to }));
      const helperNonWork = [...own, ...sleepIntervals];
      const helperMs = ownTurnMs(ts - span.start, ts, helperNonWork);
      const excluded = sleeps.length ? helperNonWork.map((x) => ({ from: x.start, to: x.end ?? ts })) : [];
      const segments = this.awakeSegmentsFor(span.start, ts, helperMs, excluded);
      this.push({ ...who, ts, kind: 'helper', ms: helperMs, ...(segments ? { segments } : {}) });
      this.creditSpan(agent, agentId, { start: span.start, end: ts, kind: 'helper', ms: helperMs, tokens: helperTokens(event.usage), excluded });
      for (const [id, w] of waits) if (own.includes(w) && w.end !== null) waits.delete(id);
      const tools = this.helperTools.get(agentId);
      if (tools) for (const [tool, parent] of tools) if (parent === spanId || ids.includes(parent)) tools.delete(tool);
      return;
    }
    if (!(event.durationMs > 0)) return;
    const turnStart = ts - event.durationMs;
    const sleeps = this.sleepsIn(turnStart, ts);
    const sleepIntervals = sleeps.map((s) => ({ start: s.from, end: s.to }));
    const nonWork = [
      ...[...spans.values()].filter((s) => !s.background),
      ...[...waits.values()].filter((w) => !w.helper),
      ...sleepIntervals,
    ];
    const own = ownTurnMs(event.durationMs, ts, nonWork);
    // When a turn crossed sleep, cut ALL non-work intervals (waits, foreground helpers, and sleeps) before splitting
    // across days/hours/missions so a pre-sleep wait never steals credit from post-wake work.
    const excluded = sleeps.length ? nonWork.map((x) => ({ from: x.start, to: x.end ?? ts })) : [];
    const segments = this.awakeSegmentsFor(turnStart, ts, own, excluded);
    const turnReport = { ...who, ts, kind: 'turn', ms: own, ...(segments ? { segments } : {}) };
    this.push(turnReport);
    // Net inference time (the owner, 7 Dec: model time apart from total work time, every runtime). Claude's result
    // carries the CLI's duration_api_ms: exact. The others send none (ACP has no such figure), so it is estimated as the
    // agent's own turn time less its own tool calls, and marked estimated. Taking the union of non-work spans (helpers,
    // owner waits, PC sleep) and tool spans inside `[turnStart, ts]` prevents double-subtracting a tool that straddled sleep.
    const t = this.tools.get(agentId);
    let ms; let estimated = false;
    if (event.durationApiMs > 0) ms = Math.min(event.durationApiMs, own);
    else {
      estimated = true;
      const toolSpans = t ? t.done.map(([start, end]) => ({ start, end })) : [];
      ms = ownTurnMs(event.durationMs, ts, [...nonWork, ...toolSpans]);
    }
    this.push({ ...who, ts, kind: 'inference', ms, ...(estimated ? { estimated: true } : {}) });
    this.creditSpan(agent, agentId, { start: turnStart, end: ts, kind: 'turn', ms: turnReport.ms, inferMs: ms, inferEstimated: estimated, tokens: event.usage ? { in: event.usage.input ?? null, out: event.usage.output ?? null, cacheRead: event.usage.cacheRead ?? null, cacheWrite: event.usage.cacheCreation ?? null } : null, calls: Array.isArray(event.calls) && !event.callsCut ? event.calls : null, excluded });
    if (t) t.done = t.done.filter(([, end]) => end > ts);
    // Helpers and waits that finished before this turn ended are done with.
    for (const [id, span] of spans) if (span.end !== null && span.end <= ts) spans.delete(id);
    for (const [id, wait] of waits) if (!wait.helper && wait.end !== null && wait.end <= ts) waits.delete(id);
  }

  /**
   * Credit lines in the mission ledger, by agent id, with its runtime and tokens. Never throws. A turn whose mission
   * changed partway is one line per piece (splitSpan: time and inference shared by wall time, tokens by the turn's own
   * API calls when known, else by wall time and marked estimated); a helper books whole under the mission it started on; otherwise the mission now (Morrow, 8 Dec).
   */
  creditSpan(agent, agentId, span) {
    if (!this.ledger) return;
    try {
      // `calls`: the turn's own API calls with exact tokens (Claude's stream), for the split only; never in a line.
      const { start, calls, excluded, ...line } = span;
      const me = { who: agentId, name: agent?.name || agentId, runtime: agent?.runtime || 'claude' };
      const m = this.missions;
      if (line.kind === 'turn' && typeof start === 'number' && start < line.end) {
        const between = typeof m?.between === 'function' ? m.between(agentId, start, line.end) : [];
        const now = m?.get(agentId);
        const basePieces = between.length > 1
          ? between
          : [{ mission: now?.mission || null, how: now?.how || 'none', from: start, to: line.end }];
        const pieces = Array.isArray(excluded) && excluded.length ? subtractSleepsFromPieces(basePieces, excluded) : basePieces;
        if (!pieces.length) {
          // Zero awake time left, but preserve reported token usage in a zero-ms ledger line instead of dropping it.
          if (line.tokens) {
            this.ledger.credit({ ...line, ms: 0, ...(line.inferMs != null ? { inferMs: 0 } : {}), end: line.end, ...me, mission: now?.mission || null, how: now?.how || 'none' });
          }
          return;
        }
        if (pieces.length > 1) { for (const p of splitSpan(line, pieces, calls)) this.ledger.credit({ ...p, ...me }); return; }
        this.ledger.credit({ ...line, end: pieces[0].to, ...me, mission: pieces[0].mission || null, how: pieces[0].how || 'none' });
        return;
      }
      const on = (line.kind === 'helper' && typeof start === 'number' && typeof m?.at === 'function' ? m.at(agentId, start) : m?.get(agentId)) || null;
      if (line.kind === 'helper' && typeof start === 'number' && start < line.end && Array.isArray(excluded) && excluded.length) {
        const pieces = subtractSleepsFromPieces([{ mission: on?.mission || null, how: on?.how || 'none', from: start, to: line.end }], excluded);
        if (!pieces.length) {
          if (line.tokens) {
            this.ledger.credit({ ...line, ms: 0, end: line.end, ...me, mission: on?.mission || null, how: on?.how || 'none' });
          }
          return;
        }
        if (pieces.length > 1) { for (const p of splitSpan(line, pieces, null)) this.ledger.credit({ ...p, ...me }); return; }
        this.ledger.credit({ ...line, end: pieces[0].to, ...me, mission: pieces[0].mission || null, how: pieces[0].how || 'none' });
        return;
      }
      this.ledger.credit({ ...line, ...me, mission: on?.mission || null, how: on?.how || 'none' });
    } catch { /* the books never break a turn */ }
  }

  /**
   * Machine hours (Anorak, 1 Dec): a job the agent started and watched (scripts/detach.mjs) ran `ms`; booked under
   * the agent's identity as kind 'machine', once per job id. Shown apart in Mindcraft, no XP.
   * @param {any} agent
   * @param {{ ms: number, ts?: number, job: string, start?: number }} info
   */
  bookMachine(agent, { ms, ts, job, start = undefined }) {
    if (!this.enabled || !agent || !(ms >= 0) || typeof job !== 'string' || !job) return false;
    const endTs = typeof ts === 'number' ? ts : Date.now();
    const startTs = typeof start === 'number' ? start : endTs - ms;
    const sleeps = this.sleepsIn(startTs, endTs);
    const awakeMs = sleeps.length ? Math.min(ms, ownTurnMs(Math.max(0, endTs - startTs), endTs, sleeps.map((s) => ({ start: s.from, end: s.to })))) : ms;
    this.push({ key: agent.identity || agent.sessionId || agent.id, name: agent.name || agent.id, ts: endTs, kind: 'machine', ms: awakeMs, job: job.slice(0, 160) });
    return true;
  }

  push(report) {
    this.queue.push(report);
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
    if (!this.timer) {
      this.timer = setTimeout(() => { this.timer = null; this.flush(false); }, this.flushMs);
      this.timer.unref?.();
    }
  }

  /** Send what is queued (or an empty heartbeat). A failure keeps the reports for the next try. */
  async flush(heartbeat) {
    if (this.sending) return;
    if (!this.queue.length && !heartbeat) return;
    this.sending = true;
    const batch = this.queue.slice(0, 200);
    try {
      const response = await this.fetch(`${this.webUrl}/api/village/work`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...this.headers() },
        body: JSON.stringify({ agentWork: batch, source: 'engine' }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.queue.splice(0, batch.length);
      // More than one batch waiting: the next goes right away.
      if (this.queue.length && !this.timer) {
        this.timer = setTimeout(() => { this.timer = null; this.flush(false); }, 0);
        this.timer.unref?.();
      }
    } catch (error) {
      if (batch.length) this.log(`agent hours: not booked yet (${error.message}); ${this.queue.length} waiting`);
      // A heartbeat that found no Oasis (the engine starts before the page server) is tried again soon, so open
      // pages hand the booking over within a minute instead of five.
      if ((this.queue.length || heartbeat) && !this.timer) {
        this.timer = setTimeout(() => { this.timer = null; this.flush(heartbeat && !this.queue.length); }, 30_000);
        this.timer.unref?.();
      }
    } finally {
      this.sending = false;
    }
  }
}
