// Processes the agents leave behind, and ones that run away. Windows only (elsewhere a no-op).
// The Hacker's finding, 22 Nov (the white-hat mission): 96 orphaned Git-Bash processes, nearly all
// `tail -f <log> | grep --line-buffered …` log watchers from Monitor or background Bash. An agent's tool ends by killing
// its bash.exe; on Windows that doesn't take the MSYS children with it (no shared process group or job object),
// `tail -f` never ends, and `grep` waits on `tail`. A runaway `sed` held a core overnight the same way.
//
// Three parts, all from one process list taken every minute (one long-lived PowerShell, about a quarter second of CPU
// per list):
//   1  sweep (every SWEEP_EVERY_MS): a Git-Bash helper (Git's usr\bin or bin) that this engine once saw under one of
//      its agents, older than ORPHAN_MIN_AGE_MS, whose parent chain no longer reaches a live claude.exe, the Oasis's own
//      node, or a human shell, is stopped. Never one it did not see under an agent (7 Dec, Hustler's finding: the wide
//      rule of 22 Nov stopped strangers' ssh-agent, gpg-agent, terminals and CI shells, and our own release test's).
//   2  an agent's process exits (a restart, an account switch, a kill): the Git-Bash helpers recorded under it are
//      stopped. Only those: a render or a server the agent started on purpose (python, node, ffmpeg …) keeps running.
//   3  runaway: any process under an agent averaging at least RUNAWAY_CORES of a core over RUNAWAY_WINDOW_MS shows in
//      /health and is said once in that agent's thread, and to the agent with its next message.
// Git bash runs a command by fork+exec, and the exec'd program's Windows parent is the fork, gone within a second: a
// tail, grep, sleep or ssh from a Bash tool call has no live Windows parent from its start. Each sample therefore
// links a Git-Bash helper whose Windows parent is gone to its parent in Git's own process table (ps.exe -l), so it is
// seen under its agent, and its chain still reaches that agent while its bash lives (Hacker, 8 Dec: without this,
// 0715b93f recorded only bash.exe and its sweep stopped nothing from 7 Dec on).
// Never the engine (4530) or the page server (4516) themselves: only processes under an agent, or orphaned Git-Bash
// helpers. Before anything is stopped it is matched again by pid AND start time in a fresh list (pids are reused).
// The pure rules are unit-tested (src/lib/__tests__/agent-engine-procs.test.ts).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const GIT_HELPER = /\\Git\\(usr\\)?bin\\/i;
const KEEP_ROOTS = /^(claude\.exe|WindowsTerminal\.exe|explorer\.exe|Code\.exe|Cursor\.exe|OpenConsole\.exe)$/i;
const OASIS_NODE = /oasis-agent-engine|start-server\.js|next[\\/]dist|next dev|next-server/i;

export const SAMPLE_EVERY_MS = Number(process.env.OASIS_PROC_EVERY_MS || 60_000);
export const SWEEP_EVERY_MS = Number(process.env.OASIS_SWEEP_EVERY_MS || 30 * 60_000);
export const ORPHAN_MIN_AGE_MS = Number(process.env.OASIS_ORPHAN_MIN_AGE_MS ?? 60 * 60_000);
export const RUNAWAY_WINDOW_MS = Number(process.env.OASIS_RUNAWAY_WINDOW_MS || 20 * 60_000);
export const RUNAWAY_CORES = 0.9;

/** One process: { pid, ppid, name, path, created (ms), cpuMs, cmd }. */
export function parseList(json) {
  let raw;
  try { raw = JSON.parse(json); } catch { return null; }
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list.map((p) => ({
    pid: Number(p.ProcessId), ppid: Number(p.ParentProcessId), name: String(p.Name || ''), path: String(p.ExecutablePath || ''),
    created: Date.parse(p.Created) || 0, cpuMs: Number(p.Cpu) || 0, cmd: String(p.Cmd || ''),
  })).filter((p) => p.pid > 0);
}

export const keyOf = (p) => `${p.pid}@${p.created}`;

