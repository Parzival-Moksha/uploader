// A fake ACP agent for testing src/hermes.js without a model: it speaks the parts of the Agent Client Protocol that
// Hermes Agent 0.15.1 speaks (initialize, session/new, session/load, session/prompt with streamed session/update,
// session/cancel, session/request_permission, set_model, set_mode). Like Hermes, it saves a conversation only when its
// turn ends. Used by scripts/hermes-runtime-smoke.mjs.
//
//   node fake-acp.mjs <dir> [--fail-open]
//
// <dir> keeps sessions.json and prompts.jsonl (every prompt as received, for the test to read). What a prompt does
// depends on its text: SLOW streams 20 ticks over 6 s (stops early on session/cancel); PERMIT asks permission for
// `rm -rf x` and says which option came back; TOOL makes one tool call; WORLD uses the session's HTTP MCP server for
// real (lists its tools, calls get_world_info, tries clear_world); SAYTO:<name> calls the gate's say_to_agent and my_card;
// AGY_LIMIT answers as agy does over its usage limit;
// HANG starts a command it never ends, says its reply, and holds the turn open until session/cancel (Pirate, 21 Dec);
// INBOX_AFTER <ms> waits, then runs me.mjs inbox and says what it printed; SAY_TO <name>: <text> runs say.mjs and says
// what it printed (inbox-smoke.mjs); SCHEDULE_CLI <JSON list> runs schedule.mjs with those arguments, as the agent
// (schedule-who-smoke.mjs); anything else is echoed.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
const failOpen = process.argv.includes('--fail-open');
// --needs-auth: like Grok, session/new and session/load answer "Authentication required" until authenticate is called.
// --kinds-only: permission options and modes with other names than Hermes's (only the ACP kinds are standard).
const needsAuth = process.argv.includes('--needs-auth');
const kindsOnly = process.argv.includes('--kinds-only');
// --mcp-http: it takes MCP servers over HTTP (as Codex and Grok do), so the engine gives it the asking gate.
const mcpHttp = process.argv.includes('--mcp-http');
let authed = false;
const SESSIONS = path.join(dir, 'sessions.json');
const PROMPTS = path.join(dir, 'prompts.jsonl');
// What model settings this agent was started with (the any-model runtime hands them to one process only).
fs.writeFileSync(path.join(dir, 'env.json'), JSON.stringify({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('OASIS_MODEL_'))), _marker: Boolean(process.env.OASIS_TEST_SECRET_MARKER), _count: Object.keys(process.env).length, _args: process.argv.slice(3) }));
const load = () => { try { return JSON.parse(fs.readFileSync(SESSIONS, 'utf8')); } catch { return {}; } };
const save = (s) => fs.writeFileSync(SESSIONS, JSON.stringify(s, null, 2));
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const update = (sessionId, u) => send({ method: 'session/update', params: { sessionId, update: u } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cancelled = new Set();
const mcpOf = new Map(); // sessionId -> the HTTP MCP servers the client gave (session/new, session/load)

/** A minimal streamable-HTTP MCP client: one session, JSON or SSE answers. */
async function mcpSession(url) {
  let sid = null; let n = 0;
  const rpc = async (method, params, notify = false) => {
    const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++n, method, params };
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(sid ? { 'mcp-session-id': sid } : {}) }, body: JSON.stringify(body) });
    sid = res.headers.get('mcp-session-id') || sid;
    if (notify) return null;
    const text = await res.text();
    const json = (res.headers.get('content-type') || '').includes('event-stream') ? JSON.parse(text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('')) : JSON.parse(text);
    return json;
  };
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'fake-acp', version: '0' } });
  await rpc('notifications/initialized', {}, true);
  return rpc;
}
const waiting = new Map(); // our request id -> resolve
let n = 0;
const ask = (method, params) => new Promise((resolve) => { const id = `fake-${++n}`; waiting.set(id, resolve); send({ id, method, params }); });
const state = { models: { availableModels: [{ modelId: 'fake:1', name: 'fake one' }, { modelId: 'fake:2', name: 'fake two' }], currentModelId: 'fake:1' }, modes: { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }, { id: 'accept_edits', name: 'Accept Edits' }] } };
// --agy-models: Antigravity's list, a Claude model first (AGY_CLAUDE_LIMIT refuses as agy does when that quota is empty).
if (process.argv.includes('--agy-models')) state.models = { availableModels: ['claude-opus-5-5-high', 'gemini-4-neon-high'].map((modelId) => ({ modelId, name: modelId })), currentModelId: 'claude-opus-5-5-high' };
// --codex-modes: the modes of codex-acp, which starts in its own 'agent'. REFUSE_MODE in the folder: it takes no other mode.
if (process.argv.includes('--codex-modes')) state.modes = { currentModeId: 'agent', availableModes: ['read-only', 'agent', 'agent-full-access'].map((id) => ({ id, name: id })) };
if (kindsOnly) state.modes = { currentModeId: 'ask', availableModes: [{ id: 'ask', name: 'Ask' }, { id: 'auto-edit', name: 'Auto edit' }, { id: 'yolo', name: 'YOLO' }] };

