// ░▒▓ MISSION WAKE — an idle agent on no mission is woken on its open mission (the owner, 8 Dec 2026 12:00) ▓▒░
// "When Claude was not dry, why was Morrow not working? There's a bunch of open missions, they should be assigned,
// done, completed, unless they depend on other missions." (Anorak's order to Morrow, 8 Dec.) Every PASS_MS the engine
// reads the missions folder (setting missionsDir) and:
//   - a mission is active when its state's first word is open, agreed, doing, building, in (progress) or recruiting,
//     and its state does not say "after ..."; done when shipped, verified, done, closed, built, answered or merged;
//     anything else (idea, draft, parked, waiting...) waits on the owner and is left alone;
//   - it waits while a stem on its `needs:` or `blocked by:` line names a mission or question that is not done (words
//     that name no file, like "nothing", are not needs);
//   - every owned agent the mission's `who` names, idle (no process, or its turn ended), on no mission (or on one that
//     is done), and not woken on this same mission in REWAKE_MS, is sent one message on its highest ready mission, and
//     its mission is set first so the ledger credits the work (mission-credit.js, 'message'; put back if the send fails);
//     an idle agent still on a ready mission is woken again on it after REWAKE_MS ("go on");
//   - the only brake is fuel (Anorak, 8 Dec: "max parallel"): an agent whose account is dry, parked or offline stays
//     asleep (woken when the window opens); on a Claude account that is ahead of its week's pace, at most AHEAD_CAP a pass;
//   - an agent that pays per token is never woken by the waker, only by a message sent to it (Anorak and Elon, 8 Dec):
//     a Claude agent on an API key, Pi or Hermes unless its model is local, any runtime not known to be a flat
//     subscription, or a Hermes with a fallback or side-task route that is none of these, or a paid key or sign-in
//     in its home that its side tasks fall to (Merge Goat, 8 Dec).
//     Codex, Grok and Gemini are flat subscriptions and wake freely (paysPerToken);
//   - an active mission that names no agent of the village, nor the owner, nor Anorak (his to hand out), goes to Elon
//     to assign, once a day.
// The wake is stamped from its own sender, "Mission waker", never from Mindcraft: the engine reads Mindcraft as the
// owner's own word, and a mission file any agent can write must never speak as him (Merge Goat, 8 Dec).
// Pure parts are exported for tests; the loop is startMissionWake. OASIS_MISSION_WAKE=0 turns it off.
import fs from 'node:fs';
import path from 'node:path';
import { missionStem, validStem } from './mission-credit.js';

