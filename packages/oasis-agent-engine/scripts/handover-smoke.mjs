// What an agent knows after it moved to another app (move-brief.js; the owner, 24 Dec): its thread whole when it fits in 40k
// tokens, else owner first, a summary of what does not fit, and where the whole thread lies. Its own engine,
// fake apps only (fake-claude.js, fake-acp.mjs, a stand-in Qwen server); never port 4530, no real plan.
//
//   node packages/oasis-agent-engine/scripts/handover-smoke.mjs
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-handover-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const DESK = path.join(tmp, 'desk');
const STATE = path.join(tmp, 'fc-state.json');
const FC_LOG = path.join(tmp, 'fc.jsonl');
const APPS = Object.fromEntries(['codex', 'grok', 'pi'].map((id) => [id, path.join(tmp, id)]));
for (const d of [DESK, ...Object.values(APPS)]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(tmp, 'roster.schedule.local.json'), JSON.stringify({ quiet: null, dailyCap: 200 }));
fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [{ id: 'a', label: 'Account A', token: 'tok-a', priority: 1 }] }));
fs.writeFileSync(STATE, '{}');
const SECRET = 'smoke-secret-value-0123456789';
const SHORT_KEY = 'fake-0123456789'; // saved under a name in the Oasis, 15 characters
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && extra ? '  ' + String(extra).slice(0, 600) : ''}`); if (!ok) failed = true; };
const lines = (file) => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } };
const appGot = (id, text) => lines(path.join(APPS[id], 'prompts.jsonl')).filter((p) => p.text.includes(text)).map((p) => p.text);
const claudeGot = (text) => lines(FC_LOG).filter((l) => l.turn && !l.refused && l.text.includes(text)).map((l) => l.move);

const asked = [];
const qwen = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    if (body) asked.push(JSON.parse(body).messages[0].content);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(req.url.endsWith('/models') ? { data: [{ id: 'qwen4-35b-a3b' }] } : { choices: [{ message: { content: 'HIS WORDS\n- QWEN-WROTE-HIS\nDECISIONS\n- red doors\nDONE\n- QWEN-WROTE-THIS\nEXACT FILES AND HASHES\n- src/door.ts\nOPEN\n- the handle' } }] }));
  });
});
await new Promise((r) => qwen.listen(0, '127.0.0.1', r));

const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
const bin = (id) => JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), APPS[id]]);
const env = {
  OASIS_MODEL_KEYS_FILE: path.join(tmp, 'model-keys.json'),
  ...process.env, ...smokeHome(tmp), OPENAI_API_KEY: '', CODEX_API_KEY: '', XAI_API_KEY: '', ANTHROPIC_API_KEY: '', SMOKE_API_KEY: SECRET, OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_CHARACTERS: path.join(tmp, 'characters'),
  OASIS_LOCK_DIR: path.join(tmp, 'locks'), OASIS_JOURNAL_DIR: path.join(tmp, 'inbox'), OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'),
  OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SCHEDULE_START_MS: '3600000',
  OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: STATE, FAKE_CLAUDE_LOG: FC_LOG,
  OASIS_CODEX_BIN: bin('codex'), OASIS_GROK_BIN: bin('grok'), OASIS_PI_BIN: bin('pi'), 
  OASIS_LOCAL_MODEL_URL: `http://127.0.0.1:${qwen.address().port}/v1`, CODEX_HOME: path.join(tmp, 'codex-home'),
};
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], { cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
for (let i = 0; i < 150 && !(await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)); i++) await sleep(100);

