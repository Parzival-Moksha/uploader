// The guard in front of every HTTP route and WebSocket of the engine, moved here unchanged from index.js (9 Dec) so
// a test can put a route behind the very same check (voice-settings.js): loopback Host and Origin, and the local key
// (token.js) when this Oasis has one.
import { tokenAllowed } from './token.js';

// A web page in the owner's browser could otherwise open ws://localhost:4530 and drive agents.
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]', '::1'];
export function originAllowed(origin) {
  if (!origin) return true; // node clients, curl, Claude Code hooks
  try {
    const u = new URL(origin);
    return LOOPBACK.includes(u.hostname);
  } catch {
    return false;
  }
}

// A DNS-rebinding page reaches 127.0.0.1 under its own name and sends same-origin GETs
// without an Origin header, so the Host header must be a loopback name as well.
export function hostAllowed(host) {
  if (!host) return false;
  const name = host.startsWith('[') ? host.slice(0, host.indexOf(']') + 1) : host.split(':')[0];
  return LOOPBACK.includes(name.toLowerCase());
}

/** The address a request asks for, or null when it can't be read as one. */
export function requestUrl(req) {
  try { return new URL(req.url, `http://${req.headers.host}`); } catch { return null; }
}

/**
 * One catch around every handler an open socket has now or gets later: a socket that breaks the protocol, or a message
 * that goes wrong, costs that socket or that message only. (A handler that awaits still needs its own catch.)
 */
export function guardSocket(ws, refused) {
  const emit = ws.emit;
  ws.emit = function guarded(...args) {
    try { return emit.apply(this, args); } catch (e) { refused('a socket message', e); return true; }
  };
  ws.on('error', (e) => refused('a socket', e));
}

/** A log for refused requests: one short line each, at most `most` in `everyMs`, so no caller can fill the disk. */
export function refusalLog(write, { most = 5, everyMs = 60_000, now = Date.now } = {}) {
  let since = -Infinity;
  let count = 0;
  let left = 0;
  return (where, why) => {
    if (now() - since >= everyMs) { since = now(); count = 0; }
    if (count >= most) { left++; return; }
    count++;
    const more = left ? ` (${left} more not logged)` : '';
    left = 0;
    write(`refused ${where}: ${String(why?.message || why).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').slice(0, 160)}${more}`);
  };
}

// With a local key (token.js), every request carries it, except the two that cannot: /health (the plugin asks
// whether the Oasis is up before it has a key; it says nothing private) and /hook (Claude Code's own http hooks).
export const OPEN_PATHS = new Set(['/health', '/hook']);
export function requestAllowed(req, url) {
  if (!hostAllowed(req.headers.host) || !originAllowed(req.headers.origin)) return false;
  return OPEN_PATHS.has(url?.pathname) || tokenAllowed(req, url);
}
