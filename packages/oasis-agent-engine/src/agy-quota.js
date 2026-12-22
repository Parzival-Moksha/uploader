// Antigravity's usage limits (the owner, 11 Dec: "seamless fallback when Antigravity credits run out"). agy has two
// quotas, one for the third-party models (Claude, GPT) and one for Gemini. A refusal is a NORMAL turn (end_turn) whose
// reply is one warning line, so without this the engine counted the message as answered and it was gone. Pure, tested in
// agent-engine-agy-quota.test.ts; hermes.js holds and switches, index.js moves an agent when both quotas are out.

/** Which quota a model draws from. */
export const poolOf = (model) => (/^(claude|gpt)/i.test(String(model || '')) ? 'third-party' : 'gemini');

// A reply is an agent's own words too ("⚠ Upload limit reached"): agy's warning names a usage limit or quota AND ends
// with its own tail (when it resets, or the other models). An error of the prompt is the provider's own text.
const REPLY_LIMIT = /usage limit reached|quota/i;
const REPLY_TAIL = /\b(?:resets?|refresh(?:es)?|try again)\s+(?:in|after)\b|limit to reset|switch to gemini/i;
const ERROR_LIMIT = /RESOURCE_EXHAUSTED|\b429\b|exhausted your (capacity|quota)|usage limit reached/i;
const UNIT_MS = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };

/** "Resets in 51m32s", "reset after 1s", "resets in 6 days, 3 hours" -> ms, or null. */
function resetIn(text) {
  const m = /\b(?:resets?|refresh(?:es)?|try again)\s+(?:in|after)\s+((?:\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])[\s,]*(?:and\s+)?)+)/i.exec(text);
  if (!m) return null;
  let ms = 0;
  for (const [, n, unit] of m[1].matchAll(/(\d+(?:\.\d+)?)\s*([dhms])[a-z]*/gi)) ms += Number(n) * UNIT_MS[unit.toLowerCase()];
  return ms;
}

/**
 * Is this the end of a turn agy refused for quota? text: the turn's last words, or the error of a failed prompt
 * (fromError). In a reply only its LAST line counts, and it must be agy's own warning (it starts with the warning
 * sign): an agent talking about limits is not one. -> { window: '5-hour'|'weekly'|'short', resetMs|null, line } or null.
 */
export function quotaRefusal(text, { fromError = false } = {}) {
  const all = String(text || '').trim();
  if (!all) return null;
  const line = fromError ? all : all.slice(all.lastIndexOf('\n') + 1).trim();
  if (!fromError && (!line.startsWith('⚠') || line.length > 400)) return null;
  if (fromError ? !ERROR_LIMIT.test(line) : !(REPLY_LIMIT.test(line) && REPLY_TAIL.test(line))) return null;
  const resetMs = resetIn(line);
  const window = /week|7[- ]?day/i.test(line) ? 'weekly' : /\d+[- ]?hour/i.test(line.replace(/resets? .*$/i, '')) ? '5-hour' : 'short';
  return { window, resetMs, line: line.slice(0, 400) };
}

/** When the refusal names no reset time: how long before agy is asked again. */
const DEFAULT_MS = { '5-hour': 60 * 60_000, weekly: 6 * 60 * 60_000, short: 15 * 60_000 };
/** A limit that is back sooner than this is waited out: not worth another model. */
export const SHORT_MS = 5 * 60_000;
/** Another harness loses the Antigravity conversation: only for a limit longer than this (Anorak, 11 Dec). */
export const MOVE_MS = 30 * 60_000;

/**
 * Where an agent with no Antigravity quota can go: only to a harness that can run here, Claude first. claudeProblem:
 * signin.js's sentence, or null. -> { targets: ['claude'|'codex'], why: [what rules the others out] }
 */
export function moveTargets({ claudeProblem = null, claudeOut = false, codexReady = false }) {
  const targets = [];
  const why = [];
  if (claudeOut) why.push('Claude: every account is out of its limit');
  else if (claudeProblem) why.push(`Claude: ${claudeProblem}`);
  else targets.push('claude');
  if (codexReady) targets.push('codex');
  else why.push('Codex: not set up and signed in on this computer');
  return { targets, why };
}

/**
 * Until when a quota is out. misses: refusals in a row without a turn that worked, so a reset time that proves wrong
 * is not asked again every few seconds (30 s, doubling, at most 1 h; never shorter than what agy said).
 */
export function outUntil(refusal, { now = Date.now(), misses = 1 } = {}) {
  const said = refusal.resetMs == null ? DEFAULT_MS[refusal.window] : refusal.resetMs + 5000;
  const floor = Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, misses - 1));
  return now + Math.max(said, floor);
}

/** The two quotas as the engine knows them, shared by all its Gemini agents. */
export class QuotaPools {
  constructor() { this.until = new Map(); }
  mark(pool, until) { if (Number.isFinite(until) && until > (this.until.get(pool) || 0)) this.until.set(pool, until); }
  /** The time it is out until, or 0. */
  out(pool, now = Date.now()) { const t = this.until.get(pool) || 0; return t > now ? t : 0; }
  clear(pool) { if (pool) this.until.delete(pool); else this.until.clear(); }
}
export const agyPools = new QuotaPools();

/** The Gemini model that stands in for a Claude or GPT one, among those this agy lists: Neon first. */
export function standInModel(modelIds) {
  const ids = (modelIds || []).map((id) => String(id).replace(/\[.*$/, ''));
  const plain = ids.filter((id) => poolOf(id) === 'gemini' && !/orchestrator/i.test(id));
  const neon = plain.find((id) => /neon/i.test(id));
  // 'gemini-4-neon-high' lists its effort in the name: keep the family, the caller picks the effort.
  return neon || plain[0] || null;
}

/** The same family with the effort the Claude/GPT model had ('claude-opus-5-6-medium' -> 'gemini-4-neon-medium'; any Claude version). */
export function standInFor(own, modelIds) {
  const first = standInModel(modelIds);
  if (!first) return null;
  const effort = /-(xhigh|high|medium|low)$/i.exec(String(own || ''))?.[1];
  const ids = (modelIds || []).map((id) => String(id).replace(/\[.*$/, ''));
  const same = effort ? first.replace(/-(xhigh|high|medium|low)$/i, `-${effort}`) : null;
  return same && ids.includes(same) ? same : first;
}

/** Said to an agent whose turn was cut off by the limit after it had already done things: not to do them twice. */
export const AGY_CONTINUE = '[Oasis: your last turn was cut off by an Antigravity usage limit. Part of it may already be done (check before doing anything twice). Carry on and finish answering what follows.]';

/** HH:MM, with the day when it is not today. */
export function clockOf(ts, now = Date.now()) {
  const d = new Date(ts);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (new Date(now).toDateString() === d.toDateString()) return hm;
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${hm}`;
}
