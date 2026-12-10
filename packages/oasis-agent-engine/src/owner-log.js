// One log for the owner (Anorak 5 Dec 21:10; the owner: 'a common log for all the agents... a sanitized log... in carbon
// language', mission docs/missions/agents-log.md). First step: what the engine already knows concerns him, newest
// first, one or two plain sentences each, three kinds told apart at a glance:
//   needs  something waits for him (an agent's question or permission card, a question filed in his list)
//   done   something is ready or finished for him (a line an agent wrote for him, a video ready, a build agent built)
//   broke  something of his did not go through (a turn he started that ended in an error, a build agent that failed)
// Never the agents' chatter: only these. Pure: entries in, entries out (index.js keeps and saves them).

import crypto from 'node:crypto';
import { looksSecret } from './memory.js';

/** The dedupe key kept on disk: a short hash of the raw ref (Merge Goat's FAIL on 44fb1f69: masking it merged every
 *  card's UUID into one key; a raw ref could carry a headline's key). Exact for dedupe, readable for nobody. */
export const refKey = (ref) => (ref ? `h:${crypto.createHash('sha256').update(String(ref)).digest('hex').slice(0, 16)}` : null);

export const OWNER_LOG_MAX = 300;
export const KINDS = ['needs', 'done', 'broke'];
/** The same thing twice within this long is one entry (a card asked again, a status echoed). */
export const SAME_MS = 10 * 60_000;

const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * No key or token kept on disk (Merge Goat's LOW on 51171984: a permission card's headline can quote 'curl -H
 * "Authorization: Bearer ..."', and the card was transient where the log is kept). The value after Authorization,
 * Bearer, or token/key/secret/password with = or :, and any long key-like run, become '•••'; if memory.js still sees a
 * secret, only the line's start is kept.
 */
export function maskSecrets(text) {
  let t = String(text ?? '')
    .replace(/(authorization\s*:\s*(?:bearer|basic|token)?\s*|\bbearer\s+|\b(?:api[_-]?key|access[_-]?token|token|secret|password|passwd|pwd)\s*[=:]\s*)(["']?)[^\s"']+/gi, '$1$2•••')
    .replace(/[A-Za-z0-9_+=-]{32,}/g, '•••');
  if (looksSecret(t)) t = `${t.slice(0, 40).replace(/\S+$/, '')}… (the rest held back: it looked like a key)`;
  return t;
}

/** A clean entry, or null. ref: what it is about (agent id + a key), so the same thing is not logged twice. */
export function logEntry({ kind, agentId = null, agentName = null, text, ref = null, at = Date.now() } = {}) {
  if (!KINDS.includes(kind)) return null;
  const t = clip(maskSecrets(text), 300);
  if (!t) return null;
  return { id: `log-${at.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, at, kind, agentId: agentId ? clip(agentId, 60) : null, agentName: agentName ? clip(agentName, 60) : null, text: t, ref: refKey(ref) };
}

/** The list with this entry added (or not: the same ref within SAME_MS), the last OWNER_LOG_MAX kept. */
export function addEntry(list, entry) {
  if (!entry) return list;
  if (entry.ref && list.some((e) => e.ref === entry.ref && entry.at - e.at < SAME_MS)) return list;
  return [...list, entry].slice(-OWNER_LOG_MAX);
}

/** Newest first, at most `limit`, optionally only since a time. */
export function ownerLogView(list, { limit = 100, since = 0 } = {}) {
  return list.filter((e) => e.at >= since).sort((a, b) => b.at - a.at).slice(0, Math.max(1, Math.min(limit, OWNER_LOG_MAX)));
}

/**
 * What an agent's event means for him, if anything -> { kind, text, ref } or null. agentName: its name. Only events the
 * engine itself stands behind: a turn's end (its line for him, its question, its error on a turn he started) and a
 * permission card.
 */
export function entryFromEvent(agentId, agentName, kind, p = {}) {
  const who = agentName || 'An agent';
  if (kind === 'turn.end') {
    if (p.forOwnerLine) return { kind: 'done', text: `${who}: ${p.forOwnerLine}`, ref: `${agentId}|line|${clip(p.forOwnerLine, 80)}` };
    if (p.outcome === 'needs-decision' && (p.reason === 'question' || p.reason === 'plan')) return { kind: 'needs', text: `${who} asks you ${p.reason === 'plan' ? 'to look at a plan' : 'a question'} and waits for your answer.`, ref: `${agentId}|ask|${p.reason}` };
    // A question in its reply: his only when the turn was his (or the reply was marked for him), never one agent asking another.
    if (p.outcome === 'needs-decision' && p.reason === 'question-text' && (p.forOwner || p.from?.kind === 'owner')) return { kind: 'needs', text: `${who} asked you something in its reply and waits for your answer.`, ref: `${agentId}|ask-text` };
    // His too: a turn that started by itself and that he is in (it keeps its origin, so it names no sender).
    if (p.outcome === 'error' && (p.from?.kind === 'owner' || (p.startedItself && p.forOwner))) return { kind: 'broke', text: `${who} stopped on what you asked: ${clip(p.reason || 'an error', 160)}.`, ref: `${agentId}|error|${clip(p.reason, 60)}` };
    return null;
  }
  if (kind === 'permission.request') {
    const what = clip(p.headline || p.description || p.toolName || 'something', 160);
    return { kind: 'needs', text: `${who} waits for your yes: ${what}`, ref: `${agentId}|perm|${p.requestId || what}` };
  }
  return null;
}
