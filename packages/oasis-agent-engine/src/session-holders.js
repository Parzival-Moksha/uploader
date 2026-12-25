// Who else has a session open? The engine keeps one writer per session (index.js letGoOfSessionsOpenElsewhere): opened
// in a terminal or the desktop app, the agent is let go and watched. Claude Code says which process holds a session in
// a note, <Claude folder>/sessions/<pid>.json, and such a note can outlive its process.
//
// 24 Dec 2026: an account change stopped Tyler's process, its note stayed, a minute later Windows had given the number
// to another program, and the engine let its own agent go. (The new process writes its note in the new account's folder,
// so nothing cleared the old one.) So a note only counts when
//   - no process the engine started itself wrote it, also one that is being replaced or has just ended, and
//   - the program with that number now is a claude that was already running when the note was written.
import { stillHoldsRestoreSession } from './restore-starts.js';

const KEEP_ENDED_MS = 24 * 3600_000; // an older leftover is still caught by its start time
const UNREAD_LIMIT = 3;

/** The processes the engine started itself: number -> when it ended (null: it runs). */
export class OwnProcesses {
  constructor({ now = Date.now } = {}) { this.now = now; this.ended = new Map(); }

  started(child) {
    const pid = child?.pid;
    if (!pid) return;
    const t = this.now();
    for (const [p, at] of this.ended) if (at !== null && t - at > KEEP_ENDED_MS) this.ended.delete(p);
    this.ended.set(pid, null);
    child.once('exit', () => { if (this.ended.get(pid) === null) this.ended.set(pid, this.now()); });
  }

  /** Did one of them write this note? A number that ended and was given to another claude writes a newer note. */
  wrote(entry) {
    if (!this.ended.has(entry.pid)) return false;
    const at = this.ended.get(entry.pid);
    return at === null || !(entry.startedAt > at);
  }
}

/** The one list of this engine: claude.js adds every process it starts. */
export const ownProcesses = new OwnProcesses();

export class SessionHolders {
  /**
   * entries(): the notes with a living process number (sessions.js readLiveEntries); read(pid): that program now, or
   * null when it could not be read (orphan.js readProcess); alive(pid); looksLikeClaude(pid): a second, simpler look.
   */
  constructor({ entries, read, alive, looksLikeClaude, own = ownProcesses, log = () => {} }) {
    Object.assign(this, { entries, read, alive, looksLikeClaude, own, log });
    this.leftovers = new Set(); // notes found to be left behind: a number never goes back to the program that wrote one
    this.unread = new Map();
  }

  /** Quick, by the notes alone: everyone who may hold it. */
  candidates(sessionId, entries = this.entries()) {
    return entries.filter((e) => e.sessionId === sessionId && !this.own.wrote(e) && !this.leftovers.has(noteKey(e)));
  }

  /**
   * Who really holds it, besides this engine. `sure`: the caller cannot ask again, so an unreadable program counts;
   * it is marked `unchecked`, and nobody stops a program on that alone.
   */
  async strangers(sessionId, { sure = false } = {}) {
    const out = [];
    for (const e of this.candidates(sessionId)) if (await this.holds(e, sure)) out.push(this.unread.has(noteKey(e)) ? { ...e, unchecked: true } : e);
    return out;
  }

  async holds(e, sure) {
    const key = noteKey(e);
    const program = await this.read(e.pid);
    if (!this.alive(e.pid)) return false;
    if (!program) {
      // Not readable just now (a busy PC): look again in the next round, and let an agent go only after a few of them.
      const n = (this.unread.get(key) || 0) + 1;
      this.unread.set(key, n);
      return (sure || n >= UNREAD_LIMIT) && this.looksLikeClaude(e.pid);
    }
    this.unread.delete(key);
    const written = Math.max(e.startedAt || 0, e.statusUpdatedAt || 0);
    if (stillHoldsRestoreSession({ sessionId: e.sessionId, registeredAt: written }, e, program)) return true;
    this.leftovers.add(key);
    this.log(`session ${String(e.sessionId).slice(0, 8)}: the note of process ${e.pid} was left behind, that number is ${program.name || 'another program'} now; nobody else has it open`);
    return false;
  }
}

const noteKey = (e) => `${e.pid} ${e.sessionId} ${e.startedAt || e.statusUpdatedAt || 0}`;
