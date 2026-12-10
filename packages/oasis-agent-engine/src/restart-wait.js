// A restart he asked for 'when everyone is idle' (the owner, 6 Dec 14:27: it never fired; Perf's VR watcher, a helper
// program left running by an agent between turns, held it for ever, and a busy village is never idle all at once).
// Pure, tested (src/lib/__tests__/agent-engine-restart-wait.test.ts, engine-restart-script.test.ts); index.js keeps the wait.
import fs from 'node:fs';
import path from 'node:path';

/** How often a waiting --when-idle restart writes a heartbeat line to logs/engine-restarts.log (5 minutes). */
export const IDLE_WAIT_LOG_INTERVAL_MS = 5 * 60_000;

/**
 * What still holds the wait. Turns and subagents always; a helper program of an agent that is not in a turn only for
 * the grace after he asked (after it, the restart goes ahead and names what it stops).
 * all: { agentName: [what runs] } (index.js helpersByName). -> the same shape.
 */
export function restartBlockers(all, waitedMs, graceMs) {
  if (waitedMs < graceMs) return all;
  const out = {};
  for (const [name, list] of Object.entries(all || {})) {
    if (list.some((x) => x === 'in the middle of a turn' || String(x).startsWith('subagent '))) out[name] = list;
  }
  return out;
}

/** In his words, for the line under the button: 'Perf (a helper program), ASI Piller (in a turn)'. */
export function waitingWords(map) {
  const word = (x) => (x === 'in the middle of a turn' ? 'in a turn' : String(x).startsWith('subagent ') ? 'a subagent' : 'a helper program');
  return Object.entries(map || {}).map(([name, list]) => `${name} (${[...new Set(list.map(word))].join(', ')})`).join(', ');
}

/** Held while the restart waits: a message that would start a new turn, from anyone but him. */
export function holdsForRestart(waiting, from) {
  return !!waiting && from?.kind !== 'owner';
}

function cleanLogField(value, fallback = 'unknown', max = 120) {
  const s = String(value ?? '').replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (s || fallback).slice(0, max);
}

function isoTime(ms) {
  return new Date(Number.isFinite(ms) ? ms : Date.now()).toISOString();
}

export function formatWaitedMinutes(waitedMs) {
  const mins = Math.max(0, Math.round((Number.isFinite(waitedMs) ? waitedMs : 0) / 60_000));
  return `${mins} min`;
}

/**
 * Second half of logs/engine-restarts.log: written by the supervisor when it actually restarts the engine.
 * Format: fired <time> <commit before> -> <commit after> (asked <time> by <who>, waited <minutes>)
 */
export function formatFiredLine({ firedAt, beforeCommit, afterCommit, askedAt, askedBy } = {}) {
  const fired = Number.isFinite(firedAt) ? firedAt : Date.now();
  const asked = Number.isFinite(askedAt) ? askedAt : fired;
  const before = cleanLogField(beforeCommit, 'unknown', 40);
  const after = cleanLogField(afterCommit, 'unknown', 40);
  const who = cleanLogField(askedBy, 'Settings', 80);
  return `fired ${isoTime(fired)} ${before} -> ${after} (asked ${isoTime(asked)} by ${who}, waited ${formatWaitedMinutes(fired - asked)})`;
}

/**
 * 5-minute heartbeat line while a --when-idle restart is still waiting, naming who holds it.
 */
export function formatWaitingLine({ at, askedAt, askedBy, holders } = {}) {
  const now = Number.isFinite(at) ? at : Date.now();
  const asked = Number.isFinite(askedAt) ? askedAt : now;
  const who = cleanLogField(askedBy, 'unknown', 80);
  const heldBy = cleanLogField(holders, 'unknown', 240);
  return `waiting ${isoTime(now)} (asked ${isoTime(asked)} by ${who}, waited ${formatWaitedMinutes(now - asked)}): held by ${heldBy}`;
}

/** True when at least `intervalMs` (default 5 min) has passed since the last waiting log (or ask). */
export function shouldLogIdleWait(state, now = Date.now(), intervalMs = IDLE_WAIT_LOG_INTERVAL_MS) {
  if (!state) return false;
  const last = Number.isFinite(state.lastWaitLogAt) ? state.lastWaitLogAt : state.askedAt;
  if (!Number.isFinite(last)) return false;
  return now - last >= intervalMs;
}

/** Append one single-line entry to logs/engine-restarts.log; never throws into a restart path. */
export function appendRestartLog(logPath, line) {
  if (!logPath || !line) return false;
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, `${String(line).replace(/[\r\n]+/g, ' ').trim()}\n`);
    return true;
  } catch {
    return false;
  }
}
