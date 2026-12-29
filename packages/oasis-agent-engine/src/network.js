// The internet line: knowing the village is offline, holding work while it is, and noticing when it is back.
// The mission: Anorak, 21 Nov (the incident report of 21 Nov): the PC lost its internet
// from Fri 19:26 to Sat 12:03; every running turn died with "API Error: Can't reach the API server (ENOTFOUND)", six
// scheduled wake-ups went into the dead line one after another, and nothing went on by itself until the owner spoke.
//
// The same shape as the account failover (accounts.js):
//   - know: a turn ends on a network error (networkFailureFrom: the CLI's `connection_failed`, or its "can't reach"
//     text; never a usage limit or a 529), and the engine's own check agrees. Then the village is offline, since that turn.
//   - sure (the owner, 24 Dec: "feels like a glitch pc was def online"; one lost connection had been called offline):
//     a first failure is only a suspicion, and holds nothing. The API host is asked again after RECHECK_MS, and two
//     other places too. An answer that streams in to any agent proves the line. What comes out (probeLine):
//       up       the API host answered: turns can run
//       api      other places answer, the API host does not: this PC is online, and the words say so
//       signin   something else answers in its place, a hotel's sign-in page
//       offline  nobody answers
//     Only up lets every turn run; the other three hold them, each in its own words. Whose: lineHolds.
//   - while offline: the check runs every CHECK_EVERY_MS; no turn is started into the dead line (agent.js sendNow
//     holds messages in the journal, the scheduler holds wake-ups, one per agent).
//   - a way out: our look can be wrong for good (a proxy set only in Claude's settings or in Windows), and an agent that
//     is held never streams to prove it (Hacker, 25 Dec). So after TRIAL_MS, and then ever more rarely, one waiting agent
//     of each app is let through (index.js tryLine). An answer ends the hold, and from then on a silent look proves
//     nothing (blind) until one works or a turn dies on the network. A trial that dies waits on, its message kept.
//     The engine starts blind: a newcomer's first message is tried, whatever the first look says (Anorakdev, 25 Dec).
//   - back: the agents whose turn died are resumed with a carry-on note, a few at a time (index.js), held wake-ups go
//     out once, and the owner gets one Telegram line after a break of TELL_FROM_MS or more; a shorter one is only logged.
// Anything else on this PC can ask the engine: GET /network -> { online, offlineSince, checkedAt, why },
// and { apiSilentSince } while only the API host is silent.
//
// Tests replace the check: OASIS_NETWORK_CHECK_FILE=<file>, whose content "down" means offline, "api" and "signin" as
// above (anything else, or no file, online). Unit-tested in src/lib/__tests__/agent-engine-network.test.ts.
import dns from 'node:dns/promises';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { isLocalEndpoint } from './pi-context.js';

export const API_HOST = 'api.anthropic.com';
/** While offline, how often the line is checked. */
export const CHECK_EVERY_MS = 60_000;
/** At most this often when someone writes to a waiting agent (a check then is worth it, a storm of them is not). */
export const CHECK_ASKED_MS = 15_000;
/** After a first failure, the pauses before it is asked again. */
export const RECHECK_MS = [5_000, 15_000];
/** An answer that streamed in this long ago or less proves the line. */
export const HEARD_MS = 5_000;
/** The owner hears of a break from this long on. */
export const TELL_FROM_MS = 5 * 60_000;
/** Held this long, one waiting agent of each app tries; the pause doubles up to TRIAL_MAX_MS. */
export const TRIAL_MS = 10 * 60_000;
export const TRIAL_MAX_MS = 60 * 60_000;
/** Asked only when the API host is silent. By number, without a name lookup; and the page Android asks to find a sign-in page (an empty 204). */
export const OTHER_ADDRESS = { host: '1.1.1.1', port: 443 };
export const OTHER_PAGE = 'http://connectivitycheck.gstatic.com/generate_204';

const NET_TEXT = /can't reach the api server|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|getaddrinfo|connection error|request timed out/i;

function textOf(msg) {
  if (typeof msg?.result === 'string') return msg.result;
  const content = msg?.message?.content;
  if (Array.isArray(content)) return content.filter((b) => b?.type === 'text').map((b) => b.text || '').join(' ');
  return '';
}

