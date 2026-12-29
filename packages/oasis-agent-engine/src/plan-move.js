// When an app's plan runs out, its agent carries on in another app (the owner, 23 Dec: "Auto move to another app. Most
// straightforward logic: a clean setting in Settings > Agents switching between most usage left across harnesses/logins
// or a selectable default fallback app"). Here: that setting, which wait is worth a move, which apps can take the agent
// and in what order, which apps are out, and when an agent goes back. The moving itself is index.js. Tested in
// agent-engine-plan-move.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { MOVE_MS, clockOf } from './agy-quota.js';

/** most: the app with the most usage left; app: one chosen app; wait: no move, its messages wait for the refill. */
export const PLAN_MOVE_MODES = Object.freeze(['most', 'app', 'wait']);
/** The apps an agent can be moved to (Pi needs a model server of its own, so it is not one of them). */
export const PLAN_APPS = Object.freeze(['claude', 'codex', 'gemini', 'grok', 'hermes']);
/** What a new agent can start on by default (Pi needs an endpoint of its own). */
export const NEW_AGENT_APPS = Object.freeze([...PLAN_APPS, 'opencode']);
const HOUR = 3_600_000;
/** An app that has not said how much it has left ranks as half full. */
const UNKNOWN_LEFT = 0.5;
/** Moves by itself in an hour, for one agent: apps that all refuse must not pass it around. */
export const MAX_MOVES_PER_HOUR = 4;

const cleanModel = (m) => (typeof m === 'string' && m.trim() && m.trim().length <= 120 && !/[\x00-\x1f]/.test(m) ? m.trim() : null);
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
  return value;
}
/** modelFits(app, model) -> { ok, why }: the caller's check (models.js), so a model of another app is refused when it is chosen. */
function checkedModel(app, model, modelFits) {
  if (model === null || model === '') return null;
  const m = cleanModel(model);
  if (!m) throw new Error('that does not look like a model name');
  const fit = modelFits?.(app, m);
  if (fit && !fit.ok) throw new Error(fit.why);
  return m;
}

/** The auto-move setting: { mode, app, model }. model: the chosen app's (null: that app's own default). */
export function cleanPlanMove(raw) {
  return { mode: PLAN_MOVE_MODES.includes(raw?.mode) ? raw.mode : 'most', app: PLAN_APPS.includes(raw?.app) ? raw.app : 'codex', model: cleanModel(raw?.model) };
}
/** OASIS_PLAN_MOVE (most, wait, or an app's name) wins over the file: tests and copies must not move agents by themselves. */
export function readPlanMove(file, env = process.env) {
  const said = String(env.OASIS_PLAN_MOVE || '').trim().toLowerCase();
  if (PLAN_APPS.includes(said)) return { mode: 'app', app: said, model: null };
  const saved = cleanPlanMove(readJson(file));
  return PLAN_MOVE_MODES.includes(said) ? { ...saved, mode: said } : saved;
}
export function writePlanMove(file, { mode, app, model } = {}, { modelFits } = {}) {
  if (mode !== undefined && !PLAN_MOVE_MODES.includes(mode)) throw new Error(`mode is one of ${PLAN_MOVE_MODES.join(', ')}`);
  if (app !== undefined && !PLAN_APPS.includes(app)) throw new Error(`app is one of ${PLAN_APPS.join(', ')}`);
  const was = cleanPlanMove(readJson(file));
  const to = app ?? was.app;
  // Another app: the old app's model does not go with it.
  const kept = to === was.app ? was.model : null;
  return writeJson(file, { mode: mode ?? was.mode, app: to, model: model === undefined ? kept : checkedModel(to, model, modelFits) });
}

/** What a new agent starts on when its summon says runtime 'default': { runtime, model, chosen }. */
export function readNewAgent(file) {
  const raw = readJson(file);
  const ok = NEW_AGENT_APPS.includes(raw?.runtime);
  return { runtime: ok ? raw.runtime : 'claude', model: ok ? cleanModel(raw?.model) : null, chosen: ok };
}
export function writeNewAgent(file, { runtime, model } = {}, { modelFits } = {}) {
  if (runtime !== undefined && !NEW_AGENT_APPS.includes(runtime)) throw new Error(`runtime is one of ${NEW_AGENT_APPS.join(', ')}`);
  const was = readNewAgent(file);
  const to = runtime ?? was.runtime;
  return writeJson(file, { runtime: to, model: model === undefined ? (to === was.runtime ? was.model : null) : checkedModel(to, model, modelFits) });
}

