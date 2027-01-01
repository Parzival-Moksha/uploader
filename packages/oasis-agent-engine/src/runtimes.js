// Which agents this machine can run, for the Summon circle (Summoner's contract, 28 Nov): Claude Code, Codex, Hermes,
// Grok, Gemini, OpenCode: found or not, the version, signed in or not (true / false / null when it cannot be told), and the one
// line to tell the person when something is missing. Read without opening any login file: a login is "there" when its
// file exists or the CLI itself says so (`codex login status`); no key or token is read or passed on.
//
//   runtimesView({ fresh })  the answer (cached 30 s; /health shows the last one without waiting)
//   setupRuntime('codex')    the Oasis's Codex adapter (@agentclientprotocol/codex-acp, Apache-2.0, bringing its own
//                            Codex), installed once into ~/.oasis/runtimes/codex-acp with npm. hermes.js runs it.
import { execFile, spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeInstallLine, claudeKnownDirs, claudeLoggedInNow, claudeNotInstalledSentence, isDesktopAppClaude, SIGN_IN_SENTENCE } from './signin.js';
import { hasApiKey, PAYER_LINE, paysState } from './api-key.js';
import { payerFor } from './claude.js';

const WIN = process.platform === 'win32';
const HOME = os.homedir();
export const CODEX_ACP_VERSION = '2.12.1'; // the adapter tested with the Oasis (26-28 Nov); it asks for Codex ^0.172.0
// The Codex the adapter runs on (12 Dec): 0.172 never lists GPT-6.3 Astra, 0.177.3 does (with its new 'persistent' effort).
// The adapter's own newer releases are no way there: 2.14.0 needs a Node with zlib.createZstdDecompress (22.15+), this
// machine's 22.14 cannot even load it. So the adapter stays and npm's overrides swap its Codex (checked on session/new).
export const CODEX_VERSION = '0.177.3';
export const CODEX_ACP_DIR = path.join(HOME, '.oasis', 'runtimes', 'codex-acp');
export const CODEX_ACP_MAIN = path.join(CODEX_ACP_DIR, 'node_modules', '@agentclientprotocol', 'codex-acp', 'dist', 'index.js');
// Pi, the harness of the any-model runtime (Anorak, 6 Dec): installed once into ~/.oasis/runtimes/pi at the first
// summon, pinned by version and by integrity (checked in npm's package-lock after the install; a mismatch is removed).
// @earendil-works is the author's own successor of @mariozechner/pi-coding-agent (the old package's deprecation
// notice names it, github.com/badlogic/pi-mono redirects to github.com/earendil-works/pi, same maintainers).
export const PI_VERSION = '1.8.0';
export const PI_INTEGRITY = 'sha512-0ZsEDc+/Gl/ag6TNpPGecIWfC0DGsaVJonAT/8erGfBbSBwd8y/MQHZ+27uKT6SdWRsNjORQgcOz+dBILLep5g==';
export const PI_DIR = path.join(HOME, '.oasis', 'runtimes', 'pi');
export const PI_CLI = path.join(PI_DIR, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js');
export const PI_NODE_NEEDS = '22.19.0'; // every Pi with MCP (0.99+) says engines.node >=22.19.0
// Pi brings its own Node when this machine's is older (Anorak, 7 Dec: Any model is the lowest door; nobody is told to
// update Node). The official build from nodejs.org, pinned, its SHA-256 checked against these (nodejs.org's own
// SHASUMS256.txt for v24.23.0); only the node program is unpacked, into ~/.oasis/runtimes/pi/node. The machine's own
// Node is never touched and nothing goes on the PATH: only Pi's process runs on it.
export const PI_NODE_VERSION = '24.23.0';
const PI_NODE_BUILDS = {
  'win32-x64': ['node-v24.23.0-win-x64.zip', '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772', 37e6],
  'win32-arm64': ['node-v24.23.0-win-arm64.zip', 'aae1d7736df4a9ba8d29aa4e15690b067f3444d19c1988ffddc9edfa7e9fc348', 33e6],
  'darwin-x64': ['node-v24.23.0-darwin-x64.tar.gz', 'fea7684ed898b204119a840a8283e7062eb61c5a185c1965996d2ebfc36ef666', 54e6],
  'darwin-arm64': ['node-v24.23.0-darwin-arm64.tar.gz', 'fceeebf57c1f4f18aa6aa92114e60e3a55fa8a31210fffac52a2886b24a957c6', 53e6],
  'linux-x64': ['node-v24.23.0-linux-x64.tar.gz', '87245483164e626bcc267117435d5642609c53df37a26cc51d9545cc9956b49a', 58e6],
  'linux-arm64': ['node-v24.23.0-linux-arm64.tar.gz', 'bf65da170e4379961830989f2ae8e56cc537797ff836568da955ea66a267a7fd', 58e6],
};
export const PI_NODE_BIN = path.join(PI_DIR, 'node', WIN ? 'node.exe' : 'node');
/** Whether Pi needs a Node of its own here: this engine's Node is older than Pi's floor and none was named. */
export function piNeedsOwnNode() { return !process.env.OASIS_PI_NODE && compareVersions(process.versions.node, PI_NODE_NEEDS) < 0; }
/** The official build for this platform: { file, sha256, size, member } (member: the node program inside), or null. */
export function piNodeBuild(platform = process.platform, arch = process.arch) {
  const b = PI_NODE_BUILDS[`${platform}-${arch}`];
  if (!b) return null;
  const top = b[0].replace(/\.(zip|tar\.gz)$/, '');
  return { file: b[0], sha256: b[1], size: b[2], member: platform === 'win32' ? `${top}/node.exe` : `${top}/bin/node` };
}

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
      child.stdin?.on('error', () => { /* it is gone */ });
      child.stdin?.end();
    } catch { finish(null); }
  });
}
/** One probe that fails for any reason gives its fallback, never the whole report's failure. */
const guard = (p, fallback) => Promise.resolve().then(() => p).catch(() => fallback);
const firstVersion = (s) => (s && /(\d+\.\d+\.\d+)/.exec(s)?.[1]) || null;
const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };

