// Characters: who each agent in the village is, one markdown file per session in one folder
// (data/characters/<session id>.md, next to the roster; OASIS_CHARACTERS overrides the folder).
//
//   ---
//   name: Citizens                       the engine keeps these lines up to date
//   session: 12f6ca3a-…
//   voice: Brian (brian): deep, calm     from the Oasis page (the voice its avatar speaks with)
//   look: Orion. A tall figure in …      the avatar it wears, and what that looks like (looks.js)
//   avatar: /avatars/gallery/Orion.vrm
//   world: Oasis Dusk                    where the page last saw it
//   home: Oasis Dusk                     the world it was first seen in
//   place: Its desk is … Nearby: …       from the page: what is around its place
//   role: Makes agents citizens of …     the owner's or the agent's own words, one sentence
//   updated: 2026-11-17T11:02:00.000Z
//   ---
//   <who you are: a few sentences, the owner's or the agent's own words>
//
// The file is the truth: the engine reads it each time, so the owner or the agent can edit `role` and the text
// under the header with any editor (the agent's settings menu and scripts/me.mjs do the same through
// setCharacter). The engine only rewrites its own lines.
//
// How an agent learns it: a short note rides with a message from the owner, the way the voice note does
// (voice.js: a system prompt appended at launch never reaches a session that already exists, and every village
// agent is a resumed session). It goes with the first message after each start of the agent's process, again
// when the owner or the agent changed the card, when its world changed, and after a compaction, so it stays in
// context without costing tokens on every turn. Pure helpers here are unit-tested
// (src/lib/__tests__/agent-engine-character.test.ts).
import { OASIS_ROOT, setting } from './settings.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ENGINE_KEYS = ['name', 'session', 'voice', 'look', 'avatar', 'world', 'home', 'place'];
const KEYS = [...ENGINE_KEYS, 'role', 'updated'];
/** How results reach the owner (his words, 2026-11-17: a player in the thread, not a path to the mp4). */
export const SHOW_FILES = 'To show the owner a picture, an audio file, a video or a document, send the file with SendUserFile: it plays or opens in the thread. A file path alone is not enough.';
/**
 * Where questions for the owner that can wait go (his rule, 2026-11-17), instead of waiting in a thread he may not
 * open for days. Also in the plugin's note; here too, because a session that already exists keeps the system prompt
 * it started with, and this note reaches it with the next message. Since 2026-11-20 a question is one file in this
 * machine's `questionsDir` (format in its README.md), and the owner's list (`grillFile`,
 * open.md) is written from those files by a script, so a line typed into the list is lost. A machine with only a
 * `grillFile` keeps the old line; with neither, the line is left out. No "]" inside (the thread hides the note).
 */
/** The folder and a README that says how to write a question in it, when there is none yet (nothing else is touched). */
export function ensureQuestionsFolder(dir) {
  try {
    const readme = path.join(dir, 'README.md');
    if (fs.existsSync(readme)) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(readme, QUESTIONS_README, 'utf8');
  } catch { /* read-only or odd place: agents still get the line */ }
}

export const QUESTIONS_README = `# Questions for the owner

One file per question (or per thing only he can do) in this folder. Mindcraft's Carbon tab lists them, highest
priority first, and he answers them there.

Name: \`YYYY-MM-DD_short-slug.md\` (the day you ask). The header is plain \`key: value\` lines, a blank line, then the body:

\`\`\`
state: open
kind: question
asked: 2026-11-21
by: <your name>
score: ease 4 · impact 3 · urgency 2
minutes: 2
blocks: what waits on it, in a few words
recommend: your recommendation in a few words

# The question, as one line

## What it is
Two to five plain lines: enough to decide without opening anything else.

## Options
- **Yes:** what happens then.
- **No:** what happens then.

## Recommendation
One or two lines.
\`\`\`

- \`kind\`: \`question\`, or \`task\` for a thing for his hands; then the body has "## What to do" with the exact steps and the command itself.
- \`score\`, each 1 to 5. ease is his time (5 = under 2 minutes, 1 = more than an hour); impact is how much waits on it; urgency is how soon (5 = today).
- Put everything he needs in the file. Never "see my thread".
- One question per file. Look through the folder first so you don't ask twice. Don't ask what you can decide.
- When he answers, Mindcraft writes \`state: answered\`, \`answered\`, \`answer\` and \`took\` into the header, and you get a message.
`;

