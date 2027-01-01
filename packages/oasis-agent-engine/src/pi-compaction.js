// What Pi's compaction does to a long turn (Conrad, Qwen Qween, 9 Dec: a 55-minute turn, one compaction at the 64k ceiling,
// and afterwards she no longer knew her task). Pi keeps only the last 20k tokens word for word (keepRecentTokens) and
// summarizes the rest, the message that started the turn included. The adapter (pi-acp.mjs) keeps that message and, when Pi
// reports a finished compaction, queues it again as a steer; this file holds the pure parts, tested in agent-engine-pi-compaction.test.ts.

/** The largest task re-sent after a compaction: a task bigger than this would fill the context it was sent to protect. */
export const ANCHOR_MAX_CHARS = 40000;

/** The thread line for a finished compaction, or null when Pi's event is not one (aborted, failed, or not a compaction). */
export function compactionNotice(e) {
  if (!e || e.type !== 'compaction_end' || e.aborted || !e.result) return null;
  const n = Number(e.result.tokensBefore);
  return Number.isFinite(n) && n > 0 ? `context compacted at ${Math.round(n).toLocaleString('en-US')} tokens` : 'context compacted';
}

/** The message that puts the turn's task back after a compaction; null when there is no task or no run to put it into. */
export function anchorMessage(task, running) {
  if (!running || typeof task !== 'string' || !task.trim()) return null;
  const body = task.length > ANCHOR_MAX_CHARS ? `${task.slice(0, ANCHOR_MAX_CHARS)}\n[... cut here: the rest of the message was too long to repeat]` : task;
  return `[Oasis: your context was just compacted, so the older part of this turn is now a summary. Nothing is new here, and parts of it may be done already: check the summary before you repeat an action. Below is the message that started this turn, word for word, with who you are. Keep working on it; do not answer this note.]\n\n${body}`;
}

/**
 * Does the run go on after this compaction, so that its task must be put back (Conrad, 31 Dec: on Glimmer the task came
 * back as a steer after compactions at the END of a run too; Pi then held it and handed it in with the next, unrelated
 * message, which got "ACK-7" as its answer). Only two compactions are inside a run that continues: one in the middle of a
 * tool loop (the last answer asked for tools: stopReason 'toolUse'), and one Pi makes to retry a turn that overflowed
 * (willRetry). One after the final answer, one before a new prompt (that prompt comes after it, whole) and one asked for
 * by the engine (manual) need nothing.
 */
export function anchorWanted({ running = false, reason = null, willRetry = false, lastStop = null } = {}) {
  if (!running || reason === 'manual') return false;
  return willRetry === true || lastStop === 'toolUse';
}

const COMPACT_INT = /^\d{1,7}$/;
/**
 * Pi's own compaction settings for one session, from the engine (pi-context.js piCompactionPlan): { reserveTokens,
 * keepRecentTokens } for its settings.json, or null (Pi's defaults: 16,384 and 20,000). Both numbers or none; the trigger
 * (window - reserve) must leave at least 8,192 tokens, and what is kept must be smaller than the trigger.
 */
export function piCompactionSettings(env = {}, contextWindow = null) {
  const r = String(env.OASIS_PI_COMPACT_RESERVE ?? '').trim();
  const k = String(env.OASIS_PI_COMPACT_KEEP ?? '').trim();
  if (!COMPACT_INT.test(r) || !COMPACT_INT.test(k)) return null;
  const reserveTokens = Number(r);
  const keepRecentTokens = Number(k);
  if (reserveTokens < 1024 || keepRecentTokens < 1024) return null;
  if (Number.isFinite(contextWindow) && contextWindow > 0 && (contextWindow - reserveTokens < 8192 || keepRecentTokens >= contextWindow - reserveTokens)) return null;
  return { reserveTokens, keepRecentTokens };
}
