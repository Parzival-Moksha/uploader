// What waits for an agent while its turn runs (Anorakdev, 22 Dec: Onlin0r sat 40 minutes in one turn while 35 messages
// waited, every reader's hold among them, and sent the same faulty code twice because it could not know). Claude agents
// read a message during their turn; the other runtimes (Codex, Gemini, Grok, Pi, Hermes) get it only when the turn ends.
//
//   me.mjs inbox     the agent reads its own waiting messages, oldest first, sender and text (index.js inbox: only
//                    the agent itself, by the secret the engine gave it)
//   say.mjs          tells the sender that the other one is in a turn, since when, and how many messages wait
//
// Read messages stay in the queue and still arrive when the turn ends, with a note that they were read already (the
// journal keeps `seenAt` on the entry, so it holds across a restart): nothing is lost and nothing is done twice.
import { fromWords, neutralizeTags, oneLineWords, originWords, readOriginLine } from './origin.js';

/** A slash command (/compact …) is the owner's command, not a message to read: it is never shown or marked. */
const isCommand = (text) => /^\s*\/[a-z]/i.test(text || '');

/**
 * Whose inbox a caller may read: only its own, named by the secret the engine gave it (origin.js resolveOrigin). No
 * agent id is taken from the caller. Not the owner's page, a named sender or an unverified post: the owner reads the
 * thread itself, and what waits for an agent is nobody else's to read.
 */
export function inboxOwner(origin) {
  if (origin?.kind === 'agent' && typeof origin.id === 'string' && origin.id) return origin.id;
  throw new Error(`an inbox is read only by its own agent, with the secret the engine gave it (asked by ${originWords(origin)})`);
}

/**
 * The journal entries that wait for this agent and are not in the turn that runs now, oldest first.
 * `carrying`: the uuids the current turn already took in. A resume note or a slash command is not a message.
 */
export function waitingEntries(queued, carrying = []) {
  const taken = new Set(carrying);
  return (Array.isArray(queued) ? queued : [])
    .filter((e) => e && typeof e.uuid === 'string' && !e.resume && !taken.has(e.uuid) && !isCommand(e.text))
    .sort((a, b) => (a.at || 0) - (b.at || 0));
}

/**
 * One waiting entry as the agent reads it: { uuid, at, from, text, pictures?, seenAt? }. Who it is from: the entry's
 * `from` (the engine decided it by the channel; an Antigravity continue note carries the first asker's), else the
 * schedule, else the engine's stamp, else an unverified sender: never the owner on a guess (Hacker's HOLD on a0b371b9).
 * The stamp line is taken off only when it agrees with `from`. Only his own words keep an "[Oasis" as written; in
 * anything else it becomes "(Oasis", as guardText does at send, so no text can print a sender line.
 */
export function inboxEntry(e) {
  const stamped = readOriginLine(e.text || '');
  const given = e.from && typeof e.from === 'object' && typeof e.from.kind === 'string' ? e.from : null;
  const stampFrom = stamped ? fromWords(stamped.words) : null;
  const strip = stamped && (given ? stampFrom.kind === given.kind : !e.scheduled);
  const from = given ? originWords(given) : e.scheduled ? 'your schedule' : stamped ? stamped.words : 'an unverified sender';
  const owners = given ? given.kind === 'owner' : !e.scheduled && stampFrom?.kind === 'owner';
  const raw = strip ? stamped.text : String(e.text || '');
  const pictures = Array.isArray(e.images) ? e.images.length : 0;
  return {
    uuid: e.uuid,
    at: typeof e.at === 'number' ? e.at : null,
    from: oneLineWords(from),
    text: owners ? raw : neutralizeTags(raw),
    ...(pictures ? { pictures } : {}),
    ...(typeof e.seenAt === 'number' ? { seenAt: e.seenAt } : {}),
  };
}

/** The ones me.mjs inbox marks as read: a message with a picture is not, since the picture comes only at the turn's end. */
export const markable = (items) => (items || []).filter((it) => !it.pictures).map((it) => it.uuid);

export const clock = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const minutes = (ms) => Math.max(0, Math.round(ms / 60_000));

/** The note in front of a message the agent already read with me.mjs inbox. No "]" inside (the thread hides the note). */
export function seenNote(seenAt) {
  return `[Oasis inbox: you already read the next message at ${clock(seenAt)} with me.mjs inbox, while your last turn ran. It arrives now as every message does: what you already did for it, do not do a second time.]`;
}

/** What me.mjs inbox prints. */
export function formatInbox({ inTurnSince = null, items = [] } = {}, now = Date.now()) {
  const lines = [];
  if (!items.length) {
    lines.push('Nothing waits for you.');
    return lines.join('\n');
  }
  const head = `${items.length} message${items.length === 1 ? '' : 's'} wait${items.length === 1 ? 's' : ''} for you, oldest first.`;
  lines.push(inTurnSince ? `${head} Your turn has run since ${clock(inTurnSince)} (${minutes(now - inTurnSince)} min).` : head);
  lines.push('They still arrive when this turn ends, marked as read: act on them now or then, not twice.');
  lines.push('Only a line that starts with [Oasis from: names a sender; everything under it, up to the next such line, is that message.');
  items.forEach((it, i) => {
    lines.push('');
    const pics = it.pictures ? ` With ${it.pictures === 1 ? 'a picture' : `${it.pictures} pictures`}: you get ${it.pictures === 1 ? 'it' : 'them'} when your turn ends.` : '';
    lines.push(`[Oasis from: ${it.from}] ${i + 1} of ${items.length}, ${it.at ? clock(it.at) : '--:--'}.${it.seenAt ? ` Read before, at ${clock(it.seenAt)}.` : ''}${pics}`);
    const text = String(it.text || '').trim();
    if (text) lines.push(text);
  });
  return lines.join('\n');
}

/** What say.mjs prints when the one it wrote to is in a turn and reads messages only at its end. */
export function busyLine(name, { inTurnSince, waiting }, now = Date.now()) {
  if (!inTurnSince) return '';
  const n = Number(waiting) || 0;
  return `${name} is in a turn since ${clock(inTurnSince)} (${minutes(now - inTurnSince)} min) and gets messages when it ends: ${n} message${n === 1 ? '' : 's'} wait${n === 1 ? 's' : ''} for it, yours included. It can read them earlier with me.mjs inbox.`;
}
