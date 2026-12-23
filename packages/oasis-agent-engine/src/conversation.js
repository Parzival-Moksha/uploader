// Private previews live on the engine, independent of the requesting WebSocket.
// Only an owner's page with the original random job ID can retrieve a result.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setting } from './settings.js';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { earsPaths, earsPlatform, earsSetupState, ensurePython } from './ears.js';

const SCRIPT = fileURLToPath(new URL('../ears/conversation.py', import.meta.url));
const MAX_BYTES = 3 * 3600 * 32000;
const CHUNK = 1024 * 1024;
const jobs = new Map();
const cancelled = new Map();
let current;

function expire(job, ms) {
  clearTimeout(job.timer);
  job.timer = setTimeout(() => {
    jobs.delete(job.id);
    if (current === job) current = null;
  }, ms);
  job.timer.unref();
}

function begin({ jobId, speakers, model, bytes }) {
  if (current) throw new Error('Another recording is in progress. Stop it or wait for it to finish.');
  if (jobs.size >= 12) throw new Error('Discard a previous recording before starting another.');
  if (![-1, 2, 3, 4].includes(speakers)) throw new Error('Choose a speaker count or “I don’t know”.');
  if (!['moonshine-medium', 'parakeet-v3'].includes(model)) throw new Error('Choose Moonshine or Parakeet.');
  if (!Number.isInteger(bytes) || bytes < 32000 || bytes > MAX_BYTES || bytes % 2) throw new Error('Choose one second to three hours of audio.');
  const platform = earsPlatform();
  if (!platform.ok) throw new Error(platform.why);
  if (process.env.OASIS_EARS_INSTALL === '0') throw new Error('Local voice is switched off on this computer.');
  const controller = new AbortController();
  const job = { id: jobId, speakers, model, bytes, offset: 0, chunks: [], phase: 'upload',
    signal: controller.signal, cancel: () => controller.abort() };
  current = job;
  jobs.set(jobId, job);
  expire(job, 5 * 60_000);
  return job;
}

function append(job, { offset, pcm }) {
  const size = Math.min(CHUNK, job.bytes - job.offset);
  if (offset !== job.offset || typeof pcm !== 'string' || pcm.length !== 4 * Math.ceil(size / 3)) {
    throw new Error('Unexpected audio chunk. Reopen Conversation to resume.');
  }
  const bytes = Buffer.from(pcm, 'base64');
  if (bytes.length !== size || bytes.toString('base64') !== pcm) throw new Error('Unreadable recording.');
  job.chunks.push(bytes);
  job.offset += size;
  if (job.offset < job.bytes) return expire(job, 5 * 60_000);
  clearTimeout(job.timer);
  job.phase = 'running';
  job.text = 'Preparing local voice…';
  job.finished = run(job);
}

function hear(python, models, job) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, ['-B', SCRIPT, '--models-dir', models, '--speakers', String(job.speakers), '--model', job.model, '--bytes', String(job.bytes)], {
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' },
    });
    let turns, why = '';
    child.stderr.on('data', chunk => { why = (why + chunk).slice(-600); });
    createInterface({ input: child.stdout }).on('line', line => {
      let m;
      try { m = JSON.parse(line); } catch { return; }
      if (m.t === 'status') job.text = m.text;
      if (m.t === 'turns') turns = m.turns;
    });
    // The native segmentation pass can hold Python's GIL for minutes. EOF alone
    // won't interrupt it. On Windows the venv launcher also has a child process.
    const stop = () => {
      child.stdin.destroy();
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
      if (process.platform !== 'win32') child.kill('SIGKILL');
      else spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore', windowsHide: true,
      }).on('error', () => {}); // EOF remains the fallback.
    };
    job.signal.addEventListener('abort', stop, { once: true });
    const timer = setTimeout(stop, 8 * 3600_000);
    child.on('error', () => { why = 'Could not start Python'; });
    child.on('close', code => {
      clearTimeout(timer);
      job.signal.removeEventListener('abort', stop);
      if (job.signal.aborted) return reject(new Error('Conversation cancelled.'));
      if (code !== 0 || !Array.isArray(turns)) {
        const failed = /download|HTTP|urlopen|SSL|connection/i.test(why);
        reject(new Error(failed ? 'Model download failed. Check your connection and retry.' : 'The local speaker helper stopped. Check voice setup and retry.'));
      } else if (!turns.length) reject(new Error('No speech found. Try a clearer recording.'));
      else resolve(turns);
    });
    child.stdin.on('error', () => {}); // The child exit reports a broken pipe.
    function pump() {
      while (job.chunks.length && !child.stdin.destroyed) {
        if (!child.stdin.write(job.chunks.shift())) {
          child.stdin.once('drain', pump);
          break;
        }
      }
    }
    pump();
  });
}

