// One body, two threads (Anorak 5 Dec 01:32 and after; the owner by voice, 4 Dec: 'what does the Moonshots agent do, just
// stand there? ideally that would be the one who builds it'). The agent builds, in a build thread of its own; its own
// thread never reads what the build reads.
//   - buildProfile, a setting of the agent ('While building: these tools'): { model, allow: [Claude Code rules] }. Like
//     its allowed tools, only his page widens it; anyone narrows it (index.js setBuildProfile).
//   - building, while a build runs: { title, by, startedAt, ownSessionId, model, allow }. The agent's live thread is the
//     build's (he sees every call and his words go into it); it runs on the profile: that model, that list and nothing
//     else, no settings files, no browser, no world tools, no memory, no me.mjs, no agent secret of its own (its watcher files
//     the video). That stops say, wake or tell as this agent. It does NOT stop a list that runs scripts the build writes
//     (Bash(node:*), Bash(python:*), bare Bash...): such a script can read a named sender's secret file (~/.oasis/senders)
//     and post as that sender (Merge Goat 5 Dec); the owner's YES text says so (runsOwnScripts). It runs in the profile's
//     folder when it names one. A tool off the
//     list ends the turn with one plain line. The agent's own mode, Chrome switch and lock are not touched.
//   - When the watcher ends it, the agent's own thread comes back and gets one fixed-form line (buildEndLine), never the
//     build's reading.
// Pure: no I/O.

import { nameSkeleton } from './origin.js';
import { cleanAllowRules, rulesText } from './allow-rules.js';

const RULE = /^[A-Za-z][\w-]*(\(.{1,380}\))?$/;
const MODEL = /^[a-z0-9][a-z0-9.\[\]-]{1,60}$/i;
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);

