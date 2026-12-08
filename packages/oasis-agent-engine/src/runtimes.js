// Which agents this machine can run, for the Summon circle (Summoner's contract, 28 Nov): Claude Code, Codex, Hermes,
// Grok, Gemini: found or not, the version, signed in or not (true / false / null when it cannot be told), and the one
// line to tell the person when something is missing. Read without opening any login file: a login is "there" when its
// file exists or the CLI itself says so (`codex login status`); no key or token is read or passed on.
//
//   runtimesView({ fresh })  the answer (cached 30 s; /health shows the last one without waiting)
//   setupRuntime('codex')    the Oasis's Codex adapter (@agentclientprotocol/codex-acp, Apache-2.0, bringing its own
//                            Codex), installed once into ~/.oasis/runtimes/codex-acp with npm. hermes.js runs it.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeInstallLine, claudeKnownDirs, claudeLoggedInNow, claudeNotInstalledSentence, isDesktopAppClaude, SIGN_IN_SENTENCE } from './signin.js';

const WIN = process.platform === 'win32';
const HOME = os.homedir();
export const CODEX_ACP_VERSION = '2.12.1'; // the adapter tested with the Oasis (26-28 Nov); its Codex is ^0.172.0
export const CODEX_ACP_DIR = path.join(HOME, '.oasis', 'runtimes', 'codex-acp');
export const CODEX_ACP_MAIN = path.join(CODEX_ACP_DIR, 'node_modules', '@agentclientprotocol', 'codex-acp', 'dist', 'index.js');

/** The models an ACP agent offered at its last start, by runtime (hermes.js fills it): the circle's model list. */
export const seenModels = new Map();

/** A command on PATH (Windows: .exe, .cmd), or null. skip(p): a match not to take (look on). */
export function onPath(name, skip = null, env = process.env, extraDirs = []) {
  const exts = WIN ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const d of [...(env.PATH || '').split(path.delimiter).filter(Boolean), ...extraDirs]) {
    for (const e of exts) { const p = path.join(d, name + e); try { if (fs.statSync(p).isFile() && !(skip && skip(p))) return p; } catch { /* next */ } }
  }
  return null;
}

/** A command's output (stdout, else stderr), or null when it fails or takes more than `ms`. */
// Never throws and never waits longer than `ms` (+1 s): a CLI that hangs (an update prompt, a broken install) or
// cannot be started (a .js given as the binary: run under this node) only makes its own line "unknown" (Summoner, 28 Nov).
function run(file, args, ms = 8000, extraEnv = null) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(hard); resolve(v); } };
    const js = /\.(c|m)?js$/i.test(file);
    const [cmd, argv] = js ? [process.execPath, [file, ...args]] : [file, args];
    let child = null;
    const hard = setTimeout(() => { try { child?.kill(); } catch { /* gone */ } finish(null); }, ms + 1000);
    try {
      const shell = WIN && /\.(cmd|bat)$/i.test(cmd);
      child = execFile(cmd, argv, { timeout: ms, windowsHide: true, shell, encoding: 'utf8', ...(extraEnv ? { env: { ...process.env, ...extraEnv } } : {}) }, (err, out, errOut) => {
        if (err && err.code !== 0 && !out) return finish(null);
        finish(String(out || errOut || '').trim());
      });
      child.stdin?.end();
    } catch { finish(null); }
  });
}
/** One probe that fails for any reason gives its fallback, never the whole report's failure. */
const guard = (p, fallback) => Promise.resolve().then(() => p).catch(() => fallback);
const firstVersion = (s) => (s && /(\d+\.\d+\.\d+)/.exec(s)?.[1]) || null;
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

