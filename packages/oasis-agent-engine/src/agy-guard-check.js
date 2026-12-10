// The key guard's place in agy's settings folder, and the check at an agent's start (agy-guard.mjs says what it bars).
//
// A hook fails OPEN in agy (tried live, 9 Dec): a missing script, one that crashes or one over its time limit lets the call
// through and tells nobody. So before an Antigravity agent starts, the engine compares what stands there with what it put
// there, entry and script, and only then runs the script once on a made-up key path and once on an ordinary one. It never
// runs a command it finds in the hooks file. This proves that the script is ours and refuses, NOT that agy calls it
// (docs/missions/antigravity-guard-alarm.md).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { envFor } from './child-env.js';

export const GUARD = 'oasis-key-guard';
/** Seconds agy waits for the guard. Generous: on a busy PC Node can start slowly, and over the limit a call passes. */
export const GUARD_TIMEOUT_S = 30;
/** Our guard, the source of the copy in the settings folder. */
export const GUARD_SOURCE = fileURLToPath(new URL('./agy-guard.mjs', import.meta.url));

export const hooksFile = (geminiDir) => path.join(geminiDir, 'config', 'hooks.json');
export const guardFile = (geminiDir) => path.join(geminiDir, 'config', `${GUARD}.mjs`);

/** Our entry in the hooks file of this settings folder, run by this node. */
export function guardEntry(geminiDir, node = process.execPath) {
  return { enabled: true, PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `"${node}" "${guardFile(geminiDir)}" hook`, timeout: GUARD_TIMEOUT_S }] }] };
}

/** The hooks file's content with our entry in it, every other hook kept. Throws when there is content it can't read. */
export function withGuard(content, entry) {
  const now = content == null || !String(content).trim() ? {} : JSON.parse(content);
  if (!now || typeof now !== 'object' || Array.isArray(now)) throw new Error('the hooks file is not a list of hooks');
  return { ...now, [GUARD]: entry };
}

/** The guard's decision on one path, with the environment an agent there gets: no shell, stopped when it takes too long. */
function ask(node, script, Path, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(node, [script, 'hook'], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...envFor('gemini'), OASIS_AGY_GUARD: '1' } });
    let out = '';
    const done = (said) => { clearTimeout(timer); resolve(said); };
    const timer = setTimeout(() => { child.kill('SIGKILL'); done('no answer in time'); }, timeoutMs);
    child.on('error', (e) => done(`it does not start (${e.code || e.message})`));
    child.on('close', (code) => { try { done(JSON.parse(out).decision); } catch { done(`no answer (exit ${code})`); } });
    child.stdout.on('data', (d) => { out += d; });
    child.stdin.on('error', () => { /* it ended without reading: 'close' says so */ });
    child.stdin.end(JSON.stringify({ toolCall: { id: 'start-check', name: 'read_file', args: { Path } } }));
  });
}

/**
 * Is our guard in place in this settings folder, and does it refuse? No model call, and the engine goes on meanwhile.
 * -> { ok: true } or { ok: false, why }. source: the script it must be a copy of (tests).
 */
export async function checkGuard(geminiDir, { node = process.execPath, source = GUARD_SOURCE, timeoutMs = 10_000 } = {}) {
  const no = (why) => ({ ok: false, why });
  let hooks;
  try { hooks = JSON.parse(fs.readFileSync(hooksFile(geminiDir), 'utf8')); } catch (e) { return no(`the hooks file cannot be read (${e.code || 'not valid JSON'})`); }
  if (!hooks?.[GUARD]) return no('the guard is not in the hooks file');
  if (!isDeepStrictEqual(hooks[GUARD], guardEntry(geminiDir, node))) return no("the guard's entry in the hooks file is not the one the Oasis wrote");
  let same = false;
  try { same = fs.readFileSync(guardFile(geminiDir)).equals(fs.readFileSync(source)); } catch (e) { return no(`the guard script cannot be read (${e.code})`); }
  if (!same) return no('the guard script is not the one the Oasis put there');
  const [key, plain] = await Promise.all(['C:/start-check/.env', 'C:/start-check/notes.txt'].map((p) => ask(node, guardFile(geminiDir), p, timeoutMs)));
  if (key !== 'deny') return no(`the guard did not refuse a key file: ${key}`);
  return plain === 'allow' ? { ok: true } : no(`the guard refuses an ordinary file: ${plain}`);
}
