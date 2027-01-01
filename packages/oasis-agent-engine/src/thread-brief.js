// What of its thread goes along when an agent moves to another app (the owner, 24 Dec: "zero lossy compression when the
// thread fits"). Up to about 40k tokens it goes whole, word for word. A longer one goes owner first (Anorakdev, 24 Dec,
// after a memory test: the newest 160k characters of a busy thread held 2 of his 49 messages): the newest part whole, and
// before it what the owner said and what it answered him, as far back as that fits, with the other messages cut short.
// What is cut or left out is summarised (move-summary.js). Read from the files on disk, not from the page's backlog: that
// one holds 400 events and cuts long messages. Measured with scripts/move-quiz.mjs.
// Tested: src/lib/__tests__/agent-engine-thread-brief.test.ts.
import fs from 'node:fs';
import { linesInRange } from './history.js';
import { Normalizer } from './normalize.js';
import { fromWords, readOriginLine } from './origin.js';

/** What of the thread goes along, in tokens (tokensOf). */
export const BRIEF_TOKENS = 40_000;
/** The part of a context known to be small that it may take (24 Dec 2026, 32k: 45.5 of 60 answers right with 0.3, 35.5 with 0.2). */
const SHARE = 0.3;
/**
 * On top of it, for the owner's words of his last day only, where the context has room (the owner, 31 Dec: "basically the
 * days worth of messages from me so you feel the day"; a move that evening broke his longest message in the middle and
 * left his morning to the summary). His fullest day so far came to 19k. Only what he said is paid for.
 */
export const DAY_TOKENS = 24_000;
const DAY_MS = 24 * 3600_000;
/** Of a thread that does not fit, the newest rows that go whole. */
const RECENT = 0.3;
/** What is read beyond it at least, in characters, for the summary. */
export const OVERFLOW_CHARS = 240_000;
/** Thread files grow to hundreds of MB, nearly all of it pictures; 280 MB take 0.6 s here. Read in pieces, so the engine is never held up for long. */
export const READ_MAX_BYTES = 512 * 1024 * 1024;
const PIECE = 1024 * 1024;

/**
 * The tokens of a text, near enough: within a tenth on ten kinds of text measured with Claude's own count (24 Dec 2026:
 * talk 2.8 characters a token, code 2.3, tool lines with paths and hashes 1.8; "4 a token" was half the truth).
 */
export function tokensOf(text) {
  const t = String(text || '');
  let words = 0; // a word counts one for every four letters begun
  let run = 0;
  let digits = 0;
  let other = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90)) { if (run % 4 === 0) words += 1; run += 1; continue; }
    run = 0;
    if (c >= 48 && c <= 57) digits += 1;
    else if (c !== 32 && (c < 9 || c > 13)) other += 1;
  }
  return Math.ceil(words * 1.1 + digits * 0.71 + other * 1.28);
}

/**
 * The context of an agent whose hand-over note still waits for its first message: what its app reported (base, or null) and
 * the note on top, marked as an estimate. The first number after the note went out is real again.
 */
export function contextWithNote(base, note, model = null) {
  const usedTokens = (base?.usedTokens || 0) + tokensOf(note);
  const maxTokens = base?.maxTokens || null;
  return { usedTokens, maxTokens, percent: maxTokens ? Math.round((usedTokens / maxTokens) * 1000) / 10 : null, model: base?.model || model, estimate: true };
}

/** How many tokens of the thread go along: 40k, or three tenths of a context known to be small. */
export function briefTokens(contextTokens = null) {
  const n = Number(contextTokens);
  return n > 0 ? Math.min(BRIEF_TOKENS, Math.max(1000, Math.floor(n * SHARE))) : BRIEF_TOKENS;
}

/** What his last day may take on top of briefTokens: nothing where three tenths of the context are already spent. */
export function dayTokens(contextTokens = null) {
  const n = Number(contextTokens);
  return n > 0 ? Math.max(0, Math.min(DAY_TOKENS, Math.floor(n * SHARE) - BRIEF_TOKENS)) : DAY_TOKENS;
}

