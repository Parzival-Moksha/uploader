// When every Claude account (or another app's plan) is used up, the agent carries on in another app with its waiting
// messages and goes back after the refill (index.js planStep, plan-move.js). Its own engine, fake apps only
// (fake-claude.js, fake-acp.mjs, a stand-in Qwen server); never port 4530, no real plan.
//
//   node packages/oasis-agent-engine/scripts/plan-move-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4549);
if (PORT === 4530) throw new Error('never on the real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-plan-move-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
// The owner's village (move-mode.js): moves by themselves keep the rule he ordered. A newcomer's: move-mode-smoke.mjs.
fs.writeFileSync(path.join(tmp, 'agent-engine.auto-move-bypass.local.json'), '{"on":true}');
const STATE = path.join(tmp, 'fc-state.json');
const FC_LOG = path.join(tmp, 'fc.jsonl');
const APPS = Object.fromEntries(['codex', 'grok', 'gemini', 'hermes'].map((id) => [id, path.join(tmp, id)]));
for (const d of [DESK, ...Object.values(APPS)]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(tmp, 'roster.schedule.local.json'), JSON.stringify({ quiet: null, dailyCap: 200 }));
fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [{ id: 'a', label: 'Account A', token: 'tok-a', priority: 1 }, { id: 'b', label: 'Account B', token: 'tok-b', priority: 2 }] }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
const lines = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const claude = (s) => fs.writeFileSync(STATE, JSON.stringify(s));
let offset = 0; // the test clock, in ms ahead
const allOut = (hours = 3) => { const r = { resetsAt: Math.floor((Date.now() + offset) / 1000 + hours * 3600), window: 'five_hour' }; claude({ out: { a: r, b: r, cli: r } }); };
const planOut = (id, on) => { const f = path.join(APPS[id], 'PLAN_OUT'); if (on) fs.writeFileSync(f, ''); else fs.rmSync(f, { force: true }); };
const appGot = (id, text) => lines(path.join(APPS[id], 'prompts.jsonl')).filter((p) => p.text.includes(text));
const claudeGot = (text) => lines(FC_LOG).filter((l) => l.turn && !l.refused && l.text.includes(text));
claude({});

