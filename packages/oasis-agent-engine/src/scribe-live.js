// Live dictation through ElevenLabs (Scribe Realtime). The same /listen protocol as ears.js, so the page doesn't care
// which one types: the page asks for it with ?engine=elevenlabs (Settings → Sound → Voice typing; local Moonshine is
// the other choice). The engine opens ElevenLabs' realtime socket with the key (readScribeKey, the one voice messages
// and Telegram use; it never reaches the page), forwards the page's 16 kHz PCM pieces, and turns ElevenLabs' events
// into ears.py's lines:
//   session_started       -> {"t":"ready"}
//   partial_transcript    -> {"t":"partial","line":n,"text":…}   the segment so far (a later one replaces it)
//   committed_transcript  -> {"t":"final","line":n,"text":…}     settled after a pause (VAD), then the next line
// On "stop" it commits what is left, waits for those last words, and answers "stopped".
// A session that does not open (refused, busy, broken off, no answer) costs this dictation only: the page is told why, and
// local typing takes over with the sound so far when it is set up (order 1911: one busy answer used to end the engine).
import WebSocket from 'ws';
import { readScribeKey } from './telegram.js';

const REALTIME_URL = process.env.OASIS_LIVE_SCRIBE_URL || 'wss://api.elevenlabs.io/v1/speech-to-text/realtime';
// scribe_v3_live: first words after about a second and a fresh line every ~0.3 s (scribe_v2_realtime: ~2.4 s, ~1 s).
export const LIVE_SCRIBE_MODEL = process.env.OASIS_LIVE_SCRIBE_MODEL || 'scribe_v3_live';
/** Names it should hear right (the same ones voice messages pass to Scribe). */
const KEYTERMS = ['Anorak', 'Oasis'];
/** After "stop": the last words get this long at most. */
const SETTLE_MAX_MS = 5000;
/** After "stop": this long with nothing new means the words are in (shorter once a line has settled). */
const SETTLE_QUIET_MS = 700;
const SETTLE_AFTER_FINAL_MS = 150;
const RATE = 16000;
/** New ElevenLabs sessions one dictation may open after one ended under it. */
const MAX_RECONNECTS = 20;
/** A session gets this long to open; once he has stopped talking, only the short one. */
const START_MAX_MS = Number(process.env.OASIS_LIVE_SCRIBE_START_MS) || 6000;
const START_STOPPED_MS = 2000;
/** Sessions in a row that may fail to open: with local typing ready to take over, and without (about 8 s of trying). */
const START_TRIES_LOCAL = 2;
const START_TRIES = 8;
/**
 * Why a dictation leaves ElevenLabs: what happened, and what he can do when nothing takes over. Always words of ours, on
 * the page and in the log: what the service or the connection says of an error can hold the key (Sol, 1 Jan).
 */
const BUSY = ['ElevenLabs is busy right now', 'try again in a moment'];
const SILENT = ['ElevenLabs does not answer', 'try again in a moment'];
const BROKEN = ['The connection to ElevenLabs broke off', 'try again in a moment'];
const NO_KEY = ['ElevenLabs refused the key', 'check it in Settings > Sound'];
const NO_CREDIT = ['The ElevenLabs credit is used up', 'add some there, or pick another voice in Settings > Sound'];
const refused = (status) => (status === 401 ? NO_KEY : status === 402 ? NO_CREDIT
  : [`ElevenLabs refused voice typing (HTTP ${status})`, 'check the key, or pick another voice, in Settings > Sound']);
/** Refusals a new session can't fix. */
const FATAL_TYPES = {
  auth_error: NO_KEY,
  quota_exceeded: NO_CREDIT,
  unaccepted_terms: ['ElevenLabs wants its terms accepted first', 'sign in there once, or pick another voice in Settings > Sound'],
  invalid_request: refused(400),
};

export function hasLiveScribe() {
  return Boolean(readScribeKey());
}

export function liveScribeParams(lang) {
  const params = new URLSearchParams({ model_id: LIVE_SCRIBE_MODEL, audio_format: 'pcm_16000', commit_strategy: 'vad' });
  if (lang && lang !== 'auto') params.set('language_code', lang);
  for (const term of KEYTERMS) params.append('keyterms', term);
  return params;
}

