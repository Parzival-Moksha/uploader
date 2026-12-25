// The very first start on a computer where the engine's own look at the line fails although the agents get through (a
// proxy only Claude knows, a virus scanner; Hustler and Anorakdev, 25 Dec). Its own engine, fake apps, never port 4530.
//   1  the look fails from the first second: the newcomer's first message goes out at once, and so does the next
//   2  the same start on a line that is really dead: the first message dies, is held, and goes on when the line is back
//
//   node packages/oasis-agent-engine/scripts/network-start-smoke.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { smokeHome } from './smoke-home.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4555);
if (PORT === 4530) throw new Error('never on the real engine port');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await pred()) return true; await sleep(50); } return false; };
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && extra ? `  ${extra}` : ''}`); if (!ok) failed = true; };

async function run(dead, body, { initLine = 'down' } = {}) {
  if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-network-start-'));
  const desk = path.join(tmp, 'desk');
  const codexDir = path.join(tmp, 'codex');
  const piDir = path.join(tmp, 'pi');
  const [state, line, fakeLog] = ['fake.json', 'line.txt', 'fake.jsonl'].map((f) => path.join(tmp, f));
  fs.mkdirSync(desk); fs.mkdirSync(codexDir); fs.mkdirSync(piDir);
  fs.writeFileSync(line, initLine);
  fs.writeFileSync(state, JSON.stringify(dead ? { netDown: true } : { streams: true }));
  fs.writeFileSync(path.join(tmp, 'accounts.json'), JSON.stringify({ accounts: [] }));
  const logs = [];
  const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
    cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: {
      ...process.env, ...smokeHome(tmp), OASIS_PORT: String(PORT), OASIS_ROSTER: path.join(tmp, 'roster.local.json'), OASIS_CHARACTERS: path.join(tmp, 'characters'),
      OASIS_ACCOUNTS: path.join(tmp, 'accounts.json'), OASIS_ACCOUNTS_STATE: path.join(tmp, 'accounts-state.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_FAKE_CLOCK: '1',
      OASIS_NETWORK_CHECK_FILE: line, OASIS_NETWORK_EVERY_MS: '500', OASIS_NETWORK_ONLINE_EVERY_MS: '500', OASIS_NETWORK_RECHECK_MS: '100,100',
      OASIS_CLAUDE_BIN: path.join(HERE, 'fake-claude.js'), FAKE_CLAUDE_STATE: state, FAKE_CLAUDE_LOG: fakeLog,
      OASIS_CODEX_BIN: JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), codexDir]),
      OASIS_PI_BIN: JSON.stringify([process.execPath, path.join(HERE, 'fake-acp.mjs'), piDir]),
      CODEX_HOME: path.join(tmp, 'codex-home'), OPENAI_API_KEY: '', CODEX_API_KEY: '',
    },
  });
  for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
  try {
    await until(() => fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false), 15000);
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const events = []; const replies = new Map(); let n = 0;
    await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); if (m.type === 'reply') replies.get(m.id)?.(m); if (m.type === 'event') events.push(m.event); }); });
    const cmd = async (name, args = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...args })); }); if (!r.ok) throw new Error(r.error); return r.data && typeof r.data === 'object' && 'data' in r.data ? r.data.data : r.data; };
    const net = async () => (await fetch(`http://127.0.0.1:${PORT}/network`)).json();
    const turns = () => { try { return fs.readFileSync(fakeLog, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.turn); } catch { return []; } };
    const acpGot = (dir, needle) => { try { return fs.readFileSync(path.join(dir, 'prompts.jsonl'), 'utf8').split('\n').filter((l) => l.includes(needle)).length; } catch { return 0; } };
    await until(async () => (await net()).checkedAt, 5000); // it has looked, and seen nothing
    await body({ cmd, net, turns, acpGot, events, desk, codexDir, piDir, line, state });
    ws.close();
  } catch (e) { check('the smoke ran through', false, e.stack); }
  if (failed) console.log(logs.join('').split('\n').filter((l) => /network|died|line/.test(l) && !/ spawn /.test(l)).slice(-15).join('\n'));
  engine.kill();
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