async function claude() {
  // The Claude desktop app's own claude.exe is not Claude Code (signin.js isDesktopAppClaude; the owner's install, 4 Dec).
  const bin = process.env.OASIS_CLAUDE_BIN || onPath('claude', isDesktopAppClaude, process.env, claudeKnownDirs());
  const out = bin ? await run(bin, ['--version']) : null;
  const loggedIn = claudeLoggedInNow();
  // There but silent (hung, or a stand-in that prints no version): found, version unknown.
  const found = Boolean(bin) && (out != null || exists(bin));
  return {
    found, version: firstVersion(out), loggedIn: found ? loggedIn : false,
    // The one line to paste (the page shows it with a Copy button) and the sentence around it (signin.js).
    install: claudeInstallLine(), installText: claudeNotInstalledSentence(), login: 'claude', signInText: SIGN_IN_SENTENCE,
    ...(!bin && onPath('claude') ? { desktopAppOnly: true } : {}),
  };
}

function adapterVersion() {
  try { return JSON.parse(fs.readFileSync(path.join(CODEX_ACP_DIR, 'node_modules', '@agentclientprotocol', 'codex-acp', 'package.json'), 'utf8')).version || null; } catch { return null; }
}

async function codex() {
  const bin = onPath('codex');
  const out = bin ? await run(bin, ['--version']) : null;
  const adapter = { found: Boolean(process.env.OASIS_CODEX_BIN) || exists(CODEX_ACP_MAIN), version: adapterVersion(), installing: Boolean(setups.get('codex')) };
  let loggedIn = false;
  if (process.env.OPENAI_API_KEY || process.env.CODEX_API_KEY) loggedIn = true;
  else if (bin && out) {
    const status = await run(bin, ['login', 'status']);
    loggedIn = status ? /logged in/i.test(status) && !/not logged in/i.test(status) : exists(path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'auth.json'));
  } else loggedIn = exists(path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'auth.json'));
  const found = Boolean(bin && out) || adapter.found;
  return {
    found, version: firstVersion(out), loggedIn, adapter, ready: loggedIn && adapter.found,
    models: seenModels.get('codex') || null,
    modes: [
      { id: 'read-only', name: 'Read only' },
      { id: 'workspace-write', name: 'Workspace access' },
      { id: 'agent', name: 'Auto review', default: true },
      { id: 'agent-full-access', name: 'Full access' },
    ],
    install: 'npm install -g @openai/codex', login: 'codex login',
    setup: adapter.found ? null : 'The Oasis downloads its Codex adapter once (about 540 MB) at the first summon.',
  };
}

async function hermes() {
  const local = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const candidates = process.env.OASIS_HERMES_BIN ? [process.env.OASIS_HERMES_BIN] : WIN
    ? [path.join(local, 'hermes', 'bin', 'hermes.exe'), path.join(local, 'hermes', 'hermes-agent', 'venv', 'Scripts', 'hermes.exe')]
    : [path.join(HOME, '.hermes', 'bin', 'hermes'), path.join(HOME, '.hermes', 'hermes-agent', 'venv', 'bin', 'hermes'), path.join(HOME, '.hermes', 'hermes-agent', '.hermes', 'bin', 'hermes')];
  const bin = candidates.find(exists) || onPath('hermes');
  const out = bin ? await run(bin, ['--version'], 15000) : null;
  const home = process.env.HERMES_HOME || (WIN ? path.join(local, 'hermes') : path.join(HOME, '.hermes'));
  const found = Boolean(bin && out);
  return {
    found, version: firstVersion(out), home: exists(path.join(home, 'config.yaml')) ? home : null,
    profiles: found ? hermesProfiles(bin, home) : [],
    install: 'the Hermes Agent installer: github.com/NousResearch/hermes-agent',
  };
}

/**
 * Which Hermes homes can start (Hustler, 29 Nov: Hermes's main home said provider "OpenAI Codex" with no login, so a
 * Hermes summoned on it died with "No LLM provider configured"; the circle listed main first). `hermes status` per home
 * (read only, no model call, about 2 s) names the provider and whether it is logged in or has its key:
 * [{ name, path, model, provider, ready: true | false | null, fix }]; null = it cannot say (a local endpoint). Read in
 * the background, three at a time, kept 5 minutes: the circle gets the last answer at once ([] until the first).
 */
