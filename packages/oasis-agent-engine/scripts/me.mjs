// An agent looks at itself and around, and keeps its own card (who it is in the Oasis).
//
//   node me.mjs remember "<title>" "<one-line hook>" --fact "<the fact>" [--type user|feedback|project|reference]
//                                    keep one fact in this folder's memory (or the fact on stdin); every runtime's
//                                    agents share it. Files only:
//                                    no engine needed. Refuses anything shaped like a key or a token.
//   node me.mjs card                 who you are: name, role, voice, look, place, your own words; and the card's file
//   node me.mjs inbox                the messages waiting for you while your turn runs, oldest first, who and what
//                                    (not on Claude, a message reaches you only when your turn ends). They still
//                                    arrive then, marked as read. Only your own inbox (inbox.js)
//   node me.mjs look                 a front picture of your avatar, saved as a file (read it to see it)
//   node me.mjs around               four pictures of what is around you: ahead, right, behind, left
//   node me.mjs who "<text>"         your own who-you-are, a few sentences ("" clears it)
//   node me.mjs role "<sentence>"    your role in one sentence
//   node me.mjs home                 where you live (your home in each world, or your desk on the ring)
//   node me.mjs home here            make the spot you stand on your home (facing the plaza): no desk any more
//   node me.mjs home <x> <z>         your home at x, z in the world the owner is in
//   node me.mjs home clear           back to your desk on the ring
//   node me.mjs come "<why>"         walk to the owner, wherever he is, with something he is waiting for: your
//                                    <spoken> line is said when you get there. Only for what he asked to be told
//                                    about or what blocks him, never a routine "finished" (at most once in 15 min)
//   node me.mjs send <file>          attach a document, image, audio file or video to your own Oasis thread
//   node me.mjs video "<title>" <file> [--until YYYY-MM-DD]
//                                    a finished video for the owner (a file by its full path, or an http(s) URL):
//                                    it shows in your thread, and the engine walks you to him and you follow him
//                                    until he has watched it (three at most at once; its last useful day first)
//   node me.mjs shipped "<line>" [--area Studio]
//                                    something you made is there for him now: one line in a player's words (what he
//                                    can see or do, at most 200 characters; no hashes, test counts or review steps).
//                                    Mindcraft shows today's lines under your name. --area: one word (Studio, VR)
//   node me.mjs valor <0..3> [--mission <file or stem>] [--why "<what went wrong>"]
//                                    lower your own valor on a mission when you messed up (it multiplies your XP on
//                                    it from now on; only lower, steps of 0.1). Without --mission: the one your work
//                                    counts on now. The owner sets any valor on his Mindcraft page
//   node me.mjs compact ["<what to keep>"]
//                                    compact your own conversation (it is re-read at every step): FIRST write down what
//                                    you must keep (remember, your notes, the decision log); it happens when this turn ends
//   node me.mjs window <200k|300k|...|default>
//                                    the size at which your own conversation is compacted by itself (100k to 1000k;
//                                    default: Claude Code's own). It restarts your process when this turn ends, so run
//                                    it between two tasks: a background command or helper you started stops with it
//   node me.mjs thread <carbon|silicon> <file> "<answer>" [--needs-you]
//                                    answer the owner in a mission's thread (Mindcraft: he wrote on it with Send). The
//                                    answer itself first, then at most three short lines. --needs-you: the next move is
//                                    his (the mission goes back to his list). "-" reads the answer from stdin
//   node me.mjs answered <file> "<his words>"
//                                    he answered one of his Carbon missions (docs/questions/<file>) in a talk with you:
//                                    it counts as his answer (state answered, answered-via you, his words in its thread)
//                                    and its asker is told
//   node me.mjs reopen <carbon|silicon> <file> "<one line why>"
//                                    only the agent told by Done may put the mission back
//   node me.mjs come later           he asked you to come when something is done and it is not yet: your turn's
//                                    end does not walk you over; the next finished turn does
//
// A home is yours: build on the ground around it with the free world tools, within your budget (your card says
// how much). Homes live on the Oasis page server (OASIS_PAGE_URL, else port OASIS_WEB_PORT, default 4516); the owner's
// open page answers here / x z / clear, because only it knows the world it shows and where you stand.
//
// The pictures are rendered by the Oasis page the owner has open, so they show the world as it is now. They are
// taken when you ask, not sent with every message: a picture costs a few hundred tokens each time.
//
// Who is asking comes from the environment the engine starts each agent with: OASIS_AGENT_ID and
// OASIS_ENGINE_URL (default http://127.0.0.1:4530), and its secret OASIS_AGENT_SECRET, so the engine knows who asks.
import { agentHeaders } from '../src/token.js';
import fs from 'node:fs';
import path from 'node:path';
import { memoryDirFor, remember } from '../src/memory.js';
import { OASIS_ROOT, setting } from '../src/settings.js';
import { withMissionLock } from '../src/mission-file-lock.js';
import { THREAD_TEXT_MAX, agentReplies, answeredInTalk, formatAnsweredInTalkNote, headerValue, holderOf, parseThread, reopenMission, threadStamp } from '../src/mission-thread.js';
import { commandForms } from '../src/shell-arg.js';
import { formatInbox } from '../src/inbox.js';
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i === -1) return null; const value = args[i + 1]; args.splice(i, 2); return value || null; };
// Only the agent this runs in (origin.js, 28 Nov): no --agent or --session, so nobody speaks for another.
const agent = process.env.OASIS_AGENT_ID || '';
const base = (process.env.OASIS_ENGINE_URL || 'http://127.0.0.1:4530').replace(/\/+$/, '');
// The page server: OASIS_PAGE_URL, else the port the supervisor gave it (OASIS_WEB_PORT: a packaged Oasis may not use 4516).
const pageBase = (process.env.OASIS_PAGE_URL || `http://127.0.0.1:${Number(process.env.OASIS_WEB_PORT) || 4516}`).replace(/\/+$/, '');
const [action, ...rest] = args;

