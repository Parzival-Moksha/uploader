// Single-shot, tool-less move-summary call on an ACP harness (Gemini, Codex, Grok) when Claude and local Qwen are
// unavailable (the owner, 25 Dec 00:52). Runs in an empty temp folder with mcpServers: [], denies every permission
// request, never authenticates interactively (no browser popup), caps streamed output, and cleans its temp folder up.
// Tested in src/lib/__tests__/agent-engine-local-summary.test.ts.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { poolOf, quotaRefusal } from './agy-quota.js';
import { envFor } from './child-env.js';
import { hermesCommand } from './hermes.js';
import { SUMMARY_SYSTEM, SUMMARY_TIMEOUT_MS, wholeSummary } from './move-summary.js';
import { planRefusal } from './plan-limit.js';
import { planTargets } from './plan-move.js';

/** ACP harnesses that can write a fallback move summary (never Pi, which needs its own endpoint; never Hermes, which bills by use). */
export const SUMMARY_HARNESSES = Object.freeze(['gemini', 'codex', 'grok']);
/** Cap on streamed summary text so a looping or hostile child never eats memory (Hacker 2074). */
export const MAX_SUMMARY_STREAM = 100_000;

/**
 * Fallback harness order after Claude and local Qwen: the destination harness first (it has quota right now), then
 * other available harnesses in plan-move usage order (most usage left, signed-in first, never per-token unless it is
 * the destination itself).
 */
export function summaryHarnessOrder({ to = null, apps = {}, now = Date.now() } = {}) {
  const { targets } = planTargets({ setting: { mode: 'most', app: 'codex', model: null }, from: 'claude', apps, now });
  const rest = targets.filter((id) => SUMMARY_HARNESSES.includes(id));
  const dest = apps?.[to];
  const destOk = SUMMARY_HARNESSES.includes(to) && dest && !dest.problem && !(dest.outUntil > now) && !(dest.left != null && dest.left <= 0);
  const out = [];
  if (destOk) out.push(to);
  for (const id of rest) if (!out.includes(id)) out.push(id);
  return out;
}

/**
 * Pick a fast/medium model from ACP session/new availableModels. For Gemini, never picks a Claude/GPT model on
 * Antigravity (those draw from the third-party pool); prefers Helium/flash/Neon at medium or low effort.
 */
export function pickSummaryModel(runtime, availableModels) {
  const ids = (Array.isArray(availableModels) ? availableModels : [])
    .map((m) => (typeof m === 'string' ? m : m?.modelId))
    .filter((id) => typeof id === 'string' && id);
  if (!ids.length) return null;
  if (runtime === 'gemini') {
    const gem = ids.filter((id) => poolOf(id) === 'gemini' && !/orchestrator/i.test(id));
    if (!gem.length) return null;
    for (const re of [/helium.*(medium|low)|flash/i, /neon.*(medium|low)/i, /-(medium|low)\b|\((medium|low)\)/i, /helium/i, /neon/i]) {
      const hit = gem.find((id) => re.test(id));
      if (hit) return hit;
    }
    return gem[0];
  }
  if (runtime === 'codex') {
    for (const re of [/mini.*\[(medium|low)\]|mini.*-(medium|low)\b/i, /mini/i, /\[(medium|low)\]/i]) {
      const hit = ids.find((id) => re.test(id));
      if (hit) return hit;
    }
    return ids[0];
  }
  if (runtime === 'grok') {
    return ids.find((id) => /fast|mini/i.test(id)) || ids[0];
  }
  return ids[0];
}

/** Pick a low/medium reasoning effort option when ACP exposes a thought_level / reasoning_effort configOption. */
export function pickSummaryEffort(configOptions) {
  const list = Array.isArray(configOptions) ? configOptions : [];
  const opt = list.find((o) => o?.category === 'thought_level' || /reasoning_effort|effort/i.test(String(o?.id || '')));
  if (!opt?.id) return null;
  const flat = (items) => (Array.isArray(items) ? items : []).flatMap((x) => (Array.isArray(x?.options) ? flat(x.options) : [x]));
  const vals = flat(opt.options).map((o) => o?.value).filter((v) => typeof v === 'string');
  const pick = vals.find((v) => /^low$/i.test(v)) || vals.find((v) => /^medium$/i.test(v)) || null;
  return pick ? { configId: opt.id, value: pick } : null;
}

