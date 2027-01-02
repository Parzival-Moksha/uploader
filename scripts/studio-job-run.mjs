#!/usr/bin/env node
// One Studio run in the background (Anorak 4 Dec 14:37; src/lib/studio/studio-job.ts has the whole story). Started
// detached by studio_run with one argument, its spec file (<studio>/runs/<job>.<verb>.spec.json, written by the page
// server): { runFile, cmd, args, cwd, timeoutMs, base, engine, agent, buildFile, buildBody }.
//   - runs the job's own program with that argument list (no shell), its window hidden;
//   - keeps the run file: runnerPid, pid, stage/done/left_s from '@@studio {...}' lines on stderr, the last lines;
//   - every 20 s while it runs, and at the end, asks the page (POST <base>/api/studio/land) to show the status line at
//     the Make Video station; at the end the same call places the results;
//   - then tells the Studio's agent through the engine, as the named sender Studio, unless studio_run already answered.
// Never throws out: whatever fails, the run file says so.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_DIR = path.join(HERE, '..', 'packages', 'oasis-agent-engine');
const SENDER = 'Studio';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LAND_RETRY_MS = Number(process.env.OASIS_STUDIO_LAND_RETRY_MS) || 30_000;
// The page's own local key (0.7.8 gate, 6 Dec: with the key on, as every installed copy has it, the page answered every
// land with 401, so a long job placed nothing and the button kept saying 'being made'; a short one only looked fine
// because the agent placed it by hand inside its 40 s call). The page server started this runner, so its env has the
// key; oasis.mjs's token file is the fallback.
function localKey() {
  const fromEnv = (process.env.OASIS_LOCAL_TOKEN || '').trim();
  if (fromEnv) return fromEnv;
  const file = process.env.OASIS_TOKEN_FILE || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'token');
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; }
}
const KEY = localKey();

const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
// The key goes only to a page on this machine (Merge Goat on 013019b2: loopback enforced, not just true by construction).
const LOOPBACK = (() => { try { return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(spec.base).hostname); } catch { return false; } })();
const PAGE_HEADERS = { 'content-type': 'application/json', ...(KEY && LOOPBACK ? { 'x-oasis-token': KEY } : {}) };
const read = () => { try { return JSON.parse(fs.readFileSync(spec.runFile, 'utf8')); } catch { return {}; } };
// This run's own token, as studio_run (or the job's runner) wrote it (0.7.8 release test, 7 Dec: a second run took the
// same run file two seconds later; the first runner kept writing into it and told the agent 'FAILED ... no answer' from
// the other run's half-made state). A run file with another token is no longer this runner's: it stops its program,
// writes nothing more, lands nothing and tells nothing.
const MY_TOKEN = read().token || null;
let child;
let superseded = false;
const mine = (r = read()) => !MY_TOKEN || r.token === MY_TOKEN;
let seq = 0;
/** Merge into the run file (whole, tmp + rename), reading it again first: studio_run may have set `answered`. */
function update(patch) {
  const cur = read();
  if (!mine(cur)) {
    if (!superseded) { superseded = true; try { child?.kill(); } catch { /* gone */ } }
    return cur;
  }
  const next = { ...cur, ...patch };
  const tmp = `${spec.runFile}.${process.pid}.${seq++}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(next, null, 1)); fs.renameSync(tmp, spec.runFile); } catch { /* next write */ }
  return next;
}
function figure(state) {
  if (!spec.buildFile || !spec.buildBody) return;
  try {
    const tmp = `${spec.buildFile}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...spec.buildBody, state, ...(state === 'running' && child?.pid ? { pid: child.pid } : {}) }));
    fs.renameSync(tmp, spec.buildFile);
  } catch { /* no figure */ }
}
let lastLandError = '';
async function land(phase) {
  for (let i = 0; i < (phase === 'end' ? 10 : 1); i++) {
    if (!mine()) return null;
    try {
      const r = await fetch(`${spec.base}/api/studio/land`, { method: 'POST', headers: PAGE_HEADERS, body: JSON.stringify({ runFile: path.basename(spec.runFile), token: MY_TOKEN ?? read().token, phase }), signal: AbortSignal.timeout(60_000) });
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      lastLandError = `the page answered ${r.status}${j?.error ? `: ${j.error}` : ''}`;
    } catch (e) { lastLandError = `the page did not answer (${e?.message || e})`; /* restarting: again in 30 s */ }
    if (phase === 'end') await sleep(LAND_RETRY_MS);
  }
  return null;
}

