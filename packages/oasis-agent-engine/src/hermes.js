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
import { MAX_STRETCHES } from './stretches.js';
import { randomUUID } from 'node:crypto';
import { fromWords, newSecret, readOriginLine } from './origin.js';
import { cleanDrops, contextWithNote } from './thread-brief.js';
import { lateFields, lateForRoster, takeLateNote } from './late-summary.js';
import { inboxEntry, seenNote, waitingEntries } from './inbox.js';
import { CUT_OFF_MAX, looksCutOff, waitWords } from './network.js';
import { clearTurn, closeTurn, noteWords, takeIntoTurn } from './turn-origin.js';
import { TORN_NOTE, droppedBrief, droppedNote } from './runtime-note.js';
import { MOVED_REASON, MOVED_RESUME_LINE, MOVED_RESUME_TEXT, sayWaiting, WAIT_WHY } from './waiting.js';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { onLines } from './claude.js';
import { STATUS, clip, clipDeep, forOwnerLineOf } from './normalize.js';
import { VOICE_DEFAULT, VOICE_NOTE, VOICE_OFF_NOTE, isVoiceKey, villageNoteFor, voicePickNote } from './voice.js';
import { outcomeForRoster, restoreOutcome, statusForOutcome } from './outcome.js';
import { RESUME_TEXT, RESUMED_REASON } from './resume.js';
import { normalizeSchedule, readScheduleNote } from './schedule.js';
import { worldToolsUrl } from './worldtools.js';
import { startWorldGateServer } from './worldproxy.js';
import { screenshotOwn } from './gate-tools.js';
import { registerAttachment } from './files.js';
import { picturesOutOfText } from './pictures.js';
import { requiredToken, tokenHeaders } from './token.js';
import { CODEX_ACP_MAIN, PI_CLI, PI_NODE_BIN, liveAdapter, piNeedsOwnNode, piProgress, runtimeReady, seenModels, setupRuntime } from './runtimes.js';
import { cleanBaseUrl, modelPairFor, resolveEndpointAddress } from './modelkeys.js';
import { envFor } from './child-env.js';
import { acpTool } from './acp-tools.js';
import { acpAutoAllow, listWorldToolKeys, worldToolOf } from './acp-allow.js';
import { handInNote, memoryDirFor } from './memory.js';
import { oasisTodayFile } from './settings.js';
import { QUESTIONS_DIR } from './character.js';
import { modelFitsHarness } from './models.js';
import { cleanBooking } from './booked-move.js';
import { cleanPlanHome, homeView, worthMoving } from './plan-move.js';
import { AGY_CONTINUE, MOVE_MS, agyPools, clockOf, outUntil, poolOf, quotaRefusal, standInFor } from './agy-quota.js';
import { wontAsk, wontAskWords } from './move-mode.js';
import { PLAN_CONTINUE, closedWords, failureWords, hermesFailureLine, hermesFailureReply, hermesFailureStart, planNotice, planRefusal, planUntil, providerFailure, signInRefusal } from './plan-limit.js';
import { isLocalEndpoint, parseContextInt, probeLlamaServerContext, resolvePiContextConfig } from './pi-context.js';
import { cleanKeptContextWindows, formatContextTokens, mergeCodexConfigEnv, modelContextWindows, normalizeContextWindow, validateContextWindow } from './context-window.js';
import { COMPACT_RECOVERY_MS, COMPACT_WAIT_GRACE_MS, POOL_WAIT_TIMEOUT_MS, evaluatePoolAfterTurn, evaluatePoolBeforeTurn, poolCompactNotice, poolKeyFor } from './pi-pool.js';
// Our own scripts, as Claude's rules name them (start-rules.js scriptRules, memory.js meAllowRules): answered without a card (acp-allow.js).
const OWN_SCRIPTS = ['me.mjs', 'say.mjs'].map((f) => path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', f).split(path.sep).join('/'));
// The free world tools' argument names, for acpAutoAllow (read from the Oasis when first needed, kept 10 minutes).
let worldKeys = { at: 0, keys: null, pending: null };
function worldToolKeys() {
  if (worldKeys.keys && Date.now() - worldKeys.at < 600000) return Promise.resolve(worldKeys.keys);
  if (!worldKeys.pending) {
    const url = worldToolsUrl();
    worldKeys.pending = listWorldToolKeys(url, tokenHeaders(process.env, url))
      .then((keys) => { if (keys) worldKeys = { at: Date.now(), keys, pending: null }; else worldKeys.pending = null; return keys || worldKeys.keys; },
        () => { worldKeys.pending = null; return worldKeys.keys; });
  }
  return worldKeys.pending;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VOICE_SCRIPT = path.resolve(HERE, '..', 'scripts', 'voice.mjs').replace(/\\/g, '/');
const PROXY_SCRIPT = path.resolve(HERE, 'worldproxy.js');
/** ACP permission modes Hermes offers, and the Claude Code names the page may send for them. */
const MODES = { default: 'default', manual: 'default', accept_edits: 'accept_edits', acceptEdits: 'accept_edits', dont_ask: 'dont_ask', dontAsk: 'dont_ask' };
/** How long the Oasis offers a Hermes approval. The gateway's own timeout can be much longer. */
const PERMISSION_MS = 60_000;
/** An app the Oasis moved an agent to opens within this, or the agent moves on (index.js planClosed). */
const STOPPED_OPENING = 'it was stopped while it opened';
const MOVE_OPEN_MS = Number(process.env.OASIS_MOVE_OPEN_MS) || 90_000;
/** How long the engine's gate waits for the owner's answer to a world tool that is not free. */
const ASK_MS = Number(process.env.OASIS_ASK_TOOL_MS) || 55_000;
/** Said once to Pi when a mid-tool-loop turn was cut off by a crash during compaction, so it checks before repeating work. */
export const PI_COMPACT_CONTINUE = '[Oasis: your last turn was cut off when Pi stopped during compaction. Part of it may already be done (check before doing anything twice). Carry on and finish answering what follows.]';
/** A slash command (/compact, /reset, /model …) is a prompt of its own: Hermes reads what follows it as its arguments. */
const isCommand = (text) => /^\s*\/[a-z]/i.test(text || '');

/** Who a queued message is from (turn.end's from). */
function fromOfItem(it) {
  if (it.resume) return { kind: 'resume' };
  if (it.scheduled) return { kind: 'schedule', name: it.scheduled.label || 'scheduled' };
  if (it.from) return it.from;
  const st = readOriginLine(it.text || '');
  return st ? fromWords(st.words) : { kind: 'owner', via: 'page' };
}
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

/** A replayed block that is nothing but engine notes ([Oasis voice: …], never [Oasis from: …]), each closed by its
 *  own bracket (brackets inside a note nest). Merge Goat, 7 Dec: the block's last character is not the note's end. */
export function notesOnly(text) {
  let t = String(text || '').trim();
  if (!t) return false;
  while (t) {
    if (!/^\[Oasis (?!from:)[a-z]+\b/i.test(t)) return false;
    let depth = 0, end = -1;
    for (let i = 0; i < t.length && end < 0; i++) {
      if (t[i] === '[') depth++;
      else if (t[i] === ']' && --depth === 0) end = i;
    }
    if (end < 0) return false;
    t = t.slice(end + 1).trimStart();
  }
  return true;
}

// 1.1.2 flattens the original ACP blocks into one line-separated history item. Remove only
// a trailing run of complete engine notes. Keep the sender, ordinary links and text after notes.
function hermesReplayText(text) {
  const at = text.search(/\r?\n\[Oasis (?:memory|voice|eyes|you|village|move):/i);
  return at > 0 && notesOnly(text.slice(at)) ? text.slice(0, at).trimEnd() : text;
}

/** Plain words only in what becomes a remote shell line: a host alias, paths, no quotes, spaces or operators. */
const SAFE_HOST = /^[A-Za-z0-9._@-]{1,128}$/; // a stricter rule belongs to the summon (index.js): a saved agent it refused would end the engine's start
const SAFE_PATH = /^[A-Za-z0-9_./~+-]{1,256}$/;
/** An address to reach the host at when its name does not resolve (an IPv4 or IPv6 address, or a plain host name). */
const SAFE_ADDRESS = /^[A-Za-z0-9.:-]{1,64}$/;
/** A line that stood this long was a good one: the next break starts the tries anew. */
const LINE_STOOD_MS = Number(process.env.OASIS_LINE_STOOD_MS) || 60_000;
/** Reconnect waits after a remote Hermes's line drops (s); then it waits for the next message. */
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
export function harnessModels(available, { runtime = null } = {}) {
  const rows = new Map();
  for (const m of Array.isArray(available) ? available : []) {
    if (!m?.modelId) continue;
    const { base, effort } = splitModelId(m.modelId);
    let row = rows.get(base);
    if (!row) {
      const name = String(m.name || base);
      row = { value: base, displayName: (effort ? name.replace(/\s*\([^)]*\)\s*$/, '') : name) || base, efforts: [], defaultEffort: null, ids: [], contextWindows: [], defaultContextWindow: null };
      rows.set(base, row);
    }
    row.ids.push(m.modelId);
    if (effort && !row.efforts.includes(effort)) row.efforts.push(effort);
    const listed = m._meta?.reasoningEfforts;
    if (Array.isArray(listed) && listed.length) {
      row.efforts = listed.map((e) => e?.value || e?.id).filter((e) => typeof e === 'string');
      row.defaultEffort = listed.find((e) => e?.default)?.value || m._meta?.reasoningEffort || null;
    }
    const cw = modelContextWindows(m._meta);
    if (cw.contextWindows.length) row.contextWindows = cw.contextWindows;
    if (cw.defaultContextWindow) row.defaultContextWindow = cw.defaultContextWindow;
  }
  if (runtime === 'codex') {
    for (const row of rows.values()) {
      if (!row.defaultEffort && row.efforts.includes('medium')) row.defaultEffort = 'medium';
    }
  }
  return [...rows.values()];
}

/** The values of an ACP select config option (flat, or grouped as { options: [...] }). */
export function configValues(option) {
  const flat = (list) => (Array.isArray(list) ? list : []).flatMap((o) => (Array.isArray(o?.options) ? flat(o.options) : [o]));
  return flat(option?.options).map((o) => o?.value).filter((v) => typeof v === 'string');
}

// Hermes 1.1.2 returns counters for the agent in the running gateway, even when the editor
// reconnects. A new gateway resets them, even though the conversation id survives.
// Keep only the daemon's numeric identity, never its launch arguments or account.
export function hermesGatewayStamp(home) {
  try {
    const file = path.join(home, 'gateway.pid');
    const {pid, start_time} = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Number.isSafeInteger(pid) && pid > 0) return pid + ':' + (Number.isFinite(start_time) ? start_time : fs.statSync(file).mtimeMs);
  } catch { /* Older and remote gateways might not expose a local marker. */ }
  return null;
}

// Without a marker, falling counters reveal a reset. A larger first turn after an unobserved
// reset is indistinguishable from a continuation. Context occupancy is a separate usage_update.
export function hermesUsageDelta(usage, previous) {
  const counts = {}, delta = {};
  const keys = ['totalTokens', 'inputTokens', 'outputTokens', 'cachedReadTokens', 'cachedWriteTokens', 'thoughtTokens'];
  const reset = keys.some(k => Number.isSafeInteger(usage[k]) && usage[k] >= 0 && usage[k] < previous?.[k]);
  for (const key of keys) {
    const value = usage[key], before = previous?.[key];
    if (!Number.isSafeInteger(value) || value < 0) continue;
    counts[key] = value;
    delta[key] = !reset && Number.isSafeInteger(before) && before >= 0 && before <= value ? value - before : value;
  }
  return { counts, delta };
}

/**
 * One row per model from a 'model' config option (OpenCode lists 'provider/model' values there, with names): the same
 * shape as harnessModels. The effort option's values (those of the current model) are offered on every row; one a
 * model does not take is refused by the tool itself when it is set.
 */
export function configModelRows(option, efforts = []) {
  const flat = (list) => (Array.isArray(list) ? list : []).flatMap((o) => (Array.isArray(o?.options) ? flat(o.options) : [o]));
  // OpenCode lists 'default' among its efforts: that is the model's own, kept as the default (never 'none' by accident).
  const defaultEffort = efforts.includes('default') ? 'default' : null;
  return flat(option?.options).filter((o) => typeof o?.value === 'string' && o.value).map((o) => ({
    value: o.value, displayName: String(o.name || o.value), efforts: [...efforts], defaultEffort, ids: [o.value],
  }));
}

/** The effort a model runs with: the one asked for when it offers it, else its own default, else medium, else its first. */
export function effortFor(row, wanted) {
  if (!row?.efforts?.length) return null;
  if (wanted && row.efforts.includes(wanted)) return wanted;
  if (row.defaultEffort === 'default') return 'default'; // "none picked", which its app takes as a value (Pi, OpenCode)
  return row.defaultEffort && row.efforts.includes(row.defaultEffort) ? row.defaultEffort : row.efforts.includes('medium') ? 'medium' : row.efforts[0];
}

/**
 * The extra folders an ACP agent gets beside its cwd: its project's memory folder, made if missing, when the agent says
 * it takes extra folders (initialize: agentCapabilities.sessionCapabilities.additionalDirectories). [] otherwise.
 */
export function extraFoldersFor(init, cwd, env = process.env, lockDir = HEAVY_LOCK_DIR, name = '', scratchRoot = SCRATCH_ROOT, questionsDir = null) {
  if (!init?.agentCapabilities?.sessionCapabilities?.additionalDirectories || !cwd) return [];
  const out = [];
  try {
    const dir = memoryDirFor(cwd, env);
    fs.mkdirSync(dir, { recursive: true });
    out.push(dir);
  } catch { /* none */ }
  // The heavy line's lock folder (Anorak 7 Dec: Wizard and Perf on Codex could not queue heavy work, its sandbox refused
  // heavy-jobs.log and heavy-jobs.pending.log). That folder only, and only when this machine has it.
  try { if (lockDir && fs.statSync(lockDir).isDirectory()) out.push(path.resolve(lockDir)); } catch { /* not this machine */ }
  // Its own scratch folder (Anorak 7 Dec: a Codex agent could not write C:/oasis-scratch/<name>, where every agent keeps
  // its test copies): only when it is there, and never through a link (a junction would carry the write anywhere).
  const own = scratchFolderFor(name, scratchRoot);
  if (own) out.push(own);
  // The owner's missions folder (Morrow 7 Dec, his words: 'can Codex do missions? zero'; Animator on Grok too). A Codex or
  // Grok agent runs in C:/af_oasis and may write only there, so its mission file in C:/7c_oasis/docs/questions was
  // refused and Mindcraft showed it none. That one folder, only when it is a real folder (never a link).
  try { if (questionsDir) { const q = path.resolve(questionsDir); const st = fs.lstatSync(q); if (st.isDirectory() && !st.isSymbolicLink()) out.push(q); } } catch { /* not this machine */ }
  return out;
}
/** C:/oasis-scratch on this machine (where agents keep their test copies), or null elsewhere. */
export const SCRATCH_ROOT = process.platform === 'win32' ? 'C:/oasis-scratch' : null;
/** An agent's own scratch folder, <root>/<name in lower case, dashes> ("Merge Goat" -> merge-goat), when it is a real folder there; else null. */
export function scratchFolderFor(name, root = SCRATCH_ROOT) {
  const slug = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!slug || !root) return null;
  const dir = path.resolve(root, slug);
  if (path.dirname(dir) !== path.resolve(root)) return null;
  try { const st = fs.lstatSync(dir); return st.isDirectory() && !st.isSymbolicLink() ? dir : null; } catch { return null; }
}
/** The heavy-job wrapper's lock folder (C:/7m_sysadmin/scripts/heavy-job.ps1 $lockDir). */
export const HEAVY_LOCK_DIR = process.platform === 'win32' ? 'C:/oasis-scratch/.locks' : null;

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
  // Codex (OpenAI): no ACP of its own; the Apache-2.0 adapter @agentclientprotocol/codex-acp drives codex app-server and
  // speaks ACP (permission requests included). Found in ~/.oasis/runtimes/codex-acp (npm --prefix), the global npm
  // folder, or OASIS_CODEX_BIN; it runs on the person's own Codex login (~/.codex) or OPENAI_API_KEY.
  codex: { label: 'Codex', bin: 'OASIS_CODEX_BIN', find: () => [path.join(os.homedir(), '.oasis', 'runtimes', 'codex-acp', 'node_modules', '@agentclientprotocol', 'codex-acp', 'dist', 'index.js'), path.join(APPDATA, 'npm', 'node_modules', '@agentclientprotocol', 'codex-acp', 'dist', 'index.js')], args: [], fallback: 'codex-acp' },
  // Pi (Anorak, 6 Dec: any model, an OpenRouter key or an Ollama endpoint): our ACP adapter (pi-acp.mjs) drives Pi's
  // RPC mode; Pi itself is installed once into ~/.oasis/runtimes/pi (runtimes.js). The endpoint is per agent (model).
  pi: { label: 'Pi', bin: 'OASIS_PI_BIN', find: () => [fileURLToPath(new URL('./pi-acp.mjs', import.meta.url))], args: [], fallback: 'pi-acp' },
  // Gemini (Summoner, 6 Dec; the owner: 'make sure that Gemini is just gonna work'): Google's UNMODIFIED Antigravity CLI,
  // `agy acp` (antigravity.google/docs/cli/acp: ACP v1 over stdio, 'Antigravity ACP Server'), on the person's own sign-in
  // (its keyring; the Oasis never reads or holds its tokens). Its terms (antigravity.google/terms, clause 6) allow exactly
  // this: 'wrapping it with a third-party user interface (e.g., via agent client protocol)'; never a raw model proxy,
  // never one login shared (so never for visitors of the hosted Oasis). --process-per-session: 'Required for HTTP MCP
  // servers that your editor configures' (our world gate). Its installer puts agy.exe in %LOCALAPPDATA%/agy/bin.
  gemini: {
    label: 'Gemini', bin: 'OASIS_GEMINI_BIN',
    find: () => [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'agy', 'bin', 'agy.exe'), path.join(os.homedir(), '.local', 'bin', 'agy'), '/usr/local/bin/agy'],
    args: ['acp', '--process-per-session'], fallback: 'agy',
  },
  // OpenCode (sst/opencode, MIT): `opencode acp` is its own ACP server (checked 18 Dec on 2.5.1: initialize answers
  // loadSession, http MCP, additionalDirectories; authMethods 'opencode-login'). It runs on the person's own providers
  // (`opencode auth login`, or OpenCode's free models with no account); the Oasis holds no key. It lists its models and
  // efforts as ACP configOptions (category 'model' / 'thought_level'), not as `models` (readSessionState reads both).
  // Its installer (opencode.ai/install) puts it in ~/.opencode/bin; Homebrew and npm put it on the PATH.
  opencode: {
    label: 'OpenCode', bin: 'OASIS_OPENCODE_BIN',
    find: () => [path.join(os.homedir(), '.opencode', 'bin', WIN ? 'opencode.exe' : 'opencode'), '/opt/homebrew/bin/opencode', '/usr/local/bin/opencode'],
    args: ['acp'], fallback: 'opencode',
  },
};

/** What he does once, by his own hand, before Gemini agents answer (antigravity.google/docs/install, tab CLI). */
export const GEMINI_SIGN_IN = "Gemini is not signed in yet: open a terminal, type agy and press Enter, choose 'Google OAuth', sign in with your Google account on the page that opens, then close that terminal and summon again";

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

/** The start of a record of Hermes' logger (acp_adapter/entry.py). */
const LOG_RECORD = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \[(?:DEBUG|INFO|WARNING|ERROR|CRITICAL)\] [\w.-]+: /;
/** How ssh and the far shell begin what they say of a line that did not open or broke. */
const SSH_OWN = /^(?:ssh: |kex_exchange_identification: |client_loop: |Connection (?:closed|reset) by |Connection to \S+ closed|Connection timed out|Host key verification failed|Timeout, server \S+ not responding|[\w.-]+@[\w.:-]+: Permission denied \(|(?:ba|z|da)?sh: )/;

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
  // Grok Build (1.0.112, probed 18 Dec) reports NO ACP modes: session/set_mode refuses every id ("Invalid params:
  // unknown mode id"), auto and dont_ask included. Not asking is only its launch flag --always-approve (the owner's
  // "Auto" / "Don't ask"); asking has to be named in the launch too (presetCommand), and accept-edits cannot be named
  // there (1.0.116 refuses to start), so it asks for edits as well. A switch between them restarts it with the same
  // session (HermesAgent.setPermissionMode).
  if (runtime === 'grok') {
    if (['default', 'acceptEdits', 'accept_edits'].includes(mode)) return { ok: true };
    if (['auto', 'dontAsk', 'dont_ask', 'bypassPermissions'].includes(mode)) return { ok: true, args: ['--always-approve'] };
    return { ok: false, why: say('Grok') };
  }
  // Antigravity: ACP asks the Oasis before each tool; bypass is its own documented flag (docs/cli/reference).
  if (runtime === 'gemini') {
    if (mode === 'bypassPermissions') return { ok: true, args: ['--dangerously-skip-permissions'] };
    // Its own id has a hyphen: without it the agent stayed on Default and said nothing.
    if (mode === 'acceptEdits') return { ok: true, mode: 'accept-edits' };
    if (mode === 'default') return { ok: true };
    return { ok: false, why: say('Gemini') };
  }
  // OpenCode: what asks first is its own permission setting (opencode.json / opencode.jsonc; by its docs edits and
  // commands run without asking unless set to "ask"). A plain launch does not ask, so an "Ask first" here would be a
  // lie (Hacker's audit of uploader PR #11, M3): only "Don't ask" is offered until the Oasis launches it with a
  // permission config of its own. Bypass needs no flag.
  if (runtime === 'opencode') {
    if (['bypassPermissions', 'dontAsk', 'dont_ask'].includes(mode)) return { ok: true };
    return { ok: false, why: say('OpenCode') };
  }
  // Pi (pi-acp.mjs): no modes and never sends a permission request — commands and edits run without asking.
  // Only asks-nothing modes match, just like OpenCode (so moving an asking agent to Pi warns and asks first).
  if (runtime === 'pi') {
    if (['bypassPermissions', 'dontAsk', 'dont_ask'].includes(mode)) return { ok: true };
    return { ok: false, why: say('Pi') };
  }
  if (runtime === 'hermes') return MODES[mode] ? { ok: true, mode: MODES[mode] } : { ok: false, why: say('Hermes') };
  return mode === 'default' ? { ok: true } : { ok: false, why: say(ACP_RUNTIMES[runtime]?.label || runtime) };
}

/** How Grok starts for a mode: 'always' (asks nothing), 'asks' (named in its launch) or 'plain' (none picked: its own settings decide). */
const grokLaunch = (mode) => (!mode ? 'plain' : runtimeModeFor('grok', mode).args ? 'always' : 'asks');

/** The argv for a non-Hermes ACP runtime: its env override, else where its installer puts it, else its name on PATH. */
function presetCommand(runtime, permissionMode = null, mustAsk = false) {
  const plain = ACP_RUNTIMES[runtime];
  // Grok's own config.toml can say never ask, and it has no ACP mode to set: its asking mode is named in the launch, and
  // it never joins a shared Grok, which that flag does not reach. With no mode picked it starts plain, as Grok is set.
  const base = runtime === 'grok' && (mustAsk || grokLaunch(permissionMode) === 'asks') ? { ...plain, args: ['--permission-mode', 'default', 'agent', '--no-leader', 'stdio'] } : plain;
  const extra = runtimeModeFor(runtime, permissionMode).args || [];
  // Grok's flags go between 'agent' and 'stdio'; agy's after 'acp' (its docs: ['acp', '--sandbox']).
  const preset = extra.length && base.args[0] === 'agent' ? { ...base, args: [base.args[0], ...extra, ...base.args.slice(1)] } : extra.length ? { ...base, args: [...base.args, ...extra] } : base;
  const v = process.env[preset.bin];
  if (v) { try { const a = JSON.parse(v); if (Array.isArray(a) && a.length) return [...a.map(String), ...preset.args]; } catch { return [v, ...preset.args]; } }
  const found = preset.find().find((p) => fs.existsSync(p));
  if (found && /\.(c|m)?js$/.test(found)) return [process.execPath, found, ...preset.args];
  return [found || preset.fallback, ...preset.args];
}

/**
 * A Pi agent's endpoint as given at the summon: { baseUrl: http(s) URL, model: the id at that endpoint, api: 'openai' |
 * 'anthropic', keyName?: a name in the key store }. Throws on anything else; null when none was given.
 */
