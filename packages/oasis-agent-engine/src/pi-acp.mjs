// Pi (the small coding agent, @earendil-works/pi-coding-agent) behind the Agent Client Protocol, so the Oasis engine
// runs it like Codex or Hermes (hermes.js ACP runtime): any model behind an OpenAI-style (or Anthropic-style) endpoint
// (Anorak, 6 Dec: "all I have is an OpenRouter key or an Ollama endpoint"). ACP outward on stdio; Pi's RPC mode inward.
//
// The endpoint comes from the engine's environment, set from the person's own Settings (never a file of ours):
//   OASIS_MODEL_BASE_URL  e.g. http://127.0.0.1:11434/v1 (Ollama), https://openrouter.ai/api/v1
//   OASIS_MODEL_ID        the model's id at that endpoint
//   OASIS_MODEL_API       openai-completions (default) | anthropic-messages
//   OASIS_MODEL_KEY       the key, if the endpoint needs one. models.json names $OASIS_MODEL_KEY (Pi 1.8 expands
//                         $NAME; a bare name is sent as the key itself). The value is never written.
//   OASIS_PI_SESSIONS     the folder where this agent's talks are kept (pi-session.js): each session is a file there, and
//                         session/load opens it again. Unset: nothing is kept and no session can be loaded.
//   OASIS_MODEL_TEMPLATE  1: a llama-server, which takes a thinking level through the model's chat template (pi-model.js)
// Each session gets its own Pi folder (PI_CODING_AGENT_DIR) with models.json and mcp.json (the Oasis world gate the
// engine hands over in session/new as an HTTP MCP server). Pi asks before nothing (the owner's rule: the Oasis is
// permissive); the gate still asks before Oasis tools that spend money or change worlds.
import { spawn } from 'node:child_process';
import { fencedArgs, fenceHolds } from './fence.js';
import { addPiUsage } from './pi-usage.js';
import { trackPiTurn, emptyTurnError, newPiTurn } from './pi-turn-error.js';
import { THINKING_PROVIDER, piProvider, piThinkingLevels, piThinkingOption, piThinkingProvider } from './pi-model.js';
import { compactionNotice, anchorMessage, anchorWanted, piCompactionSettings } from './pi-compaction.js';
import { checkPiSession, piSessionFile, pruneSessions } from './pi-session.js';
import { DEFAULT_PI_CONTEXT_WINDOW, parseContextInt, piMessageContextTokens, piCompactionContextTokens } from './pi-context.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

// Pi itself is installed once into ~/.oasis/runtimes/pi (runtimes.js setupRuntime('pi'), pinned by version and integrity).
const PI_CLI = process.env.OASIS_PI_CLI || path.join(os.homedir(), '.oasis', 'runtimes', 'pi', 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js');
// A fenced agent (fence.js): what its tools may reach. Set by the engine; Pi then has only our tools, and works from an empty folder.
const FENCE = process.env.OASIS_FENCE ? JSON.parse(process.env.OASIS_FENCE) : null;
const KEPT = process.env.OASIS_PI_SESSIONS || null;
// Each session's Pi folder (models.json, mcp.json); removed when the session's Pi ends.
const PI_HOME = process.env.OASIS_PI_HOME || path.join(os.tmpdir(), 'oasis-pi');
const VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(path.dirname(PI_CLI), '..', '..', 'package.json'), 'utf8')).version; } catch { return null; } })();

const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const reply = (id, result) => out({ id, result });
const fail = (id, message, code = -32000) => out({ id, error: { code, message } });
const update = (sessionId, u) => out({ method: 'session/update', params: { sessionId, update: u } });
const log = (s) => process.stderr.write(`[pi-acp] ${s}\n`);

const sessions = new Map(); // sessionId -> { proc, prompt: {id, resolve}, tools: Map }

function modelConfig() {
  const base = process.env.OASIS_MODEL_BASE_URL;
  const id = process.env.OASIS_MODEL_ID;
  if (!base || !id) throw new Error('no model is set: OASIS_MODEL_BASE_URL and OASIS_MODEL_ID (Settings > Agents in the Oasis)');
  const api = process.env.OASIS_MODEL_API || 'openai-completions';
  const keyed = Boolean(process.env.OASIS_MODEL_KEY);
  const contextWindow = parseContextInt(process.env.OASIS_MODEL_CONTEXT_WINDOW);
  const maxTokens = parseContextInt(process.env.OASIS_MODEL_MAX_TOKENS);
  const template = process.env.OASIS_MODEL_TEMPLATE === '1';
  return { base, id, api, keyed, template, ...(contextWindow ? { contextWindow } : {}), ...(maxTokens ? { maxTokens } : {}) };
}

