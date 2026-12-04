// Roster persistence: data/agent-engine.local.json = [{id, name, cwd, sessionId, model, permissionMode, effort, eyes}]
import fs from 'node:fs';
import path from 'node:path';

export function loadRoster(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data.agents) ? data.agents : [];
  } catch {
    return [];
  }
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

export function saveRosterNow(file, entries) {
  clearTimeout(timer);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ v: 1, savedAt: new Date().toISOString(), agents: entries }, null, 2));
}
