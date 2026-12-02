#!/usr/bin/env node
// The mission keeper's wake (src/questions-watch.js) until the engine runs it itself: an engine started before it was
// added does not have it, and engine restarts are not ours to make. Run detached:
//   node detach.mjs --light --name "questions watch until the engine has it" -- node questions-watch.mjs
// Every 5 minutes it asks the engine's /health; when that says questionsWatch, this one stops (no double messages).
import { startQuestionsWatch } from '../src/questions-watch.js';
import { setting } from '../src/settings.js';
import { agentHeaders } from '../src/token.js';

const base = (process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '');
const log = (m) => console.log(`${new Date().toISOString()} ${m}`);

async function engineHasIt() {
  try { return (await (await fetch(`${base}/health`, { signal: AbortSignal.timeout(8000) })).json()).questionsWatch === true; } catch { return false; }
}

if (await engineHasIt()) { log('the engine runs the questions watch itself: nothing to do'); process.exit(0); }

const stop = startQuestionsWatch({
  questionsDir: setting('questionsDir'),
  missionsDir: setting('missionsDir'),
  agent: process.env.OASIS_QUESTIONS_WAKE || 'Morrow',
  log,
  send: async (name, text) => {
    // The engine's send takes an id: look the agent up by name (case does not matter).
    const j = await (await fetch(`${base}/api/agents`, { headers: agentHeaders(null, process.env, base), signal: AbortSignal.timeout(10_000) })).json();
    const a = (Array.isArray(j) ? j : j.agents || []).find((x) => String(x.name || '').toLowerCase() === name.toLowerCase());
    if (!a) return false;
    const r = await fetch(`${base}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders(null, process.env, base) }, body: JSON.stringify({ cmd: 'send', agentId: a.id, text, priority: 'later', source: 'Mindcraft' }), signal: AbortSignal.timeout(10_000) });
    return r.ok;
  },
});

setInterval(async () => {
  if (await engineHasIt()) { log('the engine runs the questions watch now: this one stops'); stop(); process.exit(0); }
}, 5 * 60_000);
