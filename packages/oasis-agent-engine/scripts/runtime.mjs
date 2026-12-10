#!/usr/bin/env node
// ░▒▓ RUNTIME — the same villager on another runtime (Anorak 6 Dec 00:44, the owner's runtime trial) ▓▒░
//   node runtime.mjs <agent> <claude|codex|grok|gemini|hermes> [--model <id>] [--effort <level>] [--session <id>] [--as "<sender>"]
// It keeps its id, name, folder, identity (card, body, home, skin, hours), voice, schedule and permission mode; it starts
// a fresh session on the new runtime, and the old session stays on disk (printed, so --session can continue it when it
// goes back). Between turns only. Asked by the owner, a named sender (--as) or Anorak (from its own shell); not by
// another agent. Prints JSON; exit 0 done, 3 refused, 4 engine down.
import { agentHeaders } from '../src/token.js';
import { leftover, leftoverLine } from '../src/cli-options.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i === -1) return null; const v = args[i + 1]; args.splice(i, 2); return v ?? null; };
const base = (process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '');
const out = (obj, code) => { console.log(JSON.stringify(obj)); process.exit(code); };

const sender = flag('--as');
const model = flag('--model');
const effort = flag('--effort');
const sessionId = flag('--session');
{ const extra = leftover(args, 2); if (extra !== null) out({ ok: false, why: leftoverLine('runtime.mjs', extra) }, 3); }
const [agent, runtime] = args;
if (!agent || !runtime) out({ error: 'usage: node runtime.mjs <agent> <claude|codex|grok|gemini|hermes> [--model <id>] [--effort <level>] [--session <id>] [--as "<sender>"]' }, 2);

let response;
try {
  response = await fetch(`${base}/api/cmd`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...agentHeaders(sender, process.env, base) },
    body: JSON.stringify({ cmd: 'changeRuntime', agent, runtime, model, effort, sessionId }),
    signal: AbortSignal.timeout(30_000),
  });
} catch {
  out({ ok: false, why: `the Oasis engine does not answer at ${base}` }, 4);
}
const json = await response.json().catch(() => ({}));
if (!response.ok || json.ok === false) out({ ok: false, why: json.error || `the engine answered ${response.status}` }, 3);
const r = json.data && 'data' in json.data && 'to' in json.data ? json.data : json.data?.data || json.data;
out({ ok: true, agent, from: r?.from ?? null, to: r?.to ?? runtime, oldSession: r?.oldSession ?? null }, 0);
