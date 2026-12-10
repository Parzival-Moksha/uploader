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

// With a local key (token.js), every request carries it, except the two that cannot: /health (the plugin asks
// whether the Oasis is up before it has a key; it says nothing private) and /hook (Claude Code's own http hooks).
export const OPEN_PATHS = new Set(['/health', '/hook']);
export function requestAllowed(req, url) {
  if (!hostAllowed(req.headers.host) || !originAllowed(req.headers.origin)) return false;
  return OPEN_PATHS.has(url?.pathname) || tokenAllowed(req, url);
}
