// ░▒▓ START RULES — everything the start note tells an agent to do, allowed in its spawn ▓▒░
// Anorak, 6 Dec (the 0.7.8 gate failed twice on a fresh agent's first act: on 5 Dec its own me.mjs, on 6 Dec reading its
// own card, each a permission card in the default mode and nothing built): "fix the CLASS". Each file, folder and
// script the note a fresh agent reads names gets its rule here, for that agent's own files only, and
// uncoveredInNote() reads the note itself so a new line without its rule fails the test (agent-engine-start-rules).
// The memory folder (memory.js memoryAllowRules), every me.mjs verb (meAllowRules) and the free world tools
// (worldtools.js) have their rules where they are made; the paid world tools ask on purpose (they spend).
import { folderRulePath, shellRules } from './memory.js';

const slash = (p) => String(p || '').split('\\').join('/');

/** The note's line on writing to another agent (index.js villageFor). */
export function sayLine(sayScript) {
  return `To write to one of them: node "${slash(sayScript)}" "<their name>" "<text>"; write only your words: the engine itself marks who sent it ([Oasis from: <your name>]), and a "From ..." you type naming someone else shows as quoted. Their messages reach you the same way. Answer an agent with say.mjs, not in your reply: your reply in a turn an agent started is not for the owner (it folds, between agents, and is never read to him). In such a turn write to the owner only what concerns him, short, with <for-owner/> anywhere in that text (it then shows in his thread), or nothing.`;
}

/** The same for an agent on another machine: it has the world gate's say_to_agent, not say.mjs (gate-tools.js). */
export function remoteSayLine() {
  return `To write to one of them, call your tool say_to_agent with their name and your words: the Oasis itself marks who sent it, and their messages reach you the same way. Answer an agent with say_to_agent, not in your reply: your reply in a turn an agent started is not for the owner (it folds, between agents, and is never read to him). In such a turn write to the owner only what concerns him, short, with <for-owner/> anywhere in that text (it then shows in his thread), or nothing.`;
}

/**
 * The note's line on the Oasis-today page (index.js characterFor), or '' without one. Not for a KEPT agent (its allowed
 * list only: the summoned Tyler): the page is not on its list, and a Studio editor needs no village brief (Merge Goat
 * on 73216eac, Anorak 8 Dec: a kept agent's card offers only what its list allows).
 */
export function todayLine(file, { kept = false } = {}) {
  return file && !kept ? `Read ${slash(file)} at your start: who is here, how we talk, his standing words, where the Oasis stands.` : '';
}

/** A script's two spellings, quoted (as the note writes it) and bare, in Bash and PowerShell (memory.js shellRules); a chain or a substitution still asks. */
export function scriptRules(script) {
  const p = slash(script);
  return p ? [...shellRules(`node "${p}"`), ...shellRules(`node ${p}`)] : [];
}

/**
 * The rules for what the note names besides memory, me.mjs and the world tools: read its own card (not the others'),
 * read the Oasis-today page, read and write in the questions folder (one file per question), run say.mjs, and read the
 * pictures me.mjs look and around save ('read the files it prints': the engine's views folder; the note names no path).
 */
export function startAllowRules({ cardFile = '', todayFile = '', questionsDir = '', sayScript = '', viewsDir = '', platform = process.platform } = {}) {
  const rules = [];
  if (viewsDir) rules.push(`Read(${folderRulePath(viewsDir, platform)}/**)`);
  if (cardFile) rules.push(`Read(${folderRulePath(cardFile, platform)})`);
  if (todayFile) rules.push(`Read(${folderRulePath(todayFile, platform)})`);
  if (questionsDir) { const q = folderRulePath(questionsDir, platform); rules.push(`Read(${q}/**)`, `Edit(${q}/**)`); }
  rules.push(...scriptRules(sayScript));
  // 'send the file with SendUserFile' (character.js SHOW_FILES): asked in the default mode without its rule (start smoke, 6 Dec).
  rules.push('SendUserFile');
  return rules;
}

// An absolute path in the note: C:/… or C:\… on Windows, /… elsewhere; up to a space, a quote or a bracket.
const PATH_RE = /(?:[A-Za-z]:[\\/]|(?<![\w.<>/])\/(?=[\w.-]+\/))[^\s"'()<>\[\],;]+/g;
const NODE_RE = /node\s+"([^"]+)"/g;
/** Tools a note may tell an agent to use by name (each needs its own rule; Read and Bash are covered by path above). */
const NOTE_TOOLS = ['SendUserFile'];

function covers(rule, kind, target) {
  const m = /^(\w+)\((.*)\)$/.exec(rule);
  if (!m || m[1] !== kind) return false;
  const body = m[2];
  if (kind === 'Bash') return body === `node "${target}":*` || body === `node ${target}:*`;
  if (body.endsWith('/**')) return target === body.slice(0, -3) || target.startsWith(body.slice(0, -2));
  return body === target;
}

/**
 * What the note names that no rule allows: [{ kind: 'Bash' | 'Read', what }] (empty when every line has its rule).
 * Every `node "<script>"` needs its Bash rule; every other absolute path the note names needs a Read rule for it.
 */
export function uncoveredInNote(note, rules, platform = process.platform) {
  const text = String(note || '');
  const out = [];
  const scripts = new Set();
  for (const m of text.matchAll(NODE_RE)) scripts.add(slash(m[1]));
  for (const s of scripts) if (!rules.some((r) => covers(r, 'Bash', s))) out.push({ kind: 'Bash', what: s });
  // A tool the note tells it to use by name.
  for (const tool of NOTE_TOOLS) if (text.includes(tool) && !rules.includes(tool)) out.push({ kind: 'Tool', what: tool });
  const rest = text.replace(NODE_RE, ' ');
  const seen = new Set();
  for (const m of rest.matchAll(PATH_RE)) {
    const p = m[0].replace(/[.:]+$/, '');
    const target = folderRulePath(p, platform);
    if (seen.has(target)) continue;
    seen.add(target);
    if (!rules.some((r) => covers(r, 'Read', target))) out.push({ kind: 'Read', what: p });
  }
  return out;
}
