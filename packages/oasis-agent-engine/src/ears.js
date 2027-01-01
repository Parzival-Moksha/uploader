// Live dictation: the words appear while you talk. The page streams the mic (16 kHz, 16-bit mono, ~100 ms pieces) over
// ws://127.0.0.1:4530/listen; a small local Python helper (../ears/ears.py, the same one Tyler uses) runs Moonshine
// Medium Streaming on the CPU and sends back "partial" lines that can still change and a "final" line once you pause.
// The helper stays warm between dictations and is let go after 20 quiet minutes. Nothing leaves this computer.
//
//   page -> engine   binary frames: PCM16 LE      text: {"t":"stop"}
//   engine -> page   {"t":"status"|"ready"|"partial"|"final"|"stopped"|"error", ...}   (ears.py's own lines)
//
// Which Python and which model folder: OASIS_EARS_PYTHON / OASIS_EARS_MODELS, else the engine's own ears/.venv and
// ears/.cache, else Tyler's (C:/7f_Tyler, or OASIS_TYLER_DIR), which already has the helper's packages and the models.
// With none of them, the first press of the mic creates ears/.venv and installs ears/requirements.txt (about 50 MB).
import { saveSetting, setting } from './settings.js';
import { privatePython } from './voice-python.js';
import { UTF8_OUT } from './powershell.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { EventEmitter } from 'node:events';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const EARS_DIR = path.resolve(HERE, '..', 'ears');
const isWin = process.platform === 'win32';
const venvPython = (venv) => (isWin ? path.join(venv, 'Scripts', 'python.exe') : path.join(venv, 'bin', 'python'));
const OWN_VENV = path.join(EARS_DIR, '.venv');
const OWN_MODELS = path.join(EARS_DIR, '.cache');
// A folder that already has the helper set up (this machine's `tylerDir` setting); without one the engine builds its own.
const TYLER = setting('tylerDir');
const TYLER_PYTHON = TYLER ? venvPython(path.join(TYLER, 'Tyler', 'ears', '.venv')) : '';
const TYLER_MODELS = TYLER ? path.join(TYLER, 'studio', '.cache', 'ears') : '';
export const EARS_MODEL = process.env.OASIS_EARS_MODEL || 'moonshine-medium';
// The local models each use may pick (the owner, 1 Dec, docs/questions/2026-11-27_which-local-voice-model.md:
// 'parakeet v3 as option... I'll be able to choose between moonshine and parakeet. And for voice messages, we will
// allow whisper turbo on gpu'). The page sends its pick (Settings > Sound); anything else is the machine's default.
// 9 Dec: Cohere Transcribe 2 Nano takes Whisper Turbo's place for voice messages (the owner: "make it an option, and make
// it the default option in the menu, Settings, Sound, Voice Message ... Whisper Turbo can just basically go"). Whisper
// Turbo leaves the menu; its engine code stays one release as the silent fallback when Cohere fails (scribe.js), then goes.
export const TYPING_MODELS = ['moonshine-medium', 'parakeet-v3'];
export const MESSAGE_MODELS = ['moonshine-medium', 'parakeet-v3', 'cohere-nano'];
export const COHERE_MODEL = 'cohere-nano';
/** The GPU models (faster-whisper on the graphics card): they need the GPU add-on first. Only the fallback uses them now. */
export const GPU_MODELS = ['whisper-turbo'];
export function pickModel(asked, allowed, fallback = EARS_MODEL) {
  if (typeof asked === 'string' && allowed.includes(asked)) return asked;
  if (allowed.includes(fallback)) return fallback;
  return allowed.includes(EARS_MODEL) ? EARS_MODEL : allowed[0];
}
/**
 * This machine's model for voice messages when the page names none (nothing picked in Settings > Sound on that browser):
 * the earsMessageModel setting (OASIS_EARS_MESSAGE_MODEL), else what works from nothing (Moonshine). Per machine on
 * purpose (Anorak, 9 Dec): the owner's machine gets cohere-nano once its add-on is installed and it heard one of his real
 * messages right; a fresh install keeps Moonshine until Cohere setting itself up on a bare machine is tested.
 */
export function messageModelDefault(opts) {
  const chosen = setting('earsMessageModel', opts);
  return MESSAGE_MODELS.includes(chosen) ? chosen : pickModel(null, MESSAGE_MODELS);
}
const IDLE_MS = 20 * 60_000;
const SETUP_OK = path.join(OWN_VENV, 'oasis-ears.ok');
const MODEL_OK = path.join(OWN_MODELS, 'oasis-moonshine.ok');

