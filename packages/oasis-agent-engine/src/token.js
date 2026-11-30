// The local key. A package that runs agents on someone's machine must not obey whoever can reach its port:
// another user of the same computer, or a page in another browser tab on some other localhost port.
//
// scripts/oasis.mjs makes the key once (~/.oasis/token, readable by its owner only), hands it to both servers
// as OASIS_LOCAL_TOKEN and opens the village with it; the page keeps it in a cookie and sends it along.
// With OASIS_LOCAL_TOKEN unset (the workshop as it always ran) nothing is asked for: loopback Host and Origin
// stay the only checks.
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const tokenFile = () => process.env.OASIS_TOKEN_FILE || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'token');

/** The key the servers were started with; '' means no key is asked for. */
export const requiredToken = (env = process.env) => (env.OASIS_LOCAL_TOKEN || '').trim();

/** The key for a client on this machine (a script an agent runs): from its environment, else the file. */
export function clientToken(env = process.env) {
  if (env.OASIS_LOCAL_TOKEN) return env.OASIS_LOCAL_TOKEN.trim();
  try { return fs.readFileSync(tokenFile(), 'utf8').trim(); } catch { return ''; }
}

/** Headers for a request to the engine or the page server from this machine. */
/** `target`: the address this request goes to; with it, the secret goes only if that address is this machine. */
export function tokenHeaders(env = process.env, target = null) {
  const token = clientToken(env);
  // The local key, like the secrets below, only towards this machine (Merge Goat on 7429232a).
  const local = secretStaysLocal(env, target);
  const headers = token && local ? { 'x-oasis-token': token } : {};
  // Inside an agent the engine started, every script that talks to it says who is writing (origin.js): its secret
  // rides along, so tell.mjs, council.mjs, schedule.mjs, voice.mjs and agents' own scripts are stamped as theirs, not
  // "an unverified sender" (29 Nov: only say.mjs and me.mjs sent it, so the Innkeeper's, Merge Goat's and Hipster's
  // orders arrived unverified).
  // Only towards this machine: when the engine or page address the scripts use points elsewhere (a hosted Oasis), the
  // secret stays home (Merge Goat's LOW on 2ad537c1).
  if (env.OASIS_AGENT_SECRET && local) headers['x-oasis-agent-secret'] = env.OASIS_AGENT_SECRET.trim();
  return headers;
}

const LOOPBACK_HOSTS = new Set(['localhost', '[::1]', '::1']);
const isLoopback = (value) => { try { const h = new URL(value).hostname.toLowerCase(); return LOOPBACK_HOSTS.has(h) || /^127(\.\d{1,3}){3}$/.test(h); } catch { return false; } };
/**
 * The secret may go: to `target` when given (the address actually fetched; Merge Goat on 3ef7a3cd), else while every
 * engine or page address set in the environment is loopback (unset means the local default).
 */
export function secretStaysLocal(env = process.env, target = null) {
  if (target) return isLoopback(String(target));
  return [env.OASIS_ENGINE_URL, env.OASIS_PAGE_URL].every((value) => !value || isLoopback(value));
}

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The key a request carries: `Authorization: Bearer`, `x-oasis-token`, or `?token=` (WebSocket and file links). */
export function tokenOf(req, url) {
  const auth = String(req.headers?.authorization || '');
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (req.headers?.['x-oasis-token']) return String(req.headers['x-oasis-token']).trim();
  return url?.searchParams?.get('token') || '';
}

/** True when no key is required, or the request carries the right one. */
export function tokenAllowed(req, url, required = requiredToken()) {
  if (!required) return true;
  const given = tokenOf(req, url);
  return Boolean(given) && same(given, required);
}

/**
 * Headers that also say who is writing (origin.js): an agent the engine started sends the secret it was given
 * (OASIS_AGENT_SECRET); a named sender outside the engine (Anorak's scripts, Mindcraft) sends its own, from
 * ~/.oasis/senders/<name>.secret (OASIS_SENDER names it, or pass the name). Without either the engine labels the
 * message "an unverified sender".
 */
export function agentHeaders(sender = null, env = process.env, target = null) {
  const headers = { ...tokenHeaders(env, target) }; // the agent's secret, towards this machine only
  const name = sender || env.OASIS_SENDER || '';
  if (name && /^[A-Za-z][A-Za-z0-9 ._-]{0,39}$/.test(name) && secretStaysLocal(env, target)) {
    const dir = env.OASIS_SENDERS_DIR || path.join(env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'senders');
    try { headers['x-oasis-sender-secret'] = fs.readFileSync(path.join(dir, `${name}.secret`), 'utf8').trim(); } catch { /* none issued: unverified */ }
  }
  return headers;
}
