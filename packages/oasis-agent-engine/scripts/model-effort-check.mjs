// Models per harness, checked for real (the owner, 2 Dec 07:44): one throwaway villager of a runtime on its own engine
// (port 4546, a throwaway roster; never 4530), in a sandbox folder, on the person's own login. It prints the models the
// villager offers (its own harness's only), tries a model of another harness (the refusal line), then asks the same
// small question at two efforts and prints what each turn ran with (the engine's resolvedEffort), its time and tokens.
//
//   node packages/oasis-agent-engine/scripts/model-effort-check.mjs <claude|codex|grok> <foreign model> <low effort> <high effort> [--cwd <folder>]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const PORT = Number(process.env.OASIS_PORT || 4546);
if (PORT === 4530) throw new Error('never on the real engine port');
const args = process.argv.slice(2);
const ci = args.indexOf('--cwd');
const cwdArg = ci >= 0 ? args.splice(ci, 2)[1] : undefined;
const [runtime, foreign, low, high] = args;
if (!runtime || !foreign || !low || !high) { console.log('usage: model-effort-check.mjs <runtime> <foreign model> <low> <high> [--cwd <folder>]'); process.exit(2); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-model-check-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (await fetch(`http://127.0.0.1:${PORT}/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is taken`);
const logs = [];
const engine = spawn(process.execPath, [path.join(PKG, 'src', 'index.js')], {
  cwd: path.resolve(PKG, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  env: { ...process.env, OASIS_PORT: String(PORT), OASIS_ROSTER: path.join(tmp, 'roster.local.json'), OASIS_TELEGRAM: '0', OASIS_LOOKS: '0', OASIS_CLIP_WATCHDOG: '0', OASIS_SCHEDULE_START_MS: '3600000' },
});
for (const s of [engine.stdout, engine.stderr]) s.on('data', (d) => logs.push(String(d)));
for (let i = 0; i < 100 && !(await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)); i++) await sleep(100);
// As the Oasis page (the owner's way in), on this throwaway engine only.
const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { headers: { origin: `http://127.0.0.1:${Number(process.env.OASIS_WEB_PORT) || 4516}` } });
const events = []; const replies = new Map(); let n = 0;
await new Promise((res, rej) => { ws.on('error', rej); ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'hello') res(); if (m.type === 'reply') replies.get(m.id)?.(m); if (m.type === 'event') events.push(m.event); }); });
const cmd = (name, a = {}) => new Promise((res) => { const id = ++n; replies.set(id, res); ws.send(JSON.stringify({ id, cmd: name, ...a })); });
const snapshot = async (id) => ((await cmd('listAgents')).data || []).find((a) => a.id === id) || {};
const QUESTION = 'A bat and a ball cost 1.10 together; the bat costs 1.00 more than the ball. How much is the ball? Answer with the number only.';
let code = 0;
try {
  const desk = cwdArg || path.join(tmp, 'desk'); fs.mkdirSync(desk, { recursive: true });
  const spawned = await cmd('spawnAgent', { name: `${runtime} (model check)`, cwd: desk, ...(runtime === 'claude' ? {} : { runtime }) });
  if (!spawned.ok) throw new Error(spawned.error);
  const id = spawned.data.id;
  const turn = async (text) => {
    const from = events.length; const t0 = Date.now();
    await cmd('send', { agentId: id, text });
    let end = null;
    while (!end && Date.now() - t0 < 300000) { end = events.slice(from).find((e) => e.agentId === id && e.kind === 'turn.end'); if (!end) await sleep(200); }
    const reply = events.slice(from).filter((e) => e.agentId === id && e.kind === 'text').map((e) => e.text).join(' ').replace(/\s+/g, ' ').slice(0, 120);
    return { s: ((Date.now() - t0) / 1000).toFixed(1), out: end?.usage?.output ?? '?', reply, outcome: end?.outcome || 'no end' };
  };
  // Its first turn opens the session (and gives the list).
  const first = await turn('Reply with just: ready.');
  const a = await snapshot(id);
  console.log(`${runtime}: first turn ${first.outcome}; runs ${a.resolvedModel || a.model} at effort ${a.resolvedEffort ?? '(none)'}`);
  console.log(`  models it offers: ${(a.models || []).map((m) => `${m.value}${m.efforts?.length ? ` [${m.efforts.join('/')}]` : ''}`).join(', ')}`);
  const refused = await cmd('setModel', { agentId: id, model: foreign });
  console.log(`  ${foreign}: ${refused.ok && refused.data?.ok !== false ? 'ACCEPTED (wrong)' : `refused: ${refused.error || refused.data?.error}`}`);
  if (refused.ok && refused.data?.ok !== false) code = 1;
  for (const level of [low, high]) {
    const set = await cmd('setEffort', { agentId: id, effort: level });
    const ok = set.ok && set.data?.ok !== false;
    const t = await turn(QUESTION);
    const after = await snapshot(id);
    console.log(`  effort ${level}: ${ok ? 'set' : `NOT set (${set.error || set.data?.error})`}; the turn ran at ${after.resolvedEffort ?? '?'}: ${t.s} s, ${t.out} tokens out, "${t.reply}"`);
    if (!ok) code = 1;
  }
  await cmd('kill', { agentId: id });
} catch (e) {
  console.log(`FAILED: ${e.message}`);
  console.log(logs.join('').split('\n').filter((l) => /model check/.test(l)).slice(-10).join('\n'));
  code = 1;
} finally {
  ws.close(); engine.kill();
  await sleep(500);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(code);
