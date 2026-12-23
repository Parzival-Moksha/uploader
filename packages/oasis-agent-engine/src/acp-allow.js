// What an ACP agent (Gemini, Codex, Grok, Hermes) may do without a card: exactly what a Claude agent may (Anorak 7 Dec,
// after the Gemini cases: 12 cards in 13 turns for our own free tools and scripts, a Claude agent gets none of them).
//   - the free Oasis world tools (worldtools.js FREE_TOOLS, the list Claude gets in --allowedTools), by the tool's name
//     as the runtime titles it, and only for a request that carries no command;
//   - our own scripts as Claude's rules allow them (start-rules.js scriptRules, memory.js meAllowRules): `node "<me.mjs>" …`
//     and `node "<say.mjs>" …`, quoted or not, followed only by plain arguments. A chain, a pipe, a redirection, a
//     substitution, a variable or an escape anywhere in the line is a card, as `Bash(node "<p>":*)` is for Claude.
// Nothing else is ever answered here: every other request is the person's card.
import { scriptSpellings } from './shell-arg.js';
import fs from 'node:fs';
import path from 'node:path';
import { FREE_WORLD_TOOLS } from './worldproxy.js';

/** The world tool a request names, or null: 'Run mcp_oasis_x' (Gemini), 'mcp_oasis_x' (Hermes), 'mcp.oasis.x' (Codex), 'mcp__editor_oasis_<hex>__x'. */
export function worldToolOf(title) {
  const t = String(title || '').trim();
  const m = /^(?:Run )?mcp_oasis_([a-z0-9_]+)$/.exec(t) || /^mcp\.oasis\.([a-z0-9_]+)$/.exec(t) || /^mcp__editor_oasis_[0-9a-f]+__([a-z0-9_]+)$/.exec(t) || /^mcp__oasis__([a-z0-9_]+)$/.exec(t);
  return m ? m[1] : null;
}

// A command request is free only when it is exactly one command string plus keys known to be harmless (Anorak, 9 Dec): any
// other key (args, argv, env, stdin, shell, script, root, in, wd, a second command key ...) is words nobody checked. The
// list is what the runtimes really send: Gemini {CommandLine, WaitMsBeforeAsync, NotificationTimeoutSeconds, toolSummary},
// Codex / Hermes / Pi {command, description, cwd}. A folder key on it must name the agent's own folder (namesOtherFolder).
const COMMAND_KEYS = new Set(['commandline', 'command', 'cmd']);
const KNOWN_KEYS = new Set(['description', 'timeout', 'toolsummary', 'waitmsbeforeasync', 'notificationtimeoutseconds', 'cwd', 'workdir', 'working_directory', 'directory']);
export function plainCommandRequest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const keys = Object.keys(raw);
  const cmds = keys.filter((k) => COMMAND_KEYS.has(k.toLowerCase()));
  if (cmds.length !== 1 || typeof raw[cmds[0]] !== 'string') return false;
  return keys.every((k) => COMMAND_KEYS.has(k.toLowerCase()) || KNOWN_KEYS.has(k.toLowerCase()));
}

/** The shell command line a request carries (Gemini's CommandLine, a plain string command), or null. */
export function commandOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.CommandLine === 'string') return raw.CommandLine;
  if (typeof raw.command === 'string') return raw.command;
  if (typeof raw.cmd === 'string') return raw.cmd;
  return null;
}
// Keys a runtime might carry a command or code in (Hacker's 4: any of them on a 'world tool' request is a card).
const COMMANDISH = /^(commandline|command|commands|cmd|script|args|argv|code|patch|shell|exec|program)$/i;
const hasCommand = (raw) => !!raw && typeof raw === 'object' && Object.keys(raw).some((k) => COMMANDISH.test(k));
// A shell request that names its own folder runs there, not in the agent's (Hacker's 2, Merge Goat's NIT: Gemini's
// Cwd / dir_path, Codex's workdir): a folder key naming anything but the agent's own folder is a card.
const FOLDERISH = /(cwd|dir|folder|path|location|root|^wd$|^in$)/i;
function namesOtherFolder(raw, cwd) {
  const norm = (p) => String(p).replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase();
  return Object.entries(raw).some(([k, v]) => FOLDERISH.test(k) && v != null && v !== '' && (typeof v !== 'string' || !cwd || norm(v) !== norm(cwd)));
}
// say.mjs --file <path> reads any file he can read into another thread (Hacker's 3): a card, as any file option is.
const FILE_OPTION = /(^| )-{1,2}f(ile)?(=| |$)/i;