/**
 * A message of the CLI's stream that says the network is gone: { kind, text } or null. The CLI (2.1.323) ends such a
 * turn with an assistant message and a result carrying api_error "connection_failed" (error "server_error") after its
 * own ten retries. A usage limit, a 529 or any other API error is not the network.
 */
export function networkFailureFrom(msg) {
  if (!msg || typeof msg !== 'object') return null;
  if (msg.type !== 'assistant' && msg.type !== 'result') return null;
  const kind = msg.api_error || msg.message?.api_error || null;
  if (kind === 'connection_failed') return { kind, text: textOf(msg).slice(0, 200) };
  if (kind) return null; // a typed error of another kind (usage_limit_reached, …)
  const isError = msg.type === 'result' ? msg.is_error === true : msg.is_api_error_message === true;
  if (!isError) return null;
  if (msg.api_error_status && msg.api_error_status !== 0) return null; // the server answered: not the line
  const text = textOf(msg);
  return NET_TEXT.test(text) ? { kind: 'connection_failed', text: text.slice(0, 200) } : null;
}

/** Longer than this is an answer, whatever it says. */
export const CUT_OFF_MAX = 400;
const CUT_OFF_TEXT = /\b(stream disconnected|disconnected before completion|could not connect|failed to connect|unable to connect|cannot connect|connection (?:refused|reset|closed|failed|lost|timed ?out|error)|network (?:error|unreachable|failed|is unreachable)|dns (?:error|failed|lookup failed)|host unreachable|request timed ?out|fetch failed|socket hang up|err_network|err_connection)\b/i;
/** Another app's turn that said only this, and used no tool: it did not get through (some apps say it as an answer). */
export const looksCutOff = (text) => { const t = String(text || '').trim(); return !t || (t.length < CUT_OFF_MAX && (NET_TEXT.test(t) || CUT_OFF_TEXT.test(t))); };

const timeout = (ms, what) => new Promise((_, reject) => setTimeout(() => reject(new Error(`${what} timed out`)), ms).unref?.());

/** Another machine answered in the API host's name: its certificate is not the API's. */
const NOT_ITS_CERT = /^(ERR_TLS_CERT_ALTNAME_INVALID|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT(_LOCALLY)?)$/;

/** The certificates this computer trusts, a virus scanner's or a company's own among them; null where Node cannot tell (before 22.15). */
const systemCerts = () => (typeof tls.getCACertificates === 'function' ? tls.getCACertificates('system') : null);

/** The API host once more, judged by those. -> 'up' | 'signin' (not trusted there either) | 'offline' | null (cannot tell) */
export function askTrusted({ host = API_HOST, port = 443, certs = systemCerts, ms = 8000 } = {}) {
  let ca = null;
  try { ca = certs(); } catch { /* cannot tell */ }
  if (!ca?.length) return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = https.request({ host, port, method: 'HEAD', path: '/', ca, agent: false, signal: AbortSignal.timeout(ms) }, (res) => { res.destroy(); resolve('up'); });
    req.on('error', (e) => resolve(NOT_ITS_CERT.test(e.code) ? 'signin' : 'offline'));
    req.end();
  });
}

/**
 * Does the API host answer? Any answer under its own certificate will do: a sign-in page has none. With another one it is
 * asked again by what this computer trusts: a virus scanner that reads along is in there, a hotspot is not (Hacker, 25 Dec).
 * -> { state: 'up' | 'signin' | 'offline', why, unsure? } unsure: a sign-in page or a scanner, this Node cannot tell.
 */
export async function askApi({ host = API_HOST, port = 443, lookup = dns.lookup, fetchFn = fetch, trusted = askTrusted, ms = 8000 } = {}) {
  try {
    await Promise.race([lookup(host), timeout(5000, 'name lookup')]);
  } catch (e) {
    return { state: 'offline', why: `no name lookup for ${host} (${e.code || e.message})` };
  }
  try {
    const r = await fetchFn(`https://${host}${port === 443 ? '' : `:${port}`}/`, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(ms) });
    return { state: 'up', why: `${host} answered ${r.status}` };
  } catch (e) {
    const code = e.cause?.code || e.name || e.message;
    if (!NOT_ITS_CERT.test(code)) return { state: 'offline', why: `${host} did not answer (${code})` };
    const again = await trusted({ host, port, ms });
    if (again === 'up') return { state: 'up', why: `${host} answers through something this computer trusts (${code})` };
    if (again === 'offline') return { state: 'offline', why: `${host} did not answer the second time (${code} before)` };
    return { state: 'signin', why: `something else answers in place of ${host} (${code})`, ...(again ? {} : { unsure: true }) };
  }
}

