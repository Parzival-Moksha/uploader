// Oasis agent engine: Claude Code sessions as agents, bridged to the Oasis over one WebSocket.
// Grew out of an earlier spike.
//   ws://127.0.0.1:4530/ws   events out, commands in
//   POST /hook               Claude Code `type:"http"` hooks (optional observation path)
//   POST /api/cmd            same commands as the socket, for curl/debugging
//   ws://127.0.0.1:4530/listen  live dictation (Moonshine, see ears.js; ?engine=elevenlabs: scribe-live.js)
//   GET  /api/agents, /api/sessions, /health
//   GET  /file/<id>          a file an agent sent with SendUserFile (files.js; only those, by random id)
import { requiredToken, tokenFile } from './token.js';
import { guardSocket, originAllowed, refusalLog, requestAllowed, requestUrl } from './guard.js';
import { dropTool, OASIS_ROOT, oasisTodayFile, setting } from './settings.js';
import { creditIntent, Ledger, lowerOwnValor, MissionState, missionStem, validStem } from './mission-credit.js';
import { braveLink } from './brave-link.js';
import { classifyOutsideText } from './outside-classifier.js';
import { OutsideInbox, OUTSIDE_ORIGIN, outsideEnvelope } from './outside-inbox.js';
import { wsContext, fromOwnersPage } from './ws-context.js';
import http from 'node:http';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Agent, cleanAllowedTools } from './agent.js';
import { nextKeptContextWindows } from './context-window.js';
import { HermesAgent, ACP_RUNTIMES, normalizeRemote, resolveHermesHome, runtimeModeFor, normalizeEndpoint, endpointForPiMove, scratchFolderFor } from './hermes.js';
import { modelKeyValues, modelKeysView, modelPairFor, resolveEndpointAddress, setModelKey } from './modelkeys.js';
import { Observer } from './observe.js';
import { buildView, buildsView, readAllBuilds } from './builds.js';
import { ONLINE_MISSION_AGENTS_MAX, createCleanMissionCopy, formatOnlineMissionPrompt, makeOnlineMissionBuilding, removeCleanMissionCopy } from './online-mission.js';
import { HookObserver } from './hooks.js';
import { listSessions, isTranscriptPath, readLiveRegistry, readLiveEntries, pidAlive, findSessionFile } from './sessions.js';
import { LateSummaries, lateFileFor } from './late-summary.js';
import { SessionHolders } from './session-holders.js';
import { dropKeptAgent, keepAgent, keptAgent, keptAgentsFileFor, returnProblem, specForReturn } from './kept-agents.js';
import { orphanVerdict, processChain, readProcess } from './orphan.js';
import { execFileSync, spawnSync } from 'node:child_process';
import { checkIn, isBridged, queueForBridge, aliveBridges, dumpInboxes, restoreInboxes } from './bridge.js';
import { Journal, journalFileFor } from './journal.js';
import { restartLine, RESUME_TEXT, transcriptTurnOpen, wasMidTurn } from './resume.js';
import { Characters, QUESTIONS_DIR, characterNote, detectBrowserMcp, remoteCharacterNote, cardStamp, charactersDirFor } from './character.js';
import { allowedByRules } from './allow-rules.js';
import { Looks } from './looks.js';
import { Accounts, CACHE_COLD_MS, CLI, MODEL_LIMIT, accountsFilesFor, inheritedPermissions, inheritedSettingsArgs, paceLine, readAuthStatus } from './accounts.js';
import { tinyTurn } from './probe.js';
import { LIMIT_RESUME_TEXT } from './agent.js';
import { CHECK_EVERY_MS as NET_CHECK_EVERY_MS, Network, RECHECK_MS as NET_RECHECK_MS, breakLine, fileCheck, lineHolds } from './network.js';
import { ProcWatch, RUNAWAY_WINDOW_MS, listOnce, workHelpers, helperText, processNote, stopTree, treeUnder } from './procs.js';
import { originWords, readSenders, resolveOrigin, stampText, voiceOrigin, agentNameRefusal, cleanAgentName, isLead, originFrom, placeAgentName, setKnownNames, jobMessageRefusal } from './origin.js';
import { inboxOwner, markable } from './inbox.js';
import { ASK_TTL_MS, Confirmations, asksNothing, isModeRaise, suggestionsToRules } from './confirm.js';
import { startQuestionsWatch } from './questions-watch.js';
import { HERMES_PAID_KEYS, hermesModel, hermesPaidKeys, missionFileStatus, paysPerToken, startMissionWake, WAKE_ORIGIN } from './mission-wake.js';
import { keptNames } from './child-env.js';
import { memoryDirFor, memoryNote } from './memory.js';
import { remoteSayLine, sayLine, startAllowRules, todayLine } from './start-rules.js';
import { remoteGateTools } from './gate-tools.js';
import { modelFitsHarness } from './models.js';
import { ScratchKeeper, ensureDefaultMarker } from './scratch.js';
import { BROWSER_CHECK_EVERY_MS, checkBrowsers } from './browsers.js';
import { Scheduler, isQuiet, DEFAULT_PROMPT, EVERY, REPEATS, appointmentLabel, describeSchedule, localDate, normalizeAppointment, normalizeSchedule, parseWhen, scheduleSettingsFileFor, keptSchedulesFileFor, keepSchedule, takeKeptSchedule, setByOther, wakeSetBy, wakeSetterRefusal, wakeSettingsRefusal, wakeState } from './schedule.js';
import os from 'node:os';
import { readOlderHistory } from './history.js';
import { threadLogDirFor, threadLogFile, threadLogStep, appendToLog, logHasEvents, readLogTail, readOlderFromLog, startNewLog } from './thread-log.js';
import { readRoster, saveRoster, saveRosterNow } from './roster.js';
import { agentFromSaved, unbuiltRefusal, UnbuiltAgent, unknownApp } from './unbuilt.js';
import { claudeStarts, readStartBudget, restsAtStart, startBudgetFileFor, SUMMARY_STARTS } from './start-pace.js';
import { RestoreStarts, RESTORE_START_GAP_MS, RESTORE_IDENTITY_CHECK_MS, stillHoldsRestoreSession } from './restore-starts.js';
import { loadWatched, saveWatched, watchedEntries, watchedToRestore } from './watched.js';
import { earlyVoicePiece, keepVoiceTyping, openVoiceFolder, takeVoiceMessage, voiceKeptStats, messageEngineDefault, messageIsLocal, stopMessageEars, warmMessageEars } from './scribe.js';
import { handleVoiceSettings } from './voice-settings.js';
import { takePictures } from './pictures.js';
import { resolveClaude } from './claude.js';
import { poolKeyFor } from './pi-pool.js';
import { listen as earsListen, localEarsReady, warmEars, earsStatus, stopEars, startEarsInstall, earsSetupState, autoInstallEars, gpuAddonState, startGpuAddonInstall, cohereAddonState, startCohereAddonInstall, messageModelDefault } from './ears.js';
import { listenScribe, hasLiveScribe, LIVE_SCRIBE_MODEL } from './scribe-live.js';
import { externalUrlOpener, readTextFile, registerAttachment, sentPageOpener, serveAttachment, writeTextFile } from './files.js';
import { openProgram } from './open-program.js';
import { attachThreadFile, canResolveThreadFiles, resolveMarkdownFiles, threadFileMode } from './thread-file.js';
import { VIDEO_EXT, cleanDay, cleanTitle, closeVideo, comesByRole, pruneRecords, videoKey, watchStates, watchViewFor } from './watch-video.js';
import { startClipWatchdog, stopClipWatchdog, clipWatchdogState } from './clip-watchdog.js';
import { startTelegram } from './telegram.js';
import { AgentHours } from './agent-hours.js';
import { SleepClock, sleepOverlapMs } from './sleep-clock.js';
import { StuckTurnWatch } from './stuck-turn.js';
import { tokenHeaders } from './token.js';
import { isVoiceKey, listVoices } from './voice.js';
import { createStage, resolveStageAgent } from './stage.js';
import { createOnlineTravel, isInstalledPageOrigin } from './online-travel.js';
import { runtimesCached, runtimesView, setupRuntime, upgradeCodex } from './runtimes.js';
import { claudeLoggedInNow, claudeSignInProblem } from './signin.js';
import { claudePaysView } from './runtimes.js';
import { setPaysChoice } from './api-key.js';
import { addEntry, entryFromEvent, logEntry, ownerLogView } from './owner-log.js';
import { rulesText } from './allow-rules.js';
import { appendRestartLog, formatWaitingLine, holdsForRestart, IDLE_WAIT_LOG_INTERVAL_MS, restartBlockers, shouldLogIdleWait, waitingWords } from './restart-wait.js';
import { waitingForMove } from './waiting.js';
import { summaryModels, summaryOn, setSummaryOn } from './move-summary.js';
import { buildMoveBrief } from './move-brief.js';
import { piSessionDirFor, piSessionsOf } from './pi-session.js';
import { fenceFor, fencesFileFor, staysInFence } from './fence.js';
import { OVERFLOW_CHARS, briefTokens, chooseThread, dayTokens, readThread, renderThread, sinceFresh, sinceSession, threadEntries, threadStores, withDroppedJobs, withDrops, withNewest } from './thread-brief.js';
import { localServers, runLocalSummary } from './local-model.js';
import { runAcpSummary, summaryHarnessOrder } from './acp-summary.js';
import { MAX_STRETCHES, olderAcross, pastStores, slotOf, stretchRecord } from './stretches.js';
import { isLocalEndpoint, parseContextInt, probeLlamaServerContext, resolvePiContextConfig } from './pi-context.js';
import { bookedLine, bookingDecision, bookingDue, cleanBooking, failedLine, takenBackLine } from './booked-move.js';
import { agyPools, clockOf, outUntil } from './agy-quota.js';
import { AppsOut, MAX_MOVES_PER_HOUR, NEW_AGENT_APPS, PLAN_APPS, backLine, claudeLeft, geminiStandingMode, hisOwnMode, homeNow, movedLine, planTargets, readCodexLeft, readNewAgent, readPlanMove, returnDue, stuckLine, writeNewAgent, writePlanMove } from './plan-move.js';
import { OWNER_RULE_FILE, asksLine, decideMove, freerThan, keepsOwnerRule, landsWords, modeItRan, moreThanPlain, moveOffer, summonMode, wontAsk } from './move-mode.js';
import { oneLine, summonAsk } from './summon-ask.js';
import { HANDOVER_CHARS, openMissions, readHandover, restartNote, saidFiles } from './runtime-note.js';
import { appendShipped, cleanShipped, readShipped } from './shipped.js';
import { BUILD_JOB, buildAgentNameProblem, buildAskWords, buildCapProblem, buildChanges, buildExtrasAdded, buildStopLine, buildRulesWithin, cleanBuildProfile, hasUnseen, profileForJob, restsAfterBuild } from './build.js';
import fs from 'node:fs';
import net from 'node:net';
import { stripPackageManagerEnv } from './pnpm-env.js';
import { envSecretValues, redactSecrets, redactedLine, secretScrubber } from './secrets.js';
import { warmCompactDue, warmCompactText } from './warm-compact.js';
import { handoverSlug } from './runtime-note.js';
import { judgePresence } from './presence-guard.js';

// pnpm's INIT_CWD, npm_config_* and node_modules\.bin PATH entries out of the environment every agent inherits
// (pnpm-env.js). Nothing above spawns: imports only define.
if (process.env.OASIS_KEEP_PNPM_ENV !== '1') {
  const removed = stripPackageManagerEnv(process.env);
  if (removed.length) console.log(`[engine] left out of agents' shells (started by a package manager): ${removed.length} variables`);
}

// ░▒▓ THE PORT FIRST ▓▒░ Before anything else here reads or writes a file (Anorak 3 Dec 11:33: a second engine started
// while 4530 was busy and, dying, wrote an EMPTY agent list over the live one for 15 s). An engine that finds its port
// taken stops at once, having touched nothing. The probe KEEPS the port until the real server takes it (Merge Goat's LOW
// on 89d2ba11: two engines started together both passed a probe that let go at once).
const portProbe = await (async () => {
  const port = Number(process.env.OASIS_PORT || 4530);
  const host = process.env.OASIS_HOST || '127.0.0.1';
  const probe = net.createServer();
  const free = await new Promise((resolve) => {
    probe.once('error', (e) => resolve(e.code === 'EADDRINUSE' ? false : true));
    probe.listen(port, host, () => resolve(true));
  });
  if (!free) {
    console.error(`Another engine already runs on ${host}:${port}: this one stops before touching any file.`);
    process.exit(1);
  }
  return probe;
})();

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..', '..'); // the install's own folder
const ROSTER_FILE = process.env.OASIS_ROSTER || path.join(ROOT, 'data', 'agent-engine.local.json');
// Watched agents, kept beside the roster so they come back after a restart (watched.js; the first guest, 6 Dec).
const WATCHED_FILE = process.env.OASIS_WATCHED || path.join(path.dirname(ROSTER_FILE), 'agent-engine.watched.local.json');
// Not before the kept ones are back: owned agents persist while they are restored, and an early save would empty it.
let watchedRestored = false;
function persistWatched() { if (!watchedRestored) return; try { saveWatched(WATCHED_FILE, watchedEntries([...agents.values()])); } catch (e) { console.error(`watched agents not saved: ${e.message}`); } }
// What the agents did today (shipped.js): data/shipped-<day>.local.jsonl.
const SHIPPED_DIR = process.env.OASIS_SHIPPED_DIR || path.join(ROOT, 'data');
/** What must survive a restart besides the roster (journal.js): next to the roster file. */
const journal = new Journal(process.env.OASIS_JOURNAL || journalFileFor(ROSTER_FILE));
const restoreStarts = new RestoreStarts();
const restoredSessionHolds = new Map();
// One pace for every Claude start (start-pace.js). Tests shorten its two minutes.
const START_BUDGET_FILE = startBudgetFileFor(ROSTER_FILE);
claudeStarts.budget = () => readStartBudget(START_BUDGET_FILE);
if (process.env.OASIS_CLAUDE_START_WINDOW_MS) claudeStarts.windowMs = Number(process.env.OASIS_CLAUDE_START_WINDOW_MS);
/**
 * The places a move starts Claude on: the agent itself when it goes there, and its summary when a Claude account can
 * write it. -> gives back what stays unused, or null when there is no room now (its caller tries again later).
 */
function moveStarts(agent, to) {
  const summary = !accounts.allExhausted(now(), summaryModels()) && summaryOn(process.env, SUMMARY_FILE) ? SUMMARY_STARTS : 0;
  const n = summary + (to === 'claude' ? 1 : 0);
  return n ? claudeStarts.reserve(agent.id, n) : () => {};
}
function prioritizeOwnerAgent(agent, origin) {
  if (agent.kind !== 'owned' || origin.kind !== 'owner') return;
  journal.noteOwnerAgent(agent.id);
  restoreStarts.prefer(agent.id);
  claudeStarts.first(agent.id);
}
/** Schedules put aside when the engine lets go of a session, handed back when it is driven again (schedule.js). */
const KEPT_SCHEDULES_FILE = keptSchedulesFileFor(ROSTER_FILE);
/** Who an agent was when the engine let go of it (kept-agents.js), by session. */
const KEPT_AGENTS_FILE = keptAgentsFileFor(ROSTER_FILE);
/** Where scripts/detach.mjs keeps its jobs' status files (machineHours reads a job's times there). */
const JOBS_DIR = process.env.OASIS_JOBS_DIR || path.join(ROOT, 'logs', 'jobs');
/** When this engine run started (wakeStatus: a wake asked before it never went out of this run). */
const ENGINE_STARTED_AT = Date.now();
/** Who each agent is: one md file per session (character.js), and what each avatar looks like (looks.js). */
const CHARACTERS_DIR = process.env.OASIS_CHARACTERS || charactersDirFor(ROSTER_FILE);
const characters = new Characters(CHARACTERS_DIR);
/** The command an agent runs to see itself, look around and edit its card. */
const ME_SCRIPT = path.resolve(HERE, '..', 'scripts', 'me.mjs').replace(/\\/g, '/');
const SAY_SCRIPT = path.resolve(HERE, '..', 'scripts', 'say.mjs').replace(/\\/g, '/');
const looks = new Looks({
  file: path.join(CHARACTERS_DIR, '_looks.json'),
  publicDir: path.join(ROOT, 'public'),
  // Each description is a small `claude` call on the user's own plan: the packaged Oasis makes none unless asked (OASIS_LOOKS=1).
  enabled: process.env.OASIS_LOOKS === '1' || (process.env.OASIS_EDITION !== 'slim' && process.env.OASIS_LOOKS !== '0'),
  log: (...a) => hub.log(...a),
  // A new description goes into the card of everyone who wears that avatar.
  onDescribed: (avatar) => { for (const a of agents.values()) if (cardKey(a) && characters.read(cardKey(a)).fields.avatar === avatar) refreshLook(cardKey(a)); },
});
/** OASIS_RESUME=0: mid-turn agents come back as "stopped mid-turn" and wait for a word, as before. */
const RESUME_ON = process.env.OASIS_RESUME !== '0';
/** This start, for /health and the HUD's engine pill: when, how the last run ended, who was told to carry on. */
const restart = { startedAt: Date.now(), stop: null, resumed: [], redelivered: 0, line: null };
const PORT = Number(process.env.OASIS_PORT || 4530);
/** This engine got its port (server.listen): only then does it write the roster and the journal on a crash. */
let heldPort = false;
/**
 * The identity store's route (the page server). The real engine writes there by default; a test engine on another port
 * only when OASIS_IDENTITY_URL says where (it must never write into the owner's store).
 */
const IDENTITY_URL = process.env.OASIS_IDENTITY_URL ?? (PORT === 4530 ? 'http://127.0.0.1:4516/api/village/identity' : '');
/**
 * The identity store as the page server holds it, for the presence guard (presence-guard.js): kept a minute; `fresh`
 * reads it again (a report that disagrees may follow a change the minute-old copy has not seen). null without
 * IDENTITY_URL or before a first read; a failed read keeps the last copy.
 */
let identityCopy = null;
async function trueIdentity(fresh = false) {
  if (!IDENTITY_URL) return null;
  if (!fresh && identityCopy && Date.now() - identityCopy.at < 60_000) return identityCopy.store;
  try {
    const res = await fetch(IDENTITY_URL, { signal: AbortSignal.timeout(5000) });
    if (res.ok) { const store = await res.json(); if (store && typeof store === 'object' && store.agents) identityCopy = { at: Date.now(), store }; }
  } catch { /* the page server is down: judge by the last copy */ }
  return identityCopy?.store ?? null;
}
let refusedPresenceLoggedAt = 0;
// The clock schedules run on. A test engine (OASIS_FAKE_CLOCK=1, never on 4530) can move it with the `clock` command.
const FAKE_CLOCK = process.env.OASIS_FAKE_CLOCK === '1' && PORT !== 4530;
// OASIS_CLOCK_OFFSET_MS starts a test engine's clock ahead (a restart "hours later").
const clock = { offset: FAKE_CLOCK ? Number(process.env.OASIS_CLOCK_OFFSET_MS) || 0 : 0 };
const now = () => Date.now() + clock.offset;
/** The command an agent runs to tell the owner on Telegram, once (scripts/tell.mjs). */
const TELL_SCRIPT = path.resolve(HERE, '..', 'scripts', 'tell.mjs').replace(/\\/g, '/');
// Claude accounts (accounts.js): which one each agent runs on, and moving on when one runs out of usage.
const accountFiles = accountsFilesFor(ROSTER_FILE);
const accounts = new Accounts({
  file: process.env.OASIS_ACCOUNTS || accountFiles.file,
  stateFile: process.env.OASIS_ACCOUNTS_STATE || accountFiles.stateFile,
  now,
  // The plan word as `claude auth status` says it ("Claude Max 20x"), not an agent's initialize ("Claude Ultra"; 6 Dec).
  readAuth: () => readAuthStatus(),
  // It may log while the engine is still being set up (before `hub` exists): the same format, straight to the console.
  log: (...a) => console.log(new Date().toISOString().slice(11, 19), ...a),
  onChange: () => accountsChanged(),
});
// The internet line (network.js). Tests: OASIS_NETWORK_CHECK_FILE ("down" = offline); OASIS_NETWORK_EVERY_MS; OASIS_NETWORK_RECHECK_MS="200,200".
const network = new Network({
  blind: 'all',
  check: process.env.OASIS_NETWORK_CHECK_FILE ? fileCheck(process.env.OASIS_NETWORK_CHECK_FILE) : undefined,
  recheck: process.env.OASIS_NETWORK_RECHECK_MS ? process.env.OASIS_NETWORK_RECHECK_MS.split(',').map(Number) : NET_RECHECK_MS,
  now,
  log: (...a) => console.log(new Date().toISOString().slice(11, 19), ...a),
  onChange: (view) => { broadcast({ type: 'network', ...view }); for (const a of ownedAgents()) try { a.lineChanged?.(); } catch (e) { hub.log(`[${a.name}] going on with the line failed: ${e.message}`); } scheduleSnapshot(); },
});
const scheduler = new Scheduler({
  // Held while every account is out or the line is down; a wake-up that came due goes out once afterwards.
  blocked: (a) => accounts.allExhausted(now(), a.accountModel ?? null) || lineHolds(a, network.reason, { wake: true }) || Boolean(a.stopHeld),
  agents: () => ownedAgents(),
  now,
  settingsFile: process.env.OASIS_SCHEDULE_SETTINGS || scheduleSettingsFileFor(ROSTER_FILE),
  log: (...a) => hub.log(...a),
  tell: TELL_SCRIPT,
  onChange: () => scheduleSnapshot(),
  tickMs: Number(process.env.OASIS_SCHEDULE_TICK_MS) || 15_000,
});
const HOST = process.env.OASIS_HOST || '127.0.0.1';
const BACKLOG = 400;
// An ACP agent's thread, kept with its times (thread-log.js; the owner 8 Dec, Gina's report: history gone after a restart,
// replayed rows all stamped with the restart's time). threadSeeded: agents whose log already holds their past, so a
// session/load replay is not shown (or written) a second time.
const THREAD_LOG_DIR = process.env.OASIS_THREAD_LOGS || threadLogDirFor(ROSTER_FILE);
const PI_SESSION_DIR = piSessionDirFor(ROSTER_FILE); // a folder per Pi agent (pi-session.js)
const ACCOUNT_TOKENS = 5000; // of its thread, for a Pi agent whose session could not be opened again (threadAccount)
const threadSeeded = new Set();
const threadLogFailed = new Set();

// ------------------------------------------------------------------ hub
const agents = new Map(); // id -> Agent | Observer | HookObserver
/** The agents' working hours, booked in the Oasis's work book from here, open page or not (agent-hours.js). */
// The mission each agent is on (by id, kept in a file) and the ledger of who spent what on which (mission-credit.js; Morrow 8 Dec).
const MISSION_DATA = path.join(OASIS_ROOT, 'data');
// A finished or missing mission credits no new work (mindcraft-direct-work-credit, 14 Dec); with no missions folder set,
// nobody can tell, and every mission counts as live.
const missionFileState = (stem) => (setting('missionsDir') ? missionFileStatus(stem, setting('missionsDir'), setting('questionsDir')) : 'live');
const missionState = new MissionState({ file: process.env.OASIS_FAKE_CLAUDE === '1' ? null : path.join(MISSION_DATA, 'agent-missions.local.json'), fileStatus: missionFileState });
const ledger = process.env.OASIS_FAKE_CLAUDE === '1' ? null : new Ledger({ dir: path.join(MISSION_DATA, 'work-ledger'), questionsDir: QUESTIONS_DIR, valorFile: path.join(MISSION_DATA, 'mission-valor.local.json') });
// Delta push (the ledger design, part 6): each booked line is told to the open pages, which re-read their stats at once
// instead of at their next poll. Only who, mission, kind, time and XP: no tokens, no paths (Morrow, 8 Dec).
const ledgerPush = ledger ? { credit: (line) => { const out = ledger.credit(line); if (out) broadcast({ type: 'ledger', line: { end: out.end, who: out.who, name: out.name, kind: out.kind, mission: out.mission, ms: out.ms, xp: out.xp } }); return out; } } : null;
const sleepClock = new SleepClock({
  onSleep: (span, sleeps) => {
    hub.log(`sleep clock: PC sleep detected (${Math.round((span.to - span.from) / 60_000)} min, ${new Date(span.from).toLocaleTimeString('en-GB')} -> ${new Date(span.to).toLocaleTimeString('en-GB')})`);
    broadcast({ type: 'sleeps', sleeps });
  },
});
const agentHours = new AgentHours({ ledger: ledgerPush, missions: missionState, sleepClock, headers: tokenHeaders, spoolFile: process.env.OASIS_AGENT_HOURS_SPOOL || path.join(ROOT, 'data', `agent-hours.unbooked.${PORT}.local.json`), enabled: process.env.OASIS_AGENT_HOURS !== '0' && process.env.OASIS_FAKE_CLAUDE !== '1', log: (...a) => hub.log(...a) });
// A turn left open with nothing happening (stuck-turn.js; the owner 21 Dec via Anorak): told once to Anorak, never interrupted.
const STUCK_TURN_TO = process.env.OASIS_STUCK_TURN_TO || 'Anorakdev';
const STUCK_TURN_ORIGIN = Object.freeze({ kind: 'sender', name: 'Turn watchdog' });
const msEnv = (name) => (Number(process.env[name]) > 0 ? Number(process.env[name]) : undefined);
const stuckTurns = new StuckTurnWatch({
  agents: () => agents.values(),
  // The limits and the pass can be set for a test (scripts/stuck-turn-smoke.mjs); the defaults are the owner's.
  everyMs: msEnv('OASIS_STUCK_TURN_EVERY_MS') ?? 60_000,
  limits: { silentMs: msEnv('OASIS_STUCK_TURN_SILENT_MS'), afterReplyMs: msEnv('OASIS_STUCK_TURN_AFTER_REPLY_MS'), ownerWaitMs: msEnv('OASIS_STUCK_TURN_OWNER_WAIT_MS') },
  log: (m) => hub.log(m),
  notify: (stuck, text) => {
    const to = findAgent(STUCK_TURN_TO);
    // Its own stuck turn would only queue behind itself: the engine log has it then.
    if (!to || to.kind !== 'owned' || to.id === stuck.id) { hub.log(`stuck-turn: ${STUCK_TURN_TO} is not here to tell (${text.split('\n')[0]})`); return; }
    const sent = to instanceof HermesAgent ? to.send(stampText(text, STUCK_TURN_ORIGIN)) : to.send(text, { origin: STUCK_TURN_ORIGIN });
    void Promise.resolve(sent).catch((e) => hub.log(`stuck-turn: could not tell ${to.name} (${e.message})`));
  },
});
const backlog = new Map(); // id -> events[]
const clients = new Set();
let pendingShow = null; // { agentId, at }: the agent /oasis asked to show, for the page that is about to connect
let snapshotTimer = null;
let telegram = null; // the owner's Telegram line (telegram.js), only in the real engine
/** The mission keeper hears answers and new questions (questions-watch.js), only in the real engine. */
let questionsWatchOn = false;
let missionWakeOn = false;
/** Widenings shown in the page when there is no Telegram (confirm.js notices): only his click there hides them. */
const securityLines = [];
/**
 * Strict permissions (the owner, 1 Dec 12:19: "The Oasis should be maximally permissive... a big no to this Telegram
 * yes"): one setting, OFF by default, for whoever wants cards no other program can answer. Off: everything as in 0.7.3
 * (no YES, no dialog, no notices, one click). On (Settings > Agents): the whole chain below. Turning it on narrows, so
 * anyone may; turning it off while on is a widening and takes the same YES.
 */
const STRICT_FILE = process.env.OASIS_STRICT_FILE || path.join(path.dirname(ROSTER_FILE), 'agent-engine.strict.local.json');
function strictOn() { try { return JSON.parse(fs.readFileSync(STRICT_FILE, 'utf8')).on === true; } catch { return false; } }
const SUMMARY_FILE = process.env.OASIS_MOVE_SUMMARY_FILE || path.join(path.dirname(ROSTER_FILE), 'agent-engine.move-summary.local.json');
function setStrict(on) {
  const tmp = `${STRICT_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ on: on === true, at: new Date().toISOString() }, null, 2));
  fs.renameSync(tmp, STRICT_FILE);
}
/**
 * "Claude may reach my Brave (the wallets' browser)" (brave-link.js; Anorak 4 Dec): ON by default and untouched while
 * on; only his own page flips it (ws.oasisPage, never an HTTP/script call). While off, the start checks whether an
 * update put Brave's registration back and the page says so.
 */
const BRAVE_LINK_FILE = process.env.OASIS_BRAVE_LINK_FILE || path.join(path.dirname(ROSTER_FILE), 'agent-engine.brave-link.local.json');
const braveSwitch = braveLink({ file: BRAVE_LINK_FILE });
/** Standing permission takes his YES on Telegram, else a native dialog (confirm.js; Anorak 1 Dec, A + B): Strict only. */
const confirmations = new Confirmations({
  telegram: () => (telegram ? { say: (t) => telegram.say(t) } : null),
  log: (...a) => hub.log(...a),
  page: (lines) => {
    const at = Date.now();
    for (const text of lines) securityLines.push({ id: `${at}-${securityLines.length}`, at, text });
    securityLines.splice(0, Math.max(0, securityLines.length - 50));
    broadcast({ type: 'security', lines: securityLines });
  },
  onAsks: () => { saveAsks(); scheduleSnapshot(); },
});
/**
 * What waits for his Yes or No on his page, kept over an engine restart. Only who asked for what is written down; the
 * words he reads are made again from it (restoreAsks), so the file cannot say one thing and grant another.
 */
const ASKS_FILE = process.env.OASIS_ASKS_FILE || path.join(path.dirname(ROSTER_FILE), 'agent-engine.asks.local.json');
let asksRestored = false;
function saveAsks() {
  if (!asksRestored) return;
  try {
    const asks = [...confirmations.asks.values()].filter((x) => x.data).map(({ agentId, by, at, data }) => ({ agentId, by, at, ...data }));
    const tmp = `${ASKS_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, asks }, null, 1));
    fs.renameSync(tmp, ASKS_FILE);
  } catch (e) { hub.log(`asks: could not save: ${e.message}`); }
}
/** Ask the owner for a wider build list (build.js buildAskWords): on his page, and by Telegram or the dialog unless quiet. */
const ASK_ANSWER_ORIGIN = Object.freeze({ kind: 'sender', name: 'Build requests' });
/** The agent that asked hears his Yes or No once (Anorakdev, 22 Dec: it has files to bring up to date after it). */
function tellAsker(asker, a, what, { yes, failed }) {
  const to = asker ? agents.get(asker) : null;
  if (!to || to.kind !== 'owned') { if (asker) hub.log(`[${a.name}] his answer: the agent that asked (${asker}) is not here to tell`); return; }
  const text = failed ? `The owner said Yes, but it could not be set (${failed}). The request was: ${what} Nothing changed.`
    : yes ? `The owner said Yes. It is set now: ${what}` : `The owner said No. Nothing changed. The request was: ${what}`;
  const sent = to instanceof HermesAgent ? to.send(stampText(text, ASK_ANSWER_ORIGIN)) : to.send(text, { origin: ASK_ANSWER_ORIGIN });
  void Promise.resolve(sent).catch((e) => hub.log(`[${a.name}] his answer: could not tell ${to.name} (${e.message})`));
}
/** asker: the id of the agent that asked, or null (a script, or nobody to tell). */
function askBuildProfile(a, next, by, { at = null, quiet = false, asker = null } = {}) {
  const words = buildAskWords({ name: a.name, next, now: a.buildProfile, by });
  const was = JSON.stringify(a.buildProfile);
  const asked = confirmations.request({
    key: `${a.id}:build-profile`, ...words,
    page: { agentId: a.id, by, at, quiet, data: { profile: next, ...(asker ? { asker } : {}) } },
    told: (answer) => tellAsker(asker, a, words.what, answer),
    apply: () => {
      if (findAgent(a.id) !== a) throw new Error(`${a.name} is not here any more`);
      // His words were made against the list he had then: a bar added since would go without a line saying so.
      if (JSON.stringify(a.buildProfile) !== was) throw new Error(`${a.name}'s list changed since you were asked: it has to be asked again`);
      a.setBuildProfile(next);
      hub.log(`[${a.name}] build profile set after the owner's YES: ${words.what} ${words.lines.join(' | ')}`);
      scheduleSnapshot();
    },
  });
  return { ...asked, ...words };
}
/** The requests he had not answered when the engine stopped, back on his page (no second Telegram message). */
function restoreAsks() {
  let kept = [];
  try { kept = JSON.parse(fs.readFileSync(ASKS_FILE, 'utf8')).asks || []; } catch { /* none kept */ }
  for (const k of Array.isArray(kept) ? kept : []) {
    const a = agents.get(k?.agentId);
    const next = hasUnseen(k?.profile) ? null : cleanBuildProfile(k?.profile);
    if (!a || typeof a.setBuildProfile !== 'function' || !next || !(k.at + ASK_TTL_MS > Date.now())) continue;
    if (a.buildProfile && !buildChanges(next, a.buildProfile).length) continue;
    try { askBuildProfile(a, next, typeof k.by === 'string' ? k.by.slice(0, 120) : '', { at: k.at, quiet: true, asker: typeof k.asker === 'string' ? k.asker : null }); } catch (e) { hub.log(`[${a.name}] its request did not come back: ${e.message}`); }
  }
  // The list of agents could not be used: those who asked are not here, so what they asked stays in its file for the start
  // after a repair, and nothing is written there as long as this engine runs.
  if (savedList.broken) return;
  asksRestored = true;
  saveAsks();
}

/** A turn's event without its API calls (kept for the mid-turn split in agent-hours.js only). */
function withoutCalls(event) {
  if (!('calls' in event) && !('callsCut' in event)) return event;
  const { calls: _calls, callsCut: _cut, ...rest } = event;
  return rest;
}

const hub = {
  // Leave new work in the durable journal. The new harness drains it after
  // hand-over. A cut-off session must still be allowed to finish restoring.
  // Take it back removes the booking immediately, but the child may still owe
  // cancellation receipts. Keep fresh mail behind those UUIDs until replay.
  holdForMove: (a) => !!a.recallingForMove || !!a.withdrawnForMove || (a.bookedMove?.asker === 'person' && !hub.restoreSessionHeld(a.id)),
  strictOn: () => strictOn(),
  /** An agent took in a message sent with a credit intent (agent.js takeMessage): what its work counts on from `noteAt`. */
  takeCredit(agentId, credit, noteAt) { try { missionState.take(agentId, credit, Date.now(), noteAt); } catch { /* the books never break a turn */ } },
  /** Turn-scoped online-travel tab binding (Citizens' rule 1): bound when his page message enters a turn, cleared at turn.end. */
  takeOwnerTab(agentId, info) { try { onlineTravel.takeTurnTab(agentId, info); } catch { /* never break a turn */ } },
  clearOwnerTab(agentId) { try { onlineTravel.clearOwnerTab(agentId); } catch { /* never break a turn */ } },
  emit(agentId, kind, payload = {}) {
    if (kind === 'turn.end') setImmediate(() => {
      const agent = agents.get(agentId);
      if (agent?.bookedMove?.asker === 'person') checkMove(agent);
      else if (agent?.withdrawnForMove) releaseMoveQueue(agent);
    });
    if (kind === 'turn.end' || kind === 'exit' || kind === 'removed') {
      try { onlineTravel?.clearOwnerTab(agentId); } catch { /* not set up yet */ }
    }
    // Its claude exited (a restart, an account switch, a kill): the Git-Bash helpers left under it are stopped (procs.js).
    // (Guarded: both are declared further down, and an exit during start-up must not throw here.)
    if (kind === 'exit') { try { if (!shuttingDown) void procWatch?.agentExited(agentId).catch(() => {}); } catch { /* not set up yet */ } }
    const full = { ...payload, v: 1, agentId, ts: Date.now(), kind }; // envelope fields always win
    // A turn's API calls (normalize.js) are for the books only: the pages, the backlog and Telegram get the turn without
    // them, and only the work book reads them (Merge Goat on 8e9632d4).
    const event0 = kind === 'turn.end' ? withoutCalls(full) : full;
    // The summary still missing at its last move is of a thread it has left now (late-summary.js).
    if (kind === 'thread' && agents.has(agentId)) lateSummaries.drop(agents.get(agentId));
    if (kind === 'removed') {
      // The agent is gone: drop its backlog and announce it once.
      lateSummaries.forget(agentId);
      backlog.delete(agentId);
      stuckTurns.onEvent(full);
      broadcast({ type: 'event', event: event0 });
      telegram?.onEvent(event0);
      return;
    }
    // Late events of a removed agent (a killed process exiting) would recreate its backlog forever.
    // Hook markers for a just-killed session (recentlyRemoved) still go out, but are never stored.
    const agent = agents.get(agentId);
    if (!agent) {
      if (kind === 'hook') broadcast({ type: 'event', event: event0 });
      return;
    }
    // An ACP agent's thread (thread-log.js): replayed rows carry no time (it is not known), a replay of a past already
    // in its log is not shown again, and every thread event is written to the log as it happens.
    let event = withThreadFileLinks(event0, agent);
    if (agent instanceof HermesAgent) {
      const file = threadLogFile(THREAD_LOG_DIR, agentId);
      if (kind === 'thread') {
        threadSeeded.delete(agentId);
        try { const kept = startNewLog(file, Date.now(), agent.stretches); if (kept) hub.log(`[${agents.get(agentId)?.name}] thread log kept as ${path.basename(kept)}`); } catch (e) { hub.log(`thread log: ${e.message}`); }
      }
      const step = threadLogStep(event, threadSeeded.has(agentId));
      if (step.drop) return;
      event = step.event;
      if (step.write) {
        try {
          appendToLog(file, step.line || event);
          if (step.seeded) threadSeeded.add(agentId);
        } catch (e) {
          if (!threadLogFailed.has(agentId)) { threadLogFailed.add(agentId); hub.log(`[${agents.get(agentId)?.name}] thread log not written: ${e.message}`); }
        }
      }
    }
    // A new thread (newThread): a page that loads later sees only the new one.
    if (kind === 'thread') backlog.set(agentId, []);
    if (kind !== 'text.delta') {
      let list = backlog.get(agentId);
      if (!list) backlog.set(agentId, (list = []));
      list.push(event);
      if (list.length > BACKLOG) list.splice(0, list.length - BACKLOG);
    }
    broadcast({ type: 'event', event });
    if (!payload.threadOnly) telegram?.onEvent(event);
    agentHours.onEvent(full, agents.get(agentId));
    stuckTurns.onEvent(full);
    // His log (owner-log.js): what of this concerns him, in one plain line, if anything.
    if (kind === 'turn.end' || kind === 'permission.request') {
      try { const e = entryFromEvent(agentId, agents.get(agentId)?.name, kind, payload); if (e) noteOwner({ ...e, agentId, agentName: agents.get(agentId)?.name }); } catch { /* the log never breaks an event */ }
    }
    if (/^(status|init|meta|model|mode|effort|eyes|speak|voice|chrome|schedule|account|context|exit|thread|permission\.|user\.waiting)/.test(kind)) scheduleSnapshot();
  },
  eyes: (agentId) => captureEyes(agentId),
  /** A line from an agent's runtime (its stream, an ACP update): the stuck-turn watchdog's sign of life. */
  turnActivity: (agentId) => stuckTurns.touch(agentId),
  journal,
  stopping: () => shuttingDown,
  claudeStarts,
  /** False for an object a move replaced, or a dismissed agent's: it starts nothing and sends nothing. */
  isCurrent: (agent) => agents.get(agent.id) === agent,
  // What runs under an agent's process, and stopping it after that process ended (agent.js endBuild stop).
  treeUnder,
  stopTree: (tree) => stopTree(tree, { log: (m) => hub.log(m) }),
  restoreSessionHeld: (id) => restoring.has(id) || restoredSessionHolds.has(id),
  /** Live Pi agents sharing the same normalized endpoint baseUrl (for shared -kvu KV-pool coordination). */
  piPeers: (baseUrl) => {
    const key = poolKeyFor(baseUrl);
    if (!key) return [];
    return [...agents.values()].filter((a) => a instanceof HermesAgent && a.runtime === 'pi' && poolKeyFor(a.endpoint) === key);
  },
  /** Where a Pi agent's talks are kept (pi-session.js), so its session opens again at the next start. */
  piSessions: (agentId) => piSessionsOf(PI_SESSION_DIR, agentId),
  fenceFor: (a) => fenceFor(fencesFileFor(ROSTER_FILE), a),
  /**
   * A Pi agent whose session could not be opened again: the newest part of its thread, for its first message. No model
   * is asked and little goes along: Glimmer reads some 500 tokens a second. null: there is no thread. What still waits in
   * the journal is left out, it goes in by itself. What it did on another app before it moved here is its thread too, but
   * nothing from before a new thread somebody put it on (newThread).
   */
  threadAccount: async (agent, why) => {
    const file = threadLogFile(THREAD_LOG_DIR, agent.id);
    if (!logHasEvents(file)) return null;
    const stores = threadStores({ current: { runtime: agent.runtime, sessionId: agent.sessionId, file }, stretches: sinceFresh(agent.stretches, agent.freshSince) });
    const clean = secretScrubber(knownSecrets());
    const queued = new Set(journal.queuedFor(agent.id).map((e) => e.uuid).filter(Boolean));
    const read = await readThread({ stores, agentId: agent.id, want: ACCOUNT_TOKENS * 8, wantOwner: ACCOUNT_TOKENS * 2, maxBytes: 16 * 1024 * 1024, clean, skip: queued });
    const { kept, whole } = chooseThread(withDroppedJobs(withDrops(read.entries, agent.droppedJobs)), ACCOUNT_TOKENS, clean);
    if (!kept.length) return null;
    hub.log(`[${agent.name}] ${why}: its next message takes ${kept.length} rows of its thread along`);
    return clean(restartNote({ name: agent.name, why, thread: renderThread(kept), files: [...new Set(stores.map((s) => s.file))].slice(0, 3), all: whole && read.complete }));
  },
  /** Schedules (schedule.js): when an agent wakes next, how often it woke today, and a look when it turned idle. */
  nextWake: (agent) => scheduler.nextWakeOf(agent),
  wakesToday: (agent) => scheduler.countToday(agent),
  scheduleCheck: (agent) => { try { scheduler.check(agent); } catch (e) { hub.log(`[${agent.name}] schedule check failed: ${e.message}`); } },
  /** Claude accounts (accounts.js). The token only ever goes into a child's environment (accountEnv). */
  chooseAccount: (agent) => accounts.choose(accountAsk(agent)) || accountComingBackFirst(agent.accountModel),
  accountEnv: (id) => accounts.envFor(id),
  /** An account's own Claude folder (a full login), for which plugins it has (worldtools.js). */
  accountConfigDir: (id) => accounts.configDirOf(id),
  isFullLogin: (id) => accounts.isFullLogin(id),
  /** The owner's main permission settings, for an agent on an account's own Claude folder (accounts.js). */
  inheritedSettingsArgs: () => inheritedSettingsArgs(),
  /** The owner's main permission settings for an account's own Claude folder (merged into the session's one --settings, agent.js). */
  inheritedSettings: () => inheritedPermissions()?.settings || null,
  accountLabel: (id) => accountLabel(id),
  noteAccount: (id, account) => accounts.noteAccount(id, account),
  recordRateLimit: (id, info) => accounts.record(id, info),
  // A login that is not signed in (agent.js, after a turn): skipped by choose() until a retry turn works (accounts.js).
  accountSignedOut: (id, text) => accounts.markSignedOut(id, text),
  accountSignedIn: (id) => accounts.signedIn(id),
  allAccountsOut: (a) => accounts.allExhausted(now(), a.accountModel),
  modelWait: (a, until) => !accounts.allExhausted(now(), null) && until
    ? `No login can run ${a.accountModel} right now. Claude can try again at ${clockOf(until, now())}. Another runtime can take over sooner.` : null,
  // Antigravity's usage limits (agy-quota.js): the fallback is on unless he turns it off (agyFallback, OASIS_AGY_FALLBACK).
  agyFallbackOn: () => !/^(0|off|false|no)$/i.test(setting('agyFallback')),
  // Any other app whose plan refused a turn (plan-move.js): it is out for everybody, and this agent moves on.
  onPlanHold: (agent, refusal) => { appsOut.mark(agent.runtime, refusal, now()); setTimeout(planTick, 0).unref?.(); },
  appWorked: (runtime) => appsOut.worked(runtime, now()),
  onAgyHold: () => { setTimeout(planTick, 0).unref?.(); },
  // While a restart he asked for waits: hold what would start a new turn, unless it is his (drainHolds in sendNow).
  drainHolds: (_agent, opts = {}) => holdsForRestart(idleRestart && !idleRestart.stuck, opts.from),
  /** Whether this account can still take turns (not out): an agent with helpers running stays on it (agent.js). */
  accountUsable: (id, agent) => Boolean(id) && accounts.available(now(), agent.accountModel).some((a) => a.id === id || accounts.sameQuota(a.id).includes(id)),
  /** The work running under an agent's claude now (procs.js workHelpers, a fresh process list; [] off Windows). */
  helpersOf: async (pid) => { const list = await listOnce(); return list ? workHelpers(list, pid).map(helperText) : []; },
  /** One Telegram line to the owner, from the engine itself (an account move that had to stop an agent's work). */
  tellOwner: (text) => { try { telegram?.say(text); } catch { /* the thread and the page say it */ } },
  /** The owner wrote to an agent that waits for an account: ask the accounts now rather than trust their reset times. */
  checkAccountsNow: () => { void checkOutAccounts({ asked: true }).catch((e) => hub.log(`accounts: check failed: ${e.message}`)); },
  firstAccountReset: (a) => accounts.firstReset(now(), a.accountModel),
  /** When an account is back from being out (ms), or null. */
  accountBackAt: (id, a) => accounts.isExhausted(id, now(), a.accountModel) ? accounts.backAt(id, a.accountModel) : null,
  now: () => now(),
  onLimit: (agent, limit) => failover(agent, limit),
  onHelperLimit: (id, limit) => accounts.exhaust(id, limit),
  /** The internet (network.js). */
  isOffline: () => network.offline,
  offlineSince: () => network.offlineSince,
  offlineReason: () => network.reason,
  lineHolds: (agent) => lineHolds(agent, network.reason),
  heardLine: (api) => { if (network.heard(api)) lineOpens(); },
  lineProven: () => { if (network.proven()) lineOpens(); },
  checkNetworkNow: () => { void network.askedNow().then((r) => { if (r?.changed === 'up') void backOnline(r.offlineFor); }).catch(() => {}); },
  onNetworkFailure: (agent, failure) => onNetworkFailure(agent, failure),
  onOtherNetworkFailure: (agent, text) => onOtherNetworkFailure(agent, text),
  /** The who-you-are note for an agent and what it was made from (agent.js sends it when due). */
  character: (agent) => characterFor(agent),
  /** A widening an agent's own code wants to apply (its always-allow card's Allow): only after the owner confirms. */
  requestWidening: ({ what, lines, apply, key }) => (strictOn() ? confirmations.request({ what, lines, apply, key }) : (apply(), { via: 'none' })),
  /** What a Claude villager knows by itself and another runtime is never told: who else is here, how to write to them, the village's notes. */
  village: (agent) => villageFor(agent),
  /** Online Worlds travel: route an agent's travel request to the installed Oasis tab where the owner asked. */
  onlineTravel: (agentId, req) => onlineTravel.request({ agentId, ...(req || {}) }),
  /** The tools an agent on another machine gets at its world gate (gate-tools.js). */
  gateTools: (agent) => remoteGateTools(agent, {
    agents: () => [...agents.values()].filter((a) => a.kind === 'owned').map((a) => ({ id: a.id, name: a.name })),
    // Sent as this agent's own secret proves it: an agent's message, never the owner's (origin.js).
    send: (toId, text) => commands.send({ agentId: toId, text }, null, { via: 'http', agentSecret: agent.secret }),
    card: () => characterFor(agent)?.note || '',
    look: async () => usablePictures(await captureViews(agent.id, 'around')),
  }),
  /** What its start note tells it to do, allowed in its spawn (start-rules.js; Anorak 6 Dec: the class, not one card per gate). */
  startRules: (agent) => { const key = cardKey(agent); return startAllowRules({ cardFile: key ? characters.fileFor(key) : '', todayFile: oasisTodayFile() || '', questionsDir: QUESTIONS_DIR, sayScript: SAY_SCRIPT, viewsDir: VIEW_DIR }); },
  /** Where this engine listens: agents get it as OASIS_ENGINE_URL. */
  url: `http://${HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST}:${PORT}`,
  persist() {
    saveAgents();
    persistWatched();
  },
  log(...a) {
    console.log(new Date().toISOString().slice(11, 19), ...a);
  },
};

/** Every value the engine knows to be secret: its own key-like variables, its token, the accounts' and stored keys, and what agents and senders sign with. */
function knownSecrets() {
  const fileToken = (() => { try { return fs.readFileSync(tokenFile(), 'utf8').trim(); } catch { return ''; } })();
  // ...and what agents get that the engine itself does not hold in its env (Merge Goat's HOLD on d08eabd5): each
  // account's login token (CLAUDE_CODE_OAUTH_TOKEN in an agent's env) and every key stored for Any model.
  return new Set([...envSecretValues(process.env), requiredToken(), fileToken, ...accounts.all().map((x) => x.token), ...modelKeyValues(), ...[...agents.values()].map((x) => x.secret), ...readSenders().map((x) => x.secret)]);
}

/** The context, in tokens, an agent will have on the app it moves to, where that is known to be small; else null (a full-size one). */
async function smallContextOf(runtime, { endpoint = null, hermesHome = null } = {}) {
  if (runtime === 'pi') {
    const local = isLocalEndpoint(endpoint?.baseUrl);
    const pair = local && endpoint.keyName ? modelPairFor(endpoint.keyName) : null;
    const probed = local && !endpoint.contextWindow ? await probeLlamaServerContext({ baseUrl: endpoint.baseUrl, apiKey: pair && pair.baseUrl === endpoint.baseUrl ? pair.key : null }).catch(() => null) : null;
    const c = resolvePiContextConfig({ endpoint, probed, envPoolTokens: process.env.OASIS_PI_SHARED_POOL_TOKENS, agentsOnPool: hub.piPeers(endpoint?.baseUrl).length + 1 }); // it comes on top of those there
    return local && c.source === 'default' ? 32_000 : c.contextWindow; // a local server that does not say: small, to be safe
  }
  if (runtime === 'hermes') {
    const home = resolveHermesHome(hermesHome);
    try {
      const text = home.ok ? fs.readFileSync(path.join(home.path, 'config.yaml'), 'utf8') : '';
      const said = parseContextInt(/^[ \t]+context_length:[ \t]*['"]?(\d+)/m.exec(text)?.[1]);
      return said || (isLocalEndpoint(hermesModel(text).baseUrl) ? 64_000 : null); // Hermes starts no model below 64K
    } catch { return null; }
  }
  return null;
}

/** Who sent a command, for the log's 'asked by': an agent's or sender's secret, his page's socket, else the owner here. */
function whoAsks(ws, ctx) {
  return ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : (ws?.oasisPage ? { kind: 'owner', via: 'page' } : { kind: 'owner', via: 'oasis' });
}
/**
 * The answer to a message for an agent that reads messages only when its turn ends (Codex, Gemini, Grok, Pi, Hermes;
 * inbox.js): since when its turn runs and how many messages wait, so the sender knows (say.mjs prints it). The count
 * only, never what the others wrote.
 */
function withBusy(a, r) {
  // midTurn: it came while a turn ran, so it waits (a message to an idle agent starts its turn at once and waits for nothing).
  if (!r || typeof r !== 'object' || r.parked || !r.midTurn || typeof a.inboxView !== 'function') return r;
  const v = a.inboxView();
  return v.inTurnSince ? { ...r, inTurnSince: v.inTurnSince, waiting: v.items.length } : r;
}
/**
 * A locked agent (Anorak 2 Dec 10:23): its mode, Chrome switch and allowed tools change only from the owner's page (or
 * the engine itself). Anyone else is refused with a plain line, and the refusal is logged.
 */
function lockGuard(a, ws, ctx, what) {
  if (!a?.locked) return;
  const o = whoAsks(ws, ctx);
  if (o.kind === 'owner') return;
  hub.log(`[${a.name}] locked: refused a change of its ${what} (asked by ${originWords(o)})`);
  throw new Error(`${a.name} is locked: its ${what} changes only from the owner's Oasis page`);
}
function ownedAgents() { return [...agents.values()].filter((a) => a.kind === 'owned'); }
/**
 * The saved list: `ready` once everybody in it is back. Before that it is not written at all: a save, a stop or a crash in
 * between would leave only those who were back already (Hacker, 26 Dec). `broken`: the file could not be used (roster.js
 * readRoster); it stays as it was found until there is an agent to save, and for good when no copy could be made.
 */
const savedList = { ready: false, broken: null };
function saveAgents({ now = false } = {}) {
  if (!savedList.ready) return;
  const owned = ownedAgents();
  if (savedList.broken && (!owned.length || !savedList.broken.aside)) return;
  savedList.broken = null;
  (now ? saveRosterNow : saveRoster)(ROSTER_FILE, owned.map((a) => a.rosterEntry()));
}
/** build: the villager's running build (builds.js); buildOf: a hidden observer mirroring that build, read-only. */
function snapshots() { return [...agents.values()].map((a) => withBridge({ ...a.snapshot(), ...(a.build ? { build: a.build } : {}), ...(a.builds?.length ? { builds: a.builds } : {}), ...(a.buildOf ? { buildOf: a.buildOf } : {}), ...(a.watch ? { watch: a.watch } : {}), ...(comesOf(a) ? { comes: true } : {}), ...(a.kind === 'owned' ? { asks: confirmations.asksOf(a.id) } : {}) })); }
/** A watched session whose mod is checking in can be talked to: what you say goes through the bridge (bridge.js). */
function withBridge(s) {
  if (s.kind === 'owned' || !isBridged(s.sessionId)) return s;
  return { ...s, bridged: true, readOnly: false };
}
function broadcast(obj) {
  const s = JSON.stringify(obj);
  for (const ws of clients) if (ws.readyState === 1) ws.send(s);
}
/** The names nothing else may take (origin.js): the village's agents, and the owner's own names (setting ownerNames). */
function refreshKnownNames() {
  setKnownNames({ agents: [...agents.values()].map((a) => a.name).filter(Boolean), owner: setting('ownerNames').split(',').map((x) => x.trim()).filter(Boolean) });
}
/** The key of a move the engine makes for a used-up plan (plan-move.js): a symbol, so no message from outside can carry it. */
const PLAN_MOVE = Symbol('plan move');
/** A booked move at its time: { person, promised }. A symbol, so nothing that comes in from outside can carry it. */
const BOOKED = Symbol('booked move');
/** A summon the owner said Yes to (Strict on). */
const SAID_YES = Symbol('said yes');
const runtimeLabel = (r) => (r === 'claude' ? 'Claude' : ACP_RUNTIMES[r]?.label || r);

function scheduleSnapshot() {
  refreshKnownNames();
  clearTimeout(snapshotTimer);
  snapshotTimer = setTimeout(() => broadcast({ type: 'agents', agents: snapshots() }), 60);
}
/** New agents: announce them before their first events so clients can place them. */
function addAgent(a) {
  agents.set(a.id, a);
  clearTimeout(snapshotTimer);
  broadcast({ type: 'agents', agents: snapshots() });
}

// ------------------------------------------------------------------ eyes
// A picture from an agent's own avatar, taken by an Oasis page (VillageEyes.tsx renders the scene once from the
// desk and answers over this socket). Pages that can do it say so with the `canSee` command. The first picture
// wins; no page, no picture, or EYES_MS without an answer resolves null and the message goes out as text.
const EYES_MS = Number(process.env.OASIS_EYES_MS || 1500);
const EYES_MAX = 1024 * 1024; // base64 chars; an 800x450 jpeg is about 100 KB
const eyesWaiting = new Map(); // requestId -> {done, left}
function captureEyes(agentId) {
  const pages = [...clients].filter((ws) => ws.readyState === 1 && ws.canSee);
  if (!pages.length) return Promise.resolve(null);
  return new Promise((resolve) => {
    const requestId = randomUUID();
    const done = (picture) => { clearTimeout(timer); eyesWaiting.delete(requestId); resolve(picture); };
    const timer = setTimeout(() => done(null), EYES_MS);
    eyesWaiting.set(requestId, { done, left: pages.length });
    const ask = JSON.stringify({ type: 'eyes.request', requestId, agentId });
    for (const ws of pages) ws.send(ask);
  });
}

const stage = createStage({ pages: () => [...clients], agents: () => agents.values(), log: (...a) => hub.log(...a) });
const onlineTravel = createOnlineTravel({
  pages: () => [...clients],
  log: (...a) => hub.log(...a),
  verifyTab: (ws) => {
    if (isInstalledPageOrigin(ws.pageOrigin)) return true;
    hub.log(`online travel: a tab at ${JSON.stringify(ws.pageOrigin)} is not this Oasis's own page, so it gets none`);
    return false;
  },
});

// ------------------------------------------------------------------ characters
/** "Orion. You are a tall …" from the card's avatar and the description of that avatar, when there is one. */
function lookLine(avatar, avatarName) {
  if (!avatar && !avatarName) return '';
  const name = avatarName || String(avatar).split('/').pop().replace(/\.vrm$/i, '');
  const description = looks.get(avatar);
  return description ? `the avatar "${name}". ${description}` : `the avatar "${name}"`;
}

function refreshLook(sessionId) {
  const card = characters.read(sessionId);
  if (card.fields.avatar) characters.setFacts(sessionId, { look: lookLine(card.fields.avatar, null) });
}

/**
 * The key of an agent's card and hours: the session it was first known by, kept across a new thread (newThread), else
 * its session (every agent that never started a new thread). null before it has a session.
 */
function cardKey(agent) { return agent?.identity || agent?.sessionId || null; }

/** The card of an agent (made on first use, with its name) -> { note, stamp, card }; null without a session. */
/**
 * One line for every agent, every runtime (Anorak 3 Dec 11:38, the owner: is every new agent told who else is here, how
 * to talk to them and where the Oasis stands?): where to read it, never the page itself (the note is re-read each turn).
 */
const oasisTodayLine = (kept = false) => todayLine(oasisTodayFile(), { kept });

function characterFor(agent) {
  const key = cardKey(agent);
  if (!key || !characters.fileFor(key)) return null;
  const card = characters.setFacts(key, { name: agent.name || undefined });
  // On another machine: no file, script or memory folder of this PC exists for it.
  if (agent.remote) return { note: remoteCharacterNote(card), stamp: cardStamp(card), card };
  const mode = threadFileMode(agent, ACP_RUNTIMES);
  const showFiles = mode === 'shell' ? 'shell' : mode === 'native';
  // A kept agent's card offers only what its list allows (characterNote `allows`; Anorak 8 Dec).
  const rules = agent.allowedOnly === true ? (typeof agent.judgedRules === 'function' ? agent.judgedRules() : agent.allowRules) || null : undefined;
  const allows = rules === undefined ? null : {
    command: (command) => allowedByRules(rules, 'Bash', { command }, agent.cwd),
    write: (file_path) => allowedByRules(rules, 'Write', { file_path }, agent.cwd),
    tool: (name) => allowedByRules(rules, name, {}, agent.cwd),
  };
  const runtime = agent.runtime || 'claude';
  const browserMcp = agent.allowedOnly === true ? '' : detectBrowserMcp(runtime);
  const harness = {
    runtime,
    ...(runtime === 'hermes' && agent.hermesHome ? { hermesHome: agent.hermesHome } : {}),
    ...(runtime === 'pi' && agent.endpoint?.baseUrl ? { endpointUrl: agent.endpoint.baseUrl } : {}),
    ...(browserMcp ? { browserMcp } : {}),
  };
  return { note: characterNote(card, { file: card.file, tools: ME_SCRIPT, showFiles, allows, harness, dropTool: asksNothing(agent.permissionMode, runtime) ? dropTool() : '', inbox: agent instanceof HermesAgent && !agent.remote, memory: [agent.cwd ? memoryNote(memoryDirFor(agent.cwd), ME_SCRIPT, { kept: agent.allowedOnly === true }) : '', oasisTodayLine(agent.allowedOnly === true)].filter(Boolean).join(' ') }), stamp: cardStamp(card, harness), card };
}

/**
 * The village, for an agent that is not Claude Code (Anorak, 28 Nov: a Codex villager knew nothing of who else is here,
 * how to write to them, Merge Goat or the wrapper; he had to tell VR visionary by hand). Sent with the card, at each
 * start.
 */
function villageFor(agent) {
  const others = [...agents.values()].filter((a) => a.id !== agent.id && a.kind === 'owned').slice(0, 40).map((a) => {
    let role = '';
    try { role = cardKey(a) && characters.fileFor(cardKey(a)) ? characters.read(cardKey(a)).fields.role || '' : ''; } catch { role = ''; }
    if (role.length > 70) role = `${role.slice(0, 69)}…`;
    const runtime = a.runtime && a.runtime !== 'claude' ? a.runtime : '';
    const about = [role, runtime].filter(Boolean).join(', ');
    return about ? `${a.name} (${about})` : a.name;
  });
  const lines = [
    "[Oasis village: you are one of the owner's agents in his village; each is its own session he walks up to and talks to.",
    others.length ? `Here now: ${others.join('; ')}.` : 'No other agents are here now.',
    agent.remote ? remoteSayLine() : sayLine(SAY_SCRIPT),
  ];
  // The folder's memory is not here: since the owner's yes of 2 Dec 06:44 ("they will need to be part of the exocortex")
  // every villager gets it in its card (characterFor -> memory.js memoryNote), and an ACP agent that takes extra folders
  // gets the memory folder as one (hermes.js extraFoldersFor). This note stays about the village itself.
  return { note: `${lines.join(' ')}]` };
}

/** An agent by id, session id or name (exact, else the one name that starts with it). */
function findAgent(ref) {
  if (typeof ref !== 'string' || !ref.trim()) return null;
  const list = [...agents.values()];
  return list.find((a) => a.id === ref) || list.find((a) => a.sessionId && a.sessionId === ref) || list.find((a) => a.identity && a.identity === ref) || resolveStageAgent(ref, list);
}

/** Watched sessions that were told who they are in this run: session id -> the card's stamp then. */
const bridgeTold = new Map();

// Pictures on request (scripts/me.mjs look | around): an Oasis page renders them (VillageEyes.tsx) and answers over
// the socket, like eyes. Kept as files, because an agent reads a picture from a path.
const VIEW_MS = Number(process.env.OASIS_VIEW_MS || 5000);
const VIEW_DIR = path.join(os.tmpdir(), 'oasis-agent-engine-views');
const viewsWaiting = new Map(); // requestId -> {done, left}
function captureViews(agentId, view) {
  const pages = [...clients].filter((ws) => ws.readyState === 1 && ws.canSee);
  if (!pages.length) return Promise.resolve(null);
  return new Promise((resolve) => {
    const requestId = randomUUID();
    const done = (pictures) => { clearTimeout(timer); viewsWaiting.delete(requestId); resolve(pictures); };
    const timer = setTimeout(() => done(null), VIEW_MS);
    viewsWaiting.set(requestId, { done, left: pages.length });
    const ask = JSON.stringify({ type: 'view.request', requestId, agentId, view });
    for (const ws of pages) ws.send(ask);
  });
}

/** A page's pictures that are what they say, small enough, at most six. */
function usablePictures(pictures) {
  return (pictures || []).filter((p) => p && typeof p.data === 'string' && p.data.length <= EYES_MAX && /^image\/(jpeg|png|webp)$/.test(p.mediaType || '')).slice(0, 6);
}

function saveViews(agent, view, pictures) {
  fs.mkdirSync(VIEW_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  return pictures.map((p, i) => {
    const ext = p.mediaType === 'image/png' ? '.png' : p.mediaType === 'image/webp' ? '.webp' : '.jpg';
    const label = String(p.label || `${i + 1}`).replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const file = path.join(VIEW_DIR, `${agent.id}-${view}-${label}-${stamp}${ext}`);
    fs.writeFileSync(file, Buffer.from(p.data, 'base64'));
    return { path: file.replace(/\\/g, '/'), label: p.label || null, note: p.note || null };
  });
}

// ------------------------------------------------------------------ accounts: failover
function accountLabel(id) {
  if (!id) return null;
  const alias = accounts.aliasOf(id);
  if (alias) return accounts.get(alias)?.label || alias;
  const a = accounts.get(id);
  if (!a) return id;
  return a.id === CLI && a.plan ? `CLI login (${a.plan})` : a.label;
}

/**
 * What choose() needs to know of an agent (accounts.js): its pin, its account, Chrome, how long since its last turn
 * (its prompt cache), its last move, and how many other agents are active on each account (a turn in the last hour).
 */
function accountAsk(agent) {
  const t = now();
  const loads = {};
  for (const other of ownedAgents()) {
    if (other === agent || !other.accountId || !other.proc) continue;
    const last = other.lastTurnAt || other.lastOutcome?.at || 0;
    const active = other.turnOpenAt || (last && t - last < CACHE_COLD_MS);
    if (!active) continue;
    const id = accounts.aliasOf(other.accountId) || other.accountId;
    loads[id] = (loads[id] || 0) + 1;
  }
  const busy = Boolean(agent.turnOpenAt);
  // Its last turn: this run's, else the one the roster kept from before an engine restart.
  const last = agent.lastTurnAt || agent.lastOutcome?.at || 0;
  // While a compaction is asked and not finished it stays where its cache is (agent.js compactAccount).
  return { model: agent.accountModel, pin: agent.compactAccount?.() || agent.accountPin, current: agent.accountId, chrome: agent.chrome, idleMs: busy ? 0 : last ? t - last : Infinity, movedAt: agent.accountMovedAt || 0, loads };
}

/** Per account, the week used against the week gone and the dry date at the last 6 h's rate (accounts.js paceLine). */
function paceLines() {
  const t = now();
  const lines = accounts.view(t).accounts.filter((a) => !a.sameAs).map((a) => paceLine(accountLabel(a.id), a.pace, t));
  // auto spends the account that resets first; when that would leave the next one dry before its own reset, say so.
  const warn = accounts.spendWarning(t);
  return warn ? [...lines, warn] : lines;
}

/** Every account is out: start a process on the one that comes back first (a start spends nothing). */
function accountComingBackFirst(model) {
  const list = accounts.all().filter((a) => !accounts.aliasOf(a.id)).sort((a, b) => accounts.backAt(a.id, model) - accounts.backAt(b.id, model));
  return list[0] ? { id: list[0].id, label: list[0].label } : null;
}

let accountsTimer = null;
function accountsChanged() {
  clearTimeout(accountsTimer);
  accountsTimer = setTimeout(() => { broadcast({ type: 'accounts', ...accounts.view() }); scheduleSnapshot(); }, 200);
}

let outageTold = false;
/**
 * Retry this agent on a login that takes its model, or keep its carry-on note for accountsTick.
 * Only a login-wide refusal moves idle neighbours or announces a village outage.
 */
function failover(agent, limit) {
  const from = agent.accountId;
  const modelOnly = limit.kind === MODEL_LIMIT;
  if (from) accounts.exhaust(from, { ...limit, model: agent.accountModel });
  if (hub.allAccountsOut(agent)) {
    agent.park(hub.firstAccountReset(agent), true);
    if (accounts.allExhausted(now(), null)) { tellOutage(); return; }
  } else {
    const why = modelOnly ? `${agent.accountModel} is unavailable on ${accountLabel(from)}` : `${accountLabel(from)} is out of usage`;
    agent.oweCarryOn(LIMIT_RESUME_TEXT); // before the restart: a move made meanwhile takes it along
    agent.sendChain = agent.sendChain
      .then(async () => {
        await agent.inTurn(() => agent.switchAccount(why));
        await agent.flushLeftovers({ resume: true, resumeText: LIMIT_RESUME_TEXT });
      })
      .catch((e) => hub.log(`[${agent.name}] failover failed: ${e.message}`));
  }
  if (modelOnly) return;
  for (const other of ownedAgents()) {
    if (other === agent || !(other.proc || other.resting) || !other.isIdle() || !accounts.sameQuota(from || '').includes(other.accountId)) continue;
    // Without a new process each: 32 of them started at once on 24 Dec, and the line stalled. The next message starts it.
    other.sendChain = other.sendChain.then(() => other.restElsewhere(`${accountLabel(from)} is out of usage`)).catch((e) => hub.log(`[${other.name}] move failed: ${e.message}`));
  }
}

// ─── processes left behind or running away (procs.js; Windows) ───────────────────────────────────────
// OASIS_PROC_WATCH=0 turns it off; OASIS_ORPHAN_MATCH=<regex> limits stopping to matching command lines (tests).
/** For /health and the Restart button: what runs under each agent (as last sampled), by the agent's name. */
function helpersByName() {
  const view = procWatch?.helpersView?.() || {};
  const out = {};
  for (const a of ownedAgents()) {
    const subs = (a.norm?.openSubagents?.() || []).map((d) => `subagent "${String(d).slice(0, 60)}"`);
    // Mid-turn is work in flight; waiting on the owner's card is not (it waits on him, not on itself).
    const turn = a.turnRunning && !(a.permissions?.size) ? ['in the middle of a turn'] : [];
    const all = [...turn, ...subs, ...(view[a.id] || [])];
    if (all.length) out[a.name] = all;
  }
  return out;
}

/**
 * Restart when everyone is idle (Anorak, 29 Nov, from the owner's upgrade: "does it restart the page server and the
 * engine… in which sequence?"): asked from the Restart dialog or the Version card, the engine restarts itself through
 * the supervisor at the first check (every 15 s) where nothing is in flight (helpersByName is empty), and tells him
 * after (Telegram, the restart line). Asked again: still one; cancel: false.
 */
const ENGINE_COMMIT = (() => { try { return spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: ROOT, encoding: 'utf8', windowsHide: true }).stdout.trim() || null; } catch { return null; } })();
const IDLE_RESTART_FILE = process.env.OASIS_IDLE_RESTART_FILE || path.join(ROOT, 'data', 'engine-idle-restart.local.json');
const RESTART_LOG = process.env.OASIS_RESTART_LOG || path.join(ROOT, 'logs', 'engine-restarts.log');
const IDLE_WAIT_LOG_MS = Number(process.env.OASIS_IDLE_WAIT_LOG_MS || IDLE_WAIT_LOG_INTERVAL_MS);
const IDLE_CHECK_MS = Number(process.env.OASIS_IDLE_CHECK_MS || 15_000);
let idleRestart = null; // { askedAt, askedBy, lastWaitLogAt, timer }
// A helper program of an agent that is not in a turn (a watcher it left running: Perf's VR watcher, 6 Dec 14:27, held
// his restart for ever) holds the wait only this long; after it, the restart goes ahead and says what it stopped.
const HELPER_GRACE_MS = Number(process.env.OASIS_RESTART_HELPER_GRACE_MS || 15 * 60_000);
/** What still holds a waiting restart (restart-wait.js). */
function idleRestartBlockers(now = Date.now()) {
  return restartBlockers(helpersByName(), idleRestart ? now - idleRestart.askedAt : 0, HELPER_GRACE_MS);
}
/** Held messages go out now (the wait was cancelled, or the restart did not happen). */
function releaseHeld() {
  for (const a of ownedAgents()) {
    if (!a.drainHeld) continue;
    a.drainHeld = false;
    a.sendChain = a.sendChain.then(() => a.flushLeftovers()).catch((e) => hub.log(`[${a.name}] held messages: ${e.message}`));
  }
}
function idleRestartView() {
  if (!idleRestart) return null;
  const waitingFor = idleRestartBlockers();
  const line = Object.keys(waitingFor).length ? `waiting for: ${waitingWords(waitingFor)}` : idleRestart.stuck ? `held up: ${idleRestart.stuck}` : 'restarting now';
  return { askedAt: idleRestart.askedAt, waitingFor, line, holding: !idleRestart.stuck, helperGraceMin: Math.round(HELPER_GRACE_MS / 60_000) };
}
/** Nothing blocks, but the restart cannot go ahead (no supervisor, the folder not ready, the supervisor refusing): the
 * held messages go out and no more are held until it can (Merge Goat's LOW on 86280654); the line says why. */
function maybeLogIdleWait(state, holders, nowMs = Date.now()) {
  if (!shouldLogIdleWait(state, nowMs, IDLE_WAIT_LOG_MS)) return;
  state.lastWaitLogAt = nowMs;
  appendRestartLog(RESTART_LOG, formatWaitingLine({ at: nowMs, askedAt: state.askedAt, askedBy: state.askedBy, holders }));
}
function idleRestartStuck(why) {
  if (!idleRestart) return;
  if (!idleRestart.stuck) { releaseHeld(); idleRestart.stuckAt = Date.now(); }
  idleRestart.stuck = why;
  maybeLogIdleWait(idleRestart, `held up: ${why}`);
}
async function idleRestartCheck() {
  if (!idleRestart || shuttingDown) return;
  // Stuck for 5 min: try again (hold new turns until the running ones end, then look at the reason again).
  if (idleRestart.stuck && Date.now() - (idleRestart.stuckAt || 0) > 5 * 60_000) idleRestart.stuck = null;
  const blockers = idleRestartBlockers();
  if (Object.keys(blockers).length) {
    maybeLogIdleWait(idleRestart, waitingWords(blockers));
    return; // still work in flight: the next check
  }
  // Helpers it no longer waits for (past the grace): named, since the restart stops them.
  const stopped = helpersByName();
  if (Object.keys(stopped).length) {
    const line = `🔄 The engine restart waited ${Math.round((Date.now() - idleRestart.askedAt) / 60_000)} min; it goes ahead and stops these helper programs: ${waitingWords(stopped)}.`;
    hub.log(line);
    try { telegram?.say(line); } catch { /* the log says it */ }
  }
  // The supervisor restarts the engine on 4530: a spare engine (another port) must never ask it, unless a test names
  // a supervisor of its own (OASIS_SUPERVISOR_FILE).
  if (PORT !== 4530 && !process.env.OASIS_SUPERVISOR_FILE) { hub.log('idle restart: a spare engine never restarts the real one'); clearInterval(idleRestart.timer); idleRestart = null; releaseHeld(); return; }
  let sup = null;
  try { sup = JSON.parse(fs.readFileSync(process.env.OASIS_SUPERVISOR_FILE || path.join(ROOT, 'data', 'oasis-supervisor.local.json'), 'utf8')); } catch { /* none */ }
  if (!sup?.port || !sup?.key) { if (!idleRestart.stuck) hub.log('idle restart: no supervisor to restart me; asked again when there is one'); idleRestartStuck('no supervisor runs to restart the engine (start the Oasis from its desktop icon)'); return; }
  // The belt (Anorak 3 Dec 11:31): never restart into a folder with unfinished engine work, an engine commit Merge Goat
  // hasn't read, or an entry file that does not link (scripts/engine-ready.mjs, in a child process). It waits, says why
  // once per reason (Telegram and the log), and goes ahead by itself at the first check after the folder is clean.
  const ready = (() => {
    try {
      const r = spawnSync(process.execPath, [path.join(HERE, '..', 'scripts', 'engine-ready.mjs'), '--root', ROOT], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
      return JSON.parse(String(r.stdout || '').trim().split('\n').pop() || '{}');
    } catch (e) { return { ok: false, why: `the folder check did not run (${e.message})` }; }
  })();
  if (!ready.ok) {
    const why = ready.why || 'the engine folder is not ready';
    if (idleRestart.toldWhy !== why) {
      idleRestart.toldWhy = why;
      const line = `🔄 The engine restart you asked for waits: ${why}. It goes ahead by itself once that is settled.`;
      hub.log(line);
      try { telegram?.say(line); } catch { /* the log says it */ }
    }
    idleRestartStuck(why);
    return;
  }
  const asked = idleRestart;
  clearInterval(asked.timer);
  idleRestart = null;
  try { fs.writeFileSync(IDLE_RESTART_FILE, JSON.stringify({ askedAt: asked.askedAt, at: Date.now() })); } catch { /* the line just says less */ }
  hub.log('idle restart: nothing in flight, asking the supervisor to restart the engine');
  try {
    const r = await fetch(`http://127.0.0.1:${sup.port}/restart`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-oasis-key': sup.key }, body: JSON.stringify({ service: 'engine', askedAt: asked.askedAt, askedBy: asked.askedBy }), signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`supervisor answered ${r.status}`);
  } catch (e) {
    hub.log(`idle restart: the supervisor did not take it (${e.message}); asking again`);
    try { fs.rmSync(IDLE_RESTART_FILE, { force: true }); } catch { /* fine */ }
    idleRestart = { askedAt: asked.askedAt, askedBy: asked.askedBy, lastWaitLogAt: asked.lastWaitLogAt, timer: setInterval(() => { void idleRestartCheck(); }, IDLE_CHECK_MS) };
    idleRestartStuck(`the supervisor did not take it (${e.message})`);
  }
}
/** After a restart it asked for: one line to the owner, once. */
function idleRestartDone() {
  let done = null;
  try { done = JSON.parse(fs.readFileSync(IDLE_RESTART_FILE, 'utf8')); fs.rmSync(IDLE_RESTART_FILE, { force: true }); } catch { return; }
  const hhmm = (t) => new Date(t).toTimeString().slice(0, 5);
  const line = `🔄 The agent engine restarted at ${hhmm(done.at || Date.now())}, when no agent was working (you asked at ${hhmm(done.askedAt)}). The new engine is running; an agent that was waiting on your answer asks you again.`;
  hub.log(line);
  try { telegram?.say(line); } catch { /* the restart line on the page says it */ }
}
const procWatch = process.env.OASIS_PROC_WATCH === '0' ? null : new ProcWatch({
  agents: () => ownedAgents().filter((a) => a.proc?.pid).map((a) => ({ id: a.id, name: a.name, pid: a.proc.pid })),
  log: (...a) => console.log(new Date().toISOString().slice(11, 19), ...a),
  match: process.env.OASIS_ORPHAN_MATCH ? new RegExp(process.env.OASIS_ORPHAN_MATCH, 'i') : null,
  // The helpers seen under agents, kept across a restart (keys only); one file per port, so a test engine never
  // mixes its record with the owner's engine.
  seenFile: process.env.OASIS_PROC_SEEN_FILE || path.join(ROOT, 'data', `agent-engine.proc-seen.${PORT}.local.json`),
  onRunaway: (agentId, info) => {
    const a = agents.get(agentId);
    if (!a) return;
    const pct = Math.round(info.cores * 100);
    const span = RUNAWAY_WINDOW_MS >= 60_000 ? `${Math.round(RUNAWAY_WINDOW_MS / 60_000)} min` : `${Math.round(RUNAWAY_WINDOW_MS / 1000)} s`;
    const cmd = (info.cmd || '').replace(/[\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100);
    a.emit('notice', { subtype: 'process', text: `${info.name} (pid ${info.pid}) under this agent has held ${pct}% of a core for ${span}${cmd ? `: ${cmd}` : ''}. If it is not meant to run, it can be stopped.` });
    a.processNote = processNote({ name: info.name, pid: info.pid, cmd, pct, span, canStop: typeof a.mayRun !== 'function' || a.mayRun(`taskkill /PID ${info.pid} /F`) });
  },
});
procWatch?.start();
setTimeout(() => { runtimesView().catch(() => {}); }, 5000).unref(); // the Summon circle asks soon after a start: have the answer ready (reading the CLIs takes seconds)

// ─── the Oasis services, as the supervisor sees them (scripts/oasis-supervisor.mjs) ────────────────────────────────
// The page's lights and Settings box used to ask the dev page server's /api/oasis/services, which waits behind whatever
// the busy dev server is compiling (9 to 21 s on 24 Nov; the owner: "'checking...' for 20+ secs... I kinda wanna see
// them under 1s"). The supervisor answers its /status from memory in a millisecond, so the engine reads it every
// SERVICES_EVERY_MS and passes it on over the socket every page already has: in hello, and as { type: 'services' }
// when it changed. No supervisor (the old two-window launcher): null, and the page asks its own route as before.
const SUPERVISOR_STATUS = process.env.OASIS_SUPERVISOR_STATUS || `http://127.0.0.1:${Number(process.env.OASIS_SUPERVISOR_PORT || 4531)}/status`;
const SERVICES_EVERY_MS = Number(process.env.OASIS_SERVICES_EVERY_MS || 10_000);
let servicesView = null;
let servicesKey = '';
async function readServices() {
  let next = null;
  try {
    const r = await fetch(SUPERVISOR_STATUS, { signal: AbortSignal.timeout(2000) });
    const body = await r.json();
    if (Array.isArray(body?.services)) next = { supervisor: true, services: body.services, at: Date.now() };
  } catch { next = null; }
  // The figures that change every minute (memory) are passed on, but only a change of state or advice is news.
  const key = JSON.stringify(next ? next.services.map((s) => [s.name, s.state, s.since, s.startedAt, s.restarts, s.tired, s.managed]) : null);
  servicesView = next;
  if (key !== servicesKey) { servicesKey = key; broadcast({ type: 'services', view: servicesView }); }
  return servicesView;
}
void readServices();
setInterval(() => { void readServices(); }, SERVICES_EVERY_MS).unref();

// ─── test installs left behind, and the disk (scratch.js) ─────────────────────────────────────────────
// The real engine (4530) sweeps; another only with OASIS_SCRATCH_SWEEP=1 (and 0 turns it off). The disk check always runs.
// The built-in scratch root is marked once (scratch.js ensureDefaultMarker); only the real engine does it.
if (PORT === 4530) ensureDefaultMarker();
const scratch = new ScratchKeeper({
  log: (...a) => console.log(new Date().toISOString().slice(11, 19), ...a),
  say: (line) => telegram?.say(line),
  // A swept test install's agent hears where it went (the scratch folder is the agent's name, lowercase, dashes).
  notify: (folder, line) => {
    const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const a = [...agents.values()].find((x) => slug(x.name) === folder);
    if (a?.kind === 'owned') void Promise.resolve(commands.send({ agentId: a.id, text: line, source: 'scratch sweep' })).catch(() => {});
  },
});
scratch.checkDisk();
setInterval(() => scratch.checkDisk(), 10 * 60_000).unref();
// Warm compaction (warm-compact.js; Anorak 8 Dec): once a minute, an agent switched on, idle about 50 minutes with a
// context over 200k, is asked to bring its handover file up to date, then compacted while its cache is still warm.
/** What decideMove needs to know about a move of this agent to that app, read now. */
/** Read anew each time: its entry may have come after its last start. */
const fencedIn = (a) => staysInFence(hub.fenceFor(a), a);
function moveInput(a, to, { ran, plan = null }) {
  const hermesHome = () => resolveHermesHome(plan?.hermesHome || null).path;
  return {
    agent: a, to, label: runtimeLabel(to), ran, plan, strict: strictOn(), ownerRule: ownerRule(), fenced: fencedIn(a),
    fit: (m) => runtimeModeFor(to, m), wont: () => wontAsk(to, { cwd: a.cwd, hermesHome: to === 'hermes' ? hermesHome() : null }),
  };
}
// Booked runtime moves (booked-move.js): every 5 s, an agent at a pause with a booking moves, unless bookingDecision says
// wait (its session is still being restored after a restart, a message is queued, a subagent or a helper program still runs: a
// helper only for HELPER_GRACE_MS, then the move goes ahead and the thread names what it stopped) or drop (its mode changed
// since he booked). The booking is cleared before the move, so one that fails is reported once and not tried again;
// changeRuntime checks everything again at that moment.
async function runBooked(a, { takeOver = false } = {}) {
  const b = a.bookedMove;
  const first = b.asker === 'person';
  // The helper clock belongs to this booking and this pause: a new turn (it ends later) or a new booking starts it again
  // (Merge Goat: a helper started by a later turn must get its own grace, not the one of an earlier pause).
  const clock = `${b.at}:${a.turnEndedAt || 0}`;
  if (a.bookedHelpersKey !== clock) { a.bookedHelpersKey = clock; a.bookedHelpersSince = null; a.bookedLookAt = 0; }
  if (a.moveNowBooking !== b && Date.now() < (a.bookedLookAt || 0)) return; // it waited for helpers: look again every 30 s, the listing is a PowerShell over every process
  const helpers = typeof a.helpers === 'function' ? await a.helpers().catch(() => []) : [];
  if (agents.get(a.id) !== a || (a.switchingNow && !takeOver) || a.bookedMove !== b || !a.isIdle({ takeOver: first || takeOver })) return;
  if (hub.stopping() || a.drainHeld || (takeOver && a.stopHeld)) return;
  a.bookedHelpersSince = helpers.length ? (a.bookedHelpersSince || Date.now()) : null;
  const label = runtimeLabel(b.runtime);
  // A refill or an ACP exit can clear the hold during hand-over. The journal still goes along.
  const held = first || takeOver || a.agyHeld || a.planHeld || a.parked || a.offline || a.notOpened;
  const explicit = first && a.moveNowBooking === b;
  const d = bookingDecision({ booking: b, mode: a.permissionMode || null, helpers: explicit ? [] : helpers, helpersFor: a.bookedHelpersSince ? Date.now() - a.bookedHelpersSince : 0, graceMs: HELPER_GRACE_MS, restoring: hub.restoreSessionHeld(a.id), queued: held ? 0 : journal.queuedFor(a.id).length });
  const waiting = d.do === 'wait' && helpers.length && first ? b : null;
  if (waiting !== a.waitingForHelper) {
    a.waitingForHelper = waiting;
    scheduleSnapshot();
  }
  if (d.do === 'wait') {
    // A subagent holds with no time limit: every 30 s. Helper programs: not sooner than their grace ends, not later than 30 s.
    const left = helpers.some((h) => String(h).startsWith('subagent ')) ? 30_000 : HELPER_GRACE_MS - (a.bookedHelpersSince ? Date.now() - a.bookedHelpersSince : 0);
    if (helpers.length) a.bookedLookAt = Date.now() + Math.min(30_000, Math.max(1000, left));
    return;
  }
  // Not one he booked himself: it waits for room in the pace of Claude starts, and looks again in 5 s.
  const places = d.do === 'drop' || b.asker === 'person' ? () => {} : moveStarts(a, b.runtime);
  if (!places) return;
  a.bookedMove = null;
  a.bookedHelpersSince = null;
  if (takeOver && b.runtime === (a.runtime || 'claude')) {
    // The owner chose to stay while an automatic transfer was stopping.
    a.persist();
    scheduleSnapshot();
    return;
  }
  if (d.do === 'drop') {
    hub.emit(a.id, 'notice', { subtype: 'move-booked', text: failedLine(label, d.why) });
    hub.log(`[${a.name}] booked move to ${b.runtime} dropped: ${d.why}`);
    a.persist();
    scheduleSnapshot();
    return;
  }
  if (explicit && helpers.length) {
    hub.emit(a.id, 'notice', { subtype: 'move-booked', text: 'Move now requested while helpers were still running.' });
  }
  if (d.stopped.length) {
    const lost = `${a.name} moved to ${label} after its helpers kept running ${HELPER_GRACE_MS >= 60_000 ? `${Math.round(HELPER_GRACE_MS / 60_000)} min` : `${Math.round(HELPER_GRACE_MS / 1000)} s`} past its turn; these were still running and stopped: ${d.stopped.join(', ')}`;
    hub.emit(a.id, 'notice', { subtype: 'move-booked', text: lost });
    hub.log(`[${a.name}] ${lost}`);
  }
  try {
    if (takeOver) a.switchingNow = false; // no await before the replacement takes the same agent
    await commands.changeRuntime({ agentId: a.id, runtime: b.runtime, model: b.model, effort: b.effort, endpoint: b.endpoint, mode: b.mode, sessionId: b.sessionId, book: true, askedBy: b.by, [BOOKED]: { person: b.asker === 'person', promised: b.promised || null, takeOver: first || takeOver } }, null, undefined);
  } catch (e) {
    hub.emit(a.id, 'notice', { subtype: 'move-booked', text: failedLine(label, e.message) });
    hub.log(`[${a.name}] booked move to ${b.runtime} failed: ${e.message}`);
    a.persist();
    scheduleSnapshot();
  } finally { places(); }
}
// ─── a plan that ran out: the agent carries on in another app (plan-move.js; the owner, 23 Dec) ──────────────
// No Claude login left for its model, or any other app's plan used up, with work waiting: it moves to
// the app his setting names, its messages go with it (changeRuntime), and it goes back when that plan has refilled. Its
// mode keeps what he gave it. Nothing to move to: it waits, as before, with the reason in its thread.
const PLAN_MOVE_FILE = path.join(path.dirname(ROSTER_FILE), 'agent-engine.plan-move.local.json');
/** Only in the owner's village: moves by themselves keep the rule from before (move-mode.js). Read at every move. */
const ownerRule = () => keepsOwnerRule(path.join(path.dirname(ROSTER_FILE), OWNER_RULE_FILE));
const NEW_AGENT_FILE = path.join(path.dirname(ROSTER_FILE), 'agent-engine.new-agent.local.json');
const APPS_OUT_FILE = path.join(path.dirname(ROSTER_FILE), 'agent-engine.apps-out.local.json');
const appsOut = new AppsOut({ file: APPS_OUT_FILE, now: () => now() });
const planStuck = new Map(); // agent id -> when it last could not move (said once per outage, tried again every 5 minutes)
const planMoves = new Map(); // agent id -> times of its own moves in the last hour
const homeTried = new Map(); // agent id -> when going back last failed
const modelFits = (app, model) => modelFitsHarness(app, model, runtimesCached()?.[app]?.models);

/** What holds it, when that is worth a move and something waits: { until } (null: a balance, which has no refill). */
function planHold(a) {
  if (a.kind !== 'owned') return null;
  if (!(a instanceof HermesAgent)) {
    // The same test that parked this agent: every login may be out for its model alone.
    if (!a.parked || !hub.allAccountsOut(a) || !(a.parked.resume || journal.queuedFor(a.id).length)) return null;
    return { until: hub.firstAccountReset(a) ?? now() + 60 * 60_000 };
  }
  // The Oasis moved it to an app that did not take it in: on to the next one, or back (planClosed). With the line down
  // that says nothing about the app: it opens again when the line is back (lineBroke). After his Stop it stays.
  if (a.notOpened) return a.planHome && !a.stopHeld && !lineHolds(a, network.reason, { wake: true }) && journal.queuedFor(a.id).length ? { until: a.planHome.until, closed: a.notOpened } : null;
  if (a.agyHeld > Date.now() && a.queue.length && hub.agyFallbackOn()) return { until: a.agyHeld, agyHome: a.agyHomeHold };
  if (!a.planHeld || !a.planExhausted || !a.queue.length) return null;
  return { until: a.planKind === 'balance' ? null : appsOut.out(a.runtime, now()) || a.planHeld };
}
/** Bound to the app or the machine it runs on: changeRuntime would refuse it, or it would lose what it is. */
const staysPut = (a) => Boolean(fencedIn(a) || a.remote || a.locked || a.allowedOnly || a.command || a.building || a.buildProfile || a.buildFor);

/**
 * Does it bill by use? a: an agent, or { runtime } for an app nobody runs on yet. A Claude agent on the API key (its own
 * payer, or the engine's when it is not running), a Pi or Hermes whose model is not local; a Hermes on the ChatGPT
 * subscription is flat (Anorak). A Hermes here reads its config.yaml every time, its model block and its fallback and
 * side-task routes (each must be flat or local); one on another machine is not known, so it counts as billed.
 */
function perTokenOf(a) {
  const runtime = a.runtime || 'claude';
  if (runtime === 'claude') return paysPerToken({ runtime, payer: a.payer || claudePaysView().payer });
  let model = { baseUrl: null, provider: null };
  if (runtime === 'pi') model = { baseUrl: a.endpoint?.baseUrl || null, provider: null };
  else if (runtime === 'hermes' && !a.remote) {
    const home = resolveHermesHome(a.hermesHome);
    try { if (home.ok) model = hermesModel(fs.readFileSync(path.join(home.path, 'config.yaml'), 'utf8')); } catch { /* unknown: per token */ }
    // Names only: a missing file is '', one that cannot be read is null (per token). The engine's own variables
    // reach Hermes only through OASIS_KEEP_ENV (child-env.js), so only those are looked at.
    const text = (f) => { try { return fs.readFileSync(path.join(home.path, f), 'utf8'); } catch (e) { return e?.code === 'ENOENT' ? '' : null; } };
    const kept = [...keptNames(process.env)].filter((k) => HERMES_PAID_KEYS.has(k) && String(process.env[k] || '').trim());
    model.paidKeys = home.ok ? [...hermesPaidKeys(text('.env'), text('auth.json')), ...kept] : ['unreadable'];
  }
  return paysPerToken({ runtime, ...model });
}
/** Codex, Grok and Gemini run on a plan unless a key for them stands in the engine's environment (child-env.js hands it on). */
const APP_KEYS = { codex: ['OPENAI_API_KEY', 'CODEX_API_KEY'], grok: ['XAI_API_KEY'], gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'] };
const billsByUse = (id) => perTokenOf({ runtime: id }) || (APP_KEYS[id] || []).some((k) => String(process.env[k] || '').trim());

/** Until when an app's plan is out (ms), or 0. Gemini's own quota is kept apart (agy-quota.js). */
const appOutUntil = (id) => Math.max(appsOut.out(id, now()), id === 'gemini' ? agyPools.out('gemini') : 0);
/** Until when an agent cannot go home to this app: the step that decides it and the move itself ask here, so they never differ (Hacker, 25 Dec). */
const homeShutUntil = (a, id) => Math.max(appOutUntil(id), appsOut.shutUntil(id, a.id, now()));

/** Every app an agent could move to, with what rules it out. A stand-in program (OASIS_<APP>_BIN) decides its own sign-in. */
async function planApps(agentId = null) {
  const view = (await runtimesView().catch(() => null)) || {};
  const fake = (id) => Boolean(process.env[`OASIS_${id.toUpperCase()}_BIN`]);
  const claudeProblem = fake('claude') ? null : claudeSignInProblem({ installed: !/not found/.test(resolveClaude().how), loggedIn: claudeLoggedInNow(), accounts: accounts.tokens.length });
  const usable = accounts.available(now(), null).map((acc) => accounts.state[acc.id]?.windows);
  const claudeOut = !usable.length;
  const shut = (id) => { const why = appsOut.shutFor(id, agentId, now()); return why && `it did not open (${why})`; };
  const app = (id, problem, signedIn, left = null, outUntil = appOutUntil(id)) => ({ label: runtimeLabel(id), problem: (fake(id) ? null : problem) || shut(id), signedIn: fake(id) || signedIn, left, outUntil, perToken: billsByUse(id) });
  return {
    claude: { ...app('claude', claudeProblem, true, claudeLeft(usable, now()), 0), problem: claudeProblem || (claudeOut ? 'every account is out of its limit' : null) },
    codex: app('codex', view.codex?.ready === true ? null : 'not set up and signed in on this computer', true, readCodexLeft(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'))),
    gemini: app('gemini', view.gemini?.found ? null : 'not installed on this computer', null),
    grok: app('grok', !view.grok?.found ? 'not installed on this computer' : view.grok.loggedIn === false ? 'not signed in on this computer' : null, view.grok?.loggedIn === true ? true : null),
    hermes: app('hermes', view.hermes?.found && view.hermes.home ? null : 'not set up on this computer', null),
  };
}

/**
 * Tries each app of the setting in turn. still: whether it can still move now; wanted: the
 * same without "is it moving", asked again once the summary is written. -> { moved: app } | { why } | null (it no
 * longer has to). The first home stays its home when the next app runs out too.
 */
async function movePlanAgent(a, hold, { setting, still, wanted }) {
  const asked = setting;
  const from = a.runtime || 'claude';
  const { targets, why } = planTargets({ setting, from, apps: await planApps(a.id), now: now() });
  const recent = (planMoves.get(a.id) || []).filter((t) => Date.now() - t < 3600_000);
  if (targets.length && recent.length >= MAX_MOVES_PER_HOUR) return { why: [`it already moved ${recent.length} times in the last hour`] };
  // The mode it gets there: bypass only when it really ran in bypass, else the app's asking mode (move-mode.js). In the
  // owner's village as he ordered on 25 Dec 00:43: explicit modes go along, and one with no mode of its own takes Gemini's
  // standing bypass unless Strict/locked/allowedOnly. On Gemini that standing bypass is not its own mode: noted apart.
  const homeOf = () => {
    const own = !(from === 'gemini' && a.permissionMode === 'bypassPermissions' && a.beforeStanding);
    return homeNow(a.planHome, a.permissionMode) || (hold.until == null ? null : {
      runtime: from, until: hold.until, ...(from !== 'claude' && a.model ? { model: a.model } : {}), ...(from !== 'claude' && a.effort ? { effort: a.effort } : {}),
      ...(own && a.permissionMode ? { mode: a.permissionMode } : {}), ...(own ? {} : { standing: { mode: a.beforeStanding.mode || null } }), ...(a.hermesHome ? { hermesHome: a.hermesHome } : {}), ...(a.endpoint ? { endpoint: a.endpoint } : {}),
    });
  };
  const same = () => { const is = readPlanMove(PLAN_MOVE_FILE); return is.mode === asked.mode && is.app === asked.app && is.model === asked.model; };
  for (const to of targets) {
    if (!still() || !same()) return null;
    // The app may have refused the hand-over summary a moment ago: then the next one, not a move that is refused too.
    const stillWanted = () => {
      const until = appOutUntil(to);
      if (until && wanted()) throw new Error(`out of usage until ${clockOf(until, now())}`);
      return wanted();
    };
    const home = homeOf(); // read at every try: he may have changed something while the last one waited
    if (home && home.runtime === to) { // its own app can take it after all: back as it was, not a new move
      if (await planGoHome(a)) return { moved: to };
      why.push(`${runtimeLabel(to)}: it could not go back yet`);
      continue;
    }
    // Marked while an app before it was tried: no summary is written for it.
    const outNow = appOutUntil(to);
    if (outNow) { why.push(`${runtimeLabel(to)}: out of usage until ${clockOf(outNow, now())}`); continue; }
    try {
      const pick = setting.mode === 'app' && setting.model ? { model: setting.model } : to === 'claude' ? claudeModelFor(a) : {};
      const r = await commands.changeRuntime({ agentId: a.id, runtime: to, ...pick, askedBy: `the Oasis (${runtimeLabel(from)}${hold.closed ? ' did not open' : "'s plan ran out"})`, [PLAN_MOVE]: { home, away: true, keepMode: true, allowed: same, wanted: stillWanted } }, null, undefined);
      planMoves.set(a.id, [...recent, Date.now()]);
      planStuck.delete(a.id);
      const asks = asksLine({ to: runtimeLabel(to), app: to, mode: r.data?.permissionMode || null });
      hub.emit(a.id, 'notice', { subtype: 'move-booked', text: movedLine({ asks, from: runtimeLabel(from), to: runtimeLabel(to), home: home && runtimeLabel(home.runtime), until: home?.until, closed: hold.closed?.why, now: now() }) });
      hub.log(`[${a.name}] ${from}${hold.closed ? ` did not open (${hold.closed.why})` : "'s plan ran out"}: moved to ${to}`);
      return { moved: to };
    } catch (e) { why.push(`${runtimeLabel(to)}: ${e.message}`); }
  }
  return { why };
}

/** Back where it came from, with the mode it had there unless he changed its mode since. -> true when it went. */
async function planGoHome(a, { closed = null } = {}) {
  const home = homeNow(a.planHome, a.permissionMode);
  const from = a.runtime || 'claude';
  if (home.runtime === from) { a.planHome = null; a.persist(); return false; }
  // Its own app may refuse the hand-over summary a moment before the move: then it stays where it works (Merge Goat 5784).
  // Away from an app that did not open it goes home in any case, and waits there.
  const homeOut = () => {
    if (closed) return null;
    if (home.runtime === 'claude') return accounts.allExhausted(now(), a.keptClaude?.creditFamily || a.keptClaude?.model) ? 'out of usage again' : null;
    const until = homeShutUntil(a, home.runtime);
    return until ? `${appOutUntil(home.runtime) ? 'out of usage' : 'closed'} until ${clockOf(until, now())}` : null;
  };
  if (homeOut()) return false;
  const mode = home.changed ? { keepMode: true } : { back: true, mode: home.mode || null, standing: home.standing || null };
  // It never ran in the closed app, so on Claude it goes on in the session it left, with its whole thread.
  // Not when somebody has that session open elsewhere now: two writers on one thread (Hacker, 25 Dec); then a fresh one.
  let left = closed && home.runtime === 'claude' && a.cameFrom?.runtime === 'claude' ? a.cameFrom.sessionId : null;
  if (left) {
    const elsewhere = ownedAgents().some((x) => x !== a && x.sessionId === left) || (await holders.strangers(left, { sure: true }).catch(() => [true])).length > 0;
    if (elsewhere) { hub.log(`[${a.name}] its old Claude session is open elsewhere: it goes on in a new one`); left = null; }
  }
  if (agents.get(a.id) !== a || a.stopHeld || a.bookedMove || a.switchingNow || hub.stopping?.()) return false;
  try {
    await commands.changeRuntime({ agentId: a.id, runtime: home.runtime, ...(left ? { sessionId: left } : {}), model: home.model, effort: home.effort, endpoint: home.endpoint, askedBy: `the Oasis (${closed ? `${runtimeLabel(from)} did not open` : `${runtimeLabel(home.runtime)} has usage again`})`, [PLAN_MOVE]: { ...mode, hermesHome: home.hermesHome, wanted: () => { const out = homeOut(); if (out) throw new Error(out); return true; } } }, null, undefined);
    homeTried.delete(a.id);
    hub.emit(a.id, 'notice', { subtype: 'move-booked', text: backLine({ home: runtimeLabel(home.runtime), from: runtimeLabel(from), closed }) });
    return true;
  } catch (e) {
    if (a.stopHeld || a.bookedMove || agents.get(a.id) !== a) return false;
    if (!homeTried.has(a.id)) hub.emit(a.id, 'notice', { subtype: 'move-booked', text: `It could not go back to ${runtimeLabel(home.runtime)} (${e.message}): it carries on here and tries again.` });
    homeTried.set(a.id, Date.now());
    hub.log(`[${a.name}] could not go back to ${home.runtime} yet: ${e.message}`);
    return false;
  }
}

/** The app it was moved to did not take it in: on to the next app the setting allows, else back home, where it waits. */
async function planClosed(a, hold, { setting, still }) {
  const from = a.runtime || 'claude';
  if (!appsOut.shutFor(from, a.id, now())) hub.log(`[${a.name}] ${from} did not open (${hold.closed.why}): no agent is moved there for a while`);
  appsOut.shut(from, hold.closed.why, { agentId: hold.closed.own ? a.id : null, now: now() });
  const r = setting.mode === 'wait' ? null : await movePlanAgent(a, hold, { setting, still, wanted: () => Boolean(planHold(a)) });
  if (r?.moved || !still()) return;
  if (!(await planGoHome(a, { closed: hold.closed.why }))) planStuck.set(a.id, Date.now());
}

/**
 * Was the line gone while its app opened? Then that says nothing about the app: it opens again, and the app is closed for
 * nobody (Merge Goat, 25 Dec: a drop closed three working apps for everybody for an hour). Looked at once per opening,
 * since a drop can be minutes old before the engine's own check sees it.
 */
async function lineBroke(a, closed) {
  if (!closed.looked) {
    const r = await network.checkNow();
    if (r.changed === 'up') void backOnline(r.offlineFor);
    closed.looked = true;
  }
  const was = network.lastBreak;
  if (lineHolds(a, network.reason, { wake: true }) || (was && was.to >= closed.since && lineHolds(a, was.reason || 'offline', { wake: true }))) closed.line = true;
  return Boolean(closed.line);
}

async function planStep(a) {
  if (a.movingOff || a.movingNow || a.switchingNow || a.bookedMove || a.settingUp || !a.isIdle()) return;
  const hold = planHold(a);
  if (!hold) planStuck.delete(a.id);
  const home = a.planHome;
  const goHome = home && !fencedIn(a) && !a.stopHeld && Date.now() - (homeTried.get(a.id) || 0) > 10 * 60_000
    && returnDue(home, { now: now(), outUntil: homeShutUntil(a, home.runtime), claudeBack: !accounts.allExhausted(now(), a.keptClaude?.creditFamily || a.keptClaude?.model) });
  if (!goHome && hold?.closed) {
    a.movingOff = true;
    let line;
    try { line = await lineBroke(a, hold.closed); } finally { a.movingOff = false; }
    if (a.notOpened !== hold.closed || !planHold(a)) { // he wrote, moved or stopped it meanwhile, or the line is down now
      if (line && a.notOpened === hold.closed && !hold.closed.said) { hold.closed.said = true; hub.emit(a.id, 'notice', { subtype: 'network', text: `There was no internet while ${runtimeLabel(a.runtime)} opened: it tries again when the line is back.` }); }
      return;
    }
    if (line) { hub.log(`[${a.name}] the line was gone while ${a.runtime} opened: it opens again`); a.sendChain = a.sendChain.then(() => a.reopen()).catch((e) => hub.log(`[${a.name}] opening ${a.runtime} again failed: ${e.message}`)); return; }
  }
  if (!goHome && !hold) return;
  const setting = readPlanMove(PLAN_MOVE_FILE);
  if (!goHome && (staysPut(a) || (setting.mode === 'wait' && !hold.closed))) {
    // Cross-app moves are off. Antigravity can still use its own Gemini quota.
    if (hold.agyHome) a.agyStayHere();
    return;
  }
  if (!goHome && !hold.agyHome && Date.now() - (planStuck.get(a.id) || 0) < 5 * 60_000) return;
  const places = moveStarts(a, goHome ? home.runtime : (a.runtime || 'claude') === 'claude' ? 'elsewhere' : 'claude'); // no room among the Claude starts now: the next tick tries again
  if (!places) return;
  a.movingOff = true;
  try {
    if (goHome) { await planGoHome(a, { closed: a.notOpened?.why || null }); return; }
    const still = () => agents.get(a.id) === a && !a.switchingNow && !a.bookedMove && !hub.stopping?.() && a.isIdle() && Boolean(planHold(a));
    if (hold.agyHome) {
      await tryClaudeAccount(a, still);
      if (still() && a.agyHomeHold) a.agyStayHere();
      return;
    }
    if (hold.closed) { await planClosed(a, hold, { setting, still }); return; }
    const r = await movePlanAgent(a, hold, { setting, still, wanted: () => Boolean(planHold(a)) });
    if (!r?.why || !still()) return;
    if (!planStuck.has(a.id)) hub.emit(a.id, 'notice', { subtype: 'move-booked', text: stuckLine({ from: runtimeLabel(a.runtime || 'claude'), why: r.why, until: hold.until, now: now() }) });
    planStuck.set(a.id, Date.now());
  } finally { a.movingOff = false; places(); }
}
function planTick() {
  if (hub.stopping?.() || (idleRestart && !idleRestart.stuck)) return; // a restart he asked for goes first
  for (const a of ownedAgents()) void planStep(a).catch((e) => hub.log(`[${a.name}] move to another app failed: ${e.message}`));
}
setInterval(planTick, Number(process.env.OASIS_PLAN_TICK_MS || 5_000)).unref();

/**
 * The Claude model a move to Claude runs on: the one it had there, else the Claude model it used in Antigravity
 * ('claude-opus-5-5-medium' is Claude Code's claude-opus-5-5 at medium effort), else Sonnet 5.6 (21 Dec).
 */
function claudeModelFor(a, { home = false } = {}) {
  if (home && a.keptClaude?.model) return {};
  const same = a.runtime === 'gemini' ? /^(claude-[a-z]+(?:-\d+)+)-(low|medium|high|xhigh|max)$/i.exec(a.agyOwn()) : null;
  return same ? { model: same[1], effort: same[2] } : a.keptClaude?.model ? {} : { model: 'claude-sonnet-5-6' };
}

// Antigravity's Claude quota ran out. An agent from Claude tries its original account first.
// If that fails, agyStayHere tries Gemini in the same session before the shared fallback list.
async function tryClaudeAccount(a, still) {
  const claude = (await planApps(a.id)).claude;
  if (!still() || !a.agyHomeHold) return;
  let why = claude.problem;
  const setting = readPlanMove(PLAN_MOVE_FILE);
  if (!why && (setting.mode === 'wait' || staysPut(a))) return;
  if (!why && claude.perToken && !(setting.mode === 'app' && setting.app === 'claude')) why = 'it bills by use';
  if (!why && accounts.allExhausted(now(), a.keptClaude?.creditFamily || a.keptClaude?.model)) why = 'no login can run its model';
  if (!why && !ownerRule() && a.planHome?.runtime === 'claude') {
    if (await planGoHome(a)) return;
    why = 'not yet';
  }
  if (!why) try {
    await commands.changeRuntime({ agentId: a.id, runtime: 'claude', ...claudeModelFor(a, { home: true }), askedBy: 'the Oasis (Antigravity usage limit)' }, null, undefined);
    hub.emit(a.id, 'notice', { subtype: 'move-booked', text: "Antigravity's usage limit: moved to Claude, with the messages that were waiting." });
    hub.log(`[${a.name}] moved off Antigravity to claude`);
    return;
  } catch (e) { why = e.message; }
  if (!still()) return;
  hub.emit(a.id, 'notice', { subtype: 'move-booked', text: `It could not go back to its Claude account (${String(why).slice(0, 240)}). Checking Gemini.` });
  hub.log(`[${a.name}] could not go back to its Claude account (${String(why).slice(0, 240)}): it stays on Antigravity`);
}

function releaseMoveQueue(a) {
  // Start the restored queue at a clean turn boundary. Otherwise Claude
  // can count several serial prompts against the same finishing turn.
  if (a.withdrawnForMove && a.turnRunning) return;
  if (!a.recallingForMove) a.withdrawnForMove = false;
  if (agents.get(a.id) !== a || hub.stopping() || a.cuttingForMove || a.recallingForMove || a.switchingNow || a.bookedMove || a.stopHeld || a.drainHeld || a.parked || a.offline) return;
  a.pump?.();
  a.sendChain = a.sendChain.then(async () => {
    await a.untilSetUp?.();
    if (a.proc) await a.flushLeftovers();
  }).catch(e => hub.log(`[${a.name}] waiting messages: ${e.message}`));
}

function checkMove(a) {
  if (agents.get(a.id) !== a || a.kind !== 'owned' || a.drainHeld || a.cuttingForMove || a.recallingForMove || !bookingDue(a) || hub.stopping()) return;
  a.movingNow = true;
  const first = a.bookedMove.asker === 'person';
  runBooked(a).catch(e => hub.log(`[${a.name}] booked move check failed: ${e.message}`)).finally(() => {
    a.movingNow = false;
    if (first && !a.bookedMove) releaseMoveQueue(a);
  });
}
setInterval(() => { for (const a of agents.values()) checkMove(a); }, 5_000).unref();
const WARM_COMPACT_ORIGIN = Object.freeze({ kind: 'sender', name: 'Warm compaction' });
setInterval(() => {
  for (const a of agents.values()) {
    if (a.kind !== 'owned' || typeof a.askCompact !== 'function' || !a.warmCompact) continue;
    try {
      const due = warmCompactDue({ warmCompact: a.warmCompact, idle: a.isIdle(), endedAt: a.turnEndedAt, usedTokens: a.lastContext?.usedTokens, pending: Boolean(a.compactPending || a.compactWatch), doneFor: a.warmCompactFor });
      // Its account is out: the ask itself would move it and write the whole conversation again elsewhere.
      if (!due || (a.accountId && !hub.accountUsable(a.accountId, a))) continue;
      a.warmCompactFor = a.turnEndedAt;
      const today = oasisTodayFile();
      const handover = today ? path.join(path.dirname(today), 'handover', `${handoverSlug(a.name)}.md`) : 'docs/handover/<your name>.md';
      hub.log(`[${a.name}] warm compaction: idle ${Math.round((Date.now() - a.turnEndedAt) / 60_000)} min at ${Math.round((a.lastContext?.usedTokens || 0) / 1000)}k; handover first`);
      void a.askCompact({ keep: 'the decisions, open tasks and where your current work stands', warn: true, warm: true, warnText: warmCompactText(handover), origin: WARM_COMPACT_ORIGIN, from: originFrom(WARM_COMPACT_ORIGIN) }).catch((e) => hub.log(`[${a.name}] warm compaction could not go out: ${e.message}`));
    } catch (e) { hub.log(`[${a.name}] warm compaction check failed: ${e.message}`); }
  }
}, 60_000).unref();
if (process.env.OASIS_SCRATCH_SWEEP === '1' || (PORT === 4530 && process.env.OASIS_SCRATCH_SWEEP !== '0')) {
  const sweep = () => { void scratch.sweep().catch((e) => hub.log(`scratch: sweep failed: ${e.message}`)); };
  setTimeout(sweep, 10 * 60_000).unref();
  setInterval(sweep, 60 * 60_000).unref();
}

// ─── the internet line (network.js) ───────────────────────────────────────────────────────────────
/** Agents carried on at once when the line is back, and the pause between those groups (two dozen must not fire together). */
const NET_RESUME_GROUP = 3;
const NET_RESUME_GAP_MS = Number(process.env.OASIS_NET_RESUME_GAP_MS || 20_000);
/** A turn that dies on the network while the check says the line works: carried on again at most this often. */
const NET_BLIP_RETRIES = 3;
const NET_BLIP_WINDOW_MS = 30 * 60_000;
let netResuming = false;

/**
 * A turn of `agent` died on the network (agent.js afterResult). The engine checks the line, for up to about a
 * minute; until it is sure, nobody is told and nothing is held. Down: the village is offline since that turn, and the
 * agent waits (it is carried on later). Up (a blip): it is carried on now, at most
 * NET_BLIP_RETRIES times in half an hour; after that it stays in error, as before, for the owner to look at.
 */
function onNetworkFailure(agent, failure) {
  const at = now();
  hub.log(`[${agent.name}] the turn died on the network (${failure.text || failure.kind})`);
  if (network.offline) agent.goOffline(network.offlineSince, true, network.reason);
  else agent.netUnsure(at);
  void network.checkNow({ since: at }).then((r) => {
    if (r.changed === 'up' && !agent.offline?.unsure) return backOnline(r.offlineFor);
    if (!r.online) { if (agent.offline && network.offline) agent.goOffline(network.offlineSince, true, network.reason); return; }
    if (!agent.offline) return; // it was moved, or carried on with the others
    agent.netRetries = (agent.netRetries || []).filter((t) => at - t < NET_BLIP_WINDOW_MS);
    if (agent.netRetries.length >= NET_BLIP_RETRIES) {
      agent.offline = null;
      agent.dropCarryOn();
      agent.recomputeStatus();
      hub.log(`[${agent.name}] the network failed it ${NET_BLIP_RETRIES} times in 30 min while the line checks fine: left in error`);
      return;
    }
    agent.netRetries.push(at);
    agent.sendChain = agent.sendChain.then(() => agent.backOnline()).catch((e) => hub.log(`[${agent.name}] carrying on after a network blip failed: ${e.message}`));
  }).catch((e) => hub.log(`network: check failed: ${e.message}`));
}

/**
 * The line is back: the agents that waited go on, NET_RESUME_GROUP at a time with NET_RESUME_GAP_MS between groups
 * (each with the carry-on note if its turn died; held messages go out), held wake-ups go out once (the scheduler), and
 * the owner gets one Telegram line after a break of five minutes or more (network.js breakLine); the log has them all.
 */
async function backOnline(offlineFor) {
  if (netResuming) return;
  netResuming = true;
  try {
    const waiting = ownedAgents().filter((a) => a.offline && !a.offline.unsure);
    const carried = waiting.filter((a) => a.offline.resume).map((a) => a.name);
    const who = carried.length ? `carrying on ${carried.length > 6 ? `${carried.slice(0, 6).join(', ')} and ${carried.length - 6} more` : carried.join(', ')}` : 'no turn had died on it';
    const line = breakLine(offlineFor, who);
    hub.log(`network: ${line.text}${line.tell ? '' : ' (short: only in this log)'}`);
    if (line.tell) try { telegram?.say(line.text); } catch { /* no Telegram: the HUD said it */ }
    for (let i = 0; i < waiting.length; i += NET_RESUME_GROUP) {
      if (network.offline) break; // down again: the rest keep waiting
      const group = waiting.slice(i, i + NET_RESUME_GROUP);
      // One without a process may wait its turn to start: the others do not wait for it.
      await Promise.all(group.map((a) => { a.sendChain = a.sendChain.then(() => a.backOnline()).catch((e) => hub.log(`[${a.name}] carrying on after the outage failed: ${e.message}`)); return a.proc ? a.sendChain : null; }));
      if (i + NET_RESUME_GROUP < waiting.length) await new Promise((r) => setTimeout(r, NET_RESUME_GAP_MS));
    }
    for (const a of ownedAgents()) scheduler.check?.(a);
  } finally {
    netResuming = false;
  }
}

/** An answer came through a line that is held: look again now, and let the others go on. */
function lineOpens() {
  hub.log('network: an answer came through while the line was held');
  void network.checkNow().then((r) => { if (r.changed === 'up') void backOnline(r.offlineFor); }).catch((e) => hub.log(`network: check failed: ${e.message}`));
}

/** A cloud non-Claude agent (Codex/Gemini/Grok) failed on the network: clear blind and check the line (Hacker 2097). */
function onOtherNetworkFailure(agent, text) {
  const at = now();
  hub.log(`[${agent.name}] ${agent.label} turn failed on the network (${String(text || '').slice(0, 200)})`);
  void network.checkNow({ since: at, all: true }).then((r) => { if (r.changed === 'up') return backOnline(r.offlineFor); }).catch((e) => hub.log(`network: check failed: ${e.message}`));
}

/** Held for a while: one waiting agent of each app tries, the one that has waited longest for its turn to try. */
function tryLine() {
  if (!network.trialDue) return;
  // Never trial a LAN endpoint (held on hotel signin so keys/threads stay off a stranger's network; Hacker 2097).
  const waits = ownedAgents().filter((a) => (a instanceof HermesAgent
    ? a.netHeld && a.queue.length && !a.turnRunning && !a.planHeld && a.proc && a.isReady && !a.piCompacting && !a.restartPending && !isLocalEndpoint(a.endpoint?.baseUrl)
    : a.offline && !a.offline.unsure && !a.parked && (a.offline.resume || journal.queuedFor(a.id).length)));
  const firstOf = new Map();
  for (const a of waits.sort((x, y) => (x.lineTriedAt || 0) - (y.lineTriedAt || 0))) if (!firstOf.has(a.runtime || 'claude')) firstOf.set(a.runtime || 'claude', a);
  if (!firstOf.size) return;
  network.trialTaken();
  for (const a of firstOf.values()) {
    a.lineTriedAt = now();
    hub.log(`[${a.name}] the line has been held for a while: it tries once`);
    if (a instanceof HermesAgent) a.tryLine();
    else a.sendChain = a.sendChain.then(() => a.backOnline({ trial: true })).catch((e) => hub.log(`[${a.name}] the trial failed: ${e.message}`));
  }
}

// While offline, the line is checked every minute (OASIS_NETWORK_EVERY_MS for tests); while online, every 5 minutes
// (a name lookup and a HEAD: a few hundred bytes), so an idle village knows too, holds its wake-ups, and /network is
// never more than 5 minutes stale for anything else on this PC that asks.
const NET_ONLINE_EVERY_MS = Number(process.env.OASIS_NETWORK_ONLINE_EVERY_MS || 5 * 60_000);
setInterval(() => {
  if (!network.offline && network.checkedAt && now() - network.checkedAt < NET_ONLINE_EVERY_MS) return;
  void network.checkNow().then((r) => { if (r.changed === 'up') void backOnline(r.offlineFor); else tryLine(); }).catch((e) => hub.log(`network: check failed: ${e.message}`));
}, Number(process.env.OASIS_NETWORK_EVERY_MS || NET_CHECK_EVERY_MS)).unref();

function tellOutage() {
  if (outageTold) return;
  outageTold = true;
  const first = accounts.firstReset();
  const when = first ? new Date(first).toTimeString().slice(0, 5) : 'later';
  const line = `Every Claude account is out of usage. Claude is expected back ${first ? 'at ' : ''}${when}. ${readPlanMove(PLAN_MOVE_FILE).mode === 'wait' ? 'Automatic moves are off.' : 'Agents with work will try another available runtime.'}`;
  hub.log(`accounts: ${line}`);
  try { telegram?.say(line); } catch { /* no Telegram: the HUD says it */ }
}

/**
 * A reset time is a forecast, not a fact: the owner may upgrade the plan or buy extra usage, and then an account takes
 * turns again hours early (19 Nov: Yahoo marked out until 18:00 at 14:37, taking turns again by 15:00, and the village
 * sat still). So while an account is marked out, the engine asks it with one tiny haiku turn (probe.js): every
 * CHECK_EVERY_MS by itself, and at once (at most every CHECK_ASKED_MS) when the owner writes to a waiting agent or
 * presses "check now". A refused check costs nothing; a taken one a few dozen tokens. Taken: the account is back and
 * the waiting agents go on (accountsTick). Refused: it stays out, with the reset that refusal gave.
 */
const CHECK_EVERY_MS = 10 * 60_000;
const CHECK_ASKED_MS = 30_000;
/** An account check is a Claude start too, and what waits may wait for its answer: it goes before the agents in line. */
const checkTurn = async (account) => { return await claudeStarts.turn('account check', { ahead: true }) ? tinyTurn(account) : { ok: false, reason: 'the engine is stopping' }; };
const lastCheck = new Map(); // account id -> when it was last checked (the engine's clock)
let lastAskedCheck = 0;
let checking = null;
function checkOutAccounts({ asked = false } = {}) {
  if (checking) return checking;
  if (asked) {
    if (Date.now() - lastAskedCheck < CHECK_ASKED_MS) return Promise.resolve([]);
    lastAskedCheck = Date.now();
  }
  const due = accounts.outToCheck().filter((a) => asked || now() - (lastCheck.get(a.id) || 0) >= CHECK_EVERY_MS);
  if (!due.length) return Promise.resolve([]);
  checking = Promise.all(due.map(async (a) => {
    lastCheck.set(a.id, now());
    const r = await checkTurn(a.env || a.token);
    const label = accountLabel(a.id);
    if (r.ok && !r.refused) {
      if (r.usage) accounts.record(a.id, r.usage);
      accounts.revive(a.id);
      return { id: a.id, back: true };
    }
    if (r.ok && r.refused) {
      if (r.usage) accounts.record(a.id, r.usage);
      if (r.usage?.resetsAt || r.kind === MODEL_LIMIT) accounts.exhaust(a.id, { model: 'haiku', resetsAt: r.usage?.resetsAt, window: r.usage?.rateLimitType, kind: r.kind });
      hub.log(`accounts: checked ${label}: still out`);
      return { id: a.id, back: false };
    }
    hub.log(`accounts: checked ${label}: no answer (${r.reason})`);
    return { id: a.id, back: false, reason: r.reason };
  }))
    .then(async (out) => { if (out.some((x) => x.back)) await accountsTick(); return out; })
    .finally(() => { checking = null; });
  return checking;
}

/**
 * Every account's own meter, kept true (the owner, 22 Nov: "one usage meter per account"; /health had shown the CLI
 * login at 8% for two days while things outside the engine spent it to 12%). An account's figures come with every turn
 * on it (rate_limit_event, unifiedWindows). When they are older than FRESH_MS and the Oasis is open (a page is
 * connected), one tiny check turn on that account reads them again (haiku, no tools: a few dozen tokens). The CLI's
 * own `/usage` is free but answers only for the CLI's login, not for a token account (tried 22 Nov: no limits listed).
 * Each window keeps when it was read (`at`); a figure that could not be refreshed stays with its age.
 */
const FRESH_MS = Number(process.env.OASIS_ACCOUNTS_FRESH_MS || 15 * 60_000);
const freshTried = new Map(); // account id -> last try (the engine's clock)
let freshening = null;
/**
 * Which accounts have a Chrome to drive (browsers.js; 26 Nov). For every full-login account that may take turns, one
 * tiny check turn every BROWSER_CHECK_EVERY_MS while the Oasis is open and some agent has Chrome on; at once on
 * checkBrowsers. When an account that a Chrome agent runs on has none, the owner gets one Telegram line (a day).
 */
const browsersTold = new Map(); // account id -> the day he was told
let browsersChecking = null;
function checkAllBrowsers({ force = false } = {}) {
  if (browsersChecking) return browsersChecking;
  const chromeAgents = ownedAgents().filter((a) => a.chrome);
  if (!force && (clients.size === 0 || !chromeAgents.length)) return Promise.resolve([]);
  const due = accounts.available(now(), 'haiku').filter((a) => accounts.isFullLogin(a.id));
  if (!due.length) return Promise.resolve([]);
  browsersChecking = Promise.all(due.map(async (a) => {
    if (!await claudeStarts.turn('account check')) return { id: a.id, count: null, reason: 'the engine is stopping' };
    const r = await checkBrowsers(accounts.envFor(a.id));
    const state = r.ok ? { count: r.count, at: now() } : { count: null, reason: r.reason, at: now() };
    accounts.setBrowsers(a.id, state);
    return { id: a.id, ...state };
  })).then((results) => {
    // He is told only when no full login has a Chrome: otherwise the engine moves its Chrome agents to the one that
    // has (accounts.choose) and nothing waits on him (27 Nov: "no Chrome connected" reached his phone for a default).
    if (results.some((x) => (x.count || 0) > 0)) return results;
    const day = new Date(now()).toDateString();
    for (const x of results) {
      const onIt = chromeAgents.filter((g) => g.accountId === x.id || accounts.sameQuota(x.id).includes(g.accountId));
      if (x.count !== 0 || !onIt.length || browsersTold.get(x.id) === day) continue;
      browsersTold.set(x.id, day);
      const line = `🌐 No Claude login on this PC has a Chrome connected, so ${onIt.map((g) => g.name).slice(0, 3).join(', ')}${onIt.length > 3 ? ' and others' : ''} cannot drive the browser. Sign the Claude extension in to ${accountLabel(x.id)} once, in a Chrome profile of its own (the steps are in your list).`;
      hub.log(`browsers: ${line}`);
      try { telegram?.say(line); } catch { /* the accounts card says it */ }
    }
    return results;
  }).finally(() => { browsersChecking = null; });
  return browsersChecking;
}
setTimeout(() => { void checkAllBrowsers().catch((e) => hub.log(`browsers: check failed: ${e.message}`)); }, 60_000).unref();
setInterval(() => { void checkAllBrowsers().catch((e) => hub.log(`browsers: check failed: ${e.message}`)); }, BROWSER_CHECK_EVERY_MS).unref();

function freshenAccounts({ force = false } = {}) {
  if (freshening) return freshening;
  if (!force && clients.size === 0) return Promise.resolve([]);
  const t = now();
  const due = accounts.staleAccounts(FRESH_MS, t).filter((a) => force || t - (freshTried.get(a.id) || 0) >= FRESH_MS);
  if (!due.length) return Promise.resolve([]);
  freshening = Promise.all(due.map(async (a) => {
    freshTried.set(a.id, t);
    const r = await checkTurn(a.env || a.token);
    if (r.usage) accounts.record(a.id, r.usage);
    if (r.ok && r.refused && (r.usage?.resetsAt || r.kind === MODEL_LIMIT)) accounts.exhaust(a.id, { model: 'haiku', resetsAt: r.usage?.resetsAt, window: r.usage?.rateLimitType, kind: r.kind });
    if (!r.usage) hub.log(`accounts: could not read ${accountLabel(a.id)}'s usage (${r.reason || 'no rate_limit_event'})`);
    return { id: a.id, read: Boolean(r.usage) };
  }))
    .finally(() => { freshening = null; });
  return freshening;
}
setInterval(() => { void freshenAccounts().catch((e) => hub.log(`accounts: refreshing usage failed: ${e.message}`)); }, Number(process.env.OASIS_ACCOUNTS_FRESH_EVERY_MS || 5 * 60_000)).unref();

/** The summaries that could not be written at a move (late-summary.js): only with room to spare, after everyone who waits for an account. */
const lateSummaries = new LateSummaries({
  file: (id) => lateFileFor(ROSTER_FILE, id), agents: ownedAgents, now: () => now(), log: (m) => hub.log(m),
  on: () => summaryOn(process.env, SUMMARY_FILE), clean: (t) => secretScrubber(knownSecrets())(t),
  account: () => {
    if (shuttingDown || network.offline || ownedAgents().some((a) => a.parked) || claudeStarts.line.length || claudeStarts.free() < SUMMARY_STARTS) return null;
    const acc = accounts.chooseAmong({ model: summaryModels() });
    return acc && accounts.hasRoom(acc.id) ? accounts.envFor(acc.id) : null;
  },
});
/** Every 15 s, and when the test clock moves: an account is back, so the agents that waited go on. */
async function accountsTick() {
  accounts.expireModels();
  lateSummaries.dropOld();
  if (accounts.allExhausted(now(), null)) return;
  if (outageTold) { outageTold = false; hub.log('accounts: an account is back'); accountsChanged(); }
  for (const a of ownedAgents()) {
    if (!a.parked || hub.allAccountsOut(a)) continue;
    a.sendChain = a.sendChain.then(() => a.unpark()).catch((e) => hub.log(`[${a.name}] resume after the outage failed: ${e.message}`));
  }
  await lateSummaries.tick().catch((e) => hub.log(`late summary: ${e.message}`));
}
setInterval(() => { accounts.reload(); void accountsTick(); void checkOutAccounts().catch((e) => hub.log(`accounts: check failed: ${e.message}`)); }, 15_000).unref();

/** An owned agent by id, session or name, for the schedule commands. */
function scheduleAgent(ref) {
  const a = findAgent(ref);
  if (!a) throw new Error(`unknown agent ${ref ?? ''}`);
  if (a.kind !== 'owned') throw new Error(`${a.name} runs in another window: only agents the Oasis runs can wake up on a schedule`);
  return a;
}

/**
 * Who asked, as a confirmation says it (Merge Goat on 32732178): the dialog or Telegram message must never vouch for
 * itself, so a page-like socket (which a local script can imitate) is 'from an Oasis page connection', not 'the owner'.
 */
function confirmAsker(o) {
  if (o?.kind === 'owner') return o.via === 'page' ? 'from an Oasis page connection' : 'from inside the Oasis';
  return `by ${originWords(o)}`;
}

/** Whoever changes an agent's wake-ups, or a refusal (schedule.js wakeSetterRefusal). null: the engine's own call. */
function wakeSetter(a, ctx) {
  if (!ctx) return null;
  const o = resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() });
  const why = wakeSetterRefusal(o, a);
  if (why) throw new Error(why);
  return o;
}

/** Who asked for a schedule change, as the engine knows it (origin.js), for the log. */
function scheduleAsker(ctx) {
  // No client at all: a call from inside the engine, not the owner (Merge Goat on 441600e8).
  if (!ctx) return 'the engine itself (no sender known)';
  return originWords(resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }));
}

function scheduleView(a) {
  const next = scheduler.nextWakeOf(a);
  return {
    agentId: a.id, name: a.name, schedule: a.schedule, label: describeSchedule(a.schedule),
    appointments: a.appointments.map((x) => ({ ...x, label: appointmentLabel(x) })),
    nextWake: next, wakesToday: scheduler.countToday(a), lastWakeAt: a.wake?.lastAt || null, today: localDate(now()),
  };
}

function newId(prefix) { return `${prefix}-${randomUUID().slice(0, 8)}`; }

/** The longest name rename accepts (names show on tags, cards and Telegram lines). */
const RENAME_MAX = 40;

function getAgent(id, { owned = false } = {}) {
  const a = agents.get(id);
  if (!a) throw new Error(`unknown agent ${id}`);
  if (owned && a.kind !== 'owned') throw new Error(`agent ${id} is read-only (${a.kind})`);
  return a;
}

const outsideInbox = new OutsideInbox({
  dir: path.join(path.dirname(ROSTER_FILE), 'incoming', 'outside-messages'),
  classify: (text) => classifyOutsideText(text, accounts),
  retainedTelegramIds: () => journal.telegramRetainedIds(),
  log: hub.log,
});
const OUTSIDE_NOTICE_ORIGIN = Object.freeze({ kind: 'sender', name: 'the Oasis engine' });

// Each transport supplies the identity metadata separately from the stranger-authored body.
function sendFromOutside(agentId, input, onStored) {
  const entry = outsideEnvelope(input);
  const a = agentId === null ? null : getAgent(agentId);
  const clean = redactSecrets(entry.text, knownSecrets()).text;
  const blocked = a ? jobMessageRefusal(clean, OUTSIDE_ORIGIN) : 'There was no recipient available.';
  return outsideInbox.receive({ ...entry, telegramUpdate: input.telegramUpdate, agent: a?.name || 'Unassigned', clean, blocked }, {
    deliver: (quoted) => deliverMessage(getAgent(agentId), { text: quoted, priority: 'later' }, OUTSIDE_ORIGIN),
    onStored,
    noticeKey: agentId,
    notify: (notice) => a && deliverMessage(getAgent(agentId), { text: notice, priority: 'later' }, OUTSIDE_NOTICE_ORIGIN),
  });
}

function deliverMessage(a, { text, priority, images, source, mission }, origin, ws) {
  { const why = jobMessageRefusal(text, origin); if (why) { hub.log(`[${a.name}] ${why}`); throw new Error(why); } }
  // No secret travels between agents (Anorak 7 Dec 02:32, secrets.js): from anyone but the owner, every value the
  // engine knows to be secret (its own key-like variables, the engine token, every agent's and sender's secret) is
  // replaced before delivery, and the answer tells the sender.
  let redacted = 0;
  // A Mindcraft note carries a mission an agent wrote, so it is read for secrets too.
  if ((origin.kind !== 'owner' || origin.via === 'mindcraft') && typeof text === 'string' && text) {
    const r = redactSecrets(text, knownSecrets());
    if (r.count) { text = r.text; redacted = r.count; hub.log(`[${a.name}] ${r.count} secret value(s) removed from a message by ${originWords(origin)}`); }
  }
  const told = (p) => (redacted ? Promise.resolve(p).then((r) => ({ ...(r && typeof r === 'object' ? r : {}), redacted, redactedLine: redactedLine(redacted) })) : p);
  const hasPictures = Array.isArray(images) && images.length > 0;
  if (a.kind !== 'owned' && hasPictures) {
    throw new Error('pictures cannot go to this session yet: it runs in another window and the Oasis mod only carries text there. Send the text alone, or use Move it here to send pictures');
  }
  // The mission this message is about (the page's mission view, say.mjs --mission, else the sending agent's own): it is
  // what the work it starts is credited to. Only after every refusal above, and only from the owner, a verified agent or
  // a named sender (an unverified post cannot re-point anyone's credit; Merge Goat's HOLD on 9513c0c2). Since 14 Dec a
  // message with no link is Direct work, not the old mission's (mission-credit.js take). Decided now (the sender's
  // mission as it is now), taken when the target takes the message in: a message that waits behind a running turn does
  // not relabel that turn (agent.js takeMessage). A Hermes, Pi or ACP agent has no echo to wait for: at once.
  const credit = a.kind === 'owned' && origin !== OUTSIDE_NOTICE_ORIGIN ? creditIntent(origin, mission, origin.kind === 'agent' ? missionState.get(origin.id) : null) : null;
  // Its answer will be a reply on the sender's mission (mission-credit.js noteAsked).
  if (origin.kind === 'agent' && origin.id && a.kind === 'owned') missionState.noteAsked(origin.id, a.id, typeof mission === 'string' ? mission : null);
  if (credit && a instanceof HermesAgent) missionState.take(a.id, credit);
  // Who it is from, by the channel the engine received it on (origin.js originFrom; Anorak 3 Dec 11:52), never parsed from a name.
  const from = originFrom(origin);
  const ownerTab = origin.kind === 'owner' && origin.via !== 'mindcraft' && ws?.oasisPage && !ws.carriesSecret ? ws : null;
  prioritizeOwnerAgent(a, origin);
  if (a.kind === 'owned' && !(a instanceof HermesAgent)) return told(a.send(text, { priority, images: hasPictures ? takePictures(images) : [], ...(typeof source === 'string' ? { source } : {}), origin, from, ownerTab, ...(credit ? { credit } : {}) }));
  if (a.kind === 'owned') return told(Promise.resolve(a.send(stampText(text || '', origin), { priority, images: hasPictures ? takePictures(images) : [], ...(typeof source === 'string' ? { source } : {}), from, ownerTab })).then((r) => withBusy(a, r)));
  // A watched session: only if it runs the Oasis mod, which submits it there as a prompt of that same session.
  if (!text || !text.trim()) throw new Error('empty message');
  if (!isBridged(a.sessionId)) throw new Error('watching only: this session runs somewhere else without the Oasis plugin; use Move it here to talk to it');
  // A session in another window gets its who-you-are note in the text itself (the mod only carries text): with
  // the first message of this engine run and when its card changed. The thread hides it (normalize.js).
  const you = characterFor(a);
  const tell = you?.note && bridgeTold.get(a.sessionId) !== you.stamp;
  text = stampText(text, origin);
  queueForBridge(a.sessionId, tell ? `${text}

${you.note}` : text);
  if (tell) bridgeTold.set(a.sessionId, you.stamp);
  journal.setBridge(dumpInboxes());
  return { queued: true, viaBridge: true };
}

// ------------------------------------------------------------------ commands
const commands = {
  // Voice typing through ElevenLabs has nothing to warm; Moonshine (chosen, or no ElevenLabs key) loads its model.
  /** Settings > Sound: install the local voice-typing helper now (ears.js startEarsInstall); asked again, its progress. */
  installEars() { return startEarsInstall((m) => hub.log(m)); },
  /** The helper's setup as it stands (read-only: the page's line while it sets itself up, Settings > Sound). */
  earsSetup() { return { ...earsSetupState(), cloudReady: hasLiveScribe() }; },
  /** Settings > Sound > Voice messages: Whisper Turbo picked: install the graphics-card add-on now (once); asked again, its progress. */
  earsGpuAddon({ install }) { return install ? startGpuAddonInstall((m) => hub.log(m)) : gpuAddonState(); },
  /** Cohere Nano for voice messages, local: its add-on's state, or install it (once). */
  earsCohereAddon({ install } = {}) {
    return install ? startCohereAddonInstall((m) => hub.log(m)) : cohereAddonState();
  },
  /** This machine's voice message defaults, which the page shows (and the engine uses) when that browser picked nothing:
   *  local or cloud (scribe.js messageEngineDefault), the local model (ears.js messageModelDefault), and when they were
   *  set (voice-settings.js): a browser whose own pick is older takes them once. */
  voiceDefaults() {
    return { messageEngine: messageEngineDefault(), messageModel: messageModelDefault(), setAt: setting('voiceDefaultsSetAt') || null };
  },
  warmEars({ engine, model } = {}) {
    if (engine === 'elevenlabs' && hasLiveScribe()) return { warming: false, ready: true, model: `elevenlabs ${LIVE_SCRIBE_MODEL}` };
    return warmEars((m) => hub.log(m), model);
  },
  /**
   * He started recording a voice message or note (VoiceMessage.tsx says so, and again every few minutes while he
   * records): when this computer will hear it, its model loads now instead of after he presses send. His page only: it
   * costs memory and a moment of the graphics card.
   */
  warmVoiceMessage({ transcriber, localModel } = {}, ws, ctx) {
    const client = ctx || (ws ? { via: 'ws', browser: Boolean(ws.oasisPage) } : null);
    const o = voiceOrigin({ ctx: client, agents: ownedAgents(), senders: readSenders() });
    if (o.kind !== 'owner') throw new Error(`only his page starts the voice message model, not ${originWords(o)}`);
    if (!messageIsLocal(transcriber)) return { warming: false, ready: false };
    return warmMessageEars({ model: typeof localModel === 'string' ? localModel : null, log: (m) => hub.log(m) });
  },
  /** A second of the recording he is still making, to be heard already (scribe.js earlyVoicePiece). His page only;
   *  nothing is kept from here: the whole recording comes with the message. */
  voicePiece({ take, seq, audio, cancelled, transcriber, localModel } = {}, ws, ctx) {
    const client = ctx || (ws ? { via: 'ws', browser: Boolean(ws.oasisPage) } : null);
    const o = voiceOrigin({ ctx: client, agents: ownedAgents(), senders: readSenders() });
    if (o.kind !== 'owner') throw new Error(`only his page sends pieces of a recording, not ${originWords(o)}`);
    if (!messageIsLocal(transcriber)) return { early: false };
    return earlyVoicePiece({ take, seq, data: audio, cancelled: cancelled === true, model: typeof localModel === 'string' ? localModel : null });
  },
  listAgents: () => snapshots(),
  /** Who the engine takes the caller for, by its secret: the page server asks before it writes a name into a mission. */
  whoAmI: (_args, ws, ctx) => originFrom(whoAsks(ws, ctx)),
  /** The Summon circle: which agents this machine can run (Claude Code, Codex, Hermes, Grok, Gemini), signed in or not, and the line to install what is missing (runtimes.js). */
  // claude.signIn: the sentence a summon would be refused with now (signin.js; the engine's own login read now, and the
  // Oasis's accounts), or null; the Summon circle shows it before he presses (Anorak 4 Dec 22:17).
  async runtimes({ fresh } = {}) {
    const r = await runtimesView({ fresh: Boolean(fresh) });
    if (!r?.claude?.found || process.env.OASIS_CLAUDE_BIN) return r;
    return { ...r, claude: { ...r.claude, signIn: claudeSignInProblem({ loggedIn: claudeLoggedInNow(), accounts: accounts.tokens.length }) } };
  },
  /** One-time setup of a runtime's adapter (Codex: the Oasis's ACP adapter, ~540 MB, into ~/.oasis/runtimes). A Codex summon does it by itself too. */
  setupRuntime({ runtime } = {}) { return setupRuntime(String(runtime || ''), (m) => hub.log(m)); },
  listLive: () => [...readLiveRegistry()].map(([sessionId, r]) => ({ sessionId, ...r })),

  async listSessions({ limit } = {}) {
    const sessions = await listSessions({ limit: limit || 150 });
    const owned = new Map(ownedAgents().map((a) => [a.sessionId, a.id]));
    const observed = new Map([...agents.values()].filter((a) => a.kind === 'observer').map((a) => [a.sessionPath.toLowerCase(), a.id]));
    return sessions.map((s) => ({ ...s, ownedBy: owned.get(s.sessionId) || null, observedBy: observed.get(String(s.path).toLowerCase()) || null }));
  },

  // runtime: 'claude' (default) or 'hermes' (hermes.js: a Hermes Agent over ACP; command / hermesHome say which one and where).
  // remote {host, hermes?, home?, cwd?, worldPort?}: a Hermes on another machine over SSH; its local cwd defaults to the home folder.
  async spawnAgent({ name, cwd, sessionId, model, permissionMode, effort, fork, force, move, createCwd, worldTools, chrome, runtime, command, hermesHome, remote, allowedTools, allowedOnly, allowRules, endpoint, [SAID_YES]: yes } = {}, _ws, ctx) {
    const asked = arguments[0];
    // 'default': his choice in Settings > Agents (newAgentDefault). A summon that names no runtime is Claude, as before;
    // a session is resumed on the runtime it belongs to, never on the default.
    if (runtime === 'default') {
      if (sessionId) throw new Error("a session keeps its own runtime: name it instead of 'default'");
      const std = readNewAgent(NEW_AGENT_FILE);
      runtime = std.runtime;
      if (!model && std.model) model = std.model;
    }
    // Any model (Pi): its endpoint is given at the summon; refused before any agent exists when it can't run here.
    if (runtime === 'pi') {
      if (!endpoint && !command) throw new Error('an Any model agent needs an endpoint: { baseUrl, model, api, keyName? }');
      // A key goes only where its pair was saved: with a key name the address is the saved one, never the caller's.
      if (endpoint) { normalizeEndpoint(endpoint); endpoint = { ...endpoint, ...resolveEndpointAddress(endpoint) }; }
      const rp = runtimesCached()?.pi;
      if (rp && rp.nodeOk === false && !process.env.OASIS_PI_BIN) throw new Error(rp.nodeLine);
    }
    // Another machine is named with its parts, and only a Hermes runs there: anything else would start here, on this
    // computer, while the summon says otherwise (Hacker, 25 Dec: `remote` as a plain word).
    if (remote != null && remote !== '' && remote !== false) {
      if (typeof remote !== 'object' || Array.isArray(remote)) throw new Error('remote names the other machine as { host, address?, hermes?, home?, cwd? }, not as a plain word');
      if (runtime !== 'hermes') throw new Error(`only a Hermes agent can run on another machine, not ${runtimeLabel(runtime || 'claude')}`);
      normalizeRemote(remote); // refused before its folder is made
      if (remote.host.startsWith('-')) throw new Error('remote.host must not start with a dash: ssh would read it as an option');
    }
    if (runtime === 'hermes' && remote && !cwd) cwd = os.homedir();
    if (runtime && runtime !== 'claude' && !ACP_RUNTIMES[runtime]) throw new Error(`unknown runtime ${runtime} (claude, ${Object.keys(ACP_RUNTIMES).join(', ')})`);
    if (!cwd) throw new Error('cwd is required');
    // Never named as the owner, nor as Anorak (Anorak 3 Dec 11:52): refused with why.
    name = cleanAgentName(name);
    refreshKnownNames();
    if (name) { const why = agentNameRefusal(name); if (why) throw new Error(why); }
    // A model of another harness is refused at the summon (the owner, 2 Dec 07:4x; models.js). Claude is judged here;
    // an ACP runtime's list is its own side's (hermes.js) once its session lists them.
    if (model && (!runtime || runtime === 'claude')) { const fit = modelFitsHarness('claude', model); if (!fit.ok) throw new Error(fit.why); }
    cwd = path.resolve(cwd);
    // Only on an explicit ask (the picker's "create it" button): a typo should not leave folders behind. Made further down.
    const makesFolder = !fs.existsSync(cwd);
    if (makesFolder && (!createCwd || sessionId)) throw new Error(`cwd does not exist: ${cwd}`);
    // A Hermes home that `hermes status` says cannot start (its provider not signed in, no key): no villager that can
    // only fail (the owner, 29 Nov: '4060 Hermes' stood in error, main home's OpenAI Codex not signed in). Said before
    // spawning, with the line that fixes it; a home not read yet, or one Hermes cannot judge (local endpoint), goes on.
    if (runtime === 'hermes' && !remote && !command) {
      const home = resolveHermesHome(hermesHome);
      const norm = (p) => path.resolve(String(p || '')).toLowerCase();
      const known = home.ok ? (runtimesCached()?.hermes?.profiles || []).find((p) => norm(p.path) === norm(home.path)) : null;
      if (known && known.ready === false) {
        const ready = (runtimesCached()?.hermes?.profiles || []).filter((p) => p.ready === true).map((p) => p.name);
        throw new Error(`Hermes ${known.name === 'main' ? 'main home' : `profile "${known.name}"`} can't start: ${known.provider || 'its provider'} is not signed in or has no key. Fix: run \`${known.fix || 'hermes model'}\` in a terminal${ready.length ? `, or summon with a profile that is ready (${ready.join(', ')})` : ''}.`);
      }
    }
    // Grok signed out: its only sign-in (grok.com) would start from the engine and may open a browser on the owner's
    // desktop. Said before spawning instead, with the line that signs in (runtimes.js reads `grok models`).
    if (runtime === 'grok' && !command && runtimesCached()?.grok?.loggedIn === false && !process.env.OASIS_GROK_BIN) {
      throw new Error('Grok is not signed in on this computer. Fix: run `grok login` in a terminal, then summon again.');
    }
    // Claude Code signed out (Anorak 4 Dec 22:17, the owner's first install: 'I could not even summon an agent'): said
    // before spawning, in one sentence a newcomer can act on (signin.js), unless the Oasis runs on accounts of its own.
    // A stand-in claude (OASIS_CLAUDE_BIN: tests, the proof) decides its own sign-in.
    if ((!runtime || runtime === 'claude') && !command && !process.env.OASIS_CLAUDE_BIN) {
      const why = claudeSignInProblem({ installed: !/not found/.test(resolveClaude().how), loggedIn: claudeLoggedInNow(), accounts: accounts.tokens.length });
      if (why) { hub.log(`summon refused: ${why}`); throw new Error(why); }
    }
    let was = null;
    let live = null; // another program that has the session open now
    // Looking who has it open takes a moment, and stopping them a few seconds: a second summon of the same session
    // meanwhile (a double press, a person and an agent) is refused, or two agents would write one thread (Hacker on 64494048).
    const taken = () => { const dup = sessionId && !fork && ownedAgents().find((a) => a.sessionId === sessionId); if (dup) throw new Error(`session ${sessionId} is already driven by agent ${dup.name}; use fork:true for a copy`); };
    if (sessionId && !fork) {
      taken();
      if (summoning.has(sessionId)) throw new Error(`session ${sessionId} is being summoned right now`);
      // The engine let go of this session earlier: the same agent comes back (kept-agents.js), not a new one on its thread.
      if (!ACP_RUNTIMES[runtime]) {
        try { was = keptAgent(KEPT_AGENTS_FILE, sessionId); } catch (e) { hub.log(`could not read the kept agents: ${e.message}`); }
        const why = was && returnProblem(was, cwd);
        if (why) throw new Error(why);
      }
      // Open in another process (desktop app, terminal)? Two writers fork the transcript (see README).
      summoning.add(sessionId);
      try {
        [live = null] = force ? [] : await holders.strangers(sessionId, { sure: true });
        if (live && !move) throw new Error(`session is open in pid ${live.pid} (${where(live)}, ${live.status}); close it there, or spawn with move:true (same session, the other process stops), fork:true (copy) or force:true`);
      } finally { summoning.delete(sessionId); }
      taken();
    }
    // The mode it starts in (move-mode.js summonMode). An agent that comes back is no summon: it keeps the mode it had.
    const strict = strictOn();
    const by = whoAsks(_ws, ctx);
    const back = Boolean(was) && !(permissionMode && isModeRaise(was.spec.permissionMode, permissionMode, 'claude'));
    const start = back ? { permissionMode, standing: null, lands: null, unknown: permissionMode !== was.spec.permissionMode && summonMode({ permissionMode }).unknown } : summonMode({
      runtime, permissionMode, strict, fit: (m) => runtimeModeFor(runtime, m),
      wont: () => (remote || command ? null : wontAsk(runtime, { cwd, hermesHome: runtime === 'hermes' ? resolveHermesHome(hermesHome).path : null })),
    });
    // Strict on: an agent with more freedom than a plain new one starts at once only at the person's own press; asked for by
    // anybody else it waits for the owner's Yes, like a raise (Hacker and Anorakdev, 25 Dec: who may not raise one started one).
    const more = strict ? moreThanPlain({ runtime, mode: start.permissionMode, lands: start.lands, chrome, command, remote, was: was?.spec }) : [];
    // A mode the app does not have is no question for the owner: nobody could tell what a Yes gives.
    if (strict && start.unknown && by.kind !== 'owner' && !yes) throw new Error(runtime && runtime !== 'claude' ? runtimeModeFor(runtime, start.permissionMode).why : `${oneLine(start.permissionMode, 40)} is no mode of Claude`);
    if (more.length && !yes && by.kind !== 'owner') {
      const far = remote ? normalizeRemote(remote) : null; // one that cannot be right is refused here, not after his Yes
      const hermesFolder = runtime !== 'hermes' || far || (command && !hermesHome) ? null : resolveHermesHome(hermesHome).path || hermesHome || null;
      // Nothing has happened yet: no folder is made and no other program stopped before the Yes (Merge Goat, 25 Dec).
      const wait = confirmations.request({
        key: `summon:${originWords(by)}`,
        ...summonAsk({ name, app: runtimeLabel(runtime || 'claude'), asker: confirmAsker(by), more, cwd, makesFolder, mode: start.permissionMode, command, remote: far, hermesHome: hermesFolder, endpoint, sessionId, stopsOther: Boolean(live), clean: secretScrubber(knownSecrets()) }),
        apply: async () => { await commands.spawnAgent({ ...asked, [SAID_YES]: true }, null, undefined); },
      });
      hub.log(`summon of ${name || 'an agent'} on ${runtime || 'claude'} (${more.join('; ')}): waiting for the owner's YES (${wait.via}) (asked by ${originWords(by)})`);
      return { ok: true, data: { pending: true, ...wait } };
    }
    if (makesFolder) fs.mkdirSync(cwd, { recursive: true });
    if (live) {
      summoning.add(sessionId);
      try { await stopOtherHolders(sessionId); } finally { summoning.delete(sessionId); }
      if (strictOn() !== strict) throw new Error('Strict permissions were switched meanwhile: summon it again');
    }
    taken(); // from here to addAgent nothing waits
    const standing = start.standing;
    permissionMode = start.permissionMode || permissionMode;
    const agent = ACP_RUNTIMES[runtime]
      ? new HermesAgent({ id: newId('agent'), runtime, ...(standing ? { beforeStanding: { mode: null } } : {}), name: name || placeAgentName(remote?.host ?? path.basename(cwd)), cwd, sessionId, continueSession: Boolean(sessionId), model, effort, permissionMode, worldTools, command, hermesHome, remote, ...(runtime === 'pi' && endpoint ? { endpoint } : {}) }, hub)
      : was ? new Agent({ id: newId('agent'), ...specForReturn(was, { name, model, permissionMode, effort, worldTools, chrome,
        ...(allowedTools && !strictOn() ? { allowedTools } : {}), ...(allowRules && !strictOn() ? { allowRules } : {}), ...(allowedOnly === true ? { allowedOnly: true } : {}) }, { idTaken: (id) => agents.has(id) }), cwd, sessionId }, hub)
      : new Agent({ id: newId('agent'), name: name || placeAgentName(path.basename(cwd)), cwd, sessionId, model, permissionMode, effort, fork, worldTools, chrome: chrome === true,
        // Its allowed list at the summon (Anorak, 2 Dec: Summon Tyler; the person's press is the yes). With Strict
        // permissions on, it starts with none and the list waits for his YES like any widening.
        ...(allowedTools && !strictOn() ? { allowedTools } : {}), ...(allowRules && !strictOn() ? { allowRules } : {}), ...(allowedOnly === true ? { allowedOnly: true } : {}) }, hub);
    // A session the engine let go of earlier gets its schedule back (keepSchedule in letGoOfSessionsOpenElsewhere).
    // Taken only once the agent exists, so a failed spawn leaves it kept (Merge Goat on 441600e8).
    let kept = null;
    if (sessionId && !fork) { try { kept = takeKeptSchedule(KEPT_SCHEDULES_FILE, sessionId); } catch (e) { hub.log(`schedule: could not read the kept schedules: ${e.message}`); } }
    if (kept) {
      agent.schedule = normalizeSchedule(kept.schedule);
      agent.appointments = Array.isArray(kept.appointments) ? kept.appointments.filter((x) => x && typeof x.id === 'string' && typeof x.at === 'number') : [];
      if (kept.wake && typeof kept.wake === 'object') agent.wake = { lastAt: typeof kept.wake.lastAt === 'number' ? kept.wake.lastAt : null, day: typeof kept.wake.day === 'string' ? kept.wake.day : null, count: Number(kept.wake.count) || 0 };
    }
    // An agent that starts with more freedom is the same widening by another door (Anorak 1 Dec): the owner hears of it, of
    // his own press too, which is how he would notice a program that pretends to be his page (Hacker, 25 Dec).
    if (more.length) confirmations.notice(`${agent.name} summoned: ${more.join('; ')} (by ${yes ? 'the owner\'s Yes' : originWords(by)})`);
    if (allowedTools && strictOn() && typeof agent.setAllowedTools === 'function') {
      const list = cleanAllowedTools(allowedTools);
      if (list) { try { confirmations.request({ key: `${agent.id}:allowed-tools`, what: `${agent.name}, just summoned, would always run, without asking each time:`, lines: list, apply: () => agent.setAllowedTools(list) }); } catch (e) { hub.log(`[${agent.name}] allowed tools not asked: ${e.message}`); } }
    }
    if (kept) hub.log(`[${agent.name}] schedule: given back from when the engine let go of it (${describeSchedule(agent.schedule)}, ${agent.appointments.length} appointment(s))`);
    if (was) {
      // Its watched copy goes, and what waited for it goes out once it runs.
      for (const o of [...agents.values()]) if (o.kind === 'observer' && o.sessionId === sessionId) commands.kill({ agentId: o.id });
      for (const e of was.waiting) journal.queue(agent.id, e);
      try { dropKeptAgent(KEPT_AGENTS_FILE, sessionId); } catch (e) { hub.log(`kept agents: ${e.message}`); }
      hub.log(`[${agent.name}] back from when the engine let go of it: identity ${String(agent.identity).slice(0, 8)}, ${was.waiting.length} message(s) waited`);
    }
    addAgent(agent);
    hub.log(`[${agent.name}] summoned in ${cwd}${permissionMode ? `, mode ${permissionMode}` : ''}${chrome === true ? ', Claude in Chrome' : ''} (asked by ${originWords(whoAsks(_ws, ctx))})`);
    agent.start();
    if (was?.waiting.length) agent.sendChain = agent.sendChain.then(() => agent.flushLeftovers()).catch((e) => hub.log(`[${agent.name}] waiting messages: ${e.message}`));
    hub.persist();
    scheduleSnapshot();
    return agent.snapshot();
  },

  /** An Oasis page that can take eyes pictures says so once per connection. */
  canSee({ on = true } = {}, ws) { if (ws) ws.canSee = !!on; return { ok: true }; },
  /** A page's answer to eyes.request: {requestId, data (base64), mediaType}, or no data when it has no view of that agent. */
  eyesFrame({ requestId, data, mediaType }) {
    const w = eyesWaiting.get(requestId);
    if (!w) return { ok: true, late: true };
    if (typeof data === 'string' && data && data.length <= EYES_MAX && /^image\/(jpeg|png|webp)$/.test(mediaType || '')) w.done({ data, mediaType });
    else if (--w.left <= 0) w.done(null);
    return { ok: true };
  },
  setEyes({ agentId, on }) { return getAgent(agentId, { owned: true }).setEyes(on); },
  /** Voice for an agent (voice.js): its replies end with a <spoken> line the page says out loud. */
  setSpeak({ agentId, on }) { return getAgent(agentId, { owned: true }).setSpeak(on); },
  /** The voices an agent can have (the page's list, voice.js). */
  listVoices: () => listVoices(),
  /** An agent picks its own voice (scripts/voice.mjs); `agent`: its id or name. voice: a key of the list, or null to give it up. */
  /**
   * The agent's own voice (scripts/voice.mjs). One place holds it: the Oasis's identity store on this PC
   * (src/lib/village/village-identity.ts `ownVoice`, through the page server), the one the page speaks from. It is
   * written there first; if that fails, nothing changes and the agent is told so. The answer says what the page will
   * really speak: the owner's pick in the settings menu wins over the agent's own choice (23 Nov: Anorak set Harry,
   * voice.mjs said so, and the page went on speaking the owner's old pick, Charlie).
   */
  async chooseVoice({ agentId, agent, voice }) {
    const a = resolveStageAgent(agentId ?? agent, ownedAgents());
    if (!a) throw new Error(`unknown agent ${agentId ?? agent ?? ''}`);
    if (voice != null && !isVoiceKey(voice)) return { ok: false, error: `unknown voice "${voice}" (run scripts/voice.mjs list)` };
    let entry = null;
    if (IDENTITY_URL && a.sessionId) {
      try {
        const res = await fetch(IDENTITY_URL, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ agent: a.sessionId, ownVoice: voice ?? null }), signal: AbortSignal.timeout(10_000) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || `status ${res.status}`);
        entry = body.file?.agents?.[a.sessionId] || {};
      } catch (e) {
        return { ok: false, error: `nothing changed: the Oasis page server did not take it (${e.message}); try again when it runs` };
      }
    }
    const r = a.setVoiceChoice(voice ?? null);
    if (!r.ok || !entry) return r;
    const ownerPick = entry.voicePicked && entry.voice ? entry.voice : null;
    const speaks = ownerPick || voice || null;
    return { ok: true, data: { ...r.data, ownerPick, speaks } };
  },
  // The Council's stage (stage.js): the moderator's calls go to the Oasis page that walks and speaks the agents.
  council(msg) { return stage.request(msg); },
  /** An Oasis page that can stage says so once per connection (the last one to say so stages). */
  canStage({ on = true } = {}, ws) { if (ws) { ws.canStage = !!on; ws.stageAt = Date.now(); } return { ok: true }; },
  /** A page's answer to stage.request. */
  stageResult(msg) { return stage.result(msg); },
  /** Online Worlds travel (online-travel.js): installed Oasis tabs register here and answer bound travel requests. */
  canOnlineTravel(msg, ws) { return onlineTravel.canTravel(msg, ws); },
  onlineTravelResult(msg, ws) { return onlineTravel.result(msg, ws); },
  onlineTravel(msg, ws, ctx) {
    // Asking agent comes ONLY from its own agentSecret (never msg.agentId, never ws.oasisPage, never senderSecret).
    const o = resolveOrigin({ ctx: ctx || wsContext(ws), agents: ownedAgents(), senders: readSenders() });
    if (o.kind !== 'agent' || !o.id) {
      throw new Error('onlineTravel requires an authenticated agent secret');
    }
    return onlineTravel.request({
      agentId: o.id,
      action: msg?.action,
      worldId: msg?.worldId,
      query: msg?.query,
      newest: msg?.newest,
    });
  },

  /** images: pictures pasted or dropped in the Oasis ([{ data: base64, mediaType, name }], pictures.js). */
  /** Restart this engine at the first moment no agent has work in flight (idleRestartCheck); cancel: true stops waiting. */
  restartWhenIdle({ cancel, askedBy } = {}, ws, ctx) {
    if (cancel) { if (idleRestart) clearInterval(idleRestart.timer); idleRestart = null; releaseHeld(); return { ok: true, data: { waiting: false } }; }
    if (!idleRestart) {
      const client = ctx || (ws ? { via: 'ws', browser: Boolean(ws.oasisPage) } : null);
      const origin = resolveOrigin({ ctx: client, source: askedBy, agents: ownedAgents(), senders: readSenders() });
      const who = origin.kind === 'owner' ? 'owner' : (origin.kind === 'agent' || origin.kind === 'sender') ? origin.name : (typeof askedBy === 'string' && askedBy.trim() ? askedBy.trim().slice(0, 80) : 'owner');
      const askedAt = Date.now();
      idleRestart = { askedAt, askedBy: who, lastWaitLogAt: askedAt, timer: setInterval(() => { void idleRestartCheck(); }, IDLE_CHECK_MS) };
      hub.log('idle restart: asked; the engine restarts at the first moment nothing is in flight');
      setTimeout(() => { void idleRestartCheck(); }, 1000);
    }
    return { ok: true, data: idleRestartView() };
  },
  send({ agentId, text, priority, images, source, mission }, ws, ctx) {
    const a = getAgent(agentId);
    // Who it comes from, decided here, not by the sender (origin.js; Merge Goat's MEDIUM, 28 Nov). The engine's own
    // callers (Telegram, the schedule) come without a client: their source is theirs to say.
    const client = ctx || (ws ? { via: 'ws', browser: Boolean(ws.oasisPage) } : null);
    const origin = resolveOrigin({ ctx: client, source, agents: ownedAgents(), senders: readSenders() });
    if (origin.kind === 'unverified') hub.log(`[${a.name}] a message from an unverified sender${origin.claims ? ` (says "${origin.claims}")` : ''}`);
    return deliverMessage(a, { text, priority, images, source, mission }, origin, ws);
  },
  sendFromOutside({ agentId, channel, sender, text }, ws, ctx) {
    if (ctx?.via !== 'http') throw new Error('The outside text intake takes HTTP submissions.');
    if (channel === 'telegram') throw new Error('Telegram messages enter through the bot.');
    return sendFromOutside(agentId, { channel, sender, text });
  },
  listHeldOutsideText({ before }, ws, ctx) {
    if (!fromOwnersPage(ctx || wsContext(ws))) throw new Error('Open the held inbox from your Oasis page.');
    return outsideInbox.list(before);
  },
  readHeldOutsideText({ messageId }, ws, ctx) {
    if (!fromOwnersPage(ctx || wsContext(ws))) throw new Error('Open the held inbox from your Oasis page.');
    return outsideInbox.read(messageId);
  },
  /**
   * A voice message recorded in the Oasis: kept as a playable file in the voice folder, transcribed by ElevenLabs
   * Scribe (scribe.js, the Telegram module's key and request) or, transcriber 'local', by Moonshine Medium on this
   * computer, and the transcript sent like a typed message.
   */
  async voiceMessage({ agentId, audio, mime, durationMs, priority, transcriber, localModel, mic }, ws, ctx) {
    // His voice only from his page's socket (Merge Goat on d7f72c7c: audio over /api/cmd could make a generated clip
    // pass for him); anyone else is who their secret says, else unverified.
    const client = ctx || (ws ? { via: 'ws', browser: Boolean(ws.oasisPage) } : null);
    const fromVoice = voiceOrigin({ ctx: client, agents: ownedAgents(), senders: readSenders() });
    const a = getAgent(agentId, { owned: true });
    const names = [...agents.values()].map((x) => x.name).filter(Boolean);
    // transcriber 'local' (Settings > Sound > Voice messages): a model on this computer, nothing leaves the PC (scribe.js);
    // none sent (nothing picked on that browser): this machine's default (scribe.js messageIsLocal).
    const local = messageIsLocal(transcriber);
    const { fileId, mime: type, transcript } = await takeVoiceMessage({ audioBase64: audio, mime, keyterms: names, local, localModel: typeof localModel === 'string' ? localModel : null, agent: a.name, mic, durationMs, log: (m) => hub.log(m) });
    if (!transcript) return { ok: false, error: local ? 'The local transcription heard no words in that recording.' : 'Scribe heard no words in that recording.' };
    const ownerTab = fromVoice.kind === 'owner' && ws?.oasisPage && !ws.carriesSecret ? ws : null;
    prioritizeOwnerAgent(a, fromVoice);
    const voice = { fileId, mime: type, ...(typeof durationMs === 'number' ? { durationMs: Math.round(durationMs) } : {}) };
    // ACP agents (Codex and the others) take no origin option: their text is stamped here, as send does (Merge Goat's NOTE).
    // from: who it is by the channel, as send passes it; without it his voice was held like an agent's while a restart
    // he asked for waited (drainHolds; Gina 8 Dec: three of his voice messages parked until the restart).
    const from = originFrom(fromVoice);
    const sent = a instanceof HermesAgent
      ? await a.send(stampText(transcript, fromVoice), { priority, voice, from, ownerTab })
      : await a.send(transcript, { priority, voice, origin: fromVoice, from, ownerTab });
    return { ok: true, data: { transcript, fileId, uuid: sent?.uuid } };
  },
  /**
   * A voice note for a mission's answer box (Mindcraft item 7; the owner, 7 Dec: "both: live voice typing and a voice
   * message; I will mostly send voice messages"): kept in the voice folder and transcribed like a voice message, and
   * the words given back to his page, which puts them in the box. No agent gets it. His page only.
   */
  async voiceNote({ audio, mime, durationMs, transcriber, localModel, mic, label }, ws, ctx) {
    const client = ctx || (ws ? { via: 'ws', browser: Boolean(ws.oasisPage) } : null);
    const o = voiceOrigin({ ctx: client, agents: ownedAgents(), senders: readSenders() });
    if (o.kind !== 'owner') throw new Error(`a voice note for a mission comes from his page only, not from ${originWords(o)}`);
    const local = messageIsLocal(transcriber);
    const names = [...agents.values()].map((x) => x.name).filter(Boolean);
    const where = typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : 'Carbon missions';
    const { fileId, transcript } = await takeVoiceMessage({ audioBase64: audio, mime, keyterms: names, local, localModel: typeof localModel === 'string' ? localModel : null, agent: where, mic, durationMs, log: (m) => hub.log(m) });
    if (!transcript) return { ok: false, error: local ? 'The local transcription heard no words in that recording.' : 'Scribe heard no words in that recording.' };
    return { ok: true, data: { transcript, fileId } };
  },
  /**
   * The sound of what he voice-typed and sent (the owner, 27 Nov: "whenever I voice type ... I want it to be recorded
   * and saved together with its text"): kept with the text in the voice folder (scribe.js), nothing else.
   */
  keepVoiceTyping({ agentId, audio, mime, text, durationMs }) {
    const a = agentId ? agents.get(agentId) : null;
    return keepVoiceTyping({ audioBase64: audio, mime, agent: a?.name || agentId || null, text, durationMs });
  },
  /** What is kept of his voice, and the folder opened on this computer (Settings > Sound; scribe.js). */
  voiceKeptStats() { return voiceKeptStats(); },
  openVoiceFolder() { return openVoiceFolder(); },
  /** The md reader (files.js): a text file an agent sent, read and saved back. */
  readFile({ fileId }, _ws, ctx) { return readTextFile(fileId, { ownerPage: fromOwnersPage(ctx) }); },
  /** A sent web page opens in his default browser from where it is (files.js sentPageOpener); his page only: it starts a program. */
  async openSentPage({ fileId }, ws, ctx) {
    if (!fromOwnersPage(ctx)) {
      const o = whoAsks(ws, ctx);
      throw new Error(`a page opens on his click only (his Oasis page), not for ${originWords(o)}`);
    }
    const { command, args, path: p } = sentPageOpener(fileId);
    await openProgram(command, args, { windowsHide: true, shell: false });
    return { ok: true, path: p };
  },
  /** An http(s) web link opens in his system default browser (e.g. Brave) without passing through a shell; his Oasis page only. */
  async openExternalUrl({ url }, ws, ctx) {
    if (!fromOwnersPage(ctx)) {
      const o = whoAsks(ws, ctx);
      throw new Error(`a web link opens on his click only (his Oasis page), not for ${originWords(o)}`);
    }
    const { command, args, url: safeUrl, windowsHide } = externalUrlOpener(url);
    await openProgram(command, args, { windowsHide: windowsHide === true, shell: false });
    return { ok: true, url: safeUrl };
  },
  writeFile({ fileId, text, expectedMtimeMs, force }, _ws, ctx) {
    return writeTextFile(fileId, text, { expectedMtimeMs: typeof expectedMtimeMs === 'number' ? expectedMtimeMs : null, force: force === true, ownerPage: fromOwnersPage(ctx) });
  },
  attachThreadFile({ file }, _ws, ctx) {
    return attachThreadFile(file, ctx, ownedAgents(), {
      eligible: (a) => threadFileMode(a, ACP_RUNTIMES) === 'shell',
      scratchFolderFor,
      emit: hub.emit,
    });
  },
  async interrupt({ agentId, cancelQueued }, _ws, ctx) {
    const byOwner = !ctx || resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }).kind === 'owner';
    const a = getAgent(agentId, { owned: true });
    onlineTravel.cancelAgent(a.id, 'cancelled');
    const r = await a.interrupt({ cancelQueued, byOwner });
    scheduleSnapshot();
    return r;
  },
  /**
   * An agent reads what waits for it while its turn runs (me.mjs inbox; inbox.js; Anorakdev 22 Dec). Only the agent
   * itself: the secret the engine gave it names the inbox, no agent id is taken. The read messages stay queued and
   * arrive at the turn's end marked as read. A Claude agent reads its messages during the turn: nothing waits there.
   */
  inbox(_args, ws, ctx) {
    const a = agents.get(inboxOwner(whoAsks(ws, ctx)));
    if (!a || a.kind !== 'owned') throw new Error('this agent is not in the village');
    if (typeof a.inboxView !== 'function') return { ok: true, data: { readsInTurn: true, inTurnSince: null, items: [] } };
    const view = a.inboxView();
    const read = markable(view.items);
    if (read.length) a.markInboxSeen(read);
    return { ok: true, data: view };
  },
  setModel({ agentId, model }) { return getAgent(agentId, { owned: true }).setModel(model); },
  /**
   * restart: true (the owner confirmed a switch the running CLI refused) restarts the agent in that mode. Only from an
   * Oasis page's socket (a browser always sends its Origin): not over HTTP, not from scripts, so an agent can't raise
   * its own or another agent's permissions with a command. (A local process can still forge an Origin.)
   */
  setPermissionMode({ agentId, mode, restart }, ws, ctx) {
    const a = getAgent(agentId, { owned: true });
    if (a.building?.onlineMission) throw new Error(`${a.name} is an isolated online-mission builder and stays in default mode`);
    lockGuard(a, ws, ctx, 'permission mode');
    // A raise (to acceptEdits or bypass) of an existing agent applies only after the owner's YES on Telegram or in the
    // engine's dialog, whoever asks, a stopped agent's next start included (confirm.js; Merge Goat's MEDIUM-HIGH).
    if (strictOn() && isModeRaise(a.permissionMode, mode, a.runtime)) {
      const o = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : (ws?.oasisPage ? { kind: 'owner', via: 'page' } : { kind: 'owner', via: 'oasis' });
      const asked = confirmations.request({
        key: `${a.id}:mode`,
        what: `${a.name} would switch to ${asksNothing(mode, a.runtime) ? 'bypass (no permission prompts at all)' : 'accept edits (file changes without asking)'} (asked ${confirmAsker(o)}):`,
        lines: [`${a.permissionMode || 'default'} -> ${mode}`],
        apply: async () => {
          const result = await a.setPermissionMode(mode, { restart: true });
          if (result?.ok === false) throw new Error(result.error || 'permission mode did not change');
          confirmations.notice(`${a.name} switched to ${mode}`);
        },
      });
      hub.log(`[${a.name}] mode ${mode}: waiting for the owner's YES (${asked.via}) (asked by ${originWords(o)})`);
      return { ok: true, data: { pending: true, ...asked } };
    }
    const confirmed = restart === true && fromOwnersPage(ctx || wsContext(ws));
    if (restart === true && !confirmed) throw new Error('only the owner, from the Oasis page, can restart an agent into another mode');
    // Every mode change says who asked (2 Dec: two foremen proven in default were found in auto, with no line saying how).
    if ((a.permissionMode || null) !== (mode || null)) hub.log(`[${a.name}] permission mode: ${a.permissionMode || 'none'} -> ${mode || 'none'} (asked by ${originWords(whoAsks(ws, ctx))})`);
    return a.setPermissionMode(mode, { restart: confirmed });
  },
  /**
   * Lock or unlock an agent (Anorak 2 Dec 10:23): { agentId | agent, locked }. Locking narrows, so anyone may; unlocking
   * is the owner's own (his page).
   */
  setLocked({ agentId, agent, locked }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window: only agents the Oasis runs can be locked` : `unknown agent ${agentId ?? agent ?? ''}`);
    const next = locked === true;
    if (next === Boolean(a.locked)) return { ok: true, data: { locked: next } };
    const o = whoAsks(ws, ctx);
    if (!next && o.kind !== 'owner') {
      hub.log(`[${a.name}] locked: refused an unlock (asked by ${originWords(o)})`);
      throw new Error(`${a.name} is locked: only the owner, from his Oasis page, unlocks it`);
    }
    a.locked = next;
    a.persist();
    hub.log(`[${a.name}] ${next ? 'locked' : 'unlocked'}: its mode, Chrome switch and allowed tools ${next ? 'change only from the owner\'s page' : 'can be changed again'} (asked by ${originWords(o)})`);
    scheduleSnapshot();
    return { ok: true, data: { locked: next } };
  },
  /**
   * Allowed-only for an agent that runs (Anorak 2 Dec 10:25: the Daily Pill refuses without a card): { agentId | agent,
   * on }. On narrows, so anyone may; off is the owner's own (his page), and a locked agent changes only from his page.
   */
  setAllowedOnly({ agentId, agent, on }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || typeof a.setAllowedOnly !== 'function') throw new Error(a ? `${a.name}: allowed-only is for Claude agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    if (a.building?.onlineMission) throw new Error(`${a.name} is an isolated online-mission builder and cannot be widened`);
    const next = on === true;
    if (next === Boolean(a.allowedOnly)) return { ok: true, data: { allowedOnly: next, applied: 'unchanged' } };
    const o = whoAsks(ws, ctx);
    if (!next) {
      lockGuard(a, ws, ctx, 'allowed-only switch');
      if (o.kind !== 'owner') throw new Error(`${a.name} runs only its allowed list: only the owner, from his Oasis page, takes it off`);
    }
    const r = a.setAllowedOnly(next);
    hub.log(`[${a.name}] allowed-only: ${next ? 'on' : 'off'} (${r.applied}) (asked by ${originWords(o)})`);
    scheduleSnapshot();
    return { ok: true, data: r };
  },
  /**
   * Compact an agent's conversation at its next pause (Anorak 3 Dec 11:39-11:41: long threads re-read at every step are
   * what burns the week): { agentId | agent, keep? }. Asked by the agent itself (me.mjs compact, after writing its notes:
   * at once if between turns, else when this turn ends), the owner or a named sender: then it is first told in one line
   * to write down what it must keep, and '/compact' goes out when that turn ends. Claude agents only.
   */
  compact({ agentId, agent, keep }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || typeof a.askCompact !== 'function') throw new Error(a ? `${a.name}: compaction on request is for Claude agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = whoAsks(ws, ctx);
    const self = o.kind === 'agent' && o.id === a.id;
    if (!(self || o.kind === 'owner' || o.kind === 'sender')) throw new Error(`a compaction of ${a.name} is asked by ${originWords(o)}: only ${a.name} itself, the owner or a named sender may`);
    const what = typeof keep === 'string' && keep.trim() ? keep.trim() : 'the decisions, open tasks and where your current work stands';
    hub.log(`[${a.name}] compaction asked (keep: ${what.slice(0, 80)}) (asked by ${originWords(o)})`);
    const warnText = `You will be compacted at your next pause (to spare tokens: your whole conversation is re-read at every step). Before you end this turn, write down what you must keep: decisions into the decision log or your memory (node "${ME_SCRIPT}" remember …), open tasks and where your work stands into your notes. Then end your turn; the compaction follows by itself.`;
    // The warning carries the asker's channel (Merge Goat's LOW: without it the turn read as the owner's).
    return a.askCompact({ keep: what, warn: !self, warnText, origin: self ? null : o, from: self ? null : originFrom(o) });
  },
  /**
   * Warm compaction for one agent (warm-compact.js; Anorak 8 Dec): { agentId | agent, on: boolean }. Set by the owner, a
   * named sender, the agent itself or Anorak. Claude agents only.
   */
  setWarmCompact({ agentId, agent, on }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || typeof a.setWarmCompact !== 'function') throw new Error(a ? `${a.name}: warm compaction is for Claude agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    if (typeof on !== 'boolean') throw new Error('on: true or false');
    lockGuard(a, ws, ctx, 'warm compaction');
    const o = whoAsks(ws, ctx);
    const lead = isLead(o);
    if (!(o.kind === 'owner' || o.kind === 'sender' || lead || (o.kind === 'agent' && o.id === a.id))) throw new Error(`${a.name}'s warm compaction is set by ${originWords(o)}: only ${a.name} itself, Anorak, the owner or a named sender may`);
    const r = a.setWarmCompact(on);
    hub.log(`[${a.name}] warm compaction ${r.warmCompact ? 'on' : 'off'} (asked by ${originWords(o)})`);
    scheduleSnapshot();
    return { ok: true, data: { agent: a.name, ...r } };
  },
  /** An agent's auto-compact window (the CLI's --autocompact): { agentId | agent, tokens: 'auto' | 100000..1000000 | null }. */
  setAutocompact({ agentId, agent, tokens }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || typeof a.setAutocompact !== 'function') throw new Error(a ? `${a.name}: the auto-compact window is for Claude agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    lockGuard(a, ws, ctx, 'auto-compact window');
    const o = whoAsks(ws, ctx);
    if (!(o.kind === 'owner' || o.kind === 'sender' || (o.kind === 'agent' && o.id === a.id))) throw new Error(`${a.name}'s auto-compact window is set by ${originWords(o)}: only ${a.name} itself, the owner or a named sender may`);
    const r = a.setAutocompact(tokens);
    hub.log(`[${a.name}] auto-compact window: ${r.autocompact ?? "the CLI's default"} (${r.applied}) (asked by ${originWords(o)})`);
    scheduleSnapshot();
    return { ok: true, data: r };
  },
  /** Unified per-agent context window: Claude (--autocompact), Codex (CODEX_CONFIG), Grok (ACP _meta.contextWindow). */
  async setContextWindow({ agentId, agent, tokens }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} is not an agent the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    lockGuard(a, ws, ctx, 'context size');
    const o = whoAsks(ws, ctx);
    const lead = isLead(o);
    if (!(o.kind === 'owner' || o.kind === 'sender' || lead || (o.kind === 'agent' && o.id === a.id))) {
      throw new Error(`${a.name}'s context size is set by ${originWords(o)}: only ${a.name} itself, Anorak, the owner or a named sender may`);
    }
    if (typeof a.setAutocompact === 'function') {
      const r = a.setAutocompact(tokens);
      hub.log(`[${a.name}] context size: ${r.autocompact ?? "the CLI's default"} (${r.applied}) (asked by ${originWords(o)})`);
      scheduleSnapshot();
      return { ok: true, data: r };
    }
    if (typeof a.setContextWindow === 'function') {
      const r = await a.setContextWindow(tokens);
      if (!r.ok) return r;
      hub.log(`[${a.name}] context size: ${r.data?.contextWindow ?? 'default'} (${r.data?.applied || 'now'}) (asked by ${originWords(o)})`);
      scheduleSnapshot();
      return r;
    }
    return { ok: false, error: `${a.name} does not support changing context size.` };
  },
  setEffort({ agentId, effort }) { return getAgent(agentId, { owned: true }).setEffort(effort); },
  /** Claude in Chrome for an agent (chrome.js): restarts its process with the same session. */
  setChrome({ agentId, chrome }, ws, ctx) {
    const a = getAgent(agentId, { owned: true });
    if (a.building?.onlineMission) throw new Error(`${a.name} is an isolated online-mission builder and cannot use Chrome`);
    lockGuard(a, ws, ctx, 'Chrome switch');
    // Under Strict permissions, Chrome on is a raise like a wider mode (Anorak 2 Dec 10:23): only after his YES.
    if (strictOn() && chrome === true && !a.chrome) {
      const o = whoAsks(ws, ctx);
      const asked = confirmations.request({
        key: `${a.id}:chrome`,
        what: `${a.name} would get Claude in Chrome (your browser, signed in) (asked ${confirmAsker(o)}):`,
        lines: ['Chrome: off -> on'],
        apply: async () => { await a.setChrome(true); confirmations.notice(`${a.name}: Claude in Chrome on`); },
      });
      hub.log(`[${a.name}] Chrome on: waiting for the owner's YES (${asked.via}) (asked by ${originWords(o)})`);
      return { ok: true, data: { pending: true, ...asked } };
    }
    if (Boolean(a.chrome) !== Boolean(chrome)) hub.log(`[${a.name}] Claude in Chrome: ${chrome ? 'on' : 'off'} (asked by ${originWords(whoAsks(ws, ctx))})`);
    return a.setChrome(chrome);
  },
  respond({ agentId, requestId, behavior, message, answers, always, updatedInput }, ws, ctx) {
    const a = getAgent(agentId, { owned: true });
    // Cards are his page click (or his Telegram, inside the engine): never plain HTTP, never a socket that carries an
    // agent's or a sender's secret (Anorak 1 Dec, B). A deny narrows: anyone may.
    // Strict off (the default): as in 0.7.3, one click, 'Always allow' goes to the CLI as it was.
    if (!strictOn()) return a.respond(requestId, { behavior, message, answers, always, updatedInput });
    if (behavior !== 'deny') {
      if (ctx?.via === 'http') throw new Error('a permission card is answered in the Oasis page or on Telegram, not over HTTP');
      if (ws?.carriesSecret) throw new Error('a permission card is not answered by an agent');
    }
    const req = a.permissions?.get?.(requestId);
    // 'Always allow' is a widening (Anorak 12:09): this one call is allowed now (as 'allow once', so his work does not
    // wait for his phone); the standing rule lands in the agent's own allow-list only after his YES (confirm.js).
    const standing = behavior === 'allow' && always && req && !req.synthetic;
    const r = a.respond(requestId, { behavior, message, answers, always: standing ? false : always, updatedInput });
    if (standing) {
      const { rules, mode, skipped } = suggestionsToRules(req.permission_suggestions);
      const lines = [...rules, ...(mode && isModeRaise(a.permissionMode, mode, a.runtime) ? [`mode: ${a.permissionMode || 'default'} -> ${mode}`] : [])];
      if (lines.length && typeof a.setAllowedTools === 'function') {
        try {
          confirmations.request({
            key: `${a.id}:always`,
            what: `${a.name} asks to always allow (you clicked 'Always allow'; this call already ran once):`,
            lines,
            apply: async () => {
              if (rules.length) a.setAllowedTools([...(a.allowedTools || []), ...rules.filter((t) => !(a.allowedTools || []).includes(t))]);
              if (mode && isModeRaise(a.permissionMode, mode, a.runtime)) await a.setPermissionMode(mode, { restart: true });
              confirmations.notice(`${a.name}: always allow ${lines.join(', ')}`);
              scheduleSnapshot();
            },
          });
        } catch (e) { hub.log(`[${a.name}] always allow not asked: ${e.message}`); }
      } else hub.log(`[${a.name}] 'Always allow' answered as once: nothing the engine can keep for it${skipped.length ? ` (${skipped.join(', ')})` : ''}`);
    }
    return r;
  },
  contextUsage({ agentId }) { return getAgent(agentId, { owned: true }).refreshContext(); },

  kill({ agentId, keep = false, now = false, deleteCopy = false }, ws, ctx) {
    const a = getAgent(agentId);
    const copyToDelete = !keep && deleteCopy === true && a.kind === 'owned' && a.building?.onlineMission && fromOwnersPage(ctx || wsContext(ws))
      ? (a.building.cwd || a.cwd)
      : null;
    if (a.kind === 'owned') {
      a.kill({ now });
      if (a.sessionId) {
        recentlyRemoved.set(a.sessionId, a.id);
        setTimeout(() => recentlyRemoved.delete(a.sessionId), 30000).unref();
      }
    } else a.stop?.();
    if (!keep || a.kind !== 'owned') {
      journal.forget(agentId);
      agents.delete(agentId);
      confirmations.dropAgent(agentId);
      hub.emit(agentId, 'status', { status: 'idle', reason: 'removed' });
      claudeStarts.drop(agentId);
      hub.emit(agentId, 'removed', {});
      hub.persist();
      if (copyToDelete) {
        setTimeout(() => { removeCleanMissionCopy(copyToDelete); }, 250).unref();
      }
    }
    scheduleSnapshot();
    return { ok: true };
  },
  /**
   * A new name for an agent the Oasis runs ({agentId or agent, name}). The roster, the snapshot and the character
   * card's name line follow; Telegram and the stage find agents by their name when asked, so they follow too. The
   * session, its seat and home, voice, skin, schedule and history are keyed on its id or session and stay.
   * Refused when another owned agent has that name (any case).
   */
  rename({ agentId, agent, name }) {
    const a = findAgent(agentId ?? agent);
    if (!a) throw new Error(`unknown agent ${agentId ?? agent ?? ''}`);
    if (a.kind !== 'owned') throw new Error(`${a.name} runs in another window: only agents the Oasis runs can be renamed here`);
    // Cleaned first, then judged: what is checked is what is kept (as spawnAgent does).
    const next = cleanAgentName(name);
    { refreshKnownNames(); const why = agentNameRefusal(next, { current: a.name }); if (why) throw new Error(why); }
    if (!next) throw new Error('a name is needed');
    if (next.length > RENAME_MAX) throw new Error(`a name of at most ${RENAME_MAX} characters`);
    const clash = ownedAgents().find((x) => x !== a && (x.name || '').trim().toLowerCase() === next.toLowerCase());
    if (clash) throw new Error(`another agent is already called ${clash.name}`);
    const old = a.name;
    if (old === next) return a.snapshot();
    // Voice on/off is read from the name when it was never set (Anorak speaks by default): keep what it has now.
    a.speakSet = true;
    a.name = next;
    if (cardKey(a) && characters.fileFor(cardKey(a))) characters.setFacts(cardKey(a), { name: next });
    hub.log(`[${next}] renamed from ${old}`);
    hub.persist();
    scheduleSnapshot();
    return a.snapshot();
  },
  /**
   * The same villager on a fresh thread (1 Dec, Anorak and Prophet: an Innermost Loop build starts cold each episode):
   * its process stops between turns, a new session starts, and its name, card, body, hours, schedule and account stay.
   * `agent`: id, session or name. Claude agents only for now.
   */
  /**
   * The same villager on another runtime (Anorak 6 Dec 00:44, the owner's runtime trial: 'Codex to one agent and Grok
   * to the other... see how Grok agents are not full citizens yet'). Between turns only. It keeps its agent id, name,
   * folder and identity (so its card, body, home, skin and hours: the page keys them on identity || session || id),
   * its permission mode, world tools, eyes, voice, schedule, appointments and wake count. It starts a fresh session on
   * the new runtime (a thread does not cross runtimes); the old session stays on disk and is named in the answer, so a
   * later change back can continue it (sessionId). runtime: claude or one of ACP_RUNTIMES (grok, codex, hermes, gemini, pi).
   * A move to pi needs endpoint { baseUrl, model, api, keyName? }, the same shape as a summon, checked before the old
   * process stops. A key name uses the address saved with that key.
   * Asked by the owner, a named sender or Anorak; not by another agent.
   */
  async changeRuntime({ agentId, agent, runtime, model, effort, sessionId, endpoint, mode: pickedMode, book, askedBy, promised: said, [PLAN_MOVE]: plan, [BOOKED]: booked } = {}, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window: only agents the Oasis runs change runtime` : `unknown agent ${agentId ?? agent ?? ''}`);
    if (a.building?.onlineMission) throw new Error(`${a.name} is an isolated online-mission builder and stays on Claude`);
    const to = String(runtime || '').toLowerCase();
    if (to !== 'claude' && !ACP_RUNTIMES[to]) throw new Error(`unknown runtime ${runtime ?? ''} (claude, ${Object.keys(ACP_RUNTIMES).join(', ')})`);
    // Only a choice from the panel may redirect a hand-over. A second command never
    // starts another concurrent move, and all the usual mode, lock and destination checks still run.
    const automatic = Boolean(plan || (!ctx && !booked && askedBy));
    const ownerPick = book === true && ctx && fromOwnersPage(ctx);
    const replace = a.switchingNow && ownerPick;
    if (a.switchingNow && !replace) throw new Error(`${a.name} is moving now: ask again when it has moved`);
    const from = a.runtime || 'claude';
    if (a.remote) throw new Error(`${a.name} runs on another machine: its runtime is that machine's`);
    // Without a caller it is the engine itself: a booking says who asked for it, any other move of its own names itself.
    const asker = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : (booked ? !booked.person : Boolean(plan || askedBy)) ? { kind: 'sender', name: 'the Oasis engine' } : { kind: 'owner', via: 'oasis' };
    const lead = isLead(asker);
    if (!(asker.kind === 'owner' || asker.kind === 'sender' || lead)) throw new Error(`${a.name}'s runtime is changed by ${originWords(asker)}: only the owner, a named sender or Anorak may`);
    // The mode of a move is his: one he picks in the menu (the target's own modes) is used; the engine never picks one, and
    // no agent sets another agent's mode (Anorak 9 Dec, for the 21 agents in auto, which Antigravity has no equivalent of).
    let chosen = null;
    if (pickedMode != null && pickedMode !== '') {
      if (asker.kind !== 'owner') throw new Error(`the mode of a move is picked by the owner, not by ${originWords(asker)}`);
      if (to === 'claude') throw new Error('a move to Claude keeps its mode; pick a mode for another runtime');
      chosen = String(pickedMode);
    }
    // Everything he can change while a move waits (the summary, the old process stopping) is judged here, and judged
    // again after every wait: a lock, an allowed list, Strict or a mode set meanwhile holds (Hacker 1922, 24 Dec).
    const promised = booked ? booked.promised : typeof said === 'string' ? said : null;
    const moving = { to, automatic, person: asker.kind === 'owner', target: { chosen, promised, model: model || null, effort: effort || null, sessionId: sessionId || null } };
    if (from === to && !replace) {
      // A late duplicate can arrive before the page receives the new snapshot.
      // Compare both the original choice and what the new process still runs.
      const last = a.lastOwnerMove;
      if (ownerPick && last) {
        lockGuard(a, _ws, ctx, 'runtime');
        moving.target.endpoint = to === 'pi' ? endpointForPiMove(endpoint) : null;
        if (last.key === JSON.stringify(moving.target) && last.mode === a.permissionMode &&
            last.model === a.model && last.effort === a.effort) {
          return { ok: true, repeat: true, from, to, data: a.snapshot() };
        }
      }
      throw new Error(a.name + ' already runs on ' + to + '. No settings were changed');
    }
    const startMode = a.permissionMode || null;
    const ran = modeItRan(a); // read now: after the move began its process is gone
    const decide = () => {
      if (agents.get(a.id) !== a) throw new Error(`${a.name} is no longer here`);
      if (automatic && a.bookedMove) throw new Error('a runtime was chosen during the automatic move');
      if (plan?.allowed && !plan.allowed()) throw new Error('the setting changed meanwhile');
      // A locked agent's settings change only from his page.
      lockGuard(a, _ws, ctx, 'runtime');
      // A mode he set while the move waited is his newest word: it goes before the move's own.
      // Re-read the complete choice after each await, including the final
      // process exit. No messages run on a superseded model or mode.
      const { chosen, promised } = moving.target;
      const r = decideMove({ ...moveInput(a, to, { ran, plan }), chosen, byPerson: asker.kind === 'owner', changed: (a.permissionMode || null) !== startMode });
      if (r.refuse) throw new Error(r.refuse);
      // What the menu promised before the press still has to be true, also when a booked move runs much later.
      if (freerThan(r.lands, promised)) {
        const why = to === 'claude' ? null : wontAsk(to, { cwd: a.cwd, hermesHome: to === 'hermes' ? resolveHermesHome(null).path : null });
        throw new Error(`the menu said "${landsWords(promised, runtimeLabel(to))}", and by now that is "${landsWords(r.lands, runtimeLabel(to))}"${why ? ` (${why})` : ''}: it stays where it is`);
      }
      return r;
    };
    decide();
    // Busy: a move asked for (book) is kept and happens at its next pause (booked-move.js); otherwise it is refused as before.
    const busy = replace || (typeof a.isIdle === 'function' && !a.isIdle({ takeOver: booked?.takeOver }));
    if (busy && !book) throw new Error(`${a.name} is busy (a turn, a queued message or an open decision): its runtime changes between turns`);
    if (to === 'grok' && runtimesCached()?.grok?.loggedIn === false && !process.env.OASIS_GROK_BIN) throw new Error('Grok is not signed in on this computer. Fix: run `grok login` in a terminal.');
    if (model && to === 'claude') { const fit = modelFitsHarness('claude', model); if (!fit.ok) throw new Error(fit.why); }
    // Any model (Pi): the endpoint is required, and refused before the old process stops (the summon does the same).
    let piEndpoint = null;
    if (to === 'pi') {
      piEndpoint = endpointForPiMove(endpoint);
      const rp = runtimesCached()?.pi;
      if (rp && rp.nodeOk === false && !process.env.OASIS_PI_BIN) throw new Error(rp.nodeLine);
    }
    moving.target.endpoint = piEndpoint;
    if (replace && a.switchingNow.to === to && !a.switchingNow.automatic) {
      // Only a fully validated owner choice can amend another owner choice.
      // Session history and Pi's context budget were already read for this move.
      const active = a.switchingNow;
      if (!active.person || active.target.sessionId !== moving.target.sessionId ||
          JSON.stringify(active.target.endpoint) !== JSON.stringify(piEndpoint)) {
        throw new Error('This handover already has a session or address. Its settings were not changed.');
      }
      const repeat = JSON.stringify(active.target) === JSON.stringify(moving.target);
      if (!repeat) active.target = moving.target;
      // Picking the running destination supersedes an intervening redirect.
      if (a.bookedMove) {
        a.bookedMove = null;
        a.persist();
        scheduleSnapshot();
      }
      return { ok: true, booked: true, moving: true, repeat, from, to, data: a.snapshot() };
    }
    // Somebody else than the owner asks for a move and the pace of Claude starts has no room: booked too (24 Dec: 17 at once).
    const his = asker.kind === 'owner';
    const places = busy || his || !ctx ? () => {} : moveStarts(a, to);
    if (busy || !places) {
      // Every check above ran now, so a booking that cannot work is refused at his click, not discovered later. The last pick wins.
      a.bookedMove = cleanBooking({ runtime: to, model, effort, endpoint: piEndpoint, mode: chosen, fromMode: a.permissionMode || null, sessionId, at: Date.now(), asker: his ? 'person' : 'other', promised, by: ctx ? originWords(asker) : String(askedBy || 'the owner').slice(0, 100) });
      const line = replace ? `Next destination: ${runtimeLabel(to)}.`
        : his && a.turnRunning ? `Moves to ${runtimeLabel(to)} when this turn ends.` : bookedLine(runtimeLabel(to));
      hub.emit(a.id, 'notice', { subtype: 'move-booked', text: line });
      hub.log(`[${a.name}] runtime move to ${to} booked for its next pause (asked by ${ctx ? originWords(asker) : String(askedBy || 'the owner').slice(0, 100)})`);
      a.persist();
      scheduleSnapshot();
      if (his && !replace) {
        // Do this now. After a result the CLI may already have dispatched
        // its private queue before the engine sees that result.
        if (a.turnRunning && a.recallForMove && !a.recallingForMove) {
          a.recallingForMove = a.recallForMove().catch(e => hub.log('Claude queue recall: ' + e.message)).finally(() => {
            a.recallingForMove = null;
            if (a.bookedMove) checkMove(a);
            else releaseMoveQueue(a);
          });
        } else setImmediate(() => checkMove(a));
      }
      return { ok: true, booked: true, from, to, data: a.snapshot() };
    }
    a.bookedMove = null; // a move made now replaces any booking
    const heldBefore = Boolean(a.stopHeld);
    a.switchingNow = moving;
    scheduleSnapshot();
    let stopped = false;
    try {
    const identity = a.identity || a.sessionId || null;
    const oldSession = a.sessionId || null;
    // The lost thread is the felt difference of a move (Anorak 6 Dec): the new session gets a note (runtime-note.js) with
    // about 40k tokens of its thread, owner first, and a summary of the rest (the owner, 24 Dec; move-brief.js).
    // What takes time in it (reading, the summary) comes first; the note itself is put together with the new agent below.
    let noteFor = () => null;
    let missing = null; // the questions for the summary no model could write now
    try {
      const back = !!sessionId;
      const today = oasisTodayFile();
      const clean = secretScrubber(knownSecrets()); // on every raw text before it is cut, and once more on what leaves (Hacker 1950)
      const context = await smallContextOf(to, { endpoint: piEndpoint, hermesHome: plan?.hermesHome || null });
      const budget = briefTokens(context);
      const day = dayTokens(context ?? (to === 'claude' ? (a.autocompact ?? a.keptClaude?.autocompact ?? null) : null)); // a Claude agent set to compact early has no room for it either
      const handover = today ? readHandover(path.dirname(today), a.name, { maxChars: Math.min(HANDOVER_CHARS, budget), clean }) : null;
      const log = a instanceof HermesAgent ? threadLogFile(THREAD_LOG_DIR, a.id) : null;
      const file = log ? (logHasEvents(log) ? log : null) : oldSession ? findSessionFile(oldSession, a.cwd) : null;
      const queuedIds = new Set(journal.queuedFor(a.id).map((e) => e.uuid).filter(Boolean));
      const read = await readThread({
        stores: threadStores({ current: file ? { runtime: from, sessionId: oldSession, file } : null, stretches: sinceFresh(a.stretches, a.freshSince), backTo: back ? String(sessionId) : null }),
        agentId: a.id, want: budget * 3 + OVERFLOW_CHARS, wantOwner: budget * 5, clean, skip: queuedIds,
      }).catch((e) => { hub.log(`[${a.name}] its thread could not be read from disk (${e.message}): the rows in memory go along`); return { entries: [], complete: false }; });
      // In memory: the stretch it runs on now (a move starts that list anew), without the rows that were themselves read
      // back from its file (history: they carry the time of the reading). Whole only when that file was there too.
      const entries = withDrops(withNewest(read.entries, threadEntries((backlog.get(a.id) || []).filter((e) => !e.history), { clean, dropped: new Set(queuedIds) })), a.droppedJobs);
      // Fallback harnesses when Claude and local Qwen cannot summarize: destination first, then other usable harnesses in usage order (the owner, 25 Dec 00:52).
      // In a test engine using fake Claude, only harnesses mocked for the test run (never a real CLI on PATH).
      const summaryApps = summaryHarnessOrder({ to, apps: await planApps().catch(() => ({})), now: now() })
        .filter((id) => !process.env.OASIS_CLAUDE_BIN || Boolean(process.env[`OASIS_${id.toUpperCase()}_BIN`]));
      const markSummaryRefusal = (id, refusal) => {
        if (!refusal) return;
        const t = now();
        const prev = appsOut.out(id, t);
        const mark = id === 'gemini' && refusal.agy
          ? { kind: refusal.kind, resetMs: refusal.agy.resetMs ?? Math.max(0, outUntil(refusal.agy, { now: t }) - t - 5000) }
          : refusal;
        const until = appsOut.mark(id, mark, t);
        if (until > prev + 1000) hub.log(`[${a.name}] hand-over summary: ${runtimeLabel(id)} refused (${id === 'gemini' && refusal.agy ? `${refusal.agy.window} limit` : `plan ${refusal.kind}`}); skipping ${runtimeLabel(id)} until ${clockOf(until, t)}`);
      };
      const made = await buildMoveBrief({
        // An app that never took it in has nothing of its thread: with nothing read from before it, the last brief tells it.
        entries, budget, day, clean, complete: Boolean(file) && read.complete && !(a.notOpened && a.lastMoveNote && !entries.some((e) => !e.dropped)),
        // Older than all that was read: only the brief of the move before this one still tells of it. A session it goes back to has had that one.
        earlier: back ? null : a.lastMoveNote || null,
        facts: {
          name: a.name, from, to, back, handover, fromModel: a.resolvedModel || a.model || null, missions: today ? openMissions(path.dirname(today), a.name) : [], saidIn: today ? saidFiles(path.dirname(today)) : [],
          oldThread: oldSession ? { runtime: from, sessionId: oldSession, file } : null,
        },
        summary: {
          kept: (a.moveSummary ||= {}), file: SUMMARY_FILE, startFor: a.id, login: () => { const acc = accounts.choose({ model: summaryModels() }); return acc ? accounts.envFor(acc.id) : null; },
          // No Claude to ask (often why it moves at all): local Qwen when running, then destination / other usable harnesses, else code excerpts + late summary.
          local: (prompt, o) => runLocalSummary(prompt, { servers: localServers(), log: (m) => hub.log(m), ...o }),
          harnesses: summaryApps.map((id) => ({ id, run: (prompt, o) => runAcpSummary(id, prompt, { ...o, onRefusal: (r) => markSummaryRefusal(id, r) }) })),
        },
      });
      const st = made.stats;
      hub.log(`[${a.name}] hand-over: ${st.messages} messages word for word (${st.owner} of the owner's), ${st.cut} cut short, ${st.older} not whole${st.by ? `, in a summary (${st.by})` : ''}${st.his ? `, his in one of their own (${st.his})` : ''}`);
      missing = made.late;
      noteFor = (next, files) => made.noteFor(next.model || null, files);
    } catch (e) { hub.log(`[${a.name}] move note: ${e.message}`); }
    decide();
    if (plan?.wanted && !plan.wanted()) throw new Error('it no longer has to move');
    if (a.stopHeld && !heldBefore) throw new Error('it was stopped while the move was being prepared'); // home or by hand too: what waits stays with him
    // The old process ends first (its exit is quiet, as for a new thread), so nothing of it lands under the new one.
    if (a.proc) {
      stopped = true;
      a.switching = true;
      a.kill();
      const until = Date.now() + 8000;
      while (a.proc && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
      if (a.proc) { a.kill({ now: true }); await new Promise((r) => setTimeout(r, 500)); }
    }
    // From here to addAgent nothing waits: what he has set by now is what the new one starts with.
    const { nextMode, standing, changed, held, before, raised, lands } = decide();
    ({ model, effort } = moving.target);
    // Its Claude settings (allowed tools and rules, account pin, model, effort) ride along on the other runtime and
    // come back with it, so there and back gives back what it had.
    const claudeSide = from === 'claude'
      ? { model: a.model || null, effort: a.effort || null, allowedTools: a.allowedTools || null, allowRules: a.allowRules || null, account: a.accountPin || null, ...(a.autocompact ? { autocompact: a.autocompact } : {}), ...(a.warmCompact ? { warmCompact: true } : {}), ...(a.chrome ? { chrome: true } : {}) }
      : a.keptClaude ? { ...a.keptClaude, agyStays: undefined } : null; // a new move decides anew where it lives
    // Per-app context window rides along so moving away (e.g. plan out) and back restores each app's chosen size.
    const keptContextWindows = nextKeptContextWindows(a.keptContextWindows, from, from === 'claude' ? a.autocompact : a.contextWindow);
    const spec = {
      id: a.id, name: a.name, cwd: a.cwd, identity, model: piEndpoint ? piEndpoint.model : (model || null), permissionMode: nextMode || null,
      effort: effort || null, worldTools: a.worldTools !== false, eyes: a.eyes === true, speak: a.speak, speakSet: true,
      voiceChoice: a.voiceChoice || null, voiceOffered: a.voiceOffered === true, schedule: a.schedule || null,
      appointments: a.appointments || [], wake: a.wake || null,
      ...(a.freshSince ? { freshSince: a.freshSince } : {}),
      ...(a.ownerOpen ? { ownerOpen: true } : {}), // his unanswered message moves with it (turn-origin.js)
      ...(sessionId ? { sessionId: String(sessionId), continueSession: true } : {}),
    };
    if (to === 'claude' && claudeSide) {
      if (!model && claudeSide.model) spec.model = claudeSide.model;
      if ((!model || model === claudeSide.model) && claudeSide.creditFamily) spec.creditFamily = claudeSide.creditFamily;
      if (!effort && claudeSide.effort) spec.effort = claudeSide.effort;
      if (claudeSide.allowedTools) spec.allowedTools = claudeSide.allowedTools;
      if (claudeSide.allowRules) spec.allowRules = claudeSide.allowRules;
      if (claudeSide.account) spec.account = claudeSide.account;
      for (const k of ['autocompact', 'warmCompact', 'chrome']) if (claudeSide[k]) spec[k] = claudeSide[k];
    }
    if (from === 'claude' && (a.creditFamily || (a.parked && !accounts.allExhausted(now(), null)))) claudeSide.creditFamily = a.accountModel;
    if (to !== 'claude' && claudeSide) spec.keptClaude = claudeSide;
    if (keptContextWindows) {
      spec.keptContextWindows = keptContextWindows;
      if (to === 'claude' && !spec.autocompact && keptContextWindows.claude) spec.autocompact = keptContextWindows.claude;
      if (to !== 'claude' && keptContextWindows[to]) spec.contextWindow = keptContextWindows[to];
    }
    if (to === 'hermes' && plan?.hermesHome) spec.hermesHome = plan.hermesHome;
    if (standing && (before || a.permissionMode !== 'bypassPermissions')) spec.beforeStanding = { mode: before ? before.mode : a.permissionMode || null };
    if (held) spec.askingHeld = true;
    // Set on it while it was on its way to Claude, which keeps both.
    if (to === 'claude' && a.locked) spec.locked = true;
    if (to === 'claude' && a.allowedOnly) spec.allowedOnly = true;
    const next = to === 'claude' ? new Agent(spec, hub) : new HermesAgent({ ...spec, runtime: to, ...(piEndpoint ? { endpoint: piEndpoint } : {}) }, hub);
    if (his) next.lastOwnerMove = {
      key: JSON.stringify(moving.target), mode: next.permissionMode, model: next.model, effort: next.effort,
    };
    // Moved because a plan ran out: where it goes back to. Any other move is somebody's choice, and it stays there.
    next.planHome = plan?.home ? { ...(changed ? hisOwnMode(plan.home) : plan.home), awayMode: next.permissionMode || null } : null;
    next.cameFrom = a.notOpened ? a.cameFrom || null : { runtime: from, sessionId: oldSession }; // its last session that took it in (planGoHome)
    // What still waited for it goes with it, read once the old process is gone (its transcript is complete then).
    const carry = waitingForMove(journal, a.id, { transcript: from === 'claude' ? a.transcriptTail() : '', cutOff: Boolean(a.parked?.resume || a.offline?.resume) });
    a.parked = null; // read: a wake-up already on its way to the old object finds nothing to wake
    a.offline = null;
    a.schedule = null; // its schedule went to the new one: the old object never fires it
    // The stretch it leaves stays readable on his page (stretches.js): a Claude transcript where it lies; an ACP thread log
    // is put aside under its end time now (the new thread of an ACP agent would do it later, and a move to Claude never would).
    try {
      let file = null;
      if (a instanceof HermesAgent) {
        const log = threadLogFile(THREAD_LOG_DIR, a.id);
        // The archived log takes the newest slot. Keep every earlier file the next roster still names.
        file = startNewLog(log, Date.now(), a.stretches.slice(1 - MAX_STRETCHES));
      }
      else if (oldSession) file = findSessionFile(oldSession, a.cwd) || null;
      if (a.droppedJobs?.length) next.droppedJobs = a.droppedJobs; // a later move reads those stretches again
      next.stretches = [...(a.stretches || []), ...(file ? [stretchRecord({ runtime: from, sessionId: oldSession, file, model: a.resolvedModel || a.model || null })] : [])].slice(-MAX_STRETCHES);
    } catch (e) { hub.log(`[${a.name}] stretch not kept: ${e.message}`); }
    // The note names the files by where they lie now (the log was put aside just above).
    try {
      const files = pastStores(sinceSession(sinceFresh(next.stretches, next.freshSince), sessionId ? String(sessionId) : null)).filter((f, i, all) => all.findIndex((x) => x.file === f.file) === i).slice(0, 4);
      const made = noteFor(next, files);
      if (made) { next.moveNote = made.note; next.lastMoveNote = made.brief; next.lastContext = next.withNote(null); }
    } catch (e) { hub.log(`[${a.name}] move note: ${e.message}`); }
    // A deliberate move lands before the latest page choice runs. Carry the
    // booking, including the promised mode, before starting the next harness.
    if (a.bookedMove?.asker === 'person' && a.bookedMove.runtime !== to) {
      next.bookedMove = { ...a.bookedMove };
      if (next.bookedMove.fromMode === (a.permissionMode || null)) next.bookedMove.fromMode = next.permissionMode || null;
    }
    addAgent(next);
    hub.emit(next.id, 'thread', { from: oldSession, why: `runtime ${from} -> ${to}` });
    if (next.moveNote) try { lateSummaries.keep(next, missing, { from: runtimeLabel(from), to: runtimeLabel(to) }); } catch (e) { hub.log(`[${a.name}] the summary for later was not kept: ${e.message}`); }
    if (next.lastContext) hub.emit(next.id, 'context', next.lastContext); // its bar starts with the note it holds, not with n/a
    hub.log(`[${next.name}] runtime ${from} -> ${to} (old session ${oldSession ? oldSession.slice(0, 8) : 'none'} kept on disk; same id and identity ${String(identity).slice(0, 8)}; asked by ${ctx ? originWords(asker) : String(askedBy || 'the owner').slice(0, 100)})`);
    // With Strict on a freer mode is told to the owner, his own pick too: he would notice a program that pretends to be his page.
    if (raised) confirmations.notice(`${next.name} moved to ${runtimeLabel(to)}: ${landsWords(lands, runtimeLabel(to))} (by ${ctx ? originWords(asker) : String(askedBy || 'the owner').slice(0, 100)})`);
    // Nothing waits for it and he did not ask for this move: it starts with its next message.
    if (to === 'claude' && !his && !carry) next.rest(); else next.start();
    if (a.drainHeld) next.drainHeld = true; // held for the engine restart he asked for: they go out after it (releaseHeld)
    else if (next.bookedMove) setImmediate(() => checkMove(next));
    else if (carry) {
      next.sendChain = next.sendChain
        .then(async () => { await next.untilSetUp?.(); await next.flushLeftovers(); })
        .catch((e) => hub.log(`[${next.name}] waiting messages: ${e.message}`));
    }
    hub.persist();
    scheduleSnapshot();
    return { ok: true, from, to, oldSession, data: next.snapshot() };
    } finally {
      places();
      if (agents.get(a.id) === a && stopped && !a.proc) {
        // A pick may arrive even during the last wait for exit. Do not restart the empty app
        // or strand the pick behind the old process's killing flag.
        a.switching = false;
        a.killing = false;
      }
      // Keep new messages in the journal until the last panel pick takes over, including
      // during helper checks, before or after process exit, and across a quota refill.
      try {
        while (automatic && agents.get(a.id) === a && a.switchingNow === moving && a.bookedMove && !a.stopHeld) {
          const pick = a.bookedMove;
          await runBooked(a, { takeOver: true });
          if (a.bookedMove === pick) break; // an active helper or session restore still holds it
        }
      } finally {
        if (a.switchingNow === moving) a.switchingNow = false;
        if (agents.get(a.id) === a) scheduleSnapshot();
      }
      // The move did not happen: what was held for it goes out where the agent still is. Stopped for it already: it starts
      // again (a parked or offline one is started when its account or the line is back). One whose turn died while the line
      // was being checked is carried on here: the answer may have come during the move, when nobody could take it.
      if (agents.get(a.id) === a && !a.parked && (!a.offline || a.offline.unsure)) {
        if (stopped) { a.switching = false; if (!a.proc) a.start(); }
        if (a.proc || stopped) { a.pump?.(); a.sendChain = a.sendChain.then(async () => { await a.untilSetUp?.(); await (a.offline?.unsure ? a.backOnline() : a.flushLeftovers()); }).catch(() => {}); }
      } else if (stopped) a.switching = false;
    }
  },
  /** What the Runtime menu says before a press: for each app, what a move there by this caller does now, and what else can be picked (move-mode.js moveOffer). Moves nothing. */
  moveOffers({ agentId, agent } = {}, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window` : `unknown agent ${agentId ?? agent ?? ''}`);
    const byPerson = whoAsks(ws, ctx).kind === 'owner';
    const ran = modeItRan(a);
    const offers = {};
    for (const to of ['claude', ...Object.keys(ACP_RUNTIMES)]) if (to !== (a.runtime || 'claude')) offers[to] = moveOffer({ ...moveInput(a, to, { ran }), byPerson });
    return { ok: true, data: { strict: strictOn(), offers } };
  },
  // The turn is interrupted only by this explicit press. A stale button
  // cannot stop an agent now doing different work on its new runtime.
  async moveBookedNow({ agentId, at }, ws, ctx) {
    if (!ctx || !fromOwnersPage(ctx)) throw new Error('Only the owner can move an agent now');
    const a = getAgent(agentId, { owned: true });
    lockGuard(a, ws, ctx, 'runtime');
    if (a.switchingNow || a.bookedMove?.asker !== 'person' || a.bookedMove.at !== at) return { ok: true, data: a.snapshot() };
    const booking = a.bookedMove;
    if (a.cuttingForMove || a.moveNowBooking === booking) return { ok: true, data: a.snapshot() };
    if (a.turnRunning) {
      a.cuttingForMove = true;
      try {
        onlineTravel.cancelAgent(a.id, 'cancelled');
        const result = await a.interrupt({ byOwner: true, forMove: true });
        if (!result.ok && a.turnRunning) return result;
        // waitingForMove converts this journal entry to the move-specific
        // carry-on and puts it before any waiting work, even across redirects.
        if (result.ok) a.oweCarryOn(RESUME_TEXT);
      } finally { a.cuttingForMove = false; }
    }
    if (a.bookedMove === booking) a.moveNowBooking = booking;
    if (!a.bookedMove) releaseMoveQueue(a);
    else checkMove(a);
    return { ok: true, data: a.snapshot() };
  },
  /** Takes a booked runtime move back (the panel's "Take it back"). Asked by the owner, a named sender or Anorak, as the move itself. */
  cancelRuntimeMove({ agentId, agent } = {}, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window` : `unknown agent ${agentId ?? agent ?? ''}`);
    if (a.switchingNow && !(a.bookedMove && ctx && fromOwnersPage(ctx))) throw new Error(`${a.name} is moving now: it cannot be taken back`);
    const asker = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : { kind: 'owner', via: 'oasis' };
    const lead = isLead(asker);
    if (!(asker.kind === 'owner' || asker.kind === 'sender' || lead)) throw new Error(`${a.name}'s booked move is taken back by ${originWords(asker)}: only the owner, a named sender or Anorak may`);
    if (a.bookedMove) {
      const label = runtimeLabel(a.bookedMove.runtime);
      a.bookedMove = null;
      hub.emit(a.id, 'notice', { subtype: 'move-booked', text: takenBackLine(label) });
      releaseMoveQueue(a);
      a.persist();
      scheduleSnapshot();
    }
    return { ok: true, data: a.snapshot() };
  },
  async newThread({ agentId, agent, why }, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window: only agents the Oasis runs get a new thread` : `unknown agent ${agentId ?? agent ?? ''}`);
    if (typeof a.newThread !== 'function' || (a instanceof HermesAgent && a.runtime !== 'pi')) throw new Error(`${a.name} runs on ${a.runtime || 'another runtime'}: a new thread is for Claude and Pi agents for now`);
    // Who may cut an agent's working context (Merge Goat's LOW on 4ca27155): the agent itself, the owner, a named sender
    // (a watcher script with its own secret, sender-secret.mjs) or the engine itself; not another agent, not an unknown
    // caller. (Agent.newThread also refuses during a turn, a queued message or an open decision.)
    if (ctx) {
      const o = resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() });
      const allowed = o.kind === 'owner' || o.kind === 'sender' || (o.kind === 'agent' && o.id === a.id);
      if (!allowed) throw new Error(`a new thread for ${a.name} is asked by ${originWords(o)}: only ${a.name} itself, the owner or a named sender may start one`);
    }
    const from = a.sessionId;
    await a.newThread(typeof why === 'string' ? why.slice(0, 200) : '');
    hub.log(`[${a.name}] new thread: ${from ? from.slice(0, 8) : 'none'} -> ${a.sessionId ? a.sessionId.slice(0, 8) : 'none'}, same identity ${String(a.identity).slice(0, 8)} (asked by ${scheduleAsker(ctx)})`);
    scheduleSnapshot();
    return { ok: true, data: a.snapshot() };
  },
  /**
   * Its build profile, 'While building: these tools' (build.js; Anorak 5 Dec): { model, allow }. Read-only for agents:
   * a profile that adds anything (a rule, or a model) is applied at once only from his own Oasis (his page's socket, or
   * the engine here); asked by anyone else, only after his YES; anyone may narrow it or clear it.
   */
  setBuildProfile({ agentId, agent, profile }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || typeof a.setBuildProfile !== 'function') throw new Error(a ? `${a.name}: a build profile is for Claude agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    if (a.building?.onlineMission) throw new Error(`${a.name} is an isolated online-mission builder and cannot change its sandbox`);
    if (hasUnseen(profile)) throw new Error('the profile holds characters nobody can see (text turned around, zero-width, a blank that is no plain space, a line break): write it without them');
    const next = profile == null ? null : cleanBuildProfile(profile);
    if (profile != null && !next) throw new Error('a build profile is { model, allow: [Claude Code rules] }');
    if (next?.model) { const fit = modelFitsHarness('claude', next.model); if (!fit.ok) throw new Error(fit.why); }
    const now = a.buildProfile;
    // Narrowing: fewer rules and nothing else changed. A model or a folder changed (or a model cleared: the build would
    // run on the agent's own, maybe dearer one; Merge Goat's LOW) widens.
    const narrows = !next || (next.allow.every((t) => (now?.allow || []).includes(t)) && (next.model || null) === (now?.model || null) && (next.cwd || null) === (now?.cwd || null) && buildRulesWithin(next, now) && !buildExtrasAdded(next, now).length);
    const o = whoAsks(ws, ctx);
    if (!narrows && o.kind !== 'owner') {
      // Asked by an agent or a script (Tyler's list for the Moonshots agent): applied only after his YES, as any widening
      // of what an agent may run: on his page (answerAsk), on Telegram, or in the engine's own dialog.
      const asked = askBuildProfile(a, next, confirmAsker(o), { asker: o.kind === 'agent' ? o.id : null });
      hub.log(`[${a.name}] build profile: waiting for the owner's YES (${asked.via}, and his page) (asked by ${originWords(o)}): ${asked.what} ${asked.lines.join(' | ')}`);
      noteOwner({ kind: 'needs', agentId: a.id, agentName: a.name, text: `Needs your Yes or No: ${asked.what}`, ref: `${a.id}:build-profile` });
      return { ok: true, data: { pending: true, via: asked.via, page: true, ...(asked.expiresAt ? { expiresAt: asked.expiresAt } : {}) } };
    }
    const r = a.setBuildProfile(next);
    hub.log(`[${a.name}] build profile ${narrows ? 'narrowed' : 'set'}: ${r.buildProfile ? `${r.buildProfile.model || 'its own model'}; ${r.buildProfile.allow.join(' | ')}` : 'none'} (asked by ${originWords(o)})`);
    scheduleSnapshot();
    return { ok: true, data: r };
  },
  /**
   * The owner's Yes or No to a request that stands on an agent and in Mindcraft (confirm.js asks): { askId, yes }. Only
   * from his own page's socket, as an agent's mode is (fromOwnersPage): never over HTTP, never with an agent's or a
   * sender's secret, and no engine-internal call either.
   */
  async answerAsk({ askId, yes }, ws, ctx) {
    if (!fromOwnersPage(ctx || wsContext(ws))) {
      hub.log(`a request for the owner was answered by ${originWords(whoAsks(ws, ctx))}: refused`);
      throw new Error('only the owner answers this, on his Oasis page');
    }
    if (typeof askId !== 'string' || typeof yes !== 'boolean') throw new Error('answerAsk is { askId, yes: true | false }');
    return { ok: true, data: await confirmations.answerPage(askId, yes) };
  },
  /**
   * One agent per video (Anorak 5 Dec 18:51; the owner: 'the agent must have been there and visible'): a FRESH agent
   * whose only thread is this build, on the show agent's build profile (its model and list, no settings files, no
   * browser, no world tools, no memory, no agent secret: agent.js build mode). Named by the title, buildFor = the show
   * agent (the page puts its body beside it). The owner or a named sender (a watcher); at most BUILD_AGENTS_MAX at work.
   */
  async buildAgent({ agentId, agent, title, prompt, job }, ws, ctx) {
    const show = findAgent(agentId ?? agent);
    if (!show || show.kind !== 'owned') throw new Error(show ? `${show.name}: builds are for agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    if (!show.buildProfile || !(show.buildProfile.allow?.length || show.buildProfile.rules || show.buildProfile.full)) throw new Error(`${show.name} has no build list yet (its settings: While building)`);
    if (typeof title !== 'string' || !title.trim()) throw new Error('title: the build agent\'s name (Moonshots 320)');
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('prompt: the task of the build');
    const o = whoAsks(ws, ctx);
    if (o.kind !== 'owner' && o.kind !== 'sender') throw new Error(`a build is started by the owner or a named sender, not by ${originWords(o)}`);
    const alive = ownedAgents().filter((x) => x.buildFor);
    const mine = alive.filter((x) => x.buildFor === show.id);
    // Its own cap (the Studio: one video agent at a time), then the village's; a finished one does not count.
    const full = buildCapProblem({ id: show.id, name: show.name, atMostAlive: show.buildProfile.atMostAlive }, alive, BUILD_AGENTS_MAX);
    if (full) throw new Error(full);
    const name = title.trim().replace(/\s+/g, ' ').slice(0, 60);
    refreshKnownNames();
    const why = agentNameRefusal(name);
    if (why) throw new Error(why);
    // Plain letters only, and no name that reads like another agent's (build.js buildAgentNameProblem).
    const clash = buildAgentNameProblem(name, [...agents.values()].map((x) => x.name).filter(Boolean));
    if (clash) throw new Error(clash);
    // '{JOB}' in its rules becomes this job's folder (the Studio: work/<job>); refused when one is named and none fits.
    const p = profileForJob(show.buildProfile, job);
    // The same job twice (a double press of Make Video): the one already on it stays, no second agent.
    const twin = typeof job === 'string' ? mine.find((x) => x.building?.job === job && !x.building?.endedAt) : null;
    if (twin) throw new Error(`${twin.name} is already making this one (job ${job})`);
    const cwd = p.cwd || show.cwd;
    if (!cwd || !fs.existsSync(cwd)) throw new Error(`the build folder ${cwd} is not there`);
    const by = o.kind === 'sender' ? o.name : 'the owner';
    const jobOf = typeof job === 'string' && BUILD_JOB.test(job) ? { job } : {};
    // Its deny list, fixed variables and priority (ASI Piller 7 Dec), already filled for this job (profileForJob).
    const extras = { ...(p.deny ? { deny: p.deny } : {}), ...(p.env ? { env: p.env } : {}), ...(p.lowPriority ? { lowPriority: true } : {}) };
    // A full build (the owner, 6 Dec, the Studio's video agent): a full agent of the village, in bypass, with the world
    // tools and the show agent's Chrome switch; a kept one: its list and nothing else (agent.js).
    const a = p.full
      ? new Agent({ id: newId('agent'), name, cwd, permissionMode: 'bypassPermissions', worldTools: true, chrome: !!show.chrome, buildFor: show.id, building: { title: name, by, startedAt: now(), ownSessionId: null, model: p.model, allow: [], cwd, full: true, ...jobOf, ...extras } }, hub)
      : new Agent({ id: newId('agent'), name, cwd, worldTools: false, chrome: false, buildFor: show.id, building: { title: name, by, startedAt: now(), ownSessionId: null, model: p.model, allow: p.allow, cwd, ...(p.rules ? { rules: p.rules } : {}), ...jobOf, ...extras } }, hub);
    addAgent(a);
    hub.log(`[${name}] build agent for ${show.name}: on ${p.model || 'the default model'}, ${p.full ? 'a full agent (bypass)' : `${p.allow.length} rules`}, in ${cwd}${p.rules ? `; its own rules: ${rulesText(p.rules)}` : ''} (asked by ${originWords(o)})`);
    a.start();
    hub.persist();
    // Not awaited: the answer does not wait for the build's turn.
    a.send(prompt, { source: 'build', origin: o, from: originFrom(o) }).catch((e) => hub.log(`[${name}] build prompt: ${e.message}`));
    scheduleSnapshot();
    return { ok: true, data: { agentId: a.id, name, buildFor: show.id } };
  },
  /**
   * Spawn a fresh, isolated Claude keptBuild agent for one Online Mission (Hacker rules 1-4 & CLI audit, 22 Dec).
   * Owner's Oasis page WebSocket ONLY (fromOwnersPage). Creates a fresh temporary `git archive` copy of OASIS_ROOT
   * HEAD outside every agent's workspace (never edits a live folder, zero .env/data/keys/db), exposes only the 5
   * file tools (`--tools Read,Write,Edit,Glob,Grep --strict-mcp-config`), and stamps the cleaned prompt with
   * origin `{ kind: 'online-mission', author }` (never owner).
   */
  async runOnlineMission({ num, title, notes, author, confirmedPrompt } = {}, ws, ctx) {
    if (!fromOwnersPage(ctx || wsContext(ws))) {
      throw new Error("online missions can only be started from the owner's Oasis page");
    }
    const formatted = formatOnlineMissionPrompt({ num, title, notes, author });
    if (!formatted.ok) throw new Error(formatted.error);
    const origin = { kind: 'online-mission', author: formatted.author };
    const finalStamped = stampText(formatted.prompt, origin);
    if (typeof confirmedPrompt !== 'string' || confirmedPrompt !== finalStamped) {
      throw new Error('confirmed mission prompt does not match the formatted message; review and try again');
    }
    const active = ownedAgents().filter((x) => x.building?.onlineMission && !x.building?.endedAt && Boolean(x.proc));
    if (active.length + onlineMissionLaunching >= ONLINE_MISSION_AGENTS_MAX) {
      throw new Error(`at most ${ONLINE_MISSION_AGENTS_MAX} isolated mission builders may run at once`);
    }

    onlineMissionLaunching += 1;
    let copy;
    try {
      copy = await createCleanMissionCopy({ repoRoot: OASIS_ROOT, num: formatted.num });
    } finally {
      onlineMissionLaunching -= 1;
    }

    const baseName = `Mission #${formatted.num}`;
    const existingNames = new Set([...agents.values()].map((x) => String(x.name || '').toLowerCase()));
    let name = baseName;
    for (let i = 2; existingNames.has(name.toLowerCase()); i++) name = `${baseName} (${i})`;
    refreshKnownNames();
    const why = agentNameRefusal(name);
    if (why) throw new Error(why);

    const building = makeOnlineMissionBuilding({ title: name, cwd: copy.cwd, num: formatted.num, now: now() });
    const a = new Agent({
      id: newId('agent'),
      name,
      cwd: copy.cwd,
      worldTools: false,
      chrome: false,
      building,
    }, hub);
    addAgent(a);
    hub.log(`[${name}] isolated online-mission builder in clean copy ${copy.cwd} (${copy.commit.slice(0, 8)}, mission #${formatted.num}, author "${formatted.author}")`);
    a.start();
    hub.persist();
    a.send(formatted.prompt, { source: 'online-mission', origin, from: originFrom(origin) })
      .catch((e) => hub.log(`[${name}] online mission prompt: ${e.message}`));
    scheduleSnapshot();
    return { ok: true, data: { agentId: a.id, name, cwd: copy.cwd, commit: copy.commit } };
  },
  /** A build agent's build is over (its watcher, or the owner): its status says built (or where it stopped); it stays until he dismisses it. */
  async buildEnd({ agentId, agent, file, minutes, gates, failing }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || (!a.buildFor && !a.building?.onlineMission)) throw new Error(a ? `${a.name} is not a build agent` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = whoAsks(ws, ctx);
    if (!(o.kind === 'owner' || o.kind === 'sender')) throw new Error(`a build is ended by the owner or a named sender, not by ${originWords(o)}`);
    const r = await a.endBuild({ file, minutes, gates, failing });
    hub.log(`[${a.name}] build ended: ${r.line} (asked by ${originWords(o)})`);
    scheduleSnapshot();
    return { ok: true, data: r };
  },
  /**
   * A build's time ran out (ASI Piller 7 Dec: the hidden Daily Pill builder is killed after 170 min; a watcher could only
   * wait): a turn in progress is stopped, its process ended, and the build ends as failed with one line. The owner or a
   * named sender, as buildEnd. { agentId | agent, why?, minutes? }
   */
  async buildStop({ agentId, agent, why, minutes }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || (!a.buildFor && !a.building?.onlineMission)) throw new Error(a ? `${a.name} is not a build agent` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = whoAsks(ws, ctx);
    if (!(o.kind === 'owner' || o.kind === 'sender')) throw new Error(`a build is stopped by the owner or a named sender, not by ${originWords(o)}`);
    const failing = buildStopLine(why);
    const r = await a.endBuild({ minutes, failing }, { stop: true });
    hub.log(`[${a.name}] build stopped: ${r.line} (asked by ${originWords(o)})`);
    scheduleSnapshot();
    return { ok: true, data: r };
  },
  /**
   * He dismisses a build agent (his page only): it leaves, and its thread stays readable from its show agent
   * (pastBuilds, the last 20; openBuild). { agentId }: the build agent.
   */
  dismissBuild({ agentId, agent }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || !a.buildFor) throw new Error(a ? `${a.name} is not a build agent` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = whoAsks(ws, ctx);
    if (o.kind !== 'owner') throw new Error(`a build agent is dismissed by the owner only, not by ${originWords(o)}`);
    if (!a.isIdle()) throw new Error(`${a.name} is still working: dismiss it after its turn`);
    const show = findAgent(a.buildFor);
    if (show && show.kind === 'owned' && a.sessionId) {
      show.pastBuilds = [...(show.pastBuilds || []), { name: a.name, sessionId: a.sessionId, endedAt: a.building?.endedAt || now(), state: a.building?.state || 'dismissed', cwd: a.building?.cwd || a.cwd }].slice(-20);
      hub.emit(show.id, 'build.past', { pastBuilds: show.pastBuilds });
    }
    hub.log(`[${a.name}] build agent dismissed by the owner${show ? ` (its thread kept under ${show.name})` : ''}`);
    return commands.kill({ agentId: a.id });
  },
  /**
   * A past build's thread, read-only, from its show agent's menu: { agentId: the show agent, sessionId }. One at a
   * time per show agent (a new one replaces the last). -> { observerId }. No origin check, on purpose: it only reads a
   * thread already listed in that agent's pastBuilds (never a path the caller gives) and changes nothing.
   */
  async openBuild({ agentId, agent, sessionId }) {
    const show = findAgent(agentId ?? agent);
    if (!show || show.kind !== 'owned') throw new Error(`unknown agent ${agentId ?? agent ?? ''}`);
    const past = (show.pastBuilds || []).find((x) => x.sessionId === sessionId);
    if (!past) throw new Error(`no past build ${sessionId} under ${show.name}`);
    const file = findSessionFile(past.sessionId, past.cwd || show.cwd);
    if (!file) throw new Error(`the thread of ${past.name} is not on this computer any more`);
    const key = `${show.id}|past`;
    if (buildMirrors.has(key)) dropMirror(key);
    const obs = new Observer({ id: newId('obs'), name: `${show.name} · ${past.name}`, sessionPath: file }, hub);
    obs.buildOf = show.id;
    buildMirrors.set(key, { observer: obs, path: file, agentId: show.id });
    addAgent(obs);
    try { await obs.start(); } catch (e) { hub.log(`[${show.name}] past build: ${e.message}`); }
    scheduleSnapshot();
    return { ok: true, data: { observerId: obs.id } };
  },
  /**
   * An agent's own allowed tools (Claude Code rules: Read, Bash(node C:/x/say.mjs:*), an exact Bash(<command>)), beside
   * the world tools. Standing permission is the owner's to give (Anorak, 1 Dec: the same act as 'always allow' on his
   * card): a list that adds anything is taken only from his Oasis page (its socket), never from an agent's or a sender's
   * secret. Removing is open to anyone: a list that only drops rules (or null) narrows. An agent asks with askAllowedTools.
   */
  setAllowedTools({ agentId, agent, tools }, ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || typeof a.setAllowedTools !== 'function') throw new Error(a ? `${a.name}: allowed tools are for Claude agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    if (a.building?.onlineMission) throw new Error(`${a.name} is an isolated online-mission builder and cannot be widened`);
    lockGuard(a, ws, ctx, 'allowed tools');
    const next = cleanAllowedTools(tools);
    const now = a.allowedTools || [];
    const narrows = !next || next.every((t) => now.includes(t));
    const o = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : (ws?.oasisPage ? { kind: 'owner', via: 'page' } : { kind: 'owner', via: 'oasis' });
    if (narrows || !strictOn()) {
      const r = a.setAllowedTools(next);
      hub.log(`[${a.name}] allowed tools ${narrows ? 'narrowed' : 'set'}: ${r.allowedTools ? r.allowedTools.join(' | ') : 'none'} (asked by ${originWords(o)})`);
      scheduleSnapshot();
      return { ok: true, data: r };
    }
    // Adding anything: only after the owner's YES on Telegram (or the engine's own dialog), whoever asked.
    const added = next.filter((t) => !now.includes(t));
    const asked = confirmations.request({
      key: `${a.id}:allowed-tools`,
      what: `${a.name} would always run, without asking each time (asked ${confirmAsker(o)}):`,
      lines: added,
      apply: () => { a.setAllowedTools(next); hub.log(`[${a.name}] allowed tools set after the owner's YES: ${next.join(' | ')}`); scheduleSnapshot(); },
    });
    hub.log(`[${a.name}] allowed tools: waiting for the owner's YES (${asked.via}): ${added.join(' | ')} (asked by ${originWords(o)})`);
    return { ok: true, data: { pending: true, ...asked } };
  },
  /** The move summary switch (Settings > Agents): { on? } -> { on }. Anyone may read or change it; it only spends a small model call. */
  moveSummary({ on } = {}) {
    if (on !== undefined) { setSummaryOn(SUMMARY_FILE, on === true); hub.log(`move summary: ${on === true ? 'on' : 'off'}`); }
    return { ok: true, data: { on: summaryOn(process.env, SUMMARY_FILE), envOff: process.env.OASIS_MOVE_SUMMARY === '0' } };
  },
  /**
   * Strict permissions: { on? } -> { on }. On: anyone (it narrows). Off while on: only after his YES (Telegram or the
   * engine's dialog), as any widening.
   */
  strictPermissions({ on } = {}, ws, ctx) {
    const now = strictOn();
    if (on === undefined || on === now) return { ok: true, data: { on: now } };
    const o = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : (ws?.oasisPage ? { kind: 'owner', via: 'page' } : { kind: 'owner', via: 'oasis' });
    if (on === true) {
      setStrict(true);
      hub.log(`strict permissions: on (asked ${confirmAsker(o)})`);
      return { ok: true, data: { on: true } };
    }
    const asked = confirmations.request({
      key: 'engine:strict',
      what: `Strict permissions would be switched off (asked ${confirmAsker(o)}):`,
      lines: ['cards, always-allow and mode switches go back to one click, with no yes from you'],
      apply: () => { setStrict(false); hub.log('strict permissions: off after the YES of the owner'); },
    });
    hub.log(`strict permissions: off waits for the owner's YES (${asked.via})`);
    return { ok: true, data: { on: true, pending: true, ...asked } };
  },
  /**
   * What pays for Claude agents (api-key.js): { choice? } -> { choice, key, payer, line }. Anyone may read (the key
   * itself never: only whether there is one); only his own page may choose, since 'key' spends his money.
   */
  /**
   * Any model: keep a key under a name, on this machine (modelkeys.js). Only from the owner's page; the key is never
   * returned or logged. An empty key removes it. modelKeys lists the names that have one.
   */
  setModelKey({ keyName, key, baseUrl } = {}, _ws, ctx) {
    if (!fromOwnersPage(ctx)) throw new Error('only the owner can keep a model key, on his Oasis page');
    const r = setModelKey(keyName, key, baseUrl);
    hub.log(`model key "${r.name}" ${r.set ? 'kept' : 'removed'} (by the owner's page)`);
    // These three answer plainly, as the page's types say: wrapped in { ok, data } the summon form read no keys and no models.
    return { ...r, keys: modelKeysView() };
  },
  modelKeys() { return { keys: modelKeysView() }; },
  /**
   * Any model: the models an endpoint offers (GET <baseUrl>/models from here, so the page never calls another address),
   * with the key kept under keyName if given. { models: [ids] } or a plain error.
   */
  async listModels({ baseUrl, keyName } = {}) {
    // With a key name: the saved pair's address only (a different address is refused); without: any address, no key.
    const e = resolveEndpointAddress({ baseUrl, keyName });
    const key = e.keyName ? modelPairFor(e.keyName)?.key : null;
    let r;
    try { r = await fetch(`${e.baseUrl}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(8000) }); }
    catch (err) { throw new Error(`${e.baseUrl} does not answer (${err?.cause?.code || err?.name || 'no answer'})`); }
    if (!r.ok) throw new Error(`${e.baseUrl}/models answered ${r.status}${r.status === 401 || r.status === 403 ? ': the key is missing or wrong' : ''}`);
    const j = await r.json().catch(() => null);
    const list = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : [];
    const models = list.map((m) => (typeof m === 'string' ? m : m?.id || m?.name)).filter((m) => typeof m === 'string').slice(0, 2000);
    return { models };
  },
  /**
   * When a plan runs out (plan-move.js): { mode?, app?, model? } -> { mode, app, model, apps }. mode 'most': the app with
   * the most usage left; 'app': the chosen one, on `model` (null: its own default); 'wait': no move. apps: every app
   * with what rules it out now (null: it can take an agent) and how much is left (0..1, null: it does not say);
   * perToken: it bills by use, so 'most' never picks it.
   */
  async planMove({ mode, app, model } = {}, _ws, ctx) {
    if (mode !== undefined || app !== undefined || model !== undefined) {
      if (!fromOwnersPage(ctx)) throw new Error('only the owner can choose this, on his Oasis page (Settings > Agents)');
      const to = writePlanMove(PLAN_MOVE_FILE, { mode, app, model }, { modelFits });
      planStuck.clear(); // agents that had nowhere to go look again
      hub.log(`when a plan runs out: ${to.mode === 'app' ? `move to ${to.app}${to.model ? ` (${to.model})` : ''}` : to.mode === 'most' ? 'move to the app with the most usage left' : 'wait'}, by the owner's page`);
    }
    const apps = await planApps();
    const outNow = (a) => (a.outUntil > now() ? `out of usage until ${clockOf(a.outUntil, now())}` : null);
    return { ok: true, data: { ...readPlanMove(PLAN_MOVE_FILE), apps: PLAN_APPS.map((id) => ({ id, label: apps[id].label, problem: apps[id].problem || outNow(apps[id]), left: apps[id].left, perToken: apps[id].perToken })) } };
  },
  /** What a summon with runtime 'default' starts: { runtime?, model? } -> { runtime, model, runtimes }. Set on his page only. */
  newAgentDefault({ runtime, model } = {}, _ws, ctx) {
    if (runtime !== undefined || model !== undefined) {
      if (!fromOwnersPage(ctx)) throw new Error('only the owner can choose this, on his Oasis page (Settings > Agents)');
      const to = writeNewAgent(NEW_AGENT_FILE, { runtime, model }, { modelFits });
      hub.log(`new agents start on ${to.runtime}${to.model ? ` (${to.model})` : ''}, by the owner's page`);
    }
    return { ok: true, data: { ...readNewAgent(NEW_AGENT_FILE), runtimes: NEW_AGENT_APPS.map((id) => ({ id, label: runtimeLabel(id) })) } };
  },
  async claudePays({ choice, retryAgentId } = {}, _ws, ctx) {
    if (choice === undefined) return { ok: true, data: claudePaysView() };
    if (!fromOwnersPage(ctx)) throw new Error('only the owner can choose what Claude runs on, on his Oasis page (Settings > Agents)');
    setPaysChoice(choice);
    hub.log(`claude runs on: ${choice}, by the owner's page (agents started from now on; a running agent keeps its own until it restarts)`);
    // 'Use my API key' in a thread: that agent restarts on the key and its eaten message goes again.
    let retried = null;
    if (retryAgentId && choice === 'key') {
      const a = getAgent(retryAgentId, { owned: true });
      retried = (await a.retryWithKey()).retried;
      hub.log(`[${a.name}] restarted on the API key${retried ? ', its last message sent again' : ''}`);
    }
    return { ok: true, data: { ...claudePaysView(), ...(retried !== null ? { retried } : {}) } };
  },
  /**
   * Claude may reach my Brave: { on?, again? } -> { on, restored? }. Anyone may read; only his own page may change it
   * (a websocket from the Oasis page, no HTTP ctx): no agent, script or message can flip it.
   */
  braveLink({ on, again } = {}, ws, ctx) {
    if (on === undefined && again !== true) return { ok: true, data: braveSwitch.state() };
    // His page's click arrives as ctx {via:'ws', browser:true} (runCommand -> wsContext); HTTP and any socket with an
    // agent's or a sender's secret are refused (Merge Goat on 0ab25bd8).
    if (!fromOwnersPage(ctx)) throw new Error('only the owner can switch this, on his Oasis page (Settings > Agents)');
    let data;
    if (again === true) data = braveSwitch.offAgain();
    else data = on === false ? braveSwitch.setOff() : braveSwitch.setOn();
    hub.log(`brave link: ${data.on ? 'on (Brave reachable, as before)' : 'off (Brave unreachable for every Claude session)'}, by the owner's page`);
    return { ok: true, data };
  },
  /**
   * Ask the owner to always allow these rules for an agent: a card on his page; only his Allow there applies them
   * (respond). Asking grants nothing, so any of us may raise it (an agent in default mode could not run the asking
   * script without his click anyway); the card says who asked when it is not the agent itself. { tools, why? }
   */
  askAllowedTools({ agentId, agent, tools, why }, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned' || typeof a.askAllowedTools !== 'function') throw new Error(a ? `${a.name}: allowed tools are for Claude agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() });
    const self = o.kind === 'agent' && o.id === a.id;
    const r = a.askAllowedTools(tools, why, self || o.kind === 'owner' ? null : originWords(o));
    hub.log(`[${a.name}] the owner is asked to always allow: ${r.tools.join(' | ')} (asked by ${originWords(o)})`);
    scheduleSnapshot();
    return { ok: true, data: r };
  },
  /**
   * A job an agent started and watched has ended (scripts/detach.mjs, its runner): its minutes go into Mindcraft as
   * that agent's machine hours. { job }: the job's id, its status file in the jobs folder. The times come from that
   * file, not from the caller, and the file must name the calling agent as its starter (Merge Goat on 225ac689: else
   * an agent could book made-up jobs). Only the agent itself can ask (its secret rides with the runner).
   */
  machineHours({ job }, _ws, ctx) {
    const o = resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() });
    const a = o.kind === 'agent' ? agents.get(o.id) : null;
    if (!a) throw new Error(`machine hours are booked by the agent that started the job (asked by ${originWords(o)})`);
    if (typeof job !== 'string' || !/^[a-z0-9][a-z0-9-]{0,159}$/.test(job)) throw new Error('job: the id of the job (its status file name, as detach.mjs printed it)');
    let st = null;
    try { st = JSON.parse(fs.readFileSync(path.join(JOBS_DIR, `${job}.json`), 'utf8')); } catch { st = null; }
    if (!st) throw new Error(`no job ${job} in ${JOBS_DIR}`);
    if (st.agentId !== a.id) throw new Error(`job ${job} was not started by ${a.name}`);
    if (st.state !== 'done' || typeof st.startedAt !== 'number' || typeof st.endedAt !== 'number' || st.endedAt < st.startedAt) throw new Error(`job ${job} has not ended`);
    const rawMs = Math.min(st.endedAt - st.startedAt, 7 * 86_400_000);
    const ms = Math.max(0, rawMs - sleepOverlapMs(st.startedAt, st.endedAt, sleepClock.recent(st.startedAt)));
    const booked = agentHours.bookMachine(a, { start: st.startedAt, ms: rawMs, ts: st.endedAt, job });
    hub.log(`[${a.name}] machine hours: ${Math.round(ms / 60000)} min for "${String(st.name || job).slice(0, 60)}"${booked ? '' : ' (hours off in this engine)'}`);
    return { ok: true, data: { booked, ms } };
  },
  restart({ agentId }) {
    const a = getAgent(agentId, { owned: true });
    if (restoring.has(a.id)) {
      restoreStarts.prefer(a.id);
      return a.snapshot();
    }
    if (restoredSessionHolds.has(a.id)) throw new Error('This session is still open in another process. It will start here when that process closes.');
    const wasDown = !a.proc;
    a.start();
    // What its last process never took in goes out again, in order.
    if (wasDown && a.proc) a.sendChain = a.sendChain.then(() => a.flushLeftovers()).catch(() => {});
    return a.snapshot();
  },
  /**
   * The Oasis page says what it knows about agents (VillagePresence.tsx), whenever it changes:
   * [{ agentId, avatar, avatarName, thumb, voice, world, place }]. It goes into each agent's card (character.js),
   * and an avatar nobody has described yet gets its description (looks.js).
   */
  async presence({ agents: list } = {}) {
    const reports = Array.isArray(list) ? list.slice(0, 200) : [];
    // Never from a page that read another identity store or an empty one (a test copy's page; 9 Dec 03:06, 49 cards).
    const keyed = reports.map((p) => ({ key: cardKey(p && agents.get(p.agentId)), avatar: p?.avatar }));
    let verdict = judgePresence(keyed, await trueIdentity());
    if (verdict.disagree) verdict = judgePresence(keyed, await trueIdentity(true));
    if (verdict.foreign) {
      if (Date.now() - refusedPresenceLoggedAt > 60_000) { refusedPresenceLoggedAt = Date.now(); hub.log(`presence: not written to the cards: ${verdict.why}`); }
      return { ok: true, data: { agents: 0, refused: verdict.why } };
    }
    let n = 0;
    for (const p of reports) {
      const a = p && agents.get(p.agentId);
      if (!cardKey(a) || !characters.fileFor(cardKey(a))) continue;
      const avatar = typeof p.avatar === 'string' ? p.avatar.replace(/[?#].*$/, '') : undefined;
      if (avatar) looks.want(avatar, p.thumb);
      characters.setFacts(cardKey(a), {
        name: a.name || undefined,
        ...(avatar ? { avatar, look: lookLine(avatar, typeof p.avatarName === 'string' ? p.avatarName : null) } : {}),
        ...(typeof p.voice === 'string' ? { voice: p.voice } : {}),
        ...(typeof p.world === 'string' ? { world: p.world } : {}),
        ...(typeof p.place === 'string' ? { place: p.place } : {}),
      });
      n += 1;
    }
    return { ok: true, data: { agents: n } };
  },
  /** An agent's card: { file, name, role, who, voice, look, avatar, world, home, place, note }. `agent`: id, session or name. */
  getCharacter({ agentId, agent }) {
    const a = findAgent(agentId ?? agent);
    const c = a && characterFor(a);
    if (!c) throw new Error(a ? `${a.name} has no session yet` : `unknown agent ${agentId ?? agent ?? ''}`);
    return { ok: true, data: { agentId: a.id, file: c.card.file, ...c.card.fields, who: c.card.who, note: c.note } };
  },
  /** The owner's or the agent's own words on the card: `role` (one sentence), `who` (a few). It is told again with its next message. */
  setCharacter({ agentId, agent, role, who }) {
    const a = findAgent(agentId ?? agent);
    if (!a?.sessionId) throw new Error(a ? `${a.name} has no session yet` : `unknown agent ${agentId ?? agent ?? ''}`);
    characterFor(a);
    characters.setOwn(cardKey(a), { ...(typeof role === 'string' ? { role } : {}), ...(typeof who === 'string' ? { who } : {}) });
    return commands.getCharacter({ agentId: a.id });
  },
  /**
   * Pictures for an agent, on request: view "look" (its own avatar from the front) or "around" (four pictures of what
   * is around it). Rendered by an open Oasis page, saved as files -> { pictures: [{ path, label, note }] }. Without a
   * page: "look" falls back to the avatar's gallery thumbnail.
   */
  async view({ agentId, agent, view = 'look' }) {
    const a = findAgent(agentId ?? agent);
    if (!a) throw new Error(`unknown agent ${agentId ?? agent ?? ''}`);
    if (view !== 'look' && view !== 'around') throw new Error('view: look or around');
    const pictures = usablePictures(await captureViews(a.id, view));
    if (pictures.length) return { ok: true, data: { pictures: saveViews(a, view, pictures), live: true } };
    if (view === 'look') {
      const card = cardKey(a) ? characters.read(cardKey(a)) : null;
      const avatar = card?.fields.avatar;
      const thumb = avatar ? looks.thumbFor(avatar) : null;
      if (thumb) return { ok: true, data: { pictures: [{ path: thumb.replace(/\\/g, '/'), label: 'thumbnail', note: 'The Oasis is not open in a browser right now: this is your avatar\'s gallery picture, not a live view.' }], live: false } };
    }
    return { ok: false, error: 'no picture: the Oasis is not open in a browser tab right now (it renders them), or this agent has no place in it yet' };
  },
  /** A page's answer to view.request: {requestId, pictures: [{data, mediaType, label, note}]}; none when it cannot. */
  viewFrames({ requestId, pictures }) {
    const w = viewsWaiting.get(requestId);
    if (!w) return { ok: true, late: true };
    if (Array.isArray(pictures) && pictures.length) w.done(pictures);
    else if (--w.left <= 0) w.done(null);
    return { ok: true };
  },
  // ---- schedules (schedule.js): the HTTP API takes the same commands (POST /api/cmd), so Anorak can set them.
  /**
   * An agent's recurring wake-up: every off | hourly | 3h | 6h | daily | weekly, at "HH:MM" (daily, weekly; for the
   * intervals the first slot of the day), day 0-6 or a name (weekly, 0 = Sunday), prompt (its standing prompt; ""
   * goes back to the default). Fields left out keep their value.
   */
  setSchedule({ agentId, agent, every, at, day, prompt, fresh }, _ws, ctx) {
    const a = scheduleAgent(agentId ?? agent);
    wakeSetter(a, ctx);
    const old = a.schedule || {};
    if (every !== undefined && !EVERY.includes(every)) throw new Error(`every: one of ${EVERY.join(', ')}`);
    // fresh cuts its working context at every wake-up: the same who-may as newThread (the agent itself, the owner or a
    // named sender). Switching it off is open to anyone (it keeps context).
    if (fresh === true && !old.fresh && ctx) {
      const o = resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() });
      if (!(o.kind === 'owner' || o.kind === 'sender' || (o.kind === 'agent' && o.id === a.id))) throw new Error(`a new thread at each wake-up for ${a.name} is asked by ${originWords(o)}: only ${a.name} itself, the owner or a named sender may set it`);
    }
    const dayIndex = typeof day === 'string' ? ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(day.trim().toLowerCase().slice(0, 3)) : day;
    const next = normalizeSchedule({
      every: every ?? old.every ?? 'off',
      at: at ?? old.at,
      day: dayIndex ?? old.day,
      prompt: prompt !== undefined ? prompt : old.prompt,
      fresh: fresh !== undefined ? fresh === true : old.fresh === true,
      // A new rhythm starts now: slots before this moment never fire. Only the prompt changed: the rhythm goes on.
      since: every !== undefined || at !== undefined || day !== undefined ? now() : old.since,
    }, now());
    a.schedule = next;
    hub.log(`[${a.name}] schedule: set to ${describeSchedule(next)}${prompt !== undefined ? ' (its prompt changed)' : ''} (asked by ${scheduleAsker(ctx)})`);
    a.persist();
    a.emit('schedule', { schedule: next });
    scheduleSnapshot();
    return { ok: true, data: scheduleView(a) };
  },
  /**
   * A video to watch (watch-video.js): { agent, title, file, until? }. file: a video file on this machine (full path)
   * or an http(s) URL; until: its last useful day, YYYY-MM-DD. Made by the agent itself (me.mjs video), a named sender
   * (a watcher, for its foreman, when the build is done) or the owner; never by another agent for someone else. Shown
   * in the maker's thread at once; the engine then decides when it follows him.
   */
  /** One line of what it did, for a player (shipped.js; me.mjs shipped). Only the agent itself, the owner or a named sender. */
  shipped({ agentId, agent, line, area }, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window: only agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : { kind: 'owner', via: 'oasis' };
    if (!(o.kind === 'owner' || o.kind === 'sender' || (o.kind === 'agent' && o.id === a.id))) throw new Error(`a shipped line for ${a.name} is written by ${originWords(o)}: only ${a.name} itself, the owner or a named sender may`);
    const c = cleanShipped({ line, area });
    if (c.error) throw new Error(c.error);
    // At most 20 a day per agent (Merge Goat's NIT on 36a55b67: a looping agent would fill Mindcraft).
    if (readShipped(SHIPPED_DIR).filter((x) => x.agentId === a.id).length >= 20) throw new Error(`${a.name} has 20 shipped lines today already: keep the rest for tomorrow, or say it in one line`);
    const e = appendShipped(SHIPPED_DIR, { at: Date.now(), agentId: a.id, name: a.name, line: c.line, area: c.area });
    broadcast({ type: 'shipped', entry: e });
    return { ok: true, data: e };
  },
  /** The mission an agent works on now (me.mjs mission <file or stem> | none). Only the agent itself or the owner. */
  mission({ agentId, agent, mission }, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window: only agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : { kind: 'owner', via: 'oasis' };
    if (!(o.kind === 'owner' || (o.kind === 'agent' && o.id === a.id))) throw new Error(`${a.name}'s mission is set by ${a.name} itself or by the owner`);
    const stem = mission === 'none' || mission === null ? 'none' : missionStem(mission);
    if (stem !== 'none' && !validStem(stem)) throw new Error('mission is a file name or stem, or none');
    const v = missionState.set(a.id, stem, 'said');
    return { ok: true, data: { agent: a.name, mission: v ? v.mission : null } };
  },
  /**
   * An agent lowers its own valor on a mission (me.mjs valor <0..3> [--mission <stem>] [--why "<text>"]; the owner's
   * spec of 7 Dec: "agents may set their own valor lower when they messed up"). Only the agent itself, only lower;
   * the owner sets any valor from his page (/api/village/valor). Without a mission: the one its work counts on now.
   */
  valor({ agentId, agent, mission, valor, why }, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window: only agents the Oasis runs` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : { kind: 'owner', via: 'oasis' };
    if (!(o.kind === 'agent' && o.id === a.id)) throw new Error(`${a.name}'s own valor is lowered by ${a.name} itself; the owner sets valor on his Mindcraft page`);
    const stem = mission ? missionStem(mission) : missionState.get(a.id)?.mission;
    if (!stem) throw new Error('no mission: name one with --mission <file or stem>, or set yours first with me.mjs mission');
    const r = lowerOwnValor(path.join(MISSION_DATA, 'mission-valor.local.json'), { mission: stem, agentId: a.id, valor: Number(valor), at: Date.now(), why });
    hub.log(`[${a.name}] lowered its own valor on ${r.mission}: ${r.was} -> ${r.valor}${why ? ` (${String(why).slice(0, 120)})` : ''}`);
    return { ok: true, data: { agent: a.name, ...r } };
  },
  shippedDay({ day } = {}) { return readShipped(SHIPPED_DIR, day || undefined); },
  videoToWatch({ agentId, agent, title, file, until }, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a || a.kind !== 'owned') throw new Error(a ? `${a.name} runs in another window: only agents the Oasis runs bring videos` : `unknown agent ${agentId ?? agent ?? ''}`);
    const o = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : { kind: 'owner', via: 'oasis' };
    if (!(o.kind === 'owner' || o.kind === 'sender' || (o.kind === 'agent' && o.id === a.id))) throw new Error(`a video for ${a.name} is brought by ${originWords(o)}: only ${a.name} itself, the owner or a named sender (its watcher) may`);
    const t = cleanTitle(title);
    const expiresOn = cleanDay(until);
    const f = String(file ?? '').trim();
    let where;
    if (/^https?:\/\/[^\s"'<>]+$/i.test(f) && f.length <= 2000) where = { url: f };
    else {
      if (!f || !path.isAbsolute(f)) throw new Error('file: the video file by its full path, or an http(s) URL');
      let real;
      try { real = fs.realpathSync(f); } catch { throw new Error(`file not found: ${f}`); }
      if (!fs.statSync(real).isFile()) throw new Error(`not a file: ${f}`);
      if (!VIDEO_EXT.includes(path.extname(real).toLowerCase())) throw new Error(`not a video (${VIDEO_EXT.join(' ')}): ${f}`);
      where = { path: real };
    }
    const key = agentKeyOf(a);
    // A file he has watched or dismissed is never offered again, under any record or agent.
    const closedAs = closedVideos.find((c) => c.key === videoKey(where));
    if (closedAs) { hub.log(`[${a.name}] video "${t}": already ${closedAs.state} (${closedAs.title}), not offered again`); return { ok: true, data: { id: null, state: closedAs.state, already: true, closed: true } }; }
    const same = videoRecords.find((r) => r.agentKey === key && !r.watchedAt && ((where.url && r.url === where.url) || (where.path && r.path && r.path.toLowerCase() === where.path.toLowerCase())));
    if (same) { refreshVideos(); return { ok: true, data: { id: same.id, state: videoStates.get(same.id) || 'waiting', already: true } }; }
    const rec = { id: `video-${randomUUID().slice(0, 8)}`, agentKey: key, title: t, ...where, expiresOn, madeAt: now(), by: originWords(o), stays: true };
    videoRecords.push(rec);
    if (!broughtVideo.includes(key)) broughtVideo = [...broughtVideo, key].slice(-500);
    saveVideos();
    // In the maker's thread at once, as a sent file plays there.
    const toolUseId = `watch-${rec.id}`;
    hub.emit(a.id, 'tool.start', { toolUseId, name: 'SendUserFile', input: { title: t, ...(expiresOn ? { until: expiresOn } : {}) }, summary: `a video to watch: ${t}`, parentToolUseId: null });
    const fileUrl = videoFileUrl(rec);
    const attachments = rec.path ? [{ id: fileUrl.slice('/file/'.length), name: path.basename(rec.path), size: fs.statSync(rec.path).size, isImage: false, mediaType: VIDEO_TYPES[path.extname(rec.path).toLowerCase()] || null }] : [];
    hub.emit(a.id, 'tool.end', { toolUseId, name: 'SendUserFile', isError: false, output: rec.url ? `A video to watch: ${t} (${rec.url})` : `A video to watch: ${t}`, parentToolUseId: null, ...(attachments.length ? { attachments } : {}) });
    hub.log(`[${a.name}] video to watch: "${t}"${expiresOn ? ` until ${expiresOn}` : ''} (${rec.url || path.basename(rec.path)}; brought by ${originWords(o)})`);
    noteOwner({ kind: 'done', agentId: a.id, agentName: a.name, text: `${a.name} has a video for you: ${t}${expiresOn ? ` (until ${expiresOn})` : ''}.`, ref: `video|${rec.id}` });
    refreshVideos();
    return { ok: true, data: { id: rec.id, state: videoStates.get(rec.id), file: fileUrl } };
  },
  /** 'Later' is gone (the owner 6 Dec): an older page's button gets one line and nothing changes. */
  watchLater() {
    throw new Error("'Later' is gone: uncheck 'come to me when done' and it goes home (or keep it with you)");
  },
  /** He has watched it (the page: played 30 s, or to its end): closed, never offered again; its maker stays with him
   *  until he releases it (the owner 6 Dec), except an older record's, which goes home as it did then. */
  watchSeen({ agentId, agent, videoId }, ws, ctx) {
    ownerOnly(ws, ctx, 'marking a video watched');
    const r = findVideo({ agentId, agent, videoId });
    if (!r.watchedAt) { r.watchedAt = now(); closedVideos = closeVideo(closedVideos, r, 'watched', r.watchedAt); saveVideos(); hub.log(`video "${r.title}": watched`); }
    refreshVideos();
    return { ok: true, data: { id: r.id, state: videoStates.get(r.id) || 'watched' } };
  },
  /**
   * He sends its maker home (the owner 6 Dec: he unchecks 'come to me when done' and closes its panel, or unchecks it
   * with the panel closed, Anorak's guard): { agentId } (its videos with him now) or { videoId }. Home for good for those
   * videos; one he has not watched closes as dismissed, never offered again; it stays in the thread.
   */
  watchRelease({ agentId, agent, videoId }, ws, ctx) {
    ownerOnly(ws, ctx, 'sending an agent home');
    let list;
    if (videoId) list = [findVideo({ agentId, agent, videoId })];
    else {
      const a = findAgent(agentId ?? agent);
      if (!a) throw new Error(`unknown agent ${agentId ?? agent ?? ''}`);
      list = videoRecords.filter((r) => r.agentKey === agentKeyOf(a) && ['following', 'waiting', 'later'].includes(videoStates.get(r.id)));
    }
    for (const r of list) {
      if (r.releasedAt) continue;
      r.releasedAt = now();
      if (!r.watchedAt && !r.dismissedAt) { r.dismissedAt = r.releasedAt; closedVideos = closeVideo(closedVideos, r, 'dismissed', r.dismissedAt); }
      hub.log(`video "${r.title}": released (${r.watchedAt ? 'watched' : 'not watched, dismissed'}), its maker goes home`);
    }
    if (list.length) saveVideos();
    refreshVideos();
    return { ok: true, data: { released: list.map((r) => r.id) } };
  },
  /** He sends it off for good (an older page's Send home): released, closed like watched, never offered again. */
  watchDismiss({ agentId, agent, videoId }, ws, ctx) {
    ownerOnly(ws, ctx, 'dismissing a video');
    const r = findVideo({ agentId, agent, videoId });
    if (!r.watchedAt && !r.dismissedAt) { r.dismissedAt = now(); closedVideos = closeVideo(closedVideos, r, 'dismissed', r.dismissedAt); hub.log(`video "${r.title}": dismissed`); }
    if (!r.releasedAt) r.releasedAt = now();
    saveVideos();
    refreshVideos();
    return { ok: true, data: { id: r.id, state: r.watchedAt ? 'watched' : 'dismissed' } };
  },
  /**
   * Whether an agent comes to him by its role ('come to me when done' green, the owner 6 Dec): { agentId, on: true |
   * false | null (back to the default: on for an agent that has brought a video, never Anorak or Tyler) }. The owner, a
   * named sender or Anorak.
   */
  setComes({ agentId, agent, on } = {}, _ws, ctx) {
    const a = findAgent(agentId ?? agent);
    if (!a) throw new Error(`unknown agent ${agentId ?? agent ?? ''}`);
    const asker = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : { kind: 'owner', via: 'oasis' };
    const lead = isLead(asker);
    if (!(asker.kind === 'owner' || asker.kind === 'sender' || lead)) throw new Error(`whether ${a.name} comes to him is set by the owner, a named sender or Anorak, not ${originWords(asker)}`);
    const key = agentKeyOf(a);
    const next = { ...comesSet };
    if (on === true || on === false) next[key] = on; else delete next[key];
    comesSet = next;
    saveVideos();
    hub.log(`[${a.name}] comes to him by its role: ${comesOf(a) ? 'yes' : 'no'}${on === true || on === false ? '' : ' (default)'} (set by ${originWords(asker)})`);
    scheduleSnapshot();
    return { ok: true, data: { comes: comesOf(a) } };
  },
  /** His log, newest first: { limit?, since? } -> [{ id, at, kind: needs | done | broke, agentId, agentName, text }]. Read-only. */
  ownerLog({ limit, since } = {}) {
    return { ok: true, data: ownerLogView(ownerLog, { limit: Number(limit) || 100, since: Number(since) || 0 }) };
  },
  /** Every video record with its state now. */
  listVideos() {
    refreshVideos();
    return { ok: true, data: videoRecords.map((r) => ({ ...r, state: videoStates.get(r.id), file: videoFileUrl(r) })) };
  },
  /** A one-off or repeating appointment: at ("16:20", "wed 16:20", "2026-11-25 16:20", "in 30m", ms), repeat (daily, weekly), note, prompt, by. */
  addAppointment({ agentId, agent, at, repeat, note, prompt, by: said }, _ws, ctx) {
    const a = scheduleAgent(agentId ?? agent);
    const asker = wakeSetter(a, ctx);
    const by = wakeSetBy(asker, said);
    if (repeat != null && repeat !== '' && !REPEATS.includes(repeat)) throw new Error(`repeat: ${REPEATS.join(' or ')} (or leave it out)`);
    const appt = { ...normalizeAppointment({ at, repeat, note, prompt, by }, now()), ...setByOther(asker, a) };
    if (appt.at < now() - 60_000) throw new Error(`that time has passed (${new Date(appt.at).toString().slice(0, 21)})`);
    if (a.appointments.length >= 50) throw new Error('50 appointments at most per agent');
    a.appointments = [...a.appointments, appt].sort((x, y) => x.at - y.at);
    a.persist();
    a.emit('schedule', { appointment: appt });
    hub.log(`[${a.name}] schedule: ${appointmentLabel(appt)}${by ? ` (set by ${by})` : ''} (asked by ${scheduleAsker(ctx)})`);
    scheduleSnapshot();
    return { ok: true, data: { appointment: { ...appt, label: appointmentLabel(appt) }, ...scheduleView(a) } };
  },
  /** appointmentId, as the page says it: over a socket `id` is the message's own number, so his page's x never found one. */
  removeAppointment({ agentId, agent, id: given, appointmentId }, _ws, ctx) {
    const id = appointmentId ?? given;
    const a = scheduleAgent(agentId ?? agent);
    wakeSetter(a, ctx);
    const gone = a.appointments.find((x) => x.id === id);
    const before = a.appointments.length;
    a.appointments = a.appointments.filter((x) => x.id !== id);
    if (a.appointments.length === before) throw new Error(`no appointment ${id} for ${a.name}`);
    // Logged like an add, with who asked (1 Dec: a removed appointment left no line in the log).
    hub.log(`[${a.name}] schedule: removed ${gone ? appointmentLabel(gone) : id} (asked by ${scheduleAsker(ctx)})`);
    a.persist();
    a.emit('schedule', { removed: id });
    scheduleSnapshot();
    return { ok: true, data: scheduleView(a) };
  },
  /** Wake an agent now, the schedule's way (a one-off appointment at this minute): when it is idle, or after its turn. */
  /**
   * Wake an agent now. fresh: true starts it on a new thread first (newThread; it must be between turns). The answer
   * carries appointmentId and since: give them to wakeStatus to learn how that turn went.
   */
  async wakeNow({ agentId, agent, prompt, note, by: said, fresh }, _ws, ctx) {
    const a = scheduleAgent(agentId ?? agent);
    const asker = wakeSetter(a, ctx);
    const by = wakeSetBy(asker, said);
    hub.log(`[${a.name}] schedule: woken now${fresh ? ' on a new thread' : ''}${by ? ` (set by ${by})` : ''} (asked by ${scheduleAsker(ctx)})`);
    if (fresh) await commands.newThread({ agentId: a.id, why: note || 'woken on a new thread' }, _ws, ctx);
    const since = now();
    const appt = { ...normalizeAppointment({ at: since, note: note || 'woken now', prompt: prompt || a.schedule?.prompt || DEFAULT_PROMPT, by }, since), ...setByOther(asker, a) };
    a.appointments = [...a.appointments, appt];
    a.persist();
    const result = scheduler.check(a);
    return { ok: true, data: { result: result || 'waiting', appointmentId: appt.id, since, sessionId: a.sessionId, ...scheduleView(a) } };
  },
  /**
   * How a wake-up's turn went (schedule.js wakeState), for whoever woke it: { state: queued | running | limit | done |
   * needs-decision | crash, reason, at, until? }. appointmentId and since come from wakeNow.
   */
  wakeStatus({ agentId, agent, appointmentId, since }) {
    const a = scheduleAgent(agentId ?? agent);
    const t = Number(since) || 0;
    // The engine restarted after the wake was asked and before it went out of this run: it is not coming.
    if (t && t < ENGINE_STARTED_AT && !(typeof a.wakeSentAt === 'number' && a.wakeSentAt >= t) && !(appointmentId && a.appointments.some((x) => x.id === appointmentId))) {
      return { ok: true, data: { state: 'crash', reason: 'the engine restarted after this wake-up; wake it again', at: ENGINE_STARTED_AT, agentId: a.id, sessionId: a.sessionId } };
    }
    return { ok: true, data: { ...wakeState(a, { appointmentId: appointmentId || null, since: t }, now()), agentId: a.id, sessionId: a.sessionId } };
  },
  /** Every owned agent's schedule, appointments and next wake-up, with the settings. */
  listSchedules() {
    return { ok: true, data: { settings: scheduler.settings, defaultPrompt: DEFAULT_PROMPT, now: now(), agents: ownedAgents().map(scheduleView) } };
  },
  /** Quiet hours ({ from, to } or null for none) and the daily cap of recurring wake-ups per agent. */
  scheduleSettings({ quiet, dailyCap } = {}, _ws, ctx) {
    const patch = {};
    if (quiet !== undefined) patch.quiet = quiet;
    if (dailyCap !== undefined) patch.dailyCap = dailyCap;
    if (Object.keys(patch).length && ctx) { const why = wakeSettingsRefusal(resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() })); if (why) throw new Error(why); }
    if (Object.keys(patch).length) hub.log(`schedule settings: ${JSON.stringify(patch)} (asked by ${scheduleAsker(ctx)})`);
    const settings = Object.keys(patch).length ? scheduler.setSettings(patch) : scheduler.settings;
    return { ok: true, data: { settings, defaultPrompt: DEFAULT_PROMPT } };
  },
  /** An agent writes to the owner on Telegram (scripts/tell.mjs), once in a while. */
  tellOwner({ agentId, agent, text }) {
    const a = findAgent(agentId ?? agent);
    if (!a) throw new Error(`unknown agent ${agentId ?? agent ?? ''}`);
    if (!telegram) throw new Error('the Telegram line is not running in this engine');
    return { ok: true, data: telegram.tell(a.id, a.name, text) };
  },
  // ---- Claude accounts (accounts.js): never a token here, only ids and labels.
  /** The accounts, which one is the village default, how full each is, which are out until when. */
  listAccounts() { return { ok: true, data: accounts.view() }; },
  /** The village's account: "auto" (the one whose week ends first) or an account id. Applies from each agent's next turn. */
  /** Ask every account marked out with one tiny turn now (the HUD's "check now", agents, scripts). */
  async checkAccounts() { const checked = await checkOutAccounts({ asked: true }); return { ok: true, data: { checked, ...accounts.view() } }; },
  /** Which accounts have a Chrome connected, checked now (one tiny turn per full-login account). */
  async checkBrowsers() { const checked = await checkAllBrowsers({ force: true }); return { ok: true, data: { checked } }; },
  /** Read every account's usage now (one tiny turn each whose figures are older than 15 minutes). */
  async refreshUsage() { const read = await freshenAccounts({ force: true }); return { ok: true, data: { read, ...accounts.view() } }; },
  setDefaultAccount({ account }) { return { ok: true, data: { villageDefault: accounts.setVillageDefault(account), ...accounts.view() } }; },
  /** Pin one agent to an account (null: back to the village's choice). An idle agent moves now. */
  setAccount({ agentId, agent, account }) {
    const a = scheduleAgent(agentId ?? agent);
    const pin = account && account !== 'auto' ? String(account) : null;
    if (pin && !accounts.get(pin)) throw new Error(`no account "${pin}" (${accounts.all().map((x) => x.id).join(', ')})`);
    a.accountPin = pin;
    a.persist();
    const want = hub.chooseAccount(a);
    if (a.proc && a.isIdle() && want && want.id !== a.accountId) a.sendChain = a.sendChain.then(() => a.switchAccount('pinned by the owner')).catch(() => {});
    else if (a.resting && want && want.id !== a.accountId) void a.restElsewhere('pinned by the owner');
    scheduleSnapshot();
    return { ok: true, data: { agentId: a.id, accountPin: pin, account: want } };
  },
  /** Test engines only (OASIS_FAKE_CLOCK=1): move the schedules' clock. advanceMs adds; at sets it to that time. */
  clock({ advanceMs, at } = {}) {
    if (!FAKE_CLOCK) throw new Error('the clock can only be moved in a test engine (OASIS_FAKE_CLOCK=1)');
    if (typeof advanceMs === 'number') clock.offset += advanceMs;
    if (at !== undefined) { const t = parseWhen(at, now()); if (t === null) throw new Error('at: a time'); clock.offset = t - Date.now(); }
    scheduler.tick();
    void accountsTick();
    accountsChanged();
    scheduleSnapshot();
    return { ok: true, data: { now: now(), iso: new Date(now()).toString() } };
  },
  /** This start: when, how the last run ended, who was told to carry on, the line the HUD shows. */
  restartInfo: () => restartInfo(),

  async observe({ sessionPath, name }) {
    if (!sessionPath || !isTranscriptPath(sessionPath)) throw new Error('sessionPath must be a .jsonl under ~/.claude/projects');
    const existing = [...agents.values()].find((a) => a.kind === 'observer' && a.sessionPath.toLowerCase() === path.resolve(sessionPath).toLowerCase());
    if (existing) return existing.snapshot();
    const obs = new Observer({ id: newId('obs'), name, sessionPath, identity: watchedIdentity(sessionPath) }, hub);
    addAgent(obs);
    await obs.start();
    persistWatched();
    scheduleSnapshot();
    return obs.snapshot();
  },
  unobserve({ agentId }) { return commands.kill({ agentId }); },

  history({ agentId }) { return backlog.get(agentId) || []; },
  /** The Telegram line's state; {pings: true|false} switches pings. */
  telegram(args) { return telegram ? telegram.command(args) : { enabled: false }; },

  /**
   * The session's past before `before` (a transcript byte offset from an event's `at`; null = the end of the file), or
   * before the line of tool use `anchor` (owned agents' live entries have no offset). Read from the transcript, no API
   * call. -> {events (history: true, each with `at`), from (where the next piece ends), done (reached the first line)}
   */
  olderHistory({ agentId, before = null, anchor = null, minEvents, maxBytes }) {
    const a = getAgent(agentId);
    const opts = {
      minEvents: Math.max(1, Math.min(Number(minEvents) || 150, 2000)),
      maxBytes: Math.max(64 * 1024, Math.min(Number(maxBytes) || 4 * 1024 * 1024, 32 * 1024 * 1024)),
    };
    const readStore = (file, acp, off, anch = null) => (acp
      ? readOlderFromLog(file, a.id, { before: typeof off === 'number' ? off : null, anchor: typeof anch === 'string' ? anch : null, ...opts })
      : readOlderHistory(file, a.id, { before: typeof off === 'number' ? off : null, anchor: typeof anch === 'string' ? anch : null, ...opts }));
    // The store it runs on now. An ACP agent: its own thread log (thread-log.js), the same pieces and cursor as a transcript.
    const readCurrent = () => {
      const log = a instanceof HermesAgent ? threadLogFile(THREAD_LOG_DIR, a.id) : null;
      if (log && logHasEvents(log)) return readStore(log, true, slotOf(before) === 0 ? before : null, anchor);
      const file = a.sessionPath || a.transcriptPath || (a.sessionId ? findSessionFile(a.sessionId, a.cwd) : null);
      if (!file || !fs.existsSync(file)) {
        // Nothing of its own yet (it has just moved): its earlier stretches are still there to read.
        if ((a.stretches || []).length) return { events: [], from: 0, done: true };
        throw new Error('no transcript for this agent yet');
      }
      return readStore(file, false, slotOf(before) === 0 ? before : null, anchor);
    };
    const out = olderAcross({
      agentId: a.id, before, currentRuntime: a.runtime || 'claude', readCurrent, stretches: a.stretches,
      read: (file, runtime, off) => readStore(file, runtime !== 'claude', off),
    });
    return { ...out, events: out.events.map((e) => withThreadFileLinks(e, a)) };
  },

  // Graceful stop that works on Windows too (signals from another process can't be caught there).
  shutdown() { setTimeout(() => shutdown('shutdown command'), 50); return { ok: true }; },
};

// ------------------------------------------------------------------ one writer per session
// A session is its transcript; whichever process has it open holds the pen. Two holders each keep their own copy of
// the conversation in memory and branch the transcript. "Move here" stops the other (idle) holder and resumes the
// same session here; when the session is opened somewhere else again (the owner types in the desktop app), the
// Oasis lets go and watches the transcript instead. Both sides resume from the file, so neither loses a turn.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The note is a file anyone here can write, and this goes into lines the engine signs: a few plain characters of it only.
const where = (e) => (e.entrypoint === 'claude-desktop' ? 'the desktop app' : e.entrypoint === 'cli' ? 'a terminal' : String(e.entrypoint || e.kind || '').replace(/[^\w .-]+/g, ' ').trim().slice(0, 40) || 'another process');
/** Sessions a summon is looking at right now (spawnAgent). */
const summoning = new Set();

function isClaudeProcess(pid) {
  try {
    const out = process.platform === 'win32'
      ? execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true })
      : execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' });
    return /(^|[\\/",])(claude|node)(\.exe)?"?(,|\s|$)/im.test(out);
  } catch { return false; }
}

/** Who else really has a session open (session-holders.js): not a process of this engine, not a note left behind. */
const holders = new SessionHolders({ entries: readLiveEntries, read: readProcess, alive: pidAlive, looksLikeClaude: isClaudeProcess, log: (m) => hub.log(m) });

/** Who a watched session belongs to, when the engine let go of it earlier (kept-agents.js). */
function watchedIdentity(sessionPath) {
  try { return keptAgent(KEPT_AGENTS_FILE, path.basename(sessionPath, '.jsonl'))?.spec.identity || null; } catch { return null; }
}

async function stopOtherHolders(sessionId) {
  // The registry flips to idle a moment after a turn ends, so give a busy holder a few seconds first.
  const patience = Date.now() + 6000;
  let others;
  for (;;) {
    others = await holders.strangers(sessionId, { sure: true });
    // Known by its name only (a slow PC): a leftover note's number may belong to any node program (Merge Goat on 64494048).
    if (others.some((e) => e.unchecked)) { if (Date.now() > patience) throw new Error('could not check who holds this session: try again in a moment'); await sleep(300); continue; }
    const busy = others.find((e) => e.status && e.status !== 'idle');
    if (!busy) break;
    if (Date.now() > patience) throw new Error(`it is working in ${where(busy)} right now (${busy.status}); move it when it is done`);
    await sleep(300);
  }
  for (const e of others) {
    if (!isClaudeProcess(e.pid)) throw new Error(`pid ${e.pid} does not look like a claude process; not stopping it`);
    hub.log(`move: stopping ${where(e)} (pid ${e.pid}), which holds session ${sessionId.slice(0, 8)}`);
    try { process.kill(e.pid); } catch (err) { if (err.code !== 'ESRCH') throw err; }
  }
  const until = Date.now() + 8000;
  while (others.some((e) => pidAlive(e.pid))) {
    if (Date.now() > until) throw new Error('the other process did not stop');
    await sleep(150);
  }
}

const releasing = new Set();
/** Agents coming back at start whose last process may still be going away (waitOutOrphan): not "opened elsewhere". */
const restoring = new Set();
async function letGoOfSessionsOpenElsewhere() {
  // Not a stand-in (unbuilt.js): it writes to no session, and letting go of it would take its saved entry away (Hacker, 26 Dec).
  const owned = ownedAgents().filter((a) => !a.unbuilt);
  if (!owned.length) return;
  const entries = readLiveEntries();
  await Promise.all(owned.map(async (a) => {
    const sessionId = a.sessionId;
    const free = () => agents.get(a.id) === a && a.sessionId === sessionId && !a.forkPending() && !hub.restoreSessionHeld(a.id);
    if (!sessionId || releasing.has(a.id) || !free() || !holders.candidates(sessionId, entries).length) return;
    releasing.add(a.id);
    try {
      const [other] = await holders.strangers(sessionId);
      if (!other || !free()) return;
      hub.log(`[${a.name}] session ${sessionId.slice(0, 8)} was opened in ${where(other)} (pid ${other.pid}): letting go, watching it instead`);
      const sessionPath = findSessionFile(sessionId, a.cwd);
      try {
        if (keepSchedule(KEPT_SCHEDULES_FILE, a)) hub.log(`[${a.name}] schedule: kept aside (${describeSchedule(a.schedule)}, ${a.appointments.length} appointment(s)); it comes back when the Oasis drives this session again`);
      } catch (e) { hub.log(`[${a.name}] schedule: could not keep it aside: ${e.message}`); }
      let kept = false;
      try { kept = keepAgent(KEPT_AGENTS_FILE, a, { waiting: journal.queuedFor(a.id) }); } catch (e) { hub.log(`[${a.name}] could not be kept aside: ${e.message}`); }
      commands.kill({ agentId: a.id, now: true });
      if (sessionPath) await commands.observe({ sessionPath, name: a.name });
      tellLetGo(a, other, kept);
    } catch (e) {
      hub.log(`[${a.name}] letting go failed: ${e.message}`);
    } finally {
      releasing.delete(a.id);
    }
  }));
}
/** One line to the lead agent, or into the owner's log when it is the lead itself (24 Dec: Tyler was away for an hour and nobody knew). */
function tellLetGo(a, other, kept) {
  const line = `${a.name} no longer runs in the Oasis: the same thread was opened in ${where(other)} (process ${other.pid}). It is only watched now and answers nobody.${kept ? ` Closed there, a summon of session ${a.sessionId} in ${a.cwd} brings back the same agent.` : ''}`;
  const lead = ownedAgents().find((x) => x.id !== a.id && isLead({ kind: 'agent', id: x.id, name: x.name }));
  if (!lead) { noteOwner({ kind: 'broke', text: `${a.name} was opened in ${where(other)} and no longer runs in the Oasis.`, agentName: a.name }); return; }
  void Promise.resolve().then(() => commands.send({ agentId: lead.id, text: line, source: 'engine' })).catch((e) => hub.log(`[${a.name}] the lead could not be told: ${e.message}`));
}
// Only when spawns are direct: through the cmd.exe fallback our own claude pid is unknown and would look foreign.
if (!resolveClaude().shell) setInterval(() => { void letGoOfSessionsOpenElsewhere(); }, 2000).unref();
else hub.log('claude runs through cmd.exe: the one-writer watch is off');

// ------------------------------------------------------------------ a video to watch
// watch-video.js (the owner 2 Dec 08:42, Anorak 08:44, Summoner's page half): one record per finished video; the
// engine decides who follows him (at most three, soonest expiry first), the page marks watched or 'later'.
const WATCH_FILE = process.env.OASIS_WATCH_FILE || path.join(path.dirname(ROSTER_FILE), 'agent-engine.watch.local.json');
// ─── His log: what concerns him, newest first (owner-log.js; Anorak 5 Dec 21:10, mission agents-log) ───
const OWNER_LOG_FILE = process.env.OASIS_OWNER_LOG_FILE || path.join(path.dirname(ROSTER_FILE), 'agent-engine.owner-log.local.json');
let ownerLog = [];
try { const j = JSON.parse(fs.readFileSync(OWNER_LOG_FILE, 'utf8')); if (Array.isArray(j?.entries)) ownerLog = j.entries.filter((e) => e && typeof e.text === 'string'); } catch { /* none yet */ }
/** One line for his log ({ kind: needs | done | broke, text, agentId?, agentName?, ref? }); saved, and sent to his pages. */
function noteOwner(fields) {
  const before = ownerLog.length;
  const entry = logEntry({ ...fields, at: now() });
  ownerLog = addEntry(ownerLog, entry);
  if (!entry || (ownerLog.length === before && !ownerLog.includes(entry))) return;
  try { const tmp = `${OWNER_LOG_FILE}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify({ v: 1, entries: ownerLog }, null, 1)); fs.renameSync(tmp, OWNER_LOG_FILE); } catch (e) { hub.log(`owner log: could not save: ${e.message}`); }
  broadcast({ type: 'ownerlog', entry });
}
const VIDEO_TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska' };
let videoRecords = [];
// Video files he has watched or dismissed, never offered again under any record (Anorak's mission, 5 Dec, watch in the
// thread): kept apart from the records, which are pruned after a week.
let closedVideos = [];
// Comes to him by its role: what was set per agent key, and the agents that have brought a video (watch-video.js comesByRole).
let comesSet = {};
let broughtVideo = [];
try {
  const j = JSON.parse(fs.readFileSync(WATCH_FILE, 'utf8'));
  if (Array.isArray(j?.records)) videoRecords = j.records.filter((r) => r && typeof r.id === 'string' && typeof r.agentKey === 'string');
  if (Array.isArray(j?.closed)) closedVideos = j.closed.filter((c) => c && typeof c.key === 'string' && c.key);
  if (j?.comes && typeof j.comes === 'object') for (const [k, v] of Object.entries(j.comes)) if (typeof v === 'boolean') comesSet[k] = v;
  if (Array.isArray(j?.brought)) broughtVideo = j.brought.filter((k) => typeof k === 'string');
  for (const r of videoRecords) if (!broughtVideo.includes(r.agentKey)) broughtVideo.push(r.agentKey);
  // Records watched before this list existed close their files too.
  for (const r of videoRecords) if (r.watchedAt && !closedVideos.some((c) => c.key === videoKey(r))) closedVideos = closeVideo(closedVideos, r, 'watched', r.watchedAt);
} catch { /* none yet */ }
function saveVideos() {
  const tmp = `${WATCH_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, records: videoRecords, closed: closedVideos, comes: comesSet, brought: broughtVideo }, null, 1));
  fs.renameSync(tmp, WATCH_FILE);
}
/** What the page plays: the engine's own /file/<id> for a file here, or the record's http(s) URL. */
function videoFileUrl(r) {
  if (r.url) return r.url;
  return r.path ? `/file/${registerAttachment(r.path, VIDEO_TYPES[path.extname(r.path).toLowerCase()] || null, false)}` : null;
}
const agentKeyOf = (a) => String(a.identity || a.sessionId || a.id);
// (A snapshot taken before the watch file has loaded says no, never throws.)
function comesOf(a) { try { if (a.kind !== 'owned') return false; const k = agentKeyOf(a); return comesByRole(comesSet[k], broughtVideo.includes(k), a.name); } catch { return false; } }
let videoStates = new Map();
function refreshVideos() {
  const before = videoRecords.length;
  videoRecords = pruneRecords(videoRecords, now());
  // An open record whose file he has already watched or dismissed (another record, the same file) closes as that.
  let closedNow = 0;
  for (const r of videoRecords) {
    if (r.watchedAt || r.dismissedAt) continue;
    const c = closedVideos.find((x) => x.key === videoKey(r));
    if (c) { if (c.state === 'watched') r.watchedAt = now(); else r.dismissedAt = now(); closedNow++; hub.log(`video "${r.title}": already ${c.state} (the same file as "${c.title}"), not offered again`); }
  }
  if (videoRecords.length !== before || closedNow) { try { saveVideos(); } catch (e) { hub.log(`videos: could not save: ${e.message}`); } }
  const prev = videoStates;
  videoStates = watchStates(videoRecords, now());
  for (const r of videoRecords) {
    const was = prev.get(r.id);
    const is = videoStates.get(r.id);
    if (was && was !== is) hub.log(`video "${r.title}" (${r.agentKey.slice(0, 8)}): ${was} -> ${is}`);
  }
  let changed = false;
  for (const a of ownedAgents()) {
    const view = watchViewFor(agentKeyOf(a), videoRecords, videoStates, videoFileUrl);
    if (JSON.stringify(view) !== JSON.stringify(a.watch ?? null)) {
      a.watch = view;
      hub.emit(a.id, 'watch', { watch: view });
      changed = true;
    }
  }
  if (changed) scheduleSnapshot();
}
setTimeout(() => refreshVideos(), 2000).unref();
setInterval(() => refreshVideos(), 30_000).unref();
/** The owner's own act (his page): only he marks a video watched or sends its maker home for a while. */
function ownerOnly(ws, ctx, what) {
  const o = ctx ? resolveOrigin({ ctx, agents: ownedAgents(), senders: readSenders() }) : (ws?.oasisPage ? { kind: 'owner', via: 'page' } : { kind: 'owner', via: 'oasis' });
  if (o.kind !== 'owner') throw new Error(`${what} is the owner's own act (his page), not ${originWords(o)}'s`);
  return o;
}
function findVideo({ agentId, agent, videoId }) {
  const r = videoRecords.find((x) => x.id === videoId);
  if (!r) throw new Error(`no video ${videoId}`);
  const ref = agentId ?? agent;
  if (ref) {
    const a = findAgent(ref);
    if (!a || agentKeyOf(a) !== r.agentKey) throw new Error(`video ${videoId} is not ${a ? a.name : ref}'s`);
  }
  return r;
}

// A build shows on its villager (builds.js; the owner 2 Dec 08:18, Anorak 08:33): its sign says building, and the
// build's own session is mirrored read-only by a hidden observer (buildOf: the villager) whose events go to the pages
// only, never into the villager's conversation; nothing writes into the build.
const BUILDS_DIR = process.env.OASIS_BUILDS_DIR || path.join(ROOT, 'logs', 'builds');
const BUILDS_EVERY_MS = Number(process.env.OASIS_BUILDS_EVERY_MS || 3000);
const BUILDS_PER_AGENT = 8;
const buildMirrors = new Map(); // '<villager id>|<build id>' -> { observer, path, agentId }
/** At most this many build agents alive at once (one agent per video; Anorak 5 Dec 18:51: the Oasis must stay fast). */
const BUILD_AGENTS_MAX = 4;
let onlineMissionLaunching = 0;
let buildsBusy = false;
/** The build's transcript: a sessionPath under the Claude projects folders, else its session id's file; null until it exists. */
function buildTranscript(b) {
  if (b.sessionPath && isTranscriptPath(b.sessionPath) && fs.existsSync(b.sessionPath)) return path.resolve(b.sessionPath);
  return b.sessionId ? findSessionFile(b.sessionId, b.cwd || undefined) : null;
}
function dropMirror(key) {
  const m = buildMirrors.get(key);
  if (!m) return;
  buildMirrors.delete(key);
  try { commands.kill({ agentId: m.observer.id }); } catch { /* gone */ }
}
async function buildsTick() {
  if (buildsBusy) return;
  buildsBusy = true;
  let changed = false;
  try {
    const all = readAllBuilds(BUILDS_DIR, { now: now() });
    const live = new Set();
    for (const a of ownedAgents()) {
      const key = String(a.identity || a.sessionId || '').toLowerCase();
      // One build per id, the identity's file first (Merge Goat's LOW on 104b2dae: two files for the same id would share a
      // mirror key and flap), and at most BUILDS_PER_AGENT, newest first (a runaway writer can't spawn hundreds).
      const seenIds = new Set();
      const list = [...((key && all.get(key)) || []), ...(all.get(a.id) || [])]
        .filter((b) => (seenIds.has(b.id) ? false : (seenIds.add(b.id), true)))
        .sort((x, y) => (y.since ?? y.updatedAt) - (x.since ?? x.updatedAt))
        .slice(0, BUILDS_PER_AGENT);
      // Every build of this agent gets its own hidden read-only mirror (Anorak 3 Dec 08:10: helpers get small bodies).
      for (const b of list) {
        const mk = `${a.id}|${b.id}`;
        live.add(mk);
        const want = buildTranscript(b);
        const have = buildMirrors.get(mk);
        // A finished build keeps its last transcript until the file is old (BUILD_KEEP_MS); a new session moves it.
        if (have && want && have.path.toLowerCase() !== want.toLowerCase()) { dropMirror(mk); changed = true; }
        if (want && !buildMirrors.has(mk)) {
          const obs = new Observer({ id: newId('obs'), name: `${a.name} · ${b.title}`, sessionPath: want }, hub);
          obs.buildOf = a.id;
          buildMirrors.set(mk, { observer: obs, path: want, agentId: a.id });
          addAgent(obs);
          try { await obs.start(); } catch (e) { hub.log(`[${a.name}] build mirror: ${e.message}`); }
          hub.log(`[${a.name}] build${b.id ? ` ${b.id}` : ''}: mirroring its session ${path.basename(want, '.jsonl').slice(0, 8)} read-only (${b.title})`);
          changed = true;
        }
      }
      const obsOf = (b) => buildMirrors.get(`${a.id}|${b.id}`)?.observer.id || null;
      // The Build tab's one build: a running one first, the newest (builds.js readAllBuilds order).
      const b = list.length ? [...list].sort((x, y) => (y.state === 'building') - (x.state === 'building') || (y.since ?? y.updatedAt) - (x.since ?? x.updatedAt))[0] : null;
      const view = buildView(b, b ? obsOf(b) : null);
      const helpersOf = (b) => buildMirrors.get(`${a.id}|${b.id}`)?.observer.norm?.openSubagents?.() || [];
      const figures = buildsView(list, obsOf, now(), helpersOf);
      if (JSON.stringify(view) !== JSON.stringify(a.build ?? null) || JSON.stringify(figures) !== JSON.stringify(a.builds ?? [])) {
        if (!a.build && view) hub.log(`[${a.name}] build: ${view.state} (${view.title})`);
        else if (a.build && view && a.build.state !== view.state) hub.log(`[${a.name}] build: ${view.state} (${view.title})`);
        a.build = view;
        a.builds = figures;
        hub.emit(a.id, 'build', { build: view, builds: figures });
        changed = true;
      }
    }
    // A build file that is gone, or a villager that is gone, takes its mirror along.
    // A past build opened from the menu (openBuild, '<id>|past') stays until another replaces it or its agent leaves.
    for (const mk of [...buildMirrors.keys()]) if (!live.has(mk) && !(mk.endsWith('|past') && agents.has(mk.split('|')[0]))) { dropMirror(mk); changed = true; }
  } catch (e) {
    hub.log(`builds: ${e.message}`);
  } finally {
    buildsBusy = false;
  }
  if (changed) scheduleSnapshot();
}
setInterval(() => { void buildsTick(); }, BUILDS_EVERY_MS).unref();
// A bridged session that stops checking in (closed, or the mod was removed) goes back to read-only in the Oasis.
let bridgedBefore = new Set();
setInterval(() => {
  const now = aliveBridges();
  if (now.size !== bridgedBefore.size || [...now].some((id) => !bridgedBefore.has(id))) scheduleSnapshot();
  bridgedBefore = now;
}, 2000).unref();

async function runCommand(msg, ws = null, ctx = null) {
  const fn = commands[msg.cmd];
  if (!fn) throw new Error(`unknown command ${msg.cmd}`);
  { const named = msg.agentId ?? msg.agent; const why = named ? unbuiltRefusal(agents.get(named) || findAgent(named), msg.cmd) : null; if (why) throw new Error(why); }
  // A socket is his page only with the page's Origin and no secret; one that carries an agent's or a sender's secret is
  // that agent or sender, whatever Origin it sends; any other socket is an unverified local caller (Merge Goat on
  // a82d764e). Known limit since 1 Dec: a local program can forge the page's Origin without a secret.
  return await fn(msg, ws, ctx || wsContext(ws));
}

/** Control requests resolve to {ok:false, error} instead of throwing; report those as failed replies. */
function failedResult(data) {
  return Boolean(data && typeof data === 'object' && !Array.isArray(data) && data.ok === false);
}

// ------------------------------------------------------------------ hooks
const recentlyRemoved = new Map(); // sessionId -> agentId (hooks keep arriving while a killed process exits)

function onHook(body) {
  const sid = body.session_id;
  if (!sid) return;
  hub.log(`hook ${body.hook_event_name}${body.tool_name ? ' ' + body.tool_name : ''} session=${sid.slice(0, 8)}`);
  const owned = ownedAgents().find((a) => a.sessionId === sid);
  const ownerId = owned?.id || recentlyRemoved.get(sid);
  if (ownerId) {
    // The live stream already covers this agent; record that the hook fired, nothing more.
    hub.emit(ownerId, 'hook', { event: body.hook_event_name, toolName: body.tool_name || null });
    return;
  }
  if (body.hook_event_name === 'SessionEnd' && !agents.has(`hook-${sid.slice(0, 8)}`)) return;
  const id = `hook-${sid.slice(0, 8)}`;
  let h = agents.get(id);
  if (!h) {
    h = new HookObserver({ id, sessionId: sid, cwd: body.cwd, transcriptPath: body.transcript_path }, hub);
    addAgent(h);
    scheduleSnapshot();
  }
  h.apply(body);
}

// ------------------------------------------------------------------ http + ws
// The guard every request passes (guard.js: loopback Host and Origin, and the local key when this Oasis has one).

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json' }); // no CORS: the Oasis page talks over /ws
  res.end(JSON.stringify(obj));
}

// One request that goes wrong is refused; it never ends the engine and the agents' turns with it.
const refused = refusalLog((line) => hub.log(line));

const server = http.createServer((req, res) => {
  onRequest(req, res).catch((e) => {
    refused('a request', e);
    try {
      if (res.headersSent || res.writableEnded) res.destroy();
      else sendJson(res, 400, { ok: false, error: 'bad request' });
    } catch { res.destroy(); }
  });
});

async function onRequest(req, res) {
  const url = requestUrl(req);
  if (!url) { refused('a request', 'bad request'); return sendJson(res, 400, { ok: false, error: 'bad address' }); }
  if (!requestAllowed(req, url)) return sendJson(res, 403, { error: 'not allowed: this Oasis asks for its local key (open it with /oasis or scripts/oasis.mjs)' });
  try {
    if (req.method === 'GET' && url.pathname.startsWith('/file/')) {
      await serveAttachment(url.pathname.slice('/file/'.length), res, req);
      return;
    }
    // Is this PC online? For anything on it (Tyler's launcher): { online, offlineSince, checkedAt, why }. No token needed.
    // ?fresh=1: check the line now first (at most every 15 s; otherwise the last check, at most 5 minutes old).
    if (req.method === 'GET' && url.pathname === '/network') {
      if (url.searchParams.get('fresh') === '1') {
        // A line that fails is looked at again for up to a minute: whoever asks does not wait that long for the answer.
        const asked = network.askedNow().then((r) => { if (r?.changed === 'up') void backOnline(r.offlineFor); }).catch(() => { /* the view says what is known */ });
        await Promise.race([asked, new Promise((r) => { setTimeout(r, 9000); })]);
      }
      return sendJson(res, 200, { ok: true, ...network.view() });
    }
    if (req.method === 'GET' && url.pathname === '/health') return sendJson(res, 200, { ok: true, agents: agents.size, clients: clients.size, restart: restartInfo(), network: network.view(), procs: procWatch?.view() || null, helpers: helpersByName(), commit: ENGINE_COMMIT, idleRestart: idleRestartView(), scratch: scratch.view(), disk: scratch.disk.line, accounts: accounts.view(), pace: paceLines(), claude: resolveClaude(), runtimes: runtimesCached(), ears: earsStatus(), clipWatchdog: clipWatchdogState(), liveScribe: { model: LIVE_SCRIBE_MODEL, ready: hasLiveScribe() }, places: { missions: setting('missionsDir'), grill: setting('grillFile'), questions: setting('questionsDir') }, questionsWatch: questionsWatchOn, missionWake: missionWakeOn });
    if (req.method === 'GET' && url.pathname === '/api/agents') return sendJson(res, 200, snapshots());
    // What the agents did on a day, newest first (Mindcraft's 'Today by agent'; shipped.js).
    if (req.method === 'GET' && url.pathname === '/shipped') {
      try { return sendJson(res, 200, { day: url.searchParams.get('day') || null, entries: readShipped(SHIPPED_DIR, url.searchParams.get('day') || undefined) }); } catch (e) { return sendJson(res, 400, { error: e.message }); }
    }
    if (req.method === 'GET' && url.pathname === '/api/sessions') return sendJson(res, 200, await commands.listSessions({}));
    if (req.method === 'POST' && url.pathname === '/hook') {
      const body = JSON.parse((await readBody(req)) || '{}');
      try { onHook(body); } catch (e) { hub.log('hook error', e.message); }
      return sendJson(res, 200, {}); // {} = no decision; never block the hooked session
    }
    if (req.method === 'POST' && url.pathname === '/bridge/poll') {
      const body = JSON.parse((await readBody(req, 64 * 1024)) || '{}');
      const { messages, cameAlive } = checkIn(body);
      if (messages.length) journal.setBridge(dumpInboxes()); // collected: no longer ours to keep
      if (cameAlive) { hub.log(`bridge: session ${body.sessionId.slice(0, 8)} connected (${body.surface || 'no surface'}, ${body.cwd || '?'})`); scheduleSnapshot(); }
      return sendJson(res, 200, { messages });
    }
    // /oasis in a Claude Code session (plugins/oasis): make sure that session stands in the village (watch its
    // transcript if nothing has it yet) and ask the open Oasis pages to walk the camera to it. A page that connects
    // in the next 90 s (the browser /oasis just opened) is told in its hello.
    // The Oasis mod asks who its session is in the village (plugins/oasis): the same note an engine agent gets.
    if (req.method === 'POST' && url.pathname === '/bridge/character') {
      const body = JSON.parse((await readBody(req, 64 * 1024)) || '{}');
      const agent = typeof body.sessionId === 'string' ? [...agents.values()].find((a) => a.sessionId === body.sessionId) : null;
      const c = agent ? characterFor(agent) : null;
      return sendJson(res, 200, c ? { ok: true, note: c.note, stamp: c.stamp, agentId: agent.id, owned: agent.kind === 'owned' } : { ok: true, note: null });
    }
    if (req.method === 'POST' && url.pathname === '/bridge/open') {
      const body = JSON.parse((await readBody(req, 64 * 1024)) || '{}');
      if (typeof body.sessionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.sessionId)) return sendJson(res, 400, { ok: false, error: 'sessionId must be a session uuid' });
      let agent = [...agents.values()].find((a) => a.sessionId === body.sessionId);
      if (!agent) {
        const file = findSessionFile(body.sessionId, typeof body.cwd === 'string' ? body.cwd : undefined);
        if (file) agent = await commands.observe({ sessionPath: file });
      }
      const agentId = agent?.id || null;
      pendingShow = agentId ? { agentId, at: Date.now() } : null;
      if (agentId) broadcast({ type: 'show', agentId });
      return sendJson(res, 200, { ok: true, agentId, clients: clients.size });
    }
    if (req.method === 'POST' && url.pathname === '/bridge/event') {
      const body = JSON.parse((await readBody(req, 256 * 1024)) || '{}');
      const watcher = [...agents.values()].find((a) => a.kind !== 'owned' && a.sessionId === body.sessionId);
      if (watcher && body.kind === 'text' && typeof body.text === 'string') {
        hub.emit(watcher.id, 'text.delta', { messageId: null, index: Number(body.index) || 0, text: body.text, parentToolUseId: null });
      }
      return sendJson(res, 200, {});
    }
    // This machine's voice message defaults (voice-settings.js): read, or set one of three keys and nothing else; the
    // log names who asked, from the same secrets /api/cmd reads.
    if (url.pathname === '/voice-settings') {
      const one = (h) => (Array.isArray(h) ? h[0] : h) || null;
      const who = originWords(whoAsks(null, { via: 'http', agentSecret: one(req.headers['x-oasis-agent-secret']), senderSecret: one(req.headers['x-oasis-sender-secret']) }));
      await handleVoiceSettings(req, res, { who, log: (m) => hub.log(m) });
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/cmd') {
      const msg = JSON.parse(await readBody(req));
      // Who is calling (origin.js): an agent's or a named sender's secret, else nobody known.
      const one = (h) => (Array.isArray(h) ? h[0] : h) || null;
      const data = await runCommand(msg, null, { via: 'http', agentSecret: one(req.headers['x-oasis-agent-secret']), senderSecret: one(req.headers['x-oasis-sender-secret']) });
      if (failedResult(data)) return sendJson(res, 400, { ok: false, error: data.error || `${msg.cmd} failed`, data });
      return sendJson(res, 200, { ok: true, data });
    }
    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    if (res.headersSent || res.writableEnded) { res.destroy(); return; }
    sendJson(res, 400, { ok: false, error: e.message });
  }
}

const wss = new WebSocketServer({ noServer: true });
const earsWss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
server.on('upgrade', (req, socket, head) => {
  socket.on('error', () => socket.destroy()); // the other side hung up
  try { onUpgrade(req, socket, head); } catch (e) {
    refused('a socket', e);
    socket.destroy();
  }
});

function onUpgrade(req, socket, head) {
  const url = requestUrl(req);
  if (!url) {
    refused('a socket', 'bad request');
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  if (url.pathname === '/listen' && requestAllowed(req, url)) {
    earsWss.handleUpgrade(req, socket, head, (ws) => {
      guardSocket(ws, refused);
      // Voice typing through ElevenLabs when the page asks for it and there is a key; local Moonshine otherwise.
      if (url.searchParams.get('engine') === 'elevenlabs' && hasLiveScribe()) return listenScribe(ws, url, (m) => hub.log(m), { local: () => (localEarsReady() ? (side) => earsListen(side, url, (m) => hub.log(m)) : null) });
      earsListen(ws, url, (m) => hub.log(m)).catch((e) => { try { ws.send(JSON.stringify({ t: 'error', text: e.message })); ws.close(); } catch { /* gone */ } });
    });
    return;
  }
  if (url.pathname !== '/ws' || !requestAllowed(req, url)) {
    socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => { guardSocket(ws, refused); wss.emit('connection', ws, req); });
}

wss.on('connection', (ws, req) => {
  // A browser tab of the Oasis (it sends its Origin): only such a socket may confirm a mode restart.
  // A socket opened with an agent's or a sender's secret is an agent's, never the owner's: it answers no card, and it
  // is never his page, whatever Origin it sends (Merge Goat on a82d764e).
  ws.carriesSecret = Boolean(req?.headers?.['x-oasis-agent-secret'] || req?.headers?.['x-oasis-sender-secret']);
  ws.oasisPage = Boolean(req?.headers?.origin) && originAllowed(req.headers.origin) && !ws.carriesSecret;
  ws.pageOrigin = req?.headers?.origin || null;
  // Kept so its commands resolve to that agent or sender (origin.js), never to his page (Merge Goat on a82d764e).
  const one = (h) => (Array.isArray(h) ? h[0] : h) || null;
  ws.agentSecret = one(req?.headers?.['x-oasis-agent-secret']);
  ws.senderSecret = one(req?.headers?.['x-oasis-sender-secret']);
  clients.add(ws);
  const bl = {};
  for (const [id, list] of backlog) if (agents.has(id)) bl[id] = list;
  const show = pendingShow && Date.now() - pendingShow.at < 90000 && agents.has(pendingShow.agentId) ? pendingShow.agentId : undefined;
  pendingShow = null;
  ws.send(JSON.stringify({ type: 'hello', agents: snapshots(), backlog: bl, server: { port: PORT, commit: ENGINE_COMMIT, claude: resolveClaude().how, restart: restartInfo(), accounts: accounts.view(), network: network.view(), services: servicesView, sleeps: sleepClock.recent() }, ...(securityLines.length ? { security: securityLines } : {}), ...(show ? { show } : {}) }));
  const onMessage = async (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    try {
      const data = await runCommand(msg, ws);
      if (failedResult(data)) {
        ws.send(JSON.stringify({ type: 'reply', id: msg.id ?? null, cmd: msg.cmd, ok: false, error: data.error || `${msg.cmd} failed`, data }));
        return;
      }
      ws.send(JSON.stringify({ type: 'reply', id: msg.id ?? null, cmd: msg.cmd, ok: true, data }));
    } catch (e) {
      ws.send(JSON.stringify({ type: 'reply', id: msg.id ?? null, cmd: msg.cmd, ok: false, error: e.message }));
    }
  };
  ws.on('message', (raw) => { onMessage(raw).catch((e) => refused('a socket message', e)); });
  ws.on('close', () => {
    clients.delete(ws);
    try { stage.pageClosed(ws); onlineTravel.pageClosed(ws); } catch (e) { refused('a closed socket', e); }
  });
});

// ------------------------------------------------------------------ boot + shutdown
function restartInfo() {
  return { startedAt: restart.startedAt, stop: restart.stop, resumed: restart.resumed, redelivered: restart.redelivered, line: restart.line, listBroken: restart.listBroken || null };
}

/** The last lines of a session's transcript (the last 256 KB), or null without one. */
function transcriptEnd(sessionId, cwd) {
  try {
    const file = sessionId ? findSessionFile(sessionId, cwd) : null;
    if (!file) return null;
    const size = fs.statSync(file).size;
    const n = Math.min(size, 256 * 1024);
    const buf = Buffer.alloc(n);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, n, size - n); } finally { fs.closeSync(fd); }
    const lines = buf.toString('utf8').split('\n');
    return n < size ? lines.slice(1) : lines; // the first piece may be half a line
  } catch { return null; }
}

/**
 * The last run's claude process for this agent, if it outlived its engine (a crash leaves it a few seconds: its
 * stdin closes and it exits by itself; seen to take under 3 s). Two processes on one session branch its transcript,
 * so the new one waits for it, and stops it if it does not go: only when it is provably an orphan of a dead engine
 * (orphan.js). Held by anyone alive (another engine on a copy of this folder, a terminal): never stopped, and this
 * agent is not started beside it (27 Nov: a test engine on a copied roster stopped every village agent). -> 'held' then.
 */
async function waitOutOrphan(e, liveAtBoot) {
  const live = liveAtBoot.find((x) => x.sessionId === e.sessionId && x.pid !== Number(e.pid)) ??
    liveAtBoot.find((x) => x.sessionId === e.sessionId && x.pid === Number(e.pid));
  if (!live || live.pid === process.pid || !pidAlive(live.pid)) return null;
  const pid = live.pid;
  const observed = await readProcess(pid);
  if (!pidAlive(pid)) return null;
  const holder = { pid, sessionId: e.sessionId, created: observed?.created, registeredAt: live.statusUpdatedAt || 0 };
  if (!stillHoldsRestoreSession(holder, live, observed)) return null;
  if (pid !== Number(e.pid)) return holder; // A different session owner has no shutdown authority from us.
  const until = Date.now() + 5000;
  while (pidAlive(pid) && Date.now() < until) await sleep(200);
  if (!pidAlive(pid)) return null;
  const chain = await processChain(pid);
  const registered = readLiveEntries().find((x) => x.pid === pid);
  if (!pidAlive(pid) || !stillHoldsRestoreSession(holder, registered, chain[0])) return null;
  if (!/^(claude|node)(\.exe)?$/i.test(chain[0]?.name || '')) return holder;
  const verdict = orphanVerdict(chain);
  if (!verdict.orphan) {
    hub.log(`[${e.name}] pid ${pid} holds session ${String(e.sessionId).slice(0, 8)} and is not a left-over of this engine (${verdict.why}): leaving it, and not starting this agent beside it`);
    return holder;
  }
  hub.log(`[${e.name}] the last run's process (pid ${pid}) still holds session ${String(e.sessionId).slice(0, 8)} (${verdict.why}): stopping it`);
  try { process.kill(pid); } catch { /* gone */ }
  const gone = Date.now() + 5000;
  while (pidAlive(pid) && Date.now() < gone) await sleep(150);
  return pidAlive(pid) ? holder : null;
}

let restoreCheck = null;
function scheduleRestoreCheck() {
  if (restoreCheck || shuttingDown || !restoredSessionHolds.size) return;
  restoreCheck = setTimeout(async () => {
    try {
      const live = readLiveEntries();
      for (const [id, held] of restoredSessionHolds) {
        if (shuttingDown) break;
        if (agents.get(id) !== held.agent) { restoredSessionHolds.delete(id); continue; }
        const { holder } = held;
        const registered = live.find((x) => x.pid === holder.pid);
        if (pidAlive(holder.pid) && stillHoldsRestoreSession(holder, registered, null)) {
          if (performance.now() < held.nextIdentityCheckAt) continue;
          const current = await readProcess(holder.pid);
          held.nextIdentityCheckAt = performance.now() + RESTORE_IDENTITY_CHECK_MS;
          if (pidAlive(holder.pid) && stillHoldsRestoreSession(holder, registered, current)) {
            holder.created ??= current?.created;
            continue;
          }
        }
        const fresh = readLiveEntries();
        for (const other of fresh) {
          if (other.sessionId !== holder.sessionId ||
              (other.pid === holder.pid && other.statusUpdatedAt <= holder.registeredAt)) continue;
          const current = await readProcess(other.pid);
          const next = { pid: other.pid, sessionId: holder.sessionId, created: current?.created, registeredAt: other.statusUpdatedAt || 0 };
          if (!pidAlive(other.pid) || !stillHoldsRestoreSession(next, other, current)) continue;
          held.holder = next;
          held.nextIdentityCheckAt = performance.now() + RESTORE_IDENTITY_CHECK_MS;
          break;
        }
        if (held.holder !== holder) continue;
        if (shuttingDown || agents.get(id) !== held.agent) continue;
        restoredSessionHolds.delete(id);
        queueRestoredStart(held.agent, held.resume, undefined, { rest: held.rest });
        if (journal.data.lastOwnerAgentId === id) restoreStarts.prefer(id);
        void restoreStarts.run(() => shuttingDown);
      }
    } finally {
      restoreCheck = null;
      scheduleRestoreCheck();
    }
  }, 750);
  restoreCheck.unref?.();
}

/** A restored agent that sets itself up first: what waited for it, once its process is there; null when none came. */
async function afterSetup(agent, resume) {
  await agent.untilSetUp?.();
  return agent.proc && !shuttingDown && agents.get(agent.id) === agent ? agent.flushLeftovers({ resume }) : null;
}

/** rest: it has nothing to do, so once its last process is gone it stays at its desk without a new one (agent.js rest). */
function queueRestoredStart(agent, resume, prepare, { rest = false } = {}) {
  restoring.add(agent.id);
  if (!(agent instanceof HermesAgent)) {
    const before = prepare;
    // His own goes at once: the one he wrote to last, or one that owes him something (asked again in waitTurn).
    const his = journal.data.lastOwnerAgentId === agent.id || agent.owesHim();
    if (his && !rest) claudeStarts.take(agent.id); // before the others take theirs (they ask once this loop is through)
    prepare = async () => {
      const holder = before ? await before() : null;
      if (holder || his || (rest && !journal.queuedFor(agent.id).length)) return holder; // one at rest may have got a message since
      await agent.waitTurn();
      // That may have been minutes: is its session open elsewhere by now?
      return shuttingDown ? null : waitOutOrphan({ name: agent.name, sessionId: agent.sessionId, pid: null }, readLiveEntries());
    };
  }
  const started = restoreStarts.add(agent.id, (holder) => {
    restoring.delete(agent.id);
    if (shuttingDown || agents.get(agent.id) !== agent) return null;
    if (holder) {
      claudeStarts.drop(agent.id);
      restoredSessionHolds.set(agent.id, { agent, resume, rest, holder, nextIdentityCheckAt: performance.now() + RESTORE_IDENTITY_CHECK_MS });
      scheduleRestoreCheck();
      return null;
    }
    if (rest && !journal.queuedFor(agent.id).length) { agent.rest(); return null; }
    agent.start();
    if (agent.proc) return { replay: agent.flushLeftovers({ resume }) };
    // No process yet: it still sets itself up (Pi asks its server who it is; a first download). Told once it stands; the
    // next agent's start does not wait for that.
    return agent.settingUp ? { replay: afterSetup(agent, resume), later: true } : null;
  }, prepare);
  const continued = started.then((result) => result?.replay).catch((err) => {
    restoring.delete(agent.id);
    hub.log(`[${agent.name}] resume failed: ${err.message}`);
    return null;
  });
  agent.sendChain = continued.then(() => {});
  const told = continued.then((done) => {
    if (done?.delivered) { restart.redelivered += done.delivered; restart.line = restartLine(restart); }
    if (resume && !restoredSessionHolds.has(agent.id)) {
      if (!done?.resumed) hub.log(`[${agent.name}] was mid-turn but could not be told to carry on`);
      else hub.log(`[${agent.name}] was mid-turn: told to carry on${done.delivered ? `, ${done.delivered} queued message(s) delivered` : ''}`);
    }
  });
  // A setup may take minutes (a first download): only this agent waits for it, not every agent's schedule (restoreRoster).
  return started.then((result) => (result?.later ? null : told), () => told);
}

/** Resolve approved workspace Markdown file links on an assistant text event (opaque attachment IDs, zero arbitrary reads). */
function withThreadFileLinks(event, agent) {
  if (!event || event.kind !== 'text' || typeof event.text !== 'string' || !canResolveThreadFiles(agent)) return event;
  if (event.fileLinks && typeof event.fileLinks === 'object' && Object.keys(event.fileLinks).length) return event;
  const fileLinks = resolveMarkdownFiles(event.text, [agent.cwd, scratchFolderFor(agent.name)]);
  return fileLinks ? { ...event, fileLinks } : event;
}

/**
 * An ACP agent's thread after a restart, read from its own log (thread-log.js) with the times it happened; its runtime's
 * session/load replay is then not shown again (hub.emit). Each event keeps its line's offset, so scrolling up reads on.
 */
function seedThreadFromLog(a) {
  const file = threadLogFile(THREAD_LOG_DIR, a.id);
  if (!logHasEvents(file)) return;
  try {
    backlog.set(a.id, readLogTail(file, a.id).slice(-BACKLOG).map((e) => withThreadFileLinks({ ...e, v: 1 }, a)));
    threadSeeded.add(a.id);
  } catch (e) {
    hub.log(`[${a.name}] thread log not read: ${e.message}`);
  }
}

/**
 * Agents come back at their desks with their sessions. One that was mid-turn when the last run stopped (resume.js
 * wasMidTurn: the roster's turnOpenAt, checked against the transcript) is told once to carry on, and messages that
 * were on their way to an agent (journal.js) go out again, in order. All of it also after an unplanned stop.
 */
async function restoreRoster() {
  const stop = journal.previousStop();
  restart.stop = stop;
  const { entries, broken } = readRoster(ROSTER_FILE);
  savedList.broken = broken;
  const watchedKept = loadWatched(WATCHED_FILE);
  const liveAtBoot = entries.length ? readLiveEntries() : [];
  const jobs = [];
  let resting = 0;
  let unbuilt = 0;
  const back = (e) => {
    const unknown = unknownApp(e.runtime, ACP_RUNTIMES);
    if (unknown) throw new Error(unknown);
    const open = typeof e.turnOpenAt === 'number' || (stop && !stop.planned) ? transcriptEnd(e.sessionId, e.cwd) : null;
    const midTurn = wasMidTurn(e, open ? transcriptTurnOpen(open) : null, stop);
    const { pid: _pid, turnOpenAt, ...spec } = e;
    // Mid-turn shows as "stopped mid-turn" (outcome.js) until the carry-on note is out, and stays so if it cannot go.
    const Runtime = ACP_RUNTIMES[spec.runtime] ? HermesAgent : Agent;
    return { agent: new Runtime(midTurn ? { ...spec, turnOpenAt: typeof turnOpenAt === 'number' ? turnOpenAt : (stop?.at || Date.now()) } : spec, hub), midTurn, spec };
  };
  const standsIn = (a) => { agents.set(a.id, a); unbuilt += 1; hub.log(`[${a.name}] could not start: ${a.unbuilt}. Its entry stays in ${ROSTER_FILE} as it is`); };
  for (const [at, e] of entries.entries()) {
    let made = null;
    const agent = agentFromSaved(e, (x) => { made = back(x); return made.agent; }, hub, { agents, at });
    if (agent.unbuilt) { standsIn(agent); continue; }
    agents.set(agent.id, agent);
    try { comesBack(e, agent, made); } catch (err) { agents.delete(agent.id); standsIn(new UnbuiltAgent(e, err?.message || String(err), hub, { ids: new Set(agents.keys()), at })); }
  }
  savedList.ready = true;
  if (entries.length) saveAgents();
  function comesBack(e, agent, { midTurn, spec }) {
    if (agent instanceof HermesAgent) seedThreadFromLog(agent);
    const resume = midTurn && RESUME_ON;
    if (resume) restart.resumed.push({ id: agent.id, name: agent.name });
    // Written down before it waits its turn: turnOpenAt is off the roster by now, and the engine may stop again meanwhile.
    if (resume && !agent.stopHeld) agent.oweCarryOn(RESUME_TEXT); // stopped by him: whether something waits for it is asked below
    // A finished build agent only stands there: no process until someone writes to it (build.js restsAfterBuild).
    const held = liveAtBoot.some((x) => x.sessionId === e.sessionId);
    if (restsAfterBuild(spec, { midTurn, waiting: journal.queuedFor(agent.id).length, held })) { hub.log(`[${agent.name}] its build is over: it stays without a process until a message`); return; }
    // A Claude agent with nothing to do needs no process yet (restsAtStart); one whose last process may still be there waits that out first.
    const rest = !(agent instanceof HermesAgent) && restsAtStart(spec, { resume, waiting: journal.queuedFor(agent.id).length, last: journal.data.lastOwnerAgentId === agent.id });
    // He stopped it while its app was opening: it waits for him (hermes.js stopHeld).
    if (agent.stopHeld && journal.queuedFor(agent.id).length) { hub.log(`[${agent.name}] was stopped while its app opened: it stays without a process until he writes`); return; }
    if (rest) resting += 1;
    if (rest && !held) { agent.rest(); return; }
    jobs.push(queueRestoredStart(agent, resume, () => waitOutOrphan(e, liveAtBoot), { rest }));
  }
  const waiting = restoreInboxes(journal.bridgeInboxes());
  if (waiting) hub.log(`${waiting} message(s) wait again for their desktop sessions (bridge)`);
  restoreAsks();
  if (!unbuilt && !broken) lateSummaries.sweep(); // what belongs to one that is not back is no leftover
  restart.line = restartLine(restart);
  if (broken) {
    // On his page it stays as long as this engine runs (connection-watch.ts): without it the village only looks empty.
    restart.listBroken = `The saved list of agents could not be used: ${broken.why}. ${broken.aside ? `It is kept as ${broken.aside}` : `Nothing is saved over it, so agents summoned now are gone at the next start. Look at ${ROSTER_FILE}`}.`;
    hub.log(restart.listBroken);
  }
  if (entries.length) hub.log(`restored ${entries.length - unbuilt} agent(s) from ${ROSTER_FILE}${unbuilt ? `, ${unbuilt} could not start` : ''}${resting ? `; ${resting} start with their next message` : ''} (at most ${claudeStarts.budget()} Claude starts in two minutes)`);
  restoreStarts.prefer(journal.data.lastOwnerAgentId);
  const bootedAt = performance.now();
  const launches = restoreStarts.run(() => shuttingDown).then(() => {
    if (entries.length && !shuttingDown) hub.log(`restore starts: processed ${entries.length} agents, ${RESTORE_START_GAP_MS} ms between starts, ${Math.round(performance.now() - bootedAt)} ms elapsed`);
  });
  // The watched ones too, as watched (no process, no tokens), after the owned ones so a session taken back stays owned.
  let watchedBack = 0;
  for (const w of watchedToRestore(watchedKept, { agents: [...agents.values()] })) {
    try { const obs = new Observer({ id: w.id, name: w.name, sessionPath: w.sessionPath, identity: watchedIdentity(w.sessionPath) }, hub); addAgent(obs); await obs.start(); watchedBack++; }
    catch (e) { hub.log(`[${w.name}] watched agent not restored: ${e.message}`); }
  }
  if (watchedBack) hub.log(`restored ${watchedBack} watched agent(s) from ${WATCHED_FILE}`);
  watchedRestored = true;
  persistWatched();
  if (restart.line) hub.log(restart.line + (stop?.reason ? ` (last stop: ${stop.reason})` : ''));
  scheduleSnapshot();
  await Promise.all([launches, ...jobs]);
  if (shuttingDown) return;
  // Schedules start once everyone is back, a little later, so a carry-on note goes before any wake-up. A wake-up that
  // came due while the engine was off goes out then, once.
  scheduler.start({ delayMs: Number(process.env.OASIS_SCHEDULE_START_MS ?? 20_000) });
}

let shuttingDown = false;
function shutdown(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  procWatch?.stop();
  const working = ownedAgents().filter((a) => a.turnOpenAt);
  hub.log(`${sig}: stopping ${ownedAgents().length} agent(s)${working.length ? `; mid-turn, to be resumed at the next start: ${working.map((a) => a.name).join(', ')}` : ''}`);
  // The goodbye: who is mid-turn (the roster's turnOpenAt), what waits for whom (the journal, already on disk), and
  // that this stop was meant.
  try { saveAgents({ now: true }); } catch (e) { hub.log(`roster: not saved at the stop (${e.message})`); }
  persistWatched();
  journal.setBridge(dumpInboxes());
  journal.stop({ planned: true, reason: sig });
  claudeStarts.close();
  scheduler.stop();
  sleepClock.stop();
  stopEars();
  stopMessageEars();
  stopClipWatchdog();
  telegram?.stop();
  for (const a of agents.values()) { if (a.kind === 'owned') a.kill(); else a.stop?.(); }
  setTimeout(() => {
    for (const a of ownedAgents()) a.proc?.kill();
    // The turns the stop cut off end now (their turn.end): what the work book has not booked yet waits on disk.
    agentHours.spill();
    process.exit(0);
  }, 3500).unref();
  server.close();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
// Windows: closing the console window arrives as SIGHUP (about 10 s before the process is ended), Ctrl+Break as SIGBREAK.
process.on('SIGHUP', () => shutdown('the window closed'));
process.on('SIGBREAK', () => shutdown('SIGBREAK'));
// A crash that can still speak says when and why, so the next start does not have to guess.
process.on('uncaughtException', (err) => {
  console.error(err);
  // Only an engine that ever held its port writes the roster and the journal on the way out: one that lost the port
  // between the first check and its listen never loaded them, and would write them empty (Anorak 3 Dec 11:33).
  if (!shuttingDown && heldPort) {
    try { saveAgents({ now: true }); } catch { /* the journal still says it */ }
    persistWatched();
    journal.stop({ planned: false, reason: `crash: ${String(err?.message || err).slice(0, 200)}` });
    agentHours.spill();
  }
  process.exit(1);
});
process.on('exit', () => { for (const a of ownedAgents()) { try { a.proc?.kill(); } catch { /* ignore */ } } });

// A mouse a browser left confined is given back (Windows; clip-watchdog.js).
startClipWatchdog((m) => hub.log(m));

// The probe hands the port over: closed, then taken by the real server at once.
portProbe.close(() => server.listen(PORT, HOST, () => {
  heldPort = true;
  // A packaged engine sets voice typing's local helper up by itself on its first start (ears.js autoInstallEars).
  try { autoInstallEars((m) => hub.log(m), { hasKey: hasLiveScribe() }); } catch (e) { hub.log(`ears: could not start its setup: ${e.message}`); }
  hub.log(`Oasis agent engine on http://${HOST}:${PORT}  (ws /ws)  claude: ${resolveClaude().how}`);
  // While his Brave switch is off: did an update put Brave's registration back? Said once here and on his page; never undone silently.
  try { const b = braveSwitch.state(); if (!b.on) hub.log(`brave link: off${b.restored ? ': Claude Code restored the link to Brave (an update?); his page offers to switch it off again' : ''}`); } catch {}
  journal.load();
  journal.beat();
  // Telegram first (it only starts polling on the next tick): a resumed agent that owes a reply there is known to it.
  sleepClock.start();
  agentHours.start();
  if (process.env.OASIS_STUCK_TURN_WATCH !== '0' && (PORT === 4530 || process.env.OASIS_STUCK_TURN_WATCH === '1')) stuckTurns.start();
  telegram = startTelegram({ port: PORT, root: ROOT, log: hub.log, journal, listAgents: snapshots, sendOutside: sendFromOutside, send: (agentId, text, opts) => commands.send({ agentId, text, ...(opts?.source ? { source: opts.source } : {}) }), interrupt: (agentId) => commands.interrupt({ agentId }),
    respond: (agentId, requestId, opts) => commands.respond({ agentId, requestId, ...opts }), confirm: (text) => confirmations.answer(text), pages: () => [...clients].filter((ws) => ws.readyState === 1 && ws.canSee).length });
  // An older Codex install gets the newer Codex (GPT-6.3 Astra) here, before any agent comes back: swapped in at once when no Codex agent has a process, else staged and retried.
  // Only the main engine (the default port) touches the runtimes folder it shares with every other engine on this PC (a proof's spare engine, the Uploader copy, a test engine never do).
  if (PORT === Number(process.env.OASIS_MAIN_PORT || 4530)) void upgradeCodex({ log: hub.log, busy: () => [...agents.values()].some((a) => a.runtime === 'codex' && a.proc) }).catch(() => {});
  void restoreRoster();
  // The mission keeper (Morrow) hears when the owner answers a question or mission, or a question arrives (Anorak,
  // 1 Dec 23:39). Stamped as from Mindcraft, never as the owner. OASIS_QUESTIONS_WATCH=0 turns it off, =1 on a spare.
  if (process.env.OASIS_QUESTIONS_WATCH !== '0' && (PORT === 4530 || process.env.OASIS_QUESTIONS_WATCH === '1')) {
    questionsWatchOn = true;
    startQuestionsWatch({
      questionsDir: setting('questionsDir'), missionsDir: setting('missionsDir'), agent: process.env.OASIS_QUESTIONS_WAKE || 'Morrow', log: (m) => hub.log(m),
      // His log: a question filed in his list waits for him (Anorak 5 Dec 21:10, agents log, first step).
      onChange: (c) => { if (c.dir === 'questions' && c.what === 'new question') noteOwner({ kind: 'needs', agentName: c.by || null, text: `${c.by ? `${c.by} asks you` : 'A question for you'} in your list: ${c.title || c.file}`, ref: `question|${c.file}` }); },
      send: async (name, text) => {
        const a = findAgent(name);
        if (!a || a.kind !== 'owned') return false;
        const origin = { kind: 'sender', name: 'Mindcraft' };
        if (a instanceof HermesAgent) await a.send(stampText(text, origin), { priority: 'later' });
        else await a.send(text, { priority: 'later', origin });
        return true;
      },
    });
  }
  // The mission waker (mission-wake.js; the owner 8 Dec 12:00, Anorak's order to Morrow): an idle agent on no mission is
  // woken on the open mission its who names, its mission set first for the ledger; never one whose account is dry now;
  // (it is woken when the window opens). Missions naming nobody go to Elon. OASIS_MISSION_WAKE=0 off, =1 on a spare.
  if (process.env.OASIS_MISSION_WAKE !== '0' && (PORT === 4530 || process.env.OASIS_MISSION_WAKE === '1') && process.env.OASIS_FAKE_CLAUDE !== '1') {
    missionWakeOn = true;
    // Its own named sender, never 'Mindcraft' (origin.js reads that as the owner's own word; Merge Goat, 8 Dec).
    const origin = WAKE_ORIGIN;
    // The fuel brake: the Claude account an agent spends and whether it is ahead of its week's pace. Not running yet:
    // ahead only when every account it could start on is.
    const fuelOf = (a) => {
      if (a instanceof HermesAgent) return null;
      if (a.accountId) return { key: a.accountId, ahead: accounts.pace(a.accountId)?.ahead === true };
      const open = accounts.available(now(), a.accountModel);
      return { key: 'claude', ahead: open.length > 0 && open.every((x) => accounts.pace(x.id)?.ahead === true) };
    };
    const deliver = async (a, text) => {
      if (!a || a.kind !== 'owned') return false;
      if (a instanceof HermesAgent) await a.send(stampText(text, origin), { priority: 'later' });
      else await a.send(text, { priority: 'later', origin });
      return true;
    };
    startMissionWake({
      missionsDir: setting('missionsDir'), questionsDir: setting('questionsDir'), log: (m) => hub.log(m),
      stateFile: path.join(MISSION_DATA, 'mission-wake.local.json'),
      // Dry: parked for its window, or offline; a Claude agent whose account is used up or signed out now; one with no
      // account yet when every account is.
      listAgents: () => [...agents.values()].map((a) => ({ id: a.id, name: a.name, kind: a.kind, status: a.status,
        dry: Boolean(a.parked || a.offline) || (a instanceof HermesAgent ? false : (a.accountId ? accounts.isExhausted(a.accountId, now(), a.accountModel) || accounts.isSignedOut(a.accountId) : hub.allAccountsOut(a))),
        fuel: fuelOf(a), perToken: perTokenOf(a) })),
      current: (id) => missionState.get(id),
      // A failed send puts back what was there (stem null clears; how and at as they were).
      setMission: (id, stem, how = 'message', at = Date.now(), noteAt = at) => missionState.set(id, stem, how, at, noteAt),
      send: (id, text) => deliver(agents.get(id), text),
      sendByName: (name, text) => deliver(findAgent(name), text),
    });
  }
  // A restart it asked for when everyone was idle: say it happened (Telegram, once).
  setTimeout(() => idleRestartDone(), 5000).unref?.();
}));
