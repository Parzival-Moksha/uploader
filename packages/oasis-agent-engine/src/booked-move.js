// A runtime move the owner booked while the agent was working (his words, 9 Dec 20:46, Conrad's Settings > Runtime menu
// would not roll down mid-turn: "leave some kind of message that at the next compaction or the next tool call or whenever it
// makes sense, the agent will continue in a new runtime"). The move happens at the agent's next pause: a turn over, no
// open decision. An owner booking takes the queue with it. Pure parts here, tested in agent-engine-booked-move.test.ts; index.js books, cancels and runs it.

/** The booking as the roster keeps it (survives an engine restart), or null for anything that is not one. The Pi key is only ever a NAME here. */
export function cleanBooking(b) {
  if (!b || typeof b !== 'object' || typeof b.runtime !== 'string' || !/^[a-z][a-z0-9_-]{0,30}$/.test(b.runtime)) return null;
  const ep = b.endpoint && typeof b.endpoint === 'object' ? b.endpoint : null;
  return {
    runtime: b.runtime,
    ...(typeof b.model === 'string' && b.model ? { model: b.model.slice(0, 200) } : {}),
    ...(typeof b.effort === 'string' && b.effort ? { effort: b.effort.slice(0, 40) } : {}),
    ...(ep ? { endpoint: { baseUrl: String(ep.baseUrl || '').slice(0, 300), model: String(ep.model || '').slice(0, 200), api: ep.api === 'anthropic' ? 'anthropic' : 'openai', ...(typeof ep.keyName === 'string' && ep.keyName ? { keyName: ep.keyName.slice(0, 100) } : {}), ...(Number.isInteger(ep.contextWindow) && ep.contextWindow >= 1024 ? { contextWindow: ep.contextWindow } : {}), ...(Number.isInteger(ep.sharedPoolTokens) && ep.sharedPoolTokens >= 1024 ? { sharedPoolTokens: ep.sharedPoolTokens } : {}) } } : {}),
    ...(typeof b.mode === 'string' && b.mode ? { mode: b.mode.slice(0, 60) } : {}),
    // The mode the agent had when he booked: if it changed before the move, the move does not start it in another mode than he saw.
    ...('fromMode' in b ? { fromMode: typeof b.fromMode === 'string' ? b.fromMode.slice(0, 60) : null } : {}),
    ...(typeof b.sessionId === 'string' && b.sessionId ? { sessionId: b.sessionId.slice(0, 100) } : {}),
    at: Number.isFinite(b.at) ? b.at : Date.now(),
    ...(typeof b.by === 'string' && b.by ? { by: b.by.slice(0, 100) } : {}),
    // Who asked, by the channel it came on and never read from a name or a text; and what the menu said it does there.
    ...(['person', 'other'].includes(b.asker) ? { asker: b.asker } : {}),
    ...(typeof b.promised === 'string' && b.promised ? { promised: b.promised.slice(0, 20) } : {}),
  };
}

/** True when the agent is at a pause and has a booking: the move runs now. */
export function bookingDue(agent) {
  return Boolean(agent && agent.bookedMove && !agent.switchingNow && !agent.movingOff && !agent.movingNow &&
    typeof agent.isIdle === 'function' && agent.isIdle({ takeOver: agent.bookedMove.asker === 'person' }));
}

/** The thread lines. */
export const bookedLine = (label) => `Moves to ${label} at its next pause.`;
export const takenBackLine = (label) => `The booked move to ${label} was taken back.`;
export const failedLine = (label, why) => `The booked move to ${label} did not happen: ${String(why).replace(/\s+/g, ' ').trim().slice(0, 240)}`;

/**
 * What the tick does with a booking of an agent at a pause (Merge Goat's HOLD on b154c1c1). Pure.
 * - wait: its session is still being restored after an engine restart (the cut-off turn is finished first), a message is
 *   queued for it, a subagent runs, or a helper program runs and has not yet run for graceMs (the restart's own 15 min).
 * - drop: its mode changed since he booked, so the booking is not run (it would start it in a mode he did not choose); or
 *   it carries a picked mode and does not say who asked (booked before an update): nobody can tell whose pick that was.
 * - move: with stopped = the helper programs that will die with the old process (named in the thread).
 * input: { booking, mode, helpers: ['subagent "x"', 'node render.js'], helpersFor: ms they have run, graceMs, restoring, queued }
 */
export function bookingDecision({ booking, mode = null, helpers = [], helpersFor = 0, graceMs = 15 * 60_000, restoring = false, queued = 0 }) {
  if (restoring || queued > 0) return { do: 'wait' };
  if (booking?.mode && !booking.asker) return { do: 'drop', why: 'it was booked before the Oasis was updated: book it again' };
  if (booking && 'fromMode' in booking && (mode || null) !== (booking.fromMode || null)) return { do: 'drop', why: `its mode changed from ${booking.fromMode || 'none'} to ${mode || 'none'} after you booked the move: book it again` };
  if (helpers.some((h) => String(h).startsWith('subagent '))) return { do: 'wait' };
  if (helpers.length) return helpersFor < graceMs ? { do: 'wait' } : { do: 'move', stopped: helpers };
  return { do: 'move', stopped: [] };
}
