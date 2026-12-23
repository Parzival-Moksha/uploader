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
import { cleanAllowRules } from './allow-rules.js';
import { ONLINE_MISSION_DENY } from './online-mission.js';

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

/**
 * Characters nobody sees but that change what is read: text turned around (U+202E and its like), zero-width ones, blanks
 * that are no plain space (U+00A0, U+3164, U+2800), line separators, and (hasUnseen alone) line breaks and other controls, which could put a line of the asker's own among the
 * engine's. A request with one is refused (index.js setBuildProfile); a profile that has a hidden one all the same is no
 * profile, for a dropped bar would loosen it (Hacker, 22 Dec).
 */
const HIDDEN = /(?! )[\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/u;
const HIDDEN_OR_BREAK = /(?! )[\p{Cc}\p{Cf}\p{Z}\p{Default_Ignorable_Code_Point}\u2800]/u;
export function hasUnseen(p, re = HIDDEN_OR_BREAK) {
  if (typeof p === 'string') return re.test(p);
  return !!p && typeof p === 'object' && Object.entries(p).some(([k, v]) => re.test(k) || hasUnseen(v, re));
}

export function cleanBuildProfile(p) {
  if (!p || typeof p !== 'object' || hasUnseen(p, HIDDEN)) return null;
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
/**
 * Bars in words and rule by rule: words, the kinds; rules, each one those words do not say exactly (a kind of which only
 * a part is there, one that merely looks like its kind, one of no kind), whole.
 */
export function barParts(deny = []) {
  const left = [...deny];
  const words = [];
  const rules = [];
  for (const [name, kind, whole] of BAR_KINDS) {
    const hit = left.filter((r) => kind.test(r));
    if (!hit.length) continue;
    const all = whole.every((w) => [w].flat().some((r) => hit.includes(r)));
    words.push(all ? name : `${name} (only some ways)`);
    rules.push(...(all ? minus(hit, whole.flat()) : hit));
    for (const r of hit) left.splice(left.indexOf(r), 1);
  }
  return { words, rules: [...rules, ...left] };
}
const modelWords = (m) => { const x = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?$/.exec(m || ''); return x ? `Claude ${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}${x[3] ? `.${x[3]}` : ''}` : m; };
// The switch only bars the paid service or not; where pictures come from first changes (Anorakdev, 22 Dec).
const PAID_PICTURES = 'Pictures may come from the paid service.';
const NO_PAID_PICTURES = 'Pictures never come from the paid service.';
const GIVES_WAY = 'It gives way to what you run on this PC.';
/** One of a build's fixed variables as a sentence, or null for plain UTF-8 text, which is nothing he would care about. */
function settingWords(name, value) {
  const on = value !== undefined;
  if (/^PYTHON/.test(name)) return on && /^(utf-?8|1)$/i.test(value) ? null : `How its scripts write text: ${name} is ${on ? value : 'not set any more'}.`;
  if (name === 'ASIPILL_IMAGE_FALLBACK') return value === '0' ? NO_PAID_PICTURES : PAID_PICTURES;
  if (name === 'HEAVY_JOB_PRIORITY') return on ? 'It goes ahead of other heavy work on this PC.' : 'It no longer goes ahead of other heavy work on this PC.';
  return on ? `A setting for its scripts: ${name} is ${value}.` : `A setting its scripts no longer get: ${name}.`;
}

const LIMITS = 'That stops the usual ways. A script a builder writes itself could get around it.';
const minus = (a = [], b = []) => a.filter((x) => !b.includes(x));
const modelName = (m) => (m ? modelWords(m) : "the agent's own model");
const folderName = (c) => (c ? `the folder ${c}` : "the agent's own folder");
const lower = (s) => `${s[0].toLowerCase()}${s.slice(1)}`;
const upper = (s) => `${s[0].toUpperCase()}${s.slice(1)}`;
const things = (n) => `${n} thing${n === 1 ? '' : 's'}`;
/** The same text for the same content, whatever the order it was written in. */
const canon = (x) => (Array.isArray(x) ? `[${x.map(canon).sort().join(',')}]` : x && typeof x === 'object' ? `{${Object.keys(x).sort().map((k) => `${k}:${canon(x[k])}`).join(',')}}` : JSON.stringify(x ?? null));
/**
 * A list he is asked to say Yes to, always whole: in the sentence when it is short, else the sentence says how many and
 * the list stands below, one a line. Never 'the first three' or a cut rule: the asker writes the order and the length
 * (Hacker's HOLD on cc5aec1b). -> { line, list }
 */
function wholeList(head, items) {
  const text = items.join(', ');
  if (items.length <= 3 && text.length <= 120) return { line: `${head}: ${text}.`, list: [] };
  return { line: `${head}: ${things(items.length)}, listed below.`, list: [`${head} (${items.length}):`, ...items] };
}
/** Bars, in words where words say it exactly, and rule by rule where they do not. -> { line, list } */
function wholeBars(head, deny) {
  const { words, rules } = barParts(deny);
  if (!words.length) return wholeList(head, rules);
  const w = rules.length ? wholeList(`${head}, rule by rule`, rules) : null;
  return { line: `${head}: ${words.join(', ')}.${w && !w.list.length ? ` ${w.line}` : ''}`, list: w?.list || [] };
}
/** An agent's own rules (allow-rules.js) -> [{ key, text }]: compared by kind and value, never by the words (Hacker). */
const ruleEntries = (r) => [
  ['commands', (x) => `run ${x}`], ['writeUnder', (x) => `write under ${x}`], ['write', (x) => `write the files ${x}`],
  ['readUnder', (x) => `read under ${x}`], ['read', (x) => `read the files ${x}`],
  ['tools', (t) => (typeof t === 'string' ? `the world tool ${t}` : `the world tool ${t.tool}, only on ids ${t.ids}`)],
].flatMap(([kind, say]) => (r?.[kind] || []).map((x) => ({ key: `${kind} ${canon(x)}`, text: say(x) })));
const textsNotIn = (a, b) => a.filter((x) => !b.some((y) => y.key === x.key)).map((x) => x.text);
const PROFILE_FIELDS = ['model', 'cwd', 'allow', 'deny', 'env', 'envIfToday', 'lowPriority', 'full', 'rules', 'atMostAlive'];

/**
 * What differs between the list he approved (`now`, the engine's own copy) and the one asked for, field by field, never
 * from the asker's words (Anorakdev, 22 Dec: a move from Opus 5.5 to 5.6 read like a brand-new permission to do
 * anything) -> [{ field, more, line, list }]. more: they may do more without asking. list: the rules themselves, whole,
 * when the line has no room for them. The dearest news first. A field this code does not know is named, so "only the
 * model changes" is said only when it is so.
 */
export function buildChanges(next, now) {
  const out = [];
  const add = (field, said, more = false) => out.push({ field, more, ...(typeof said === 'string' ? { line: said, list: [] } : said) });
  if (next.full && !now.full) add('full', 'They may do anything without asking, not only what is on their list.', true);
  if (!next.full && now.full) add('full', 'They may no longer do anything they like, only what is on their list.');
  const gone = minus(now.deny, next.deny);
  const barred = minus(next.deny, now.deny);
  if (gone.length) {
    const w = wholeBars('No longer barred', gone);
    add('deny', next.full && !next.deny?.length ? { ...w, line: `${w.line} Nothing is barred.` } : w, true);
  }
  const added = minus(next.allow, now.allow);
  const dropped = minus(now.allow, next.allow);
  if (next.full && (added.length || dropped.length)) add('allow', 'Their list changes too. It means nothing while they may do anything.');
  if (added.length) add('allow', wholeList(next.full ? 'New on that list' : 'New without asking', added), !next.full);
  if (dropped.length) add('allow', wholeList(next.full ? 'Off that list' : 'Off the list of what they do without asking', dropped));
  if (canon(next.rules) !== canon(now.rules)) {
    const has = ruleEntries(next.rules); const had = ruleEntries(now.rules);
    const wider = textsNotIn(has, had); const less = textsNotIn(had, has);
    if (wider.length) add('rules', wholeList('New in their own rules', wider), true);
    if (less.length) add('rules', wholeList('Off their own rules', less));
  }
  if (barred.length) add('deny', wholeBars('Barred from now on', barred));
  if ((next.model || null) !== (now.model || null)) add('model', `The model: from ${modelName(now.model)} to ${modelName(next.model)}.`);
  if ((next.cwd || null) !== (now.cwd || null)) add('cwd', `Where they work: from ${folderName(now.cwd)} to ${folderName(next.cwd)}.`);
  if ((next.atMostAlive || 4) !== (now.atMostAlive || 4)) add('atMostAlive', `At most ${next.atMostAlive || 4} at a time, until now ${now.atMostAlive || 4}.`);
  for (const k of ['env', 'envIfToday']) {
    const a = next[k] || {}; const b = now[k] || {};
    for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (a[n] === b[n]) continue;
      const said = settingWords(n, a[n]) || `How its scripts write text: ${n} is ${a[n]}.`;
      add(`${k}.${n}`, k === 'env' ? said : `Only for today's one: ${lower(said)}`);
    }
  }
  if (Boolean(next.lowPriority) !== Boolean(now.lowPriority)) add('lowPriority', next.lowPriority ? GIVES_WAY : 'It no longer gives way to what you run on this PC.');
  for (const k of new Set([...Object.keys(next), ...Object.keys(now)])) {
    if (!PROFILE_FIELDS.includes(k) && canon(next[k]) !== canon(now[k])) add(k, `Something this Oasis has no words for changes too: ${k} is ${JSON.stringify(next[k] ?? null)}.`, true);
  }
  return out;
}

/** How they run and with what, in lines; `skip`: the fields said elsewhere already. */
function runLines(p, skip = new Set()) {
  const runs = [
    skip.has('model') ? null : `on ${modelName(p.model)}`,
    skip.has('cwd') ? null : `in ${folderName(p.cwd)}`,
    skip.has('atMostAlive') ? null : `at most ${p.atMostAlive || 4} at a time`,
  ].filter(Boolean);
  const out = runs.length ? [`Each runs ${runs.join(', ')}.`] : [];
  for (const k of ['env', 'envIfToday']) {
    for (const [n, v] of Object.entries(p[k] || {})) {
      const w = skip.has(`${k}.${n}`) ? null : settingWords(n, v);
      if (w) out.push(k === 'env' ? w : `Only for today's one: ${lower(w)}`);
    }
  }
  if (p.lowPriority && !skip.has('lowPriority')) out.push(GIVES_WAY);
  return out;
}

/**
 * What the owner is asked when someone wants a wider build list for `name` (index.js setBuildProfile) ->
 * { what, lines, first }. On his page the first `first` lines stand under `what`, the rest behind a click; Telegram and
 * the dialog, where nothing can be clicked open, show them all (the owner, 22 Dec: far too long).
 * The rule (Merge Goat's and Hacker's HOLDs on cc5aec1b, Anorakdev, 22 Dec): everything new stands before the click, whole,
 * however long; only what he approved before goes behind it. So a first request has no click. Nothing is sorted by
 * danger or shortened: the asker writes the order. The rules themselves stand last, what gives
 * more before what holds back.
 * With a list he approved before (now): what differs opens it, the rest is said to stay as he approved it. A full build
 * whose bars fall is still said whole (Merge Goat). by: 'by Tyler (an agent of this village)'.
 */
export function buildAskWords({ name, next, now = null, by = '' }) {
  const asked = by ? [`Asked ${by}.`] : [];
  const words = (what, first, stays = []) => ({ what, lines: [...first, ...stays], first: first.length });
  const warning = next.full ? '' : scriptsWarning(next.allow);
  if (!now) {
    const list = next.allow.length ? wholeList(next.full ? 'Their list, which means nothing while they may do anything' : 'Without asking', next.allow) : null;
    const own = !next.full && next.rules ? wholeList('Their own rules let them', ruleEntries(next.rules).map((x) => x.text)) : null;
    const bars = next.deny?.length ? wholeBars('Barred', next.deny) : null;
    const more = !next.full && (list || own);
    return words(next.full ? `${name} builders may do anything without asking.` : more ? `${name} builders may do more without asking.` : `${name} builders run in a new way.`, [
      ...(more ? [own?.line, list?.line, warning].filter(Boolean) : []),
      ...(bars ? [bars.line, LIMITS] : next.full ? ['Nothing is barred.'] : []),
      ...runLines(next), ...(next.full && list ? [list.line] : []), ...asked,
      ...(own?.list || []), ...(list?.list || []), ...(bars?.list || []),
    ]);
  }
  const changes = buildChanges(next, now);
  const changed = new Set(changes.map((c) => c.field));
  const more = changes.some((c) => c.more);
  const [one] = changes;
  // One short change is said in the heading, which does not scroll; a longer one stands under it (Merge Kid).
  const onlyOne = changes.length === 1 && !more && !one.list.length && (one.field === 'model' || one.line.length <= 120);
  // This line also stands alone (Mindcraft's log, the small window at a desk), so it never says less than there is.
  const what = next.full && more ? `${name} builders may do anything without asking.`
    : more ? `${name} builders may do more without asking.`
      : onlyOne && one.field === 'model' ? `${name} builders: only the model changes, from ${modelName(now.model)} to ${modelName(next.model)}.`
        : onlyOne ? `${name} builders, one change: ${lower(one.line)}` : `${name} builders: ${things(changes.length)} change${changes.length === 1 ? 's' : ''}.`;
  const first = onlyOne ? [] : changes.map((c) => c.line);
  const warned = warning && !now.full && scriptsWarning(now.allow) === warning;
  if (warning && !warned) first.push(warning);
  const kept = (next.deny || []).filter((r) => (now.deny || []).includes(r));
  if (next.deny?.length && !kept.length) first.push(LIMITS);
  first.push(next.full && now.full && !more ? 'The rest stays as you approved it: they may do anything without asking.' : 'The rest stays as you approved it.');

  const stays = [];
  const bars = kept.length ? wholeBars('Barred', kept) : null;
  if (bars) stays.push(bars.line, LIMITS, ...bars.list);
  else if (next.full && now.full && !next.deny?.length && !changed.has('deny')) stays.push('Nothing is barred.');
  stays.push(...runLines(next, changed));
  if (warned) stays.push(warning);
  const had = ruleEntries(now.rules);
  const own = ruleEntries(next.rules).filter((x) => had.some((y) => y.key === x.key)).map((x) => x.text);
  if (own.length) stays.push(`Their own rules (${own.length}):`, ...own.map(upper));
  const allow = next.full ? [] : next.allow.filter((r) => now.allow.includes(r));
  if (allow.length) stays.push(`What they do without asking (${allow.length}):`, ...allow);
  const lists = changes.flatMap((c) => c.list);
  return words(what, [...first, ...asked, ...lists], stays.length ? ['Already approved by you:', ...stays] : []);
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
  if (b.onlineMission === true) {
    const cwd = cleanCwd(b.cwd);
    if (!cwd) return null;
    // Hard-lock online-mission builders across restarts: never full, zero CLI allowlist, mandatory deny list,
    // no commands/world tools, strictly readUnder/writeUnder its own folder.
    const extraDeny = cleanRules(b.deny);
    const deny = [...new Set([...ONLINE_MISSION_DENY, ...extraDeny])];
    return {
      title: clip(b.title, 80),
      by: b.by ? clip(b.by, 60) : 'the owner',
      startedAt: Number.isFinite(b.startedAt) ? b.startedAt : Date.now(),
      ownSessionId: null,
      model: typeof b.model === 'string' && MODEL.test(b.model.trim()) ? b.model.trim() : null,
      allow: [],
      cwd,
      rules: { commands: [], read: [], write: [], readUnder: [cwd], writeUnder: [cwd], tools: [] },
      deny,
      lowPriority: true,
      onlineMission: true,
      ...(typeof b.job === 'string' && BUILD_JOB.test(b.job) ? { job: b.job } : {}),
      endedAt: Number.isFinite(b.endedAt) ? b.endedAt : null,
      state: b.state === 'built' || b.state === 'failed' ? b.state : null,
      line: b.line ? clip(b.line, 600) : null,
    };
  }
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
 * bare Bash or PowerShell; or an interpreter whose script is open: nothing named after its flags (any arguments, -c, -e), or a name
 * with a wildcard (a module or a script in a folder the build writes). A fixed script (python viz/render.py:*) is not
 * counted. -> the matching rules.
 */
const INTERPRETER = /^((node|python3?|py|pwsh|powershell|cmd|bash|sh|deno|bun|npx|uv|\S*python|\S*node)(\.exe)?|iex|invoke-expression|start-process|saps|start)$/i;
// Tools that run commands of their own when their arguments are open (Merge Goat 5 Dec: git -c core.pager or aliases,
// npm/pnpm/yarn run with scripts the build can edit, make with its Makefile).
const RUNNERS = /^(git|npm|pnpm|yarn|make|nmake|cargo|go|gradle|mvn)$/i;
const EDITS = /^(Write|Edit|MultiEdit|NotebookEdit)(\(|$)/;
export function runsOwnScripts(allow = []) {
  // With a file-writing rule on the list, even a fixed script can be rewritten and then run.
  const canWrite = allow.some((r) => EDITS.test(r));
  return allow.filter((r) => {
    if (r === 'Bash' || r === 'PowerShell') return true;
    const m = /^(?:Bash|PowerShell)\((.*)\)$/.exec(r);
    if (!m) return false;
    const open = /:\*$|\s\*$/.test(m[1].trim());
    // PowerShell's call sign before a program ('& node x') is not the program.
    const tokens = m[1].replace(/:\*$/, '').trim().replace(/^&\s*/, '').split(/\s+/);
    // No program named, or any program whose name fits: it chooses.
    if (!tokens[0] || tokens[0].startsWith('*')) return true;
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
