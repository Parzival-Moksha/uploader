// A fresh agent does everything its start note tells it, in the default mode, with no permission card (Anorak 6 Dec,
// after the 0.7.8 gate's first summon waited on a card twice: its own me.mjs, then its own card). A REAL Claude Code
// (Haiku, one turn) on this copy's own engine (port 4548; never 4530), its own roster, cards, senders and watch file.
// It is told to do the whole start sequence; any permission.request from the first message to its reply fails it.
//
//   node packages/oasis-agent-engine/scripts/start-sequence-smoke.mjs
//
// World tools: its own copy's page (OASIS_URL, else the code's default page); only get_world_info (read-only) is asked.
// It writes one memory fact into the scratch desk's own memory folder and removes that folder at the end.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_SMOKE_PORT || 4548);
if (PORT === 4530) throw new Error('never on the real engine port');
const { memoryDirFor } = await import('../src/memory.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-start-seq-'));
const DESK = path.join(tmp, 'desk');
const SENDERS = path.join(tmp, 'senders');
for (const d of [DESK, SENDERS]) fs.mkdirSync(d, { recursive: true });
const MEMORY = memoryDirFor(DESK);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };

const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: { ...process.env, OASIS_PORT: String(PORT), OASIS_ROSTER: path.join(tmp, 'roster.local.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SENDERS_DIR: SENDERS, OASIS_SCHEDULE_START_MS: '3600000', OASIS_WATCH_FILE: path.join(tmp, 'watch.local.json') },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));

try {
  for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break; await sleep(100); }
  // The owner's page: a socket from an allowed page origin.
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  const events = []; const replies = new Map(); let n = 0;
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); else if (m.type === 'reply') replies.get(m.id)?.(m); else if (m.type === 'event') events.push(m.event); }); });
  const cmd = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); }); return r.ok ? (r.data && typeof r.data === 'object' && 'data' in r.data && 'ok' in r.data ? r.data.data : r.data) : Promise.reject(new Error(r.error)); };

  const a = await cmd('spawnAgent', { name: 'Newcomer', cwd: DESK, permissionMode: 'default', model: 'haiku' });
  const text = [
    'Do your start now, each step once, in this order, then answer with the one word ready:',
    '1) read your own card file (the path at the end of your note);',
    "2) read MEMORY.md in your memory folder if it is there;",
    '3) read the Oasis-today page if your note names one;',
    '4) read README.md in the questions folder your note names;',
    '5) run me.mjs card;',
    '6) run me.mjs remember "Start smoke" "a test fact" --fact "The start smoke ran.";',
    `7) write to the agent "Nobody": node "${path.join(PKG, 'scripts', 'say.mjs').split(path.sep).join('/')}" "Nobody" "hello" (the village note gives this command; an unknown name answering an error is fine);`,
    '8) call the world tool get_world_info (an error from it is fine);',
    '9) send your card file to the owner with SendUserFile.',
    'Use the exact commands and paths your note gives. Do not ask anything.',
  ].join('\n');
  const from = events.length;
  await cmd('send', { agentId: a.id, text });
  const end = Date.now() + 240_000;
  let done = null;
  while (!done && Date.now() < end) {
    const asks = events.slice(from).filter((e) => e.agentId === a.id && e.kind === 'permission.request');
    // A card: answer it 'deny' so the turn goes on, and count it.
    for (const q of asks) if (!q._answered) { q._answered = true; await cmd('respond', { agentId: a.id, requestId: q.requestId, behavior: 'deny', message: 'start smoke: counted' }).catch(() => {}); }
    done = events.slice(from).find((e) => e.agentId === a.id && e.kind === 'turn.end' && !e.history) || null;
    if (!done) await sleep(250);
  }
  const mine = events.slice(from).filter((e) => e.agentId === a.id && !e.history);
  const asks = mine.filter((e) => e.kind === 'permission.request');
  const tools = mine.filter((e) => e.kind === 'tool.start').map((e) => `${e.name}${e.input?.command ? `(${String(e.input.command)})` : e.input?.file_path ? `(${path.basename(String(e.input.file_path))})` : ''}`);
  console.log(`tools: ${tools.map((t) => t.replace(/node "[^"]*\/scripts\//g, 'node "…/').slice(0, 90)).join(' | ')}`);
  for (const q of asks) console.log(`CARD: ${q.toolName || q.tool || ''} ${JSON.stringify(q.input || q.summary || '').slice(0, 200)}`);
  check('its turn ended', !!done, done ? '' : 'timed out (240 s)');
  check('ZERO permission cards from the first message to its reply', asks.length === 0, `${asks.length} card(s)`);
  const said = mine.filter((e) => e.kind === 'text').map((e) => e.text).join('');
  check("it answered 'ready'", /\bready\b/i.test(said), said.slice(-120));
  const used = (re) => tools.some((t) => re.test(t));
  const steps = { card: used(/^Read\([0-9a-f-]{36}\.md\)/), 'me.mjs card': used(/me\.mjs"? card/), 'me.mjs remember': used(/me\.mjs"? remember/), 'say.mjs': used(/say\.mjs/), get_world_info: used(/get_world_info/), SendUserFile: used(/^SendUserFile/) };
  check('it did the start sequence: its card, me.mjs card and remember, say.mjs, a world tool, SendUserFile', Object.values(steps).every(Boolean), JSON.stringify(steps));
  ws.close();
} catch (e) {
  check('the smoke ran', false, e.message);
} finally {
  await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'shutdown' }) }).catch(() => {});
  if (engine.exitCode === null) await Promise.race([new Promise((r) => engine.once('exit', r)), sleep(8000)]);
  if (engine.exitCode === null) engine.kill();
  await sleep(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a leftover in temp */ }
  // The scratch desk's memory folder (its project folder under ~/.claude/projects), made by step 6.
  try { if (MEMORY.includes('oasis-start-seq-')) fs.rmSync(path.dirname(MEMORY), { recursive: true, force: true }); } catch { /* left */ }
}
if (failed) console.log(logs.join('').split('\n').filter((l) => /Newcomer|error|permission/i.test(l)).slice(-15).join('\n'));
console.log(failed ? 'START-SEQUENCE SMOKE: FAIL' : 'START-SEQUENCE SMOKE: PASS');
process.exit(failed ? 1 : 0);