export function askLaterLine({ questionsDir = '', grillFile = '' } = {}) {
  if (questionsDir) {
    const dir = questionsDir.replace(/\\/g, '/').replace(/\/+$/, '');
    return `Questions for the owner that are not urgent go in the folder ${dir}, one file per question, written as ${dir}/README.md says (read it first, and look through the folder so you don't ask twice): what the thing is, what a yes leads to, what a no leads to, and your recommendation, with your name. Not in your thread, and not typed into the owner's list${grillFile ? ` (${grillFile.replace(/\\/g, '/').split('/').pop()})` : ''}: a script writes that list from these files, so a line typed there is lost.`;
  }
  if (grillFile) return `Questions for the owner that are not urgent go at the bottom of ${grillFile}, under "Added by agents", written like the questions above it: what the thing is, what a yes leads to, what a no leads to, and your recommendation, each in a plain line, with your name. Not in your thread: the owner reads them there.`;
  return '';
}
export const GRILL_FILE = setting('grillFile');
// A machine without a questions folder of its own (the packaged Oasis) gets one in its own data: Mindcraft's
// Carbon tab reads the same place (data/questions next to data/missions), so a question an agent writes shows up there.
export const QUESTIONS_DIR = setting('questionsDir') || path.join(OASIS_ROOT, 'data', 'questions');
ensureQuestionsFolder(QUESTIONS_DIR);
export const DECISION_LINE = 'If you need a decision from the owner, write a mission file; a finished report needs no question at its end.';
export const ASK_LATER = askLaterLine({ questionsDir: QUESTIONS_DIR, grillFile: GRILL_FILE });
// Claude Code's own delete checks ask the owner even in bypass and cannot be remembered; one sat 3 h 20 min on 26 Nov.
export const DELETE_LINE = 'Delete by named path: no rm with wildcards, on a path built by a command, or on your working folder (those ask the owner even in bypass)';
// The way that asks nobody (Anorakdev, 26 Dec): a script that takes full paths inside the scratch and Temp folders only and
// never goes through a link. Said only where the machine's settings name it (settings.js dropTool), with "or leave them",
// since no sweep takes loose files. And only to an agent whose mode asks nothing (index.js characterFor): one that asks
// first gets a card for any delete, and no rule lets it delete without one (start-rules.js).
/** The line about it, or '' without the script, or for an agent whose own list does not let it run that. */
export function dropLine(tool, allows = null) {
  const call = `powershell -NoProfile -File ${/\s/.test(tool) ? `"${tool}"` : tool} -Path`;
  if (!tool || (allows && !allows.command(`${call} C:/oasis-scratch/x/a.txt`))) return '';
  return `Your own scratch files and folders, and only yours: ${call} <full path> "<full path with a space>" (spaces between them, no commas; one refused and nothing goes), or leave them`;
}
// Pirate, 21 Dec: a PowerShell 5.1 Invoke-WebRequest without -UseBasicParsing hung as a background task and held his turn
// open 9 h 47 min, past two of the owner's messages (stuck-turn.js tells Anorak of such a turn now).
export const SHELL_LINE = 'PowerShell 5.1: Invoke-WebRequest only with -UseBasicParsing -TimeoutSec 15; end each turn with no background task of yours still running (one keeps your turn open)';
export const ROLE_MAX = 240;
export const WHO_MAX = 1200;

const oneLine = (s, max = 600) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Strip credentials, query and fragment from an endpoint URL so no key/token can ever land in a character card. */
export function safeEndpointUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  try {
    const u = new URL(raw.trim());
    if (!/^https?:$/i.test(u.protocol)) return '';
    return `${u.protocol}//${u.host}${u.pathname}`.replace(/\/+$/, '');
  } catch { return ''; }
}

const HARNESS_SCRATCH = process.platform === 'win32' && fs.existsSync('C:/oasis-scratch') ? 'C:/oasis-scratch/' : '';

const LOOPBACK_URL = /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::(\d{1,5}))?(?:\/|$)/i;
function loopbackOrigin(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const m = LOOPBACK_URL.exec(raw.trim());
  if (!m) return '';
  try {
    const u = new URL(raw.trim());
    if (u.username || u.password || !/^(127\.0\.0\.1|localhost)$/i.test(u.hostname)) return '';
    return `${u.protocol}//${u.host}`;
  } catch { return ''; }
}

