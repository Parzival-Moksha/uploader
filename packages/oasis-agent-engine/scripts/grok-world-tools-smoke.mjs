// A Grok agent that opens without the Oasis world tools says so on its panel (the runtime trial, 6 Dec: Animator, in a
// folder whose .mcp.json also names a server "oasis", ran all day with none and nobody saw it). A REAL Grok (no prompt,
// no model call) on this copy's own engine (port 4549; never 4530): one agent in a folder with such a .mcp.json, one in
// a clean folder. The first gets worldToolsMissing and a notice naming the file; the second connects and gets neither.
//
//   node packages/oasis-agent-engine/scripts/grok-world-tools-smoke.mjs
//
// Its Grok sessions are removed at the end (~/.grok/sessions/<folder>/<sid>), and so is its temp folder.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { grokEventsFile } from '../src/hermes.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_SMOKE_PORT || 4549);
if (PORT === 4530) throw new Error('never on the real engine port');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-grok-tools-'));
const CLASH = path.join(tmp, 'clash');
const CLEAN = path.join(tmp, 'clean');
for (const d of [CLASH, CLEAN, path.join(tmp, 'senders')]) fs.mkdirSync(d, { recursive: true });
// A git root at each folder, so the .mcp.json search stops there (and never reads a real repo above the temp folder).
for (const d of [CLASH, CLEAN]) fs.mkdirSync(path.join(d, '.git'));
fs.writeFileSync(path.join(CLASH, '.mcp.json'), JSON.stringify({ mcpServers: { oasis: { type: 'http', url: 'http://127.0.0.1:9/none' } } }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); if (!ok) failed = true; };

const logs = [];
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: { ...process.env, OASIS_PORT: String(PORT), OASIS_ROSTER: path.join(tmp, 'roster.local.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SENDERS_DIR: path.join(tmp, 'senders'), OASIS_SCHEDULE_START_MS: '3600000', OASIS_WATCH_FILE: path.join(tmp, 'watch.local.json') },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
const sids = [];

try {
  for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break; await sleep(100); }
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: 'http://localhost:4516' } });
  const events = []; const replies = new Map(); let n = 0;
  await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); else if (m.type === 'reply') replies.get(m.id)?.(m); else if (m.type === 'event') events.push(m.event); }); });
  const cmd = async (name, a = {}) => { const r = await new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); }); return r.ok ? (r.data && typeof r.data === 'object' && 'data' in r.data && 'ok' in r.data ? r.data.data : r.data) : Promise.reject(new Error(r.error)); };
  const snap = async (id) => { const l = await fetch(`http://127.0.0.1:${PORT}/api/agents`).then((r) => r.json()); return (Array.isArray(l) ? l : l.data).find((a) => a.id === id); };

  const clash = await cmd('spawnAgent', { name: 'GrokClash', cwd: CLASH, runtime: 'grok' });
  const clean = await cmd('spawnAgent', { name: 'GrokClean', cwd: CLEAN, runtime: 'grok' });
  // Both open (initialize + session/new), then the check runs 15 s later.
  const end = Date.now() + 90_000;
  let a = null, b = null;
  while (Date.now() < end) {
    a = await snap(clash.id); b = await snap(clean.id);
    if (a?.sessionId && !sids.includes(a.sessionId)) sids.push(a.sessionId);
    if (b?.sessionId && !sids.includes(b.sessionId)) sids.push(b.sessionId);
    if (a?.worldToolsMissing) break;
    await sleep(1000);
  }
  await sleep(4000); // the clean one's check too
  b = await snap(clean.id);
  check('the agent in a folder whose .mcp.json names "oasis" says it has no world tools', !!a?.worldToolsMissing, a?.worldToolsMissing || `status ${a?.status} ${a?.statusReason || ''}`);
  check('… and names the file', String(a?.worldToolsMissing || '').includes('.mcp.json'));
  const notice = events.find((e) => e.agentId === clash.id && e.kind === 'notice' && e.subtype === 'world');
  check('… with a notice on its panel', !!notice, notice?.text || '');
  const cleanFile = grokEventsFile(b?.sessionId);
  const connected = cleanFile ? fs.readFileSync(cleanFile, 'utf8').includes('"mcp_server_connected","server_name":"oasis"') : false;
  check('the agent in a clean folder connected its server', connected, cleanFile ? '' : 'no events file');
  check('… and says nothing missing', b && !b.worldToolsMissing, b?.worldToolsMissing || '');
  ws.close();
} catch (e) {
  check('the smoke ran', false, e.message);
} finally {
  await fetch(`http://127.0.0.1:${PORT}/api/cmd`, { method: 'POST', body: JSON.stringify({ cmd: 'shutdown' }) }).catch(() => {});
  if (engine.exitCode === null) await Promise.race([new Promise((r) => engine.once('exit', r)), sleep(8000)]);
  if (engine.exitCode === null) engine.kill();
  await sleep(1000);
  // Its Grok sessions, by their own ids only.
  for (const sid of sids) {
    const f = grokEventsFile(sid);
    if (!f || !f.includes(sid)) continue;
    try { fs.rmSync(path.dirname(f), { recursive: true, force: true }); } catch { /* left */ }
    // Its folder's entry, once empty (named after the temp folder).
    try { const parent = path.dirname(path.dirname(f)); if (parent.includes("oasis-grok-tools-") && !fs.readdirSync(parent).length) fs.rmdirSync(parent); } catch { /* left */ }
  }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* a leftover in temp */ }
}
if (failed) console.log(logs.join('').split('\n').filter((l) => /Grok(Clash|Clean)|error/i.test(l)).slice(-12).join('\n'));
console.log(failed ? 'GROK WORLD-TOOLS SMOKE: FAIL' : 'GROK WORLD-TOOLS SMOKE: PASS');
process.exit(failed ? 1 : 0);
