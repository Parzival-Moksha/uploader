// An agent in the village sends another agent a message (Anorak, 28 Nov: a Codex villager was told nothing about how).
// It arrives in that agent's thread, after its current turn if it is working, as "From <you>, HH:MM: <text>". An agent
// that is not on Claude reads it only when that turn ends (or with me.mjs inbox): then this says since when it is in
// its turn and how many messages wait.
//
//   node say.mjs "<agent name>" "<text>"
//   node say.mjs "<agent name>" --file <path>     the text from a file (UTF-8)
//   node say.mjs "<agent name>" -                  the text from stdin (a heredoc: cat <<'EOF' | node say.mjs X -)
// Prefer --file or stdin for anything longer than a line (Anorak 7 Dec 02:32: a backticked `env` inside double quotes ran in
// the shell and pasted an agent's whole environment, a key included, into another agent's thread). Quoted text on the
// command line goes through the shell first; a file or stdin does not.
//
// Who is writing comes from the environment the engine starts each agent with (OASIS_AGENT_ID, OASIS_ENGINE_URL).
// The engine says who wrote it (origin.js: the secret it gave this agent, OASIS_AGENT_SECRET); there is no --agent, and
// a "From ..." written here would only be marked as quoted. The name of the one you write to: exact, else the one name starting with it.
import fs from 'node:fs';
import { agentHeaders } from '../src/token.js';
import { leftover, leftoverLine } from '../src/cli-options.js';
import { sayFileTarget } from '../src/say-file.js';
import { busyLine } from '../src/inbox.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i === -1) return null; const value = args[i + 1]; args.splice(i, 2); return value || null; };
const me = process.env.OASIS_AGENT_ID || '';
const base = (process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '');
const file = flag('--file');
const mission = flag('--mission'); // <stem> or none: the mission this message is about (the work it starts is credited there; without it, the target's work is Direct unless it is on your mission or you are on one you said or were sent)
const [to, ...rest] = args;
const fromStdin = rest.length === 1 && rest[0] === '-';
const readStdin = async () => { const chunks = []; for await (const c of process.stdin) chunks.push(c); return Buffer.concat(chunks).toString('utf8'); };
let text = '';

const cmd = async (name, body = {}) => {
  let r;
  try { r = await fetch(`${base}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders() }, body: JSON.stringify({ cmd: name, ...body }) }); } catch { throw new Error(`the Oasis engine does not answer at ${base}`); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.error || `engine answered ${r.status}`);
  return j.data ?? j;
};

try {
  // An unknown option would have gone out as part of the message (cli-options.js); words in quotes are never one.
  const extra = leftover(args);
  if (extra !== null) throw new Error(`${leftoverLine('say.mjs', extra)} (is it part of the text? put the whole text in quotes, or use --file)`);
  if (file && rest.length) throw new Error('--file and text on the command line: give one of them');
  const fileTarget = file ? sayFileTarget(file) : null;
  if (fileTarget?.why) throw new Error(fileTarget.why);
  text = (file ? fs.readFileSync(fileTarget.path, 'utf8') : fromStdin ? await readStdin() : rest.join(' ')).trim();
  if (!to || !text) throw new Error('usage: node say.mjs "<agent name>" "<text>" | --file <path> | - (stdin)');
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
  const sent = await cmd('send', { agentId: target.id, text, ...(mission ? { mission } : {}) });
  console.log(`Sent to ${target.name}.`);
  // Not on Claude and in a turn: it reads this when the turn ends (inbox.js); say since when and how many wait.
  if (sent && sent.inTurnSince) console.log(busyLine(target.name, sent));
  // The engine removed secret values before delivery (secrets.js): say so to the one who wrote.
  if (sent && sent.redacted) console.log(sent.redactedLine || `${sent.redacted} secret value(s) were removed before delivery.`);
} catch (error) {
  console.error(`say: ${error.message}`);
  process.exitCode = 1;
}