export function earsPaths() {
  const python = process.env.OASIS_EARS_PYTHON
    || (fs.existsSync(SETUP_OK) && fs.existsSync(venvPython(OWN_VENV)) ? venvPython(OWN_VENV) : null)
    || (TYLER_PYTHON && fs.existsSync(TYLER_PYTHON) ? TYLER_PYTHON : null);
  const models = process.env.OASIS_EARS_MODELS
    || (fs.existsSync(OWN_MODELS) ? OWN_MODELS : null)
    || (TYLER_MODELS && fs.existsSync(TYLER_MODELS) ? TYLER_MODELS : OWN_MODELS);
  return { python, models, model: EARS_MODEL };
}

// --- first-use setup: our own Python folder ------------------------------------------------------------------------------
async function findSystemPython() {
  // Skip Store aliases entirely. Probing a WindowsApps stub can open a window.
  // A Mac without Apple's command-line tools has a /usr/bin/python3 stub that opens an install window: only real
  // Pythons there (Homebrew, python.org), and the plain python3 only when xcode-select says the tools are in place.
  const candidates = process.platform === 'darwin'
    ? [['/opt/homebrew/bin/python3', []], ['/usr/local/bin/python3', []], ['/Library/Frameworks/Python.framework/Versions/Current/bin/python3', []],
       ...(spawnSync('xcode-select', ['-p'], { stdio: 'ignore' }).status === 0 ? [['python3', []]] : [])]
    : [['py', ['-3']], ['python', []], ['python3', []]];
  for (const [name, pre] of candidates) {
    const cmd = isWin ? (process.env.PATH || '').split(path.delimiter)
      .filter(dir => path.isAbsolute(dir) && !/WindowsApps/i.test(dir))
      .map(dir => path.join(dir, name + '.exe')).find(file => fs.existsSync(file)) : name;
    if (!cmd) continue;
    try {
      const { stdout } = await promisify(execFile)(cmd, [...pre, '-c', 'import sys, venv, ensurepip; print(310 <= sys.version_info.major * 100 + sys.version_info.minor <= 313)'], { windowsHide: true, timeout: 5000 });
      if (stdout.trim() === 'True') return [cmd, pre];
    } catch { /* missing, incompatible, or unusable */ }
  }
  return null;
}

function run(cmd, args, status) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: EARS_DIR, windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } });
    let tail = '';
    const take = (d) => { tail = (tail + d).slice(-600); };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const tick = setInterval(() => status?.('Setting up the voice helper (one time, about a minute)…'), 8000);
    child.on('close', (code) => { clearInterval(tick); code === 0 ? resolve() : reject(new Error(`${path.basename(cmd)} failed (${code}): ${tail.trim().split('\n').pop()}`)); });
    child.on('error', (e) => { clearInterval(tick); reject(e); });
  });
}

