// A Pi turn whose model server did not answer must end as an error the owner can read, not as a clean empty answer
// (Conrad 9 Dec: Qwen Qween and Qwen King, connection refused, 56 s, no tokens, "success" with an empty result). Pi
// retries by itself, then reports the last error in auto_retry_end (finalError) or in the assistant message
// (stopReason 'error', errorMessage). This keeps the last error of a turn and says, at its end, whether the turn
// produced nothing and so failed. Pure, tested in agent-engine-pi-turn-error.test.ts.

/**
 * Fold one Pi event into the turn's record: s.err (the last model error), s.sawOutput (text or a tool call came at any
 * point), and s.last, the LAST assistant reply of the turn ({ text, tool, stop, output }): a turn that said one thing early
 * and then died thinking (Qwen King, 9 Dec, 16:57 to 17:04: a line, two tool calls, then a reply that spent the whole
 * 16,384-token cap thinking) must be judged by how it ended. Pi sends message_start then message_end per reply; stopReason
 * is on message_end ('stop', 'length', 'toolUse', 'error', 'aborted').
 */
export function trackPiTurn(s, e) {
  if (!e || typeof e !== 'object') return;
  if (e.type === 'message_start' && e.message?.role === 'assistant') { s.cur = { text: false, tool: false }; return; }
  if (e.type === 'message_update') {
    const a = e.assistantMessageEvent || {};
    if (a.type === 'text_delta' && a.delta) { s.sawOutput = true; (s.cur ||= { text: false, tool: false }).text = true; }
    else if (a.type === 'error') s.err = String(a.error?.errorMessage || a.reason || 'unknown');
    return;
  }
  if (e.type === 'tool_execution_start') { s.sawOutput = true; if (s.last) s.last.tool = true; return; }
  if (e.type === 'message_end' && e.message?.role === 'assistant') {
    if (e.message.stopReason === 'error' || e.message.errorMessage) s.err = String(e.message.errorMessage || 'unknown');
    else s.err = null;
    const parts = Array.isArray(e.message.content) ? e.message.content : [];
    const cur = s.cur || { text: false, tool: false };
    const text = cur.text || parts.some((c) => c && c.type === 'text' && String(c.text || '').trim());
    const tool = cur.tool || e.message.stopReason === 'toolUse' || parts.some((c) => c && c.type === 'toolCall');
    if (text || tool) s.sawOutput = true;
    s.last = { text, tool, stop: e.message.stopReason || null, output: Number.isFinite(e.message.usage?.output) ? e.message.usage.output : null };
    s.cur = null;
    return;
  }
  if (e.type === 'auto_retry_start' && e.errorMessage) { s.err = String(e.errorMessage); return; }
  if (e.type === 'auto_retry_end') { if (e.success === false) s.err = String(e.finalError || s.err || 'unknown'); else if (e.success === true) s.err = null; }
}

const clean = (t) => String(t).replace(/\s+/g, ' ').trim().slice(0, 300);

const count = (n) => Math.round(n).toLocaleString('en-US');

/**
 * At the turn's end: the line to fail it with, or null when the turn answered (or was cut by the owner). The judge is the
 * last reply: a stop at the output limit ('length'), or a whole turn with no text and no tool call, is an error; a last reply that is only a
 * tool call is not (a turn can end on a tool: aborted by the owner, or a tool that ends the run). Without any reply record
 * (no message_end seen) it falls back to whether the turn produced anything at all.
 */
export function emptyTurnError(s, { cancelled = false, tokens = null, outputTokens = null } = {}) {
  if (cancelled) return null;
  const last = s.last;
  if (last?.stop === 'aborted') return null;
  const silent = last ? !last.text && !last.tool : !s.sawOutput;
  const cut = last?.stop === 'length';
  // A silent last reply after the turn said or did something is the normal end of a turn (a model often ends empty after its
  // last tool, and an agent-started turn answered through say.mjs ends so: the owner ruled 6 Dec these are not red). Only the
  // output limit, or a whole turn that produced nothing, is an error.
  const failed = silent && last?.stop === 'error' && Boolean(s.err); // the model server failed on the last reply
  if (!cut && !failed && !(silent && !s.sawOutput)) return null;
  const out = last && last.output != null ? last.output : outputTokens;
  if (cut && !silent) return `The model's last reply was cut at the output limit (${out > 0 ? `${count(out)} tokens` : 'its token cap'}); ask again or ask for less`;
  if (s.err) return `Its model server did not answer: ${clean(s.err)}`;
  if (tokens === 0) return 'Its model server did not answer (the turn ended with no text and no tokens)';
  // The other silence (Conrad, Qwen Qween, 9 Dec: 16,384 output tokens, the output limit, result "", logged as a success):
  // tokens were spent but no text and no tool call came, so the model only thought, or was cut off while thinking.
  if (out > 0) return `The model spent ${count(out)} tokens without saying anything; ask again or ask for less`;
  if (tokens > 0) return 'The model ended its turn without saying anything; ask again';
  return null;
}

export function newPiTurn(s) { s.err = null; s.sawOutput = false; s.last = null; s.cur = null; }
