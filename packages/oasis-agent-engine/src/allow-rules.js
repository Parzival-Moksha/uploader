// ░▒▓ ALLOW RULES — what an allowed-only villager may do, judged by the engine itself ▓▒░
// Anorak, 2 Dec 00:15: the summoned Tyler must run without a permission card on a stranger's machine, and narrowly.
// Tyler's list (packages/tyler-studio/allow.json) has anchored regexes for its three commands and globs for the files
// it reads and writes; Claude Code's own allow rules have no regexes, so the engine judges a can_use_tool request of an
// allowedOnly agent itself: allowed at once when it matches, else refused with one plain line (agent.js).
//   { commands: [regex], read: [glob], write: [glob], tools: [name] }
// Globs: '/' separators, '*' within one folder, '**' across folders; matched case-insensitively on Windows, after the
// path is made absolute against the agent's cwd and normalised (a '..' that climbs out can't match a pattern under it).
import fs from 'node:fs';
import path from 'node:path';

const MAX = 60;
const WIN = process.platform === 'win32';

/** Keep only well-formed rules; regexes that do not compile are dropped. -> rules or null. */
export function cleanAllowRules(r) {
  if (!r || typeof r !== 'object') return null;
  const strings = (a) => (Array.isArray(a) ? a.filter((s) => typeof s === 'string' && s.trim() && s.length <= 600).map((s) => s.trim()).slice(0, MAX) : []);
  const commands = strings(r.commands).filter((s) => /^\^/.test(s) && /\$$/.test(s) && commandRegex(s) !== null);
  // ask: tools (name globs, '*' = any characters) that go to a card for the person instead of running or being refused
  // (Anorak 2 Dec 00:18; Tyler's Upload station: the Claude in Chrome tools). Either [glob] or { tools: [glob], say }.
  const askIn = Array.isArray(r.ask) ? { tools: r.ask } : r.ask && typeof r.ask === 'object' ? r.ask : null;
  const ask = askIn ? { tools: strings(askIn.tools), say: typeof askIn.say === 'string' ? askIn.say.trim().slice(0, 300) : null } : null;
  // tools: names, or { tool, ids } with an anchored id regex that compiles (else the entry is dropped).
  const tools = (Array.isArray(r.tools) ? r.tools : []).filter((t) => (typeof t === 'string' && t.trim()) || (t && typeof t.tool === 'string' && typeof t.ids === 'string' && /^\^/.test(t.ids) && /\$$/.test(t.ids) && commandRegex(t.ids))).map((t) => (typeof t === 'string' ? t.trim() : { tool: t.tool, ids: t.ids })).slice(0, MAX);
  // readUnder / writeUnder: folders, compared as real paths (insideReal); write folders can also be read.
  const out = { commands, read: strings(r.read), write: strings(r.write), readUnder: strings(r.readUnder), writeUnder: strings(r.writeUnder), tools, ...(ask && ask.tools.length ? { ask } : {}) };
  return out.commands.length || out.read.length || out.write.length || out.readUnder.length || out.writeUnder.length || out.tools.length || out.ask ? out : null;
}

const norm = (p) => p.replace(/\\/g, '/');

/** A glob as an anchored regex. */
export function globRegex(glob) {
  let re = '';
  const g = norm(glob);
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') { re += '.*'; i++; if (g[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, WIN ? 'i' : '');
}

/** An absolute, normalised path ('/' separators) of a file an agent names, against its cwd. */
export function absPath(file, cwd) {
  return norm(path.resolve(cwd || '.', String(file || '')));
}

/** The real path of the nearest existing part of p, with the rest (not yet there) put back. */
function realish(p) {
  let at = p;
  const rest = [];
  for (;;) {
    try { return path.join(fs.realpathSync(at), ...rest.reverse()); } catch { /* not there yet */ }
    const up = path.dirname(at);
    if (up === at) return p;
    rest.push(path.basename(at));
    at = up;
  }
}

