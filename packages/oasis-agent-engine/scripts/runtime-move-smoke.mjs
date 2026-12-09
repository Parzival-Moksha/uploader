// The same villager on another runtime (index.js changeRuntime; Anorak 6 Dec 00:44, the owner's runtime trial), against
// the fakes: scripts/fake-claude.js for Claude, scripts/fake-acp.mjs for Grok. Its own engine on port 4546; never 4530.
//
//   node packages/oasis-agent-engine/scripts/runtime-move-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4546);
if (PORT === 4530) throw new Error('never on the real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-runtime-move-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
const GROK = path.join(tmp, 'grok');
const SENDERS = path.join(tmp, 'senders');
for (const d of [DESK, GROK, SENDERS]) fs.mkdirSync(d, { recursive: true });
// A named sender of the test's own (a watcher's standing): the engine takes a runtime change from it, not from an unverified socket.
const { issueSender } = await import('../src/origin.js');
const { agentHeaders } = await import('../src/token.js');
issueSender('Trial Test', SENDERS);
const asSender = async (body) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders('Trial Test', { ...process.env, OASIS_SENDERS_DIR: SENDERS }, `http://127.0.0.1:${PORT}`) }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) throw new Error(j.error || String(r.status)); return j.data; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };

let engine = null;
const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: {
    ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SENDERS_DIR: SENDERS, OASIS_SCHEDULE_START_MS: '3600000',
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

  const a = await cmd('spawnAgent', { name: 'Animator', cwd: DESK, permissionMode: 'bypassPermissions' });

  let m = events.length;
  await cmd('send', { agentId: a.id, text: 'hello claude' });
  await until(m, of(a.id, 'turn.end'), 15000, 'claude reply');
  const claudeSession = events.find(of(a.id, 'init'))?.sessionId;
  check('a Claude villager with a session', !!claudeSession, claudeSession);
  await cmd('setSpeak', { agentId: a.id, on: true });

  await cmd('changeRuntime', { agent: 'Animator', runtime: 'grok' }).then(() => check('an unverified caller is refused', false), (e) => check('an unverified caller is refused', /only the owner, a named sender or Anorak/.test(e.message), e.message));
  await asSender({ cmd: 'changeRuntime', agent: 'Animator', runtime: 'nope' }).then(() => check('an unknown runtime is refused', false), (e) => check('an unknown runtime is refused', /unknown runtime/.test(e.message), e.message));
  m = events.length;
  const r = await asSender({ cmd: 'changeRuntime', agent: 'Animator', runtime: 'grok' });
  check('the answer names both runtimes and the old session', r.from === 'claude' && r.to === 'grok' && r.oldSession === claudeSession, JSON.stringify({ from: r.from, to: r.to, old: r.oldSession }));
  check('same agent id, same name, runtime grok', r.data.id === a.id && r.data.name === 'Animator' && r.data.runtime === 'grok');
  check('same identity (the page keys body, home and skin on it)', r.data.identity === claudeSession, r.data.identity);
  check('the page is told a new thread starts', events.slice(m).some((e) => e.agentId === a.id && e.kind === 'thread'));
  const ginit = await until(m, of(a.id, 'init'), 15000, 'grok init');
  check('the new runtime opens its own session', ginit.runtime === 'grok' && !!ginit.sessionId && ginit.sessionId !== claudeSession);
  m = events.length;
  await cmd('send', { agentId: a.id, text: 'hello grok' });
  await until(m, of(a.id, 'turn.end'), 15000, 'grok reply');
  check('it answers on grok', /echo: hello grok/.test(events.slice(m).filter(of(a.id, 'text')).map((e) => e.text).join('')));
  let roster1 = null;
  for (let i = 0; i < 40 && !roster1; i++) { try { const j = JSON.parse(fs.readFileSync(ROSTER, 'utf8')); if ((j.agents || j).some((x) => x.runtime === 'grok')) roster1 = j; } catch { /* not yet */ } if (!roster1) await sleep(100); }
  roster1 = roster1 || [];
  const e1 = (roster1.agents || roster1).filter((x) => x.name === 'Animator');
  check('one Animator in the roster, kept as grok with its identity, mode and voice', e1.length === 1 && e1[0].runtime === 'grok' && e1[0].identity === claudeSession && e1[0].permissionMode === 'bypassPermissions' && e1[0].speak === true, JSON.stringify(e1.map((x) => ({ runtime: x.runtime, identity: x.identity, mode: x.permissionMode, speak: x.speak }))));

  m = events.length;
  const back = await asSender({ cmd: 'changeRuntime', agent: a.id, runtime: 'claude', sessionId: claudeSession });
  check('back to claude, continuing the old session, same id and identity', back.to === 'claude' && back.data.id === a.id && back.data.identity === claudeSession && back.data.sessionId === claudeSession, JSON.stringify({ s: back.data.sessionId, i: back.data.identity }));
  await cmd('send', { agentId: a.id, text: 'hello again' });
  await until(m, of(a.id, 'turn.end'), 15000, 'claude reply again');
  check('nothing of the old processes is left running under it', !events.slice(m).some((e) => e.agentId === a.id && e.kind === 'exit' && !e.switching), JSON.stringify(events.slice(m).filter((e) => e.agentId === a.id && e.kind === 'exit')));
  // Merge Goat's MEDIUM on 16c968d3: no restriction falls off by a move.
  const keeper = await cmd('spawnAgent', { name: 'Keeper', cwd: DESK, allowedOnly: true, allowedTools: ['Read'] });
  await asSender({ cmd: 'changeRuntime', agent: keeper.id, runtime: 'grok' }).then(() => check('an allowed-only agent stays on Claude', false), (e) => check('an allowed-only agent stays on Claude', /allowed list only/.test(e.message), e.message));
  const pinned = await cmd('spawnAgent', { name: 'Pinned', cwd: DESK });
  await cmd('setLocked', { agentId: pinned.id, locked: true });
  await asSender({ cmd: 'changeRuntime', agent: pinned.id, runtime: 'grok' }).then(() => check('a locked agent is refused, in one plain line', false), (e) => check('a locked agent is refused, in one plain line', /is locked: its runtime changes only from the owner's Oasis page/.test(e.message), e.message));
  const tools = await cmd('spawnAgent', { name: 'Tooled', cwd: DESK, model: 'sonnet', allowedTools: ['Read', 'Bash(node x.mjs:*)'] });
  await asSender({ cmd: 'changeRuntime', agent: tools.id, runtime: 'grok' });
  await asSender({ cmd: 'changeRuntime', agent: tools.id, runtime: 'claude' });
  let rosterT = null;
  for (let i = 0; i < 40; i++) { try { const j = JSON.parse(fs.readFileSync(ROSTER, 'utf8')); const t = (j.agents || j).find((x) => x.id === tools.id); if (t && !t.runtime) { rosterT = t; break; } } catch { /* not yet */ } await sleep(100); }
  check('there and back gives back its allowed tools and model', JSON.stringify(rosterT?.allowedTools) === JSON.stringify(['Read', 'Bash(node x.mjs:*)']) && rosterT?.model === 'sonnet', JSON.stringify({ tools: rosterT?.allowedTools, model: rosterT?.model }));
  // Anorak 6 Dec: a mode with no equivalent is refused in one plain line, not guessed; bypass on Grok starts it always-approving.
  const planner = await cmd('spawnAgent', { name: 'Planner', cwd: DESK, permissionMode: 'plan' });
  await asSender({ cmd: 'changeRuntime', agent: planner.id, runtime: 'grok' }).then(() => check('a plan-mode agent is refused on Grok (no equivalent)', false), (e) => check('a plan-mode agent is refused on Grok (no equivalent)', /mode plan has no equivalent on Grok/.test(e.message), e.message));
  check('bypass on Grok starts it with --always-approve', logs.join('').includes('agent --always-approve stdio'));
  // Anorak 6 Dec (the 0.7.8 gate): a Studio job's end is taken only with this engine's own secret; another copy's runner
  // (no secret of this engine) is refused, the message never reaches the agent.
  m = events.length;
  await cmd('send', { agentId: a.id, text: 'STUDIO JOB DONE studio-x\nresult: {}' }).then(() => check("another copy's job message is refused", false), (e) => check("another copy's job message is refused", /without this engine's own secret/.test(e.message), e.message));
  await asSender({ cmd: 'send', agentId: a.id, text: 'STUDIO JOB DONE studio-y\nresult: {}' }).then(() => check("its own copy's job message (a named sender) goes through", true), (e) => check("its own copy's job message (a named sender) goes through", false, e.message));
  ws.close();
} catch (e) {
  check('the smoke ran through', false, e.message);
} finally {
  await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'shutdown' }) }).catch(() => {});
  if (engine.exitCode === null) await Promise.race([new Promise((r) => engine.once('exit', r)), sleep(8000)]);
  if (engine.exitCode === null) engine.kill();
  await sleep(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a leftover in temp */ }
}
if (failed) console.log(logs.join('').split('\n').filter((l) => /runtime|error|Animator/i.test(l)).slice(-15).join('\n'));
console.log(failed ? 'RUNTIME-MOVE SMOKE: FAIL' : 'RUNTIME-MOVE SMOKE: PASS');
process.exit(failed ? 1 : 0);
