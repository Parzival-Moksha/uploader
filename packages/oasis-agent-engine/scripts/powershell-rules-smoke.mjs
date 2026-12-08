// The Oasis's own scripts run through Claude Code's PowerShell tool with no card (Anorak 7 Dec, after Hustler's 0.7.8
// release test: a newcomer's first agent on Windows ran me.mjs through PowerShell and sat 309 s on a card). A test
// engine (port 4548 unless OASIS_PORT, scratch roster) starts one fresh agent in the DEFAULT mode, told to use only
// its PowerShell tool: me.mjs card, say.mjs to itself, me.mjs remember must ask nothing; the same me.mjs command with
// a second command chained after it must still ask (the rule is no wider than the Bash one). Run on Windows only.
// The fact it keeps goes into a scratch folder's memory, removed at the end by its named path.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { memoryDirFor } from '../src/memory.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4548);
if (PORT === 4530 || PORT === 4610) throw new Error('never on a real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-ps-rules-'));
const CWD = path.join(tmp, 'desk');
fs.mkdirSync(CWD);
const ROSTER = path.join(tmp, 'roster.local.json');
const ME = path.join(PKG, 'scripts', 'me.mjs').split(path.sep).join('/');
const SAY = path.join(PKG, 'scripts', 'say.mjs').split(path.sep).join('/');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };

const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: { ...process.env, OASIS_PORT: String(PORT), OASIS_ROSTER: ROSTER, OASIS_TELEGRAM: '0' },
});
const logs = [];
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));

async function up() {
  for (let i = 0; i < 150; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/health`); if (r.ok) return; } catch { /* not yet */ }
    await sleep(100);
  }
  throw new Error('the test engine did not come up');
}

let memDir = null;
try {
  await up();
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  const events = []; const replies = new Map(); let n = 0;
  await new Promise((res, rej) => {
    ws.on('error', rej);
    ws.on('message', (raw) => {
      const m = JSON.parse(String(raw));
      if (m.type === 'hello') res();
      if (m.type === 'reply') replies.get(m.id)?.(m);
      if (m.type === 'event' && !m.event.history) events.push(m.event);
    });
  });
  const cmd = (name, args = {}) => new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...args })); });
  const next = async (pred, ms) => { const until = Date.now() + ms; for (;;) { const e = events.find(pred); if (e) return e; if (Date.now() > until) return null; await sleep(200); } };

  const sp = await cmd('spawnAgent', { name: 'PS Proof', cwd: CWD, model: 'haiku', permissionMode: 'default', worldTools: false });
  if (!sp.ok) throw new Error(`spawn: ${sp.error}`);
  const id = sp.data.id;
  memDir = memoryDirFor(CWD);
  // Each card it raises is answered 'deny' at once, so a turn never hangs; the count is what this proves.
  const cards = [];
  const denier = setInterval(() => {
    for (const e of events) if (e.agentId === id && e.kind === 'permission.request' && !e._seen) {
      e._seen = true; cards.push(e);
      cmd('respond', { agentId: id, requestId: e.requestId, behavior: 'deny', message: 'denied by the test' });
    }
  }, 200);
  const turn = async (text, ms = 240000) => {
    const from = events.length;
    await cmd('send', { agentId: id, text });
    const end = await next((e, i) => e.agentId === id && e.kind === 'turn.end' && events.indexOf(e) >= from, ms);
    return { end, from };
  };
  const psOnly = 'Use ONLY your PowerShell tool for shell commands, never Bash. Run exactly this one command, as written, and reply with its first line of output:';

  const before = () => cards.length;
  let c0 = before();
  await turn(`${psOnly} node "${ME}" card`);
  const ps1 = events.filter((e) => e.agentId === id && e.kind === 'tool.start' && e.name === 'PowerShell').length;
  check('me.mjs card through PowerShell: no card', cards.length === c0 && ps1 > 0, `cards ${cards.length - c0}, PowerShell calls ${ps1}`);

  c0 = before();
  await turn(`${psOnly} node "${SAY}" "PS Proof" "hello from the PowerShell test"`);
  check('say.mjs through PowerShell: no card', cards.length === c0, `cards ${cards.length - c0}`);

  c0 = before();
  await turn(`${psOnly} node "${ME}" remember "PowerShell test fact" "a test" --fact "kept by the PowerShell rules test"`);
  check('me.mjs remember through PowerShell: no card', cards.length === c0, `cards ${cards.length - c0}`);

  c0 = before();
  await turn(`${psOnly} node "${ME}" card; Get-ChildItem ${tmp.split(path.sep).join('/')}`);
  check('the same command with a second one chained after it still asks', cards.length > c0, `cards ${cards.length - c0}`);

  // What sits inside the arguments (Merge Goat's HOLD on da5d1a2b): each must still ask.
  for (const [label, tail] of [
    ['a subexpression inside a quoted argument', ` card "$(Get-ChildItem C:/)"`],
    ['an array subexpression as an argument', ` card @(Get-ChildItem)`],
    ['a pipe into another command', ` card | Out-File x.txt`],
  ]) {
    c0 = before();
    await turn(`${psOnly} node "${ME}"${tail}`);
    check(`${label} still asks`, cards.length > c0, `cards ${cards.length - c0}`);
  }

  clearInterval(denier);
  const tools = events.filter((e) => e.agentId === id && e.kind === 'tool.start').map((e) => `${e.name}: ${String(e.summary || '').slice(0, 90)}`);
  console.log('tools it used:\n  ' + tools.join('\n  '));
  ws.close();
} catch (e) {
  check('the run', false, e.message);
} finally {
  engine.kill();
  await sleep(3000);
  // Only the folders this run made: its scratch desk, and the memory folder keyed by that desk's path.
  if (memDir && /oasis-ps-rules/.test(path.basename(path.dirname(memDir)))) fs.rmSync(path.dirname(memDir), { recursive: true, force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  if (failed) { console.log(logs.join('').slice(-2000)); process.exit(1); }
}
