#!/usr/bin/env node
// A voice note for a mission's answer box (the engine command voiceNote, Mindcraft item 7) comes from his page only:
// every other caller is refused before anything is kept or sent to a transcriber (Merge Goat on 05434969). End to end
// on a spare engine (port 4597, fake claude, no agents, folders of its own; nothing of the real village is read or
// touched, and no recording is ever transcribed: only the refusals are driven, so no key is used):
//   an HTTP call with no secret          -> refused
//   an HTTP call with a sender's secret  -> refused
//   a node socket with no Origin         -> refused
//   a socket with the page's Origin but a sender's secret -> refused (a secret is never his page)
//   and the voice folder holds nothing new
// warmVoiceMessage (he started recording: load the model) and voicePiece (a second of it) are his page's alone in the same way; from his page, for the
// cloud, it loads nothing.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { issueSender } from '../src/origin.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = 4597;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-voice-note-'));
const SENDERS = path.join(tmp, 'senders');
const VOICE = path.join(tmp, 'voice');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };

const senderSecret = fs.readFileSync(issueSender('Release script', SENDERS), 'utf8').trim();
fs.writeFileSync(path.join(tmp, 'roster.local.json'), JSON.stringify({ agents: [] }));
fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [] }));
fs.mkdirSync(path.join(tmp, 'claude', 'sessions'), { recursive: true });
fs.mkdirSync(path.join(tmp, 'home'), { recursive: true });

const logs = [];
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: {
    ...process.env, OASIS_PORT: String(PORT), OASIS_ROSTER: path.join(tmp, 'roster.local.json'), OASIS_CHARACTERS: path.join(tmp, 'characters'),
    OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0',
    OASIS_PROC_WATCH: '0', OASIS_SCRATCH_SWEEP: '0', CLAUDE_CONFIG_DIR: path.join(tmp, 'claude'), OASIS_VOICE_DIR: VOICE,
    OASIS_SENDERS_DIR: SENDERS, OASIS_LOCAL_TOKEN: '', OASIS_TOKEN_FILE: path.join(tmp, 'no-token'), OASIS_IDENTITY_URL: '',
    OASIS_DATA_DIR: path.join(tmp, 'oasis-data'), OASIS_JOBS_DIR: path.join(tmp, 'jobs'), OASIS_BUILDS_DIR: path.join(tmp, 'builds'),
    OASIS_WATCH_FILE: path.join(tmp, 'watch.json'), OASIS_STRICT_FILE: path.join(tmp, 'strict.json'), OASIS_IDLE_RESTART_FILE: path.join(tmp, 'idle.json'),
    OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: path.join(tmp, 'fake-state.json'), FAKE_CLAUDE_LOG: path.join(tmp, 'fake.log'),
    // The house rule for test copies (Merge Goat on f0eecd70): his home, Mindcraft and questions folders are never seen.
    HOME: path.join(tmp, 'home'), USERPROFILE: path.join(tmp, 'home'), OASIS_MISSIONS_DIR: path.join(tmp, 'missions'),
    OASIS_QUESTIONS_DIR: path.join(tmp, 'questions'), OASIS_GRILL_FILE: path.join(tmp, 'open.md'),
  },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));

const NOTE = { cmd: 'voiceNote', audio: 'AAAA', mime: 'audio/webm', durationMs: 1000, label: 'Carbon missions' };
const REFUSED = 'comes from his page only';
const kept = () => (fs.existsSync(VOICE) ? fs.readdirSync(VOICE, { recursive: true }).length : 0);

/** One voiceNote over HTTP, as the engine's other callers send commands. */
async function overHttp(headers, cmd = NOTE) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(cmd) });
  return { status: r.status, error: String((await r.json().catch(() => ({})))?.error || '') };
}

/** One voiceNote over a socket opened with these headers; the engine's reply to it. */
async function overSocket(headers, cmd = NOTE) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers });
  try {
    await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (d) => { if (JSON.parse(String(d)).type === 'hello') res(); }); });
    const reply = new Promise((res) => ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'reply' && m.id === 7) res(m); }));
    ws.send(JSON.stringify({ id: 7, ...cmd }));
    return await Promise.race([reply, sleep(10_000).then(() => ({ ok: null, error: 'no reply in 10 s' }))]);
  } finally { ws.close(); }
}

try {
  let up = false;
  for (let i = 0; i < 150 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${PORT}/health`)).ok; } catch { /* not yet */ } if (!up) await sleep(100); }
  check('the spare engine is up', up);
  const before = kept();

  let h = await overHttp({});
  check('HTTP with no secret is refused', h.status === 400 && h.error.includes(REFUSED), JSON.stringify(h.error.slice(0, 90)));
  h = await overHttp({ 'x-oasis-sender-secret': senderSecret });
  check("HTTP with a sender's secret is refused", h.status === 400 && h.error.includes(REFUSED), JSON.stringify(h.error.slice(0, 90)));

  let s = await overSocket({});
  check('a socket with no Origin is refused', s.ok === false && String(s.error).includes(REFUSED), JSON.stringify(String(s.error).slice(0, 90)));
  s = await overSocket({ origin: 'http://127.0.0.1:4516', 'x-oasis-sender-secret': senderSecret });
  check("the page's Origin with a sender's secret is refused", s.ok === false && String(s.error).includes(REFUSED), JSON.stringify(String(s.error).slice(0, 90)));

  const WARM = { cmd: 'warmVoiceMessage', transcriber: 'local' };
  h = await overHttp({ 'x-oasis-sender-secret': senderSecret }, WARM);
  check("loading the voice message model with a sender's secret is refused", h.status === 400 && h.error.includes('only his page'), JSON.stringify(h.error.slice(0, 90)));
  s = await overSocket({}, WARM);
  check('and from a socket with no Origin', s.ok === false && String(s.error).includes('only his page'), JSON.stringify(String(s.error).slice(0, 90)));
  s = await overSocket({ origin: 'http://127.0.0.1:4516' }, { ...WARM, transcriber: 'elevenlabs' });
  check('his page may, and for the cloud nothing loads', s.ok === true && !JSON.stringify(s).includes('"warming":true'), JSON.stringify(s).slice(0, 120));

  h = await overHttp({ 'x-oasis-sender-secret': senderSecret }, { cmd: 'voicePiece', take: 't', seq: 0, audio: 'AAAA', transcriber: 'local' });
  check("a piece of a recording with a sender's secret is refused", h.status === 400 && h.error.includes('only his page'), JSON.stringify(h.error.slice(0, 90)));

  check('and nothing was kept in the voice folder', kept() === before, `${before} -> ${kept()}`);
} catch (e) {
  check('the smoke ran', false, e.message);
} finally {
  engine.kill();
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (failed) console.log(logs.join('').split('\n').slice(-20).join('\n'));
process.exit(failed ? 1 : 0);
