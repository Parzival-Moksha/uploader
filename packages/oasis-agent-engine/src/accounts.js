// Claude accounts: which subscription each agent's `claude` runs on, and moving on when one runs out.
// The mission: account-failover (the limit signals as found, the plan).
//
// The accounts file, outside git (data/claude-accounts.local.json; scripts/add-account.mjs writes it):
//   { "accounts": [ { "id": "yahoo", "label": "Yahoo (Max)", "token": "<claude setup-token>", "priority": 2,
//                     "email": "…", "plan": "Claude Max" } ] }
// or, instead of a token, "configDir": a Claude folder of its own where that account is fully logged in (`claude` with
// CLAUDE_CONFIG_DIR=<folder>, then /login): a full login, which is what Claude in Chrome needs (a token session has no
// Chrome tools; 20 Nov). Its sessions' history is shared with the main folder: <configDir>/projects is a link to the
// main projects folder (made by the engine when the folder has none), so an agent can move between accounts and resume.
// Plus the CLI's own login, the account with no token (id "cli"). When the CLI login's email is one of the token
// accounts, they are one account (one quota) and only the token account is offered.
// The token never leaves this module except into a child's environment (CLAUDE_CODE_OAUTH_TOKEN, which the CLI
// keeps out of the agent's own shell). Snapshots, logs, the WebSocket and the page only ever see id, label, email.
//
// What the engine learns, kept in data/claude-accounts.state.local.json (no tokens): each account's windows from its
// own rate_limit_events ({ five_hour | seven_day | …: utilization, resetsAt, status }), and when it is exhausted
// until. A usage limit closes the login. A credit refusal closes only that model family on it.
//
// Choosing (choose()): an agent's pin, else (Claude in Chrome on) the CLI login, the one full login where Chrome tools
// exist, else the village default, else `auto`. Auto spreads the village so every account drains towards its own
// reset instead of one emptying first (19 Nov: 21 agents landed on one account and emptied it in ten minutes):
//   - an agent keeps its account while its prompt cache is warm (a move restarts its process on another account and
//     re-reads its whole context there), so it moves only when it was idle CACHE_COLD_MS, or its account is projected
//     to run dry before its reset while another has room (at most every MOVE_GAP_MS);
//   - a fresh choice goes to the account with the most room per agent: what is left of its week over the time to its
//     reset (tokens left at a reset are lost, so the week that ends first gets more), divided by the agents active on
//     it; an account near its 5-hour limit counts a quarter. Ties: priority, the order in the file, the CLI login last.
// pace(): the week used against the week gone, and the day it runs dry at the last 6 hours' rate (samples kept in the
// state file), for /health and the builders' pace. Pure enough to unit-test with a fake clock
// (src/lib/__tests__/agent-engine-accounts.test.ts).
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolveClaude } from './claude.js';
import { shellArg } from './shell-arg.js';
import { browserLine } from './browsers.js';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLI = 'cli';
/** api_error kinds that mean the account (or its model line) is out of usage: failover. Nothing else is. */
export const MODEL_LIMIT = 'model_requires_usage_credits';
export const LIMIT_KINDS = new Set(['usage_limit_reached', MODEL_LIMIT]);
// Alias, full Claude id and context suffix all spend the same family. Ignore synthetic error placeholders.
export function modelFamily(model) {
  const id = typeof model === 'string' && model.trim().toLowerCase().replace(/\[[a-z0-9]+\]$/, '');
  if (!id || !/^[a-z][a-z0-9.-]{0,79}$/.test(id)) return null;
  return id.match(/(?:^|-)(opus|sonnet|haiku|fable)(?:-|$)/)?.[1] || id;
}
/** A refusal that did not say when it resets: try the account again after this long (a refused try costs nothing). */
export const UNKNOWN_RESET_MS = 60 * 60_000;
/** The script that adds an account, where this Oasis is installed (Settings shows it in its command). */
const ADD_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'add-account.mjs').split(path.sep).join('/');
/** Reset times a few seconds early in the clock of the API: wait a little past them. */
const RESET_GRACE_MS = 30_000;
/** How often a Claude folder's own login (its .claude.json) is read again. */
const FOLDER_READ_MS = 60_000;
export const WEEK_MS = 7 * 86_400_000;
/** The prompt cache lives an hour at most: an agent idle this long loses nothing by moving to another account. */
export const CACHE_COLD_MS = 60 * 60_000;
/** A warm agent is moved off an account running ahead of its reset at most this often. */
export const MOVE_GAP_MS = 3 * 60 * 60_000;
/** The rate a dry date is projected at: the last this long. */
export const PACE_SPAN_MS = 6 * 60 * 60_000;
const SAMPLE_EVERY_MS = 5 * 60_000;
const SAMPLES_KEEP_MS = 24 * 60 * 60_000;

const toMs = (t) => (typeof t !== 'number' || !Number.isFinite(t) ? null : t < 1e12 ? t * 1000 : t);
const clean = (s, max = 80) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

/** The accounts file's entries, checked: [{id, label, token, priority, email, plan}]. */
export function parseAccounts(data) {
  const out = [];
  const seen = new Set();
  for (const a of Array.isArray(data?.accounts) ? data.accounts : []) {
    const id = clean(a?.id, 40).toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    const token = typeof a?.token === 'string' ? a.token.trim() : '';
    const configDir = typeof a?.configDir === 'string' && path.isAbsolute(a.configDir.trim()) ? a.configDir.trim() : '';
    if (!id || id === CLI || seen.has(id) || (!token && !configDir)) continue;
    seen.add(id);
    out.push({ id, label: clean(a.label) || id, token: token || null, configDir: configDir || null, priority: Number.isFinite(Number(a.priority)) ? Number(a.priority) : 100, email: clean(a.email, 200) || null, plan: clean(a.plan, 60) || null });
  }
  return out;
}

/**
 * The plan word from `claude auth status` (the runtime trial, 6 Dec; Animator: the panel said "Claude Ultra", the owner
 * pays for Max). An agent's initialize names the plan its own way; auth status says what the login is subscribed to
 * (subscriptionType "max", planTier "max_20x" -> "Claude Max 20x"). null when it says nothing usable.
 */
