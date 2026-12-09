// What an ACP agent (Gemini, Codex, Grok, Hermes) may do without a card: exactly what a Claude agent may (Anorak 7 Dec,
// after the Gemini cases: 12 cards in 13 turns for our own free tools and scripts, a Claude agent gets none of them).
//   - the free Oasis world tools (worldtools.js FREE_TOOLS, the list Claude gets in --allowedTools), by the tool's name
//     as the runtime titles it, and only for a request that carries no command;
//   - our own scripts as Claude's rules allow them (start-rules.js scriptRules, memory.js meAllowRules): `node "<me.mjs>" …`
//     and `node "<say.mjs>" …`, quoted or not, followed only by plain arguments. A chain, a pipe, a redirection, a
//     substitution, a variable or an escape anywhere in the line is a card, as `Bash(node "<p>":*)` is for Claude.
// Nothing else is ever answered here: every other request is the person's card.
import fs from 'node:fs';
import { FREE_WORLD_TOOLS } from './worldproxy.js';

/** The world tool a request names, or null: 'Run mcp_oasis_x' (Gemini), 'mcp_oasis_x' (Hermes), 'mcp.oasis.x' (Codex), 'mcp__editor_oasis_<hex>__x'. */
export function worldToolOf(title) {
  const t = String(title || '').trim();
  const m = /^(?:Run )?mcp_oasis_([a-z0-9_]+)$/.exec(t) || /^mcp\.oasis\.([a-z0-9_]+)$/.exec(t) || /^mcp__editor_oasis_[0-9a-f]+__([a-z0-9_]+)$/.exec(t) || /^mcp__oasis__([a-z0-9_]+)$/.exec(t);
  return m ? m[1] : null;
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
const FOLDERISH = /(cwd|dir|folder|path|location)/i;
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
    for (const head of [`node "${p}"`, `node ${p}`]) {
      if (line === head) return true;
      if (line.startsWith(head + ' ') && plainArgs(line.slice(head.length))) return true;
    }
  }
  return false;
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
  for (const t of tools) if (FREE_WORLD_TOOLS.has(t?.name)) out.set(t.name, new Set(Object.keys(t.inputSchema?.properties || {})));
  return out.size ? out : null;
}
// Keys a runtime adds of its own to a tool call's input (Gemini: toolSummary).
const RUNTIME_KEYS = new Set(['toolSummary']);
const keysFit = (raw, keys) => !!keys && (!raw || typeof raw !== 'object' || Object.keys(raw).every((k) => keys.has(k) || RUNTIME_KEYS.has(k)));

/**
 * keysFor: Map tool -> Set(keys) from listWorldToolKeys; without it no world tool is answered here.
 * @param {{ title?: string, rawInput?: any, kind?: string }} toolCall
 * @param {string[]} scripts
 * @param {string} [cwd]
 * @param {Map<string, Set<string>> | null} [keysFor]
 */
export function acpAutoAllow(toolCall, scripts, cwd = '', keysFor = null) {
  const tc = toolCall || {};
  const raw = tc.rawInput;
  const tool = worldToolOf(tc.title);
  if (tool && !hasCommand(raw) && tc.kind !== 'execute') return FREE_WORLD_TOOLS.has(tool) && keysFit(raw, keysFor?.get(tool)) ? { why: `world tool ${tool}` } : null;
  const line = commandOf(raw);
  if (line != null && scriptCommandAllowed(line.trim() === line ? line : '', scripts) && !FILE_OPTION.test(line.replace(/["']/g, '')) && !namesOtherFolder(raw, cwd) && !nodeShadowed(cwd)) return { why: 'our own script' };
  return null;
}
