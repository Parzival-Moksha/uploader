#!/usr/bin/env node
// A video to watch, from a script on this machine (Anorak 2 Dec 08:44: a foreman's watcher writes the record when the
// build is done, never the foreman). The engine then walks that agent to the owner and it follows him until he has
// watched it (watch-video.js). One call, one JSON line, an exit code:
//
//   node video.mjs <agent> --as "<sender>" --title "<title>" --file <full path or http(s) URL> [--until YYYY-MM-DD]
//     exit 0  {"ok":true,"id","state","file"}   (state: following | waiting; "already": true when it was there)
//     exit 3  {"ok":false,"why"}                refused (unknown agent, not a video, a bad day, not a named sender)
//     exit 4  the engine does not answer
//
// <agent>: its session id (survives a respawn), a name or an agent id. --as: a named sender (sender-secret.mjs).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentHeaders } from '../src/token.js';
import { leftover, leftoverLine } from '../src/cli-options.js';
import { senderNameRefusal } from '../src/origin.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i === -1) return null; const v = args[i + 1]; args.splice(i, 2); return v ?? null; };
const base = (process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '');
/** A --as name must be a named sender that exists (else the message would go as an unverified sender, quietly). */
function senderProblem(name) {
  if (!name) return null;
  const why = senderNameRefusal(name);
  if (why) return why;
  const dir = process.env.OASIS_SENDERS_DIR || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'senders');
  return fs.existsSync(path.join(dir, `${name}.secret`)) ? null : `no named sender "${name}" yet: make it once with node sender-secret.mjs "${name}"`;
}
const out = (obj, code) => { console.log(JSON.stringify(obj)); process.exit(code); };

const sender = flag('--as');
const title = flag('--title');
const file = flag('--file');
const until = flag('--until');
{ const extra = leftover(args, 1); if (extra !== null) out({ ok: false, why: leftoverLine('video.mjs', extra) }, 3); }
const agent = args[0];
if (!agent || !title || !file) out({ ok: false, why: 'usage: node video.mjs <agent> --as "<sender>" --title "<title>" --file <path or URL> [--until YYYY-MM-DD]' }, 2);
if (!sender) out({ ok: false, why: 'a watcher brings a video as a named sender: --as "<sender>" (node sender-secret.mjs "<sender>")' }, 3);
if (senderProblem(sender)) out({ ok: false, why: senderProblem(sender) }, 3);
let response;
try {
  response = await fetch(`${base}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders(sender, process.env, base) }, body: JSON.stringify({ cmd: 'videoToWatch', agent, title, file, ...(until ? { until } : {}) }), signal: AbortSignal.timeout(30_000) });
} catch {
  out({ ok: false, why: `the Oasis engine does not answer at ${base}` }, 4);
}
const json = await response.json().catch(() => ({}));
if (!response.ok || json.ok === false) out({ ok: false, why: json.error || `the engine answered ${response.status}` }, 3);
const d = json.data && typeof json.data === 'object' && 'data' in json.data ? json.data.data : json.data;
out({ ok: true, id: d.id, state: d.state, ...(d.file ? { file: d.file } : {}), ...(d.already ? { already: true } : {}) }, 0);