function piFolder(sessionId, mcpServers) {
  const dir = path.join(PI_HOME, sessionId);
  fs.mkdirSync(dir, { recursive: true });
  const m = modelConfig();
  fs.writeFileSync(path.join(dir, 'models.json'), JSON.stringify({
    providers: { oasis: piProvider(m), [THINKING_PROVIDER]: piThinkingProvider(m) },
  }, null, 1));
  const servers = {};
  for (const s of mcpServers || []) {
    if (s.type === 'http' && s.url && /^[A-Za-z0-9_-]+$/.test(s.name || '')) servers[s.name] = { url: s.url, ...(s.headers?.length ? { headers: Object.fromEntries(s.headers.map((h) => [h.name, h.value])) } : {}), timeout: 120, ...exposure(s.name) };
  }
  fs.writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify({ mcpServers: servers }, null, 1));
  // Pi's own compaction on a pool plan (pi-context.js piCompactionPlan, handed in by the engine); else Pi's defaults.
  const compaction = piCompactionSettings(process.env, m.contextWindow || null);
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ quietStartup: true, ...(compaction ? { compaction } : {}) }, null, 1));
  return { dir, model: m };
}

// How the Oasis tools reach the model (Pi's default, codemode, has the model write scripts: fine for strong models, too
// much for small local ones). Default: the core world tools declared directly, the rest found with Pi's tool_search.
// OASIS_PI_EXPOSURE=direct (all declared), deferred (all searched) or codemode (Pi's default).
const CORE = ['get_world_state', 'get_world_info', 'search_assets', 'place_object', 'query_objects', 'remove_object', 'modify_object', 'set_sky', 'screenshot_viewport', 'self_craft_scene', 'get_craft_guide'];
function exposure(name) {
  const mode = process.env.OASIS_PI_EXPOSURE || 'core';
  if (name !== 'oasis' || mode === 'core') return name === 'oasis' ? { exposure: 'deferred', toolExposure: Object.fromEntries(CORE.map((t) => [t, 'direct'])) } : {};
  return { exposure: mode };
}

