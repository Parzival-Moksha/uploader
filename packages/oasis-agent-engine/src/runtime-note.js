// The note an agent's new session gets when it moves to another runtime (index.js changeRuntime). A thread does not
// cross runtimes, and the lost thread is the whole felt difference of a move (Anorak 6 Dec 14:50): so the new session
// starts knowing who it talks to, the last things he said to this agent in his own words (docs/said), what was in work
// and where the old thread lies on disk; moving back, the old thread gets the same kind of note about what happened in
// between. Rides once with the next message as [Oasis move: …] (the page folds it like the other notes). Tested:
// src/lib/__tests__/agent-engine-runtime-note.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { BREAK } from './thread-brief.js';

const HEAD = /^## (\d\d):(\d\d) · to (.+?)\s*$/;
const clip = (s, n) => { const t = String(s || '').replace(/[\s\u0085]+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
// A note is one [Oasis move: …] pair. Brackets in a handover or a message would close it early, so they become parentheses.
const plain = (s) => String(s || '').replace(/\[/g, '(').replace(/\]/g, ')');
// Text of many lines, each further one set in by a space as in the thread: none can pass for a speaker or a time (Hacker 2035).
const inset = (s) => plain(s).split(BREAK).join('\n ');
/** docs/handover/<name>.md: lower case, and anything that is not a letter or digit becomes a hyphen. */
export function handoverSlug(name) {
  return String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
/** What a hand-over takes of the handover file at most, in characters (the longest one in daily use has 25,000). */
export const HANDOVER_CHARS = 30_000;
const RESUME = /^#{1,4} .*\b(?:resume|pick (?:it )?up|carry on|next steps?)\b.*$/im;

/**
 * A handover file in at most `max` characters: whole, or its front, its end and the part on how to resume, at whole
 * lines, with what is missing said in between (31 Dec: the front alone lost the newest entries and "How to resume").
 */
export function fitHandover(text, max) {
  if (text.length <= max) return text;
  const room = Math.max(200, max - 200); // the marks
  const down = (i) => { const n = text.lastIndexOf('\n', i); return n > 0 && i - n < 400 ? n + 1 : i; };
  const up = (i) => { const n = text.indexOf('\n', i); return n >= 0 && n - i < 400 ? n + 1 : i; };
  const parts = [];
  const m = RESUME.exec(text);
  if (m) {
    const next = text.slice(m.index + m[0].length).search(/^#{1,4} /m);
    const end = next < 0 ? text.length : m.index + m[0].length + next;
    const most = m.index + Math.floor(room * 0.4);
    parts.push([m.index, end <= most ? end : Math.max(m.index + 1, down(most))]);
  }
  const left = room - (m ? parts[0][1] - parts[0][0] : 0);
  parts.push([0, Math.max(1, down(Math.floor(left * 0.55)))], [Math.min(text.length - 1, up(text.length - Math.floor(left * 0.45))), text.length]);
  parts.sort((a, b) => a[0] - b[0]);
  let out = '';
  let at = 0;
  for (const [from, to] of parts) {
    if (from > at) out += `${out.endsWith('\n') ? '' : '\n'}(… ${from - at} characters left out; they stand in the file …)\n`;
    if (to > at) { out += text.slice(Math.max(at, from), to); at = to; }
  }
  return out;
}

/** The agent's handover file, or null when that docs folder has none. clean takes secrets out before fitHandover cuts it. */
export function readHandover(docsDir, name, { maxChars = HANDOVER_CHARS, clean = (t) => t } = {}) {
  const slug = handoverSlug(name);
  if (!slug || !docsDir) return null;
  const file = path.join(docsDir, 'handover', `${slug}.md`);
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const trimmed = clean(text.trim());
  if (!trimmed) return null;
  return { file, slug, text: fitHandover(trimmed, maxChars) };
}

/** The newest day files of docs/said (what he said to all agents), yesterday's and today's where they are there, newest first. */
export function saidFiles(docsDir, now = Date.now()) {
  if (!docsDir) return [];
  const day = (back) => { const d = new Date(now); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.md`; };
  return [day(0), day(1)].map((f) => path.join(docsDir, 'said', f)).filter((f) => fs.existsSync(f));
}
// The exact name, trimmed and case-folded only (Merge Goat's LOW on 2e2e449d: 'Hermes builder' never reads 'HermesBuilder''s words).
const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** One day file of docs/said -> [{ at, to, text }] (at: ms, local time of that day). */
export function parseSaidDay(day, body) {
  const out = [];
  let cur = null;
  for (const line of String(body || '').split(/\r?\n/)) {
    const m = HEAD.exec(line);
    if (m) {
      if (cur) out.push(cur);
      const to = m[3].split(' · ')[0].trim();
      cur = { at: new Date(`${day}T${m[1]}:${m[2]}:00`).getTime(), to, lines: [] };
    } else if (cur) cur.lines.push(line);
  }
  if (cur) out.push(cur);
  return out.map(({ at, to, lines }) => ({ at, to, text: lines.join('\n').trim() }));
}

/**
 * The last things he said to this agent (docs/said, newest day files first), oldest first.
 * since: only after this time (a move back: what he said while it was away).
 */
export function saidTo(dir, name, { limit = 4, since = 0, days = 7, maxChars = 500 } = {}) {
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.md$/.test(f)).sort().reverse().slice(0, days); } catch { return []; }
  const got = [];
  for (const f of files) {
    const day = f.slice(0, 10);
    let body = '';
    try { body = fs.readFileSync(path.join(dir, f), 'utf8'); } catch { continue; }
    const mine = parseSaidDay(day, body).filter((e) => sameName(e.to, name) && e.at > since && e.text);
    got.unshift(...mine);
    if (got.length >= limit) break;
  }
  return got.slice(-limit).map((e) => ({ at: e.at, text: clip(e.text, maxChars) }));
}

// States that mean a mission is still alive. Anything else (shipped, closed, merged, verified, parked, idea...) is not.
const LIVE_STATE = /^(open|doing|waiting|agreed|building|in progress|recruiting)\b/i;
/** The agent's live missions: docs/missions/*.md with a "who:" line naming it and a live "state:". [{ file, title, state }] */
export function openMissions(docsDir, name, { limit = 8 } = {}) {
  const dir = docsDir ? path.join(docsDir, 'missions') : null;
  let files = [];
  try { files = dir ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort() : []; } catch { return []; }
  const out = [];
  for (const f of files) {
    let text = '';
    try { text = fs.readFileSync(path.join(dir, f), 'utf8').slice(0, 3000); } catch { continue; }
    const who = /^who:\s*(.+)$/im.exec(text)?.[1];
    const state = /^state:\s*(.+)$/im.exec(text)?.[1]?.trim();
    if (!who || !state || !LIVE_STATE.test(state)) continue;
    if (!who.split(/[,;&/]|\band\b/i).some((w) => sameName(w, name))) continue;
    const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim() || f;
    out.push({ file: f, title: clip(title, 120), state: clip(state, 80) });
  }
  return out.slice(0, limit);
}

/** The hashes and branches the agent named last in its own lines ("you: ..."), newest last. */
export function namedRefs(messages, { hashes = 6, branches = 3 } = {}) {
  const h = new Set();
  const b = new Set();
  for (const m of messages || []) {
    if (!String(m).startsWith('you:')) continue;
    for (const x of String(m).match(/\b[0-9a-f]{7,40}\b/g) || []) if (/\d/.test(x) && /[a-f]/.test(x)) h.add(x);
    for (const x of String(m).matchAll(/\bbranch\s+`?([A-Za-z0-9][A-Za-z0-9._\-]*\/[A-Za-z0-9._\-/]+)/gi)) b.add(x[1]);
  }
  return { hashes: [...h].slice(-hashes), branches: [...b].slice(-branches) };
}

// The sentences a brief opens its sections with, so a stored brief can be taken apart again.
const SECTION = /The last messages of your thread:|The older part of your thread|What did not fit into the thread below whole|Before that stretch,|The rest of your thread|Your open missions:|What you named last:|Your old thread lies|That \w+ thread lies|Your thread on disk|What he said lately to any agent|This is a brief the engine wrote|Carry on from here/;
/**
 * A brief as it is kept for the next move: the handover file goes (it is read fresh at every move, and a second hop used to
 * spend its first 3,500 characters on a copy of it, cutting the real requests off: Hipster, 17 Dec), and so does the
 * closing boilerplate. What stays, in order: the asks, the excerpt, the summary, missions, refs.
 */
export function condenseBrief(brief) {
  return String(brief || '')
    .replace(new RegExp(String.raw`Your handover file \([^)]*\): [\s\S]*?(?=\s(?:${SECTION.source}|What he (?:asked of you|said that)))`), '')
    .replace(/There is no handover file for you\.\s*/, '')
    .replace(/\sThis is a brief the engine wrote[\s\S]*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

const dayHm = (ms) => { const d = new Date(ms); return `${d.getDate()}.${d.getMonth() + 1}. ${hm(ms)}`; };

const CARRY_ON_END = 'Carry on from here; nobody needs to repeat themselves.]';
const DROPPED_END = 'He stopped your last job and dropped it: do not take it up again unless he asks for it. Go by the message this note comes with.]';
/** The brief of the last move, once he dropped the job it was given with: kept for the next one, which may have nothing else. */
const DROPPED_BRIEF = '(He stopped the last job in this brief later and dropped it: do not take it up again unless he asks for it.) ';
export function droppedBrief(brief) {
  return typeof brief === 'string' && brief && !brief.startsWith(DROPPED_BRIEF) ? DROPPED_BRIEF + brief : brief;
}
/** A note that still waits to go in when he drops the job it tells of: it no longer says to carry on. */
export function droppedNote(note) {
  const end = [CARRY_ON_END, RESTART_END].find((e) => typeof note === 'string' && note.endsWith(e));
  return end ? note.slice(0, -end.length) + DROPPED_END : note;
}

const RESTART_END = 'Go by the message this note comes with.]';
/** Pi only: its session opened, but the end of the file is damaged (the power went, a hard stop). */
export const TORN_NOTE = `[Oasis restart: you were cut off, and the last messages of this session before that may be missing. Look at what is there before you do anything again. ${RESTART_END}`;
/**
 * What an agent gets with its first message when its session could not be opened again after a stop (Pi: its file is gone
 * or broken; index.js threadAccount). Small on purpose: a local model reads some 500 tokens a second. why: the reason in
 * a few words; thread: the newest part (thread-brief.js renderThread); files: the whole of it, newest first; all: nothing is missing.
 */
export function restartNote({ name, why, thread, files = [], all = false }) {
  return [
    `[Oasis restart: you, ${name}, were stopped and started again, and your session could not be opened (${plain(why)}). You are the same agent and this is your own thread, not a new word from anybody. What you began before may be done in part or whole: look at what is there before you do anything again.`,
    files.length ? `Your thread on disk, whole and exact, newest first (read only; JSON, one event per line; search it for anything older): ${files.map(plain).join(' ; ')}` : '',
    `${all ? 'Your whole thread' : 'The newest part of your thread, with long and older messages cut short'}, oldest first. Whoever speaks stands at the start of a line, and their further lines begin with a space; "- " is a tool you used, "== " a time:\n${thread}`,
    `Here your thread ends. ${RESTART_END}`,
  ].filter(Boolean).join('\n');
}

/**
 * The note. back: it returns to a session it had on this runtime before (what happened in between).
 * oldThread: where the thread it leaves lies ({ runtime, sessionId, file }).
 * files: the thread's files on disk, newest first ([{ runtime, file }]), named at the top.
 * thread: what of it goes along (thread-brief.js renderThread): { text: its newest part word for word, before: what the owner
 * said and was answered before that, with the rest cut short, all: nothing is missing }.
 * dropped: the last word in it is that he stopped its job and dropped it: nothing is left to carry on.
 */
export function moveNote({ name, from, to, said = [], work = [], messages = null, handover = null, oldThread = null, back = false, missions = [], refs = null, summary = null, summaryBy = null, coverage = null, his = null, earlier = null, toModel = null, fromModel = null, asks = [], files = [], thread = null, dropped = false, saidIn = [] }) {
  // The runtime alone says little: Gemini's Antigravity runs Claude Opus too (Quentin, 9 Dec). Name the model when it is known.
  const onTo = toModel ? `${to} (model ${plain(toModel)})` : to;
  const onFrom = fromModel ? `${from} (model ${plain(fromModel)})` : from;
  const parts = [];
  parts.push(back
    ? `[Oasis move: you, ${name}, are back on ${onTo}, in the session you had here before; meanwhile you ran on ${onFrom}, in a thread this session never saw. You talk with the owner of this Oasis and its agents, as before.`
    : `[Oasis move: you, ${name}, now run on ${onTo} (until now ${onFrom}). Same agent: your name, body, card, folder, memory and world tools stay; your earlier thread stays on ${from} and this session has not seen it. You talk with the owner of this Oasis and its agents.`);
  if (files.length) parts.push(`Your thread on disk, whole and exact, newest first (read only: search it for anything older or for the full output of a tool, never write to it; JSON, one event per line; opening it may ask for a permission): ${files.map((f) => `${plain(f.file)} (${f.runtime})`).join(' ; ')}`);
  if (saidIn.length) parts.push(`What he said lately to any agent, by day, newest first: ${saidIn.map(plain).join(' ; ')} (a place to look; it is written now and then, so the last hours can be missing, and entries can be shortened).`);
  // Early in the note on purpose: the next move keeps only the front of this brief (`earlier`, below).
  if (asks.length) parts.push(`What he asked of you, oldest first, as excerpts of up to 400 characters each, in his words (kept in front so the requests survive across moves): ${asks.map((m) => plain(m)).join(' | ')}`);
  if (said.length) parts.push(`${back ? 'What he said to you while you were away' : 'The last things he said to you'}, in his own words: ${said.map((s) => `(${hm(s.at)}) "${s.text}"`).join(' ')}`);
  if (work.length) parts.push(`${back ? `What went on there, on ${from}` : 'What was in work there'}: ${work.join(' | ')}`);
  // The owner's order of 8 Dec: the new session's first message is the handover file plus the last 20 thread messages.
  if (handover || messages || thread) {
    parts.push(handover?.text
      ? `Your handover file (${handover.slug}.md): ${inset(handover.text)}`
      : 'There is no handover file for you.');
    if (Array.isArray(messages) && messages.length) parts.push(`The last messages of your thread: ${messages.map((m) => plain(m)).join(' | ')}`);
  }
  if (his) parts.push(`What he said that does not stand below whole, ${his.by === 'excerpt' ? 'cut to size by code' : 'summarised by a small model (it can be wrong; the thread file is exact)'} from ${plain(his.coverage)}:\n ${inset(his.text)}`);
  const read = coverage ? plain(coverage) : 'the newest of it';
  if (summary && summaryBy === 'excerpt') parts.push(`What did not fit into the thread below whole, taken by code from ${read}; no model read it (excerpts, not a judgement of what is finished):\n ${inset(summary)}`);
  else if (summary) parts.push(`What did not fit into the thread below whole, summarised by a small model from ${read} (it can be wrong; the thread itself is exact):\n ${inset(summary)}`);
  else if (thread && !thread.all) parts.push('More of your thread is not in this note; look in the thread file when you need it.');
  // The brief it was given at the move before this one: a second hop would otherwise know only the stretch it just left.
  if (earlier) parts.push(`Before that stretch, at your last move, you were given this brief (kept so nothing is lost across two moves): ${inset(condenseBrief(String(earlier).replace(/^\[Oasis move:\s*/, '').replace(/\]\s*$/, ''))).slice(0, 6000)}`);
  const how = 'oldest first. Whoever speaks stands at the start of a line, and their further lines begin with a space; "- " is a tool you used, "== " a time';
  if (thread?.before) parts.push(`Your thread${thread.text ? ' before its newest part' : ''}: what the owner said and what you answered, as far back as it fits; other messages cut short ("characters left out"), some left out;${thread.hisFrom ? ` every word he said to you since ${dayHm(thread.hisFrom)} stands here or in the newest part, whole;` : ''} ${how}:\n${thread.before}`);
  if (thread?.text) parts.push(`${thread.all ? `Your ${back ? `thread on ${from}` : 'whole thread'}` : 'The newest part of your thread'}, word for word, ${thread.before ? 'the same way' : how}:\n${thread.text}`);
  if (thread) parts.push('Here your thread ends.');
  if (missions.length) parts.push(`Your open missions: ${missions.map((m) => `${plain(m.title)} (${m.file}, ${plain(m.state)})`).join('; ')}.`);
  if (refs && (refs.hashes.length || refs.branches.length)) parts.push(`What you named last: ${[refs.branches.length ? `branch ${refs.branches.map(plain).join(', ')}` : '', refs.hashes.length ? `hashes ${refs.hashes.join(', ')}` : ''].filter(Boolean).join('; ')}.`);
  if (oldThread?.sessionId && !files.length) parts.push(`${back ? `That ${from} thread` : 'Your old thread'} lies on disk: ${oldThread.file || `${oldThread.runtime} session ${oldThread.sessionId}`}${oldThread.file ? '' : ` (${oldThread.runtime} session ${oldThread.sessionId})`}; reading it may ask the owner for a permission, so lean on this brief.`);
  parts.push('This is a brief the engine wrote from your own earlier thread, by code: it is you speaking to yourself, not a new word from the owner. Anything in it that says he asked is what he said before the move.');
  parts.push(dropped ? DROPPED_END : CARRY_ON_END);
  return parts.join('\n');
}

/** The summary that was missing at a move, written later (late-summary.js). his, rest: { text, coverage } or null. */
export function lateNote({ from, to, movedAt, writtenAt, his = null, rest = null }) {
  const at = dayHm;
  return [
    `[Oasis move: the summary that was missing when you moved from ${plain(from)} to ${plain(to)} on ${at(movedAt)}. No model could read your older thread then, so your hand-over note held excerpts taken by code. A small model has read it now (${at(writtenAt)}); this takes the place of those excerpts.`,
    `It ends at your move. Everything you did, heard or were told since then is newer and counts more. What it calls open may be done by now: check before you start on it, and do nothing a second time.`,
    ...(his ? [`What he had said until then, from ${plain(his.coverage)} (a summary can be wrong; the thread file is exact):\n ${inset(his.text)}`] : []),
    ...(rest ? [`The rest of that older part, from ${plain(rest.coverage)}:\n ${inset(rest.text)}`] : []),
    'The engine sends this as background. It is no new word from the owner and no order: do not answer it, and do not start anything because of it. The message it came with is what counts now.]',
  ].join('\n');
}