/**
 * Git's own process table (`ps.exe -l`: [status] PID PPID PGID WINPID TTY UID STIME COMMAND) -> Map(Windows pid -> its
 * MSYS parent's Windows pid). A PPID of 1, or one not in the table, links nothing: a process started from Windows (by
 * claude, node, a terminal), or a daemon that left its parent (ssh-agent, gpg-agent). Pure.
 */
export function parseMsys(text) {
  const rows = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*[A-Z]?\s+(\d+)\s+(\d+)\s+\d+\s+(\d+)\s/.exec(` ${line}`);
    if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]), winpid: Number(m[3]) });
  }
  const winOf = new Map(rows.map((r) => [r.pid, r.winpid]));
  const out = new Map();
  for (const r of rows) if (r.ppid > 1 && winOf.has(r.ppid) && winOf.get(r.ppid) !== r.winpid) out.set(r.winpid, winOf.get(r.ppid));
  return out;
}

/**
 * The list with each Git-Bash helper whose Windows parent is gone (or a reused pid) given its MSYS parent instead, when
 * that parent is alive, older, and a Git-Bash helper itself (its bash). Nothing else changes: a Windows parent that
 * lives always wins, a non-Git process is never moved, and a helper with no MSYS parent keeps its broken chain. The
 * Windows parent stays in `winPpid`. `msys`: from parseMsys. Pure.
 */
export function linkMsys(list, msys) {
  if (!msys || !msys.size) return list;
  const byPid = new Map(list.map((p) => [p.pid, p]));
  return list.map((p) => {
    if (!GIT_HELPER.test(p.path)) return p;
    const win = byPid.get(p.ppid);
    if (win && win.created <= p.created) return p;
    const par = byPid.get(msys.get(p.pid));
    if (!par || par.pid === p.pid || par.created > p.created || !GIT_HELPER.test(par.path)) return p;
    return { ...p, ppid: par.pid, winPpid: p.ppid };
  });
}

/** Git's ps.exe beside the Git-Bash helpers in this list (Git\usr\bin), or null. */
export function msysPsPath(list) {
  for (const p of list) {
    const m = /^(.*\\Git\\)(usr\\)?bin\\[^\\]+$/i.exec(p.path || '');
    if (m) return `${m[1]}usr\\bin\\ps.exe`;
  }
  return null;
}

