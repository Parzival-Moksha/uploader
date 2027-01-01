// A turn that Grok, Codex, Pi or Hermes refused because the plan behind it ran out (24 Dec research,
// docs/research/2026-12-24_any-limit-any-harness.md). It counted as a finished turn: the message was crossed off and
// the queue went on into the empty plan. Pure, tested in agent-engine-plan-limit.test.ts; hermes.js keeps the
// messages and waits. Antigravity has its own reader (agy-quota.js).
//
// Only the harness's own words count, never an agent's: the error of the prompt (Grok, Codex, Pi), the adapter's own
// '(model error: …)' line (Pi), and for Hermes, which ends such a turn normally, its stderr line or its failure reply.
import { clockOf, resetIn } from './agy-quota.js';

const RUNTIMES = new Set(['grok', 'codex', 'pi', 'hermes']);
const BALANCE = /payment required|insufficient[ _-]?(?:quota|credits?|balance|funds)|(?:credit|usage) balance (?:is )?(?:too low|exhausted|depleted)|balance exhausted|out of (?:credits|usage)|credits? (?:exhausted|used up|depleted)|billing or credits exhausted|billing hard limit|(?:spending|key) limit (?:exceeded|reached)/i;
const WINDOW = /usage limit (?:reached|exceeded)|(?:hit|reached) your (?:usage|weekly|monthly) limit|quota (?:exceeded|exhausted)|exceeded (?:your )?(?:current )?quota|RESOURCE_EXHAUSTED/i;
const RATE = /rate[ _-]?limit(?:ed| ?_?exceeded| reached| ?_?error)|too many requests/i;
const STATUS_IN_TEXT = /(?:\bHTTP|\bstatus(?:[ _]code)?|\berror)\W{0,3}(402|429)\b/i;
/** Pi's engine-side wrapper of its model server's error (pi-turn-error.js). */
const PI_PREFIX = /^Its model server did not answer:\s*/;

const kindOfError = (text, data) => {
  if (data?.codexErrorInfo === 'usageLimitExceeded') return 'window';
  const bare = text.replace(PI_PREFIX, '');
  const status = Number(data?.http_status ?? data?.status) || Number(STATUS_IN_TEXT.exec(bare)?.[1] ?? /^\W*(402|429)\b/.exec(bare)?.[1]) || 0;
  if (status === 402 || BALANCE.test(bare)) return 'balance';
  if (WINDOW.test(bare)) return 'window';
  if (status === 429 || RATE.test(bare)) return 'rate';
  return null;
};

/** "try again in 3 days 2 hours", "retry after 30s", "try again at Dec 25th, 2026 3:15 PM" -> ms from now, or null. */
export function resetFrom(text, now = Date.now()) {
  const worded = String(text || '')
    .replace(/retry[- ]after\W{0,3}(\d+(?:\.\d+)?)(?![\d.]|\s*[a-z])/i, 'try again in $1s')
    .replace(/\bretry (in|after)\b/i, 'try again $1');
  const span = resetIn(worded);
  if (span != null) return span;
  const at = /\b(?:try again|resets?) (?:at|on) ([^\n]{3,40}?(?:[AP]M\b|\d{2}:\d{2}))/i.exec(worded)?.[1];
  if (!at) return null;
  const plain = at.replace(/(\d+)(?:st|nd|rd|th)\b/gi, '$1').trim();
  let when = Date.parse(plain);
  const time = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec(plain);
  if (time) {
    const d = new Date(now);
    d.setHours(time[3] ? (Number(time[1]) % 12) + (/pm/i.test(time[3]) ? 12 : 0) : Number(time[1]), Number(time[2]), 0, 0);
    when = d.getTime() <= now ? d.getTime() + 86_400_000 : d.getTime();
  }
  return Number.isFinite(when) && when > now ? when - now : null;
}

// Only the kind and the time leave here. A provider's words can carry a secret only it knows, past any cleaning.
const refused = (kind, line, now) => (kind ? { kind, resetMs: resetFrom(line, now) } : null);

/**
 * Was this turn refused for the plan? -> { kind: 'balance'|'window'|'rate', resetMs|null } or null.
 * error / data: the failed prompt's message and JSON-RPC data. reply: the turn's last message. stderr: the line
 * hermesFailureLine kept during this turn. cutShort: nothing was said or run after that line.
 */