export function planWordFromAuth(status) {
  const type = String(status?.subscriptionType || '').trim().toLowerCase();
  if (!type || !/^[a-z0-9_-]{1,24}$/.test(type)) return null;
  const word = type.charAt(0).toUpperCase() + type.slice(1);
  const tier = String(status?.planTier || '').trim().toLowerCase();
  const times = tier.startsWith(`${type}_`) ? tier.slice(type.length + 1) : '';
  return `Claude ${word}${/^[0-9]{1,3}x$/.test(times) ? ` ${times}` : ''}`;
}

/** Runs `claude auth status` (no model call, a second or two) -> its JSON, or null. The engine hands it to Accounts. */
export function readAuthStatus(env = process.env) {
  return new Promise((resolve) => {
    let c;
    try { c = resolveClaude(); } catch { return resolve(null); }
    execFile(c.command, [...c.prefixArgs, 'auth', 'status'], { env, windowsHide: true, timeout: 20000 }, (err, out) => {
      if (err && !out) return resolve(null);
      try { resolve(JSON.parse(String(out))); } catch { resolve(null); }
    });
  });
}

/** How long a signed-out account waits before one turn tries it again. */
export const SIGNED_OUT_RETRY_MS = Number(process.env.OASIS_SIGNED_OUT_RETRY_MS || 30 * 60_000);
/** The one thing to do for an expired sign-in of this account. */
export function signInFix(a) {
  if (a.id === CLI) return 'open a terminal, run claude, type /login and sign in to that account';
  if (a.configDir) return `open a terminal, set CLAUDE_CONFIG_DIR=${a.configDir}, run claude, type /login and sign in to ${a.email || a.label}`;
  return `make a new token for ${a.email || a.label} (in a terminal: claude setup-token) and put it in the Oasis's Accounts settings`;
}

