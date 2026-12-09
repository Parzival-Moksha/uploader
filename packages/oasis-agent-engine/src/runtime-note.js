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
export function recentWork(events, { limit = 6, maxChars = 300 } = {}) {
  const out = [];
  for (const e of events || []) {
    if (e?.history) continue;
    if (e?.kind === 'user' && e.text && !e.replay) {
      const who = e.from?.kind === 'owner' || !e.from ? 'him' : e.from.name || e.from.kind;
      const t = String(e.text).replace(HARNESS, '');
      if (t.trim()) out.push(`${who}: ${clip(t, maxChars)}`);
    } else if (e?.kind === 'text' && e.text && !e.parentToolUseId) {
      out.push(`you: ${clip(e.text, maxChars)}`);
    }
  }
  return out.slice(-limit);
}

const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/**
 * The note. back: it returns to a session it had on this runtime before (what happened in between).
 * oldThread: where the thread it leaves lies ({ runtime, sessionId, file }).
 */
export function moveNote({ name, from, to, said = [], work = [], messages = null, handover = null, oldThread = null, back = false }) {
  const parts = [];
  parts.push(back
    ? `[Oasis move: you, ${name}, are back on ${to}, in the session you had here before; meanwhile you ran on ${from}, in a thread this session never saw. You talk with the owner of this Oasis and its agents, as before.`
    : `[Oasis move: you, ${name}, now run on ${to} (until now ${from}). Same agent: your name, body, card, folder, memory and world tools stay; your earlier thread stays on ${from} and this session has not seen it. You talk with the owner of this Oasis and its agents.`);
  if (said.length) parts.push(`${back ? 'What he said to you while you were away' : 'The last things he said to you'}, in his own words: ${said.map((s) => `(${hm(s.at)}) "${s.text}"`).join(' ')}`);
  if (work.length) parts.push(`${back ? `What went on there, on ${from}` : 'What was in work there'}: ${work.join(' | ')}`);
  // The owner's order of 8 Dec: the new session's first message is the handover file plus the last 20 thread messages.
  if (handover || messages) {
    parts.push(handover?.text
      ? `Your handover file (${handover.slug}.md): ${plain(handover.text)}`
      : 'There is no handover file for you.');
    if (Array.isArray(messages) && messages.length) parts.push(`The last messages of your thread: ${messages.map((m) => plain(m)).join(' | ')}`);
  }
  if (oldThread?.sessionId) parts.push(`${back ? `That ${from} thread` : 'Your old thread'} lies on disk: ${oldThread.file || `${oldThread.runtime} session ${oldThread.sessionId}`}${oldThread.file ? '' : ` (${oldThread.runtime} session ${oldThread.sessionId})`}; read it if you need more than this.`);
  parts.push('Carry on from here; nobody needs to repeat themselves.]');
  return parts.join(' ');
}