/** What pays for a Claude agent started now (api-key.js): the summon circle and Settings say it in one line. */
export function claudePaysView() {
  const payer = payerFor(process.env);
  const { choice, forged } = paysState();
  return { choice, key: hasApiKey(process.env), payer, line: PAYER_LINE[payer], ...(forged ? { forged: true } : {}) };
}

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
    pays: claudePaysView(),
    ...(!bin && onPath('claude') ? { desktopAppOnly: true } : {}),
  };
}

function adapterVersion() {
  try { return JSON.parse(fs.readFileSync(path.join(CODEX_ACP_DIR, 'node_modules', '@agentclientprotocol', 'codex-acp', 'package.json'), 'utf8')).version || null; } catch { return null; }
}

/**
 * Where OpenAI's own installer puts `codex` (chatgpt.com/codex/install.ps1 and install.sh, read 25 Dec), looked at
 * besides PATH: an engine started before the install keeps its old PATH, and the page would go on saying "not
 * installed" to somebody who has just installed it. The same reason as signin.js claudeKnownDirs.
 */
export function codexKnownDirs(env = process.env, home = HOME, win = WIN) {
  const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  return [env.CODEX_INSTALL_DIR, win ? path.join(local, 'Programs', 'OpenAI', 'Codex', 'bin') : path.join(home, '.local', 'bin')].filter(Boolean);
}