export class Accounts {
  /**
   * @param {{ file: string|null, stateFile?: string|null, cliLoginFile?: string, now?: () => number, log?: (...a: any[]) => void, onChange?: () => void }} o
   */
  constructor(o) {
    this.file = o.file || null;
    this.stateFile = o.stateFile || null;
    this.now = o.now || Date.now;
    this.readAuth = o.readAuth || null; // readAuthStatus in the engine; a test's own answer; none: initialize's word
    this.log = o.log || (() => {});
    this.onChange = o.onChange || (() => {});
    this.mtime = null;
    this.tokens = [];
    this.cliInfo = { email: null, plan: null };
    this.cliLoginFile = o.cliLoginFile || path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), '.claude.json');
    /** id -> { email, plan }: who each account's login really is (its folder's .claude.json, its agents' initialize). */
    this.logins = {};
    this.foldersReadAt = null;
    const state = (this.stateFile && readJson(this.stateFile)) || {};
    /** id -> { windows, exhaustedUntil, why, modelsOut?: { family: until } } */
    this.state = state.accounts && typeof state.accounts === 'object' ? state.accounts : {};
    // Figures saved before the engine read `unifiedWindows` came from the event's top-level field, which is not a
    // window's usage (it froze Yahoo at "99%" on 19 Nov while claude.ai said 66%). Unknown until the next event.
    let migrated = false;
    for (const s of Object.values(this.state)) {
      // Old credit marks lost the family. They cannot establish a login-wide outage.
      if (s?.kind === MODEL_LIMIT) {
        s.kind = s.why = s.exhaustedUntil = null;
        migrated = true;
      }
      for (const [name, w] of Object.entries(s?.windows || {})) if (w && w.source !== 'unified') s.windows[name] = { ...w, utilization: null, source: 'status-only' };
    }
    this.villageDefault = typeof state.villageDefault === 'string' ? state.villageDefault : 'auto';
    if (state.cli && typeof state.cli === 'object') this.cliInfo = { email: state.cli.email || null, plan: state.cli.plan || null };
    this.reload();
    if (this.state[CLI]?.modelsOut) this.all(); // bind saved limits before restoring any waiting turns
    if (migrated) this.saveState();
  }

  /** Re-read the accounts file when it changed (an add-account run while the engine is up). */
  reload() {
    if (!this.file) return false;
    let mtime = null;
    try { mtime = fs.statSync(this.file).mtimeMs; } catch { mtime = null; }
    if (mtime === this.mtime) return false;
    this.mtime = mtime;
    const before = this.tokens.map((a) => a.id).join(',');
    this.tokens = mtime === null ? [] : parseAccounts(readJson(this.file));
    this.foldersReadAt = null;
    const after = this.tokens.map((a) => a.id).join(',');
    if (before !== after) this.log(`accounts: ${this.tokens.length ? this.tokens.map((a) => a.label).join(', ') : 'none in the file'} + the CLI login`);
    return true;
  }

  saveState() {
    if (!this.stateFile) return;
    try { writeJson(this.stateFile, { villageDefault: this.villageDefault, cli: this.cliInfo, accounts: this.state, updatedAt: new Date(this.now()).toISOString() }); } catch (e) { this.log(`accounts: saving state failed (${e.message})`); }
  }

  // A parked model may never get another initialize. Observe the same CLI profile as signin.js
  // without calling noteAccount (which can start auth status). bindStates handles the change.
  readCliLogin(now) {
    if (!Object.keys(this.state[CLI]?.modelsOut || {}).length) return;
    let stamp;
    try { stamp = fs.statSync(this.cliLoginFile, { bigint: true }).mtimeNs; } catch { return; }
    // Avoid parsing on every lookup, but recheck even a replacement with a preserved timestamp.
    if (stamp === this.cliLoginStamp && now - this.cliLoginReadAt < 15_000) return;
    this.cliLoginStamp = stamp;
    this.cliLoginReadAt = now;
    const email = readJson(this.cliLoginFile)?.oauthAccount?.emailAddress;
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(email)) return;
    if (loginTag(email) === loginTag(this.cliInfo.email)) return;
    this.cliInfo = { email, plan: null };
    if (this.foldersReadAt !== null) this.onChange();
  }

  /**
   * Who each Claude folder is really signed in to: <configDir>/.claude.json oauthAccount.emailAddress (that field only),
   * read at most once a minute (Anorakdev, 21 Dec: the Yahoo folder had been signed in to the main Gmail account, and
   * Plan limits showed two bars for one quota while the engine spread turns over "two" accounts).
   */
  readFolderLogins(now = this.now()) {
    this.readCliLogin(now);
    if (this.foldersReadAt !== null && now - this.foldersReadAt < FOLDER_READ_MS) return;
    this.foldersReadAt = now;
    for (const a of this.tokens) {
      if (!a.configDir) continue;
      const email = readJson(path.join(a.configDir, '.claude.json'))?.oauthAccount?.emailAddress;
      if (typeof email !== 'string' || !email.includes('@')) continue;
      const was = this.logins[a.id];
      if (was?.email === email) continue;
      this.logins[a.id] = { email, plan: was?.plan || null };
      if (a.email && a.email.toLowerCase() !== email.toLowerCase()) this.log(`accounts: ${a.label}'s folder is signed in to another account than the one the accounts file names`);
    }
  }

  /**
   * Every account, CLI login last, as the engine uses them: [{id, label, token|null, priority, email, plan, declaredEmail}].
   * email: who it is really signed in to when that is known, else what the accounts file says (declaredEmail).
   */
  all() {
    this.reload();
    this.readFolderLogins();
    const cli = { id: CLI, label: 'CLI login', token: null, priority: 1000, email: this.cliInfo.email, plan: this.cliInfo.plan, declaredEmail: null };
    const own = this.tokens.map((a) => {
      const seen = this.logins[a.id];
      return { ...a, email: seen?.email || a.email, plan: (seen?.email && seen.plan) || a.plan, declaredEmail: a.email };
    });
    const list = [...own, cli];
    this.bindStates(list);
    return list;
  }

  /**
   * An account's figures, history and out marker belong to the login they were taken under (Merge Kid's hold 4292,
   * 21 Dec: the Yahoo folder, signed in to Gmail, kept Gmail's 63% / 91% and its out marker after it was signed in to
   * Yahoo again, and was left out of the choice). A state taken under another login than the one seen now starts
   * fresh; so does one saved before a restart when the folder was signed in again while the engine was off. A state
   * saved before this rule (no tag) is taken as the login seen first.
   */
  bindStates(list) {
    let changed = false;
    for (const a of list) {
      const s = this.state[a.id];
      const tag = loginTag(a.email);
      if (!s || !tag || s.login === tag) continue;
      if (s.login) {
        this.state[a.id] = { windows: {}, exhaustedUntil: null, why: null, login: tag };
        this.log(`accounts: ${a.label} is signed in to another account than before: its figures and out marker start fresh`);
      } else s.login = tag;
      changed = true;
    }
    if (changed) this.saveState();
  }

  /** The email an account's login is known by now (no file or folder read), or null. */
  knownEmail(id) {
    if (id === CLI) return this.cliInfo.email || null;
    return this.logins[id]?.email || this.tokens.find((a) => a.id === id)?.email || null;
  }

  /**
   * Accounts signed in to the same email are one quota, offered once. The one offered: an account signed in to the
   * account it was added for, first in the file; else the CLI login; else the first of those signed in to another
   * account than theirs (wrongLogin). -> the id offered instead of `id`, or null (`id` is offered itself, or alone).
   */
  aliasOf(id) {
    const list = this.all();
    const email = list.find((a) => a.id === id)?.email?.toLowerCase();
    if (!email) return null;
    const rank = (a) => (a.id === CLI ? 1 : this.wrongLogin(a) ? 2 : 0);
    const group = list.map((a, i) => ({ a, i })).filter(({ a }) => a.email && a.email.toLowerCase() === email);
    group.sort((x, y) => rank(x.a) - rank(y.a) || x.i - y.i);
    return group[0].a.id === id ? null : group[0].a.id;
  }

  /** Ids that share one quota with `id`: itself and every account signed in to the same email. */
  sameQuota(id) {
    const list = this.all();
    const email = list.find((a) => a.id === id)?.email?.toLowerCase();
    if (!email) return [id];
    return [id, ...list.filter((a) => a.id !== id && a.email && a.email.toLowerCase() === email).map((a) => a.id)];
  }

  /**
   * Its login was seen and is not the one the accounts file names for it (or the file names none): a folder signed in
   * to whatever account the browser had open. A token added on purpose for the CLI's own email names that email.
   */
  wrongLogin(a) {
    if (!a || a.id === CLI) return false;
    const seen = this.logins[a.id]?.email;
    return Boolean(seen) && !(a.declaredEmail && a.declaredEmail.toLowerCase() === seen.toLowerCase());
  }

  /** A wrong login that is the same account as another one here: the id of that one (the CLI login included), or null. */
  duplicateOf(id) {
    const a = this.all().find((x) => x.id === id);
    return this.wrongLogin(a) ? this.aliasOf(id) : null;
  }

  get(id) {
    return this.all().find((a) => a.id === id) || null;
  }

  /** Who a login is, learnt from an agent's free initialize (account.email, subscriptionType): the CLI's or any other. */
  noteAccount(id, account) {
    if (!id || !account?.email) return;
    if (id !== CLI) {
      if (!this.tokens.some((a) => a.id === id)) return;
      const plan = account.subscriptionType || null;
      const was = this.logins[id];
      if (was?.email === account.email && was?.plan === plan) return;
      this.logins[id] = { email: account.email, plan };
      if (was?.email !== account.email) this.onChange();
      return;
    }
    // The plan as `claude auth status` says it, once per login per engine run (planWordFromAuth); initialize's own
    // word only until that answers, or when it cannot.
    const authPlan = this.authPlan?.email === account.email ? this.authPlan.plan : null;
    const plan = authPlan || account.subscriptionType || null;
    if (this.readAuth && this.authPlan?.email !== account.email && !this.authAsking) {
      this.authAsking = true;
      this.readAuth().then((st) => {
        this.authAsking = false;
        // Asked once per login: an answer for another email, or none, is kept too (initialize's word stays).
        const word = st && st.email === account.email ? planWordFromAuth(st) : null;
        this.authPlan = { email: account.email, plan: word };
        if (word && this.cliInfo.email === account.email && this.cliInfo.plan !== word) {
          this.cliInfo = { email: account.email, plan: word };
          this.saveState();
          this.onChange();
        }
      }, () => { this.authAsking = false; });
    }
    if (this.cliInfo.email === account.email && this.cliInfo.plan === plan) return;
    this.cliInfo = { email: account.email, plan };
    this.saveState();
    this.onChange();
  }

  stateOf(id) {
    return this.state[id] || (this.state[id] = { windows: {}, exhaustedUntil: null, why: null, login: loginTag(this.knownEmail(id)) });
  }