let setupPromise = null;
let earsAskedAt = 0;
const EARS_ASK_MS = 10 * 60_000;
/** What the first press of the mic answers in the packaged Oasis. */
export const EARS_ASK = 'Press the mic again to install local voice. It downloads Python if needed, about 50 MB of packages and a speech model. Audio stays on this computer.';
export async function ensurePython(status, { asked = false } = {}) {
  const found = earsPaths().python;
  if (found) return found;
  // The packaged Oasis installs nothing unasked: the helper is a Python folder of about 50 MB plus a speech model
  // fetched on first use. The first press of the mic says so; a second press within ten minutes is the yes, and
  // it is remembered (this machine's settings, `earsInstall`). OASIS_EARS_INSTALL=1 says yes ahead, =0 never.
  // The owner's own Oasis (no edition set) sets itself up as before.
  if (process.env.OASIS_EARS_INSTALL === '0') throw new Error('Voice typing is switched off on this machine (OASIS_EARS_INSTALL=0).');
  if (!asked && process.env.OASIS_EDITION === 'slim' && process.env.OASIS_EARS_INSTALL !== '1' && setting('earsInstall') !== 'yes') {
    if (Date.now() - earsAskedAt > EARS_ASK_MS) {
      earsAskedAt = Date.now();
      throw new Error(EARS_ASK);
    }
    saveSetting('earsInstall', 'yes');
  }
  setupPromise ||= (async () => {
    const py = await findSystemPython();
    status?.('Setting up the voice helper (one time, about a minute)…');
    const makePrivate = async () => run(await privatePython(OWN_VENV, status), ['-m', 'venv', OWN_VENV], status);
    if (py) await run(py[0], [...py[1], '-m', 'venv', OWN_VENV], status).catch(makePrivate);
    else await makePrivate();
    await run(venvPython(OWN_VENV), ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', '-r', path.join(EARS_DIR, 'requirements.txt')], status);
    await run(venvPython(OWN_VENV), ['-c', 'import moonshine_voice, numpy, sherpa_onnx'], status);
    fs.writeFileSync(SETUP_OK, new Date().toISOString());
    return venvPython(OWN_VENV);
  })().finally(() => { setupPromise = null; });
  return setupPromise;
}

/**
 * Can the local helper run here at all? Its speech package (moonshine-voice 0.1.5) ships wheels for Windows, Linux and
 * Apple-silicon Macs on macOS 15 or newer only; anywhere else the page's browser recognition is the voice typing.
 */
export function earsPlatform(platform = process.platform, arch = process.arch, release = os.release()) {
  if (platform !== 'darwin') return { ok: true };
  if (arch !== 'arm64') return { ok: false, why: "The local voice-typing helper needs an Apple-silicon Mac (its speech package has no Intel build); your browser's recognition types instead." };
  if (Number(String(release).split('.')[0]) < 24) return { ok: false, why: "The local voice-typing helper needs macOS 15 or newer; your browser's recognition types instead." };
  return { ok: true };
}

/**
 * The helper's setup, from Settings' button (installEars) or by itself at a packaged engine's first start
 * (autoInstallEars): its Python packages (about 50 MB, 160 MB on disk), then the English speech model (about 260 MB,
 * fetched and checked by the speech package on the helper's first start). Asked again, it says how far it is.
 * state: idle, installing, ready, failed, off (OASIS_EARS_INSTALL=0), unsupported (earsPlatform). step: packages, model.
 */
let install = { state: 'idle', step: '', text: '', error: '', startedAt: 0, auto: false };
export function earsSetupState() {
  const where = earsPlatform();
  if (!where.ok) return { state: 'unsupported', error: where.why };
  if (process.env.OASIS_EARS_INSTALL === '0' && !earsPaths().python) return { state: 'off' };
  if (install.state === 'idle' && earsPaths().python && (helper?.ready || fs.existsSync(MODEL_OK))) return { state: 'ready' };
  return { ...install };
}

/** Local typing works at once, nothing to install or download first: what takes over when a cloud session does not open. */
export function localEarsReady() {
  const { python, models } = earsPaths();
  return Boolean(python) && earsPlatform().ok && (Boolean(helper?.ready) || models !== OWN_MODELS || fs.existsSync(MODEL_OK));
}

export function startEarsInstall(log, { auto = false } = {}) {
  const where = earsPlatform();
  if (!where.ok) return { state: 'unsupported', error: where.why };
  if (process.env.OASIS_EARS_INSTALL === '0') return { state: 'off', error: "Voice typing's local helper is switched off on this machine (OASIS_EARS_INSTALL=0)." };
  if (install.state === 'installing' || install.state === 'ready') return { ...install };
  saveSetting('earsInstall', 'yes'); // started by itself or from Settings: a press of the mic meanwhile is no question
  install = { state: 'installing', step: 'packages', text: 'Starting…', error: '', startedAt: Date.now(), auto };
  const failed = (e) => { install = { ...install, state: 'failed', text: '', error: e.message || String(e) }; log?.(`ears: setup ${auto ? '(by itself)' : 'from Settings'} failed: ${install.error}`); };
  (earsPaths().python ? Promise.resolve(earsPaths().python) : ensurePython((text) => { install.text = text; }, { asked: true }))
    .then((python) => {
      // The model: the helper fetches it on its first start (status lines "Downloading Moonshine (en): 40%").
      install.step = 'model';
      install.text = 'Loading the speech model…';
      const h = getHelper(python, earsPaths().models, log);
      sleepLater();
      const ready = () => {
        install = { ...install, state: 'ready', text: '' };
        if (h.model === 'moonshine-medium' && earsPaths().models === OWN_MODELS) {
          try { fs.writeFileSync(MODEL_OK, new Date().toISOString()); } catch { /* a read-only cache can still work */ }
        }
      };
      if (h.ready) { ready(); return; }
      const stopped = () => {
        h.off('msg', onMsg);
        failed(new Error('The voice model stopped before setup finished. Retry in Settings → Sound.'));
      };
      const onMsg = (m) => {
        if (m.t === 'status' && m.text) install.text = m.text;
        if (m.t !== 'ready' && m.t !== 'error') return;
        h.off('msg', onMsg);
        h.off('exit', stopped);
        if (m.t === 'error') return failed(new Error(m.text || 'the voice helper stopped'));
        ready();
        log?.(`ears: set up ${auto ? 'by itself' : 'from Settings'} in ${Math.round((Date.now() - install.startedAt) / 1000)} s`);
      };
      h.on('msg', onMsg);
      h.once('exit', stopped);
    })
    .catch(failed);
  return { ...install };
}

/**
 * A packaged engine's first start: voice typing is part of the Oasis (the owner, 2026-11-22: "talking is kind of the
 * point"), so with no ElevenLabs key the helper sets itself up in the background; the page's browser recognition types
 * until it is ready, and the mic switches over by itself. Not on the owner's own Oasis (no edition: as before), not
 * with OASIS_EARS_INSTALL=0, not where it cannot run, and only once it is missing (a set-up helper just stays cold).
 */
export function autoInstallEars(log, { hasKey = false } = {}) {
  if (process.env.OASIS_EDITION !== 'slim' || process.env.OASIS_EARS_INSTALL === '0' || hasKey) return null;
  if (!earsPlatform().ok) return null;
  const { python, models } = earsPaths();
  if (python && (python !== venvPython(OWN_VENV) || models !== OWN_MODELS || EARS_MODEL !== 'moonshine-medium' || fs.existsSync(MODEL_OK))) return null;
  log?.('ears: setting itself up in the background (packages about 50 MB, speech model about 260 MB)');
  return startEarsInstall(log, { auto: true });
}

// --- the helper: one model, kept warm ----------------------------------------------------------------------------------
class Helper extends EventEmitter {
  constructor(python, models, log, model = EARS_MODEL) {
    super();
    this.setMaxListeners(50);
    this.model = model;
    this.ready = false;
    this.dead = false;
    this.err = [];
    const threads = String(Math.max(2, Math.min(4, Math.floor((os.availableParallelism?.() || os.cpus().length) / 4))));
    this.child = spawn(python, [path.join(EARS_DIR, 'ears.py'), '--model', model, '--models-dir', models, '--threads', threads], {
      cwd: EARS_DIR,
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', EARS_CUDA_DIRS: cudaDirs().join(path.delimiter) },
    });
    log?.(`ears: ${model} starting (pid ${this.child.pid})`);
    this.child.stdin.on('error', () => {});
    readline.createInterface({ input: this.child.stdout }).on('line', (line) => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'ready') { this.ready = true; log?.(`ears: ready in ${m.load_s}s`); }
      this.emit('msg', m);
    });
    readline.createInterface({ input: this.child.stderr }).on('line', (l) => {
      this.err.push(l);
      if (this.err.length > 20) this.err.shift();
    });
    const gone = (code) => {
      if (this.dead) return;
      this.dead = true;
      const why = this.err.filter((l) => /Error|error|Traceback|No module/.test(l)).slice(-1)[0] || this.err.slice(-1)[0] || '';
      if (!this.quitting) this.emit('msg', { t: 'error', text: `The voice helper stopped (${code ?? '?'})${why ? `: ${why.slice(0, 200)}` : ''}` });
      this.emit('exit');
    };
    this.child.on('close', gone);
    this.child.on('error', (e) => gone(e.message));
  }
  send(obj) {
    if (!this.dead) this.child.stdin.write(`${JSON.stringify(obj)}\n`);
  }
  kill() {
    if (this.dead) return;
    this.quitting = true;
    this.send({ t: 'quit' });
    const child = this.child;
    setTimeout(() => { if (!this.dead) try { child.kill(); } catch { /* gone */ } }, 1500);
  }
}

