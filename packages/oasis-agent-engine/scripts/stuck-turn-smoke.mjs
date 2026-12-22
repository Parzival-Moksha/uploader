// The stuck-turn watchdog (src/stuck-turn.js) on a real engine, against the fake ACP agent: "Pirate" on Antigravity
// starts a command that never ends, says his reply, and his turn stays open; the owner writes him meanwhile. Anorakdev
// (here a second fake named Lookout: the engine keeps Anorak's names for him) must get ONE alert, stamped as the Turn watchdog, with what he needs; the turn is not interrupted by it.
// The limits are seconds here (OASIS_STUCK_TURN_*_MS); the owner's are 5, 15 and 60 minutes. Its own engine on port
// 4556; never 4530.
//
//   node packages/oasis-agent-engine/scripts/stuck-turn-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4556);
if (PORT === 4530) throw new Error('never on the real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-stuck-turn-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
const AGY = path.join(tmp, 'agy');
for (const d of [DESK, AGY]) fs.mkdirSync(d, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
const prompts = () => { try { return fs.readFileSync(path.join(AGY, 'prompts.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const alerts = () => prompts().filter((p) => p.text.includes('Stuck-turn watchdog:'));

const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: {
    ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SCHEDULE_START_MS: '3600000',
    OASIS_GEMINI_BIN: JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), AGY]),
    OASIS_STUCK_TURN_WATCH: '1', OASIS_STUCK_TURN_TO: 'Lookout', OASIS_STUCK_TURN_EVERY_MS: '300', OASIS_STUCK_TURN_AFTER_REPLY_MS: '3000', OASIS_STUCK_TURN_SILENT_MS: '8000', OASIS_STUCK_TURN_OWNER_WAIT_MS: '600000',
  },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
async function up() { for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) return; await sleep(100); } throw new Error('the test engine did not come up'); }

try {
  await up();
  // The owner's page: a browser origin on the socket (origin.js reads that as him).
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  const events = []; globalThis.__events = events; const replies = new Map(); let n = 0;
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); else if (m.type === 'reply') replies.get(m.id)?.(m); else if (m.type === 'event') events.push(m.event); }); });
  const cmd = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); }); return r.ok ? r.data : Promise.reject(new Error(r.error)); };
  const until = async (pred, ms, what) => { const end = Date.now() + ms; for (;;) { const v = pred(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); } };

  const anorak = await cmd('spawnAgent', { name: 'Lookout', cwd: DESK, runtime: 'gemini', permissionMode: 'bypassPermissions' });
  const pirate = await cmd('spawnAgent', { name: 'Pirate', cwd: DESK, runtime: 'gemini', permissionMode: 'bypassPermissions' });
  const t0 = Date.now();
  await cmd('send', { agentId: pirate.id, text: 'HANG: fetch that page for me' });
  await until(() => events.find((e) => e.agentId === pirate.id && e.kind === 'text.delta' && /Done, here it is/.test(e.text || '')), 15000, "Pirate's reply");
  check('Pirate replied and his tool stays open', events.some((e) => e.agentId === pirate.id && e.kind === 'tool.start') && !events.some((e) => e.agentId === pirate.id && e.kind === 'tool.end'));
  await cmd('send', { agentId: pirate.id, text: 'are you there?' });
  await until(() => alerts().length, 15000, 'the alert at Lookout');
  const took = Date.now() - t0;
  const a = alerts()[0].text;
  check('Lookout got the alert after the short limit, not before', took >= 3000, `${took} ms`);
  check('stamped as the Turn watchdog', /^\[Oasis from: Turn watchdog\]/.test(a), a.split('\n')[0]);
  for (const piece of ['Pirate (gemini', `agent id ${pirate.id}`, 'its reply came after a tool that is still open', 'Open tools: run_command', 'Owner messages waiting: 1', 'Nothing was interrupted']) check(`the alert says: ${piece}`, a.includes(piece));
  // Past the 15-minute rule's stand-in (8 s): still one alert for this turn, and the turn still open.
  await sleep(7000);
  check('one alert per stuck turn', alerts().length === 1, String(alerts().length));
  check('the watchdog interrupted nothing', !events.some((e) => e.agentId === pirate.id && e.kind === 'turn.end'));
  // Anorak decides: Interrupt. The waiting message then runs as a turn of its own.
  await cmd('interrupt', { agentId: pirate.id });
  await until(() => events.find((e) => e.agentId === pirate.id && e.kind === 'turn.end'), 10000, "Pirate's turn end");
  await until(() => prompts().some((p) => p.text.includes('are you there?')), 10000, 'the waiting message going in');
  check('his waiting message went in after the Interrupt', true);
  await sleep(1500);
  check('still one alert (the new turn is fine)', alerts().length === 1, String(alerts().length));
  check('the engine log names the stuck turn', logs.join('').includes('stuck-turn: Pirate: silent-after-reply'));
  for (const id of [pirate.id, anorak.id]) await cmd('kill', { agentId: id, now: true }).catch(() => {});
  ws.close();
} catch (e) {
  check('smoke ran to the end', false, e.message);
  console.log('events:', JSON.stringify(globalThis.__events?.map((x) => [x.kind, (x.text || x.name || '').slice(0, 60)]) || []));
  console.log('prompts:', JSON.stringify(prompts().map((p) => p.text.slice(0, 200))));
  console.log(logs.join('').split('\n').slice(-40).join('\n'));
} finally {
  await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'shutdown' }) }).catch(() => {});
  await sleep(1500);
  engine.kill();
  await sleep(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* left in temp */ }
}
console.log(failed ? 'STUCK-TURN SMOKE FAILED' : 'STUCK-TURN SMOKE PASSED');
process.exit(failed ? 1 : 0);