/**
   * A turn on this account failed as not signed in (Anorak 6 Dec 19:08: the Gmail login had expired, the engine kept
   * choosing it, eight agents failed one by one for an hour). Marked here, so choose() skips it and /health says it
   * (the fuel watcher tells him once). It is tried again by one turn every SIGNED_OUT_RETRY_MS, which clears it when
   * he has signed in again; a failure keeps the first time (no second alarm).
   */
  markSignedOut(id, text = 'authentication_failed', now = this.now()) {
    if (!id || !this.get(id)) return;
    const s = this.stateOf(id);
    const first = !s.signedOut;
    s.signedOut = { at: s.signedOut?.at || now, retryAt: now + SIGNED_OUT_RETRY_MS, text: String(text).slice(0, 200) };
    if (first) this.log(`accounts: ${this.get(id)?.label || id} is not signed in (${s.signedOut.text}): not chosen until it is again`);
    this.saveState();
    this.onChange();
  }

  /** A turn on it ended without a sign-in failure: it is signed in. */
  signedIn(id) {
    const s = id ? this.state[id] : null;
    if (!s?.signedOut) return;
    delete s.signedOut;
    this.log(`accounts: ${this.get(id)?.label || id} is signed in again`);
    this.saveState();
    this.onChange();
  }

  /** Signed out and not yet due for its retry turn. */
  isSignedOut(id, now = this.now()) {
    const so = this.state[id]?.signedOut;
    return Boolean(so && (so.retryAt || 0) > now);
  }

  // Each shared login must clear BOTH clocks before this model can use it again.
  backAt(id, model = null) {
    // A handover summary starts its configured models together on a single login.
    if (Array.isArray(model)) return Math.max(...model.map(m => this.backAt(id, m)), this.backAt(id));
    const family = modelFamily(model);
    return Math.max(...this.sameQuota(id).map((x) => {
      const s = this.state[x];
      return Math.max(s?.exhaustedUntil || 0, family ? Number(s?.modelsOut?.[family]) || 0 : 0);
    }));
  }

  isExhausted(id, now = this.now(), model = null) {
    return this.backAt(id, model) > now;
  }

  /**
   * A rate_limit_event on this account. Each window's usage comes from `unifiedWindows` (CLI 2.1.323:
   * { five_hour | seven_day | seven_day_overage_included: { utilization 0-1, resetsAt (s), status } }), the only place
   * the CLI puts every window's figure. The top-level fields describe "the currently limiting window" and usually
   * carry no utilization at all: from them only that window's status and reset are kept, never a number, and a
   * figure the event did not send is never carried over. Unknown stays unknown.
   */
  record(id, info, now = this.now()) {
    if (!id || !info) return;
    const unified = info.unifiedWindows && typeof info.unifiedWindows === 'object' ? info.unifiedWindows : null;
    for (const x of this.sameQuota(id)) {
      const s = this.stateOf(x);
      if (unified) {
        for (const [name, w] of Object.entries(unified)) {
          if (!w || typeof w !== 'object') continue;
          s.windows[name] = { utilization: typeof w.utilization === 'number' ? w.utilization : null, resetsAt: toMs(w.resetsAt), status: w.status || null, at: now, source: 'unified' };
          if (name === 'seven_day' && typeof w.utilization === 'number') this.sample(s, w.utilization, toMs(w.resetsAt), now);
        }
      }
      const type = typeof info.rateLimitType === 'string' ? info.rateLimitType : null;
      if (type && !(unified && unified[type])) {
        const prev = s.windows[type];
        // The limiting window, said without a figure: its status and reset only; a figure stays only while it is fresh.
        const fresh = prev?.source === 'unified' && now - (prev.at || 0) < 10 * 60_000;
        s.windows[type] = { utilization: fresh ? prev.utilization : null, resetsAt: toMs(info.resetsAt) ?? prev?.resetsAt ?? null, status: info.status || null, at: now, source: fresh ? 'unified' : 'status-only' };
      }
    }
    this.saveState();
    this.onChange();
  }

  /** One sample of the weekly figure (pace()): one per SAMPLE_EVERY_MS, a day of them, only of the current week. */
  sample(s, u, resetsAt, now) {
    const list = (Array.isArray(s.history) ? s.history : []).filter((x) => x.r === resetsAt && now - x.at < SAMPLES_KEEP_MS);
    const last = list[list.length - 1];
    if (last && now - last.at < SAMPLE_EVERY_MS) list[list.length - 1] = { at: last.at, u: Math.max(last.u, u), r: resetsAt };
    else list.push({ at: now, u, r: resetsAt });
    s.history = list;
  }

  /**
   * The week of an account against the clock: { used, elapsed (0-1), resetsAt, perHour (of the week, at the last 6 h's
   * rate), dryAt, dryBeforeReset, ahead, at } or null when its week is unknown. used null: no figure yet.
   */
  pace(id, now = this.now()) {
    const s = this.state[this.aliasOf(id) || id];
    const w = s?.windows?.seven_day;
    if (!w?.resetsAt) return null;
    const elapsed = Math.min(1, Math.max(0, (now - (w.resetsAt - WEEK_MS)) / WEEK_MS));
    const used = typeof w.utilization === 'number' ? w.utilization : null;
    const list = (Array.isArray(s.history) ? s.history : []).filter((x) => x.r === w.resetsAt);
    let perMs = null;
    if (used !== null && list.length) {
      // From the last sample at least 6 h old (the average over the whole 6 h, idle hours included), else the oldest.
      const older = list.filter((x) => x.at <= now - PACE_SPAN_MS);
      const base = older.length ? older[older.length - 1] : list[0];
      if (now - base.at >= 30 * 60_000) perMs = Math.max(0, (used - base.u) / (now - base.at));
    }
    const dryAt = used !== null && perMs ? Math.round(now + (1 - used) / perMs) : null;
    return {
      used, elapsed, resetsAt: w.resetsAt, at: w.at,
      perHour: perMs === null ? null : perMs * 3_600_000,
      dryAt, dryBeforeReset: dryAt !== null && dryAt < w.resetsAt,
      ahead: used !== null && used > elapsed,
    };
  }

  /** Room per hour an account has left this week (fraction of its week), for spreading; unknown counts as on pace. */
  roomPerHour(id, now = this.now()) {
    const p = this.pace(id, now);
    const left = p?.resetsAt ? Math.max(1, (p.resetsAt - now) / 3_600_000) : WEEK_MS / 2 / 3_600_000;
    // Unknown: as if on pace, at half weight, so known room wins and an unknown account is still tried (one turn tells).
    const unused = p && p.used !== null ? Math.max(0, 1 - p.used) : (p ? Math.max(0.05, 1 - p.elapsed) : 0.5) / 2;
    const five = this.state[this.aliasOf(id) || id]?.windows?.five_hour;
    const nearFive = typeof five?.utilization === 'number' && five.utilization >= 0.85 && (five.resetsAt || 0) > now;
    return (unused / left) * (nearFive ? 0.25 : 1);
  }

  /**
   * A turn on this account was refused for usage: out until `resetsAt` (ms or s), or for UNKNOWN_RESET_MS when the
   * refusal did not say. -> the time it is out until.
   */
  exhaust(id, { resetsAt = null, window = null, kind = 'usage_limit_reached', model } = {}, now = this.now()) {
    const until = (toMs(resetsAt) || now + UNKNOWN_RESET_MS) + RESET_GRACE_MS;
    const family = kind === MODEL_LIMIT ? modelFamily(model) || 'default' : null;
    if (family && !toMs(resetsAt) && this.sameQuota(id).some(x => this.state[x]?.modelsOut?.[family] > now)) return this.backAt(id, family);
    for (const x of this.sameQuota(id)) {
      const s = this.stateOf(x);
      if (family) {
        s.modelsOut ||= {};
        s.modelsOut[family] = Math.max(Number(s.modelsOut[family]) || 0, until);
        continue;
      }
      s.exhaustedUntil = Math.max(s.exhaustedUntil || 0, until);
      s.kind = kind;
      s.why = `${window || 'usage'} limit`;
    }
    const label = this.get(id)?.label || id;
    this.log(`accounts: ${family ? `${family} on ${label}` : `${label} (${this.stateOf(id).why})`} is out until ${day(until)}`);
    this.saveState();
    this.onChange();
    return until;
  }

  /**
   * A check turn on this account was taken (probe.js): it is not out after all, whatever reset time it was given
   * (the owner upgraded the plan, bought extra usage, or the limit lifted early). -> true when it was marked out.
   */
  revive(id, now = this.now()) {
    const was = this.isExhausted(id, now);
    for (const x of this.sameQuota(id)) {
      const s = this.stateOf(x);
      s.exhaustedUntil = null;
      s.kind = null;
      s.why = null;
    }
    if (was) {
      this.log(`accounts: ${this.get(id)?.label || id} takes turns again (checked before its reset)`);
      this.saveState();
      this.onChange();
    }
    return was;
  }

  /** Accounts marked out that a check turn could bring back: [{id, token}] (an alias once; a model line waits its time). */
  outToCheck(now = this.now()) {
    return this.all()
      .filter((a) => !this.aliasOf(a.id) && this.isExhausted(a.id, now))
      .filter((a) => this.sameQuota(a.id).every(x => !(this.state[x]?.modelsOut?.haiku > now)))
      .map((a) => ({ id: a.id, token: a.token, env: this.envFor(a.id) }));
  }

  /** Whether a Chrome is connected to this account (browsers.js): { count, at } or { count: null, reason, at }. */
  setBrowsers(id, state) {
    this.browsers = this.browsers || {};
    this.browsers[this.aliasOf(id) || id] = state;
    this.onChange();
  }

  browsersOf(id) {
    return (this.browsers || {})[this.aliasOf(id) || id] || null;
  }

  /** When this account's figures were last read (the newest window's reading, ms), or null. */
  readAt(id) {
    const w = this.state[this.aliasOf(id) || id]?.windows || {};
    const times = Object.values(w).map((x) => x?.at || 0).filter(Boolean);
    return times.length ? Math.max(...times) : null;
  }

  /** Accounts that take turns but whose figures are older than `maxAgeMs` (or were never read): [{ id, token }]. */
  staleAccounts(maxAgeMs, now = this.now()) {
    return this.available(now, 'haiku').filter((a) => now - (this.readAt(a.id) || 0) >= maxAgeMs).map((a) => ({ id: a.id, token: a.token, env: this.envFor(a.id) }));
  }

  /** Omitted model means a default-model turn. Pass null for a login-wide check. */
  available(now = this.now(), model = 'default') {
    return this.all().filter((a) => !this.aliasOf(a.id) && !this.isExhausted(a.id, now, model) && !this.isSignedOut(a.id, now));
  }

  allExhausted(now = this.now(), model = 'default') {
    return this.available(now, model).length === 0;
  }

  /** When the first exhausted account comes back (ms), or null. */
  firstReset(now = this.now(), model = null) {
    const times = this.all().map((a) => this.backAt(a.id, model)).filter((t) => t > now);
    return times.length ? Math.min(...times) : null;
  }

  /** The weekly reset an account is known to have, for `auto` (earliest first). */
  weeklyReset(id) {
    const w = this.state[id]?.windows || {};
    return w.seven_day?.resetsAt || w.seven_day_opus?.resetsAt || null;
  }

  /** Leave an account when its 5-hour window or its week is this full; take it again only below the second figure. */
  static ROOM = { fiveLeave: 0.9, fiveEnter: 0.8, weekLeave: 0.98, weekEnter: 0.95 };

  /** Whether an account has room now (a figure not known counts as room; a reset already past clears it). */
  hasRoom(id, now = this.now(), staying = false, model = null) {
    if (this.isExhausted(id, now, model)) return false;
    const w = this.state[this.aliasOf(id) || id]?.windows || {};
    const R = Accounts.ROOM;
    const over = (win, leave, enter) => {
      const x = w[win];
      if (!x || typeof x.utilization !== 'number' || (x.resetsAt && x.resetsAt <= now)) return false;
      return x.utilization >= (staying ? leave : enter);
    };
    return !over('five_hour', R.fiveLeave, R.fiveEnter) && !over('seven_day', R.weekLeave, R.weekEnter);
  }

  /** The order auto spends accounts in: the week that resets soonest first (its tokens are lost at the reset). */
  spendOrder(list, now = this.now()) {
    return [...list].sort((a, b) => (this.weeklyReset(a.id) ?? Infinity) - (this.weeklyReset(b.id) ?? Infinity) || a.priority - b.priority);
  }

  /**
   * The account a turn of this agent should run on: { id, label, why? } or null when every account is out.
   * A pin, then the village default, else auto: the account whose week resets soonest, as long as it has room (its
   * 5-hour window not nearly full, its week not used up); then the next. An agent on a later account comes back as soon
   * as the first has room again. Claude in Chrome agents follow the same order among full logins (the CLI's own, or
   * an account with a Claude folder of its own), and go to a token account only when no full login is left; among the
   * full logins, those with a Chrome connected come first (browsers.js), ahead of the village default too (27 Nov: the
   * village default sent every Chrome agent to the login without the extension, and his phone said so).
   * (The owner, 24 Nov: "push toward using the account that resets next... so we never leave tokens on the table".)
   */
  choose(opts = {}, now = this.now()) {
    const r = this.chooseAmong(opts, now);
    // A signed-out account due for its retry is given to ONE turn: its retry time moves on as soon as it is picked
    // (Merge Goat's NIT on 7355138d), and a failure of that turn marks it again.
    const so = r ? this.state[r.id]?.signedOut : null;
    if (so && (so.retryAt || 0) <= now) { so.retryAt = now + SIGNED_OUT_RETRY_MS; this.saveState(); }
    return r;
  }

  chooseAmong({ pin = null, current = null, chrome = false, model = 'default' } = {}, now = this.now()) {
    const ok = this.available(now, model);
    if (!ok.length) return null;
    const resolve = (id) => (id && id !== 'auto' ? ok.find((a) => a.id === id || a.id === this.aliasOf(id)) : null);
    const pinned = resolve(pin);
    if (pinned) return { id: pinned.id, label: pinned.label };
    const canon = (id) => this.aliasOf(id) || id;
    // Chrome: full logins only while there is one. The CLI login itself, never its token, even when one quota with one.
    let pool = ok;
    if (chrome) {
      const full = [...ok.filter((a) => a.configDir), ...(!this.isExhausted(CLI, now, model) && !this.isSignedOut(CLI, now) ? [this.get(CLI)] : [])];
      if (full.length) pool = full.filter((a, i) => full.findIndex((b) => b.id === a.id) === i);
      // Those with a Chrome connected, when any has one: the others cannot drive a browser at all.
      const withBrowser = pool.filter((a) => (this.browsersOf(a.id)?.count || 0) > 0);
      if (withBrowser.length) pool = withBrowser;
    }
    const byDefault = resolve(this.villageDefault);
    if (byDefault && pool.some((a) => a.id === byDefault.id)) return { id: byDefault.id, label: byDefault.label };
    const order = this.spendOrder(pool, now);
    const mine = current ? canon(current) : null;
    const pick = order.find((a) => this.hasRoom(a.id, now, canon(a.id) === mine || a.id === current, model)) || order[0];
    const why = mine && pick.id !== mine && pick.id !== current
      ? (order[0].id === pick.id ? `${pick.label} resets first and has room` : `${order[0].label} is nearly full for now`)
      : undefined;
    return { id: pick.id, label: pick.label, ...(why ? { why } : {}) };
  }

  /** auto's rule in one line, for the accounts card: "spending Yahoo first: it resets Tue 21:00". */
  strategyLine(now = this.now()) {
    const ok = this.available(now, null);
    if (!ok.length) return null;
    if (this.villageDefault && this.villageDefault !== 'auto') return `village default: ${this.get(this.villageDefault)?.label || this.villageDefault} (auto is off)`;
    const order = this.spendOrder(ok, now);
    const first = order[0];
    const reset = this.weeklyReset(first.id);
    if (this.hasRoom(first.id, now, true)) return `spending ${first.label} first: ${reset ? `it resets ${day(reset)}` : 'its reset is not known yet'}`;
    const next = order.find((a) => this.hasRoom(a.id, now));
    return next ? `spending ${next.label} while ${first.label} is nearly full; back to ${first.label} when it has room` : `every account is nearly full: spending ${first.label}`;
  }

  /**
   * The guard: the account spent first runs dry long before its reset at the current rate, and the next one would then
   * run dry before its own. Said in /health's pace lines rather than silently spread. -> a line, or null.
   */
  spendWarning(now = this.now()) {
    const order = this.spendOrder(this.available(now, null), now);
    if (order.length < 2) return null;
    const [S, O] = order;
    const ps = this.pace(S.id, now);
    const po = this.pace(O.id, now);
    if (!ps?.dryAt || !ps.dryBeforeReset || ps.resetsAt - ps.dryAt < 6 * 3_600_000) return null;
    if (!po || po.used === null) return null;
    const rs = ps.perHour || 0;
    const ro = po.perHour || 0;
    const usedThen = po.used + ro * ((ps.dryAt - now) / 3_600_000);
    const dryO = ps.dryAt + (Math.max(0, 1 - usedThen) / Math.max(1e-9, rs + ro)) * 3_600_000;
    if (dryO >= po.resetsAt) return null;
    return `⚠ at this pace ${S.label} runs dry ${day(ps.dryAt)}, ${Math.round((ps.resetsAt - ps.dryAt) / 3_600_000)} h before its reset, and ${O.label} would then run dry ${day(dryO)}, before its own reset (${day(po.resetsAt)}): slow down`;
  }

  /**
   * The environment a `claude` on this account needs (null drops the variable: the CLI login). Engine-only. An account
   * with a Claude folder of its own runs as that full login (its folder, no token).
   */
  envFor(id) {
    const a = this.tokens.find((x) => x.id === id);
    if (a?.configDir) { linkProjects(a.configDir, this.log); return { CLAUDE_CONFIG_DIR: a.configDir, CLAUDE_CODE_OAUTH_TOKEN: null }; }
    return a ? { CLAUDE_CODE_OAUTH_TOKEN: a.token } : { CLAUDE_CODE_OAUTH_TOKEN: null };
  }

  /** An account's own Claude folder (a full login), or null. */
  configDirOf(id) {
    return this.tokens.find((x) => x.id === id)?.configDir || null;
  }

  /** The CLI login, or an account with a Claude folder of its own: Chrome tools exist there. */
  isFullLogin(id) {
    return id === CLI || Boolean(this.configDirOf(id));
  }

  setVillageDefault(id) {
    const want = !id || id === 'auto' ? 'auto' : String(id);
    if (want !== 'auto' && !this.get(want)) throw new Error(`no account "${want}" (${this.all().map((a) => a.id).join(', ')})`);
    this.villageDefault = want;
    this.saveState();
    this.onChange();
    return want;
  }

  // The settings line is text, so refresh it at expiry even if no turn is waiting.
  expireModels(now = this.now()) {
    let changed = false;
    for (const s of Object.values(this.state)) {
      for (const [family, until] of Object.entries(s?.modelsOut || {})) {
        if (until <= now) { delete s.modelsOut[family]; changed = true; }
      }
    }
    if (changed) { this.saveState(); this.onChange(); }
  }

  /** For snapshots, the HUD and the settings: never a token. */
  view(now = this.now()) {
    const limits = [];
    const models = {};
    for (const a of this.all()) {
      const out = models[a.id] = {};
      for (const id of this.sameQuota(a.id)) {
        for (const [family, until] of Object.entries(this.state[id]?.modelsOut || {})) {
          if (until > now) out[family] = Math.max(out[family] || 0, until);
        }
      }
      if (this.aliasOf(a.id)) continue;
      for (const [family, until] of Object.entries(out)) {
        const open = !this.isExhausted(a.id, now) && !this.isSignedOut(a.id, now);
        limits.push(`${a.label}${open ? ' available' : ''} · ${family} out until ${day(until)}`);
      }
    }
    return {
      addCommand: `node ${shellArg(ADD_SCRIPT)}`,
      villageDefault: this.villageDefault,
      firstReset: this.firstReset(now),
      allExhausted: this.allExhausted(now, null),
      accounts: this.all().map((a) => ({
        modelsOut: models[a.id],
        id: a.id, label: a.label, email: a.email, plan: a.plan, priority: a.priority, cli: a.id === CLI, sameAs: this.aliasOf(a.id),
        // Signed in to another account already here, not the one it was added for: re-login that folder (Plan limits).
        declaredEmail: a.declaredEmail || null, duplicateOf: this.duplicateOf(a.id),
        exhaustedUntil: (this.state[a.id]?.exhaustedUntil || 0) > now ? this.state[a.id].exhaustedUntil : null,
        why: (this.state[a.id]?.exhaustedUntil || 0) > now ? this.state[a.id].why : null,
        // Its sign-in expired (markSignedOut), with the one thing to do: the fuel watcher's Telegram line uses it.
        signedOut: this.state[a.id]?.signedOut ? { at: this.state[a.id].signedOut.at, text: this.state[a.id].signedOut.text, fix: signInFix(a) } : null,
        windows: this.state[a.id]?.windows || {},
        pace: this.aliasOf(a.id) ? null : this.pace(a.id, now),
        readAt: this.readAt(a.id),
        fullLogin: this.isFullLogin(a.id),
        // A Chrome to drive (browsers.js): only a full login can have one.
        browser: this.isFullLogin(a.id) ? this.browsersOf(a.id) : null,
        browserLine: this.isFullLogin(a.id) ? browserLine(this.browsersOf(a.id)) : null,
        // Which mode its agents run in (when they have none of their own) and where that comes from: the accounts card.
        permissions: permissionsLine(a, inheritedPermissions()),
      })),
      strategy: [this.strategyLine(now), ...limits].filter(Boolean).join(' · ') || null,
    };
  }
}

