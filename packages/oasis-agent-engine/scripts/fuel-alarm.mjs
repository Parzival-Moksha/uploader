#!/usr/bin/env node
// Fuel alarm: the owner presses 'Reset for free' for an account when its week reaches 99% (the owner, 3 Dec ~09:10, via
// Anorak: 'the moment it hits 99 percent... send me a message on Telegram, or run to me with an exclamation mark').
// No Claude turn is needed (at 99% no agent may be able to answer): a plain loop on the engine's own reading
// (/health accounts[].windows.seven_day.utilization). At 99%: one Telegram line (tell.mjs's engine command, as the agent
// whose secret runs this), and a wake for Anorak to walk to him. Once; again only at 100% without a reset; nothing before
// 99. A reset (the reading falls under 90%) arms it again. State in data/fuel-alarm.local.json (survives a restart of it).
//
//
// Outages too (Anorak 6 Dec 19:08 and 7 Dec 02:22: eight agents failed for an hour on an expired login and nothing told
// him; every account out sat only in the log every ten minutes): the minute /health says every account is out
// (accounts.allExhausted), one line with the time it ends; the minute an account says its sign-in expired
// (accounts[].signedOut, from the engine), one line with the one thing to do. Once each; armed again when it clears.
//
//   node fuel-alarm.mjs [--account yahoo-fr] [--every 60] [--wake Anorakdev] [--once]
//   (--once: one look and exit, for tests.) OASIS_ENGINE_URL, OASIS_FUEL_ALARM_STATE point it elsewhere.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokenHeaders } from '../src/token.js';
import { commandForms } from '../src/shell-arg.js';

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

/** Outages at this reading: [{ key, line }] to say now, and the state after (said ones kept, cleared ones armed again). Pure. */
export function decideOutages(state, health, now = Date.now()) {
  const acc = health?.accounts || {};
  const said = { ...(state.outages || {}) };
  const out = [];
  const hhmm = (t) => new Date(t).toTimeString().slice(0, 5);
  const current = {};
  if (acc.allExhausted) current['all-out'] = `Every Claude account is out of usage until ${acc.firstReset ? hhmm(acc.firstReset) : 'later'}: agents wait and go on by themselves then. Nothing to press, unless you want to add an account or buy extra usage.`;
  for (const a of acc.accounts || []) {
    if (a?.signedOut) current[`signed-out:${a.id}`] = `${a.label || a.id}'s Claude sign-in has expired, and agents on it stop. To fix: ${a.signedOut.fix || `sign in again: claude /login${a.cli ? '' : ` with CLAUDE_CONFIG_DIR set to that account's folder`}`}.`;
  }
  // Telegram (Anorak 7 Dec 07:3x): every account out happens five times a day by plan until 8 Dec, so its Telegram line
  // goes at most once in 24 hours and never 23:00-09:00 (the wake to Anorak and the page say it every time); an expired
  // sign-in needs his hand: Telegram at once, any hour, once per sign-in.
  let allOutTelegramAt = state.allOutTelegramAt || 0;
  const hour = new Date(now).getHours();
  for (const [key, line] of Object.entries(current)) {
    if (said[key]) continue;
    said[key] = now;
    let telegram = true;
    if (key === 'all-out') {
      telegram = now - allOutTelegramAt >= 24 * 3_600_000 && hour >= 9 && hour < 23;
      if (telegram) allOutTelegramAt = now;
    }
    out.push({ key, line, telegram });
  }
  for (const key of Object.keys(said)) if (!current[key]) delete said[key];
  return { say: out, state: { ...state, outages: said, ...(allOutTelegramAt ? { allOutTelegramAt } : {}) } };
}

async function alarm(label, used, given = null, telegram = true) {
  const pct = Math.floor((used || 0) * 100);
  const line = given || `${label} is at ${pct}%: press Reset for free (Claude Code settings, the ${label} account)`;
  // (1) Telegram: kept as pending and tried at every look until it goes (the line allows one tell per agent per 30 min).
  const s = readState(); if (telegram) writeState({ ...s, telegramPending: [s.telegramPending, `⚠️ ${line}`].filter(Boolean).join(String.fromCharCode(10)) });
  await sendPending();
  // (2) Anorak walks to him (his turn, if he has one): a wake on his current thread, as the named sender 'Fuel alarm'.
  const prompt = path.join(os.tmpdir(), `fuel-alarm-${process.pid}.txt`);
  // A planned all-out outside its once-a-day Telegram slot: Anorak is told, and does not walk to him either (7 Dec).
  fs.writeFileSync(prompt, telegram
    ? `FUEL ALARM (no reply needed to anyone else): ${line}. Walk to the owner now with this, the exclamation-mark way: ${commandForms((q) => `node ${q(path.join(HERE, 'me.mjs').split(path.sep).join('/'))} come "${line}"`).map((f) => `${f.label}${f.line}`).join('  or  ')} . He asked for exactly this (3 Dec).`
    : `FUEL ALARM, for you only (no walk to the owner, no Telegram: every account out is planned until 8 Dec and he gets it at most once a day, 09-23): ${line}`);
  const env = { ...process.env }; delete env.OASIS_AGENT_SECRET; delete env.OASIS_AGENT_ID; delete env.OASIS_SENDER;
  const w = spawnSync(process.execPath, [path.join(HERE, 'wake.mjs'), WAKE, '--as', 'Fuel alarm', '--keep-thread', '--prompt-file', prompt, '--note', given ? 'outage' : `fuel ${pct}%`], { env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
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
  const o = decideOutages(readState(), health);
  writeState(o.state);
  for (const x of o.say) { log(`outage: ${x.key}${x.telegram ? '' : ' (no Telegram: once a day, 09-23)'}`); await alarm(null, null, x.line, x.telegram); }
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
