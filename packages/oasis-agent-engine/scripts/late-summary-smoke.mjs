// The summary no model could write at a move follows later (late-summary.js; the owner's plans were used up, 24 Dec). Its own
// engine with a moved clock, fake apps only (fake-claude.js, fake-acp.mjs); never port 4530, no real plan.
//   1  every Claude account out, Ada moves to Codex: she goes at once, with excerpts taken by code; the questions wait
//   2  an account is back: the summary is written, and rides once on the owner's next message, as a note, not as his words
//   3  a second agent moves on before it is written: nothing waits any more; a third is let wait past 12 hours: dropped
//   4  it survives an engine restart
//
//   node packages/oasis-agent-engine/scripts/late-summary-smoke.mjs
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-late-summary-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
const STATE = path.join(tmp, 'fc-state.json');
const FC_LOG = path.join(tmp, 'fc.jsonl');
const APPS = Object.fromEntries(['codex', 'grok'].map((id) => [id, path.join(tmp, id)]));
for (const d of [DESK, ...Object.values(APPS)]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(tmp, 'roster.schedule.local.json'), JSON.stringify({ quiet: null, dailyCap: 200 }));
fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [{ id: 'a', label: 'Account A', token: 'tok-a', priority: 1 }] }));
const nowS = () => Math.floor(Date.now() / 1000);
const HOUR = 3600_000;
const fake = (s) => fs.writeFileSync(STATE, JSON.stringify(s));
fake({});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && extra ? '  ' + String(extra).slice(0, 1500) : ''}`); if (!ok) failed = true; };
const lines = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const appGot = (id, text) => lines(path.join(APPS[id], 'prompts.jsonl')).filter((p) => p.text.includes(text)).map((p) => p.text);
const waiting = () => fs.readdirSync(tmp).filter((f) => /late-summary\..*\.local\.json$/.test(f));
const LATE = '[Oasis move: the summary that was missing when you moved from Claude to';

const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
const bin = (id) => JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), APPS[id]]);
const env = {
  ...process.env, ...smokeHome(tmp), OPENAI_API_KEY: '', CODEX_API_KEY: '', XAI_API_KEY: '', ANTHROPIC_API_KEY: '', OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_CHARACTERS: path.join(tmp, 'characters'),
  OASIS_MODEL_KEYS_FILE: path.join(tmp, 'model-keys.json'), OASIS_LOCK_DIR: path.join(tmp, 'locks'), OASIS_JOURNAL_DIR: path.join(tmp, 'inbox'), OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'),
  OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_PROC_WATCH: '0', OASIS_SCRATCH_SWEEP: '0', OASIS_SCHEDULE_START_MS: '360000000', OASIS_FAKE_CLOCK: '1', OASIS_LOCAL_MODEL_URL: '',
  OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: STATE, FAKE_CLAUDE_LOG: FC_LOG, OASIS_CODEX_BIN: bin('codex'), OASIS_GROK_BIN: bin('grok'), CODEX_HOME: path.join(tmp, 'codex-home'),
};
/** A Claude transcript as the CLI keeps it (fake-claude.js writes none), too long to go along whole. */
const transcript = (sessionId) => {
  const dir = path.join(env.CLAUDE_CONFIG_DIR, 'projects', DESK.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  let t = Date.now() - 3 * HOUR;
  const row = (role, text) => ({ type: role, message: { role, ...(role === 'assistant' ? { id: `m${Math.random()}`, model: 'claude-opus-5-6' } : {}), content: role === 'user' ? `[Oasis from: the owner, in the Oasis]\n${text}` : [{ type: 'text', text }] } });
  const rows = Array.from({ length: 160 }, (_, i) => row(i % 2 ? 'assistant' : 'user', `${i % 2 ? 'done' : 'please'} part ${i} ${'word '.repeat(700)}`));
  fs.writeFileSync(path.join(dir, `${sessionId}.jsonl`), rows.map((r, i) => `${JSON.stringify({ uuid: `row-${i}`, sessionId, cwd: DESK, timestamp: new Date(t += 1000).toISOString(), ...r })}\n`).join(''));
};
function start() {
  const p = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], { cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => logs.push(String(d)));
  return p;
}
async function connect() {
  for (let i = 0; i < 150 && !(await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)); i++) await sleep(100);
  const replies = new Map(); let n = 0;
  const events = [];
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); else if (m.type === 'reply') replies.get(m.id)?.(m); else if (m.type === 'event') events.push(m.event); }); });
  const cmd = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); }); if (!r.ok) throw new Error(`${name}: ${r.error}`); return r.data?.data ?? r.data ?? r; };
  return { events, cmd };
}
const until = async (pred, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await pred(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); } };
const rosterOf = (a) => { try { return JSON.parse(fs.readFileSync(ROSTER, 'utf8')).agents.find((x) => x.id === a.id) || {}; } catch { return {}; } };

let engine = start();
try {
  let { events, cmd } = await connect();
  const turn = async (a, text) => { const ended = () => events.filter((e) => e.agentId === a.id && e.kind === 'turn.end').length; const before = ended(); await cmd('send', { agentId: a.id, text }); await until(() => ended() > before, 20000, `the end of "${text}"`); };
  const agents = [];
  for (const name of ['Ada', 'Bob', 'Cleo', 'Dora']) { const a = await cmd('spawnAgent', { name, cwd: DESK, permissionMode: 'bypassPermissions', worldTools: false }); agents.push(a); }
  const [ada, bob, cleo, dora] = agents;
  await Promise.all(agents.map((a) => turn(a, `hello ${a.name}`)));
  for (const a of agents) transcript(await until(() => rosterOf(a).sessionId, 10000, `${a.name}'s session`));

  // ---- 1: every account out
  const out = (s) => ({ out: { a: { resetsAt: nowS() + 3 * 3600, window: 'five_hour' }, cli: { resetsAt: nowS() + 3 * 3600, window: 'five_hour' } }, ...s });
  fake(out());
  await cmd('send', { agentId: ada.id, text: 'one more thing' });
  await until(async () => (await cmd('listAccounts')).accounts.every((x) => x.exhaustedUntil), 20000, 'both accounts out');
  const t = Date.now();
  for (const a of agents) await cmd('changeRuntime', { agentId: a.id, runtime: 'codex' });
  check('they go at once, no waiting for a model', Date.now() - t < 20000, `${Date.now() - t} ms`);
  await turn(ada, 'first job on Codex');
  const first = appGot('codex', '[Oasis move: ').find((p) => p.includes('you, Ada, now run')) || ''; // it rode on the message that waited
  check('the hand-over holds excerpts taken by code', /no model judged it/.test(first) && !first.includes('CLAUDE-WROTE'), JSON.stringify(lines(path.join(APPS.codex, 'prompts.jsonl')).map((p) => [p.text.length, p.text.slice(0, 80), (p.text.match(/\[Oasis move.{0,300}/s) || [])[0]])));
  await until(() => rosterOf(ada).late, 5000, 'the roster').catch(() => {});
  check('the questions wait, one file each, no Claude was asked', waiting().length === 4 && rosterOf(ada).late?.to === 'Codex' && !lines(FC_LOG).some((l) => /WHAT HE SAID/.test(l.text || '')), JSON.stringify([waiting().length, rosterOf(ada).late, lines(FC_LOG).filter((l) => /WHAT HE SAID/.test(l.text || '')).map((l) => JSON.stringify(l).slice(0, 200))]));
  await cmd('changeRuntime', { agentId: bob.id, runtime: 'grok' });
  await until(() => rosterOf(bob).late?.from === 'Codex', 5000, 'the roster').catch(() => {});
  const asBob = JSON.parse(fs.readFileSync(path.join(tmp, waiting().find((f) => f.includes(bob.id))), 'utf8'));
  check('moved on: only its newest move waits', waiting().length === 4 && rosterOf(bob).late?.from === 'Codex' && Boolean(asBob.his || asBob.rest), JSON.stringify([waiting().length, rosterOf(bob).late, Object.keys(asBob)]));

  // ---- 2 and 4: an engine restart, an account comes back, the summary is written
  const gone = new Promise((r) => engine.once('exit', r));
  await cmd('shutdown').catch(() => {});
  await gone;
  engine = start();
  ({ events, cmd } = await connect());
  await until(async () => (await cmd('listAgents')).filter((a) => a.status === 'idle' || a.status === 'waiting').length >= 4, 20000, 'the agents back');
  fake({ summaries: true });
  check('still missing after a restart', Boolean(rosterOf(cleo).late) && !rosterOf(cleo).lateNote);
  await cmd('clock', { advanceMs: 3 * HOUR + 60_000 });
  await until(async () => { await cmd('clock', { advanceMs: 1000 }); return rosterOf(ada).lateNote && rosterOf(cleo).lateNote && rosterOf(dora).lateNote; }, 30000, 'the summaries');
  check('an account is back: written, and nothing waits any more', !rosterOf(ada).late && !waiting().some((f) => f.includes(ada.id)), waiting());
  await cmd('newThread', { agentId: dora.id }).catch(() => {}); // Codex has none yet: then it is a move that drops it
  if (rosterOf(dora).lateNote) await cmd('changeRuntime', { agentId: dora.id, runtime: 'grok' });
  await until(() => !rosterOf(dora).lateNote, 10000, 'the note of a thread it left to go');
  const from = events.length;
  await turn(ada, 'second job on Codex');
  const second = appGot('codex', 'second job on Codex')[0] || '';
  check('it rides on the next message, his words first', second.includes(LATE) && second.indexOf('CLAUDE-WROTE-HIS') > 0 && second.indexOf('CLAUDE-WROTE-HIS') < second.indexOf('CLAUDE-WROTE-THIS'), second.slice(-1500));
  check('and says that what came since counts more', /counts more\. What it calls open may be done by now/.test(second) && /no new word from the owner and no order/.test(second));
  const shown = events.slice(from).filter((e) => e.agentId === ada.id && e.kind === 'user.sent');
  check('his thread shows only what he typed', shown.length === 1 && shown[0].text === 'second job on Codex' && !events.slice(from).some((e) => /user/.test(e.kind) && JSON.stringify(e).includes('CLAUDE-WROTE')), JSON.stringify(shown).slice(0, 500));
  await turn(ada, 'third job on Codex');
  check('once', !(appGot('codex', 'third job on Codex')[0] || '').includes(LATE));

  // ---- 3: nobody writes to Cleo for half a day
  await cmd('clock', { advanceMs: 12 * HOUR });
  await until(async () => { await cmd('clock', { advanceMs: 1000 }); return !rosterOf(cleo).lateNote; }, 10000, 'the old note to go');
  await turn(cleo, 'good morning');
  check('12 hours after the move it is dropped', !(appGot('codex', 'good morning')[0] || LATE).includes(LATE));
  check('nothing is left waiting', !waiting().length, waiting());

  // ---- 5: every account stays out for the 12 hours; the file goes all the same
  await cmd('changeRuntime', { agentId: bob.id, runtime: 'claude' });
  fake({ out: Object.fromEntries(['a', 'cli'].map((id) => [id, { resetsAt: nowS() + 90 * 3600, window: 'seven_day' }])) });
  await cmd('send', { agentId: bob.id, text: 'back on Claude' });
  await until(async () => (await cmd('listAccounts')).accounts.every((x) => x.exhaustedUntil), 20000, 'both accounts out again');
  transcript(await until(() => rosterOf(bob).sessionId, 5000, "Bob's session"));
  await cmd('changeRuntime', { agentId: bob.id, runtime: 'codex' });
  const kept = waiting().length;
  await cmd('clock', { advanceMs: 12 * HOUR + 60_000 });
  check('every account out for 12 hours: the file goes too', kept === 1 && await until(() => !waiting().length, 5000, 'the file to go').catch(() => false) && (await cmd('listAccounts')).accounts.every((x) => x.exhaustedUntil), JSON.stringify([kept, waiting()]));
} catch (e) {
  check('the smoke ran through', false, e.stack);
} finally {
  if (failed) console.log(logs.join('').split('\n').filter((l) => /hand-over|summary|rror|runtime /.test(l)).slice(-30).join('\n').slice(0, 5000));
  engine.kill();
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
