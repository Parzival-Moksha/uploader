#!/usr/bin/env node
// "Restart when everyone is idle" (29 Nov), on a spare engine (port 4595) with a fake supervisor of its own; nothing of
// the real village is read or touched (its own roster, senders, Claude folder, supervisor file and note file).
//   asked while nothing is in flight -> the supervisor is asked to restart the engine, and the note is left for after
//   asked, then cancelled before the check -> no restart
//   a spare engine with no supervisor of its own named -> never asks (it must not restart the real engine)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };

// The fake supervisor.
const asks = [];
const sup = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { asks.push({ url: req.url, key: req.headers['x-oasis-key'], body: b }); res.writeHead(202, { 'content-type': 'application/json' }); res.end('{"ok":true}'); }); });
await new Promise((r) => sup.listen(0, '127.0.0.1', r));
const supPort = sup.address().port;

async function engine(port, { supervisor }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-idle-'));
  fs.writeFileSync(path.join(tmp, 'roster.local.json'), JSON.stringify({ agents: [] }));
  fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [] }));
  fs.mkdirSync(path.join(tmp, 'claude', 'sessions'), { recursive: true });
  const supFile = path.join(tmp, 'supervisor.json');
  fs.writeFileSync(supFile, JSON.stringify({ port: supPort, key: 'test-key' }));
  const note = path.join(tmp, 'idle-restart.json');
  const env = {
    ...process.env, ...smokeHome(tmp), OASIS_PORT: String(port), OASIS_ROSTER: path.join(tmp, 'roster.local.json'), OASIS_CHARACTERS: path.join(tmp, 'characters'),
    OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0',
    OASIS_PROC_WATCH: '0', OASIS_SCRATCH_SWEEP: '0', CLAUDE_CONFIG_DIR: path.join(tmp, 'claude'), OASIS_VOICE_DIR: path.join(tmp, 'voice'),
    OASIS_SENDERS_DIR: path.join(tmp, 'senders'), OASIS_LOCAL_TOKEN: '', OASIS_TOKEN_FILE: path.join(tmp, 'no-token'), OASIS_IDENTITY_URL: '',
    OASIS_IDLE_RESTART_FILE: note, OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'),
  };
  if (supervisor) env.OASIS_SUPERVISOR_FILE = supFile; else delete env.OASIS_SUPERVISOR_FILE;
  const p = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], { cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  const logs = [];
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => logs.push(String(d)));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch { /* not yet */ } await sleep(100); }
  const cmd = async (body) => (await fetch(`http://127.0.0.1:${port}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  return { p, tmp, note, logs, cmd, stop: async () => { p.kill(); await sleep(400); fs.rmSync(tmp, { recursive: true, force: true }); } };
}

try {
  const a = await engine(4595, { supervisor: true });
  const health = await (await fetch('http://127.0.0.1:4595/health')).json();
  check('the engine says which commit it runs', typeof health.commit === 'string' && health.commit.length >= 7, health.commit);
  // Asked, then cancelled before the first check (it runs a second later).
  await a.cmd({ cmd: 'restartWhenIdle' });
  await a.cmd({ cmd: 'restartWhenIdle', cancel: true });
  await sleep(2500);
  check('cancelled before the check: no restart asked', asks.length === 0, `${asks.length} asks`);
  // Asked with nothing in flight: the supervisor is asked to restart the engine.
  const r = await a.cmd({ cmd: 'restartWhenIdle' });
  check('asked: it says it waits', r.ok && (r.data?.data?.askedAt || r.data?.askedAt) > 0, JSON.stringify(r).slice(0, 120));
  for (let i = 0; i < 30 && !asks.length; i++) await sleep(200);
  check('nothing in flight: the supervisor is asked to restart the engine', asks.length === 1 && asks[0].url === '/restart' && asks[0].key === 'test-key' && JSON.parse(asks[0].body).service === 'engine', JSON.stringify(asks[0]));
  check('and the note for after the restart is left', fs.existsSync(a.note));
  await a.stop();

  // A spare engine without a supervisor of its own never asks one (the real supervisor restarts the real engine).
  const before = asks.length;
  const b = await engine(4596, { supervisor: false });
  await b.cmd({ cmd: 'restartWhenIdle' });
  await sleep(2500);
  check('a spare engine with no supervisor named never asks', asks.length === before && /a spare engine never restarts the real one/.test(b.logs.join('')));
  await b.stop();
} catch (e) {
  check('the smoke ran', false, e.message);
} finally {
  sup.close();
}
process.exit(failed ? 1 : 0);