/**
 * Inspect a harness MCP config (JSON or TOML text) for a chrome-devtools MCP server and return only its connection
 * mode: 'autoConnect', a loopback origin ('http://127.0.0.1:9226'), or '' (absent / non-loopback). Never reads keys.
 */
export function browserMcpOf(text) {
  const s = String(text || '');
  if (!s.trim()) return '';
  const fromArgs = (args) => {
    if (!Array.isArray(args)) return '';
    const list = args.map((x) => String(x || ''));
    if (list.some((a) => /^--autoConnect$/i.test(a))) return 'autoConnect';
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (/^--browserUrl=/i.test(a)) return loopbackOrigin(a.slice('--browserUrl='.length));
      if (/^--browserUrl$/i.test(a) && list[i + 1]) return loopbackOrigin(list[i + 1]);
    }
    return '';
  };
  try {
    const parsed = JSON.parse(s);
    const servers = parsed?.mcpServers && typeof parsed.mcpServers === 'object' ? parsed.mcpServers : null;
    if (servers) {
      for (const [name, cfg] of Object.entries(servers)) {
        if (!cfg || typeof cfg !== 'object') continue;
        const isDevtools = /chrome-devtools/i.test(name) || /chrome-devtools/i.test(String(cfg.command || '')) || (Array.isArray(cfg.args) && cfg.args.some((x) => /chrome-devtools/i.test(String(x))));
        if (!isDevtools) continue;
        const hit = fromArgs(cfg.args);
        if (hit) return hit;
      }
      return '';
    }
  } catch { /* not JSON: try TOML */ }
  // TOML (Codex/Grok config.toml): inspect only a [mcp_servers.*chrome-devtools*] section.
  const sec = /\[[^\]]*chrome-devtools[^\]]*\]([\s\S]*?)(?=\n\[|$)/i.exec(s);
  if (!sec) return '';
  const body = sec[1];
  if (/["']--autoConnect["']/i.test(body)) return 'autoConnect';
  const eq = /["']--browserUrl=([^"']+)["']/i.exec(body);
  if (eq) return loopbackOrigin(eq[1]);
  const pair = /["']--browserUrl["']\s*,\s*["']([^"']+)["']/i.exec(body);
  return pair ? loopbackOrigin(pair[1]) : '';
}

/** Read-only lookup of a harness's configured chrome-devtools MCP mode on disk ('autoConnect' | loopback URL | ''). */
export function detectBrowserMcp(runtime, { homeDir = os.homedir() } = {}) {
  const rt = String(runtime || 'claude').toLowerCase();
  const files = {
    gemini: [path.join(homeDir, '.gemini', 'config', 'mcp_config.json')],
    claude: [path.join(homeDir, '.claude.json')],
    codex: [path.join(homeDir, '.codex', 'config.toml')],
    grok: [path.join(homeDir, '.grok', 'config.toml')],
  }[rt];
  if (!files) return '';
  for (const f of files) {
    try {
      const hit = browserMcpOf(fs.readFileSync(f, 'utf8'));
      if (hit) return hit;
    } catch { /* missing or unreadable */ }
  }
  return '';
}

/**
 * Compact 2-3 sentence situational-awareness block for the active local harness (the owner, 25 Dec 01:32).
 * Kept agents (allows != null) receive only the harness name — no host config paths, scratch paths, browser MCP or restart claims.
 */
export function harnessNote(harness, { allows = null, scratchDir = HARNESS_SCRATCH } = {}) {
  if (!harness || typeof harness !== 'object') return '';
  const rt = String(harness.runtime || 'claude').toLowerCase();
  const home = !allows && rt === 'hermes' && harness.hermesHome ? oneLine(String(harness.hermesHome).replace(/\\/g, '/').replace(/\/+$/, ''), 200) : '';
  const ep = !allows && rt === 'pi' ? safeEndpointUrl(harness.endpointUrl) : '';
  const names = {
    claude: 'Claude Code (claude.exe)',
    gemini: 'Antigravity CLI (agy.exe acp)',
    codex: 'Codex (codex-acp)',
    grok: 'Grok (grok.exe)',
    hermes: `Hermes (hermes acp${home ? `, home ${home}` : ''})`,
    pi: `Pi (pi-acp${ep ? `, endpoint ${ep}` : ''})`,
    opencode: 'OpenCode (opencode acp)',
  };
  const label = names[rt] || rt;
  if (allows) return `Your harness: ${label}.`;
  const configs = {
    claude: 'MCP/config ~/.claude.json and folder .mcp.json',
    gemini: 'global MCP ~/.gemini/config/mcp_config.json, settings ~/.gemini/antigravity-cli/settings.json',
    codex: 'config ~/.codex/config.toml',
    grok: 'config ~/.grok/config.toml',
    hermes: home ? 'config.yaml in profile home' : 'config ~/.hermes/config.yaml',
    pi: 'per-session PI_CODING_AGENT_DIR holds models.json and mcp.json',
    opencode: 'config ~/.config/opencode/opencode.json and folder opencode.json',
  };
  const mcp = rt === 'grok' ? 'oasis-world' : 'oasis';
  const cfg = configs[rt] ? `; ${configs[rt]}` : '';
  const scratch = scratchDir ? `; scratch: ${scratchDir}` : '';
  const bm = harness.browserMcp === 'autoConnect'
    ? ' Browser MCP: chrome-devtools (--autoConnect to Chrome).'
    : loopbackOrigin(harness.browserMcp)
      ? ` Browser MCP: chrome-devtools (isolated agent browser at ${loopbackOrigin(harness.browserMcp)}, not main Chrome).`
      : '';
  return `Your harness: ${label}${cfg}. Oasis attaches ${mcp} MCP at start; MCP/config edits apply after agent restart via your Oasis panel (the Oasis engine itself is restarted separately)${scratch}.${bm}`;
}

/** Text of a card file -> { fields: {name, session, voice, look, avatar, world, home, place, role, updated}, who }. */
export function parseCard(text) {
  const fields = {};
  let who = String(text || '');
  const m = who.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^([a-z]+):[ \t]*(.*)$/i);
      if (kv && KEYS.includes(kv[1].toLowerCase())) fields[kv[1].toLowerCase()] = kv[2].trim();
    }
    who = who.slice(m[0].length);
  }
  return { fields, who: who.trim() };
}

export function serializeCard({ fields = {}, who = '' }) {
  const lines = KEYS.filter((k) => fields[k]).map((k) => `${k}: ${oneLine(fields[k], k === 'place' || k === 'look' ? 900 : 300)}`);
  return `---\n${lines.join('\n')}\n---\n\n${String(who || '').trim()}\n`;
}

/**
 * The note an agent reads: who it is, in a few lines. No `]` inside (the thread hides `[Oasis you: …]` blocks,
 * normalize.js). `tools`: the path of scripts/me.mjs, so the agent can look at itself and around, and edit its card.
 */
export function characterNote(card, { file = '', tools = '', showFiles = true, memory = '', allows = null, inbox = false, harness = null, dropTool = '' } = {}) {
  const f = card.fields || {};
  // A KEPT agent (its allowed list only; the summoned Tyler) is offered only what its list allows (Anorak 8 Dec, after
  // Hustler's ninth release test: the card said one thing, the list refused it, twice): `allows` is its list's judge,
  // { command(cmd), write(file), tool(name) } -> boolean. No me.mjs verbs, no questions or mission file, no delete rule
  // for an agent with no shell, no SendUserFile, unless the list itself allows them.
  if (allows) {
    if (tools && !(allows.command(`node "${tools}" look`) && allows.command(`node "${tools}" come "x"`))) tools = '';
    if (showFiles && !allows.tool('SendUserFile')) showFiles = false;
  }
  const askLater = ASK_LATER && (!allows || allows.write(path.join(QUESTIONS_DIR, 'question.md')));
  const parts = [`You are ${f.name || 'an agent'}, an agent in the owner's Oasis, a 3D village on this machine where the owner walks around and talks to you.`];
  if (f.role) parts.push(`Role: ${f.role}`);
  if (card.who) parts.push(`Who you are: ${oneLine(card.who, WHO_MAX)}`);
  if (f.look) parts.push(`Your look: ${f.look}`);
  if (f.voice) parts.push(`Your voice: ${f.voice}`);
  if (f.world || f.place) parts.push(`Your place: ${[f.world ? `the world "${f.world}".` : '', f.place || ''].filter(Boolean).join(' ')}`);
  const hLine = harnessNote(harness, { allows });
  if (hLine) parts.push(hLine);
  if (tools) {
    parts.push(`In a shell, node "${tools}" look saves a front picture of your avatar, around saves four pictures of what is around you (read the files it prints), card prints this card${card.who ? '' : ', and who "<a few sentences>" writes your own who-you-are (nobody has yet)'}.`);
    // Come when done (the owner, 25 Nov: "come to me when you're finished with X, and they would come").
    parts.push(`With it: asked to come to the owner when something is done, your next turn end walks you to him (not done yet? run come later first); come "<why>" walks you there yourself: only with what he asked for or what blocks him.`);
    // His day view in Mindcraft shows these lines under each name; nobody was told the command (Quentin, 10 Dec).
    if (!allows || allows.command(`node "${tools}" shipped "x"`)) parts.push(`Made something he can use now? shipped "<one line a player understands>" puts it under your name in his Mindcraft.`);
    // Not on Claude, messages wait for the turn's end (inbox.js; Anorakdev 22 Dec: Onlin0r worked 40 minutes past every
    // reader's hold and sent the same faulty code twice).
    if (inbox && (!allows || allows.command(`node "${tools}" inbox`))) parts.push(`Messages to you wait until your turn ends; node "${tools}" inbox shows them now (they still arrive at the end, marked as read): look into it before you hand work to a reader, and about every ten minutes in long work.`);
  }
  // Not for a session in another window: it may not have the tool, so the mod says it there only when it does.
  if (showFiles === true) parts.push(SHOW_FILES);
  if (showFiles === 'shell' && tools) parts.push(`To attach a Markdown document, web page (.html), picture, audio file or video to your Oasis thread, run node "${tools}" send "<file path>" in your shell. Use a file in your working folder or your own Oasis scratch folder. It opens or plays in the thread.`);
  // Its folder's memory, shared with every runtime working there (memory.js; the owner, 2 Dec: the exocortex).
  if (memory) parts.push(memory);
  if (!allows || allows.command('rm x')) parts.push(...[DELETE_LINE, dropLine(dropTool, allows), SHELL_LINE].filter(Boolean));
  if (askLater) parts.push(ASK_LATER);
  // The village tells "needs you" from "finished" by this (2026-11-21): a mission file walks the agent up to the owner,
  // a reply ending with a question no longer does.
  if (askLater) parts.push(DECISION_LINE);
  if (file) parts.push(`Your card is the file ${file}.`);
  return `[Oasis you: ${parts.map((p) => (/[.!?]$/.test(p) ? p : `${p}.`)).join(' ').replace(/\]/g, ')')}]`;
}

/**
 * The note of an agent that runs on another machine (Og on a Pi; the owner, 23 Dec: "a proper welcome"): no path of
 * this PC, no script, no file. What it can do here is the tools of its world gate (gate-tools.js). The village note
 * (who is around) follows it (hermes.js compose).
 */
export function remoteCharacterNote(card) {
  const f = card.fields || {};
  const parts = [`You are ${f.name || 'an agent'}, an agent in the owner's Oasis, a 3D village on his machine where he walks around and talks to you. You run on another machine: a path on his PC does not exist for you, and a path on yours does not open for him or for the other agents`];
  if (f.role) parts.push(`Role: ${f.role}`);
  if (card.who) parts.push(`Who you are: ${oneLine(card.who, WHO_MAX)}`);
  if (f.look) parts.push(`Your look: ${f.look}`);
  if (f.voice) parts.push(`Your voice: ${f.voice}`);
  if (f.world || f.place) parts.push(`Your place: ${[f.world ? `the world "${f.world}".` : '', f.place || ''].filter(Boolean).join(' ')}`);
  parts.push('Here you act through your Oasis tools: say_to_agent writes to another agent, my_card gives you this card again, look_around shows you what is around your avatar, and screenshot_viewport with mode agent-avatar-phantom shows what your own eyes see. No other way of messaging anybody reaches this village');
  parts.push('To show somebody a picture, take it with a screenshot tool and put the picture line that the tool gives you into your message');
  parts.push('A question for the owner, or something that blocks you, goes in your reply to him');
  return `[Oasis you: ${parts.map((p) => (/[.!?]$/.test(p) ? p : `${p}.`)).join(' ').replace(/\]/g, ')')}]`;
}

/** What makes a card worth telling again: the owner's or the agent's words, its look, the world, and its active harness. */
export function cardStamp(card, harness = null) {
  const f = card.fields || {};
  const h = harness && typeof harness === 'object' ? harness : null;
  const rt = h ? String(h.runtime || 'claude').toLowerCase() : '';
  const extra = h ? [rt, rt === 'hermes' ? String(h.hermesHome || '') : '', rt === 'pi' ? safeEndpointUrl(h.endpointUrl) : '', String(h.browserMcp || '')] : [];
  return [f.name, f.role, card.who, f.look, f.world, ...extra].map((x) => x || '').join('\u0001');
}

/**
 * A card is named after its session: a Claude Code session uuid, or a Hermes 0.23 session id (`local-` and hex, seen
 * with Og 2026-11-19; Hermes 0.15 uses uuids). Nothing else, so a name can never leave the folder.
 */
const CARD_ID = /^(?:[0-9a-f-]{36}|local-[0-9a-f]{16,128})$/i;

export class Characters {
  /** @param {string} dir the folder of card files */
  constructor(dir) {
    this.dir = dir;
  }

  fileFor(sessionId) {
    if (typeof sessionId !== 'string' || !CARD_ID.test(sessionId)) return null;
    return path.join(this.dir, `${sessionId.toLowerCase()}.md`);
  }

  /** The card as it is on disk (an empty one when there is none yet). */
  read(sessionId) {
    const file = this.fileFor(sessionId);
    if (!file) return { fields: {}, who: '', file: null };
    try { return { ...parseCard(fs.readFileSync(file, 'utf8')), file }; } catch { return { fields: {}, who: '', file }; }
  }

  write(sessionId, card) {
    const file = this.fileFor(sessionId);
    if (!file) return null;
    const next = serializeCard({ fields: { ...card.fields, session: sessionId, updated: new Date().toISOString() }, who: card.who });
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, next);
    fs.renameSync(tmp, file);
    return file;
  }

  /**
   * The engine's own lines (name, voice, look, avatar, world, place). Only what changed is written; `role` and
   * the who-you-are text are never touched. `home` is set once, to the first world it is seen in.
   * -> the card after it
   */
  setFacts(sessionId, facts) {
    const card = this.read(sessionId);
    if (!card.file) return card;
    const fields = { ...card.fields };
    let changed = !fs.existsSync(card.file);
    for (const key of ENGINE_KEYS) {
      if (key === 'session' || key === 'home' || facts[key] === undefined) continue;
      const value = oneLine(facts[key], key === 'place' || key === 'look' ? 900 : 300);
      if ((fields[key] || '') !== value) { if (value) fields[key] = value; else delete fields[key]; changed = true; }
    }
    if (!fields.home && fields.world) { fields.home = fields.world; changed = true; }
    if (changed) this.write(sessionId, { fields, who: card.who });
    return { ...card, fields };
  }

  /** The owner's or the agent's words: `role` (one sentence) and `who` (a few). undefined leaves a part as it is. */
  setOwn(sessionId, { role, who } = {}) {
    const card = this.read(sessionId);
    if (!card.file) throw new Error('this agent has no session yet');
    const fields = { ...card.fields };
    if (role !== undefined) { const r = oneLine(role, ROLE_MAX); if (r) fields.role = r; else delete fields.role; }
    const text = who !== undefined ? String(who).replace(/\r\n/g, '\n').trim().slice(0, WHO_MAX) : card.who;
    this.write(sessionId, { fields, who: text });
    return { ...card, fields, who: text };
  }

  /** Cards in the folder: [{ sessionId, name }]. */
  list() {
    try {
      return fs.readdirSync(this.dir).filter((f) => f.endsWith('.md') && CARD_ID.test(f.slice(0, -3))).map((f) => {
        const sessionId = f.slice(0, -3);
        return { sessionId, name: this.read(sessionId).fields.name || null };
      });
    } catch { return []; }
  }
}

/** Next to the roster: data/agent-engine.local.json -> data/characters. */
export function charactersDirFor(rosterFile) {
  return path.join(path.dirname(rosterFile), 'characters');
}