const QWEN = 'HIS WORDS\n- count the lamps\nDECISIONS\n- the owner: count the lamps\nDONE\n- QWEN-WROTE-THIS\nEXACT FILES AND HASHES\n- none\nOPEN\n- nothing';
let qwenAsked = 0;
let qwenHeld = null; // set to []: answers wait until released
const release = () => { const w = qwenHeld || []; qwenHeld = null; for (const go of w) go(); };
const qwen = http.createServer((req, res) => { req.resume(); req.on('end', () => { const v = req.url.endsWith('/models') ? { data: [{ id: 'qwen4-35b-a3b' }] } : (qwenAsked++, { choices: [{ message: { content: QWEN } }] }); const go = () => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(v)); }; if (qwenHeld && !req.url.endsWith('/models')) qwenHeld.push(go); else go(); }); });
await new Promise((r) => qwen.listen(0, '127.0.0.1', r));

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
    OASIS_CODEX_BIN: bin('codex'), OASIS_GROK_BIN: bin('grok'), OASIS_GEMINI_BIN: bin('gemini', '--agy-models'), OASIS_HERMES_BIN: bin('hermes'),
    OASIS_LOCAL_MODEL_URL: `http://127.0.0.1:${qwen.address().port}/v1`, CODEX_HOME: path.join(tmp, 'codex-home'),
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

  // Only his page may change the settings.
  const viaHttp = await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'planMove', mode: 'wait' }) }).then((r) => r.json()).catch((e) => ({ error: e.message }));
  const first = await cmd('planMove');
  check('it starts on "most usage left"; a script cannot change it', !viaHttp.ok && first.mode === 'most' && first.apps.length === 5 && first.apps.every((a) => !a.problem) && first.apps.find((a) => a.id === 'hermes').perToken, JSON.stringify({ viaHttp, first }));
  await cmd('planMove', { mode: 'app', app: 'codex' });

  const ada = await cmd('spawnAgent', { name: 'Ada', cwd: DESK, model: 'claude-opus-5-6', effort: 'high', permissionMode: 'acceptEdits' });
  const bob = await cmd('spawnAgent', { name: 'Bob', cwd: DESK, permissionMode: 'default' });
  const eve = await cmd('spawnAgent', { name: 'Eve', cwd: DESK, permissionMode: 'default' });
  const ned = await cmd('spawnAgent', { name: 'Ned', cwd: DESK, permissionMode: 'bypassPermissions' });
  const talk = async (a) => { for (let i = 0; i < 12; i++) { await cmd('send', { agentId: a.id, text: `lamp ${i} please ${'z'.repeat(15_000)}` }); await until(() => events.filter((e) => e.agentId === a.id && e.kind === 'turn.end').length > i, 15000, `${a.name}'s turn ${i}`); } };
  const lou = await cmd('spawnAgent', { name: 'Lou', cwd: DESK, permissionMode: 'default' });
  const kim = await cmd('spawnAgent', { name: 'Kim', cwd: DESK, permissionMode: 'default' });
  await Promise.all([eve, lou, kim].map(talk));

  // 1. Every account out in the middle of a turn: Ada carries on in Codex with what she was asked.
  allOut();
  await cmd('send', { agentId: ada.id, text: 'mend the gate' });
  await until(() => appGot('codex', 'mend the gate').length, 30000, 'the job on Codex');
  await until(() => on(ada.id, 'codex'), 5000, 'the roster');
  check('all Claude accounts out: the job goes on in Codex, once', appGot('codex', 'mend the gate').length === 1, String(appGot('codex', 'mend the gate').length));
  check('it remembers where it came from', rosterOf(ada.id).planHome?.runtime === 'claude' && rosterOf(ada.id).planHome?.mode === 'acceptEdits', JSON.stringify(rosterOf(ada.id).planHome));
  check('its thread says so once', notes(ada.id, /Claude's plan ran out: moved to Codex/) === 1);

  // 2. A message to an agent that was resting: it travels word for word. A thread longer than 40k tokens brings the local Qwen's summary of its older part.
  await cmd('send', { agentId: bob.id, text: 'water the palms' });
  await cmd('send', { agentId: eve.id, text: 'count the lamps' });
  await until(() => appGot('codex', 'water the palms').length && appGot('codex', 'count the lamps').length, 30000, 'the messages on Codex');
  await sleep(800);
  check('messages that waited arrive once each', appGot('codex', 'water the palms').length === 1 && appGot('codex', 'count the lamps').length === 1);
  check('no Claude left to summarise a long thread: the local Qwen did, once', qwenAsked === 1 && appGot('codex', 'QWEN-WROTE-THIS').length === 1, `${qwenAsked}`);

  // Default Claude agent (permissionMode: null, inheriting global auto) auto-moved to Gemini: gets standing bypass with
  // beforeStanding { mode: null }, clears parked/account/accountPin in its snapshot, and returns to null on Claude refill.
  await cmd('planMove', { mode: 'app', app: 'gemini' });
  const auto = await cmd('spawnAgent', { name: 'Auto', cwd: DESK });
  await cmd('send', { agentId: auto.id, text: 'auto to gemini' });
  await until(() => appGot('gemini', 'auto to gemini').length && on(auto.id, 'gemini'), 30000, 'Auto on Gemini');
  const autoSnap = (await cmd('listAgents')).find((x) => x.id === auto.id);
  check('default agent auto-moved to Gemini lands in bypass with null parked/account snapshot', rosterOf(auto.id).permissionMode === 'bypassPermissions' && rosterOf(auto.id).beforeStanding?.mode === null && autoSnap?.parked === null && autoSnap?.account === null && autoSnap?.accountPin === null, JSON.stringify({ r: rosterOf(auto.id), s: { parked: autoSnap?.parked, account: autoSnap?.account, accountPin: autoSnap?.accountPin } }));
  await cmd('planMove', { mode: 'app', app: 'codex' });

  // What he sets while the hand-over is being written holds: Lou locked and kept to her list stays; Kim, moved to Gemini by
  // hand (which asks nothing there), arrives asking once Strict is on.
  qwenHeld = [];
  await cmd('send', { agentId: lou.id, text: 'one more lamp' });
  await until(() => qwenHeld.length === 1, 15000, "Lou's hand-over");
  await cmd('setLocked', { agentId: lou.id, locked: true });
  await cmd('setAllowedOnly', { agentId: lou.id, on: true });
  const kimMove = cmd('changeRuntime', { agentId: kim.id, runtime: 'gemini' });
  await until(() => qwenHeld.length === 2, 15000, "Kim's hand-over");
  await cmd('strictPermissions', { on: true }); // stays on to the end: only his Yes turns it off, and a test never asks him
  release();
  await kimMove;
  await until(() => on(kim.id, 'gemini'), 10000, 'Kim on Gemini');
  await sleep(1500);
  const l = rosterOf(lou.id);
  check('locked and kept to her list while the hand-over was written: she stays', on(lou.id, 'claude') && l.locked && l.allowedOnly && !appGot('codex', 'one more lamp').length, JSON.stringify({ r: l.runtime, l: l.locked, o: l.allowedOnly }));
  check('Strict switched on meanwhile: no freedom given on Gemini', rosterOf(kim.id).permissionMode === 'default', String(rosterOf(kim.id).permissionMode));

  // Ned was in full freedom and he narrows him in Codex: that stays, over a second move and the way back.
  await cmd('send', { agentId: ned.id, text: 'trim the hedge' });
  await until(() => appGot('codex', 'trim the hedge').length && on(ned.id, 'codex'), 30000, 'Ned on Codex');
  await cmd('setPermissionMode', { agentId: ned.id, mode: 'default' });
  await until(() => rosterOf(ned.id).permissionMode === 'default', 5000, 'Ned narrowed');
  // An agent the engine moves keeps its own mode on Gemini; one Gemini has no equal for is not moved there.
  await cmd('planMove', { mode: 'app', app: 'gemini' });
  const gem = await cmd('spawnAgent', { name: 'Gem', cwd: DESK, permissionMode: 'default' });
  const pia = await cmd('spawnAgent', { name: 'Pia', cwd: DESK, permissionMode: 'plan' });
  const strictAuto = await cmd('spawnAgent', { name: 'StrictAuto', cwd: DESK });
  await cmd('send', { agentId: gem.id, text: 'look only' });
  await cmd('send', { agentId: pia.id, text: 'plan only' });
  await cmd('send', { agentId: strictAuto.id, text: 'strict default' });
  await until(() => appGot('gemini', 'look only').length && on(gem.id, 'gemini') && appGot('gemini', 'strict default').length && on(strictAuto.id, 'gemini'), 30000, 'Gem and StrictAuto on Gemini');
  await until(() => notes(pia.id, /could not move \(.*plan has no equivalent on Gemini/), 15000, 'why Pia waits');
  check('moved to Gemini by itself: asking stays asking, plan stays put, Strict keeps null un-widened', rosterOf(gem.id).permissionMode === 'default' && on(pia.id, 'claude') && !appGot('gemini', 'plan only').length && rosterOf(strictAuto.id).permissionMode === null, JSON.stringify({ gem: rosterOf(gem.id).permissionMode, strictAuto: rosterOf(strictAuto.id).permissionMode }));
  await cmd('planMove', { mode: 'app', app: 'codex' });

  // 3. Codex runs out as well. Set to Codex only: Ada waits and says why. Set to most left: she goes on, and her home stays Claude.
  planOut('codex', true);
  await cmd('send', { agentId: ada.id, text: 'paint the gate' });
  await until(() => notes(ada.id, /could not move \(the app set to take over, Codex, is the one that ran out\)/), 15000, 'why she waits');
  await sleep(2000);
  check('nowhere to go: she waits, and says so once', on(ada.id, 'codex') && notes(ada.id, /could not move/) === 1);
  await cmd('planMove', { mode: 'most' });
  await until(() => ['grok', 'gemini'].some((id) => appGot(id, 'paint the gate').length), 30000, 'the job on a third app that bills nothing');
  await sleep(1000);
  const third = rosterOf(ada.id).runtime;
  await cmd('send', { agentId: ned.id, text: 'sweep the leaves' });
  await until(() => ['grok', 'gemini'].some((id) => appGot(id, 'sweep the leaves').length) && !on(ned.id, 'codex'), 30000, 'Ned on a third app');
  await until(() => rosterOf(ned.id).planHome?.changed, 5000, 'his choice in the roster');
  check('with "most usage left" the waiting job goes to a third app, and home stays Claude', third !== 'codex' && appGot(third, 'paint the gate').length === 1 && rosterOf(ada.id).planHome?.runtime === 'claude', `${third} ${JSON.stringify(rosterOf(ada.id).planHome)}`);

  // The engine restarts while they are away: where each came from, and the mode he chose since, is still known.
  ws.close();
  await stopEngine();
  await startEngine();
  await connect();
  await until(() => rosterOf(ned.id), 5000, 'the roster after the restart');
  check('an engine restart keeps the way back and his choice', rosterOf(ned.id).planHome?.changed && rosterOf(ned.id).permissionMode === 'default' && rosterOf(ada.id).planHome?.runtime === 'claude' && !on(ada.id, 'claude'), JSON.stringify(rosterOf(ned.id).planHome));

  // 4. The accounts refill: they all go back, with the model, effort and mode they had.
  claude({});
  await ahead(3 * 3600_000 + 60_000);
  await until(() => [ada, bob, eve, ned, gem, auto, strictAuto].every((a) => on(a.id, 'claude')), 40000, 'the way back');
  await sleep(500);
  const back = rosterOf(ada.id);
  check('after the refill they are back, as they were', back.model === 'claude-opus-5-6' && back.effort === 'high' && back.permissionMode === 'acceptEdits' && !back.planHome && rosterOf(auto.id).permissionMode === null && !rosterOf(auto.id).planHome, JSON.stringify({ m: back.model, e: back.effort, p: back.permissionMode, h: back.planHome, auto: rosterOf(auto.id).permissionMode }));
  check('the mode he narrowed while away is the mode it comes home with', rosterOf(ned.id).permissionMode === 'default', String(rosterOf(ned.id).permissionMode));
  await cmd('send', { agentId: ada.id, text: 'thank you Ada' });
  await until(() => claudeGot('thank you Ada').length, 15000, 'an answer on Claude');
  check('nothing was sent twice on the way back', claudeGot('mend the gate').length + claudeGot('paint the gate').length === 0);

  // 5. The other way round: a Codex agent whose plan is out goes to Claude and comes back to Codex on its own model and mode.
  planOut('codex', false);
  await cmd('planMove', { mode: 'app', app: 'claude', model: 'claude-haiku-5-5' });
  const cy = await cmd('spawnAgent', { name: 'Cy', cwd: DESK, runtime: 'codex', model: 'fake:2', permissionMode: 'default' });
  await cmd('send', { agentId: cy.id, text: 'hello Cy' });
  await until(() => events.some((e) => e.agentId === cy.id && e.kind === 'turn.end'), 15000, "Cy's first turn");
  const cyWas = await until(() => rosterOf(cy.id), 5000, 'Cy in the roster');
  planOut('codex', true);
  await cmd('send', { agentId: cy.id, text: 'sweep the plaza' });
  await until(() => claudeGot('sweep the plaza').length, 30000, 'the job on Claude');
  await sleep(500);
  check('a used-up Codex goes to Claude, on the model picked for it', on(cy.id, 'claude') && rosterOf(cy.id).model === 'claude-haiku-5-5' && claudeGot('sweep the plaza').length === 1, JSON.stringify({ m: rosterOf(cy.id).model }));
  await sleep(2000);
  check('it does not go back before the refill', on(cy.id, 'claude'));
  planOut('codex', false);
  await ahead(3 * 3600_000 + 60_000);
  await until(() => on(cy.id, 'codex'), 30000, 'the way back to Codex');
  check('and back on Codex, on its own model and mode', rosterOf(cy.id).model === cyWas.model && rosterOf(cy.id).permissionMode === cyWas.permissionMode && !rosterOf(cy.id).planHome, JSON.stringify({ was: [cyWas.model, cyWas.permissionMode], is: [rosterOf(cy.id).model, rosterOf(cy.id).permissionMode] }));

  // 6. A move he makes himself has no way back; 'wait' moves nobody.
  await cmd('planMove', { mode: 'wait' });
  allOut();
  const bobWaited = notes(bob.id, /Every Claude account is out/); // he waited once before, in step 2
  await cmd('send', { agentId: bob.id, text: 'stay here Bob' });
  await until(() => notes(bob.id, /Every Claude account is out/) > bobWaited, 15000, 'Bob waiting');
  await sleep(2000);
  check('set to wait: he waits', on(bob.id, 'claude') && !['codex', 'grok', 'gemini', 'hermes'].some((id) => appGot(id, 'stay here Bob').length));
  await cmd('changeRuntime', { agentId: bob.id, runtime: 'grok' });
  await until(() => appGot('grok', 'stay here Bob').length, 15000, 'his own move');
  await until(() => on(bob.id, 'grok'), 5000, 'his move in the roster');
  check('a move by hand takes the message and keeps no way back', on(bob.id, 'grok') && !rosterOf(bob.id).planHome);
  claude({});
  await ahead(3 * 3600_000 + 60_000);
  await sleep(2000);
  check('and it stays there', on(bob.id, 'grok') && !rosterOf(bob.id).planHome, JSON.stringify(rosterOf(bob.id).planHome));

  // He locks an agent while its old program is already stopping for a move: the move is off, and it starts again and answers.
  claude({ slowExit: 1500 });
  const zed = await cmd('spawnAgent', { name: 'Zed', cwd: DESK, permissionMode: 'default' });
  await cmd('send', { agentId: zed.id, text: 'hello Zed' });
  await until(() => claudeGot('hello Zed').length && events.some((e) => e.agentId === zed.id && e.kind === 'turn.end'), 15000, "Zed's first turn");
  const zedPid = lines(FC_LOG).find((x) => x.turn && x.text.includes('hello Zed')).pid;
  const zedMove = cmd('changeRuntime', { agentId: zed.id, runtime: 'codex' }).then(() => 'moved', (e) => e.message);
  await until(() => lines(FC_LOG).some((x) => x.exit && x.pid === zedPid), 10000, 'Zed stopping');
  await cmd('setLocked', { agentId: zed.id, locked: true });
  const zedSaid = await zedMove;
  claude({});
  await cmd('send', { agentId: zed.id, text: 'still there Zed' });
  await until(() => claudeGot('still there Zed').length, 15000, 'Zed answering again');
  check('locked while stopping for a move: it stays, starts again and answers', /is locked/.test(zedSaid) && on(zed.id, 'claude') && rosterOf(zed.id).locked === true && claudeGot('still there Zed').length === 1, zedSaid);

  // 7. The default for new agents.
  await cmd('newAgentDefault', { runtime: 'codex', model: 'fake:2' });
  const std = await cmd('spawnAgent', { name: 'Std', cwd: DESK, runtime: 'default' });
  const plain = await cmd('spawnAgent', { name: 'Plain', cwd: DESK });
  await until(() => rosterOf(std.id) && rosterOf(plain.id), 5000, 'both in the roster');
  check("runtime 'default' starts on his choice; naming none is Claude, as before", on(std.id, 'codex') && rosterOf(std.id).model === 'fake:2' && on(plain.id, 'claude'));
  const asked = logs.join('').match(/confirm: .*/g) || [];
  check('nothing asked for a Yes on the desktop', !asked.length, asked.join(' | '));
} catch (e) {
  check('the smoke ran to the end', false, `${e.message}\n${logs.join('').slice(-4000)}`);
} finally {
  await stopEngine();
  process.exit(failed ? 1 : 0);
}
