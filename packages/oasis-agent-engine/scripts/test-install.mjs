// Makes a test-install folder the engine's scratch sweep may clean up once it is left behind (the Hacker, 29 Nov 2026).
// Since 29 Nov the sweep touches NOTHING in C:/oasis-scratch unless the folder says it is a test install; this writes
// that marker. Use it for throwaway installs, builds and probes; anything you must keep belongs outside scratch.
//
//   node test-install.mjs <your agent name> <name> ["why"]      -> prints the folder's path
//
// Rule: a marked folder left over 24 h with no process in it is moved to C:/oasis-scratch/.swept/<day>/ (you are told),
// and deleted for good 3 days later.
import { makeTestInstall } from '../src/scratch.js';

const [agent, name, why = ''] = process.argv.slice(2);
if (!agent || !name) { console.error('usage: node test-install.mjs <agent> <name> ["why"]'); process.exit(2); }
try {
  console.log(makeTestInstall(agent.replace(/[^A-Za-z0-9._-]+/g, '-'), name, { why }));
} catch (e) { console.error(`test-install: ${e.message}`); process.exit(1); }
