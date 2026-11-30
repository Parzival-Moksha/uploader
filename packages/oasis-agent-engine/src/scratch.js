// Test installs and the disk (on 24 Nov leftover Oasis test installs had eaten about 115 GB).
//
//   - Test installs live in one scratch root, C:/oasis-scratch/<agent>/<name> (OASIS_SCRATCH_ROOT), and each test
//     deletes its own folder when it ends. What is left behind is swept here, and ONLY what says it is a test install:
//     a folder at exactly that depth holding the TEST_MARKER file (written by makeTestInstall / scripts/test-install.mjs
//     when the folder is made). Anything else in scratch is never touched (29 Nov: the old rule, every day-old folder,
//     deleted about 50 agents' working folders and gutted a repo checkout placed at the top; Anorak's order: the sweep
//     does nothing unless the folder was made as a test install and says so).
//   - A marked folder whose newest file (looked at through the whole tree, links never followed, node_modules not
//     looked into) is older than SCRATCH_MAX_AGE_MS and that no process names (program or command line) is MOVED to
//     <root>/.swept/<UTC day>/<agent>__<name>, and its agent is told; folders the sweep moved there are deleted for good
//     after SWEPT_KEEP_DAYS (a junction or link inside is unlinked, never followed: its target survives), and then
//     `pnpm store prune` gives back what no install uses any more. The engine does it, not an agent: the agent harness
//     keeps agents from deleting outside their own folder. Nothing outside the scratch root is ever touched.
//   - Anything an agent must keep lives outside scratch (its own folder, git, or C:/oasis-staging).
//   - The disk: /health says it when C: (the scratch root's drive) has under DISK_LOW_GB free; the owner gets one
//     Telegram line under DISK_ALERT_GB (said again only after it was back above DISK_REARM_GB).
// Pure parts unit-tested (src/lib/__tests__/agent-engine-scratch.test.ts).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const SCRATCH_ROOT = process.env.OASIS_SCRATCH_ROOT || 'C:/oasis-scratch';
export const SCRATCH_MAX_AGE_MS = Number(process.env.OASIS_SCRATCH_MAX_AGE_MS || 24 * 3_600_000);
/** The file that makes a folder a test install the sweep may take (and nothing without it). */
export const TEST_MARKER = '.oasis-test-install';
/** Where swept test installs wait, and how long, before they are deleted for good. */
export const SWEPT_DIR = '.swept';
export const SWEPT_KEEP_DAYS = 3;
export const DISK_LOW_GB = 30;
export const DISK_ALERT_GB = 15;
export const DISK_REARM_GB = 20;

const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** The file that says a folder is the scratch root (written by the helper that makes C:/oasis-scratch/<agent>/). */
export const ROOT_MARKER = '.oasis-scratch-root';

/**
 * Why this root must not be swept, or null when it is the scratch root (Merge Goat and the Hacker, 24 Nov: a wrong
 * OASIS_SCRATCH_ROOT, C:/ or a home folder, would make every day-old folder two levels down sweepable). It must be
 * named oasis-scratch, hold the marker file, and be neither a drive root nor under C:/Users/<user> or Program Files.
 * guardHome: false only for tests, whose temporary folders live under the user's folder.
 */
export function rootProblem(root, { guardHome = true } = {}) {
  let r;
  try { r = fs.realpathSync(path.resolve(root)); } catch { return 'the folder does not exist'; }
  if (path.basename(r).toLowerCase() !== 'oasis-scratch') return 'not named oasis-scratch';
  if (path.parse(r).root.toLowerCase() === r.toLowerCase() || path.dirname(r) === r) return 'a drive root';
  const n = r.replace(/\\/g, '/').toLowerCase();
  if (/^[a-z]:\/program files[^/]*(\/|$)/.test(n)) return 'under Program Files';
  if (guardHome && /^[a-z]:\/users\/[^/]+(\/|$)/.test(n)) return "under a user's own folder";
  if (!fs.existsSync(path.join(r, ROOT_MARKER))) return `no ${ROOT_MARKER} marker in it`;
  return null;
}

