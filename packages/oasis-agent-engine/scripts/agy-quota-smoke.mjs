// A Gemini agent whose Antigravity quota is gone moves to Claude with its waiting message (index.js moveOffAntigravity,
// agy-quota.js), against the fakes: scripts/fake-acp.mjs as agy, scripts/fake-claude.js for Claude. Its own engine on
// port 4547; never 4530.
//
//   node packages/oasis-agent-engine/scripts/agy-quota-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4547);
if (PORT === 4530) throw new Error('never on the real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-agy-quota-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
const AGY = path.join(tmp, 'agy');
const FC_LOG = path.join(tmp, 'fc.jsonl');
for (const d of [DESK, AGY]) fs.mkdirSync(d, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
const lines = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };

const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: {
    ...process.env, ...smokeHome(tmp), OASIS_PLAN_MOVE: 'claude', OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SCHEDULE_START_MS: '3600000',
    OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: path.join(tmp, 'fc-state.json'), FAKE_CLAUDE_LOG: FC_LOG,
    OASIS_GEMINI_BIN: JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), AGY, '--agy-models']),
  },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
async function up() { for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) return; await sleep(100); } throw new Error('the test engine did not come up'); }

try {
  await up();
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  const events = []; const replies = new Map(); let n = 0;
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); else if (m.type === 'reply') replies.get(m.id)?.(m); else if (m.type === 'event') events.push(m.event); }); });
  const cmd = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); }); return r.ok ? r.data : Promise.reject(new Error(r.error)); };
  const until = async (pred, ms, what) => { const end = Date.now() + ms; for (;;) { const v = pred(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); } };
  const claudeGot = (text) => lines(FC_LOG).filter((l) => l.text && l.text.includes(text));
  const rosterOf = (id) => { try { const j = JSON.parse(fs.readFileSync(ROSTER, 'utf8')); return (j.agents || j).find((x) => x.id === id); } catch { return null; } };

  // Moved from a Claude account onto Antigravity's Claude (22 Dec): over that limit it goes back to its account with the
  // message, on the model and effort it had there, and Gemini never gets it.
  const c = await cmd('spawnAgent', { name: 'Debbie', cwd: DESK, model: 'claude-opus-5-6', effort: 'high', permissionMode: 'default' });
  await cmd('changeRuntime', { agentId: c.id, runtime: 'gemini', model: 'claude-opus-5-5-high' });
  await until(() => rosterOf(c.id)?.runtime === 'gemini', 15000, 'the move to Antigravity');
  await cmd('send', { agentId: c.id, text: 'please AGY_CLAUDE_LIMIT fix the door' });
  await until(() => claudeGot('fix the door').length, 20000, 'the message back on its Claude account');
  await sleep(1500);
  const back = rosterOf(c.id);
  check('from Claude: back on its account, on its own model, effort and mode', back && !back.runtime && back.model === 'claude-opus-5-6' && back.effort === 'high' && back.permissionMode === 'default', JSON.stringify({ r: back?.runtime, m: back?.model, e: back?.effort, p: back?.permissionMode }));
  const asked = lines(path.join(AGY, 'prompts.jsonl')).filter((p) => p.text.includes('fix the door'));
  check('Antigravity was asked once, Claude once', asked.length === 1 && claudeGot('fix the door').length === 1, `${asked.length} / ${claudeGot('fix the door').length}`);

  const a = await cmd('spawnAgent', { name: 'Gina', cwd: DESK, runtime: 'gemini', permissionMode: 'bypassPermissions' });
  await cmd('send', { agentId: a.id, text: 'please AGY_LIMIT build the arch' });
  await until(() => claudeGot('build the arch').length, 20000, 'the message on Claude');
  check('the refused message reached Claude', true);
  await until(() => events.find((e) => e.agentId === a.id && e.kind === 'turn.end' && e.runtime !== 'gemini'), 15000, 'the Claude answer');
  await sleep(1500);
  check('it was given to Claude once', claudeGot('build the arch').length === 1, String(claudeGot('build the arch').length));
  check('it now runs on Claude, same id and mode', rosterOf(a.id) && !rosterOf(a.id).runtime && rosterOf(a.id).permissionMode === 'bypassPermissions', JSON.stringify({ r: rosterOf(a.id)?.runtime, m: rosterOf(a.id)?.permissionMode }));
  check('the thread says why', events.some((e) => e.agentId === a.id && e.kind === 'notice' && /moved to Claude/.test(e.text)));

  // The quota is known to be out now: a second Gemini agent's message is never sent to agy at all.
  const b = await cmd('spawnAgent', { name: 'Conrad', cwd: DESK, runtime: 'gemini', permissionMode: 'bypassPermissions' });
  await cmd('send', { agentId: b.id, text: 'second one' });
  const refusedBy = () => lines(path.join(AGY, 'prompts.jsonl')).filter((p) => p.text.includes('second one'));
  // Each engine start knows nothing; this one learned it from Gina a moment ago.
  await until(() => claudeGot('second one').length, 20000, 'the second message on Claude');
  check('a second Gemini agent moves without asking agy first', refusedBy().length === 0, String(refusedBy().length));
} catch (e) {
  check('the smoke ran to the end', false, `${e.message}\n${logs.join('').slice(-3000)}`);
} finally {
  await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'shutdown' }) }).catch(() => {});
  setTimeout(() => { engine.kill(); }, 3000).unref();
  if (engine.exitCode === null) await new Promise((r) => engine.once('exit', r));
  process.exit(failed ? 1 : 0);
}