/** A Claude transcript as the CLI keeps it (fake-claude.js writes none), where the engine looks for it. */
const transcript = (sessionId, rows) => {
  const dir = path.join(env.CLAUDE_CONFIG_DIR, 'projects', DESK.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}.jsonl`);
  let t = Date.now() - 3600_000;
  fs.writeFileSync(file, rows.map((r, i) => `${JSON.stringify({ uuid: `row-${i}`, sessionId, cwd: DESK, timestamp: new Date(t += 1000).toISOString(), ...r })}\n`).join(''));
  return file;
};
const typed = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const user = (text) => typed(`[Oasis from: the owner, in the Oasis]\n${text}`);
const reply = (...content) => ({ type: 'assistant', message: { id: `msg_${Math.random()}`, role: 'assistant', model: 'claude-opus-5-6', content } });
const say = (text) => ({ type: 'text', text });

try {
  const replies = new Map(); let n = 0;
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  const events = [];
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); else if (m.type === 'reply') replies.get(m.id)?.(m); else if (m.type === 'event') events.push(m.event); }); });
  const cmd = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); }); if (!r.ok) throw new Error(r.error); return r.data && typeof r.data === 'object' && 'data' in r.data ? r.data.data : r.data; };
  const until = async (pred, ms, what) => { const end = Date.now() + ms; for (;;) { const v = pred(); if (v) return v; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); } };
  const turn = async (a, text) => { const before = events.filter((e) => e.agentId === a.id && e.kind === 'turn.end').length; await cmd('send', { agentId: a.id, text }); await until(() => events.filter((e) => e.agentId === a.id && e.kind === 'turn.end').length > before, 20000, `${a.name}: ${text}`); };
  const spawnIn = async (name) => { const a = await cmd('spawnAgent', { name, cwd: DESK, permissionMode: 'default' }); await turn(a, `hello ${name}`); return a; };
  const rosterOf = (a) => { try { const j = JSON.parse(fs.readFileSync(ROSTER, 'utf8')); return (j.agents || j).find((x) => x.id === a.id) || {}; } catch { return {}; } };
  const sessionOf = (a) => until(() => rosterOf(a).sessionId, 10000, `${a.name}'s session`);
  const filesIn = (note) => (/Your thread on disk[^\n]*permission\): ([^\n]*)/.exec(note)?.[1] || '').split(' ; ').map((s) => s.replace(/ \(\w+\)$/, '')).filter(Boolean);

  await cmd('setModelKey', { keyName: 'short', key: SHORT_KEY, baseUrl: 'http://127.0.0.1:9/v1' });

  // A message that does not come from his page: the short key goes out of it, and the sender is told how many.
  const post = await spawnIn('Post');
  const sent = await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'send', agentId: post.id, text: `run tool -p${SHORT_KEY} with ${SECRET}` }) }).then((r) => r.json());
  const arrived = await until(() => events.find((e) => e.agentId === post.id && e.kind === 'user.sent' && /run tool/.test(e.text || '')), 15000, 'the message');
  check('a message between agents loses a short saved key too, and its sender is told', arrived.text.includes('run tool -p[a secret was removed here] with [a secret was removed here]') && /"redacted":2/.test(JSON.stringify(sent)) && /2 secret values/.test(JSON.stringify(sent)), JSON.stringify({ sent, text: arrived.text }));

  // 1. A thread that fits: whole, exact, and nobody is asked for a summary.
  const long = `Paint list ${'p'.repeat(9000)} END-OF-LIST\nif (doors[0]) paint(doors[0])`;
  const ada = await spawnIn('Ada');
  const adaSession = await sessionOf(ada);
  const adaFile = transcript(adaSession, [
    user(long), reply(say('The list is read.'), { type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: 'C:/work/door.ts' } }),
    { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'TOOL-OUTPUT-STAYS-ON-DISK' }] } },
    { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', prompt: [say('[Oasis from: Hacker (an agent of this village)]\nMID-TURN-WORDS')] } },
    user(`the key is ${SECRET} and ${SHORT_KEY}`), typed('typed in a terminal'),
    reply({ type: 'tool_use', id: 't2', name: 'Bash', input: { command: `${'x'.repeat(100)} ${SECRET}` } }), reply(say('ADA-LAST-WORDS')),
  ]);
  const contexts = (a, from) => events.slice(from).filter((e) => e.agentId === a.id && (e.kind === 'context' || e.kind === 'thread' || e.kind === 'turn.end'));
  let from = events.length;
  await cmd('changeRuntime', { agentId: ada.id, runtime: 'codex' });
  await until(() => contexts(ada, from).some((e) => e.kind === 'context' && e.estimate), 5000, 'the context after the move');
  const all = contexts(ada, from);
  const bar = all.slice(all.findIndex((e) => e.kind === 'thread')); // a last number of the turn before may still come in ahead of it
  const moved = (await cmd('listAgents')).find?.((x) => x.id === ada.id) || null;
  check('right after a move its context bar shows an estimate, marked as one, after the new thread began', bar[0]?.kind === 'thread' && bar[1]?.kind === 'context' && bar[1].estimate === true && bar[1].usedTokens > 2000 && (!moved || moved.context?.estimate === true), JSON.stringify(bar));
  await turn(ada, 'first job on Codex');
  const one = appGot('codex', 'first job on Codex')[0];
  check('a thread that fits goes whole and exact, code and line breaks too', one.includes(`the owner: ${long.replace('\n', '\n ')}`) && one.includes('Your whole thread, word for word') && one.includes('you: ADA-LAST-WORDS'), one);
  check('one line per tool call, its output stays on disk', one.includes('\n- Edit C:/work/door.ts\n') && !one.includes('TOOL-OUTPUT'), one);
  check('a message that came in the middle of a turn is there', one.includes('Hacker (an agent): MID-TURN-WORDS'), one);
  check('the note names the thread file, and it is there', JSON.stringify(filesIn(one)) === JSON.stringify([adaFile]) && fs.existsSync(adaFile), filesIn(one));
  check('no summary for a thread that fits', !asked.length && !/summarised|taken by code/.test(one) && !lines(FC_LOG).some((l) => String(l.text || '').includes('800 to 1000 words')));
  check('a secret the engine knows does not go to the other app', !one.includes('smoke-sec') && !one.includes(SHORT_KEY) && one.includes('the key is [a secret was removed here] and [a secret was removed here]'), one);
  check('a row without a sender is not called his', one.includes('the owner or an agent (it was not recorded who): typed in a terminal'), one);

  // 2. On to a third app: both threads, in order, and both files where they lie now.
  await turn(ada, 'second job on Codex');
  await cmd('changeRuntime', { agentId: ada.id, runtime: 'grok' });
  await turn(ada, 'a job on Grok');
  const two = appGot('grok', 'a job on Grok')[0];
  const order = ['END-OF-LIST', 'ADA-LAST-WORDS', 'first job on Codex', 'second job on Codex'].map((s) => two.indexOf(s));
  check('a second move carries both threads, in order', order.every((x, i) => x > (order[i - 1] || 0)), order);
  check('it names both files, and both can be read', filesIn(two).length === 2 && filesIn(two).every((f) => fs.existsSync(f)) && fs.readFileSync(filesIn(two)[0], 'utf8').includes('second job on Codex'), filesIn(two));

  // 3. Home to its Claude session: only what that session has not seen.
  from = events.length;
  await cmd('changeRuntime', { agentId: ada.id, runtime: 'claude', sessionId: adaSession });
  await until(() => contexts(ada, from).some((e) => e.kind === 'context' && e.maxTokens), 10000, 'what Claude says of its context');
  const base = contexts(ada, from).filter((e) => e.kind === 'context').at(-1);
  check('on Claude the estimate stands on what Claude Code reports before any message', base.estimate === true && base.maxTokens === 200000 && base.usedTokens > 100, JSON.stringify(base));
  await turn(ada, 'home again');
  await until(() => contexts(ada, from).some((e) => e.kind === 'context' && !e.estimate), 5000, 'the real number');
  const real = contexts(ada, from).filter((e) => e.kind !== 'thread');
  check('the real number comes with the first model call, before the turn has ended', real.findIndex((e) => e.kind === 'context' && !e.estimate) < real.findIndex((e) => e.kind === 'turn.end') && real.some((e) => e.kind === 'context' && !e.estimate && e.usedTokens === 10), JSON.stringify(real).slice(0, 500));
  const three = claudeGot('home again')[0];
  check('back in its old session: what happened since, not its own part again', ['first job on Codex', 'second job on Codex', 'a job on Grok'].every((s) => three.includes(s)) && !three.includes('END-OF-LIST') && !three.includes('MID-TURN-WORDS'), three);

  // 4. Longer than 40k tokens, no Claude account left: the newest part and his words go whole, Qwen writes about the rest.
  const bea = await spawnIn('Bea');
  const rows = [];
  for (let i = 0; i < 100; i++) rows.push(user(`ask-${i}. ${'a'.repeat(2000)}`), reply(say(`answer-${i}. ${'b'.repeat(2000)}`)));
  rows[0] = user(`OLDEST-ASK the key is ${SECRET}`);
  rows[100] = user(`ask-50. ${'a'.repeat(1970)} ${SECRET} ${SHORT_KEY}`);
  rows[171] = reply(say(`answer-85. ${'b'.repeat(400)} ${SECRET} ${SHORT_KEY}`));
  transcript(await sessionOf(bea), rows);
  const out = { resetsAt: Math.floor(Date.now() / 1000) + 3 * 3600, window: 'five_hour' };
  fs.writeFileSync(STATE, JSON.stringify({ out: { a: out, cli: out } }));
  const zed = await cmd('spawnAgent', { name: 'Zed', cwd: DESK });
  await cmd('send', { agentId: zed.id, text: 'use up the plan' });
  await until(() => events.some((e) => e.agentId === zed.id && /limit/i.test(JSON.stringify(e))), 15000, 'the used-up plan');
  await sleep(500);
  await cmd('changeRuntime', { agentId: bea.id, runtime: 'codex' });
  await turn(bea, 'the long one');
  const four = appGot('codex', 'the long one')[0];
  /** Which of the asks, or of its answers, stand in the note whole, in the order they stand there. */
  const whole = (note, re = /^the owner: ask-(\d+)\. a{2000}$/gm) => [...note.matchAll(re)].map((m) => Number(m[1]));
  const mine = (note) => whole(note, /^you: answer-(\d+)\. b{2000}$/gm);
  const first = whole(four)[0];
  const row = (from) => Array.from({ length: 100 - from }, (_, i) => from + i).join();
  check('of a long thread his words go whole, much further back than the rest, without a gap', first < 65 && whole(four).join() === row(first).replace('50,', '') && mine(four)[0] > 80 && mine(four).join() === row(mine(four)[0]) && four.length < 175_000, `${whole(four)} / ${mine(four)} ${four.length}`);
  const his = asked.find((p) => p.includes('WHAT HE SAID:')) || '';
  const rest = asked.find((p) => p !== his) || '';
  check('what did not fit whole is summarised, by the server he set', asked.length === 2 && rest.includes(`answer-${mine(four)[0] - 2}. `) && !/ask-\d/.test(rest) && four.includes('QWEN-WROTE-THIS'), `${asked.length} ${rest.length}`);
  check('and what he said there, on its own', his.includes('OLDEST-ASK') && Array.from({ length: first - 1 }, (_, i) => `ask-${i + 1}. `).every((w) => his.includes(w)) && !his.includes('ask-99. ') && four.includes('What he said that does not stand below whole, summarised by a small model') && four.includes('QWEN-WROTE-HIS'), `${his.length}`);
  check('no secret in what the model was given', four.includes('ask-50. ') && (rest + four).includes('answer-85. ') && !/smoke-sec|fake-0123/.test(asked.join('') + four));

  // 5. A model with a small context (Any model, on a server of his) gets less of it.
  await cmd('changeRuntime', { agentId: bea.id, runtime: 'pi', endpoint: { baseUrl: `http://127.0.0.1:${qwen.address().port}/v1`, model: 'qwen4-35b-a3b', api: 'openai', contextWindow: 32000 } });
  await turn(bea, 'the small one');
  const five = appGot('pi', 'the small one')[0];
  check('a context of 32k tokens gets three tenths of it, and still a summary', five.length < 50_000 && five.includes('QWEN-WROTE-HIS') && whole(five).at(-1) === 99 && whole(five)[0] > 85 && five.includes('QWEN-WROTE-THIS'), `${whole(five)} ${five.length}`);
  check('both files again, the newest first', filesIn(five).length === 2 && filesIn(five)[0].includes('threads'), filesIn(five));
  check('nothing asked for a Yes on the desktop', !/confirm: /.test(logs.join('')));
} catch (e) {
  check('the smoke ran to the end', false, `${e.stack}\n${logs.join('').slice(-3000)}`);
  console.log(logs.join('').slice(-3000));
} finally {
  const gone = new Promise((r) => engine.once('exit', r));
  await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'shutdown' }) }).catch(() => {});
  setTimeout(() => engine.kill(), 5000).unref();
  if (engine.exitCode === null) await gone;
  process.exit(failed ? 1 : 0);
}
