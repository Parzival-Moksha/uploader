// Keys for the any-model runtime (Pi behind an OpenAI- or Anthropic-style endpoint; Anorak, 6 Dec). The person types a
// key once, on his own Oasis page, together with the address it is for; it is kept here, on his machine, as a PAIR
// under a name he chose ("openrouter", "my lab"): { key, baseUrl }.
//
// A key only ever travels to the address it was saved with (Merge Goat's MEDIUM on 14fa0e1a: any engine caller could
// pair a stored key with its own URL and receive it). An agent uses a saved pair by its NAME and cannot name an address;
// pairing a key with an address happens only on his page (setModelKey). The key is never returned by a command, never
// logged, never in a roster, a thread or a snapshot. Named *.local.json so .gitignore's data/*.local.json keeps it out.
import fs from 'node:fs';
import path from 'node:path';
import { OASIS_ROOT } from './settings.js';

export const MODEL_KEYS_FILE = process.env.OASIS_MODEL_KEYS_FILE || path.join(OASIS_ROOT, 'data', 'agent-engine.model-keys.local.json');
export const KEY_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/;

/** An endpoint address as the Oasis keeps it: http(s), no user:pass@, no trailing slash. Throws otherwise. */
export function cleanBaseUrl(baseUrl) {
  let url;
  try { url = new URL(String(baseUrl || '')); } catch { throw new Error('the endpoint address is not a URL (e.g. http://127.0.0.1:11434/v1 or https://openrouter.ai/api/v1)'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('the endpoint address must start with http:// or https://');
  if (url.username || url.password) throw new Error('put the key in the key field, not in the address');
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function readAll(file = MODEL_KEYS_FILE) {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); return j && typeof j.keys === 'object' && j.keys ? j.keys : {}; } catch { return {}; }
}

/** Keep (or, with an empty key, remove) the key saved under a name, bound to the address it is for. The owner's page only. */
export function setModelKey(name, key, baseUrl, file = MODEL_KEYS_FILE) {
  if (typeof name !== 'string' || !KEY_NAME.test(name)) throw new Error('a key name is letters, digits, space, dot, dash or underscore (up to 40)');
  if (key != null && typeof key !== 'string') throw new Error('the key must be text');
  const keys = readAll(file);
  const k = String(key || '').trim();
  if (k) {
    if (k.length > 4096 || /[\r\n]/.test(k)) throw new Error('that does not look like a key');
    keys[name] = { key: k, baseUrl: cleanBaseUrl(baseUrl) };
  } else delete keys[name];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ keys }, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, file);
  return { name, set: Boolean(k), ...(k ? { baseUrl: keys[name].baseUrl } : {}) };
}

/** The saved pairs: [{ name, set: true, baseUrl }]. Never the keys (the address is not secret). */
export function modelKeysView(file = MODEL_KEYS_FILE) {
  const keys = readAll(file);
  return Object.keys(keys).sort().filter((n) => keys[n] && typeof keys[n] === 'object' && keys[n].key && keys[n].baseUrl).map((name) => ({ name, set: true, baseUrl: keys[name].baseUrl }));
}

/** Every stored key's value, for one use only: removing them from messages between agents (secrets.js). */
export function modelKeyValues(file = MODEL_KEYS_FILE) {
  const keys = readAll(file);
  return Object.values(keys).map((p) => (p && typeof p === 'object' && typeof p.key === 'string' ? p.key : '')).filter(Boolean);
}

/** The pair saved under a name, { key, baseUrl }, for the one place that sends it to exactly that baseUrl; null when none. */
export function modelPairFor(name, file = MODEL_KEYS_FILE) {
  if (typeof name !== 'string' || !KEY_NAME.test(name)) return null;
  const p = readAll(file)[name];
  return p && typeof p === 'object' && typeof p.key === 'string' && p.key && typeof p.baseUrl === 'string' ? { key: p.key, baseUrl: p.baseUrl } : null;
}

/**
 * Where a Pi agent may talk, from what a caller asked: with a key name, the saved pair's address (a caller's address must
 * be absent or exactly that one); without, any address and no key. Throws with the reason. Returns { baseUrl, keyName? }.
 */
export function resolveEndpointAddress({ baseUrl, keyName } = {}, file = MODEL_KEYS_FILE) {
  if (keyName == null || keyName === '') return { baseUrl: cleanBaseUrl(baseUrl) };
  const pair = modelPairFor(String(keyName), file);
  if (!pair) throw new Error(`no key is saved under "${keyName}" (save it with its address on the Oasis page, Settings > Agents)`);
  if (baseUrl != null && baseUrl !== '' && cleanBaseUrl(baseUrl) !== pair.baseUrl) throw new Error(`the key "${keyName}" is saved for ${pair.baseUrl}; only the owner's page can pair it with another address`);
  return { baseUrl: pair.baseUrl, keyName: String(keyName) };
}
