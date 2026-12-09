// The one-time setup of a runtime the engine otherwise does at its first summon (runtimes.js setupRuntime), run from a
// command line instead: so an Oasis package or the start script can do it at install time with one switch (Anorak,
// 6 Dec: "the install step can also run at setup, so Hustler's package can bundle it"). Same pinned version, same
// integrity check, same folder (~/.oasis/runtimes/<name>). Prints progress; exits 1 with a plain line if it fails.
//
//   node packages/oasis-agent-engine/scripts/setup-runtime.mjs pi      (or codex)
import { piProgress, liveAdapter, setupRuntime } from '../src/runtimes.js';

const name = process.argv[2];
if (!['pi', 'codex'].includes(name)) { console.error('usage: setup-runtime.mjs pi|codex'); process.exit(2); }
const t0 = Date.now();
const tick = setInterval(() => {
  const p = name === 'pi' ? piProgress() : liveAdapter();
  if (p.installing) console.log(`  ${Math.round((p.bytes || 0) / 1e6)} of about ${Math.round(p.expected / 1e6)} MB (${Math.round((Date.now() - t0) / 1000)} s)`);
}, 3000);
const r = await setupRuntime(name, (line) => console.log(line));
clearInterval(tick);
if (r.ok) { console.log(r.data.already ? `${name} is already set up: ${r.data.path}` : `${name} is set up: ${r.data.path}`); process.exit(0); }
console.error(r.error);
process.exit(1);