// One argument: a plain word, or a quoted string with nothing a shell (bash, PowerShell, cmd) would expand or end in it.
const PLAIN = /^[A-Za-z0-9_\-./:=+~]+$/;
const DOUBLE = /^"[^"`$%\r\n\\]*"$/;
// Single quotes quote nothing in cmd.exe ('a & b' runs b there): inside them none of its or PowerShell's specials either.
const SINGLE = /^'[^'\r\n&|<>^;%`$"()]*'$/;
/** The arguments after a script: words separated by single spaces or runs of spaces, each plain or simply quoted. */
export function plainArgs(rest) {
  let s = rest;
  while (s.length) {
    if (!/^ +/.test(s)) return false;
    s = s.replace(/^ +/, '');
    if (!s.length) return true;
    const m = /^("[^"]*"|'[^']*'|[^ "']+)/.exec(s);
    if (!m) return false;
    const tok = m[1];
    if (!(PLAIN.test(tok) || DOUBLE.test(tok) || SINGLE.test(tok))) return false;
    s = s.slice(tok.length);
  }
  return true;
}

/** Is this command line one of our scripts with plain arguments? scripts: absolute paths with forward slashes. */
export function scriptCommandAllowed(line, scripts) {
  // Printable ASCII only, the whole line: PowerShell takes typographic quotes (U+201C/D, U+2018/9) as quote marks, so
  // 'a<U+201D>; Get-Date; <U+201C>b' inside our double quotes would end the string there (Merge Goat's HOLD on bd4c66db).
  if (typeof line !== 'string' || !/^[ -~]+$/.test(line)) return false;
  for (const p of scripts) {
    if (!p) continue;
    for (const head of scriptSpellings(p).map((spelled) => `node ${spelled}`)) {
      if (line === head) return true;
      if (line.startsWith(head + ' ') && plainArgs(line.slice(head.length))) return true;
    }
  }
  return false;
}


// ── read-only commands (Anorak 9 Dec: a move must not make an agent ask more than it asked) ────────────────────────
// A Claude agent in default mode gets its read-only shell commands in its own folder without a card. An ACP runtime asked
// for every one (Hipster on Antigravity, Gemini Scout's three cards). The same here, and no more: ONE plain read-only
// command, every argument either a known option or a path that resolves inside the agent's own folder. When in doubt, a
// card. Version one is small on purpose (Anorak, 9 Dec): no PowerShell cmdlet and no git (status, diff, show and log run
// code the folder's .git/config can name: fsmonitor, diff.external, textconv, gpg.program) until someone shows how to
// run them with the repo's config ignored. No findstr either (Git Bash rewrites /v into V:/ and findstr then reads a file
// named by the pattern; rg and grep cover it). dir and type take bare names only (cmd reads dir ./s as dir . /s).
// Fewer free reads is fine; one read outside the folder is not.
const READ_WORDS = new Set(['ls', 'dir', 'cat', 'head', 'tail', 'wc', 'grep', 'rg', 'type']);
// Long options that only change what is printed. Anything else (rg --pre, --hostname-bin, --search-zip, --ignore-file,
// --glob; grep --file, --include; every --exec; anything that follows a link: -L, -R, --follow) is a card.
const SAFE_LONG = new Set(['--line-number', '--ignore-case', '--count', '--files-with-matches', '--no-heading', '--heading', '--word-regexp',
  '--fixed-strings', '--smart-case', '--max-count', '--context', '--after-context', '--before-context', '--color', '--no-color',
  '--invert-match', '--lines', '--bytes']);