/** A short rate limit is waited out; a used-up window or balance with over 30 minutes to go (or no time told) is not. */
export function worthMoving({ kind, resetMs } = {}) {
  if (kind === 'rate') return false;
  return !Number.isFinite(resetMs) || resetMs > MOVE_MS;
}

/** Longest a mark lasts, whatever the kind: a time the app named counts up to 8 days. Also the ceiling at load, so a wrong clock never shuts an app out for weeks. */
export const MAX_OUT_MS = 8 * 24 * HOUR + 5000;
const OUT_KINDS = new Set(['balance', 'window', 'rate']);
const OUT_APPS = new Set([...PLAN_APPS, 'pi', 'opencode']);

/** Apps whose plan refused an agent, until when. An agent is not moved into one of these. */
export class AppsOut {
  constructor({ file = null, now = Date.now } = {}) {
    this.file = file;
    this.now = now;
    this.until = new Map();
    this.kind = new Map();
    this.misses = new Map();
    this.closed = new Map();
    if (this.file) this.load(this.now());
  }
  /** Load persisted marks (app, until, kind only): missing/broken/odd file -> no marks; drop expired; cap at MAX_OUT_MS, in the file too (else every restart would start the wait anew). */
  load(now = this.now()) {
    if (!this.file) return;
    const raw = readJson(this.file);
    const apps = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.apps : null;
    if (!apps || typeof apps !== 'object' || Array.isArray(apps)) return;
    for (const [app, row] of Object.entries(apps)) {
      if (!OUT_APPS.has(app) || !row || typeof row !== 'object' || Array.isArray(row)) continue;
      if (!OUT_KINDS.has(row.kind)) continue;
      if (typeof row.until !== 'number' || !Number.isFinite(row.until) || row.until <= now) continue;
      this.until.set(app, Math.min(row.until, now + MAX_OUT_MS));
      this.kind.set(app, row.kind);
    }
    if (Object.entries(apps).some(([app, row]) => this.until.get(app) !== row?.until)) this.save(now);
  }
  /** Persist only { app: { until, kind } } for unexpired known apps (never raw error text). */
  save(now = this.now()) {
    if (!this.file) return;
    const apps = {};
    for (const [app, until] of this.until) {
      if (!OUT_APPS.has(app) || typeof until !== 'number' || !Number.isFinite(until) || until <= now) continue;
      const kind = this.kind.get(app);
      apps[app] = { until, kind: OUT_KINDS.has(kind) ? kind : 'window' };
    }
    try { writeJson(this.file, { v: 1, apps }); } catch { /* in-memory mark still holds */ }
  }
  /** -> until when (ms). A time the app named counts. None told: a rate limit 1 min, a balance 6 h, a window 1 h, doubling while it keeps refusing, at most 6 h. */
  mark(app, { kind, resetMs } = {}, now = this.now()) {
    const cleanKind = OUT_KINDS.has(kind) ? kind : 'window';
    let until;
    if (Number.isFinite(resetMs)) until = now + Math.min(Math.max(0, resetMs) + 5000, MAX_OUT_MS);
    else if (cleanKind === 'rate') until = now + 60_000;
    else if (cleanKind === 'balance') until = now + 6 * HOUR;
    else {
      // Several agents refused in the same outage are one miss, not one each.
      const again = this.out(app, now);
      if (again) return again;
      const n = (this.misses.get(app) || 0) + 1;
      this.misses.set(app, n);
      until = now + Math.min(HOUR * 2 ** (n - 1), 6 * HOUR);
    }
    if (until > (this.until.get(app) || 0)) {
      this.until.set(app, until);
      this.kind.set(app, cleanKind);
      this.save(now);
    }
    return this.until.get(app);
  }
  out(app, now = this.now()) { const t = this.until.get(app) || 0; return t > now ? t : 0; }
  /** A turn finished on it: it has usage again, and it opens. */
  worked(app, now = this.now()) {
    const had = this.until.delete(app);
    this.kind.delete(app);
    this.misses.delete(app);
    this.closed.delete(app);
    if (had) this.save(now);
  }
  /**
   * It did not open for an agent that was moved there. agentId: only for this agent (it refused what this one was moved
   * with), else for everybody. No agent is moved there for 1 h, doubling each time it stays closed, at most 6 h.
   */
  shut(app, why, { agentId = null, now = Date.now() } = {}) {
    const key = agentId ? `${app} ${agentId}` : app;
    const was = this.closed.get(key);
    if (was?.until > now) return was;
    const n = (was?.n || 0) + 1;
    const is = { n, why, until: now + Math.min(HOUR * 2 ** (n - 1), 6 * HOUR) };
    this.closed.set(key, is);
    return is;
  }
  shutRow(app, agentId, now) { return [app, `${app} ${agentId}`].map((k) => this.closed.get(k)).find((x) => x?.until > now) || null; }
  /** -> why it is closed for this agent, or null */
  shutFor(app, agentId, now = Date.now()) { return this.shutRow(app, agentId, now)?.why || null; }
  /** -> until when (ms), or 0: an agent does not go home into an app that does not open either. */
  shutUntil(app, agentId, now = Date.now()) { return this.shutRow(app, agentId, now)?.until || 0; }
}

