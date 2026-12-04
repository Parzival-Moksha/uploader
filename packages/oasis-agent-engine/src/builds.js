// ░▒▓ A BUILD SHOWS ON ITS VILLAGER ▓▒░
// The owner, 2 Dec 08:18: "it's working right now and I'm not seeing it anywhere... it would help me visualize all
// work." Anorak 08:28-08:33: the foreman villager is the body of a bodiless build, not the builder; while the build
// runs its sign says building and its thread panel shows the build's own session READ-ONLY. The villager's model
// never receives that transcript and nothing writes into the build.
// The watcher of each build writes one file per villager (Citizens' shape, sent 08:4x to Tyler and the ASI Piller):
//   <logs/builds>/<key>.json  { agentId, name, state: running|done|failed, pid, startedAt, sessionId, cwd, step? }
//   key: the villager's identity (its first session id: it survives a respawn or a move, 2 Dec) or its agent id.
//   More than one at a time (Anorak 3 Dec 08:10, 'helpers get small bodies'; Summoner's shape): <key>~<name>.json
//   beside it, name [a-z0-9-]{1,40}; any file may carry label (one or two words, 20 at most).
// (Summoner's names are read too: title, state building, sessionPath, session_id.) This file only reads and judges.
import fs from 'node:fs';
import path from 'node:path';

/** How long a finished build stays on its villager (sign and read-only mirror), from the file's last write. */
export const BUILD_KEEP_MS = 30 * 60_000;
/** A running build with no pid that nobody has written for this long has ended without saying so. */
export const BUILD_SILENT_MS = 20 * 60_000; // two of a 10-minute watcher's writes missed

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE = /^(agent-[A-Za-z0-9-]{1,40}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:~([a-z0-9-]{1,40}))?\.json$/i;
/** How long an ended build still stands as a small figure beside its agent (builds[]). */
export const BUILD_FIGURE_MS = 60_000;
const line = (s, max) => { const t = typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : ''; return t || null; };

export function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function timeOf(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim()) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  return null;
}

/**
 * One build file -> what its villager shows, or null (nothing to show: unreadable, another villager's, finished
 * longer ago than BUILD_KEEP_MS). { state: building | done | failed | ended, title, step, since, sessionId, cwd,
 * sessionPath, updatedAt }. 'ended': it said running, but its process is gone (or silent) and the watcher has not yet
 * said how it ended.
 */
export function normalizeBuild(raw, { agentId, updatedAt, now = Date.now(), alive = pidAlive } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  // The file's name decides whose build it is (agentId: that key); a file naming another agent id is ignored.
  if (typeof raw.agentId === 'string' && /^agent-/.test(raw.agentId) && /^agent-/.test(String(agentId)) && raw.agentId !== agentId) return null;
  const s = String(raw.state || '').toLowerCase();
  let state = s === 'running' || s === 'building' ? 'building' : s === 'done' ? 'done' : s === 'failed' ? 'failed' : null;
  if (!state) return null;
  const at = typeof updatedAt === 'number' ? updatedAt : now;
  const pid = Number.isInteger(raw.pid) && raw.pid > 0 ? raw.pid : null;
  if (state === 'building' && (pid ? !alive(pid) : now - at > BUILD_SILENT_MS)) state = 'ended';
  if (state !== 'building' && now - at > BUILD_KEEP_MS) return null;
  const sid = raw.sessionId ?? raw.session_id;
  const sessionId = typeof sid === 'string' && UUID.test(sid) ? sid.toLowerCase() : null;
  const sessionPath = typeof raw.sessionPath === 'string' && /\.jsonl$/i.test(raw.sessionPath) ? raw.sessionPath : null;
  return {
    state,
    title: line(raw.name ?? raw.title, 80) || 'a build',
    label: line(raw.label, 20),
    step: line(raw.step, 120),
    since: timeOf(raw.startedAt ?? raw.since),
    sessionId,
    cwd: line(raw.cwd, 400),
    sessionPath,
    updatedAt: at,
    endedAt: state === 'building' ? null : at,
  };
}

/**
 * Every build in the folder: Map key (identity or agent id) -> [build + { id }], id '' for the main <key>.json and the
 * name after '~' for the others, newest first (by start, else last write). A missing folder is no builds.
 */
export function readAllBuilds(dir, { now = Date.now(), alive = pidAlive } = {}) {
  const out = new Map();
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return out; }
  for (const name of names) {
    const m = FILE.exec(name);
    if (!m) continue;
    const file = path.join(dir, name);
    try {
      const st = fs.statSync(file);
      if (st.size > 64 * 1024) continue;
      const b = normalizeBuild(JSON.parse(fs.readFileSync(file, 'utf8')), { agentId: m[1], updatedAt: st.mtimeMs, now, alive });
      if (!b) continue;
      const key = m[1].startsWith('agent-') ? m[1] : m[1].toLowerCase();
      if (!out.has(key)) out.set(key, []);
      out.get(key).push({ ...b, id: (m[2] || '').toLowerCase() });
    } catch { /* half-written or not JSON: the next look reads it */ }
  }
  const when = (b) => b.since ?? b.updatedAt;
  for (const list of out.values()) list.sort((x, y) => (x.state === 'building') - (y.state === 'building') || when(x) - when(y)).reverse();
  return out;
}

/** One build per key, the one the Build tab shows: a running one first, the newest. */
export function readBuilds(dir, opts = {}) {
  const out = new Map();
  for (const [key, list] of readAllBuilds(dir, opts)) out.set(key, list[0]);
  return out;
}

/** What the page gets on the villager's snapshot (Summoner's shape): { state, title, step, since, observerId }. */
export function buildView(b, observerId = null) {
  return b ? { state: b.state, title: b.title, step: b.step, since: b.since, observerId: observerId || null } : null;
}

/**
 * The small figures beside an agent (Summoner's shape): every running build, and an ended one for BUILD_FIGURE_MS.
 * [{ id, label (its own, else cut from the title), state, step, since, endedAt, observerId }], oldest first.
 */
export function buildsView(list, observerIdOf = () => null, now = Date.now(), helpersOf = () => []) {
  return (list || [])
    .filter((b) => b.state === 'building' || (b.endedAt && now - b.endedAt < BUILD_FIGURE_MS))
    .sort((x, y) => (x.since ?? x.updatedAt) - (y.since ?? y.updatedAt))
    .map((b) => ({ id: b.id || '', label: b.label || b.title.slice(0, 20).trim(), state: b.state, step: b.step, since: b.since, endedAt: b.endedAt, observerId: observerIdOf(b) || null,
      // The build's own helpers working now (its session's open subagents; the owner 3 Dec via Tyler: 'that's the
      // bottleneck', he wants to see them behind the agent): six at most, one line each.
      helpers: (helpersOf(b) || []).slice(0, 6).map((h) => String(h).replace(/\s+/g, ' ').trim().slice(0, 30)) }));
}
