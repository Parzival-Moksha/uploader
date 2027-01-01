// The permission mode an agent gets when it moves to another app, whoever moves it (decideMove), and what it then does
// there (landsIn): the Runtime menu shows the same answer before the press. With Strict off a move by hand is as it always
// was (nothing asks or refuses more: the owner, 1 Dec); with Strict on nothing gets wider unless a person picks it.
// First of all, a move the Oasis makes by itself (its plan ran out). Anorakdev,
// 25 Dec: "A person whose Claude asks before a command must not lose that question because their plan ran out."
// Bypass goes along only when the agent really ran in bypass; everything else, and everything not known, asks there.
// The owner's own village keeps what he ordered on 25 Dec through a file of its own (keepsOwnerRule), while Strict is
// off. Tested in move-mode.test.js and agent-engine-move-mode.test.ts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isModeRaise } from './confirm.js';
import { geminiStandingMode } from './plan-move.js';
import { summonStandingMode } from './standing-mode.js';

/** In the engine's data folder, beside the roster. Only { "on": true } counts. No command of the engine writes it. */
export const OWNER_RULE_FILE = 'agent-engine.auto-move-bypass.local.json';

/** Does this village keep the moves as they were before (the owner's)? Missing, empty, broken or odd: no. */
export function keepsOwnerRule(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw) && raw.on === true;
  } catch { return false; }
}

/** The modes in which an app asks nothing, by the app the agent leaves. */
const asksNothingOn = (app, mode) => mode === 'bypassPermissions' || (app === 'codex' && mode === 'agent-full-access');

/**
 * The apps where a bypass is one. Hermes has none: an agent there that was given one by name asks all the same. On OpenCode
 * it is the only mode there is, and whether it asks is set in OpenCode itself (landsIn: own; Hacker, 25 Dec).
 */
const HAS_BYPASS = ['claude', 'codex', 'grok', 'gemini', 'pi'];

/**
 * What an agent runs in now, for a move that starts now: { mode, own }. own: the mode set on the agent itself; it goes
 * before what the app reported, which can be older (a mode set while no process ran), except a bypass: that one counts
 * only when the app really ran in it (Claude's settings can forbid bypass, and it then asks: Hacker, 25 Dec). Claude
 * always says its mode, so no word from it is not known; another app that said nothing was started in the mode set. A
 * bypass that only the standing pick for Gemini gave is not a mode it had: then it is the one from before, and none
 * there is not known. modeRemembered: the report is from before this engine run (a resting agent, agent.js): no word.
 */
export function modeItRan({ runtime = 'claude', permissionMode = null, effectivePermissionMode = null, modeRemembered = false, beforeStanding = null } = {}) {
  if (runtime === 'gemini' && permissionMode === 'bypassPermissions' && beforeStanding) return { mode: beforeStanding.mode || null, own: true };
  const said = modeRemembered ? null : effectivePermissionMode || null;
  if (permissionMode && asksNothingOn(runtime, permissionMode) && (said ? !asksNothingOn(runtime, said) : runtime === 'claude')) return { mode: said, own: false };
  if (permissionMode) return { mode: permissionMode, own: true };
  return { mode: said, own: false };
}

/**
 * The mode to hand over: always one with a name, 'bypassPermissions' or 'default' (each app's asking mode, hermes.js
 * runtimeModeFor). ran: modeItRan. fits(mode): whether the new app has it; bypass with no equal there asks.
 * Strict permissions never lets a mode widen that was only reported, nor a bypass that the app it leaves does not have
 * (Hacker, 25 Dec: "bypassPermissions" named for Hermes, where it asks, then a move to Gemini, where it did not).
 */
export function carriedMode({ from, ran, strict = false, fits = () => true }) {
  if (!asksNothingOn(from, ran?.mode) || (strict && (!ran.own || !HAS_BYPASS.includes(from))) || !fits('bypassPermissions')) return 'default';
  return 'bypassPermissions';
}

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return e?.code === 'ENOENT' || e?.code === 'ENOTDIR' ? null : ''; } };

/** The Claude settings files Grok takes its mode from too: his own, the managed one, and those from the folder upwards. */
function claudeSettingsFiles(cwd, home) {
  const inDir = (dir) => ['settings.json', 'settings.local.json'].map((f) => path.join(dir, '.claude', f));
  const files = [...inDir(home), ...(process.platform === 'win32' ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode', 'managed-settings.json')]
    : ['/etc/claude-code/managed-settings.json', '/Library/Application Support/ClaudeCode/managed-settings.json'])];
  for (let dir = path.resolve(cwd || home), up = path.dirname(dir); ; dir = up, up = path.dirname(dir)) {
    files.push(...inDir(dir));
    if (up === dir || fs.existsSync(path.join(dir, '.git'))) break; // Grok reads up to the root of the repository
  }
  return [...new Set(files)];
}

