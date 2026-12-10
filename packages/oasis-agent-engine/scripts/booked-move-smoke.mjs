// A runtime move booked while the agent works (booked-move.js; the owner, 9 Dec 20:46), against the fakes: fake-claude.js
// (its 'slow-turn N' line keeps an agent busy) and fake-acp.mjs for Grok. Its own engine on port 4547; never 4530.
//
//   node packages/oasis-agent-engine/scripts/booked-move-smoke.mjs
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-booked-move-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
const GROK = path.join(tmp, 'grok');
const SENDERS = path.join(tmp, 'senders');
for (const d of [DESK, GROK, SENDERS, path.join(tmp, 'gem'), path.join(tmp, 'codex')]) fs.mkdirSync(d, { recursive: true });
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
    ...process.env, ...smokeHome(tmp), OASIS_RESTART_HELPER_GRACE_MS: '8000', OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SENDERS_DIR: SENDERS, OASIS_SCHEDULE_START_MS: '3600000',
    OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: path.join(tmp, 'fc-state.json'), FAKE_CLAUDE_LOG: path.join(tmp, 'fc.jsonl'),
    OASIS_GEMINI_BIN: JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), path.join(tmp, 'gem')]),
    OASIS_CODEX_BIN: JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), path.join(tmp, 'codex')]),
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

  const readRoster = () => { try { const j = JSON.parse(fs.readFileSync(ROSTER, 'utf8')); return j.agents || j; } catch { return []; } };
  const rosterOf = async (id, pred) => { for (let i = 0; i < 40; i++) { const e = readRoster().find((x) => x.id === id); if (e && pred(e)) return e; await sleep(100); } return readRoster().find((x) => x.id === id); };

  // 1. Booked while it works, run at its next pause.
  const a = await cmd('spawnAgent', { name: 'Booker', cwd: DESK });
  let m = events.length;
  await cmd('send', { agentId: a.id, text: 'slow-turn 7000\nwork for a while' });
  await sleep(600);
  await asSender({ cmd: 'changeRuntime', agent: a.id, runtime: 'grok' }).then(() => check('a move without a booking is still refused while it works', false), (e) => check('a move without a booking is still refused while it works', /is busy/.test(e.message), e.message));
  const booked = await asSender({ cmd: 'changeRuntime', agent: a.id, runtime: 'grok', book: true });
  check('a booking while it works is kept, not run', booked.booked === true && booked.data.bookedMove?.runtime === 'grok' && booked.data.runtime !== 'grok', JSON.stringify(booked.data.bookedMove));
  check('the thread says it in one line', events.slice(m).some((e) => e.agentId === a.id && e.kind === 'notice' && e.text === 'Moves to Grok at its next pause.'));
  const rb = await rosterOf(a.id, (e) => e.bookedMove);
  check('the roster keeps the booking (it survives an engine restart)', rb?.bookedMove?.runtime === 'grok' && !rb.runtime, JSON.stringify(rb?.bookedMove));
  check('it never interrupts the turn: no move before the turn ends', !events.slice(m).some((e) => e.agentId === a.id && e.kind === 'thread'));
  await until(m, of(a.id, 'turn.end'), 15000, 'the slow turn');
  const t = await until(m, (e) => e.agentId === a.id && e.kind === 'thread' && /claude -> grok/.test(e.why || ''), 15000, 'the booked move');
  check('after the turn it moves, on the same id', !!t);
  const ginit = await until(m, (e) => e.agentId === a.id && e.kind === 'init' && e.runtime === 'grok', 15000, 'grok init');
  check('the new runtime opens its own session', !!ginit.sessionId);
  const rg = await rosterOf(a.id, (e) => e.runtime === 'grok');
  check('the roster has it on grok with no booking left', rg?.runtime === 'grok' && !rg.bookedMove, JSON.stringify({ r: rg?.runtime, b: rg?.bookedMove }));

  // 2. Taken back: no move after the turn.
  const c = await cmd('spawnAgent', { name: 'Changer', cwd: DESK });
  m = events.length;
  await cmd('send', { agentId: c.id, text: 'slow-turn 6000\nwork' });
  await sleep(600);
  await asSender({ cmd: 'changeRuntime', agent: c.id, runtime: 'grok', book: true });
  await cmd('cancelRuntimeMove', { agentId: c.id }).then(() => check('an unverified caller cannot take a move back', false), (e) => check('an unverified caller cannot take a move back', /only the owner, a named sender or Anorak/.test(e.message), e.message));
  const back = await asSender({ cmd: 'cancelRuntimeMove', agentId: c.id });
  check('taken back: no booking left', back.data.bookedMove === null);
  check('the thread says so', events.slice(m).some((e) => e.agentId === c.id && e.kind === 'notice' && /was taken back/.test(e.text || '')));
  await until(m, of(c.id, 'turn.end'), 15000, 'the second slow turn');
  await sleep(7500);
  check('after the turn it stays where it is', !events.slice(m).some((e) => e.agentId === c.id && e.kind === 'thread'));

  // 3. Refused at the booking, not discovered later; and no one but the owner picks the mode of a move.
  const planner = await cmd('spawnAgent', { name: 'Planner', cwd: DESK, permissionMode: 'plan' });
  await cmd('send', { agentId: planner.id, text: 'slow-turn 3000\nwork' });
  await sleep(500);
  await asSender({ cmd: 'changeRuntime', agent: planner.id, runtime: 'grok', book: true }).then(() => check('a plan-mode agent cannot be booked onto Grok without a mode', false), (e) => check('a plan-mode agent cannot be booked onto Grok without a mode', /no equivalent/.test(e.message), e.message));
  await asSender({ cmd: 'changeRuntime', agent: planner.id, runtime: 'grok', book: true, mode: 'bypassPermissions' }).then(() => check('a named sender cannot pick the mode of a move', false), (e) => check('a named sender cannot pick the mode of a move', /picked by the owner/.test(e.message), e.message));
  check('and nothing was booked', !readRoster().find((x) => x.id === planner.id)?.bookedMove);
  // 4. A helper program still running after its turn holds the move for the grace (8 s here, 15 min in the engine), then the move goes ahead and the thread names what it stopped.
  const r = await cmd('spawnAgent', { name: 'Renderer', cwd: DESK });
  m = events.length;
  await cmd('send', { agentId: r.id, text: 'slow-turn 2500\nspawn-busy 40' });
  await sleep(600);
  await asSender({ cmd: 'changeRuntime', agent: r.id, runtime: 'grok', book: true });
  await until(m, of(r.id, 'turn.end'), 15000, 'the render turn');
  await sleep(3500);
  check('with a helper still running it waits, not moving at the first pause', !events.slice(m).some((e) => e.agentId === r.id && e.kind === 'thread'));
  await until(m, (e) => e.agentId === r.id && e.kind === 'thread' && /claude -> grok/.test(e.why || ''), 20000, 'the move after the grace');
  check('after the grace it moves and says what it stopped', events.slice(m).some((e) => e.agentId === r.id && e.kind === 'notice' && /still running and stopped/.test(e.text || '')));
  // 5. A helper of a LATER turn gets its own grace (Merge Goat): turn 1 ends with a helper, turn 2 starts another; the move does
  // not come within 6.5 s of turn 2's end (the grace is 8 s), and does come after it.
  const r2 = await cmd('spawnAgent', { name: 'Renderer Two', cwd: DESK });
  m = events.length;
  await cmd('send', { agentId: r2.id, text: 'slow-turn 2000\nspawn-busy 60' });
  await sleep(600);
  await asSender({ cmd: 'changeRuntime', agent: r2.id, runtime: 'grok', book: true });
  await until(m, of(r2.id, 'turn.end'), 15000, 'render turn one');
  await sleep(5200);
  const m2 = events.length;
  await cmd('send', { agentId: r2.id, text: 'slow-turn 6000\nspawn-busy 60' });
  await until(m2, of(r2.id, 'turn.end'), 20000, 'render turn two');
  const endTwo = Date.now();
  await sleep(6500);
  check('a helper of a later turn gets its own grace: no move within 6.5 s of that turn ending', !events.slice(m).some((e) => e.agentId === r2.id && e.kind === 'thread'), String(Date.now() - endTwo));
  await until(m, (e) => e.agentId === r2.id && e.kind === 'thread' && /claude -> grok/.test(e.why || ''), 30000, 'the move after the second grace');
  check('and it moves after it', true);
  // 6. His standing pick (10 Dec): a move to Gemini with no mode picked asks nothing; back to Claude it has its own mode again.
  const g = await cmd('spawnAgent', { name: 'Gem', cwd: DESK });
  await cmd('send', { agentId: g.id, text: 'slow-turn 1000\nwork' });
  m = events.length;
  await until(0, of(g.id, 'turn.end'), 15000, 'the Gem turn');
  const gm = await asSender({ cmd: 'changeRuntime', agent: g.id, runtime: 'gemini' });
  check('a move to Gemini with no pick asks nothing', gm.data.permissionMode === 'bypassPermissions', String(gm.data.permissionMode));
  await until(m, (e) => e.agentId === g.id && e.kind === 'init' && e.runtime === 'gemini', 15000, 'gemini init');
  check('and starts with the flag', logs.join('').split('\n').some((l) => /\[Gem\] spawn .*--dangerously-skip-permissions/.test(l)));
  const gb = await asSender({ cmd: 'changeRuntime', agent: g.id, runtime: 'claude' });
  check('back to Claude, the bypass does not follow it home', !gb.data.permissionMode || gb.data.permissionMode === 'default', String(gb.data.permissionMode));
  // 7. The standing pick stays on Gemini: a move away starts from the mode it had before, whatever it came from.
  // Claude says init only at a turn, so a move to it does not wait for one.
  const move = async (id, runtime) => { const k = events.length; const r = await asSender({ cmd: 'changeRuntime', agent: id, runtime }); if (runtime !== 'claude') await until(k, (e) => e.agentId === id && e.kind === 'init', 15000, runtime + ' init'); await sleep(400); return r.data; };
  const born = async (name, permissionMode) => { const k = events.length; const s = await cmd('spawnAgent', { name, cwd: DESK, permissionMode }); await cmd('send', { agentId: s.id, text: 'slow-turn 500\nwork' }); await until(k, of(s.id, 'turn.end'), 15000, name + ' turn'); await sleep(300); return s.id; };
  const d = await born('To Grok', 'default');
  await move(d, 'gemini');
  const dg = await move(d, 'grok');
  check('default, Gemini, Grok: no bypass on Grok', dg.permissionMode === 'default', String(dg.permissionMode));
  const pl = await born('To Codex', 'plan');
  await move(pl, 'gemini');
  const pc = await move(pl, 'codex');
  check('plan, Gemini, Codex: no bypass on Codex', pc.permissionMode === 'plan' || pc.permissionMode === 'read-only', String(pc.permissionMode));
  const au = await born('Auto Grok', 'auto');
  const ag = await move(au, 'gemini');
  check('the snapshot says what it had before', ag.beforeStanding?.mode === 'auto', JSON.stringify(ag.beforeStanding));
  await asSender({ cmd: 'changeRuntime', agent: au, runtime: 'grok' }).then(() => check('auto, Gemini, Grok: refused until he picks', false), (e) => check('auto, Gemini, Grok: refused until he picks', /auto has no equivalent/.test(e.message), e.message));
  const gr = await born('Round Trip', 'default');
  await move(gr, 'grok');
  await move(gr, 'gemini');
  const home = await move(gr, 'claude');
  check('default, Grok, Gemini, Claude: home in default', home.permissionMode === 'default', String(home.permissionMode));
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
if (failed) console.log(logs.join('').split('\n').filter((l) => /runtime|booked|error|Booker|Changer/i.test(l)).slice(-15).join('\n'));
console.log(failed ? 'BOOKED-MOVE SMOKE: FAIL' : 'BOOKED-MOVE SMOKE: PASS');
process.exit(failed ? 1 : 0);
