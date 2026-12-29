// Locate the `claude` CLI and build a clean child environment.
//
// Windows notes (verified on Claude Code 2.1.316):
// - `claude.cmd` (npm global shim) just runs
//   %APPDATA%\npm\node_modules\@anthropic-ai\claude-code\bin\claude.exe %*
//   so we resolve that .exe and spawn it directly: no shell, no cmd.exe quoting
//   problems, and kill() hits the real process.
// - When the server itself runs inside a Claude Code session (desktop app,
//   terminal), the parent injects CLAUDECODE=1, CLAUDE_CODE_ENTRYPOINT,
//   CLAUDE_CODE_SESSION_ID, messaging sockets, etc. Those must not leak into the
//   child or it behaves like a nested/child session. We drop every CLAUDE*
//   variable except a small allowlist of user-level configuration.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { claudeKnownDirs, isDesktopAppClaude } from './signin.js';
import { claudePayer, hasApiKey, hasLogin, paysChoice } from './api-key.js';
import { envFor } from './child-env.js';
import { ownProcesses } from './session-holders.js';
import { claudeStarts } from './start-pace.js';

const KEEP = new Set([
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_GIT_BASH_PATH',
  'CLAUDE_CODE_OAUTH_TOKEN', // `claude setup-token` users
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_MAX_OUTPUT_TOKENS',
  ...(process.env.OASIS_KEEP_ENV || '').split(',').map((s) => s.trim()).filter(Boolean),
]);

export function cleanEnv(extra = {}) {
  // From the list of names (child-env.js), not the engine's whole environment; the CLAUDE* rule below still applies to it.
  const env = envFor('claude', process.env);
  for (const key of Object.keys(env)) {
    if ((key === 'CLAUDECODE' || key.startsWith('CLAUDE')) && !KEEP.has(key)) delete env[key];
  }
  // The owner's global settings carry AgentCraft hooks (@idosal/agentcraft). On session start and every prompt they
  // start a detached listener (no console) that runs `where`: a console program, so it gets a brand-new visible
  // console, one Windows Terminal flash each. 21 agents starting = the burst of ~50 at engine start; prompts = the
  // random ones mid-run (2026-11-19, traced with a process watch on a test engine). Its server (:2468) is not
  // running anyway. AGENTCRAFT_INTERNAL_HERO=1 is AgentCraft's own "skip" switch: its hooks exit at once.
  // OASIS_AGENTCRAFT=1 keeps them for agents.
  if (process.env.OASIS_AGENTCRAFT !== '1') env.AGENTCRAFT_INTERNAL_HERO = '1';
  // A null in `extra` drops the variable (the CLI login for an agent: no inherited CLAUDE_CODE_OAUTH_TOKEN).
  const out = { ...env };
  for (const [key, value] of Object.entries(extra)) {
    if (value === null || value === undefined) delete out[key];
    else out[key] = value;
  }
  // Who pays (api-key.js): the key only when he chose it or this child has no subscription login at all; a person
  // with both is never billed by the key without knowing.
  if (payerFor(out) !== 'key') { delete out.ANTHROPIC_API_KEY; delete out.ANTHROPIC_AUTH_TOKEN; }
  return out;
}

/** 'key' or 'subscription' for a child with this environment (cleanEnv's own extras applied). */
export function payerFor(childEnv = process.env, { choice = paysChoice(), parent = process.env } = {}) {
  return claudePayer({ choice, key: hasApiKey(parent), login: hasLogin(childEnv), legacyKeep: Boolean(parent.OASIS_KEEP_API_KEY) });
}

let cached = null;