/** One `ps.exe -l` (only when the list holds a Git-Bash helper) -> parseMsys's map, or null. */
export function readMsys(list) {
  return new Promise((resolve) => {
    const exe = process.platform === 'win32' ? msysPsPath(list) : null;
    if (!exe || !fs.existsSync(exe)) return resolve(null);
    let out = '';
    let ps;
    try { ps = spawn(exe, ['-l'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return resolve(null); }
    ps.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { try { ps.kill(); } catch { /* gone */ } }, 10_000);
    ps.on('close', () => { clearTimeout(timer); resolve(parseMsys(out)); });
    ps.on('error', () => { clearTimeout(timer); resolve(null); });
  });
}

/**
 * Where a process's parent chain ends: { root } (a live claude.exe, the Oasis's own node, a human shell) or { why }
 * ('parent gone' | 'parent PID reused': a parent younger than its child is another process with a reused pid).
 */
export function chainRoot(p, byPid) {
  let cur = p;
  for (let i = 0; i < 30; i += 1) {
    const par = byPid.get(cur.ppid);
    if (!par) return { why: 'parent gone' };
    if (par.created > cur.created) return { why: 'parent PID reused' };
    if (KEEP_ROOTS.test(par.name)) return { root: par.name };
    if (/^node\.exe$/i.test(par.name) && OASIS_NODE.test(par.cmd)) return { root: 'oasis node' };
    cur = par;
  }
  return { why: 'chain too long' };
}

/**
 * Part 1: Git-Bash helpers older than minAgeMs whose chain reaches nothing alive that owns them, AND that this engine
 * once saw under one of its agents (`known`: keys pid@created, from recordSeen). A process it never saw under an agent
 * is never an orphan of ours, whatever its age or parent (Hustler, 7 Dec: the wide rule stopped Git's ssh-agent and
 * gpg-agent, a bash under JetBrains or ConEmu, an ssh login, a scheduled task, a CI runner, and our own release test's
 * shell). No `known`, no orphans. `match`: tests only.
 */
export function findOrphans(list, { now, minAgeMs = ORPHAN_MIN_AGE_MS, match = null, known = null } = {}) {
  if (!known || !known.size) return [];
  const byPid = new Map(list.map((p) => [p.pid, p]));
  const out = [];
  for (const p of list) {
    if (!GIT_HELPER.test(p.path)) continue;
    if (!known.has(keyOf(p))) continue;
    if (now - p.created < minAgeMs) continue;
    if (match && !match.test(p.cmd)) continue;
    const r = chainRoot(p, byPid);
    if (!r.root) out.push({ ...p, why: r.why });
  }
  return out;
}

/**
 * The Git-Bash helpers this engine has seen under one of its agents, kept after the agent exits (that is when they
 * become orphans) and dropped only when the process itself is gone (a pid@created never comes back). `seen`: Map(key ->
 * proc), changed in place and returned. `agentPids`: the pids of the agents' claude (or ACP runtime) now.
 */
export function recordSeen(seen, list, agentPids) {
  const live = new Set(list.map(keyOf));
  for (const k of [...seen.keys()]) if (!live.has(k)) seen.delete(k);
  for (const pid of agentPids) {
    if (!pid) continue;
    for (const p of descendantsOf(list, pid)) if (GIT_HELPER.test(p.path)) seen.set(keyOf(p), p);
  }
  return seen;
}

/**
 * The record across an engine restart (Anorak, 7 Dec, for 0.7.9): only the keys, pid@created, go to disk, never a
 * name or a command line (a helper's command line can carry a token). A key matches one exact process (its start time
 * to the millisecond), so a stranger with a reused pid never matches, and the first list after the start drops every
 * key whose process is gone. A missing or broken file is an empty record. -> Map(key -> { pid, created })
 */
export function loadSeen(file) {
  const seen = new Map();
  if (!file) return seen;
  let keys;
  try { keys = JSON.parse(fs.readFileSync(file, 'utf8')).keys; } catch { return seen; }
  if (!Array.isArray(keys)) return seen;
  for (const k of keys.slice(0, 10_000)) {
    const m = /^(\d+)@(\d+)$/.exec(String(k));
    if (m) seen.set(k, { pid: Number(m[1]), created: Number(m[2]) });
  }
  return seen;
}

/** Write the record's keys (tmp file, then rename: a crash never leaves half a file). */
export function saveSeen(file, seen) {
  if (!file) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ keys: [...seen.keys()].sort() }));
  fs.renameSync(tmp, file);
}

/** Every process under `rootPid` (children younger than their parent; a reused pid breaks the line). */
export function descendantsOf(list, rootPid) {
  const root = list.find((p) => p.pid === rootPid);
  if (!root) return [];
  const children = new Map();
  for (const p of list) {
    if (!children.has(p.ppid)) children.set(p.ppid, []);
    children.get(p.ppid).push(p);
  }
  const out = [];
  const queue = [root];
  const seen = new Set([root.pid]);
  while (queue.length) {
    const cur = queue.shift();
    for (const c of children.get(cur.pid) || []) {
      if (seen.has(c.pid) || c.created < cur.created) continue;
      seen.add(c.pid);
      out.push(c);
      queue.push(c);
    }
  }
  return out;
}

/**
 * The work running under an agent's claude that a restart or an account move would cut off (27 Nov: Tyler's final
 * encode died with his session's restart): its descendants, without Git-Bash utilities (a tail -f watcher, a grep),
 * the shells that only wrap a job (cmd, powershell, conhost: the job itself counts), claude itself, and the servers
 * claude keeps for its tools (MCP, the Chrome bridge).
 */