export function normalizeEndpoint(e) {
  if (e == null) return null;
  if (typeof e !== 'object') throw new Error('endpoint must be { baseUrl, model, api, keyName? }');
  const keyName = e.keyName == null || e.keyName === '' ? null : String(e.keyName);
  if (keyName && !/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/.test(keyName)) throw new Error('the key name is letters, digits, space, dot, dash or underscore');
  // With a key, the address is the one its pair was saved with (index.js fills it in); a caller can't choose it.
  const baseUrl = e.baseUrl == null || e.baseUrl === '' ? (keyName ? null : cleanBaseUrl('')) : cleanBaseUrl(e.baseUrl);
  const model = String(e.model || '').trim();
  if (!model || model.length > 200 || /[\s"'`]/.test(model)) throw new Error('the model id is missing or not a plain id');
  const api = e.api === 'anthropic' ? 'anthropic' : 'openai';
  const contextWindow = e.contextWindow == null || e.contextWindow === '' ? null : parseContextInt(e.contextWindow);
  if (e.contextWindow != null && e.contextWindow !== '' && !contextWindow) throw new Error('contextWindow must be an integer token count (1024..4000000)');
  const sharedPoolTokens = e.sharedPoolTokens == null || e.sharedPoolTokens === '' ? null : parseContextInt(e.sharedPoolTokens);
  if (e.sharedPoolTokens != null && e.sharedPoolTokens !== '' && !sharedPoolTokens) throw new Error('sharedPoolTokens must be an integer token count (1024..4000000)');
  return { ...(baseUrl ? { baseUrl } : {}), model, api, ...(keyName ? { keyName } : {}), ...(contextWindow ? { contextWindow } : {}), ...(sharedPoolTokens ? { sharedPoolTokens } : {}) };
}

/**
 * The endpoint a move onto Any model (Pi) carries. Same checks as a summon (index.js spawnAgent): the shape, then the
 * saved address when a key name is set. Throws before the old process is touched. The key itself is never in the result.
 * `file` is the key store (tests); the engine call leaves it out.
 */
export function endpointForPiMove(endpoint, file) {
  if (endpoint == null || endpoint === '') throw new Error('an Any model agent needs an endpoint: { baseUrl, model, api, keyName? }');
  const clean = normalizeEndpoint(endpoint);
  if (!clean?.model) throw new Error('an Any model agent needs an endpoint: { baseUrl, model, api, keyName? }');
  return { ...clean, ...resolveEndpointAddress(clean, file) };
}

/**
 * The identity an agent keeps when its session is replaced (a runtime that cannot load, or a failed load): one it already
 * has stays; else the session it had before becomes it; a first session (nothing before) leaves it null (= its session).
 */
export function keptIdentity(identity, before, now) {
  if (typeof identity === 'string' && identity) return identity;
  return typeof before === 'string' && before && before !== now ? before : null;
}

/** The argv that starts the ACP agent (see the header). */
export function hermesCommand(spec = {}) {
  if (spec.runtime && spec.runtime !== 'hermes' && ACP_RUNTIMES[spec.runtime]) return presetCommand(spec.runtime, spec.permissionMode || null, spec.mustAsk === true);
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

/**
 * Grok keeps a session's events in ~/.grok/sessions/<its cwd>/<sid>/events.jsonl, with one "mcp_server_connected" per
 * server it connected. The runtime trial (6 Dec): Animator (Grok, in C:\af_oasis) ran a whole day without the Oasis
 * tools and nobody saw it until a call failed; the folder's .mcp.json names a server "oasis" too, and that clash makes
 * Grok 1.0.104 start no server at all. Its events file, or null.
 */
export function grokEventsFile(sessionId, home = os.homedir()) {
  if (!sessionId) return null;
  const root = path.join(home, '.grok', 'sessions');
  let dirs = [];
  try { dirs = fs.readdirSync(root); } catch { return null; }
  for (const d of dirs) { const f = path.join(root, d, String(sessionId), 'events.jsonl'); if (fs.existsSync(f)) return f; }
  return null;
}

/**
 * Grok's context, as its session keeps it (signals.json beside events.jsonl: contextTokensUsed, contextWindowTokens).
 * Grok sends no usage_update over ACP, so the context bar said "unknown" all day (the owner, 6 Dec, via Animator).
 * { usedTokens, maxTokens, percent } or null.
 */
export function grokContextOf(sessionId, home = os.homedir()) {
  const events = grokEventsFile(sessionId, home);
  if (!events) return null;
  let sig;
  try { sig = JSON.parse(fs.readFileSync(path.join(path.dirname(events), 'signals.json'), 'utf8')); } catch { return null; }
  const used = Number(sig?.contextTokensUsed);
  const size = Number(sig?.contextWindowTokens);
  if (!Number.isFinite(used) || !Number.isFinite(size) || used < 0 || size <= 0) return null;
  return { usedTokens: used, maxTokens: size, percent: Math.round((used / size) * 1000) / 10 };
}

/** Did the events written since this open connect one of our servers? 'connected' | 'failed' | 'none'. */
export function grokServerState(text, names) {
  const said = (kind) => names.some((n) => String(text || '').includes(`"${kind}","server_name":${JSON.stringify(String(n))}`));
  return said('mcp_server_connected') ? 'connected' : said('mcp_server_failed') ? 'failed' : 'none';
}

/**
 * The name the world-tools server goes by for this runtime. Grok: "oasis-world" (Anorak 6 Dec, the owner's own half done
 * 21:33): a folder's .mcp.json naming "oasis" (C:\af_oasis has one) made Grok start no server at all, and his
 * ~/.grok/config.toml now switches every server named "oasis" off, so under the old name a Grok agent got no world tools.
 * The others keep "oasis": their tool titles are read back by that name (toolName), and none has Grok's clash.
 */
export function worldServerName(runtime) {
  return runtime === 'grok' ? 'oasis-world' : 'oasis';
}

/** A .mcp.json from the folder up to its git root that names one of these servers (Grok's clash), or null. */
export function clashingMcpJson(cwd, names) {
  let dir = path.resolve(String(cwd || '.'));
  for (let i = 0; i < 40; i++) {
    const f = path.join(dir, '.mcp.json');
    try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (names.some((n) => j?.mcpServers && Object.hasOwn(j.mcpServers, n))) return f; } catch { /* none or unreadable */ }
    if (fs.existsSync(path.join(dir, '.git'))) return null;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

export class HermesAgent {
  /**
   * @param {{id:string,name:string,cwd:string,sessionId?:string,model?:string,permissionMode?:string,worldTools?:boolean,eyes?:boolean,command?:string[],hermesHome?:string}} spec
   * @param {object} hub the engine hub (index.js)
   */
  constructor(spec, hub) {
    this.kind = 'owned';
    // A move to this runtime (runtime-note.js): said once, with the next message.
    this.moveNote = typeof spec.moveNote === 'string' ? spec.moveNote : null;
    this.restartNote = null; // Pi: a short account of its thread when its own session file could not be opened (open)
    Object.assign(this, lateFields(spec)); // the summary that was missing at its move (late-summary.js)
    this.bookedMove = cleanBooking(spec.bookedMove); // a runtime move the owner booked while it worked (booked-move.js)
    this.planHome = cleanPlanHome(spec.planHome); // where it goes back to when that app's plan refills (plan-move.js)
    // On Gemini by the standing pick: the mode it had before, which a move away starts from (index.js changeRuntime).
    this.beforeStanding = spec.beforeStanding && typeof spec.beforeStanding === 'object' ? { mode: typeof spec.beforeStanding.mode === 'string' ? spec.beforeStanding.mode : null } : null;
    // Moved here by the Oasis itself in an asking mode (move-mode.js): no message goes out before that mode is in effect.
    this.askingHeld = spec.askingHeld === true;
    this.stretches = Array.isArray(spec.stretches) ? spec.stretches.slice(-MAX_STRETCHES) : [];
    this.freshSince = Number.isFinite(spec.freshSince) ? spec.freshSince : null; // when it was last put on a new thread (thread-brief.js sinceFresh)
    this.droppedJobs = cleanDrops(spec.droppedJobs); // kept for its Claude stretches (agent.js), which have no line for it
    this.lastMoveNote = typeof spec.lastMoveNote === 'string' ? spec.lastMoveNote : null;
    this.runtime = ACP_RUNTIMES[spec.runtime] ? spec.runtime : 'hermes';
    this.label = ACP_RUNTIMES[this.runtime].label;
    this.id = spec.id;
    this.name = spec.name;
    this.cwd = spec.cwd;
    this.sessionId = spec.sessionId || null;
    this.hermesTotals = spec.hermesTotals?.sessionId === this.sessionId ? spec.hermesTotals : null;
    this.hermesGateway = false;
    /** The session its memory index and the Oasis-today page were handed in to (compose; once per session). */
    this.handedIn = typeof spec.handedIn === 'string' ? spec.handedIn : null;
    // Who it is across threads (1 Dec, Anorak: a villager keeps its hours and card when it starts a new thread): the
    // session it was first known by. null = its session is its identity (every agent before newThread).
    this.identity = typeof spec.identity === 'string' && spec.identity ? spec.identity : null;
    // Its Claude settings while it runs here (index.js changeRuntime): kept, and given back when it returns to Claude.
    // Not kept for ACP agents (a move to one is refused for these, index.js changeRuntime), but if a spec ever carries one the read-only rule stays off.
    this.restricted = spec.allowedOnly === true || spec.locked === true;
    this.keptClaude = spec.keptClaude && typeof spec.keptClaude === 'object' ? spec.keptClaude : null;
    // Summoned to continue a session the person chose (Summoner's "Continue a Codex session"): if it cannot be loaded,
    // say why and start nothing, rather than a fresh conversation that looks like the old one.
    this.mustLoad = Boolean(spec.continueSession && this.sessionId);
    // Pi only: which endpoint and model it runs on, given at the summon ({ baseUrl, model, api, keyName }); the key itself
    // is never here, only its name in the engine's key store (modelkeys.js).
    this.endpoint = this.runtime === 'pi' ? normalizeEndpoint(spec.endpoint) : null;
    this.fenced = this.runtime === 'pi' && spec.fenced === true; // it has run fenced: without its entry it does not start (takeFence)
    this.fence = null; // what its tools may reach (fence.js), taken anew at each start
    this.model = spec.model || null;
    this.permissionMode = spec.permissionMode || null;
    this.command = Array.isArray(spec.command) ? spec.command : null;
    this.remote = normalizeRemote(spec.remote, spec.id); // a Hermes on another machine, over SSH
    this.remoteCwd = null; // the other machine's home folder, as its shell said (OASIS_CWD)
    this.reconnect = { tries: 0, timer: null, upAt: 0, quiet: false };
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
    this.effort = typeof spec.effort === 'string' && spec.effort !== 'default' && /^[a-z0-9_-]{1,20}$/i.test(spec.effort) ? spec.effort : null;
    this.resolvedEffort = null;
    // Per-agent context window (Codex: CODEX_CONFIG model_context_window; Grok: session/set_model _meta.contextWindow).
    this.contextWindow = normalizeContextWindow(this.runtime, spec.contextWindow);
    this.keptContextWindows = cleanKeptContextWindows(spec.keptContextWindows);
    this.resolvedContextWindow = null;
    this.pendingContextWindow = undefined;
    this.applyingContextWindow = undefined;
    this.grokContextApplying = false;
    this.grokContextSeq = 0;
    this.grokContextAppliedAtMs = 0;
    this.grokContextTimer = null;
    // A model saved the old way, 'gpt-6.2-sol[high]' (Codex's combined id): kept as model and effort apart.
    if (this.model) { const saved = splitModelId(this.model); if (saved.effort) { this.model = saved.base; this.effort = this.effort || saved.effort; } }
    this.modelIds = null; // every id the tool listed, for the harness check (models.js)
    this.effortOption = null; // the tool's own effort option id (Grok: 'reasoning_effort'), when it has one
    this.modelOption = null; // the tool's own model option id, when it lists models only that way (OpenCode: 'model')
    this.restartPending = false;
    // Antigravity's usage limits (agy-quota.js): the quotas it knows to be out, the model it stands in from, and
    // until when its messages wait. A refused message is never counted as answered.
    this.agyStandIn = spec.agyStandIn && typeof spec.agyStandIn.back === 'string' ? { back: spec.agyStandIn.back } : null;
    for (const [pool, until] of Object.entries(spec.agyOut || {})) (hub.agyPools || agyPools).mark(pool, Number(until));
    this.netHeld = null; // { since, reason }: its messages wait for the line (network.js)
    this.agyHeld = 0;
    this.agyTimer = null;
    this.agyMisses = 0;
    this.agySwitching = false;
    this.agyNoStandIn = 0;
    this.agyNoHome = 0;
    this.agyHomeHold = false; // its messages wait to go back to its Claude account
    // Grok, Codex, Pi, Hermes out of plan (plan-limit.js): until when the refused and waiting messages stay.
    this.planHeld = 0;
    this.planTimer = null;
    this.planMisses = 0;
    this.planProbe = false; // the coming try was asked for by a message, not by the clock
    this.planSaid = false; // its thread was told of this outage
    this.geminiModeRestart = false;
    this.geminiLaunchBypass = false; // actual argv, not the desired mode or ACP's reported submode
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
    clearTurn(this);
    this.ownerOpen = spec.ownerOpen === true; // the owner's message it took and has not answered (turn-origin.js)
    this.queue = []; // [{uuid, text, images, picture, scheduled, resume}] waiting for the next turn
    this.turnItems = []; // uuids of the running turn's messages: crossed off the journal when it ends
    this.failReason = null; // why the last start could not open a session (shown after the process is stopped)
    this.closedWhy = null; // the same for notOpened below, until its process is gone
    this.stopSaid = false; // he stopped it while it opened, and its thread says so: the end of its process is no news
    this.asksNote = null; // what its panel says when "it asks" would not be true (settleAsks)
    this.asksTold = null;
    this.notOpened = null; // its app never took it in: { why, own, since }. Nothing runs, what waits is in the journal. own: only this agent's case
    this.openingSince = 0; // when it last began to open its app (the engine's clock)
    // His Stop while its app was opening: what waited then goes out when he writes or moves it, never by itself, not at
    // home either (Merge Goat, 25 Dec: a stopped "delete the old ..." ran in the next app). Kept over a restart.
    this.stopHeld = spec.stopHeld === true;
    // The last session that took it in, before the app it is in now (index.js planGoHome).
    this.cameFrom = typeof spec.cameFrom?.sessionId === 'string' && typeof spec.cameFrom.runtime === 'string' ? { runtime: spec.cameFrom.runtime, sessionId: spec.cameFrom.sessionId } : null;
    if (this.stopHeld) this.notOpened = { why: STOPPED_OPENING, own: true, since: 0 };
    this.sendChain = Promise.resolve();
    this.inFlight = new Set();
    this.sendNo = 0; // its messages, counted; up to heldTo they wait for a later one of his (a Stop, a setup that failed)
    this.heldTo = 0;
    this.heldWhy = WAIT_WHY.setup;
    this.setupStop = false; // stopped while its app was being set up: it does not start afterwards
    /** When the running turn began in this process (turnOpenAt outlives an engine restart, this does not): the page's running clock. */
    this.turnSince = null;
    this.turnRunning = false;
    this.turnIndex = 0;
    this.interrupted = false;
    this.resumedAt = null;
    this.stderrTail = [];
    this.meta = {};
    this.models = null;
    this.resolvedModel = null;
    this.effectivePermissionMode = null;
    this.lastContext = this.withNote(null);
    this.killing = false;
    this.replaying = false; // session/load replays the old conversation as session/update notifications
    this.replayTurn = null; // the replayed turn so far (replayUser / endReplayTurn)
    this.replayWake = null; // the label of a replayed schedule note whose words come in the next block
    this.msg = null; // the assistant message being streamed {id, text}
    this.lastText = '';
    this.tools = new Map(); // toolCallId -> name, for tool.end
    this.finishedHermesTools = new Set();
    this.toolOut = new Map(); // toolCallId -> terminal output so far (Codex streams it beside the tool call)
    this.subagents = new Map(); // a Codex subagent's thread id -> the helper it shows as (acp-tools.js)
    this.agentVersion = null;
    this.piContextProbed = false;
    this.piContextConfig = null;
    this.piProbed = null; // what its server said of itself (probeLlamaServerContext)
    this.piCompacting = false;
    this.piAutoCompacting = false;
    this.piCompactMidTurn = false;
    this.piContinueNote = null;
    this.piSessionEnded = false;
    this.piCompactAfterTurn = false;
    this.piPoolWaiting = false;
    this.piPoolWaitTimer = null;
    this.piPoolAttemptedFor = null;
    this.piPoolTimedOutFor = null;
    this.piCompactGen = 0; // which compaction is open: an answer or a deadline of an older one changes nothing
    this.piCompactTimer = null;
    this.piRecovering = null; // { why }: its process is being restarted after a compaction that did not end
    this.piRecoveredUuids = new Set(); // message uuids that already used their one automatic compaction-crash recovery
    this.piIdleCompactRecoveries = 0;
    this.settleAsks(); // at rest too: its panel is open before its first message
  }

  emit(kind, payload = {}) { this.hub.emit(this.id, kind, payload); }
  persist() { this.hub.persist(); }

  snapshot() {
    return {
      offline: this.netHeld && this.queue.length ? this.netHeld : null,
      parked: null, account: null, accountPin: null, // clears Claude's parked/account state in open Oasis tabs after a move (the owner, 25 Dec 00:46)
      id: this.id, kind: this.kind, runtime: this.runtime, name: this.name, cwd: this.cwd, sessionId: this.sessionId, identity: this.identity || this.sessionId,
      model: this.model, resolvedModel: this.resolvedModel, permissionMode: this.permissionMode,
      effectivePermissionMode: this.effectivePermissionMode, effort: this.effort, resolvedEffort: this.resolvedEffort,
      contextWindow: this.contextWindow,
      resolvedContextWindow: this.resolvedContextWindow,
      contextWindowPending: Boolean(this.pendingContextWindow !== undefined || this.applyingContextWindow !== undefined || (this.runtime === 'codex' && this.restartPending)),
      pendingContextWindow: this.pendingContextWindowTarget(),
      eyes: this.eyes, chrome: false, speak: this.speak, voiceChoice: this.voiceChoice, status: this.status, statusReason: this.statusReason, turnSince: this.turnRunning ? this.turnSince : null, alive: !!this.proc,
      pid: this.proc?.pid || null, pendingUser: this.pendingUser.size,
      heldWaiting: this.stopHeld && !this.proc ? (this.hub.journal?.queuedFor(this.id)?.length || 0) : 0,
      permissions: [...this.permissions.values()].map((r) => this.describePermission(r)),
      context: this.lastContext, models: this.models,
      lastOutcome: this.lastOutcome ? outcomeForRoster(this.lastOutcome) : null,
      resumedAt: this.resumedAt,
      schedule: this.schedule, appointments: this.appointments,
      nextWake: this.hub.nextWake ? this.hub.nextWake(this) : null,
      wakesToday: this.hub.wakesToday ? this.hub.wakesToday(this) : 0,
      scheduledRun: this.scheduledRun && !this.scheduledMixed,
      hermesVersion: this.agentVersion,
      worldToolsMissing: this.worldToolsMissing || null,
      asksNote: this.asksNote || null,
      bookedMove: this.bookedMove && this.waitingForHelper === this.bookedMove ? { ...this.bookedMove, waitingForHelper: true } : this.bookedMove || null,
      runtimeMovingTo: this.switchingNow?.to || null,
      planHome: homeView(this.planHome),
      beforeStanding: this.beforeStanding || null,
      runningSubagents: [...this.subagents.values()],
      ...(this.remote ? { remote: { host: this.remote.host }, reconnecting: !!this.reconnect.timer } : {}),
    };
  }

  rosterEntry() {
    return {
      id: this.id, runtime: this.runtime, name: this.name, cwd: this.cwd, sessionId: this.sessionId, ...(this.identity ? { identity: this.identity } : {}), model: this.model, permissionMode: this.permissionMode,
      ...(this.runtime === 'gemini' && this.mustLoad ? { continueSession: true } : {}),
      ...(this.runtime === 'hermes' && this.hermesTotals?.sessionId === this.sessionId ? { hermesTotals: this.hermesTotals } : {}),
      ...(this.effort ? { effort: this.effort } : {}),
      ...(this.contextWindow ? { contextWindow: this.contextWindow } : {}),
      ...(this.keptContextWindows ? { keptContextWindows: this.keptContextWindows } : {}),
      ...(this.runtime === 'gemini' ? this.agyRosterFields() : {}),
      eyes: this.eyes, speak: this.speak,
      ...(this.speakSet ? { speakSet: true } : {}), ...(this.voiceChoice ? { voiceChoice: this.voiceChoice } : {}), ...(this.voiceOffered ? { voiceOffered: true } : {}),
      ...lateForRoster(this), ...(this.worldTools ? {} : { worldTools: false }), ...(this.command ? { command: this.command } : {}), ...(this.remote ? { remote: this.remote } : {}), ...(this.hermesHome ? { hermesHome: this.hermesHome } : {}), ...(this.endpoint ? { endpoint: this.endpoint } : {}), ...(this.fenced ? { fenced: true } : {}), ...(this.handedIn ? { handedIn: this.handedIn } : {}), ...(this.keptClaude ? { keptClaude: this.keptClaude } : {}), ...(this.moveNote ? { moveNote: this.moveNote } : {}), ...(this.bookedMove ? { bookedMove: this.bookedMove } : {}), ...(this.planHome ? { planHome: this.planHome } : {}), ...(this.beforeStanding ? { beforeStanding: this.beforeStanding } : {}), ...(this.askingHeld ? { askingHeld: true } : {}), ...(this.stopHeld ? { stopHeld: true } : {}), ...(this.planHome && this.cameFrom ? { cameFrom: this.cameFrom } : {}),
      ...(this.lastOutcome ? { lastOutcome: outcomeForRoster(this.lastOutcome) } : {}), ...(this.turnOpenAt ? { turnOpenAt: this.turnOpenAt } : {}), ...(this.ownerOpen ? { ownerOpen: true } : {}),
      ...(this.proc?.pid ? { pid: this.proc.pid } : {}), ...(this.stretches?.length ? { stretches: this.stretches } : {}), ...(this.freshSince ? { freshSince: this.freshSince } : {}), ...(this.lastMoveNote ? { lastMoveNote: this.lastMoveNote } : {}), ...(this.droppedJobs.length ? { droppedJobs: this.droppedJobs } : {}),
      ...(this.schedule ? { schedule: this.schedule } : {}), ...(this.appointments.length ? { appointments: this.appointments } : {}), ...(this.wake.lastAt || this.wake.count ? { wake: this.wake } : {}),
    };
  }

  isIdle({ takeOver = false } = {}) {
    if (!takeOver && (this.switchingNow || this.hub.holdForMove?.(this))) return false;
    const waits = Boolean(takeOver || this.agyHeld || this.planHeld || this.netHeld || this.notOpened);
    return !this.turnRunning && !this.piCompacting && !this.piSessionEnded && !this.grokContextApplying && (waits || (!this.pendingUser.size && !this.queue.length)) && !this.permissions.size && !this.inFlight.size && !this.killing && !this.restartPending && !this.geminiModeRestart;
  }

  // ------------------------------------------------------------------ Antigravity's usage limits (agy-quota.js)
  agyRosterFields() {
    const pools = this.hub.agyPools || agyPools;
    const out = Object.fromEntries(['third-party', 'gemini'].map((p) => [p, pools.out(p)]).filter(([, t]) => t));
    return { ...(Object.keys(out).length ? { agyOut: out } : {}), ...(this.agyStandIn ? { agyStandIn: this.agyStandIn } : {}) };
  }

  /** Its own model (the owner's pick, else the one agy opened with), never a stand-in. */
  agyOwn() { return this.model || this.agyStandIn?.back || this.resolvedModel || ''; }

  /**
   * It came from a Claude account onto Antigravity's Claude quota, and that is out for longer than MOVE_MS: it goes back
   * to its account instead of standing in on Gemini (the owner by way of Anorakdev, 22 Dec). Not one that ran on Gemini
   * here and was given a Claude model later (agyStays), and not again for a limit no account could take (agyNoHome).
   */
  agyHomeDue(out = (this.hub.agyPools || agyPools).out(poolOf(this.agyOwn()))) {
    return Boolean(this.keptClaude && !this.keptClaude.agyStays && out && this.agyNoHome !== out
      && /^claude/i.test(this.agyOwn()) && this.hub.agyFallbackOn?.() !== false && out - Date.now() > MOVE_MS);
  }

  /** No Claude account could take it: for this limit it carries on with Gemini here, as one that never was on Claude. */
  agyStayHere() {
    this.agyNoHome = (this.hub.agyPools || agyPools).out(poolOf(this.agyOwn()));
    this.agyUnhold();
    this.pump();
  }

  /** Where the next turn goes: { model, standIn? }, or { hold: until } when no quota can take it. */
  agyAim() {
    const pools = this.hub.agyPools || agyPools;
    const own = this.agyOwn();
    const out = pools.out(poolOf(own));
    if (!out) return { model: own };
    if (this.agyHomeDue(out)) return { hold: out, home: true };
    const may = poolOf(own) === 'third-party' && this.hub.agyFallbackOn?.() !== false && this.agyNoStandIn !== out ? standInFor(own, this.modelIds) : null;
    const gemini = pools.out('gemini');
    if (may && !gemini) return { model: may, standIn: true };
    // Waiting ends with whichever of the two is back first.
    return { hold: may && gemini ? Math.min(out, gemini) : out };
  }

  /** pump()'s question: may the queue go out now, on the model the session has? */
  agyReady() {
    if (this.agySwitching) return false;
    const aim = this.agyAim();
    if (aim.hold) { this.agyHold(aim.hold, { home: aim.home }); return false; }
    if ((aim.standIn || this.agyStandIn) && aim.model !== this.resolvedModel) { this.agyUnhold(); void this.agySwitch(aim); return false; }
    // The session may sit on another model than the one aimed at (a way back that failed): that quota counts too.
    const on = this.resolvedModel ? (this.hub.agyPools || agyPools).out(poolOf(this.resolvedModel)) : 0;
    if (on) { this.agyHold(on); return false; }
    this.agyUnhold();
    if (!aim.standIn && !this.agyStandIn) return true;
    if (!aim.standIn) { this.agyStandIn = null; this.persist(); }
    else if (!this.agyStandIn) { this.agyStandIn = { back: this.agyOwn() }; this.persist(); }
    return true;
  }

  /** The same session on another model: agy keeps the conversation (checked on agy, 11 Dec). */
  async agySwitch(aim) {
    this.agySwitching = true;
    const proc = this.proc;
    const own = this.agyOwn();
    const had = this.agyStandIn;
    this.agyStandIn = had || { back: own }; // before the call: a restart meanwhile must know its own model
    try {
      await this.applyModelAndEffort(aim.model, null);
      if (this.proc !== proc) return;
      if (aim.standIn) {
        const until = (this.hub.agyPools || agyPools).out(poolOf(own));
        this.emit('notice', { subtype: 'model', text: `Antigravity's Claude and GPT quota is used up until ${clockOf(until)}: carrying on with ${aim.model} in the same conversation. Nothing is lost.` });
      } else {
        this.agyStandIn = null;
        this.emit('notice', { subtype: 'model', text: `Antigravity's quota is back: on ${aim.model} again.` });
      }
      this.persist();
      this.emit('model', { model: own, resolved: this.resolvedModel, resolvedEffort: this.resolvedEffort });
    } catch (e) {
      this.hub.log(`[${this.name}] switch to ${aim.model} for Antigravity's limit failed: ${e.message}`);
      // No stand-in then: wait for its own. And a way back that fails is not tried for ever.
      if (aim.standIn) { this.agyStandIn = had; this.agyNoStandIn = (this.hub.agyPools || agyPools).out(poolOf(own)); }
      else this.agyStandIn = null;
    } finally { this.agySwitching = false; }
    this.pump();
  }

  /** The queue waits until the quota is back; the hub may move the agent to another harness meanwhile. */
  agyHold(until, { home = false } = {}) {
    this.agyHomeHold = home;
    if (this.agyHeld === until && this.agyTimer) {
      if (home) this.hub.onAgyHold?.(this, until); // a new message after the held ones were taken back
      return this.recomputeStatus();
    }
    this.agyHeld = until;
    clearTimeout(this.agyTimer);
    this.agyTimer = setTimeout(() => { this.agyTimer = null; this.agyHeld = 0; this.pump(); this.recomputeStatus(); }, Math.min(2 ** 31 - 1, Math.max(1000, until - Date.now() + 500))); // Node fires a longer one at once
    this.agyTimer.unref?.();
    this.emit('notice', { subtype: 'model', text: home ? `Antigravity's Claude quota is used up until ${clockOf(until)}. If possible it goes back to its Claude account with its messages.` : `Antigravity is out of usage until ${clockOf(until)}. Messages stay queued and can go out sooner on another runtime.` });
    this.persist();
    this.recomputeStatus();
    this.hub.onAgyHold?.(this, until);
  }

  agyUnhold() {
    clearTimeout(this.agyTimer);
    this.agyTimer = null;
    this.agyHeld = 0;
    this.agyHomeHold = false;
  }

  agyRefused(refusal) {
    const pools = this.hub.agyPools || agyPools;
    this.agyMisses += 1;
    pools.mark(poolOf(this.resolvedModel || this.agyOwn()), outUntil(refusal, { misses: this.agyMisses }));
    this.hub.log(`[${this.name}] Antigravity refused the turn (${refusal.window} limit): ${clip(refusal.line, 200)}`);
    this.keepRefused(AGY_CONTINUE);
  }

  // ------------------------------------------------------------------ a plan that ran out (plan-limit.js)
  /** The turn just ended was refused for the plan. -> { text: the line for his thread, first: not said before } */
  planRefused(refusal) {
    if (!this.planProbe || !this.planMisses) this.planMisses += 1; // a message trying again does not lengthen the wait
    this.planProbe = false;
    this.keepRefused(PLAN_CONTINUE);
    const until = planUntil(refusal, { misses: this.planMisses });
    this.planKind = refusal.kind;
    this.planExhausted = worthMoving(refusal);
    this.planHeld = until;
    this.hub.log(`[${this.name}] ${this.label} refused the turn (plan ${refusal.kind}); next try ${clockOf(until)}`);
    clearTimeout(this.planTimer);
    this.planTimer = setTimeout(() => { this.planTimer = null; this.planHeld = 0; this.pump(); this.recomputeStatus(); }, Math.min(2 ** 31 - 1, Math.max(1000, until - Date.now())));
    this.planTimer.unref?.();
    const first = !this.planSaid;
    this.planSaid = true;
    const text = planNotice({ runtime: this.runtime, kind: refusal.kind, until });
    if (first) this.emit('notice', { subtype: 'model', text });
    this.hub.onPlanHold?.(this, refusal);
    return { text, first };
  }

  planUnhold() {
    clearTimeout(this.planTimer);
    this.planTimer = null;
    this.planHeld = 0;
  }

  /**
   * The turn just ended was refused: what it carried goes back to the front of the queue and stays in the journal. After
   * tools ran, it is not sent again as it was (that could do things twice): a carry-on note takes its place.
   */
  keepRefused(carryOn) {
    const sent = this.turnSent;
    const items = sent?.items || [];
    const waits = (it) => this.pendingUser.set(it.uuid, { text: it.text, sentAt: Date.now(), turnWasRunning: false, turnIndex: this.turnIndex });
    if (this.turnTools && items.some((it) => !isCommand(it.text))) {
      // The note carries the ask itself, with its pictures: a session on another harness never saw it.
      const asked = items.filter((it) => !isCommand(it.text));
      const from = fromOfItem(asked[0]);
      const ask = asked.map((it) => [it.scheduled?.note, String(it.text || '').replace(AGY_CONTINUE, '').replace(PLAN_CONTINUE, '').trim()].filter(Boolean).join('\n')).join('\n\n');
      const images = asked.flatMap((it) => it.images || []);
      const kept = (this.hub.journal?.queuedFor(this.id) || []).filter((e) => asked.some((it) => it.uuid === e.uuid)).flatMap((e) => e.images || []);
      const note = { uuid: randomUUID(), text: `${carryOn}\n\n${ask}`, images, picture: null, resume: false, scheduled: null, from, consumed: true };
      // Which messages this job came with, over every refusal so far: should he drop it, the thread says so at each of them.
      const before = new Map((this.hub.journal?.queuedFor(this.id) || []).map((e) => [e.uuid, e.job || []]));
      const job = [...new Set(asked.filter((it) => !it.resume).flatMap((it) => [...(before.get(it.uuid) || []), it.uuid]))].slice(-50);
      this.hub.journal?.queue(this.id, { uuid: note.uuid, text: note.text, from, job, ...(kept.length ? { images: kept } : {}) }, { first: true });
      for (const it of items) this.hub.journal?.done(this.id, it.uuid);
      this.queue.unshift(note);
      waits(note);
      return;
    }
    // The notes handed in with the refused prompt go again: agy may not have kept it.
    if (sent) { this.handedIn = sent.handedIn; this.moveNote = this.moveNote || sent.moveNote; this.restartNote = this.restartNote || sent.restartNote; this.piContinueNote = this.piContinueNote || sent.piContinueNote; this.lateNote = this.lateNote || sent.lateNote; this.youDue = this.youDue || sent.youDue; }
    for (const it of items) { it.consumed = true; waits(it); if (it.scheduled) this.scheduledPending = it.uuid; }
    this.queue.unshift(...items);
  }

  /**
   * A waiting message he dropped. One that never reached the agent is as if never sent (thread-log.js). A carry-on note
   * stands for a job that had begun: its ask stays in the thread, so the drop is written down as the end of that job
   * (Hacker 2136: the next move handed the ask over, with "Carry on from here").
   */
  dropWaiting(uuid, sentAt, byOwner) {
    const e = (this.hub.journal?.queuedFor(this.id) || []).find((x) => x.uuid === uuid);
    const job = e?.job || (e && (e.resume || [AGY_CONTINUE, PLAN_CONTINUE].some((l) => String(e.text || '').startsWith(l))) ? [] : null);
    // The notes written before the drop: the one that goes in with the next message, and the brief kept for the move after,
    // when the job came along with that move (it names no message of this app, or its note still waits).
    if (job && byOwner && (this.moveNote || (!job.length && this.lastMoveNote))) {
      this.lastMoveNote = droppedBrief(this.lastMoveNote);
      this.moveNote = droppedNote(this.moveNote);
      this.persist();
    }
    if (job && byOwner) { this.restartNote = droppedNote(this.restartNote); this.piContinueNote = null; }
    this.pendingUser.delete(uuid);
    this.hub.journal?.done(this.id, uuid);
    this.emit('user.consumed', { uuid, folded: false, waitedMs: sentAt ? Date.now() - sentAt : 0, dropped: 'cancelled', ...(job && byOwner ? { job } : {}) });
  }

  /** As agent.js: moving, or no longer the one in the village. It starts nothing and sends nothing. */
  isGone() { return Boolean(this.switchingNow) || this.hub.isCurrent?.(this) === false; }

  wakeUp(message) { return this.send(message.text, { scheduled: { note: message.note, label: message.label } }); }
  forkPending() { return false; }

  // ------------------------------------------------------------------ process
  start() {
    if (!this.proc && !this.settingUp) this.openingSince = this.clock(); // a one-time download counts as opening
    this.setupStop = false; // wanted again
    this.startNow();
    // No process at all (a Hermes with no home folder, a download that failed): closed as well.
    if (!this.proc && !this.settingUp && !this.geminiModeRestart && this.status === STATUS.ERROR) this.didNotStart();
  }

  didNotStart() { this.notOpened = { why: 'it could not be started here', own: !fs.existsSync(this.cwd), since: this.openingSince }; }
  clock() { return this.hub.now?.() ?? Date.now(); }

  /** The line was gone while its app opened: the same app once more, with what waits (index.js planStep). */
  async reopen() {
    if (this.proc || this.settingUp || !this.notOpened || this.stopHeld || this.isGone()) return;
    this.start();
    await this.untilSetUp();
    if (this.proc) await this.flushLeftovers();
  }

  /** Until nothing is being set up for it any more. One setup can begin the next: Pi is downloaded, then asks its server who it is. */
  async untilSetUp() { while (!this.proc && this.settingUp) await this.setupDone; }

  /** All he has written so far waits for a later message of his, also what still stands in the chain. */
  hold(why) { this.heldTo = this.sendNo; this.heldWhy = why; }

  /** Its app is set up, or not (error). */
  setupOver(error = null) {
    this.settingUp = false;
    if (this.killing || this.proc) return;
    const stopped = this.setupStop;
    this.setupStop = false;
    if (stopped) return; // the download was for everybody; this one was stopped meanwhile
    if (!error) { this.start(); return; }
    this.hold(WAIT_WHY.setup); // one try for all that waited, not one for each
    this.setStatus(STATUS.ERROR, error);
    this.emit('error', { message: error });
    this.didNotStart();
  }

  /** Pi only: is it fenced (fence.js)? -> null, or why it must not start: a fenced agent never runs without its fence. */
  takeFence() {
    this.fence = null;
    if (this.runtime !== 'pi') return null;
    const f = this.hub.fenceFor?.(this) || null;
    if (f?.off) { this.fenced = false; return null; }
    if (!f) return this.fenced ? `${this.name} is a fenced agent and its entry in the list of fenced agents is gone: it does not start without it` : null;
    this.fenced = true;
    if (f.why) return `${this.name} does not start: ${f.why}`;
    if (this.command || this.remote || process.env.OASIS_PI_BIN) return `${this.name} is a fenced agent and does not start with a Pi of its own`;
    this.fence = f;
    return null;
  }

  startNow() {
    if (this.hub.stopping?.() || this.hub.restoreSessionHeld?.(this.id) || this.isGone()) return;
    if (this.proc) return;
    if (!fs.existsSync(this.cwd)) {
      this.setStatus(STATUS.ERROR, `cwd does not exist: ${this.cwd}`);
      this.emit('error', { message: `cwd does not exist: ${this.cwd}` });
      return;
    }
    const unfit = this.takeFence();
    if (unfit) {
      this.setStatus(STATUS.ERROR, unfit);
      this.emit('error', { message: unfit });
      return;
    }
    // Pi is downloaded once (runtimes.js, pinned), the first time an Any model agent starts on this machine.
    // Also its own Node when this machine's is too old (Anorak, 7 Dec).
    if (this.runtime === 'pi' && !process.env.OASIS_PI_BIN && !process.env.OASIS_PI_CLI && (!runtimeReady('pi') || (piNeedsOwnNode() && !fs.existsSync(PI_NODE_BIN)))) {
      if (this.settingUp) return;
      this.settingUp = true;
      // Its own sign says how far the one-time download is (Anorak 6 Dec: progress, and a plain line if it fails).
      const sign = () => { if (this.setupStop) return; const pr = piProgress(); this.setStatus(STATUS.WORKING, `Getting Pi ready for the Oasis, once: ${Math.round((pr.bytes || 0) / 1e6)} of about ${Math.round(pr.expected / 1e6)} MB`); };
      sign();
      const tick = setInterval(sign, 3000);
      tick.unref?.();
      this.setupDone = setupRuntime('pi', (line) => this.hub.log(`[${this.name}] ${line}`))
        .catch((e) => ({ ok: false, error: `could not set up Pi for the Oasis: ${e.message}` }))
        .then((r) => this.setupOver(r.ok ? null : r.error))
        .finally(() => clearInterval(tick));
      return;
    }
    // Pi on a local/RFC1918 endpoint: probe llama-server /props + /slots once before spawn (1.5s cap, Bearer only to
    // that local endpoint, never logging the key). Also with window and pool set by hand (those still win): whether a llama-server
    // answers decides how it takes a thinking level (OASIS_MODEL_TEMPLATE).
    if (this.runtime === 'pi' && this.endpoint && !this.piContextProbed && isLocalEndpoint(this.endpoint.baseUrl)) {
      if (this.settingUp) return;
      this.settingUp = true;
      const pair = this.endpoint.keyName ? modelPairFor(this.endpoint.keyName) : null;
      const apiKey = pair && pair.baseUrl === this.endpoint.baseUrl ? pair.key : null;
      this.setupDone = probeLlamaServerContext({ baseUrl: this.endpoint.baseUrl, apiKey, timeoutMs: 1500 })
        .catch(() => null)
        .then((probed) => {
          this.piContextProbed = true;
          this.piProbed = probed;
          this.piContextConfig = this.piWindowNow();
          if (probed) this.hub.log(`[${this.name}] probed local endpoint context: n_ctx=${probed.nCtx}, slots=${probed.totalSlots}, unified=${probed.unified} -> window=${this.piContextConfig.contextWindow}${this.piContextConfig.sharedPoolTokens ? `, pool=${this.piContextConfig.sharedPoolTokens}` : ''}`);
          this.setupOver();
        });
      return;
    }
    // At every start anew: another agent may have come to this address, or left it, since the last one.
    if (this.runtime === 'pi') this.piContextConfig = this.piWindowNow();
    // Codex's adapter is downloaded once (runtimes.js), the first time a Codex villager starts on this machine.
    if (this.runtime === 'codex' && !process.env.OASIS_CODEX_BIN && !runtimeReady('codex')) {
      if (this.settingUp) return;
      this.settingUp = true;
      // Its own sign says how far the download is (Summoner, 30 Nov: a person who closed the circle sees it here).
      const sign = () => {
        if (this.setupStop) return;
        const a = liveAdapter();
        this.setStatus(STATUS.WORKING, `Getting Codex ready for the Oasis, once: ${Math.round((a.bytes || 0) / 1e6)} of about ${Math.round(a.expected / 1e6)} MB`);
      };
      sign();
      const tick = setInterval(sign, 3000);
      tick.unref?.();
      this.setupDone = setupRuntime('codex', (line) => this.hub.log(`[${this.name}] ${line}`))
        .catch((e) => ({ ok: false, error: `could not set up Codex for the Oasis: ${e.message}` }))
        .then((r) => this.setupOver(r.ok ? null : r.error))
        .finally(() => clearInterval(tick)); // the sign stops however the setup ends (Merge Goat)
      return;
    }
    const [exe, ...args] = hermesCommand(this);
    this.secret = newSecret(); // origin.js: who writes, for the engine
    // From its runtime's list of names (child-env.js), not the engine's whole environment; Pi narrows further below.
    const env = { ...(this.runtime === 'pi' ? process.env : envFor(this.runtime, process.env)), PYTHONIOENCODING: 'utf-8', OASIS_AGENT_ID: this.id, OASIS_AGENT_NAME: this.name, OASIS_AGENT_SECRET: this.secret, ...(this.hub.url ? { OASIS_ENGINE_URL: this.hub.url } : {}) };
    for (const key of Object.keys(env)) if (key === 'CLAUDECODE' || key.startsWith('CLAUDE_CODE_')) delete env[key];
    // A Hermes here only ever runs in a real Hermes home: one with a config.yaml (the profile folder given, else
    // HERMES_HOME, else the installer's home). A folder that is not one (2026-11-19: a working folder typed into
    // the profile field made Hermes set up a fresh home, with a copy of the gh token, in a working folder) is refused.
    // Codex's adapter would offer a browser sign-in when it has no login: never a window from the engine; it fails instead.
    if (this.runtime === 'codex') {
      env.NO_BROWSER = '1';
      const mergedCodexCfg = mergeCodexConfigEnv(env.CODEX_CONFIG, this.contextWindow);
      if (mergedCodexCfg) env.CODEX_CONFIG = mergedCodexCfg;
      else delete env.CODEX_CONFIG;
      this.codexLaunchContextWindow = this.contextWindow;
    }
    // Pi: its endpoint, to this one process only. The key goes in by value here and nowhere else (Pi's models.json names
    // the variable, never the key); the engine's own environment and any other agent never see it.
    // Pi starts from an ALLOWLIST, not the engine's whole environment (Hacker, 7 Dec: a keyless Pi got all 88 of the
    // engine's variables, another service's live key and the key store's path among them). What a shell and Node need,
    // its own village identity (say.mjs, me.mjs), Pi's own settings, and the four model variables set below.
    if (this.runtime === 'pi') {
      const KEEP = /^(PATH|PATHEXT|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|USERPROFILE|HOME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|COMMONPROGRAMFILES|COMMONPROGRAMFILES\(X86\)|COMMONPROGRAMW6432|PROCESSOR_[A-Z_]+|NUMBER_OF_PROCESSORS|OS|USERNAME|USERDOMAIN|COMPUTERNAME|LANG|LC_[A-Z_]+|TZ|TERM|SHELL|PYTHONIOENCODING|OASIS_AGENT_ID|OASIS_AGENT_NAME|OASIS_AGENT_SECRET|OASIS_ENGINE_URL|OASIS_PAGE_URL|OASIS_WEB_PORT|OASIS_DATA_DIR|OASIS_TOKEN_FILE|OASIS_PI_NODE|OASIS_PI_CLI|OASIS_PI_HOME|OASIS_PI_EXPOSURE|OASIS_PI_TRACE)$/i;
      for (const k of Object.keys(env)) if (!KEEP.test(k)) delete env[k];
      // Pi's own Node, for its process only, when this machine's is too old (the adapter runs Pi with OASIS_PI_NODE).
      if (piNeedsOwnNode() && fs.existsSync(PI_NODE_BIN)) env.OASIS_PI_NODE = PI_NODE_BIN;
      const kept = this.hub.piSessions?.(this.id); // where its talks are kept (pi-session.js)
      if (kept) env.OASIS_PI_SESSIONS = kept; else delete env.OASIS_PI_SESSIONS;
      if (this.endpoint) {
        env.OASIS_MODEL_BASE_URL = this.endpoint.baseUrl;
        env.OASIS_MODEL_ID = this.endpoint.model;
        env.OASIS_MODEL_API = this.endpoint.api === 'anthropic' ? 'anthropic-messages' : 'openai-completions';
        if (this.piContextConfig?.contextWindow) env.OASIS_MODEL_CONTEXT_WINDOW = String(this.piContextConfig.contextWindow);
        if (this.piProbed) env.OASIS_MODEL_TEMPLATE = '1'; // a llama-server answered: it takes a thinking level its own way (pi-model.js)
        if (this.piContextConfig?.maxTokens) env.OASIS_MODEL_MAX_TOKENS = String(this.piContextConfig.maxTokens);
        // Pi's own compaction, only on a pool plan (pi-context.js piCompactionPlan): written into its settings.json.
        const plan = this.piContextConfig?.compaction;
        if (plan) { env.OASIS_PI_COMPACT_RESERVE = String(plan.reserveTokens); env.OASIS_PI_COMPACT_KEEP = String(plan.keepRecentTokens); }
        // The key only to the address its pair was saved with (Merge Goat, 6 Dec); a roster entry that names another
        // address gets no key and says so.
        const pair = this.endpoint.keyName ? modelPairFor(this.endpoint.keyName) : null;
        if (pair && pair.baseUrl === this.endpoint.baseUrl) env.OASIS_MODEL_KEY = pair.key;
        else if (this.endpoint.keyName) this.hub.log(`[${this.name}] no key: "${this.endpoint.keyName}" is ${pair ? `saved for ${pair.baseUrl}, not ${this.endpoint.baseUrl}` : 'not saved'}`);
      }
    }
    if (this.fence) env.OASIS_FENCE = JSON.stringify(this.fence); // after the list above: never one that came with the engine's own environment
    // Windows never runs a program from the current folder for a bare name in this agent's shells (cmd.exe and
    // CreateProcess): a planted node.cmd / node.py in any folder, a request's own workdir included, is never the
    // 'node' of `node "<say.mjs>"` (Hacker, 7 Dec; acp-allow.js nodeShadowed stays as a second line).
    if (process.platform === 'win32') env.NoDefaultCurrentDirectoryInExePath = '1';
    if (this.runtime === 'hermes' && !this.remote && (!this.command || this.hermesHome)) {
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
      // It has no path of this PC: writing to an agent, its card and looking around are tools of this gate.
      const own = this.hub.gateTools?.(this) || screenshotOwn(this);
      this.gateReady = (this.gateClosing || Promise.resolve()).then(() => startWorldGateServer(worldToolsUrl(), { port, own, ask: (name, args) => this.askTool(name, args) })).then(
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
    if (this.runtime === 'gemini') {
      this.geminiLaunchBypass = args.includes('--dangerously-skip-permissions');
      this.effectivePermissionMode = null;
    }
    if (this.runtime === 'grok') {
      this.grokRuns = args.includes('--always-approve') ? 'always' : args.includes('--permission-mode') ? 'asks' : 'plain';
      this.grokWont = this.grokRuns === 'asks' ? this.wontAskHere() : null; // it reads those settings now, at its start
    }
    this.settleAsks();
    this.killing = false;
    this.notOpened = null;
    this.stopHeld = false;
    this.isReady = false;
    this.piSessionEnded = false;
    this.sentSinceStart = false;
    this.youDue = true;
    this.stderrTail = [];
    this.stderrFailing = false;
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
      // Grok ends a turn whose model wrote only reasoning (it answered with tools, say.mjs, and no text) as "Internal
      // error"; the reason is only here (endTurn).
      if (line.includes('empty response from model (reasoning_only)')) this.emptyReplyAt = Date.now();
      // Hermes ends a turn its provider refused as a normal one; that it gave up is said here (plan-limit.js).
      if (this.runtime === 'hermes' && hermesFailureLine(line)) this.planStderr = { at: Date.now(), line };
      this.keepStderr(line);
    });
    proc.stdin.on('error', () => { /* the process went away; onExit says so */ });
    proc.on('error', (err) => {
      this.emit('error', { message: `spawn failed: ${err.message}` });
      if (this.proc === proc) this.onExit(null, null, err.message);
    });
    proc.on('exit', (code, signal) => { if (this.proc === proc) this.onExit(code, signal); });
    this.recomputeStatus();
    let slow = null;
    const opening = [this.open(proc)];
    if (this.planHome && !this.sessionId) opening.push(new Promise((_, no) => { slow = setTimeout(() => no(Object.assign(new Error(`no answer within ${Math.round(MOVE_OPEN_MS / 1000)} seconds`), { why: `no answer within ${Math.round(MOVE_OPEN_MS / 1000)} seconds` })), MOVE_OPEN_MS); }));
    this.ready = Promise.race(opening).finally(() => clearTimeout(slow)).then(() => true, (err) => {
      if (this.proc !== proc || this.killing) return false; // stopped while it opened: not an error
      this.hub.log(`[${this.name}] could not open a ${this.label} session: ${closedWords(err.message)}`); // its own words only in its own thread
      this.emit('error', { message: `${this.label} did not open a session: ${err.message}` });
      this.closedWhy = { why: err.why || (err.notAsking ? 'it would not ask before it runs commands' : closedWords(err.message)), own: Boolean(err.notAsking) };
      if (err.notAsking && !this.planHome) this.emit('notice', { subtype: 'mode', text: `It should ask you before it runs commands here, and that is not certain (${clip(err.message, 240)}). So nothing was sent to it, and its messages wait. Pick its mode in its settings and write to it again.` });
      // A process without a session can never take a message: stop it, keep the reason on the sign (onExit), and
      // the next message starts it again. What was on its way stays in the journal.
      this.failReason = `no session: ${err.why || closedWords(err.message)}`;
      if (this.geminiModeRestart && this.sessionId) this.mustLoad = true;
      this.kill({ now: true });
      return false;
    });
    // On failure keep the preservation flag until onExit has retained the queue.
    if (this.geminiModeRestart) void this.ready.then((ready) => { if (ready) this.geminiModeRestart = false; });
  }

  /** One stderr line of the app, kept for the exit event and logged. A provider failure's line can quote a secret
   * only the provider knows: both get fixed words, and so does every line after it until the next logged record (a
   * traceback, a many-lined message), since nothing in such a line says whose words it holds. */
  keepStderr(line) {
    const record = LOG_RECORD.test(line);
    if (record) this.stderrFailing = false;
    const failure = providerFailure(line);
    let shown = line;
    if (failure) shown = `a model provider failure (${failureWords(line)}); the line is not copied`;
    else if (this.stderrFailing) shown = 'a further line of that failure: not copied';
    // Only Hermes writes records that say where the further lines end.
    if (record ? failure || line.includes('Agent error in session') : failure && this.runtime === 'hermes') this.stderrFailing = true;
    this.stderrTail.push(shown);
    if (this.stderrTail.length > 20) this.stderrTail.shift();
    if (!/\[(INFO|DEBUG)\]/.test(line)) this.hub.log(`[${this.name}] stderr: ${shown}`);
  }

  /** initialize, then the old session (session/load replays it) or a new one. No model call. */
  async open(proc) {
    const init = await this.call('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }, 60000);
    this.agentVersion = init?.agentInfo?.version || init?._meta?.agentVersion || null;
    if (this.runtime === 'hermes') {
      if (this.agentVersion === '0.0.0') this.agentVersion = null; // no install stamp on this checkout
      this.tools.clear();
    }
    this.finishedHermesTools.clear();
    this.hermesGateway = false;
    this.authMethods = Array.isArray(init?.authMethods) ? init.authMethods : [];
    this.authTried = false;
    this.defaultAuth = init?._meta?.defaultAuthMethodId || null;
    this.canLoad = !!init?.agentCapabilities?.loadSession;
    this.mcpHttp = !!init?.agentCapabilities?.mcpCapabilities?.http;
    const mcpServers = await this.worldToolsServers();
    // Where Grok's events file stands now: only what this open writes counts (watchWorldTools).
    let eventsFrom = 0;
    if (this.runtime === 'grok' && this.sessionId) { try { eventsFrom = fs.statSync(grokEventsFile(this.sessionId) || '').size; } catch { eventsFrom = 0; } }
    // A remote Hermes works in the other machine's home folder (its shell says which), never in a path from here.
    const cwd = this.remote ? (this.remote.cwd || await Promise.race([this.remoteCwdReady, new Promise((r) => setTimeout(() => r(null), 10000))]) || '.') : this.cwd;
    this.acpCwd = cwd;
    // Its project's memory folder (memory.js; Anorak, 2 Dec 06:46: every runtime reads and adds to the folder's memory),
    // as the one extra folder it may write, for an agent that takes extra folders (codex-acp: they become its sandbox's
    // writable roots, so 'me.mjs remember' never asks). Not for a remote Hermes (that folder is on this machine).
    const extra = this.remote ? [] : extraFoldersFor(init, cwd, process.env, HEAVY_LOCK_DIR, this.name, SCRATCH_ROOT, QUESTIONS_DIR);
    const more = extra.length ? { additionalDirectories: extra } : {};
    let opened = null;
    const before = this.sessionId;
    this.restartNote = null; // made anew at each start, from the thread as it is now
    if (this.mustLoad && this.sessionId && !this.canLoad) throw new Error(`${this.label} cannot continue a saved session here (it offers no session/load)`);
    if (this.sessionId && this.canLoad) {
      this.replaying = true;
      this.replayWake = null;
      try {
        opened = await this.signedIn(() => this.call('session/load', { sessionId: this.sessionId, cwd, mcpServers, ...more }, 120000));
        this.flushText({ history: true });
        this.endReplayTurn();
        if (!this.reconnect.quiet) this.emit('notice', { subtype: 'history', text: `resumed ${this.label} session ${this.sessionId.slice(0, 8)}` }); // a quiet break leaves no line in the thread
        if (this.mustLoad) { this.mustLoad = false; this.persist(); }
        // Opened, and nothing was ever said in it: the account it was started with never went out.
        if (opened?._meta?.messages === 0) this.restartNote = await this.accountOf('nothing was saved in it');
        else if (opened?._meta?.torn) this.restartNote = TORN_NOTE;
      } catch (e) {
        if (this.mustLoad) {
          const open = /thread_active_writer|active writer/i.test(e.message);
          throw new Error(open
            ? `session ${this.sessionId.slice(0, 8)} is still open in another ${this.label} window or terminal: close it there, then continue it here`
            : `could not continue ${this.label} session ${this.sessionId.slice(0, 8)}: ${clip(e.message, 160)}`);
        }
        // Stopped while it opened (its Stop button, a move, a new thread): the session is whole and stays its own (Hacker,
        // 26 Dec). Only an app that ended by itself, or refused, gets a new one: else a session that breaks it did so forever.
        if (this.proc === proc ? this.killing : this.notOpened?.own !== false) throw e;
        this.restartNote = await this.accountOf(clip(e.message, 120));
        this.emit('notice', { subtype: 'history', text: `${this.label} could not load session ${this.sessionId.slice(0, 8)} (${clip(e.message, 120)}): a new one starts${this.restartNote ? ', and your next message takes the newest part of this thread along' : ''}` });
        this.sessionId = null;
      } finally {
        this.replaying = false;
        this.replayTurn = null;
        this.msg = null;
      }
    }
    const resumed = Boolean(opened);
    if (!opened) {
      opened = await this.signedIn(() => this.call('session/new', { cwd, mcpServers, ...more }, 120000));
      this.sessionId = opened?.sessionId || null;
      if (!this.sessionId) throw new Error('session/new returned no sessionId');
      if (!before) this.restartNote = await this.accountOf('it was lost at an earlier start'); // no thread yet, or put on a new one: none
      // A load can fail (Pi: its file is gone or broken): the new session must not become a new
      // agent in the village. Its first session stays its identity (as newThread does), so the body, voice, seat, card and
      // hours kept under that key stay its own (Anorak, 9 Dec 15:53: Qwen King lost his picked body to a restart).
      const kept = keptIdentity(this.identity, before, this.sessionId);
      if (kept !== this.identity) {
        this.identity = kept;
        this.hub.log(`[${this.name}] new ${this.label} session ${this.sessionId.slice(0, 8)}; identity stays ${kept.slice(0, 8)}`);
        this.persist();
      }
    }
    if (proc !== this.proc || this.killing) throw new Error('stopped while it opened');
    if (this.mustAsk && this.runtime !== 'grok') this.effectivePermissionMode = null; // only what this process says counts
    this.readSessionState(opened);
    // The Windows checkout can identify itself as 0.0.0. Detect the gateway by its session
    // policy and close capability, not a string comparison. A custom launcher owns its own meter.
    const gateway = this.runtime === 'hermes' && !!init?.agentCapabilities?.sessionCapabilities?.close &&
      Array.isArray(opened?.configOptions) && opened.configOptions.some((o) => o?.id === 'edit_approval_policy');
    this.hermesModelConfig = gateway && opened.configOptions.some(o => o?.id === 'model' && o.type === 'select');
    this.hermesGateway = gateway && !this.command;
    this.gatewayStamp = this.hermesGateway && !this.remote ? hermesGatewayStamp(resolveHermesHome(this.hermesHome).path) : null;
    // Persist zero before the first prompt, including if the engine immediately closes.
    if (this.hermesGateway && (!resumed || opened?._meta?.messages === 0 ||
        (this.gatewayStamp && this.hermesTotals?.stamp && this.gatewayStamp !== this.hermesTotals.stamp))) {
      this.hermesTotals = { sessionId: this.sessionId, stamp: this.gatewayStamp, counts: {} };
    }
    // On the first load from a pre-meter engine there is no way to subtract the old turns.
    // Record a baseline instead of billing an entire history as one new reply.
    this.needHermesBaseline = this.hermesGateway && resumed && this.hermesTotals?.sessionId !== this.sessionId;
    const mode = this.permissionMode && this.runtime !== 'grok' ? this.modeIdFor(this.permissionMode) : null; // Grok's is in its launch
    if (mode && mode !== this.effectivePermissionMode) {
      await this.call('session/set_mode', { sessionId: this.sessionId, modeId: mode }).then(() => { this.effectivePermissionMode = this.reportedMode(mode); }, (e) => {
        if (this.mustAsk) throw Object.assign(new Error(`${this.label} refused the mode that asks first: ${e.message}`), { notAsking: true });
        if (this.geminiModeRestart) throw e;
        this.hub.log(`[${this.name}] set_mode ${mode} failed: ${e.message}`);
      });
    }
    if (this.mustAsk) this.checkItAsks(mode);
    this.settleAsks();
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
    // On a fresh Codex session with no effort named, apply the default (medium) rather than keeping whatever Codex opened with (1 Jan 11:29).
    const codexDefaultEffort = this.runtime === 'codex' && !this.effort && !resumed && Boolean(this.resolvedModel);
    if (this.model || this.effort || codexDefaultEffort || (this.runtime === 'grok' && this.contextWindow)) {
      await this.applyModelAndEffort(this.model || this.resolvedModel, this.effort, { forceContextWindow: this.runtime === 'grok' && Boolean(this.contextWindow) })
        .catch((e) => this.hub.log(`[${this.name}] model/effort/context not applied: ${e.message}`));
    }
    if (proc !== this.proc || this.killing) throw new Error('stopped while it opened'); // it answered as its time ran out: nothing may go out to it now
    this.isReady = true;
    this.reconnect.upAt = Date.now();
    this.reconnect.quiet = false;
    this.persist();
    this.emit('init', {
      sessionId: this.sessionId, model: this.resolvedModel, permissionMode: this.effectivePermissionMode, ...this.asksFields(), cwd: this.remote ? `${this.remote.host}:${cwd}` : this.cwd,
      tools: [], mcpServers: mcpServers.map((s) => ({ name: s.name, status: 'given' })), agents: [],
      claudeCodeVersion: null, runtime: this.runtime, hermesVersion: this.agentVersion, agentVersion: this.agentVersion,
    });
    this.emit('meta', { models: this.models, subscription: null, claudeCodeVersion: null, permissionMode: this.effectivePermissionMode, ...this.asksFields(), resolvedEffort: this.resolvedEffort, runtime: this.runtime, hermesVersion: this.agentVersion, agentVersion: this.agentVersion, modes: this.availableModes || null });
    this.recomputeStatus();
    this.tellAsks();
    this.readGrokContext(); // a reopened Grok session's bar before its first turn here
    this.watchWorldTools(proc, mcpServers.map((s) => s.name), eventsFrom);
    this.pump();
  }

  /** Pi only, and not while the note of a move waits, which tells more: the short account of its thread (index.js threadAccount). */
  async accountOf(why) {
    if (this.runtime !== 'pi' || this.moveNote || !this.hub.threadAccount) return null;
    try { return await this.hub.threadAccount(this, why); } catch (e) { this.hub.log(`[${this.name}] no account of its thread: ${e.message}`); return null; }
  }

  /**
   * Grok only: 15 s after it opened, did it connect the Oasis server it was given? If not, the panel says so (a notice
   * and worldToolsMissing in the snapshot) instead of the agent finding out from a failed call. Other runtimes keep no
   * such record here.
   */
  watchWorldTools(proc, names, from) {
    this.worldToolsMissing = null;
    if (this.runtime !== 'grok' || this.remote || !names.length || !this.sessionId) return;
    const sid = this.sessionId;
    const t = setTimeout(() => {
      if (proc !== this.proc || sid !== this.sessionId) return;
      const file = grokEventsFile(sid);
      if (!file) return;
      let text = '';
      try { const fd = fs.openSync(file, 'r'); try { const size = fs.fstatSync(fd).size; const start = Math.min(from || 0, size); const buf = Buffer.alloc(size - start); fs.readSync(fd, buf, 0, buf.length, start); text = buf.toString('utf8'); } finally { fs.closeSync(fd); } } catch { return; }
      const state = grokServerState(text, names);
      if (state === 'connected') return;
      const clash = clashingMcpJson(this.acpCwd || this.cwd, names);
      const why = clash ? `${clash} also names a server "${names[0]}", and Grok then starts none` : state === 'failed' ? 'Grok could not connect to it' : 'its session shows no connection';
      this.worldToolsMissing = `${this.label} started without the Oasis world tools: ${why}`;
      this.hub.log(`[${this.name}] ${this.worldToolsMissing}`);
      this.emit('notice', { subtype: 'world', text: this.worldToolsMissing });
    }, 15000);
    t.unref?.();
  }

  /**
   * The Oasis world tools, free tools only (worldproxy.js): here a stdio server Hermes starts; for a remote Hermes the
   * engine's gate, reached at 127.0.0.1:<worldPort> on the other machine through the SSH line. A raw `command` gets none.
   */
  async worldToolsServers() {
    if (!this.worldTools || this.command || this.fence) return [];
    if (this.remote) {
      const gate = await this.gateReady;
      return gate ? [{ type: 'http', name: worldServerName(this.runtime), url: `http://127.0.0.1:${this.remote.worldPort}${gate.path}`, headers: [] }] : [];
    }
    // An agent that takes MCP over HTTP (Codex, Grok) gets the engine's gate: every Oasis tool, and a permission card
    // before the ones that spend credits or change worlds (askTool). One gate per process, closed with it (onExit).
    if (this.mcpHttp) {
      if (!this.gate) {
        const travel = this.hub.onlineTravel ? (req) => this.hub.onlineTravel(this.id, req) : null;
        this.gate = await startWorldGateServer(worldToolsUrl(), { port: 0, own: screenshotOwn(this), ask: (name, args) => this.askTool(name, args), travel }).catch((e) => {
          this.hub.log(`[${this.name}] world gate did not start (${e.message}): free tools only`);
          return null;
        });
      }
      if (this.gate) return [{ type: 'http', name: worldServerName(this.runtime), url: this.gate.url, headers: [] }];
    }
    // Hermes may not hand its own environment to the servers it starts: the local key (token.js) goes along by name.
    const token = requiredToken();
    // Whose gate it is: a screenshot that names nobody takes its own avatar (gate-tools.js), and online travel routes
    // through this agent's engine binding (online-travel.js).
    const env = [
      { name: 'OASIS_AGENT_ID', value: this.id },
      { name: 'OASIS_AGENT_NAME', value: String(this.name || '') },
      ...(this.secret ? [{ name: 'OASIS_AGENT_SECRET', value: this.secret }] : []),
      ...(this.hub.url ? [{ name: 'OASIS_ENGINE_URL', value: this.hub.url }] : []),
      ...(token ? [{ name: 'OASIS_LOCAL_TOKEN', value: token }] : []),
    ];
    return [{ name: worldServerName(this.runtime), command: process.execPath, args: [PROXY_SCRIPT, worldToolsUrl()], env }];
  }

  /**
   * An agent that wants sign-in first (Grok) answers "Authentication required": authenticate once, with its own default
   * method (the person's own login on this machine; the first time it may open their browser), then try again.
   */
  async signedIn(fn) {
    try { return await fn(); } catch (e) {
      if (!/auth/i.test(e.message) || !this.authMethods?.length || this.authTried) throw e;
      // Gemini (agy): its sign-in is his own hand in agy itself, never started by us (it would open a browser on his
      // desktop, maybe at an engine restart). Say what to do instead.
      if (this.runtime === 'gemini') throw new Error(`${GEMINI_SIGN_IN} (agy said: ${e.message})`);
      this.authTried = true;
      const methodId = this.defaultAuth || this.authMethods[0].id;
      this.emit('notice', { subtype: 'auth', text: `${this.label} asks to sign in (${methodId}): using the login on this machine` });
      await this.call('authenticate', { methodId }, 300000);
      return fn();
    }
  }

  /** Must it ask here? Moved by the Oasis in an asking mode, and nobody has given it one that asks nothing since. */
  get mustAsk() {
    return this.askingHeld && !['bypassPermissions', 'agent-full-access', 'dontAsk', 'dont_ask'].includes(this.permissionMode) && !runtimeModeFor(this.runtime, this.permissionMode).args?.length;
  }

  /** Why this app would not ask on this PC although its asking mode is set, or null (move-mode.js). */
  wontAskHere() {
    return wontAsk(this.runtime, { cwd: this.cwd, hermesHome: this.runtime === 'hermes' ? resolveHermesHome(this.hermesHome).path : null });
  }

  /**
   * What the panel may say about asking: asksNote is the sentence it shows when "it asks" would not be true. Grok reports
   * no mode, so what is in effect is what its launch names; where that is not known the panel says so (null), never "asks".
   */
  settleAsks() {
    this.asksNote = null;
    if (this.runtime === 'pi') { this.effectivePermissionMode = null; this.asksNote = 'Pi has no way to ask: it runs commands and changes files by itself.'; return; }
    const ownStart = !this.remote && !this.command; // the Oasis starts it here, so its settings are on this PC
    if (this.runtime === 'hermes' && ownStart) {
      const asking = ['default', 'accept_edits'].includes(MODES[this.permissionMode || this.effectivePermissionMode]);
      const wont = asking ? this.wontAskHere() : null;
      if (wont) { this.effectivePermissionMode = null; this.asksNote = wontAskWords('hermes', wont); }
      return;
    }
    if (this.runtime !== 'grok') return;
    const mode = this.permissionMode;
    const as = this.proc ? this.grokRuns : ownStart ? grokLaunch(mode) : 'plain';
    if (as === 'always') { this.effectivePermissionMode = mode; return; }
    const wont = as !== 'asks' ? null : this.proc ? this.grokWont : this.wontAskHere();
    this.effectivePermissionMode = as === 'asks' && !wont ? 'default' : null;
    if (wont) this.asksNote = wontAskWords('grok', wont);
    else if (as === 'asks' && ['acceptEdits', 'accept_edits'].includes(mode)) this.asksNote = 'Grok has no "accept edits" here: it asks before edits too.';
    else if (as === 'plain' && mode) this.asksNote = 'The Oasis does not start this Grok itself: whether it asks is set in Grok.';
  }

  /** For the page: with asksNote there, permissionMode counts as it is, null (not known) too. */
  asksFields() { return this.runtime === 'grok' || this.asksNote ? { asksNote: this.asksNote } : {}; }

  /** The same sentence once in the thread, when it starts like that. */
  tellAsks() {
    if (this.asksNote && this.runtime !== 'pi' && this.asksNote !== this.asksTold) this.emit('notice', { subtype: 'mode', text: this.asksNote });
    this.asksTold = this.asksNote;
  }

  /** Throws unless the asking mode it was moved with is in effect. mode: the app's own id of it (modeIdFor). */
  checkItAsks(mode) {
    const own = this.runtime === 'grok' ? this.grokWont : this.wontAskHere();
    const no = (why) => Object.assign(new Error(why), { notAsking: true });
    if (own) throw no(own);
    // Grok reports no mode: its launch names it (presetCommand).
    if (this.runtime === 'grok' ? this.grokRuns !== 'asks' : !mode || this.effectivePermissionMode !== mode) throw no(`${this.label} did not take the mode that asks first${this.effectivePermissionMode ? ` (it says ${this.effectivePermissionMode})` : ''}`);
  }

  /** A mode the page asks for, as this agent names it: Hermes's (and the Claude names for them), or one the agent listed. */
  modeIdFor(mode) {
    if (this.availableModes?.includes(mode)) return mode;
    const t = runtimeModeFor(this.runtime, mode);
    return t.mode && (!this.availableModes?.length || this.availableModes.includes(t.mode)) ? t.mode : null;
  }

  reportedMode(mode) {
    return this.runtime === 'gemini' && this.geminiLaunchBypass ? 'bypassPermissions' : mode;
  }

  readSessionState(r) {
    if (Array.isArray(r?.modes?.availableModes)) this.availableModes = r.modes.availableModes.map((m) => m.id).filter(Boolean);
    const models = r?.models;
    if (models?.availableModels) {
      // One row per model with its efforts (harnessModels); the current one split into model and effort.
      const rows = harnessModels(models.availableModels, { runtime: this.runtime });
      // The plain names first (they read well in a refusal line), then every id the tool takes.
      this.modelIds = [...rows.map((row) => row.value), ...rows.flatMap((row) => row.ids)];
      this.models = rows.map((row) => ({
        value: row.value,
        resolvedModel: row.value,
        displayName: row.displayName,
        efforts: row.efforts,
        defaultEffort: row.defaultEffort,
        ...(row.contextWindows?.length ? { contextWindows: row.contextWindows, defaultContextWindow: row.defaultContextWindow } : {}),
      }));
      if (models.currentModelId) {
        const now = splitModelId(models.currentModelId);
        this.resolvedModel = now.base;
        if (now.effort) this.resolvedEffort = now.effort;
      }
      if (this.runtime !== 'hermes' && this.models.length) {
        seenModels.set(this.runtime, {
          current: this.resolvedModel,
          list: this.models.map((m) => ({
            id: m.value,
            name: m.displayName,
            efforts: m.efforts,
            defaultEffort: m.defaultEffort,
            ...(m.contextWindows?.length ? { contextWindows: m.contextWindows, defaultContextWindow: m.defaultContextWindow } : {}),
          })),
        });
      }
    }
    // The tool's own effort option (Grok: configOptions, category thought_level), and its current value.
    const options = Array.isArray(r?.configOptions) ? r.configOptions : [];
    const option = options.find((o) => o?.category === 'thought_level' && o?.type === 'select');
    if (option?.id) { this.effortOption = option.id; if (typeof option.currentValue === 'string') this.resolvedEffort = this.levelNow(option.currentValue); }
    // Hermes lists models in *both* fields. The effort picker is specific to the current
    // provider/model, unlike the per-model rows returned by Codex and Grok.
    if (this.runtime === 'hermes' && this.models?.length && option?.id === 'reasoning_effort') {
      const current = options.find((o) => o?.category === 'model')?.currentValue || this.resolvedModel;
      const row = this.modelRow(current);
      if (row) {
        this.resolvedModel = row.value;
        const levels = configValues(option);
        // After a pick, 1.1.2 omits 'default' from the menu but still accepts a reset.
        if (levels.length && !levels.includes('default')) levels.unshift('default');
        row.efforts = levels;
        row.defaultEffort = levels.includes('default') ? 'default' : null;
      }
    }
    // Models listed only as a config option (OpenCode: configOptions, category 'model'), when `models` is absent.
    const hasHermesList = this.runtime === 'hermes' && this.models?.length && !this.modelOption;
    const modelOption = !models?.availableModels && !hasHermesList ? options.find((o) => o?.category === 'model' && o?.type === 'select') : null;
    if (modelOption?.id) {
      this.modelOption = modelOption.id;
      const efforts = configValues(option);
      const rows = configModelRows(modelOption, efforts);
      if (rows.length) {
        this.modelIds = rows.map((row) => row.value);
        this.models = rows.map((row) => ({ value: row.value, resolvedModel: row.value, displayName: row.displayName, efforts: row.efforts, defaultEffort: row.defaultEffort }));
        if (typeof modelOption.currentValue === 'string') this.resolvedModel = modelOption.currentValue;
        if (this.runtime !== 'hermes') seenModels.set(this.runtime, { current: this.resolvedModel, list: this.models.map((m) => ({ id: m.value, name: m.displayName, efforts: m.efforts, defaultEffort: m.defaultEffort })) });
      }
    }
    if (this.runtime === 'gemini' && this.geminiLaunchBypass) this.effectivePermissionMode = 'bypassPermissions';
    // Grok's launch says whether it asks (settleAsks); a "default" from it would not say what Claude's settings do to that.
    else if (r?.modes?.currentModeId && !(this.runtime === 'grok' && r.modes.currentModeId === 'default')) this.effectivePermissionMode = r.modes.currentModeId;
  }

  onExit(code, signal, why) {
    const wasKilling = this.killing;
    const wasSessionEnded = this.piSessionEnded;
    this.piSessionEnded = false;
    // A confirmed switch survives either our stop or the old child exiting by itself.
    const pendingMode = (this.runtime === 'gemini' || this.runtime === 'grok' || this.runtime === 'codex') && this.restartPending;
    const modeRestart = pendingMode && !this.hub.stopping?.();
    if (pendingMode) this.restartPending = false;
    const keepQueued = modeRestart || this.geminiModeRestart;
    // Its app never took it in: no work of its own runs, its messages wait in the journal. It is free to move, by hand
    // or by the Oasis (Hustler and Anorakdev, 25 Dec: it counted as busy for good, even after a restart).
    if (!modeRestart && !this.switching && ((!this.isReady && !wasSessionEnded) || this.closedWhy)) {
      this.notOpened = this.stopHeld ? { why: STOPPED_OPENING, own: true } : this.closedWhy || (wasKilling ? { why: STOPPED_OPENING, own: true } : { why: why ? 'it could not be started' : 'it quit while it opened', own: false });
      this.notOpened.since = this.openingSince;
      this.killing = false;
    }
    this.closedWhy = null;
    this.proc = null;
    this.isReady = false;
    if (this.runtime === 'gemini') this.effectivePermissionMode = null;
    // The open prompt's promise handlers see a different process (pump) and leave the turn alone: a turn cut off by
    // the process ending keeps turnOpenAt, so the next engine start tells the agent to carry on (resume.js).
    for (const [, c] of this.calls) { clearTimeout(c.timer); c.reject(new Error('process exited')); }
    this.calls.clear();
    this.endSubagents();
    for (const [id, p] of this.permissions) { clearTimeout(p.timer); this.emit('permission.resolved', { requestId: id, behavior: 'cancelled' }); }
    this.permissions.clear();
    // A cut-off active turn is still in the durable journal (pump removed it from pendingUser, not the journal).
    // Restore those entries ahead of the retained next-turn queue, once, before the replacement can pump it.
    if (modeRestart && this.turnRunning) {
      const active = new Set(this.turnItems);
      if (this.interrupted) {
        // Interrupt is the cancellation decision, not its eventual acknowledgement from the child.
        // Retire only that active turn from durable recovery; never-started waiting messages remain queued.
        for (const uuid of active) { this.hub.journal?.done(this.id, uuid); this.pendingUser.delete(uuid); }
        this.queue = this.queue.filter((it) => !active.has(it.uuid));
        this.turnOpenAt = null;
        this.resumedAt = null;
        this.persist();
        this.emit('notice', { subtype: 'mode', text: `${this.label} exited after Interrupt: the cancelled turn will not be replayed; waiting messages stay queued for the same session` });
      } else {
        const queued = new Set(this.queue.map((it) => it.uuid));
        const replay = (this.hub.journal?.queuedFor(this.id) || []).filter((it) => active.has(it.uuid) && !queued.has(it.uuid));
        for (const it of replay) this.pendingUser.set(it.uuid, { text: it.text, sentAt: Date.now(), turnWasRunning: false, turnIndex: this.turnIndex });
        this.queue.unshift(...replay.map((it) => ({ uuid: it.uuid, text: it.text, images: loadPictures(it.images), picture: null, resume: it.resume === true, scheduled: it.scheduled || null })));
        this.emit('notice', { subtype: 'mode', text: `${this.label} exited before the confirmed restart: ${replay.length} interrupted message(s) retained in the journal and queued for the same session` });
      }
    }
    // What Hermes never saved stays in the journal; a mode restart also retains its in-memory next-turn queue.
    if (!keepQueued) { this.queue = []; this.pendingUser.clear(); }
    this.turnItems = [];
    this.agyUnhold();
    this.planUnhold();
    this.agySwitching = false;
    const wasPi = this.runtime === 'pi';
    const wasTurnRunning = this.turnRunning;
    const wasCompacting = this.piCompacting || this.piAutoCompacting;
    const wasCompactMidTurn = this.piCompactMidTurn;
    const hadTurnTools = (this.turnTools || 0) > 0;
    const wasInterrupted = this.interrupted;
    if (wasCompacting) this.piCompactGen += 1;
    this.piCompacting = false;
    this.piAutoCompacting = false;
    this.piCompactMidTurn = false;
    this.piCompactAfterTurn = false;
    clearTimeout(this.piCompactTimer);
    this.piCompactTimer = null;
    this.clearPiPoolWait();
    if (this.turnRunning) this.flushText();
    this.turnRunning = false;
    this.interrupted = false;
    if (wasPi) this.wakePiPoolPeers();
    this.scheduledPending = null;
    this.scheduledRun = false;
    this.emit('exit', { code, signal, stderr: wasKilling ? undefined : this.stderrTail.slice(-5), ...(this.switching ? { switching: true } : {}), ...(this.stopSaid ? { stopped: true } : {}), ...(!wasKilling && code !== 0 && !this.failReason && this.quietBreak() ? { quiet: true } : {}) });
    this.stopSaid = false;
    const failed = this.failReason;
    this.failReason = null;
    if (this.gate) { const g = this.gate; this.gate = null; this.gateClosing = g.close().catch(() => {}); }
    if (failed) this.setStatus(STATUS.ERROR, failed);
    else if (wasKilling || code === 0) this.setStatus(STATUS.IDLE, wasKilling ? 'stopped' : 'exited');
    else if (this.remote) this.lineDropped(code);
    else {
      // The sign has about 36 characters: what happened and what to do. The code goes to the log.
      this.hub.log(`[${this.name}] ${this.label} ${why ? `did not start: ${why}` : `exited (code ${code}${signal ? ', ' + signal : ''})`}`);
      this.setStatus(STATUS.ERROR, why ? `${this.label} did not start: ${why}` : `${this.label} quit: send it a message`);
    }
    if (modeRestart) {
      this.restartPending = false;
      this.geminiModeRestart = true;
      this.effectivePermissionMode = null;
      void Promise.resolve(this.gateClosing).then(() => {
        if (!this.hub.stopping?.()) {
          this.start();
          if (!this.proc) {
            this.geminiModeRestart = false;
            this.killing = false; // the old child is gone; a normal retry must not remain marked as stopping
            this.emit('error', { message: `${this.label} restart did not start: ${this.statusReason}` });
          }
        }
      }).catch((e) => {
        this.geminiModeRestart = false;
        if (!this.proc) this.killing = false;
        this.setStatus(STATUS.ERROR, `mode restart failed: ${e.message}`);
        this.emit('error', { message: `mode restart failed: ${e.message}` });
      });
    } else if (this.geminiModeRestart) this.geminiModeRestart = false;
    // A Pi whose compaction did not end (piRecover), whose process went while it compacted (pool or automatic), or whose
    // session ended after a finished turn while follow-ups were already queued: started again AT MOST ONCE per waiting
    // message, then stopped with an error he can read if it dies again. A stop/interrupt he pressed, or the engine
    // closing, starts nothing.
    const recover = this.piRecovering;
    this.piRecovering = null;
    const pendingUuids = wasPi ? (this.hub.journal?.queuedFor(this.id) || []).map((e) => e.uuid) : [];
    const autoRecover = Boolean(recover || (wasCompacting && !wasKilling) || (wasSessionEnded && !wasKilling && pendingUuids.length > 0));
    if (wasPi && !this.hub.stopping?.() && !this.stopHeld && !wasInterrupted && autoRecover) {
      const exhausted = pendingUuids.length
        ? pendingUuids.some((u) => this.piRecoveredUuids.has(u))
        : this.piIdleCompactRecoveries >= 1;
      const sessionOnly = wasSessionEnded && !recover && !wasCompacting;
      if (exhausted) {
        const msg = sessionOnly
          ? 'Pi session ended again with queued work: send it a message to try once more'
          : 'Pi stopped during compaction again: send it a message to try once more';
        this.hub.log(`[${this.name}] ${msg}`);
        this.setStatus(STATUS.ERROR, msg);
        this.emit('notice', { subtype: 'compact-failed', text: sessionOnly
          ? 'Pi ended its session twice with the same queued message. Stopped restarting automatically; your message is still queued.'
          : 'Pi stopped during compaction twice for the same message. Stopped restarting automatically; your message is still queued.' });
      } else {
        if (pendingUuids.length) { for (const u of pendingUuids) this.piRecoveredUuids.add(u); }
        else this.piIdleCompactRecoveries += 1;
        if (wasTurnRunning && wasCompacting && (hadTurnTools || wasCompactMidTurn)) this.piContinueNote = PI_COMPACT_CONTINUE;
        const why = recover?.why || (sessionOnly ? 'its session ended with queued work' : 'its process ended while it compacted');
        this.killing = false;
        this.sendChain = this.sendChain.then(() => this.piRestart(why)).catch((e) => this.hub.log(`[${this.name}] Pi could not be started again (${e.message})`));
      }
    }
  }

  /**
   * A remote agent's line ended by itself (network, the Pi off, ssh refused). It tries again after 5 s, 15 s, 30 s, 1, 2
   * and 5 minutes; a turn cut off is told to carry on, and the messages in the journal go out again. With no work
   * pending it does so quietly, and only giving up is an error, which pings the owner (Og's line from abroad broke
   * twice in one night, each time with a ping: Anorakdev, 26 Dec). Quietly: what it says of itself stays as it was, also
   * while the line opens again, so a finished turn he has not looked at keeps its tick and an old error does not ping
   * twice (Merge Kid, 26 Dec). While this PC itself is offline a quiet one waits without counting its tries. After giving up, the next message starts the line again.
   */
  lineDropped(code) {
    // The status reaches the page and Telegram: of the app's stderr only ssh's and the far shell's own lines go there.
    const said = this.stderrTail.filter((l) => SSH_OWN.test(l)).slice(-1)[0] || `ssh exit ${code}`;
    const quiet = this.quietBreak();
    const n = this.lineTries();
    this.reconnect.upAt = 0;
    this.reconnect.quiet = quiet;
    // It never stood and nothing waits (a typo, no key, the host off at its summon): more tries help nobody, each would ping.
    if (!this.sessionId && this.farAtRest()) {
      this.setStatus(STATUS.ERROR, `${this.remote.host} not reachable: ${clip(said, 120)} (the next message tries again)`);
      this.reconnect.tries = 0;
      return;
    }
    if (n >= RECONNECT_S.length) {
      this.setStatus(STATUS.ERROR, `${this.remote.host} not reachable: ${clip(said, 120)} (gave up; the next message tries again)`);
      this.reconnect.tries = 0;
      return;
    }
    const wait = RECONNECT_S[n];
    this.reconnect.tries = n + 1;
    if (quiet) {
      this.hub.log(`[${this.name}] ${this.remote.host}: the line ended at rest (${clip(said, 100)}); trying again in ${wait} s (${n + 1}/${RECONNECT_S.length})`);
      // Only what is no longer true goes: that it opens (its first line since the engine started), or an error of the line itself.
      const itsOwn = this.status === STATUS.ERROR && this.lastOutcome?.outcome === 'error' && this.statusReason === this.lastOutcome.reason;
      if (this.status === STATUS.WORKING || (this.status === STATUS.ERROR && !itsOwn)) this.setStatus(STATUS.IDLE, 'its line ended; it reconnects by itself');
    } else this.setStatus(STATUS.ERROR, `${this.remote.host} not reachable: ${clip(said, 100)}; trying again in ${wait} s (${n + 1}/${RECONNECT_S.length})`);
    this.reconnectIn(wait);
  }

  /** A far agent no turn and no message waits for. */
  farAtRest() { return Boolean(this.remote) && !this.turnOpenAt && !this.hub.journal?.queuedFor(this.id).length; }

  /** At rest and a try is left: its line may break and come back without a word to anybody. One that never stood says so at once (lineDropped). */
  quietBreak() { return this.farAtRest() && Boolean(this.sessionId) && this.lineTries() < RECONNECT_S.length; }

  /** A new message or wake-up at rest gets every try, whatever the quiet ones used up; one that goes out again after a break does not. */
  freshTries(uuid) {
    if (!this.remote || this.turnOpenAt || this.hub.journal?.queuedFor(this.id).some((e) => e.uuid !== uuid)) return;
    this.reconnect.tries = 0;
    this.reconnect.quiet = false;
  }

  /** The tries so far; a line that stood for a while started them anew. */
  lineTries() { return this.reconnect.upAt && Date.now() - this.reconnect.upAt >= LINE_STOOD_MS ? 0 : this.reconnect.tries; }

  reconnectIn(wait) {
    clearTimeout(this.reconnect.timer);
    this.reconnect.timer = setTimeout(() => {
      this.reconnect.timer = null;
      if (this.proc || this.killing) return;
      if (this.farAtRest() && this.hub.isOffline?.()) { this.reconnectIn(60); return; } // this PC is offline: no try is spent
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
      if (m.error) c.reject(Object.assign(new Error(m.error.data?.details || m.error.message || 'error'), { data: m.error.data }));
      else c.resolve(m.result);
      return;
    }
    if (m.method === 'session/update') return this.onUpdate(m.params?.update || {});
    if (m.method === '_x.ai/session_notification' && this.runtime === 'grok') {
      if (m.params?.sessionId && this.sessionId && m.params.sessionId !== this.sessionId) return;
      const u = m.params?.update;
      const sel = Number(u?.context_window_selection);
      if (u?.sessionUpdate === 'model_changed' && Number.isInteger(sel) && sel > 0) {
        clearTimeout(this.grokContextTimer);
        this.grokContextTimer = null;
        this.resolvedContextWindow = sel;
        this.grokContextAppliedAtMs = Date.now();
        const used = this.lastContext?.usedTokens ?? 0;
        this.lastContext = this.withNote({ usedTokens: used, maxTokens: sel, percent: Math.round((used / sel) * 1000) / 10, model: this.resolvedModel });
        if (!this.replaying) {
          this.emit('context', this.lastContext);
          // While a newer context switch is queued or in flight, never emit applied: 'now' (which would
          // clear pending state on listeners); carry the live resolvedContextWindow alongside the pending target.
          const pendingTarget = this.pendingContextWindowTarget();
          if (pendingTarget !== null) {
            this.emit('contextWindow', {
              contextWindow: pendingTarget === 'default' ? null : pendingTarget,
              resolvedContextWindow: this.resolvedContextWindow,
              applied: 'after this turn',
            });
          } else {
            this.emit('contextWindow', { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'now' });
          }
        }
      }
      return;
    }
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
    // The stuck-turn watchdog: every live update is a sign of life (thoughts and terminal output too, which show nowhere).
    if (!this.replaying) this.hub.turnActivity?.(this.id);
    // Its answer comes in from that app's own server: this PC is online (network.js). Pi and Hermes may ask a model on this PC.
    // Not by a few words: some say "stream disconnected" as an answer.
    if (!this.replaying && ['codex', 'gemini', 'grok'].includes(this.runtime) && (/^(agent_thought_chunk|tool_call)$/.test(u.sessionUpdate) || (u.sessionUpdate === 'agent_message_chunk' && this.lastText.length >= CUT_OFF_MAX))) this.hub.heardLine?.(false);
    switch (u.sessionUpdate) {
      case 'agent_message_chunk': {
        this.replayWake = null; // it answers: the next replayed words are not that wake-up's
        let text = u.content?.type === 'text' ? u.content.text : '';
        if (!text) return;
        // Hermes 0.23 with reasoning shown (display.show_reasoning) ends a streamed answer with one more chunk: a
        // "💭 Reasoning" block and the whole answer again (seen with Og, 2026-11-19). A chunk that only repeats what
        // was already streamed is dropped; the reasoning itself came as agent_thought_chunk, which the thread skips.
        const sofar = this.msg?.raw.trim(); // as it was sent: the thread's text may hold fixed words instead
        if (sofar && sofar.length >= 12 && text.length > sofar.length && text.trimEnd().endsWith(sofar)) return;
        if (!this.msg) this.msg = { id: `hermes-${randomUUID().slice(0, 8)}`, text: '', raw: '', starts: [], sent: 0 };
        this.msg.raw += text; // for planRefusal only
        // Pi's adapter puts its server's error in a chunk of its own: the thread gets fixed words in its place.
        const own = this.runtime === 'pi' ? /^\n?\(model error: ([\s\S]*)\)$/.exec(text)?.[1] : null;
        if (own != null) text = `\n(The model server gave an error: ${failureWords(own)}. Its own words are not shown.)`;
        // Where a failure's heading may start: a chunk with no space before it, or one that holds a whole heading.
        if (this.runtime === 'hermes' && (!/^[ \t]/.test(text) || hermesFailureReply(text))) this.msg.starts.push(this.msg.text.length);
        // Hermes' adapter answers a run that raised with "Error: …", in one chunk, first thing in the message.
        if (this.runtime === 'hermes' && !this.msg.text && /^Error: [\s\S]/.test(text)) this.msg.raised = true;
        this.msg.text += text;
        if (this.runtime === 'hermes') {
          // Nothing streams from where the provider's error begins, or may be beginning (flushText says it in fixed words).
          // The search goes back over the blank space already sent: a heading may still begin inside it.
          // A blank chunk with nothing held back begins none, so a long run of line ends is not searched at each one.
          const idle = !text.trim() && this.msg.sent === this.msg.text.length - text.length;
          const cut = this.msg.raised ? { at: 0 } : idle ? null : hermesFailureStart(this.msg.text, this.msg.starts, this.msg.text.slice(0, this.msg.sent).trimEnd().length);
          text = this.msg.text.slice(this.msg.sent, cut?.at);
          if (!text) return;
          this.msg.sent += text.length;
        }
        // Words said after Hermes' failure line: it went on, so that failure was not the turn's end (endTurn).
        if (this.planStderr && !this.replaying && text.trim()) this.planStderr.wentOn = true;
        if (!this.replaying) this.emit('text.delta', { messageId: this.msg.id, index: 0, text, parentToolUseId: null });
        return;
      }
      case 'user_message_chunk': {
        // Only during session/load: the old conversation, as it is replayed.
        const raw = u.content?.type === 'text' ? u.content.text : '';
        if (!raw || !this.replaying) return;
        const text = this.runtime === 'hermes' ? hermesReplayText(raw) : raw;
        // Each prompt block comes back on its own: the engine's notes (voice, who you are, eyes, the village) are not
        // something anyone said (Summoner, 30 Nov: codex1 showed 7 of 10 replayed user lines as bare notes).
        // Note-only: nothing but whole notes, each ending on its own closing bracket (the page's isOasisNoteOnly rule,
        // Merge Goat); a block with more after a note is kept whole, even when his words end in ']' (a link, say).
        // Every engine note ([Oasis voice|you|eyes|village|memory|move …]), not only the first four (the owner, 7 Dec:
        // '[Oasis memory' and '[Oasis move' showed as his own words in Codex and Grok threads); never the origin line.
        // A wake-up is the schedule's, as it was live: its note says so, in the block before its words or in front of
        // them. Without this every wake-up of a Codex agent was the owner's after a restart (Hacker, 24 Dec). A turn that
        // was cut off comes back as a carry-on line with the ask under it (keepRefused): whose it is, the ask says.
        const carry = [AGY_CONTINUE, PLAN_CONTINUE].find((line) => text.startsWith(line));
        const ask = carry ? text.slice(carry.length).trimStart() : text;
        const wake = this.replayWake === null ? readScheduleNote(ask) : { label: this.replayWake, text };
        if (wake && (!wake.text || (this.replayWake === null && notesOnly(wake.text)))) { this.replayWake = wake.label; return; }
        this.replayWake = null;
        if (!wake && notesOnly(text)) return;
        this.flushText(history);
        this.replayUser(wake ? wake.text : readOriginLine(ask) ? ask : text, history, wake?.label ?? null);
        return;
      }
      case 'agent_thought_chunk':
        return; // reasoning text: not shown (the Claude runtime shows none either)
      case 'tool_call': {
        if (this.runtime === 'hermes' && u.toolCallId) {
          if (this.tools.has(u.toolCallId)) {
            if (u.status === 'completed' || u.status === 'failed') this.endTool(u, history);
            return;
          }
          this.finishedHermesTools.delete(u.toolCallId);
        }
        this.flushText(history);
        if (this.planStderr && !this.replaying) this.planStderr.wentOn = true;
        if (this.runtime !== 'hermes') {
          // Codex, Grok, Gemini: shown as Claude's tools are (acp-tools.js); a subagent becomes a helper body.
          const t = acpTool(u, toolName(u.title));
          this.tools.set(u.toolCallId, t.name);
          if (!this.replaying) this.turnTools = (this.turnTools || 0) + 1;
          if (t.subagent && !this.replaying) this.onSubagent(t.subagent);
          this.emit('tool.start', { toolUseId: u.toolCallId, name: t.name, input: clipDeep(t.input), summary: clip(t.summary, 200), parentToolUseId: null, ...history });
          if (u.status === 'completed' || u.status === 'failed') this.endTool(u, history);
          return;
        }
        if (!this.replaying) this.turnTools = (this.turnTools || 0) + 1;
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
          this.resolvedContextWindow = u.size;
          this.lastContext = this.withNote({ usedTokens: u.used, maxTokens: u.size, percent: Math.round((u.used / u.size) * 1000) / 10, model: this.resolvedModel });
          if (!this.replaying) this.emit('context', this.lastContext);
        }
        return;
      case 'pi_compaction_state':
        if (this.runtime === 'pi' && !this.replaying) {
          this.piAutoCompacting = Boolean(u.active);
          if (u.active && u.midTurn) this.piCompactMidTurn = true;
          else if (!u.active) this.piCompactMidTurn = false;
        }
        return;
      case 'pi_session_ended':
        if (this.runtime === 'pi' && !this.replaying) {
          if (this.isReady) this.piSessionEnded = true;
          this.piAutoCompacting = false;
          this.isReady = false;
          if (!this.turnRunning && this.proc) {
            try { this.proc.stdin.end(); } catch { /* already gone */ }
          }
        }
        return;
      case 'config_option_update': {
        if (this.runtime !== 'hermes' || !this.isReady || this.replaying || !Array.isArray(u.configOptions)) return;
        const before = this.resolvedModel;
        const oldEffort = this.resolvedEffort;
        const levels = this.modelRow(before)?.efforts.join(',');
        this.readSessionState({ configOptions: u.configOptions });
        if (before !== this.resolvedModel || oldEffort !== this.resolvedEffort || levels !== this.modelRow(this.resolvedModel)?.efforts.join(',')) {
          this.emit('meta', { models: this.models, resolvedModel: this.resolvedModel, resolvedEffort: this.resolvedEffort });
        }
        return;
      }
      case 'current_mode_update':
        if (u.currentModeId && !(this.runtime === 'grok' && u.currentModeId === 'default')) {
          const reported = this.reportedMode(u.currentModeId);
          this.effectivePermissionMode = reported;
          if (this.runtime === 'hermes') this.settleAsks();
          this.emit('mode', { permissionMode: reported, ...(this.runtime === 'hermes' ? { effective: this.effectivePermissionMode, asksNote: this.asksNote } : {}) });
        }
        return;
      case 'oasis_notice': // an adapter's own one-line note (pi-acp.mjs: context compacted); only known subtypes
        if (u.subtype === 'compacted' && typeof u.text === 'string' && !this.replaying) this.emit('notice', { subtype: 'compacted', text: u.text.slice(0, 200) });
        return;
      case 'session_info_update':
        if (u.title) this.emit('meta', { title: u.title });
        return;
      default:
        return; // available_commands_update and anything newer
    }
  }

  endTool(u, history = {}) {
    // The editor and the gateway can both close a denied edit with the same toolCallId.
    if (this.runtime === 'hermes' && u.toolCallId) {
      if (this.finishedHermesTools.has(u.toolCallId)) return;
      if (this.finishedHermesTools.size >= 256) this.finishedHermesTools.delete(this.finishedHermesTools.values().next().value);
      this.finishedHermesTools.add(u.toolCallId);
    }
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

  /**
   * One replayed user message (session/load), as Claude's transcript gives it (normalize.js): the words without the
   * engine's line, its origin as a field, and turn ends between replayed turns. Without them the page saw one turn for
   * the whole history, started by its first message (the owner, 7 Dec: every Codex and Grok thread folded into
   * 'Anorakdev asked, Wizard answered', his own replies with it).
   */
  replayUser(given, history = { history: true }, wake = null) {
    const { text, images } = picturesOutOfText(given);
    // Pictures alone: they were sent with the message just before (each block of a prompt comes back on its own), so
    // they are its sender's. Taken for the owner's, every picture an agent's message carried made that turn his.
    const rode = images.length && !text && !this.replayTurn?.answered ? this.replayTurn?.said : null;
    const stamped = rode || wake !== null ? null : readOriginLine(text); // a wake-up's words name nobody
    const origin = rode ? rode.origin : stamped?.words;
    const from = wake !== null ? { kind: 'schedule', name: wake } : rode ? rode.from : stamped ? fromWords(stamped.words)
      : /^(The engine restarted while you were working|Your last turn was cut off(: | before you were moved here))/.test(text) ? { kind: 'resume' } : { kind: 'owner', via: 'page' };
    if (this.replayTurn?.answered) this.endReplayTurn(history);
    const turn = this.replayTurn;
    if (!turn) this.replayTurn = { from, mixed: false, owner: from.kind === 'owner', answered: false, last: '', turnMarked: false, turnLine: null };
    else {
      if (JSON.stringify(from) !== JSON.stringify(turn.from)) turn.mixed = true;
      if (from.kind === 'owner') turn.owner = true;
    }
    this.replayTurn.said = { from, origin };
    this.emit('user', { text: stamped ? stamped.text : text, uuid: null, replay: true, ...(origin ? { origin } : {}), ...(images.length ? { images } : {}), from, ...(wake !== null ? { scheduled: wake } : {}), ...history });
  }

  /** A replayed turn's end (history): whose it was and whether it was his. No line for his log: old turns are not news. */
  endReplayTurn(history = { history: true }) {
    const turn = this.replayTurn;
    this.replayTurn = null;
    if (!turn?.answered) return;
    this.emit('turn.end', {
      subtype: 'success', isError: false, outcome: 'done-waiting', reason: 'end_turn', result: clip(turn.last || '', 2000),
      durationMs: null, durationApiMs: null, numTurns: null, usage: null, costUsd: null, model: this.resolvedModel || null, runtime: this.runtime,
      from: turn.from, ...(turn.mixed ? { mixed: true } : {}), forOwner: Boolean(turn.owner || turn.turnMarked), ...(turn.turnMarked ? { forOwnerMarked: true } : {}),
      ...history,
    });
  }

  /** The streamed assistant text so far becomes one `text` event (before a tool call, and at the end of a turn). */
  flushText(extra = {}) {
    const msg = this.msg;
    this.msg = null;
    if (!msg || !msg.text.trim()) return;
    this.lastRaw = msg.raw;
    const cut = msg.raised ? { at: 0, failed: true } : this.runtime === 'hermes' ? hermesFailureStart(msg.text, msg.starts) : null;
    if (cut?.failed) {
      // planRefusal reads the error alone; the words before it are the agent's and stay.
      this.lastRaw = msg.text.slice(cut.at);
      const fixed = `The model behind Hermes gave no answer: ${failureWords(this.lastRaw.trim().split('\n')[0])}. The provider's own words are not shown.`;
      const before = msg.text.slice(0, cut.at).trimEnd();
      msg.text = before ? `${before}\n${fixed}` : fixed;
    }
    this.lastText = msg.text;
    if (!this.replaying) { noteWords(this, msg.text); }
    // Marked for him anywhere in the turn, not only in its last words (the owner, 7 Dec: a Codex agent's line for him,
    // followed by its say.mjs call and a closing line, folded inside 'Anorakdev asked, Wizard answered').
    const turn = this.replaying ? this.replayTurn : this;
    if (turn) {
      if (/<for-owner\s*\/>/i.test(msg.text)) turn.turnMarked = true;
      const line = forOwnerLineOf(msg.text);
      if (line && !turn.turnLine) turn.turnLine = line;
      if (this.replaying) { turn.answered = true; turn.last = msg.text; }
    }
    this.emit('text', { messageId: msg.id, text: msg.text, parentToolUseId: null, model: this.resolvedModel, ...extra });
  }

  async onPermission(rpcId, params) {
    const tc = params.toolCall || {};
    const requestId = `hermes-perm-${rpcId}`;
    const entry = { requestId, rpcId, toolCall: tc, options: Array.isArray(params.options) ? params.options : [], receivedAt: Date.now() };
    this.hub.log(`[${this.name}] asks: ${clip(String(tc.title || "?"), 80)} (options ${entry.options.map((o) => `${o.optionId}/${o.kind}`).join(", ")})`);
    // What a Claude agent does without a card (the free world tools, me.mjs and say.mjs with plain arguments), an ACP
    // agent does too: answered here with its own allow-once (Anorak 7 Dec: 12 cards in 13 Gemini turns). Nothing wider.
    // A world tool only with the keys its own schema has (the Oasis's tools list, read once and kept 10 min).
    const cancelsBefore = this.permissionCancels || 0;
    const keysFor = worldToolOf(tc.title) ? await worldToolKeys().catch(() => null) : null;
    // An interrupt during that wait (cancelPermissions ran) answers this request 'cancelled', as it would have answered
    // its card: no card for a turn already stopped (Merge Goat's NIT on 8b1027fa).
    if ((this.permissionCancels || 0) !== cancelsBefore || !this.proc) {
      try { this.write({ jsonrpc: '2.0', id: rpcId, result: { outcome: { outcome: 'cancelled' } } }); } catch { /* the process is gone */ }
      return;
    }
    const auto = acpAutoAllow(tc, OWN_SCRIPTS, this.cwd, keysFor, this.hub.strictOn?.() === false, this.readOnlyAllowed());
    const once = auto && (entry.options.find((o) => o.optionId === 'allow_once') || entry.options.find((o) => o.kind === 'allow_once'));
    if (once) {
      this.hub.log(`[${this.name}] allowed without a card (${auto.why})`);
      this.write({ jsonrpc: '2.0', id: rpcId, result: { outcome: { outcome: 'selected', optionId: once.optionId } } });
      return;
    }
    // 0.15 expired after 60 seconds. A 1.1.2 gateway can keep waiting long after the card
    // disappears. 'cancelled' only detaches a viewer there. Select the offered one-time no.
    if (this.runtime === 'hermes') entry.timer = setTimeout(() => {
      if (this.permissions.get(requestId) !== entry) return;
      this.permissions.delete(requestId);
      const deny = entry.options.find((o) => o.optionId === 'deny' && o.kind === 'reject_once');
      try {
        const outcome = deny ? { outcome: 'selected', optionId: deny.optionId } : { outcome: 'cancelled' };
        this.write({ jsonrpc: '2.0', id: rpcId, result: { outcome } });
      } catch { /* the process closed as the card expired */ }
      this.emit('permission.resolved', { requestId, behavior: 'expired', toolName: toolName(tc.title) });
      this.emit('notice', { subtype: 'permission', text: 'The Oasis approval expired after 60 seconds without an answer.' });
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
      expiresAt: this.runtime === 'hermes' ? r.receivedAt + (r.local ? ASK_MS : PERMISSION_MS) : null,
    };
  }

  /**
   * The gate's question for a world tool that spends credits or changes worlds: a permission card like any other.
   * Resolves true when the owner allows it. "Allow always" lets that tool through for the rest of this process.
   * Unanswered after ASK_MS it is a no (the agent's own MCP call would time out soon after anyway).
   */
  askTool(name, args) {
    if (this.allowedTools?.has(name)) return Promise.resolve(true);
    // Strict permissions off (the default): the Oasis's own tools never ask, spending ones included (the owner, 9 Dec).
    if (this.hub.strictOn?.() === false) return Promise.resolve(true);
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
    this.permissionCancels = (this.permissionCancels || 0) + 1; // a request still awaiting its auto-answer check sees this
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

  // ------------------------------------------------------------------ inbox (inbox.js)
  /** What waits for it now, outside the turn that runs, oldest first: { inTurnSince, items }. From the journal, so a
   *  message still on its way in (sendChain, a picture) or parked for a restart is there too. */
  inboxView() {
    const items = waitingEntries(this.hub.journal?.queuedFor(this.id) || [], this.turnItems || []).map(inboxEntry);
    return { inTurnSince: this.turnRunning ? this.turnSince : null, items };
  }

  /** It read these with me.mjs inbox: they still go out when the turn ends, each with a note that it was read (compose). */
  markInboxSeen(uuids, at = Date.now()) {
    this.hub.journal?.markSeen?.(this.id, uuids, at);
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
    if (this.piSessionEnded) return; // session ended; onExit sets the status immediately
    if (!this.isReady && this.reconnect.quiet && !this.pendingUser.size) return; // its line comes back quietly (lineDropped)
    if (!this.isReady) return this.setStatus(STATUS.WORKING, `opening the ${this.label} session`);
    if (this.netHeld && this.queue.length) return this.setStatus(STATUS.ERROR, waitWords(this.netHeld.reason, this.netHeld.since).status);
    if (this.planHeld && this.queue.length) return this.setStatus(STATUS.ERROR, `${this.planKind === 'rate' ? 'rate limited' : 'plan used up'}: ${this.queue.length} wait until ${clockOf(this.planHeld)}`);
    if (this.agyHeld && this.queue.length) return this.setStatus(STATUS.ERROR, `Antigravity usage limit: ${this.queue.length} message(s) wait until ${clockOf(this.agyHeld)}`);
    if (this.pendingUser.size) return this.setStatus(STATUS.WORKING, `${this.pendingUser.size} queued message(s)`);
    const o = this.lastOutcome;
    if (!o) return this.setStatus(STATUS.IDLE, 'ready');
    if (o.outcome === 'error') return this.setStatus(STATUS.ERROR, o.reason);
    if (o.outcome === 'needs-decision') return this.setStatus(STATUS.DECISION, o.reason);
    return this.setStatus(STATUS.WAITING, o.reason);
  }

  // ------------------------------------------------------------------ messages
  send(text, { priority, voice, images, source, scheduled, from: given, ownerTab = null } = {}) {
    const pictures = Array.isArray(images) ? images : [];
    if ((!text || !text.trim()) && !pictures.length) return Promise.reject(new Error('empty message'));
    const uuid = randomUUID();
    const kept = pictures.filter((p) => p.path).map((p) => ({ path: p.path, mediaType: p.mediaType, name: p.name }));
    this.hub.journal?.queue(this.id, { uuid, text: text || '', ...(priority ? { priority } : {}), ...(source ? { source } : {}), ...(kept.length ? { images: kept } : {}), ...(scheduled ? { scheduled } : {}), ...(given ? { from: given } : {}), ...(voice ? { voice } : {}) });
    if (scheduled) this.scheduledPending = uuid;
    else if (this.scheduledRun || this.scheduledPending) this.scheduledMixed = true;
    if (!this.proc && this.hub.restoreSessionHeld?.(this.id)) {
      sayWaiting(this, text, { uuid, priority, voice, images: pictures, scheduled, from: given }, WAIT_WHY.restore);
      return Promise.resolve({ uuid, parked: true });
    }
    this.inFlight.add(uuid);
    // A one-time download can take minutes and a page waits 30 s for its answer: it comes as soon as the message waits for one.
    let waits; const early = new Promise((r) => { waits = () => r({ uuid, midTurn: false, waitsForSetup: true }); });
    const no = ++this.sendNo;
    const run = this.sendChain.then(() => this.sendNow(text || '', { no, uuid, priority, voice, images: pictures, scheduled, from: given, ownerTab, waits }));
    this.sendChain = run.then(() => { this.inFlight.delete(uuid); }, () => {
      this.inFlight.delete(uuid);
      if (!this.hub.stopping?.()) this.hub.journal?.done(this.id, uuid);
    });
    // Behind another one in the chain it would not say so before that one has gone out.
    if (!this.proc && this.settingUp) { sayWaiting(this, text || '', { uuid, priority, voice, images: pictures, scheduled, from: given }, WAIT_WHY.setup, null); waits(); }
    return Promise.race([run, early]);
  }

  async sendNow(text, opts = {}) {
    const stopping = this.hub.stopping?.();
    if (stopping || (!this.proc && this.hub.restoreSessionHeld?.(this.id))) {
      sayWaiting(this, text, opts, stopping ? WAIT_WHY.restart : WAIT_WHY.restore);
      return { uuid: opts.uuid, parked: true };
    }
    if (this.isGone() || this.hub.holdForMove?.(this)) {
      if (this.hub.isCurrent?.(this) !== false && (this.switchingNow || this.hub.holdForMove?.(this))) sayWaiting(this, text, opts, WAIT_WHY.move);
      return { uuid: opts.uuid, parked: true };
    }
    // He stopped it while its app was opening: only he starts it again, not another agent or a wake-up.
    if (this.stopHeld && !this.proc && (opts.scheduled || (opts.from || fromWords(readOriginLine(text)?.words)).kind !== 'owner')) {
      sayWaiting(this, text, opts, WAIT_WHY.stopped, null);
      return { uuid: opts.uuid, parked: true };
    }
    if (this.wasDropped(opts)) return { uuid: opts.uuid, dropped: true };
    if (!this.proc && opts.no <= this.heldTo) {
      sayWaiting(this, text, opts, this.heldWhy, null);
      return { uuid: opts.uuid, parked: true };
    }
    // A restart he asked for when everyone is idle: as agent.js sendNow, a new turn from anyone but him waits for it.
    if (!this.turnRunning && this.hub.drainHolds?.(this, opts)) {
      if (!this.drainHeld) this.hub.log(`[${this.name}] a message waits for the engine restart he asked for`);
      this.drainHeld = true;
      sayWaiting(this, text, opts, WAIT_WHY.restart, null);
      return { uuid: opts.uuid, parked: true };
    }
    if (!this.proc && this.geminiModeRestart) return this.deliver(text, opts);
    if (this.proc && this.piSessionEnded) return { uuid: opts.uuid, parked: true };
    this.freshTries(opts.uuid);
    if (!this.proc) {
      this.start();
      // The first summon's one-time download (Pi, Codex's adapter): a message sent meanwhile waits for it instead of
      // failing with the sign's text and leaving the journal (Summoner 7 Dec: a newcomer types at once, the turn was lost).
      const setsUp = !this.proc && this.settingUp;
      if (setsUp) { sayWaiting(this, text, opts, WAIT_WHY.setup, null); opts.waits?.(); await this.untilSetUp(); }
      if (this.wasDropped(opts)) return { uuid: opts.uuid, dropped: true };
      // It could not be set up (its sign says why): nobody hears an error any more, so the message stays and goes out first
      // with the next one, or at the next start (Hustler, 26 Dec: a newcomer's first words were gone without a word).
      if (setsUp && !this.proc) {
        if (opts.no <= this.heldTo) sayWaiting(this, text, opts, this.heldWhy, null);
        if (!this.isGone() && !this.hub.stopping?.() && this.heldWhy !== WAIT_WHY.stopped) this.emit('notice', { subtype: 'setup', text: `${this.label} is not ready yet. Your message is kept: write to it again and ${this.label} is set up once more, then it goes out first.` });
        return { uuid: opts.uuid, parked: true };
      }
      if (!this.proc) throw new Error(this.statusReason);
      await this.flushLeftovers();
    }
    // Someone writes while the plan was out: try now, it may be back (plan-limit.js).
    if (this.planHeld) { this.planUnhold(); this.planProbe = true; }
    return this.deliver(text, opts);
  }

  /** He dropped it while it stood in the chain (Stop, with what waits): no longer in the journal. */
  wasDropped({ no, uuid }) { return Boolean(no && this.hub.journal && !this.hub.journal.queuedFor(this.id).some((e) => e.uuid === uuid)); }

  /** It is owed a word to carry on: kept in the journal until it has it, once. */
  oweCarryOn(text = RESUME_TEXT) {
    const journal = this.hub.journal;
    if (!journal || journal.queuedFor(this.id).some((e) => e.resume)) return;
    journal.queue(this.id, { uuid: randomUUID(), text, resume: true }, { first: true });
  }

  /** After a start: what the journal still holds for this agent goes out first, oldest first. */
  async flushLeftovers({ resume = false } = {}) {
    const journal = this.hub.journal;
    if (!journal || this.isGone() || this.hub.holdForMove?.(this)) return { resumed: false, delivered: 0 };
    if (resume) this.oweCarryOn();
    const left = journal.queuedFor(this.id).filter((e) => !this.inFlight.has(e.uuid) && !this.pendingUser.has(e.uuid) && !this.turnItems.includes(e.uuid));
    let resumed = false;
    let delivered = 0;
    for (const e of left) {
      if (this.isGone()) break;
      try {
        if (e.scheduled) this.scheduledPending = e.uuid;
        await this.deliver(e.text, { uuid: e.uuid, priority: e.priority, voice: e.voice, images: loadPictures(e.images), resume: e.resume === true, scheduled: e.scheduled || null, from: e.from || null });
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
  async deliver(text, { uuid = randomUUID(), priority, voice, images = [], resume = false, scheduled = null, from: given = null, ownerTab = null } = {}) {
    if (!this.proc && !this.geminiModeRestart) throw new Error(this.statusReason || 'agent process not running');
    let picture = null;
    if (this.eyes && this.hub.eyes && !resume && !scheduled) {
      try { picture = await this.hub.eyes(this.id); } catch { picture = null; }
      if (!this.proc && !this.geminiModeRestart) throw new Error(this.statusReason || 'agent process not running');
    }
    this.sentSinceStart = true;
    const turnWasRunning = this.turnRunning;
    this.pendingUser.set(uuid, { text, sentAt: Date.now(), turnWasRunning, turnIndex: this.turnIndex });
    const shown = images.map((p) => ({ fileId: p.fileId, name: p.name, mediaType: p.mediaType }));
    const urgent = priority === 'now' && this.turnRunning;
    const stamped = scheduled ? null : readOriginLine(text); // a wake-up's words name nobody
    const from = resume ? { kind: 'resume' } : scheduled ? { kind: 'schedule', name: scheduled.label || 'scheduled' } : given || (stamped ? fromWords(stamped.words) : { kind: 'owner', via: 'page' });
    this.queue.push({ uuid, text, images, picture, resume, scheduled, from, ownerTab });
    this.emit('user.sent', { uuid, text: stamped ? stamped.text : text, ...(stamped ? { origin: stamped.words } : {}), from, midTurn: turnWasRunning, priority: urgent ? 'now' : 'next', ...(picture?.data ? { eyes: true } : {}), ...(voice ? { voice } : {}), ...(shown.length ? { images: shown } : {}), ...(resume ? { auto: 'resume' } : {}), ...(scheduled ? { auto: 'schedule', scheduled: scheduled.label || 'scheduled' } : {}) });
    if (resume) {
      this.resumedAt = Date.now();
      this.emit('notice', { subtype: 'resumed', text: text === MOVED_RESUME_TEXT ? MOVED_RESUME_LINE : 'The engine restarted while this agent was working: it was told to carry on.' });
    }
    if (this.permissions.size) this.recomputeStatus();
    else this.setStatus(STATUS.WORKING, resume ? (text === MOVED_RESUME_TEXT ? MOVED_REASON : RESUMED_REASON) : scheduled ? 'woke up on its schedule' : urgent ? 'urgent: stopping its turn to read this' : turnWasRunning ? 'message queued for the next turn' : 'message sent');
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
    if (this.piContinueNote && !items.every((it) => isCommand(it.text))) {
      blocks.push({ type: 'text', text: this.piContinueNote });
      this.piContinueNote = null;
    }
    // Read already with me.mjs inbox while the last turn ran (inbox.js): said in front of it, so it is not done twice.
    const seen = new Map((this.hub.journal?.queuedFor(this.id) || []).filter((e) => typeof e.seenAt === 'number').map((e) => [e.uuid, e.seenAt]));
    for (const it of items) {
      if (seen.has(it.uuid) && !isCommand(it.text)) blocks.push({ type: 'text', text: seenNote(seen.get(it.uuid)) });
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
    if (!this.remote && !this.fence && this.sessionId && this.handedIn !== this.sessionId && !items.every((it) => isCommand(it.text))) {
      let note = null;
      try { note = handInNote({ memoryDir: memoryDirFor(this.cwd), todayFile: oasisTodayFile() }); } catch { note = null; }
      if (note) blocks.push({ type: 'text', text: note });
      this.handedIn = this.sessionId;
      this.persist();
    }
    // Its own session could not be opened again after a stop: what it needs of its thread, with its first message only.
    if (this.restartNote && !items.every((it) => isCommand(it.text))) {
      blocks.push({ type: 'text', text: this.restartNote });
      this.restartNote = null;
    }
    // It moved here from another runtime (runtime-note.js): who it talks to, his last words, what was in work. Once.
    if (this.moveNote && !items.every((it) => isCommand(it.text))) {
      blocks.push({ type: 'text', text: this.moveNote });
      this.moveNote = null;
      this.persist();
    }
    if (items.some((it) => !isCommand(it.text) && !it.resume)) { const late = takeLateNote(this); if (late) blocks.push({ type: 'text', text: late }); }
    const owner = items.some((it) => !it.resume && !/^\s*\/[a-z]/i.test(it.text || ''));
    // Whose words these are (origin.js; Anorak 3 Dec 11:28): his own turn is read aloud to him; village talk is not,
    // unless the agent marks its reply <for-owner/>.
    const fromOwner = items.some((it) => !it.resume && !it.scheduled && !/^\s*\/[a-z]/i.test(it.text || '') && (it.from ? it.from.kind === 'owner' : (() => { const st = readOriginLine(it.text || ''); return !st || fromWords(st.words).kind === 'owner'; })()));
    // Whose turn this is (turn.end from / mixed / forOwner, as agent.js does for Claude; the runtime trial, 6 Dec: without
    // it the page could not fold a Grok or Codex agent's replies to other agents, so all of them showed in his thread).
    {
      clearTurn(this);
      for (const it of items) if (!isCommand(it.text)) takeIntoTurn(this, fromOfItem(it));
    }
    if (owner) {
      // Say.mjs only when an agent wrote (not a job, a script or a schedule; Tyler, 6 Dec).
      // A fenced agent has no script of this PC and no card to keep: what it needs is in its system prompt (fence.js).
      const voiceNote = this.fence && !fromOwner ? null : !fromOwner ? (this.speak ? villageNoteFor(this.turnFrom, true, this.ownerOpen) : null) : this.speak ? VOICE_NOTE : this.speakWentOff ? VOICE_OFF_NOTE : null;
      if (fromOwner) this.speakWentOff = false;
      // An agent on another machine answers agents with its gate's tool, not with a script of this PC.
      if (voiceNote) blocks.push({ type: 'text', text: this.remote ? voiceNote.replaceAll('say.mjs', 'say_to_agent') : voiceNote });
      if (this.hub.character && !this.fence) {
        let you = null;
        try { you = this.hub.character(this); } catch { you = null; }
        if (you?.note && (this.youDue || you.stamp !== this.youStamp)) {
          blocks.push({ type: 'text', text: you.note });
          // At a start, the village too (who else is here, how to write to them, the working notes): a Claude
          // villager knows that by itself, this agent would not (index.js villageFor).
          if (this.youDue && this.hub.village) { try { const v = this.hub.village(this); if (v?.note) blocks.push({ type: 'text', text: v.note }); } catch { /* without it */ } }
          this.youDue = false;
          this.youStamp = you.stamp;
        }
      }
      // Picking a voice is a script of this PC: not offered to an agent on another machine.
      if (voiceNote === VOICE_NOTE && !this.remote && !this.fence && !this.voiceChoice && !this.voiceOffered) {
        this.voiceOffered = true;
        this.persist();
        blocks.push({ type: 'text', text: voicePickNote(VOICE_SCRIPT) });
      }
    }
    return blocks;
  }

  /** No internet, or a hotel's sign-in page (network.js): what waits in the queue goes out when the line is back. */
  waitForLine() {
    const held = { since: this.hub.offlineSince?.() || Date.now(), reason: this.hub.offlineReason?.() || 'offline' };
    if (!this.netHeld) this.emit('notice', { subtype: 'network', text: waitWords(held.reason, held.since).text });
    this.netHeld = held;
    this.recomputeStatus();
    this.hub.checkNetworkNow?.();
  }

  /** Its line has been held for a while: one prompt goes out all the same (network.js). Dead: endTurn keeps what it carried. */
  tryLine() {
    if (!this.netHeld || !this.queue.length || this.turnRunning) return;
    this.lineTrial = true;
    this.pump();
    this.lineTrial = false; // something else may hold it
  }

  /** The line changed: go on if it no longer holds this agent. */
  lineChanged() {
    if (!this.netHeld || this.hub.lineHolds?.(this)) return;
    this.netHeld = null;
    this.pump();
    this.recomputeStatus();
  }

  pump() {
    if (!this.proc || !this.isReady || this.turnRunning || this.piCompacting || this.piSessionEnded || this.grokContextApplying || this.killing || this.piRecovering || this.restartPending || !this.queue.length) return;
    if (this.runtime === 'gemini' && !this.agyReady()) return;
    if (this.isGone() || this.hub.holdForMove?.(this)) return; // a plan timer that fires during a move sends nothing here
    if (this.planHeld) return this.recomputeStatus();
    const trial = this.lineTrial; // tryLine: this one prompt
    this.lineTrial = false;
    if (this.hub.lineHolds?.(this) && !trial) return this.waitForLine();
    if (this.runtime === 'pi' && !this.piPoolReady()) return;
    // Everything waiting goes as one prompt, except a slash command, which goes alone.
    const cut = isCommand(this.queue[0].text) ? 1 : this.queue.findIndex((it) => isCommand(it.text));
    const items = this.queue.splice(0, cut > 0 ? cut : this.queue.length);
    const before = { handedIn: this.handedIn, moveNote: this.moveNote, restartNote: this.restartNote, piContinueNote: this.piContinueNote, lateNote: this.lateNote, youDue: this.youDue };
    const prompt = this.compose(items);
    this.turnSent = { items, ...before };
    this.turnTrial = trial;
    this.turnTools = 0;
    const proc = this.proc;
    this.turnRunning = true;
    this.turnSince = Date.now();
    this.turnIndex += 1;
    this.interrupted = false;
    this.lastText = '';
    this.lastRaw = '';
    this.turnMarked = false;
    this.turnLine = null;
    this.msg = null;
    if (!this.turnOpenAt) this.turnOpenAt = Date.now();
    const startedAt = Date.now();
    // The messages stay in the journal until the turn ends: Hermes saves a conversation only when its turn is over,
    // so a turn cut off by a crash or a restart has to be delivered again.
    this.turnItems = items.map((it) => it.uuid);
    // Turn-scoped tab binding (Citizens' rule 1): every new turn starts clean; only owner page messages in this turn bind a tab.
    this.hub.clearOwnerTab?.(this.id);
    for (const it of items) {
      this.hub.takeOwnerTab?.(this.id, { from: it.from, ownerTab: it.ownerTab || null });
      const p = this.pendingUser.get(it.uuid);
      this.pendingUser.delete(it.uuid);
      if (it.uuid === this.scheduledPending) { this.scheduledPending = null; this.scheduledRun = true; }
      if (!it.consumed) this.emit('user.consumed', { uuid: it.uuid, folded: false, waitedMs: p ? Date.now() - p.sentAt : 0 });
    }
    this.persist();
    this.setStatus(STATUS.WORKING, 'turn started');
    // A turn whose process went away is onExit's (this.proc changed): no turn.end, turnOpenAt kept.
    this.call('session/prompt', { sessionId: this.sessionId, prompt }, 0).then(
      (r) => { if (this.proc === proc) this.endTurn({ stopReason: r?.stopReason || 'end_turn', usage: r?.usage || null, startedAt }); },
      (err) => { if (this.proc === proc) this.endTurn({ error: err.message, errorData: err.data, startedAt }); },
    );
  }

  /** A locked agent or one on its allowed list only gets nothing new from the read-only rule (acp-allow.js; Anorak, 9 Dec). */
  readOnlyAllowed() { return !this.restricted && !this.allowedOnly && !this.locked; }

  endTurn({ stopReason, usage, error, errorData, startedAt }) {
    this.flushText();
    if (this.hermesGateway && usage && this.sessionId && Number.isSafeInteger(usage.totalTokens)) {
      const previous = this.hermesTotals?.sessionId === this.sessionId ? this.hermesTotals.counts : null;
      const { counts, delta } = hermesUsageDelta(usage, previous);
      this.hermesTotals = { sessionId: this.sessionId, stamp: this.gatewayStamp, counts };
      usage = this.needHermesBaseline ? null : delta;
      this.needHermesBaseline = false;
    }
    // The engine is closing, and its app answered that with "cancelled" (Grok) or an error: the turn was cut, not ended. As
    // when the process just goes away (Gemini), turnOpenAt and the journal keep it, and the next start tells it to carry on.
    // Elon lost a turn and the message in it this way (24 Dec, 21:58). A stop he pressed himself still ends it.
    if (this.hub.stopping?.() && !this.interrupted && (error || stopReason === 'cancelled')) return;
    // A prompt raced a dead Pi session (pi_session_ended already arrived): keep its journal entry untouched and close
    // the dead adapter so onExit recovers it once on a fresh Pi (no lost message, no false error turn).
    if (this.runtime === 'pi' && this.piSessionEnded && error === 'no such session') {
      this.turnSent = null;
      this.turnItems = [];
      this.turnRunning = false;
      this.piAutoCompacting = false;
      this.piCompactMidTurn = false;
      if (this.proc) { try { this.proc.stdin.end(); } catch { /* already gone */ } }
      return;
    }
    // Refused because the plan ran out (plan-limit.js): looked for first, a Grok refusal says "Internal error" too.
    // What a fenced agent writes is never such a word: its model can write that line itself. Its model server's error counts.
    const reply = this.fence ? '' : this.lastRaw;
    const plan = this.interrupted || stopReason === 'cancelled' ? null : planRefusal({ runtime: this.runtime, error, data: errorData, reply, stderr: this.planStderr?.at >= startedAt ? this.planStderr.line : null, cutShort: !this.planStderr?.wentOn });
    // A turn another agent started, answered with tools and no text: Grok calls that an error, it is the reply the note
    // asks for (say.mjs, nothing in the reply). Not red (the owner, 6 Dec, via Animator: 'red, errored, then green
    // while other agents were prompting me'). His own turn with no text stays an error: he would see nothing.
    if (!plan && error && /internal error/i.test(error) && (this.emptyReplyAt || 0) >= startedAt && this.turnFrom && !this.turnOwner) {
      this.hub.log(`[${this.name}] ${this.label} ended an agent's turn with no text (reasoning only): a quiet end, not an error`);
      error = null;
      stopReason = 'end_turn';
    }
    // Grok writes its session record as the turn ends: read it a moment later (cancelling any older timer).
    if (this.runtime === 'grok') {
      clearTimeout(this.grokContextTimer);
      this.grokContextTimer = setTimeout(() => { this.grokContextTimer = null; this.readGrokContext(); }, 1500);
      this.grokContextTimer.unref?.();
    }
    // Antigravity refuses over its usage limit with a normal-looking turn: that message is not answered (agy-quota.js).
    // A trial on a held line: a cloud app's answer proves the line (never Pi/Hermes, which may talk to a LAN host; Hacker 2097).
    const cloud = ['codex', 'gemini', 'grok'].includes(this.runtime);
    const refusal = this.runtime === 'gemini' && !this.interrupted && stopReason !== 'cancelled' ? quotaRefusal(error || this.lastText, { fromError: !!error }) : null;
    const cutOff = this.turnTrial && !plan && !refusal && !this.interrupted && stopReason !== 'cancelled' && !this.turnTools && (error || looksCutOff(this.lastText));
    if (this.turnTrial && cloud && !cutOff && (this.turnTools || !error) && stopReason !== 'cancelled') this.hub.lineProven?.();
    const wasTrial = this.turnTrial;
    this.turnTrial = false;
    let held = null;
    if (cutOff) { this.keepRefused(PLAN_CONTINUE); held = { text: '', first: false, line: true }; error = null; stopReason = 'end_turn'; }
    else if (refusal?.rate) { held = this.planRefused({ kind: 'rate', resetMs: refusal.resetMs }); error = null; stopReason = 'end_turn'; }
    else if (refusal) { this.agyRefused(refusal); error = null; stopReason = 'end_turn'; }
    else if (plan) { held = this.planRefused(plan); error = null; stopReason = 'end_turn'; }
    else if (this.planHome && !this.interrupted && stopReason !== 'cancelled' && !this.turnTools && signInRefusal({ runtime: this.runtime, error, data: errorData, reply })) {
      // Moved here by the Oasis, and nobody is signed in: the message was not answered, it goes on with the agent.
      this.closedWhy = { why: 'it asks for a sign-in', own: false };
      this.failReason = `${this.label} asks for a sign-in`;
      this.keepRefused(PLAN_CONTINUE);
      held = { text: '', first: false, line: true }; error = null; stopReason = 'end_turn';
    }
    else {
      if (!wasTrial && cloud && !this.interrupted && stopReason !== 'cancelled' && !this.turnTools && ((error && looksCutOff(error)) || (this.lastText.trim() && looksCutOff(this.lastText)))) {
        this.hub.onOtherNetworkFailure?.(this, error || this.lastText);
      }
      if (!error) { this.agyMisses = 0; this.planMisses = 0; this.planProbe = false; this.planSaid = false; if (stopReason !== 'cancelled' && !this.interrupted) { this.hub.appWorked?.(this.runtime); this.piIdleCompactRecoveries = 0; } }
      for (const uuid of this.turnItems || []) { this.hub.journal?.done(this.id, uuid); this.piRecoveredUuids.delete(uuid); }
    }
    // Any other Pi or Hermes error that quotes the provider: said in fixed words.
    if (error && (this.runtime === 'pi' || this.runtime === 'hermes') && providerFailure(error)) error = `Its model server did not answer: ${failureWords(error)}`;
    this.turnSent = null;
    this.turnItems = [];
    for (const [id, p] of this.permissions) { clearTimeout(p.timer); this.emit('permission.resolved', { requestId: id, behavior: 'cancelled' }); }
    this.permissions.clear();
    const interrupted = this.interrupted || stopReason === 'cancelled';
    let outcome;
    if (refusal || held) outcome = { outcome: 'done-waiting', reason: held?.line ? 'offline' : 'usage-limit' };
    else if (error && !interrupted) outcome = { outcome: 'error', reason: clip(error, 200) };
    else if (interrupted) outcome = { outcome: 'done-waiting', reason: 'interrupted' };
    else if (/\?\s*(\*\*)?\s*$/.test(this.lastText.replace(/<spoken>[\s\S]*?<\/spoken>\s*$/i, '').trim())) outcome = { outcome: 'needs-decision', reason: 'question-text' };
    else outcome = { outcome: 'done-waiting', reason: stopReason === 'end_turn' ? 'end_turn' : stopReason };
    let ev = {
      subtype: error && !interrupted ? 'error_during_execution' : 'success',
      isError: !!error && !interrupted,
      ...outcome,
      result: clip(held ? held.text : this.lastText || error || '', 2000),
      // Not the answer: Telegram stays armed for the turn that runs later, and says this line once (telegram.js).
      ...(held ? { limit: true, ...(held.first ? { limitNote: held.text } : {}) } : {}),
      durationMs: Date.now() - startedAt,
      durationApiMs: null,
      numTurns: null,
      usage: usage ? { input: usage.inputTokens ?? null, output: usage.outputTokens ?? null, cacheRead: usage.cachedReadTokens ?? null, cacheCreation: usage.cachedWriteTokens ?? null } : null,
      // ACP reports tokens, not money: an estimate from list prices (PRICES), 0 for a local model.
      costUsd: estimateCost(this.resolvedModel || this.model, usage),
      costEstimated: true,
      totalCostUsd: (this.spentUsd = (this.spentUsd || 0) + estimateCost(this.resolvedModel || this.model, usage)),
      contextTokens: this.lastContext?.estimate ? null : this.lastContext?.usedTokens ?? null,
      contextWindow: this.lastContext?.maxTokens ?? null,
      model: this.resolvedModel,
      permissionDenials: [],
      terminalReason: stopReason || null,
      stopReason: stopReason || null,
      runtime: this.runtime,
    };
    if (this.scheduledRun && !this.scheduledMixed) ev = { ...ev, scheduled: true };
    // Whose turn it was: the page folds village talk and keeps his; a reply marked <for-owner/> is his too.
    const marked = this.turnMarked || /<for-owner\s*\/>/i.test(String(this.lastText || ''));
    const whose = closeTurn(this, refusal || held ? { ...ev, isError: true } : ev, marked);
    if (whose.from) ev = { ...ev, ...whose, ...(marked ? { forOwnerMarked: true } : {}), ...(this.turnLine ? { forOwnerLine: this.turnLine } : {}) };
    this.turnMarked = false; this.turnLine = null;
    this.lastOutcome = { ...ev, at: Date.now() };
    this.turnRunning = false;
    this.piAutoCompacting = false;
    this.piCompactMidTurn = false;
    this.turnOpenAt = null;
    this.resumedAt = null;
    this.scheduledRun = false;
    this.scheduledMixed = false;
    this.interrupted = false;
    this.emit('turn.end', ev);
    this.persist();
    this.recomputeStatus();
    if (this.runtime === 'pi') this.onPiTurnEnded();
    if (this.runtime === 'grok' && this.pendingContextWindow !== undefined && this.proc && this.isReady && !this.closedWhy && !this.restartPending) {
      const queued = this.pendingContextWindow;
      this.pendingContextWindow = undefined;
      void this.applyGrokContextWindow(queued).catch((e) => this.hub.log(`[${this.name}] queued context window not applied: ${e.message}`)).finally(() => {
        if (!this.turnRunning && this.queue.length) this.pump();
      });
      return;
    }
    if (this.closedWhy) this.kill({ now: true });
    else if (this.restartPending) this.kill();
    else if (this.runtime === 'pi' && this.piSessionEnded) {
      if (this.proc) { try { this.proc.stdin.end(); } catch { /* already gone */ } }
    }
    else if (this.queue.length) this.pump();
    else if (this.hub.scheduleCheck) setTimeout(() => this.hub.scheduleCheck(this), 1500).unref?.();
  }

  // ------------------------------------------------------------------ Pi shared -kvu pool coordinator (pi-pool.js)
  piPoolPeers() {
    if (this.runtime !== 'pi' || !this.endpoint?.baseUrl) return [];
    const list = this.hub.piPeers ? this.hub.piPeers(this.endpoint.baseUrl) : [this];
    return Array.isArray(list) && list.length ? list : [this];
  }

  /** This agent's window as things stand: a shared pool is divided by the agents on its address, this one included. */
  piWindowNow() {
    return resolvePiContextConfig({
      endpoint: this.endpoint,
      probed: this.piProbed,
      envPoolTokens: process.env.OASIS_PI_SHARED_POOL_TOKENS,
      agentsOnPool: new Set([...this.piPoolPeers().map((p) => p.id), this.id]).size,
    });
  }

  piPoolTokens() {
    if (this.runtime !== 'pi') return null;
    const own = this.piContextConfig?.sharedPoolTokens || parseContextInt(this.endpoint?.sharedPoolTokens);
    if (own) return own;
    for (const p of this.piPoolPeers()) {
      const pt = p.piContextConfig?.sharedPoolTokens || parseContextInt(p.endpoint?.sharedPoolTokens);
      if (pt) return pt;
    }
    return null;
  }

  /** The coordinator's margin: the pool plan's (pi-context.js piPoolPlan) where one stands, else pi-pool.js's default. */
  piPoolMargin() {
    for (const p of [this, ...this.piPoolPeers()]) {
      const m = p.piContextConfig?.poolSafetyMargin;
      if (Number.isFinite(m) && m > 0) return m;
    }
    return undefined;
  }

  /** How long a peer waits for a compaction: until it has ended (it is woken then), at most past the recovery. */
  piCompactWaitMs() { return COMPACT_RECOVERY_MS + COMPACT_WAIT_GRACE_MS; }

  piPoolSnapshot(selfAsIdle = false) {
    return this.piPoolPeers()
      .filter((p) => p.proc && p.isReady)
      .map((p) => ({
        id: p.id,
        name: p.name,
        usedTokens: p.lastContext?.usedTokens || 0,
        idle: selfAsIdle && p.id === this.id
          ? (!p.turnRunning && !p.piCompacting && !p.killing && !p.piRecovering && !p.restartPending)
          : (p.isIdle() && !p.piCompacting && !p.killing && !p.piRecovering),
        compacting: Boolean(p.piCompacting),
      }));
  }

  clearPiPoolWait() {
    this.piPoolWaiting = false;
    if (this.piPoolWaitTimer) { clearTimeout(this.piPoolWaitTimer); this.piPoolWaitTimer = null; }
  }

  armPiPoolWait(timeoutMs = POOL_WAIT_TIMEOUT_MS, turnUuid = null) {
    this.clearPiPoolWait();
    this.piPoolWaiting = true;
    this.piPoolWaitTimer = setTimeout(() => {
      this.piPoolWaitTimer = null;
      if (!this.piPoolWaiting) return;
      this.piPoolWaiting = false;
      this.piPoolTimedOutFor = turnUuid;
      this.hub.log(`[${this.name}] shared KV pool wait timed out after ${Math.round(timeoutMs / 1000)}s; proceeding`);
      this.pump();
    }, timeoutMs);
    this.piPoolWaitTimer.unref?.();
  }

  wakePiPoolPeers() {
    for (const p of this.piPoolPeers()) {
      if (p.id === this.id) continue;
      if (p.piPoolWaiting) {
        p.clearPiPoolWait();
        p.pump();
      }
    }
  }

  /**
   * A compaction for the pool. It is over only when Pi answers (done or failed) or the process goes (onExit): a clock that
   * runs out is no answer (Conrad, 31 Dec: after the old 90 s the next prompt went in while Pi still compacted and was
   * refused, so that message was lost, and the compaction ended 76 s later anyway). Until then its own messages stay
   * queued (pump) and a peer that needs the room waits for it. One still open after COMPACT_RECOVERY_MS is ended for it
   * (piRecover): its process is started again once, and what waits goes out after that, once.
   */
  async compactForPool(poolTokens) {
    if (this.runtime !== 'pi' || !this.proc || !this.isReady || this.turnRunning || this.piCompacting || this.killing || this.piRecovering) return false;
    const proc = this.proc;
    const before = this.lastContext?.usedTokens || 0;
    const gen = ++this.piCompactGen;
    this.piCompacting = true;
    this.piCompactAfterTurn = false;
    this.hub.log(`[${this.name}] shared KV pool: compacting idle thread (${before} tokens, pool ${poolTokens})`);
    clearTimeout(this.piCompactTimer);
    this.piCompactTimer = setTimeout(() => {
      this.piCompactTimer = null;
      if (this.piCompacting && this.piCompactGen === gen && this.proc === proc && !this.killing && !this.piRecovering) this.piRecover(`its compaction did not end in ${Math.round(COMPACT_RECOVERY_MS / 60_000)} minutes`);
    }, COMPACT_RECOVERY_MS);
    this.piCompactTimer.unref?.();
    const current = () => this.proc === proc && this.piCompactGen === gen && !this.killing && !this.piRecovering;
    try {
      const r = await this.call('session/compact', { sessionId: this.sessionId }, 0);
      if (!current()) return false;
      const after = typeof r?.estimatedTokensAfter === 'number' && Number.isFinite(r.estimatedTokensAfter) ? Math.round(r.estimatedTokensAfter) : null;
      const beforeActual = typeof r?.tokensBefore === 'number' && Number.isFinite(r.tokensBefore) ? Math.round(r.tokensBefore) : before;
      const maxTokens = this.lastContext?.maxTokens || this.piContextConfig?.contextWindow || null;
      if (after != null && maxTokens) {
        this.lastContext = { usedTokens: after, maxTokens, percent: Math.round((after / maxTokens) * 1000) / 10, model: this.resolvedModel };
        this.emit('context', this.lastContext);
      }
      this.emit('notice', { subtype: 'compacted', text: poolCompactNotice({ targetName: this.name, beforeTokens: beforeActual, afterTokens: after, poolTokens }) });
      this.hub.log(`[${this.name}] shared KV pool compaction done (${beforeActual} -> ${after ?? '?'} tokens)`);
      this.piIdleCompactRecoveries = 0;
      return true;
    } catch (e) {
      if (!current()) return false; // its process went: onExit ended this compaction and decides what follows
      this.hub.log(`[${this.name}] shared KV pool compaction failed: ${providerFailure(e.message) ? failureWords(e.message) : e.message}`);
      return false;
    } finally {
      if (current()) {
        clearTimeout(this.piCompactTimer);
        this.piCompactTimer = null;
        this.piCompacting = false;
        this.wakePiPoolPeers();
        if (this.queue.length && !this.turnRunning) this.pump();
      }
    }
  }

  /** A compaction that did not end: invalidate it, keep the queue closed through exit, and restart once in onExit (piRestart). */
  piRecover(why) {
    if (!this.proc || this.piRecovering) return;
    this.piCompactGen += 1;
    clearTimeout(this.piCompactTimer);
    this.piCompactTimer = null;
    this.piRecovering = { why };
    this.hub.log(`[${this.name}] ${why}: Pi is started again once; what waits goes out after that`);
    this.emit('notice', { subtype: 'compact-failed', text: `Its compaction did not end (${why}). Pi is started again; the messages that wait for it go out after that, once.` });
    this.kill({ now: true });
  }

  /** Started again after a compaction that did not end, or whose process went: the journal's messages go out once (flushLeftovers). */
  async piRestart(why) {
    if (this.proc || this.settingUp || this.isGone() || this.hub.stopping?.() || this.stopHeld) return;
    this.hub.log(`[${this.name}] starting Pi again (${why})`);
    this.start();
    await this.untilSetUp();
    if (this.proc) await this.flushLeftovers({ resume: false });
  }

  piPoolReady() {
    const poolTokens = this.piPoolTokens();
    if (!poolTokens) return true;
    if (this.piCompacting || this.piPoolWaiting) return false;
    const firstId = this.queue[0]?.uuid || null;
    const peers = this.piPoolPeers();
    const decision = evaluatePoolBeforeTurn({ selfId: this.id, peers: this.piPoolSnapshot(true), poolTokens, safetyMargin: this.piPoolMargin() });

    if (decision.action === 'proceed') {
      this.piPoolAttemptedFor = null;
      this.piPoolTimedOutFor = null;
      return true;
    }
    if (decision.action === 'proceed_mark_busy') {
      for (const p of peers) if (decision.markIds.includes(p.id)) p.piCompactAfterTurn = true;
      return true;
    }
    if (decision.action === 'wait_compacting' || decision.action === 'defer') {
      for (const p of peers) if (decision.markIds?.includes(p.id)) p.piCompactAfterTurn = true;
      if (firstId && this.piPoolTimedOutFor === firstId) {
        this.piPoolTimedOutFor = null;
        return true;
      }
      this.hub.log(`[${this.name}] shared KV pool (${decision.totalUsed}/${poolTokens}): waiting on ${decision.waitForName} (${decision.action})`);
      // A compaction is waited for until it ends; a busy peer's turn only as long as before.
      this.armPiPoolWait(decision.action === 'wait_compacting' ? this.piCompactWaitMs() : POOL_WAIT_TIMEOUT_MS, firstId);
      return false;
    }
    if (decision.action === 'compact') {
      if (firstId && this.piPoolAttemptedFor === firstId) {
        this.hub.log(`[${this.name}] shared KV pool: compaction already attempted for queued turn; proceeding`);
        return true;
      }
      this.piPoolAttemptedFor = firstId;
      const target = peers.find((p) => p.id === decision.targetId);
      if (!target) return true;
      this.armPiPoolWait(this.piCompactWaitMs(), firstId);
      void target.compactForPool(poolTokens).finally(() => {
        this.clearPiPoolWait();
        this.pump();
      });
      return false;
    }
    return true;
  }

  onPiTurnEnded() {
    const poolTokens = this.piPoolTokens();
    if (!poolTokens) return;
    const peers = this.piPoolPeers();
    const forcedIds = peers.filter((p) => p.piCompactAfterTurn).map((p) => p.id);
    const decision = evaluatePoolAfterTurn({ peers: this.piPoolSnapshot(false), poolTokens, forcedIds, safetyMargin: this.piPoolMargin() });
    if (decision.action === 'compact') {
      const target = peers.find((p) => p.id === decision.targetId);
      if (target) {
        void target.compactForPool(poolTokens);
        return;
      }
    }
    this.wakePiPoolPeers();
  }

  // ------------------------------------------------------------------ commands
  /** byOwner: he pressed Stop himself: he waits for no answer to what he stopped (agent.js interrupt). */
  async interrupt({ cancelQueued = false, byOwner = false, forMove = false } = {}) {
    const waits = () => this.hub.journal?.queuedFor(this.id) || [];
    // Still opening, or its app just gave up and the Oasis is about to move it: there is no turn to stop, so the start
    // itself ends (Stop always frees it: Anorakdev, 25 Dec), and nothing that waits goes on by itself.
    if (this.proc ? !this.isReady && !this.piSessionEnded && !this.restartPending && !this.geminiModeRestart : (this.notOpened || this.stopHeld || this.settingUp) && waits().length && (cancelQueued || !this.stopHeld)) {
      if (cancelQueued && !byOwner) return { ok: false, error: 'only the owner can drop waiting messages' };
      const had = waits();
      if (cancelQueued) {
        const dropIds = new Set(had.map((e) => e.uuid));
        this.queue = this.queue.filter((it) => !dropIds.has(it.uuid));
        for (const e of had) this.dropWaiting(e.uuid, e.at, byOwner);
      }
      const left = waits();
      this.stopHeld = left.length > 0;
      if (this.stopHeld) this.hold(WAIT_WHY.stopped);
      if (!this.proc) {
        if (this.stopHeld) this.notOpened = { ...(this.notOpened || {}), why: STOPPED_OPENING, own: true };
        else { if (this.sessionId) this.notOpened = null; this.failReason = null; }
      }
      const text = !this.proc && cancelQueued && !left.length
        ? `Dropped ${had.length === 1 ? 'the waiting message' : `${had.length} waiting messages`}.`
        : `Stopped while ${this.label} was opening.${left.length ? ` ${left.length === 1 ? 'The message that waits is' : `The ${left.length} messages that wait are`} kept: write to it or move it, and ${left.length === 1 ? 'it goes' : 'they go'} out.` : ''}`;
      this.emit('notice', { subtype: 'interrupt', text });
      this.persist();
      if (this.proc) { this.stopSaid = true; this.kill({ now: true }); }
      else if (this.settingUp) { this.kill(); for (const e of left) sayWaiting(this, e.text, e, WAIT_WHY.stopped, null); }
      else if (!left.length) this.setStatus(STATUS.IDLE, 'stopped');
      return { ok: true, data: { still_queued: left.map((e) => e.uuid) } };
    }
    if (!this.proc && this.settingUp) { // nothing waits, or it is stopped already, and he wrote since
      this.kill();
      for (const e of waits()) sayWaiting(this, e.text, e, WAIT_WHY.stopped, null);
      this.emit('notice', { subtype: 'interrupt', text: `Stopped while ${this.label} was being set up.` });
      return { ok: true, data: { still_queued: waits().map((e) => e.uuid) } };
    }
    if (!this.proc) return { ok: false, error: 'not running' };
    if (cancelQueued) {
      for (const it of this.queue.splice(0)) this.dropWaiting(it.uuid, this.pendingUser.get(it.uuid)?.sentAt, byOwner);
      this.agyUnhold(); // nothing waits: the next message is offered a move again
      this.planUnhold();
    }
    if (this.turnRunning) {
      this.interrupted = true;
      try { this.notify('session/cancel', { sessionId: this.sessionId }); } catch (e) { return { ok: false, error: e.message }; }
      this.cancelPermissions();
    }
    if (byOwner && !forMove && this.ownerOpen) { this.ownerOpen = false; this.persist(); }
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
   * Grok takes its model (carrying _meta.contextWindow when selected), then its effort option. Only what changed is sent.
   */
  async applyModelAndEffort(model, effort, { forceContextWindow = false } = {}) {
    if (!this.sessionId || !model) return;
    const { base, effort: inId } = splitModelId(model);
    // A gateway's set_model reply is empty. Only its active model advertises effort levels.
    // Read the new model's options before selecting its effort, including during session/open
    // when config notifications are still suppressed.
    if (this.hermesModelConfig && base !== this.resolvedModel) {
      const res = await this.call('session/set_config_option', {sessionId: this.sessionId, configId: 'model', value: base});
      const opts = res?.configOptions;
      if (!Array.isArray(opts) || !opts.some(o => o?.id === 'model' && o.currentValue === base)) {
        throw new Error('Hermes did not confirm the requested model');
      }
      this.resolvedModel = base;
      this.resolvedEffort = this.effortOption = null;
      const active = this.modelRow(base);
      if (active) { active.efforts = []; active.defaultEffort = null; }
      this.readSessionState({configOptions: opts});
    }
    const row = this.modelRow(base);
    // On Codex, when no effort is named, default to the model's default effort (medium) rather than inheriting whatever Codex opened with (1 Jan 11:29).
    const fallbackEffort = this.runtime === 'codex' ? null : this.resolvedEffort;
    const want = effortFor(row, effort || inId || fallbackEffort);
    // The tool takes 'model[effort]' as one id when it lists it so (Codex's adapter, also when it reports an effort
    // option too since 2.12: the bare id is refused, 'Expected: modelId[effort]', and every pick failed; 7 Dec, Sol 6.2).
    const combined = want && (this.modelIds || []).includes(`${base}[${want}]`);
    if (row?.efforts?.length && (!this.effortOption || combined)) {
      const id = want ? `${base}[${want}]` : base;
      if (base !== this.resolvedModel || want !== this.resolvedEffort) {
        await this.call('session/set_model', { sessionId: this.sessionId, modelId: id });
        this.resolvedModel = base; this.resolvedEffort = want;
      }
      return;
    }
    const grokCtx = this.runtime === 'grok' && (this.contextWindow !== null || forceContextWindow)
      ? this.grokContextTargetFor(row, this.contextWindow)
      : null;
    if (base !== this.resolvedModel || (this.runtime === 'grok' && forceContextWindow && grokCtx)) {
      if (this.modelOption) {
        // A model listed as a config option (OpenCode) is set through it; its answer carries the new model's efforts.
        const res = await this.call('session/set_config_option', { sessionId: this.sessionId, configId: this.modelOption, value: base });
        if (Array.isArray(res?.configOptions)) this.readSessionState({ configOptions: res.configOptions });
      } else {
        await this.call('session/set_model', {
          sessionId: this.sessionId,
          modelId: base,
          ...(grokCtx ? { _meta: { contextWindow: grokCtx } } : {}),
        });
      }
      this.resolvedModel = base;
    }
    if (this.effortOption && want && want !== this.resolvedEffort) {
      // Grok answers with its options as they now are: the effort it reports is the one it confirmed.
      const res = await this.call('session/set_config_option', { sessionId: this.sessionId, configId: this.effortOption, value: want });
      const now = (Array.isArray(res?.configOptions) ? res.configOptions : []).find((o) => o?.id === this.effortOption)?.currentValue;
      this.resolvedEffort = this.levelNow(typeof now === 'string' ? now : want);
    }
  }

  grokContextWindowsFor(model = this.model || this.resolvedModel) {
    const base = splitModelId(model).base;
    if (!base) return { list: [], def: null };
    const row = this.modelRow(base);
    if (row) {
      return row.contextWindows?.length
        ? { list: row.contextWindows, def: row.defaultContextWindow ?? row.contextWindows[0] }
        : { list: [], def: null };
    }
    const seen = seenModels.get('grok');
    const found = (seen?.list || []).find((m) => m.id === base);
    if (found?.contextWindows?.length) return { list: found.contextWindows, def: found.defaultContextWindow ?? found.contextWindows[0] };
    return { list: [], def: null };
  }

  grokContextTargetFor(row, wanted) {
    const list = row ? (row.contextWindows || []) : this.grokContextWindowsFor(this.model || this.resolvedModel).list;
    if (!list.length) return null;
    if (wanted && list.includes(wanted)) return wanted;
    if (wanted === null) return row?.defaultContextWindow ?? list[0];
    return null;
  }

  pendingContextWindowTarget() {
    const queued = this.pendingContextWindow !== undefined ? this.pendingContextWindow : this.applyingContextWindow;
    if (queued === undefined) return null;
    if (queued !== null) return queued;
    if (this.runtime === 'grok') {
      const base = splitModelId(this.model || this.resolvedModel).base;
      const target = base ? this.grokContextTargetFor(this.modelRow(base), null) : null;
      if (target) return target;
    }
    return 'default';
  }

  async applyGrokContextWindow(wanted) {
    if (!this.proc || !this.isReady || !this.sessionId) return;
    const base = splitModelId(this.model || this.resolvedModel).base;
    if (!base) return;
    const row = this.modelRow(base);
    const target = this.grokContextTargetFor(row, wanted);
    if (!target) {
      const err = new Error(`This Grok model does not offer context size ${formatContextTokens(wanted)}.`);
      this.emit('notice', { subtype: 'context', text: err.message });
      throw err;
    }
    const seq = ++this.grokContextSeq;
    const prevResolved = this.resolvedContextWindow;
    this.grokContextApplying = true;
    this.applyingContextWindow = wanted;
    try {
      await this.call('session/set_model', { sessionId: this.sessionId, modelId: base, _meta: { contextWindow: target } });
    } catch (e) {
      if (this.grokContextSeq !== seq) return;
      this.emit('notice', { subtype: 'context', text: `Grok refused context size ${formatContextTokens(wanted)}: ${e.message}` });
      this.emit('contextWindow', { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'failed' });
      throw e;
    } finally {
      if (this.grokContextSeq === seq) {
        this.grokContextApplying = false;
        this.applyingContextWindow = undefined;
      }
    }
    if (this.grokContextSeq !== seq) {
      // A newer switch is still in flight: record this accepted intermediate size quietly without clearing the newer pending target.
      if (this.grokContextApplying) {
        this.contextWindow = wanted;
        this.persist();
      }
      return;
    }
    this.contextWindow = wanted;
    this.persist();
    // Read the size back from Grok: _x.ai/session_notification model_changed.context_window_selection updates
    // resolvedContextWindow and lastContext live; never fabricate a size the app did not report back.
    if (this.resolvedContextWindow === prevResolved && this.resolvedContextWindow !== target) {
      this.readGrokContext();
    }
    this.emit('contextWindow', { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'now' });
  }

  async setContextWindow(value) {
    const grokAllowed = this.runtime === 'grok' ? this.grokContextWindowsFor().list : null;
    const check = validateContextWindow(this.runtime, value, grokAllowed);
    if (!check.ok) return { ok: false, error: check.error };
    const next = check.value;

    if (this.runtime === 'codex') {
      if (this.remote || this.command) return { ok: false, error: 'Codex context size requires a local managed Codex process.' };
      if (this.geminiModeRestart || (this.restartPending && this.killing)) {
        return { ok: false, error: 'Codex is restarting for a context size change right now: pick again in a few seconds' };
      }
      if (this.proc && !this.isReady && !this.restartPending) {
        return { ok: false, error: 'Codex is opening its session: wait a moment before changing its context size' };
      }
      if (this.proc && this.sessionId && !this.canLoad) {
        return { ok: false, error: 'Codex cannot restart this session safely: session/load is required' };
      }
      // If a restart was waiting for this turn to end and the user switched back to the already-running size, cancel the restart.
      if (this.restartPending && !this.killing && next === this.codexLaunchContextWindow) {
        this.restartPending = false;
        this.mustLoad = false;
        this.contextWindow = next;
        this.persist();
        this.emit('contextWindow', { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'now' });
        return { ok: true, data: { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'now' } };
      }
      if (next === this.contextWindow && !this.restartPending) {
        return { ok: true, data: { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'unchanged' } };
      }
      this.contextWindow = next;
      this.persist();
      let applied = 'on next start';
      if (this.proc) {
        if (this.sessionId) this.mustLoad = true;
        this.restartPending = true;
        if (this.turnRunning) {
          applied = 'after this turn';
        } else {
          applied = 'now';
          this.lastContext = null;
          this.resolvedContextWindow = null;
          this.kill();
        }
      }
      this.emit('contextWindow', { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied });
      this.emit('notice', { subtype: 'context', text: `Codex context size set to ${formatContextTokens(next)} (${applied}; same thread).` });
      return { ok: true, data: { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied } };
    }

    if (this.runtime === 'grok') {
      if (!this.proc || !this.isReady || !this.sessionId) {
        this.contextWindow = next;
        this.pendingContextWindow = undefined;
        this.persist();
        this.emit('contextWindow', { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'on next start' });
        return { ok: true, data: { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'on next start' } };
      }
      if (this.turnRunning) {
        this.pendingContextWindow = next;
        this.emit('contextWindow', { contextWindow: next, resolvedContextWindow: this.resolvedContextWindow, applied: 'after this turn' });
        return { ok: true, data: { contextWindow: next, resolvedContextWindow: this.resolvedContextWindow, applied: 'after this turn' } };
      }
      this.pendingContextWindow = undefined;
      try {
        await this.applyGrokContextWindow(next);
      } catch (e) {
        return { ok: false, error: e.message };
      } finally {
        if (!this.turnRunning && this.queue.length) this.pump();
      }
      return { ok: true, data: { contextWindow: this.contextWindow, resolvedContextWindow: this.resolvedContextWindow, applied: 'now' } };
    }

    return { ok: false, error: `Context size cannot be changed on ${this.runtime} here.` };
  }

  /** Pi with no level picked says 'default': it runs with none that it knows of. */
  levelNow(value) { return this.runtime === 'pi' && value === 'default' ? null : value; }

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
    // Picked here from Gemini to Claude: it lives on Antigravity, so an empty Claude quota stands Gemini in (agyHomeDue).
    const stays = this.runtime === 'gemini' && this.keptClaude && poolOf(this.agyOwn()) === 'gemini' && poolOf(base) === 'third-party';
    if (effort) this.effort = effort;
    if (!this.proc || !this.isReady) { this.model = base; if (stays) this.keptClaude = { ...this.keptClaude, agyStays: true }; this.persist(); this.emit('model', { model: base, applied: 'on next start' }); return { ok: true, data: { model: base } }; }
    try {
      await this.applyModelAndEffort(base, this.effort);
    } catch (e) { return { ok: false, error: e.message }; }
    if (stays) this.keptClaude = { ...this.keptClaude, agyStays: true };
    this.model = base;
    if (this.runtime === 'grok' && this.contextWindow) {
      const allowed = this.grokContextWindowsFor(base).list;
      if (!allowed.includes(this.contextWindow)) this.contextWindow = null;
    }
    // His pick ends a stand-in, and asks that quota again at once (he may have bought credits).
    if (this.runtime === 'gemini') { (this.hub.agyPools || agyPools).clear(poolOf(base)); this.agyMisses = 0; }
    this.agyStandIn = null;
    this.agyNoStandIn = 0;
    this.agyNoHome = 0;
    this.planUnhold(); // another model may be on another plan
    this.planMisses = 0;
    this.planSaid = false;
    this.persist();
    this.emit('model', { model: base, resolved: this.resolvedModel, resolvedEffort: this.resolvedEffort });
    if (this.queue.length) this.pump();
    return { ok: true, data: { model: base, effort: this.resolvedEffort } };
  }

  async setPermissionMode(mode, { restart = false } = {}) {
    // Grok has no ACP modes: whether it asks is in its launch. The same launch: only remembered. Another one: a restart
    // with the same session, confirmed by the owner (the page asks again with restart), at once or after the turn.
    if (this.runtime === 'grok') {
      const fit = runtimeModeFor('grok', mode);
      if (!fit.ok) return { ok: false, error: fit.why };
      const remember = (applied) => {
        this.permissionMode = mode;
        this.settleAsks();
        this.persist();
        this.emit('mode', { permissionMode: mode, effective: this.effectivePermissionMode, asksNote: this.asksNote, ...(applied ? { applied } : {}) });
      };
      if (!this.proc) { remember('on next start'); return { ok: true, data: { permissionMode: mode, applied: 'on next start' } }; }
      if (grokLaunch(mode) === this.grokRuns) { remember(); return { ok: true, data: { permissionMode: mode, applied: 'now' } }; }
      if (this.allowedOnly) return { ok: false, error: `${this.name} runs only its allowed list: its permission mode can't be changed` };
      if (this.remote || this.command) return { ok: false, error: "Grok's asking mode is a launch flag: only a Grok the Oasis starts here can change it" };
      if (this.restartPending || this.geminiModeRestart) return { ok: false, error: 'Grok is restarting for a mode change right now: pick again in a few seconds' };
      if (!this.isReady) return { ok: false, error: 'Grok is opening its session: wait before changing its mode' };
      if (!this.sessionId || !this.canLoad) return { ok: false, error: 'Grok cannot restart this session safely: session/load is required' };
      if (!restart) return { ok: false, needsRestart: true, error: 'Grok takes this mode only at its start: it restarts with the same session' };
      this.permissionMode = mode;
      this.mustLoad = true;
      this.persist();
      const applied = this.turnRunning ? 'after this turn' : 'now';
      this.emit('notice', { subtype: 'mode', text: `Grok mode ${mode}: ${applied === 'after this turn' ? 'at its next pause' : 'now'}, with the same session and queued messages` });
      this.restartPending = true;
      if (!this.turnRunning) this.kill();
      return { ok: true, data: { permissionMode: mode, applied, restarted: true } };
    }
    // Gemini's bypass is a launch flag, never an ACP session/set_mode id. Removing it also needs a fresh process.
    if (this.runtime === 'gemini' && (mode === 'bypassPermissions' || this.geminiLaunchBypass || this.permissionMode === 'bypassPermissions')) {
      if (this.allowedOnly) return { ok: false, error: `${this.name} runs only its allowed list: its permission mode can't be changed` };
      if (this.remote || this.command) return { ok: false, error: 'Gemini launch modes require its local managed command' };
      // A restart that is only waiting for the turn to end takes his newest pick; one already under way takes none.
      const waiting = this.restartPending && !this.killing;
      const restarting = { ok: false, error: 'Gemini is restarting for a mode change right now: pick again in a few seconds' };
      if ((this.restartPending && !waiting) || this.geminiModeRestart) return restarting;
      const desired = mode === 'bypassPermissions' ? mode : this.modeIdFor(mode) || (!this.proc && mode === 'default' ? 'default' : null);
      if (!desired) return { ok: false, error: `Gemini did not offer the mode "${mode}"` };
      // Back to what the running process already has: nothing to restart, it applies now.
      if (waiting && (desired === 'bypassPermissions') === this.geminiLaunchBypass) {
        // Dropping his waiting change in favour of bypass widens: only his confirmed call may, as for any switch into it.
        if (this.geminiLaunchBypass && !restart) return { ok: false, needsRestart: true, error: 'This Gemini launch mode needs an owner-confirmed restart with the same session' };
        if (!this.geminiLaunchBypass) {
          try { await this.call('session/set_mode', { sessionId: this.sessionId, modeId: desired }); } catch (e) { return { ok: false, error: e.message }; }
          if (this.killing || !this.restartPending) return restarting; // the turn ended while we asked
        }
        this.restartPending = false;
        this.mustLoad = false;
        this.permissionMode = desired;
        this.effectivePermissionMode = desired;
        this.persist();
        this.emit('notice', { subtype: 'mode', text: `Gemini mode ${desired}: now. The change that was waiting is dropped` });
        this.emit('mode', { permissionMode: desired });
        return { ok: true, data: { permissionMode: desired, applied: 'now', restarted: false } };
      }
      if (mode === 'bypassPermissions' && !waiting && this.geminiLaunchBypass && this.proc && this.isReady) return { ok: true, data: { applied: 'unchanged' } };
      if (this.proc && !this.isReady) return { ok: false, error: 'Gemini is opening its session: wait before changing its launch mode' };
      if (this.proc && (!this.sessionId || !this.canLoad)) return { ok: false, error: 'Gemini cannot restart this session safely: session/load is required' };
      if (!restart) return { ok: false, needsRestart: true, error: 'This Gemini launch mode needs an owner-confirmed restart with the same session' };
      this.permissionMode = desired;
      this.mustLoad = Boolean(this.sessionId);
      this.persist();
      const applied = !this.proc ? 'on next start' : this.turnRunning ? 'after this turn' : 'now';
      this.emit('notice', { subtype: 'mode', text: `Gemini mode ${desired}: ${applied === 'after this turn' ? 'at its next pause' : applied}, with the same session and queued messages` });
      if (this.proc) { this.restartPending = true; if (!this.turnRunning) this.kill(); }
      return { ok: true, data: { permissionMode: desired, applied, restarted: Boolean(this.proc) } };
    }
    const modeId = this.modeIdFor(mode);
    if (!modeId) return { ok: false, error: `${this.label} has the modes ${(this.availableModes || ['default', 'accept_edits', 'dont_ask']).join(', ')} (not "${mode}")` };
    if (!this.proc || !this.isReady) {
      this.permissionMode = modeId;
      if (this.runtime === 'hermes') this.settleAsks();
      this.persist();
      this.emit('mode', { permissionMode: modeId, ...(this.asksNote ? { effective: null, asksNote: this.asksNote } : { asksNote: null }), applied: 'on next start' });
      return { ok: true };
    }
    try {
      await this.call('session/set_mode', { sessionId: this.sessionId, modeId });
    } catch (e) { return { ok: false, error: e.message }; }
    this.permissionMode = modeId;
    this.effectivePermissionMode = modeId;
    if (this.runtime === 'hermes') this.settleAsks();
    this.persist();
    this.emit('mode', { permissionMode: modeId, ...(this.asksNote ? { effective: null, asksNote: this.asksNote } : { asksNote: null }) });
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

  /** While the note of a move has not gone out, it counts on top of what the app reports (thread-brief.js contextWithNote), and so do the memory index and the Oasis-today page that go with the same message (compose). */
  withNote(c) {
    const waiting = this.moveNote || this.restartNote;
    if (!waiting) return c;
    let start = null;
    try { start = this.remote || this.fence || (this.sessionId && this.handedIn === this.sessionId) ? null : handInNote({ memoryDir: memoryDirFor(this.cwd), todayFile: oasisTodayFile() }); } catch { /* without it */ }
    return contextWithNote(c, start ? `${waiting}\n${start}` : waiting, this.resolvedModel || this.model);
  }

  /** Grok only: its context from its own session record (grokContextOf), emitted when it changed. */
  readGrokContext() {
    if (this.runtime !== 'grok' || this.remote || !this.sessionId) return;
    const c = grokContextOf(this.sessionId);
    if (!c) return;
    // Never let a stale signals.json written before a live model_changed switch overwrite the live window.
    let sigMtime = 0;
    try {
      const evFile = grokEventsFile(this.sessionId);
      if (evFile) sigMtime = fs.statSync(path.join(path.dirname(evFile), 'signals.json')).mtimeMs;
    } catch { /* ignore */ }
    const staleBeforeSwitch = Boolean(this.resolvedContextWindow && this.grokContextAppliedAtMs && sigMtime < this.grokContextAppliedAtMs);
    const maxTokens = staleBeforeSwitch ? this.resolvedContextWindow : c.maxTokens;
    const percent = maxTokens > 0 ? Math.round((c.usedTokens / maxTokens) * 1000) / 10 : c.percent;
    if (!staleBeforeSwitch && c.maxTokens > 0) this.resolvedContextWindow = c.maxTokens;
    const now = this.withNote({ ...c, maxTokens, percent, model: this.resolvedModel });
    const changed = now.usedTokens !== this.lastContext?.usedTokens || now.maxTokens !== this.lastContext?.maxTokens || now.estimate !== this.lastContext?.estimate;
    this.lastContext = now;
    if (changed) this.emit('context', this.lastContext);
  }

  /** The context meter comes with the app's usage updates; this only repeats the last one (Grok's is read from its record). */
  async refreshContext() {
    this.readGrokContext();
    if (this.lastContext) this.emit('context', this.lastContext);
    return { ok: true, data: this.lastContext };
  }

  /**
   * Start a fresh Pi thread between turns: same identity, fresh pi-acp process and session, rotated thread log.
   * Mirrors Agent.newThread() (agent.js) for Pi agents so full/stale local contexts can be reset cleanly.
   */
  async newThread(why = '') {
    if (this.runtime !== 'pi') throw new Error(`${this.name} runs on ${this.runtime}: a new thread is for Claude and Pi agents for now`);
    if (!this.isIdle() || this.settingUp) throw new Error(`${this.name} is busy (a turn, a queued message or an open decision): a new thread starts between turns`);
    if (!this.sessionId) throw new Error(`${this.name} has no thread yet`);
    if (!this.identity) this.identity = this.sessionId;
    const from = this.sessionId;
    if (this.proc) {
      this.switching = true;
      try {
        this.kill();
        const until = Date.now() + 5000;
        while (this.proc && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
        if (this.proc) {
          this.kill({ now: true });
          const hardUntil = Date.now() + 1000;
          while (this.proc && Date.now() < hardUntil) await new Promise((r) => setTimeout(r, 50));
        }
      } finally {
        this.switching = false;
        this.killing = false;
      }
    }
    this.sessionId = null;
    this.freshSince = Date.now();
    if (!this.moveNote) this.lastMoveNote = null; // the brief of the thread it leaves
    this.handedIn = null;
    this.youDue = true;
    this.lastContext = null;
    this.piContinueNote = null;
    this.piContextProbed = false;
    this.piContextConfig = null;
    this.piProbed = null; // what its server said of itself (probeLlamaServerContext)
    this.emit('thread', { from, why: why || null });
    this.start();
    this.persist();
    return this.sessionId;
  }

  kill({ now = false } = {}) {
    clearTimeout(this.reconnect.timer);
    this.reconnect.timer = null;
    this.reconnect.tries = 0;
    this.reconnect.quiet = false;
    if (!this.proc && this.settingUp) this.hold(WAIT_WHY.stopped); // a second message in the chain would start it
    if (!this.proc) { this.setupStop = Boolean(this.settingUp); this.setStatus(STATUS.IDLE, 'stopped'); return; }
    if (this.piCompacting) {
      this.piCompactGen += 1;
      clearTimeout(this.piCompactTimer);
      this.piCompactTimer = null;
    }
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
