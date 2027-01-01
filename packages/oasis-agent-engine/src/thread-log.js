// An ACP agent's own thread, kept by the engine (Gemini, Codex, Grok, Hermes, Pi): one event per line, with the time it
// happened. Claude agents have their transcript for this (history.js); an ACP runtime has only session/load, which
// replays the old conversation with no times and only as far back as the runtime keeps it. The owner, 8 Dec (Gina's
// report): after the 18:45 engine restart Gina's earlier history was gone and dozens of replayed rows all said 18:45.
// So: every thread event of an ACP agent is written here as it happens; after a restart the thread is read back from
// here (real times, as deep as he scrolls) and the runtime's replay is not shown a second time.
// What it holds is his conversation as the agent saw it, unredacted, like a Claude transcript in ~/.claude: it stays in
// data/agent-engine.threads/ (gitignored, not copied by village-transfer). A removed agent's log is kept like its
// transcript; a new thread keeps the last KEEP_OLD_THREADS old ones beside it (Merge Goat's LOWs on 31d50096).
import { MAX_STRETCHES } from './stretches.js';
import fs from 'node:fs';
import path from 'node:path';
import { findLineBack, linesInRange, readOlderHistory } from './history.js';
import { attachmentRecord, restoreAttachment } from './files.js';
import { picturesOutOfText } from './pictures.js';

/** The kinds that make up a thread (what history.js gives for a Claude transcript). Process state and live-only signs are not kept. */
export const THREAD_KINDS = new Set(['user', 'text', 'tool.start', 'tool.end', 'turn.end', 'notice', 'error', 'todo', 'subagent.start', 'subagent.progress', 'subagent.end', 'permission.denied']);

/** The folder of thread logs, next to the roster (data/agent-engine.threads). */
export function threadLogDirFor(rosterFile) {
  return path.join(path.dirname(rosterFile), 'agent-engine.threads');
}

/** One agent's thread log. Ids are the engine's own ('agent-1a2b3c4d'); anything else is cut to a safe name. */
export function threadLogFile(dir, agentId) {
  return path.join(dir, `${String(agentId).replace(/[^\w-]/g, '_').slice(0, 80)}.jsonl`);
}

/**
 * Whether an event goes in the log. A replayed one (history: true, from session/load) only when the log has nothing
 * yet: the first restart after this shipped keeps what the runtime still had, with no time (replayedEvent).
 */
export function keepInLog(event, logHasEvents) {
  if (!event || !THREAD_KINDS.has(event.kind)) return false;
  if (event.history) return !logHasEvents;
  return true;
}

/** A row the runtime replayed: its real time is not known, so it carries none (the page shows no time for ts 0). */
export function replayedEvent(event) {
  return { ...event, ts: 0 };
}

/**
 * What hub.emit does with an ACP agent's event (index.js). seeded: its log already holds its past (read back at the
 * engine's start, or a live event was written since). -> {drop} (a replayed row already in the log: not shown again), or
 * {event (a replayed row with no time), write (into the log), seeded (after it)}.
 */
export function threadLogStep(event, seeded) {
  let e = event;
  // A message sent to the agent (the owner's or another agent's): an ACP runtime never echoes it, so 'user.sent' is
  // the only word of it, and the log keeps it as the 'user' row a Claude transcript gives (Gina, 9 Dec 11:41: his
  // 10:24 voice message and every message to her since 06:00 were gone after each engine restart).
  if (e.kind === 'user.sent' && !e.history) return { drop: false, event: e, write: true, line: sentAsUserRow(e), seeded: true };
  // A message dropped before it was read (cancelQueued): kept in the log so hand-over briefs and history after a
  // restart know it was dropped and never hand it to another runtime (Hacker 2134).
  if (e.kind === 'user.consumed' && !e.history && e.dropped && e.dropped !== 'expired' && e.uuid) {
    return { drop: false, event: e, write: true, line: { kind: 'user.consumed', uuid: e.uuid, dropped: e.dropped, ...(Array.isArray(e.job) ? { job: e.job } : {}), ts: e.ts }, seeded: true };
  }
  if (e.history && THREAD_KINDS.has(e.kind)) {
    if (seeded) return { drop: true };
    e = replayedEvent(e);
  }
  const write = keepInLog(e, seeded);
  // A live thread event: whatever the runtime replays from now on is already in the log.
  return { drop: false, event: e, write, seeded: seeded || (write && !e.history) };
}

