// A newcomer's village: when a plan runs out and the Oasis moves an agent by itself, it asks in its new app unless it
// really ran in bypass (move-mode.js; Anorakdev, 25 Dec). Its own engine, fake apps only; never port 4530, no real plan.
//
//   node packages/oasis-agent-engine/scripts/move-mode-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4551);
if (PORT === 4530) throw new Error('never on the real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-move-mode-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
const STATE = path.join(tmp, 'fc-state.json');
const FC_LOG = path.join(tmp, 'fc.jsonl');
const APPS = Object.fromEntries(['codex', 'grok', 'gemini', 'hermes'].map((id) => [id, path.join(tmp, id)]));
for (const d of [DESK, ...Object.values(APPS)]) fs.mkdirSync(d, { recursive: true });
fs.mkdirSync(path.join(DESK, '.git')); // the walk for Claude's settings ends here, not in the home of whoever runs this
fs.writeFileSync(path.join(tmp, 'roster.schedule.local.json'), JSON.stringify({ quiet: null, dailyCap: 200 }));
fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [{ id: 'a', label: 'Account A', token: 'tok-a', priority: 1 }, { id: 'b', label: 'Account B', token: 'tok-b', priority: 2 }] }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
const lines = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const claude = (s) => fs.writeFileSync(STATE, JSON.stringify(s));
let offset = 0; // the test clock, in ms ahead
const appGot = (id, text) => lines(path.join(APPS[id], 'prompts.jsonl')).filter((p) => p.text.includes(text));
const claudeGot = (text) => lines(FC_LOG).filter((l) => l.turn && !l.refused && l.text.includes(text));
claude({});

const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
const bin = (id, ...more) => JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), APPS[id], ...more]);
let engine;
const startEngine = async () => {
engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: {
    ...process.env, ...smokeHome(tmp), OPENAI_API_KEY: '', CODEX_API_KEY: '', XAI_API_KEY: '', GEMINI_API_KEY: '', GOOGLE_API_KEY: '', ANTHROPIC_API_KEY: '', OASIS_PLAN_MOVE: '', OASIS_PLAN_TICK_MS: '500', OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_FAKE_CLOCK: '1',
    OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SCHEDULE_START_MS: '3600000',
    OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: STATE, FAKE_CLAUDE_LOG: FC_LOG,
    OASIS_CODEX_BIN: bin('codex', '--codex-modes'), OASIS_GROK_BIN: bin('grok'), OASIS_GEMINI_BIN: bin('gemini', '--agy-models'), OASIS_HERMES_BIN: bin('hermes'),
    OASIS_LOCAL_MODEL_URL: 'http://127.0.0.1:9/v1', CODEX_HOME: path.join(tmp, 'codex-home'),
  },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
for (let i = 0; i < 150 && !(await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)); i++) await sleep(100);
};
const stopEngine = async () => {
  const gone = new Promise((r) => engine.once('exit', r));
  await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'shutdown' }) }).catch(() => {});
  const t = setTimeout(() => engine.kill(), 5000);
  if (engine.exitCode === null) await gone;
  clearTimeout(t);
};