export const DEFAULT_SCRATCH_ROOT = 'C:/oasis-scratch';
/** What the root's marker file says to anyone who opens it (29 Nov: the rule changed; scratch is for throwaways). */
export const ROOT_MARKER_TEXT = 'The Oasis scratch root, for throwaway test installs, builds and probes only. The engine sweeps ONLY folders made as test installs (packages/oasis-agent-engine/scripts/test-install.mjs <agent> <name> writes the .oasis-test-install marker): left over 24 h with no process in them, they are moved to .swept/<day>/ (their agent is told) and deleted 3 days later. Nothing without that marker is ever touched. Anything you must keep belongs outside scratch.\n';

/**
 * The engine marks the built-in scratch root once, at start (making it if it is missing), so the sweep can run. Only
 * that one: a root set by OASIS_SCRATCH_ROOT is never marked here (a wrong setting must not mark itself and pass the
 * guard); mark it by hand. Windows only. -> true when the marker is there afterwards.
 */
export function ensureDefaultMarker(root = SCRATCH_ROOT, env = process.env) {
  if (process.platform !== 'win32' || env.OASIS_SCRATCH_ROOT || root !== DEFAULT_SCRATCH_ROOT) return false;
  try {
    fs.mkdirSync(root, { recursive: true });
    const marker = path.join(root, ROOT_MARKER);
    if (!fs.existsSync(marker)) fs.writeFileSync(marker, ROOT_MARKER_TEXT);
    return true;
  } catch {
    return false;
  }
}

/**
 * The newest modification time anywhere in a folder (29 Nov: two levels missed work deeper down). Links and junctions
 * are looked at, never followed; node_modules is looked at but not into (install times say nothing about use). At most
 * maxEntries entries, so a huge tree costs a bounded walk.
 */
export function newestMtime(dir, { depth = 12, maxEntries = 50_000 } = {}) {
  let newest = 0, seen = 0;
  const walk = (d, level) => {
    if (seen++ >= maxEntries) return;
    let st;
    try { st = fs.lstatSync(d); } catch { return; }
    newest = Math.max(newest, st.mtimeMs);
    if (!st.isDirectory() || st.isSymbolicLink() || level >= depth || path.basename(d) === 'node_modules') return;
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) walk(path.join(d, e.name), level + 1);
  };
  walk(dir, 0);
  return newest;
}

/** Is this folder a test install that says so (TEST_MARKER, a plain file, not a link)? */
export function isTestInstall(dir) {
  try { return fs.lstatSync(path.join(dir, TEST_MARKER)).isFile(); } catch { return false; }
}

/**
 * Test installs at <root>/<agent>/<name> that say so, never following a link: [{ dir, agent, name }]. Folders whose
 * name starts with a dot (.locks, .swept) and every folder without the marker are left out, so they are never swept.
 */
export function scratchFolders(root = SCRATCH_ROOT) {
  const out = [];
  let agents = [];
  try { agents = fs.readdirSync(root, { withFileTypes: true }); } catch { return out; }
  for (const a of agents) {
    if (!a.isDirectory() || a.isSymbolicLink() || a.name.startsWith('.')) continue;
    let names = [];
    try { names = fs.readdirSync(path.join(root, a.name), { withFileTypes: true }); } catch { continue; }
    for (const n of names) {
      if (!n.isDirectory() || n.isSymbolicLink() || n.name.startsWith('.')) continue;
      const dir = path.join(root, a.name, n.name);
      if (isTestInstall(dir)) out.push({ dir, agent: a.name, name: n.name });
    }
  }
  return out;
}

/**
 * Makes <root>/<agent>/<name> as a test install the sweep may take once it is left behind for a day: the folder and its
 * TEST_MARKER (who made it, when, why). Names are plain (letters, digits, - _ .), so nothing lands outside the root.
 * -> the folder's path.
 */
export function makeTestInstall(agent, name, { root = SCRATCH_ROOT, why = '' } = {}) {
  const plain = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
  if (!plain.test(agent) || !plain.test(name) || agent.includes('..') || name.includes('..')) throw new Error('agent and name: letters, digits, - _ . only');
  const dir = path.join(root, agent.toLowerCase(), name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, TEST_MARKER), JSON.stringify({ by: agent, made: new Date().toISOString(), why,
    rule: `left behind over ${Math.round(SCRATCH_MAX_AGE_MS / 3_600_000)} h with no process in it: moved to ${SWEPT_DIR}/, deleted ${SWEPT_KEEP_DAYS} days later` }) + '\n');
  return dir;
}

/**
 * Which folders may go: older than maxAgeMs (by their newest file) and named by no process.
 * procs: [{ path, cmd }] of the processes that mention the scratch root at all.
 */