let profilesCache = { at: 0, list: [], reading: null };
function hermesProfiles(bin, home) {
  if (!profilesCache.reading && Date.now() - profilesCache.at > 5 * 60 * 1000) {
    profilesCache.reading = readHermesProfiles(bin, home).then((list) => { profilesCache = { at: Date.now(), list, reading: null }; cachedAt = 0; }, () => { profilesCache.reading = null; });
  }
  return profilesCache.list;
}
async function readHermesProfiles(bin, home) {
  const homes = [{ name: 'main', path: home }];
  try { for (const d of fs.readdirSync(path.join(home, 'profiles'), { withFileTypes: true })) if (d.isDirectory() && exists(path.join(home, 'profiles', d.name, 'config.yaml'))) homes.push({ name: d.name, path: path.join(home, 'profiles', d.name) }); } catch { /* none */ }
  const out = [];
  for (let i = 0; i < homes.length; i += 3) out.push(...await Promise.all(homes.slice(i, i + 3).map((h) => hermesHomeStatus(bin, h))));
  return out;
}
/** One home's `hermes status`, read: its provider, and the ✓ / ✗ on that provider's own line. */
export function parseHermesStatus(text) {
  const t = String(text || '').replace(/\x1b\[[0-9;]*m/g, '');
  const provider = /^\s*Provider:\s*(.+?)\s*$/m.exec(t)?.[1] || null;
  const model = /^\s*Model:\s*(.+?)\s*$/m.exec(t)?.[1] || null;
  if (!provider) return { provider: null, model, ready: null, fix: null };
  const esc = provider.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const line = new RegExp(`^\\s*${esc}\\s+(✓|✗)(.*)$`, 'im').exec(t);
  if (!line) return { provider, model, ready: null, fix: null };
  const fix = /\(run: ([^)]+)\)/.exec(line[2])?.[1] || null;
  return { provider, model, ready: line[1] === '✓', fix: line[1] === '✓' ? null : fix || 'hermes model' };
}
async function hermesHomeStatus(bin, h) {
  const text = await run(bin, ['status'], 20000, { HERMES_HOME: h.path, PYTHONIOENCODING: 'utf-8', NO_COLOR: '1' });
  const s = parseHermesStatus(text);
  return { name: h.name, path: h.path, model: s.model, provider: s.provider, ready: text == null ? null : s.ready, fix: s.fix };
}

async function preset(name, findPaths, install) {
  const bin = findPaths.find(exists) || onPath(name);
  const out = bin && !bin.endsWith('.js') ? await run(bin, ['--version']) : bin ? await run(process.execPath, [bin, '--version']) : null;
  return { found: Boolean(bin && out), version: firstVersion(out), install, bin: bin || null };
}

/**
 * Grok Build (Summoner, 1 Dec: Grok as a full citizen). `grok models` answers in under a second without a model turn:
 * it starts with "You are not authenticated." when nobody is signed in, then lists the models ("* grok-4.5 (default)").
 */
export function parseGrokModels(text) {
  const t = String(text || '');
  const models = [...t.matchAll(/^\s*\*?\s*([a-z0-9][\w.:-]*)\s*(\(default\))?\s*$/gim)]
    .filter((m) => !/^(default|available|you)$/i.test(m[1]))
    .map((m) => ({ id: m[1], default: Boolean(m[2]) }));
  return { loggedIn: /not authenticated/i.test(t) ? false : t.trim() ? true : null, models };
}
// xAI's own install lines (docs.grok.com/build/overview, read by Summoner 1 Dec; both scripts answer). The same line
// updates an old Grok. The newest stable version is the text at x.ai/cli/stable ("1.0.97" on 1 Dec): read in the
// background at most every 6 hours (5 s limit, a plain GET, nothing sent); until then latest is null.
const GROK_INSTALL = WIN ? 'irm https://x.ai/cli/install.ps1 | iex' : 'curl -fsSL https://x.ai/cli/install.sh | bash';
let grokLatest = { at: 0, version: null, reading: false };
function grokLatestVersion() {
  if (!grokLatest.reading && Date.now() - grokLatest.at > 6 * 3600 * 1000 && !process.env.OASIS_NO_UPDATE_CHECK) {
    grokLatest.reading = true;
    fetch('https://x.ai/cli/stable', { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.text() : null)).then(
      (t) => { grokLatest = { at: Date.now(), version: firstVersion(t), reading: false }; cachedAt = 0; },
      () => { grokLatest = { at: Date.now(), version: grokLatest.version, reading: false }; },
    );
  }
  return grokLatest.version;
}
/** -1, 0 or 1, by dotted numbers. */
export function compareVersions(a, b) {
  const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}
