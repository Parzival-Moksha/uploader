// A model on the owner's own machines (Qwen4 behind an OpenAI-style server: llama.cpp, vLLM, LM Studio, Ollama), for the
// one small job the engine has when every Claude account is out: the hand-over summary of a move (move-summary.js).
// It is asked only when he set it for this and it already runs, and only at a private address: a thread never leaves his network through here.
// Tested in agent-engine-local-summary.test.ts.
import net from 'node:net';
import { setting } from './settings.js';
import { cleanBaseUrl, modelKeysView, modelPairFor } from './modelkeys.js';

export const LOCAL_FIND_MS = 1500;
export const LOCAL_TIMEOUT_MS = 60_000;
/** It took the question and then says nothing for this long (asleep, stuck, or another machine): the move goes on without it. */
export const LOCAL_QUIET_MS = 30_000;
/** After that it is not asked again for a while: when a plan runs out, every agent moves at once. */
export const LOCAL_REST_MS = 10 * 60_000;
const resting = new Map();
/** A summary is some 9000 characters; far beyond that nothing sensible comes, and one endless line would hold the engine up. */
const LOCAL_MAX_ANSWER = 200_000;
/** The questions a server has now. One slot answers them one after the other: while it writes one, the other is not silent. */
const asking = new Map();

/** This PC or a private network, by its address. A name is refused (it could lead anywhere), except localhost. */
export function isPrivateUrl(url) {
  let host;
  try { host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, ''); } catch { return false; }
  if (host === 'localhost') return true;
  if (net.isIPv4(host)) {
    const [a, b] = host.split('.').map(Number);
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
  }
  // fc00::/7 by its whole first group: fc::1 is 00fc::1, a public address (Hacker 1940).
  return net.isIPv6(host) && (host === '::1' || /^f[cd][0-9a-f]{2}:/.test(host));
}

/**
 * The server he set for summaries (localModelUrl), and no other: an address or a key saved for something else was not
 * given to read threads (Hacker 1923). -> [{ baseUrl, model | null, keyName | null }] or []. The key is the one he saved
 * for exactly this address.
 */
export function localServers({ set = setting, keys = modelKeysView } = {}) {
  let url;
  try { url = cleanBaseUrl(set('localModelUrl')); } catch { return []; }
  if (!isPrivateUrl(url) || new URL(url).search) return [];
  return [{ baseUrl: url, model: set('localModelName') || null, keyName: keys().find((k) => k.baseUrl === url)?.name || null }];
}

/** The model to ask: the one named when it is there, else the Qwen4 it lists, else any Qwen. */
export function pickModel(ids, wanted = null) {
  const list = (ids || []).filter((x) => typeof x === 'string' && x);
  return (wanted && list.find((id) => id === wanted)) || list.find((id) => /qwen-?_?4/i.test(id)) || list.find((id) => /qwen/i.test(id)) || null;
}

const tooLong = () => new DOMException('far too long', 'QuotaExceededError'); // thrown inside a read, it ends the connection
/** An answer in one piece. */
async function readJson(res) {
  const words = new TextDecoder();
  let text = '';
  for await (const chunk of res.body) { text += words.decode(chunk, { stream: true }); if (text.length > LOCAL_MAX_ANSWER) throw tooLong(); }
  return JSON.parse(text);
}

/** The text of an answer that comes word by word (or whole, from a server that does not stream). heard: called when some of it came. */
async function readAnswer(res, heard) {
  if (!/event-stream/i.test(res.headers.get('content-type') || '')) return (await readJson(res))?.choices?.[0]?.message?.content;
  const words = new TextDecoder();
  let rest = '';
  let text = '';
  const line = (l) => {
    if (!l.startsWith('data:')) return; // ': ping' is no answer
    let d = null;
    try { d = JSON.parse(l.slice(5))?.choices?.[0]?.delta; } catch { return; }
    if (d?.content || d?.reasoning_content) heard();
    if (typeof d?.content === 'string') text += d.content;
  };
  for await (const chunk of res.body) {
    const lines = (rest + words.decode(chunk, { stream: true })).split('\n');
    rest = lines.pop();
    lines.forEach(line);
    if (rest.length + text.length > LOCAL_MAX_ANSWER) throw tooLong();
  }
  line(rest);
  return text;
}

/** One answer from the first server that runs, or null. The prompt and the answer are never logged. */
export async function runLocalSummary(prompt, { servers = [], fetchFn = fetch, pair = modelPairFor, findMs = LOCAL_FIND_MS, timeoutMs = LOCAL_TIMEOUT_MS, quietMs = LOCAL_QUIET_MS, log = () => {} } = {}) {
  for (const s of servers) {
    if (!isPrivateUrl(s.baseUrl) || resting.get(s.baseUrl) > Date.now()) continue;
    const saved = s.keyName ? pair(s.keyName) : null;
    const where = new URL(s.baseUrl).host; // all a log line says of it
    const headers = { 'content-type': 'application/json', ...(saved && saved.baseUrl === s.baseUrl ? { authorization: `Bearer ${saved.key}` } : {}) };
    const quiet = new AbortController();
    // redirect 'error': an answer that points elsewhere must not take the thread, or the key, along.
    const ask = (path, ms, init = {}) => fetchFn(`${s.baseUrl}${path}`, { ...init, headers, redirect: 'error', signal: AbortSignal.any([AbortSignal.timeout(ms), quiet.signal]) });
    let timer = null;
    const listen = () => { clearTimeout(timer); timer = setTimeout(() => { resting.set(s.baseUrl, Date.now() + LOCAL_REST_MS); quiet.abort(new DOMException('silent', 'TimeoutError')); }, quietMs); };
    const mine = asking.get(s.baseUrl) || asking.set(s.baseUrl, new Set()).get(s.baseUrl);
    const heard = () => { for (const again of mine) again(); };
    try {
      const listed = await ask('/models', findMs);
      if (!listed.ok) { log(`local model: ${where} answered ${listed.status}`); continue; }
      const j = await readJson(listed);
      const model = pickModel((Array.isArray(j?.data) ? j.data : []).map((m) => m?.id), s.model);
      if (!model) { log(`local model: ${where} lists no Qwen`); continue; }
      mine.add(listen);
      listen();
      const res = await ask('/chat/completions', timeoutMs, {
        method: 'POST',
        body: JSON.stringify({ model, stream: true, temperature: 0.2, max_tokens: 2400, messages: [{ role: 'user', content: prompt }], chat_template_kwargs: { enable_thinking: false } }),
      });
      if (!res.ok) { log(`local model: ${where} answered ${res.status}`); continue; }
      const text = await readAnswer(res, heard);
      if (typeof text === 'string' && text.trim()) return text;
    } catch (e) { log(`local model: ${where} did not answer (${e.name === 'TimeoutError' ? 'too slow' : e.cause?.code || e.name})`); } finally { mine.delete(listen); clearTimeout(timer); }
  }
  return null;
}
