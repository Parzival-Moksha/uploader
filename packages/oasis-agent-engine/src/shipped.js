// What the agents did today, in a player's words (Anorak 6 Dec 14:32, shape agreed with Morrow): an agent says
// `node me.mjs shipped "<line>" [--area Studio]` when something it made is there for him; Mindcraft shows today's
// lines under each agent, newest first (GET /shipped?day=). One file per day: data/shipped-<YYYY-MM-DD>.local.jsonl
// (git-ignored). Tested: src/lib/__tests__/agent-engine-shipped.test.ts.
import fs from 'node:fs';
import path from 'node:path';

export const SHIPPED_MAX = 200;

/** The local day of a time: 2026-12-06. */
export function dayOf(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * { line, area } as kept, or an Error's message to say back. A line is for a player: no commit hashes, one line,
 * at most 200 characters. area: one word (Studio, Mindcraft, VR), optional.
 */
export function cleanShipped({ line, area } = {}) {
  const l = String(line ?? '').replace(/\s+/g, ' ').trim();
  if (!l) return { error: 'shipped: one line in a player\'s words, what is there for him now' };
  if (l.length > SHIPPED_MAX) return { error: `shipped: at most ${SHIPPED_MAX} characters (this one has ${l.length})` };
  // A hash: 8 to 40 hex characters with a digit, or 7 with a digit and a letter ('build 1234567' is a number).
  if (/\b(?=[0-9a-f]*\d)[0-9a-f]{8,40}\b|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7}\b/i.test(l)) return { error: 'shipped: no commit hashes; say what changed for a player' };
  let a = null;
  if (area != null && String(area).trim()) {
    a = String(area).trim();
    if (!/^[\p{L}\p{N}][\p{L}\p{N} -]{0,23}$/u.test(a)) return { error: 'shipped: --area is one short word (Studio, Mindcraft, VR)' };
  }
  return { line: l, area: a };
}

const fileFor = (dir, day) => path.join(dir, `shipped-${day}.local.jsonl`);

/** Append one entry: { at, agentId, name, line, area? }. */
export function appendShipped(dir, entry) {
  fs.mkdirSync(dir, { recursive: true });
  const e = { at: entry.at, agentId: entry.agentId, name: entry.name, line: entry.line, ...(entry.area ? { area: entry.area } : {}) };
  fs.appendFileSync(fileFor(dir, dayOf(e.at)), `${JSON.stringify(e)}\n`);
  return e;
}

/** A day's entries, newest first; a broken line is skipped. */
export function readShipped(dir, day = dayOf()) {
  if (!/^\d{4}-\d\d-\d\d$/.test(String(day))) throw new Error('day: YYYY-MM-DD');
  let body = '';
  try { body = fs.readFileSync(fileFor(dir, day), 'utf8'); } catch { return []; }
  const out = [];
  for (const l of body.split('\n')) {
    if (!l.trim()) continue;
    try { const e = JSON.parse(l); if (e && typeof e.line === 'string' && typeof e.at === 'number') out.push(e); } catch { /* skipped */ }
  }
  return out.sort((a, b) => b.at - a.at);
}
