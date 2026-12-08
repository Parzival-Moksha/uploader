#!/usr/bin/env node
// Starts one server for oasis.mjs from a spec file, then exits (the owner's first install, 4 Dec: the Oasis started from
// the installing Claude Code's background shell died with that session at 22:02; Anorak/Hustler, blocker 3). On
// Windows oasis.mjs runs THIS through WMI (Win32_Process.Create, window hidden): its parent is then Windows' WMI host,
// not the caller, so whatever ends the caller's session (its job, its process tree) does not reach the servers.
//   node oasis-launch.mjs <spec.json>
//   spec: { node, script, argv, cwd, env, log, pidFile }. The spec holds the start's environment (as the direct start
//   passed it): it lives in the user's own temp folder and is deleted here first thing.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const specFile = process.argv[2];
// Claimed first, by a rename (Merge Goat's LOW on 56d6d896): the caller that gave up waiting renames it to .cancelled
// before starting the server itself, so exactly one of the two starts it. Not there any more: the caller has it.
const taken = `${specFile}.taken`;
try { fs.renameSync(specFile, taken); } catch { process.exit(0); }
let spec;
try {
  spec = JSON.parse(fs.readFileSync(taken, 'utf8'));
} finally {
  try { fs.unlinkSync(taken); } catch { /* gone */ }
}
fs.mkdirSync(path.dirname(spec.log), { recursive: true });
const log = fs.openSync(spec.log, 'a');
const child = spawn(spec.node, [spec.script, ...spec.argv], { cwd: spec.cwd, env: spec.env, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
child.unref();
fs.closeSync(log);
fs.writeFileSync(spec.pidFile, String(child.pid));
process.exit(0);
