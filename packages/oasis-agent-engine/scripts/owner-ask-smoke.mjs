#!/usr/bin/env node
// A request that only the owner answers (index.js askBuildProfile, answerAsk; the owner, 10 Dec), end to end on a spare
// engine (port 4596, fake claude, its own temp home and data; nothing of the real village is read or touched):
//   an agent asks for a full build list for Moonshots   -> nothing is set; the request stands on Moonshots
//   Yes over HTTP, with an agent's secret, from a socket without a page's Origin, or from one that carries a secret
//                                                       -> refused, the request stays
//   the engine restarts                                 -> the request is back, under a new id, in the same words
//   Yes from his page's socket                          -> the list is set, once
//   a No from his page                                  -> nothing is set
//   the list changed while a request stood              -> his Yes to it is refused
//   the agent that asked                                -> hears each answer once, also over a restart
//   only the model changes                              -> the request says just that, the rest behind the click
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = 4596;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-ask-'));
const ROSTER = path.join(tmp, 'roster.local.json');
const FAKE_LOG = path.join(tmp, 'fake.log');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };

fs.writeFileSync(ROSTER, JSON.stringify({ agents: [
  { id: 'agent-tyler001', name: 'Tyler', cwd: tmp, sessionId: '33333333-3333-4333-8333-333333333333' },
  { id: 'agent-pill0001', name: 'Daily Pill', cwd: tmp, sessionId: '55555555-5555-4555-8555-555555555555' },
  { id: 'agent-moon0001', name: 'Moonshots', cwd: tmp, sessionId: '44444444-4444-4444-8444-444444444444' },
] }));
fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [] }));
fs.writeFileSync(path.join(tmp, 'roster.schedule.local.json'), JSON.stringify({ quiet: null, dailyCap: 200 }));
fs.mkdirSync(path.join(tmp, 'claude', 'sessions'), { recursive: true });

const logs = [];
let engine = null;
async function startEngine() {
  engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
    cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: {
      ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_CHARACTERS: path.join(tmp, 'characters'),
      OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0',
      OASIS_CONFIRM_DIALOG: 'off', // no window on anybody's desktop: the request is answered on the page
      OASIS_PROC_WATCH: '0', OASIS_SCRATCH_SWEEP: '0', OASIS_VOICE_DIR: path.join(tmp, 'voice'), OASIS_SENDERS_DIR: path.join(tmp, 'senders'),
      OASIS_LOCAL_TOKEN: '', OASIS_TOKEN_FILE: path.join(tmp, 'no-token'), OASIS_IDENTITY_URL: '',
      OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: path.join(tmp, 'fake-state.json'), FAKE_CLAUDE_LOG: FAKE_LOG,
    },
  });
  for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
  for (let i = 0; i < 150; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/health`)).ok) return; } catch { /* not yet */ } await sleep(100); }
  throw new Error('the spare engine did not answer');
}
async function stopEngine() { const gone = new Promise((r) => engine.once('exit', r)); engine.kill(); await gone; await sleep(300); }

async function socket(headers) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers });
  const waiting = new Map();
  let n = 0;
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'hello') res(); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } }); });
  return { cmd: (body) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, ...body })); }), close: () => ws.close() };
}
const http = async (body, headers = {}) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); return { ok: r.ok, text: await r.text() }; };
const moon = async () => (await (await fetch(`http://127.0.0.1:${PORT}/api/agents`)).json()).find((a) => a.name === 'Moonshots');
const turns = () => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.turn) : []);
const told = (re) => turns().filter((x) => re.test(JSON.stringify(x)));
const FULL = { model: 'claude-opus-5-5', cwd: tmp, full: true, allow: [], atMostAlive: 2, deny: ['mcp__claude-in-chrome', 'Bash(*say.mjs*)'], env: { ASIPILL_IMAGE_FALLBACK: '0' } };