update({ runnerPid: process.pid, state: 'running' });
if (!mine()) process.exit(0);   // taken over before it began: nothing of it to run
let out = '';
let tail = [];
let errBuf = '';
try {
  child = spawn(spec.cmd, spec.args, { cwd: spec.cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
} catch (e) {
  update({ state: 'failed', error: `could not start: ${e.message}`, endedAt: Date.now() });
}
const progress = (line) => {
  const m = /^@@studio\s+(\{.*\})\s*$/.exec(line.trim());
  if (!m) { if (line.trim()) tail = [...tail, line.slice(0, 300)].slice(-10); return; }
  try {
    const o = JSON.parse(m[1]);
    update({
      stage: typeof o.stage === 'string' ? o.stage.slice(0, 30) : read().stage ?? null,
      done: typeof o.done === 'number' ? Math.max(0, Math.min(1, o.done)) : null,
      leftS: typeof o.left_s === 'number' && o.left_s >= 0 ? Math.round(o.left_s) : null,
    });
  } catch { /* not a progress line */ }
};
if (child) {
  update({ pid: child.pid ?? null });
  figure('running');
  child.stdout.on('data', (d) => { out = (out + d.toString('utf8')).slice(-200_000); });
  child.stderr.on('data', (d) => {
    errBuf += d.toString('utf8');
    const lines = errBuf.split(/\r?\n|\r/);
    errBuf = lines.pop() || '';
    for (const l of lines) progress(l);
  });
  const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } update({ error: `stopped after ${Math.round(spec.timeoutMs / 60_000)} min` }); }, spec.timeoutMs);
  const ticker = setInterval(() => { land('progress'); }, 20_000);
  land('progress');
  const code = await new Promise((resolve) => { child.on('error', (e) => resolve({ error: e.message })); child.on('close', (c) => resolve(c)); });
  clearTimeout(timer);
  clearInterval(ticker);
  const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let result = null;
  for (let i = lines.length - 1; i >= 0 && !result; i--) { if (lines[i].startsWith('{')) { try { const o = JSON.parse(lines[i]); if (o && typeof o === 'object' && !Array.isArray(o)) result = o; } catch { /* no */ } } }
  const lastLines = [...tail, ...lines.slice(-4)].slice(-10);
  const prior = read();
  const error = code && typeof code === 'object' ? `could not start: ${code.error}`   // a killed program closes with null (the timeout, a takeover)
    : result?.error ? String(result.error)
    : prior.error ? prior.error
    : code !== 0 ? `ended with code ${code}`
    : !result ? 'it ended without its answer line' : null;
  update({ state: error ? 'failed' : 'landing', error, result, lastLines, endedAt: Date.now() });
}
// Taken over while it ran: the other run lands, shows and tells; this one leaves the files and the figure to it.
if (!mine()) process.exit(0);
// Place the results (or show the failure) at the station, then the done/failed state.
const landed = read().state === 'landing' ? await land('end') : (await land('end'), null);
if (read().state === 'landing') {
  // Not placed is said, never silent: the run file, the agent's message and the station line all carry where the files are.
  update({ state: 'done', placed: Array.isArray(landed?.placed) ? landed.placed : [], ...(landed ? {} : { landError: lastLandError || 'the page did not answer' }) });
}
figure(read().state === 'done' ? 'done' : 'failed');
await land('progress');

// The thumbnails, by the runner too (0.7.8 gate, 6 Dec: with Thumbnail on, no run of the 4th try had one, because the
// thumbs call was left to the agent's turn after DONE). A job that ends done with thumbnail_next starts its thumbs run
// here, as studio_run would (its own run file and token, the same land that places studio-result-thumb), and waits for
// it; answered, so the agent gets no second message. The agent's own thumbs call with its words still replaces it.
await (async () => {
  const fin = read();
  if (!/\.job\.json$/.test(spec.runFile) || fin.state !== 'done' || !fin.result?.thumbnail_next) return;
  const job = path.basename(spec.runFile).split('.')[0];
  const runFile = path.join(path.dirname(spec.runFile), `${job}.thumbs.json`);
  // The agent's own thumbs run going (its runner alive, or just started and not yet with a pid): leave it be.
  try {
    const t = JSON.parse(fs.readFileSync(runFile, 'utf8'));
    const runnerUp = (() => { try { return Boolean(t.runnerPid) && (process.kill(t.runnerPid, 0), true); } catch (e) { return e?.code === 'EPERM'; } })();
    if ((t.state === 'running' || t.state === 'landing') && (runnerUp || (!t.runnerPid && Date.now() - (t.startedAt || 0) < 30_000))) return;
  } catch { /* none yet */ }
  const thumbsToken = crypto.randomBytes(16).toString('hex');
  try {
    fs.writeFileSync(runFile, JSON.stringify({ job, verb: 'thumbs', state: 'running', token: thumbsToken, startedAt: Date.now(), worldId: fin.worldId ?? null, answered: true }, null, 1));
    const specFile = runFile.replace(/\.json$/, '.spec.json');
    fs.writeFileSync(specFile, JSON.stringify({ ...spec, runFile, args: spec.args.map((a) => (a === '--job-file' ? '--thumbs' : a)), timeoutMs: 5 * 60_000, buildFile: null, buildBody: null }));
    await new Promise((resolve) => {
      const c = spawn(process.execPath, [fileURLToPath(import.meta.url), specFile], { cwd: spec.cwd, shell: false, windowsHide: true, stdio: 'ignore' });
      c.on('error', resolve); c.on('close', resolve);
    });
    const t = JSON.parse(fs.readFileSync(runFile, 'utf8'));
    update({ thumbs: t.token === thumbsToken ? t.state : "replaced by the agent's own thumbs run" });
  } catch (e) { update({ thumbs: `could not start: ${e?.message || e}` }); }
})();