const kindOf = (name) => (name === 'bash' || name === 'shell' ? 'execute' : name === 'read' ? 'read' : name === 'edit' || name === 'write' ? 'edit' : /^(grep|find|ls|glob)$/.test(name) ? 'search' : 'other');
const textOf = (r) => (r?.content || []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n');

function startPi(sessionId, cwd, mcpServers, file = null) {
  const { dir, model } = piFolder(sessionId, mcpServers);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(npm_|pnpm_|INIT_CWD$|PNPM_SCRIPT)/i.test(k)));
  env.PI_CODING_AGENT_DIR = dir;
  delete env.OASIS_PI_SESSIONS;
  // Pi with built-in MCP (0.99+) needs Node 22.19+; OASIS_PI_NODE names a newer node when the engine's is older.
  const proc = spawn(process.env.OASIS_PI_NODE || process.execPath, [PI_CLI, '--mode', 'rpc', ...(file ? ['--session', file] : ['--no-session']), '--provider', 'oasis', '--model', model.id, ...(FENCE ? fencedArgs(FENCE, process.env.OASIS_AGENT_NAME || 'a villager') : [])], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const s = { proc, prompt: null, compacting: null, piCompacting: false, held: null, lastStop: null, tools: new Map(), asks: new Map(), config: model, level: null, model: model.id, contextWindow: model.contextWindow || DEFAULT_PI_CONTEXT_WINDOW, used: 0, dir, buf: '' };
  proc.stderr.on('data', (d) => log(String(d).trim().slice(0, 400)));
  let ended = false;
  const gone = (why) => {
    if (ended) return;
    ended = true;
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); } catch { /* left for the OS */ }
    for (const a of s.asks.values()) a.reject(new Error(`Pi stopped (${why})`)); s.asks.clear();
    // Pi went while it compacted (manual or automatic, unless the turn already gave its final answer or was cancelled), or
    // with a message it never read: answer nothing and end with code 3 so the engine's onExit keeps the journal entry and
    // recovers it once. Answering "end_turn" here would call an interrupted or unread message done.
    const unfinishedAutoCompact = s.piCompacting && !s.cancelled && (!s.prompt || s.lastStop !== 'stop');
    if ((s.compacting || s.held != null || unfinishedAutoCompact) && !closing) {
      log(`Pi stopped (${why}) ${s.held != null ? 'with a message it had not read yet' : 'during a compaction'}: ending, the engine starts it again`);
      sessions.delete(sessionId);
      process.exit(3);
    }
    if (s.piCompacting) {
      s.piCompacting = false;
      if (!closing) update(sessionId, { sessionUpdate: 'pi_compaction_state', active: false, reason: 'ended' });
    }
    const cleanEnd = Boolean(s.prompt && (s.cancelled || s.lastStop === 'stop'));
    if (!closing) update(sessionId, { sessionUpdate: 'pi_session_ended', reason: why, clean: cleanEnd });
    if (s.compacting) { fail(s.compacting.id, `Pi stopped during compaction (${why})`); s.compacting = null; }
    if (s.prompt) {
      if (!s.cancelled && s.lastStop !== 'stop') update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `\n(Pi stopped, ${why})` } });
      reply(s.prompt.id, { stopReason: s.cancelled ? 'cancelled' : 'end_turn', ...(s.usage ? { usage: s.usage } : {}) });
      s.prompt = null;
    }
    sessions.delete(sessionId);
    if (!closing && sessions.size === 0) exitCode = cleanEnd || why === 'code 0' ? 0 : 1;
  };
  proc.on('exit', (code) => gone(`code ${code}`));
  // Not started at all, or ended before it read a long message: without a listener either would end this process too (Hacker 2049).
  proc.on('error', (e) => { log(`Pi: ${e.message}`); if (!proc.pid) gone(`it did not start: ${e.code || e.message}`); });
  proc.stdin.on('error', (e) => log(`Pi no longer reads (${e.code || e.message})`));
  proc.stdout.on('data', (d) => {
    s.buf += d; let i;
    while ((i = s.buf.indexOf('\n')) >= 0) {
      const line = s.buf.slice(0, i).replace(/\r$/, ''); s.buf = s.buf.slice(i + 1);
      if (!line.trim()) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (process.env.OASIS_PI_TRACE) log('pi> ' + line.slice(0, 300));
      onPiEvent(sessionId, s, e);
    }
  });
  return s;
}