try {
  await startEngine();
  // The agent's own secret, as its process got it: from its first turn.
  await http({ cmd: 'send', agentId: 'agent-tyler001', text: 'hello' });
  for (let i = 0; i < 100 && !turns().some((x) => x.agentSecret); i++) await sleep(100);
  const secret = turns().find((x) => x.agentSecret)?.agentSecret;
  const asTyler = { 'x-oasis-agent-secret': secret || 'none' };

  let r = await http({ cmd: 'setBuildProfile', agent: 'Moonshots', profile: FULL }, asTyler);
  let m = await moon();
  let [ask] = m.asks || [];
  check('an agent asks: nothing is set, the request stands on Moonshots', r.ok && !m.buildProfile && m.asks?.length === 1, r.text.slice(0, 120));
  check('in plain words', ask?.what === 'Moonshots builders may do anything without asking.' && ask.lines[0].startsWith('Barred: messages to other agents (only some ways), your own Chrome.') && ask.lines.at(-1) === 'Asked by Tyler (an agent of this village).' && ask.first === undefined, JSON.stringify(ask?.lines));

  const yes = (id) => ({ cmd: 'answerAsk', askId: id, yes: true });
  r = await http({ cmd: 'setBuildProfile', agent: 'Daily Pill', profile: { ...FULL, deny: [`Odd(a${String.fromCodePoint(0x202e)}b)`] } }, asTyler);
  check('a rule with characters nobody sees is refused, and says why', !r.ok && /nobody can see/.test(r.text), r.text.slice(0, 120));
  const tries = [await http(yes(ask.id)), await http(yes(ask.id), asTyler), await http(yes(ask.id), { origin: 'http://127.0.0.1:4516' })];
  check('a Yes over HTTP: refused (plain, as an agent, with a page Origin)', tries.every((x) => !x.ok && /only the owner/.test(x.text)), tries.map((x) => x.text.slice(0, 60)).join(' | '));
  const bare = await socket({}); const dressed = await socket({ origin: 'http://127.0.0.1:4516', ...asTyler });
  const refused = [await bare.cmd(yes(ask.id)), await dressed.cmd(yes(ask.id))];
  check('from a socket without a page, or one with an agent secret: refused', refused.every((x) => /only the owner/.test(JSON.stringify(x))), JSON.stringify(refused).slice(0, 160));
  m = await moon();
  check('and the request still stands, nothing set', m.asks?.[0]?.id === ask.id && !m.buildProfile);
  bare.close(); dressed.close();

  await stopEngine(); await startEngine();
  m = await moon();
  const again = m.asks?.[0];
  check('after an engine restart it is back in the same words, under a new id', again?.what === ask.what && JSON.stringify(again.lines) === JSON.stringify(ask.lines) && again.first === ask.first && again.id !== ask.id && again.at === ask.at, JSON.stringify(m.asks));

  const page = await socket({ origin: 'http://127.0.0.1:4516' });
  const old = await page.cmd(yes(ask.id));
  check('a Yes to the old id sets nothing', /not open any more/.test(JSON.stringify(old)) && !(await moon()).buildProfile);
  await page.cmd(yes(again.id));
  m = await moon();
  check('his Yes on his page sets the list, and the request is gone', m.buildProfile?.full === true && m.buildProfile.deny?.length === 2 && m.asks?.length === 0, JSON.stringify(m.buildProfile).slice(0, 100));
  check('a second Yes is refused', /not open any more/.test(JSON.stringify(await page.cmd(yes(again.id)))));
  const heard = async (re, n = 1) => { for (let i = 0; i < 80; i++) { if (told(re).length >= n) break; await sleep(100); } await sleep(300); return told(re).length === n; };
  check('Tyler, who asked before the restart, hears his Yes once', await heard(/The owner said Yes[.] It is set now: Moonshots builders may do anything/));
  // Secrets change with an engine restart: Tyler's new one, from the turn that told it.
  asTyler['x-oasis-agent-secret'] = told(/The owner said Yes/).at(-1)?.agentSecret || 'none';
  check('the log says it was him, in the Oasis', logs.join('').includes('the owner said YES, in the Oasis'));

  await http({ cmd: 'setBuildProfile', agent: 'Moonshots', profile: { ...FULL, deny: [] } }, asTyler);
  const loose = (await moon()).asks?.[0];
  check('taking the bars off asks again, and says so', /^No longer barred: /.test(loose?.lines?.[0]) && loose.lines[0].endsWith('Nothing is barred.'), JSON.stringify(loose?.lines));
  await page.cmd({ cmd: 'answerAsk', askId: loose?.id, yes: false });
  m = await moon();
  check('his No leaves it as it was', m.buildProfile?.deny?.length === 2 && m.asks?.length === 0);
  check('and Tyler hears his No once', await heard(/The owner said No[.] Nothing changed[.]/));
  r = await http({ cmd: 'setBuildProfile', agent: 'Moonshots', profile: { ...FULL, deny: [] } }, asTyler);
  check('and the same ask cannot come straight back', !r.ok && /just said no/.test(r.text), r.text.slice(0, 120));
  // A request he has not answered, while the list under it changes: his Yes was to other words.
  const want = { ...FULL, deny: FULL.deny.slice(0, 1) };
  r = await http({ cmd: 'setBuildProfile', agent: 'Daily Pill', profile: want }, asTyler);
  const pill = async () => (await (await fetch(`http://127.0.0.1:${PORT}/api/agents`)).json()).find((a) => a.name === 'Daily Pill');
  const first = (await pill()).asks?.[0];
  r = await http({ cmd: 'setBuildProfile', agent: 'Daily Pill', profile: { ...want, deny: [] } }, asTyler);
  check('with no Telegram and no dialog, nobody puts another request in its place at once', !r.ok && (await pill()).asks?.[0]?.id === first?.id, r.text.slice(0, 100));
  await page.cmd({ cmd: 'setBuildProfile', agent: 'Daily Pill', profile: { ...want, deny: [...want.deny, 'Bash(format*)'] } });
  const stale = JSON.stringify(await page.cmd(yes(first?.id)));
  check('a full list that changed since the request: his Yes is refused and the new bar stays', /changed since you were asked/.test(stale) && (await pill()).buildProfile?.deny?.includes('Bash(format*)'), stale.slice(0, 140));
  // Only the model of a list he gave: said as that, and the rest as approved.
  await page.cmd({ cmd: 'setBuildProfile', agent: 'Tyler', profile: FULL });
  await http({ cmd: 'setBuildProfile', agent: 'Tyler', profile: { ...FULL, model: 'claude-opus-5-6' } }, asTyler);
  const small = (await (await fetch(`http://127.0.0.1:${PORT}/api/agents`)).json()).find((a) => a.name === 'Tyler').asks?.[0];
  check('only the model changes: it says so in two short lines, the rest behind the click', small?.what === 'Tyler builders: only the model changes, from Claude Opus 5.5 to Claude Opus 5.6.' && small.first === 2 && small.lines[0] === 'The rest stays as you approved it: they may do anything without asking.' && small.lines[2] === 'Already approved by you:', JSON.stringify(small));
  page.close();
} catch (e) {
  check('the smoke ran', false, e.stack);
} finally {
  engine?.kill();
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (failed) console.log(logs.join('').split('\n').slice(-25).join('\n'));
process.exit(failed ? 1 : 0);