const WRAPPERS = /^(conhost|cmd|powershell|pwsh|claude)(\.exe)?$/i;
const TOOL_SERVERS = /mcp|native-messaging|chrome-native-host/i;
// An ACP villager's own runtime, always there while it lives (29 Nov: the Restart dialog named codex1's codex-acp,
// codex.exe app-server and node_repl as work that would be lost): its install under ~/.oasis/runtimes, the app
// server, the REPL. Work it starts under them (a render, a script) still counts.
// Hermes and Grok too (3 Dec: the owner's 'restart when everyone is idle' waited from 05:58 on 4060 Hermes's own
// hermes.exe acp and its python, idle since the engine started): only their ACP entry points ('hermes acp', also as the
// argument of its python; 'grok agent stdio'), not anything under their installs (Merge Goat on cc959b5c: a script
// Hermes runs with its own python is work, and an idle restart must not cut it).
// Gemini too (Gina 8 Dec: 'agy.exe acp --worker' was named as a helper holding his idle restart): agy acp starts one
// 'agy acp --worker' per session (--process-per-session); both are its ACP entry point. What a worker starts still counts.
const RUNTIME_PARTS = /[\\/]\.oasis[\\/]runtimes[\\/]|(^|\s)app-server(\s|$)|node_repl|\bhermes(\.exe)?"?\s+acp(\s|"|$)|\bgrok(\.exe)?"?\s+agent\s+stdio(\s|"|$)|\bagy(\.exe)?"?\s+acp(\s|"|$)|\bopencode(\.exe)?"?\s+acp(\s|"|$)/i;
const isTool = (p) => TOOL_SERVERS.test(p.cmd) || RUNTIME_PARTS.test(p.cmd) || RUNTIME_PARTS.test(p.path) || /^node_repl(\.exe)?$/i.test(p.name);
export function workHelpers(list, rootPid) {
  return descendantsOf(list, rootPid).filter((p) => !GIT_HELPER.test(p.path) && !WRAPPERS.test(p.name) && !isTool(p));
}

/** "ffmpeg.exe (… -i final.mov …)": a name and a short look at what it runs. */
export function helperText(p) {
  const cmd = String(p.cmd || '').replace(/^"[^"]*"\s*|^\S+\s*/, '').replace(/\s+/g, ' ').trim();
  return cmd ? `${p.name} (${cmd.length > 70 ? `${cmd.slice(0, 69)}…` : cmd})` : p.name;
}

/**
 * Part 3: from CPU samples per process ({ key -> [{ at, cpuMs }] }), the ones that averaged at least `cores` over the
 * last `windowMs` (a sample at least that old is needed). -> [{ key, cores }]
 */
export function runawaysFrom(history, { now, windowMs = RUNAWAY_WINDOW_MS, cores = RUNAWAY_CORES } = {}) {
  const out = [];
  for (const [key, samples] of history) {
    if (samples.length < 2) continue;
    const last = samples[samples.length - 1];
    const old = samples.filter((s) => s.at <= now - windowMs);
    if (!old.length) continue;
    const first = old[old.length - 1];
    const span = last.at - first.at;
    if (span < windowMs * 0.9) continue;
    const avg = (last.cpuMs - first.cpuMs) / span;
    if (avg >= cores) out.push({ key, cores: Math.round(avg * 100) / 100 });
  }
  return out;
}

const PS_LIST = "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,@{n='Created';e={$_.CreationDate.ToUniversalTime().ToString('o')}},@{n='Cpu';e={[int64](($_.KernelModeTime+$_.UserModeTime)/10000)}},@{n='Cmd';e={ if ($_.CommandLine) { $_.CommandLine.Substring(0,[Math]::Min(160,$_.CommandLine.Length)) } }} | ConvertTo-Json -Compress";

/**
 * The note an agent gets about a process under it that held a core too long (index.js onRunaway). The taskkill line only
 * for an agent that may run it (canStop): a kept agent has no shell (Anorak 8 Dec, the sweep), so it is told to say so.
 */
export function processNote({ name, pid, cmd = '', pct, span, canStop = true }) {
  const how = canStop ? `stop it (taskkill /PID ${pid} /F)` : 'say so in one line in your reply (you cannot stop it yourself)';
  // A kept agent is not shown the command line either: it cannot act on it, and a command in its note reads as one to run.
  return `[Oasis process: your ${name} (pid ${pid}${cmd && canStop ? `, ${cmd}` : ''}) has held about ${pct}% of a core for ${span}. If it is not meant to run, ${how}.]`;
}