export function planRefusal({ runtime, error = null, data = null, reply = '', stderr = null, cutShort = true, now = Date.now() } = {}) {
  if (!RUNTIMES.has(runtime)) return null;
  if (error) {
    const line = [error, data?.message, data?.additionalDetails].find((t) => typeof t === 'string' && t && !/^internal error$/i.test(t)) || String(error);
    return refused(kindOfError(`${error}\n${line}`, data), line, now);
  }
  const text = String(reply || '').trim();
  if (runtime === 'pi') {
    // The adapter's own line, last in the reply; the server's words inside it may run over several lines.
    const at = text.lastIndexOf('(model error: ');
    const own = at >= 0 && (at === 0 || text[at - 1] === '\n') && text.endsWith(')') && text.length - at < 2000 ? text.slice(at + 14, -1) : null;
    return own ? refused(kindOfError(own, null), own, now) : null;
  }
  if (runtime !== 'hermes') return null;
  if (stderr && cutShort) {
    if (/Non-retryable client error \(HTTP 402\)/.test(stderr)) return refused('balance', 'HTTP 402, payment required', now);
    const why = /API call failed after \d+ retries\. (.*?) \| provider=/.exec(stderr)?.[1];
    const found = why ? refused(kindOfError(why, null), why, now) : null;
    if (found) return found;
  }
  if (!hermesFailureReply(text)) return null;
  const first = text.split('\n')[0];
  return refused(kindOfError(first, null), first, now);
}

