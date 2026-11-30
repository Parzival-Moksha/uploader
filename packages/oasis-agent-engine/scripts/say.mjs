// An agent in the village sends another agent a message (Anorak, 28 Nov: a Codex villager was told nothing about how).
// It arrives in that agent's thread, after its current turn if it is working, as "From <you>, HH:MM: <text>".
//
//   node say.mjs "<agent name>" "<text>"
//
// Who is writing comes from the environment the engine starts each agent with (OASIS_AGENT_ID, OASIS_ENGINE_URL).
// The engine says who wrote it (origin.js: the secret it gave this agent, OASIS_AGENT_SECRET); there is no --agent, and
// a "From ..." written here would only be marked as quoted. The name of the one you write to: exact, else the one name starting with it.
import { agentHeaders } from '../src/token.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i === -1) return null; const value = args[i + 1]; args.splice(i, 2); return value || null; };
const me = process.env.OASIS_AGENT_ID || '';
const base = (process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '');
const [to, ...rest] = args;
const text = rest.join(' ').trim();

const cmd = async (name, body = {}) => {
  let r;
  try { r = await fetch(`${base}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders() }, body: JSON.stringify({ cmd: name, ...body }) }); } catch { throw new Error(`the Oasis engine does not answer at ${base}`); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `engine answered ${r.status}`);
  return j.data ?? j;
};

try {
  if (!to || !text) throw new Error('usage: node say.mjs "<agent name>" "<text>"');
  const list = await cmd('listAgents');
  const agents = Array.isArray(list) ? list : list.agents || [];
  const lower = (s) => String(s || '').toLowerCase();
  const self = agents.find((a) => a.id === me || lower(a.name) === lower(me));
  if (!self) throw new Error('who are you? OASIS_AGENT_ID is not set or not in the village: say.mjs works only for an agent the engine started');
  const exact = agents.filter((a) => lower(a.name) === lower(to));
  const starts = exact.length ? exact : agents.filter((a) => lower(a.name).startsWith(lower(to)));
  if (starts.length !== 1) throw new Error(starts.length ? `"${to}" fits ${starts.map((a) => a.name).join(', ')}: give the whole name` : `no agent called "${to}" here (${agents.map((a) => a.name).join(', ')})`);
  const target = starts[0];
  if (target.id === self.id) throw new Error('that is you');
  await cmd('send', { agentId: target.id, text });
  console.log(`Sent to ${target.name}.`);
} catch (error) {
  console.error(`say: ${error.message}`);
  process.exitCode = 1;
}