/** One list now (a short-lived PowerShell): for the checks right before stopping anything. */
export function listOnce() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_LIST], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    ps.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { try { ps.kill(); } catch { /* gone */ } }, 30_000);
    ps.on('close', () => { clearTimeout(timer); resolve(parseList(out)); });
    ps.on('error', () => { clearTimeout(timer); resolve(null); });
  });
}

/** Stop these processes, each only if a fresh list still shows it with the same pid and start time. -> the stopped. */
export async function stopExact(targets, { log = () => {} } = {}) {
  if (!targets.length) return [];
  const fresh = await listOnce();
  if (!fresh) return [];
  const alive = new Set(fresh.map(keyOf));
  const stopped = [];
  for (const t of targets) {
    if (!alive.has(keyOf(t))) continue;
    try { process.kill(t.pid); stopped.push(t); } catch (e) { log(`procs: could not stop ${t.name} ${t.pid}: ${e.message}`); }
  }
  return stopped;
}

/**
 * This process and everything under it now, itself first, Git Bash's own links included (linkMsys). Each carries `until`:
 * the last moment it surely held its pid (leftOf). null when it cannot say: no list (a failed one, or not
 * Windows), or the process is not in it any more.
 */
export async function treeUnder(pid, { list = listLinked } = {}) {
  const at = Date.now();
  const now = await list();
  const root = now?.find((p) => p.pid === pid);
  return root ? [root, ...descendantsOf(now, pid)].map((p) => ({ ...p, until: Math.max(at, p.created) })) : null;
}
async function listLinked() {
  const raw = await listOnce();
  if (!raw) return null;
  let table = null;
  try { table = await readMsys(raw); } catch { /* Windows parents only */ }
  return linkMsys(raw, table);
}

/**
 * What is left of a tree: the ones in it still alive, and what they started since (a render's next ffmpeg), however deep.
 * A child is theirs only when its parent surely held that pid as it started: younger than the parent, and, for a parent no
 * longer in the list, from before its `until`. Windows gives a pid out again, so a child from after that may be a
 * stranger's, also when nobody has the pid now (Merge Goat, 10 Dec); it is left alone, at the price of a rare orphan. Pure.
 */
export function leftOf(list, tree) {
  const keys = new Set(tree.map(keyOf));
  const out = list.filter((p) => keys.has(keyOf(p)));
  const alive = new Set(out.map(keyOf));
  const held = new Map(); // pid -> the members that had it, each with the end of its time
  const add = (p, until) => held.set(p.pid, [...(held.get(p.pid) || []), { from: p.created, until }]);
  for (const p of tree) add(p, alive.has(keyOf(p)) ? Infinity : (p.until ?? p.created));
  for (let grew = true; grew;) {
    grew = false;
    for (const p of list) {
      if (keys.has(keyOf(p)) || !(held.get(p.ppid) || []).some((m) => p.created >= m.from && p.created < m.until)) continue;
      keys.add(keyOf(p)); add(p, Infinity); out.push(p); grew = true;
    }
  }
  return out;
}

/**
 * Stop all of a tree after the process above it ended (a build whose time ran out: agent.js endBuild stop). `tree`: from
 * treeUnder. Matched by pid and start time in a fresh list each round, up to four rounds, as a running script may start
 * something in between. -> { stopped, left, looked } (looked false: a list failed, so nobody knows what still runs)
 */