/** The 'user' row the log keeps for a 'user.sent' (what the page shows of it once read back; nothing of the queue). */
export function sentAsUserRow(event) {
  const { kind: _kind, midTurn: _midTurn, priority: _priority, eyes: _eyes, ...rest } = event;
  return { ...rest, kind: 'user' };
}

/**
 * An event's attachments with the file each one is served from (files.js attachmentRecord): the id alone dies with
 * the engine (an in-memory table), so after a restart every picture an ACP agent had sent was a dead link (Gina, 9 Dec).
 * The pictures sent TO it (`images`, under `fileId`) the same.
 */
const FORBIDDEN_LINK_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function withAttachmentFiles(event, recordOf = attachmentRecord) {
  let e = event;
  for (const [list, id] of FILE_LISTS) {
    if (!Array.isArray(e?.[list]) || !e[list].length) continue;
    e = { ...e, [list]: e[list].map((a) => { const file = a?.[id] ? recordOf(a[id]) : null; return file ? { ...a, file } : a; }) };
  }
  if (e?.fileLinks && typeof e.fileLinks === 'object' && !Array.isArray(e.fileLinks)) {
    const kept = Object.create(null);
    let any = false;
    for (const [k, a] of Object.entries(e.fileLinks)) {
      if (FORBIDDEN_LINK_KEYS.has(k)) continue;
      const file = a?.id ? recordOf(a.id) : null;
      kept[k] = file ? { ...a, file } : a;
      if (file) any = true;
    }
    if (any) e = { ...e, fileLinks: { ...kept } };
  }
  return e;
}

const FILE_LISTS = [['attachments', 'id'], ['images', 'fileId']];

/** A row read back: each attachment that kept its file is served again under its id, and the file is not passed on. */
export function restoreAttachmentFiles(event, restore = restoreAttachment) {
  let e = event;
  for (const [list, id] of FILE_LISTS) {
    if (!Array.isArray(e?.[list]) || !e[list].some((a) => a?.file)) continue;
    e = { ...e, [list]: e[list].map((a) => { if (!a?.file) return a; const { file, ...shown } = a; restore(a[id], file); return shown; }) };
  }
  if (e?.fileLinks && typeof e.fileLinks === 'object' && !Array.isArray(e.fileLinks)) {
    const entries = Object.entries(e.fileLinks);
    if (entries.some(([, a]) => a?.file)) {
      const clean = Object.create(null);
      for (const [k, a] of entries) {
        if (FORBIDDEN_LINK_KEYS.has(k)) continue;
        if (!a?.file) { clean[k] = a; continue; }
        const { file, ...shown } = a;
        restore(a.id, file);
        clean[k] = shown;
      }
      e = { ...e, fileLinks: { ...clean } };
    }
  }
  return e;
}

/**
 * A replayed row written before 10 Dec, when a picture Codex replayed went into the log as its letters (Wizard's: one
 * of 1.6 MB): shown as the picture, from whoever sent the row just before it (hermes.js replayUser does it now).
 */
function writtenPicturesShown(event, before) {
  if (event.kind !== 'user' || !event.replay) return event;
  const { text, images } = picturesOutOfText(event.text);
  if (text === event.text) return event;
  const rode = images.length && !text && before?.kind === 'user' ? before : null;
  return { ...event, text, ...(images.length ? { images } : {}), ...(rode?.from ? { from: rode.from } : {}), ...(rode?.origin ? { origin: rode.origin } : {}) };
}