async function cmd(body) {
  let response;
  try {
    response = await fetch(`${base}/api/cmd`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders() }, body: JSON.stringify(body) });
  } catch {
    throw new Error(`the Oasis engine does not answer at ${base}`);
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok || json.ok === false) throw new Error(json.error || `engine answered ${response.status}`);
  // Commands that answer {ok, data} arrive wrapped once more by /api/cmd.
  return json.data && typeof json.data === 'object' && !Array.isArray(json.data) && 'data' in json.data ? json.data.data : json.data;
}

/** "200k", "200000" or "default" -> tokens, or null for Claude Code's own window. */
function windowTokens(words) {
  const said = words.length === 1 ? words[0].toLowerCase() : '';
  if (said === 'default') return null;
  const m = /^(\d+)(k?)$/.exec(said);
  const n = m ? Number(m[1]) * (m[2] ? 1000 : 1) : NaN;
  if (!(n >= 100_000 && n <= 1_000_000)) throw new Error('node me.mjs window <100k to 1000k | default>   (for example: window 200k)');
  return n;
}

/** The two mission folders, as the page finds them: Silicon = missionsDir, Carbon = questionsDir (else beside it). */
function missionFile(lane, file) {
  if (lane !== 'carbon' && lane !== 'silicon') throw new Error('the lane is carbon (his, docs/questions) or silicon (the agents’, docs/missions)');
  const name = String(file || '');
  if (!/\.md$/i.test(name) || name !== path.basename(name) || /[\\/:*?"<>|]/.test(name) || /^readme\.md$/i.test(name) || /^[._]/.test(name)) throw new Error(`not a mission file name: "${name}" (the file's own name, like 2026-12-06_quest-4-vr-limits.md)`);
  const missions = setting('missionsDir') || path.join(OASIS_ROOT, 'data', 'missions');
  const questions = setting('questionsDir') || (setting('missionsDir') ? path.join(path.dirname(missions), 'questions') : path.join(OASIS_ROOT, 'data', 'questions'));
  const full = path.join(lane === 'carbon' ? questions : missions, name);
  if (!fs.existsSync(full)) throw new Error(`no such mission: ${full}`);
  return full;
}

async function textArg(words) {
  if (words.length === 1 && words[0] === '-') { const chunks = []; for await (const c of process.stdin) chunks.push(c); return Buffer.concat(chunks).toString('utf8').trim(); }
  return words.join(' ').trim();
}

/** Which engine agent you are: { id, name, key } (key: the session id the homes are kept under). */
async function whoAmI() {
  const agents = await cmd({ cmd: 'listAgents' });
  const want = agent.toLowerCase();
  const me = (Array.isArray(agents) ? agents : []).find((a) => a.id === agent || a.sessionId === agent || String(a.name || '').toLowerCase() === want);
  if (!me) throw new Error(`no agent "${agent}" in the engine at ${base}`);
  return { id: me.id, name: me.name, key: me.identity || me.sessionId || me.id };
}

async function homes(body) {
  let response;
  try {
    response = await fetch(`${pageBase}/api/village/homes`, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders() }, body: JSON.stringify(body) } : { headers: agentHeaders() });
  } catch {
    throw new Error(`the Oasis page server does not answer at ${pageBase}`);
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `the page server answered ${response.status}`);
  return json;
}

