// An engine restart with a booked move (booked-move.js; Merge Goat's HOLD on b154c1c1): 40 agents in the roster start 250 ms apart,
// the booked one last, mid-turn with a message queued. The move must wait for its restored start and the cut-off turn, not
// fire at 5 s on an agent whose process is not up. Own engine on port 4548; never 4530. Adapted from Merge Goat's probe.
//
//   node packages/oasis-agent-engine/scripts/booked-move-restart-smoke.mjs [fillers=40]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = 4548;
const FILL = Number(process.argv[2] || 40); const HELP = process.argv[3] === 'helper';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-booked-restart-'));
const ROSTER = path.join(tmp, 'roster.local.json'), DESK = path.join(tmp, 'desk'), GROK = path.join(tmp, 'grok'), SENDERS = path.join(tmp, 'senders');
for (const d of [DESK, GROK, SENDERS]) fs.mkdirSync(d, { recursive: true });
const { issueSender } = await import('../src/origin.js');
const { agentHeaders } = await import('../src/token.js');
issueSender('Trial Test', SENDERS);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const S = (n) => `0000000${n % 10}-1111-4111-8111-${String(n).padStart(12, '0')}`;
if (!HELP) {
  const agents = Array.from({ length: FILL }, (_, i) => ({ id: `f${i}`, name: `Filler ${i}`, cwd: path.join(tmp, 'gone'), sessionId: S(i + 100) }));
  agents.push({ id: 'booked', name: 'Booker', cwd: DESK, sessionId: S(1), permissionMode: 'default', turnOpenAt: Date.now() - 5000, bookedMove: { runtime: 'grok', at: Date.now() - 4000, by: 'x' } });
  fs.writeFileSync(ROSTER, JSON.stringify({ v: 1, agents }));
  fs.writeFileSync(path.join(tmp, 'roster.journal.local.json'), JSON.stringify({ v: 1, run: { startedAt: Date.now() - 60000, aliveAt: Date.now() - 3000, pid: 1 }, stop: { at: Date.now() - 2000, planned: true, reason: 'x' }, queued: { booked: [{ uuid: S(7), text: 'QUEUED WORDS', at: Date.now() - 3000 }] } }));
}
const env = { ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SENDERS_DIR: SENDERS, OASIS_SCHEDULE_START_MS: '3600000',
  OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: path.join(tmp, 's.json'), FAKE_CLAUDE_LOG: path.join(tmp, 'fc.jsonl'), OASIS_GROK_BIN: JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), GROK]) };
delete env.OASIS_AGENT_ID; delete env.OASIS_AGENT_SECRET;
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], { cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
let log = ''; for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => { log += d; });
for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break; await sleep(100); }
const events = []; let last = null; const rep = new Map(); let n = 0;
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
await new Promise((res) => ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); if (m.agents) last = m.agents; if (m.type === 'reply') rep.get(m.id)?.(m); if (m.type === 'event') events.push(m.event); }));
const cmd = (name, a = {}) => new Promise((res) => { const id = ++n; rep.set(id, (r) => res(r.data ?? r)); ws.send(JSON.stringify({ id, cmd: name, ...a })); });
const asSender = async (b) => (await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders('Trial Test', { ...process.env, OASIS_SENDERS_DIR: SENDERS }, `http://127.0.0.1:${PORT}`) }, body: JSON.stringify(b) })).json();
if (HELP) {
  const a = await cmd('spawnAgent', { name: 'Renderer', cwd: DESK });
  await cmd('send', { agentId: a.id, text: 'slow-turn 9000\nspawn-busy 40' });
  await sleep(1500);
  const r = await asSender({ cmd: 'changeRuntime', agent: a.id, runtime: 'grok', book: true });
  console.log('booked', r.data?.booked, r.error || '');
  const t0 = Date.now(); const alive = () => new Promise((res) => { const p = spawn('powershell', ['-NoProfile', '-Command', "@(Get-CimInstance Win32_Process -Filter \"name='node.exe'\" | Where-Object { $_.CommandLine -like '*Date.now() + 40 * 1000*' }).Count"], { windowsHide: true }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.on('exit', () => res(o.trim())); });
  console.log('helper processes while it works:', await alive());
  while (Date.now() - t0 < 20000 && !events.some((e) => e.kind === 'thread')) await sleep(200);
  console.log('moved after', Date.now() - t0, 'ms:', events.find((e) => e.kind === 'thread')?.why || 'no');
  await sleep(2500); console.log('helper processes after the move:', await alive());
} else await sleep(FILL * 250 + 12000);
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
const roster = JSON.parse(fs.readFileSync(ROSTER, 'utf8')).agents.find((x) => x.name === 'Booker');
const mine = events.filter((e) => e.agentId === 'booked');
const iQueued = mine.findIndex((e) => e.kind === 'turn.end' && mine.slice(0, mine.indexOf(e)).some((x) => x.kind === 'text' && /QUEUED WORDS/.test(x.text || '')));
const iThread = mine.findIndex((e) => e.kind === 'thread');
check('the booked agent was restored and told to carry on (not cut off by the move)', /\[Booker\] was mid-turn: told to carry on/.test(log) && !/could not be told to carry on/.test(log));
check('its queued message was taken in and answered', iQueued >= 0 && !Object.keys(JSON.parse(fs.readFileSync(path.join(tmp, 'roster.journal.local.json'), 'utf8')).queued || {}).length);
check('the move came after that, not before', iThread > iQueued && iQueued >= 0, `thread at ${iThread}, queued turn ends at ${iQueued}`);
check('it is on Grok with a process, and the booking is gone', roster?.runtime === 'grok' && !roster.bookedMove && Boolean(roster.pid), JSON.stringify({ r: roster?.runtime, pid: roster?.pid, b: roster?.bookedMove }));
console.log(failed ? 'BOOKED-MOVE RESTART SMOKE: FAIL' : 'BOOKED-MOVE RESTART SMOKE: PASS');
await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'shutdown' }) }).catch(() => {});
await Promise.race([new Promise((r) => engine.once('exit', r)), sleep(8000)]); if (engine.exitCode === null) engine.kill();
process.exit(failed ? 1 : 0);
