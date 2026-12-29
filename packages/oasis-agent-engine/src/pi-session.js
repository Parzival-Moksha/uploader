// Pi's own session files, so that a Pi agent's talk outlives a restart of the engine (Anorakdev, 26 Dec 2026: "an agent
// that forgets everything at each restart is no colleague"). One folder per agent beside the saved list, one JSONL file
// per session, written by Pi itself (--session <file>); this module only names, checks and clears them.
//
// Tried with Pi 1.8.0: after a quiet stop, a hard kill inside a tool call, a torn last line and zeros at the end, the next
// Pi sends the same talk again, byte for byte in front, so a model server that still has it reads only what is new.
// But a hole in the MIDDLE makes Pi drop everything before it without a word (an entry names its parent; the parent is
// gone), hence the check. A file it cannot open at all, or one that is not there: the engine gives a short account instead
// (index.js threadAccount).
import fs from 'node:fs';
import path from 'node:path';
import { piMessageContextTokens } from './pi-context.js';

/** Files of an agent that stay: the talk it is in and the two before it. */
export const KEEP_SESSIONS = 3;
export const MAX_SESSION_BYTES = 256 * 1024 * 1024;

export function piSessionDirFor(rosterFile) {
  return path.join(path.dirname(rosterFile), 'agent-engine.pi-sessions');
}

/** One agent's folder in it, named as its thread log is (thread-log.js). */
export const piSessionsOf = (dir, agentId) => path.join(dir, String(agentId).replace(/[^\w-]/g, '_').slice(0, 80));

/** The file of a session, or null for an id that is no plain name. */
export function piSessionFile(dir, sessionId) {
  return dir && /^[\w-]{8,80}$/.test(String(sessionId || '')) ? path.join(dir, `${sessionId}.jsonl`) : null;
}

const samePath = (a, b) => { const p = (x) => path.resolve(String(x)); return process.platform === 'win32' ? p(a).toLowerCase() === p(b).toLowerCase() : p(a) === p(b); };

/**
 * Can Pi open this file again with nothing lost? -> { ok, why, messages, used, torn }: messages in the talk, and the tokens it
 * took up after its last answer (0 when unknown, or compacted since); torn: its last line is broken, so messages may be gone. Lines that are no JSON are skipped, as Pi does.
 */
export function checkPiSession(file, cwd, { maxBytes = MAX_SESSION_BYTES } = {}) {
  const no = (why) => ({ ok: false, why, messages: 0, used: 0 });
  let text;
  try {
    const size = fs.statSync(file).size;
    if (size > maxBytes) return no(`its session file is too big (${Math.round(size / 1024 / 1024)} MB)`);
    if (!size) return { ok: true, why: null, messages: 0, used: 0 }; // made, never written: Pi starts it
    text = fs.readFileSync(file, 'utf8');
  } catch (e) { return no(e.code === 'ENOENT' ? 'it has no session file' : `its session file could not be read (${e.code || e.message})`); }
  const rows = [];
  let torn = false;
  for (const line of text.split('\n')) { if (line.trim()) try { const e = JSON.parse(line); torn = false; if (e && typeof e === 'object') rows.push(e); } catch { torn = true; } }
  const head = rows.shift();
  if (head?.type !== 'session' || !head.id) return no('its session file is damaged');
  if (cwd && head.cwd && !samePath(head.cwd, cwd)) return no('its session file belongs to another folder');
  const byId = new Map(rows.filter((e) => e.id).map((e) => [e.id, e]));
  let messages = 0;
  let used = null;
  const seen = new Set();
  for (let e = rows.findLast((r) => r.id); e; e = byId.get(e.parentId)) {
    if (seen.has(e.id)) return no('its session file is damaged');
    seen.add(e.id);
    if (e.type === 'compaction') used ??= 0;
    if (e.type === 'message' && (e.message?.role === 'user' || e.message?.role === 'assistant')) messages += 1;
    if (e.type === 'message' && e.message?.role === 'assistant') used ??= piMessageContextTokens(e.message.usage);
    if (e.parentId && !byId.has(e.parentId)) return no('its session file has a hole in it');
  }
  return { ok: true, why: null, messages, used: used || 0, ...(torn ? { torn } : {}) };
}

/** The oldest files of an agent go; at most `keep` stay, the ones named in `spare` always. */
export function pruneSessions(dir, { keep = KEEP_SESSIONS, spare = [] } = {}) {
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => /^[\w-]{8,80}\.jsonl$/.test(f) && !spare.includes(path.join(dir, f)))
      .map((f) => { const full = path.join(dir, f); return { full, at: fs.statSync(full).mtimeMs }; }).sort((a, b) => b.at - a.at);
  } catch { return; }
  for (const f of files.slice(Math.max(0, keep - spare.length))) try { fs.rmSync(f.full); } catch { /* held open: the next time */ }
}