// Tell the agent, unless studio_run gave it the end already (it waits about 40 s). A moment for that flag first. Only
// a run that is still this runner's and has really ended is told (never 'FAILED ... no answer' from a half-made state).
await sleep(3000);
const toTell = read();
if (!toTell.answered && mine(toTell) && (toTell.state === 'done' || toTell.state === 'failed')) {
  const message = await (async () => {
    try {
      const r = await fetch(`${spec.base}/api/studio/land`, { method: 'POST', headers: PAGE_HEADERS, body: JSON.stringify({ runFile: path.basename(spec.runFile), token: read().token, phase: 'message' }), signal: AbortSignal.timeout(30_000) });
      return (await r.json()).message || null;
    } catch { return null; }
  })();
  const end = read();
  const notPlaced = end.state === 'done' && end.landError
    ? `\nNOT PLACED (${end.landError}): the files are ${[end.result?.out, end.result?.short].flat().filter(Boolean).join(' and ') || 'in results/'}` : '';
  const fallback = `${spec.args.includes('--thumbs') ? 'STUDIO THUMBS' : 'STUDIO JOB'} ${end.state === 'done' ? 'DONE' : 'FAILED'} ${path.basename(spec.runFile).split('.')[0]}${notPlaced}\n${end.error ? `error: ${end.error}` : `result: ${JSON.stringify(end.result ?? {})}`}`;
  let told = false;
  try {
    if (!spec.engine) throw new Error('Agent engine offline');
    const dir = process.env.OASIS_SENDERS_DIR || path.join(process.env.OASIS_DATA_DIR || path.join(os.homedir(), '.oasis'), 'senders');
    if (!fs.existsSync(path.join(dir, `${SENDER}.secret`))) execFileSync(process.execPath, [path.join(ENGINE_DIR, 'scripts', 'sender-secret.mjs'), SENDER], { windowsHide: true, timeout: 30_000, stdio: 'ignore' });
    const { agentHeaders } = await import(new URL(`file:///${path.join(ENGINE_DIR, 'src', 'token.js').replace(/\\/g, '/')}`).href);
    const headers = { 'content-type': 'application/json', ...agentHeaders(SENDER, process.env, spec.engine) };
    for (let i = 0; i < 20 && !told; i++) {
      try {
        const list = await (await fetch(`${spec.engine}/api/agents`, { redirect: 'error', headers, signal: AbortSignal.timeout(5000) })).json();
        const want = String(spec.agent || '').trim().toLowerCase();
        const a = (Array.isArray(list) ? list : []).find((x) => x.kind === 'owned' && String(x.name || '').trim().toLowerCase() === want);
        if (!a) { update({ tellError: `no agent named ${spec.agent} on the engine` }); break; }
        const r = await fetch(`${spec.engine}/api/cmd`, { redirect: 'error', method: 'POST', headers, body: JSON.stringify({ cmd: 'send', agentId: a.id, text: message || fallback }), signal: AbortSignal.timeout(30_000) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok !== false) told = true; else update({ tellError: j.error || `the engine answered ${r.status}` });
      } catch { /* the engine restarts: again */ }
      if (!told) await sleep(30_000);
    }
  } catch (e) { update({ tellError: e.message }); }
  // What the agent was told, its first line (scripts/studio-run-check.mjs holds it against the results).
  update({ told, ...(told ? { toldHead: String(message || fallback).split('\n')[0].slice(0, 160) } : {}) });
}
process.exit(0);
