// Voice messages from the Oasis, and the sound of voice typing.
// A recorded voice message is transcribed in the cloud (ElevenLabs Scribe, the same request the Telegram module makes
// for voice notes: scribe_v2, no audio-event tags, the village's names as key terms; the key is never logged or sent to
// the page) or on this computer (the owner, 27 Nov: "voice typing ... local or cloud, and also the voice messages,
// separately"; "Moonshine Medium ... could we use the same thing for voice messages?"): the same Moonshine Medium helper
// voice typing runs (ears.py), fed the whole recording; nothing leaves the PC. The model loads when he starts recording
// and stays for ten minutes after the last message (warm-ears.js).
// His voice is kept where nothing cleans it away (it was in the Windows temp folder): <voiceDir>/messages for voice
// messages and <voiceDir>/typing for what he voice-typed (the owner: "whenever I voice type ... I want it to be recorded
// and saved together with its text"), each recording with a .json beside it: which agent, when, the words. voiceDir is a
// machine setting (OASIS_VOICE_DIR), else ~/oasis-voice: outside every repository, so no commit can take it.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { readScribeKey } from './telegram.js';
import { registerAttachment } from './files.js';
import { openProgram } from './open-program.js';
import { COHERE_MODEL, GPU_MODELS, MESSAGE_MODELS, cohereAddonState, cohereCpuOnly, cohereDevice, cohereInstalled, cohereThreads, earsCudaDirs, earsPaths, gpuAddonState, headsetStreaming, messageModelDefault, pickModel, startCohereAddonInstall } from './ears.js';
import { createMessageEars } from './warm-ears.js';
import { setting } from './settings.js';

const SCRIBE_API = 'https://api.elevenlabs.io/v1/speech-to-text';
// Long voice messages are fine: Scribe takes long files. At the page's 32 kbit/s that is about 4 hours, and as base64
// it still fits the engine socket's 100 MiB message limit.
export const VOICE_MAX_BYTES = 70 * 1024 * 1024;

/** Where his voice is kept (created when first used). */
export function voiceDir(kind = 'messages') {
  const root = setting('voiceDir') || path.join(os.homedir(), 'oasis-voice');
  return path.join(root, kind);
}

