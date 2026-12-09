// Watched agents survive a restart (Anorak 6 Dec, the first guest: after his own agent changed the code and he stopped
// and started his Oasis, the agents he had talked to were gone; his agent found why: the roster saves only owned
// agents). A watched agent is a session the engine only reads: one the first run brought in, or an owned one let go
// because the desktop app opened it. Restoring one costs nothing (no process, no tokens), so every watched agent a
// person has seen comes back, as watched, with its id (its home and card are keyed by it).
// Its own file, not the roster: an older engine reading the roster would start these as its own processes.
import fs from 'node:fs';
import path from 'node:path';

/** What is kept of a watched agent: never a build's hidden mirror (buildOf), which lives as long as its build. */
export function watchedEntries(agents) {
  return agents
    .filter((a) => a.kind === 'observer' && !a.buildOf && a.sessionPath)
    .map((a) => ({ id: a.id, name: a.name, sessionPath: a.sessionPath }));
}

export function loadWatched(file) {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return (Array.isArray(list) ? list : []).filter((e) => e && typeof e.id === 'string' && typeof e.sessionPath === 'string');
  } catch { return []; }
}

export function saveWatched(file, entries) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(entries, null, 2));
  fs.renameSync(tmp, file);
}

/**
 * Which kept entries to bring back: the transcript is still there, no owned agent drives that session now (it was taken
 * back), and no id or session is already in the village.
 */
export function watchedToRestore(entries, { agents = [], exists = (p) => fs.existsSync(p) } = {}) {
  const ids = new Set(agents.map((a) => a.id));
  const sessions = new Set(agents.map((a) => String(a.sessionId || '').toLowerCase()).filter(Boolean));
  const seen = new Set();
  return entries.filter((e) => {
    const session = path.basename(e.sessionPath, '.jsonl').toLowerCase();
    if (ids.has(e.id) || sessions.has(session) || seen.has(session) || !exists(e.sessionPath)) return false;
    seen.add(session);
    return true;
  });
}