async function codex() {
  const bin = onPath('codex', null, process.env, codexKnownDirs());
  const out = bin ? await run(bin, ['--version']) : null;
  const adapter = { found: Boolean(process.env.OASIS_CODEX_BIN) || whole(SETUPS.codex()), version: adapterVersion(), installing: Boolean(setups.get('codex')) };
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
// xAI's own install lines, as its page shows them (the unified build, Grok 2.x; 25 Dec): tried with this engine on a guest
// account, Ask first above all, and installed on clean Windows, Mac and Linux by Hustler. The page's own lines are in
// src/lib/village/install-guides.ts. The same line updates an old Grok. The newest stable version is the text at
// x.ai/cli/stable (still 1.0.x, so a 2.x is never called old): read in the background at most every 6 hours (5 s limit, a
// plain GET, nothing sent); until then latest is null.
const GROK_INSTALL = WIN ? 'irm https://x.ai/cli/unified/install.ps1 | iex' : 'curl -fsSL https://x.ai/cli/unified/install.sh | bash';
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
/**
 * Gemini = Google's Antigravity CLI, agy (hermes.js ACP_RUNTIMES.gemini). Its own installer line (antigravity.google/cli).
 * Sign-in is the person's own, in agy itself: run agy once, choose 'Google OAuth', finish in the browser page it opens
 * (its keyring keeps it). The Oasis never reads that: loggedIn stays unknown until a session answers (ACP
 * 'Authentication required', -32000, when nobody is signed in).
 */
const AGY_INSTALL = WIN ? 'irm https://antigravity.google/cli/install.ps1 | iex' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash';
async function gemini() {
  const LOCAL = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const { bin, ...r } = await preset('agy', [path.join(LOCAL, 'agy', 'bin', WIN ? 'agy.exe' : 'agy'), path.join(HOME, '.local', 'bin', 'agy')], AGY_INSTALL);
  return { ...r, loggedIn: null, login: "run agy once in a terminal, choose 'Google OAuth' and sign in on the page it opens" };
}

/**
 * `grok models` is quick, but not at Grok's first start: it unpacks itself (about 9 s) and asks Windows for the serial
 * numbers of the PC, which takes about 21 s where the account may not read them (seen with 2.0.25 on a guest account,
 * 25 Dec: with 15 s it never answered). It gets LIMIT, and nobody waits for that: after SOON the report goes out without
 * it, saying that it is still checking, or with its last answer. The next report has the new one.
 */
const GROK_SOON_MS = 2500;
const GROK_LIMIT_MS = 45_000;
export function grokAsker({ ask = (bin) => run(bin, ['models'], GROK_LIMIT_MS), soon = GROK_SOON_MS, onLate = () => {} } = {}) {
  let of = null; // the program it asks
  let running = null;
  let last; // undefined: never answered (null: it was asked and said nothing)
  let unread = false; // it came after its report had gone out
  const answer = async (bin) => {
    if (bin !== of) { of = bin; running = null; last = undefined; unread = false; }
    if (unread) { unread = false; return { text: last }; }
    let late = false;
    if (!running) {
      const mine = Promise.resolve().then(() => ask(bin)).catch(() => null).then((text) => {
        if (running !== mine) return; // another program meanwhile
        running = null;
        last = text ?? null;
        if (late) { unread = true; onLate(); }
      });
      running = mine;
    }
    let timer;
    const inTime = await Promise.race([running.then(() => true), new Promise((r) => { timer = setTimeout(() => r(false), soon); })]);
    clearTimeout(timer);
    late = !inTime;
    return last === undefined ? { text: null, checking: true } : { text: last };
  };
  answer.unread = () => unread;
  return answer;
}
const askGrok = grokAsker({ onLate: () => { cachedAt = 0; } });

async function grok() {
  const base = await preset('grok', [path.join(HOME, '.grok', 'bin', WIN ? 'grok.exe' : 'grok')], GROK_INSTALL);
  const { bin, ...rest } = base;
  const latest = grokLatestVersion();
  const outdated = Boolean(base.found && base.version && latest && compareVersions(base.version, latest) < 0);
  if (!base.found) return { ...rest, loggedIn: false, login: 'grok login', models: [], latest, outdated: false };
  const { text, checking } = await askGrok(bin);
  const g = parseGrokModels(text);
  // `grok models` lists only the default when signed in (1.0.97); a session offers them all (grok-4.7, -build-fast,
  // 4.6, 4.5: Summoner's handshake). Once a Grok villager has started in this engine, that list is the one shown.
  const seen = seenModels.get('grok');
  const models = seen?.list?.length ? seen.list.map((m) => ({ id: m.id, name: m.name, default: m.id === seen.current })) : g.models;
  return {
    ...rest, loggedIn: g.loggedIn, ...(checking ? { checking: true } : {}), login: 'grok login', models, latest, outdated, ...(outdated ? { update: GROK_INSTALL } : {}),
    modes: [
      { id: 'default', name: 'Ask first' },
      { id: 'auto', name: 'Auto' },
      { id: 'dont_ask', name: "Don't ask" },
    ],
  };
}

/**
 * OpenCode (sst/opencode): `opencode acp` (hermes.js ACP_RUNTIMES.opencode). Its own install line (opencode.ai). It runs
 * on the providers signed in with `opencode auth login`, and has free models with no sign-in at all, so a found OpenCode
 * is ready; its models come from its first session (seenModels), as OpenCode lists them then.
 */
const OPENCODE_INSTALL = WIN ? 'npm install -g opencode-ai' : 'curl -fsSL https://opencode.ai/install | bash';
async function opencode() {
  const { bin, ...r } = await preset('opencode', [path.join(HOME, '.opencode', 'bin', WIN ? 'opencode.exe' : 'opencode'), '/opt/homebrew/bin/opencode'], OPENCODE_INSTALL);
  const seen = seenModels.get('opencode');
  const models = seen?.list?.length ? seen.list.map((m) => ({ id: m.id, name: m.name, default: m.id === seen.current })) : [];
  return { ...r, loggedIn: Boolean(r.found), login: 'opencode auth login', models };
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
  const found = Boolean(process.env.OASIS_CODEX_BIN) || whole(SETUPS.codex());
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
    guard(grok(), unknown), guard(Promise.resolve().then(pi), unknown),
    guard(gemini(), unknown), guard(opencode(), unknown),
  ]).then(([c, x, h, g, p, gm, oc]) => {
    cache = { claude: c, codex: x, hermes: h, grok: g, pi: p, gemini: gm, opencode: oc, at: new Date().toISOString() };
    cachedAt = askGrok.unread() ? 0 : Date.now(); // Grok answered while another app was still being asked
    return cache;
  }).finally(() => { pending = null; });
  return pending;
}
/** The last answer, without waiting (for /health); starts a read when there is none or it is old. */
export function runtimesCached() {
  if (!cache || Date.now() - cachedAt > 30000) runtimesView().catch(() => {});
  return cache ? withLiveAdapter(cache) : cache;
}