/** The line written for an event: without the fields a read gives back (`at`, `history`). */
export function logLine(event) {
  const { at: _at, history: _history, ...rest } = withAttachmentFiles(event);
  return `${JSON.stringify(rest)}\n`;
}

export function appendToLog(file, event) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, logLine(event));
}

/** Whether the log holds at least one event. */
export function logHasEvents(file) {
  try { return fs.statSync(file).size > 0; } catch { return false; }
}

/** Log lines as history events: each with its offset (`at`), `history: true` and the time it was written with. */
export function logLinesToEvents(agentId, lines) {
  const events = [];
  for (const line of lines) {
    let e;
    try { e = JSON.parse(line.text); } catch { continue; }
    if (!e || typeof e.kind !== 'string') continue;
    events.push({ ...writtenPicturesShown(restoreAttachmentFiles(e), events[events.length - 1]), agentId, history: true, at: line.at });
  }
  return events;
}

/** The last `bytes` of the log as history events (what an agent's thread shows after a restart). */
export function readLogTail(file, agentId, bytes = 512 * 1024) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    return logLinesToEvents(agentId, linesInRange(fd, Math.max(0, size - bytes), size).lines);
  } finally {
    fs.closeSync(fd);
  }
}

/** The line of tool call `toolUseId` (its tool.start), for a page whose oldest entry has no offset. */
export function findToolStartLine(fd, toolUseId) {
  if (typeof toolUseId !== 'string' || !/^[\w-]{6,80}$/.test(toolUseId)) return null;
  return findLineBack(fd, Buffer.from(`"toolUseId":"${toolUseId}"`), (rec) => rec?.kind === 'tool.start');
}

/** olderHistory for an ACP agent: the same pieces and cursor as a transcript (history.js readOlderHistory). */
export function readOlderFromLog(file, agentId, opts = {}) {
  return readOlderHistory(file, agentId, { ...opts, toEvents: logLinesToEvents, findAnchor: findToolStartLine });
}

/**
 * A new thread (newThread): the old log is kept beside it under its end time and a new one starts. Returns the kept
 * file's path, or null when there was nothing to keep.
 */
export function startNewLog(file, now = Date.now(), stretches = []) {
  if (!logHasEvents(file)) return null;
  // A fresh thread can rotate the log without retiring a single runtime reference.
  const pinned = new Set(stretches.filter(s => typeof s?.file === 'string').map(s => path.resolve(s.file)));
  const base = file.replace(/\.jsonl$/, '');
  let kept;
  do { kept = `${base}.${now++}.jsonl`; }
  while (fs.existsSync(kept) || pinned.has(path.resolve(kept)));
  fs.renameSync(file, kept);
  pinned.add(path.resolve(kept));
  dropOldThreads(file, KEEP_OLD_THREADS, pinned);
  return kept;
}

/** How many old threads of one agent are kept beside its current log. */
export const KEEP_OLD_THREADS = MAX_STRETCHES;

/** Reserve slots for referenced logs first, then fill any remaining slots with the newest unreferenced logs. */
export function dropOldThreads(file, keep = KEEP_OLD_THREADS, pinned = new Set()) {
  const dir = path.dirname(file);
  const base = path.basename(file, '.jsonl');
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const old = names
    .map((n) => { const m = n.startsWith(`${base}.`) ? /^\.(\d+)\.jsonl$/.exec(n.slice(base.length)) : null; return m ? { n, at: Number(m[1]) } : null; })
    .filter(Boolean)
    .sort((a, b) => b.at - a.at);
  const gone = [];
  const free = old.filter(({ n }) => !pinned.has(path.resolve(dir, n)));
  const reserved = old.length - free.length;
  for (const { n } of free.slice(Math.max(0, keep - reserved))) {
    try { fs.rmSync(path.join(dir, n)); gone.push(n); } catch { /* the next new thread tries again */ }
  }
  return gone;
}