function onPiEvent(sessionId, s, e) {
  if (e.type === 'response' && s.asks.has(e.id)) {
    const a = s.asks.get(e.id); s.asks.delete(e.id);
    if (e.success === false) a.reject(new Error(e.error || `Pi refused ${e.command}`)); else a.resolve(e.data);
    return;
  }
  trackPiTurn(s, e);
  if (e.type === 'message_update') {
    const a = e.assistantMessageEvent || {};
    if (a.type === 'text_delta') update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: a.delta } });
    else if (a.type === 'thinking_delta') update(sessionId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: a.delta } });
    else if (a.type === 'error') update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `\n(model error: ${a.error?.errorMessage || a.reason || 'unknown'})` } });
    if (e.usage && typeof e.usage.totalTokens === 'number') s.used = e.usage.totalTokens;
    return;
  }
  // Each finished message carries its own token counts (Pi 1.8: message_end, message.usage {input, output, cacheRead,
  // cacheWrite}; its own session totals add the assistant's and tool results' the same way). Summed per prompt and
  // handed back with the turn's end as ACP usage (Morrow's credit ledger, 7 Dec: tokens per turn for every runtime).
  if (e.type === 'message_end') {
    const u = e.message?.usage;
    if (e.message?.role === 'assistant') s.lastStop = e.message.stopReason || null; // 'toolUse': the run goes on (anchorWanted)
    if (u && (e.message.role === 'assistant' || e.message.role === 'toolResult')) s.usage = addPiUsage(s.usage, u);
    if (u && e.message.role === 'assistant') {
      const ctx = piMessageContextTokens(u);
      if (ctx != null) {
        s.used = ctx;
        update(sessionId, { sessionUpdate: 'usage_update', used: ctx, size: s.contextWindow });
      }
    }
    return;
  }
  if (e.type === 'compaction_start') {
    s.piCompacting = true;
    update(sessionId, { sessionUpdate: 'pi_compaction_state', active: true, reason: e.reason || null, midTurn: Boolean(s.prompt && s.lastStop != null) });
    return;
  }
  // A finished compaction: one line in the thread, live context meter reset, and the turn's task again, but only when the
  // run goes on after it (anchorWanted: in a tool loop, or a retry). A message that waited for it goes in now, once.
  if (e.type === 'compaction_end') {
    s.piCompacting = false;
    update(sessionId, { sessionUpdate: 'pi_compaction_state', active: false, reason: e.reason || null });
    const line = compactionNotice(e);
    if (line) {
      update(sessionId, { sessionUpdate: 'oasis_notice', subtype: 'compacted', text: line });
      const after = piCompactionContextTokens(e);
      if (after != null) {
        s.used = after;
        update(sessionId, { sessionUpdate: 'usage_update', used: after, size: s.contextWindow });
      }
      const running = Boolean(s.prompt) && s.held == null;
      const again = anchorWanted({ running, reason: e.reason, willRetry: e.willRetry, lastStop: s.lastStop }) ? anchorMessage(s.anchor, running) : null;
      if (again) send(s, { type: 'steer', message: again });
    }
    releaseHeld(s);
    return;
  }
  if (e.type === 'tool_execution_start') {
    const args = e.args || {};
    const p = args.path || args.file_path;
    s.tools.set(e.toolCallId, e.toolName);
    update(sessionId, { sessionUpdate: 'tool_call', toolCallId: e.toolCallId, title: e.toolName, kind: kindOf(e.toolName), status: 'in_progress', rawInput: args, ...(p ? { locations: [{ path: path.resolve(s.cwd || '.', p) }] } : {}) });
    return;
  }
  if (e.type === 'tool_execution_end') {
    update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: e.toolCallId, status: e.isError ? 'failed' : 'completed', content: [{ type: 'content', content: { type: 'text', text: textOf(e.result).slice(0, 8000) } }] });
    return;
  }
  if (e.type === 'agent_settled' || (e.type === 'agent_end' && e.willRetry === false && !s.awaitSettled)) {
    const dead = s.prompt ? emptyTurnError(s, { cancelled: s.cancelled || e.aborted, tokens: s.usage ? (s.usage.totalTokens ?? s.usage.total ?? null) : 0, outputTokens: s.usage ? (s.usage.outputTokens ?? null) : 0 }) : null;
    if (dead) { fail(s.prompt.id, dead); s.prompt = null; s.cancelled = false; s.usage = null; return; }
    if (s.prompt) { reply(s.prompt.id, { stopReason: s.cancelled || e.aborted ? 'cancelled' : 'end_turn', ...(s.usage ? { usage: s.usage } : {}) }); s.prompt = null; s.cancelled = false; s.usage = null; }
    return;
  }
  if (e.type === 'response' && e.command === 'compact' && s.compacting) {
    const pending = s.compacting;
    s.compacting = null;
    if (e.success) {
      const after = typeof e.data?.estimatedTokensAfter === 'number' && Number.isFinite(e.data.estimatedTokensAfter) && e.data.estimatedTokensAfter >= 0
        ? Math.round(e.data.estimatedTokensAfter)
        : null;
      const before = typeof e.data?.tokensBefore === 'number' && Number.isFinite(e.data.tokensBefore) && e.data.tokensBefore >= 0
        ? Math.round(e.data.tokensBefore)
        : null;
      if (after != null) {
        s.used = after;
        update(sessionId, { sessionUpdate: 'usage_update', used: after, size: s.contextWindow });
      }
      reply(pending.id, { tokensBefore: before, estimatedTokensAfter: after });
    } else {
      fail(pending.id, e.error || 'Pi compaction failed');
    }
    releaseHeld(s);
    return;
  }
  if (e.type === 'response' && e.success === false && s.prompt && e.command === 'prompt') {
    fail(s.prompt.id, e.error || 'Pi refused the prompt'); s.prompt = null;
  }
}

