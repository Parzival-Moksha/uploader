// The helper that hears voice messages, kept loaded between them (the owner, 22 Dec 19:14: he presses send and nothing
// happens for 20 to 30 seconds). Every message used to start its own Python, import torch, load the model and throw it
// all away: 30 s cold and 7 s from the disk cache, before the first word was heard. Now the page says when he starts
// RECORDING (prepare), the model loads while he talks, and it stays for ten minutes after the last message.
//
// - One warm helper, for the model and the device last asked for. A second message while it hears one gets a helper of
//   its own, let go afterwards, exactly as every message had before: neither waits for the other.
// - A warm helper that fails (it can have gone stale: the laptop slept, the driver restarted) costs one retry with a
//   fresh one; only when that fails too does the caller fall back to another model.
// - In the headset it leaves the graphics card (looked at every few seconds while it is loaded there and idle); a
//   recording under way then gets the model on the processor instead.
// - On the graphics card it also hears a recording while he still talks (earlyPiece): the page passes on the recorder's
//   pieces, and when he sends, only the end is left (takeover). The whole recording arrives with the message all the
//   same: only when what was heard early is exactly its beginning do those words count, else it is heard as a whole.
// - Below normal priority while nobody waits, normal while he waits for his own words (the caller says).
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import os from 'node:os';
import { createHash } from 'node:crypto';

export const WARM_IDLE_MS = 10 * 60_000;
const VR_LOOK_MS = 5000;
/** A recorder gives a piece every second: this long without one, nobody is recording; that long, it is given up. */
const PIECE_LATE_MS = 5000;
const EARLY_STALE_MS = 2 * 60_000;
const PIECE = 6400; // whole 200 ms pieces of 16-bit samples

const LEVELS = { normal: os.constants.priority.PRIORITY_NORMAL, below: os.constants.priority.PRIORITY_BELOW_NORMAL };
const setLevel = (pid, level) => { try { os.setPriority(pid, LEVELS[level]); } catch { /* gone, or as it was */ } };

/** One helper process: loads its model once and hears one recording at a time. */
class Helper {
  constructor(spec, { spawnHelper, setPriority, log }) {
    this.spec = spec;
    this.dead = false;
    this.ready = false;
    this.device = null;
    this.job = null;
    this.heard = 0;
    this.sid = 0;
    this.level = 'below';
    this.pids = new Set();
    this.setPriority = setPriority;
    this.errTail = '';
    this.whenReady = new Promise((resolve) => { this.markReady = resolve; });
    const child = this.child = spawnHelper(spec);
    if (child.pid) { this.pids.add(child.pid); setPriority(child.pid, this.level); }
    child.stdin.on('error', () => { /* it is gone: the exit says so */ });
    child.on('error', (e) => this.fail(`the voice helper did not start (${e.code || e.message})`));
    child.on('exit', (code) => this.fail(`the voice helper stopped (${code ?? '?'})${this.errTail.trim() ? `: ${this.errTail.trim().split('\n').pop().slice(0, 200)}` : ''}`));
    child.stderr.on('data', (d) => { this.errTail = (this.errTail + d).slice(-600); });
    // Cohere says where it runs and what each piece cost (the graphics card's peak memory): into the engine's log
    readline.createInterface({ input: child.stderr }).on('line', (l) => { if (l.startsWith('cohere: ')) log?.(`voice message: ${l}`); });
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      this.onMessage(m);
    });
  }

  onMessage(m) {
    // The Python in a venv is a small starter with the real one as its child: the real one says who it is, for its priority.
    if (m.t === 'pid' && Number.isInteger(m.pid)) { this.pids.add(m.pid); this.setPriority(m.pid, this.level); return; }
    if (m.t === 'ready') { this.ready = true; this.device = m.device || null; this.markReady(); return; }
    if (m.t === 'error') { this.fail(`the voice helper: ${String(m.text || '').slice(0, 160)}`); return; }
    const job = this.job;
    if (!job || m.sid !== job.sid) return;
    if (m.t === 'final') job.lines.set(m.line, m.text);
    else if (m.t === 'stopped') {
      this.device = m.device || this.device;
      const text = [...job.lines.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]).filter(Boolean).join(' ').trim();
      job.done(null, { text, audioS: m.audio_s });
    }
  }

  /** It is of no more use: the message it was hearing fails, and it goes. */
  fail(why) {
    if (this.dead) return;
    this.error = why;
    this.markReady();
    this.quit();
    this.job?.done(new Error(why));
  }

  /** Let it go: its memory comes back. Loading or hung, it is ended after two seconds. */
  quit() {
    if (this.dead) return;
    this.dead = true;
    try { this.child.stdin.write(`${JSON.stringify({ t: 'quit' })}\n`); } catch { /* gone */ }
    const t = setTimeout(() => { try { this.child.kill(); } catch { /* gone */ } }, 2000);
    this.child.once('exit', () => clearTimeout(t));
  }

  priority(level) {
    this.level = level;
    for (const pid of this.pids) this.setPriority(pid, level);
  }

  /** Written, and waits while its pipe is full; also wakes up when it dies. */
  send(msg) {
    return new Promise((resolve) => {
      const { child } = this;
      if (this.dead || child.stdin.write(`${JSON.stringify(msg)}\n`)) { resolve(); return; }
      const go = () => { child.stdin.off('drain', go); child.off('exit', go); resolve(); };
      child.stdin.on('drain', go);
      child.on('exit', go);
    });
  }

  /** One recording (16 kHz mono 16-bit samples from `decode`) through the model -> { text, audioS, waitedMs }. */
  hear(decode, { timeoutMs = null, level }) {
    const t0 = Date.now();
    this.priority(level);
    return new Promise((resolve, reject) => {
      const sid = ++this.sid;
      let source = null;
      let waitedMs = 0;
      let timer = null;
      const done = (err, value) => {
        if (this.job?.sid !== sid) return;
        this.job = null;
        this.heard += 1;
        clearTimeout(timer);
        source?.stop();
        this.priority('below');
        if (err) reject(err); else resolve({ ...value, waitedMs });
      };
      /** From now on somebody waits for it. */
      const limit = (ms) => {
        timer = setTimeout(() => {
          const late = new Error('the local transcription took too long');
          late.tooLong = true;
          this.quit();
          done(late);
        }, ms);
      };
      this.job = { sid, lines: new Map(), done, limit };
      if (timeoutMs) limit(timeoutMs);
      (async () => {
        await this.whenReady;
        if (this.job?.sid !== sid) return;
        if (this.dead) { done(new Error(this.error || 'the voice helper stopped')); return; }
        waitedMs = Date.now() - t0;
        await this.send({ t: 'start', sid, lang: 'en' });
        source = decode(level);
        if (this.job?.sid !== sid) { source.stop(); return; }
        let rest = Buffer.alloc(0);
        // Checked again after every send (Merge Goat's HOLD on 5e76f766): a send can wait on a full pipe, and a recording
        // dropped meanwhile must not feed its remaining pieces, or its stop, into the next one (they carry no sid).
        for await (const chunk of source.pcm) {
          if (this.job?.sid !== sid) return;
          const all = rest.length ? Buffer.concat([rest, chunk]) : chunk;
          const even = all.length - (all.length % PIECE);
          for (let o = 0; o < even; o += PIECE) {
            await this.send({ t: 'audio', pcm: all.subarray(o, o + PIECE).toString('base64') });
            if (this.job?.sid !== sid) return;
          }
          rest = all.subarray(even);
        }
        if (this.job?.sid !== sid) return;
        if (rest.length > 1) await this.send({ t: 'audio', pcm: rest.subarray(0, rest.length - (rest.length % 2)).toString('base64') });
        if (this.job?.sid !== sid) return;
        await this.send({ t: 'stop' });
      })().catch((e) => { if (this.job?.sid !== sid) return; this.quit(); done(e); });
    });
  }

  /** The words of what it hears are not wanted any more; it stays loaded. */
  cancel() {
    if (!this.job) return;
    this.job.done(new Error('not wanted any more'));
    void this.send({ t: 'cancel' });
  }
}

