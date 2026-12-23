// ░▒▓ QUESTIONS WATCH — the mission keeper hears when the owner answers, or a question arrives ▓▒░
// Anorak, 1 Dec 23:39: Morrow (the mission keeper, C:/7c_oasis) should wake when Mindcraft records an answer to a
// question or mission, or when a new question file appears; coalesced, at most one message every few minutes.
// The engine looks at the folders itself (the page may be closed): every 30 s it compares
//   questions dir (setting questionsDir): a new .md file; a file whose `state:` became answered
//   missions dir (setting missionsDir):   a file whose `state:` became answered, or whose ## Log section grew
// and sends the agent (OASIS_QUESTIONS_WAKE, default "Morrow") one message naming the files, at most every 3 minutes.
// Pure parts are exported for tests; the loop is startQuestionsWatch.
import fs from 'node:fs';
import path from 'node:path';
import { headerValue } from './mission-thread.js';

export const COALESCE_MS = 3 * 60_000;
export const POLL_MS = 30_000;

/** What matters of one file: its state and how long its log is. */
export function fileFacts(text) {
  const state = /^state:\s*(\S+)/m.exec(text)?.[1]?.toLowerCase() || null;
  const at = text.search(/^## Log\s*$/m);
  const rest = at >= 0 ? text.slice(at).split('\n').slice(1).join('\n') : '';
  const end = rest.search(/^## /m);
  const log = end >= 0 ? rest.slice(0, end) : rest;
  // For his log (owner-log.js): the question's own heading, and who asks (a 'by:', 'from:' or 'who:' line).
  const title = (/^#\s+(.+)$/m.exec(text)?.[1] || '').trim().slice(0, 160) || null;
  const by = (/^(?:by|from|who):\s*(.+)$/im.exec(text)?.[1] || '').trim().slice(0, 60) || null;
  const receipt = text.includes('done-id:') && headerValue(text, 'done-id');
  return { state, logLines: log.split('\n').filter((l) => l.trim()).length, title, by,
    ...(receipt ? { receipt, notified: headerValue(text, 'done-agent') } : {}) };
}

/** The folder's .md files (README excluded) -> Map(name -> facts). */
export function readFolder(dir) {
  const out = new Map();
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.md') && n.toLowerCase() !== 'readme.md'); } catch { return null; }
  for (const n of names) {
    try { out.set(n, fileFacts(fs.readFileSync(path.join(dir, n), 'utf8'))); } catch { /* being written: next pass */ }
  }
  return out;
}

/**
 * What changed between two looks at a folder. kind 'questions': new files count; 'missions': only answers and log
 * lines (a new mission is not news to its keeper, who writes them). -> [{ file, what }]
 */
export function changes(before, after, kind) {
  const out = [];
  if (!before || !after) return out;
  for (const [file, f] of after) {
    const b = before.get(file);
    if (!b) { if (kind === 'questions') out.push({ file, what: f.state === 'answered' ? 'new, answered' : 'new question', title: f.title || null, by: f.by || null }); continue; }
    if (f.state === 'answered' && b.state !== 'answered') out.push({ file, what: 'answered' });
    else if (kind === 'missions' && f.logLines > b.logLines) out.push({ file, what: 'log grew' });
  }
  return out;
}

/** The message to the keeper: one line per file. */
export function wakeText(items) {
  const lines = items.map((i) => `- ${i.dir}/${i.file}: ${i.what}`);
  return `[Mindcraft] ${items.length === 1 ? 'One file changed' : `${items.length} files changed`} in the questions and missions (an answer recorded, or a new question):\n${lines.join('\n')}\nLook at them and do what is yours to do.`;
}

/**
 * The loop. send(agentName, text) -> Promise<boolean>. Returns stop(). Takes a first look silently (what is already
 * there is not news), then reports changes, coalesced to one message per COALESCE_MS.
 */
export function startQuestionsWatch({ questionsDir, missionsDir, agent = 'Morrow', send, log = () => {}, onChange = null, pollMs = POLL_MS, coalesceMs = COALESCE_MS, now = Date.now }) {
  const dirs = [['questions', questionsDir], ['missions', missionsDir]].filter(([, d]) => d && fs.existsSync(d));
  if (!dirs.length) { log('questions watch: no questions or missions folder set; off'); return () => {}; }
  const seen = new Map(dirs.map(([k, d]) => [k, readFolder(d)]));
  let pending = [];
  let lastSent = 0;
  const tick = async () => {
    for (const [kind, dir] of dirs) {
      const after = readFolder(dir);
      for (const c of changes(seen.get(kind), after, kind)) {
        // Each change also to the engine at once (his log: a question filed for him), whatever the keeper is told.
        try { onChange?.({ dir: kind, ...c }); } catch { /* the log never stops the watch */ }
        // Done tells its recipient directly. If that is the keeper, skip only this notification,
        // not the owner's log event or future changes to the same file.
        const facts = after.get(c.file);
        if (facts.receipt && facts.receipt !== seen.get(kind)?.get(c.file)?.receipt &&
            facts.notified.toLowerCase() === agent.toLowerCase()) continue;
        if (!pending.some((p) => p.dir === kind && p.file === c.file)) pending.push({ dir: kind, ...c });
      }
      if (after) seen.set(kind, after);
    }
    if (!pending.length || now() - lastSent < coalesceMs) return;
    const items = pending;
    pending = [];
    lastSent = now();
    const ok = await send(agent, wakeText(items)).catch(() => false);
    log(`questions watch: ${ok ? 'told' : 'could not tell'} ${agent} of ${items.length} file(s)`);
    if (!ok) pending = [...items, ...pending];
  };
  const timer = setInterval(() => { void tick(); }, pollMs);
  timer.unref?.();
  log(`questions watch: on (${dirs.map(([k]) => k).join(' + ')} -> ${agent})`);
  return () => clearInterval(timer);
}
