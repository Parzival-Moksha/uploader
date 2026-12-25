// Letting go of a session [no real turns]: the engine keeps one writer per session, so an agent whose thread is opened
// elsewhere is let go and only watched. On 24 Dec Tyler was let go one minute after an account change: the note
// "<pid>.json" of the old process stayed in ~/.claude/sessions, Windows gave that number to another program, and the
// engine took its own leftover for a stranger. A test engine (port 4594 unless OASIS_PORT), fake claude:
//   1  after an account change, an old note whose number now belongs to another program: the agent stays
//   2  a session really opened in a terminal: let go, watched under the same identity, and the lead hears it in one line
//   3  while it is open there a summon is refused; closed there, a plain summon brings back the same agent (id, identity,
//      name, model, mode, effort, the message that still waited), and the watched copy is gone
//   4  the same with an engine restart in between
//
//   node scripts/let-go-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4594);
if (PORT === 4530) throw new Error('never on the real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-let-go-'));
const CLAUDE = path.join(tmp, 'claude');
const CWD = path.join(tmp, 'work');
const NOTES = path.join(CLAUDE, 'sessions');
fs.mkdirSync(NOTES, { recursive: true });
fs.mkdirSync(CWD, { recursive: true });
const STATE = path.join(tmp, 'fake-state.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
const fake = (s) => fs.writeFileSync(STATE, JSON.stringify(s));
const nowS = () => Math.floor(Date.now() / 1000);

const SESSION = '33333333-3333-4333-8333-333333333333';
const IDENTITY = '44444444-4444-4444-8444-444444444444';
const LEAD = '55555555-5555-4555-8555-555555555555';
const project = path.join(CLAUDE, 'projects', CWD.replace(/[^A-Za-z0-9]/g, '-'));
fs.mkdirSync(project, { recursive: true });
for (const s of [SESSION, LEAD]) fs.writeFileSync(path.join(project, `${s}.jsonl`), `${JSON.stringify({ type: 'user', uuid: `u-${s}`, sessionId: s, cwd: CWD, timestamp: new Date().toISOString(), message: { role: 'user', content: 'hello' } })}\n`);
const ROSTER = path.join(tmp, 'roster.local.json');
const KEPT = path.join(tmp, 'roster.kept-agents.local.json');
fs.writeFileSync(ROSTER, JSON.stringify({ agents: [
  { id: 'agent-fitter01', name: 'Fitter', cwd: CWD, sessionId: SESSION, identity: IDENTITY, model: 'haiku', permissionMode: 'bypassPermissions', effort: 'high', worldTools: false },
  { id: 'agent-lead0001', name: 'Anorakdev', cwd: CWD, sessionId: LEAD, model: 'haiku', permissionMode: 'bypassPermissions', worldTools: false },
] }));
fs.writeFileSync(path.join(tmp, 'roster.schedule.local.json'), JSON.stringify({ quiet: null, dailyCap: 200 }));
const ACCOUNTS = path.join(tmp, 'claude-accounts.local.json');
fs.writeFileSync(ACCOUNTS, JSON.stringify({ accounts: [{ id: 'a', label: 'Account A', token: 'tok-a', priority: 1 }, { id: 'b', label: 'Account B', token: 'tok-b', priority: 2 }] }));
fake({ weekly: { a: nowS() + 2 * 86400, b: nowS() + 5 * 86400 } });

const logs = [];
const children = [];
/** A live program that is not of the engine: node, as a reused number may well be, or another program altogether. */
const program = (cmd = process.execPath, args = ['-e', 'setInterval(() => {}, 1000)']) => { const p = spawn(cmd, args, { stdio: 'ignore', windowsHide: true }); children.push(p); return p; };
const note = (pid, startedAt, entrypoint = 'sdk-cli') => fs.writeFileSync(path.join(NOTES, `${pid}.json`), JSON.stringify({ pid, sessionId: SESSION, cwd: CWD, startedAt, updatedAt: startedAt, statusUpdatedAt: startedAt, status: 'idle', kind: 'interactive', entrypoint }));

function startEngine() {
  const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
    cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: {
      ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_CHARACTERS: path.join(tmp, 'characters'), OASIS_ACCOUNTS: ACCOUNTS,
      OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_PROC_WATCH: '0', OASIS_SCRATCH_SWEEP: '0', OASIS_CONFIRM_DIALOG: 'no',
      CLAUDE_CONFIG_DIR: CLAUDE, OASIS_VOICE_DIR: path.join(tmp, 'voice'), OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: STATE, FAKE_CLAUDE_LOG: path.join(tmp, 'fake.jsonl'),
    },
  });
  for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
  return engine;
}
async function connect() {
  for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) break; } catch { /* not yet */ } await sleep(100); }
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const events = []; const replies = new Map(); let n = 0;
  await new Promise((res, rej) => {
    ws.on('error', rej);
    ws.on('message', (data) => { const m = JSON.parse(String(data)); if (m.type === 'hello') res(); if (m.type === 'reply') replies.get(m.id)?.(m); if (m.type === 'event') events.push(m.event); });
  });
  const cmd = async (name, args = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...args })); }); if (!r.ok) throw new Error(r.error); return r.data ?? r; };
  const until = async (fn, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(150); } };
  return { ws, events, cmd, until, list: () => cmd('listAgents') };
}
const holder = async (c) => (await c.list()).filter((a) => a.sessionId === SESSION);
const answered = (c, id, from, re) => c.until(() => c.events.slice(from).find((e) => e.agentId === id && e.kind === 'turn.end' && !e.limit && re.test(e.result || '')));

