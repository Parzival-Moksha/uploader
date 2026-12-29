// Roster persistence: data/agent-engine.local.json = [{id, name, cwd, sessionId, model, permissionMode, effort, eyes}]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Where a list that cannot be read is kept: beside it, named by its content, so the same one is kept once. */
export function asideFileFor(file, bytes) {
  const mark = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 8);
  return /\.local\.json$/i.test(file) ? file.replace(/\.local\.json$/i, `.unreadable-${mark}.local.json`) : `${file}.unreadable-${mark}.local.json`;
}

/**
 * The saved list -> { entries, broken }. No file: a first start, an empty list. broken: { why, aside } when the file is there
 * and cannot be used (cut off half-way, no list in it). It is copied beside itself first; aside null = not even that
 * worked, and then nothing may be saved over it. Never an empty list without a word: the next save would make it true.
 */
export function readRoster(file, { fsx = fs, tries = 5, waitMs = 100 } = {}) {
  let bytes = null;
  for (let left = tries; bytes === null; left--) {
    try { bytes = fsx.readFileSync(file); } catch (e) {
      if (e?.code === 'ENOENT') return { entries: [], broken: null };
      if (left <= 1) return { entries: [], broken: { why: `it cannot be opened (${e?.code || e?.message})`, aside: null } };
      pause(waitMs);
    }
  }
  let why;
  try {
    const data = JSON.parse(String(bytes).replace(/^\uFEFF/, '')); // a repair in Notepad or PowerShell may put a mark in front
    if (Array.isArray(data?.agents)) return { entries: data.agents, broken: null };
    why = 'there is no list of agents in it';
  } catch { why = bytes.length ? 'it is cut off or damaged' : 'it is empty'; }
  const aside = asideFileFor(file, bytes);
  try {
    if (!fsx.existsSync(aside)) fsx.writeFileSync(aside, bytes, { flag: 'wx' });
    if (!fsx.readFileSync(aside).equals(bytes)) throw new Error('the copy differs');
    return { entries: [], broken: { why, aside } };
  } catch { return { entries: [], broken: { why, aside: null } }; }
}

let timer = null;
/**
 * The rename can fail on Windows while another process has the roster open (EPERM/EBUSY/EACCES; 2 Dec: a proof
 * engine died on it, uncaught in this timer). A failed save is tried again a few times, then left for the next save,
 * never thrown out of the timer.
 */
export function saveRoster(file, entries, { tries = 5, waitMs = 200, log = (m) => console.error(m), fsx = fs } = {}) {
  clearTimeout(timer);
  const attempt = (left) => {
    try {
      fsx.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fsx.writeFileSync(tmp, JSON.stringify({ v: 1, savedAt: new Date().toISOString(), agents: entries }, null, 2));
      fsx.renameSync(tmp, file);
    } catch (e) {
      if (left > 1 && ['EPERM', 'EBUSY', 'EACCES'].includes(e?.code)) { timer = setTimeout(() => attempt(left - 1), waitMs); return; }
      log(`roster: could not save (${e?.code || e?.message}); the next change saves it again`);
    }
  };
  timer = setTimeout(() => attempt(tries), 150);
}

/** At once, for a stop. Whole or not at all: beside it first, then in its place; only a file that stays locked is written straight. */
export function saveRosterNow(file, entries, { fsx = fs, tries = 5, waitMs = 40 } = {}) {
  clearTimeout(timer);
  const body = JSON.stringify({ v: 1, savedAt: new Date().toISOString(), agents: entries }, null, 2);
  fsx.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fsx.writeFileSync(tmp, body);
  for (let left = tries; left > 0; left--) {
    try { fsx.renameSync(tmp, file); return; } catch (e) { if (!['EPERM', 'EBUSY', 'EACCES'].includes(e?.code)) throw e; if (left > 1) pause(waitMs); }
  }
  fsx.writeFileSync(file, body);
}