let helper = null;
let idleTimer = null;
let session = null;
let sids = 0;

function getHelper(python, models, log, model = EARS_MODEL) {
  clearTimeout(idleTimer);
  if (helper && !helper.dead && helper.model === model) return helper;
  // Another model asked for (the page's pick changed): the warm one goes, the asked one starts.
  if (helper && !helper.dead) helper.kill();
  helper = new Helper(python, models, log, model);
  return helper;
}

// --- the GPU add-on (Whisper on the graphics card), as Tyler's lib/ears.mjs does it -----------------------------------
// NVIDIA's CUDA libraries are big (about 1.2 GB): a copy already on this PC is used when there is one (OASIS_EARS_CUDA,
// or the brain folder's torch); else they come with the add-on. Installed once, when a GPU model is first picked.
function cudaDirs() {
  const dirs = [];
  const own = (process.env.OASIS_EARS_CUDA || '').split(path.delimiter).filter(Boolean);
  for (const d of own) if (fs.existsSync(d)) dirs.push(d);
  const brain = setting('brainDir');
  const torch = brain ? path.join(brain, 'venv', 'Lib', 'site-packages', 'torch', 'lib') : '';
  if (torch && ['cublas64_12.dll', 'cudnn64_9.dll'].every((f) => fs.existsSync(path.join(torch, f)))) dirs.push(torch);
  return dirs;
}
const gpuOkFile = (python) => path.join(path.dirname(path.dirname(python)), 'oasis-ears-gpu.ok');
const gpuAddon = { state: 'idle', text: '' };
/** The GPU add-on: installed (ready), being installed, failed, or not yet (idle); no Python yet: unavailable. */
export function gpuAddonState() {
  const { python } = earsPaths();
  if (!python) return { state: 'unavailable', text: 'The voice helper is not set up yet: turn on local voice typing first.' };
  if (fs.existsSync(gpuOkFile(python))) return { state: 'ready', text: '' };
  return { ...gpuAddon };
}
/** Install the GPU add-on in the background (the owner picked Whisper on the graphics card); its progress in gpuAddonState. */
export function startGpuAddonInstall(log) {
  const { python } = earsPaths();
  if (!python || gpuAddon.state === 'installing' || fs.existsSync(gpuOkFile(python))) return gpuAddonState();
  gpuAddon.state = 'installing';
  // NVIDIA's CUDA 12 and cuDNN 9 libraries, pinned (Merge Goat, 2 Dec), unless a copy is already on this PC.
  const cuda = cudaDirs().length ? [] : ['nvidia-cublas-cu12==12.9.2.10', 'nvidia-cudnn-cu12==9.28.1.4'];
  gpuAddon.text = `Installing the graphics-card add-on, one time (${cuda.length ? 'about 1.3 GB' : 'about 60 MB'})…`;
  log?.(`ears: ${gpuAddon.text}`);
  const pip = (args) => new Promise((resolve, reject) => {
    const child = spawn(python, ['-m', 'pip', 'install', '--disable-pip-version-check', ...args], { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' } });
    readline.createInterface({ input: child.stdout }).on('line', (l) => { if (/^(Collecting|Downloading|Installing)/.test(l)) gpuAddon.text = l.slice(0, 90); });
    child.stderr.on('data', () => {});
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`pip exit ${code}`))));
  });
  (async () => {
    await pip(['-r', path.join(EARS_DIR, 'requirements-gpu.txt'), ...cuda]);
    await pip(['--no-deps', 'faster-whisper==1.2.1']);
    fs.writeFileSync(gpuOkFile(python), `${new Date().toISOString()}
`);
    gpuAddon.state = 'ready';
    gpuAddon.text = '';
    log?.('ears: the graphics-card add-on is installed');
  })().catch((e) => {
    gpuAddon.state = 'failed';
    gpuAddon.text = `The graphics-card add-on did not install (${e.message}). Press again to retry.`;
    log?.(`ears: ${gpuAddon.text}`);
  });
  return gpuAddonState();
}
export { cudaDirs as earsCudaDirs };