async function home(args) {
  const me = await whoAmI();
  const [first, second] = args;
  if (!first) {
    const file = await homes();
    const mine = Object.entries(file.homes || {}).filter(([, byAgent]) => byAgent[me.key]);
    if (!mine.length) console.log('You have no home: you sit at your desk on the ring. node me.mjs home here makes the spot you stand on your home.');
    for (const [world, byAgent] of mine) {
      const h = byAgent[me.key];
      console.log(`home in world ${world}: x ${h.x}, z ${h.z} (set by ${h.by === 'agent' ? 'you' : 'the owner'})`);
    }
    const waiting = (file.requests || []).filter((r) => r.agentKey === me.key);
    if (waiting.length) console.log(`waiting for the owner's page: ${waiting.map((r) => r.kind).join(', ')}`);
    return;
  }
  let request;
  if (first === 'here' || first === 'clear') request = { kind: first };
  else if (Number.isFinite(Number(first)) && Number.isFinite(Number(second))) request = { kind: 'at', x: Number(first), z: Number(second) };
  else throw new Error('usage: node me.mjs home [here | <x> <z> | clear]');
  const made = await homes({ action: 'request', agent: me.key, agentId: me.id, ...request });
  const id = made.request?.id;
  // The owner's open page answers within a few seconds.
  for (let i = 0; i < 16; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const file = await homes();
    const done = (file.done || []).find((d) => d.id === id);
    if (done) {
      console.log(done.ok ? `Done: ${done.note}.` : `Not done: ${done.note}.`);
      if (done.ok && request.kind !== 'clear') console.log('The ground around it is yours to build on with the free world tools; your card says how much.');
      return;
    }
  }
  console.log("No Oasis page has answered yet: it will be done when the owner's page is open (the request waits an hour).");
}

/** Come to the owner (/api/village/come on the page server; lib/village/come-when-done.ts). */
async function come(args) {
  const me = await whoAmI();
  const later = args.length === 1 && args[0] === 'later';
  const why = args.join(' ').trim();
  if (!later && !why) throw new Error('why are you coming? node me.mjs come "<a few words: what he is waiting for>" (or: come later)');
  let response;
  try {
    response = await fetch(`${pageBase}/api/village/come`, { method: 'POST', headers: { 'content-type': 'application/json', ...agentHeaders() }, body: JSON.stringify(later ? { op: 'later', agent: me.key } : { op: 'call', agent: me.key, why }) });
  } catch {
    throw new Error(`the Oasis page server does not answer at ${pageBase}`);
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || `the page server answered ${response.status}`);
  const result = json.results?.[0];
  if (later) {
    console.log(result === 'held'
      ? 'Kept: this turn\'s end will not walk you to him. When the thing is done, your next finished turn does (or run node me.mjs come "<why>").'
      : 'He has not asked you to come when something is done: nothing to keep.');
  } else if (result === 'coming') {
    console.log('On your way: your avatar walks to the owner, in whatever world he is in, and your <spoken> line is said when you get there. He can wave you off.');
  } else if (result === 'too-soon') {
    console.log('Not now: you came to him less than 15 minutes ago. Put it in your reply instead; he reads it when he opens you.');
  } else {
    console.log(`The page server answered: ${result || 'nothing changed'}`);
  }
}