/** Does this address take a connection? Nothing is sent. */
export function connects({ host, port }, ms = 5000) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    const end = (ok) => { clearTimeout(timer); s.destroy(); resolve(ok); };
    const timer = setTimeout(() => end(false), ms);
    s.once('connect', () => end(true));
    s.once('error', () => end(false));
  });
}

/** The page that is always an empty 204: anything else is a sign-in page in its place. -> 'up' | 'signin' | null */
export async function askPage(url = OTHER_PAGE, { fetchFn = fetch, ms = 5000 } = {}) {
  try {
    const r = await fetchFn(url, { redirect: 'manual', signal: AbortSignal.timeout(ms) });
    void r.body?.cancel().catch(() => {});
    return r.status === 204 ? 'up' : 'signin';
  } catch { return null; }
}

const behindProxy = (env) => ['HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY'].some((k) => env[k] || env[k.toLowerCase()]);

/**
 * One look at the line. The other places are asked only when the API host does not answer. -> { state, why }
 * A look of ours can be wrong where the agents' own programs get through, and an agent that is held never streams to
 * prove it (Merge Goat, 25 Dec). So a proxy in the environment (the agents use it, this look does not) means a silent
 * look proves nothing. And where Node cannot tell a scanner's certificate from a hotspot's (askApi), the empty page
 * decides: a hotspot could fake it, but the agents' programs judge certificates themselves.
 */
export async function probeLine({ api = askApi, address = () => connects(OTHER_ADDRESS), page = () => askPage(), env = process.env } = {}) {
  const a = await api();
  if (a.state === 'up') return a;
  if (behindProxy(env)) return { state: 'up', why: `${a.why}; the agents go out through a proxy, so this proves nothing` };
  if (a.state === 'signin') return a.unsure && (await page()) === 'up' ? { state: 'up', why: `${a.why}, and no sign-in page is in the way` } : a;
  const [byNumber, byPage] = await Promise.all([address(), page()]);
  if (byPage === 'signin') return { state: 'signin', why: `${a.why}; a sign-in page answers` };
  if (byNumber || byPage) return { state: 'api', why: `${a.why}; other places do` };
  return a;
}

/** The check tests use: a file saying "down", "api" or "signin". */
export function fileCheck(file) {
  return async () => {
    let s = '';
    try { s = fs.readFileSync(file, 'utf8').trim(); } catch { s = ''; }
    const state = { down: 'offline', api: 'api', signin: 'signin' }[s] || 'up';
    return { state, why: state === 'up' ? 'test: the line is up' : `test: the line is ${s}` };
  };
}

const hm = (ms) => new Date(ms).toTimeString().slice(0, 5);

/** What an agent that waits says in its thread, and as its status. */
export function waitWords(reason, since) {
  const when = hm(since);
  const later = 'The engine checks every minute; messages you send now wait and go out then.';
  if (reason === 'api') return { status: `the Anthropic API is silent since ${when}`, text: `This PC is online, but the Anthropic API has not answered since ${when}: this agent waits and goes on by itself when it answers again. ${later}` };
  if (reason === 'signin') return { status: `the network wants a sign-in since ${when}`, text: `This PC is on a network that wants a sign-in first (a hotel or guest page, since ${when}): open any web page in the browser and sign in there. Give that page a room number or an e-mail at most, never a Google, wallet or other password. This agent waits and goes on by itself after that. ${later}` };
  return { status: `offline since ${when}`, text: `This PC has no internet since ${when}: this agent waits and goes on by itself when the line is back. ${later}` };
}

const onThisPc = (url) => { try { return /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/i.test(new URL(url).hostname); } catch { return false; } };

/**
 * Does this agent wait? reason: why the line is held, or null. Only the Anthropic API silent: Claude agents alone, the
 * others' line works (Anorakdev, 25 Dec). No internet or a sign-in page: everybody whose model is out there. A model on
 * this PC needs no line, nor does one in this house; but where a page wants a sign-in, this is a guest network, and a
 * house address is a stranger's machine (Hacker, 25 Dec). Which model a Hermes asks is its own setting, not known here:
 * its messages go out as ever, its wake-ups wait.
 */