/**
 * The apps an agent may move to, best first. from: the app that ran out. apps: { id: { label, problem: why it cannot
 * run here | null, signedIn: true | null (not known), left: 0..1 | null, outUntil: ms | 0, perToken: it bills by use } }.
 * An app that bills by use is never picked for him: it takes an agent only when he chose it by name.
 * -> { targets: [id], why: ["Label: why it is ruled out"] }
 */
export function planTargets({ setting, from, apps, now = Date.now() }) {
  const { mode, app } = setting;
  if (mode === 'wait') return { targets: [], why: [] };
  const reason = (id) => {
    const a = apps[id];
    if (!a) return 'not set up here';
    if (a.problem) return a.problem;
    if (a.outUntil > now) return `out of usage until ${clockOf(a.outUntil, now)}`;
    if (a.left != null && a.left <= 0) return 'out of usage';
    return null;
  };
  const why = [];
  const usable = (id) => {
    const r = reason(id);
    if (r) why.push(`${apps[id]?.label || id}: ${r}`);
    return !r;
  };
  if (mode === 'app') {
    if (app === from) return { targets: [], why: [`the app set to take over, ${apps[app]?.label || app}, is the one that ran out`] };
    return { targets: usable(app) ? [app] : [], why };
  }
  // Apps known to be signed in come before those that do not say; then the most left; then the list's own order.
  const rank = (id) => [apps[id].signedIn === true ? 1 : 0, apps[id].left ?? UNKNOWN_LEFT];
  const free = (id) => {
    if (!apps[id].perToken) return true;
    why.push(`${apps[id].label || id}: it bills by use, so only when you choose it`);
    return false;
  };
  const targets = PLAN_APPS.filter((id) => id !== from && usable(id) && free(id))
    .sort((a, b) => rank(b)[0] - rank(a)[0] || rank(b)[1] - rank(a)[1]);
  return { targets, why };
}

/** Claude's share left: the best of the accounts that can be used. windows: each such account's windows. -> 0..1 | null */
export function claudeLeft(windows, now = Date.now()) {
  let best = null;
  for (const account of windows) {
    const live = Object.values(account || {}).filter((w) => typeof w?.utilization === 'number' && (!w.resetsAt || w.resetsAt > now));
    if (!live.length) continue;
    const left = Math.max(0, Math.min(...live.map((w) => 1 - w.utilization)));
    best = best == null ? left : Math.max(best, left);
  }
  return best;
}

/** Codex's share left, from the last rate_limits line of a session file's text. -> 0..1 | null (none, or all reset). */
export function codexLeftFrom(text, now = Date.now()) {
  const lines = String(text || '').split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"rate_limits"')) continue;
    let e;
    try { e = JSON.parse(lines[i]); } catch { continue; }
    const limits = e?.payload?.type === 'token_count' ? e.payload.rate_limits : null;
    if (!limits) continue;
    const live = [limits.primary, limits.secondary]
      .filter((w) => Number.isFinite(w?.used_percent) && !(w.resets_at > 0 && w.resets_at * 1000 <= now));
    return live.length ? Math.max(0, Math.min(...live.map((w) => 1 - w.used_percent / 100))) : null;
  }
  return null;
}

const TAIL_BYTES = 256 * 1024;
function tailOf(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(size, TAIL_BYTES));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    return buf.toString('utf8');
  } finally { fs.closeSync(fd); }
}

/** Codex writes what its plan has used into its own session files: the newest three are read, numbers only. */
export function readCodexLeft(codexHome, now = Date.now()) {
  const newest = (dir) => { try { return fs.readdirSync(dir).sort().reverse(); } catch { return []; } };
  const files = [];
  const root = path.join(codexHome, 'sessions');
  // sessions/<year>/<month>/<day>/rollout-<time>-<id>.jsonl
  for (const y of newest(root)) {
    for (const m of newest(path.join(root, y))) {
      for (const d of newest(path.join(root, y, m))) {
        const dir = path.join(root, y, m, d);
        for (const f of newest(dir)) if (f.startsWith('rollout-') && f.endsWith('.jsonl') && files.length < 3) files.push(path.join(dir, f));
        if (files.length >= 3) break;
      }
      if (files.length >= 3) break;
    }
    if (files.length >= 3) break;
  }
  for (const file of files) {
    try {
      const left = codexLeftFrom(tailOf(file), now);
      if (left != null) return left;
    } catch { /* gone or locked: the next */ }
  }
  return null;
}

