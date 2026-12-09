// Who pays for a Claude agent: the person's Claude subscription (his login) or an API key in the engine's environment
// (Anorak 6 Dec, a guest's install: his claude ran on ANTHROPIC_API_KEY in his terminal, the engine stripped the key,
// and every summon fell back to an expired login: 'OAuth session expired'). Why the key was stripped stays true: a
// person with a subscription login AND a key in his environment must never be billed by the key without knowing. So:
//   auto (default)  the key only when this child has no subscription login at all; else the subscription
//   key             the key whenever there is one (he chose it, on his own page)
//   subscription    never the key
// The key itself is never read here beyond "is there one", and never logged or shown.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OASIS_ROOT } from './settings.js';
import { clientToken } from './token.js';

export const PAYS_FILE = process.env.OASIS_CLAUDE_PAYS_FILE || path.join(OASIS_ROOT, 'data', 'agent-engine.claude-pays.local.json');
export const PAYS_CHOICES = ['auto', 'key', 'subscription'];

// The file is stamped with this machine's engine key (Merge Goat's NIT on 113f6519: the command is page-only, but any
// agent with file access could write 'key' into the file and spend his money). A choice whose stamp does not match
// counts as auto and is reported (forged), so only the engine's own write, from his page, ever makes the key pay.
// Merge Goat's LOW on 8003f7d2: every agent here can read the engine key, so the stamp makes forgery deliberate, not
// impossible; and with no engine key at all (a workshop) '' would let anyone stamp. So: no key -> a random secret of
// this machine beside the file (made on his first choice), and an empty secret makes no stamp valid.
// Named *.local.json so .gitignore's data/*.local.json keeps it out of the repository.
export const paysKeyFile = (file = PAYS_FILE) => `${file.replace(/.local.json$/, '')}.key.local.json`;
export function paysSecret(file = PAYS_FILE, { create = false } = {}) {
  const token = clientToken();
  if (token) return token;
  try { const k = String(JSON.parse(fs.readFileSync(paysKeyFile(file), 'utf8')).secret || '').trim(); if (k) return k; } catch { /* below */ }
  if (!create) return '';
  const k = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(paysKeyFile(file), JSON.stringify({ secret: k }), { mode: 0o600 });
  return k;
}
const stampOf = (choice, at, secret) => crypto.createHmac('sha256', secret).update(`claude-pays:${choice}:${at}`).digest('hex');

/** { choice, forged }: forged = a choice in the file that the engine did not write (it counts as auto). */
export function paysState(file = PAYS_FILE, secret = paysSecret(file)) {
  let raw; try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { choice: 'auto', forged: false }; }
  const choice = PAYS_CHOICES.includes(raw?.choice) ? raw.choice : 'auto';
  if (choice === 'auto') return { choice, forged: false };
  const ok = Boolean(secret) && typeof raw.stamp === 'string' && raw.stamp.length === 64 && crypto.timingSafeEqual(Buffer.from(raw.stamp), Buffer.from(stampOf(choice, String(raw.at), secret)));
  return ok ? { choice, forged: false } : { choice: 'auto', forged: true };
}

export function paysChoice(file = PAYS_FILE, secret = paysSecret(file)) { return paysState(file, secret).choice; }

export function setPaysChoice(choice, file = PAYS_FILE, secret = paysSecret(file, { create: true })) {
  if (!PAYS_CHOICES.includes(choice)) throw new Error(`choice is one of ${PAYS_CHOICES.join(', ')}`);
  if (!secret) throw new Error('no secret to stamp the choice with');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  const at = new Date().toISOString();
  fs.writeFileSync(tmp, JSON.stringify({ choice, at, stamp: stampOf(choice, at, secret) }, null, 2));
  fs.renameSync(tmp, file);
  return choice;
}

/** An API key (or a gateway token) in this environment: only whether one is there. */
export function hasApiKey(env = process.env) {
  return Boolean(String(env.ANTHROPIC_API_KEY || '').trim() || String(env.ANTHROPIC_AUTH_TOKEN || '').trim());
}

/**
 * A subscription login this child would run on: a token, or a login file in its Claude folder (an expired one counts:
 * it is his login, and he is told to sign in again or choose the key). null on a Mac without a token: the login sits in
 * the keychain, so auto keeps to the subscription there.
 */
export function hasLogin(env = process.env, platform = process.platform, home = os.homedir()) {
  if (String(env.CLAUDE_CODE_OAUTH_TOKEN || '').trim()) return true;
  const dir = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  try { if (fs.existsSync(path.join(dir, '.credentials.json'))) return true; } catch { /* below */ }
  return platform === 'darwin' ? null : false;
}

/** 'key' or 'subscription'. legacyKeep: OASIS_KEEP_API_KEY (the old switch, 0.7.7 and before) means the key. */
export function claudePayer({ choice = 'auto', key = false, login = null, legacyKeep = false } = {}) {
  if (!key) return 'subscription';
  if (legacyKeep || choice === 'key') return 'key';
  if (choice === 'subscription') return 'subscription';
  return login === false ? 'key' : 'subscription';
}

export const PAYER_LINE = {
  key: 'Claude agents run on your API key.',
  subscription: 'Claude agents run on your Claude subscription.',
};

/** Signed out or expired while a key waits unused: both ways out, in words a newcomer can act on. */
export const EXPIRED_WITH_KEY_SENTENCE = 'Your Claude login has expired. Sign in again (open a terminal, run claude, sign in when it asks), or let the Oasis use your API key: Settings > Agents > Claude runs on > API key.';
/** The key itself was refused. */
export const KEY_REFUSED_SENTENCE = 'Your API key was refused (check it where you set it), or let the Oasis use your Claude subscription: Settings > Agents > Claude runs on > Subscription.';

/** The sentence after a failed sign-in, by who paid for that process. null: the plain sign-in sentence. */
export function authSentence({ payer, key }) {
  if (payer === 'key') return KEY_REFUSED_SENTENCE;
  return key ? EXPIRED_WITH_KEY_SENTENCE : null;
}