/**
 * Pi for the 'Any model' tile: installed or not, and whether this Node can run it. Pi runs on the engine's Node
 * (or OASIS_PI_NODE, a newer one, when set).
 */
let piSetupError = null;
// How far Pi's one-time download is: the folder's size while npm installs (npm streams each package in), at most every 2 s.
export const PI_EXPECTED = 153e6;
let piSizeMemo = { at: 0, bytes: 0 };
export function piProgress() {
  const installing = setups.has('pi');
  if (installing && Date.now() - piSizeMemo.at > 2000) piSizeMemo = { at: Date.now(), bytes: dirBytes(PI_DIR) };
  // With its own Node: the archive, then the unpacked node program, land in the same folder (about 2.6x the download).
  const expected = PI_EXPECTED + (piNeedsOwnNode() && piNodeBuild() ? Math.round(piNodeBuild().size * 2.6) : 0);
  return { installing, bytes: installing ? Math.min(piSizeMemo.bytes, expected * 1.2) : null, expected };
}
// What the first summon downloads (not what it takes on disk): Pi's packages, 27 MB (measured 7 Dec, all 121 tarballs).
export const PI_DOWNLOAD = 27e6;
function pi() {
  const found = whole(SETUPS.pi());
  let version = null;
  if (found) { try { version = JSON.parse(fs.readFileSync(path.join(PI_DIR, 'node_modules', '@earendil-works', 'pi-coding-agent', 'package.json'), 'utf8')).version; } catch { /* unknown */ } }
  const nodeVersion = process.versions.node;
  // Pi runs on this machine's Node when it is new enough, else on its own (fetched with Pi at the first summon).
  const needsOwn = piNeedsOwnNode();
  const build = needsOwn ? piNodeBuild() : null;
  const ownFound = exists(PI_NODE_BIN);
  const nodeOk = !needsOwn || ownFound || Boolean(build);
  const ready = found && (!needsOwn || ownFound);
  const mb = (n) => Math.round(n / 1e6);
  const download = PI_DOWNLOAD + (needsOwn && !ownFound && build ? build.size : 0);
  return {
    found, version, pinned: PI_VERSION, nodeOk, nodeVersion, nodeNeeds: PI_NODE_NEEDS,
    ownNode: { needed: needsOwn, found: ownFound, version: PI_NODE_VERSION },
    ...piProgress(), error: setups.has('pi') ? null : piSetupError,
    ...(nodeOk ? {} : { nodeLine: `Any model needs Node.js ${PI_NODE_NEEDS} or newer (this computer has ${nodeVersion}, and the Oasis has no Node of its own for ${process.platform} ${process.arch}): install it from nodejs.org, then restart the Oasis.` }),
    ...(ready ? {} : { download, setup: `The first Any model summon downloads ${found ? '' : 'Pi'}${!found && download > PI_DOWNLOAD ? ' and ' : ''}${download > PI_DOWNLOAD || found ? `its own Node.js ${PI_NODE_VERSION}` : ''} once (about ${mb(download)} MB): it needs the internet for that, even with a model on this computer.` }),
  };
}

/**
 * Pi's own Node, when this machine's is too old: the pinned official build from nodejs.org, checked against the SHA-256
 * we commit, only the node program unpacked into ~/.oasis/runtimes/pi/node, then asked its version. { ok } or { ok:false, error }.
 */
