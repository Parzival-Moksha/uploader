// Whose turn it is, booked when the turn TAKES a message, never when it is sent. The owner, 9 Dec 19:56: he asked Conrad
// something one second before another agent's turn ended; booked at the send, his question went on that turn and was
// cleared with it, his own turn started with no owner, and the next agent's note that folded in took it: the answer to
// him was folded 'between agents'. Both runtimes book here (agent.js at the CLI's echo, hermes.js when it composes a turn).
//
// On the agent: turnFrom (who started this turn), turnMixed, turnOwner (he is in it), and ownerOpen: he has a message the
// agent took and has not answered. It stays open until a turn ends with words, so what the agent writes next is his
// whatever arrived in between, also when a turn died or the engine restarted on the way (it is in the roster).
//
// A turn keeps the origin it started with (Anorak, 9 Dec): one that started by itself (a background job finished) has no
// sender, and a message that folds in later does not become one (turnSelf): turn.end says startedItself, and the thread
// shows the turn as it would without that message.

/** A turn starts with nobody booked (a turn cut off by a crash left its own behind). ownerOpen stays. */
export function clearTurn(agent) {
  agent.turnFrom = null;
  agent.turnMixed = false;
  agent.turnOwner = false;
  agent.turnSelf = false;
  agent.saidSince = false;
}

/** The running (or just starting) turn took this message. command: a slash command, which asks for no answer. */
export function takeIntoTurn(agent, from, { command = false } = {}) {
  if (!from) return;
  if (agent.turnSelf) { /* it keeps its own origin */ }
  else if (!agent.turnFrom) agent.turnFrom = from;
  else if (JSON.stringify(from) !== JSON.stringify(agent.turnFrom)) agent.turnMixed = true;
  if (from.kind !== 'owner') return;
  agent.turnOwner = true;
  if (command) return;
  agent.ownerOpen = true;
  agent.saidSince = false;
}

/** It wrote text of its own in this turn (also before a last step with none: an answer to him, then say.mjs, then nothing). */
export function noteWords(agent, text) {
  if (hasWords(text)) agent.saidSince = true;
}

const hasWords = (text) => String(text || '').replace(/<\/?for-owner\s*\/?>/gi, '').trim() !== '';

/**
 * Did this turn answer? Words of the agent's own, and the turn came to its end: not an error's text, not an answer cut off
 * half way, not the CLI closing a cut-off turn by itself at start (no API call).
 */
export function carriesText(agent, end) {
  if (!end || end.isError || end.reason === 'interrupted' || end.durationApiMs === 0) return false;
  return Boolean(agent.saidSince) || hasWords(end.result);
}

/** What turn.end says about whose turn it was ({} when no message started it), and the booking is over. */
export function closeTurn(agent, end, marked = false) {
  const forOwner = Boolean(agent.turnOwner || agent.ownerOpen || marked);
  const stamp = agent.turnSelf ? { startedItself: true, ...(forOwner ? { forOwner } : {}) }
    : agent.turnFrom ? { from: agent.turnFrom, ...(agent.turnMixed ? { mixed: true } : {}), forOwner }
      : {};
  if (carriesText(agent, end)) agent.ownerOpen = false;
  clearTurn(agent);
  return stamp;
}
