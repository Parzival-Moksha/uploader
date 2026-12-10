#!/usr/bin/env node
// buildStop ends everything that ran under the build (ASI Piller, 10 Dec: claude ended in 3 s, its bash and the program
// in it ran on). End to end on a spare engine (port 4597, fake claude, its own temp home; the process watcher is off, so
// only the stop itself can have done it). Windows only. Never on the real engine (4530).
//   a build agent in the middle of a turn, with a bash waiting on a helper it forked, and a busy program
//     -> buildStop answers once all three are gone; a process of the same kind outside the build runs on
//   a bash its claude starts only as it closes, after the list was taken -> gone too
//   a build that ends by itself (buildEnd) -> what it left running stays
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

if (process.platform !== 'win32') { console.log('build-stop smoke: Windows only, skipped'); process.exit(0); }
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = 4597;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-build-stop-'));
const N = String(process.pid % 1000).padStart(3, '0');
const SLEEP = `5${N}`; const OUTSIDE = `6${N}`; const BUSY = `9${N}`; const KEPT = `8${N}`; const LATE = `7${N}`;
const ROSTER = path.join(tmp, 'roster.local.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };
/** The processes this run started, by their own number in the command line: [{ pid, name, cmd }]. */
function ours() {
  const like = [`*sleep* ${SLEEP}*`, `*sleep* ${OUTSIDE}*`, `*sleep* ${KEPT}*`, `*sleep* ${LATE}*`, `*Date.now() + ${BUSY} *`].map((l) => `$_.CommandLine -like '${l}'`).join(' -or ');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and (${like}) } | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress`], { encoding: 'utf8', windowsHide: true });
  const j = JSON.parse(r.stdout || '[]');
  return (Array.isArray(j) ? j : [j]).map((p) => ({ pid: p.ProcessId, name: p.Name, cmd: p.CommandLine || '' }));
}
const withArg = (list, arg) => list.filter((p) => p.cmd.includes(arg));
const until = async (fn, ms) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(400); } };

fs.writeFileSync(ROSTER, JSON.stringify({ agents: [{ id: 'agent-show0001', name: 'Daily Pill', cwd: tmp, sessionId: '44444444-4444-4444-8444-444444444444' }] }));
fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [] }));
fs.writeFileSync(path.join(tmp, 'roster.schedule.local.json'), JSON.stringify({ quiet: null, dailyCap: 200 }));
const logs = [];
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: {
    ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_CHARACTERS: path.join(tmp, 'characters'),
    OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0',
    OASIS_CONFIRM_DIALOG: 'off', OASIS_PROC_WATCH: '0', OASIS_SCRATCH_SWEEP: '0', OASIS_VOICE_DIR: path.join(tmp, 'voice'), OASIS_SENDERS_DIR: path.join(tmp, 'senders'),
    OASIS_LOCAL_TOKEN: '', OASIS_TOKEN_FILE: path.join(tmp, 'no-token'), OASIS_IDENTITY_URL: '',
    OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: path.join(tmp, 'fake-state.json'), FAKE_CLAUDE_LOG: path.join(tmp, 'fake.log'),
  },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));

try {
  await until(async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/health`)).ok; } catch { return false; } }, 15000);
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  const waiting = new Map(); let n = 0;
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.type === 'hello') res(); waiting.get(m.id)?.(m); }); });
  const cmd = async (body) => { const r = await new Promise((res) => { const id = ++n; waiting.set(id, res); ws.send(JSON.stringify({ id, ...body })); }); if (!r.ok) throw new Error(r.error); return r.data?.data ?? r.data; };
  const agent = async (id) => (await (await fetch(`http://127.0.0.1:${PORT}/api/agents`)).json()).find((a) => a.id === id);

  spawn('C:/Program Files/Git/usr/bin/bash.exe', ['-c', `/usr/bin/sleep ${OUTSIDE}; :`], { stdio: 'ignore', windowsHide: true, detached: true }).unref();
  await cmd({ cmd: 'setBuildProfile', agent: 'Daily Pill', profile: { model: null, cwd: tmp, allow: ['Read'] } });

  const a = await cmd({ cmd: 'buildAgent', agent: 'Daily Pill', title: 'Daily Pill stopped', prompt: `slow-turn 600000\nspawn-bash-sleep ${SLEEP}\nspawn-busy ${BUSY}
spawn-at-close ${LATE}` });
  const up = await until(() => { const l = ours(); return withArg(l, SLEEP).some((p) => p.name === 'sleep.exe') && withArg(l, SLEEP).some((p) => p.name === 'bash.exe') && withArg(l, BUSY).length ? l : null; }, 20000);
  check('mid-turn: a bash, the helper it waits on and a busy program run under the build', Boolean(up) && (await agent(a.agentId))?.status === 'working', `${(await agent(a.agentId))?.status}; ${(up || ours()).map((p) => `${p.name} ${p.pid}`).join(', ')}`);
  const t0 = Date.now();
  const r = await cmd({ cmd: 'buildStop', agentId: a.agentId, why: 'its time ran out' });
  const ms = Date.now() - t0;
  const after = ours();
  check('buildStop answers once nothing of it runs', !withArg(after, SLEEP).length && !withArg(after, BUSY).length, `${ms} ms; left: ${[...withArg(after, SLEEP), ...withArg(after, BUSY)].map((p) => `${p.name} ${p.pid}`).join(', ') || 'nothing'}`);
  const lateName = /^(sleep|bash)\.exe/;
  check('what its claude started as it closed is gone too', !withArg(after, LATE).length && (/also stopped under it: (.*)/.exec(logs.join(''))?.[1].split(', ').filter((x) => lateName.test(x)).length >= 4), /also stopped under it: (.*)/.exec(logs.join(''))?.[1]);
  check('the build ended as stopped, with his line', /its time ran out/.test(r.line) && Boolean((await agent(a.agentId))?.building?.endedAt), r.line);
  check('the same kind of process outside the build runs on', withArg(after, OUTSIDE).length > 0);
  console.log(logs.join('').split('\n').filter((l) => /build stopped/.test(l)).join('\n'));

  const b = await cmd({ cmd: 'buildAgent', agent: 'Daily Pill', title: 'Daily Pill ended', prompt: `spawn-bash-sleep ${KEPT}` });
  await until(() => withArg(ours(), KEPT).length, 15000);
  await until(async () => (await agent(b.agentId))?.status !== 'working', 10000);
  await cmd({ cmd: 'buildEnd', agentId: b.agentId, minutes: 1 });
  await sleep(3000);
  check('a build that ended by itself: what it left running stays', withArg(ours(), KEPT).length > 0);
  await cmd({ cmd: 'shutdown' }).catch(() => {});
  ws.close();
} catch (e) { console.error('ERROR', e); failed = true; } finally {
  await sleep(800);
  try { engine.kill(); } catch { /* gone */ }
  for (const p of ours()) { try { process.kill(p.pid); } catch { /* gone */ } }
  if (failed) console.log(logs.join('').split('\n').slice(-25).join('\n'));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* busy */ }
  console.log(failed ? 'build-stop smoke: FAILED' : 'build-stop smoke: all passed');
  process.exit(failed ? 1 : 0);
}