/**
 * Which login an account's readings were taken under: a short hash of its email, lower case (no email in the state
 * file beyond the CLI's own, which it always held).
 */
export const loginTag = (email) => (email ? createHash('sha256').update(String(email).toLowerCase()).digest('hex').slice(0, 16) : null);

const day = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');

/**
 * One line per account for /health and the builders' pace (Anorak slows them when one runs ahead):
 * "Second account: week 12% used, 21% of it gone (behind pace); at the last 6 h's rate 0.9% an hour: dry Sat 21 Nov 14:00,
 * 6 days before its reset (Fri 27 Nov 08:00)".
 */
export function paceLine(label, p, now = Date.now()) {
  if (!p) return `${label}: its week is unknown until it takes a turn`;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const reset = day(p.resetsAt);
  if (p.used === null) return `${label}: week usage unknown until its next turn, ${pct(p.elapsed)} of the week gone (resets ${reset})`;
  const head = `${label}: week ${pct(p.used)} used, ${pct(p.elapsed)} of it gone (${p.ahead ? 'ahead of pace' : 'behind pace'})`;
  if (p.perHour === null) return `${head}; not enough samples yet for a rate (resets ${reset})`;
  if (!p.dryAt) return `${head}; nothing used in the last 6 h, lasts to its reset (${reset})`;
  const rate = `${(p.perHour * 100).toFixed(p.perHour * 100 >= 1 ? 1 : 2)}% an hour`;
  if (!p.dryBeforeReset) return `${head}; at the last 6 h's rate ${rate}: lasts to its reset (${reset})`;
  const early = p.resetsAt - p.dryAt;
  const ahead = early >= 86_400_000 ? `${Math.round(early / 86_400_000)} days` : `${Math.max(1, Math.round(early / 3_600_000))} h`;
  return `${head}; at the last 6 h's rate ${rate}: dry ${day(p.dryAt)}, ${ahead} before its reset (${reset})`;
}