const EXT = { 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav' };

export function voiceExtension(mime) {
  return EXT[String(mime || '').split(';')[0].trim().toLowerCase()] || '.webm';
}

export async function scribeTranscribe({ audio, name, mime, key, keyterms = [], api = process.env.OASIS_SCRIBE_API || SCRIBE_API, timeoutMs = 120_000 }) {
  const form = new FormData();
  form.append('model_id', 'scribe_v2');
  form.append('tag_audio_events', 'false');
  for (const t of [...new Set(keyterms)].filter((t) => t && t.length <= 40).slice(0, 40)) form.append('keyterms', t);
  form.append('file', new Blob([audio], { type: String(mime || 'audio/webm').split(';')[0] }), name);
  const res = await fetch(api, { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: AbortSignal.timeout(timeoutMs) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Scribe ${res.status}: ${String(data?.detail?.message || data?.detail || '').slice(0, 160)}`);
  return String(data.text || '').trim();
}

const EARS_PY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'ears', 'ears.py');

function ffmpegPath() {
  try { return createRequire(import.meta.url)('ffmpeg-static'); } catch { return 'ffmpeg'; }
}

const lower = (child) => { try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* normal then */ } };

/**
 * Who hears a voice message when the page names nobody (nothing picked on that browser in Settings > Sound): the
 * voiceMessagesEngine setting (OASIS_VOICE_MESSAGES_ENGINE) 'local', else the cloud as before. The owner's machine says
 * local (his words, 9 Dec evening: he should never have to flip that switch); a fresh install keeps the cloud.
 */
export function messageEngineDefault(opts) {
  return setting('voiceMessagesEngine', opts).toLowerCase() === 'local' ? 'local' : 'elevenlabs';
}

/** Local or cloud for one voice message: the page's own pick when it sent one, else this machine's default. */
export function messageIsLocal(transcriber, opts) {
  if (transcriber === 'local' || transcriber === 'elevenlabs') return transcriber === 'local';
  return messageEngineDefault(opts) === 'local';
}

/** The names a voice message's note gives the local models. */
export const LOCAL_MODEL_NAMES = { 'moonshine-medium': 'Moonshine Medium', 'parakeet-v3': 'Parakeet v3', 'cohere-nano': 'Cohere Nano', 'whisper-turbo': 'Whisper Turbo' };

/** Who hears a message when Cohere Nano cannot (one release, then Whisper's code goes): Whisper Turbo where its
 *  graphics-card add-on is installed, else Parakeet v3, which works from nothing on the processor. */
export function cohereFallback() {
  return gpuAddonState().state === 'ready' ? 'whisper-turbo' : 'parakeet-v3';
}

/**
 * A whole recording on this computer: the page's pick for voice messages (Settings > Sound: Moonshine, Parakeet v3 or
 * Cohere Nano), else this machine's default (ears.js messageModelDefault). Cohere Nano that is not installed, or fails,
 * hands the recording silently to cohereFallback() and says so in the engine's log (Anorak, 9 Dec).
 * audio: the recording's bytes, to find what was already heard while he talked. Resolves { text, audioS, seconds, model, fellBack }.
 */
export async function localTranscribe(file, { timeoutMs = 3_600_000, model: asked, audio = null, log } = {}) {
  const model = pickModel(asked, MESSAGE_MODELS, messageModelDefault());
  if (model !== COHERE_MODEL) return { ...(await hear(file, model, { timeoutMs, log })), model, fellBack: null };
  let why = '';
  if (!cohereInstalled()) {
    why = 'its add-on is not installed';
    // Picked (on the page, or as this machine's default) but not here yet: it installs itself now, for the next message
    if (cohereAddonState().state === 'idle') { startCohereAddonInstall(log); why += '; installing it now'; }
  }
  if (!why) {
    try {
      return { ...(await hear(file, model, { timeoutMs, audio, log })), model, fellBack: null };
    } catch (e) {
      why = e.message;
    }
  }
  const instead = cohereFallback();
  log?.(`voice message: Cohere Nano could not hear it (${String(why).slice(0, 200)}); ${LOCAL_MODEL_NAMES[instead]} heard it instead`);
  return { ...(await hear(file, instead, { timeoutMs, keepWarm: false, log })), model: instead, fellBack: `Cohere Nano: ${String(why).slice(0, 200)}` };
}

/** ears.py for one spec of the message ears (warm-ears.js); it says its own pid, for its priority. */
function spawnHelper({ model, device, threads, python, models }) {
  return spawn(python, [EARS_PY, '--model', model, '--models-dir', models, '--threads', String(threads)], { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1', MOONSHINE_ORT_SINGLE_THREAD: '1', EARS_CUDA_DIRS: earsCudaDirs().join(path.delimiter), EARS_COHERE_DEVICE: device, EARS_TELL_PID: '1' } });
}

/** A recording as 16 kHz mono PCM, through ffmpeg. */
const decoder = (file) => (level) => {
  const ff = spawn(ffmpegPath(), ['-loglevel', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  ff.on('error', () => { /* no sound comes out: no words */ });
  if (level !== 'normal') lower(ff);
  return { pcm: ff.stdout, stop: () => { try { ff.kill(); } catch { /* done */ } } };
};

/** The same for a recording that is still being made: its pieces go in as they come. */
function openDecoder() {
  const ff = spawn(ffmpegPath(), ['-loglevel', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  // Did it get through all of it? One that broke off gives the beginning only, and those words must not pass for the message.
  const whole = new Promise((resolve) => { ff.on('error', () => resolve(false)); ff.on('close', (code) => resolve(code === 0)); });
  ff.stdin.on('error', () => { /* it is gone */ });
  lower(ff);
  return {
    pcm: ff.stdout,
    whole,
    write: (data) => { try { ff.stdin.write(data); } catch { /* gone */ } },
    end: () => { try { ff.stdin.end(); } catch { /* gone */ } },
    stop: () => { try { ff.kill(); } catch { /* done */ } },
  };
}

const messageEars = createMessageEars({ spawnHelper, inHeadset: headsetStreaming });
/** The engine is stopping: the loaded model goes too. */
export function stopMessageEars() { messageEars.stop(); }

/** Which helper hears messages with this model: Cohere on the graphics card where it can (the processor while the
 *  headset streams, and where its install has no CUDA), the others on one thread. */
function helperSpec(model, { headset = false } = {}) {
  const { python, models } = earsPaths();
  if (!python) throw new Error('Local transcription needs the voice helper: press the microphone on a text field once to install it.');
  if (GPU_MODELS.includes(model) && gpuAddonState().state !== 'ready') throw new Error('Whisper Turbo needs its graphics-card add-on.');
  if (model !== COHERE_MODEL) return { model, device: 'cpu', threads: 1, python, models };
  return { model, device: headset || cohereCpuOnly() ? 'cpu' : cohereDevice(), threads: cohereThreads(), python, models };
}

/**
 * He started recording a voice message that this computer will hear: its model loads while he talks (the owner, 22 Dec:
 * nothing happened for 20 to 30 seconds after he pressed send). Said again every few minutes while he records. Nothing
 * is ever installed or downloaded from here, and it never throws. -> { warming, ready, early }; early: send the pieces too
 * (earlyVoicePiece), this machine hears them while he talks.
 */
export function warmMessageEars({ model: asked, log } = {}) {
  try {
    const model = pickModel(asked, MESSAGE_MODELS, messageModelDefault());
    if (model === COHERE_MODEL && !cohereInstalled()) return { warming: false, ready: false };
    const headset = headsetStreaming();
    const spec = helperSpec(model, { headset });
    if (!fs.existsSync(spec.python)) return { warming: false, ready: false };
    return { ...messageEars.prepare(spec, { headset: spec.device === 'cuda' ? { ...spec, device: 'cpu' } : null, log }), early: spec.device === 'cuda' };
  } catch { return { warming: false, ready: false }; }
}

/**
 * A second of the recording he is making, heard on the graphics card while he talks (a minute of talk is about two
 * seconds of listening, so a long message had all of them after he pressed send). On the processor it stays one go at
 * the end. cancelled: he threw it away. -> { early }: false, and the page need not send the rest.
 */
export function earlyVoicePiece({ take, seq, data, cancelled = false, model: asked } = {}) {
  if (typeof take !== 'string' || !take) return { early: false };
  if (cancelled) { messageEars.earlyCancel(take); return { early: false }; }
  try {
    const model = pickModel(asked, MESSAGE_MODELS, messageModelDefault());
    const piece = Buffer.from(String(data || ''), 'base64');
    if (model !== COHERE_MODEL || !cohereInstalled() || !Number.isInteger(seq) || !piece.length) return { early: false };
    // Is the headset on? Asked at the first piece; after that the message ears look themselves.
    const spec = helperSpec(model, { headset: seq === 0 && headsetStreaming() });
    if (spec.device !== 'cuda') return { early: false };
    return { early: messageEars.earlyPiece(spec, { take, seq, data: piece, open: openDecoder }) };
  } catch { return { early: false }; }
}

/**
 * One recording through one model of the helper: ffmpeg turns it into 16 kHz mono PCM, the message ears (warm-ears.js;
 * not the live ones: dictation goes on undisturbed) hear it, the settled lines are the text. At normal priority, since
 * he is waiting for his own words, but below normal in the headset, whose picture must not stutter.
 * Resolves { text, audioS, seconds }.
 */
async function hear(file, model, { timeoutMs, keepWarm = true, audio = null, log = null }) {
  const headset = headsetStreaming();
  const spec = helperSpec(model, { headset });
  const t0 = Date.now();
  const level = headset ? 'below' : 'normal';
  const took = () => Math.round((Date.now() - t0) / 100) / 10;
  const early = await messageEars.takeover(spec, audio, { timeoutMs, level });
  if (early) {
    log?.(`voice message: ${Math.round(early.audioS || 0)} s heard by ${LOCAL_MODEL_NAMES[model] || model} while he talked, the end in ${took()} s`);
    return { text: early.text, audioS: early.audioS, seconds: took() };
  }
  const { text, audioS, waitedMs } = await messageEars.hear(spec, decoder(file), { timeoutMs, level, keepWarm, log });
  const seconds = took();
  log?.(`voice message: ${Math.round(audioS || 0)} s heard in ${seconds} s by ${LOCAL_MODEL_NAMES[model] || model} (${waitedMs < 100 ? 'its model was loaded' : `${(waitedMs / 1000).toFixed(1)} s of it waiting for the model`})`);
  return { text, audioS, seconds };
}

function keep(kind, audio, type) {
  const dir = voiceDir(kind);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${new Date().toISOString().slice(0, 10)}-${randomUUID()}${voiceExtension(type)}`);
  fs.writeFileSync(file, audio);
  return file;
}

function note(file, data) {
  try { fs.writeFileSync(file.replace(/\.[^.]+$/, '.json'), JSON.stringify(data, null, 2)); } catch { /* the sound is kept anyway */ }
}

/**
 * Keep a recorded voice message (playable at GET /file/<id>) and transcribe it, in the cloud or (local: true) on this
 * computer. Returns { fileId, mime, transcript, local }.
 */
/** The microphone the page says it recorded on (its name and settings), clipped to what a note needs. */
export function micNote(mic) {
  if (!mic || typeof mic !== 'object') return null;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  return { label: String(mic.label || '').slice(0, 120), sampleRate: n(mic.sampleRate), channelCount: n(mic.channelCount), processed: mic.processed === true };
}

export async function takeVoiceMessage({ audioBase64, mime, keyterms = [], local = false, localModel = null, agent = null, durationMs = null, mic = null, log = null }) {
  const key = local ? null : readScribeKey();
  if (!local && !key) throw new Error('Voice messages need an ElevenLabs key (ELEVENLABS_API_KEY), or set voice messages to local (Settings > Sound).');
  const audio = Buffer.from(String(audioBase64 || ''), 'base64');
  if (!audio.length) throw new Error('empty recording');
  if (audio.length > VOICE_MAX_BYTES) throw new Error('recording too long');
  const type = String(mime || 'audio/webm').split(';')[0].trim().toLowerCase();
  const file = keep('messages', audio, type);
  const fileId = registerAttachment(file, type, false);
  let transcript;
  let heardBy = 'cloud (ElevenLabs scribe_v2)';
  let fellBack = null;
  if (local) {
    // Measured 27 Nov on three of his 23-29 minute messages: 0.34-0.48 of the recording's length on one thread (a busy
    // PC), so an hour, or one and a half times the recording when it is longer.
    const heard = await localTranscribe(file, { timeoutMs: Math.max(3_600_000, (Number(durationMs) || 0) * 1.5), model: localModel, audio, log });
    transcript = heard.text;
    heardBy = `local (${LOCAL_MODEL_NAMES[heard.model] || heard.model})`;
    fellBack = heard.fellBack;
  } else {
    // Two minutes, plus time for long recordings (about 30 s more per MB, ~4 minutes of speech).
    const timeoutMs = 120_000 + Math.ceil(audio.length / (1024 * 1024)) * 30_000;
    transcript = await scribeTranscribe({ audio, name: path.basename(file), mime: type, key, keyterms: ['Anorak', 'Oasis', ...keyterms], timeoutMs });
  }
  const micKept = micNote(mic);
  note(file, { kind: 'voice message', agent, at: new Date().toISOString(), ...(micKept ? { mic: micKept } : {}), ...(durationMs ? { durationMs: Math.round(durationMs) } : {}), transcriber: heardBy, ...(fellBack ? { fellBack } : {}), text: transcript });
  return { fileId, mime: type, transcript, local };
}

/** The sound of something he voice-typed and sent, kept with the text as sent. Never transcribed again, never uploaded. */
export function keepVoiceTyping({ audioBase64, mime, agent = null, text = '', durationMs = null }) {
  const audio = Buffer.from(String(audioBase64 || ''), 'base64');
  if (!audio.length) throw new Error('empty recording');
  if (audio.length > VOICE_MAX_BYTES) throw new Error('recording too long');
  const type = String(mime || 'audio/webm').split(';')[0].trim().toLowerCase();
  const file = keep('typing', audio, type);
  note(file, { kind: 'voice typing', agent, at: new Date().toISOString(), ...(durationMs ? { durationMs: Math.round(durationMs) } : {}), text: String(text) });
  return { file: path.basename(file) };
}

/**
 * What is kept of his voice (Settings > Sound shows it; Anorak, 29 Nov): per kind, the recordings, their bytes and
 * their length (from each .json; a recording without one is estimated from its size at the page's 32 kbit/s).
 */
export function voiceKeptStats() {
  const root = path.dirname(voiceDir('messages'));
  const out = { dir: root, total: { count: 0, bytes: 0, ms: 0 } };
  for (const kind of ['typing', 'messages']) {
    const dir = voiceDir(kind);
    const k = { count: 0, bytes: 0, ms: 0 };
    let names = [];
    try { names = fs.readdirSync(dir); } catch { /* not made yet */ }
    for (const name of names) {
      if (/\.json$/i.test(name)) continue;
      let bytes = 0;
      try { bytes = fs.statSync(path.join(dir, name)).size; } catch { continue; }
      let ms = 0;
      try { ms = Number(JSON.parse(fs.readFileSync(path.join(dir, name.replace(/\.[^.]+$/, '.json')), 'utf8')).durationMs) || 0; } catch { /* no note */ }
      k.count += 1; k.bytes += bytes; k.ms += ms || Math.round((bytes / 4000) * 1000);
    }
    out[kind] = k;
    out.total.count += k.count; out.total.bytes += k.bytes; out.total.ms += k.ms;
  }
  return out;
}

/** Open the voice folder in the file browser of this computer (his click in Settings; nothing leaves the PC). */
export async function openVoiceFolder() {
  const root = path.dirname(voiceDir('messages'));
  fs.mkdirSync(root, { recursive: true });
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [root]] : process.platform === 'darwin' ? ['open', [root]] : ['xdg-open', [root]];
  try { await openProgram(cmd, args); } catch (e) { return { ok: false, error: e.message }; }
  return { ok: true, dir: root };
}