// Short options: a fixed list per word, letters in one cluster (-rn). Options that take a value (-A 3, -n 20) stand alone or
// carry digits (-A3, -n20); the value is then an ordinary argument. No -L, -R, -z, -f, -P, -E: a link, a program, a file list.
const SHORT_OK = { ls: 'lah1', cat: 'n', head: 'nc', tail: 'nc', wc: 'lwc', grep: 'nilcwvF', rg: 'nilcwvFS', dir: '', type: '' };
const SHORT_VALUE = { grep: 'ABC', rg: 'ABC', head: 'nc', tail: 'nc' };
const CMD_WORDS = new Set(['dir', 'type']);
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
const inside = (full, base) => { const f = full.toLowerCase(); const b = base.toLowerCase(); return f === b || f.startsWith(b + path.sep.toLowerCase()); };
/** Is this one argument a path that stays in the folder? No drive, stream, provider, network, device, root or parent forms. */
function pathInside(arg, cwd) {
  if (arg === '') return true;
  // Windows opens a name other than the spelling (PowerShell and cmd read [a-z] as a wildcard, drop a trailing dot or space,
  // expand braces and backticks), so a path is made of letters, digits, underscore, hyphen, dot and forward slash only
  // (Anorak, 9 Dec): the spelling is then the name, and a ':' '\' '~' '[' '{' ' ' ',' '`' ... is a card.
  if (!/^[A-Za-z0-9_\-./]+$/.test(arg)) return false;
  if (arg.startsWith('/')) return false;
  const parts = arg.split('/').filter((seg) => seg !== '' && seg !== '.');
  if (parts.some((seg) => seg === '..' || DEVICE.test(seg) || /\.$/.test(seg))) return false;
  const base = path.resolve(cwd);
  // Walk it part by part from the folder: a part that exists and is a link (a symlink or a junction) is a card, whatever
  // the rest is; a part that does not exist ends the walk (the rule above leaves it no second spelling).
  let at = base;
  for (const seg of parts) {
    at = path.join(at, seg);
    let st = null;
    try { st = fs.lstatSync(at); } catch (e) { if (e && e.code === 'ENOENT') break; return false; }
    if (st.isSymbolicLink()) return false;
  }
  const full = path.resolve(base, ...parts);
  if (!inside(full, base)) return false;
  try { // belt and braces: where it exists, it really is inside
    if (fs.existsSync(full) && !inside(fs.realpathSync(full), fs.realpathSync(base))) return false;
  } catch { return false; }
  return true;
}
const unquote = (t) => (t.length >= 2 && ((t[0] === '"' && t.endsWith('"')) || (t[0] === "'" && t.endsWith("'"))) ? t.slice(1, -1) : t);
/** Is this line one read-only command in the agent's own folder? Printable ASCII, plain tokens, no shadowing file. */
export function readOnlyCommandAllowed(line, cwd) {
  if (typeof line !== 'string' || !cwd || line.trim() !== line || !/^[ -~]+$/.test(line)) return false;
  const m = /^([A-Za-z][A-Za-z0-9-]*)( .*)?$/.exec(line);
  if (!m) return false;
  const word = m[1].toLowerCase();
  const rest = m[2] || '';
  if (!READ_WORDS.has(word)) return false;
  // No globs in version one (a glob expands through a link, and into a file named like an option): the shell never sees * or ?.
  if (/[*?]/.test(rest)) return false;
  if (rest && !plainArgs(rest)) return false;
  const toks = rest.match(/"[^"]*"|'[^']*'|[^ "']+/g) || [];
  // cmd.exe does not treat single quotes as quotes: it hands the words inside to the program one by one (rg 'a --pre=x b' ran
  // the program; Anorak, 9 Dec). A single-quoted word holds nothing but the plain alphabet, no space; a word with spaces is
  // double-quoted (all three shells keep it whole), and in either quote it never starts with a hyphen or holds a space
  // followed by one (an option hidden in text).
  for (const t of toks) {
    const q = t[0] === "'" || t[0] === '"' ? t[0] : '';
    if (!q) continue;
    const inner = t.slice(1, -1);
    if (q === "'" && !/^[A-Za-z0-9_./][A-Za-z0-9_\-./]*$/.test(inner)) return false;
    if (inner.startsWith('-') || / -/.test(inner)) return false;
  }
  const args = toks.map(unquote);
  const quoted = toks.map((t) => (t[0] === '"' || t[0] === "'" ? t[0] : ''));
  const ok = SHORT_OK[word] || '';
  const takes = SHORT_VALUE[word] || '';
  // grep and rg: the first plain argument is the pattern (text, may hold spaces), not a path; every other one is a path.
  let patternTaken = !(word === 'grep' || word === 'rg');
  let expectNum = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (expectNum) { if (!/^[0-9]+$/.test(a)) return false; expectNum = false; continue; }
    if ((word === 'dir' || word === 'type') && a.startsWith('-')) return false; // cmd builtins take no options at all (dir --color=./s/b ran dir . /s /b)
    if (a.startsWith('--')) { if (a.includes('=') || !SAFE_LONG.has(a)) return false; continue; } // bare words from the print-only list: no value after an equals sign
    if ((word === 'head' || word === 'tail') && /^-[0-9]+$/.test(a)) continue; // the old form: tail -50
    const num = /^-([A-Za-z])([0-9]+)$/.exec(a);
    if (num) { if (!takes.includes(num[1])) return false; continue; }
    if (/^-[A-Za-z]$/.test(a) && takes.includes(a[1])) { expectNum = true; continue; }
    if (/^-[A-Za-z0-9]+$/.test(a)) { if (![...a.slice(1)].every((c) => ok.includes(c))) return false; continue; }
    if (a.startsWith('-')) return false; // an option in a form not listed
    // cmd.exe reads a slash inside a word as a switch (dir ./s is dir . /s): dir and type take bare names in the folder only.
    if (CMD_WORDS.has(word) && a.includes('/')) return false;
    if (!patternTaken) {
      // A pattern is plain text: letters, digits, space, _ . - only (no regex specials, nothing to glob or brace-expand, nothing
      // cmd can split into an option), double-quoted when it holds a space. A regex search is a card in version one.
      if (!/^[A-Za-z0-9_.][A-Za-z0-9 _.-]*$/.test(a) || (a.includes(' ') && quoted[i] !== '"')) return false;
      patternTaken = true;
      continue;
    }
    if (!pathInside(a, cwd)) return false;
  }
  if (expectNum) return false;
  try { if (fs.readdirSync(cwd).some((f) => f.toLowerCase().startsWith(word + '.'))) return false; } catch { return false; }
  return true;
}