export const PASS_MS = 30 * 60_000;
export const FIRST_PASS_MS = 10 * 60_000;
export const REWAKE_MS = 6 * 60 * 60_000;
export const ASSIGN_EVERY_MS = 24 * 60 * 60_000;
/** No cap of its own (OASIS_MISSION_WAKE_MAX sets one); fuel is the brake. */
export const MAX_PER_PASS = Number(process.env.OASIS_MISSION_WAKE_MAX) || Infinity;
/** Wakes a pass on one Claude account that is ahead of its week's pace. */
export const AHEAD_CAP = 3;
/** Who the wake is from: a named sender of its own (origin.js reads 'Mindcraft' as the owner). */
export const WAKE_ORIGIN = Object.freeze({ kind: 'sender', name: 'Mission waker' });
/** A title from a file anyone can write: one line, no square brackets (no fake "[Oasis ...]" line), at most 120 characters. */
export const cleanTitle = (t) => String(t || '').replace(/[[\]\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

/** Runtimes on a flat subscription: woken freely. */
export const FLAT_RUNTIMES = new Set(['codex', 'grok', 'gemini']);
/** A model address on this machine or the home network (Ollama, llama.cpp, the InRoom box): local, so not per token. */
export function isLocalUrl(url) {
  let host;
  try { host = new URL(String(url || '')).hostname.replace(/^\[|\]$/g, '').toLowerCase(); } catch { return false; }
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (!ip) return false;
  const [a, b] = [Number(ip[1]), Number(ip[2])];
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}
/**
 * Hermes on the ChatGPT subscription (its Codex sign-in: provider openai-codex, or chatgpt.com's backend) is a flat
 * subscription (Anorak, 8 Dec); that address takes no API key, so it cannot bill per token.
 */
export function isChatgptSubscription({ baseUrl = null, provider = null } = {}) {
  if (String(provider || '').toLowerCase() === 'openai-codex') return true;
  try { const h = new URL(String(baseUrl || '')).hostname.toLowerCase(); return h === 'chatgpt.com' || h.endsWith('.chatgpt.com'); } catch { return false; }
}
/**
 * Does this agent pay per token? runtime: 'claude' or the ACP runtime's name; payer: a Claude agent's 'key' or
 * 'subscription'; baseUrl / provider: a Pi's or Hermes's model address and provider (null: unknown, so not local).
 */
export function paysPerToken({ runtime, payer = null, baseUrl = null, provider = null, routes = [], paidKeys = [] }) {
  if (runtime === 'claude') return payer === 'key';
  if (FLAT_RUNTIMES.has(runtime)) return false;
  // Hermes's other routes (fallbacks, side tasks with a provider of their own) bill too: each must be flat or local.
  if (runtime === 'hermes' && routes.some((r) => !isChatgptSubscription(r) && !isLocalUrl(r.baseUrl))) return true;
  // A paid key or sign-in it can reach: its 'auto' side tasks fall to it when the main model fails (hermesPaidKeys).
  if (runtime === 'hermes' && paidKeys.length > 0) return true;
  if (runtime === 'hermes' && isChatgptSubscription({ baseUrl, provider })) return false;
  if (runtime === 'pi' || runtime === 'hermes') return !isLocalUrl(baseUrl);
  return true;
}

/** A top-level YAML key's line rest (comment cut) and the lines under it (indented, or "- " items), or null. */
function yamlSection(lines, key) {
  const at = lines.findIndex((l) => l.startsWith(`${key}:`));
  if (at < 0) return null;
  const body = [];
  for (const l of lines.slice(at + 1)) {
    if (l.trim() && !/^[ \t-]/.test(l) && !l.startsWith('#')) break;
    body.push(l);
  }
  return { inline: lines[at].slice(key.length + 1).replace(/(^|\s)#.*$/, '').trim(), body: body.join('\n') };
}
/** A route's provider and base_url in a piece of YAML (block or flow); null when absent or empty. */
function routeIn(piece) {
  const field = (name) => new RegExp(`(?:^|[\\s{,])${name}:[ \\t]*['"]?([^'"\\s#,}]*)`).exec(piece)?.[1] || null;
  return { provider: field('provider'), baseUrl: field('base_url') };
}
const EMPTY = /^[\s[\]{},]*$/;

/**
 * A Hermes config.yaml, read at every pass so a switch to a key stops the wakes at the next one:
 * - the top-level `model:` block's { baseUrl, provider } (each null when absent);
 * - routes: every other route it may bill (Merge Goat, 8 Dec): each fallback (`fallback_providers`, and the older
 *   `fallback_model`), and each side task or delegation that names a provider or address of its own (`auxiliary.*`,
 *   `delegation`; '' / auto / main follow the main model). An entry that cannot be read is a route of unknown
 *   address, so per token.
 */
export function hermesModel(configText) {
  const text = String(configText || '').replace(/\r\n?/g, '\n');
  const block = /^model:[ \t]*\n((?:[ \t]+.*(?:\n|$))*)/m.exec(text);
  const field = (name) => (block && new RegExp(`^[ \\t]+${name}:[ \\t]*['"]?([^'"\\s#]+)`, 'm').exec(block[1])?.[1]) || null;
  const lines = text.split('\n');
  const routes = [];
  for (const key of ['fallback_providers', 'fallback_model']) {
    const s = yamlSection(lines, key);
    if (!s || /^(null|~)$/i.test(s.inline)) continue;
    const all = `${s.inline}\n${s.body}`;
    const pieces = /^[ \t]*-[ \t]/m.test(s.body) ? s.body.split(/^[ \t]*-[ \t]+/m) : s.inline.startsWith('[') ? all.split('{') : [all];
    for (const p of pieces) if (!EMPTY.test(p)) routes.push(routeIn(p));
  }
  for (const key of ['auxiliary', 'delegation']) {
    const s = yamlSection(lines, key);
    if (!s) continue;
    const pieces = key === 'auxiliary' ? s.body.split(/^[ \t]+[\w-]+:[ \t]*$/m) : [s.body];
    for (const p of pieces) {
      const r = routeIn(p);
      if (r.baseUrl || !['', 'auto', 'main'].includes(String(r.provider || '').toLowerCase())) routes.push(r);
    }
  }
  // Keys from a secret store (secrets.bitwarden.enabled) are not seen here: a route of unknown address.
  const secrets = yamlSection(lines, 'secrets');
  if (secrets && /^[ \t]+bitwarden:[ \t]*\n(?:[ \t]{3,}.*\n)*?[ \t]{3,}enabled:[ \t]*['"]?(true|yes|on)\b/im.test(`${secrets.body}\n`)) routes.push({ provider: null, baseUrl: null });
  return { baseUrl: field('base_url'), provider: field('provider'), routes };
}

/**
 * Key names whose model bills per token, from the installed Hermes's provider registry (8 Dec). Its 'auto' side-task
 * chain (OpenRouter, Nous, then these in order) and its retry on a used-up provider fall to the first one set when
 * the main model fails (Merge Goat, 8 Dec). Not here: LM Studio (local), GitHub Copilot and a Claude Code sign-in
 * (flat subscriptions). OPENAI_API_KEY is here even though a local endpoint may be given a dummy one: fails closed.
 */
export const HERMES_PAID_KEYS = new Set(['OPENROUTER_API_KEY', 'NOUS_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_TOKEN',
  'GOOGLE_API_KEY', 'GEMINI_API_KEY', 'GLM_API_KEY', 'ZAI_API_KEY', 'Z_AI_API_KEY', 'KIMI_API_KEY', 'KIMI_CODING_API_KEY',
  'KIMI_CN_API_KEY', 'STEPFUN_API_KEY', 'ARCEEAI_API_KEY', 'GMI_API_KEY', 'MINIMAX_API_KEY', 'MINIMAX_CN_API_KEY',
  'DASHSCOPE_API_KEY', 'ALIBABA_CODING_PLAN_API_KEY', 'DEEPSEEK_API_KEY', 'XAI_API_KEY', 'NVIDIA_API_KEY',
  'OPENCODE_ZEN_API_KEY', 'OPENCODE_GO_API_KEY', 'KILOCODE_API_KEY', 'HF_TOKEN', 'XIAOMI_API_KEY', 'TOKENHUB_API_KEY',
  'OLLAMA_API_KEY', 'AZURE_FOUNDRY_API_KEY']);
/** Sign-ins in Hermes's auth.json that are flat subscriptions. */
export const HERMES_FLAT_SIGNINS = new Set(['openai-codex', 'copilot', 'github-copilot']);

/**
 * The paid key names a Hermes home can reach, never a value: names in HERMES_PAID_KEYS set (non-empty) in its .env
 * text, and the sign-ins in its auth.json text (providers and credential pool) that are not flat. Text that is null
 * (could not be read; a missing file is '') or an auth.json that does not parse is 'unreadable', so per token.
 */
export function hermesPaidKeys(envText, authText) {
  if (envText == null || authText == null) return ['unreadable'];
  const out = new Set();
  for (const line of String(envText).split(/\r?\n/)) {
    const m = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=(.*)$/.exec(line);
    if (!m || !HERMES_PAID_KEYS.has(m[1].toUpperCase())) continue;
    if (m[2].replace(/(^|\s)#.*$/, '').replace(/['"\s]/g, '')) out.add(m[1].toUpperCase());
  }
  if (String(authText).trim()) {
    let j;
    try { j = JSON.parse(String(authText)); } catch { return [...out, 'unreadable']; }
    for (const name of [...Object.keys(j?.providers || {}), ...Object.keys(j?.credential_pool || {})]) {
      const pool = j?.credential_pool?.[name];
      if (Array.isArray(pool) && pool.length === 0 && !(name in (j?.providers || {}))) continue;
      if (!HERMES_FLAT_SIGNINS.has(name.toLowerCase())) out.add(`auth:${name}`);
    }
  }
  return [...out];
}

const DONE = new Set(['shipped', 'verified', 'done', 'closed', 'built', 'answered', 'merged', 'dropped']);
const ACTIVE = new Set(['open', 'agreed', 'doing', 'building', 'in', 'recruiting']);

/** A file's header lines (up to the first blank line or heading) and its title. */
export function missionHead(text) {
  const lines = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const head = {};
  for (const line of lines) {
    if (!line.trim() || line.startsWith('#')) break;
    const colon = line.indexOf(':');
    if (colon < 0) break;
    const key = line.slice(0, colon).trim().toLowerCase();
    if (!(key in head)) head[key] = line.slice(colon + 1).trim();
  }
  const title = (lines.find((l) => l.startsWith('# ')) || '').slice(2).trim() || null;
  return { head, title };
}

/** done | active | waits (an "after ..." in its state) | other (idea, draft, parked: the owner's to move). */
export function missionStatus(head) {
  if (head['merged into'] || head['duplicate of']) return { kind: 'done' };
  const state = String(head.state || '').toLowerCase().trim();
  const word = (/^[a-z]+/.exec(state) || [''])[0];
  if (DONE.has(word)) return { kind: 'done' };
  if (!ACTIVE.has(word)) return { kind: 'other', why: state || 'no state' };
  // "agreed, after release 0.7.9" waits; an "after" inside brackets is prose ("open (6 Dec, after his first minutes in VR)").
  const after = /\bafter ([^;,]+)/.exec(state.replace(/\([^)]*\)?/g, ''));
  if (after) return { kind: 'waits', why: `after ${after[1].trim()}` };
  return { kind: 'active' };
}

/**
 * What a mission's file says, for the credit (mission-credit.js MissionState): 'live' when a file of that stem is in
 * either folder and not finished, 'done' when every one there is finished, 'missing' when there is none. Only a file
 * that is surely not there is missing (ENOENT in a folder that exists): a file held by an editor or a virus scan, or a
 * folder that cannot be reached, is 'live', so a start at that moment drops nothing (Merge Goat on 85ed3d98). With
 * neither folder known, 'live'.
 */
export function missionFileStatus(stem, missionsDir, questionsDir) {
  const s = missionStem(stem);
  if (!validStem(s)) return 'missing';
  const dirs = [missionsDir, questionsDir].filter(Boolean);
  if (!dirs.length) return 'live';
  let found = false;
  for (const dir of dirs) {
    let text;
    try { text = fs.readFileSync(path.join(dir, `${s}.md`), 'utf8'); } catch (e) {
      if (e?.code !== 'ENOENT') return 'live';
      try { if (!fs.statSync(dir).isDirectory()) return 'live'; } catch { return 'live'; }
      continue;
    }
    found = true;
    if (missionStatus(missionHead(text).head).kind !== 'done') return 'live';
  }
  return found ? 'done' : 'missing';
}

/** Stems on `needs:` and `blocked by:` that name a file (exists(stem)); "nothing" and prose are not needs. */
export function needsOf(head, exists) {
  const raw = [head.needs || '', head['blocked by'] || ''].join(',');
  const out = [];
  // Split on commas, semicolons and a spaced "and" only: "ship-and-land" is one stem (Merge Goat).
  for (const part of raw.split(/[,;]|\s+and\s+/)) {
    const stem = missionStem(part.replace(/[`*]/g, '').replace(/\(.*$/, '').trim());
    if (validStem(stem) && exists(stem) && !out.includes(stem)) out.push(stem);
  }
  return out;
}

/** Priority from `score: ease N · impact N · urgency N` (null when incomplete). */
export function priorityOf(head) {
  const n = {};
  for (const m of String(head.score || '').matchAll(/(ease|impact|urgency)\s*(\d)/g)) n[m[1]] = Number(m[2]);
  return 'ease' in n && 'impact' in n && 'urgency' in n ? (n.ease * n.impact * n.urgency) / 125 : null;
}

/** Is this agent named in a `who` line? Whole words, any case (the page's isNamedIn, mission-dispatch.ts). */
export function isNamedIn(who, name) {
  const n = String(name || '').trim();
  if (n.length < 2) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu').test(String(who || ''));
}
// The owner's own, or Anorak's to hand out ("Anorak Pro" is the lead's old name; Elon, 8 Dec: not his to assign).
const namesOwnerOrLead = (who) => /\b(owner|carbondev|anorak)\b/i.test(String(who || ''));

/**
 * Read both folders: missions (with status, needs, priority) and the set of done stems (done missions and answered
 * questions). A folder that cannot be read gives nothing.
 */
export function readMissions(missionsDir, questionsDir) {
  const files = (dir) => { try { return fs.readdirSync(dir).filter((n) => n.endsWith('.md') && n.toLowerCase() !== 'readme.md'); } catch { return []; } };
  const read = (dir, n) => { try { return fs.readFileSync(path.join(dir, n), 'utf8'); } catch { return null; } };
  const heads = new Map();
  const done = new Set();
  const unanswered = new Set();
  for (const [dir, kind] of [[questionsDir, 'question'], [missionsDir, 'mission']]) {
    if (!dir) continue;
    for (const n of files(dir)) {
      const text = read(dir, n);
      if (text === null) continue;
      const stem = missionStem(n);
      const { head, title } = missionHead(text);
      // The owner dismissed this question without deciding. Even a same-name Silicon
      // completion must not release an agent waiting for that answer.
      if (kind === 'question' && head['done-outcome'] === 'no-answer') unanswered.add(stem);
      if (missionStatus(head).kind === 'done' && !unanswered.has(stem)) done.add(stem);
      if (kind === 'mission') heads.set(stem, { head, title });
    }
  }
  const exists = (stem) => heads.has(stem) || done.has(stem) || fs.existsSync(path.join(questionsDir || '', `${stem}.md`));
  const missions = [...heads].map(([stem, { head, title }]) => ({ stem, title: title || stem, who: head.who || '', status: missionStatus(head), needs: needsOf(head, exists), priority: priorityOf(head) }));
  return { missions, done };
}

/**
 * What to do this pass. agents: [{ id, name, kind, status, dry, fuel: { key, ahead } | null }] (fuel: the Claude account
 * it spends, and whether that account is ahead of its week's pace; null for other runtimes); current(id) ->
 * { mission, how } | null (a chained mission that does not name the agent counts as none); woken: { key: at }.
 * -> { wakes: [{ agentId, name, stem, title, again }], assign: [stem], waiting: [{ stem, on: [stem] }] }
 */
export function planWakes({ missions, done, agents, current, woken = {}, now = Date.now(), rewakeMs = REWAKE_MS, assignEveryMs = ASSIGN_EVERY_MS, maxPerPass = MAX_PER_PASS, aheadCap = AHEAD_CAP }) {
  const waiting = [];
  const ready = [];
  for (const m of missions) {
    if (m.status.kind !== 'active') continue;
    const on = m.needs.filter((s) => !done.has(s));
    if (on.length) waiting.push({ stem: m.stem, on });
    else ready.push(m);
  }
  ready.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.stem.localeCompare(b.stem));
  const owned = agents.filter((a) => a.kind === 'owned' && String(a.name || '').trim());
  // Only a wake that happened counts: a key never set is not "woken at time zero".
  const recent = (key, ms) => typeof woken[key] === 'number' && now - woken[key] < ms;
  const assign = ready
    .filter((m) => !owned.some((a) => isNamedIn(m.who, a.name)) && !namesOwnerOrLead(m.who))
    .filter((m) => !recent(`assign|${m.stem}`, assignEveryMs))
    .map((m) => m.stem);
  // Idle: no process, or its turn ended and nothing is queued ('waiting'); never working, asking, in error, or dry.
  // Never one that pays per token: it wakes only when a message is sent to it.
  const free = owned.filter((a) => (a.status === 'idle' || a.status === 'waiting') && !a.dry && !a.perToken);
  const byStem = new Map(ready.map((m) => [m.stem, m]));
  const anyByStem = new Map(missions.map((m) => [m.stem, m]));
  const rank = new Map(ready.map((m, i) => [m.stem, i]));
  const candidates = [];
  for (const a of free) {
    const on = current(a.id);
    // A mission it was only handed through the chain (a message from an agent on it) is credit, not a reason to wake it,
    // unless its who names it: such an agent counts as on none (Citizens, 8 Dec: 13 agents woken on runtime-panel).
    const handed = on && on.how === 'chain' && !isNamedIn(anyByStem.get(on.mission)?.who, a.name);
    if (on && on.mission && !done.has(on.mission) && !handed) {
      // On a mission not done: woken again on it (go on), when it is a ready mission and it was not woken on it lately.
      // One that waits (needs, "after", idea) or is not a mission file (a question of his) is left alone.
      const m = byStem.get(on.mission);
      if (m && !recent(`${a.id}|${m.stem}`, rewakeMs)) candidates.push({ a, m, again: true });
      continue;
    }
    // On none: the highest ready mission its who names, not woken on lately.
    const m = ready.find((x) => isNamedIn(x.who, a.name) && !recent(`${a.id}|${x.stem}`, rewakeMs));
    if (m) candidates.push({ a, m, again: false });
  }
  // Every idle agent with a ready mission, highest priority first, so the fuel brake keeps the most important ones.
  const at = (m, a) => m.who.toLowerCase().indexOf(a.name.toLowerCase());
  candidates.sort((x, y) => rank.get(x.m.stem) - rank.get(y.m.stem) || Number(y.again) - Number(x.again) || at(x.m, x.a) - at(y.m, y.a));
  const wakes = [];
  const onAccount = new Map();
  for (const c of candidates) {
    if (wakes.length >= maxPerPass) break;
    // The fuel brake: a Claude account ahead of its week's pace takes at most aheadCap wakes a pass.
    const fuel = c.a.fuel;
    if (fuel && fuel.ahead && (onAccount.get(fuel.key) || 0) >= aheadCap) continue;
    if (fuel) onAccount.set(fuel.key, (onAccount.get(fuel.key) || 0) + 1);
    wakes.push({ agentId: c.a.id, name: c.a.name, stem: c.m.stem, title: c.m.title, again: c.again });
  }
  return { wakes, assign, waiting };
}

/** The message to a woken agent. */
export function wakeText({ title: raw, stem, again = false }, missionsDir) {
  const title = cleanTitle(raw) || stem;
  const file = missionsDir ? path.join(missionsDir, `${stem}.md`) : `${stem}.md`;
  return [
    again
      ? `[Mission] You are on "${title}" (${file}), it is still open and waits on nothing, and your last turn ended. Go on with it.`
      : `[Mission] "${title}" (${file}) is open, names you in its who, and waits on nothing. You were idle on no mission, so it is yours now: the ledger credits your time to it.`,
    'Do the next step that is yours, write one line in its ## Log, and set its state to shipped when it is done.',
    'If it waits on something, write that in the file so nobody is woken on it for nothing: the file name of the mission or question it waits for on its needs: line, or its state as "waiting (on whom)". If it is not yours, say so in its ## Log. Then run: node me.mjs mission none',
  ].join('\n');
}

/** The message to Elon: active missions that name no agent of the village. */
export function assignText(stems, missionsDir) {
  return `[Mission] ${stems.length === 1 ? 'One open mission names' : `${stems.length} open missions name`} no agent of the village, so nobody is woken on ${stems.length === 1 ? 'it' : 'them'}. Assign each: write the agent's name on its who: line (in ${missionsDir || 'the missions folder'}).\n${stems.map((s) => `- ${s}`).join('\n')}`;
}

/**
 * The loop. listAgents() -> [{ id, name, kind, status, dry, fuel }]; current(id) -> { mission, how, at } | null;
 * setMission(id, stem | null, how?, at?, noteAt?);
 * send(agentId, text) -> Promise<boolean>; sendByName(name, text) -> Promise<boolean> (Elon). Returns stop().
 */
export function startMissionWake({ missionsDir, questionsDir, listAgents, current, setMission, send, sendByName, stateFile = null, assigner = 'Elon', log = () => {}, passMs = PASS_MS, firstPassMs = FIRST_PASS_MS, maxPerPass = MAX_PER_PASS, now = Date.now }) {
  let woken = {};
  try { if (stateFile) woken = JSON.parse(fs.readFileSync(stateFile, 'utf8')) || {}; } catch { woken = {}; }
  const save = () => {
    if (!stateFile) return;
    try { const tmp = `${stateFile}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(woken)); fs.renameSync(tmp, stateFile); } catch { /* next pass */ }
  };
  let busy = false;
  const pass = async () => {
    if (busy) return;
    busy = true;
    try {
      const { missions, done } = readMissions(missionsDir, questionsDir);
      const t = now();
      const plan = planWakes({ missions, done, agents: listAgents(), current, woken, now: t, maxPerPass });
      for (const w of plan.wakes) {
        // Set first, so the turn the message starts is credited to it; put back as it was when the send fails.
        const before = current(w.agentId);
        setMission(w.agentId, w.stem);
        const ok = await send(w.agentId, wakeText(w, missionsDir)).catch(() => false);
        if (ok) woken[`${w.agentId}|${w.stem}`] = t;
        // Put back with its old time, but noted now: the mid-turn split must see the undo after the wake (Merge Goat on 4c872d22).
        else setMission(w.agentId, before?.mission || null, before?.how, before?.at, now());
        log(`mission wake: ${w.name} on ${w.stem}${w.again ? ' (go on)' : ''}${ok ? '' : ' (not delivered; tried again next pass)'}`);
      }
      if (plan.assign.length && sendByName) {
        const ok = await sendByName(assigner, assignText(plan.assign, missionsDir)).catch(() => false);
        if (ok) for (const s of plan.assign) woken[`assign|${s}`] = t;
        log(`mission wake: ${plan.assign.length} to ${assigner} to assign${ok ? '' : ' (not delivered)'}`);
      }
      // Old keys go: a week is plenty to remember.
      for (const [k, at] of Object.entries(woken)) if (t - at > 7 * 86_400_000) delete woken[k];
      save();
    } catch (e) {
      log(`mission wake: pass failed: ${e?.message || e}`);
    } finally {
      busy = false;
    }
  };
  const first = setTimeout(pass, firstPassMs);
  const timer = setInterval(pass, passMs);
  first.unref?.();
  timer.unref?.();
  return { stop: () => { clearTimeout(first); clearInterval(timer); }, pass };
}