// A provider's own words are never shown or logged (they can carry a secret only it knows): what follows finds them
// and puts fixed words in their place.
const HTTP_IN_TEXT = /(?:\bHTTP(?:\/[\d.]+)?|\bstatus(?:[ _]code)?|\berror(?: code)?)\W{0,3}([45]\d\d)\b|^\W*([45]\d\d)\b/i;
const FAILED = /API (?:call|request) failed|api[ _]?error|model[ _]error|["']error["']\s*:|provider=|invalid[ _](?:x-)?api[ _-]?key|incorrect api key|unauthorized|authentication[ _](?:error|failed)|Non-retryable (?:client )?error|Provider message|\u{1F4DD} Error:|safety filter blocked/iu;
/** Two failures the person can mend, so they get their own words. */
const UNKNOWN_MODEL = /model[ _]not[ _]found|\bmodels?\b(?! (?:server|provider))[^\n]{0,80}?\b(?:does not exist|not found)\b|not a valid model|(?:unknown|invalid|unsupported|no such) model\b/i;
const TOO_LONG = /context_length_exceeded|exceed_context_size|maximum context length|context[ _-]?(?:length|window|size) (?:is |was )?exceeded|exceeds? [^\n]{0,40}?context (?:length|window|size|limit)|(?:prompt|input|conversation) is too long|too many input tokens|input token count[^\n]{0,40}?exceeds/i;
/** How Hermes' own replies that carry its provider's words begin (agent/conversation_loop.py and
 * chat_completion_helpers.py, Hermes 0.23; '#' is a number). */
const HERMES_HEADINGS = [
  'Billing or credits exhausted:',
  'API call failed after # retries:',
  "\u26A0 The model provider's safety filter blocked this request",
  'I apologize, but I encountered repeated errors:',
  'Operation interrupted: handling API error (',
  "I reached the maximum iterations (#) but couldn't summarize. Error:",
];

/** Does the text begin with this heading ('full'), or may it still while more streams in ('part')? Else null. */
function headingMatch(text, heading) {
  let i = 0;
  for (const c of heading) {
    if (i >= text.length) return 'part';
    if (c === '#') {
      if (!/\d/.test(text[i])) return null;
      while (/\d/.test(text[i] || '')) i++;
    } else if (text[i++] !== c) return null;
  }
  return 'full';
}
// Only the start of the text is read: it is asked at every line of a long answer, and no heading reaches 100.
const headingsAt = (text) => {
  const t = String(text || '').trimStart().slice(0, 300).replace(/\uFE0F/g, '').replace(/ {2,}/g, ' ').trimStart();
  return HERMES_HEADINGS.map((h) => headingMatch(t, h));
};

/** A line of an app's log, or a prompt's error, that reports its model provider failing. */
export const providerFailure = (line) => {
  const t = String(line || '');
  return PI_PREFIX.test(t) || [FAILED, HTTP_IN_TEXT, BALANCE, WINDOW, RATE].some((re) => re.test(t)) || hermesFailureLine(t);
};

/** What went wrong, in fixed words: a status number, and what there is to mend when that is plain. */
export function failureWords(text) {
  const t = String(text || '').replace(PI_PREFIX, '');
  const found = HTTP_IN_TEXT.exec(t);
  const status = found ? `it answered HTTP ${found[1] || found[2]}` : '';
  const mend = TOO_LONG.test(t) ? 'the conversation is too long for it' : UNKNOWN_MODEL.test(t) ? 'it does not know this model'
    : /safety filter blocked/i.test(t) ? 'its safety filter blocked the request' : '';
  if (status || mend) return [status, mend].filter(Boolean).join(', ');
  if (/ECONNREFUSED|ENOTFOUND|ECONNRESET|connection (?:refused|error|reset)|fetch failed|could not connect/i.test(t)) return 'it could not be reached';
  if (/timed? ?out|ETIMEDOUT/i.test(t)) return 'it did not answer in time';
  return 'it reported an error';
}

/** Hermes' reply that is its provider's error, not an answer. */
export const hermesFailureReply = (text) => headingsAt(text).includes('full');

/**
 * Where in a Hermes message its provider's error begins, or may be beginning while it streams -> { at, failed } or null.
 * It can follow words the agent already streamed, so it is looked for at the message's start, at a line's start, and
 * where a chunk starts with no space before it (starts: words streamed one by one carry theirs). from: what has
 * streamed already holds no such place, so a long answer is not searched again from its beginning at every chunk.
 */
export function hermesFailureStart(text, starts = [], from = 0) {
  const places = [0, ...starts].filter((at) => at >= from);
  for (let i = text.indexOf('\n', Math.max(0, from - 1)); i >= 0; i = text.indexOf('\n', i + 1)) places.push(i + 1);
  let blank = -1; // a place no further than this begins with the same words as one already read
  for (const at of places.sort((a, b) => a - b)) {
    if (at <= blank) continue;
    const tail = text.slice(at);
    blank = at + tail.length - tail.trimStart().length;
    const found = headingsAt(tail);
    if (found.includes('full')) return { at, failed: true };
    if (found.includes('part') && tail.trim()) return { at, failed: false };
  }
  return null;
}

/** A stderr line in which Hermes says it gave a turn up (kept for the turn's end). */
export const hermesFailureLine = (line) => /Non-retryable client error \(HTTP 402\)|API call failed after \d+ retries\. .* \| provider=/.test(String(line || ''));

const FIRST_MS = { balance: 10 * 60_000, window: 15 * 60_000, rate: 60_000 };
/** When to try again: the reset it named, else a wait that doubles with each refusal in a row, at most an hour. */
export function planUntil(refusal, { now = Date.now(), misses = 1 } = {}) {
  if (refusal.resetMs != null) return now + Math.min(8 * 86_400_000, Math.max(30_000, refusal.resetMs + 5000));
  return now + Math.min(60 * 60_000, FIRST_MS[refusal.kind] * 2 ** Math.max(0, misses - 1));
}

/** The plan in plain words. */
export function planName(runtime) {
  if (runtime === 'gemini') return 'Antigravity';
  if (runtime === 'grok') return 'the Grok plan';
  if (runtime === 'codex') return 'the ChatGPT plan behind Codex';
  return `the plan behind ${runtime === 'pi' ? 'Pi' : 'Hermes'}'s model`;
}

/** The line in the agent's thread: fixed words only (the harness, the kind of limit, the next try). */
export function planNotice({ runtime, kind, until, now = Date.now() }) {
  const name = planName(runtime);
  const what = kind === 'rate' ? 'is over its rate limit' : 'has run out';
  const retry = `The next try here is at ${clockOf(until, now)}, or sooner if you write again.`;
  return `${name[0].toUpperCase()}${name.slice(1)} ${what}. Messages stay queued. ${kind === 'rate' ? '' : 'Another available runtime can take over. '}${retry}`;
}

const SIGN_IN = /\bauth(?:entication|orization)?\b[^\n]{0,40}\b(?:required|failed|expired|missing)\b|not (?:signed|logged) in|\b(?:sign|log) ?in\b|unauthori[sz]ed|\b(?:HTTP|status|code|error)\b[ :=(]{0,3}(?:status |code ){0,2}401\b|^\W*401\W*$|\b(?:invalid|incorrect|wrong|expired|missing)[^\n]{0,20}\bapi[-_ ]?key|\btoken\b[^\n]{0,20}\bexpired|\bexpired[^\n]{0,20}\btoken|no (?:api key|credentials)/i;
/** The app opened, and refused its first prompt because nobody is signed in there. error: the prompt's error; reply: what it said (Hermes says it there). */
export function signInRefusal({ runtime, error = null, data = null, reply = '' } = {}) {
  if (error) return SIGN_IN.test(`${error} ${typeof data === 'string' ? data : data?.message || data?.details || ''}`);
  return runtime === 'hermes' && hermesFailureReply(reply) && SIGN_IN.test(String(reply));
}

/**
 * Why an app did not take an agent in, for the lines other agents see and the log: fixed words only. What the app said
 * can hold a key ("Incorrect API key provided: ..."; Hacker, 25 Dec); its own words stay in the thread of that agent.
 */
export const closedWords = (text) => (signInRefusal({ error: String(text || '') || 'none' }) ? 'it asks for a sign-in' : failureWords(text));

/** Said to an agent whose turn was cut off after it had already done things: not to do them twice. */
export const PLAN_CONTINUE = '[Oasis: your last turn was cut off because its plan ran out of usage. Part of it may already be done (check before doing anything twice). Carry on and finish answering what follows.]';