async function grok() {
  const base = await preset('grok', [path.join(HOME, '.grok', 'bin', WIN ? 'grok.exe' : 'grok')], GROK_INSTALL);
  const { bin, ...rest } = base;
  const latest = grokLatestVersion();
  const outdated = Boolean(base.found && base.version && latest && compareVersions(base.version, latest) < 0);
  if (!base.found) return { ...rest, loggedIn: false, login: 'grok login', models: [], latest, outdated: false };
  const g = parseGrokModels(await run(bin, ['models'], 15000));
  // `grok models` lists only the default when signed in (1.0.97); a session offers them all (grok-4.7, -build-fast,
  // 4.6, 4.5: Summoner's handshake). Once a Grok villager has started in this engine, that list is the one shown.
  const seen = seenModels.get('grok');
  const models = seen?.list?.length ? seen.list.map((m) => ({ id: m.id, name: m.name, default: m.id === seen.current })) : g.models;
  return { ...rest, loggedIn: g.loggedIn, login: 'grok login', models, latest, outdated, ...(outdated ? { update: GROK_INSTALL } : {}) };
}

let cache = null;
let cachedAt = 0;
let pending = null;
/** The answer for the circle. Cached 30 s; `fresh` reads again. Codex's adapter part is always read live (liveAdapter). */
export function runtimesView({ fresh = false } = {}) {
  // The last answer at once, read again behind it when it is older than 30 s (a read takes seconds: the circle must not wait).
  if (!fresh && cache) { if (Date.now() - cachedAt >= 30000 && !pending) read(); return Promise.resolve(withLiveAdapter(cache)); }
  return (pending || read()).then(withLiveAdapter);
}

// The first Codex summon downloads the adapter once (about 540 MB): how far it is (Summoner, 30 Nov, for the tile, the
// villager and the first-quests hint). npm streams each package into the folder as it downloads, so the folder's size
// is the progress; measured at most every 2 s while installing. A failed setup keeps its error until the next try.
export const CODEX_ACP_EXPECTED = 540e6;
let setupError = null;
let sizeMemo = { at: 0, bytes: 0 };
function dirBytes(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) stack.push(f);
      else if (e.isFile()) { try { total += fs.statSync(f).size; } catch { /* gone */ } }
    }
  }
  return total;
}
export function liveAdapter() {
  const found = Boolean(process.env.OASIS_CODEX_BIN) || exists(CODEX_ACP_MAIN);
  const installing = setups.has('codex');
  if (installing && Date.now() - sizeMemo.at > 2000) sizeMemo = { at: Date.now(), bytes: dirBytes(CODEX_ACP_DIR) };
  return {
    found, version: found ? adapterVersion() : null, installing,
    bytes: installing ? Math.min(sizeMemo.bytes, CODEX_ACP_EXPECTED * 1.2) : found ? null : 0,
    expected: CODEX_ACP_EXPECTED,
    error: installing ? null : setupError,
  };
}
function withLiveAdapter(view) {
  if (!view?.codex || view.codex.error) return view;
  const adapter = liveAdapter();
  return { ...view, codex: { ...view.codex, adapter, ready: Boolean(view.codex.loggedIn && adapter.found), setup: adapter.found ? null : view.codex.setup || 'The Oasis downloads its Codex adapter once (about 540 MB) at the first summon.' } };
}
function read() {
  if (pending) return pending;
  const APPDATA = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
  const unknown = { found: false, version: null, error: 'could not be checked' };
  pending = Promise.all([
    guard(claude(), unknown), guard(codex(), unknown), guard(hermes(), unknown),
    guard(grok(), unknown),
    guard(preset('gemini', [path.join(APPDATA, 'npm', 'node_modules', '@google', 'gemini-cli', 'dist', 'index.js')], 'npm install -g @google/gemini-cli').then(({ bin, ...r }) => r), unknown),
  ]).then(([c, x, h, g, gm]) => {
    cache = { claude: c, codex: x, hermes: h, grok: g, gemini: gm, at: new Date().toISOString() };
    cachedAt = Date.now();
    return cache;
  }).finally(() => { pending = null; });
  return pending;
}
/** The last answer, without waiting (for /health); starts a read when there is none or it is old. */
export function runtimesCached() {
  if (!cache || Date.now() - cachedAt > 30000) runtimesView().catch(() => {});
  return cache ? withLiveAdapter(cache) : cache;
}