/** Command argv for a tool-less summary run: Gemini disables default customizations (MCPs/skills) and runs sandboxed (Hacker 2100). */
export function summaryCommand(runtime) {
  const argv = hermesCommand({ runtime });
  return runtime === 'gemini' ? [...argv, '--include-default-customizations=false', '--sandbox'] : argv;
}

/** Sanitized env for a summary child: honors envFor() allowlist with OASIS_KEEP_ENV disabled and strips all OASIS_* / CLAUDE_CODE_* keys (Hacker 2100). */
export function summaryChildEnv(runtime, baseEnv = process.env) {
  const childEnv = {
    ...envFor(runtime, { ...baseEnv, OASIS_KEEP_ENV: '' }),
    PYTHONIOENCODING: 'utf-8',
    ...(runtime === 'codex' ? { NO_BROWSER: '1' } : {}),
    ...(process.platform === 'win32' ? { NoDefaultCurrentDirectoryInExePath: '1' } : {}),
  };
  for (const k of Object.keys(childEnv)) if (/^(?:CLAUDECODE$|CLAUDE_CODE_|OASIS_)/i.test(k)) delete childEnv[k];
  return childEnv;
}

/** Kill the summary child and any nested worker processes on Windows so none outlive timeout/abort or lock temp cwd. */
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

/**
 * Run one tool-less ACP summary prompt on `runtime` ('gemini' | 'codex' | 'grok'). -> text or null.
 * command / env are injectable for tests; in production uses summaryCommand(runtime) (no bypass flags) and summaryChildEnv().
 */
