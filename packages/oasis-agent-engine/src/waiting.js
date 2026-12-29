// A message that has to wait shows in the thread at once (the owner, 8 Dec 21:0x via Anorak: while every Claude account
// was out, 19:07-21:00, what he typed or recorded vanished from the thread and the send button looked dead; "anything I
// send while fuel is out still shows in the thread at once, marked as waiting, and is delivered when the account is
// back"). The engine always kept such a message in its journal and delivered it later; it only said nothing, so his page
// cleared the box and the thread showed nothing. Now sendNow says `user.waiting` with the message as the thread shows it;
// the `user.sent` that follows when it goes out (same uuid) turns that same entry into a sent message.

import { randomUUID } from 'node:crypto';
import { fromWords, readOriginLine } from './origin.js';

/** Why a message waits: fuel, internet, engine restart, an agent session coming back, his Stop while its app was opening, or its app that is still being set up. */
export const WAIT_WHY = Object.freeze({ fuel: 'fuel', offline: 'offline', restart: 'restart', restore: 'restore', stopped: 'stopped', setup: 'setup' });

/**
 * The `user.waiting` payload for a message sendNow holds back: text without its origin line, who it is from, its voice
 * recording and pictures, why it waits and until when (null: not known). Null for what is not a message of anyone's
 * (the engine's own carry-on note after a restart). Pure: tested.
 */
export function waitingPayload(text, opts = {}, why, until = null) {
  if (!opts.uuid || opts.resume) return null;
  const raw = String(text || '');
  const scheduled = opts.scheduled || null;
  const stamped = scheduled ? null : readOriginLine(raw); // a wake-up's words name nobody
  const from = scheduled ? { kind: 'schedule', name: scheduled.label || 'scheduled' } : opts.from || (stamped ? fromWords(stamped.words) : { kind: 'owner', via: 'page' });
  const images = Array.isArray(opts.images) ? opts.images.filter((p) => p && p.fileId).map((p) => ({ fileId: p.fileId, name: p.name, mediaType: p.mediaType })) : [];
  return {
    uuid: opts.uuid,
    text: stamped ? stamped.text : raw,
    ...(stamped ? { origin: stamped.words } : {}),
    from,
    why,
    until: Number.isFinite(until) ? until : null,
    priority: opts.priority || 'next',
    ...(opts.voice ? { voice: opts.voice } : {}),
    ...(images.length ? { images } : {}),
    ...(scheduled ? { auto: 'schedule', scheduled: scheduled.label || 'scheduled' } : {}),
  };
}

/** Say it once per message (a journal redelivery that waits again says nothing new). `agent` has emit and a Set. */
export function sayWaiting(agent, text, opts, why, until) {
  const payload = waitingPayload(text, opts, why, until);
  if (!payload) return;
  if (!agent.waitingSaid) agent.waitingSaid = new Set();
  const key = `${payload.uuid}:${why}`;
  if (agent.waitingSaid.has(key)) return;
  agent.waitingSaid.add(key);
  if (agent.waitingSaid.size > 500) agent.waitingSaid.delete(agent.waitingSaid.values().next().value);
  agent.emit('user.waiting', payload);
}

/** Said after a move to an agent whose turn on the old harness was cut off. */
export const MOVED_RESUME_TEXT = 'Your last turn was cut off before you were moved here. Carry on from where you stopped: the note about your move shows the latest messages.';
/** The line in its thread when that goes out, and what its sign says: nothing restarted, it was moved. */
export const MOVED_RESUME_LINE = 'It was moved while its turn was cut off: it was told to carry on.';
export const MOVED_REASON = 'moved, told to carry on';

/**
 * A move takes the messages still waiting with it, whatever kept them (a used-up plan or quota, every Claude account
 * out, no internet). transcript: the end of the old Claude transcript; what it took in after all is crossed off, the new
 * harness cannot see that for itself. cutOff: a turn was cut off and is still owed its carry-on note.
 * -> how many the new one has to deliver
 */
export function waitingForMove(journal, id, { transcript = '', cutOff = false } = {}) {
  if (!journal) return 0;
  for (const e of journal.queuedFor(id)) if (transcript.includes(`"uuid":"${e.uuid}"`)) journal.done(id, e.uuid);
  // One carry-on note, in the words of a move: an older one still waiting speaks of the harness it has left.
  const notes = journal.queuedFor(id).filter((e) => e.resume);
  for (const e of notes) journal.done(id, e.uuid);
  if (cutOff || notes.length) journal.queue(id, { uuid: randomUUID(), text: MOVED_RESUME_TEXT, resume: true }, { first: true });
  return journal.queuedFor(id).length;
}