/** Is file (absolute or against cwd) really inside root? Links are followed; a root that doesn't exist holds nothing. */
export function insideReal(root, file, cwd) {
  let rootReal;
  try { rootReal = fs.realpathSync(path.resolve(cwd || '.', root)); } catch { return false; }
  const target = realish(path.resolve(cwd || '.', String(file || '')));
  const norm = (x) => (WIN ? x.toLowerCase() : x);
  const rel = path.relative(norm(rootReal), norm(target));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** A Glob / Grep pattern that stays where it is pointed: no '..', not absolute, no drive. */
function safeSearchPattern(pattern, toolName) {
  if (pattern === undefined || pattern === null) return true;
  const p = String(pattern).replace(/\\/g, '/');
  if (toolName === 'Grep') return true; // Grep's pattern is a regex over contents; its path is judged above
  // No '..' anywhere (Merge Goat's LOW on 9a5077a2: a brace form like {..,x}/* climbs without a '/..' segment).
  return !p.includes('..') && !p.startsWith('/') && !/^[a-z]:/i.test(p);
}

/**
 * The folders a Claude Code Read rule names: 'Read(//c/x/y/**)' or 'Read(C:/x/y/**)' -> 'C:/x/y'; anything else
 * (a bare Read, a pattern inside a folder name, one file) names no folder here. -> [folder].
 */
export function readRuleFolders(allowedTools = []) {
  const out = [];
  for (const r of Array.isArray(allowedTools) ? allowedTools : []) {
    const m = /^Read\((.+)\/\*\*\)$/.exec(String(r).trim());
    if (!m) continue;
    let p = m[1];
    const drive = /^\/\/([a-z])\/(.*)$/i.exec(p);
    if (drive) p = `${drive[1].toUpperCase()}:/${drive[2]}`;
    if (!/^([A-Za-z]:\/|\/)/.test(p) || /[*?{}[\]]/.test(p) || p.split('/').includes('..')) continue;
    out.push(p);
  }
  return out;
}

/**
 * SendUserFile for an agent kept to its list (the Daily Pill agent, Anorak 6 Dec: 'that's your job, to put the video in
 * this thread', the owner at 13:46): every file it sends must really lie inside a folder it may read, by its Read(...)
 * rules or its engine rules (readUnder, and read globs). The file goes to his thread only. -> true / false.
 */
export function sendFilesAllowed(rules, allowedTools, input, cwd) {
  const files = Array.isArray(input?.files) ? input.files : typeof input?.file_path === 'string' ? [input.file_path] : [];
  if (!files.length || files.some((f) => typeof f !== 'string' || !f.trim())) return false;
  const folders = [...readRuleFolders(allowedTools), ...(rules?.readUnder || []), ...(rules?.writeUnder || [])];
  return files.every((f) => folders.some((root) => insideReal(root, f, cwd)) || (rules?.read || []).some((g) => globRegex(g).test(absPath(f, cwd))));
}

const FILE_READ = new Set(['Read', 'Glob', 'Grep', 'NotebookRead']);
const FILE_WRITE = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

/**
 * Does this call match the rules? toolName and input as Claude Code sends them in can_use_tool; cwd the agent's.
 * -> true / false.
 */
export function allowedByRules(rules, toolName, input, cwd) {
  if (!rules) return false;
  const i = input || {};
  if (toolName === 'Bash' || toolName === 'PowerShell') {
    // The whole command, as typed: no part of it is resolved or stripped here (Merge Goat's HIGH on 288df416: the shell
    // expands a cd target before cd runs, so resolving it let 'cd "$(cmd)/.." && <job>' through). A leading cd into its
    // own folder is allowed only where the rules spell it out literally (Tyler's allow.json, Summoner's fe1adb28).
    const cmd = String(i.command || '').trim();
    return rules.commands.some((r) => commandRegex(r)?.test(cmd) === true);
  }
  const file = i.file_path || i.notebook_path || i.path || null;
  // Folders (Anorak 2 Dec 03:44: paths resolved and compared as paths, no patterns, no '..', no links out): a path is in
  // when its real location is inside a listed folder's real location.
  const under = (roots, p) => roots.some((root) => insideReal(root, p, cwd));
  if (FILE_WRITE.has(toolName)) return !!file && (under(rules.writeUnder || [], file) || rules.write.some((g) => globRegex(g).test(absPath(file, cwd))));
  if (FILE_READ.has(toolName)) {
    // Glob / Grep search a folder (path, else the cwd) by a pattern: the pattern must not climb or be absolute.
    if ((toolName === 'Glob' || toolName === 'Grep') && !safeSearchPattern(i.pattern, toolName)) return false;
    const target = file || ((toolName === 'Glob' || toolName === 'Grep') ? cwd : null);
    if (!target) return false;
    if (under([...(rules.readUnder || []), ...(rules.writeUnder || [])], target)) return true;
    const p = absPath(target, cwd);
    return rules.read.some((g) => globRegex(g).test(p)) || rules.write.some((g) => globRegex(g).test(p));
  }
  // Tools by name: 'place_media' matches the Oasis's own server under either prefix (mcp__oasis__, mcp__plugin_oasis_oasis__),
  // never another server's tool of the same name. A rule { tool, ids } passes a call only with no object id, or one
  // matching ids (idAsk sends the rest to a card).
  return rules.tools.some((t) => {
    const rule = toolRule(t);
    if (!rule || !isOasisTool(toolName, rule.tool)) return false;
    return !rule.ids || objectIdsOf(i).every((id) => rule.ids.test(id));
  });
}

/** The rules in a few plain lines, for the agent when a call was refused. */
export function rulesText(rules) {
  if (!rules) return 'none';
  const parts = [];
  if (rules.commands.length) parts.push(`You may run (each command alone, exactly in one of these forms, from your own folder): ${rules.commands.join(' | ')}`);
  const writes = [...(rules.writeUnder || []), ...rules.write];
  const reads = [...(rules.readUnder || []), ...rules.read];
  if (writes.length) parts.push(`write under: ${writes.join(', ')}`);
  if (reads.length) parts.push(`read under: ${reads.join(', ')}`);
  if (rules.tools.length) parts.push(`these world tools: ${rules.tools.map((t) => (typeof t === 'string' ? t : `${t.tool} (only ids ${t.ids})`)).join(', ')}`);
  return parts.join('; ');
}

const isOasisTool = (toolName, name) => toolName === `mcp__oasis__${name}` || toolName === `mcp__plugin_oasis_oasis__${name}`;
/** Fields a world call may name its object by (place_media / create_spatial_web_object: id; modify_object / remove_object: objectId || id). */
const ID_FIELDS = ['id', 'objectId', 'object_id', 'objectID'];
/**
 * EVERY object id a world call carries (Merge Goat on ea6b7feb: the tools read objectId before id, so judging only
 * one let { id: 'studio-result-text', objectId: 'studio-make' } remove studio-make with no card). All must match.
 * Anything that isn't a string counts as an id that matches nothing.
 */
export const objectIdsOf = (input) => ID_FIELDS.filter((f) => input?.[f] !== undefined && input?.[f] !== null && input?.[f] !== '').map((f) => (typeof input[f] === 'string' ? input[f] : `\u0000${typeof input[f]}`));
/** A tool rule: a name, or { tool, ids: anchored regex } (Debugger, 2 Dec: fixed ids replace whatever has them). */
function toolRule(t) {
  if (typeof t === 'string') return { tool: t, ids: null };
  if (!t || typeof t.tool !== 'string') return null;
  return { tool: t.tool, ids: typeof t.ids === 'string' ? commandRegex(t.ids) : null };
}

/**
 * A world call on an object the rules don't name (Debugger, 2 Dec 01:0x: an id replaces whatever object has it, a
 * station or the Make Video button included): it goes to a card for the person, one call at a time. -> the id, or null.
 */
export function idAsk(rules, toolName, input) {
  const ids = objectIdsOf(input || {});
  if (!rules || !ids.length) return null;
  const hit = rules.tools.map(toolRule).find((r) => r && r.ids && isOasisTool(toolName, r.tool));
  if (!hit) return null;
  const bad = ids.filter((id) => !hit.ids.test(id));
  // The card names every id the call carries that isn't one of its own, so the person sees what would really change.
  return bad.length ? bad.map((id) => id.replace(/\u0000/g, '(not text) ')).join('" and "') : null;
}

/**
 * A command rule as a regex that matches the WHOLE command: its ^ and $ are taken off and the rest is wrapped as
 * ^(?:…)$ (Merge Goat on e73eaae5: '^a|.*$' looks anchored, but its '.*$' alternative let 'rm -rf /' through).
 * null when it does not compile.
 */
export function commandRegex(rule) {
  const body = String(rule).replace(/^\^/, '').replace(/\$$/, '');
  try { return new RegExp(`^(?:${body})$`); } catch { return null; }
}

/** Regex-escape a literal string. */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Does this tool go to a card for the person (the rules' ask list)? Tool-name globs: '*' matches any characters. */
export function askByRules(rules, toolName) {
  if (!rules?.ask?.tools?.length) return false;
  const name = String(toolName || '');
  return rules.ask.tools.some((g) => new RegExp(`^${g.split('*').map(escapeRe).join('.*')}$`).test(name));
}