export function runAcpSummary(runtime, prompt, { timeoutMs = SUMMARY_TIMEOUT_MS, signal = null, command = null, env = null, onRefusal = null } = {}) {
  if (!command && !SUMMARY_HARNESSES.includes(runtime)) return Promise.resolve(null);
  if (signal?.aborted || !(timeoutMs > 0)) return Promise.resolve(null);
  return new Promise((resolve) => {
    let cwd = null;
    try { cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'oasis-move-summary-')); } catch { return resolve(null); }
    const argv = command || summaryCommand(runtime);
    const [exe, ...args] = argv;
    const childEnv = env ? { ...env } : summaryChildEnv(runtime, process.env);
    for (const k of Object.keys(childEnv)) if (/^(?:CLAUDECODE$|CLAUDE_CODE_|OASIS_)/i.test(k)) delete childEnv[k];

    let proc;
    try {
      proc = spawn(exe, args, { cwd, env: childEnv, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, shell: false });
    } catch {
      fs.rmSync(cwd, { recursive: true, force: true });
      return resolve(null);
    }

    let done = false;
    let seq = 0;
    const pending = new Map();
    let sessionId = null;
    let text = '';
    const tidy = () => fs.rm(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }, () => { /* stays */ });
    const finish = (val, grace = 1000) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const [, p] of pending) p.reject(new Error('stopped'));
      pending.clear();
      try { proc.stdin?.end(); } catch { /* gone */ }
      if (grace <= 0) killTree(proc);
      else setTimeout(() => { if (proc.exitCode === null) killTree(proc); }, grace).unref?.();
      resolve(val);
    };
    const timer = setTimeout(() => finish(null, 0), timeoutMs);
    timer.unref?.();
    signal?.addEventListener('abort', () => finish(null, 0), { once: true });

    proc.stdin?.on('error', () => { /* child exited before reading stdin */ });
    proc.on('error', () => { finish(null, 0); tidy(); });
    proc.on('close', () => { finish(null, 0); tidy(); });

    const send = (msg) => {
      if (done || !proc.stdin?.writable) return;
      try { proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`); } catch { finish(null, 0); }
    };
    const call = (method, params) => new Promise((res, rej) => {
      if (done) return rej(new Error('stopped'));
      const id = ++seq;
      pending.set(id, { resolve: res, reject: rej });
      send({ id, method, params });
    });

    let buf = '';
    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk) => {
      if (done) return;
      buf += chunk;
      if (buf.length > MAX_SUMMARY_STREAM * 2 && !buf.includes('\n')) return finish(null, 0);
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.id != null && !m.method) {
          const p = pending.get(m.id);
          if (!p) continue;
          pending.delete(m.id);
          if (m.error) p.reject(Object.assign(new Error((typeof m.error.data === 'string' ? m.error.data : m.error.data?.details) || m.error.message || 'acp error'), { data: m.error.data }));
          else p.resolve(m.result);
        } else if (m.method === 'session/request_permission' && m.id != null) {
          // Tool-less summary: never allow any tool call.
          send({ id: m.id, result: { outcome: { outcome: 'cancelled' } } });
        } else if (m.method === 'session/update') {
          const u = m.params?.update || m.params;
          // Tool-less summary: abort immediately if the child invokes any built-in or MCP tool (Hacker 2100).
          if (u?.sessionUpdate === 'tool_call' || u?.sessionUpdate === 'tool_call_update') return finish(null, 0);
          if (u?.sessionUpdate === 'agent_message_chunk' && typeof u?.content?.text === 'string') {
            text += u.content.text;
            if (text.length > MAX_SUMMARY_STREAM) return finish(null, 0);
          }
        }
      }
    });

    (async () => {
      await call('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'oasis-move-summary', version: '1.0' },
      });
      const opened = await call('session/new', { cwd, mcpServers: [] });
      sessionId = opened?.sessionId || null;
      if (!sessionId) return finish(null, 0);
      const available = opened?.models?.availableModels;
      const current = opened?.models?.currentModelId;
      const wantModel = pickSummaryModel(runtime, available);
      const onThirdParty = runtime === 'gemini' && Boolean(current) && poolOf(current) !== 'gemini';
      // On Antigravity, never fall through to a third-party Claude/GPT default if no Gemini-pool model exists or set_model fails (Hacker 2100, Merge Goat 5697).
      if (runtime === 'gemini' && ((Array.isArray(available) && available.length > 0 && !wantModel) || (onThirdParty && !wantModel))) return finish(null, 0);
      if (wantModel && wantModel !== current) {
        const switched = await call('session/set_model', { sessionId, modelId: wantModel }).then(() => true, () => false);
        if (!switched && onThirdParty) return finish(null, 0);
      }
      if (runtime === 'codex' && (opened?.modes?.availableModes || []).some((m) => m?.id === 'read-only')) {
        await call('session/set_mode', { sessionId, modeId: 'read-only' }).catch(() => {});
      }
      const effort = pickSummaryEffort(opened?.configOptions);
      if (effort) {
        await call('session/set_config_option', { sessionId, configId: effort.configId, value: effort.value }).catch(() => {});
      }
      let promptErr = null;
      try {
        await call('session/prompt', {
          sessionId,
          prompt: [{ type: 'text', text: `${SUMMARY_SYSTEM}\nDo not use any tools, read files, or run commands.\n\n${prompt}` }],
        });
      } catch (err) {
        promptErr = err;
      }
      if (done) return;
      if (promptErr) {
        if (runtime === 'gemini') {
          const errText = [promptErr?.message, promptErr?.data?.message, promptErr?.data?.additionalDetails].filter((s) => typeof s === 'string' && s).join('\n');
          const q = quotaRefusal(errText, { fromError: true });
          if (q) { try { onRefusal?.(q.rate ? { kind: 'rate', resetMs: q.resetMs } : { kind: 'window', resetMs: q.resetMs, agy: q }); } catch { /* ignore */ } }
        } else {
          const p = planRefusal({ runtime, error: promptErr?.message, data: promptErr?.data });
          if (p) { try { onRefusal?.(p); } catch { /* ignore */ } }
        }
        return finish(null, 0);
      }
      const out = text.trim();
      const gemRefusal = runtime === 'gemini' && !wholeSummary(out) ? quotaRefusal(out) : null;
      if (!out || gemRefusal) {
        if (gemRefusal) { try { onRefusal?.({ kind: 'window', resetMs: gemRefusal.resetMs, agy: gemRefusal }); } catch { /* ignore */ } }
        return finish(null, 0);
      }
      finish(out);
    })().catch(() => finish(null, 0));
  });
}