// --- the Cohere Nano add-on (voice messages; the graphics card, else the processor) ----------------------------------
// What Cohere Transcribe 2 Nano needs beside the helper's own packages, installed into the same Python folder when it is
// picked (never with the package, never by a page load): torch, transformers from one pinned commit of its main branch
// (the model's code is not in a release yet), and the weights from CohereLabs' own page, checked file by file (ears.py
// COHERE_FILES). On the graphics card by default where there is an NVIDIA one (the owner, 9 Dec evening: "100 fps in the
// Oasis is plenty"), so torch comes in its CUDA build; on the processor elsewhere, or where the machine says so with the
// cohereDevice setting (OASIS_COHERE_DEVICE=cpu). ears.py itself falls back to the processor when the card fails.
// requirements-cohere.txt says what each step is.
export const COHERE_TRANSFORMERS = 'https://github.com/huggingface/transformers/archive/f6f0f123666437a22fc8dee9c9bec7a81d07c809.zip';
const COHERE_TORCH = {
  cpu: ['torch==2.9.0', '--index-url', 'https://download.pytorch.org/whl/cpu'],
  cuda: ['torch==2.9.0+cu126', '--index-url', 'https://download.pytorch.org/whl/cu126'],
};
/** What the user sees before the add-on starts, as measured on this PC on 9 Dec (torch, its packages, the 0.9 GB model). */
export const COHERE_SIZE = { cpu: 'about 1.1 GB', cuda: 'about 3.5 GB' };
let nvidiaSeen = null;
/** An NVIDIA card this machine's driver answers for (nvidia-smi). Never on a Mac. Asked once. */
export function hasNvidia() {
  if (nvidiaSeen === null) {
    if (process.platform === 'darwin') nvidiaSeen = false;
    else {
      const r = spawnSync('nvidia-smi', ['-L'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
      nvidiaSeen = r.status === 0 && /GPU \d/.test(String(r.stdout));
    }
  }
  return nvidiaSeen;
}
/** Where Cohere runs: the cohereDevice setting (cpu or cuda), else the graphics card when there is an NVIDIA one. */
export function cohereDevice({ nvidia = hasNvidia, ...opts } = {}) {
  const asked = setting('cohereDevice', opts).toLowerCase();
  if (asked === 'cpu' || asked === 'cuda') return asked;
  return nvidia() ? 'cuda' : 'cpu';
}
// --- the headset: Cohere on the processor while he is in VR ----------------------------------------------------------
// Anorak, 9 Dec: while the headset streams over Link the frame rate is 30 to 60 rather than 150, so a voice message is
// heard on the processor then. The signal is the heavy-job wrapper's own (C:/7m_sysadmin/scripts/heavy-job.ps1,
// VrHoldWaits): the headset watch (vr-hold-watch.ps1) puts a VR hold on the heavy line at the first Link frame and lifts
// it with its lift file. Read here exactly as the wrapper reads it, and only read: nothing in .locks is ever written.
const VR_HOLD = /^HOLD: the owner is in VR/;
const vrLockDir = () => process.env.HEAVY_JOB_LOCKDIR || (isWin ? 'C:/oasis-scratch/.locks' : '');
function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
/** The hold was lifted: its wrapper's -LiftFile (from its command line) exists. */
function liftFileThere(pid) {
  const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `${UTF8_OUT}(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}" -ErrorAction SilentlyContinue).CommandLine`], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
  const m = /-LiftFile\s+"?([^"\s]+)/.exec(String(r.stdout || ''));
  return Boolean(m && fs.existsSync(m[1]));
}
/**
 * He is in VR as the heavy line sees it: a live VR hold (first line 'HOLD: the owner is in VR', its wrapper's pid after
 * the last '-' of the ticket's name still running, its lift file not there), in the queue or holding the lock
 * (heavy.lock.json). The headset watch's own hold ('(headset watch)' in its name) counts once the watch confirmed him in
 * VR (.locks/VR_CONFIRMED, rewritten every tick, trusted under 90 s old); a hold raised by hand counts at once.
 * The wrapper's other rule there (a waiting job of his lets the line move) is about the line, not the headset: not here.
 */