async function ensurePiNode(log = () => {}) {
  if (!piNeedsOwnNode() || exists(PI_NODE_BIN)) return { ok: true };
  const b = piNodeBuild();
  if (!b) return { ok: false, error: `Pi needs Node.js ${PI_NODE_NEEDS} or newer, and the Oasis has no Node of its own for ${process.platform} ${process.arch}: install Node.js ${PI_NODE_NEEDS} or newer from nodejs.org, then restart the Oasis.` };
  const dir = path.dirname(PI_NODE_BIN);
  fs.mkdirSync(dir, { recursive: true });
  const archive = path.join(dir, b.file);
  const url = `https://nodejs.org/dist/v${PI_NODE_VERSION}/${b.file}`;
  log(`getting Node.js ${PI_NODE_VERSION} for Pi (this computer has ${process.versions.node}): ${url}`);
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15 * 60 * 1000) });
    if (!r.ok || !r.body) throw new Error(`nodejs.org answered ${r.status}`);
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(archive);
    for await (const chunk of r.body) {
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((res) => out.once('drain', res));
    }
    await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
    const got = hash.digest('hex');
    if (got !== b.sha256) throw new Error(`the download did not match the checksum the Oasis pins (${got.slice(0, 12)}... instead of ${b.sha256.slice(0, 12)}...)`);
    // Only the node program. Windows' own tar (bsdtar, since Windows 10 1803) reads zip; a Git tar on the PATH would not.
    // From inside the folder: it cannot find a path with letters outside the computer's old alphabet (a user named Jänő).
    const tar = WIN ? path.join(process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    const x = spawnSync(tar, [b.file.endsWith('.zip') ? '-xf' : '-xzf', b.file, b.member], { cwd: dir, windowsHide: true, encoding: 'utf8', timeout: 5 * 60 * 1000 });
    if (x.status !== 0) throw new Error(`could not unpack it (${String(x.stderr || x.error?.message || 'tar failed').trim().slice(0, 200)})`);
    fs.renameSync(path.join(dir, b.member), PI_NODE_BIN);
    fs.rmSync(path.join(dir, b.member.split('/')[0]), { recursive: true, force: true });
    if (!WIN) fs.chmodSync(PI_NODE_BIN, 0o755);
    const v = spawnSync(PI_NODE_BIN, ['--version'], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    if (String(v.stdout || '').trim() !== `v${PI_NODE_VERSION}`) throw new Error(`it does not run here (${String(v.stderr || v.error?.message || v.stdout || '').trim().slice(0, 160)})`);
    log(`Node.js ${PI_NODE_VERSION} for Pi is ready`);
    return { ok: true };
  } catch (e) {
    try { fs.rmSync(PI_NODE_BIN, { force: true }); } catch { /* none */ }
    // and the unpacked folder, if the rename or the version check failed (Merge Goat's NIT on 9ede3a02)
    try { fs.rmSync(path.join(dir, b.member.split('/')[0]), { recursive: true, force: true }); } catch { /* none */ }
    return { ok: false, error: `could not get Node.js ${PI_NODE_VERSION} for Pi: ${e.message}` };
  } finally {
    try { fs.rmSync(archive, { force: true }); } catch { /* none */ }
  }
}

const setups = new Map();
// What each runtime's one-time setup installs.
const SETUPS = {
  codex: () => ({ label: 'Codex', dir: CODEX_ACP_DIR, main: CODEX_ACP_MAIN, spec: `@agentclientprotocol/codex-acp@${CODEX_ACP_VERSION}` }),
  // Pi from the lockfile the engine ships (runtimes/pi): every package pinned with its integrity, no install scripts
  // (Merge Goat's LOW on 14fa0e1a: a plain install floated Pi's own dependencies and ran their scripts before any check).
  pi: () => ({ label: 'Pi', dir: PI_DIR, main: PI_CLI, spec: `@earendil-works/pi-coding-agent@${PI_VERSION}`, lockfrom: fileURLToPath(new URL('../runtimes/pi/', import.meta.url)), integrity: { 'node_modules/@earendil-works/pi-coding-agent': PI_INTEGRITY } }),
};
/** Written into an adapter's folder before npm runs there and removed when it ends: left behind = its end was never seen. */
const UNFINISHED = '.installing';
/** Entry file there and no unfinished install (copies from before the mark have none, so they count as whole). */
const whole = (spec) => exists(spec.main) && !exists(path.join(spec.dir, UNFINISHED));
/** The adapter can be run: whole, and no install writing into it now. */
export const runtimeReady = (runtime) => !setups.has(runtime) && whole(SETUPS[runtime]());

/**
 * Install a runtime's adapter once. Only Codex has one: npm, into ~/.oasis/runtimes/codex-acp, the version pinned.
 * Calls while it runs share it. Resolves {ok, data:{path}} or {ok:false, error}.
 */