const send = (s, m) => s.proc.stdin.write(JSON.stringify(m) + '\n');
/** The message that waited for a compaction goes to Pi now, once; it is still the open prompt (s.prompt). */
function releaseHeld(s) {
  if (s.held == null || s.compacting || s.piCompacting) return;
  const text = s.held;
  s.held = null;
  if (s.prompt) send(s, { id: `p-${s.prompt.id}`, type: 'prompt', message: text });
}
/** The engine closes (stdin ended): what is cut off here is not answered, and nothing is started again from here. */
let closing = false;
/** Exit code when stdin closes after the last Pi child already ended (0 for clean turn end, 1 for unexpected exit). */
let exitCode = 0;
/** One command to Pi and its answer. */
const ask = (s, m) => new Promise((resolve, reject) => { const id = `a-${randomUUID()}`; s.asks.set(id, { resolve, reject }); send(s, { id, ...m }); });

/** A thinking level onto the running Pi, or none again ('default'): no restart, the talk stays. */
async function setLevel(s, level) {
  if (level === (s.level || 'default')) return;
  const onto = (provider) => ask(s, { type: 'set_model', provider, modelId: s.model });
  if (level === 'default') { await onto('oasis'); s.level = null; return; }
  if (!s.level) await onto(THINKING_PROVIDER);
  try { await ask(s, { type: 'set_thinking_level', level }); s.level = level; } catch (e) { if (!s.level) await onto('oasis').catch(() => {}); throw e; }
}

function openPi(sessionId, params, file) {
  const s = startPi(sessionId, params.cwd || process.cwd(), params.mcpServers, file);
  s.cwd = FENCE ? FENCE.desk : params.cwd;
  s.awaitSettled = true;
  sessions.set(sessionId, s);
  return s;
}
const stateOf = (s) => ({ models: { currentModelId: s.model, availableModels: [{ modelId: s.model, name: s.model, _meta: { reasoningEfforts: piThinkingLevels(s.config).map((value) => ({ value })), reasoningEffort: 'default' } }] }, configOptions: [piThinkingOption(s.config)] });