export function headsetStreaming({ lockDir = vrLockDir(), alive = pidAlive, lifted = liftFileThere, now = Date.now() } = {}) {
  if (!lockDir) return false;
  const confirmed = (name) => {
    if (!/\(headset watch\)/.test(name)) return true;
    try { return now - fs.statSync(path.join(lockDir, 'VR_CONFIRMED')).mtimeMs < 90_000; } catch { return false; }
  };
  const holds = (name, pid) => VR_HOLD.test(name) && Number.isInteger(pid) && pid > 0 && alive(pid) && confirmed(name) && !lifted(pid);
  try {
    const j = JSON.parse(fs.readFileSync(path.join(lockDir, 'heavy.lock.json'), 'utf8'));
    if (holds(String(j?.name || ''), Number(j?.pid))) return true;
  } catch { /* no lock, or not readable: the queue decides */ }
  let names = [];
  try { names = fs.readdirSync(path.join(lockDir, 'queue')); } catch { return false; }
  for (const name of names) {
    let first = '';
    try { first = fs.readFileSync(path.join(lockDir, 'queue', name), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0]; } catch { continue; }
    if (holds(first, Number(name.split('-').pop()))) return true;
  }
  return false;
}
/** Threads on the processor: 4 to 6 (17x real time with 6 on the owner's i7), never more than a third of the machine. */
export function cohereThreads(cpus = os.availableParallelism?.() || os.cpus().length) {
  return Math.max(2, Math.min(6, Math.floor(cpus / 3)));
}
const cohereOkFile = (python) => path.join(path.dirname(path.dirname(python)), 'oasis-ears-cohere.ok');
function cohereMarker(python) {
  try { return JSON.parse(fs.readFileSync(cohereOkFile(python), 'utf8')); } catch { return null; }
}
/** Installed at all (on whichever device): what scribe.js asks before it tries Cohere. */
export function cohereInstalled() {
  const { python } = earsPaths();
  return Boolean(python && cohereMarker(python));
}
/** Installed for the processor only (its torch has no CUDA): asking for the card would only end up there anyway. */
export function cohereCpuOnly() {
  const { python } = earsPaths();
  return Boolean(python && cohereMarker(python)?.device === 'cpu');
}
const cohereAddon = { state: 'idle', text: '' };
/** The Cohere add-on: installed for this machine's device (ready), being installed, failed, or not yet (idle). */
export function cohereAddonState() {
  const { python } = earsPaths();
  const device = cohereDevice();
  if (!python) return { state: 'unavailable', text: 'The voice helper is not set up yet: turn on local voice typing first.', device };
  if (cohereAddon.state === 'installing' || cohereAddon.state === 'failed') return { ...cohereAddon, device };
  const marker = cohereMarker(python);
  if (marker && (marker.device || 'cpu') === device) return { state: 'ready', text: '', device };
  if (marker && device === 'cuda') return { state: 'idle', text: 'Cohere Nano runs on the processor here; the graphics card needs its own torch (about 2.5 GB more, once).', device };
  if (marker) return { state: 'ready', text: '', device }; // the CUDA build runs on the processor too
  return { state: 'idle', text: `Cohere Nano needs a one-time download (${COHERE_SIZE[device]}): its packages and the model.`, device };
}
/** Install the Cohere add-on in the background (Cohere Nano was picked); its progress in cohereAddonState. */
export function startCohereAddonInstall(log) {
  const { python, models } = earsPaths();
  const now = cohereAddonState();
  if (!python || now.state === 'installing' || now.state === 'ready') return now;
  const device = cohereDevice();
  const t0 = Date.now();
  cohereAddon.state = 'installing';
  cohereAddon.text = `Installing Cohere Nano, one time (${COHERE_SIZE[device]})…`;
  log?.(`ears: ${cohereAddon.text}`);
  const step = (args, what) => new Promise((resolve, reject) => {
    const child = spawn(python, args, { cwd: EARS_DIR, windowsHide: true, env: { ...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' } });
    lower(child);
    let tail = '';
    child.stderr.on('data', (d) => { tail = (tail + d).slice(-400); });
    readline.createInterface({ input: child.stdout }).on('line', (l) => {
      if (/^(Collecting|Downloading|Installing)/.test(l)) cohereAddon.text = l.slice(0, 90);
      if (!l.startsWith('{')) return;
      try {
        const m = JSON.parse(l);
        if (m.t === 'status' && m.text) cohereAddon.text = m.text;
        if (m.t === 'error') tail = m.text || tail;
      } catch { /* not a status line */ }
    });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${what} failed (${code})${tail.trim() ? `: ${tail.trim().split('\n').pop().slice(0, 160)}` : ''}`))));
  });
  const pip = (args, what) => step(['-m', 'pip', 'install', '--disable-pip-version-check', ...args], what);
  (async () => {
    const v = spawnSync(python, ['-c', 'import sys; print(sys.version_info[0] * 100 + sys.version_info[1])'], { encoding: 'utf8', windowsHide: true });
    const ver = Number(String(v.stdout).trim());
    if (!(ver >= 311)) throw new Error(`Cohere Nano needs Python 3.11 or newer; the voice helper's Python is ${ver ? `${Math.floor(ver / 100)}.${ver % 100}` : 'unknown'}`);
    await pip(COHERE_TORCH[device], 'torch');
    await pip(['-r', path.join(EARS_DIR, 'requirements-cohere.txt')], 'its packages');
    await pip(['--no-deps', COHERE_TRANSFORMERS], 'transformers');
    // The weights (0.9 GB, checked) and one load: proves the packages and the model work together before it is offered
    cohereAddon.text = 'Downloading Cohere Nano (0.9 GB)…';
    await step([path.join(EARS_DIR, 'ears.py'), '--download', COHERE_MODEL, '--models-dir', models, '--threads', '2'], 'the model');
    fs.writeFileSync(cohereOkFile(python), `${JSON.stringify({ at: new Date().toISOString(), device, transformers: COHERE_TRANSFORMERS })}\n`);
    cohereAddon.state = 'idle';
    cohereAddon.text = '';
    log?.(`ears: Cohere Nano is installed (${device}) in ${Math.round((Date.now() - t0) / 1000)} s`);
  })().catch((e) => {
    cohereAddon.state = 'failed';
    cohereAddon.text = `Cohere Nano did not install (${e.message}). Press again to retry.`;
    log?.(`ears: ${cohereAddon.text}`);
  });
  return cohereAddonState();
}
const lower = (child) => { try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* normal then */ } };

function sleepLater() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!session) helper?.kill(); }, IDLE_MS);
  idleTimer.unref?.();
}