/** "agents run in auto (your Claude settings)" / "… (taken from your main Claude settings)". */
export function permissionsLine(account, inh) {
  const mode = inh?.mode || 'default';
  if (!account.configDir) return `agents without a mode of their own run in ${mode} (your Claude settings)`;
  if (inh?.mode) return `agents without a mode of their own run in ${mode}, taken from your main Claude settings`;
  const own = readJson(path.join(account.configDir, 'settings.json'))?.permissions?.defaultMode;
  return own ? `agents without a mode of their own run in ${own}, from this account's own Claude folder` : 'agents without a mode of their own run in default (no mode in your Claude settings)';
}

/** Modes an account's own folder may inherit from the main settings: never bypassPermissions (only an agent itself). */
const INHERITABLE_MODES = new Set(['default', 'manual', 'acceptEdits', 'auto', 'plan', 'dontAsk']);

/**
 * What an account with a Claude folder of its own takes over from the owner's main folder (24 Nov: his main
 * settings.json says defaultMode "auto"; Yahoo's folder had none, so 24 agents moved there ran in "default" and asked
 * him for every shell command). Only his own permission settings: the default mode (as written, never higher, never
 * bypassPermissions), his allow / deny / ask rules and extra directories, and skipAutoPermissionPrompt. Not the rest
 * (enabledPlugins would name plugins that folder does not have; remote control, notifications, the theme).
 * -> { mode, from, settings } or null when the main folder names no mode or rules.
 */