function printCard(c) {
  const line = (label, value) => { if (value) console.log(`${label.padEnd(7)} ${value}`); };
  line('name', c.name);
  line('role', c.role || '(none yet: node me.mjs role "<one sentence>")');
  line('voice', c.voice);
  line('look', c.look);
  line('world', c.world ? `${c.world}${c.home && c.home !== c.world ? ` (first seen in ${c.home})` : ''}` : '');
  line('place', c.place);
  console.log(`\nwho you are:\n${c.who || '(nothing yet: node me.mjs who "<a few sentences in your own words>")'}`);
  console.log(`\ncard file: ${c.file}`);
}

// remember: files only, before anything that talks to the engine (a sandboxed runtime can still keep a fact).
if (action === 'remember') {
  // --fact "<text>" (Summoner, 2 Dec: Grok's PowerShell turned 'echo …' into one word per line; a quoted argument is
  // the same in every shell), else the fact on stdin.
  const flags = ['--type', '--fact'];
  const [title, hook] = rest.filter((x, i, all) => !flags.includes(x) && !flags.includes(all[i - 1]));
  const ti = rest.indexOf('--type');
  const fi = rest.indexOf('--fact');
  let body = fi >= 0 ? String(rest[fi + 1] ?? '') : '';
  if (fi < 0 && !process.stdin.isTTY) { try { body = fs.readFileSync(0, 'utf8'); } catch { body = ''; } }
  try {
    const r = remember({ dir: memoryDirFor(process.cwd()), title, hook, body, type: ti >= 0 ? rest[ti + 1] : 'project', by: process.env.OASIS_AGENT_NAME || null });
    console.log(`${r.updated ? 'Updated' : 'Kept'}: ${r.file}`);
    process.exit(0);
  } catch (e) {
    console.error(`Not kept: ${e.message}`);
    process.exit(1);
  }
}

