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
//   node wake.mjs <show agent> --as "<sender>" --build-agent "<title>" --prompt-file <file>
//     ONE AGENT PER VIDEO (build.js; Anorak 5 Dec 18:51): a fresh agent named <title>, beside its show agent, whose
//     only thread is the build, on the show agent's build profile ('While building'). exit 0
//     {"taken":true,"agentId","name"}; exit 3 four build agents alive, no build list, or a name taken.
//   node wake.mjs end-build <build agent id> --as "<sender>" [--file <path>] [--minutes <n>] [--gates "<passed>" | --failing "<line>"]
//     the build is over: its status says built (or where it stopped), and it stays until he dismisses it. exit 0
//     {"ended":true,"line"}; exit 3 not. Its video: node video.mjs <build agent id> --as ... (it walks to him).
//   node wake.mjs build-profile <agent> --as "<sender>" --file <profile.json>
//     its build list, 'While building' ({ model, allow: [Claude Code rules], cwd }, or { agent, profile } as Tyler's
//     file has it): from a sender it waits for the owner's YES (Telegram or the engine's dialog). exit 0
//     {"set":true} or {"pending":true}; exit 3 refused.
//   node wake.mjs status <agent> <appointmentId> <since>
//     {"state": queued | running | limit | done | needs-decision | crash, "reason"}; exit 4 when the engine is down.
//
// An option it does not know (a typo, an old name) is refused with exit 3 before anything is sent.
// --as: a named sender (once: node sender-secret.mjs "<sender>"). A new thread is only for the villager itself, the
// owner or a named sender (origin.js), so without it a fresh wake is refused (exit 3). <agent>: a name, an agent id
// (agent-e4efd753) or a session id. OASIS_ENGINE_URL (default http://127.0.0.1:4530).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentHeaders } from '../src/token.js';
import { leftover, leftoverLine } from '../src/cli-options.js';
import { senderNameRefusal } from '../src/origin.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i === -1) return null; const v = args[i + 1]; args.splice(i, 2); return v ?? null; };
const has = (name) => { const i = args.indexOf(name); if (i === -1) return false; args.splice(i, 1); return true; };
/** What is left after the known options is refused before any call (cli-options.js). */
function refuseUnknown(names, answer) {
  const extra = leftover(args, names);
  if (extra !== null) out({ ...answer, why: leftoverLine('wake.mjs', extra, { '--build': 'a build is started with --build-agent "<title>"' }) }, 3);
}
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
    refuseUnknown(4, {});
    const [, agent, appointmentId, since] = args;
    if (!agent || !since) out({ error: 'usage: node wake.mjs status <agent> <appointmentId> <since>' }, 2);
    const s = await cmd({ cmd: 'wakeStatus', agent, appointmentId: appointmentId || null, since: Number(since) });
    out({ state: s.state, reason: s.reason ?? null, at: s.at ?? null, until: s.until ?? null, sessionId: s.sessionId ?? null }, 0);
  }
  if (args[0] === 'build-profile') {
    args.shift();
    const as = flag('--as');
    const file = flag('--file');
    refuseUnknown(1, { set: false });
    const who = args[0];
    if (!who || !file) out({ error: 'usage: node wake.mjs build-profile <agent> --as "<sender>" --file <profile.json>' }, 2);
    if (as && senderProblem(as)) out({ set: false, why: senderProblem(as) }, 3);
    let json;
    try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { out({ set: false, why: `the file is not JSON: ${e.message}` }, 3); }
    const profile = json && typeof json === 'object' && json.profile && typeof json.profile === 'object' ? json.profile : json;
    try {
      const r = await cmd({ cmd: 'setBuildProfile', agent: who, profile }, as);
      out(r && r.pending ? { set: false, pending: true, via: r.via ?? null } : { set: true, profile: r?.buildProfile ?? null }, 0);
    } catch (e) {
      if (e instanceof Down) throw e;
      out({ set: false, why: e.message }, 3);
    }
  }
  if (args[0] === 'end-build') {
    args.shift();
    const as = flag('--as');
    const file = flag('--file');
    const minutes = flag('--minutes');
    const gates = flag('--gates');
    const failing = flag('--failing');
    refuseUnknown(1, { ended: false });
    const who = args[0];
    if (!who) out({ error: 'usage: node wake.mjs end-build <agent> --as "<sender>" [--file <path>] [--minutes <n>] [--gates "<passed>" | --failing "<line>"]' }, 2);
    if (as && senderProblem(as)) out({ ended: false, why: senderProblem(as) }, 3);
    try {
      const r = await cmd({ cmd: 'buildEnd', agent: who, file, minutes: minutes == null ? null : Number(minutes), gates, failing }, as);
      out({ ended: true, line: r.line ?? null }, 0);
    } catch (e) {
      if (e instanceof Down) throw e;
      out({ ended: false, why: e.message }, 3);
    }
  }
  // Warm compaction on or off for one agent (warm-compact.js; Anorak 8 Dec). Anorak runs it as himself (no --as).
  if (args[0] === 'warm-compact') {
    args.shift();
    const as = flag('--as');
    refuseUnknown(2, { set: false });
    const [who, onOff] = args;
    if (!who || !['on', 'off'].includes(onOff)) out({ error: 'usage: node wake.mjs warm-compact <agent> on|off [--as "<sender>"]' }, 2);
    if (as && senderProblem(as)) out({ set: false, why: senderProblem(as) }, 3);
    try {
      const r = await cmd({ cmd: 'setWarmCompact', agent: who, on: onOff === 'on' }, as);
      out({ set: true, agent: r.agent ?? who, warmCompact: r.warmCompact ?? onOff === 'on' }, 0);
    } catch (e) {
      if (e instanceof Down) throw e;
      out({ set: false, why: e.message }, 3);
    }
  }
  // Its time ran out (ASI Piller 7 Dec): the turn in progress is stopped and the build ends as failed (index.js buildStop).
  if (args[0] === 'stop-build') {
    args.shift();
    const as = flag('--as');
    const why = flag('--why');
    const minutes = flag('--minutes');
    refuseUnknown(1, { stopped: false });
    const who = args[0];
    if (!who) out({ error: 'usage: node wake.mjs stop-build <agent> --as "<sender>" [--why "<line>"] [--minutes <n>]' }, 2);
    if (as && senderProblem(as)) out({ stopped: false, why: senderProblem(as) }, 3);
    try {
      const r = await cmd({ cmd: 'buildStop', agent: who, why, minutes: minutes == null ? null : Number(minutes) }, as);
      out({ stopped: true, line: r.line ?? null }, 0);
    } catch (e) {
      if (e instanceof Down) throw e;
      out({ stopped: false, why: e.message }, 3);
    }
  }
  const sender = flag('--as');
  const buildTitle = flag('--build-agent');
  const promptFile = flag('--prompt-file');
  let prompt = flag('--prompt');
  const note = flag('--note');
  const keep = has('--keep-thread');
  refuseUnknown(1, { taken: false });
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
  if (buildTitle) {
    if (!sender) out({ taken: false, why: 'a build is started as a named sender: --as "<sender>"' }, 3);
    try {
      const r = await cmd({ cmd: 'buildAgent', agent, title: buildTitle, prompt }, sender);
      out({ taken: true, agentId: r.agentId ?? null, name: r.name ?? null }, 0);
    } catch (e) {
      if (e instanceof Down) throw e;
      out({ taken: false, why: e.message }, 3);
    }
  }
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
