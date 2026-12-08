// A Hermes Agent (Nous Research) as an Oasis agent: one long-lived `hermes acp` process, spoken to with the Agent
// Client Protocol (ACP: JSON-RPC 2.0, one message per line on stdin/stdout, the protocol Zed and VS Code use).
// It has the same surface as agent.js (the Claude Code runtime), so the rest of the engine, the page and Telegram
// treat it like any other owned agent. Pick it with `runtime: "hermes"` in spawnAgent or the roster.
//
// Verified against Hermes Agent 0.15.1 (Windows, local checkout in %LOCALAPPDATA%\hermes, 2026-11-18):
// - initialize -> agentInfo {name:"hermes-agent", version}, loadSession, sessionCapabilities {fork, list, resume},
//   promptCapabilities.image. No model call.
// - session/new {cwd, mcpServers} -> sessionId, models {availableModels, currentModelId}, modes {default,
//   accept_edits, dont_ask}. No model call. Then session/update usage_update {size, used}: about 10.5K tokens of
//   system prompt and tools before the first message (21K with every Oasis tool).
// - session/prompt -> streams session/update notifications (agent_thought_chunk, agent_message_chunk, tool_call,
//   tool_call_update, plan, usage_update), then resolves {stopReason, usage {inputTokens, outputTokens, ...}}.
//   One prompt at a time per session, so messages sent during a turn wait here and go out together after it.
// - session/request_permission (Hermes -> us) for dangerous terminal commands and edits in the default mode:
//   options allow_once / allow_session / allow_always / deny / deny_always. Hermes denies by itself after 60 s.
//   MCP tool calls are never asked about, which is why world tools go through worldproxy.js (free tools only).
// - session/cancel (a notification) stops the turn: the prompt resolves with stopReason "cancelled".
// - The model needs at least 64K context (Hermes refuses a smaller model.context_length at session/new).
//
// Where it runs: `remote` {host, hermes?, home?, cwd?, worldPort?} for a Hermes on another machine over SSH (see
// remoteCommand below: keep-alive, no password prompt, world tools through a reverse forward, reconnects); `command`
// (a raw argv array) for anything else; else OASIS_HERMES_BIN; else the Windows installer's venv; else `hermes`.
// `hermesHome` sets HERMES_HOME here (a profile folder or a sandbox); `remote.home` does it on the other machine.
import { randomUUID } from 'node:crypto';
import { fromWords, newSecret, readOriginLine } from './origin.js';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onLines } from './claude.js';
import { STATUS, clip, clipDeep } from './normalize.js';
import { VOICE_DEFAULT, VOICE_NOTE, VOICE_OFF_NOTE, isVoiceKey, villageNoteFor, voicePickNote } from './voice.js';
import { outcomeForRoster, restoreOutcome, statusForOutcome } from './outcome.js';
import { RESUME_TEXT, RESUMED_REASON } from './resume.js';
import { normalizeSchedule } from './schedule.js';
import { worldToolsUrl } from './worldtools.js';
import { startWorldGateServer } from './worldproxy.js';
import { registerAttachment } from './files.js';
import { requiredToken } from './token.js';
import { CODEX_ACP_MAIN, liveAdapter, seenModels, setupRuntime } from './runtimes.js';
import { acpTool } from './acp-tools.js';
import { handInNote, memoryDirFor } from './memory.js';
import { oasisTodayFile } from './settings.js';
import { modelFitsHarness } from './models.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VOICE_SCRIPT = path.resolve(HERE, '..', 'scripts', 'voice.mjs').replace(/\\/g, '/');
const PROXY_SCRIPT = path.resolve(HERE, 'worldproxy.js');
/** ACP permission modes Hermes offers, and the Claude Code names the page may send for them. */
const MODES = { default: 'default', manual: 'default', accept_edits: 'accept_edits', acceptEdits: 'accept_edits', dont_ask: 'dont_ask', dontAsk: 'dont_ask' };
/** How long Hermes waits for an answer to a permission request before it denies by itself (approvals.timeout, 60). */
const PERMISSION_MS = 60_000;
/** How long the engine's gate waits for the owner's answer to a world tool that is not free. */
const ASK_MS = Number(process.env.OASIS_ASK_TOOL_MS) || 55_000;
/** A slash command (/compact, /reset, /model …) is a prompt of its own: Hermes reads what follows it as its arguments. */
const isCommand = (text) => /^\s*\/[a-z]/i.test(text || '');
/**
 * List prices (USD per million tokens, in / out) of models a Hermes agent here runs on, for a cost estimate per turn:
 * ACP reports tokens, not money. An upper bound (cache discounts are not counted). A model not listed costs 0 (local).
 */
const PRICES = [
  [/deepseek-v4\.1-flash/i, 0.30, 1.20], // OpenRouter, 2026-11-19
];
export function estimateCost(model, usage) {
  const price = PRICES.find(([re]) => re.test(String(model || '')));
  if (!price || !usage) return 0;
  return Number((((usage.inputTokens || 0) * price[1] + (usage.outputTokens || 0) * price[2]) / 1e6).toFixed(6));
}

/** Plain words only in what becomes a remote shell line: a host alias, paths, no quotes, spaces or operators. */
const SAFE_HOST = /^[A-Za-z0-9._@-]{1,128}$/;
const SAFE_PATH = /^[A-Za-z0-9_./~+-]{1,256}$/;
/** An address to reach the host at when its name does not resolve (an IPv4 or IPv6 address, or a plain host name). */
const SAFE_ADDRESS = /^[A-Za-z0-9.:-]{1,64}$/;
/** Reconnect waits after a remote Hermes's line drops with work pending (s); then it waits for the next message. */
const RECONNECT_S = (process.env.OASIS_RECONNECT_S || '5,15,30,60,120,300').split(',').map(Number).filter((n) => n > 0);