export function lineHolds(agent, reason, { wake = false } = {}) {
  if (!reason) return false;
  if (!agent.runtime || agent.runtime === 'claude') return true;
  if (reason === 'api' || (reason === 'signin' ? onThisPc : isLocalEndpoint)(agent.endpoint?.baseUrl)) return false;
  return wake || agent.runtime !== 'hermes';
}

/** After a break: the line about it, and whether the owner hears it on Telegram (else only the log). who: who was carried on. */
export function breakLine({ from, to, reason, blind }, who) {
  const span = `from ${hm(from)} to ${hm(to)} (${to - from < 60_000 ? 'less than a minute' : spanText(to - from)})`;
  const what = blind ? `The engine's own check saw no line ${span}, but an agent's answer came through, so nobody waits any more`
    : reason === 'api' ? `The Anthropic API did not answer ${span}; this PC was online. It answers again`
    : reason === 'signin' ? `The network wanted a sign-in ${span}. The line is back`
      : `This PC was offline ${span}. The line is back`;
  return { text: `🌐 ${what}: ${who}; held wake-ups go out once.`, tell: to - from >= TELL_FROM_MS };
}

/** Several looks, none got through to the API: offline only if nobody answered in any of them. */
const verdictOf = (looks) => looks.find((l) => l.state === 'signin') || looks.find((l) => l.state === 'api') || looks.at(-1);

export class Network {
  /**
   * check: one look, { state, why } (or { online, why }). recheck: the pauses before a failed look is repeated.
   * blind: 'all' = a failing look holds nobody until one has worked or a turn has died (the engine's start).
   * @param {{ blind?: 'all' | null, check?: () => Promise<{state?: string, online?: boolean, why: string}>, recheck?: number[], wait?: (ms: number) => Promise<void>, now?: () => number, log?: (...a: any[]) => void, onChange?: (view: object) => void }} o
   */
  constructor(o = {}) {
    this.check = o.check || (() => probeLine());
    this.recheck = o.recheck || [];
    this.wait = o.wait || ((ms) => new Promise((res) => { setTimeout(res, ms); }));
    this.now = o.now || Date.now;
    this.log = o.log || (() => {});
    this.onChange = o.onChange || (() => {});
    /** Turns are held since then: sure, not a suspicion. reason: 'offline' | 'api' | 'signin'. */
    this.offlineSince = null;
    this.reason = null;
    this.checkedAt = null;
    /** A failing look proves nothing: 'all' (the API's answers came through, or none was tried yet) or 'others' (another app's did). */
    this.blind = o.blind || null;
    this.started = Boolean(o.blind);
    this.trialAt = Infinity;
    this.trialGap = 0;
    this.heardApiAt = -Infinity;
    this.heardAt = -Infinity;
    this.why = null;
    /** The last break that is over: { from, to, reason? }. What an app did during it says nothing about the app. */
    this.lastBreak = null;
    this.checking = null;
    this.lastAskedAt = 0;
  }

  get offline() { return this.offlineSince !== null; }

  view() {
    const api = this.offline && this.reason === 'api'; // this PC itself is online then
    return { online: !this.offline || api, offlineSince: api ? null : this.offlineSince, ...(api ? { apiSilentSince: this.offlineSince } : {}), checkedAt: this.checkedAt, why: this.why };
  }

  /** Part of an answer streamed in: from the Anthropic API, or from another app's own server. -> true: this ends a hold, check now. */
  heard(api = true) {
    this.heardAt = this.now();
    if (!api) return false; // another app may say its own error as an answer: only a whole turn proves its line (proven)
    this.heardApiAt = this.heardAt;
    this.started = false;
    if (!this.offline || this.blind === 'all') return false;
    this.blind = 'all';
    return true;
  }

  /** A turn of another app got through while its line was held. -> true: check now. */
  proven() {
    if (!this.offline || this.reason === 'api' || this.blind) return false;
    this.blind = 'others';
    return true;
  }

