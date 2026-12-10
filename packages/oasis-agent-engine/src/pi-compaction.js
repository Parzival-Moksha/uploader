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
