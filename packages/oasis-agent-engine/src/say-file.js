// say.mjs --file reads a file into another agent's thread (Merge Goat 7 Dec: it read any path, ~/.ssh too, and Claude
// agents run say.mjs without a card). Only a file under the caller's own folder, C:/oasis-scratch or TEMP, judged by
// its real path (a junction or link is followed first, so one inside an allowed folder cannot reach out). Pure but for
// the realpath.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRATCH = process.platform === 'win32' ? 'C:/oasis-scratch' : null;

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
const inside = (child, root) => { const r = path.relative(norm(root), norm(child)); return r === '' || (!!r && !r.startsWith('..') && !path.isAbsolute(r)); };

const ROOTS = () => [process.cwd(), os.tmpdir(), SCRATCH].filter(Boolean);

/**
 * The file say.mjs may read: { path } (its real path, links followed: say.mjs reads THIS path, not the name it was given,
 * so a link swapped between the check and the read cannot win; Merge Goat on b2831e62) or { why }.
 */
export function sayFileTarget(file, roots = ROOTS()) {
  if (typeof file !== 'string' || !file.trim()) return { why: 'no file named' };
  let target;
  try { target = fs.realpathSync.native(path.resolve(file)); } catch { return { why: `no such file: ${file}` }; }
  if (roots.map(real).some((r) => inside(target, r))) return { path: target };
  return { why: `say.mjs reads a file only from your own folder, C:/oasis-scratch or TEMP; ${file} is outside them (copy what you mean to send there first)` };
}

/** Why say.mjs may not read this file into a message, or null. */
export function sayFileProblem(file, roots = ROOTS()) {
  return sayFileTarget(file, roots).why || null;
}