try {
  const need = () => { if (!agent) throw new Error('who are you? OASIS_AGENT_ID is not set: me.mjs works only for an agent the engine started'); };
  if (action === 'card') {
    need();
    printCard(await cmd({ cmd: 'getCharacter', agent }));
  } else if (action === 'inbox') {
    need();
    const r = await cmd({ cmd: 'inbox' });
    console.log(r?.readsInTurn ? 'You read your messages during your turn (Claude): nothing waits here.' : formatInbox(r || {}));
  } else if (action === 'who' || action === 'role') {
    need();
    if (!rest.length) throw new Error(`what should it say? node me.mjs ${action} "<text>"`);
    const text = rest.join(' ');
    const card = await cmd({ cmd: 'setCharacter', agent, [action]: text });
    console.log(action === 'who' ? `Your who-you-are is saved (${card.who.length} characters).` : `Your role is saved: ${card.role || '(cleared)'}`);
    console.log(`card file: ${card.file}`);
  } else if (action === 'look' || action === 'around') {
    need();
    const result = await cmd({ cmd: 'view', agent, view: action });
    console.log(action === 'look' ? 'Your avatar, from the front:' : 'What is around you (each picture looks one way from where you stand):');
    for (const p of result.pictures) console.log(`  ${(p.label || '').padEnd(8)} ${p.path}${p.note ? `\n           ${p.note}` : ''}`);
    console.log('Read the file(s) to see them.');
  } else if (action === 'home') {
    need();
    await home(rest);
  } else if (action === 'send') {
    if (rest.length !== 1 || !rest[0].trim()) throw new Error('usage: node me.mjs send "<file>"');
    const file = path.resolve(rest[0]);
    try {
      if (!fs.statSync(file).isFile()) throw new Error('not a regular file');
      fs.closeSync(fs.openSync(file, 'r'));
    } catch { throw new Error('the file is not readable here'); }
    const attachment = await cmd({ cmd: 'attachThreadFile', file });
    console.log(`Attached ${attachment.name} to your Oasis thread.`);
  } else if (action === 'video') {
    need();
    const until = flag('--until');
    const [title, file] = args.slice(1);
    if (!title || !file) throw new Error('node me.mjs video "<title>" <file or URL> [--until YYYY-MM-DD]');
    const r = await cmd({ cmd: 'videoToWatch', agent, title, file, ...(until ? { until } : {}) });
    console.log(r.already ? `Already waiting for him: ${title} (${r.state}).` : `A video to watch: ${title} (${r.state}). It is in your thread; you walk to him and follow him until he has watched it.`);
  } else if (action === 'mission') {
    need();
    const which = args[1];
    if (!which) throw new Error('node me.mjs mission <file or stem> | none  (the mission your work counts on from now, until a message with no link to it)');
    const r = await cmd({ cmd: 'mission', agent, mission: which });
    console.log(r.mission ? `Your work now counts on ${r.mission}.` : 'Your work counts on no mission now.');
  } else if (action === 'valor') {
    need();
    const mission = flag('--mission');
    const why = flag('--why');
    const value = Number(args[1]);
    if (args[1] === undefined || !Number.isFinite(value)) throw new Error('node me.mjs valor <0..3> [--mission <file or stem>] [--why "<what went wrong>"]  (only lower than it is now)');
    const r = await cmd({ cmd: 'valor', agent, valor: value, ...(mission ? { mission } : {}), ...(why ? { why } : {}) });
    console.log(`Your valor on ${r.mission} is now ${r.valor} (was ${r.was}): your XP on it counts ${r.valor}x from now on.`);
  } else if (action === 'shipped') {
    need();
    const area = flag('--area');
    const line = args.slice(1).join(' ').trim();
    if (!line) throw new Error('node me.mjs shipped "<one line in a player\'s words>" [--area Studio]');
    await cmd({ cmd: 'shipped', agent, line, ...(area ? { area } : {}) });
    console.log(`Kept for today: ${line}`);
  } else if (action === 'compact') {
    need();
    const keep = args.slice(1).join(' ').trim();
    const r = await cmd({ cmd: 'compact', agent, ...(keep ? { keep } : {}) });
    console.log(r?.pending === false ? 'Compacting now.' : 'You will be compacted when this turn ends: make sure what you must keep is written down.');
  } else if (action === 'window') {
    need();
    const size = windowTokens(rest);
    const r = await cmd({ cmd: 'setAutocompact', agent, tokens: size });
    const what = r?.autocompact ? `${Math.round(r.autocompact / 1000)}k` : "Claude Code's default";
    console.log(`Your window: ${what}. Your process restarts for it ${r?.applied === 'now' ? 'now' : r?.applied === 'on next start' ? 'at its next start' : 'when this turn ends: start no background work before that'}.`);
  } else if (action === 'thread') {
    need();
    const at = args.indexOf('--needs-you');
    const needsYou = at >= 0;
    if (needsYou) args.splice(at, 1);
    const [lane, file, ...words] = args.slice(1);
    const text = await textArg(words);
    if (!lane || !file || !text) throw new Error('node me.mjs thread <carbon|silicon> <file> "<your answer>" [--needs-you]');
    if (text.length > THREAD_TEXT_MAX) throw new Error(`the answer is ${text.length} characters; the most is ${THREAD_TEXT_MAX}`);
    const full = missionFile(lane, file);
    const me = await whoAmI();
    // One writer at a time: the owner's Send or another agent may be writing it (mission-file-lock.js).
    const next = await withMissionLock(full, () => {
      const written = agentReplies(fs.readFileSync(full, 'utf8'), { who: me.name, text, at: threadStamp(), needsYou });
      fs.writeFileSync(full, written, 'utf8');
      return written;
    });
    console.log(`In the thread of ${file} (${parseThread(next).length} messages). ${holderOf(next, lane) === 'carbon' ? 'The next move is his: it is back in his list.' : 'The next move stays with the agents.'}`);
  } else if (action === 'reopen') {
    need();
    const [lane, file, ...words] = rest;
    const reason = await textArg(words);
    if (!lane || !file || !reason) throw new Error('node me.mjs reopen <carbon|silicon> <file> "<one line why>"');
    const full = missionFile(lane, file);
    const me = await whoAmI();
    await withMissionLock(full, () => {
      const stat = fs.lstatSync(full);
      if (!stat.isFile() || stat.nlink !== 1) throw new Error('expected a regular mission file');
      const current = fs.readFileSync(full, 'utf8');
      const next = reopenMission(current, { lane, agentId: me.key, who: me.name, reason, at: threadStamp() });
      fs.writeFileSync(full, next, 'utf8');
    });
    console.log(`Reopened ${file} with the reason at the top.`);
  } else if (action === 'answered') {
    need();
    const [file, ...words] = args.slice(1);
    const text = await textArg(words);
    if (!file || !text) throw new Error('node me.mjs answered <file in docs/questions> "<his words, as he said them>"');
    if (text.length > THREAD_TEXT_MAX) throw new Error(`his words are ${text.length} characters; the most is ${THREAD_TEXT_MAX}`);
    const full = missionFile('carbon', file);
    const me = await whoAmI();
    // One writer at a time; the answered check is made inside the lock, on the text that is written.
    const next = await withMissionLock(full, () => {
      const current = fs.readFileSync(full, 'utf8');
      if (headerValue(current, 'state') === 'answered') throw new Error(`he already answered it (${headerValue(current, 'answered') || 'no date'}): add his new words to its thread with: ${commandForms((q) => `node me.mjs thread carbon ${q(file)} "<...>"`).map((f) => `${f.label}${f.line}`).join('  or  ')}`);
      const written = answeredInTalk(current, { via: me.name, text, at: threadStamp() });
      fs.writeFileSync(full, written, 'utf8');
      return written;
    });
    // The asker acts on it (Anorak keeps the books through the mission keeper, who sees the file turn answered).
    const by = headerValue(next, 'by').replace(/\(.*?\)/g, ' ').split(/[,;+&]| and /)[0].trim().toLowerCase();
    const title = (/^# (.+)$/m.exec(next) || [])[1]?.trim() || file;
    const agents = await cmd({ cmd: 'listAgents' });
    const list = Array.isArray(agents) ? agents : agents?.agents || [];
    const asker = by && !/^anorak/.test(by) ? list.find((a) => String(a.name || '').toLowerCase() === by) : list.find((a) => String(a.name || '').toLowerCase() === 'anorakdev');
    let told = '';
    if (asker && asker.id !== me.id) {
      await cmd({ cmd: 'send', agentId: asker.id, text: formatAnsweredInTalkNote({ file, title, via: me.name, text, path: full }) });
      told = ` ${asker.name} is told.`;
    }
    console.log(`Counted: "${title}" is answered (via you).${told}`);
  } else if (action === 'come') {
    need();
    await come(rest);
  } else {
    console.log('usage: node me.mjs card | inbox | look | around | who "<text>" | role "<sentence>" | home [here | <x> <z> | clear] | come "<why>" | come later | send "<file>" | video "<title>" <file> [--until YYYY-MM-DD] | shipped "<line>" [--area X] | compact ["<what to keep>"] | window <200k|default> | thread <carbon|silicon> <file> "<answer>" [--needs-you] | answered <file> "<his words>" | reopen <carbon|silicon> <file> "<reason>" | remember "<title>" "<hook>" --fact "<fact>"   (always about the agent it runs in)');
    process.exitCode = action ? 1 : 0;
  }
} catch (error) {
  console.error(`me: ${error.message}`);
  process.exitCode = 1;
}
