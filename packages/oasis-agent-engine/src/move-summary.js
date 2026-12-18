// Step two of the runtime-move brief (the owner asked 9 Dec: "a sorta context compression, like an llm reads the thread
// and summarizes it to the next harness"). Step one (runtime-note.js) is by code and always there. This adds, ON by
// default-on (OASIS_MOVE_SUMMARY=0 turns it off), one cheap model pass over a LONG old thread: what was asked, what is done, what is
// open, capped in length. The call is made at the move, between turns, with no tools and no session kept. It never blocks
// a move: a timeout or any failure gives null and the code brief goes alone. Tested: agent-engine-runtime-note.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnClaude } from './claude.js';

/** Only a thread longer than this many messages is worth a model pass; shorter ones the brief already carries in full. */
export const SUMMARY_MIN_MESSAGES = 20;
export const SUMMARY_MAX_IN_CHARS = 40000;
export const SUMMARY_MAX_OUT_CHARS = 2400;
export const SUMMARY_TIMEOUT_MS = 40000;
const HARNESS = /\n?\[(Oasis (eyes|voice|you|village|schedule|account|process|memory|move):|Image: source:)[\s\S]*$/;
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// On by default since 9 Dec (Anorak, after the trial on a copy of a real thread); OASIS_MOVE_SUMMARY=0 turns it off.
// The owner's Settings switch lives in a small file beside the roster ({ on: false } = off); the env still wins when it says 0.
export const summaryOn = (env = process.env, file = null) => {
  if (env.OASIS_MOVE_SUMMARY === '0') return false;
  if (!file) return true;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).on !== false; } catch { return true; }
};
export function setSummaryOn(file, on) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ on: on !== false, at: new Date().toISOString() }, null, 2));
  fs.renameSync(tmp, file);
}

/** The thread as plain lines, oldest first, capped from the old end: [{ who, text }] -> { lines, count }. */
export function threadLines(events, { maxChars = SUMMARY_MAX_IN_CHARS, perMessage = 1500 } = {}) {
  const all = [];
  const seen = new Set();
  for (const e of events || []) {
    // history rows count: after an engine restart the whole backlog is read back from the thread log or the transcript
    // (history: true), and skipping them left the brief of a thread older than the restart empty (found 9 Dec in the trial).
    if ((e?.kind === 'user' || e?.kind === 'user.sent') && e.text && !e.replay && e.auto !== 'resume' && e.from?.kind !== 'resume') {
      if (e.uuid) { if (seen.has(e.uuid)) continue; seen.add(e.uuid); }
      const t = String(e.text).replace(HARNESS, '');
      if (t.trim()) all.push(`${e.from?.kind === 'owner' || !e.from ? 'the owner' : e.from.name || e.from.kind}: ${clip(t, perMessage)}`);
    } else if (e?.kind === 'text' && e.text && !e.parentToolUseId) {
      all.push(`you: ${clip(e.text, perMessage)}`);
    }
  }
  const lines = [];
  let used = 0;
  for (let i = all.length - 1; i >= 0 && used + all[i].length < maxChars; i--) { lines.unshift(all[i]); used += all[i].length + 1; }
  return { lines, count: all.length };
}

/** Words for what a summary actually read: the newest part of the thread, not all of it. */
export function summaryCoverage(events) {
  const { lines, count } = threadLines(events);
  return lines.length >= count ? `all ${count} messages of its recent history` : `the newest ${lines.length} of the ${count} messages of its recent history (older ones are not in it)`;
}

export const SUMMARY_PROMPT = 'Below is the thread of an agent that is about to continue on another runtime. Write what it needs to carry on, in the first person as that agent ("I"), as short plain lines under three headings: ASKED (what I was asked, and by whom), DONE (what is finished, with branches, hashes, files), OPEN (what is not finished or waits on someone). No preamble, no advice, at most 300 words. Keep names, hashes and paths exactly.\n\nTHREAD:\n';

/** One tiny Claude turn (haiku, no tools, no session kept). -> text or null. */
export function runClaudeSummary(prompt, { timeoutMs = SUMMARY_TIMEOUT_MS, model = process.env.OASIS_MOVE_SUMMARY_MODEL || 'haiku', env = {} } = {}) {
  return new Promise((resolve) => {
    let cwd = null;
    try { cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-move-summary-')); } catch { return resolve(null); }
    let proc;
    try {
      proc = spawnClaude(['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--tools', '', '--strict-mcp-config', '--disable-slash-commands', '--setting-sources', '', '--model', model], { cwd, env: { ...env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' } });
    } catch { fs.rmSync(cwd, { recursive: true, force: true }); return resolve(null); }
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { proc.stdin?.end(); } catch { /* gone */ }
      setTimeout(() => { try { proc.kill(); } catch { /* gone */ } try { fs.rmSync(cwd, { recursive: true, force: true }); } catch { /* stays */ } }, 1500);
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    let buf = '';
    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        try {
          const m = JSON.parse(line);
          if (m?.type === 'result') finish(m.is_error === true || typeof m.result !== 'string' ? null : m.result);
        } catch { /* not a stream line */ }
      }
    });
    proc.stderr?.resume(); // never read, never left to fill (Merge Goat's nit)
    proc.on('error', () => finish(null));
    proc.on('close', () => finish(null)); // after stdout has drained, not at 'exit'
    try { proc.stdin?.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: prompt }, parent_tool_use_id: null, session_id: '' })}\n`); } catch { finish(null); }
  });
}

/**
 * The summary of a long old thread, or null (off, a short thread, a failure, an empty answer). run is injectable for tests.
 * login: () => the environment of the account the engine would pick for an agent right now (skipping one that is out), or
 * null when every account is out: then there is no call at all, not a wait for a refusal (Anorak, 9 Dec: the default
 * login was out until Friday).
 * @returns {Promise<string|null>}
 */
export async function summarizeThread(events, { run = runClaudeSummary, env = process.env, minMessages = SUMMARY_MIN_MESSAGES, login = () => ({}), file = null } = {}) {
  if (!summaryOn(env, file)) return null;
  const { lines, count } = threadLines(events);
  if (count <= minMessages) return null;
  try {
    const acct = login();
    if (!acct) return null;
    const text = await run(`${SUMMARY_PROMPT}${lines.join('\n')}`, { env: acct });
    const t = typeof text === 'string' ? text.trim().slice(0, SUMMARY_MAX_OUT_CHARS) : ''; // its own line breaks stay: the three headings
    return t || null;
  } catch { return null; }
}
