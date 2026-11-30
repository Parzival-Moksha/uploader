#!/usr/bin/env node
// A named sender's secret, for a caller that is not an agent of this engine (Anorak's own scripts, Mindcraft's page
// server): made once in ~/.oasis/senders/<name>.secret, never overwritten. The caller sends it as x-oasis-sender-secret
// (token.js agentHeaders('<name>'), or OASIS_SENDER=<name>), and its messages arrive as "[Oasis from: <name>]";
// without it they arrive as "an unverified sender" (origin.js).
//   node scripts/sender-secret.mjs <name>
import { issueSender } from '../src/origin.js';

const name = process.argv[2];
if (!name) { console.error('usage: node sender-secret.mjs <name>'); process.exit(2); }
console.log(`${name}: ${issueSender(name)}`);
