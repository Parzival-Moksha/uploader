// A video agent stays with him until he sends it off (the owner 6 Dec, via Moonshots and Anorak: he plays the video in
// the thread; the agent walks away when he unchecks 'come to me when done'; Later is gone). Against the fake Claude, on
// its own engine (port 4547; never 4530), its own roster, watch file and senders.
//
//   node packages/oasis-agent-engine/scripts/watch-release-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_SMOKE_PORT || 4547);
if (PORT === 4530) throw new Error('never on the real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-watch-release-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
const GROK = path.join(tmp, 'grok');
const SENDERS = path.join(tmp, 'senders');
for (const d of [DESK, GROK, SENDERS]) fs.mkdirSync(d, { recursive: true });
// A named sender of the test's own (a watcher's standing): the engine takes a runtime change from it, not from an unverified socket.
const { issueSender } = await import('../src/origin.js');
const { agentHeaders } = await import('../src/token.js');
issueSender('Trial Test', SENDERS);
const asSender = async (body) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders('Trial Test', { ...process.env, OASIS_SENDERS_DIR: SENDERS }, `http://127.0.0.1:${PORT}`) }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) throw new Error(j.error || String(r.status)); return j.data && typeof j.data === 'object' && 'data' in j.data ? j.data.data : j.data; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };

let engine = null;
const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: {
    ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SENDERS_DIR: SENDERS, OASIS_SCHEDULE_START_MS: '3600000', OASIS_WATCH_FILE: path.join(tmp, 'watch.local.json'),
    OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: path.join(tmp, 'fc-state.json'), FAKE_CLAUDE_LOG: path.join(tmp, 'fc.jsonl'),
    OASIS_GROK_BIN: JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), GROK]),
  },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
async function up() { for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) return; await sleep(100); } throw new Error('the test engine did not come up'); }

try {
  await up();
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const events = []; const replies = new Map(); let n = 0;
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); else if (m.type === 'reply') replies.get(m.id)?.(m); else if (m.type === 'event') events.push(m.event); }); });
  const cmd = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); }); return r.ok ? r.data : Promise.reject(new Error(r.error)); };
  const until = async (from, pred, ms, what) => { const end = Date.now() + ms; for (;;) { const e = events.slice(from).find(pred); if (e) return e; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); } };
  const of = (id, kind) => (e) => e.agentId === id && e.kind === kind && !e.history;

  // The owner's page: a socket from an allowed page origin (index.js oasisPage).
  const page = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  const preplies = new Map(); let pn = 1000; let snap = [];
  await new Promise((res, rej) => { page.on('error', rej); page.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') { snap = m.agents; res(); } else if (m.type === 'reply') preplies.get(m.id)?.(m); else if (m.type === 'agents' || m.type === 'snapshot') snap = m.agents || snap; }); });
  const owner = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++pn; preplies.set(id, res); page.send(JSON.stringify({ id, cmd: name, ...a })); }); return r.ok ? (r.data && typeof r.data === 'object' && 'data' in r.data ? r.data.data : r.data) : Promise.reject(new Error(r.error)); };
  const agentsNow = async () => { const r = await fetch(`http://127.0.0.1:${PORT}/api/agents`, { headers: (await import('../src/token.js')).tokenHeaders() }); return r.json(); };

  const mv = await cmd('spawnAgent', { name: 'Moonshots', cwd: DESK, permissionMode: 'default' });
  const ty = await cmd('spawnAgent', { name: 'Tyler', cwd: DESK, permissionMode: 'default' });
  const file = path.join(tmp, 'ep319.mp4'); fs.writeFileSync(file, 'not really a video');
  const file2 = path.join(tmp, 'ep320.mp4'); fs.writeFileSync(file2, 'nor this');
  const find = async (id) => (await agentsNow()).find((x) => x.id === id);
  check('before any video: Moonshots does not come by role', !(await find(mv.id))?.comes);
  const v = await asSender({ cmd: 'videoToWatch', agentId: mv.id, title: 'Moonshots 319', file });
  await asSender({ cmd: 'videoToWatch', agentId: ty.id, title: 'Studio cut', file: file2 });
  await sleep(300);
  let A = await find(mv.id);
  check('a video brought: Moonshots comes by role, and follows him', A?.comes === true && A?.watch?.state === 'following', JSON.stringify({ comes: A?.comes, watch: A?.watch?.state }));
  check('Tyler brought one too, but the Studio agent does not come by role', !(await find(ty.id))?.comes);
  await owner('watchLater', { agentId: mv.id, videoId: v.id }).then(() => check("'Later' is refused", false), (e) => check("'Later' is refused with one line", /Later' is gone/.test(e.message), e.message));
  await owner('watchSeen', { agentId: mv.id, videoId: v.id });
  A = await find(mv.id);
  check('watched: it stays with him (following, watched)', A?.watch?.state === 'following' && A?.watch?.watched === true, JSON.stringify(A?.watch));
  await cmd('watchRelease', { agentId: mv.id }).then(() => check('an unverified release is refused', false), (e) => check('an unverified release is refused', /owner's own act/.test(e.message), e.message));
  const rel = await owner('watchRelease', { agentId: mv.id });
  A = await find(mv.id);
  check('released: it goes home, nothing left to follow with', rel.released?.length === 1 && !A?.watch, JSON.stringify({ rel, watch: A?.watch }));
  const again = await asSender({ cmd: 'videoToWatch', agentId: mv.id, title: 'Moonshots 319 again', file });
  check('the same file is never offered again', again.closed === true && again.state === 'watched', JSON.stringify(again));
  check('it still comes by role for its next video', (await find(mv.id))?.comes === true);
  // The release of an unwatched video, from the Agents menu (Anorak's guard: the panel already closed).
  const file3 = path.join(tmp, 'ep321.mp4'); fs.writeFileSync(file3, 'x');
  await asSender({ cmd: 'videoToWatch', agentId: mv.id, title: 'Moonshots 321', file: file3 });
  await owner('watchRelease', { agentId: mv.id });
  const again3 = await asSender({ cmd: 'videoToWatch', agentId: mv.id, title: 'Moonshots 321', file: file3 });
  check('released unwatched: dismissed, never offered again', again3.closed === true && again3.state === 'dismissed', JSON.stringify(again3));
  await cmd('setComes', { agentId: mv.id, on: false }).then(() => check('an unverified setComes is refused', false), (e) => check('an unverified setComes is refused', /owner, a named sender or Anorak/.test(e.message), e.message));
  await asSender({ cmd: 'setComes', agentId: mv.id, on: false });
  check('a named sender turns its role off', !(await find(mv.id))?.comes);
  await owner('setComes', { agentId: ty.id, on: true });
  check('the owner turns it on for Tyler', (await find(ty.id))?.comes === true);
  const kept = JSON.parse(fs.readFileSync(path.join(tmp, 'watch.local.json'), 'utf8'));
  check('kept in the watch file (survives a restart)', kept.comes?.[(await find(ty.id)).identity || ty.id] === true || Object.values(kept.comes || {}).includes(true), JSON.stringify(kept.comes));
  page.close(); ws.close();
  console.log(failed ? 'WATCH-RELEASE SMOKE: FAIL' : 'WATCH-RELEASE SMOKE: PASS');
} catch (e) {
  check('the smoke ran', false, e.message);
} finally {
  engine?.kill();
  await sleep(300);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left */ }
  if (failed) console.log(logs.join('').slice(-3000));
  process.exit(failed ? 1 : 0);
}
