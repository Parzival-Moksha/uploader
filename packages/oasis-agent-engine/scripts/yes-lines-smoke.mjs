#!/usr/bin/env node
// Two requests answered in one Telegram message (the owner, 22 Dec: two lines, each YES and its code, and neither
// counted), end to end on a spare engine (port 4597, fake claude, a fake Bot API, its own temp home and data):
//   YES <code of A>, then other words    -> nothing is set, he hears why, and the message goes on to his agent as chat
//   YES <code of A> and YES <code of B>  -> both lists are set, two 'Done' lines come back, no agent gets it as chat
//   the same from another chat, before   -> nothing
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = 4597;
const CHAT = 777;
const TOKEN = '42:smoke-fake-token';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-yes-'));
const FAKE_LOG = path.join(tmp, 'fake.log');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) { const v = await f(); if (v) return v; } return null; };

const sent = [];
let updates = [];
let nextId = 1;
const type = (text, chat = CHAT) => updates.push({ update_id: nextId, message: { message_id: 100 + nextId++, chat: { id: chat, type: 'private' }, from: { id: chat, is_bot: false }, date: Math.floor(Date.now() / 1000), text } });
const stub = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (req.url.endsWith('/getUpdates')) {
      const end = Date.now() + (body.timeout || 0) * 1000;
      while (!updates.some((u) => u.update_id >= (body.offset || 0)) && Date.now() < end) await sleep(50);
      updates = updates.filter((u) => u.update_id >= (body.offset || 0));
      return json({ ok: true, result: updates });
    }
    if (req.url.endsWith('/sendMessage')) sent.push(String(body.text));
    return json({ ok: true, result: { message_id: 1000 + sent.length } });
  });
});
await new Promise((r) => stub.listen(0, '127.0.0.1', r));

fs.writeFileSync(path.join(tmp, 'tg.json'), JSON.stringify({ enabled: true, botToken: TOKEN, chatId: String(CHAT), pollingEnabled: false }));
fs.writeFileSync(path.join(tmp, 'roster.local.json'), JSON.stringify({ agents: [
  { id: 'agent-anorak01', name: 'Anorakdev', cwd: tmp, sessionId: '33333333-3333-4333-8333-333333333333' },
  { id: 'agent-pill0001', name: 'Daily Pill', cwd: tmp, sessionId: '55555555-5555-4555-8555-555555555555' },
  { id: 'agent-moon0001', name: 'Moonshots', cwd: tmp, sessionId: '44444444-4444-4444-8444-444444444444' },
] }));
fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [] }));
fs.writeFileSync(path.join(tmp, 'roster.schedule.local.json'), JSON.stringify({ quiet: null, dailyCap: 200 }));
fs.mkdirSync(path.join(tmp, 'claude', 'sessions'), { recursive: true });
const logs = [];
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: {
    ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: path.join(tmp, 'roster.local.json'), OASIS_CHARACTERS: path.join(tmp, 'characters'),
    OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'), OASIS_LOOKS: '0', OASIS_CONFIRM_DIALOG: 'off',
    OASIS_TELEGRAM: '1', OASIS_TELEGRAM_API: `http://127.0.0.1:${stub.address().port}`, OASIS_TELEGRAM_CONFIG: path.join(tmp, 'tg.json'), OASIS_TELEGRAM_STATE: path.join(tmp, 'tg-state.json'), OASIS_TELEGRAM_CHECKIN_MS: '0',
    OASIS_PROC_WATCH: '0', OASIS_SCRATCH_SWEEP: '0', OASIS_VOICE_DIR: path.join(tmp, 'voice'), OASIS_SENDERS_DIR: path.join(tmp, 'senders'),
    OASIS_LOCAL_TOKEN: '', OASIS_TOKEN_FILE: path.join(tmp, 'no-token'), OASIS_IDENTITY_URL: '',
    OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: path.join(tmp, 'fake-state.json'), FAKE_CLAUDE_LOG: FAKE_LOG,
  },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));

const agents = async () => (await fetch(`http://127.0.0.1:${PORT}/api/agents`)).json();
const profile = async (name) => (await agents()).find((a) => a.name === name)?.buildProfile || null;
const chatted = (re) => (fs.existsSync(FAKE_LOG) ? fs.readFileSync(FAKE_LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.turn && re.test(l.text)) : []);
const ask = async (name) => { const n = sent.length; await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cmd: 'setBuildProfile', agent: name, profile: { model: 'claude-opus-5-5', cwd: tmp, full: true, allow: [] } }) }); const m = await until(() => sent.slice(n).find((t) => t.startsWith(name))); return /YES (\d{6})/.exec(m || '')?.[1]; };

try {
  if (!(await until(async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/health`)).ok; } catch { return false; } }, 15000))) throw new Error('the spare engine did not answer');
  const a = await ask('Moonshots');
  const b = await ask('Daily Pill');
  check('two requests, each with its own code on Telegram', Boolean(a && b && a !== b));

  type(`YES ${a}\nYES ${b}`, 888);
  type(`YES ${a}\nno wait, not yet`);
  check('YES and other words: he hears that nothing was allowed', Boolean(await until(() => sent.find((t) => t.startsWith('Nothing was allowed')))));
  check('and those words reach an agent as chat', Boolean(await until(() => chatted(/no wait, not yet/).length)));
  check('nothing is set, by that or from another chat', !(await profile('Moonshots')) && !(await profile('Daily Pill')));

  type(`YES ${a}\nYES ${b}`);
  await until(() => sent.filter((t) => t.startsWith('Done:')).length === 2);
  check('two YES lines in one message set both', (await profile('Moonshots'))?.full === true && (await profile('Daily Pill'))?.full === true);
  check('and he hears both', sent.filter((t) => t.startsWith('Done:')).length === 2, sent.filter((t) => t.startsWith('Done:')).join(' | '));
  await sleep(1000);
  check('no agent got them as chat', chatted(new RegExp(b)).length === 0);
  check('no request stands any more', (await agents()).every((x) => !x.asks?.length));
} catch (e) {
  check('the smoke ran', false, e.stack);
} finally {
  engine.kill();
  stub.closeAllConnections?.();
  stub.close();
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (failed) console.log(logs.join('').split('\n').slice(-25).map((l) => l.slice(0, 300)).join('\n'));
process.exit(failed ? 1 : 0);