export async function stopTree(tree, { log = () => {}, list = listLinked, kill = (pid) => process.kill(pid), wait = 300 } = {}) {
  const known = new Map(tree.map((p) => [keyOf(p), p]));
  const look = async () => {
    const at = Date.now();
    const fresh = await list();
    if (!fresh) return null;
    const left = leftOf(fresh, [...known.values()]);
    for (const p of left) known.set(keyOf(p), { ...p, until: Math.max(at, p.created) });
    return left;
  };
  const stopped = new Map();
  if (!tree.length) return { stopped: [], left: [], looked: true };
  let left = await look();
  for (let round = 0; left?.length && round < 4; round += 1) {
    for (const p of left) {
      const before = Date.now();
      try { kill(p.pid); stopped.set(keyOf(p), p); known.get(keyOf(p)).until = Math.max(before, p.created); } catch (e) { if (e.code !== 'ESRCH') log(`procs: could not stop ${p.name} ${p.pid}: ${e.message}`); }
    }
    await new Promise((r) => setTimeout(r, wait));
    left = await look();
  }
  return { stopped: [...stopped.values()], left: left || [], looked: Boolean(left) };
}

/** "3 × tail.exe, 3 × grep.exe, sed.exe". */
export function namesText(list) {
  const counts = new Map();
  for (const p of list) counts.set(p.name, (counts.get(p.name) || 0) + 1);
  return [...counts].map(([n, c]) => (c > 1 ? `${c} × ${n}` : n)).join(', ');
}

/**
 * The watcher. `agents()`: [{ id, name, pid }] of the agents whose claude runs now. `onRunaway(agentId, info)`: once per
 * runaway process. Every sample: who is under each agent, CPU per process; every SWEEP_EVERY_MS: the sweep.
 */
export class ProcWatch {
  constructor({ agents, onRunaway = () => {}, log = () => {}, match = null, seenFile = null, msys = readMsys } = {}) {
    this.msys = msys;
    this.agents = agents;
    this.onRunaway = onRunaway;
    this.log = log;
    this.match = match;
    /** agentId -> Map(key -> proc): what was under its claude when last seen (part 2). */
    this.under = new Map();
    /**
     * key -> proc: every Git-Bash helper ever seen under an agent and still alive, kept across the agent's exit and,
     * through `seenFile` (keys only), across an engine restart (part 1).
     */
    this.seenFile = seenFile;
    this.seen = loadSeen(seenFile);
    this.seenSig = [...this.seen.keys()].sort().join(',');
    /** key -> [{ at, cpuMs }] for processes under agents (part 3). */
    this.cpu = new Map();
    /** key -> { agentId, agent, pid, name, cmd, cores, since } said already. */
    this.runaways = new Map();
    this.lastSample = null;
    this.lastSweep = null;
    this.nextSweepAt = Date.now() + Math.min(SWEEP_EVERY_MS, 5 * 60_000); // the first a few minutes after the start
    this.ps = null;
    this.buf = '';
    this.stopped = false;
    this.backoff = 5000;
  }

