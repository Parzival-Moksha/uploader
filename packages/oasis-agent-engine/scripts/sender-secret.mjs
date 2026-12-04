#!/usr/bin/env node
// A named sender's secret, for a caller that is not an agent of this engine (Anorak's own scripts, Mindcraft's page
// server): made once in ~/.oasis/senders/<name>.secret, never overwritten. The caller sends it as x-oasis-sender-secret
// (token.js agentHeaders('<name>'), or OASIS_SENDER=<name>), and its messages arrive as "[Oasis from: <name>]";
// without it they arrive as "an unverified sender" (origin.js).
//   node scripts/sender-secret.mjs <name>
import { issueSender, setKnownNames } from '../src/origin.js';
import { setting } from '../src/settings.js';
import { tokenHeaders } from '../src/token.js';

const name = process.argv[2];
if (!name) { console.error('usage: node sender-secret.mjs <name>'); process.exit(2); }
// Know who exists before naming (Merge Goat's LOW on 022cadde): the agents' names from the engine when it answers, his
// own names from the setting; a name like an existing agent's is refused here, not only skipped at delivery.
let agentNames = [];
try {
  const base = (process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '');
  const list = await (await fetch(`${base}/api/agents`, { headers: tokenHeaders(), signal: AbortSignal.timeout(5000) })).json();
  agentNames = (Array.isArray(list) ? list : []).map((a) => a.name).filter(Boolean);
} catch { /* no engine: the owner's names and Anorak's are still refused */ }
setKnownNames({ agents: agentNames, owner: setting('ownerNames').split(',').map((x) => x.trim()).filter(Boolean) });
try {
  console.log(`${name}: ${issueSender(name)}`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