export function sweepable(folders, procs, { now = Date.now(), maxAgeMs = SCRATCH_MAX_AGE_MS, mtime = newestMtime } = {}) {
  return folders.filter((f) => {
    const key = norm(f.dir);
    if (procs.some((p) => norm(p.path).startsWith(`${key}/`) || norm(p.cmd).includes(key))) return false;
    return now - mtime(f.dir) >= maxAgeMs;
  });
}

/** The processes whose program or command line mentions the scratch root (Windows; elsewhere none can be known: []). */
export function processesInScratch(root = SCRATCH_ROOT) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const leaf = path.basename(norm(root)).replace(/'/g, "''");
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${leaf}*' -or $_.ExecutablePath -like '*${leaf}*' } | Select-Object @{n='path';e={$_.ExecutablePath}},@{n='cmd';e={$_.CommandLine}} | ConvertTo-Json -Compress`],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    ps.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { try { ps.kill(); } catch { /* gone */ } }, 30_000);
    ps.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return resolve(null);
      try { const j = out.trim() ? JSON.parse(out) : []; resolve((Array.isArray(j) ? j : [j]).map((p) => ({ path: p.path || '', cmd: p.cmd || '' }))); } catch { resolve(null); }
    });
    ps.on('error', () => resolve(null));
  });
}

/** Free space where `dir` lives, in GB, or null. */
export function freeGb(dir = SCRATCH_ROOT) {
  let probe = dir;
  while (probe && !fs.existsSync(probe)) { const up = path.dirname(probe); if (up === probe) break; probe = up; }
  try { const s = fs.statfsSync(probe); return (s.bavail * s.bsize) / 1024 ** 3; } catch { return null; }
}

/** The disk as /health says it: { freeGb, low, line }. */
export function diskView(gb) {
  if (gb === null || gb === undefined) return { freeGb: null, low: false, line: null };
  const g = Math.round(gb);
  return { freeGb: g, low: gb < DISK_LOW_GB, line: gb < DISK_LOW_GB ? `C: has only ${g} GB free (under ${DISK_LOW_GB} GB): old test installs and caches are the first to look at` : null };
}

export class ScratchKeeper {
  /** @param {{ log?: Function, say?: (line: string) => void, notify?: (agentFolder: string, line: string) => void, root?: string, prune?: () => Promise<void> }} o */
  constructor(o = {}) {
    this.log = o.log || (() => {});
    this.say = o.say || (() => {});
    /** Tells the agent whose folder (<root>/<agent>) a swept test install was in. */
    this.notify = o.notify || (() => {});
    this.root = o.root || SCRATCH_ROOT;
    this.prune = o.prune || (() => runPnpmPrune(this.log));
    this.guardHome = o.guardHome !== false;
    /** Why the sweep is off (the root is not recognised), or null: known from the start, for /health. */
    this.off = rootProblem(this.root, { guardHome: this.guardHome });
    this.lastSweep = null;
    this.disk = diskView(null);
    this.alerted = false;
  }