export function setupRuntime(runtime, log = () => {}) {
  const spec = SETUPS[runtime]?.();
  if (!spec) return Promise.resolve({ ok: false, error: `${runtime} has nothing to set up here: install it with its own installer` });
  const nodeToo = runtime === 'pi' && piNeedsOwnNode() && !exists(PI_NODE_BIN);
  // Before the file check: npm writes the entry file before the packages it needs, so mid-install it exists but crashes.
  if (setups.has(runtime)) return setups.get(runtime);
  if (whole(spec) && !nodeToo) return Promise.resolve({ ok: true, data: { path: spec.main, already: true } });
  if (runtime === 'codex') { setupError = null; sizeMemo = { at: 0, bytes: 0 }; } else { piSetupError = null; piSizeMemo = { at: 0, bytes: 0 }; }
  // Pi: its packages (when missing), then its own Node (when this machine's is too old).
  const packages = whole(spec) ? Promise.resolve({ ok: true, data: { path: spec.main } }) : installPackages(runtime, spec, log);
  const p = packages
    .then((r) => (r.ok && runtime === 'pi' ? ensurePiNode(log).then((n) => (n.ok ? r : n)) : r))
    .then((r) => { if (!r.ok && runtime === 'pi') piSetupError = r.error; cachedAt = 0; return r; })
    .finally(() => setups.delete(runtime));
  setups.set(runtime, p);
  return p;
}

/** Delete, with a few tries (Windows may hold a file for a moment). True when it is gone. */
function remove(p) {
  try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* the answer says */ }
  return !exists(p);
}

/** The Codex pin as an npm override, written only into a folder with no package.json (true when written). */
export function writeCodexOverride(dir) {
  const file = path.join(dir, 'package.json');
  if (exists(file)) return false;
  fs.writeFileSync(file, JSON.stringify({ name: 'oasis-codex-acp', private: true, overrides: { '@openai/codex': CODEX_VERSION } }, null, 2));
  return true;
}

// Codex upgrade (12 Dec): an install made before CODEX_VERSION keeps the Codex it has (0.172: no GPT-6.3 Astra). The newer one
// is installed NEXT TO it (codex-acp.next, the live folder never touched by npm: a failed or offline install removes only
// the staging folder), and swapped in by two renames only when NO process on the machine runs from the folder (13 Dec: the
// first version asked only this engine's own agents, and a second engine on the same PC renamed the folder under the live
// engine's 10 Codex agents, then blocked its own loop for 6.5 min deleting the old folder). So: only the main engine
// upgrades (index.js), the OS is asked for processes, and the old folder is deleted asynchronously, never while in use.
export const CODEX_NEXT_DIR = CODEX_ACP_DIR + '.next';
const codexOf = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', '@openai', 'codex', 'package.json'), 'utf8')).version || null; } catch { return null; } };
export const installedCodexVersion = (dir = CODEX_ACP_DIR) => codexOf(dir);
const nextEntry = (dir) => path.join(dir, 'node_modules', '@agentclientprotocol', 'codex-acp', 'dist', 'index.js');
const oldDirsOf = (live) => { try { const base = path.basename(live) + '.old'; return fs.readdirSync(path.dirname(live)).filter((n) => n === base || n.startsWith(base + '-')).map((n) => path.join(path.dirname(live), n)); } catch { return []; } };

/** Pids (not ours) of processes whose program or command line names this folder. Rejects when the machine cannot be asked. */
export function processesUsing(dir) {
  const full = path.resolve(dir);
  return new Promise((resolve, reject) => {
    const done = (err, out) => {
      if (err) return reject(err);
      resolve(String(out).split(/\r?\n/).map((l) => Number(l.trim().split(/\s+/)[0])).filter((n) => Number.isInteger(n) && n > 0 && n !== process.pid));
    };
    if (WIN) {
      const ps = '$a=$env:OASIS_CHK_A; $b=$env:OASIS_CHK_B; $o=[StringComparison]::OrdinalIgnoreCase; Get-CimInstance Win32_Process | Where-Object { $t = ([string]$_.ExecutablePath) + \' \' + ([string]$_.CommandLine); $t.IndexOf($a,$o) -ge 0 -or $t.IndexOf($b,$o) -ge 0 } | ForEach-Object { $_.ProcessId }';
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 30000, env: { ...process.env, OASIS_CHK_A: full, OASIS_CHK_B: full.replace(/\\/g, '/') } }, (err, out) => done(err, out));
    } else {
      execFile('ps', ['-axo', 'pid=,args='], { timeout: 30000, maxBuffer: 16e6 }, (err, out) => done(err, err ? '' : String(out).split('\n').filter((l) => l.includes(full)).join('\n')));
    }
  });
}