/**
 * Does the engine answer this ACP permission request itself? toolCall: the request's toolCall ({ title, rawInput, kind }).
 * scripts: [me.mjs, say.mjs] as absolute forward-slash paths.
 */
// cmd.exe runs node.bat (node.cmd, ...) from the current folder before the real node (Merge Goat's NIT on bd4c66db):
// a folder that holds one gets the card. An unreadable folder counts as holding one.
// Any node.<anything>: PATHEXT and file associations vary by machine (Hacker, 7 Dec: .py, .pyw, .cpl run here too).
const NODE_SHADOW = /^node\./i;
export function nodeShadowed(cwd) {
  if (!cwd) return false;
  try { return fs.readdirSync(cwd).some((f) => NODE_SHADOW.test(f)); } catch { return true; }
}

/**
 * The free world tools' argument names, from the Oasis's own tools list (Hacker's 4: a world tool passes only with the
 * keys its schema has). Map tool -> Set(keys), or null when the list can't be read (then world tools get their card).
 */
export async function listWorldToolKeys(url, headers = {}) {
  const h = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers };
  const post = async (body, sid) => {
    const r = await fetch(url, { method: 'POST', headers: { ...h, ...(sid ? { 'mcp-session-id': sid } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    const t = await r.text();
    const data = t.trim().startsWith('{') ? t : (t.split('\n').filter((l) => l.startsWith('data: ')).pop() || '').slice(6);
    return { m: data ? JSON.parse(data) : null, sid: r.headers.get('mcp-session-id') || sid };
  };
  const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'oasis-engine-acp-allow', version: '1' } } });
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, init.sid).catch(() => {});
  const list = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, init.sid);
  const tools = list.m?.result?.tools;
  if (!Array.isArray(tools)) return null;
  const out = new Map();
  for (const t of tools) if (typeof t?.name === 'string') out.set(t.name, new Set(Object.keys(t.inputSchema?.properties || {})));
  return out.size ? out : null;
}
// Keys a runtime adds of its own to a tool call's input (Gemini: toolSummary).
const RUNTIME_KEYS = new Set(['toolSummary']);
const keysFit = (raw, keys) => !!keys && (!raw || typeof raw !== 'object' || Object.keys(raw).every((k) => keys.has(k) || RUNTIME_KEYS.has(k)));

/**
 * keysFor: Map tool -> Set(keys) from listWorldToolKeys; without it no world tool is answered here.
 * openWorld: Strict permissions are off, so every tool of the Oasis's own server is answered, not only the free ones.
 * @param {{ title?: string, rawInput?: any, kind?: string }} toolCall
 * @param {string[]} scripts
 * @param {string} [cwd]
 * @param {Map<string, Set<string>> | null} [keysFor]
 */
export function acpAutoAllow(toolCall, scripts, cwd = '', keysFor = null, openWorld = false, readOnlyOk = true) {
  const tc = toolCall || {};
  const raw = tc.rawInput;
  const tool = worldToolOf(tc.title);
  if (tool && !hasCommand(raw) && tc.kind !== 'execute') return (openWorld || FREE_WORLD_TOOLS.has(tool)) && keysFit(raw, keysFor?.get(tool)) ? { why: `world tool ${tool}` } : null;
  const line = commandOf(raw);
  if (line != null && !plainCommandRequest(raw)) return null; // a command with anything beside it nobody checked is the person's card
  if (line != null && scriptCommandAllowed(line.trim() === line ? line : '', scripts) && !FILE_OPTION.test(line.replace(/["']/g, '')) && !namesOtherFolder(raw, cwd) && !nodeShadowed(cwd)) return { why: 'our own script' };
  if (readOnlyOk && line != null && readOnlyCommandAllowed(line, cwd) && !namesOtherFolder(raw, cwd)) return { why: 'a read-only command in its own folder' };
  return null;
}
