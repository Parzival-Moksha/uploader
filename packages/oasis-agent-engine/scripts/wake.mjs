#!/usr/bin/env node
// Wake a named villager with a prompt, for a script on this machine (Anorak, 2 Dec 08:27: the Moonshots and Innermost
// watchers wake their foreman villager instead of starting a bodiless build, and fall back to the bodiless build on
// anything but a clear "taken"). One call, one JSON line, an exit code a watcher can branch on:
//
//   node wake.mjs <agent> --as "<sender>" --prompt-file <file> [--note "<label>"] [--keep-thread]
//   node wake.mjs <agent> --as "<sender>" --prompt "<text>" ...
//     exit 0  taken: {"taken":true,"appointmentId","since","sessionId"}. The prompt went to the villager just now, on a
//             NEW thread (same body, home, card and hours; --keep-thread wakes it on its current one).
//     exit 3  not taken: {"taken":false,"why"}. Busy, unknown, refused, or it would only have waited (quiet hours, a
//             queued message): a wake that would wait is taken back first, so it never fires later beside your fallback.
//     exit 4  the engine does not answer: {"taken":false,"why"}.
//   node wake.mjs status <agent> <appointmentId> <since>
//     {"state": queued | running | limit | done | needs-decision | crash, "reason"}; exit 4 when the engine is down.
//
// --as: a named sender (once: node sender-secret.mjs "<sender>"). A new thread is only for the villager itself, the
// owner or a named sender (origin.js), so without it a fresh wake is refused (exit 3). <agent>: a name, an agent id
// (agent-e4efd753) or a session id. OASIS_ENGINE_URL (default http://127.0.0.1:4530).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentHeaders } from '../src/token.js';
import { senderNameRefusal } from '../src/origin.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i === -1) return null; const v = args[i + 1]; args.splice(i, 2); return v ?? null; };
const has = (name) => { const i = args.indexOf(name); if (i === -1) return false; args.splice(i, 1); return true; };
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
class Down extends Error {}

async function cmd(body, sender) {
  let response;
  try {
    response = await fetch(`${base}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders(sender, process.env, base) }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new Down(`the Oasis engine does not answer at ${base}`);
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.ok === false) throw new Error(json.error || `the engine answered ${response.status}`);
  return json.data && typeof json.data === 'object' && !Array.isArray(json.data) && 'data' in json.data ? json.data.data : json.data;
}

try {
  if (args[0] === 'status') {
    const [, agent, appointmentId, since] = args;
    if (!agent || !since) out({ error: 'usage: node wake.mjs status <agent> <appointmentId> <since>' }, 2);
    const s = await cmd({ cmd: 'wakeStatus', agent, appointmentId: appointmentId || null, since: Number(since) });
    out({ state: s.state, reason: s.reason ?? null, at: s.at ?? null, until: s.until ?? null, sessionId: s.sessionId ?? null }, 0);
  }
  const sender = flag('--as');
  const promptFile = flag('--prompt-file');
  let prompt = flag('--prompt');
  const note = flag('--note');
  const keep = has('--keep-thread');
  const agent = args[0];
  if (promptFile) prompt = fs.readFileSync(promptFile, 'utf8');
  if (!agent || !prompt || !prompt.trim()) out({ error: 'usage: node wake.mjs <agent> --as "<sender>" --prompt-file <file> [--note "<label>"] [--keep-thread]' }, 2);
  if (!keep && !sender) out({ taken: false, why: 'a fresh wake needs --as "<sender>" (a named sender: node sender-secret.mjs "<sender>")' }, 3);
  if (sender && senderProblem(sender)) out({ taken: false, why: senderProblem(sender) }, 3);
  // A held agent is never woken by a script (Anorak 2 Dec 10:22: two foremen found in a mode nobody chose; their
  // watchers build bodiless until the hold is lifted). The hold list is a file, read at each call, no engine needed:
  // { "holds": [{ "agent": "<session id, agent id or name>", "why": "...", "by": "..." }] }.
  const holdFile = process.env.OASIS_WAKE_HOLDS || new URL('../../../data/wake-holds.local.json', import.meta.url);
  let holds = [];
  try { holds = JSON.parse(fs.readFileSync(holdFile, 'utf8')).holds || []; } catch { /* no holds */ }
  const held = holds.find((h) => h && typeof h.agent === 'string' && h.agent.toLowerCase() === String(agent).toLowerCase());
  if (held) out({ taken: false, why: `held: ${held.why || 'its wakes are held'}${held.by ? ` (${held.by})` : ''}` }, 3);
  let r;
  try {
    r = await cmd({ cmd: 'wakeNow', agent, prompt, note: note || 'woken by a watcher', by: sender || null, fresh: !keep }, sender);
  } catch (e) {
    if (e instanceof Down) throw e;
    out({ taken: false, why: e.message }, 3);
  }
  if (r.result === 'woke') out({ taken: true, appointmentId: r.appointmentId, since: r.since, sessionId: r.sessionId ?? null }, 0);
  // It would only have waited (or the schedule is paused): take the wake back, so it cannot fire beside the fallback.
  try {
    await cmd({ cmd: 'removeAppointment', agent, id: r.appointmentId }, sender);
  } catch (e) {
    if (e instanceof Down) throw e;
    // Gone already: the villager turned idle in between and the wake went out. That is taken (wakeStatus follows it).
    if (/no appointment/.test(e.message)) out({ taken: true, appointmentId: r.appointmentId, since: r.since, sessionId: r.sessionId ?? null, late: true }, 0);
    out({ taken: false, why: `the villager did not take it now (${r.result}) and the wake could not be taken back (${e.message}): it may still fire` }, 3);
  }
  out({ taken: false, why: `the villager did not take it now (${r.result || 'the schedule is paused'}); the wake was taken back` }, 3);
} catch (e) {
  out({ taken: false, why: e.message }, e instanceof Down ? 4 : 3);
}