/** Swap the staged folder in (two renames, nothing deleted). {ok:true, swapped, old} or {ok:false, why}; live is whole or untouched after any answer. */
export function swapCodexUpgrade({ busy = () => /** @type {boolean} */ (false), log = () => {}, live = CODEX_ACP_DIR, next = CODEX_NEXT_DIR } = {}) {
  const old = live + '.old-' + Date.now();
  if (codexOf(next) !== CODEX_VERSION || !exists(nextEntry(next)) || exists(path.join(next, UNFINISHED))) return { ok: false, why: 'nothing staged' };
  if (busy()) return { ok: false, why: 'a Codex agent is running' };
  try { fs.renameSync(live, old); } catch (e) { return { ok: false, why: 'the live folder is in use (' + (e.code || e.message) + ')' }; }
  try { fs.renameSync(next, live); } catch (e) {
    try { fs.renameSync(old, live); } catch { /* both names still hold the folders; the next start puts it back */ }
    return { ok: false, why: 'could not move the new one in (' + (e.code || e.message) + ')' };
  }
  cachedAt = 0;
  log(`Codex for the Oasis upgraded to ${CODEX_VERSION} (new models such as GPT-6.3 Astra show up for Codex agents from their next start)`);
  return { ok: true, swapped: true, old };
}

/** Swap only when this engine has no Codex agent AND the OS shows no process running from the folder. */
async function swapWhenIdle({ busy, log }) {
  if (busy()) return { ok: false, why: 'a Codex agent is running' };
  let users;
  try { users = await processesUsing(CODEX_ACP_DIR); } catch (e) { return { ok: false, why: 'in use or unchecked (the machine could not be asked: ' + e.message + ')' }; }
  if (users.length) return { ok: false, why: `in use by ${users.length} process(es) on this machine` };
  const r = swapCodexUpgrade({ busy, log });
  if (r.ok) void cleanOldCodex(log);
  return r;
}