export function inheritedPermissions(env = process.env) {
  const file = path.join(env.OASIS_MAIN_CLAUDE_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
  const main = readJson(file);
  const p = main?.permissions && typeof main.permissions === 'object' ? main.permissions : null;
  if (!p) return null;
  const permissions = {};
  if (typeof p.defaultMode === 'string' && INHERITABLE_MODES.has(p.defaultMode)) permissions.defaultMode = p.defaultMode;
  for (const k of ['allow', 'deny', 'ask', 'additionalDirectories']) if (Array.isArray(p[k]) && p[k].length) permissions[k] = p[k].filter((x) => typeof x === 'string');
  if (!Object.keys(permissions).length) return null;
  const settings = { permissions, ...(permissions.defaultMode === 'auto' && main.skipAutoPermissionPrompt === true ? { skipAutoPermissionPrompt: true } : {}) };
  return { mode: permissions.defaultMode || null, from: file, settings };
}

let inheritedFile = { text: null, path: null };
/** The --settings file for an agent on an account's own folder (rewritten only when the main settings changed). */
export function inheritedSettingsArgs(env = process.env) {
  const inh = inheritedPermissions(env);
  if (!inh) return [];
  const text = JSON.stringify(inh.settings);
  if (text !== inheritedFile.text) {
    const p = path.join(os.tmpdir(), 'oasis-agent-engine-inherited-settings.json');
    try { fs.writeFileSync(p, text); inheritedFile = { text, path: p }; } catch { return []; }
  }
  return ['--settings', inheritedFile.path];
}

/** The main Claude folder's projects (where every session's history lives). */
export function mainProjectsDir(env = process.env) {
  return path.join(env.OASIS_MAIN_CLAUDE_DIR || path.join(os.homedir(), '.claude'), 'projects');
}

const linked = new Set();
/**
 * <configDir>/projects -> the main projects folder (a junction on Windows), so a session started on one account can be
 * resumed on another. Made only where the folder has none; a real folder there is left as it is (logged once: that
 * account then cannot resume sessions begun elsewhere).
 */
export function linkProjects(configDir, log = () => {}, target = mainProjectsDir()) {
  if (linked.has(configDir)) return true;
  const link = path.join(configDir, 'projects');
  try {
    const st = fs.lstatSync(link);
    if (st.isSymbolicLink()) { linked.add(configDir); return true; }
    log(`accounts: ${link} is a folder of its own: sessions begun on another account cannot resume there`);
    linked.add(configDir);
    return false;
  } catch { /* not there: make it */ }
  try {
    fs.mkdirSync(target, { recursive: true });
    fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
    log(`accounts: ${link} now shares the session history of ${target}`);
    linked.add(configDir);
    return true;
  } catch (e) {
    log(`accounts: could not link ${link} to ${target} (${e.message})`);
    return false;
  }
}

/** Next to the roster: data/agent-engine.local.json -> data/claude-accounts.local.json and its state file. */
export function accountsFilesFor(rosterFile) {
  const dir = path.dirname(rosterFile);
  return { file: path.join(dir, 'claude-accounts.local.json'), stateFile: path.join(dir, 'claude-accounts.state.local.json') };
}

/** What a refused turn said about the limit: { kind, resetsAt, window } from the stream's messages, or null. */
export function limitFrom(msg) {
  if (!msg || typeof msg !== 'object') return null;
  if (msg.type === 'rate_limit_event' && msg.rate_limit_info?.status === 'rejected') {
    return { kind: null, resetsAt: toMs(msg.rate_limit_info.resetsAt), window: msg.rate_limit_info.rateLimitType || null };
  }
  const kind = msg.api_error || msg.message?.api_error || null;
  if ((msg.type === 'assistant' || msg.type === 'result') && LIMIT_KINDS.has(kind)) {
    const model = modelFamily(msg.message?.model) ? msg.message.model : msg.model;
    return { kind, resetsAt: null, window: null, ...(kind === MODEL_LIMIT && modelFamily(model) ? { model } : {}) };
  }
  return null;
}