/** One dictation per page socket. local() -> what types on this computer (ears.js listen, given a socket), or null. */
export function listenScribe(ws, url, log, { key = readScribeKey(), endpoint = REALTIME_URL, local = () => null } = {}) {
  const lang = (url.searchParams.get('lang') || 'en').slice(0, 8);
  const json = (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); };
  const chunk = (pcm, commit = false) => JSON.stringify({
    message_type: 'input_audio_chunk',
    audio_base_64: pcm ? pcm.toString('base64') : '',
    commit,
    sample_rate: RATE,
  });

  let started = false; // the current ElevenLabs session is up
  let everStarted = false;
  let stopped = false;
  let finished = false;
  let line = 0;
  let partial = '';
  let audioBytes = 0;
  let settleQuiet = null;
  let settleMax = null;
  let reconnects = 0;
  let unopened = 0; // sessions in a row that did not open
  let opening = null;
  let upstream = null;
  const pending = [];

  // Closing a session that is still opening is an 'error' event of its own, and one that nobody hears ends the engine.
  const drop = () => {
    clearTimeout(opening);
    clearTimeout(settleQuiet);
    clearTimeout(settleMax);
    if (!upstream) return;
    upstream.removeAllListeners();
    upstream.on('error', () => { /* it is over */ });
    try { upstream.close(); } catch { /* gone */ }
  };
  const finish = (why) => {
    if (finished) return;
    finished = true;
    // Words heard but never committed are still the owner's words: keep them.
    if (partial.trim()) json({ t: 'final', line, text: partial.trim() });
    partial = '';
    if (why) json({ t: 'error', text: why });
    json({ t: 'stopped', audio_s: Math.round((audioBytes / (RATE * 2)) * 10) / 10 });
    drop();
    setTimeout(() => { try { ws.close(); } catch { /* gone */ } }, 50);
  };
  // ElevenLabs will not type this: local typing goes on with the sound that waits, its lines after the ones so far.
  const giveUp = ([what, todo]) => {
    if (finished) return;
    if (stopped && !pending.length) return finish(); // all he said is in
    const listen = ws.readyState === 1 && local();
    log?.(`ears(elevenlabs): ${what}${listen ? ': local typing takes over' : ''}`);
    if (!listen) return finish(`${what}: ${todo}.`);
    finished = true;
    drop();
    if (partial.trim()) { json({ t: 'final', line, text: partial.trim() }); line += 1; }
    json({ t: 'error', text: `${what}: your words are typed on this computer instead.` });
    let hear = null;
    const side = {
      get readyState() { return ws.readyState; },
      send(text) { const m = JSON.parse(text); json(typeof m.line === 'number' ? { ...m, line: m.line + line } : m); },
      close() { ws.close(); },
      on(name, handler) {
        ws.on(name, handler);
        if (name !== 'message') return;
        hear = handler;
        for (const b of pending.splice(0)) handler(b, true);
      },
    };
    const before = stopped;
    listen(side).then(() => { if (before) hear?.('{"t":"stop"}', false); }).catch((e) => {
      json({ t: 'error', text: `${what}, and typing on this computer did not start: ${e.message}` });
      ws.close();
    });
  };
  // After "stop", every message pushes the end back a little; nothing for a moment means done.
  const settleSoon = (ms = SETTLE_QUIET_MS) => {
    clearTimeout(settleQuiet);
    settleQuiet = setTimeout(() => finish(), ms);
  };
  const commitAndSettle = () => {
    if (upstream?.readyState === WebSocket.OPEN) upstream.send(chunk(null, true));
    settleMax = setTimeout(() => finish(), SETTLE_MAX_MS);
    // Nothing waiting to be committed: only the last ~100 ms can still turn into words.
    if (!partial.trim()) settleSoon();
  };

  // ElevenLabs ending a session (its time limit, a hiccup, a dropped socket) must not end the owner's dictation:
  // keep the half-spoken line, open a new session and go on (the page streams on; audio waits meanwhile).
  // A refusal that a new session can't fix (key, quota, terms, bad request) ends it, and so do sessions that do not open.
  const reconnect = (words = BROKEN, status = '') => {
    if (finished) return;
    if (!started) unopened += words === SILENT ? START_TRIES / 2 : 1; // no answer: the waiting was long enough
    if (stopped || reconnects >= MAX_RECONNECTS || unopened >= (local() ? START_TRIES_LOCAL : START_TRIES)) return giveUp(words);
    reconnects += 1;
    started = false;
    if (partial.trim()) { json({ t: 'final', line, text: partial.trim() }); line += 1; }
    partial = '';
    log?.(`ears(elevenlabs): ${words[0]}${status && ` (HTTP ${status})`}, reconnecting ${reconnects}/${MAX_RECONNECTS}`);
    if (unopened === 1) json({ t: 'status', text: `${words[0]}: trying again…` });
    drop();
    setTimeout(connect, 300 * Math.max(1, unopened));
  };
  const openWithin = (ms) => {
    clearTimeout(opening);
    opening = setTimeout(() => reconnect(SILENT), ms);
  };

  const connect = () => {
    if (finished) return;
    let socket;
    try {
      socket = new WebSocket(`${endpoint}?${liveScribeParams(lang)}`, { headers: { 'xi-api-key': key } });
    } catch { // a key with a sign in it that no key has
      log?.('ears(elevenlabs): the key has a sign in it that no key has');
      return giveUp(NO_KEY);
    }
    upstream = socket;
    openWithin(stopped ? START_STOPPED_MS : START_MAX_MS);
    const current = () => upstream === socket;
    socket.on('message', (raw) => {
      if (!current() || finished) return;
      let m;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (!m || typeof m !== 'object') return;
      const type = String(m.message_type || '');
      if (type === 'session_started') {
        started = true;
        clearTimeout(opening);
        if (!everStarted || unopened) json({ t: 'ready', model: `elevenlabs ${LIVE_SCRIBE_MODEL}`, warm: true });
        everStarted = true;
        unopened = 0;
        for (const b of pending.splice(0)) socket.send(chunk(b));
        if (stopped) commitAndSettle();
        return;
      }
      if (type === 'partial_transcript') {
        const text = String(m.text || '');
        if (!text && !partial) return; // keepalive
        partial = text;
        json({ t: 'partial', line, text });
        if (stopped) settleSoon();
        return;
      }
      if (type === 'committed_transcript') {
        const text = String(m.text || '').trim();
        partial = '';
        if (text) {
          json({ t: 'final', line, text });
          line += 1;
        }
        if (stopped) settleSoon(SETTLE_AFTER_FINAL_MS);
        return;
      }
      if (type === 'warning' || type === 'commit_throttled') { log?.(`ears(elevenlabs): ${type}`); return; }
      if (m.error || /error|exceeded|limit|overflow|exhausted|terms|insufficient|invalid/.test(type)) {
        if (Object.hasOwn(FATAL_TYPES, type)) return giveUp(FATAL_TYPES[type]);
        return reconnect(/limit|overflow|exhausted/.test(type) ? BUSY : BROKEN);
      }
    });
    socket.on('unexpected-response', (_req, res) => {
      if (!current()) return;
      const status = res.statusCode;
      if (status === 429 || status >= 500) return reconnect(BUSY, status);
      giveUp(refused(status));
    });
    socket.on('error', () => { if (current()) reconnect(); });
    socket.on('close', () => { if (current() && !finished) reconnect(); });
  };

  json({ t: 'status', text: 'Connecting to ElevenLabs…' });
  connect();

  ws.on('message', (data, isBinary) => {
    if (finished) return;
    if (isBinary) {
      const b = Buffer.isBuffer(data) ? data : Buffer.concat(data);
      audioBytes += b.length;
      if (started && upstream?.readyState === WebSocket.OPEN) upstream.send(chunk(b));
      else if (pending.length < 600) pending.push(b); // ~60 s while ElevenLabs answers (or a new session opens)
      return;
    }
    let m = {};
    try { m = JSON.parse(String(data)); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 'stop' && !stopped) {
      stopped = true;
      if (started) commitAndSettle();
      else openWithin(START_STOPPED_MS);
      // Not started yet: session_started commits; if it does not come, local typing hears what waits.
    }
  });
  ws.on('close', () => {
    stopped = true;
    finished = true;
    drop();
  });
}
