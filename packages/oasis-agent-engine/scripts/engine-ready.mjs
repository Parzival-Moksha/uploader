#!/usr/bin/env node
// Is the engine folder fit to be restarted into? (Anorak 3 Dec 11:31: an engine restart loads the live folder as it
// stands, and at 11:30 it held unfinished engine work that did not import: a restart then would have left the village
// dead.) Asked before every engine restart, 'now' or 'when idle' (the page's services route, the engine's idle restart,
// the supervisor). Three checks, in a child process of its own so nothing of the asker is touched:
//   1. no unfinished engine change: nothing modified or new under packages/oasis-agent-engine (line endings ignored);
//   2. no engine commit beyond the clean commit (data/oasis-update.clean.local.json, Merge Goat's last PASS);
//   3. the entry file links: index.js parses, and every module it imports loads and has the names it asks for (the
//      modules are imported here; index.js itself never is: importing it STARTS an engine, 3 Dec 11:32).
// A folder that is not a git checkout (a packaged copy) skips 1 and 2; no clean record skips 2.
//   node engine-ready.mjs [--root <af_oasis>] [--links-only]  ->  one JSON line { ok, why?, checks }; exit 0 ready, 1 not.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const rootArg = args.indexOf('--root');
const ROOT = path.resolve(rootArg >= 0 ? args[rootArg + 1] : path.join(HERE, '..', '..', '..'));
const ENGINE = 'packages/oasis-agent-engine';

export async function engineReady(root = ROOT, { linksOnly = false } = {}) {
  const git = (...a) => spawnSync('git', ['-C', root, ...a], { encoding: 'utf8', windowsHide: true });
  const checks = {};
  // linksOnly: only check 3, the entry links (after a crash, Anorak 3 Dec 11:42: restart if the code loads).
  const isGit = !linksOnly && git('rev-parse', '--is-inside-work-tree').stdout.trim() === 'true';
  if (isGit) {
    // 1. Unfinished work: content changes (not line endings) and new files.
    // A file git calls modified but whose bytes equal the commit's is line-ending noise (a commit that stores a CR makes
    // autocrlf report it forever; 3 Dec, normalize.js), not unfinished work.
    const sameAsHead = (f) => {
      const head = spawnSync('git', ['-C', root, 'show', `HEAD:${f}`], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
      try { return head.status === 0 && Buffer.compare(head.stdout, fs.readFileSync(path.join(root, f))) === 0; } catch { return false; }
    };
    const changed = git('diff', '--ignore-cr-at-eol', '--name-only', 'HEAD', '--', ENGINE).stdout.split('\n').filter(Boolean).filter((f) => !sameAsHead(f));
    const fresh = git('ls-files', '--others', '--exclude-standard', '--', ENGINE).stdout.split('\n').filter(Boolean);
    checks.unfinished = [...changed, ...fresh];
    if (checks.unfinished.length) return { ok: false, why: `the engine folder holds unfinished work (${checks.unfinished.slice(0, 3).map((f) => f.replace(`${ENGINE}/`, '')).join(', ')}${checks.unfinished.length > 3 ? ', …' : ''}): the engine is not restarted into it`, checks };
    // 2. Engine commits not yet passed.
    let clean = null;
    try { clean = JSON.parse(fs.readFileSync(path.join(root, 'data', 'oasis-update.clean.local.json'), 'utf8')).commit || null; } catch { /* no record */ }
    if (clean) {
      const ahead = git('log', '--format=%h', `${clean}..HEAD`, '--', ENGINE).stdout.split('\n').filter(Boolean);
      checks.unread = ahead;
      if (ahead.length) return { ok: false, why: `${ahead.length} engine commit${ahead.length > 1 ? 's' : ''} (${ahead.slice(0, 3).join(', ')}) not yet read by Merge Goat: the engine is not restarted into ${ahead.length > 1 ? 'them' : 'it'}`, checks };
    }
  }
  // 3. The entry file parses, and what it imports is there.
  const entry = path.join(root, ENGINE, 'src', 'index.js');
  const parse = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
  if (parse.status !== 0) return { ok: false, why: `the engine's entry file does not parse (${(parse.stderr || '').trim().split('\n').find((l) => /Error/.test(l)) || 'syntax error'})`, checks };
  const src = fs.readFileSync(entry, 'utf8');
  const missing = [];
  for (const m of src.matchAll(/^import\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*(?:\*\s+as\s+\w+\s*)?from\s+'(\.[^']+)';/gm)) {
    const [, , names, spec] = m;
    let mod;
    try { mod = await import(pathToFileURL(path.resolve(path.dirname(entry), spec)).href); } catch (e) { missing.push(`${spec}: ${String(e.message).split('\n')[0]}`); continue; }
    for (const n of String(names || '').split(',').map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) if (!(n in mod)) missing.push(`${spec} has no '${n}'`);
  }
  checks.links = missing;
  if (missing.length) return { ok: false, why: `the engine would not start: ${missing[0]}`, checks };
  return { ok: true, checks };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await engineReady(ROOT, { linksOnly: args.includes('--links-only') });
  console.log(JSON.stringify(r));
  process.exit(r.ok ? 0 : 1);
}