function onRequest(m) {
  const { id, method, params = {} } = m;
  try {
    if (method === 'initialize') {
      return reply(id, { protocolVersion: 1, agentCapabilities: { loadSession: Boolean(KEPT), promptCapabilities: { image: false, audio: false, embeddedContext: false }, mcpCapabilities: { http: true, sse: false } }, authMethods: [], agentInfo: { name: 'pi', title: 'Pi', version: VERSION } });
    }
    if (method === 'session/new') {
      const sessionId = randomUUID();
      const file = KEPT ? piSessionFile(KEPT, sessionId) : null;
      if (file) { fs.mkdirSync(KEPT, { recursive: true, mode: 0o700 }); fs.writeFileSync(file, '', { mode: 0o600 }); pruneSessions(KEPT, { spare: [file, ...[...sessions.keys()].map((id) => piSessionFile(KEPT, id))] }); }
      const s = openPi(sessionId, params, file);
      reply(id, { sessionId, ...stateOf(s) });
      update(sessionId, { sessionUpdate: 'usage_update', used: 0, size: s.contextWindow });
      return undefined;
    }
    // Nothing is replayed: the engine keeps its own log of the thread. The answer waits until Pi stands with the talk in it.
    if (method === 'session/load' && KEPT) {
      const { sessionId } = params;
      if (sessions.has(sessionId)) return fail(id, 'this session is open already');
      const file = piSessionFile(KEPT, sessionId);
      const kept = file ? checkPiSession(file, params.cwd) : { ok: false, why: 'it has no session file' };
      if (!kept.ok) return fail(id, kept.why);
      const s = openPi(sessionId, params, file);
      ask(s, { type: 'get_state' }).then(() => {
        s.used = kept.used;
        reply(id, { ...stateOf(s), _meta: { messages: kept.messages, ...(kept.torn ? { torn: true } : {}) } });
        update(sessionId, { sessionUpdate: 'usage_update', used: kept.used, size: s.contextWindow });
      }, (e) => { s.proc.kill(); fail(id, e.message); });
      return undefined;
    }
    if (method === 'session/prompt') {
      const s = sessions.get(params.sessionId);
      if (!s) return fail(id, 'no such session');
      const text = (params.prompt || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n\n');
      s.prompt = { id }; s.usage = null; s.anchor = text; s.lastStop = null; newPiTurn(s);
      // Pi refuses a prompt while it compacts ("Cannot submit a prompt while compaction is in progress"): it waits here
      // until the compaction ends and then goes in once (releaseHeld). Cancelled meanwhile, it never goes.
      if (s.compacting || s.piCompacting) { s.held = text; log('a message waits for the compaction to end'); return undefined; }
      send(s, { id: `p-${id}`, type: 'prompt', message: text });
      return undefined;
    }
    if (method === 'session/compact') {
      const s = sessions.get(params.sessionId);
      if (!s) return fail(id, 'no such session');
      // Pi's compact RPC calls await this.abort() internally, so never compact while a prompt is active.
      if (s.prompt) return fail(id, 'cannot compact while a turn is running');
      if (s.compacting) return fail(id, 'compaction already in progress');
      s.compacting = { id };
      send(s, { id: `c-${id}`, type: 'compact', ...(typeof params.customInstructions === 'string' && params.customInstructions.trim() ? { customInstructions: params.customInstructions.trim() } : {}) });
      return undefined;
    }
    if (method === 'session/set_model') return reply(id, {});
    if (method === 'session/set_config_option') {
      const s = sessions.get(params.sessionId);
      if (!s) return fail(id, 'no such session');
      if (params.configId !== 'thinking' || !['default', ...piThinkingLevels(s.config)].includes(params.value)) return fail(id, `Pi has no option ${params.configId} = ${params.value}`);
      // One after the other: two quick picks end on the later one.
      s.setting = (s.setting || Promise.resolve()).then(() => setLevel(s, params.value)).then(() => reply(id, { configOptions: [piThinkingOption(s.config, s.level)] }), (e) => fail(id, e.message));
      return undefined;
    }
    if (method === 'session/set_mode') return fail(id, 'Pi has no modes');
    return fail(id, `${method} is not offered`, -32601);
  } catch (e) { return fail(id, e.message); }
}

/** A fenced agent's session: only behind a wall that was tried just now, and with Pi itself in an empty folder that no tool can write to. */
async function openFenced(m) {
  await fenceHolds(FENCE);
  const cwd = path.join(PI_HOME, `fenced-${FENCE.id}`);
  fs.mkdirSync(cwd, { recursive: true });
  if (fs.readdirSync(cwd).length) throw new Error(`its fence does not stand: ${cwd} should be empty`);
  onRequest({ ...m, params: { ...m.params, cwd, mcpServers: [] } });
}

function onNotification(m) {
  if (m.method === 'session/cancel') {
    const s = sessions.get(m.params?.sessionId);
    // Still waiting for a compaction: it never reached Pi, so it ends here, cancelled, and is never sent.
    if (s?.prompt && s.held != null) { s.held = null; reply(s.prompt.id, { stopReason: 'cancelled' }); s.prompt = null; s.cancelled = false; s.usage = null; return; }
    if (s?.prompt) { s.cancelled = true; send(s, { type: 'abort' }); }
  }
}

let buf = '';
process.stdin.on('data', (d) => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (FENCE && (m.method === 'session/new' || m.method === 'session/load')) openFenced(m).catch((e) => fail(m.id, e.message));
    else if (m.method && m.id != null) onRequest(m);
    else if (m.method) onNotification(m);
  }
});
// The engine closed: each Pi ends, and its folder goes with it (gone); the engine itself waits 3 s before it ends us.
process.stdin.on('end', () => {
  closing = true;
  process.stdout.on('error', () => { /* nobody reads any more */ });
  if (sessions.size === 0) { process.exit(exitCode); return; }
  const left = [...sessions.values()].filter((s) => s.proc.pid && s.proc.exitCode === null && s.proc.signalCode === null);
  setTimeout(() => process.exit(exitCode), 2000).unref();
  // Unanswered on purpose: a job cut off here is not a finished one. The engine keeps it open and carries it on at its
  // next start (Hacker, 26 Dec: gone() would answer it with end_turn).
  for (const s of sessions.values()) { s.prompt = null; s.compacting = null; s.held = null; }
  Promise.all(left.map((s) => new Promise((done) => { s.proc.once('exit', done); s.proc.kill(); }))).then(() => process.exit(exitCode));
});