/** @returns {{command: string, prefixArgs: string[], how: string}} */
export function resolveClaude() {
  if (cached) return cached;
  if (process.env.OASIS_CLAUDE_BIN) {
    const bin = process.env.OASIS_CLAUDE_BIN;
    cached = bin.endsWith('.js')
      ? { command: process.execPath, prefixArgs: [bin], how: 'OASIS_CLAUDE_BIN (node script)' }
      : { command: bin, prefixArgs: [], how: 'OASIS_CLAUDE_BIN' };
    return cached;
  }
  // PATH, then where the installers put it (an engine started before the install keeps its old PATH); never the
  // Claude desktop app's own claude.exe (signin.js; the owner's second laptop, 4 Dec).
  const dirs = [...(process.env.PATH || '').split(path.delimiter).filter(Boolean), ...claudeKnownDirs()];
  if (process.platform === 'win32') {
    // Native installer: a real claude.exe on PATH.
    for (const d of dirs) {
      const exe = path.join(d, 'claude.exe');
      if (fs.existsSync(exe) && !isDesktopAppClaude(exe)) return (cached = { command: exe, prefixArgs: [], how: 'claude.exe on PATH' });
    }
    // npm global install: parse claude.cmd for the target it launches.
    for (const d of dirs) {
      const cmd = path.join(d, 'claude.cmd');
      if (!fs.existsSync(cmd)) continue;
      const text = fs.readFileSync(cmd, 'utf8');
      const m = text.match(/"%dp0%\\([^"]+?\.(exe|js|cjs|mjs))"/i);
      if (m) {
        const target = path.join(d, m[1]);
        if (fs.existsSync(target)) {
          cached = /\.exe$/i.test(target)
            ? { command: target, prefixArgs: [], how: `resolved from ${cmd}` }
            : { command: process.execPath, prefixArgs: [target], how: `node + script resolved from ${cmd}` };
          return cached;
        }
      }
      // Fallback: let cmd.exe run the shim (quoting is fragile, kill() hits cmd.exe).
      return (cached = { command: cmd, prefixArgs: [], how: 'claude.cmd via shell', shell: true });
    }
  }
  // A real file named claude elsewhere (Mac, Linux): that one. Else the bare name, NOT cached: once he installs Claude
  // Code, the next summon looks again instead of keeping 'not found' until an engine restart.
  if (process.platform !== 'win32') {
    for (const d of dirs) {
      const f = path.join(d, 'claude');
      if (fs.existsSync(f) && !isDesktopAppClaude(f)) return (cached = { command: f, prefixArgs: [], how: 'claude on PATH' });
    }
  }
  return { command: 'claude', prefixArgs: [], how: 'claude not found (on PATH or where its installers put it)' };
}

/**
 * Spawn `claude` with stdio pipes. One that quits before it has read what was written to it breaks that pipe, and a broken
 * pipe nobody listens to is an uncaught error, which ends the whole engine (Hacker 2047): it is caught here for every
 * caller; the exit says what happened.
 * @param {string[]} args
 * @param {{cwd: string, env?: Record<string,string>}} opts
 */
/** startFor: whose place in the pace of starts it takes (start-pace.js): the agent's id, or nobody's. */
export function spawnClaude(args, { cwd, env = {}, startFor = 'engine' }) {
  const r = resolveClaude();
  // Through cmd.exe (the claude.cmd fallback) an empty argument would vanish (--setting-sources '' then eats the next
  // flag): there it is written as "" for the shell to pass on as empty.
  const argv = r.shell ? args.map((a) => (a === '' ? '""' : a)) : args;
  const child = spawn(r.command, [...r.prefixArgs, ...argv], {
    cwd,
    env: cleanEnv(env),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    shell: !!r.shell,
  });
  claudeStarts.started(startFor);
  child.stdin?.on('error', () => { /* it ended without reading */ });
  ownProcesses.started(child); // never a stranger on its own session (session-holders.js)
  return child;
}

/** Line splitter for NDJSON streams. */
export function onLines(stream, cb) {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (line.trim()) cb(line);
    }
  });
  stream.on('end', () => {
    if (buf.trim()) cb(buf);
    buf = '';
  });
}
