// This machine's voice message defaults, set through the engine (Anorak, 9 Dec: he sets the owner's defaults through the
// engine, never by editing data/oasis-settings.local.json). GET /voice-settings reads them, POST /voice-settings sets any
// of three keys and nothing else; both behind the engine's own guard (guard.js requestAllowed: a loopback Host and
// Origin, and the local key when this Oasis has one), like every other route. Written with saveSetting; every key set
// goes into the engine's log with who asked (origin.js, from the agent's or sender's secret), its old and new value. voiceDefaultsSetAt (ISO time) is stamped when
// voiceMessagesEngine or earsMessageModel changes: a browser whose own pick is older takes the machine's choice once
// (the page's machine-voice-defaults.ts), so "make local the default now" reaches a browser that once picked the cloud.
import { saveSetting, setting, SETTINGS_FILE } from './settings.js';
import { MESSAGE_MODELS } from './ears.js';

/** The keys this route takes, and what each accepts. cohereDevice 'unset' clears it (the graphics card when there is one). */
export const VOICE_SETTINGS = {
  voiceMessagesEngine: ['local', 'cloud'],
  earsMessageModel: MESSAGE_MODELS,
  cohereDevice: ['cpu', 'cuda', 'unset'],
};
const STAMPED = ['voiceMessagesEngine', 'earsMessageModel'];

/** The three keys as this machine has them (null: not set), and when the defaults were last set. */
export function readVoiceSettings({ env = process.env, file = SETTINGS_FILE } = {}) {
  const get = (k) => setting(k, { env, file }) || null;
  return {
    voiceMessagesEngine: get('voiceMessagesEngine'),
    earsMessageModel: get('earsMessageModel'),
    cohereDevice: get('cohereDevice'),
    voiceDefaultsSetAt: get('voiceDefaultsSetAt'),
  };
}

/**
 * Sets what the body names, all or nothing: an unknown key or a value not offered refuses the whole body.
 * -> { code, body } for the route: 200 with the settings as they now are, or 400 with why.
 */
export function writeVoiceSettings(input, { file = SETTINGS_FILE, env = process.env, now = () => new Date(), log = null, who = 'an unverified sender' } = {}) {
  let body = input;
  if (typeof input === 'string') {
    try { body = JSON.parse(input || '{}'); } catch { return { code: 400, body: { ok: false, error: 'the body is not JSON' } }; }
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { code: 400, body: { ok: false, error: 'the body is a JSON object' } };
  const keys = Object.keys(body);
  if (!keys.length) return { code: 400, body: { ok: false, error: `nothing to set: name one of ${Object.keys(VOICE_SETTINGS).join(', ')}` } };
  for (const k of keys) {
    if (!Object.hasOwn(VOICE_SETTINGS, k)) return { code: 400, body: { ok: false, error: `${k} is not a voice setting this route takes (${Object.keys(VOICE_SETTINGS).join(', ')})` } };
    if (typeof body[k] !== 'string' || !VOICE_SETTINGS[k].includes(body[k])) return { code: 400, body: { ok: false, error: `${k} takes ${VOICE_SETTINGS[k].join(' | ')}` } };
  }
  const before = readVoiceSettings({ env: {}, file });
  let stamp = false;
  for (const k of keys) {
    const value = k === 'cohereDevice' && body[k] === 'unset' ? null : body[k];
    if (STAMPED.includes(k) && before[k] !== value) stamp = true;
    saveSetting(k, value, file);
  }
  if (stamp) saveSetting('voiceDefaultsSetAt', now().toISOString(), file);
  const after = readVoiceSettings({ env, file });
  for (const k of keys) log?.(`voice settings: ${k} ${before[k] ?? '(unset)'} -> ${after[k] ?? '(unset)'} (asked by ${who})`);
  if (stamp) log?.(`voice settings: voiceDefaultsSetAt ${before.voiceDefaultsSetAt ?? '(unset)'} -> ${after.voiceDefaultsSetAt} (asked by ${who})`);
  return { code: 200, body: { ok: true, ...after } };
}

function readBody(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * The route, for a request the guard already let in (index.js puts every request through guard.js requestAllowed first).
 * GET -> 200 { ok, voiceMessagesEngine, earsMessageModel, cohereDevice, voiceDefaultsSetAt }; POST { key: value, ... }
 * -> 200 the same after writing, or 400 { ok: false, error } naming the bad key or value, with nothing written.
 * Answers true when it handled the request.
 */
export async function handleVoiceSettings(req, res, { who = 'an unverified sender', log = null, file = SETTINGS_FILE, env = process.env, now } = {}) {
  const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); return true; };
  if (req.method === 'GET') return send(200, { ok: true, ...readVoiceSettings({ env, file }) });
  if (req.method !== 'POST') return send(405, { ok: false, error: 'GET or POST' });
  let text;
  try { text = await readBody(req); } catch (e) { return send(400, { ok: false, error: e.message }); }
  const r = writeVoiceSettings(text, { file, env, log, who, ...(now ? { now } : {}) });
  return send(r.code, r.body);
}