  /** Remove what is left behind. -> the removed folders. */
  async sweep(now = Date.now()) {
    // Before anything: is this the scratch root at all? If not, nothing is removed and /health says why.
    const problem = rootProblem(this.root, { guardHome: this.guardHome });
    if (problem) {
      if (this.off !== problem) this.log(`scratch: sweep off: root not recognised (${this.root}: ${problem})`);
      this.off = problem;
      this.lastSweep = { at: now, removed: [], note: `sweep off: root not recognised (${problem})` };
      return [];
    }
    this.off = null;
    const folders = scratchFolders(this.root);
    if (!folders.length) { this.lastSweep = { at: now, removed: [] }; return []; }
    const procs = await processesInScratch(this.root);
    // Not knowing which processes run is not "none": nothing goes then.
    if (procs === null) { this.lastSweep = { at: now, removed: [], note: 'process list not available: nothing removed' }; return []; }
    // Moved aside, not deleted: <root>/.swept/<UTC day>/<agent>__<name> (a rename on the same disk: links and junctions
    // inside move as they are, their targets untouched), and the agent is told how to take it back.
    const gone = [];
    const day = new Date(now).toISOString().slice(0, 10);
    for (const f of sweepable(folders, procs, { now })) {
      try {
        const into = path.join(this.root, SWEPT_DIR, day);
        fs.mkdirSync(into, { recursive: true });
        let to = path.join(into, `${f.agent}__${f.name}`);
        if (fs.existsSync(to)) to = `${to}__${new Date(now).toISOString().slice(11, 19).replace(/:/g, '')}`;
        fs.renameSync(f.dir, to);
        gone.push(`${f.agent}/${f.name}`);
        // Folder names come from the disk and go into an agent's prompt: plain characters only (Merge Goat's LOW, 29 Nov).
        const plain = (s) => String(s).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
        try { this.notify(f.agent, `Your test install ${plain(f.agent)}/${plain(f.name)} in the scratch root was left without a process for over ${Math.round(SCRATCH_MAX_AGE_MS / 3_600_000)} h, so the scratch sweep moved it to ${SWEPT_DIR}/${day}/${plain(path.basename(to))}. It is deleted for good ${SWEPT_KEEP_DAYS} days from now; move it back to keep it (anything you must keep belongs outside scratch).`); } catch { /* no message: the log says it */ }
      } catch (e) { this.log(`scratch: could not move ${f.dir} aside (${e.message})`); }
    }
    if (gone.length) this.log(`scratch: moved ${gone.length} test install(s) left behind to ${SWEPT_DIR}/${day} (deleted after ${SWEPT_KEEP_DAYS} days): ${gone.join(', ')}`);
    const purged = this.purgeSwept(now);
    if (purged.length) {
      this.log(`scratch: deleted for good after ${SWEPT_KEEP_DAYS} days in ${SWEPT_DIR}: ${purged.join(', ')}`);
      await this.prune().catch((e) => this.log(`scratch: pnpm store prune failed (${e.message})`));
    }
    this.lastSweep = { at: now, removed: gone, purged };
    return gone;
  }

  /**
   * Deletes, for good, the day folders the sweep itself made in <root>/.swept (named YYYY-MM-DD) once they are older
   * than SWEPT_KEEP_DAYS. Nothing else there or anywhere is touched. Links inside are unlinked, never followed.
   * -> the day folders deleted.
   */
  purgeSwept(now = Date.now()) {
    const base = path.join(this.root, SWEPT_DIR);
    let days = [];
    try { days = fs.readdirSync(base, { withFileTypes: true }); } catch { return []; }
    const out = [];
    for (const d of days) {
      if (!d.isDirectory() || d.isSymbolicLink() || !/^\d{4}-\d{2}-\d{2}$/.test(d.name)) continue;
      if (now - Date.parse(`${d.name}T00:00:00Z`) < (SWEPT_KEEP_DAYS + 1) * 86_400_000) continue;
      try { fs.rmSync(path.join(base, d.name), { recursive: true, force: true, maxRetries: 2 }); out.push(d.name); }
      catch (e) { this.log(`scratch: could not delete ${SWEPT_DIR}/${d.name} (${e.message})`); }
    }
    return out;
  }

  /** Free space, and one Telegram line when it gets low. */
  checkDisk() {
    const gb = freeGb(this.root);
    this.disk = diskView(gb);
    if (gb === null) return this.disk;
    if (gb < DISK_ALERT_GB && !this.alerted) {
      this.alerted = true;
      const line = `💾 C: has only ${Math.round(gb)} GB free. Old test installs (C:/oasis-*), downloads and caches are the first to look at; the Hacker can list what is big.`;
      this.log(`disk: ${line}`);
      try { this.say(line); } catch { /* no Telegram: /health says it */ }
    } else if (gb > DISK_REARM_GB) this.alerted = false;
    return this.disk;
  }

  view() {
    return { root: this.root, ...(this.off ? { line: `scratch sweep off: root not recognised (${this.off})` } : {}), lastSweep: this.lastSweep, disk: this.disk };
  }
}

/** `pnpm store prune` in the Oasis folder: what no install uses any more goes from pnpm's shared store. */
export function runPnpmPrune(log = () => {}) {
  return new Promise((resolve, reject) => {
    const p = spawn('pnpm', ['store', 'prune'], { cwd: process.cwd(), shell: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { try { p.kill(); } catch { /* gone */ } reject(new Error('took over 10 minutes')); }, 10 * 60_000);
    p.on('close', (code) => { clearTimeout(timer); log(`scratch: pnpm store prune ${code === 0 ? 'done' : `exited ${code}`}${out.trim() ? `: ${out.trim().split('\n').pop().slice(0, 160)}` : ''}`); resolve(); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
}