const text = (v, max = 400) => (typeof v === 'string' && v && v.length <= max ? v : undefined);
/**
 * Where a moved agent came from, to go back to, as the roster keeps it: { runtime, until, model?, effort?, mode?,
 * awayMode, changed?, standing?, hermesHome?, endpoint? }. mode: what it had there (none: none). standing:
 * { mode } when it was on Gemini by the standing pick for it (geminiStandingMode), with the mode from before that pick. awayMode: what the last move gave it; a
 * different one now is his own later choice: that one stays, over every further move and a restart (changed).
 */
export function cleanPlanHome(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.runtime !== 'string' || !Number.isFinite(raw.until)) return null;
  const out = { runtime: raw.runtime, until: raw.until, awayMode: text(raw.awayMode) ?? null };
  for (const k of ['model', 'effort', 'mode', 'hermesHome']) if (text(raw[k])) out[k] = raw[k];
  if (raw.standing && typeof raw.standing === 'object') out.standing = { mode: text(raw.standing.mode) ?? null };
  if (raw.endpoint && typeof raw.endpoint === 'object') out.endpoint = raw.endpoint;
  if (raw.changed === true) { out.changed = true; delete out.mode; delete out.standing; }
  return out;
}
/** The home as it is now: once he changed the mode away from it, the mode it had at home is gone for good. */
export function homeNow(home, permissionMode) {
  if (!home || home.changed || (permissionMode || null) === (home.awayMode ?? null)) return home || null;
  return hisOwnMode(home);
}
/** A home whose mode no longer counts: the agent comes back with the mode it has then. */
export function hisOwnMode(home) {
  const { mode, standing, ...rest } = home;
  return { ...rest, changed: true };
}

/** What his page may show of it: { runtime, until } | null. */
export const homeView = (home) => (home ? { runtime: home.runtime, until: home.until } : null);

/** Time to go back? claudeBack: for a Claude home, whether an account can be used (known, so no waiting for the clock). */
export function returnDue(home, { now = Date.now(), outUntil = 0, claudeBack = null } = {}) {
  if (!home) return false;
  if (home.runtime === 'claude' && claudeBack !== null) return claudeBack;
  return now >= home.until && !(outUntil > now);
}

/** home: the app it goes back to (its first one, when a second plan ran out too) and about when; none after an empty balance. */
export function movedLine({ from, to, home = null, until = null, asks = '', closed = null, now = Date.now() }) {
  const back = home ? `It goes back when ${home} has usage again (about ${clockOf(until, now)}).` : `${from} has no balance left, so it stays there until you move it back.`;
  return `${closed ? `${from} did not open (${closed})` : `${from}'s plan ran out`}: moved to ${to}, with the messages that were waiting. ${asks ? `${asks} ` : ''}${back}`;
}
export function stuckLine({ from, why, until, now = Date.now() }) {
  return `${from}'s plan ran out, and it could not move (${why.join('; ').slice(0, 240)}): its messages wait${until > now ? ` until ${clockOf(until, now)}` : ''}.`;
}
/** closed: why the app it was moved to did not open, when that is what brings it back. */
export function backLine({ home, from, closed = null }) {
  if (closed) return `${from} did not open (${closed}): back on ${home}, with the messages that were waiting.`;
  return `${home} has usage again: back from ${from}.`;
}

/**
 * Whether a move to Gemini gets the owner's standing bypass (voice to Anorak, 10 Dec 00:08 & 09:40; reaffirmed for
 * automatic plan moves 25 Dec 00:43: agents inheriting Claude's global auto, permissionMode == null, must not stall on
 * permission prompts on Gemini). Explicit restrictive modes on an automatic plan move, Strict mode, locked agents,
 * allowed-only agents, or a mode the owner picked himself are never widened. Since 25 Dec a move by itself asks here only
 * in the owner's village; everywhere else move-mode.js decides (index.js changeRuntime).
 */
export function geminiStandingMode({ to, permissionMode = null, chosen = null, plan = null, changed = false, strict = false, locked = false, allowedOnly = false } = {}) {
  if (changed || chosen || plan?.mode || to !== 'gemini' || strict || locked || allowedOnly) return null;
  if (plan?.keepMode && permissionMode != null) return null;
  return 'bypassPermissions';
}