/** Load the model ahead of the first press, so the first words come fast. Never installs or downloads. */
export function warmEars(log, asked) {
  const { python, models } = earsPaths();
  if (!python || session) return { warming: false, ready: Boolean(helper?.ready) };
  const model = pickModel(asked, TYPING_MODELS);
  const h = getHelper(python, models, log, model);
  sleepLater();
  return { warming: !h.ready, ready: h.ready, model };
}

export function earsStatus() {
  const { python, models } = earsPaths();
  return { model: helper && !helper.dead ? helper.model : EARS_MODEL, python: python || null, models, warm: Boolean(helper && !helper.dead && helper.ready), loading: Boolean(helper && !helper.dead && !helper.ready), gpu: gpuAddonState().state, cohere: cohereAddonState().state, messageModel: messageModelDefault() };
}

export function stopEars() {
  helper?.kill();
}

/** One dictation per WebSocket; a new one ends the one before (one microphone at a time). */
export async function listen(ws, url, log) {
  const lang = (url.searchParams.get('lang') || 'en').slice(0, 8);
  const sid = ++sids;
  const json = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  session?.end('Another microphone took over.');
  let stopped = false;
  let attached = null;
  const me = {
    end(why) {
      if (why) json({ t: 'error', text: why });
      ws.close();
    },
  };
  session = me;
  const pending = [];
  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      const b = Buffer.isBuffer(data) ? data : Buffer.concat(data);
      if (attached) attached.send({ t: 'audio', pcm: b.toString('base64') });
      else if (pending.length < 600) pending.push(b); // ~60 s while the helper wakes up
      return;
    }
    let m = {};
    try { m = JSON.parse(String(data)); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'stop' && !stopped) {
      stopped = true;
      if (attached) attached.send({ t: 'stop' });
      else ws.close();
    }
  });
  const relay = (m) => {
    if (m.sid != null && m.sid !== sid) return;
    json(m);
    if (m.t === 'stopped') setTimeout(() => ws.close(), 50);
  };
  const gone = () => setTimeout(() => ws.close(), 100);
  ws.on('close', () => {
    if (attached && !stopped) attached.send({ t: 'stop' });
    stopped = true;
    if (session === me) session = null;
    setTimeout(() => {
      attached?.off('msg', relay);
      attached?.off('exit', gone);
    }, 5000);
    sleepLater();
  });

  let python;
  try {
    python = await ensurePython((text) => json({ t: 'status', text }));
  } catch (e) {
    return me.end(e.message === EARS_ASK ? e.message : `Setting up the voice helper failed: ${e.message}`);
  }
  if (ws.readyState !== 1) return;
  const { models } = earsPaths();
  // The page's pick for voice typing (Settings > Sound: Moonshine or Parakeet v3), else the machine's default.
  const model = pickModel(url.searchParams.get('model'), TYPING_MODELS);
  const h = getHelper(python, models, log, model);
  attached = h;
  h.on('msg', relay);
  h.once('exit', gone);
  if (h.ready) json({ t: 'ready', model, warm: true });
  else json({ t: 'status', text: model === 'parakeet-v3' ? 'Waking up Parakeet…' : 'Waking up Moonshine…' });
  h.send({ t: 'start', sid, lang });
  for (const b of pending.splice(0)) h.send({ t: 'audio', pcm: b.toString('base64') });
  if (stopped) h.send({ t: 'stop' });
}