  /** Held long enough for a trial? taken(): one went out, the next waits twice as long. */
  get trialDue() { return this.offline && this.now() >= this.trialAt; }
  trialTaken() {
    this.trialGap = Math.min(this.trialGap * 2, TRIAL_MAX_MS);
    this.trialAt = this.now() + this.trialGap;
  }

  /** One look, and what streamed in meanwhile. */
  async look() {
    const streams = () => (this.now() - this.heardApiAt <= HEARD_MS ? { state: 'up', why: 'an answer is streaming in' } : null);
    const before = streams();
    if (before) return before;
    let r;
    try { r = await this.check(); } catch (e) { r = { online: false, why: e.message }; }
    const state = r.state || (r.online ? 'up' : 'offline');
    if (state === 'up') { this.blind = null; this.started = false; return { state, why: r.why }; }
    // At startup, a captive portal / hotel sign-in page is active evidence (protect LAN endpoints); only silent checks stay blind.
    if (this.blind === 'all' && !(this.started && state === 'signin')) return { state: 'up', why: `${this.started ? 'nothing was tried yet, and' : 'an answer came through although'} the check fails (${r.why})` };
    if (this.blind === 'others') return { state: 'api', why: r.why };
    return streams() || { state: state === 'offline' && this.now() - this.heardAt <= HEARD_MS ? 'api' : state, why: r.why };
  }

  /**
   * Check the line now (one check at a time; callers share it). `since`: when it first failed, if this check finds
   * it down (a turn that died at 19:26 makes the village offline since 19:26, not since the check).
   * A line that worked is called down only when every look of this check fails; one that is down is looked at once.
   * -> { online (turns can run), why, changed: 'down' | 'up' | null, offlineFor? }
   */
  async checkNow({ since = null, all = false } = {}) {
    if (since !== null) {
      // A Claude failure only clears blind === 'all' so a failing Claude trial never re-holds working Codex/Gemini/Grok agents (Hacker 2097).
      if (all || this.blind === 'all') this.blind = null;
      this.started = false;
    }
    if (this.checking) return this.checking;
    this.checking = (async () => {
      const begun = this.now();
      let r = await this.look();
      if (r.state !== 'up' && !this.offline) {
        const looks = [r];
        for (const pause of this.recheck) {
          await this.wait(pause);
          looks.push(r = await this.look());
          if (r.state === 'up') break;
        }
        if (r.state === 'up') this.log(`network: ${looks.length - 1} of ${looks.length} looks failed, the line works (${looks[0].why})`);
        else r = verdictOf(looks);
      }
      const t = this.now();
      const online = r.state === 'up';
      const reasonBefore = this.reason;
      this.checkedAt = t;
      this.why = r.why || null;
      let changed = null;
      let offlineFor = null;
      if (!online && !this.offline) {
        this.blind = null;
        this.started = false;
        this.offlineSince = Math.min(since ?? begun, t);
        this.reason = r.state;
        this.trialGap = TRIAL_MS;
        this.trialAt = t + TRIAL_MS;
        changed = 'down';
        this.log(`network: ${waitWords(r.state, this.offlineSince).status} (${r.why})`);
      } else if (!online && r.state !== this.reason) {
        this.reason = r.state; // no internet, then a hotel's sign-in page: still one break
        this.log(`network: ${r.state} now (${r.why})`);
      } else if (online && this.offline) {
        offlineFor = { from: this.offlineSince, to: t, ...(this.reason === 'offline' ? {} : { reason: this.reason }), ...(this.blind === 'all' ? { blind: true } : {}) };
        this.lastBreak = offlineFor;
        this.offlineSince = null;
        this.reason = null;
        changed = 'up';
        this.log(`network: back (${offlineFor.reason || 'offline'} from ${hm(offlineFor.from)} to ${hm(t)})`);
      }
      if (changed || this.reason !== reasonBefore) this.onChange(this.view());
      return { online, why: r.why, changed, ...(offlineFor ? { offlineFor } : {}) };
    })();
    try { return await this.checking; } finally { this.checking = null; }
  }

  /** Someone wants an agent while offline: check, at most every CHECK_ASKED_MS. */
  async askedNow() {
    const t = this.now();
    if (t - this.lastAskedAt < CHECK_ASKED_MS) return null;
    this.lastAskedAt = t;
    return this.checkNow();
  }
}

/** "16 h 37 min", "12 min". */
export function spanText(ms) {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}