const isManaged = (file) => path.basename(file) === 'managed-settings.json';

/** Has Grok stopped following Claude's mode ([claude_compat] imported = true in its config.toml, set by /import-claude)? Only its plain form counts. */
function grokLeftClaude({ home, env }) {
  const text = readText(path.join(env.GROK_HOME || path.join(home, '.grok'), 'config.toml'));
  if (!text || /"""|'''/.test(text)) return false;
  let here = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) here = /^\s*\[\s*claude_compat\s*\]\s*(?:#.*)?$/.test(line);
    else if (here && /^\s*imported\s*=\s*true\s*(?:#.*)?$/.test(line)) return true;
  }
  return false;
}

/** The panel's sentence for what wontAsk found, with the way out where there is one; null for null. */
export function wontAskWords(app, why) {
  if (!why) return null;
  const out = app === 'grok' && !why.includes('managed-settings.json') ? ' If you want it to ask, type /import-claude once in Grok itself: then it no longer follows Claude\'s mode.' : '';
  return `"Ask first" does not hold here: ${why}.${out}`;
}

/**
 * Why this app would not ask although its asking mode is named: a setting of its own that outranks it, or null.
 * Grok (1.0.116, tried 25 Dec with a stand-in model): --permission-mode default wins over its config.toml, but not over
 * a defaultMode in Claude's settings: "auto" lets a classifier decide, "bypassPermissions" allows every tool. Its
 * GROK_CONFIG overlay cannot change that (its guide: no security settings there); its own /import-claude does
 * (grokLeftClaude), and then it asked for a command and for a file in every one of those modes.
 * Hermes: approvals.mode "off" or "smart" in its config.yaml, or HERMES_YOLO_MODE. Codex takes the mode over ACP, and
 * Antigravity asks unless it was started with its bypass flag; both are checked when they report it (hermes.js).
 */
export function wontAsk(app, { cwd, home = os.homedir(), hermesHome = null, env = process.env } = {}) {
  if (app === 'grok') {
    const left = grokLeftClaude({ home, env });
    for (const file of claudeSettingsFiles(cwd, home)) {
      if (left && !isManaged(file)) continue;
      const text = readText(file);
      if (text === null) continue;
      let raw;
      try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return `it may run commands here without asking: it follows Claude's settings, and ${file} cannot be read`; }
      const mode = raw?.permissions?.defaultMode ?? raw?.defaultMode;
      if (mode != null && !['default', 'plan'].includes(mode)) return `it would run commands here without asking, because it follows "${String(mode).slice(0, 40)}" in Claude's settings (${file})`;
    }
  }
  if (app === 'hermes') {
    if (!/^(?:|0|false|no|off)$/i.test(String(env.HERMES_YOLO_MODE || '').trim())) return 'it would run commands here without asking, because HERMES_YOLO_MODE is set';
    const text = hermesHome ? readText(path.join(hermesHome, 'config.yaml')) : null;
    if (text) {
      const lines = text.split(/\r?\n/);
      const at = lines.findIndex((l) => /^["']?approvals["']?\s*:/.test(l));
      if (at !== -1) {
        // The block below it, or a one-line { ... }; anything but a plain "mode: manual" there does not count as asking.
        const end = lines.findIndex((l, i) => i > at && /^[^\s#]/.test(l));
        const block = lines.slice(at, end === -1 ? undefined : end).join('\n').replace(/#.*$/gm, '');
        const mode = /(?:^|[\s{,])["']?mode["']?\s*:\s*["']?([^"',}\s]+)/m.exec(block)?.[1];
        if (mode && mode.toLowerCase() !== 'manual') return `it would run commands here without asking, because its approvals.mode is ${mode.slice(0, 20)}`;
      }
    }
  }
  return null;
}

/** Grok starts with --always-approve in each of these, whatever the word means on Claude (hermes.js runtimeModeFor). */
const GROK_FREE = ['auto', 'dontAsk', 'dont_ask', 'bypassPermissions'];
const EDITS = ['acceptEdits', 'accept_edits', 'accept-edits'];

/**
 * What an agent does in this app in this mode, by what the mode does there and not by its name:
 * nothing (runs everything unasked), asks, edits (writes freely, asks before commands), judged (the app asks only for what
 * looks unsafe to it), own (the app's own settings decide, the Oasis cannot tell), refuses (Claude's dontAsk), plans.
 * wont: why its asking mode would not hold here (wontAsk), or null.
 */
export function landsIn(app, mode, wont = null) {
  const asking = (kind) => (wont ? 'nothing' : kind);
  if (app === 'pi') return 'nothing';
  if (app === 'opencode') return 'own';
  if (app === 'grok') return GROK_FREE.includes(mode) ? 'nothing' : mode ? asking('asks') : asking('own');
  if (app === 'codex') return !mode ? 'own' : asksNothingOn('codex', mode) ? 'nothing' : mode === 'agent' ? 'judged' : 'asks';
  if (app === 'gemini') return mode === 'bypassPermissions' ? 'nothing' : EDITS.includes(mode) ? 'edits' : 'asks';
  if (app === 'hermes') return ['dontAsk', 'dont_ask'].includes(mode) ? 'nothing' : asking(EDITS.includes(mode) ? 'edits' : 'asks');
  return { bypassPermissions: 'nothing', acceptEdits: 'edits', auto: 'judged', dontAsk: 'refuses', plan: 'plans', default: 'asks' }[mode] || 'own';
}

/**
 * From least to most freedom. "own" stands with "nothing": nobody can say that it asks. As what an agent had, it counts as
 * asking (heldWidth), so a move from there to one that asks nothing is told as a switch up. To "asks first" is never one
 * (confirm.js isModeRaise says the same of plan to default).
 */
const WIDTH = { plans: 0, refuses: 1, asks: 1, edits: 2, judged: 3, own: 4, nothing: 4 };
/** Is this landing freer than the one the menu promised? A word that is no landing promises nothing. */
export const freerThan = (lands, promised) => Object.hasOwn(WIDTH, promised) && WIDTH[lands] > WIDTH[promised];
const heldWidth = (lands) => (lands === 'own' ? WIDTH.asks : Math.max(WIDTH[lands], WIDTH.asks));

/** The same in the menu's words, after the app's name. */
export const landsWords = (lands, label) => ({
  nothing: 'asks nothing there', asks: 'asks first there', edits: 'writes freely there, asks before commands', judged: 'asks there only for what looks unsafe',
  own: `asks there only if ${label}'s own settings say so`, refuses: 'refuses there what is not allowed already', plans: 'only plans there',
}[lands]);

/** The modes a person can pick for a move, per app. A move to Claude has none: its mode is picked on Claude. */
const PICKS = { codex: ['read-only', 'agent', 'agent-full-access'], grok: ['default', 'dont_ask'], gemini: ['default', 'bypassPermissions'], hermes: ['default', 'accept_edits', 'dont_ask'], pi: ['bypassPermissions'], opencode: ['bypassPermissions'], claude: [] };

const CLAUDE_MODES = ['default', 'acceptEdits', 'plan', 'dontAsk', 'bypassPermissions', 'auto'];
const BACK = { 'agent-full-access': 'bypassPermissions', agent: 'default', 'read-only': 'default', accept_edits: 'acceptEdits', dont_ask: 'dontAsk', 'accept-edits': 'acceptEdits' };

/**
 * The mode of any move: by hand, booked, asked for by an agent, or by the Oasis itself. Pure but for wont().
 * agent: { name, runtime, permissionMode, beforeStanding, locked, allowedOnly }; ran: modeItRan at the start of the move;
 * chosen: the mode a person picked for this very move; byPerson: a person asked for it; plan: a move the Oasis makes by
 * itself (index.js PLAN_MOVE); changed: the agent's mode was set anew while the move waited, which goes first;
 * fenced: it may not leave Pi (fence.js staysInFence);
 * fit(mode): runtimeModeFor on the new app; wont(): wontAsk there.
 * -> { nextMode, lands, standing, changed, held?, before?, raised? } (raised: with Strict on, freer than it was) or { refuse: a sentence, pick: may a person pick another mode }.
 */
export function decideMove({ agent, to, label = to, ran, chosen = null, byPerson = true, plan = null, changed = false, strict = false, ownerRule = false, fenced = false, fit, wont }) {
  const from = agent.runtime || 'claude';
  const set = agent.permissionMode || null;
  const why = () => (to === 'claude' ? null : wont());
  const go = (r) => ({ changed, ...r, nextMode: r.nextMode || null, lands: landsIn(to, r.nextMode || null, why()) });
  const no = (refuse, pick = false) => ({ refuse, pick });
  // Its restrictions never fall off by a move (Merge Goat's MEDIUM on 16c968d3): only Claude keeps either.
  if (fenced) return no(`${agent.name} is a fenced agent, and its fence stands around Pi only: it stays there until its entry in the list of fenced agents says false`);
  if (to !== 'claude' && agent.locked) return no(`${agent.name} is locked, and only Claude keeps a lock: it stays on Claude`);
  if (to !== 'claude' && agent.allowedOnly) return no(`${agent.name} runs on its allowed list only, and only Claude keeps that limit: it stays on Claude`);
  const limits = { strict, locked: Boolean(agent.locked), allowedOnly: Boolean(agent.allowedOnly) };
  const ranNow = changed ? { mode: set, own: true } : ran;
  const fits = (m) => to === 'claude' || fit(m).ok;
  // The owner's village keeps the moves of the Oasis as they were (25 Dec), while Strict is off.
  const asBefore = !plan || (ownerRule && !strict);
  // By itself away from a used-up app, or back from one with a mode picked meanwhile: never more than it had, and a
  // mode not known asks. Back on Claude its own later pick stays word for word.
  if (!asBefore && (plan.away || (to !== 'claude' && (plan.keepMode || changed)))) {
    // In the owner's village one that only plans has always stayed where an app has no such mode; with Strict on it still does.
    if (plan.away && ownerRule && ranNow?.mode === 'plan' && !fits('plan')) return no(`${agent.name}'s mode ${fit('plan').why}`);
    const nextMode = carriedMode({ from, ran: ranNow, strict, fits });
    const never = nextMode === 'default' ? why() : null;
    return never ? no(never) : go({ nextMode, standing: null, held: nextMode === 'default' && to !== 'claude' });
  }
  // Home again as it was there, no mode included; on Gemini the standing pick only where it stood before.
  if (!asBefore && plan.back && !changed && !plan.mode) {
    const stood = to === 'gemini' && plan.standing;
    const again = stood ? geminiStandingMode({ to, plan, ...limits }) : null;
    return go({ nextMode: again || (stood && stood.mode) || null, standing: again, before: stood || null });
  }
  if (strict && !plan) {
    const r = strictMove({ agent, from, to, label, had: ranNow, chosen: changed ? null : chosen, byPerson, fit, fits, why, go, no });
    return !r.refuse && WIDTH[r.lands] > heldWidth(landsIn(from, ranNow?.mode || null)) ? { ...r, raised: true } : r;
  }
  // WAITS FOR THE OWNER (docs/questions/2026-12-25_should-a-newcomers-agents-ask.md): with Strict off, a move by hand keeps the
  // mode's name, whatever it means in the new app; none stays none, and Gemini asks nothing by the standing pick, for everybody.
  // His answer changes this part and summonMode, nothing else.
  const standing = geminiStandingMode({ to, permissionMode: set, chosen, plan, changed, ...limits });
  // A bypass that only the standing pick gave stays on Gemini: a move away starts from the mode it had before it.
  const widened = from === 'gemini' && set === 'bypassPermissions' && agent.beforeStanding;
  const mode = (changed ? null : plan?.mode || chosen) || standing || (widened ? agent.beforeStanding.mode : set) || null;
  if (to === 'claude') {
    const nextMode = !mode || CLAUDE_MODES.includes(mode) ? mode : BACK[mode];
    return nextMode === undefined ? no(`${agent.name}'s mode ${mode} has no equivalent on Claude: choose its mode on its runtime first`) : go({ nextMode, standing });
  }
  const f = fit(mode);
  return f.ok ? go({ nextMode: mode, standing }) : no(`${agent.name}'s mode ${f.why}`, true);
}

/** Strict on: nothing gets wider unless a person picks it for this very move, and no word of asking that does not hold. */
function strictMove({ agent, from, to, label, had, chosen, byPerson, fit, fits, why, go, no }) {
  const asking = (nextMode, pick) => {
    const never = why();
    if (never && landsIn(to, nextMode, never) === 'nothing') return no(`${agent.name} would not ask on ${label}: ${never}`, pick);
    return go({ nextMode, standing: null, held: nextMode === 'default' && to !== 'claude' });
  };
  if (chosen) {
    const f = fit(chosen);
    if (!f.ok) return no(`${agent.name}'s mode ${f.why}`, true);
    return landsIn(to, chosen) === 'nothing' || to === 'opencode' ? go({ nextMode: chosen, standing: null }) : asking(chosen, true);
  }
  if (had?.mode === 'plan') {
    if (to === 'claude') return go({ nextMode: 'plan', standing: null });
    const f = fit('plan');
    if (!f.ok) return no(`${agent.name}'s mode ${f.why}`, true);
  }
  const carried = carriedMode({ from, ran: had, strict: true, fits });
  if (carried !== 'default') return go({ nextMode: carried, standing: null });
  if (!fits('default')) return no(`${label} has no way to ask, and ${agent.name} would ask nothing there`, true);
  return asking(byPerson && EDITS.includes(had?.mode) && fits('acceptEdits') ? 'acceptEdits' : 'default', true);
}

/**
 * What the Runtime menu shows for one app: what a move there does now, and what else a person can pick.
 * -> { mode, lands, words } or { refused, pick }, each with choices: [{ mode, lands, words }].
 */
export function moveOffer(input) {
  const label = input.label || input.to;
  const said = (r) => ({ mode: r.nextMode, lands: r.lands, words: landsWords(r.lands, label) });
  const first = decideMove({ ...input, chosen: null });
  const choices = [];
  if (!first.refuse || first.pick) for (const mode of PICKS[input.to] || []) {
    const r = decideMove({ ...input, chosen: mode });
    // "Ask first" is offered only where it holds; what the plain move does already is not offered twice.
    if (r.refuse || r.lands === first.lands || choices.some((c) => c.lands === r.lands)) continue;
    if (r.lands === 'nothing' && landsIn(input.to, mode) !== 'nothing') continue;
    choices.push({ ...said(r), mode });
  }
  return { ...(first.refuse ? { refused: first.refuse, pick: first.pick } : said(first)), choices };
}

/**
 * The mode a fresh summon starts in: { permissionMode, standing, lands }. Strict on: one that names no mode asks, where the
 * app can. Strict off: as it always was; on Gemini his standing pick (it waits for the owner's answer too, see decideMove).
 * unknown: the app has no mode of that name, so what it does with it is not known.
 */
export function summonMode({ runtime, permissionMode, strict = false, fit, wont }) {
  const app = runtime || 'claude';
  const named = permissionMode != null && permissionMode !== '' ? permissionMode : null;
  const standing = summonStandingMode({ runtime: app, permissionMode: named, strict });
  const mode = named || standing || (strict && (app === 'claude' || fit('default').ok) ? 'default' : null);
  const unknown = Boolean(mode) && !(app === 'claude' ? CLAUDE_MODES.includes(mode) : fit(mode).ok);
  return { permissionMode: mode, standing, unknown, lands: unknown ? 'own' : landsIn(app, mode, app === 'claude' ? null : wont()) };
}

/**
 * What a summon asks for beyond a plain new agent, in words for the owner's Yes; empty: nothing. What the Oasis cannot know
 * to ask counts too: a program somebody names, another machine (Hacker, 25 Dec). Else the same things as Strict
 * counts for an agent that is here already (Anorak, 2 Dec: auto and Chrome are raises), or who may not raise one would just
 * start one (Anorakdev, 25 Dec). was: { permissionMode, chrome } of an agent that comes back, which keeps what it had.
 */
export function moreThanPlain({ runtime, mode, lands, chrome, command, remote, was = null }) {
  const app = runtime || 'claude';
  const more = [];
  if (['nothing', 'own'].includes(lands)) more.push(lands === 'own' ? 'only its app\'s own settings say whether it asks' : 'it runs commands without asking');
  else if (mode && isModeRaise(was?.permissionMode ?? null, mode, app)) more.push(`mode ${mode} instead of ask first`);
  if (app === 'claude' && chrome === true && !was?.chrome) more.push('Claude in Chrome (your browser, signed in)');
  if (command) more.push('a program of its own, of which the Oasis cannot tell whether it asks');
  if (remote) more.push('it runs on another machine, whose settings the Oasis cannot read');
  return more;
}

/** The sentence of the move's line that says whether the agent asks in its new app. mode: what it got there. */
export function asksLine({ to, app, mode }) {
  if (asksNothingOn(app, mode) || (app === 'grok' && ['auto', 'dontAsk', 'dont_ask'].includes(mode)) || (app === 'hermes' && ['dontAsk', 'dont_ask'].includes(mode))) return 'It asks nothing there, as before.';
  if (!mode) return `What it asks you there is set in ${to} itself.`;
  if (app === 'hermes') return 'It asks you there before risky commands and file changes.';
  return 'It asks you before it runs commands there.';
}