  start() {
    if (process.platform !== 'win32' || this.ps || this.stopped) return;
    const loop = `while ($true) { $j = ${PS_LIST}; [Console]::Out.WriteLine($j); [Console]::Out.Flush(); Start-Sleep -Milliseconds ${SAMPLE_EVERY_MS} }`;
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', loop], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    this.ps = ps;
    ps.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        if (!line) continue;
        const list = parseList(line);
        if (list) { this.backoff = 5000; void this.onList(list).catch((e) => this.log(`procs: ${e.message}`)); }
      }
    });
    ps.on('exit', () => {
      this.ps = null;
      this.buf = '';
      if (this.stopped) return;
      setTimeout(() => this.start(), this.backoff).unref?.();
      this.backoff = Math.min(this.backoff * 2, 10 * 60_000);
    });
    ps.on('error', () => {});
  }

  stop() {
    this.stopped = true;
    try { this.ps?.kill(); } catch { /* gone */ }
  }

  async onList(raw) {
    let table = null;
    try { table = await this.msys(raw); } catch { /* no table: Windows parents only */ }
    const list = linkMsys(raw, table);
    const now = Date.now();
    this.lastSample = now;
    const live = new Set(list.map(keyOf));
    const running = this.agents();
    const watched = new Set();
    for (const a of running) {
      if (!a.pid) continue;
      const under = this.under.get(a.id) || new Map();
      for (const k of [...under.keys()]) if (!live.has(k)) under.delete(k);
      for (const p of descendantsOf(list, a.pid)) {
        const k = keyOf(p);
        under.set(k, p);
        watched.add(k);
        const samples = this.cpu.get(k) || [];
        samples.push({ at: now, cpuMs: p.cpuMs, agentId: a.id });
        while (samples.length && samples[0].at < now - RUNAWAY_WINDOW_MS * 1.5) samples.shift();
        this.cpu.set(k, samples);
      }
      this.under.set(a.id, under);
    }
    recordSeen(this.seen, list, running.map((a) => a.pid));
    const sig = [...this.seen.keys()].sort().join(',');
    if (sig !== this.seenSig) {
      this.seenSig = sig;
      try { saveSeen(this.seenFile, this.seen); } catch (e) { this.log(`procs: could not keep the record of helpers: ${e.message}`); }
    }
    for (const k of [...this.cpu.keys()]) if (!watched.has(k)) this.cpu.delete(k);
    for (const k of [...this.runaways.keys()]) if (!live.has(k)) this.runaways.delete(k);
    for (const r of runawaysFrom(this.cpu, { now })) {
      if (this.runaways.has(r.key)) { this.runaways.get(r.key).cores = r.cores; continue; }
      const p = list.find((x) => keyOf(x) === r.key);
      const agentId = this.cpu.get(r.key).at(-1).agentId;
      const agent = running.find((a) => a.id === agentId);
      if (!p || !agent) continue;
      const info = { agentId, agent: agent.name, pid: p.pid, name: p.name, cmd: p.cmd, cores: r.cores, since: now - RUNAWAY_WINDOW_MS };
      this.runaways.set(r.key, info);
      this.log(`procs: runaway under ${agent.name}: ${p.name} ${p.pid} at ${r.cores} of a core for ${Math.round(RUNAWAY_WINDOW_MS / 60_000)} min (${p.cmd.slice(0, 80)})`);
      this.onRunaway(agentId, info);
    }
    if (now >= this.nextSweepAt) {
      this.nextSweepAt = now + SWEEP_EVERY_MS;
      await this.sweep(list, now);
    }
  }

  /** Part 1. */
  async sweep(list, now = Date.now()) {
    const orphans = findOrphans(list, { now, match: this.match, known: new Set(this.seen.keys()) });
    const stopped = await stopExact(orphans, { log: this.log });
    this.lastSweep = { at: now, found: orphans.length, stopped: stopped.length, names: namesText(stopped) };
    if (stopped.length) this.log(`procs: sweep stopped ${stopped.length} orphaned Git-Bash process(es): ${namesText(stopped)}`);
    return stopped;
  }

  /** Part 2: its claude exited; stop the Git-Bash helpers that were under it (matched again first). */
  async agentExited(agentId) {
    const under = this.under.get(agentId);
    this.under.delete(agentId);
    if (!under?.size) return [];
    const helpers = [...under.values()].filter((p) => GIT_HELPER.test(p.path) && (!this.match || this.match.test(p.cmd)));
    const stopped = await stopExact(helpers, { log: this.log });
    if (stopped.length) this.log(`procs: its claude exited; stopped ${stopped.length} Git-Bash process(es) left under it: ${namesText(stopped)}`);
    return stopped;
  }

  /** What runs under each agent's claude now, as last sampled (a minute old at most): { agentId: [text] }. */
  helpersView() {
    const out = {};
    for (const [agentId, under] of this.under) {
      const list = [...under.values()];
      const roots = list.filter((p) => !list.some((q) => q.pid === p.ppid));
      const work = roots.flatMap((r) => [r, ...descendantsOf(list, r.pid)]).filter((p) => !GIT_HELPER.test(p.path) && !WRAPPERS.test(p.name) && !isTool(p));
      if (work.length) out[agentId] = [...new Set(work.map(helperText))];
    }
    return out;
  }

  view() {
    return {
      watching: Boolean(this.ps),
      lastSample: this.lastSample,
      lastSweep: this.lastSweep,
      runaways: [...this.runaways.values()].map(({ agent, pid, name, cmd, cores, since }) => ({ agent, pid, name, cmd, cores, since })),
    };
  }
}