/** Delete earlier folders left by a swap: asynchronous, one at a time, and only a folder no process runs from. Never throws. */
export async function cleanOldCodex(log = () => {}, live = CODEX_ACP_DIR) {
  for (const dir of oldDirsOf(live)) {
    try {
      if ((await processesUsing(dir)).length) continue; // still in use: left for a later start
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch (e) { log(`Codex: an old folder stays for now (${e.code || e.message})`); }
  }
}

let upgrading = null;
const waitable = (r) => !r.ok && /Codex agent|in use/.test(r.why);
/**
 * At the main engine's start, before agents come back. Stage the newer Codex when the installed one is older, swap it in
 * when nothing runs from the folder; else try again every few minutes. Never throws, never leaves the install in use
 * broken: offline or a failed npm only logs one line. OASIS_SKIP_RUNTIME_UPGRADE=1 turns it off.
 */
export async function upgradeCodex({ busy = () => false, log = () => {}, retryMs = 5 * 60 * 1000 } = {}) {
  if (upgrading) return upgrading;
  if (process.env.OASIS_SKIP_RUNTIME_UPGRADE === '1') return { ok: false, why: 'switched off (OASIS_SKIP_RUNTIME_UPGRADE=1)' };
  if (process.env.OASIS_CODEX_BIN || setups.has('codex')) return { ok: false, why: 'not ours to upgrade' };
  // A swap whose rollback also failed leaves the good copy in an .old folder and no live folder: put it back before anything looks.
  if (!exists(CODEX_ACP_DIR)) {
    const back = oldDirsOf(CODEX_ACP_DIR).filter((d) => exists(nextEntry(d))).sort().pop();
    if (back) { try { fs.renameSync(back, CODEX_ACP_DIR); } catch { /* looked at again next start */ } }
  }
  void cleanOldCodex(log);
  const spec = SETUPS.codex();
  if (!whole(spec)) return { ok: false, why: 'not installed yet (a first install already gets the new one)' };
  const have = codexOf(CODEX_ACP_DIR);
  if (!have || compareVersions(have, CODEX_VERSION) >= 0) { fs.promises.rm(CODEX_NEXT_DIR, { recursive: true, force: true }).catch(() => {}); return { ok: true, current: have }; }
  const again = (r) => {
    if (!waitable(r)) return r;
    const t = setTimeout(async () => { const n = await swapWhenIdle({ busy, log }); if (waitable(n)) again(n); }, retryMs); t.unref?.();
    return r;
  };
  if (codexOf(CODEX_NEXT_DIR) === CODEX_VERSION && exists(nextEntry(CODEX_NEXT_DIR))) return again(await swapWhenIdle({ busy, log })); // staged earlier
  log(`Codex ${have} is installed; fetching ${CODEX_VERSION} next to it (the one in use keeps working)`);
  try { fs.rmSync(CODEX_NEXT_DIR, { recursive: true, force: true }); } catch { /* a stale staging folder: the install below reuses it */ }
  upgrading = installPackages('codex', { label: 'Codex', dir: CODEX_NEXT_DIR, main: nextEntry(CODEX_NEXT_DIR), spec: spec.spec, quiet: true }, log)
    .then(async (r) => {
      if (!r.ok) { log('Codex upgrade skipped, the install in use is kept: ' + String(r.error).split('. By hand')[0]); return { ok: false, why: 'download failed' }; }
      return again(await swapWhenIdle({ busy, log }));
    })
    .catch((e) => ({ ok: false, why: e.message }))
    .finally(() => { upgrading = null; });
  return upgrading;
}

/** npm into the runtime's folder (from our lockfile for Pi). */
function installPackages(runtime, spec, log) {
  return new Promise((resolve) => {
    fs.mkdirSync(spec.dir, { recursive: true });
    const npm = WIN ? 'npm.cmd' : 'npm';
    // Codex: the pinned Codex goes in as an npm override of the adapter's own range. An existing package.json is kept.
    if (runtime === 'codex') writeCodexOverride(spec.dir);
    if (spec.lockfrom) for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(spec.lockfrom, f), path.join(spec.dir, f));
    const args = spec.lockfrom
      ? ['ci', '--prefix', spec.dir, '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error']
      : ['install', '--prefix', spec.dir, spec.spec, '--no-audit', '--no-fund', '--loglevel=error'];
    log(`setting up ${spec.label} for the Oasis: npm ${args.join(' ')}`);
    const t0 = Date.now();
    const mark = path.join(spec.dir, UNFINISHED);
    // A mark from before: that install was cut off and may have left half-written packages, which npm would keep.
    if (exists(mark)) remove(path.join(spec.dir, 'node_modules'));
    fs.writeFileSync(mark, '');
    // The engine may run under pnpm: its npm_config_* / INIT_CWD would steer this npm (6 Dec); this install gets none.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(npm_|pnpm_|INIT_CWD$|PNPM_SCRIPT)/i.test(k)));
    // npm is a .cmd on Windows: it needs the shell; every argument here is fixed (the folder is the user's own home).
    const child = spawn(npm, WIN ? args.map((a) => (/\s/.test(a) ? `"${a}"` : a)) : args, { shell: WIN, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env });
    let err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    const timer = setTimeout(() => child.kill(), 15 * 60 * 1000);
    child.on('error', (e) => { err += e.message; });
    child.on('close', (code) => {
      clearTimeout(timer);
      cachedAt = 0;
      // Pinned by integrity: npm's lock in that folder must name exactly the hash we checked; else it is removed.
      const wrong = code === 0 && spec.integrity ? Object.entries(spec.integrity).find(([k, want]) => { try { return JSON.parse(fs.readFileSync(path.join(spec.dir, 'package-lock.json'), 'utf8')).packages?.[k]?.integrity !== want; } catch { return true; } }) : null;
      const done = !wrong && code === 0 && exists(spec.main);
      // npm has ended, so this install was not cut off, whatever it says. After a failure what it wrote goes first and
      // then the mark, so that a copy installed by hand afterwards (the error says how) is not taken for half-written.
      const unmarked = (done || remove(path.join(spec.dir, 'node_modules'))) && remove(mark);
      if (wrong) {
        piSetupError = `${spec.label} was not set up: ${wrong[0].replace('node_modules/', '')} did not match the integrity the Oasis pins (removed again)`;
        resolve({ ok: false, error: piSetupError });
      } else if (done && !unmarked) {
        const e = `${spec.label} was downloaded, but Windows would not let go of ${mark}: delete that file, then try again`;
        if (spec.quiet) { /* a background upgrade: the install in use is fine, its page shows no error */ } else if (runtime === 'codex') setupError = e; else piSetupError = e;
        resolve({ ok: false, error: e });
      } else if (done) { log(`${spec.label} for the Oasis is set up (${Math.round((Date.now() - t0) / 1000)} s)`); resolve({ ok: true, data: { path: spec.main } }); }
      else {
        // npm's first error lines say what went wrong (code, network); its last ones are boilerplate (proxy, log file).
        const why = err.split('\n').map((l) => l.replace(/^npm (error|ERR!)\s*/i, '').trim()).filter((l) => l && !/complete log|behind a proxy|npm help config|^see:/i.test(l)).slice(0, 2).join(' ');
        const e = `could not set up ${spec.label} for the Oasis (npm exit ${code}): ${why || 'no message'}. By hand: npm install --prefix "${spec.dir}" ${spec.spec}`;
        if (spec.quiet) { /* a background upgrade: the install in use is fine, its page shows no error */ } else if (runtime === 'codex') setupError = e; else piSetupError = e;
        resolve({ ok: false, error: e });
      }
    });
  });
}
