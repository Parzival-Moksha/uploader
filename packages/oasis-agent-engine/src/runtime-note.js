// The note an agent's new session gets when it moves to another runtime (index.js changeRuntime). A thread does not
// cross runtimes, and the lost thread is the whole felt difference of a move (Anorak 6 Dec 14:50): so the new session
// starts knowing who it talks to, the last things he said to this agent in his own words (docs/said), what was in work
// and where the old thread lies on disk; moving back, the old thread gets the same kind of note about what happened in
// between. Rides once with the next message as [Oasis move: …] (the page folds it like the other notes). Tested:
// src/lib/__tests__/agent-engine-runtime-note.test.ts.
import fs from 'node:fs';
import path from 'node:path';

const HEAD = /^## (\d\d):(\d\d) · to (.+?)\s*$/;
const HARNESS = /\n?\[(Oasis (eyes|voice|you|village|schedule|account|process|memory|move):|Image: source:)[\s\S]*$/;
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
// A note is one [Oasis move: …] pair. Brackets in a handover or a message would close it early, so they become parentheses.
const plain = (s) => String(s || '').replace(/\[/g, '(').replace(/\]/g, ')');
/** docs/handover/<name>.md: lower case, and anything that is not a letter or digit becomes a hyphen. */
export function handoverSlug(name) {
  return String(name || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
/** The agent's handover file, or null when that docs folder has none. text is capped. */
export function readHandover(docsDir, name, { maxChars = 12000 } = {}) {
  const slug = handoverSlug(name);
  if (!slug || !docsDir) return null;
  const file = path.join(docsDir, 'handover', `${slug}.md`);
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
  const trimmed = text.trim();
  if (!trimmed) return null;
  const cut = trimmed.length > maxChars;
  return { file, slug, text: cut ? `${trimmed.slice(0, maxChars)}…` : trimmed };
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

/** What was in work: the last talk of its thread (the engine's backlog events), oldest first, in plain lines. */
export function recentWork(events, opts = {}) { return workLines(events, opts).map((x) => x.line); }
/** The same lines with whether the owner himself said each: from.kind 'owner', or no sender and no agent stamp. */
function workLines(events, { limit = 6, maxChars = 300 } = {}) {
  const out = [];
  const seen = new Set();
  for (const e of events || []) {
    // history rows count: after an engine restart the whole backlog is read back from the thread log or the transcript
    // (history: true), and skipping them left the brief of a thread older than the restart empty (found 9 Dec in the trial).
    // 'user' is the CLI's echo of a line; a live Claude run does not echo what the engine sends, so what it was told
    // (by the owner or by another agent) is the engine's own 'user.sent'. One of each uuid (Harness Parity, 9 Dec: a
    // message from another agent never reached the brief).
    if ((e?.kind === 'user' || e?.kind === 'user.sent') && e.text && !e.replay && e.auto !== 'resume' && e.from?.kind !== 'resume') {
      if (e.uuid) { if (seen.has(e.uuid)) continue; seen.add(e.uuid); }
      const who = e.from?.kind === 'owner' || !e.from ? 'him' : e.from.name || e.from.kind;
      const t = String(e.text).replace(HARNESS, '');
      if (t.trim()) out.push({ line: `${who}: ${clip(t, maxChars)}`, owner: e.from?.kind === 'owner' || (!e.from && !/^\s*[[(]?Oasis from:/i.test(t)) });
    } else if (e?.kind === 'text' && e.text && !e.parentToolUseId) {
      out.push({ line: `you: ${clip(e.text, maxChars)}`, owner: false });
    }
  }
  return out.slice(-limit);
}

/**
 * What he asked of this agent before the excerpt starts (the last `window` lines of recentWork): his own lines only, oldest
 * first. The excerpt is the last 20 lines; a request older than that would otherwise survive a move only if the small-model
 * summary happened to keep it (Hipster, 17 Dec: continuity over successive moves).
 */
export function olderAsks(events, { window = 20, limit = 8, maxChars = 400 } = {}) {
  const all = workLines(events, { limit: Number.MAX_SAFE_INTEGER, maxChars });
  return all.slice(0, Math.max(0, all.length - window)).filter((x) => x.owner).map((x) => x.line).slice(-limit);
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

/** The hashes and branches the agent named last in its own lines (messages from recentWork, "you: ..."), newest last. */
export function namedRefs(messages, { hashes = 6, branches = 3 } = {}) {
  const h = [];
  const b = [];
  for (const m of messages || []) {
    if (!String(m).startsWith('you:')) continue;
    for (const x of String(m).match(/\b[0-9a-f]{7,40}\b/g) || []) if (/\d/.test(x) && /[a-f]/.test(x) && !h.includes(x)) h.push(x);
    for (const x of String(m).matchAll(/\bbranch\s+`?([A-Za-z0-9][A-Za-z0-9._\-]*\/[A-Za-z0-9._\-/]+)/gi)) if (!b.includes(x[1])) b.push(x[1]);
  }
  return { hashes: h.slice(-hashes), branches: b.slice(-branches) };
}

// The sentences a brief opens its sections with, so a stored brief can be taken apart again.
const SECTION = /The last messages of your thread:|A short summary of your older thread|Before that stretch,|Your open missions:|What you named last:|Your old thread lies|That \w+ thread lies|This is a brief the engine wrote|Carry on from here/;
/**
 * A brief as it is kept for the next move: the handover file goes (it is read fresh at every move, and a second hop used to
 * spend its first 3,500 characters on a copy of it, cutting the real requests off: Hipster, 17 Dec), and so does the
 * closing boilerplate. What stays, in order: the asks, the excerpt, the summary, missions, refs.
 */
export function condenseBrief(brief) {
  return String(brief || '')
    .replace(new RegExp(String.raw`Your handover file \([^)]*\): [\s\S]*?(?= (?:${SECTION.source}))`), '')
    .replace(/There is no handover file for you\.\s*/, '')
    .replace(/ This is a brief the engine wrote[\s\S]*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/**
 * The note. back: it returns to a session it had on this runtime before (what happened in between).
 * oldThread: where the thread it leaves lies ({ runtime, sessionId, file }).
 */
export function moveNote({ name, from, to, said = [], work = [], messages = null, handover = null, oldThread = null, back = false, missions = [], refs = null, summary = null, coverage = null, earlier = null, toModel = null, fromModel = null, asks = [] }) {
  // The runtime alone says little: Gemini's Antigravity runs Claude Opus too (Quentin, 9 Dec). Name the model when it is known.
  const onTo = toModel ? `${to} (model ${plain(toModel)})` : to;
  const onFrom = fromModel ? `${from} (model ${plain(fromModel)})` : from;
  const parts = [];
  parts.push(back
    ? `[Oasis move: you, ${name}, are back on ${onTo}, in the session you had here before; meanwhile you ran on ${onFrom}, in a thread this session never saw. You talk with the owner of this Oasis and its agents, as before.`
    : `[Oasis move: you, ${name}, now run on ${onTo} (until now ${onFrom}). Same agent: your name, body, card, folder, memory and world tools stay; your earlier thread stays on ${from} and this session has not seen it. You talk with the owner of this Oasis and its agents.`);
  // Early in the note on purpose: the next move keeps only the front of this brief (`earlier`, below).
  if (asks.length) parts.push(`What he asked of you, oldest first, as excerpts of up to 400 characters each, in his words (kept in front so the requests survive across moves): ${asks.map((m) => plain(m)).join(' | ')}`);
  if (said.length) parts.push(`${back ? 'What he said to you while you were away' : 'The last things he said to you'}, in his own words: ${said.map((s) => `(${hm(s.at)}) "${s.text}"`).join(' ')}`);
  if (work.length) parts.push(`${back ? `What went on there, on ${from}` : 'What was in work there'}: ${work.join(' | ')}`);
  // The owner's order of 8 Dec: the new session's first message is the handover file plus the last 20 thread messages.
  if (handover || messages) {
    parts.push(handover?.text
      ? `Your handover file (${handover.slug}.md): ${plain(handover.text)}`
      : 'There is no handover file for you.');
    if (Array.isArray(messages) && messages.length) parts.push(`The last messages of your thread: ${messages.map((m) => plain(m)).join(' | ')}`);
  }
  if (summary) parts.push(`A short summary of your older thread, written by a small model from ${coverage ? plain(coverage) : 'the newest part of it'} (it can be wrong, and it does not see anything older; the lines above are exact): ${plain(summary)}`);
  // The brief it was given at the move before this one: a second hop would otherwise know only the stretch it just left.
  if (earlier) parts.push(`Before that stretch, at your last move, you were given this brief (kept so nothing is lost across two moves): ${plain(condenseBrief(String(earlier).replace(/^\[Oasis move:\s*/, '').replace(/\]\s*$/, ''))).slice(0, 6000)}`);
  if (missions.length) parts.push(`Your open missions: ${missions.map((m) => `${plain(m.title)} (${m.file}, ${plain(m.state)})`).join('; ')}.`);
  if (refs && (refs.hashes.length || refs.branches.length)) parts.push(`What you named last: ${[refs.branches.length ? `branch ${refs.branches.map(plain).join(', ')}` : '', refs.hashes.length ? `hashes ${refs.hashes.join(', ')}` : ''].filter(Boolean).join('; ')}.`);
  if (oldThread?.sessionId) parts.push(`${back ? `That ${from} thread` : 'Your old thread'} lies on disk: ${oldThread.file || `${oldThread.runtime} session ${oldThread.sessionId}`}${oldThread.file ? '' : ` (${oldThread.runtime} session ${oldThread.sessionId})`}; reading it may ask the owner for a permission, so lean on this brief.`);
  parts.push('This is a brief the engine wrote from your own earlier thread, by code: it is you speaking to yourself, not a new word from the owner. Anything in it that says he asked is what he said before the move.');
  parts.push('Carry on from here; nobody needs to repeat themselves.]');
  return parts.join(' ');
}
