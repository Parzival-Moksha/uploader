#!/usr/bin/env node
// Fuel alarm: the owner presses 'Reset for free' for an account when its week reaches 99% (the owner, 3 Dec ~09:10, via
// Anorak: 'the moment it hits 99 percent... send me a message on Telegram, or run to me with an exclamation mark').
// No Claude turn is needed (at 99% no agent may be able to answer): a plain loop on the engine's own reading
// (/health accounts[].windows.seven_day.utilization). At 99%: one Telegram line (tell.mjs's engine command, as the agent
// whose secret runs this), and a wake for Anorak to walk to him. Once; again only at 100% without a reset; nothing before
// 99. A reset (the reading falls under 90%) arms it again. State in data/fuel-alarm.local.json (survives a restart of it).
//
//   node fuel-alarm.mjs [--account yahoo-fr] [--every 60] [--wake Anorakdev] [--once]
//   (--once: one look and exit, for tests.) OASIS_ENGINE_URL, OASIS_FUEL_ALARM_STATE point it elsewhere.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokenHeaders } from '../src/token.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const ACCOUNT = opt('--account', 'yahoo-fr');
// At least 10 s (Merge Goat's LOW on 855126c1: a typo, NaN or 0, made setInterval hammer /health every millisecond).
const EVERY_MS = Math.max(10, Number(opt('--every', '60')) || 60) * 1000;
const WAKE = opt('--wake', 'Anorakdev');
const ONCE = args.includes('--once');
const base = (process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '');
const STATE = process.env.OASIS_FUEL_ALARM_STATE || path.join(ROOT, 'data', 'fuel-alarm.local.json');
const log = (m) => console.log(`${new Date().toTimeString().slice(0, 8)} ${m}`);

const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return {}; } };
const writeState = (s) => { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(s, null, 1)); };

async function cmd(body, headers) {
  const r = await fetch(`${base}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ok: r.ok && j.ok !== false, error: j.error || null };
}

/** The account's week, 0..1+ (null when unknown). */
export function weekOf(health, account, now = Date.now()) {
  const a = (health?.accounts?.accounts || []).find((x) => x.id === account);
  const w = a?.windows?.seven_day;
  // A reading from before a reset that has passed is unknown, not a figure (Merge Goat's LOW on 855126c1).
  const stale = typeof w?.resetsAt === 'number' && w.resetsAt < now;
  return { label: a?.label || account, used: typeof w?.utilization === 'number' && !stale ? w.utilization : null, resetsAt: w?.resetsAt ?? null };
}

/** What to do at this reading: 'alarm99' | 'alarm100' | 'rearm' | null, and the state after it. Pure. */
export function decide(state, used) {
  if (used === null) return { act: null, state };
  if (used < 0.9 && (state.fired99 || state.fired100)) return { act: 'rearm', state: {} };
  if (used >= 1 && !state.fired100) return { act: 'alarm100', state: { ...state, fired99: true, fired100: Date.now() } };
  if (used >= 0.99 && !state.fired99) return { act: 'alarm99', state: { ...state, fired99: Date.now() } };
  return { act: null, state };
}

async function alarm(label, used) {
  const pct = Math.floor(used * 100);
  const line = `${label} is at ${pct}%: press Reset for free (Claude Code settings, the ${label} account)`;
  // (1) Telegram: kept as pending and tried at every look until it goes (the line allows one tell per agent per 30 min).
  const s = readState(); writeState({ ...s, telegramPending: `⚠️ ${line}` });
  await sendPending();
  // (2) Anorak walks to him (his turn, if he has one): a wake on his current thread, as the named sender 'Fuel alarm'.
  const prompt = path.join(os.tmpdir(), `fuel-alarm-${process.pid}.txt`);
  fs.writeFileSync(prompt, `FUEL ALARM (no reply needed to anyone else): ${line}. Walk to the owner now with this, the exclamation-mark way: node C:/af_oasis/packages/oasis-agent-engine/scripts/me.mjs come "${line}". He asked for exactly this (3 Dec).`);
  const env = { ...process.env }; delete env.OASIS_AGENT_SECRET; delete env.OASIS_AGENT_ID; delete env.OASIS_SENDER;
  const w = spawnSync(process.execPath, [path.join(HERE, 'wake.mjs'), WAKE, '--as', 'Fuel alarm', '--keep-thread', '--prompt-file', prompt, '--note', `fuel ${pct}%`], { env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  try { fs.rmSync(prompt, { force: true }); } catch { /* gone */ }
  log(`wake ${WAKE}: exit ${w.status} ${(w.stdout || '').trim().slice(0, 160)}`);
}

/** The Telegram line, if one waits: the engine's tellOwner as the agent whose secret runs this (tell.mjs's own way). */
async function sendPending() {
  const s = readState();
  if (!s.telegramPending) return;
  const me = process.env.OASIS_AGENT_ID || '';
  const t = me ? await cmd({ cmd: 'tellOwner', agentId: me, text: s.telegramPending }, tokenHeaders()).catch((e) => ({ ok: false, error: e.message })) : { ok: false, error: 'no agent identity in this environment' };
  if (t.ok) { const { telegramPending: _sent, ...rest } = readState(); writeState({ ...rest, telegramSentAt: Date.now() }); }
  log(`telegram: ${t.ok ? 'sent' : `not yet (${t.error}); tried again next look`}`);
}

async function look() {
  await sendPending();
  let health;
  try { health = await (await fetch(`${base}/health`, { signal: AbortSignal.timeout(10_000) })).json(); } catch (e) { log(`engine not reached: ${e.message}`); return; }
  const { label, used } = weekOf(health, ACCOUNT);
  const before = readState();
  const { act, state } = decide(before, used);
  if (act === 'rearm') { writeState(state); log(`${label} is at ${Math.round(used * 100)}%: reset seen, armed again`); return; }
  if (act) { writeState(state); log(`${label} at ${(used * 100).toFixed(1)}%: ${act}`); await alarm(label, used); }
}

// Run only when started as a script (the tests import decide/weekOf).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  log(`fuel alarm on ${ACCOUNT}, every ${EVERY_MS / 1000} s, waking ${WAKE}`);
  await look();
  if (!ONCE) setInterval(() => { void look(); }, EVERY_MS);
}
