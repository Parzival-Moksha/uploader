// An agent the engine let go of (its session was opened elsewhere) stays the same agent. 24 Dec 2026: Tyler was let go,
// and a summon of the same session would have made a stranger with a body, home, voice and hours of its own, because
// only the roster knew that thread 1b44b5f6 belongs to identity 41970a44. So what the roster knew is kept aside here,
// with the messages that still waited, and given back when the Oasis drives that session again (index.js spawnAgent).
// Its schedule is kept apart, as before (schedule.js keepSchedule). Kept 30 days.
import path from 'node:path';
import { readKept, writeKept } from './schedule.js';

/** Next to the roster: data/agent-engine.local.json -> data/agent-engine.kept-agents.local.json. */
export function keptAgentsFileFor(rosterFile) {
  const base = path.basename(rosterFile);
  return path.join(path.dirname(rosterFile), /\.local\.json$/i.test(base) ? base.replace(/\.local\.json$/i, '.kept-agents.local.json') : base.replace(/(\.json)?$/i, '.kept-agents.json'));
}

// What belonged to that moment, or is kept elsewhere: its process, an open turn, a wait for an account, a
// booked move, its schedule.
const NOT_KEPT = ['pid', 'turnOpenAt', 'parked', 'bookedMove', 'planHome', 'schedule', 'appointments', 'wake', 'sessionId', 'cwd'];

/** Put an agent aside before it is let go. `waiting`: its journal entries (journal.js queuedFor). */
export function keepAgent(file, agent, { waiting = [], now = Date.now() } = {}) {
  if (!agent?.sessionId || typeof agent.rosterEntry !== 'function') return false;
  const spec = { ...agent.rosterEntry(), identity: agent.identity || agent.sessionId };
  // A build's agent has limits of that build only (build.js), and only a Claude agent is summoned back by its session.
  if (spec.building || (spec.runtime && spec.runtime !== 'claude')) return false;
  for (const k of NOT_KEPT) delete spec[k];
  const all = readKept(file, now);
  all[agent.sessionId] = { spec, cwd: agent.cwd || null, waiting: waiting.filter((e) => !e.resume), keptAt: now };
  writeKept(file, all);
  return true;
}

/** What is kept for a session, or null; it stays in the file. */
export function keptAgent(file, sessionId, now = Date.now()) {
  if (!sessionId) return null;
  const all = readKept(file, now);
  const kept = Object.hasOwn(all, sessionId) ? all[sessionId] : null;
  return kept?.spec && typeof kept.spec === 'object' ? { spec: kept.spec, cwd: typeof kept.cwd === 'string' ? kept.cwd : null, waiting: Array.isArray(kept.waiting) ? kept.waiting : [] } : null;
}

/**
 * Why this summon may not bring it back, or null. The rules of an agent with limits are relative to its folder
 * (Write(./**)), so naming another folder would choose where it may write (Hacker on 64494048).
 */
export function returnProblem(kept, cwd) {
  if (!kept.spec.locked && !kept.spec.allowedOnly) return null;
  const same = (p) => { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
  if (kept.cwd && same(kept.cwd) === same(cwd)) return null;
  return `${kept.spec.name || 'this agent'} ${kept.spec.locked ? 'is locked' : 'runs on its allowed list only'}, and those limits belong to its folder: summon it in ${kept.cwd || 'the folder it ran in'}`;
}

/** It is driven again. */
export function dropKeptAgent(file, sessionId, now = Date.now()) {
  const all = readKept(file, now);
  if (!Object.hasOwn(all, sessionId)) return;
  delete all[sessionId];
  writeKept(file, all);
}

/**
 * The start of an agent that comes back: what was kept, and over it what the summon names. An agent that was locked or
 * held to its allowed list comes back with exactly the limits it had: a summon is no way around them.
 */
export function specForReturn(kept, asked, { idTaken = () => false } = {}) {
  const { id, ...rest } = kept.spec;
  const named = Object.fromEntries(Object.entries(asked).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  if (rest.locked || rest.allowedOnly) for (const k of ['permissionMode', 'allowedTools', 'allowRules', 'allowedOnly', 'chrome', 'worldTools']) delete named[k];
  return { ...rest, ...named, ...(typeof id === 'string' && /^agent-[\w-]{1,40}$/.test(id) && !idTaken(id) ? { id } : {}) };
}