const NOTE = /^\[(?:Oasis (?:eyes|voice|you|village|schedule|account|process|memory|move|restart|inbox)|Image: source):/;
const COMPACTED = /^This session is being continued from a previous conversation that ran out of context/;
const WRITES = /^(Edit|Write|MultiEdit|NotebookEdit|apply_patch|write_file|edit_file|replace|str_replace_editor|patch)$/i;
const FILE_KEYS = ['file_path', 'notebook_path', 'path', 'filePath', 'target_file'];
export const BREAK = /\r\n|[\n\r\u2028\u2029\u0085\v\f]/;
const oneLine = (s, n) => { const t = String(s || '').replace(/[\s\u0085]+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const same = (t) => t;
// What the page sends in his name without a word of his (questions-watch.js): one agent had 634 of them among 637 "owner" messages.
const BOARD = /^\[Mindcraft\] (?:One file|\d+ files) changed in the questions and missions/;
const OWN_SUMMARY = 'your own summary, from when your context was compacted';
const nameOf = (s) => oneLine(String(s || '').replace(/[[\]:]/g, ' '), 60) || 'unnamed';

/** A message without the engine's notes at its end (a row kept as one piece of text). The same words inside a sentence are the sender's own. */
export function withoutNotes(text) {
  const t = String(text || '');
  const start = /^\[(?:Oasis|Image)/gm;
  for (let m = start.exec(t), tries = 0; m && tries < 50; m = start.exec(t), tries++) {
    let at = m.index;
    while (at < t.length && NOTE.test(t.slice(at, at + 40))) { // note after note, each closed by its own bracket
      let depth = 0;
      let i = at;
      for (; i < t.length; i++) { if (t[i] === '[') depth += 1; else if (t[i] === ']' && --depth === 0) break; }
      if (i >= t.length) break;
      at = i + 1;
      while (at < t.length && /\s/.test(t[at])) at += 1;
    }
    if (at >= t.length) return t.slice(0, m.index).trim();
  }
  return t.trim();
}

/**
 * Who said it, in words that no name can imitate: an agent called "the owner" stands there as an agent. The recorded
 * sender decides, the field or the engine's stamp; what the message says about itself counts only when there is none
 * (Merge Goat 5425: an agent's message that began like a compaction stood there as "your own summary"). null: the engine's own note.
 */
export function speakerOf(e) {
  const from = e.from || (() => { const st = readOriginLine(e.text || ''); return st ? fromWords(st.words) : null; })();
  switch (from?.kind) {
    case 'owner': return BOARD.test(String(e.text || '')) ? 'Mindcraft (an automatic notice)' : 'the owner';
    case 'resume': return null;
    case 'agent': return `${nameOf(from.name)} (an agent)`;
    case 'sender': return `${nameOf(from.name)} (a sender)`;
    case 'schedule': return 'your schedule';
    case 'online-mission': return `${nameOf(from.name)} (an online mission)`;
    case 'unverified': return 'an unverified sender';
    default:
      if (/^\s*<task-notification>/.test(e.text || '')) return 'a background task of yours';
      if (COMPACTED.test(String(e.text || '').trimStart())) return OWN_SUMMARY;
      return 'the owner or an agent (it was not recorded who)';
  }
}

/** What a thread says where he dropped a job that had begun, and in front of the message that job came with. */
export const DROPPED_LINE = '(The owner stopped the job this agent was in the middle of, and dropped it. It is over: it is not taken up again unless he asks for it.)';
export const DROPPED_FRONT = '(He stopped this job later and dropped it: do not take it up again unless he asks for it.) ';

/**
 * The messages of a job he dropped, marked as such: they travel further than the line of the drop itself (his own words go
 * first in every hand-over). A carry-on note that names none (its job began in another app) is about everything said to
 * the agent since its last finished turn; where no turn's end is known, or nothing stands after it
 * (typed while the turn before still ran: Hacker, 25 Dec), since the message that began the last turn.
 */
export function withDroppedJobs(entries) {
  const list = entries || [];
  const hit = new Set();
  list.forEach((e, i) => {
    if (!e.dropped) return;
    if (e.dropped.length) for (const x of list.slice(0, i)) { if (x.id && e.dropped.includes(x.id)) hit.add(x); }
    else {
      const asked = (r) => !r.tool && !r.dropped && r.who !== 'you' && r.who !== OWN_SUMMARY;
      const before = list.slice(0, i);
      const since = (n) => before.slice(Math.max(0, n)).filter(asked);
      const open = since(before.findLastIndex((r) => r.ended) + 1);
      const last = () => since(before.findLastIndex((r) => asked(r) && !r.folded));
      for (const x of before.some((r) => r.ended) && open.length ? open : last()) hit.add(x);
    }
  });
  return hit.size ? list.map((e) => (hit.has(e) ? { ...e, text: `${DROPPED_FRONT}${e.text}` } : e)) : list;
}

/** A step of a shell command that only sets something up: a value, a folder, a remark. */
const SETS_UP = /^(?:\$[\w:]+\s*=\s*(?:'[^']*'|"[^"]*"|\(script\)|[\w.$:\\/-]*)|(?:cd|set-location|push-location)\b.*|#.*|)$/i;
/**
 * The line of a shell call that is titled by its first step, where that one only sets a value ("Shell: $wd='C:/...'", 55
 * times in one hand-over): the first step that does something. null: none does. The command comes cleaned of secrets.
 */
function shellLine(summary, command) {
  if (!/^Shell: (?:\$[\w:]+\s*=|@['"]|cd\b|set-location\b|#)/i.test(summary) || typeof command !== 'string' || !command) return summary;
  const steps = command.replace(/@(['"])[^\S\n]*\r?\n[\s\S]*?(?:\n\1@|$)/g, '(script)').split(/\r?\n|;|&&/).map((x) => x.trim());
  const does = steps.find((x) => !SETS_UP.test(x));
  return does ? `Shell: ${oneLine(does, 100)}` : null;
}

/** Events, oldest first -> [{ who, text, ts, id?, owner?, folded? }] for talk (folded: it came in during a turn; ended: a turn finished with this row), { dropped: [uuids] } with it where he dropped a job, and [{ tool, ts, wrote? }] for tool calls. failed and seen are shared between the pieces of one thread. clean takes secrets out, before anything is cut. */
export function threadEntries(events, { failed = new Set(), seen = new Set(), dropped = new Set(), replays = false, clean = same } = {}) {
  for (const e of events || []) {
    if (e?.kind === 'tool.end' && e.isError && e.toolUseId) failed.add(e.toolUseId);
    if (e?.kind === 'user.consumed' && e.dropped && e.dropped !== 'expired' && e.uuid) dropped.add(e.uuid);
  }
  const out = [];
  for (const e of events || []) {
    if (!e || e.parentToolUseId) continue;
    const ts = Number(e.ts) || 0;
    if ((e.kind === 'user' || e.kind === 'user.sent') && e.text) {
      if ((e.replay && !replays) || e.auto === 'resume') continue;
      if (e.uuid) { if (dropped.has(e.uuid) || seen.has(e.uuid)) continue; seen.add(e.uuid); }
      const who = speakerOf(e);
      if (!who) continue;
      const st = e.from ? null : readOriginLine(e.text);
      const text = clean(withoutNotes(st ? st.text : e.text));
      const pictures = Array.isArray(e.images) ? e.images.length : 0;
      if (text || pictures) out.push({ who, text: `${text}${pictures ? `${text ? '\n' : ''}(${pictures} picture${pictures === 1 ? '' : 's'} came with it)` : ''}`, ts, ...(e.uuid ? { id: e.uuid } : {}), ...(e.folded ? { folded: true } : {}), ...(who === 'the owner' ? { owner: true } : {}) });
    } else if (e.kind === 'user.consumed' && e.dropped && Array.isArray(e.job)) {
      out.push({ who: 'the Oasis', text: DROPPED_LINE, ts, dropped: e.job });
    } else if (e.kind === 'turn.end') {
      if (out.length && !e.limit && !e.isError && ['end_turn', 'question-text'].includes(e.reason)) out[out.length - 1].ended = true;
    } else if (e.kind === 'text' && e.text) {
      // A compaction may write a kept message down a second time.
      const key = e.messageId ? `${e.messageId} ${e.text}` : null;
      if (key) { if (seen.has(key)) continue; seen.add(key); }
      if (String(e.text).trim()) out.push({ who: 'you', text: clean(String(e.text).trim()), ts });
    } else if (e.kind === 'tool.start') {
      const written = WRITES.test(e.name || '') ? FILE_KEYS.map((k) => e.input?.[k]).find((v) => typeof v === 'string' && v) : null;
      const file = written ? clean(written) : null;
      const line = file ? `${e.name} ${file}` : shellLine(clean(e.summary || e.name || 'a tool'), typeof e.input?.command === 'string' ? clean(e.input.command.slice(0, 8192)).slice(0, 4096) : null);
      if (line === null) continue;
      out.push({ tool: oneLine(line, 200) + (failed.has(e.toolUseId) ? ' (failed)' : ''), ts, ...(file ? { wrote: oneLine(file, 200) } : {}) });
    }
  }
  return out;
}

/** A tool's input with its secrets out. Only the front of a long string can reach the tool's line; no key is longer than 4096. */
function cleanInput(v, clean, depth = 0) {
  if (typeof v === 'string') return clean(v.length > 8192 ? v.slice(0, 8192) : v);
  if (!v || typeof v !== 'object' || depth > 6) return v;
  if (Array.isArray(v)) return v.map((x) => cleanInput(x, clean, depth + 1));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanInput(x, clean, depth + 1)]));
}

/**
 * The lines of a Claude transcript as events with nothing cut. Beside history.js's own reading: a message that came in
 * the middle of a turn is an attachment record there (queued_command), which the page's reader leaves out. A row without
 * the engine's stamp (typed in a terminal, or put there by a program) is nobody's here: the page calls it the owner's.
 */
export function transcriptEvents(agentId, lines, clean = same) {
  const events = [];
  let ts = 0;
  let folded = false;
  const norm = new Normalizer(agentId, (kind, payload) => {
    if (kind !== 'user' && kind !== 'text' && kind !== 'tool.start') return;
    const unknown = kind === 'user' && payload.from?.kind === 'owner' && !payload.origin;
    events.push({ ...payload, kind, ts, ...(folded ? { folded: true } : {}), ...(unknown ? { from: undefined } : {}) });
  }, { mode: 'observe', uncut: true });
  for (const line of lines) {
    let rec;
    try { rec = JSON.parse(line.text); } catch { continue; }
    if (!rec || rec.isSidechain) continue;
    ts = Date.parse(rec.timestamp) || 0;
    if (rec.type === 'attachment' && rec.attachment?.type === 'queued_command' && rec.attachment.prompt) {
      folded = true;
      try { norm.handleRecord({ type: 'user', uuid: rec.uuid, isMeta: rec.attachment.isMeta === true, message: { role: 'user', content: rec.attachment.prompt } }); } finally { folded = false; }
    } else if (rec.type === 'user' && Array.isArray(rec.message?.content) && rec.message.content.some((b) => b?.type === 'tool_result')) {
      for (const b of rec.message.content) if (b?.type === 'tool_result' && b.is_error) events.push({ kind: 'tool.end', toolUseId: b.tool_use_id, isError: true, ts });
    } else if (rec.type === 'assistant' && Array.isArray(rec.message?.content)) {
      // The normalizer makes a tool's line and cuts it: its secrets go first.
      norm.handleRecord({ ...rec, message: { ...rec.message, content: rec.message.content.map((b) => (b?.type === 'tool_use' ? { ...b, input: cleanInput(b.input, clean) } : b)) } });
      if (rec.message.stop_reason === 'end_turn' && !rec.isApiErrorMessage) events.push({ kind: 'turn.end', reason: 'end_turn', ts });
    } else if (rec.type === 'user' || rec.type === 'assistant') norm.handleRecord(rec);
  }
  return events;
}

/** The lines of an ACP agent's thread log as events. */
export function logEvents(lines) {
  const events = [];
  for (const line of lines) { try { const e = JSON.parse(line.text); if (e && typeof e.kind === 'string') events.push(e); } catch { /* a cut line */ } }
  return events;
}

/**
 * The files of a thread, newest first: the one it ran on until now, then each stretch before it (stretches.js). A move
 * back to a session (backTo) goes only as far as that session itself: it knows its own part. A Claude session it came
 * back to is one file with more than one stretch in it, so each stretch has its time: after, until.
 */
export function threadStores({ current = null, stretches = [], backTo = null, now = Date.now(), exists = (f) => fs.existsSync(f) }) {
  const past = (Array.isArray(stretches) ? stretches : []).filter((s) => s && typeof s === 'object');
  const all = [...past, ...(current ? [{ ...current, endedAt: now }] : [])];
  const stores = [];
  for (let i = all.length - 1; i >= 0; i--) {
    const s = all[i];
    if (backTo && i < past.length && s.sessionId === backTo) break;
    if (typeof s.file !== 'string' || !exists(s.file)) continue;
    const shared = all.some((o, j) => j !== i && o.file === s.file);
    stores.push({ runtime: s.runtime || 'claude', file: s.file, ...(shared ? { after: Number(all[i - 1]?.endedAt) || 0, until: Number(s.endedAt) || now } : {}) });
  }
  return stores;
}

/** The stretches from after its last new thread that somebody put it on (newThread): what was before is not to come back. */
export const sinceFresh = (stretches, freshSince) => (Array.isArray(stretches) ? stretches : []).filter((s) => !(s?.endedAt < freshSince));

/** The stretches after the last one of this session (all of them when it has none). */
export function sinceSession(stretches, sessionId) {
  const list = Array.isArray(stretches) ? stretches : [];
  return sessionId ? list.slice(list.findLastIndex((s) => s?.sessionId === sessionId) + 1) : list;
}

const charsOf = (e) => (e.tool ? e.tool.length + 3 : e.who.length + e.text.length + 3);
const sizeOf = (e) => tokensOf(e.tool || e.who) + (e.tool ? 1 : tokensOf(e.text)) + 2;

/**
 * The newest part of a thread, at least `want` characters where there are that many, and on until `wantOwner` characters
 * of the owner's own are among them. Reads backwards, a piece at a time, and lets the engine breathe between two pieces. -> { entries (oldest first), complete (its first message was reached) }
 */
export async function readThread({ stores, agentId = 'agent', want = BRIEF_TOKENS * 3 + OVERFLOW_CHARS, wantOwner = 0, maxBytes = READ_MAX_BYTES, piece = PIECE, clean = same, skip = null }) {
  const failed = new Set();
  const seen = new Set();
  const dropped = new Set(skip || []);
  const pieces = [];
  let chars = 0;
  let owners = 0;
  let bytes = 0;
  let complete = true;
  const enough = () => (chars >= want && owners >= wantOwner) || bytes >= maxBytes;
  for (const s of stores || []) {
    if (enough()) { complete = false; break; }
    let fd;
    try { fd = fs.openSync(s.file, 'r'); } catch { complete = false; continue; }
    try {
      let end = fs.fstatSync(fd).size;
      let span = piece;
      while (end > 0) {
        if (enough()) { complete = false; break; }
        const from = Math.max(0, end - span);
        const { lines, from: first } = linesInRange(fd, from, end);
        bytes += end - from;
        if (!lines.length && from > 0) { span *= 2; continue; } // one line longer than the piece
        span = piece;
        const claude = s.runtime === 'claude';
        let events = claude ? transcriptEvents(agentId, lines, clean) : logEvents(lines);
        let before = false;
        // Its own stretch of a shared file only, and that before anything counts as seen: the rest is read with its own stretch.
        if (s.until) { before = events.some((e) => e.ts && e.ts <= s.after); events = events.filter((e) => e.ts > s.after && e.ts <= s.until); }
        const got = threadEntries(events, { failed, seen, dropped, replays: !claude, clean });
        pieces.push(got);
        for (const e of got) { chars += charsOf(e); if (e.owner) owners += charsOf(e); }
        end = from === 0 || before ? 0 : first;
        await new Promise((r) => setImmediate(r));
      }
    } finally { fs.closeSync(fd); }
  }
  return { entries: pieces.reverse().flat(), complete };
}

/**
 * What was read from disk, and after it the rows in memory that are newer (live: the stretch it runs on now): a message
 * the app has not written down yet, or the whole stretch when its file is missing.
 */
export function withNewest(entries, live) {
  const last = entries.reduce((t, e) => Math.max(t, e.ts), 0);
  const key = (e) => JSON.stringify([e.who || null, e.tool || e.text]);
  const near = new Set(entries.filter((e) => e.ts > last - 60_000).map(key)); // the two clocks differ by a little
  return [...entries, ...live.filter((e) => e.ts > last && !near.has(key(e)))];
}

/**
 * The jobs he dropped at a Claude agent, put back into its thread: a Claude transcript has no line for that, and what is
 * in memory is gone after an engine restart. times: when (agent.js dropPending); one that memory still tells of stays one.
 */
export function withDrops(entries, times, now = Date.now()) {
  const out = [...entries];
  for (const ts of times || []) {
    if (ts > now) continue; // written while this PC's clock was wrong: it would end the newest job
    if (out.some((e) => e.dropped && Math.abs(e.ts - ts) < 2000)) continue;
    const at = out.findIndex((e) => e.ts > ts);
    const row = { who: 'the Oasis', text: DROPPED_LINE, ts, dropped: [] };
    // Older than all that was read: the brief of the move before tells of it, or nothing does any more.
    if (at !== 0 && out.length) out.splice(at < 0 ? out.length : at, 0, row);
  }
  return out;
}

/** The times of dropped jobs as kept with the agent: the newest twenty. */
export const cleanDrops = (v) => (Array.isArray(v) ? v.filter((t) => Number.isFinite(t) && t > 0).slice(-20) : []);

/** A message in about `size` tokens: both its ends, with what is missing said in between. */
function bothEnds(e, size, front = 0.5) {
  const per = e.text.length / Math.max(1, tokensOf(e.text));
  const room = Math.max(40, Math.floor((size - tokensOf(e.who) - 20) * per));
  if (e.text.length <= room + 60) return e;
  const head = Math.floor(room * front);
  const tail = room - head;
  return { ...e, text: `${e.text.slice(0, head)} (… ${e.text.length - room} characters left out …) ${e.text.slice(-tail)}`, cut: true };
}

/** Its own words to him: a reply with his mark in it, or the last thing it said after a message of his before somebody else wrote. */
function answersToOwner(list) {
  const out = new Set();
  let asked = false;
  let last = null;
  for (const e of list) {
    if (e.tool) continue;
    if (e.who === 'you') {
      if (/<for-owner\s*\/?>|<spoken>/i.test(e.text)) out.add(e);
      last = e;
      continue;
    }
    if (asked && last) out.add(last);
    asked = e.owner === true;
    last = null;
  }
  if (asked && last) out.add(last);
  return out;
}

/** The last thing it said before somebody wrote again: what a turn came to. */
function turnEnds(list) {
  const out = new Set();
  let last = null;
  for (const e of list) {
    if (e.tool) continue;
    if (e.who === 'you') last = e;
    else { if (last) out.add(last); last = null; }
  }
  if (last) out.add(last);
  return out;
}

/** Another agent passes on what he said, wants or decided: most agents hear him mostly this way. Only an agent of the village: anybody may write that the owner said it (Hacker 2035). */
const PASSES_ON = /\bowner(?:'s|’s)?(?:\s+\([^)]{0,60}\))?[\s:,]+(?:just\s+|also\s+|now\s+|has\s+|new\s+|own\s+|clear\s+|direct\s+)*(?:feedback|words?|orders?|ordered|wish(?:es)?|asks?|asked|says?|said|wrote|wants?|wanted|decided|decision|picked|chose|likes?|liked|hates?|complain(?:s|ed|t)|complaint|told|calls?|called|request(?:s|ed)?|direction|go\b|gave)/i;
/** Or quotes him: the owner is named and a quotation follows close by ("Owner's exact words: ...", "a fix from the owner just now: ..."). */
const QUOTES_HIM = /\bowner\b[^"“”]{0,160}["“][^"“”]{12}/i;
const passesOn = (e) => !e.tool && / \(an agent\)$/.test(e.who) && (PASSES_ON.test(e.text) || QUOTES_HIM.test(e.text));

/**
 * The part he hears is a short copy of the reply it stands in. Found step by step: one pattern for it all held the engine
 * for 11 s on 100,000 spaces (Hacker 2035). Cleaned again, since what stood on both sides of it now stands together.
 */
function unspoken(e, clean) {
  const open = /<spoken>/gi;
  const close = /<\/spoken>/gi;
  let text = '';
  let at = 0;
  for (let m = open.exec(e.text); m; m = open.exec(e.text)) {
    close.lastIndex = open.lastIndex;
    if (!close.exec(e.text)) break;
    text += e.text.slice(at, m.index).trimEnd();
    at = close.lastIndex;
    open.lastIndex = at;
  }
  return at ? { ...e, text: clean((text + e.text.slice(at)).trim()) || e.text } : e;
}

/**
 * What goes along of a thread, in about `budget` tokens. kept: rows for the note, oldest first (cut ones carry cut: true);
 * older: what is not in it whole, for the summary; whole: nothing is missing; recentFrom: kept from here on is the newest part.
 * A thread that fits goes whole. Else the newest rows go whole, and what is left of the budget goes, each from the newest
 * back, to its last summary of itself (a compaction), to what the owner said, to its answers to him, to messages that pass his words on, and to all others, cut to what
 * lets many of them in. His last day (the 24 hours up to his newest message) comes first and whole; `day` tokens are for it
 * alone, on top of the budget (dayTokens). A message of his that does not fit does not keep the older ones out. clean takes secrets out of a text that was put together anew, before it is cut.
 */
export function chooseThread(entries, budget = BRIEF_TOKENS, clean = same, day = 0) {
  const list = entries || [];
  let total = 0;
  for (let i = list.length - 1; i >= 0 && total <= budget * 1.05; i--) total += sizeOf(list[i]);
  if (total <= budget * 1.05) return { kept: list.slice(), older: [], whole: true, recentFrom: 0 };

  const recentMax = budget * RECENT;
  let at = list.length;
  let used = 0;
  while (at > 0 && used + sizeOf(list[at - 1]) <= recentMax) { at -= 1; used += sizeOf(list[at]); }
  const recent = list.slice(at);
  // One long message is what does not fit there: both its ends stay. One of his has its own place below.
  const next = list[at - 1];
  const inPart = new Map();
  if (next && !next.tool && !next.owner && recentMax - used >= recentMax / 4) { const e = bothEnds(next, recentMax - used); inPart.set(next, e); used += sizeOf(e); }

  const old = list.slice(0, at).filter((e) => !e.tool);
  const answers = answersToOwner(list);
  const ends = turnEnds(list);
  /** Newest first, each at most `cap` tokens, until `limit` of the whole budget is used. over: one that does not fit goes in half that size, or is passed over. */
  const alone = new Set(); // past one that did not fit: a "yes, two" may stand without its question, which the summary gets with it
  const take = (rows, cap, limit, { front, over = false } = {}) => {
    let passed = false;
    for (let i = rows.length - 1; i >= 0; i--) {
      if (inPart.has(rows[i])) continue;
      const plain = rows[i].who === 'you' ? unspoken(rows[i], clean) : rows[i];
      let e = sizeOf(plain) > cap ? bothEnds(plain, cap, front) : plain;
      if (over && used + sizeOf(e) > limit) e = bothEnds(plain, cap / 2, front);
      const size = sizeOf(e);
      if (used + size > limit) { if (over) { passed = true; continue; } break; }
      inPart.set(rows[i], e);
      if (passed) alone.add(rows[i]);
      used += size;
    }
  };
  // Its newest compaction summary tells of everything before it; the ones before that are in it. The more was said after
  // it, the less of it still holds: with a whole budget of talk behind it, it gets less than half the room.
  const sums = old.filter((e) => e.who === OWN_SUMMARY);
  const lastSum = list.slice(at).some((e) => e.who === OWN_SUMMARY) ? null : sums.at(-1);
  if (lastSum) {
    let since = 0;
    for (let i = list.length - 1; list[i] !== lastSum && since < budget; i--) if (!list[i].tool) since += sizeOf(list[i]);
    take([lastSum], budget * (since < budget ? 0.15 : 0.06), budget);
  }
  const his = old.filter((e) => e.owner);
  const mine = old.filter((e) => answers.has(e));
  const rest = old.filter((e) => !e.owner && !answers.has(e) && e.who !== OWN_SUMMARY && (e.who !== 'you' || ends.has(e)));
  const left = budget - used;
  const start = used;
  // His last day, from the newest back: out of its own room first, then up to seven tenths of what is left.
  const lastWord = list.reduce((t, e) => (e.owner ? Math.max(t, e.ts || 0) : t), 0);
  let own = day;
  const room4day = () => own + Math.max(0, start + left * 0.7 - used);
  const put = (row, e) => { const size = sizeOf(e); const o = Math.min(own, size); inPart.set(row, e); own -= o; used += size - o; };
  const longest = budget * 0.1;
  const lastDay = his.filter((r) => (r.ts || 0) > lastWord - DAY_MS).reverse();
  for (let i = 0; i < lastDay.length; i++) {
    const e = lastDay[i];
    const spare = 150 * Math.min(10, lastDay.length - 1 - i); // one long message leaves a few lines for the ones before it
    let fit = sizeOf(e) > budget * 0.4 ? bothEnds(e, budget * 0.4) : e; // only a really huge one: 16k tokens of 40k
    // Only a long message is cut to leave room for the ones before it; a normal one stays whole here, or waits for the pass over the rest of the budget.
    if (sizeOf(fit) > longest && sizeOf(fit) > Math.max(room4day() - spare, 150)) {
      if (room4day() < 300) continue;
      fit = bothEnds(e, room4day() / 2);
    }
    if (sizeOf(fit) <= room4day()) put(e, fit);
    else if (sizeOf(fit) <= longest) break; // do not skip a normal message to pull a smaller older one past it
  }
  // The ones before it: a long one takes from the shared budget what it always did, and the rest of it from the room of his own.
  for (const e of his.filter((r) => !inPart.has(r)).reverse()) {
    const more = sizeOf(e) - longest;
    if (more <= 0 || more > own || used + longest > start + left * 0.5) continue;
    inPart.set(e, e);
    own -= more;
    used += longest;
  }
  take(his, longest, start + left * 0.5, { over: true });
  take(mine, budget * 0.0125, Math.max(start + left * 0.65, used + left * 0.1), { front: 0.7 });
  take(old.filter(passesOn), budget * 0.01, Math.max(start + left * 0.85, used + left * 0.1), { front: 0.7 });
  // The others: as long as lets the newest hundred of them in, never shorter than a line or two.
  const room = budget - used;
  const cap = Math.max(60, Math.min(600, Math.floor(room / Math.max(1, Math.min(rest.length, 100)))));
  take(rest, cap, budget, { front: 0.75 });
  take(his, longest, budget, { over: true });
  take(mine, budget * 0.0125, budget, { front: 0.7 });
  const kept = [...old.filter((e) => inPart.has(e)).map((e) => inPart.get(e)), ...recent];
  return { kept, older: list.slice(0, at).filter((e) => !inPart.has(e) || inPart.get(e).cut || alone.has(e)), whole: false, recentFrom: kept.length - recent.length };
}

/** Brackets that would close the engine's note early, or open one of its stamps, become parentheses; every pair of the text itself stays. */
export function safeBrackets(text) {
  const out = [...String(text || '')];
  const open = [];
  for (let i = 0; i < out.length; i++) {
    if (out[i] === '[') {
      const stamp = /^\s*Oasis\b/i.test(out.slice(i + 1, i + 24).join(''));
      if (stamp) out[i] = '(';
      open.push(stamp ? -1 : i);
    } else if (out[i] === ']') {
      if (!open.length || open.pop() === -1) out[i] = ')';
    }
  }
  for (const i of open) if (i >= 0) out[i] = '(';
  return out.join('');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const two = (n) => String(n).padStart(2, '0');
const GAP_MS = 20 * 60_000;

/**
 * Entries as text. Who speaks stands at the start of a line and every further line of theirs is set in by a space, so no
 * message can speak for another. "== 24 Dec 16:38" says when, at the first row and after a pause (rows without a time: none).
 */
export function renderThread(entries) {
  const out = [];
  let said = 0;
  for (const e of entries || []) {
    if (e.ts && Math.abs(e.ts - said) >= GAP_MS) { const d = new Date(e.ts); out.push(`== ${d.getDate()} ${MONTHS[d.getMonth()]} ${two(d.getHours())}:${two(d.getMinutes())}`); said = e.ts; }
    out.push(e.tool ? `- ${safeBrackets(e.tool)}` : `${e.who}: ${safeBrackets(e.text).split(BREAK).join('\n ')}`);
  }
  return out.join('\n');
}

/** The time from which on every word of the owner's stands whole in what was kept (null: not even his newest). */
export function hisWholeFrom(entries, kept) {
  const whole = new Set(kept);
  let from = null;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (!entries[i].owner) continue;
    if (!whole.has(entries[i])) break;
    if (entries[i].ts) from = entries[i].ts;
  }
  return from;
}

export const talkOf = (entries) => (entries || []).filter((e) => !e.tool);
