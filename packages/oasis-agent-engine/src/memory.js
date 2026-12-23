// ░▒▓ PROJECT MEMORY — one memory per working folder, for every runtime ▓▒░
// The owner, 2 Dec 06:44: Codex and Grok villagers "will need to be part of the exocortex": they read and write the
// same memory as the Claude villagers. Anorak 06:46-06:47: ONE memory per folder, the one Claude Code already keeps
// (<main Claude folder>/projects/<folder key>/memory, MEMORY.md its index, one fact per file; every account's projects
// folder is a link to the main one, accounts.js linkProjects), no permission question for it, no clobbered index, and
// never a key or a token in it.
// Everything here works on files only: no engine, no network (a sandboxed runtime can still keep a fact).
import { scriptSpellings } from './shell-arg.js';
import fs from 'node:fs';
import path from 'node:path';
import { mainProjectsDir } from './accounts.js';

/** Claude Code's key for a working folder: every character that is not a letter or digit becomes '-' (C:\af_oasis -> C--af-oasis). */
export function projectKey(cwd) {
  return path.resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-');
}

/** The memory folder of a working folder. */
export function memoryDirFor(cwd, env = process.env) {
  return path.join(mainProjectsDir(env), projectKey(cwd), 'memory');
}

// The key patterns of the transfer and push scans (scripts/village-transfer.mjs SECRET_PATTERNS, kept in step by hand).
const SECRET_PATTERNS = [
  /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{20,}/,
  /(?<![A-Za-z0-9-])sk-(?:proj-)?[A-Za-z0-9_-]{20,}/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\b\d{8,10}:[A-Za-z0-9_-]{30,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  /((?:api[_-]?key|access[_-]?key|secret|token|password|passwd|pwd|authorization|auth[_-]?token|bearer)[A-Za-z_-]*[\\"']*\s*[:=]\s*[\\"']*)([A-Za-z0-9_\-+/=.]{20,})/i,
];

/** Does this text hold something shaped like a key or a token? */
export function looksSecret(text) {
  return SECRET_PATTERNS.some((re) => re.test(String(text || '')));
}

/** A file name for a fact: lower-case words joined by '_' (as the memory's own files are named). */
export function factSlug(title) {
  const s = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  return s || 'fact';
}

function withLock(lockFile, fn) {
  const until = Date.now() + 10_000;
  for (;;) {
    try {
      const fd = fs.openSync(lockFile, 'wx');
      try { return fn(); } finally { fs.closeSync(fd); fs.rmSync(lockFile, { force: true }); }
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // A lock older than 30 s was left by a process that died: take it.
      try { if (Date.now() - fs.statSync(lockFile).mtimeMs > 30_000) fs.rmSync(lockFile, { force: true }); } catch { /* gone */ }
      if (Date.now() > until) throw new Error('the memory index is busy (another agent is writing it); try again in a moment');
      const t = Date.now() + 50; while (Date.now() < t) { /* short wait */ }
    }
  }
}

/**
 * Keep one NEW fact: its file and one index line in MEMORY.md, under a lock,
 * never replacing a file and never rewriting the index (one appended line). -> { file, updated: false }. Refuses keys and tokens.
 */
export function remember({ dir, title, hook, body, type = 'project', by = null }) {
  // One line each (Merge Goat's LOW on 4db0f976: a line break in the title planted a fake index entry).
  const t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const h = String(hook || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  const b = String(body || '').trim();
  if (!t || !h) throw new Error('remember needs a title and a one-line hook');
  if (looksSecret(`${t}\n${h}\n${b}`)) throw new Error("that looks like a key or a token: keys and tokens never go into memory (keep where to find it, not the key)");
  fs.mkdirSync(dir, { recursive: true });
  const slug = factSlug(t);
  const file = `${slug}.md`;
  const factPath = path.join(dir, file);
  const safeType = ['user', 'feedback', 'project', 'reference'].includes(type) ? type : 'project';
  const text = `---\nname: ${slug.replace(/_/g, '-')}\ndescription: ${h}\nmetadata:\n  type: ${safeType}\n---\n\n${b || h}${by ? `\n\n(Kept by ${by}.)` : ''}\n`;
  return withLock(path.join(dir, 'MEMORY.md.lock'), () => {
    // THE RULE (Anorak 3 Dec 07:20, Merge Goat on cc959b5c: a fact titled 'Memory' became memory.md, which on Windows
    // IS the index MEMORY.md, and wiped it): a fact file is only ever NEW. Its name may not equal the index's or any
    // file already in the folder, compared case-blind; nothing is replaced, so no one's fact (the owner's included)
    // is overwritten. And the index is never rewritten: it is read again and one line is appended, or nothing.
    const taken = new Set(['memory.md', ...fs.readdirSync(dir).map((n) => n.toLowerCase())]);
    if (taken.has(file.toLowerCase())) {
      throw new Error(file.toLowerCase() === 'memory.md'
        ? `a fact titled "${t}" would overwrite the index (MEMORY.md); choose another title`
        : `a fact named ${file} is already kept here; choose another title (a fact is never replaced)`);
    }
    fs.writeFileSync(factPath, text, { flag: 'wx' });
    const indexPath = path.join(dir, 'MEMORY.md');
    let index = '';
    try { index = fs.readFileSync(indexPath, 'utf8'); } catch { /* a new memory */ }
    // Brackets and parentheses escaped, so the title or hook can't open a link of its own in the index.
    const esc = (x) => x.replace(/([[\]()])/g, '\\$1');
    const line = `- [${esc(t)}](${file}) - ${esc(h)}`;
    fs.appendFileSync(indexPath, `${index && !index.endsWith('\n') ? '\n' : ''}${line}\n`);
    return { file: factPath, updated: false };
  });
}

/**
 * The lines every runtime gets in its who-you-are note. A KEPT agent (its allowed list only, no shell: the summoned Tyler)
 * reads its index with its Read tool (agent.js judgedRules lets it) and is told nothing its list refuses: no me.mjs, no
 * fact writing (Anorak 8 Dec, Hustler's ninth: a 'cat MEMORY.md' refused at his first turn).
 */
export function memoryNote(dir, meScript, { kept = false } = {}) {
  if (kept) return `Your memory: ${dir}. Read its MEMORY.md (the index) at your start with your Read tool, never a shell command; you keep no facts there yourself.`;
  return `Your memory: ${dir} (this folder's, shared by every agent working here, whatever its runtime). Read its MEMORY.md (the index) at your start, if it is there: a folder where no agent has kept a fact yet has none (the first remember below makes it). To keep a fact, prefer: node "${meScript}" remember "<title>" "<one-line hook>" --fact "<the fact, a few sentences>"; it adds the index line safely (the same quoted form works in bash and PowerShell). Writing a fact file yourself (Write or Edit) asks the owner in default mode, so use me.mjs remember; if you do write one, add only its own line to MEMORY.md after reading it again; never rewrite the index. Never put a key or a token in memory (where to find it is fine).`;
}

/**
 * Claude Code allow rules for one folder, as its CLI reads an absolute path (tested 2 Dec on Windows: only
 * Edit(//c/Users/…) matched, not //C:/… or //Users/…; Edit rules cover Write too, Write(…) rules are ignored for files):
 * '//' + the path with '/' separators, a Windows drive as its lower-case letter without the colon.
 */
export function folderRulePath(dir, platform = process.platform) {
  const abs = path.resolve(dir).split(path.sep).join('/').split('\\').join('/');
  if (platform === 'win32') { const m = /^([a-zA-Z]):\/(.*)$/.exec(abs); return m ? `//${m[1].toLowerCase()}/${m[2]}` : `//${abs.replace(/^\/+/, '')}`; }
  return `//${abs.replace(/^\/+/, '')}`;
}

/**
 * The one way an agent keeps a fact with no card, in any mode (tested live 3 Dec 07:1x): Claude Code treats every file
 * under a .claude* folder as sensitive, so Write/Edit there ask in default mode whatever the allow rules or --add-dir
 * say; a Bash rule for 'me.mjs remember' (files only, the index under a lock, keys refused) passes. Both spellings an
 * agent may type: the path quoted (as memoryNote tells it) and bare. Its arguments are checked like any command (a chain
 * or a substitution still asks).
 */
export function rememberAllowRules(meScript) {
  const p = String(meScript || '').split('\\').join('/');
  if (!p) return [];
  return scriptSpellings(p).flatMap((spelled) => shellRules(`node ${spelled} remember`));
}

/**
 * One command prefix for both shells Claude Code may use (Hustler's 0.7.8 release test, 7 Dec: on Windows a newcomer's
 * first agent ran me.mjs through its PowerShell tool and sat 309 s on a card, since only Bash rules existed). Claude
 * Code's own docs (code.claude.com/docs/en/permissions, PowerShell): 'PowerShell permission rules use the same shape as
 * Bash rules'; it parses the PowerShell AST and checks each command of a compound one on its own (|, ;, and && / || on
 * PowerShell 7+), so this allows nothing wider than the Bash rule: a second command chained after it still asks.
 * PowerShell takes the documented 'prefix *' form; Bash keeps its ':*', which the docs call equivalent.
 */
export function shellRules(prefix) {
  return [`Bash(${prefix}:*)`, `PowerShell(${prefix} *)`];
}

/**
 * Every verb of the agent's own me.mjs, with no card in any mode (Hustler's 0.7.8 gate, 5 Dec 15:47: a fresh agent's
 * FIRST act, 'me.mjs card' as its note tells it, waited on a permission card in the default mode; a newcomer meets a
 * question about the Oasis's own script before anything else). Each verb touches only the agent itself (its card, its
 * pictures, its home, its memory, its own compaction) or walks it to the owner with what he asked for; the owner's rule
 * (1 Dec): no confirmation prompts by default. Both spellings, like rememberAllowRules; a chain or a substitution in the
 * same command still asks (Claude Code checks each part).
 */
export function meAllowRules(meScript) {
  const p = String(meScript || '').split('\\').join('/');
  if (!p) return [];
  return scriptSpellings(p).flatMap((spelled) => shellRules(`node ${spelled}`));
}

/** Read and write a memory folder without being asked (the engine's own spawn arguments; never the owner's files). */
export function memoryAllowRules(dir, platform = process.platform) {
  const p = folderRulePath(dir, platform);
  return [`Read(${p}/**)`, `Edit(${p}/**)`];
}

/**
 * What a Codex, Grok or Hermes agent is handed with the FIRST message of each session (Anorak 3 Dec 11:45: told to read
 * its memory index, one Codex session in four did; Claude Code loads the index by itself and keeps only the pointer):
 * the folder's memory index (its lines only, not the fact files) and the Oasis-today page as it stands, about 4,000
 * tokens together at most, saying where the full files are. One engine note ('[Oasis memory: …]', no ']' inside, so the
 * thread hides it). null when there is nothing to hand in.
 */
export function handInNote({ memoryDir, todayFile, capChars = 15_000 } = {}) {
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  const flat = (t) => String(t).replace(/\[/g, '(').replace(/\]/g, ')');
  const index = memoryDir ? read(path.join(memoryDir, 'MEMORY.md')).split(/\r?\n/).filter((l) => /^\s*-\s/.test(l)).join('\n') : '';
  const today = todayFile ? read(todayFile).trim() : '';
  if (!index && !today) return null;
  const cut = (t, n, where) => (t.length > n ? `${t.slice(0, n)}\n(… cut here: the rest is in ${where})` : t);
  const half = Math.floor(capChars / 2);
  const indexPart = index ? cut(index, today ? Math.max(half, capChars - today.length) : capChars, path.join(memoryDir, 'MEMORY.md')) : '';
  const todayPart = today ? cut(today, Math.max(1000, capChars - indexPart.length), todayFile) : '';
  const head = `Oasis memory: handed in once, at the start of this session. ${index ? `Your folder's memory index (full: ${path.join(memoryDir, 'MEMORY.md')}; each line names a fact file in ${memoryDir}: read the file when its line matters)` : ''}${index && today ? ', and ' : ''}${today ? `the Oasis-today page (full: ${todayFile}): who is here, how we talk, his standing words, where the Oasis stands` : ''}.`;
  return `[${flat(`${head}${index ? `\n\nMEMORY INDEX\n${indexPart}` : ''}${today ? `\n\nOASIS TODAY\n${todayPart}` : ''}`)}]`;
}