await run(false, async ({ cmd, net, turns, events, desk }) => {
  const view = await net();
  check('the first look fails, and holds nobody', view.online === true && /nothing was tried yet/.test(view.why), JSON.stringify(view));
  const a = await cmd('spawnAgent', { name: 'First', cwd: desk, permissionMode: 'bypassPermissions', worldTools: false });
  const sent = await cmd('send', { agentId: a.id, text: 'hello, my first message' });
  const answered = () => events.filter((e) => e.agentId === a.id && e.kind === 'turn.end' && !e.isError).length;
  check('the first message is answered', !sent.parked && await until(() => answered() === 1, 10000), JSON.stringify(sent));
  await sleep(6000); // its answer no longer proves the line by itself; the look has failed a dozen times
  await cmd('send', { agentId: a.id, text: 'and a second one' });
  check('and the second', await until(() => answered() === 2, 5000) && turns().length === 2);
  check('nobody was ever told of a break', !events.some((e) => e.kind === 'notice' && e.subtype === 'network') && (await net()).online);
});
await run(true, async ({ cmd, net, turns, events, desk, line, state }) => {
  const a = await cmd('spawnAgent', { name: 'First', cwd: desk, permissionMode: 'bypassPermissions', worldTools: false });
  await cmd('send', { agentId: a.id, text: 'hello, my first message' });
  check('on a dead line it is tried once, then held', await until(async () => !(await net()).online, 8000) && turns().length === 1 && events.filter((e) => e.kind === 'notice' && e.subtype === 'network').length === 1);
  fs.writeFileSync(state, JSON.stringify({ streams: true }));
  fs.writeFileSync(line, 'up');
  check('and goes on by itself when the line is back', await until(() => turns().length === 2, 8000) && (await net()).online);
});
await run(true, async ({ cmd, net, acpGot, desk, codexDir, piDir }) => {
  check('hotel signin at startup holds immediately', !(await net()).online, JSON.stringify(await net()));
  const pi = await cmd('spawnAgent', { name: 'PiLan', runtime: 'pi', cwd: desk, permissionMode: 'bypassPermissions', worldTools: false, endpoint: { baseUrl: 'http://192.168.0.141:8790/v1', model: 'qwen', api: 'openai', contextWindow: 8192, sharedPoolTokens: 8192 } });
  const cx = await cmd('spawnAgent', { name: 'Cx', runtime: 'codex', cwd: desk, permissionMode: 'bypassPermissions', worldTools: false });
  await until(async () => (await cmd('listAgents')).filter((a) => a.alive).length === 2, 8000);
  fs.writeFileSync(path.join(codexDir, 'NET_DOWN'), '');
  await cmd('send', { agentId: pi.id, text: 'secret-on-hotel-lan' });
  await cmd('send', { agentId: cx.id, text: 'codex-at-hotel' });
  await sleep(1000);
  check('LAN pi is held at startup on hotel signin', acpGot(piDir, 'secret-on-hotel-lan') === 0);
  await cmd('clock', { advanceMs: 11 * 60_000 });
  await sleep(1500);
  check('at +10 min LAN pi is still never sent onto hotel LAN and never frees Codex', acpGot(piDir, 'secret-on-hotel-lan') === 0 && !(await net()).online && acpGot(codexDir, 'codex-at-hotel') <= 1, JSON.stringify([acpGot(piDir, 'secret-on-hotel-lan'), acpGot(codexDir, 'codex-at-hotel'), await net()]));
}, { initLine: 'signin' });
await run(true, async ({ cmd, net, acpGot, desk, codexDir, line }) => {
  fs.writeFileSync(path.join(codexDir, 'NET_DOWN'), '');
  const cx = await cmd('spawnAgent', { name: 'CxOnly', runtime: 'codex', cwd: desk, permissionMode: 'bypassPermissions', worldTools: false });
  await until(async () => (await cmd('listAgents')).find((a) => a.id === cx.id)?.alive, 8000);
  await cmd('send', { agentId: cx.id, text: 'first codex msg' });
  await until(() => acpGot(codexDir, 'first codex msg') === 1, 5000);
  check('Codex-only on a dead line clears blind after the first failure', await until(async () => !(await net()).online, 5000));
  await cmd('send', { agentId: cx.id, text: 'second codex msg' });
  await sleep(800);
  check('second Codex message is held, not lost', acpGot(codexDir, 'second codex msg') === 0);
  fs.rmSync(path.join(codexDir, 'NET_DOWN'));
  fs.writeFileSync(line, 'up');
  check('and delivered when the line is back', await until(() => acpGot(codexDir, 'second codex msg') === 1, 8000));
});
await run(true, async ({ cmd, net, acpGot, desk, codexDir }) => {
  const cl = await cmd('spawnAgent', { name: 'Cl', cwd: desk, permissionMode: 'bypassPermissions', worldTools: false });
  const cx = await cmd('spawnAgent', { name: 'Cx', runtime: 'codex', cwd: desk, permissionMode: 'bypassPermissions', worldTools: false });
  await until(async () => (await cmd('listAgents')).find((a) => a.id === cx.id)?.alive, 8000);
  await cmd('send', { agentId: cl.id, text: 'claude down' });
  await until(async () => !(await net()).online, 6000);
  await cmd('send', { agentId: cx.id, text: 'codex-1' });
  await until(async () => (await cmd('listAgents')).find((a) => a.id === cx.id)?.offline, 4000);
  await cmd('clock', { advanceMs: 11 * 60_000 });
  await until(() => acpGot(codexDir, 'codex-1') === 1, 6000);
  await sleep(1000);
  await cmd('clock', { advanceMs: 21 * 60_000 });
  await sleep(1500);
  await cmd('send', { agentId: cx.id, text: 'codex-2-stays-free' });
  check('a failing Claude trial never re-holds working Codex', await until(() => acpGot(codexDir, 'codex-2-stays-free') === 1, 5000) && !(await cmd('listAgents')).find((a) => a.id === cx.id)?.offline);
});
console.log(failed ? 'network start smoke: FAILED' : 'network start smoke: all passed');
process.exit(failed ? 1 : 0);