const setups = new Map();
/**
 * Install a runtime's adapter once. Only Codex has one: npm, into ~/.oasis/runtimes/codex-acp, the version pinned.
 * Calls while it runs share it. Resolves {ok, data:{path}} or {ok:false, error}.
 */
export function setupRuntime(runtime, log = () => {}) {
  if (runtime !== 'codex') return Promise.resolve({ ok: false, error: `${runtime} has nothing to set up here: install it with its own installer` });
  if (exists(CODEX_ACP_MAIN)) return Promise.resolve({ ok: true, data: { path: CODEX_ACP_MAIN, already: true } });
  if (setups.has(runtime)) return setups.get(runtime);
  setupError = null;
  sizeMemo = { at: 0, bytes: 0 };
  const p = new Promise((resolve) => {
    fs.mkdirSync(CODEX_ACP_DIR, { recursive: true });
    const npm = WIN ? 'npm.cmd' : 'npm';
    const args = ['install', '--prefix', CODEX_ACP_DIR, `@agentclientprotocol/codex-acp@${CODEX_ACP_VERSION}`, '--no-audit', '--no-fund', '--loglevel=error'];
    log(`setting up Codex for the Oasis: npm ${args.join(' ')}`);
    const t0 = Date.now();
    // npm is a .cmd on Windows: it needs the shell; every argument here is fixed (the folder is the user's own home).
    const child = spawn(npm, WIN ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args, { shell: WIN, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    const timer = setTimeout(() => child.kill(), 15 * 60 * 1000);
    child.on('error', (e) => { err += e.message; });
    child.on('close', (code) => {
      clearTimeout(timer);
      setups.delete(runtime);
      cachedAt = 0;
      if (code === 0 && exists(CODEX_ACP_MAIN)) { log(`Codex for the Oasis is set up (${Math.round((Date.now() - t0) / 1000)} s)`); resolve({ ok: true, data: { path: CODEX_ACP_MAIN } }); }
      else {
        // npm's first error lines say what went wrong (code, network); its last ones are boilerplate (proxy, log file).
        const why = err.split('\n').map((l) => l.replace(/^npm (error|ERR!)\s*/i, '').trim()).filter((l) => l && !/complete log|behind a proxy|npm help config|^see:/i.test(l)).slice(0, 2).join(' ');
        setupError = `could not set up Codex for the Oasis (npm exit ${code}): ${why || 'no message'}. By hand: npm install --prefix "${CODEX_ACP_DIR}" @agentclientprotocol/codex-acp@${CODEX_ACP_VERSION}`;
        resolve({ ok: false, error: setupError });
      }
    });
  });
  setups.set(runtime, p);
  return p;
}