/** The roster's `remote` entry, checked. null when absent; throws when it holds something unsafe. */
export function normalizeRemote(r, agentId = '') {
  if (!r || typeof r !== 'object') return null;
  if (typeof r.host !== 'string' || !SAFE_HOST.test(r.host)) throw new Error('remote.host must be an ssh host or alias (letters, digits, . _ @ -)');
  for (const k of ['hermes', 'home', 'cwd']) if (r[k] != null && (typeof r[k] !== 'string' || !SAFE_PATH.test(r[k]))) throw new Error(`remote.${k} must be a plain path`);
  if (r.address != null && r.address !== '' && (typeof r.address !== 'string' || !SAFE_ADDRESS.test(r.address))) throw new Error('remote.address must be an IP address or a host name');
  // The same port on both machines: the engine's gate listens on it here, the Pi reaches it there (ssh -R).
  let worldPort = Number(r.worldPort);
  if (!Number.isInteger(worldPort) || worldPort < 1024 || worldPort > 65535) {
    let h = 0;
    for (const ch of String(agentId)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    worldPort = 14516 + (h % 1000);
  }
  return { host: r.host, ...(r.address ? { address: r.address } : {}), ...(r.hermes ? { hermes: r.hermes } : {}), ...(r.home ? { home: r.home } : {}), ...(r.cwd ? { cwd: r.cwd } : {}), worldPort };
}

/** ssh on this machine: OASIS_SSH (a path, or a JSON argv for tests), else Git's ssh on Windows (it resolves .local names; Windows OpenSSH often does not), else `ssh`. */
function sshPrefix() {
  const v = process.env.OASIS_SSH;
  if (v) { try { const a = JSON.parse(v); if (Array.isArray(a) && a.length) return a.map(String); } catch { return [v]; } }
  const git = 'C:\\Program Files\\Git\\usr\\bin\\ssh.exe';
  return [process.platform === 'win32' && fs.existsSync(git) ? git : 'ssh'];
}

/**
 * The line the other machine runs: start in the home folder, say where that is (OASIS_CWD on stderr, the ACP cwd),
 * then become `hermes acp` (the venv's binary when it is there, else `hermes` on PATH).
 */
export function remoteCommand(remote) {
  // A non-interactive ssh line has a short PATH (/usr/local/bin:/usr/bin:/bin), so absolute launchers first: Hermes
  // 0.22+ keeps its own in <checkout>/.hermes/bin (seen on the Pi, 0.23.2), ~/.local/bin/hermes execs that one, and 0.15's
  // venv launcher runs the old Python.
  const bins = remote.hermes ? [remote.hermes] : ['~/.hermes/hermes-agent/.hermes/bin/hermes', '~/.local/bin/hermes', '~/.hermes/hermes-agent/venv/bin/hermes'];
  return `cd && for H in ${bins.join(' ')} hermes; do [ -x "$H" ] && break; done; ${remote.home ? `export HERMES_HOME=${remote.home}; ` : ''}printf 'OASIS_CWD %s\\n' "$PWD" >&2; exec "$H" acp`;
}

/**
 * When the host's name does not resolve (og.local from this PC, 2026-11-19), remote.address reaches it at an address;
 * the host key is still checked under the name ssh knows it by (its HostName, read with `ssh -G`, no connection).
 */
function addressOptions(remote, prefix) {
  if (!remote.address) return [];
  let alias = remote.host;
  try {
    const out = execFileSync(prefix[0], [...prefix.slice(1), '-G', remote.host], { encoding: 'utf8', timeout: 5000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = /^hostname\s+(\S+)/m.exec(out);
    if (m) alias = m[1];
  } catch { /* keep the alias as given */ }
  return ['-o', `HostName=${remote.address}`, '-o', `HostKeyAlias=${alias}`];
}

/**
 * ssh for a remote Hermes. BatchMode: never wait for a password (a key or nothing). ServerAlive 15 s x 3: a dropped
 * network ends the line within about 45 s, so the agent shows it and reconnects. -R: the Pi's 127.0.0.1:<worldPort>
 * leads back to the engine's world gate (free tools only); a taken port there costs the world tools, not the line.
 */
export function sshCommand(remote, { worldTools = true } = {}) {
  const prefix = sshPrefix();
  return [
    ...prefix, ...addressOptions(remote, prefix), '-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '-o', 'ConnectTimeout=20', '-o', 'ExitOnForwardFailure=no',
    ...(worldTools ? ['-R', `127.0.0.1:${remote.worldPort}:127.0.0.1:${remote.worldPort}`] : []),
    remote.host, remoteCommand(remote),
  ];
}

/**
 * The Hermes home a local Hermes runs in: the profile folder given, else HERMES_HOME, else the Windows installer's
 * (%LOCALAPPDATA%\hermes) or ~/.hermes. It must be an absolute path holding a config.yaml, which a working folder
 * never has: Hermes would otherwise set up a new home wherever it is pointed. -> {ok, path} | {ok:false, error}
 */
export function resolveHermesHome(given, env = process.env) {
  const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const fallback = process.platform === 'win32' ? path.join(local, 'hermes') : path.join(os.homedir(), '.hermes');
  const home = (typeof given === 'string' && given.trim()) || (env.HERMES_HOME || '').trim() || fallback;
  const from = given ? 'the profile folder' : env.HERMES_HOME ? 'HERMES_HOME' : 'the default Hermes home';
  if (!path.isAbsolute(home)) return { ok: false, error: `${from} "${home}" is not a full path: give a Hermes profile folder (one with a config.yaml)` };
  if (!fs.existsSync(path.join(home, 'config.yaml'))) return { ok: false, error: `${from} ${home} is not a Hermes home (no config.yaml): give a Hermes profile folder, e.g. ${path.join(fallback, 'profiles', '<name>')}` };
  return { ok: true, path: home };
}

/**
 * Models per harness, model and effort apart (the owner, 2 Dec 07:44: "the model and the reasoning effort separated,
 * as for Claude"). What each tool itself lists in session/new (measured 2 Dec, no prompt): codex-acp 2.12.1 lists every
 * model once per effort, 'gpt-6.2-sol[high]' (no separate effort option), so its effort is chosen through set_model;
 * Grok Build 1.0.97 lists plain ids with _meta.reasoningEfforts per model (Grok 4.5 has no xhigh) and a configOptions
 * select of category 'thought_level' (id 'reasoning_effort'). Both stay current by themselves: read anew at every
 * session start from the tool itself, never from a list kept here.
 */
export function splitModelId(id) {
  const m = /^(.+)\[([A-Za-z0-9_-]+)\]$/.exec(String(id || ''));
  return m ? { base: m[1], effort: m[2] } : { base: String(id || ''), effort: null };
}

/** One row per model: { value, displayName, efforts, defaultEffort, ids } from the session's availableModels. */
export function harnessModels(available) {
  const rows = new Map();
  for (const m of Array.isArray(available) ? available : []) {
    if (!m?.modelId) continue;
    const { base, effort } = splitModelId(m.modelId);
    let row = rows.get(base);
    if (!row) {
      const name = String(m.name || base);
      row = { value: base, displayName: (effort ? name.replace(/\s*\([^)]*\)\s*$/, '') : name) || base, efforts: [], defaultEffort: null, ids: [] };
      rows.set(base, row);
    }
    row.ids.push(m.modelId);
    if (effort && !row.efforts.includes(effort)) row.efforts.push(effort);
    const listed = m._meta?.reasoningEfforts;
    if (Array.isArray(listed) && listed.length) {
      row.efforts = listed.map((e) => e?.value || e?.id).filter((e) => typeof e === 'string');
      row.defaultEffort = listed.find((e) => e?.default)?.value || m._meta?.reasoningEffort || null;
    }
  }
  return [...rows.values()];
}

/** The effort a model runs with: the one asked for when it offers it, else its own default, else medium, else its first. */
export function effortFor(row, wanted) {
  if (!row?.efforts?.length) return null;
  if (wanted && row.efforts.includes(wanted)) return wanted;
  return row.defaultEffort && row.efforts.includes(row.defaultEffort) ? row.defaultEffort : row.efforts.includes('medium') ? 'medium' : row.efforts[0];
}

/**
 * The extra folders an ACP agent gets beside its cwd: its project's memory folder, made if missing, when the agent says
 * it takes extra folders (initialize: agentCapabilities.sessionCapabilities.additionalDirectories). [] otherwise.
 */
export function extraFoldersFor(init, cwd, env = process.env) {
  if (!init?.agentCapabilities?.sessionCapabilities?.additionalDirectories || !cwd) return [];
  try {
    const dir = memoryDirFor(cwd, env);
    fs.mkdirSync(dir, { recursive: true });
    return [dir];
  } catch { return []; }
}

/**
 * ACP agents the engine runs (2026-11-24): Hermes, and other vendors' own command-line agents that speak the Agent
 * Client Protocol over stdio. Each runs on the person's own sign-in; the Oasis holds no key for them.
 * bin: an env var with the path (or a JSON argv, for tests); find: where its installer puts it; args: its ACP mode.
 */
const WIN = process.platform === 'win32';
const APPDATA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
export const ACP_RUNTIMES = {
  hermes: { label: 'Hermes' },
  // Grok Build (xAI): `grok agent stdio` is ACP (seen 2026-11-24, grok 0.2.106: initialize answers, authMethods grok.com).
  grok: { label: 'Grok', bin: 'OASIS_GROK_BIN', find: () => [path.join(os.homedir(), '.grok', 'bin', WIN ? 'grok.exe' : 'grok')], args: ['agent', 'stdio'], fallback: 'grok' },
  // Gemini CLI (Google): an npm package; on Windows its gemini.cmd shim cannot be spawned without a shell, so its
  // script runs under this node. ACP flag from its docs (OASIS_GEMINI_ACP_FLAG overrides). Not run here yet.
  // Codex (OpenAI): no ACP of its own; the Apache-2.0 adapter @agentclientprotocol/codex-acp drives codex app-server and
  // speaks ACP (permission requests included). Found in ~/.oasis/runtimes/codex-acp (npm --prefix), the global npm
  // folder, or OASIS_CODEX_BIN; it runs on the person's own Codex login (~/.codex) or OPENAI_API_KEY.
  codex: { label: 'Codex', bin: 'OASIS_CODEX_BIN', find: () => [path.join(os.homedir(), '.oasis', 'runtimes', 'codex-acp', 'node_modules', '@agentclientprotocol', 'codex-acp', 'dist', 'index.js'), path.join(APPDATA, 'npm', 'node_modules', '@agentclientprotocol', 'codex-acp', 'dist', 'index.js')], args: [], fallback: 'codex-acp' },
  gemini: {
    label: 'Gemini', bin: 'OASIS_GEMINI_BIN',
    find: () => [path.join(APPDATA, 'npm', 'node_modules', '@google', 'gemini-cli', 'dist', 'index.js'), path.join(os.homedir(), '.local', 'bin', 'gemini'), '/usr/local/bin/gemini'],
    args: [process.env.OASIS_GEMINI_ACP_FLAG || '--acp'], fallback: 'gemini',
  },
};

/**
 * A Claude permission mode on another runtime (Anorak 6 Dec, the runtime trial: 'an agent keeps what the owner gave it,
 * so Claude's bypass becomes the other runtime's full-access equivalent, and anything narrower stays narrower; a mode
 * that has no equivalent is refused with a plain line instead of guessed'). -> { ok, mode?, args?, why? }
 *   mode: the runtime's own ACP mode id to set at session start; args: extra start flags (Grok's --always-approve).
 * Codex: read-only (asks before writes and commands), agent (works in its folder, its own reviewer may raise access),
 * agent-full-access. Grok: asks the Oasis for each tool unless started with --always-approve. A runtime's own mode id
 * passes as it is.
 */
/** Did this tool call ask its runtime for more access than its sandbox (Codex: sandbox_permissions require_escalated)? */
export function raisesOwnAccess(input, depth = 0) {
  if (!input || typeof input !== 'object' || depth > 4) return false;
  if (input.sandbox_permissions === 'require_escalated' || input.sandboxPermissions === 'require_escalated') return true;
  return Object.values(input).some((v) => v && typeof v === 'object' && raisesOwnAccess(v, depth + 1));
}

/** A tool error a runtime writes only to its stderr (Grok: "ERROR tool_error: tool_output_error ... tool_name=\"read_file\"") -> { tool, kind } or null. */
export function toolErrorOf(line) {
  if (!/\bERROR\b.*\btool_(?:output_)?error\b/.test(String(line))) return null;
  return { tool: /tool_name="?([\w.-]+)/.exec(line)?.[1] || 'a tool', kind: /error_kind="?([\w.-]+)/.exec(line)?.[1] || 'an error' };
}

export function runtimeModeFor(runtime, mode) {
  if (!mode) return { ok: true };
  const say = (label) => `${mode} has no equivalent on ${label}: choose one of its own modes in the agent's settings`;
  if (runtime === 'codex') {
    if (['read-only', 'agent', 'agent-full-access'].includes(mode)) return { ok: true, mode };
    if (mode === 'bypassPermissions') return { ok: true, mode: 'agent-full-access' };
    if (['default', 'acceptEdits', 'plan'].includes(mode)) return { ok: true, mode: 'read-only' };
    return { ok: false, why: say('Codex') };
  }
  if (runtime === 'grok') {
    if (mode === 'bypassPermissions') return { ok: true, args: ['--always-approve'] };
    if (['default', 'acceptEdits'].includes(mode)) return { ok: true };
    return { ok: false, why: say('Grok') };
  }
  if (runtime === 'hermes') return MODES[mode] ? { ok: true, mode: MODES[mode] } : { ok: false, why: say('Hermes') };
  return mode === 'default' ? { ok: true } : { ok: false, why: say(ACP_RUNTIMES[runtime]?.label || runtime) };
}

/** The argv for a non-Hermes ACP runtime: its env override, else where its installer puts it, else its name on PATH. */
function presetCommand(runtime, permissionMode = null) {
  const base = ACP_RUNTIMES[runtime];
  const extra = runtimeModeFor(runtime, permissionMode).args || [];
  const preset = extra.length && base.args[0] === 'agent' ? { ...base, args: [base.args[0], ...extra, ...base.args.slice(1)] } : base;
  const v = process.env[preset.bin];
  if (v) { try { const a = JSON.parse(v); if (Array.isArray(a) && a.length) return [...a.map(String), ...preset.args]; } catch { return [v, ...preset.args]; } }
  const found = preset.find().find((p) => fs.existsSync(p));
  if (found && found.endsWith('.js')) return [process.execPath, found, ...preset.args];
  return [found || preset.fallback, ...preset.args];
}

/** The argv that starts the ACP agent (see the header). */
export function hermesCommand(spec = {}) {
  if (spec.runtime && spec.runtime !== 'hermes' && ACP_RUNTIMES[spec.runtime]) return presetCommand(spec.runtime, spec.permissionMode || null);
  if (spec.remote) return sshCommand(spec.remote, { worldTools: spec.worldTools !== false });
  if (Array.isArray(spec.command) && spec.command.length && spec.command.every((s) => typeof s === 'string')) return spec.command;
  if (process.env.OASIS_HERMES_BIN) return [process.env.OASIS_HERMES_BIN, 'acp'];
  // Hermes 0.22+ installs its launcher in <home>\bin (a uv-built Python); 0.15 had it in the checkout's venv.
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = process.platform === 'win32'
    ? [path.join(local, 'hermes', 'bin', 'hermes.exe'), path.join(local, 'hermes', 'hermes-agent', 'venv', 'Scripts', 'hermes.exe')]
    : [path.join(os.homedir(), '.hermes', 'bin', 'hermes'), path.join(os.homedir(), '.hermes', 'hermes-agent', 'venv', 'bin', 'hermes')];
  const found = candidates.find((p) => fs.existsSync(p));
  return [found || 'hermes', 'acp'];
}

/** Hermes names MCP tools mcp_<server>_<tool>; the Oasis page knows them as mcp__<server>__<tool>. */
/** Hermes 0.15 names them mcp_oasis_<tool>; 0.23 names a server the app hands over mcp__editor_oasis_<hash>__<tool>. */
function toolName(title = '') {
  const head = String(title).split(':')[0].trim();
  const m = /^mcp_oasis_(.+)$/.exec(head) || /^mcp__editor_oasis_[0-9a-f]+__(.+)$/.exec(head) || /^mcp\.oasis\.(.+)$/.exec(head); // Hermes 0.15, Hermes 0.23, Codex
  return m ? `mcp__oasis__${m[1]}` : head || 'tool';
}

function contentText(content) {
  if (!Array.isArray(content)) return '';
  return content.map((c) => (c?.type === 'content' ? c.content?.text : c?.type === 'diff' ? `diff ${c.path || ''}` : '') || '').filter(Boolean).join('\n');
}

export class HermesAgent {
  /**
   * @param {{id:string,name:string,cwd:string,sessionId?:string,model?:string,permissionMode?:string,worldTools?:boolean,eyes?:boolean,command?:string[],hermesHome?:string}} spec
   * @param {object} hub the engine hub (index.js)
   */
  constructor(spec, hub) {
    this.kind = 'owned';
    this.runtime = ACP_RUNTIMES[spec.runtime] ? spec.runtime : 'hermes';
    this.label = ACP_RUNTIMES[this.runtime].label;
    this.id = spec.id;
    this.name = spec.name;
    this.cwd = spec.cwd;
    this.sessionId = spec.sessionId || null;
    /** The session its memory index and the Oasis-today page were handed in to (compose; once per session). */
    this.handedIn = typeof spec.handedIn === 'string' ? spec.handedIn : null;
    // Who it is across threads (1 Dec, Anorak: a villager keeps its hours and card when it starts a new thread): the
    // session it was first known by. null = its session is its identity (every agent before newThread).
    this.identity = typeof spec.identity === 'string' && spec.identity ? spec.identity : null;
    // Its Claude settings while it runs here (index.js changeRuntime): kept, and given back when it returns to Claude.
    this.keptClaude = spec.keptClaude && typeof spec.keptClaude === 'object' ? spec.keptClaude : null;
    // Summoned to continue a session the person chose (Summoner's "Continue a Codex session"): if it cannot be loaded,
    // say why and start nothing, rather than a fresh conversation that looks like the old one.
    this.mustLoad = Boolean(spec.continueSession && this.sessionId);
    this.model = spec.model || null;
    this.permissionMode = spec.permissionMode || null;
    this.command = Array.isArray(spec.command) ? spec.command : null;
    this.remote = normalizeRemote(spec.remote, spec.id); // a Hermes on another machine, over SSH
    this.remoteCwd = null; // the other machine's home folder, as its shell said (OASIS_CWD)
    this.reconnect = { tries: 0, timer: null };
    this.gate = null; // { port, close } while a remote agent's line is up (worldproxy.js)
    this.hermesHome = typeof spec.hermesHome === 'string' && spec.hermesHome ? spec.hermesHome : null;
    this.worldTools = spec.worldTools !== false;
    this.schedule = normalizeSchedule(spec.schedule);
    this.appointments = Array.isArray(spec.appointments) ? spec.appointments.filter((a) => a && typeof a.id === 'string' && typeof a.at === 'number') : [];
    this.wake = spec.wake && typeof spec.wake === 'object' ? { lastAt: typeof spec.wake.lastAt === 'number' ? spec.wake.lastAt : null, day: typeof spec.wake.day === 'string' ? spec.wake.day : null, count: Number(spec.wake.count) || 0 } : { lastAt: null, day: null, count: 0 };
    this.scheduledPending = null;
    this.scheduledRun = false;
    this.scheduledMixed = false;
    this.eyes = spec.eyes === true; // pictures work over ACP (promptCapabilities.image); off unless asked
    this.chrome = false;
    this.speakSet = spec.speakSet === true;
    this.speak = this.speakSet && typeof spec.speak === 'boolean' ? spec.speak : VOICE_DEFAULT.test(this.name || '');
    this.voiceChoice = isVoiceKey(spec.voiceChoice) ? spec.voiceChoice : null;
    this.voiceOffered = spec.voiceOffered === true;
    // Its effort, apart from its model (Codex: the [effort] of its model id; Grok: its reasoning_effort option). Kept.
    this.effort = typeof spec.effort === 'string' && /^[a-z0-9_-]{1,20}$/i.test(spec.effort) ? spec.effort : null;
    this.resolvedEffort = null;
    // A model saved the old way, 'gpt-6.2-sol[high]' (Codex's combined id): kept as model and effort apart.
    if (this.model) { const saved = splitModelId(this.model); if (saved.effort) { this.model = saved.base; this.effort = this.effort || saved.effort; } }
    this.modelIds = null; // every id the tool listed, for the harness check (models.js)
    this.effortOption = null; // the tool's own effort option id (Grok: 'reasoning_effort'), when it has one
    this.restartPending = false;
    this.hub = hub;
    this.proc = null;
    this.ready = null; // a promise: the session is open (initialize + session/new or session/load)
    this.isReady = false;
    this.status = STATUS.IDLE;
    this.statusReason = 'not started';
    this.lastOutcome = restoreOutcome(spec);
    this.turnOpenAt = null;
    if (this.lastOutcome) {
      const shown = statusForOutcome(this.lastOutcome);
      this.status = shown.status;
      this.statusReason = shown.reason;
    }
    this.rpcN = 0;
    this.calls = new Map(); // our JSON-RPC id -> {resolve, timer}
    this.permissions = new Map(); // requestId -> {rpcId, toolCall, options, ...}
    this.pendingUser = new Map(); // uuid -> {text, sentAt, turnWasRunning, turnIndex}
    this.queue = []; // [{uuid, text, images, picture, scheduled, resume}] waiting for the next turn
    this.turnItems = []; // uuids of the running turn's messages: crossed off the journal when it ends
    this.failReason = null; // why the last start could not open a session (shown after the process is stopped)
    this.sendChain = Promise.resolve();
    this.inFlight = new Set();
    this.turnRunning = false;
    this.turnIndex = 0;
    this.interrupted = false;
    this.resumedAt = null;
    this.stderrTail = [];
    this.meta = {};
    this.models = null;
    this.resolvedModel = null;
    this.effectivePermissionMode = null;
    this.lastContext = null;
    this.killing = false;
    this.replaying = false; // session/load replays the old conversation as session/update notifications
    this.msg = null; // the assistant message being streamed {id, text}
    this.lastText = '';
    this.tools = new Map(); // toolCallId -> name, for tool.end
    this.toolOut = new Map(); // toolCallId -> terminal output so far (Codex streams it beside the tool call)
    this.subagents = new Map(); // a Codex subagent's thread id -> the helper it shows as (acp-tools.js)
    this.agentVersion = null;
  }

  emit(kind, payload = {}) { this.hub.emit(this.id, kind, payload); }
  persist() { this.hub.persist(); }

  snapshot() {
    return {
      id: this.id, kind: this.kind, runtime: this.runtime, name: this.name, cwd: this.cwd, sessionId: this.sessionId, identity: this.identity || this.sessionId,
      model: this.model, resolvedModel: this.resolvedModel, permissionMode: this.permissionMode,
      effectivePermissionMode: this.effectivePermissionMode, effort: this.effort, resolvedEffort: this.resolvedEffort,
      eyes: this.eyes, chrome: false, speak: this.speak, voiceChoice: this.voiceChoice, status: this.status, statusReason: this.statusReason, alive: !!this.proc,
      pid: this.proc?.pid || null, pendingUser: this.pendingUser.size,
      permissions: [...this.permissions.values()].map((r) => this.describePermission(r)),
      context: this.lastContext, models: this.models,
      lastOutcome: this.lastOutcome ? outcomeForRoster(this.lastOutcome) : null,
      resumedAt: this.resumedAt,
      schedule: this.schedule, appointments: this.appointments,
      nextWake: this.hub.nextWake ? this.hub.nextWake(this) : null,
      wakesToday: this.hub.wakesToday ? this.hub.wakesToday(this) : 0,
      scheduledRun: this.scheduledRun && !this.scheduledMixed,
      hermesVersion: this.agentVersion,
      runningSubagents: [...this.subagents.values()],
      ...(this.remote ? { remote: { host: this.remote.host }, reconnecting: !!this.reconnect.timer } : {}),
    };
  }

  rosterEntry() {
    return {
      id: this.id, runtime: this.runtime, name: this.name, cwd: this.cwd, sessionId: this.sessionId, ...(this.identity ? { identity: this.identity } : {}), model: this.model, permissionMode: this.permissionMode,
      ...(this.effort ? { effort: this.effort } : {}),
      eyes: this.eyes, speak: this.speak,
      ...(this.speakSet ? { speakSet: true } : {}), ...(this.voiceChoice ? { voiceChoice: this.voiceChoice } : {}), ...(this.voiceOffered ? { voiceOffered: true } : {}),
      ...(this.worldTools ? {} : { worldTools: false }), ...(this.command ? { command: this.command } : {}), ...(this.remote ? { remote: this.remote } : {}), ...(this.hermesHome ? { hermesHome: this.hermesHome } : {}), ...(this.handedIn ? { handedIn: this.handedIn } : {}), ...(this.keptClaude ? { keptClaude: this.keptClaude } : {}),
      ...(this.lastOutcome ? { lastOutcome: outcomeForRoster(this.lastOutcome) } : {}), ...(this.turnOpenAt ? { turnOpenAt: this.turnOpenAt } : {}),
      ...(this.proc?.pid ? { pid: this.proc.pid } : {}),
      ...(this.schedule ? { schedule: this.schedule } : {}), ...(this.appointments.length ? { appointments: this.appointments } : {}), ...(this.wake.lastAt || this.wake.count ? { wake: this.wake } : {}),
    };
  }

  isIdle() {
    return !this.turnRunning && !this.pendingUser.size && !this.permissions.size && !this.inFlight.size && !this.queue.length && !this.killing;
  }

  wakeUp(message) { return this.send(message.text, { scheduled: { note: message.note, label: message.label } }); }
  forkPending() { return false; }

  // ------------------------------------------------------------------ process
  start() {
    if (this.proc) return;
    if (!fs.existsSync(this.cwd)) {
      this.setStatus(STATUS.ERROR, `cwd does not exist: ${this.cwd}`);
      this.emit('error', { message: `cwd does not exist: ${this.cwd}` });
      return;
    }
    // Codex's adapter is downloaded once (runtimes.js), the first time a Codex villager starts on this machine.
    if (this.runtime === 'codex' && !process.env.OASIS_CODEX_BIN && !fs.existsSync(CODEX_ACP_MAIN)) {
      if (this.settingUp) return;
      this.settingUp = true;
      // Its own sign says how far the download is (Summoner, 30 Nov: a person who closed the circle sees it here).
      const sign = () => {
        const a = liveAdapter();
        this.setStatus(STATUS.WORKING, `Getting Codex ready for the Oasis, once: ${Math.round((a.bytes || 0) / 1e6)} of about ${Math.round(a.expected / 1e6)} MB`);
      };
      sign();
      const tick = setInterval(sign, 3000);
      tick.unref?.();
      setupRuntime('codex', (line) => this.hub.log(`[${this.name}] ${line}`))
        .catch((e) => ({ ok: false, error: `could not set up Codex for the Oasis: ${e.message}` }))
        .then((r) => {
          this.settingUp = false;
          if (this.killing || this.proc) return;
          if (r.ok) this.start();
          else { this.setStatus(STATUS.ERROR, r.error); this.emit('error', { message: r.error }); }
        })
        .finally(() => clearInterval(tick)); // the sign stops however the setup ends (Merge Goat)
      return;
    }
    const [exe, ...args] = hermesCommand(this);
    this.secret = newSecret(); // origin.js: who writes, for the engine
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8', OASIS_AGENT_ID: this.id, OASIS_AGENT_NAME: this.name, OASIS_AGENT_SECRET: this.secret, ...(this.hub.url ? { OASIS_ENGINE_URL: this.hub.url } : {}) };
    for (const key of Object.keys(env)) if (key === 'CLAUDECODE' || key.startsWith('CLAUDE_CODE_')) delete env[key];
    // A Hermes here only ever runs in a real Hermes home: one with a config.yaml (the profile folder given, else
    // HERMES_HOME, else the installer's home). A folder that is not one (2026-11-19: a working folder typed into
    // the profile field made Hermes set up a fresh home, with a copy of the gh token, in a working folder) is refused.
    // Codex's adapter would offer a browser sign-in when it has no login: never a window from the engine; it fails instead.
    if (this.runtime === 'codex') env.NO_BROWSER = '1';
    if (this.runtime === 'hermes' && !this.remote && !this.command) {
      const home = resolveHermesHome(this.hermesHome);
      if (!home.ok) {
        this.setStatus(STATUS.ERROR, home.error);
        this.emit('error', { message: home.error });
        return;
      }
      env.HERMES_HOME = home.path;
    }
    this.hub.log(`[${this.name}] spawn ${exe} ${args.join(' ')} (hermes, cwd ${this.cwd}${env.HERMES_HOME && !this.remote ? `, HERMES_HOME ${env.HERMES_HOME}` : ''})`);
    clearTimeout(this.reconnect.timer);
    this.reconnect.timer = null;
    // A remote agent's world gate listens on its fixed port before ssh connects; the Pi only reaches it after
    // session/new, seconds later. The last line's gate is closed first (same port).
    if (this.remote && this.worldTools) {
      const port = this.remote.worldPort;
      this.gateReady = (this.gateClosing || Promise.resolve()).then(() => startWorldGateServer(worldToolsUrl(), { port, ask: (name, args) => this.askTool(name, args) })).then(
        (g) => { this.gate = g; return g; },
        (e) => { this.hub.log(`[${this.name}] world gate on ${port} did not start (${e.message}): no world tools on this line`); return null; },
      );
    }
    this.remoteCwd = null;
    let cwdSeen;
    this.remoteCwdReady = new Promise((r) => { cwdSeen = r; });
    let proc;
    try {
      proc = spawn(exe, args, { cwd: this.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
    } catch (e) {
      this.setStatus(STATUS.ERROR, `spawn failed: ${e.message}`);
      this.emit('error', { message: `spawn failed: ${e.message}` });
      return;
    }
    this.proc = proc;
    this.killing = false;
    this.isReady = false;
    this.sentSinceStart = false;
    this.youDue = true;
    this.stderrTail = [];
    this.turnRunning = false;
    this.persist();
    onLines(proc.stdout, (line) => this.onLine(line));
    onLines(proc.stderr, (line) => {
      const cwd = /^OASIS_CWD (\/\S*)\s*$/.exec(line);
      if (cwd) { this.remoteCwd = cwd[1]; cwdSeen(cwd[1]); return; }
      if (/remote port forwarding failed/i.test(line)) this.emit('notice', { subtype: 'world', text: `The world tools cannot reach this agent: port ${this.remote?.worldPort} is taken on ${this.remote?.host}.` });
      // A tool error the runtime writes only to its own log goes into the thread too (Anorak 6 Dec: Grok's read_file
      // failed at 01:31 and the thread said nothing).
      const toolErr = toolErrorOf(line);
      if (toolErr) this.emit('notice', { subtype: 'tool', text: `${this.label}'s ${toolErr.tool} failed (${toolErr.kind}); its own log has no more` });
      this.stderrTail.push(line);
      if (this.stderrTail.length > 20) this.stderrTail.shift();
      if (!/\[(INFO|DEBUG)\]/.test(line)) this.hub.log(`[${this.name}] stderr: ${line}`);
    });
    proc.stdin.on('error', () => { /* the process went away; onExit says so */ });
    proc.on('error', (err) => {
      this.emit('error', { message: `spawn failed: ${err.message}` });
      if (this.proc === proc) this.onExit(null, null, err.message);
    });
    proc.on('exit', (code, signal) => { if (this.proc === proc) this.onExit(code, signal); });
    this.recomputeStatus();
    this.ready = this.open(proc).then(() => true, (err) => {
      if (this.proc !== proc || this.killing) return false; // stopped while it opened: not an error
      this.hub.log(`[${this.name}] could not open a Hermes session: ${err.message}`);
      this.emit('error', { message: `${this.label} did not open a session: ${err.message}` });
      // A process without a session can never take a message: stop it, keep the reason on the sign (onExit), and
      // the next message starts it again. What was on its way stays in the journal.
      this.failReason = `no session: ${clip(err.message, 160)}`;
      this.kill({ now: true });
      return false;
    });
  }

  /** initialize, then the old session (session/load replays it) or a new one. No model call. */
  async open(proc) {
    const init = await this.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, 60000);
    this.agentVersion = init?.agentInfo?.version || init?._meta?.agentVersion || null;
    this.authMethods = Array.isArray(init?.authMethods) ? init.authMethods : [];
    this.authTried = false;
    this.defaultAuth = init?._meta?.defaultAuthMethodId || null;
    this.canLoad = !!init?.agentCapabilities?.loadSession;
    this.mcpHttp = !!init?.agentCapabilities?.mcpCapabilities?.http;
    const mcpServers = await this.worldToolsServers();
    // A remote Hermes works in the other machine's home folder (its shell says which), never in a path from here.
    const cwd = this.remote ? (this.remote.cwd || await Promise.race([this.remoteCwdReady, new Promise((r) => setTimeout(() => r(null), 10000))]) || '.') : this.cwd;
    this.acpCwd = cwd;
    // Its project's memory folder (memory.js; Anorak, 2 Dec 06:46: every runtime reads and adds to the folder's memory),
    // as the one extra folder it may write, for an agent that takes extra folders (codex-acp: they become its sandbox's
    // writable roots, so 'me.mjs remember' never asks). Not for a remote Hermes (that folder is on this machine).
    const extra = this.remote ? [] : extraFoldersFor(init, cwd);
    const more = extra.length ? { additionalDirectories: extra } : {};
    let opened = null;
    if (this.mustLoad && this.sessionId && !this.canLoad) throw new Error(`${this.label} cannot continue a saved session here (it offers no session/load)`);
    if (this.sessionId && this.canLoad) {
      this.replaying = true;
      try {
        opened = await this.signedIn(() => this.call('session/load', { sessionId: this.sessionId, cwd, mcpServers, ...more }, 120000));
        this.flushText({ history: true });
        this.emit('notice', { subtype: 'history', text: `resumed ${this.label} session ${this.sessionId.slice(0, 8)}` });
        if (this.mustLoad) { this.mustLoad = false; this.persist(); }
      } catch (e) {
        if (this.mustLoad) {
          const open = /thread_active_writer|active writer/i.test(e.message);
          throw new Error(open
            ? `session ${this.sessionId.slice(0, 8)} is still open in another ${this.label} window or terminal: close it there, then continue it here`
            : `could not continue ${this.label} session ${this.sessionId.slice(0, 8)}: ${clip(e.message, 160)}`);
        }
        this.emit('notice', { subtype: 'history', text: `${this.label} could not load session ${this.sessionId.slice(0, 8)} (${clip(e.message, 120)}): a new one starts` });
        this.sessionId = null;
      } finally {
        this.replaying = false;
        this.msg = null;
      }
    }
    if (!opened) {
      opened = await this.signedIn(() => this.call('session/new', { cwd, mcpServers, ...more }, 120000));
      this.sessionId = opened?.sessionId || null;
      if (!this.sessionId) throw new Error('session/new returned no sessionId');
    }
    if (proc !== this.proc) return; // stopped meanwhile
    this.readSessionState(opened);
    const mode = this.permissionMode ? this.modeIdFor(this.permissionMode) : null;
    if (mode && mode !== this.effectivePermissionMode) {
      await this.call('session/set_mode', { sessionId: this.sessionId, modeId: mode }).then(() => { this.effectivePermissionMode = mode; }, (e) => this.hub.log(`[${this.name}] set_mode ${mode} failed: ${e.message}`));
    }
    // A saved model of another harness (a Grok model on a Codex villager) goes back to this harness's default, with a line.
    if (this.model && this.modelIds?.length) {
      const fits = modelFitsHarness(this.runtime, this.model, this.modelIds);
      if (!fits.ok) {
        this.emit('notice', { subtype: 'model', text: `${fits.why}: back to ${this.label}'s default (${this.resolvedModel || 'its own'})` });
        this.hub.log(`[${this.name}] saved model ${this.model} is not ${this.label}'s: back to its default`);
        this.model = null;
      }
    }
    // Its saved model and effort, applied apart (Codex: one set_model to base[effort]; Grok: set_model, then its effort option).
    if (this.model || this.effort) await this.applyModelAndEffort(this.model || this.resolvedModel, this.effort).catch((e) => this.hub.log(`[${this.name}] model/effort not applied: ${e.message}`));
    this.isReady = true;
    this.reconnect.tries = 0;
    this.persist();
    this.emit('init', {
      sessionId: this.sessionId, model: this.resolvedModel, permissionMode: this.effectivePermissionMode, cwd: this.remote ? `${this.remote.host}:${cwd}` : this.cwd,
      tools: [], mcpServers: mcpServers.map((s) => ({ name: s.name, status: 'given' })), agents: [],
      claudeCodeVersion: null, runtime: this.runtime, hermesVersion: this.agentVersion, agentVersion: this.agentVersion,
    });
    this.emit('meta', { models: this.models, subscription: null, claudeCodeVersion: null, permissionMode: this.effectivePermissionMode, resolvedEffort: this.resolvedEffort, runtime: this.runtime, hermesVersion: this.agentVersion, agentVersion: this.agentVersion, modes: this.availableModes || null });
    this.recomputeStatus();
    this.pump();
  }

  /**
   * The Oasis world tools, free tools only (worldproxy.js): here a stdio server Hermes starts; for a remote Hermes the
   * engine's gate, reached at 127.0.0.1:<worldPort> on the other machine through the SSH line. A raw `command` gets none.
   */
  async worldToolsServers() {
    if (!this.worldTools || this.command) return [];
    if (this.remote) {
      const gate = await this.gateReady;
      return gate ? [{ type: 'http', name: 'oasis', url: `http://127.0.0.1:${this.remote.worldPort}${gate.path}`, headers: [] }] : [];
    }
    // An agent that takes MCP over HTTP (Codex, Grok) gets the engine's gate: every Oasis tool, and a permission card
    // before the ones that spend credits or change worlds (askTool). One gate per process, closed with it (onExit).
    if (this.mcpHttp) {
      if (!this.gate) {
        this.gate = await startWorldGateServer(worldToolsUrl(), { port: 0, ask: (name, args) => this.askTool(name, args) }).catch((e) => {
          this.hub.log(`[${this.name}] world gate did not start (${e.message}): free tools only`);
          return null;
        });
      }
      if (this.gate) return [{ type: 'http', name: 'oasis', url: this.gate.url, headers: [] }];
    }
    // Hermes may not hand its own environment to the servers it starts: the local key (token.js) goes along by name.
    const token = requiredToken();
    return [{ name: 'oasis', command: process.execPath, args: [PROXY_SCRIPT, worldToolsUrl()], env: token ? [{ name: 'OASIS_LOCAL_TOKEN', value: token }] : [] }];
  }

  /**
   * An agent that wants sign-in first (Grok) answers "Authentication required": authenticate once, with its own default
   * method (the person's own login on this machine; the first time it may open their browser), then try again.
   */
  async signedIn(fn) {
    try { return await fn(); } catch (e) {
      if (!/auth/i.test(e.message) || !this.authMethods?.length || this.authTried) throw e;
      this.authTried = true;
      const methodId = this.defaultAuth || this.authMethods[0].id;
      this.emit('notice', { subtype: 'auth', text: `${this.label} asks to sign in (${methodId}): using the login on this machine` });
      await this.call('authenticate', { methodId }, 300000);
      return fn();
    }
  }

  /** A mode the page asks for, as this agent names it: Hermes's (and the Claude names for them), or one the agent listed. */
  modeIdFor(mode) {
    if (this.availableModes?.includes(mode)) return mode;
    const t = runtimeModeFor(this.runtime, mode);
    return t.mode && (!this.availableModes?.length || this.availableModes.includes(t.mode)) ? t.mode : null;
  }

  readSessionState(r) {
    if (Array.isArray(r?.modes?.availableModes)) this.availableModes = r.modes.availableModes.map((m) => m.id).filter(Boolean);
    const models = r?.models;
    if (models?.availableModels) {
      // One row per model with its efforts (harnessModels); the current one split into model and effort.
      const rows = harnessModels(models.availableModels);
      // The plain names first (they read well in a refusal line), then every id the tool takes.
      this.modelIds = [...rows.map((row) => row.value), ...rows.flatMap((row) => row.ids)];
      this.models = rows.map((row) => ({ value: row.value, resolvedModel: row.value, displayName: row.displayName, efforts: row.efforts, defaultEffort: row.defaultEffort }));
      if (models.currentModelId) {
        const now = splitModelId(models.currentModelId);
        this.resolvedModel = now.base;
        if (now.effort) this.resolvedEffort = now.effort;
      }
      if (this.runtime !== 'hermes' && this.models.length) seenModels.set(this.runtime, { current: this.resolvedModel, list: this.models.map((m) => ({ id: m.value, name: m.displayName, efforts: m.efforts, defaultEffort: m.defaultEffort })) });
    }
    // The tool's own effort option (Grok: configOptions, category thought_level), and its current value.
    const option = (Array.isArray(r?.configOptions) ? r.configOptions : []).find((o) => o?.category === 'thought_level' && o?.type === 'select');
    if (option?.id) { this.effortOption = option.id; if (typeof option.currentValue === 'string') this.resolvedEffort = option.currentValue; }
    if (r?.modes?.currentModeId) this.effectivePermissionMode = r.modes.currentModeId;
  }

  onExit(code, signal, why) {
    const wasKilling = this.killing;
    this.proc = null;
    this.isReady = false;
    // The open prompt's promise handlers see a different process (pump) and leave the turn alone: a turn cut off by
    // the process ending keeps turnOpenAt, so the next engine start tells the agent to carry on (resume.js).
    for (const [, c] of this.calls) { clearTimeout(c.timer); c.reject(new Error('process exited')); }
    this.calls.clear();
    this.endSubagents();
    for (const [id, p] of this.permissions) { clearTimeout(p.timer); this.emit('permission.resolved', { requestId: id, behavior: 'cancelled' }); }
    this.permissions.clear();
    // What Hermes never saved (the queue, and the cut-off turn's messages) stays in the journal for the next start.
    this.queue = [];
    this.pendingUser.clear();
    this.turnItems = [];
    if (this.turnRunning) this.flushText();
    this.turnRunning = false;
    this.scheduledPending = null;
    this.scheduledRun = false;
    this.emit('exit', { code, signal, stderr: wasKilling ? undefined : this.stderrTail.slice(-5), ...(this.switching ? { switching: true } : {}) });
    const failed = this.failReason;
    this.failReason = null;
    if (this.gate) { const g = this.gate; this.gate = null; this.gateClosing = g.close().catch(() => {}); }
    if (failed) this.setStatus(STATUS.ERROR, failed);
    else if (wasKilling || code === 0) this.setStatus(STATUS.IDLE, wasKilling ? 'stopped' : 'exited');
    else if (this.remote) this.lineDropped(code);
    else this.setStatus(STATUS.ERROR, why ? `hermes did not start: ${why}` : `hermes exited (code ${code}${signal ? ', ' + signal : ''})`);
  }

  /**
   * A remote agent's line ended by itself (network, the Pi off, ssh refused). With work pending (a cut-off turn or
   * messages in the journal) it tries again after 5 s, 15 s, 30 s, 1, 2 and 5 minutes; a turn cut off is told to carry
   * on, and the messages go out again. Without work it waits for the next message, which starts the line again.
   */
  lineDropped(code) {
    const said = this.stderrTail.filter((l) => !/^OASIS_CWD /.test(l)).slice(-1)[0] || `ssh exit ${code}`;
    const pending = !!this.turnOpenAt || !!this.hub.journal?.queuedFor(this.id).length;
    const n = this.reconnect.tries;
    if (!pending || n >= RECONNECT_S.length) {
      this.setStatus(STATUS.ERROR, `${this.remote.host} not reachable: ${clip(said, 120)}${pending ? ' (gave up; the next message tries again)' : ''}`);
      this.reconnect.tries = 0;
      return;
    }
    const wait = RECONNECT_S[n];
    this.reconnect.tries = n + 1;
    this.setStatus(STATUS.ERROR, `${this.remote.host} not reachable: ${clip(said, 100)}; trying again in ${wait} s (${n + 1}/${RECONNECT_S.length})`);
    this.reconnect.timer = setTimeout(() => {
      this.reconnect.timer = null;
      if (this.proc || this.killing) return;
      const resume = !!this.turnOpenAt;
      this.start();
      if (!this.proc) return;
      const run = this.sendChain.then(() => this.flushLeftovers({ resume }));
      this.sendChain = run.catch(() => {});
    }, wait * 1000);
    this.reconnect.timer.unref?.();
  }

  write(obj) {
    if (!this.proc) throw new Error('agent process not running');
    this.proc.stdin.write(JSON.stringify(obj) + '\n');
  }

  /** A JSON-RPC request to Hermes. Resolves with the result, rejects with the error. timeoutMs 0: no limit. */
  call(method, params, timeoutMs = 30000) {
    if (!this.proc) return Promise.reject(new Error('not running'));
    const id = ++this.rpcN;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs ? setTimeout(() => { this.calls.delete(id); reject(new Error(`${method}: timeout`)); }, timeoutMs) : null;
      this.calls.set(id, { resolve, reject, timer, method });
      try { this.write({ jsonrpc: '2.0', id, method, params }); }
      catch (e) { clearTimeout(timer); this.calls.delete(id); reject(e); }
    });
  }

  notify(method, params) { this.write({ jsonrpc: '2.0', method, params }); }

  // ------------------------------------------------------------------ stdout
  onLine(line) {
    let m;
    try { m = JSON.parse(line); } catch { this.hub.log(`[${this.name}] non-JSON stdout: ${line.slice(0, 200)}`); return; }
    if (m.id != null && !m.method) {
      const c = this.calls.get(m.id);
      if (!c) return;
      clearTimeout(c.timer);
      this.calls.delete(m.id);
      if (m.error) c.reject(new Error(m.error.data?.details || m.error.message || 'error'));
      else c.resolve(m.result);
      return;
    }
    if (m.method === 'session/update') return this.onUpdate(m.params?.update || {});
    if (m.method === 'session/request_permission' && m.id != null) return this.onPermission(m.id, m.params || {});
    // We said we have no file system or terminal for it (initialize): anything else it asks is not handled here.
    if (m.id != null) {
      try { this.write({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `the Oasis does not handle ${m.method}` } }); } catch { /* gone */ }
    }
  }

  onUpdate(u) {
    // OASIS_HERMES_TRACE=1: one log line per update (kind, message id, a little text), to see what a Hermes version sends.
    if (process.env.OASIS_HERMES_TRACE === '1') this.hub.log(`[${this.name}] update ${u.sessionUpdate}${u.messageId ? ` msg=${String(u.messageId).slice(0, 8)}` : ''} ${JSON.stringify(u.content?.text ?? u.title ?? u.status ?? '').slice(0, 80)}`);
    const history = this.replaying ? { history: true } : {};
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': {
        const text = u.content?.type === 'text' ? u.content.text : '';
        if (!text) return;
        // Hermes 0.23 with reasoning shown (display.show_reasoning) ends a streamed answer with one more chunk: a
        // "💭 Reasoning" block and the whole answer again (seen with Og, 2026-11-19). A chunk that only repeats what
        // was already streamed is dropped; the reasoning itself came as agent_thought_chunk, which the thread skips.
        const sofar = this.msg?.text.trim();
        if (sofar && sofar.length >= 12 && text.length > sofar.length && text.trimEnd().endsWith(sofar)) return;
        if (!this.msg) this.msg = { id: `hermes-${randomUUID().slice(0, 8)}`, text: '' };
        this.msg.text += text;
        if (!this.replaying) this.emit('text.delta', { messageId: this.msg.id, index: 0, text, parentToolUseId: null });
        return;
      }
      case 'user_message_chunk': {
        // Only during session/load: the old conversation, as it is replayed.
        const text = u.content?.type === 'text' ? u.content.text : '';
        if (!text || !this.replaying) return;
        // Each prompt block comes back on its own: the engine's notes (voice, who you are, eyes, the village) are not
        // something anyone said (Summoner, 30 Nov: codex1 showed 7 of 10 replayed user lines as bare notes).
        // Note-only: it starts with the note and ends with its bracket (the page's isOasisNoteOnly rule, Merge Goat);
        // a block with more after a note is kept whole.
        const t = text.trim();
        if (/^\[Oasis (voice|you|eyes|village)\b/.test(t) && t.endsWith(']')) return;
        this.flushText(history);
        this.emit('user', { text, uuid: null, replay: true, ...history });
        return;
      }
      case 'agent_thought_chunk':
        return; // reasoning text: not shown (the Claude runtime shows none either)
      case 'tool_call': {
        this.flushText(history);
        if (this.runtime !== 'hermes') {
          // Codex, Grok, Gemini: shown as Claude's tools are (acp-tools.js); a subagent becomes a helper body.
          const t = acpTool(u, toolName(u.title));
          this.tools.set(u.toolCallId, t.name);
          if (t.subagent && !this.replaying) this.onSubagent(t.subagent);
          this.emit('tool.start', { toolUseId: u.toolCallId, name: t.name, input: clipDeep(t.input), summary: clip(t.summary, 200), parentToolUseId: null, ...history });
          if (u.status === 'completed' || u.status === 'failed') this.endTool(u, history);
          return;
        }
        const name = toolName(u.title);
        this.tools.set(u.toolCallId, name);
        this.emit('tool.start', { toolUseId: u.toolCallId, name, input: clipDeep(u.rawInput ?? { title: u.title }), summary: clip(String(u.title || name), 200), parentToolUseId: null, ...history });
        // Access the runtime raises for itself (Codex's sandbox_permissions 'require_escalated', approved by its own
        // reviewer, no card): one line in the thread, never silence (Anorak 6 Dec, the runtime trial).
        if (!history.history && raisesOwnAccess(u.rawInput)) this.emit('notice', { subtype: 'access', text: `${this.label} raised its own access for: ${clip(String(u.title || name), 160)}` });
        if (u.status === 'completed' || u.status === 'failed') this.endTool(u, history);
        return;
      }
      case 'tool_call_update': {
        const delta = u._meta?.terminal_output_delta?.data;
        if (typeof delta === 'string' && this.tools.has(u.toolCallId)) {
          const so = (this.toolOut.get(u.toolCallId) || '') + delta;
          this.toolOut.set(u.toolCallId, so.length > 8000 ? so.slice(0, 8000) : so);
        }
        if (u.status === 'completed' || u.status === 'failed') this.endTool(u, history);
        return;
      }
      case 'plan':
        if (Array.isArray(u.entries)) this.emit('todo', { source: 'plan', todos: u.entries.map((e) => ({ content: e.content, status: e.status, activeForm: e.content })), ...history });
        return;
      case 'usage_update':
        if (typeof u.used === 'number' && typeof u.size === 'number' && u.size > 0) {
          this.lastContext = { usedTokens: u.used, maxTokens: u.size, percent: Math.round((u.used / u.size) * 1000) / 10, model: this.resolvedModel };
          if (!this.replaying) this.emit('context', this.lastContext);
        }
        return;
      case 'current_mode_update':
        if (u.currentModeId) { this.effectivePermissionMode = u.currentModeId; this.emit('mode', { permissionMode: u.currentModeId }); }
        return;
      case 'session_info_update':
        if (u.title) this.emit('meta', { title: u.title });
        return;
      default:
        return; // available_commands_update and anything newer
    }
  }

  endTool(u, history = {}) {
    const name = this.tools.get(u.toolCallId) || toolName(u.title);
    this.tools.delete(u.toolCallId);
    const streamed = this.toolOut.get(u.toolCallId) || '';
    this.toolOut.delete(u.toolCallId);
    // Codex: the output came beside the call (terminal_output_delta); its rawOutput is then only {"exit_code":0}.
    // Grok 1.x wraps an MCP tool's answer: { type: 'MCP', output: { OkayOutput: '<text>' } or { Error: '<text>' } }.
    const wrapped = u.rawOutput && typeof u.rawOutput === 'object' && u.rawOutput.output && typeof u.rawOutput.output === 'object' ? u.rawOutput.output : null;
    const inner = wrapped ? (wrapped.OkayOutput ?? wrapped.Error ?? null) : null;
    const raw = inner != null ? (typeof inner === 'string' ? inner : JSON.stringify(inner))
      : u.rawOutput != null ? (typeof u.rawOutput === 'string' ? u.rawOutput : JSON.stringify(u.rawOutput)) : '';
    const output = contentText(u.content) || (streamed.trim() ? streamed.replace(/\r\n/g, '\n').trim() : '') || (/^\{"exit_code":0\}$/.test(raw) ? '' : raw);
    const exit = u._meta?.terminal_exit?.exit_code;
    this.emit('tool.end', { toolUseId: u.toolCallId, name, isError: u.status === 'failed' || (typeof exit === 'number' && exit !== 0) || (wrapped?.Error != null), output: clip(output, 2000), ...history });
  }

  /** A Codex subagent started, resumed, stopped or finished: the helper body the page draws for Claude's Agent calls. */
  onSubagent({ id, name, action }) {
    const running = this.subagents.get(id);
    if (action === 'Start' || action === 'Interact with') {
      if (running) return;
      const s = { toolUseId: id, taskId: null, description: name, subagentType: 'codex', startedAt: Date.now(), background: true };
      this.subagents.set(id, s);
      this.emit('subagent.start', { toolUseId: id, taskId: null, description: name, subagentType: 'codex', prompt: '', model: null, background: true });
      return;
    }
    if (!running) return;
    this.subagents.delete(id);
    this.emit('subagent.end', { toolUseId: id, taskId: null, status: action === 'Complete' ? 'completed' : 'stopped', summary: '', usage: null });
  }

  /** The process ended: its helpers end with it. */
  endSubagents() {
    for (const id of [...this.subagents.keys()]) this.onSubagent({ id, action: 'Interrupt' });
    this.toolOut.clear();
  }

  /** The streamed assistant text so far becomes one `text` event (before a tool call, and at the end of a turn). */
  flushText(extra = {}) {
    const msg = this.msg;
    this.msg = null;
    if (!msg || !msg.text.trim()) return;
    this.lastText = msg.text;
    this.emit('text', { messageId: msg.id, text: msg.text, parentToolUseId: null, model: this.resolvedModel, ...extra });
  }

  onPermission(rpcId, params) {
    const tc = params.toolCall || {};
    const requestId = `hermes-perm-${rpcId}`;
    const entry = { requestId, rpcId, toolCall: tc, options: Array.isArray(params.options) ? params.options : [], receivedAt: Date.now() };
    this.hub.log(`[${this.name}] asks: ${clip(String(tc.title || "?"), 80)} (options ${entry.options.map((o) => `${o.optionId}/${o.kind}`).join(", ")})`);
    // Hermes denies by itself after 60 s and says nothing: the card goes away then too. Other agents (Codex, Grok,
    // Gemini) wait for the answer as long as it takes, like a Claude villager's card (Merge Goat, 28 Nov: dropping the
    // card there would leave the agent waiting on a question nobody can see); an interrupt answers it "cancelled".
    if (this.runtime === 'hermes') entry.timer = setTimeout(() => {
      if (this.permissions.get(requestId) !== entry) return;
      this.permissions.delete(requestId);
      this.emit('permission.resolved', { requestId, behavior: 'expired', toolName: toolName(tc.title) });
      this.emit('notice', { subtype: 'permission', text: `Hermes denied "${clip(String(tc.title || 'a command'), 120)}" by itself: nobody answered within 60 s.` });
      this.recomputeStatus();
    }, PERMISSION_MS);
    entry.timer?.unref?.();
    this.permissions.set(requestId, entry);
    this.emit('permission.request', this.describePermission(entry));
    this.setStatus(STATUS.DECISION, 'permission');
  }

  describePermission(r) {
    const tc = r.toolCall || {};
    const name = toolName(tc.title);
    const always = r.local ? { optionId: 'always', name: 'Allow this tool until the agent restarts' } : r.options.find((o) => o.optionId === 'allow_session');
    return {
      requestId: r.requestId, requestKind: 'permission', toolName: name, toolUseId: tc.toolCallId || null,
      input: tc.rawInput ?? { text: contentText(tc.content) }, summary: clip(String(tc.title || name), 300), description: contentText(tc.content) || null,
      suggestions: always ? [{ type: 'hermes', optionId: always.optionId, label: always.name }] : [], blockedPath: null, decisionReason: null,
      expiresAt: this.runtime === 'hermes' ? r.receivedAt + PERMISSION_MS : null, // Hermes denies by itself after 60 s
    };
  }

  /**
   * The gate's question for a world tool that spends credits or changes worlds: a permission card like any other.
   * Resolves true when the owner allows it. "Allow always" lets that tool through for the rest of this process.
   * Unanswered after ASK_MS it is a no (the agent's own MCP call would time out soon after anyway).
   */
  askTool(name, args) {
    if (this.allowedTools?.has(name)) return Promise.resolve(true);
    const requestId = `oasis-tool-${++this.rpcN}`;
    return new Promise((resolve) => {
      const entry = {
        requestId, local: true, resolve, toolName: `mcp__oasis__${name}`, options: [], receivedAt: Date.now(),
        toolCall: { toolCallId: requestId, title: `mcp__oasis__${name}`, rawInput: args, content: [{ type: 'content', content: { type: 'text', text: `Oasis tool ${name}: it spends credits or changes worlds` } }] },
      };
      entry.timer = setTimeout(() => {
        if (this.permissions.get(requestId) !== entry) return;
        this.permissions.delete(requestId);
        this.emit('permission.resolved', { requestId, behavior: 'expired', toolName: entry.toolName });
        this.recomputeStatus();
        resolve(false);
      }, ASK_MS);
      entry.timer.unref?.();
      this.permissions.set(requestId, entry);
      this.emit('permission.request', this.describePermission(entry));
      this.setStatus(STATUS.DECISION, 'permission');
    });
  }

  /** The owner's answer to a permission card. always: "allow for this session" (Hermes's allow_session). */
  /** After session/cancel, every question the agent still waits on is answered "cancelled" (the ACP rule); the gate's own cards are a no. */
  cancelPermissions() {
    for (const [requestId, req] of [...this.permissions]) {
      clearTimeout(req.timer);
      this.permissions.delete(requestId);
      if (req.local) req.resolve(false);
      else { try { this.write({ jsonrpc: '2.0', id: req.rpcId, result: { outcome: { outcome: 'cancelled' } } }); } catch { /* the process is gone */ } }
      this.emit('permission.resolved', { requestId, behavior: 'cancelled', toolName: req.local ? req.toolName : toolName(req.toolCall?.title) });
    }
  }

  respond(requestId, { behavior, always } = {}) {
    const req = this.permissions.get(requestId);
    if (!req) throw new Error(`no pending request ${requestId}`);
    if (req.local) {
      clearTimeout(req.timer);
      this.permissions.delete(requestId);
      if (behavior === 'allow' && always) (this.allowedTools ||= new Set()).add(req.toolName.replace(/^mcp__oasis__/, ''));
      req.resolve(behavior === 'allow');
      this.emit('permission.resolved', { requestId, behavior, toolName: req.toolName });
      this.recomputeStatus();
      return { ok: true };
    }
    // Hermes's option ids first (allow_session is "for this session"), else the standard ACP kinds any agent uses.
    const byId = (id) => req.options.find((o) => o.optionId === id)?.optionId;
    const byKind = (kind) => req.options.find((o) => o.kind === kind)?.optionId;
    const optionId = behavior === 'allow'
      ? (always && (byId('allow_session') || byKind('allow_always'))) || byId('allow_once') || byKind('allow_once') || req.options[0]?.optionId
      // Codex offers two noes: "decline" (continue without running it) and "cancel" (stop the turn). The Oasis's deny
      // means the first, as for a Claude villager; stopping is what the interrupt is for.
      : byId('deny') || byId('decline') || req.options.find((o) => o.kind === 'reject_once' && o.optionId !== 'cancel')?.optionId || byKind('reject_once') || byKind('reject_always');
    if (!optionId) throw new Error(`${this.label} offered no option for "${behavior}"`);
    this.write({ jsonrpc: '2.0', id: req.rpcId, result: { outcome: { outcome: 'selected', optionId } } });
    clearTimeout(req.timer);
    this.permissions.delete(requestId);
    this.emit('permission.resolved', { requestId, behavior, toolName: toolName(req.toolCall?.title) });
    this.recomputeStatus();
    return { ok: true };
  }

  // ------------------------------------------------------------------ status
  setStatus(status, reason) {
    if (status === this.status && reason === this.statusReason) return;
    this.status = status;
    this.statusReason = reason;
    this.emit('status', { status, reason });
  }

  recomputeStatus() {
    if (!this.proc) return;
    if (this.permissions.size) return this.setStatus(STATUS.DECISION, 'permission');
    if (this.turnRunning) return this.setStatus(STATUS.WORKING, 'turn running');
    if (!this.isReady) return this.setStatus(STATUS.WORKING, `opening the ${this.label} session`);
    if (this.pendingUser.size) return this.setStatus(STATUS.WORKING, `${this.pendingUser.size} queued message(s)`);
    const o = this.lastOutcome;
    if (!o) return this.setStatus(STATUS.IDLE, 'ready');
    if (o.outcome === 'error') return this.setStatus(STATUS.ERROR, o.reason);
    if (o.outcome === 'needs-decision') return this.setStatus(STATUS.DECISION, o.reason);
    return this.setStatus(STATUS.WAITING, o.reason);
  }

  // ------------------------------------------------------------------ messages
  send(text, { priority, voice, images, source, scheduled, from: given } = {}) {
    const pictures = Array.isArray(images) ? images : [];
    if ((!text || !text.trim()) && !pictures.length) return Promise.reject(new Error('empty message'));
    const uuid = randomUUID();
    const kept = pictures.filter((p) => p.path).map((p) => ({ path: p.path, mediaType: p.mediaType, name: p.name }));
    this.hub.journal?.queue(this.id, { uuid, text: text || '', ...(priority ? { priority } : {}), ...(source ? { source } : {}), ...(kept.length ? { images: kept } : {}), ...(scheduled ? { scheduled } : {}) });
    this.inFlight.add(uuid);
    if (scheduled) this.scheduledPending = uuid;
    else if (this.scheduledRun || this.scheduledPending) this.scheduledMixed = true;
    const run = this.sendChain.then(() => this.sendNow(text || '', { uuid, priority, voice, images: pictures, scheduled, from: given }));
    this.sendChain = run.then(() => { this.inFlight.delete(uuid); }, () => {
      this.inFlight.delete(uuid);
      if (!this.hub.stopping?.()) this.hub.journal?.done(this.id, uuid);
    });
    return run;
  }

  async sendNow(text, opts = {}) {
    if (!this.proc) {
      this.start();
      if (!this.proc) throw new Error(this.statusReason);
      await this.flushLeftovers();
    }
    return this.deliver(text, opts);
  }

  /** After a start: what the journal still holds for this agent goes out first, oldest first. */
  async flushLeftovers({ resume = false } = {}) {
    const journal = this.hub.journal;
    if (!journal) return { resumed: false, delivered: 0 };
    if (resume && !journal.queuedFor(this.id).some((e) => e.resume)) {
      journal.queue(this.id, { uuid: randomUUID(), text: RESUME_TEXT, resume: true }, { first: true });
    }
    const left = journal.queuedFor(this.id).filter((e) => !this.inFlight.has(e.uuid) && !this.pendingUser.has(e.uuid));
    let resumed = false;
    let delivered = 0;
    for (const e of left) {
      try {
        if (e.scheduled) this.scheduledPending = e.uuid;
        await this.deliver(e.text, { uuid: e.uuid, images: loadPictures(e.images), resume: e.resume === true, scheduled: e.scheduled || null });
        if (e.resume) resumed = true; else delivered += 1;
      } catch (err) {
        this.hub.log(`[${this.name}] a queued message could not go out again (${err.message}); it stays for the next start`);
        break;
      }
    }
    return { resumed, delivered };
  }

  /** Into the queue; it goes to Hermes when the session is open and no turn runs (pump). */
  /** priority "now" (the composer's Urgent): a running turn is cancelled and this goes out next, as Claude Code does. */
  async deliver(text, { uuid = randomUUID(), priority, voice, images = [], resume = false, scheduled = null, from: given = null } = {}) {
    if (!this.proc) throw new Error(this.statusReason || 'agent process not running');
    let picture = null;
    if (this.eyes && this.hub.eyes && !resume && !scheduled) {
      try { picture = await this.hub.eyes(this.id); } catch { picture = null; }
      if (!this.proc) throw new Error(this.statusReason || 'agent process not running');
    }
    this.sentSinceStart = true;
    const turnWasRunning = this.turnRunning;
    this.pendingUser.set(uuid, { text, sentAt: Date.now(), turnWasRunning, turnIndex: this.turnIndex });
    this.queue.push({ uuid, text, images, picture, resume, scheduled, ...(given ? { from: given } : {}) });
    const shown = images.map((p) => ({ fileId: p.fileId, name: p.name, mediaType: p.mediaType }));
    const urgent = priority === 'now' && this.turnRunning;
    const stamped = readOriginLine(text);
    const from = resume ? { kind: 'resume' } : scheduled ? { kind: 'schedule', name: scheduled.label || 'scheduled' } : given || (stamped ? fromWords(stamped.words) : { kind: 'owner', via: 'page' });
    this.emit('user.sent', { uuid, text, from, midTurn: turnWasRunning, priority: urgent ? 'now' : 'next', ...(picture?.data ? { eyes: true } : {}), ...(voice ? { voice } : {}), ...(shown.length ? { images: shown } : {}), ...(resume ? { auto: 'resume' } : {}), ...(scheduled ? { auto: 'schedule', scheduled: scheduled.label || 'scheduled' } : {}) });
    if (resume) {
      this.resumedAt = Date.now();
      this.emit('notice', { subtype: 'resumed', text: 'The engine restarted while this agent was working: it was told to carry on.' });
    }
    if (this.permissions.size) this.recomputeStatus();
    else this.setStatus(STATUS.WORKING, resume ? RESUMED_REASON : scheduled ? 'woke up on its schedule' : urgent ? 'urgent: stopping its turn to read this' : turnWasRunning ? 'message queued for the next turn' : 'message sent');
    // Urgent: stop the running turn (the prompt resolves "cancelled", endTurn pumps the queue, this goes out next).
    if (urgent) {
      this.interrupted = true;
      try { this.notify('session/cancel', { sessionId: this.sessionId }); } catch { /* the turn ends on its own; this still goes out next */ }
      this.cancelPermissions();
    }
    this.pump();
    return { uuid, midTurn: turnWasRunning };
  }

  /** The prompt for one turn: every queued message, with the engine's notes (voice, who you are) at the end. */
  compose(items) {
    const blocks = [];
    for (const it of items) {
      if (it.scheduled?.note) blocks.push({ type: 'text', text: it.scheduled.note });
      if (it.text) blocks.push({ type: 'text', text: it.text });
      for (const p of it.images || []) if (p.data) blocks.push({ type: 'image', mimeType: p.mediaType, data: p.data });
      if (it.picture?.data) {
        blocks.push({ type: 'image', mimeType: it.picture.mediaType || 'image/jpeg', data: it.picture.data });
        blocks.push({ type: 'text', text: '[Oasis eyes: what your avatar sees from its desk in the village as the owner says this.]' });
      }
    }
    // The first message of each session, whoever it is from: its memory index and the Oasis-today page, handed in once
    // (memory.js handInNote; Anorak 3 Dec 11:45). Kept per session id, so a restart that loads the session repeats nothing.
    if (!this.remote && this.sessionId && this.handedIn !== this.sessionId && !items.every((it) => isCommand(it.text))) {
      let note = null;
      try { note = handInNote({ memoryDir: memoryDirFor(this.cwd), todayFile: oasisTodayFile() }); } catch { note = null; }
      if (note) blocks.push({ type: 'text', text: note });
      this.handedIn = this.sessionId;
      this.persist();
    }
    const owner = items.some((it) => !it.resume && !/^\s*\/[a-z]/i.test(it.text || ''));
    // Whose words these are (origin.js; Anorak 3 Dec 11:28): his own turn is read aloud to him; village talk is not,
    // unless the agent marks its reply <for-owner/>.
    const fromOwner = items.some((it) => !it.resume && !it.scheduled && !/^\s*\/[a-z]/i.test(it.text || '') && (it.from ? it.from.kind === 'owner' : (() => { const st = readOriginLine(it.text || ''); return !st || fromWords(st.words).kind === 'owner'; })()));
    if (owner) {
      // Say.mjs only when an agent wrote (not a job, a script or a schedule; Tyler, 6 Dec). Main reads this.turnFrom; this
      // line has no such field, so the turn's sender is the first item's that is not the owner (a schedule: none, the job note).
      const turnFrom = items.map((it) => (it.resume || it.scheduled ? null : it.from || (() => { const st = readOriginLine(it.text || ''); return st ? fromWords(st.words) : null; })()))
        .find((f) => f && f.kind !== 'owner') || null;
      const voiceNote = !fromOwner ? (this.speak ? villageNoteFor(turnFrom, true) : null) : this.speak ? VOICE_NOTE : this.speakWentOff ? VOICE_OFF_NOTE : null;
      if (fromOwner) this.speakWentOff = false;
      if (voiceNote) blocks.push({ type: 'text', text: voiceNote });
      if (this.hub.character) {
        let you = null;
        try { you = this.hub.character(this); } catch { you = null; }
        if (you?.note && (this.youDue || you.stamp !== this.youStamp)) {
          blocks.push({ type: 'text', text: you.note });
          // At a start, the village too (who else is here, how to write to them, the working notes): a Claude
          // villager knows that by itself, this agent would not (index.js villageFor).
          if (this.youDue && !this.remote && this.hub.village) { try { const v = this.hub.village(this); if (v?.note) blocks.push({ type: 'text', text: v.note }); } catch { /* without it */ } }
          this.youDue = false;
          this.youStamp = you.stamp;
        }
      }
      if (voiceNote === VOICE_NOTE && !this.voiceChoice && !this.voiceOffered) {
        this.voiceOffered = true;
        this.persist();
        blocks.push({ type: 'text', text: voicePickNote(VOICE_SCRIPT) });
      }
    }
    return blocks;
  }

  pump() {
    if (!this.proc || !this.isReady || this.turnRunning || !this.queue.length) return;
    // Everything waiting goes as one prompt, except a slash command, which goes alone.
    const cut = isCommand(this.queue[0].text) ? 1 : this.queue.findIndex((it) => isCommand(it.text));
    const items = this.queue.splice(0, cut > 0 ? cut : this.queue.length);
    const prompt = this.compose(items);
    const proc = this.proc;
    this.turnRunning = true;
    this.turnIndex += 1;
    this.interrupted = false;
    this.lastText = '';
    this.msg = null;
    if (!this.turnOpenAt) this.turnOpenAt = Date.now();
    const startedAt = Date.now();
    // The messages stay in the journal until the turn ends: Hermes saves a conversation only when its turn is over,
    // so a turn cut off by a crash or a restart has to be delivered again.
    this.turnItems = items.map((it) => it.uuid);
    for (const it of items) {
      const p = this.pendingUser.get(it.uuid);
      this.pendingUser.delete(it.uuid);
      if (it.uuid === this.scheduledPending) { this.scheduledPending = null; this.scheduledRun = true; }
      this.emit('user.consumed', { uuid: it.uuid, folded: false, waitedMs: p ? Date.now() - p.sentAt : 0 });
    }
    this.persist();
    this.setStatus(STATUS.WORKING, 'turn started');
    // A turn whose process went away is onExit's (this.proc changed): no turn.end, turnOpenAt kept.
    this.call('session/prompt', { sessionId: this.sessionId, prompt }, 0).then(
      (r) => { if (this.proc === proc) this.endTurn({ stopReason: r?.stopReason || 'end_turn', usage: r?.usage || null, startedAt }); },
      (err) => { if (this.proc === proc) this.endTurn({ error: err.message, startedAt }); },
    );
  }

  endTurn({ stopReason, usage, error, startedAt }) {
    this.flushText();
    for (const uuid of this.turnItems || []) this.hub.journal?.done(this.id, uuid);
    this.turnItems = [];
    for (const [id, p] of this.permissions) { clearTimeout(p.timer); this.emit('permission.resolved', { requestId: id, behavior: 'cancelled' }); }
    this.permissions.clear();
    const interrupted = this.interrupted || stopReason === 'cancelled';
    let outcome;
    if (error && !interrupted) outcome = { outcome: 'error', reason: clip(error, 200) };
    else if (interrupted) outcome = { outcome: 'done-waiting', reason: 'interrupted' };
    else if (/\?\s*(\*\*)?\s*$/.test(this.lastText.replace(/<spoken>[\s\S]*?<\/spoken>\s*$/i, '').trim())) outcome = { outcome: 'needs-decision', reason: 'question-text' };
    else outcome = { outcome: 'done-waiting', reason: stopReason === 'end_turn' ? 'end_turn' : stopReason };
    let ev = {
      subtype: error && !interrupted ? 'error_during_execution' : 'success',
      isError: !!error && !interrupted,
      ...outcome,
      result: clip(this.lastText || error || '', 2000),
      durationMs: Date.now() - startedAt,
      durationApiMs: null,
      numTurns: null,
      usage: usage ? { input: usage.inputTokens ?? null, output: usage.outputTokens ?? null, cacheRead: usage.cachedReadTokens ?? null, cacheCreation: null } : null,
      // ACP reports tokens, not money: an estimate from list prices (PRICES), 0 for a local model.
      costUsd: estimateCost(this.resolvedModel || this.model, usage),
      costEstimated: true,
      totalCostUsd: (this.spentUsd = (this.spentUsd || 0) + estimateCost(this.resolvedModel || this.model, usage)),
      contextTokens: this.lastContext?.usedTokens ?? null,
      contextWindow: this.lastContext?.maxTokens ?? null,
      model: this.resolvedModel,
      permissionDenials: [],
      terminalReason: stopReason || null,
      stopReason: stopReason || null,
      runtime: this.runtime,
    };
    if (this.scheduledRun && !this.scheduledMixed) ev = { ...ev, scheduled: true };
    this.lastOutcome = { ...ev, at: Date.now() };
    this.turnRunning = false;
    this.turnOpenAt = null;
    this.resumedAt = null;
    this.scheduledRun = false;
    this.scheduledMixed = false;
    this.interrupted = false;
    this.emit('turn.end', ev);
    this.persist();
    this.recomputeStatus();
    if (this.queue.length) this.pump();
    else if (this.hub.scheduleCheck) setTimeout(() => this.hub.scheduleCheck(this), 1500).unref?.();
  }

  // ------------------------------------------------------------------ commands
  async interrupt({ cancelQueued = false } = {}) {
    if (!this.proc) return { ok: false, error: 'not running' };
    if (cancelQueued) {
      for (const it of this.queue.splice(0)) {
        const p = this.pendingUser.get(it.uuid);
        this.pendingUser.delete(it.uuid);
        this.hub.journal?.done(this.id, it.uuid);
        this.emit('user.consumed', { uuid: it.uuid, folded: false, waitedMs: p ? Date.now() - p.sentAt : 0, dropped: 'cancelled' });
      }
    }
    if (this.turnRunning) {
      this.interrupted = true;
      try { this.notify('session/cancel', { sessionId: this.sessionId }); } catch (e) { return { ok: false, error: e.message }; }
      this.cancelPermissions();
    }
    this.emit('notice', { subtype: 'interrupt', text: this.turnRunning ? `Interrupt sent${this.queue.length ? `, ${this.queue.length} message(s) still queued` : ''}` : 'Nothing to interrupt' });
    this.recomputeStatus();
    return { ok: true, data: { still_queued: this.queue.map((it) => it.uuid) } };
  }

  /** The row of a model (its base id) in the tool's own list, or null. */
  modelRow(model) {
    const { base } = splitModelId(model);
    return (this.models || []).find((m) => m.value === base) || null;
  }

  /**
   * A model and an effort onto the running session, apart: Codex lists each effort as base[effort], so one set_model;
   * Grok takes its model, then its effort option. Only what changed is sent.
   */
  async applyModelAndEffort(model, effort) {
    if (!this.sessionId || !model) return;
    const { base, effort: inId } = splitModelId(model);
    const row = this.modelRow(base);
    const want = effortFor(row, effort || inId || this.resolvedEffort);
    if (row?.efforts?.length && !this.effortOption) {
      const id = want ? `${base}[${want}]` : base;
      if (base !== this.resolvedModel || want !== this.resolvedEffort) {
        await this.call('session/set_model', { sessionId: this.sessionId, modelId: id });
        this.resolvedModel = base; this.resolvedEffort = want;
      }
      return;
    }
    if (base !== this.resolvedModel) { await this.call('session/set_model', { sessionId: this.sessionId, modelId: base }); this.resolvedModel = base; }
    if (this.effortOption && want && want !== this.resolvedEffort) {
      // Grok answers with its options as they now are: the effort it reports is the one it confirmed.
      const res = await this.call('session/set_config_option', { sessionId: this.sessionId, configId: this.effortOption, value: want });
      const now = (Array.isArray(res?.configOptions) ? res.configOptions : []).find((o) => o?.id === this.effortOption)?.currentValue;
      this.resolvedEffort = typeof now === 'string' ? now : want;
    }
  }

  /** The models this agent's own harness lists (a running session's, else the last one seen for its runtime). */
  knownModelIds() {
    if (this.modelIds?.length) return this.modelIds;
    const seen = this.runtime !== 'hermes' ? seenModels.get(this.runtime) : null;
    return seen?.list ? [...seen.list.map((m) => m.id), ...seen.list.flatMap((m) => (m.efforts || []).map((e) => `${m.id}[${e}]`))] : [];
  }

  async setModel(model) {
    // Only its own harness's models (the owner, 2 Dec 07:44: "Grok agents only use the models available through Grok").
    const fits = modelFitsHarness(this.runtime, model, this.knownModelIds());
    if (!fits.ok) return { ok: false, error: fits.why };
    const { base, effort } = splitModelId(model);
    if (effort) this.effort = effort;
    if (!this.proc || !this.isReady) { this.model = base; this.persist(); this.emit('model', { model: base, applied: 'on next start' }); return { ok: true, data: { model: base } }; }
    try {
      await this.applyModelAndEffort(base, this.effort);
    } catch (e) { return { ok: false, error: e.message }; }
    this.model = base;
    this.persist();
    this.emit('model', { model: base, resolved: this.resolvedModel, resolvedEffort: this.resolvedEffort });
    return { ok: true, data: { model: base, effort: this.resolvedEffort } };
  }

  async setPermissionMode(mode) {
    const modeId = this.modeIdFor(mode);
    if (!modeId) return { ok: false, error: `${this.label} has the modes ${(this.availableModes || ['default', 'accept_edits', 'dont_ask']).join(', ')} (not "${mode}")` };
    if (!this.proc || !this.isReady) { this.permissionMode = modeId; this.persist(); this.emit('mode', { permissionMode: modeId, applied: 'on next start' }); return { ok: true }; }
    try {
      await this.call('session/set_mode', { sessionId: this.sessionId, modeId });
    } catch (e) { return { ok: false, error: e.message }; }
    this.permissionMode = modeId;
    this.effectivePermissionMode = modeId;
    this.persist();
    this.emit('mode', { permissionMode: modeId });
    return { ok: true };
  }

  /** Its effort, apart from its model: only one its current model offers; the next turn runs with it. */
  async setEffort(effort) {
    const level = effort && effort !== 'default' ? String(effort) : null;
    const row = this.modelRow(this.model || this.resolvedModel);
    if (this.models && !row?.efforts?.length) return { ok: false, error: `${this.label}'s ${this.resolvedModel || 'model'} has no effort setting` };
    if (level && row && !row.efforts.includes(level)) return { ok: false, error: `${row.displayName} takes ${row.efforts.join(', ')} (not "${level}")` };
    this.effort = level;
    if (!this.proc || !this.isReady) { this.persist(); this.emit('effort', { effort: level, applied: 'on next start' }); return { ok: true, data: { effort: level } }; }
    try {
      await this.applyModelAndEffort(this.model || this.resolvedModel, level || effortFor(row, null));
    } catch (e) { return { ok: false, error: e.message }; }
    this.persist();
    this.emit('effort', { effort: level, resolvedEffort: this.resolvedEffort });
    return { ok: true, data: { effort: level, resolvedEffort: this.resolvedEffort } };
  }
  setChrome() { return { ok: false, error: 'Claude in Chrome is for Claude Code agents' }; }

  setVoiceChoice(voice) {
    if (voice != null && !isVoiceKey(voice)) return { ok: false, error: `unknown voice "${voice}" (run scripts/voice.mjs list)` };
    this.voiceChoice = voice || null;
    this.voiceOffered = true;
    this.persist();
    this.emit('voice', { voiceChoice: this.voiceChoice });
    return { ok: true, data: { voiceChoice: this.voiceChoice } };
  }

  setSpeak(on) {
    this.speakWentOff = this.speak && !on;
    this.speak = !!on;
    this.speakSet = true;
    this.persist();
    this.emit('speak', { speak: this.speak });
    return { ok: true, data: { speak: this.speak } };
  }

  setEyes(on) {
    this.eyes = !!on;
    this.persist();
    this.emit('eyes', { eyes: this.eyes });
    return { ok: true, data: { eyes: this.eyes } };
  }

  /** The context meter comes with Hermes's usage updates; this only repeats the last one. */
  async refreshContext() {
    if (this.lastContext) this.emit('context', this.lastContext);
    return { ok: true, data: this.lastContext };
  }

  kill({ now = false } = {}) {
    clearTimeout(this.reconnect.timer);
    this.reconnect.timer = null;
    this.reconnect.tries = 0;
    if (!this.proc) { this.setStatus(STATUS.IDLE, 'stopped'); return; }
    this.killing = true;
    const proc = this.proc;
    if (now) { killTree(proc); return; }
    // Closing stdin ends `hermes acp` by itself (seen: exit 0 within a second).
    try { proc.stdin.end(); } catch { /* ignore */ }
    setTimeout(() => { if (this.proc === proc) killTree(proc); }, 3000);
  }
}

/** On Windows the venv's hermes.exe is a launcher with python.exe under it: stop the whole tree. */
function killTree(proc) {
  const plain = () => { try { proc.kill(); } catch { /* gone */ } };
  if (process.platform === 'win32' && proc.pid) {
    try {
      const tk = spawn('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      tk.on('error', plain);
      tk.on('exit', (code) => { if (code !== 0 && proc.exitCode === null) plain(); });
      return;
    } catch { /* fall through */ }
  }
  plain();
}

/** Pictures of a journal entry, read back from the files the page's upload left (as agent.js does). */
function loadPictures(images) {
  const out = [];
  for (const p of Array.isArray(images) ? images : []) {
    try {
      const data = fs.readFileSync(p.path).toString('base64');
      out.push({ data, mediaType: p.mediaType, name: p.name, path: p.path, fileId: registerAttachment(p.path, p.mediaType, true) });
    } catch { /* gone */ }
  }
  return out;
}