/** A build's own folder (Tyler 5 Dec: the video desk, where its rules are relative to): absolute, forward slashes, or null. */
function cleanCwd(v) {
  if (typeof v !== 'string') return null;
  const p = v.trim().split(String.fromCharCode(92)).join('/').replace(/\/+$/, '');
  if (!/^([A-Za-z]:\/|\/)/.test(p) || p.length > 250 || /[\u0000-\u001f"<>|*?]/.test(p.slice(2))) return null;
  return p;
}

/**
 * A build's own rules, judged by the engine (allow-rules.js, as for Tyler's list): folders it reads and writes under,
 * and world tools by name or only on ids (the Studio's video agent, Anorak 6 Dec 12:23: its result spots and nothing
 * else). Never commands (a build has no shell) and never an ask class (a build asks nobody). -> rules or null.
 */
export function cleanBuildRules(r) {
  const c = cleanAllowRules(r && typeof r === 'object' ? { readUnder: r.readUnder, writeUnder: r.writeUnder, read: r.read, write: r.write, tools: r.tools } : null);
  return c ? { commands: [], read: c.read, write: c.write, readUnder: c.readUnder, writeUnder: c.writeUnder, tools: c.tools } : null;
}

// What a build places can't DO anything (Merge Goat's MEDIUM on a339b471, Anorak 6 Dec: a result button whose action
// fires on HIS press is the build acting through his hand, and a webhook or an outside URL is a way out of the machine
// for a build that has read outside text). Keys that make an object act, at any depth of a world call.
const ACTING_KEY = /^(action|actions|actiontype|actionvalue|target|targetobjectid|targetid|targets|endpoint|webhook|webhookurl|submitform|formid|onpress|onclick|onsubmit|onchange|behavior|behaviour|behaviors|script|metadata|tool|toolname|args)$/i;
// Fields that make the page fetch something (any key ending in url, uri, href, src or link: surfaceUrl too, Merge Goat):
// only the Oasis's own paths ('/...'), never another site.
const URL_KEY = /(url|uri|href|src|link)$/i;
const SPATIAL_STILL = new Set(['text', 'output']);
// One of the Oasis's own paths, as the browser resolves it (Merge Goat: '/' then a backslash or a tab then '/' is another
// site to the browser, so no pattern: the URL parser itself, against a placeholder origin).
const ownPath = (v) => { try { return new URL(v, 'http://oasis.invalid/').origin === 'http://oasis.invalid'; } catch { return false; } };

/**
 * A world call of a build that its rules pass by name can still be refused here: one that carries an action, a webhook
 * or an outside URL; a spatial web object other than text or output (a button, toggle, slider or select acts when
 * pressed); and a tool held to ids called with no id at all (it would make a new object anywhere: Merge Goat's LOW).
 * -> the reason, or null. Only for the Oasis's own world tools.
 */
export function buildWorldCallProblem(rules, toolName, input, idsOf) {
  const m = /^mcp__(?:plugin_oasis_)?oasis__([a-z_]+)$/.exec(String(toolName || ''));
  if (!m) return null;
  const name = m[1];
  const i = input && typeof input === 'object' ? input : {};
  const held = (rules?.tools || []).some((t) => t && typeof t === 'object' && t.tool === name);
  if (held && !idsOf(i).length) return `${name} with no id (it may only change its own result spots, by their ids)`;
  if (name === 'create_spatial_web_object' && !SPATIAL_STILL.has(String(i.type || ''))) return `a ${String(i.type || 'spatial web object').slice(0, 20)} (only text or output panels: nothing it places may act when pressed)`;
  let problem = null;
  const walk = (v, depth) => {
    if (problem || depth > 6 || !v || typeof v !== 'object') return;
    for (const [k, x] of Object.entries(v)) {
      if (x === undefined || x === null || x === '' || x === false) continue;
      if (ACTING_KEY.test(k)) { problem = `an object that acts (${k})`; return; }
      if (URL_KEY.test(k) && typeof x === 'string' && !ownPath(x)) { problem = `a link outside the Oasis (${k})`; return; }
      walk(x, depth + 1);
    }
  };
  walk(i, 0);
  return problem;
}

/** A job's name in a build's folder rules ({JOB}): plain letters, digits, '.', '_', '-'; no '..'. */
export const BUILD_JOB = /^(?!.*\.\.)[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

/**
 * A profile from the roster or a command: { model, allow, cwd, rules?, atMostAlive? } or null (nothing usable).
 * cwd: the build's folder. rules: cleanBuildRules. atMostAlive: how many of its build agents at once (1-4; none: 4).
 */
const cleanRules = (list) => (Array.isArray(list) ? [...new Set(list.filter((t) => typeof t === 'string').map((t) => t.trim()).filter((t) => t && !/[,\r\n]/.test(t) && RULE.test(t)))].slice(0, 80) : []);

// What a build's env may set: an ALLOWLIST (Merge Goat's HOLD on 8fa357a0: a denylist leaves NODE_TLS_REJECT_UNAUTHORIZED,
// ELECTRON_RUN_AS_NODE, PLAYWRIGHT_*, PIP_*, JAVA_TOOL_OPTIONS, EDITOR, SSH_* and more, and a build variable lands exactly
// where the engine set none). Names under a build's own prefix (ASIPILL_*: the Daily Pill's scripts), the heavy line's
// HEAVY_JOB_PRIORITY, and Python's output encoding. Nothing that picks which program or code runs, where its home is, or
// who it is. Another build's own prefix is added here, in a commit Merge Goat reads.
const ENV_ALLOWED = /^(ASIPILL_[A-Z0-9_]{1,40}|HEAVY_JOB_PRIORITY|PYTHONIOENCODING|PYTHONUTF8)$/;
/** A build's fixed variables: { NAME: value }, at most 20, names on the allowlist (ENV_ALLOWED), values one line of 300 at most. {} when none. */
export function cleanBuildEnv(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return {};
  const out = {};
  for (const [k, v] of Object.entries(e).slice(0, 20)) {
    if (!ENV_ALLOWED.test(k) || typeof v !== 'string' || /[\u0000-\u001f\u007f]/.test(v) || v.length > 300) continue;
    out[k] = v;
  }
  return out;
}

export function cleanBuildProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const allow = cleanRules(p.allow);
  // deny: rules passed as --disallowedTools, which win over the list (ASI Piller 7 Dec: "Read" alone would reach .env files,
  // ~/.ssh, ~/.claude, AppData). env: fixed variables for the build ({JOB} and {DATE} filled in, profileForJob); envIfToday:
  // more, only when the job's name carries today's date (the dated show jumps the heavy line, his call 3 Dec; a rebuild of
  // a past issue does not). lowPriority: the build's process tree at below-normal priority (his Oasis was unusable during
  // builds without it, 24 Nov).
  const deny = cleanRules(p.deny);
  const env = cleanBuildEnv(p.env);
  const envIfToday = cleanBuildEnv(p.envIfToday);
  const extras = { ...(deny.length ? { deny } : {}), ...(Object.keys(env).length ? { env } : {}), ...(Object.keys(envIfToday).length ? { envIfToday } : {}), ...(p.lowPriority === true ? { lowPriority: true } : {}) };
  const model = typeof p.model === 'string' && MODEL.test(p.model.trim()) ? p.model.trim() : null;
  const rules = cleanBuildRules(p.rules);
  const most = Number.isInteger(p.atMostAlive) && p.atMostAlive >= 1 && p.atMostAlive <= 4 ? p.atMostAlive : null;
  // full: the build agent is a full agent of the village, nothing kept (the owner by voice, 6 Dec 13:4x, on the Studio's
  // video agent: 'it should do absolutely everything ... just as full citizen as all the other agents'): its own mode
  // bypass, the world tools, its memory, the web, say/wake/tell. Only the owner sets it (index.js setBuildProfile).
  if (p.full === true) return { model, allow, cwd: cleanCwd(p.cwd), full: true, ...(most ? { atMostAlive: most } : {}), ...extras };
  if (!allow.length && !model && !rules) return null;
  return { model, allow, cwd: cleanCwd(p.cwd), ...(rules ? { rules } : {}), ...(most ? { atMostAlive: most } : {}), ...extras };
}

/** Does `next` add nothing to `now` in rules and cap? (Model, folder and the allow list are compared by the caller.) */
export function buildRulesWithin(next, now) {
  const key = (x) => JSON.stringify(x);
  const within = (a = [], b = []) => a.every((x) => b.some((y) => key(y) === key(x)));
  const n = next?.rules;
  const o = now?.rules;
  const rulesOk = !n || (!!o && ['read', 'write', 'readUnder', 'writeUnder', 'tools'].every((k) => within(n[k], o[k])));
  return rulesOk && (!next?.full || !!now?.full) && (next?.atMostAlive || 4) <= (now?.atMostAlive || 4);
}

/**
 * Does `next` loosen nothing of `now`'s deny list, variables and priority? A deny rule dropped, any variable added,
 * changed or dropped, or the low priority dropped widens (a dropped ASIPILL_IMAGE_FALLBACK=0 would let a failure become
 * a paid picture). -> the words for what it changes ([] when nothing).
 */
export function buildExtrasAdded(next, now) {
  const out = [];
  const gone = (now?.deny || []).filter((r) => !(next?.deny || []).includes(r));
  if (gone.length) out.push(`no longer barred: ${gone.join(', ')}`);
  for (const k of ['env', 'envIfToday']) {
    const a = next?.[k] || {}; const b = now?.[k] || {};
    const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((n) => a[n] !== b[n]);
    if (names.length) out.push(`${k === 'env' ? 'its variables' : "its variables on today's job"}: ${names.map((n) => (n in a ? `${n}=${a[n]}` : `${n} removed`)).join(', ')}`);
  }
  if (now?.lowPriority && !next?.lowPriority) out.push('at normal priority (no longer below normal)');
  return out;
}

/**
 * The kinds of rules against a build, in words, in the order they are said. A kind is [words, its rules, the exact rules
 * it takes to say it without a limit]. Those are compared as whole strings, since the asker writes the list: a rule that
 * only looks like one (Bash(say.mjs nothing), Read(C:/nowhere/x.env)) bars nothing. When one of them is missing the
 * words say '(only some ways)' (Merge Goat's HOLDs on 069eda0a and e1bdee6d). [a, b] in the list: either will do.
 */
const shells = (...rules) => rules.flatMap((r) => [`Bash(${r})`, `PowerShell(${r})`]);
const BAR_KINDS = [
  ['messages to other agents', /(say|tell|wake)\.mjs|^SendMessage$|^PushNotification$/, [...shells('*say.mjs*', '*tell.mjs*', '*wake.mjs*'), 'SendMessage']],
  ['your own Chrome', /^mcp__claude-in-chrome/, [['mcp__claude-in-chrome', 'mcp__claude-in-chrome__*']]],
  ['uploading', /^(Bash|PowerShell)\(.*(upload|git push)/i, ['Bash(git push*)', ...shells('*upload_chain*', '*uploader.py*'), 'Bash(*innermost.upload*)', 'Bash(*oasis-uploader*)', 'Bash(*upload_extras*)']],
  ['key and sign-in files', /^Read\(.*(\.env|\.ssh|\.aws|\.oasis|\.codex|credentials|AppData)/i, ['Read(//**/.env)', 'Read(//**/.env.*)', 'Read(~/.ssh/**)', 'Read(~/.aws/**)', 'Read(~/.oasis/**)', 'Read(~/.codex/**)', 'Read(//**/.credentials.json)', 'Read(~/AppData/Roaming/**)', 'Read(~/AppData/Local/Google/**)']],
  ["the Oasis's paid tools", /^mcp__oasis__(generate_|text_to_|conjure_|process_conjured|avatarpic_)/, ['generate_image', 'generate_video', 'generate_voice', 'text_to_pic', 'text_to_pic_building', 'text_to_video', 'text_to_music', 'conjure_asset', 'conjure_framed_picture', 'process_conjured_asset', 'avatarpic_merlin', 'avatarpic_user'].map((n) => `mcp__oasis__${n}`)],
  ['starting later runs of itself', /^(RemoteTrigger|CronCreate|ScheduleWakeup)$/, ['RemoteTrigger', 'CronCreate', 'ScheduleWakeup']],
  ['clearing a world', /^mcp__oasis__clear_world$/, ['mcp__oasis__clear_world']],
];
/** Deny rules in words: 'messages to other agents, your own Chrome, ...'; a rule of no known kind as it is written. */
export function barWords(deny = []) {
  const left = [...deny];
  const said = [];
  for (const [words, kind, whole] of BAR_KINDS) {
    const hit = left.filter((r) => kind.test(r));
    if (!hit.length) continue;
    said.push(whole.every((w) => [w].flat().some((r) => hit.includes(r))) ? words : `${words} (only some ways)`);
    for (const r of hit) left.splice(left.indexOf(r), 1);
  }
  const more = left.length > 8 ? `, and ${left.length - 8} more` : '';
  return `${[...said, ...left.slice(0, 8).map((r) => short(r, 80))].join(', ')}${more}`;
}

/** In one line; a longer one ends with a mark. */
function short(v, n) { const s = clip(v, n + 1); return s.length > n ? `${s.slice(0, n)}…` : s; }

const modelWords = (m) => { const x = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/.exec(m || ''); return x ? `Claude ${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}${x[3] ? `.${x[3]}` : ''}` : m; };
/** One of a build's fixed variables as a sentence, or null for one that changes nothing he would care about (text encoding). */
function settingWords(name, value) {
  if (/^PYTHON/.test(name)) return null;
  const on = value !== undefined;
  if (name === 'ASIPILL_IMAGE_FALLBACK') return value === '0' ? 'Pictures only from the ChatGPT plan, never the paid service.' : 'When the ChatGPT plan fails, a picture may come from the paid service.';
  if (name === 'HEAVY_JOB_PRIORITY') return on ? 'It goes ahead of other heavy work on this PC.' : 'It no longer goes ahead of other heavy work on this PC.';
  return on ? `A setting for its scripts: ${name} is ${short(value, 300)}.` : `A setting its scripts no longer get: ${name}.`;
}

/**
 * What the owner is asked when someone wants a wider build list for `name` (index.js setBuildProfile), on his page and on
 * Telegram alike -> { what, lines }. The grant comes first and whole (the owner, 10 Dec: '45 rules against it' read to him
 * as rules he was signing). Then what is not barred any more and the warning about its own scripts, then the rest in short
 * lines; a long list of what is added comes last, so nothing that matters is below it, out of sight (Merge Kid, 10 Dec).
 * A full build is said whole every time, whatever it had before. by: 'by Tyler (an agent of this village)'.
 */
export function buildAskWords({ name, next, now = null, by = '' }) {
  const oldEnv = { ...(now?.env || {}) }; const env = { ...(next.env || {}) };
  const today = { ...(next.envIfToday || {}) }; const oldToday = { ...(now?.envIfToday || {}) };
  const settings = (a, b, every) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((n) => every ? n in a || n in b : a[n] !== b[n]).map((n) => settingWords(n, a[n])).filter(Boolean);
  const gone = (now?.deny || []).filter((r) => !(next.deny || []).includes(r));
  const added = next.full ? [] : next.allow.filter((t) => !(now?.allow || []).includes(t));
  const rules = !next.full && next.rules && !buildRulesWithin({ rules: next.rules }, now);
  const lines = [];
  if (gone.length) lines.push(`No longer barred: ${barWords(gone)}.`);
  if (!next.full && scriptsWarning(next.allow)) lines.push(scriptsWarning(next.allow));
  if (next.deny?.length) lines.push(`Still barred: ${barWords(next.deny)}.`, 'That stops the usual ways. A script a builder writes itself could get around it.');
  else if (next.full) lines.push('Nothing is barred.');
  const cwd = next.cwd ? `in the folder ${next.cwd}` : "in the agent's own folder";
  lines.push(`Each runs on ${next.model ? modelWords(next.model) : "the agent's own model"}, ${cwd}, at most ${next.atMostAlive || 4} at a time.`);
  lines.push(...settings(env, oldEnv, next.full));
  for (const s of settings(today, oldToday, next.full)) lines.push(`Only for today's one: ${s[0].toLowerCase()}${s.slice(1)}`);
  if (now?.lowPriority && !next.lowPriority) lines.push('It no longer gives way to what you run on this PC.');
  if (by) lines.push(`Asked ${by}.`);
  if (rules) lines.push(`Its own rules: ${rulesText(next.rules)}`);
  if (added.length) lines.push(`New on the list of what they run without asking (${added.length}):`, ...added);
  return { what: next.full ? `${name} builders may do anything without asking.` : added.length || rules ? `${name} builders may do more without asking.` : `${name} builders run in a new way.`, lines };
}

/** The failing line of a stopped build (index.js buildStop): his words in one line of 200 at most, or the time-out line. */
export function buildStopLine(why) {
  return (typeof why === 'string' && why.trim() ? why : 'stopped: its time ran out').replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** The local date, YYYY-MM-DD. */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** The profile for one job: '{JOB}' in its rules becomes the job's name. Throws when a rule names one and none fits. */
export function profileForJob(p, job, today = localDate()) {
  const plain = !p.env && !p.envIfToday && !JSON.stringify([p.rules || {}, p.deny || []]).includes('{JOB}') && !p.allow.some((t) => t.includes('{JOB}'));
  if (plain) return p;
  const { envIfToday, ...rest } = p;
  const okJob = typeof job === 'string' && BUILD_JOB.test(job);
  // Today's variables only when the job's name carries today's date (dose_2026-12-08 on 8 Dec).
  const env = { ...(p.env || {}), ...(envIfToday && okJob && job.includes(today) ? envIfToday : {}) };
  const withEnv = { ...rest, ...(Object.keys(env).length ? { env } : {}) };
  const needs = JSON.stringify([p.rules || {}, p.deny || [], env]).includes('{JOB}') || p.allow.some((t) => t.includes('{JOB}'));
  const fillDate = (v) => String(v).split('{DATE}').join(today);
  const filledEnv = (f) => (withEnv.env ? { env: Object.fromEntries(Object.entries(withEnv.env).map(([k, v]) => [k, fillDate(f(v))])) } : {});
  if (!needs) return { ...withEnv, ...filledEnv((v) => v) };
  if (!okJob) throw new Error("job: this build's rules name a job folder ({JOB}), so it needs the job's name (letters, digits, '.', '_', '-')");
  const fill = (v) => String(v).split('{JOB}').join(job);
  const r = p.rules;
  return { ...withEnv, allow: p.allow.map(fill), ...(p.deny ? { deny: p.deny.map(fill) } : {}), ...filledEnv(fill), ...(r ? { rules: { ...r, read: r.read.map(fill), write: r.write.map(fill), readUnder: r.readUnder.map(fill), writeUnder: r.writeUnder.map(fill) } } : {}) };
}

/**
 * May one more build agent start beside these? Only builds that are not over count: a finished one (built or failed)
 * stands there until the owner dismisses it, its process stopped, and refuses nobody (Anorak 9 Dec, found by Tyler and
 * the ASI Piller: with at most 1, yesterday's builder still waiting to be watched refused today's). First the show's own
 * cap (atMostAlive), then the village's. -> the reason why not, or null.
 * @param {{ id: string, name: string, atMostAlive?: number|null }} show
 * @param {Array<{ name: string, buildFor: string, building?: { endedAt?: number|null }|null }>} builders every build agent here
 */
export function buildCapProblem(show, builders, villageMax) {
  const atWork = builders.filter((x) => !x.building?.endedAt);
  const mine = atWork.filter((x) => x.buildFor === show.id);
  const names = (list) => list.map((x) => x.name).join(', ');
  if (show.atMostAlive && mine.length >= show.atMostAlive) return `${show.name} has ${mine.length === 1 ? 'a build agent' : `${mine.length} build agents`} at work already (${names(mine)}), at most ${show.atMostAlive} at a time: ${mine.length === 1 ? 'its build' : 'one build'} ends first, or he dismisses ${mine.length === 1 ? 'it' : 'one'}`;
  if (atWork.length >= villageMax) return `${atWork.length} build agents are at work already (${names(atWork)}), at most ${villageMax} here: one build ends first, or he dismisses one`;
  return null;
}

/**
 * Does this build agent stay without a process when the engine starts? Its build is over and nothing waits for it: no
 * turn cut off in the middle, no message on its way, and no process that held its session as the engine came up (after a
 * crash its own old one may still be closing: the normal start waits it out and keeps the watch for sessions open
 * elsewhere off it, which would let go of the agent; Merge Goat's HOLD on d4e09bdc). A finished one stands until the owner dismisses it, with no bound on
 * how many (buildCapProblem), and a Claude process holds about 400 MB even when idle; his next message starts it.
 * @param {{ buildFor?: string|null, building?: { endedAt?: number|null }|null }} entry its roster entry
 */
export function restsAfterBuild(entry, { midTurn = false, waiting = 0, held = false } = {}) {
  return Boolean(entry?.buildFor && entry.building?.endedAt) && !midTurn && !waiting && !held;
}

/** The running build as kept in the roster, or null. */
export function cleanBuilding(b) {
  if (!b || typeof b !== 'object' || typeof b.title !== 'string' || !b.title.trim()) return null;
  const p = cleanBuildProfile({ model: b.model, allow: b.allow, cwd: b.cwd, rules: b.rules, full: b.full, deny: b.deny, env: b.env, lowPriority: b.lowPriority }) || { model: null, allow: [], cwd: null };
  return {
    title: clip(b.title, 80),
    by: b.by ? clip(b.by, 60) : null,
    startedAt: Number.isFinite(b.startedAt) ? b.startedAt : Date.now(),
    ownSessionId: typeof b.ownSessionId === 'string' && /^[0-9a-f-]{36}$/i.test(b.ownSessionId) ? b.ownSessionId : null,
    model: p.model,
    allow: p.allow,
    cwd: p.cwd,
    ...(p.rules ? { rules: p.rules } : {}),
    ...(p.full ? { full: true } : {}),
    ...(p.deny ? { deny: p.deny } : {}),
    ...(p.env ? { env: p.env } : {}),
    ...(p.lowPriority ? { lowPriority: true } : {}),
    ...(typeof b.job === 'string' && BUILD_JOB.test(b.job) ? { job: b.job } : {}),
    endedAt: Number.isFinite(b.endedAt) ? b.endedAt : null,
    state: b.state === 'built' || b.state === 'failed' ? b.state : null,
    line: b.line ? clip(b.line, 600) : null,
  };
}

/**
 * The one line the agent's own thread gets when its build ends: title, file, minutes, and the gates passed or the line
 * that failed. Values from the watcher, cleaned (one line each, short): never the build's own reading.
 */
export function buildEndLine({ title, file, minutes, gates, failing } = {}) {
  const parts = [`Build ended: ${clip(title, 80) || 'a build'}`];
  if (file) parts.push(`file ${clip(file, 260)}`);
  if (Number.isFinite(Number(minutes)) && Number(minutes) >= 0) parts.push(`${Math.round(Number(minutes))} min`);
  if (failing) parts.push(`stopped at: ${clip(failing, 200)}`);
  else if (gates) parts.push(`gates passed: ${clip(gates, 200)}`);
  return `${parts.join(' · ')}. (Your build thread did the work; this line is all of it that comes here.)`;
}

/** The sentence a refused tool ends a build's turn with. */
export function buildRefusedLine(title, what) {
  return `The build "${clip(title, 80)}" stopped: it tried ${clip(what, 160)}, which is not on its build list. The list is in this agent's settings (While building).`;
}

/**
 * Rules that let a build run code it chooses (Tyler, Merge Goat 5 Dec: with them its list is a tripwire, not a wall):
 * bare Bash; or an interpreter whose script is open: nothing named after its flags (any arguments, -c, -e), or a name
 * with a wildcard (a module or a script in a folder the build writes). A fixed script (python viz/render.py:*) is not
 * counted. -> the matching rules.
 */
const INTERPRETER = /^(node|python3?|py|pwsh|powershell|cmd|bash|sh|deno|bun|npx|uv|\S*python(\.exe)?|\S*node(\.exe)?)$/i;
// Tools that run commands of their own when their arguments are open (Merge Goat 5 Dec: git -c core.pager or aliases,
// npm/pnpm/yarn run with scripts the build can edit, make with its Makefile).
const RUNNERS = /^(git|npm|pnpm|yarn|make|nmake|cargo|go|gradle|mvn)$/i;
const EDITS = /^(Write|Edit|MultiEdit|NotebookEdit)(\(|$)/;
export function runsOwnScripts(allow = []) {
  // With a file-writing rule on the list, even a fixed script can be rewritten and then run.
  const canWrite = allow.some((r) => EDITS.test(r));
  return allow.filter((r) => {
    if (r === 'Bash') return true;
    const m = /^Bash\((.*)\)$/.exec(r);
    if (!m) return false;
    const open = /:\*$|\s\*$/.test(m[1].trim());
    const tokens = m[1].replace(/:\*$/, '').trim().split(/\s+/);
    // A runner counts with open arguments, or at all once the list can write files (package.json, a Makefile).
    if (RUNNERS.test(tokens[0])) return canWrite || open || tokens.some((t) => t.includes('*'));
    if (!INTERPRETER.test(tokens[0])) return false;
    if (canWrite) return true;
    // The first thing named after the flags is the script (or the module after -m); what follows are its arguments.
    const named = tokens.slice(1).filter((t) => !/^-[A-Za-z]$/.test(t));
    return named.length === 0 || named[0].includes('*');
  });
}

/** The warning his YES carries when the list runs scripts (one line). */
export function scriptsWarning(allow = []) {
  const r = runsOwnScripts(allow);
  return r.length ? `Note: ${r.length} of the commands on its list let the build run code it writes itself (${r.slice(0, 3).join(', ')}${r.length > 3 ? ', ...' : ''}). Such code could read a named sender's secret file in ~/.oasis/senders and post as that sender (a watcher, or Anorak's scripts). The list then stops mistakes, not a determined build.` : ''
}

/**
 * Why a build agent may not take this name, or null (Merge Goat's LOW on a5ae46dc: 'Hustlеr' with a Cyrillic е, or
 * 'Hus tler', would stand as a lookalike body beside Hustler): plain printable ASCII only, and no name that reads like
 * an agent's already here (origin.js nameSkeleton: case, spacing, punctuation, look-alike digits).
 */
export function buildAgentNameProblem(name, existing = []) {
  if (!/^[ -~]+$/.test(String(name || ''))) return `a build agent's name is plain letters, digits and punctuation: "${name}"`;
  // Two readings, so neither a look-alike letter ('Ty!er') nor added punctuation ('Tyler!', Merge Goat's NIT) passes.
  const readings = (v) => [nameSkeleton(v), nameSkeleton(String(v).replace(/[^A-Za-z0-9]+/g, ''))];
  const mine = readings(name);
  const twin = existing.find((x) => readings(x).some((r) => mine.includes(r)));
  return twin ? `"${name}" reads like ${twin}, who is here already` : null;
}