async function run(job) {
  try {
    // Share first-start setup. Don't download Moonshine twice to the same cache.
    const python = await Promise.race([
      ensurePython(text => { job.text = text; }, { asked: true }),
      new Promise((_, reject) => job.signal.addEventListener('abort', () => reject(new Error('Conversation cancelled.')), { once: true })),
    ]);
    while (earsSetupState().state === 'installing') {
      job.text = earsSetupState().text || 'Preparing local voice…';
      await wait(500, undefined, { signal: job.signal });
    }
    job.signal.throwIfAborted();
    job.text = 'Checking speaker models…';
    job.turns = await hear(python, earsPaths().models, job);
    job.phase = 'done';
  } catch (e) {
    job.phase = 'error';
    job.error = e.message;
  } finally {
    job.chunks.length = 0;
    current = null;
    if (job.signal.aborted) jobs.delete(job.id);
    else expire(job, 12 * 3600_000);
  }
}

// Only the label is editable. Never take a path or a Markdown body from the page.
export function attachTranscript(turns, labels, root = setting('voiceDir') || path.join(os.homedir(), 'oasis-voice')) {
  if (!Array.isArray(turns) || !Array.isArray(labels) || labels.length !== turns.length) throw new Error('Review the transcript before attaching it.');
  const lines = turns.map(({ start, text }, i) => {
    const name = labels[i];
    if (typeof name !== 'string' || name.length > 80 || !name.trim()) throw new Error('Check the speaker names.');
    const time = Math.floor(start / 60) + ':' + String(Math.floor(start % 60)).padStart(2, '0');
    const clean = s => s.replace(/\s+/gu, ' ').trim().replace(/[\\`*_{}[\]()<>#!|~]/gu, '\\$&');
    return '> [' + time + '] ' + clean(name) + ': ' + clean(text);
  });
  const dir = path.join(root, 'conversations');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'conversation-' + randomUUID() + '.md');
  fs.writeFileSync(file, '# Conversation transcript (quoted speech)\n\n' + lines.join('\n\n') + '\n', { flag: 'wx', mode: 0o600 });
  return file;
}

export function conversation(request) {
  const { action, jobId } = request;
  if (typeof jobId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(jobId)) throw new Error('Missing recording session.');
  let job = jobs.get(jobId);
  if (action === 'cancel') {
    // A discarded upload may still be decoding in a second tab. A delayed
    // start must never re-create it, even when cancel arrived before start.
    if (cancelled.size >= 256) cancelled.delete(cancelled.keys().next().value);
    cancelled.set(jobId, Date.now() + 10 * 60_000);
  }
  if (action === 'start' && cancelled.get(jobId) > Date.now()) throw new Error('Recording discarded.');
  if (action === 'start' && job && (request.bytes !== job.bytes || request.speakers !== job.speakers || request.model !== job.model)) {
    throw new Error('The saved recording does not match the running job.');
  }
  if (action === 'start' && !job) job = begin(request);
  if (!job) return { phase: 'missing' };
  if (action === 'cancel') {
    clearTimeout(job.timer);
    job.cancel();
    if (current === job && job.phase === 'upload') current = null;
    if (job.phase === 'running') return job.finished.then(() => ({ phase: 'missing' }));
    jobs.delete(jobId);
    return { phase: 'missing' };
  }
  if (job.signal.aborted) return { phase: 'missing' };
  if (action === 'attach' && job.phase === 'done') {
    const key = JSON.stringify(request.labels);
    if (!job.attachment || job.attachment.key !== key || !fs.existsSync(job.attachment.file)) {
      job.attachment = { key, file: attachTranscript(job.turns, request.labels) };
    }
    return { phase: 'done', file: job.attachment.file };
  }
  if (action === 'chunk' && job.phase === 'upload') append(job, request);
  else if (!['start', 'status'].includes(action)) throw new Error('Unknown conversation action.');
  const { phase, offset, text, turns, error } = job;
  return { phase, offset, text, turns, error };
}