try {
  const events = []; const replies = new Map(); let n = 0;
  let ws;
  const connect = async () => {
  ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); else if (m.type === 'reply') replies.get(m.id)?.(m); else if (m.type === 'event') events.push(m.event); }); });
  };
  await startEngine();
  await connect();
  const cmd = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); }); if (!r.ok) throw new Error(r.error); return r.data && typeof r.data === 'object' && 'data' in r.data ? r.data.data : r.data; };
  const until = async (pred, ms, what) => { const end = Date.now() + ms; for (;;) { const v = pred(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); } };
  let roster = []; // the file may be mid-write: then the last good reading stands
  const rosterOf = (id) => { try { const j = JSON.parse(fs.readFileSync(ROSTER, 'utf8')); roster = j.agents || j; } catch { /* mid-write */ } return roster.find((x) => x.id === id) || null; };
  const on = (id, runtime) => { const r = rosterOf(id); return r && (r.runtime || 'claude') === runtime; };
  const notes = (id, re) => events.filter((e) => e.agentId === id && e.kind === 'notice' && re.test(e.text || '')).length;
  const ahead = async (ms) => { offset += ms; await cmd('clock', { advanceMs: ms }); };

  await cmd('planMove', { mode: 'app', app: 'gemini' });
  /** The state of the stand-in Claude: what it reports to an agent with no mode of its own, and whether its plan is out. */
  let reports = 'default'; let out = false; const modes = {}; const noBypass = []; // by session: what it reports stays its own
  const claudeIs = (r, o = out) => { reports = r; out = o; const u = { resetsAt: Math.floor((Date.now() + offset) / 1000 + 3 * 3600), window: 'five_hour' }; claude({ mode: reports, modes, noBypass, ...(out ? { out: { a: u, b: u, cli: u } } : {}) }); };
  const ends = (id) => events.filter((e) => e.agentId === id && e.kind === 'turn.end').length;
  const said = async (a, text) => { const before = ends(a.id); await cmd('send', { agentId: a.id, text }); await until(() => ends(a.id) > before, 20000, `${a.name}'s answer to "${text}"`); };
  const summon = async (name, mode, own) => { claudeIs(mode); const a = await cmd('spawnAgent', { name, cwd: DESK, ...(own ? { permissionMode: own } : {}) }); await said(a, `hello from ${name}`); modes[await until(() => rosterOf(a.id)?.sessionId, 5000, "its session")] = mode; return a; };
  /** How the prompt with this text arrived: { app, mode in effect, its start flags }. */
  const got = (text) => { for (const app of Object.keys(APPS)) { const p = appGot(app, text)[0]; if (p) return { app, mode: p.mode, args: p.args.join(' ') }; } return null; };
  const cards = (id) => events.filter((e) => e.agentId === id && e.kind === 'permission.request').length;
  const free = (g) => /dangerously-skip-permissions|always-approve/.test(g.args) || g.mode === 'agent-full-access';

  // 1. Claude's plan runs out under agents that ran in every mode; Gemini takes them.
  const all = {};
  for (const mode of ['default', 'plan', 'acceptEdits', 'dontAsk', 'auto', 'bypassPermissions']) all[mode] = await summon(`N-${mode}`, mode);
  const own = await summon('Own', 'default', 'bypassPermissions');
  // Set to bypass, but his or his company's Claude settings forbid that: Claude says it asks (Hacker's log 2113).
  noBypass.push('*');
  const barred = await summon('Barred', 'default', 'bypassPermissions');
  noBypass.splice(0, 1, rosterOf(barred.id).sessionId);
  const odd = await summon('Odd', 'auto'); const his = await summon('His', 'auto');
  // It ran in bypass, its program is gone, and he picks "ask" while it is: his pick counts, not the old report.
  const late = await summon('Late', 'bypassPermissions');
  process.kill(await until(() => rosterOf(late.id)?.pid, 5000, "Late's program"));
  await until(() => events.some((e) => e.agentId === late.id && e.kind === 'exit'), 10000, "Late's program gone");
  await cmd('setPermissionMode', { agentId: late.id, mode: 'default' });
  claudeIs('default', true);
  for (const a of [...Object.values(all), own, late, barred]) await cmd('send', { agentId: a.id, text: `PERMIT job of ${a.name}` });
  for (const [mode, a] of Object.entries(all)) {
    const g = await until(() => got(`PERMIT job of ${a.name}`), 20000, `${a.name}'s job on Gemini`);
    const wantsFree = mode === 'bypassPermissions';
    await until(() => on(a.id, 'gemini'), 5000, `${a.name} in the roster`);
    check(`Claude ran in ${mode}: on Gemini it ${wantsFree ? 'asks nothing' : 'asks'}`, g.app === 'gemini' && free(g) === wantsFree && (rosterOf(a.id).permissionMode === 'bypassPermissions') === wantsFree, JSON.stringify({ g, r: rosterOf(a.id).permissionMode }));
    await until(() => notes(a.id, /moved to Gemini/), 5000, 'its line');
    check(`  and its line says so`, notes(a.id, wantsFree ? /It asks nothing there, as before\./ : /It asks you before it runs commands there\./) === 1);
  }
  await until(() => cards(all.default.id) === 1, 10000, 'the card');
  check('the question of the command appears as a card', cards(all.default.id) === 1);
  const ownGot = await until(() => got('PERMIT job of Own'), 20000, "Own's job");
  check('bypass set on the agent itself goes along', free(ownGot));
  const barredGot = await until(() => got('PERMIT job of Barred'), 20000, "Barred's job");
  check('bypass that Claude did not take does not go along', !free(barredGot), JSON.stringify(barredGot));
  const lateGot = await until(() => got('PERMIT job of Late'), 20000, "Late's job");
  check('"ask" picked after its program ended goes before the old report', !free(lateGot), JSON.stringify(lateGot));

  // 2. The owner's village: its file beside the roster keeps the rule from before. A broken one does not.
  const rule = path.join(tmp, 'agent-engine.auto-move-bypass.local.json');
  fs.writeFileSync(rule, '{"on": "yes"}');
  await cmd('send', { agentId: odd.id, text: 'eighth lantern' });
  const oddGot = await until(() => got('eighth lantern'), 20000, 'the odd one');
  check('an odd settings file is off', !free(oddGot), JSON.stringify(oddGot));
  fs.writeFileSync(rule, '{"on": true}');
  await cmd('send', { agentId: his.id, text: 'seventh lantern' });
  const hisGot = await until(() => got('seventh lantern'), 20000, "the owner's");
  await until(() => on(his.id, 'gemini'), 5000, 'the roster');
  check("the owner's village moves as before", free(hisGot) && rosterOf(his.id).beforeStanding?.mode === null, JSON.stringify({ hisGot, r: rosterOf(his.id) }));
  fs.rmSync(rule);

  // 3. Gemini runs out as well, and the engine restarted in between: what each was moved with goes along to Codex.
  for (const e of events.filter((x) => x.kind === 'permission.request')) await cmd('respond', { agentId: e.agentId, requestId: e.requestId, behavior: 'deny' }).catch(() => {});
  await sleep(1500);
  ws.close(); await stopEngine(); await startEngine(); await connect();
  await cmd('planMove', { mode: 'app', app: 'codex' });
  for (const mode of ['default', 'bypassPermissions']) await cmd('send', { agentId: all[mode].id, text: `AGY_LIMIT second hop of ${mode}` });
  for (const mode of ['default', 'bypassPermissions']) {
    const g = await until(() => { const p = appGot('codex', `second hop of ${mode}`)[0]; return p && { mode: p.mode }; }, 20000, `the second hop of ${mode}`);
    check(`second move, after a restart, of one that ran in ${mode}`, g.mode === (mode === 'default' ? 'read-only' : 'agent-full-access'), JSON.stringify(g));
  }

  // 4. Codex does not take its asking mode: nothing is sent to it, and the thread says why.
  fs.writeFileSync(path.join(APPS.codex, 'REFUSE_MODE'), '');
  claudeIs('default', false); await ahead(3 * 3600_000 + 60_000);
  const ref = await summon('Ref', 'default');
  claudeIs('default', true);
  await cmd('send', { agentId: ref.id, text: 'only if it asks' });
  await until(() => notes(ref.id, /nothing was sent to it/), 20000, 'the refusal in the thread');
  await sleep(2500);
  check('an app that refuses to ask gets nothing', on(ref.id, 'codex') && !appGot('codex', 'only if it asks').length);
  fs.rmSync(path.join(APPS.codex, 'REFUSE_MODE'));
  await cmd('send', { agentId: ref.id, text: 'now it asks' });
  await until(() => appGot('codex', 'now it asks').length, 20000, 'the next message');
  check('once it does, its waiting messages arrive, in the asking mode', appGot('codex', 'only if it asks').length === 1 && appGot('codex', 'now it asks')[0].mode === 'read-only', JSON.stringify(appGot('codex', 'it asks').map((p) => p.mode)));

  // 5. The refill: back on Claude exactly as before, with no mode of its own.
  claudeIs('default', false); await ahead(3 * 3600_000 + 60_000);
  await until(() => [all.default, all.bypassPermissions, ref].every((a) => on(a.id, 'claude')), 30000, 'the way back');
  await sleep(500);
  check('back home with no mode of its own, as before', [all.default, all.bypassPermissions, ref].every((a) => rosterOf(a.id).permissionMode === null && !rosterOf(a.id).planHome), JSON.stringify([all.default, all.bypassPermissions, ref].map((a) => rosterOf(a.id).permissionMode)));

  check('nothing asked for a Yes on the desktop', !(logs.join('').match(/confirm: .*/g) || []).length);
} catch (e) {
  check('the smoke ran to the end', false, `${e.message}\n${logs.join('').replaceAll(tmp, '').split('\n').filter((l) => !/ spawn /.test(l)).join('\n').slice(-6000)}`);
} finally {
  await stopEngine();
  process.exit(failed ? 1 : 0);
}