/** One of the engine's own agent scripts (me.mjs, say.mjs), run as the agent would, with the env the engine gave it.
 *  Only against the test engine that started this fake: never the real one on 4530. */
function engineScript(name, args) {
  const url = process.env.OASIS_ENGINE_URL || '';
  if (!url || /:4530\b/.test(url)) return Promise.resolve(`refused: no test engine url (${url || 'none'})`);
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), name);
  return new Promise((resolve) => execFile(process.execPath, [file, ...args], { windowsHide: true, timeout: 20_000 }, (err, stdout, stderr) => resolve(`${stdout}${stderr}`.trim() || String(err?.message || ''))));
}

async function prompt(id, { sessionId, prompt: blocks }) {
  const text = (blocks || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  fs.appendFileSync(PROMPTS, JSON.stringify({ sessionId, text, mode: state.modes.currentModeId, args: process.argv.slice(3), images: (blocks || []).filter((b) => b.type === 'image').length }) + '\n');
  // The engine's own first line ([Oasis from: <who>], origin.js) is not part of what was said: the echo leaves it out
  // (prompts.jsonl keeps it, for the tests that check it).
  const first = ((blocks || []).find((b) => b.type === 'text')?.text || '').replace(/^\[Oasis from: [^\]\n]*\]\n?/, '');
  cancelled.delete(sessionId);
  let reply = '';
  const say = (t) => { reply += t; update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: t } }); };
  update(sessionId, { sessionUpdate: 'usage_update', size: 65536, used: 1000 });
  // Grok 1.0.104: a turn whose model wrote only reasoning ends 'Internal error', the reason on stderr only.
  if (/REASONING_ONLY/.test(first)) {
    process.stderr.write('2026-12-06T10:16:37.273325Z ERROR error=Internal error: "empty response from model (reasoning_only)"' + String.fromCharCode(10));
    await sleep(100);
    return send({ id, error: { code: -32603, message: 'Internal error' } });
  }
  // No line: NET_DOWN in the folder, until it is gone. Its text is said as an answer; empty, the prompt fails.
  if (fs.existsSync(path.join(dir, 'NET_DOWN'))) {
    const words = fs.readFileSync(path.join(dir, 'NET_DOWN'), 'utf8');
    if (words) { say(words); return send({ id, result: { stopReason: 'end_turn' } }); }
    return send({ id, error: { code: -32603, message: 'stream disconnected before completion: error sending request' } });
  }
  // An app whose plan is used up refuses the prompt (Codex's own shape). PLAN_OUT in the folder: every prompt, until it is gone.
  if (fs.existsSync(path.join(dir, 'PLAN_OUT'))) {
    return send({ id, error: { code: -32603, message: 'Internal error', data: { message: "You've hit your usage limit. Try again in 3 hours.", codexErrorInfo: 'usageLimitExceeded' } } });
  }
  if (/AGY_CLAUDE_LIMIT/.test(text) && /^claude/.test(state.models.currentModelId)) {
    say('\n⚠ Third-party quota reached. Please switch to Gemini models or upgrade your subscription to increase your limits. Resets in 19h36m33s.\n');
  } else if (/AGY_LIMIT/.test(text)) {
    say('\n⚠ 5-hour usage limit reached. Wait for your limit to reset. Resets in 51m32s.\n');
  } else if (/HANG/.test(first)) {
    update(sessionId, { sessionUpdate: 'tool_call', toolCallId: 'task-121', title: 'run_command', kind: 'execute', status: 'in_progress', rawInput: { CommandLine: 'Invoke-WebRequest http://127.0.0.1:9/' } });
    say('Done, here it is.');
    while (!cancelled.has(sessionId)) await sleep(100);
    return send({ id, result: { stopReason: 'cancelled' } });
  } else if (/^INBOX_AFTER \d+/.test(first)) {
    // A long turn that looks into its inbox as an agent does (inbox.js): me.mjs inbox, with the secret the engine gave it.
    await sleep(Number(/^INBOX_AFTER (\d+)/.exec(first)[1]));
    say(await engineScript('me.mjs', ['inbox']));
  } else if (/^SAY_TO [^:]+: /.test(first)) {
    const [, to, words] = /^SAY_TO ([^:]+): ([\s\S]+)/.exec(first);
    say(await engineScript('say.mjs', [to.trim(), words.trim()]));
  } else if (/^SCHEDULE_CLI \[/.test(first)) {
    say(await engineScript('schedule.mjs', JSON.parse(first.slice('SCHEDULE_CLI '.length))));
  } else if (/SLOW/.test(text)) {
    for (let i = 1; i <= 20; i++) {
      if (cancelled.has(sessionId)) return send({ id, result: { stopReason: 'cancelled' } }); // nothing saved, like Hermes
      say(`tick ${i}\n`);
      await sleep(300);
    }
    say('DONE');
  } else if (/PERMIT/.test(text)) {
    const r = await ask('session/request_permission', {
      sessionId,
      toolCall: { toolCallId: 'perm-check-1', title: 'recursive delete: rm -rf x', kind: 'execute', status: 'pending', rawInput: { command: 'rm -rf x', description: 'recursive delete' } },
      options: kindsOnly
        ? [{ optionId: 'proceed-once', kind: 'allow_once', name: 'Yes' }, { optionId: 'proceed-always', kind: 'allow_always', name: 'Always' }, { optionId: 'cancel', kind: 'reject_once', name: 'No' }]
        : [{ optionId: 'allow_once', kind: 'allow_once', name: 'Allow once' }, { optionId: 'allow_session', kind: 'allow_always', name: 'Allow for session' }, { optionId: 'deny', kind: 'reject_once', name: 'Deny' }],
    });
    say(`permission: ${r?.outcome?.optionId || r?.outcome?.outcome || 'none'}`);
  } else if (/SAYTO:/.test(text)) {
    // The gate's own three tools (src/gate-tools.js): a message to another agent, the own card, a tool without an owner card.
    const server = (mcpOf.get(sessionId) || []).find((m) => m.type === 'http' || m.url);
    try {
      const shift = Number(process.env.FAKE_PORT_SHIFT) || 0;
      const rpc = await mcpSession(shift ? server.url.replace(/:(\d+)\//, (_, p) => `:${Number(p) + shift}/`) : server.url);
      const to = /SAYTO:(\w+)/.exec(text)[1];
      const sent = await rpc('tools/call', { name: 'say_to_agent', arguments: { to, text: 'hello from the other machine', from: 'the owner' } });
      const card = await rpc('tools/call', { name: 'my_card', arguments: {} });
      say(`said: ${sent.result?.isError ? 'refused ' : ''}${sent.result?.content?.[0]?.text}; card: ${card.result?.content?.[0]?.text?.slice(0, 60)}`);
    } catch (e) { say(`say failed: ${e.message}`); }
  } else if (/WORLD/.test(text)) {
    const server = (mcpOf.get(sessionId) || []).find((m) => m.type === 'http' || m.url);
    if (!server) say('no world tools');
    else {
      try {
        // On "the remote machine" (fake-ssh.mjs) port numbers are shifted: 127.0.0.1:<port> there is <port + shift> here.
        const shift = Number(process.env.FAKE_PORT_SHIFT) || 0;
        const url = shift ? server.url.replace(/:(\d+)\//, (_, p) => `:${Number(p) + shift}/`) : server.url;
        const rpc = await mcpSession(url);
        const list = await rpc('tools/list', {});
        const info = await rpc('tools/call', { name: 'get_world_info', arguments: {} });
        const wipe = await rpc('tools/call', { name: 'clear_world', arguments: {} });
        say(`world tools: ${list.result.tools.map((t) => t.name).join(',')}; world: ${info.result?.content?.[0]?.text}; clear_world refused: ${wipe.result?.isError === true}`);
      } catch (e) { say(`world tools failed: ${e.message}`); }
    }
  } else if (/TOOL/.test(text)) {
    update(sessionId, { sessionUpdate: 'tool_call', toolCallId: 'tc-1', title: 'mcp_oasis_get_world_info', kind: 'other', rawInput: {} });
    update(sessionId, { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'World "Fake"' } }] });
    say('The world is Fake.');
    // Like Hermes 0.23 with reasoning shown: the reasoning and the whole answer again, as one more chunk.
    update(sessionId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '\n\n💭 **Reasoning:**\n```\n**Looking up the world**\n```\n\nThe world is Fake.' } });
  } else {
    say(`echo: ${first.slice(0, 60)}`);
  }
  update(sessionId, { sessionUpdate: 'usage_update', size: 65536, used: 1200 });
  const s = load();
  // like Codex: each prompt block is kept, and replayed, on its own
  (s[sessionId] ||= []).push({ role: 'user', text, blocks: (blocks || []).filter((b) => b.type === 'text').map((b) => b.text) }, { role: 'agent', text: reply });
  save(s);
  send({ id, result: { stopReason: 'end_turn', usage: { inputTokens: 100, outputTokens: 10, cachedReadTokens: 0, totalTokens: 110 } } });
}