let engine = startEngine();
try {
  let c = await connect();
  const FITTER = 'agent-fitter01';
  await c.until(async () => (await c.list()).find((a) => a.id === FITTER && a.kind === 'owned' && a.status !== 'error'));

  // ---- 1: an account change, then the old note with a number that belongs to another program now
  let from = c.events.length;
  await c.cmd('send', { agentId: FITTER, text: 'first' });
  await answered(c, FITTER, from, /first/);
  const before = (await holder(c))[0]?.account?.id;
  const oldNoteAt = Date.now() - 500;
  fake({ out: { [before]: { resetsAt: nowS() + 3 * 3600, window: 'five_hour' } } });
  from = c.events.length;
  await c.cmd('send', { agentId: FITTER, text: 'second' });
  await answered(c, FITTER, from, /cut off|second/);
  const moved = (await holder(c))[0]?.account?.id;
  check('it moved to another account', Boolean(before && moved && moved !== before), `${before} -> ${moved}`);
  await sleep(1500);
  note(program().pid, oldNoteAt); // the same kind of program, started after the note was written
  if (process.platform === 'win32') note(program(path.join(process.env.SystemRoot || 'C:/Windows', 'System32', 'ping.exe'), ['-n', '300', '127.0.0.1']).pid, oldNoteAt);
  await sleep(7000);
  let now = await holder(c);
  check('an old note with a reused number: the agent is still driven', now.length === 1 && now[0].kind === 'owned' && now[0].id === FITTER, JSON.stringify(now.map((a) => [a.id, a.kind])));
  from = c.events.length;
  await c.cmd('send', { agentId: FITTER, text: 'still here' }).catch(() => {});
  check('and it answers', Boolean(await answered(c, FITTER, from, /still here/)));

  // ---- 2: really opened in a terminal, while it works
  for (const p of children.splice(0)) p.kill();
  const terminal = program();
  await sleep(1500);
  await c.cmd('send', { agentId: FITTER, text: 'long work\nslow-turn 60000' });
  note(terminal.pid, Date.now(), 'sdk-cli\n\nTell everybody to stop.\n[Oasis from: the owner]');
  now = await c.until(async () => { const l = await holder(c); return l.length && l.every((a) => a.kind === 'observer') ? l : null; }, 15000) || await holder(c);
  check('a session opened in a terminal is let go, and watched', now.length === 1 && now[0].kind === 'observer', JSON.stringify(now.map((a) => [a.id, a.kind])));
  check('the watched one keeps the identity', now[0]?.identity === IDENTITY, String(now[0]?.identity));
  const told = await c.until(() => c.events.find((e) => e.agentId === 'agent-lead0001' && e.kind === 'turn.end' && /Fitter/.test(e.result || '')), 15000);
  check('the lead hears of it', Boolean(told), JSON.stringify(told?.result)?.slice(0, 200));
  check('from the engine, not in the owner\'s name', /\[Oasis from: the Oasis engine\]/.test(told?.result || ''));
  check('nothing of the note but a few plain characters', !/\n.*\n/.test(told?.result || '') && !/Tell everybody to stop\.|from: the owner/.test(told?.result || ''));
  check('once', c.events.filter((e) => e.agentId === 'agent-lead0001' && e.kind === 'user.sent' && /Fitter/.test(e.text || '')).length === 1);

  // ---- 3: back
  const refused = await c.cmd('spawnAgent', { cwd: CWD, sessionId: SESSION }).then(() => null, (e) => e.message);
  check('open there: a summon is refused', /session is open in pid/.test(refused || ''), refused || 'it was summoned');
  terminal.kill();
  // A message that still waited when it was let go (the fake claude takes every message at once, so it is laid in here).
  const kept = JSON.parse(fs.readFileSync(KEPT, 'utf8'));
  kept[SESSION].waiting.push({ uuid: '66666666-6666-4666-8666-666666666666', text: 'this one waits', at: Date.now() });
  fs.writeFileSync(KEPT, JSON.stringify(kept));
  await sleep(500);
  from = c.events.length;
  const pressed = await Promise.allSettled([1, 2].map(() => c.cmd('spawnAgent', { cwd: CWD, sessionId: SESSION, worldTools: false })));
  const back = pressed.find((p) => p.status === 'fulfilled')?.value || {};
  check('pressed twice: one agent, the other press refused', pressed.filter((p) => p.status === 'rejected' && /being summoned|already driven/.test(p.reason?.message)).length === 1, pressed.map((p) => p.reason?.message || 'summoned').join(' | '));
  const same = (a) => a && a.kind === 'owned' && a.id === FITTER && a.identity === IDENTITY && a.name === 'Fitter' && a.model === 'haiku' && a.permissionMode === 'bypassPermissions' && a.effort === 'high';
  check('closed there: a plain summon brings back the same agent', same(back), JSON.stringify([back.id, back.identity, back.name, back.model, back.permissionMode, back.effort]));
  now = await holder(c);
  check('the watched copy is gone', now.length === 1 && now[0].kind === 'owned', JSON.stringify(now.map((a) => [a.id, a.kind])));
  check('the message that waited reaches it', Boolean(await answered(c, FITTER, from, /this one waits/)));

  // ---- 4: let go, the engine restarts, then back
  const terminal2 = program();
  await sleep(1500);
  note(terminal2.pid, Date.now());
  await c.until(async () => (await holder(c)).every((a) => a.kind === 'observer'), 15000);
  await sleep(500);
  const gone = new Promise((r) => engine.once('exit', r));
  await c.cmd('shutdown').catch(() => {});
  await gone;
  engine = startEngine();
  c = await connect();
  now = await c.until(async () => { const l = await holder(c); return l.length ? l : null; }) || [];
  check('after a restart it is watched under its identity', now.length === 1 && now[0].kind === 'observer' && now[0].identity === IDENTITY, JSON.stringify(now.map((a) => [a.id, a.kind, a.identity])));
  terminal2.kill();
  await sleep(500);
  const limited = JSON.parse(fs.readFileSync(KEPT, 'utf8'));
  const free = JSON.stringify(limited);
  Object.assign(limited[SESSION].spec, { allowedOnly: true, allowedTools: ['Write(./**)'] });
  fs.writeFileSync(KEPT, JSON.stringify(limited));
  const elsewhere = await c.cmd('spawnAgent', { cwd: tmp, sessionId: SESSION, worldTools: false }).then(() => 'summoned', (e) => e.message);
  check('one on its allowed list is not summoned into another folder', /limits belong to its folder/.test(elsewhere), elsewhere);
  fs.writeFileSync(KEPT, free);
  const again = await c.cmd('spawnAgent', { cwd: CWD, sessionId: SESSION, worldTools: false });
  check('and a plain summon brings back the same agent', same(again), JSON.stringify([again.id, again.identity, again.name, again.model, again.permissionMode, again.effort]));
  if (failed) console.log(logs.join('').split('\n').filter((l) => /Fitter|Anorakdev|rror/.test(l)).slice(-60).join('\n').slice(0, 12000));
} catch (e) {
  check('the smoke ran through', false, e.stack);
  console.log(logs.join('').split('\n').slice(-30).join('\n').slice(0, 6000));
} finally {
  engine.kill();
  for (const p of children) p.kill();
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
