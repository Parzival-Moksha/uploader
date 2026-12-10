// ░▒▓ MISSION FILE LOCK — one writer at a time on a mission file, across processes ▓▒░
// The page's Send (/api/village/mission-thread) and an agent's me.mjs thread / answered all read a mission file, add
// to it and write it back. Two at once would both read the old text and one message would be lost (Mindcraft Editor,
// 9 Dec). A lock file beside it (`<file>.lock`, made with 'wx', so only one process gets it) serialises them. A lock
// older than `staleMs` was left by a writer that died: it is taken over.

import fs from 'node:fs';
import path from 'node:path';

export const LOCK_WAIT_MS = 5000;
export const LOCK_STALE_MS = 15_000;

export class MissionBusyError extends Error {}

/** Run `fn` (sync or async) holding `<file>.lock`; throws MissionBusyError when it stays taken past `waitMs`. */
export async function withMissionLock(file, fn, { waitMs = LOCK_WAIT_MS, staleMs = LOCK_STALE_MS } = {}) {
  const lock = `${file}.lock`;
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      let age = 0;
      try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; } // freed meanwhile: try again at once
      if (age > staleMs) { fs.rmSync(lock, { force: true }); continue; }
      if (Date.now() > until) throw new MissionBusyError(`the mission ${path.basename(file)} is being written by someone else: try again in a moment`);
      await new Promise((resolve) => setTimeout(resolve, 20 + Math.floor(Math.random() * 40)));
    }
  }
  try {
    return await fn();
  } finally {
    fs.rmSync(lock, { force: true });
  }
}