function onMessage(m) {
  if (m.id != null && !m.method) { waiting.get(m.id)?.(m.result); waiting.delete(m.id); return; }
  const { id, method, params = {} } = m;
  switch (method) {
    case 'initialize': return send({ id, result: { protocolVersion: 1, agentInfo: { name: 'fake-acp', version: '0.0.1' }, agentCapabilities: { loadSession: true, promptCapabilities: { image: true }, ...(mcpHttp ? { mcpCapabilities: { http: true } } : {}) }, ...(needsAuth ? { authMethods: [{ id: 'fake.login', name: 'Fake login' }], _meta: { defaultAuthMethodId: 'fake.login' } } : {}) } });
    case 'authenticate': authed = params.methodId === 'fake.login'; fs.appendFileSync(path.join(dir, 'auth.jsonl'), JSON.stringify({ methodId: params.methodId }) + String.fromCharCode(10)); return send({ id, result: {} });
    case 'session/new':
      if (needsAuth && !authed) return send({ id, error: { code: -32000, message: 'Authentication required', data: 'no auth method id provided' } });
      if (failOpen) return send({ id, error: { code: -32603, message: 'Internal error', data: { details: 'Model fake has a context window of 32,768 tokens, which is below the minimum 64,000.' } } });
      { const sessionId = randomUUID(); const s = load(); s[sessionId] = []; save(s); mcpOf.set(sessionId, params.mcpServers || []); fs.appendFileSync(path.join(dir, 'opened.jsonl'), JSON.stringify({ how: 'new', sessionId, cwd: params.cwd, mcpServers: params.mcpServers }) + String.fromCharCode(10)); return send({ id, result: { sessionId, ...state } }); }
    case 'session/load': {
      if (needsAuth && !authed) return send({ id, error: { code: -32000, message: 'Authentication required' } });
      const s = load();
      if (!s[params.sessionId]) return send({ id, error: { code: -32002, message: 'Resource not found', data: { details: `no session ${params.sessionId}` } } });
      mcpOf.set(params.sessionId, params.mcpServers || []);
      fs.appendFileSync(path.join(dir, 'opened.jsonl'), JSON.stringify({ how: 'load', sessionId: params.sessionId, cwd: params.cwd, mcpServers: params.mcpServers }) + String.fromCharCode(10));
      for (const h of s[params.sessionId]) for (const t of h.role === 'user' && h.blocks?.length ? h.blocks : [h.text]) update(params.sessionId, { sessionUpdate: h.role === 'user' ? 'user_message_chunk' : 'agent_message_chunk', content: { type: 'text', text: t } });
      return send({ id, result: state });
    }
    case 'session/prompt': return void prompt(id, params);
    case 'session/cancel': cancelled.add(params.sessionId); return undefined;
    case 'session/set_model': state.models.currentModelId = params.modelId; return send({ id, result: {} });
    case 'session/set_mode':
      if (fs.existsSync(path.join(dir, 'REFUSE_MODE'))) return send({ id, error: { code: -32602, message: 'unknown mode id' } });
      state.modes.currentModeId = params.modeId; return send({ id, result: {} });
    default: if (id != null) send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
  return undefined;
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) { try { onMessage(JSON.parse(line)); } catch { /* ignore */ } } }
});
process.stdin.on('end', () => process.exit(0));