const sameSpec = (a, b) => a.model === b.model && a.device === b.device && a.threads === b.threads && a.python === b.python && a.models === b.models;

/**
 * The warm helper and its rules. spawnHelper(spec) starts ears.py (scribe.js); inHeadset() is ears.js headsetStreaming;
 * a spec is { model, device, threads, python, models }.
 */
export function createMessageEars({ spawnHelper, inHeadset = () => false, setPriority = setLevel, idleMs = WARM_IDLE_MS, lookMs = VR_LOOK_MS }) {
  let warm = null;
  let idle = null;
  let look = null;
  /** What to load instead if he puts the headset on while he records: the last prepare's, until a message takes it. */
  let recording = null;
  let log = null;
  /** The recording being heard while he talks: { take, spec, helper, stream, seq, bytes, hash, at, stale, heard }. */
  let early = null;

  const dropEarly = () => {
    if (!early) return;
    const { helper, stream, stale } = early;
    early = null;
    clearTimeout(stale);
    stream.stop();
    helper.cancel();
  };
  const release = () => {
    dropEarly();
    clearTimeout(idle);
    clearInterval(look);
    warm?.quit();
    warm = null;
  };
  /** Ten minutes from now it goes, unless something asks for it again; hearing a long message is no quiet time. */
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(() => { if (warm?.job) { touch(); return; } recording = null; release(); }, idleMs);
    idle.unref?.();
  };
  const watchHeadset = () => {
    clearInterval(look);
    if (warm?.spec.device !== 'cuda') return;
    look = setInterval(() => {
      if (!warm || warm.dead || (warm.job && !early) || !inHeadset()) return;
      const next = recording;
      log?.('voice message: the headset is on: the model leaves the graphics card');
      release();
      if (next?.headset) keep(next.headset);
    }, lookMs);
    look.unref?.();
  };
  const keep = (spec) => {
    if (warm && !warm.dead && sameSpec(warm.spec, spec)) { touch(); return warm; }
    release();
    warm = new Helper(spec, { spawnHelper, setPriority, log: (m) => log?.(m) });
    touch();
    watchHeadset();
    return warm;
  };

  return {
    /** He started recording (said again every few minutes while he talks): load the model now. headset: the spec to load
     *  instead if he puts the headset on meanwhile. Nothing waits for it, and a cancelled recording needs no word. */
    prepare(spec, { headset = null, log: l } = {}) {
      if (l) log = l;
      recording = { headset };
      // Hearing a message right now: it stays loaded anyway (another model asked for waits for its own message).
      if (warm?.job) { touch(); return { warming: !warm.ready, ready: warm.ready }; }
      const h = keep(spec);
      return { warming: !h.ready, ready: h.ready };
    },

    /** One recording. keepWarm false: a helper of its own, let go at once (the fallback models). */
    async hear(spec, decode, { timeoutMs, level = 'normal', keepWarm = true, log: l } = {}) {
      if (l) log = l;
      recording = null;
      // What was being heard early is another recording. Nobody records it any more: its helper is free for this one.
      if (early && Date.now() - early.at > PIECE_LATE_MS) dropEarly();
      const once = async (own) => {
        const h = own ? new Helper(spec, { spawnHelper, setPriority, log: (m) => log?.(m) }) : keep(spec);
        try {
          const r = await h.hear(decode, { timeoutMs, level });
          // The card ran out of memory and it moved to the processor: the next message starts on the card again.
          if (own || (spec.device === 'cuda' && h.device === 'cpu')) { h.quit(); if (warm === h) release(); } else if (warm === h) touch();
          return r;
        } catch (e) {
          h.quit();
          if (warm === h) release();
          throw e;
        }
      };
      if (!keepWarm || warm?.job) return once(true);
      const loadedBefore = Boolean(warm && !warm.dead && sameSpec(warm.spec, spec));
      try {
        return await once(false);
      } catch (e) {
        if (!loadedBefore || e.tooLong) throw e;
        log?.(`voice message: the loaded model failed (${String(e.message).slice(0, 160)}); once more with a fresh one`);
        return once(Boolean(warm?.job));
      }
    },

    /**
     * The next piece of a recording he is still making. open() -> { pcm, whole, write, end, stop }: the decoder, fed as he
     * talks (whole: a promise, true when it got through everything). False: not heard early (any more), and the page need not send the rest; the message is heard as a whole.
     */
    earlyPiece(spec, { take, seq, data, open }) {
      if (seq === 0 && early?.take !== take) {
        dropEarly();
        if (warm?.job) return false; // it hears a message
        const helper = keep(spec);
        const stream = open();
        const heard = helper.hear(() => stream, { level: 'below' });
        early = { take, spec, helper, stream, seq: 0, bytes: 0, hash: createHash('sha256'), at: 0, stale: null, heard };
        const mine = early;
        // Over before he sent it: it failed, or the decoder broke off. Either way these are not all his words.
        const over = () => { if (early === mine) { early = null; clearTimeout(mine.stale); mine.stream.stop(); } };
        heard.then(over, over);
      }
      if (!early || early.take !== take) return false;
      if (early.seq !== seq) { dropEarly(); return false; }
      early.seq += 1;
      early.bytes += data.length;
      early.hash.update(data);
      early.at = Date.now();
      early.stream.write(data);
      clearTimeout(early.stale);
      early.stale = setTimeout(dropEarly, EARLY_STALE_MS);
      early.stale.unref?.();
      return true;
    },

    /** He threw the recording away. */
    earlyCancel(take) { if (early?.take === take) dropEarly(); },

    /**
     * He sent it: `audio` is the whole recording. When it begins with exactly what was heard early, only its end is
     * still to hear -> { text, audioS }; null: hear it as a whole (nothing was heard early, another model or device now,
     * the helper failed, no words). Throws only when the time ran out.
     */
    async takeover(spec, audio, { timeoutMs, level = 'normal' }) {
      const e = early;
      if (!e || !audio || !e.bytes || audio.length < e.bytes || !sameSpec(e.spec, spec)) return null;
      if (createHash('sha256').update(audio.subarray(0, e.bytes)).digest('hex') !== e.hash.copy().digest('hex')) return null;
      early = null;
      recording = null;
      clearTimeout(e.stale);
      e.helper.job?.limit(timeoutMs);
      e.helper.priority(level);
      if (audio.length > e.bytes) e.stream.write(audio.subarray(e.bytes));
      e.stream.end();
      try {
        const r = await e.heard;
        if (warm === e.helper) { if (spec.device === 'cuda' && e.helper.device === 'cpu') release(); else touch(); }
        return r.text && await e.stream.whole ? r : null;
      } catch (err) {
        if (warm === e.helper) release();
        if (err.tooLong) throw err;
        log?.(`voice message: hearing it early failed (${String(err.message).slice(0, 160)}); hearing it as a whole`);
        return null;
      }
    },

    /** Loaded or loading now, and where: for the tests and the measurements. */
    state() { return warm && !warm.dead ? { model: warm.spec.model, device: warm.spec.device, ready: warm.ready, busy: Boolean(warm.job), heard: warm.heard } : null; },
    stop() { recording = null; release(); },
  };
}
