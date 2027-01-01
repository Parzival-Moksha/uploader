// One owned agent = one long-lived `claude -p --input-format stream-json` process.
//
// Verified behaviour this class relies on (Claude Code 2.1.316, see README FINDINGS):
// - The process stays alive across turns until stdin closes.
// - A user message written while a turn runs is folded into that turn at the next
//   tool-result boundary; if no boundary is left it runs as the next turn right after
//   the result. --replay-user-messages echoes each message (isReplay:true, same uuid)
//   at the moment the CLI actually takes it in, which is how we track "pending".
// - control_request {subtype:"interrupt"} stops the turn: result error_during_execution,
//   terminal_reason aborted_streaming / aborted_tools. Process stays usable.
// - control_request {subtype:"set_model", model} switches the model for the next turn.
// - control_request {subtype:"apply_flag_settings", settings:{effortLevel}} switches the thinking
//   effort live (null = back to the default). An unknown level is acknowledged but ignored, so
//   the engine reads the result back with {subtype:"get_settings"} (applied.effort). 2.1.318.
// - --permission-prompt-tool stdio routes permission prompts, AskUserQuestion and
//   ExitPlanMode to us as control_request {subtype:"can_use_tool"}.
import { MAX_STRETCHES } from './stretches.js';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanEnv, spawnClaude, onLines } from './claude.js';
import { cleanKeptContextWindows } from './context-window.js';
import { Normalizer, STATUS, clipDeep, summarizeTool } from './normalize.js';
import { meAllowRules, memoryAllowRules, memoryDirFor, projectKey } from './memory.js';
/** me.mjs, as the who-you-are note names it (index.js ME_SCRIPT): forward slashes. */
const ME_SCRIPT_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'me.mjs').split(path.sep).join('/');
import { modelFitsHarness, withNewerClaude } from './models.js';
import { allowedByRules, askByRules, cleanAllowRules, idAsk, objectIdsOf, rulesText, sendFilesAllowed } from './allow-rules.js';
import { fromWords, newSecret, readOriginLine, stampText } from './origin.js';
import { cleanDrops, contextWithNote } from './thread-brief.js';
import { droppedBrief, droppedNote } from './runtime-note.js';
import { lateFields, lateForRoster, takeLateNote } from './late-summary.js';
import { MOVED_REASON, MOVED_RESUME_LINE, MOVED_RESUME_TEXT, sayWaiting, WAIT_WHY } from './waiting.js';
import { seenNote } from './inbox.js';
import { clearTurn, closeTurn, noteWords, takeIntoTurn } from './turn-origin.js';
import { permissionHeadline } from './permission-reason.js';
import { findSessionFile } from './sessions.js';
import { readHistoryTail } from './history.js';
import { droppedAfterInterrupt, expiredAtResult, interruptApplies, matchReplay } from './pending.js';
import { engineSettingsArgs, isOasisWorldTool, worldToolsArgs, worldToolsConfigFile } from './worldtools.js';
import { chromeArgs } from './chrome.js';
import { VOICE_DEFAULT, VOICE_NOTE, VOICE_OFF_NOTE, isVoiceKey, villageNoteFor, voicePickNote } from './voice.js';
import { outcomeForRoster, restoreOutcome, restoreParked, statusForOutcome } from './outcome.js';
import { RESUME_TEXT, RESUMED_REASON } from './resume.js';
import { normalizeSchedule } from './schedule.js';
import { CLI, limitFrom, modelFamily, MODEL_LIMIT } from './accounts.js';
import { networkFailureFrom, waitWords } from './network.js';
import { buildEndLine, buildRefusedLine, buildWorldCallProblem, cleanBuilding, cleanBuildProfile } from './build.js';
import { ONLINE_MISSION_TOOLS, onlineMissionToolRefusal } from './online-mission.js';
import { compactResult } from './warm-compact.js';
import { authFailureFrom, SIGN_IN_SENTENCE } from './signin.js';
import { authSentence, EXPIRED_WITH_KEY_SENTENCE, hasApiKey } from './api-key.js';

/** Said when a turn was refused for usage and the agent goes on on another account (accounts.js). */
/** 'auto', or a whole number of tokens 100000..1000000 (the CLI refuses less than 100k), else null. */
export function autocompactValue(v) {
  if (v === 'auto') return 'auto';
  const n = Number(v);
  return Number.isInteger(n) && n >= 100_000 && n <= 1_000_000 ? n : null;
}

export const LIMIT_RESUME_TEXT = 'Your last turn was cut off because the login could not run this model. Carry on from where you stopped.';
/** After the internet came back (network.js). */
export const NET_RESUME_TEXT = 'Your last turn was cut off: this PC lost its internet connection, and it is back now. Carry on from where you stopped.';

/** A process that ran at least this long and ended on its own while idle was not failing to start. */
export const RESTING_AFTER_MS = 60_000;
/** How long an account move waits for an agent's helpers when its account is out (then it moves and names what it stopped). */
export const MOVE_WAIT_MS = Number(process.env.OASIS_MOVE_WAIT_MS || 20 * 60_000);
/** An agent being compacted stays on its account this long at most (compactAccount). */
const COMPACT_HOLD_MS = 30 * 60_000;

/**
 * What an agent shows when its claude process ends. 27 Nov 00:27:58: all 27 idle processes on the second account ended
 * in the same second with code 1 and no word (their login's access token ran out in their memory; see the ledger), and
 * every agent turned red "claude exited (code 1)" and pinged Telegram, though nothing was lost: the next message starts
 * the process again. So: an idle process that had been running ends on its own = resting, not an error. Mid-turn, with a
 * message waiting, or right after starting (a bad start) = an error, as before.
 */
export function exitStatus({ killing = false, code = null, signal = null, idle = true, queued = 0, livedMs = 0 } = {}) {
  if (killing || code === 0) return { status: STATUS.IDLE, reason: killing ? 'stopped' : 'exited' };
  const what = `code ${code}${signal ? ', ' + signal : ''}`;
  if (idle && !queued && livedMs >= RESTING_AFTER_MS) {
    return { status: STATUS.IDLE, reason: `resting: its process ended on its own while idle (${what}); the next message starts it again`, resting: true };
  }
  return { status: STATUS.ERROR, reason: `claude exited (${what})` };
}
import { registerAttachment } from './files.js';
import { cleanBooking } from './booked-move.js';
import { cleanPlanHome, homeView } from './plan-move.js';

const SANDBOX_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'sandbox');
/** The helper an agent runs to pick its own voice. */
const VOICE_SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'voice.mjs').replace(/\\/g, '/');
const REVIEW_INPUT_MAX = 256 * 1024;
/** Eyes: agents whose name says Anorak see by default; the owner switches it per agent (session panel). */
export const EYES_DEFAULT = /anorak/i;
/** Said next to the picture, so the model knows what it is. Kept out of the thread (normalize.js strips it). */
export const EYES_CAPTION = '[Oasis eyes: what your avatar sees from its desk in the village as the owner says this.]';
/** `claude --effort` levels (2.1.318). Each model lists the ones it takes in initialize's models[].supportedEffortLevels. */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

/**
 * Permission prompts show the owner exactly what will run, so the input is not clipped the way
 * feed events are. Only a pathological input (over 256 KB of JSON) gets clipped, and then the
 * clip marker ("… [+N chars]") stays visible to the reviewer.
 */
function reviewInput(input) {
  try {
    if (JSON.stringify(input ?? null).length <= REVIEW_INPUT_MAX) return input;
  } catch { /* fall through */ }
  return clipDeep(input, 20000);
}

function echoText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
  return '';
}

/** Its own allowed tools into the CLI args: added to an existing --allowedTools list, else a new one. Mutates args. */
/** The host a tool call names (input.url), lower case, or null. */
function hostOf(input) {
  // The site, not the exact host: studio.youtube.com and www.youtube.com are one; accounts.google.com is another.
  try { return input?.url ? new URL(String(input.url)).hostname.toLowerCase().split('.').slice(-2).join('.') : null; } catch { return null; }
}

export function withAllowedTools(args, list) {
  if (!list?.length) return args;
  const i = args.indexOf('--allowedTools');
  if (i >= 0) args[i + 1] = `${args[i + 1]},${list.join(',')}`;
  else args.push('--allowedTools', list.join(','));
  return args;
}

/** Allowed-tool rules: strings, no commas or newlines (the CLI takes one comma list), 50 at most; empty -> null. */
export function cleanAllowedTools(list) {
  if (!Array.isArray(list)) return null;
  const out = list.filter((t) => typeof t === 'string' && t.trim() && t.length <= 400 && !/[,\r\n]/.test(t)).map((t) => t.trim()).slice(0, 50);
  return out.length ? out : null;
}

export class Agent {
  /**
   * @param {{id:string,name:string,cwd:string,sessionId?:string,model?:string,permissionMode?:string,effort?:string,fork?:boolean,worldTools?:boolean,eyes?:boolean}} spec
   * @param {{emit:(agentId:string, kind:string, payload?:object)=>void, persist:()=>void, log:(...a:any[])=>void, eyes?:(agentId:string)=>Promise<{data:string,mediaType:string}|null>}} hub
   */
  constructor(spec, hub) {
    this.kind = 'owned';
    this.id = spec.id;
    this.name = spec.name;
    // A move to this runtime (runtime-note.js): said once, with the next message.
    this.moveNote = typeof spec.moveNote === 'string' ? spec.moveNote : null;
    Object.assign(this, lateFields(spec)); // the summary that was missing at its move (late-summary.js)
    this.bookedMove = cleanBooking(spec.bookedMove); // a runtime move the owner booked while it worked (booked-move.js)
    this.planHome = cleanPlanHome(spec.planHome); // where it goes back to when that app's plan refills (plan-move.js)
    // The stretches this agent ran on other runtimes before this one (stretches.js): one thread on his page across moves.
    this.stretches = Array.isArray(spec.stretches) ? spec.stretches.slice(-MAX_STRETCHES) : [];
    this.freshSince = Number.isFinite(spec.freshSince) ? spec.freshSince : null; // when it was last put on a new thread (thread-brief.js sinceFresh)
    this.droppedJobs = cleanDrops(spec.droppedJobs); // when he dropped a job that had begun: its transcript has no line for it
    this.lastMoveNote = typeof spec.lastMoveNote === 'string' ? spec.lastMoveNote : null; // the brief it was given at its last move: the next move carries it on
    // Its schedule (schedule.js): recurring wake-ups and appointments, kept in the roster. Off by default.
    this.schedule = normalizeSchedule(spec.schedule);
    this.appointments = Array.isArray(spec.appointments) ? spec.appointments.filter((a) => a && typeof a.id === 'string' && typeof a.at === 'number') : [];
    this.wake = spec.wake && typeof spec.wake === 'object' ? { lastAt: typeof spec.wake.lastAt === 'number' ? spec.wake.lastAt : null, day: typeof spec.wake.day === 'string' ? spec.wake.day : null, count: Number(spec.wake.count) || 0 } : { lastAt: null, day: null, count: 0 };
    // Its Claude account (accounts.js): a pin from the roster (null: the village's choice), and the one its process runs on.
    this.accountPin = typeof spec.account === 'string' && spec.account ? spec.account : null;
    this.accountId = null;
    this.creditFamily = modelFamily(spec.creditFamily);
    /** What a refusal in the running turn said ({kind, resetsAt, window}): failover once the turn has ended. */
    this.limitHit = null;
    /** The turn running now died on the network (network.js); the engine decides at its end. */
    this.netHit = null;
    this.authHit = null;
    /** Waiting for the internet: { since, resume } (resume: a turn died on it and is carried on when it is back). */
    this.offline = null;
    /** Every account is out: messages wait in the journal until one comes back ({ until, resume }). */
    // Kept in the roster (9 Dec: six agents parked by the 7 Dec outage lost it in a restart and showed "error · success"
    // for two days, their cut-off turns never carried on): restored, the 15 s accounts check carries them on as before.
    this.parked = restoreParked(spec.parked);
    this.exitWaiters = [];
    /** At its desk without a process: nothing to do, and the next message starts one (rest). */
    this.resting = false;
    // What its last process ran with, so an agent at rest shows the same mode and effort as before.
    const ran = spec.ranWith && typeof spec.ranWith === 'object' ? spec.ranWith : {};
    this.effectivePermissionMode = typeof ran.mode === 'string' ? ran.mode : null;
    this.modeRemembered = Boolean(this.effectivePermissionMode); // from before this engine run: shown, but no move counts on it (move-mode.js)
    /** The scheduled message on its way (its uuid) until the CLI takes it in: never two queued at once. */
    this.scheduledPending = null;
    /** The running turn was started by the schedule (and nobody else joined it): the page does not treat it as the owner's. */
    this.scheduledRun = false;
    this.scheduledMixed = false;
    this.cwd = spec.cwd;
    this.sessionId = spec.sessionId || null;
    // Who it is across threads (1 Dec, Anorak: a villager keeps its hours and card when it starts a new thread): the
    // session it was first known by. null = its session is its identity (every agent before newThread).
    this.identity = typeof spec.identity === 'string' && spec.identity ? spec.identity : null;
    // Its own allowed tools beside the world tools (1 Dec, the ASI Piller: the Daily Pill villager runs without bypass
    // and needs exactly a few commands; Claude Code rule syntax, e.g. Read or Bash(node C:/x/say.mjs:*)). null: none.
    this.allowedTools = cleanAllowedTools(spec.allowedTools);
    // Only its allowed tools, nothing asked (Anorak, 2 Dec: the summoned Tyler on a stranger's machine stopped on a
    // permission card and no video came): a call outside the list is refused at once, with one plain line in its thread.
    this.allowedOnly = spec.allowedOnly === true;
    // Its own auto-compact window (the CLI's --autocompact; Anorak 3 Dec: a thread re-read at 800K on every turn is what
    // burns the week): 'auto' or 100k..1M tokens; none = the CLI's default (compact near the end of the window).
    this.autocompact = autocompactValue(spec.autocompact);
    this.keptContextWindows = cleanKeptContextWindows(spec.keptContextWindows);
    // Warm compaction (warm-compact.js; Anorak 8 Dec): off unless switched on for this agent. turnEndedAt: when its last
    // turn ended; warmCompactFor: the pause a warm compaction was already asked for.
    this.warmCompact = spec.warmCompact === true;
    this.turnEndedAt = null;
    this.warmCompactFor = null;
    /** A compaction asked for (compact): { keep, at, warm }, sent as '/compact' at its next pause. */
    this.compactPending = null;
    /** The '/compact' that went out and is not checked yet (checkCompacted): { at, warm, before, boundary, uuid }. */
    this.compactWatch = null;
    // Locked (Anorak 2 Dec 10:23; the foremen, the stranger's Tyler): its mode, Chrome switch and allowed tools change
    // only from the owner's page (index.js lockGuard).
    this.locked = spec.locked === true;
    // Rules the engine judges itself for such an agent (allow-rules.js): command regexes, read/write globs, tool names.
    this.allowRules = cleanAllowRules(spec.allowRules);
    this.model = spec.model || null;
    // A model of another harness saved in the roster (the owner, 2 Dec: a Claude villager offered Grok 4.7) runs as the
    // default instead, said once in the log.
    if (this.model && !modelFitsHarness('claude', this.model).ok) { hub?.log?.(`[${spec.name}] saved model ${this.model} is not a Claude model: running the default`); this.model = null; }
    this.permissionMode = spec.permissionMode || null;
    this.effort = spec.effort || null;
    this.resolvedEffort = typeof ran.effort === 'string' ? ran.effort : null; // what the CLI actually runs with (get_settings applied.effort), e.g. the default when effort is null
    this.fork = !!spec.fork;
    this.forkedFrom = spec.fork ? spec.sessionId || null : null; // until the fork's first turn, sessionId is still the original's
    this.worldTools = spec.worldTools !== false; // the Oasis MCP server (worldtools.js); on unless the roster says false
    // Claude in Chrome (chrome.js): the owner's real browser, every call asking first. Off unless the roster says true.
    this.chrome = spec.chrome === true;
    // Its build profile and the build running in its body (build.js; Anorak 5 Dec): one body, two threads.
    this.buildProfile = cleanBuildProfile(spec.buildProfile);
    this.building = cleanBuilding(spec.building);
    // A build agent (one agent per video, Anorak 5 Dec 18:51): the show agent it builds for; and on a show agent, the
    // build agents he dismissed, their threads kept for reading (openBuild).
    this.buildFor = typeof spec.buildFor === 'string' && /^agent-[A-Za-z0-9-]{1,40}$/.test(spec.buildFor) ? spec.buildFor : null;
    this.pastBuilds = Array.isArray(spec.pastBuilds) ? spec.pastBuilds.filter((p) => p && typeof p.sessionId === 'string').slice(-20) : [];
    this.restartPending = false;
    // Eyes: each message from the owner carries a picture from this agent's avatar (send()). Kept in the roster.
    this.eyes = typeof spec.eyes === 'boolean' ? spec.eyes : EYES_DEFAULT.test(this.name || '');
    // Voice: each reply ends with a <spoken> line its avatar says out loud (voice.js). Kept in the roster.
    // On for every agent (the owner, 2026-11-16: each reply has a spoken line; the page plays it when he opens the
    // agent). Off only where the owner switched it off himself (`speakSet`): a `speak: false` saved before this
    // default existed was the old default, not his choice.
    this.speakSet = spec.speakSet === true;
    this.speak = this.speakSet && typeof spec.speak === 'boolean' ? spec.speak : VOICE_DEFAULT.test(this.name || '');
    // The voice the agent picked for itself (a key of the village's list, voice.js); the owner's pick on the page wins over it.
    this.voiceChoice = isVoiceKey(spec.voiceChoice) ? spec.voiceChoice : null;
    // It has been told once that it may pick one.
    this.voiceOffered = spec.voiceOffered === true;
    this.sendChain = Promise.resolve(); // messages go out in the order they were sent, also while one waits for its picture
    /** uuids of messages waiting in sendChain: a leftover pass (flushLeftovers) leaves those to their own turn in the chain. */
    this.inFlight = new Set();
    /** When this agent was told to carry on after an engine restart (until that turn ends): its sign says "resumed". */
    this.resumedAt = null;
    this.hub = hub;
    this.proc = null;
    this.status = STATUS.IDLE;
    this.statusReason = 'not started';
    // The last turn's outcome survives engine restarts (outcome.js): waiting / needs-you / cut off, not all idle.
    this.lastOutcome = restoreOutcome(spec);
    /** When the running turn started (kept in the roster: a restart mid-turn reads as "stopped mid-turn"). */
    this.turnOpenAt = null;
    if (this.lastOutcome) {
      const shown = statusForOutcome(this.lastOutcome);
      this.status = shown.status;
      this.statusReason = shown.reason;
    }
    this.control = new Map(); // request_id -> {resolve, timer}
    this.permissions = new Map(); // request_id -> request (from CLI)
    this.pendingUser = new Map(); // uuid -> {text, sentAt, turnWasRunning, turnIndex, from, command}
    this.expiredUser = new Map(); // given up at the last turn's end; their echo may still come with the next turn
    clearTurn(this);
    this.ownerOpen = spec.ownerOpen === true; // the owner's message it took and has not answered (turn-origin.js)
    this.hostDenied = new Set();
    /** When the running turn began in this process (turnOpenAt outlives an engine restart, this does not): the page's running clock. */
    this.turnSince = null;
    this.turnRunning = false;
    this.interruptTurn = null; // turn index an interrupt was sent in (it never applies to a later turn)
    this.reqN = 0;
    this.stderrTail = [];
    this.meta = {}; // from initialize: models, account, version
    this.lastContext = this.withNote(null);
    this.killing = false;
    this.norm = new Normalizer(this.id, (kind, payload) => this.onEvent(kind, payload), { mode: 'live' });
    // The first model call after a move, a new thread or a start says how full it is; the rest of the turn is left to refreshContext.
    this.norm.onContext = (usedTokens) => {
      if (this.moveNote || (this.lastContext && !this.lastContext.estimate)) return;
      const maxTokens = this.lastContext?.maxTokens || null;
      this.setContext({ usedTokens, maxTokens, percent: maxTokens ? Math.round((usedTokens / maxTokens) * 1000) / 10 : null, model: this.norm.model || null });
    };
    this.norm.ownerCtx = () => ({
      interrupted: interruptApplies(this.interruptTurn, this.turnIndex || 0),
      pendingPermissions: [...this.permissions.values()].filter((r) => !r.synthetic).length,
      permissionMode: this.permissionMode,
      hostDenied: this.hostDenied,
    });
  }

  emit(kind, payload = {}) { this.hub.emit(this.id, kind, payload); }

  snapshot() {
    return {
      id: this.id, kind: this.kind, name: this.name, cwd: this.cwd, sessionId: this.sessionId, identity: this.identity || this.sessionId,
      model: this.model, resolvedModel: this.norm.model, permissionMode: this.permissionMode,
      // 'While building: these tools' (his settings line) and the build in its body now (build.js).
      buildProfile: this.buildProfile, building: this.building ? { title: this.building.title, startedAt: this.building.startedAt, by: this.building.by, model: this.building.model, endedAt: this.building.endedAt || null, state: this.building.state || 'building', line: this.building.line || null } : null, buildFor: this.buildFor, pastBuilds: this.pastBuilds,
      effectivePermissionMode: this.effectivePermissionMode || null, effort: this.effort,
      resolvedEffort: this.resolvedEffort, eyes: this.eyes, chrome: this.chrome, speak: this.speak, voiceChoice: this.voiceChoice, status: this.status, statusReason: this.statusReason, turnSince: this.turnRunning ? this.turnSince : null, alive: !!this.proc || this.resting,
      pid: this.proc?.pid || null, pendingUser: this.pendingUser.size,
      permissions: [...this.permissions.values()].map((r) => this.describePermission(r)),
      runningSubagents: this.norm.runningSubagents?.() || [],
      context: this.lastContext, models: this.meta.models || null,
      lastOutcome: this.lastOutcome ? outcomeForRoster(this.lastOutcome) : null,
      resumedAt: this.resumedAt,
      schedule: this.schedule, appointments: this.appointments,
      nextWake: this.hub.nextWake ? this.hub.nextWake(this) : null,
      wakesToday: this.hub.wakesToday ? this.hub.wakesToday(this) : 0,
      scheduledRun: this.scheduledRun && !this.scheduledMixed,
      account: this.accountId ? { id: this.accountId, label: this.hub.accountLabel ? this.hub.accountLabel(this.accountId) : this.accountId } : null,
      accountPin: this.accountPin,
      allowedTools: this.allowedTools,
      allowedOnly: this.allowedOnly,
      autocompact: this.autocompact,
      contextWindow: this.autocompact,
      contextWindowPending: Boolean(this.restartPending && this.turnRunning),
      pendingContextWindow: null,
      warmCompact: this.warmCompact,
      compactPending: Boolean(this.compactPending),
      locked: this.locked,
      allowRules: this.allowRules,
      parked: this.parked ? { until: this.parked.until, movingTo: this.switchingNow ? this.bookedMove?.runtime || this.switchingNow.to : null } : null,
      offline: this.offline && !this.offline.unsure ? { since: this.offline.since, reason: this.offline.reason } : null,
      bookedMove: this.bookedMove && this.waitingForHelper === this.bookedMove ? { ...this.bookedMove, waitingForHelper: true } : this.bookedMove || null,
      runtimeMovingTo: this.switchingNow?.to || null,
      planHome: homeView(this.planHome),
    };
  }

  // A default/alias can resolve differently from its spelling. Keep a refused family through
  // a process/account switch and roster restore until the CLI tells us what it runs again.
  get accountModel() {
    const chosen = modelFamily(this.building?.model || this.model);
    return this.creditFamily || (chosen && !['default', 'best', 'opusplan'].includes(chosen) ? chosen : modelFamily(this.norm.model) || chosen || 'default');
  }

  rosterEntry() {
    return { id: this.id, name: this.name, cwd: this.cwd, sessionId: this.sessionId, ...(this.identity ? { identity: this.identity } : {}), ...(this.freshSince ? { freshSince: this.freshSince } : {}), ...(this.allowedTools ? { allowedTools: this.allowedTools } : {}), ...(this.allowedOnly ? { allowedOnly: true } : {}), ...(this.autocompact ? { autocompact: this.autocompact } : {}), ...(this.keptContextWindows ? { keptContextWindows: this.keptContextWindows } : {}), ...(this.warmCompact ? { warmCompact: true } : {}), ...(this.locked ? { locked: true } : {}), ...(this.allowRules ? { allowRules: this.allowRules } : {}), model: this.model, permissionMode: this.permissionMode, effort: this.effort, eyes: this.eyes, speak: this.speak, ...(this.speakSet ? { speakSet: true } : {}), ...(this.voiceChoice ? { voiceChoice: this.voiceChoice } : {}), ...(this.voiceOffered ? { voiceOffered: true } : {}), ...(this.worldTools ? {} : { worldTools: false }), ...(this.chrome ? { chrome: true } : {}), ...(this.buildProfile ? { buildProfile: this.buildProfile } : {}), ...(this.building ? { building: this.building } : {}), ...(this.buildFor ? { buildFor: this.buildFor } : {}), ...(this.pastBuilds.length ? { pastBuilds: this.pastBuilds } : {}), ...(this.lastOutcome ? { lastOutcome: outcomeForRoster(this.lastOutcome) } : {}), ...(this.turnOpenAt ? { turnOpenAt: this.turnOpenAt } : {}), ...(this.ownerOpen ? { ownerOpen: true } : {}), ...(this.parked ? { parked: this.parked } : {}), ...(this.proc?.pid ? { pid: this.proc.pid } : {}), ...(this.effectivePermissionMode || this.resolvedEffort ? { ranWith: { mode: this.effectivePermissionMode, effort: this.resolvedEffort } } : {}), ...(this.schedule ? { schedule: this.schedule } : {}), ...(this.appointments.length ? { appointments: this.appointments } : {}), ...(this.wake.lastAt || this.wake.count ? { wake: this.wake } : {}), ...(this.accountPin ? { account: this.accountPin } : {}), ...(this.creditFamily ? { creditFamily: this.creditFamily } : {}), ...(this.moveNote ? { moveNote: this.moveNote } : {}), ...lateForRoster(this), ...(this.bookedMove ? { bookedMove: this.bookedMove } : {}), ...(this.planHome ? { planHome: this.planHome } : {}), ...(this.stretches.length ? { stretches: this.stretches } : {}), ...(this.lastMoveNote ? { lastMoveNote: this.lastMoveNote } : {}), ...(this.droppedJobs.length ? { droppedJobs: this.droppedJobs } : {}) };
  }

  /** Nothing running, nothing queued, no decision open: a scheduled wake-up may go out now. */
  isIdle({ takeOver = false } = {}) {
    // An always-allow ask (askAllowedTools) waits on the owner without holding the agent: its wakes still go out.
    return !this.turnRunning && !this.pendingUser.size && (takeOver || (!this.switchingNow && !this.hub.holdForMove?.(this))) && ![...this.permissions.values()].some((r) => !r.synthetic) && !this.inFlight.size && !this.killing && !this.restartPending;
  }

  /** A wake-up from the schedule (schedule.js wakeMessage: { note, text, label }). */
  wakeUp(message) {
    return this.send(message.text, { scheduled: { note: message.note, label: message.label } });
  }

  // ------------------------------------------------------------------ process
  /** configDir: the chosen account's own Claude folder (a full login, accounts.js), or null for the default one. */
  buildArgs(configDir = null) {
    this.configDirInUse = configDir;
    const args = [
      '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--include-partial-messages', '--replay-user-messages', '--forward-subagent-text',
      '--permission-prompt-tool', 'stdio',
    ];
    // A build in its body (Anorak 5 Dec): its own thread runs on the build profile, whatever the agent's own switches
    // say (they stay as they are and come back when the build ends): the profile's model, its list and nothing else,
    // no browser, no world tools, no say, wake or tell, no memory; me.mjs only to file its video and walk to him.
    // A full build (the owner, 6 Dec: the Studio's video agent is a full agent) runs as any agent does; only a kept one is held.
    const b = this.building && !this.building.full ? this.building : null;
    const model = this.building ? (this.building.model || this.model) : this.model;
    if (model) args.push('--model', model);
    // An agent kept to its allowed list runs in default mode, whatever it was given or inherits (Merge Goat on
    // 52004e04: in acceptEdits it could edit its own allowed script before any call reached the engine), and without
    // the person's own user settings, whose allow rules would pass unjudged. And without the folder's project and local
    // settings too (Merge Goat's MEDIUM, Anorak 5 Dec 16:05): in a trusted folder their allow rules also pass unjudged
    // (C:/cb_video/claude's local settings allow bare Bash: checked live 5 Dec, claude -p in the default mode, an
    // off-list 'node -e' ran with 'project,local' and was refused with no sources). So its own list is the WHOLE limit.
    // The engine's own --settings (the plugin off) is a flag, not a source: it still applies.
    // A build in its body: the same, its build list is the whole limit.
    if (this.allowedOnly || b) args.push('--permission-mode', 'default', '--setting-sources', '');
    else if (this.permissionMode) args.push('--permission-mode', this.permissionMode);
    // Online-mission builders (Hacker #2, 22 Dec): restrict the CLI's built-in tool set to EXACTLY the 5 file tools
    // and strict MCP config so ListAgents, SendMessage, CronCreate, EnterPlanMode, Bash, WebFetch, etc. never load.
    if (b?.onlineMission) args.push('--tools', ONLINE_MISSION_TOOLS.join(','), '--strict-mcp-config');
    // One --settings for the session: with no mode of its own, on an account with a Claude folder of its own, the
    // owner's main permission settings (accounts.js inheritedPermissions: his written default mode and rules, never
    // bypassPermissions); and always the installed Oasis plugin off (worldtools.js engineSettingsArgs: its world server
    // is his real Oasis on 4516, so in a second copy an agent could build in his village; 30 Nov). His desktop
    // sessions keep the plugin.
    const inherited = !this.permissionMode && !this.allowedOnly && !b && configDir ? (this.hub.inheritedSettings?.() || null) : null;
    args.push(...engineSettingsArgs({ base: inherited, configDir }));
    if (this.effort) args.push('--effort', this.effort);
    if (this.autocompact) args.push('--autocompact', String(this.autocompact));
    // Its own engine's world server, always (the plugin is off for this session).
    if (this.worldTools && !b) args.push(...worldToolsArgs({ cwd: this.cwd, configDir, viaPlugin: false, agentId: this.id, agentSecret: this.secret }));
    // A build whose rules name world tools (the Studio's video agent: read the stations, place its result): the engine's
    // world server, but none of its tools pre-allowed; each call comes to the engine and is judged by the build's rules
    // (onControlRequest), so a tool limited to some ids is held to them.
    if (b && b.rules?.tools?.length) args.push('--mcp-config', worldToolsConfigFile());
    // Its own allowed tools go into the same --allowedTools list (one flag, so neither list replaces the other).
    // A build: its build list instead (no me.mjs: no secret in its environment, see start).
    withAllowedTools(args, b ? b.allow : this.allowedTools);
    // Its deny list (build.js: ASI Piller 7 Dec, .env files, ~/.ssh, ~/.claude, AppData): the CLI's own --disallowedTools,
    // which wins over every allow rule, so a broad "Read" cannot reach them.
    if (this.building?.deny?.length) args.push('--disallowedTools', this.building.deny.join(','));
    // Its folder's memory, read and written without a question (memory.js; Anorak 2 Dec 06:46-06:47: the engine's own
    // spawn arguments, never the owner's settings files), for every villager, Strict or not, allowed-only or not.
    // Both spellings of that folder: the main Claude folder's, and the account folder's the CLI itself names to the
    // agent (its projects folder is a link to the main one, accounts.js linkProjects; 2 Dec 10:29 a memory write under
    // .claude-yahoo stopped on a card for 8 hours because only the main spelling was allowed).
    if (this.cwd && !b) {
      withAllowedTools(args, memoryAllowRules(memoryDirFor(this.cwd)));
      // With no account folder of its own, the CLI's is the one the engine was started with (CLAUDE_CONFIG_DIR, as a
      // copy started from such a shell: the start smoke of 6 Dec read MEMORY.md under .claude-yahoo and was asked).
      const cliDir = configDir || process.env.CLAUDE_CONFIG_DIR || null;
      if (cliDir) withAllowedTools(args, memoryAllowRules(path.join(cliDir, 'projects', projectKey(this.cwd), 'memory')));
      // The rules above don't pass in default mode (a .claude* folder is 'sensitive' to the CLI); this one does.
      withAllowedTools(args, meAllowRules(ME_SCRIPT_PATH));
    }
    if (this.chrome && !b) args.push(...chromeArgs());
    if (this.sessionId) {
      // --resume finds a session by id even from another cwd (verified), so look in every project dir.
      const exists = !!findSessionFile(this.sessionId, this.cwd);
      if (exists) {
        args.push('--resume', this.sessionId);
        if (this.fork) args.push('--fork-session');
      } else {
        // Never-used session (no transcript yet): claim the id instead of resuming it.
        args.push('--session-id', this.sessionId);
      }
    } else {
      this.sessionId = randomUUID();
      args.push('--session-id', this.sessionId);
    }
    // And everything else its start note tells it to do: its own card (named by its session, so after the id above),
    // the Oasis-today page, the questions folder, say.mjs, SendUserFile (start-rules.js; the 0.7.8 gate, 6 Dec: a fresh
    // agent's first act, reading its own card, waited on a card).
    // Not for an agent kept to its allowed list (its list is the owner's, Merge Goat's LOW), nor for a build agent (a build runs
    // its list and nothing else: Merge Goat's MEDIUM of 5 Dec, kept when the build body met the start rules on 6 Dec).
    if (this.cwd && !this.allowedOnly && !this.building && !this.buildFor) { try { withAllowedTools(args, this.hub.startRules?.(this) || []); } catch { /* no rules: it asks, as before */ } }
    return args;
  }

  /**
   * Its turn to start (start-pace.js: only so many Claude starts in two minutes). In line it shows as working, with why:
   * it has a message or a cut-off turn. The owner's message takes it out of the line (index.js prioritizeOwnerAgent), and
   * while it owes him something it never joins (Merge Goat 5719, Hacker 2111).
   */
  async waitTurn() {
    const pace = this.hub.claudeStarts;
    if (!pace) return;
    if (this.owesHim()) return pace.take(this.id);
    const mine = pace.turn(this.id);
    if (!pace.waits(this.id)) return mine;
    this.hub.log(`[${this.name}] waits its turn to start`);
    const before = [this.status, this.statusReason];
    const words = 'starts in a moment, a few agents go first';
    this.setStatus(STATUS.WORKING, words);
    await mine;
    // What it showed before, until its start says more: it may not start after all (moved, the line down, engine closing).
    if (this.statusReason === words) this.setStatus(...before);
  }

  /** A message of the owner's waits for it (accounts out, line down, a restart), or it took one and has not answered (his turn was refused). */
  owesHim() { return this.ownerOpen || Boolean(this.hub.journal?.queuedFor(this.id).some((e) => e.from?.kind === 'owner')); }

  /** fn at its turn to start; a place it did not use after all (moved meanwhile, no start possible) is free again at once. */
  async inTurn(fn) {
    if (!this.hub.claudeStarts) return fn();
    await this.waitTurn();
    try { return await fn(); } finally { this.hub.claudeStarts.drop(this.id); }
  }

  /**
   * At its desk without a process: after a restart, or when its account changed, with nothing to do. Its thread, status
   * and settings show as with one; the next message starts it (sendNow). A process that nobody talks to costs 400 MB, and
   * its start 8 to 10 connections.
   */
  rest() {
    if (this.proc || this.isGone()) return;
    this.resting = true;
    this.killing = false; // the process that went is no reason to call it busy (isIdle)
    if (this.sessionId && !this.fork && !this.historyShown) this.replayHistory();
    this.accountId = this.hub.chooseAccount?.(this)?.id || null;
    this.recomputeStatus();
  }

  /** Idle, and its account is out (or another one is to be used): its process goes, and the next message starts it there. */
  async restElsewhere(why = '') {
    if (this.isGone()) return;
    const from = this.accountId;
    if (this.proc) {
      this.switching = true;
      const gone = new Promise((resolve) => this.exitWaiters.push(resolve));
      this.kill();
      await gone;
      this.switching = false;
    }
    this.rest();
    this.saidAccount(from, why);
  }

  saidAccount(from, why) {
    if (this.accountId === from) return;
    if (from) this.accountMovedAt = this.hub.now ? this.hub.now() : Date.now();
    this.hub.log(`[${this.name}] account: ${from || 'none'} -> ${this.accountId || 'none'}${why ? ` (${why})` : ''}`);
    this.emit('account', { from, to: this.accountId, why });
  }

  start() {
    if (this.proc || this.hub.stopping?.() || this.hub.restoreSessionHeld?.(this.id) || this.isGone()) return;
    if (!fs.existsSync(this.cwd)) {
      this.setStatus(STATUS.ERROR, `cwd does not exist: ${this.cwd}`);
      this.emit('error', { message: `cwd does not exist: ${this.cwd}` });
      return;
    }
    // Its Claude account first (accounts.js): an account with a Claude folder of its own decides which plugins it has.
    const account = this.hub.chooseAccount ? this.hub.chooseAccount(this) : null;
    const args = this.buildArgs(account && this.hub.accountConfigDir ? this.hub.accountConfigDir(account.id) : null);
    if (args.includes('--resume') && !this.historyShown) this.replayHistory();
    this.fork = false; // only fork on the first start
    // Note: with 5.x models TodoWrite is not offered in -p mode (CLAUDE_CODE_ENABLE_TODO_TOOLS=1 did not
    // change that in 2.1.316). Todos arrive as TaskCreate/TaskUpdate calls, which the normalizer maps.
    // SendUserFile is off in -p mode unless the host shows files by path; the Oasis does (files.js, /file/<id>).
    // Checked with 2.1.318: the init tool list gains SendUserFile, and its result lists each validated path.
    // OASIS_AGENT_ID / OASIS_ENGINE_URL: who it is in the village and where the engine listens (scripts/voice.mjs reads them).
    // Its Claude account (accounts.js): the token goes into this child's environment only (the CLI keeps it out of the
    // agent's own shell); the CLI login drops any inherited one. Every account out: the one that comes back first.
    // An account with a full login of its own runs with CLAUDE_CONFIG_DIR instead of a token.
    this.accountId = account?.id || null;
    this.noteChrome(account);
    // Its own secret for this process (origin.js): say.mjs and me.mjs send it, so the engine knows who writes.
    this.secret = newSecret();
    // A build's thread gets no secret (Tyler 5 Dec: its list is a tripwire, it may run scripts it writes; without the
    // secret a script's say, wake or tell arrives as an unverified sender and moves nobody). Its video and the walk to
    // him come from its watcher (video.mjs as a named sender).
    const env = this.childEnv(account);
    // A build's fixed variables (build.js cleanBuildEnv: never PATH, the agent's identity or its account).
    if (this.building?.env) for (const [k, v] of Object.entries(this.building.env)) if (!(k in env)) env[k] = v;
    // Scratch agents and online-mission builders stay completely off the owner's auto-memory.
    if (this.building?.onlineMission || path.resolve(this.cwd).toLowerCase().startsWith(SANDBOX_ROOT.toLowerCase())) env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1';
    this.hub.log(`[${this.name}] spawn claude ${args.join(' ')} (cwd ${this.cwd})`);
    // A build runs in its profile's folder when it names one (the video desk: its rules are relative to it).
    // Who pays for this process (api-key.js; cleanEnv decides the same way): its sign-in failure names the way out.
    { const child = cleanEnv(env); this.payer = child.ANTHROPIC_API_KEY || child.ANTHROPIC_AUTH_TOKEN ? 'key' : 'subscription'; }
    if (this.payer === 'key') this.hub.log(`[${this.name}] runs on the API key in the engine's environment`);
    let proc;
    try {
      proc = spawnClaude(args, { cwd: (this.building && this.building.cwd) || this.cwd, env, startFor: this.id });
    } catch (e) { // as hermes.js: a start that fails is this agent's error, whoever asked for it
      this.hub.log(`[${this.name}] Claude Code did not start: ${e.message}`);
      this.setStatus(STATUS.ERROR, 'Claude Code did not start: send it a message');
      this.emit('error', { message: `Claude Code did not start: ${e.message}` });
      return;
    }
    // Below normal (the hidden Daily Pill builder's BELOW_NORMAL_PRIORITY_CLASS): set before its first message, so every
    // process it starts inherits it.
    if (this.building?.lowPriority && proc.pid) { try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (e) { this.hub.log(`[${this.name}] build: below-normal priority not set (${e.message})`); } }
    this.proc = proc;
    this.resting = false;
    this.procStartedAt = Date.now();
    this.killing = false;
    this.sentSinceStart = false;
    this.youDue = true; // a new process: its first message from the owner carries who it is (character.js)
    this.stderrTail = [];
    this.turnRunning = false;
    this.pendingUser.clear();
    this.expiredUser.clear();
    clearTurn(this); // a turn the last process died in; what he is still owed (ownerOpen) stays
    this.persist();
    onLines(proc.stdout, (line) => this.onLine(line));
    onLines(proc.stderr, (line) => {
      this.stderrTail.push(line);
      if (this.stderrTail.length > 20) this.stderrTail.shift();
      this.hub.log(`[${this.name}] stderr: ${line}`);
    });
    proc.on('error', (err) => {
      this.emit('error', { message: `spawn failed: ${err.message}` });
    });
    proc.stdin.on('error', (err) => this.hub.log(`[${this.name}] its process no longer reads (${err.code || err.message})`)); // caught in spawnClaude; the exit ends the turn
    proc.on('exit', (code, signal) => this.onExit(code, signal));
    // Back from a restart: show what the last turn came to (waiting / needs you / cut off), not "ready".
    this.recomputeStatus();
    // Zero-cost handshake: returns models, account, commands. No API turn is spent.
    this.request('initialize', {}).then(async (r) => {
      if (r?.ok) {
        const d = r.data || {};
        // Which account its login is (free): one quota with any other signed in to the same email (a folder signed in
        // to the wrong account included; Anorakdev, 21 Dec).
        if (this.accountId && d.account) this.hub.noteAccount?.(this.accountId, d.account);
        this.meta = {
          // Plus the Claude models out after this CLI's list (models.js), so the pickers offer them before an upgrade.
          models: withNewerClaude((d.models || []).map((m) => ({
            value: m.value, resolvedModel: m.resolvedModel, displayName: m.displayName,
            ...(m.supportsEffort ? { supportsEffort: true, supportedEffortLevels: m.supportedEffortLevels || [] } : {}),
          }))),
          subscription: d.account?.subscriptionType || null,
          version: d.claude_code_version,
          permissionMode: d.current_permission_mode,
        };
        if (!this.permissionMode && d.current_permission_mode) { this.effectivePermissionMode = d.current_permission_mode; this.modeRemembered = false; }
        await this.readEffort();
        this.emit('meta', { models: this.meta.models, subscription: this.meta.subscription, claudeCodeVersion: this.meta.version, permissionMode: d.current_permission_mode, resolvedEffort: this.resolvedEffort });
        // Zero-cost context read on start/resume so the panel shows the real maxTokens Claude Code is running with.
        await this.refreshContext().catch(() => null);
      }
    });
  }

  /** The effort the process runs with right now (zero cost). undefined when the CLI could not say. */
  async readEffort() {
    const s = await this.request('get_settings', {}, 10000);
    if (!s.ok) return undefined;
    this.resolvedEffort = s.data?.applied?.effort ?? null;
    return this.resolvedEffort;
  }

  /** Show the resumed conversation's recent past in the feed (read from the transcript, no API call). */
  replayHistory() {
    this.historyShown = true;
    const file = findSessionFile(this.sessionId, this.cwd);
    if (!file) return;
    try {
      // The last 256 KB. Each event keeps its line's offset (`at`), so the page can load what came before (history.js).
      for (const event of readHistoryTail(file, this.id, 256 * 1024)) {
        const { v: _v, agentId: _agentId, ts: _ts, kind, ...payload } = event;
        this.emit(kind, payload);
      }
    } catch (e) {
      this.hub.log(`[${this.name}] history replay failed: ${e.message}`);
    }
  }

  onExit(code, signal) {
    const wasKilling = this.killing;
    const wasIdle = !this.turnRunning;
    const queued = this.pendingUser.size;
    const livedMs = Date.now() - (this.procStartedAt || Date.now());
    this.proc = null;
    for (const [, c] of this.control) { clearTimeout(c.timer); c.resolve({ ok: false, error: 'process exited' }); }
    this.control.clear();
    for (const id of this.permissions.keys()) this.emit('permission.resolved', { requestId: id, behavior: 'cancelled' });
    this.permissions.clear();
    let back = false;
    for (const p of this.pendingUser.values()) back = this.noteBack(p) || back;
    if (back) this.persist();
    this.pendingUser.clear();
    // The old child can no longer finish its turn. Replay the journal on restart.
    this.withdrawnForMove = false;
    this.turnRunning = false;
    if (this.compactWatch) {
      this.hub.log(`[${this.name}] its process stopped during a compaction: not checked`);
      this.compactWatch = null;
    }
    this.scheduledPending = null;
    this.scheduledRun = false;
    // Background subagents live inside this process: they stopped with it.
    this.norm.endOpenSubagents('stopped', 'the agent process stopped');
    this.emit('exit', { code, signal, stderr: wasKilling ? undefined : this.stderrTail.slice(-5), ...(this.switching ? { switching: true } : {}) });
    for (const done of this.exitWaiters.splice(0)) done();
    const after = exitStatus({ killing: wasKilling, code, signal, idle: wasIdle, queued, livedMs });
    if (after.resting) this.hub.log(`[${this.name}] its process ended on its own while idle (code ${code}, ran ${Math.round(livedMs / 60_000)} min): resting until the next message`);
    this.setStatus(after.status, after.reason);
    // A switch that changes the start arguments (Chrome): come back with them, same session.
    if (this.restartPending) {
      this.restartPending = false;
      setTimeout(() => { if (!this.proc) this.start(); }, 300);
    }
  }

  write(obj) {
    if (!this.proc) throw new Error('agent process not running');
    this.proc.stdin.write(JSON.stringify(obj) + '\n');
  }

  /** Send a control_request and await its control_response. */
  request(subtype, fields = {}, timeoutMs = 20000, recall = null) {
    if (!this.proc) return Promise.resolve({ ok: false, error: 'not running' });
    const request_id = `oasis_${++this.reqN}`;
    return new Promise((resolve) => {
      // A recall belongs to one outstanding UUID. Its replay, removal or
      // process exit also settles the request. A slow receipt is still valid.
      if (recall) recall.endRecall = () => this.onControlResponse({ request_id, error: 'no longer pending' });
      const timer = recall ? null : setTimeout(() => { this.control.delete(request_id); resolve({ ok: false, error: 'timeout' }); }, timeoutMs);
      this.control.set(request_id, { resolve, timer, subtype });
      try { this.write({ type: 'control_request', request_id, request: { subtype, ...fields } }); }
      catch (e) { clearTimeout(timer); this.control.delete(request_id); resolve({ ok: false, error: e.message }); }
    });
  }

  // ------------------------------------------------------------------ stdout
  onLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { this.hub.log(`[${this.name}] non-JSON stdout: ${line.slice(0, 200)}`); return; }
    this.hub.turnActivity?.(this.id); // the stuck-turn watchdog: anything on the stream is a sign of life
    if (msg.type === 'stream_event') this.hub.heardLine?.(true); // an answer comes in: the line works (network.js)
    switch (msg.type) {
      case 'control_response': return this.onControlResponse(msg.response || {});
      case 'control_request': return this.onControlRequest(msg);
      case 'control_cancel_request': return this.onControlCancel(msg.request_id);
      default: break;
    }
    if (msg.type === 'system' && msg.subtype === 'init') {
      if (this.creditFamily && modelFamily(msg.model) && modelFamily(msg.model) !== this.creditFamily) this.creditFamily = null;
      if (!this.turnRunning) this.turnSince = Date.now();
      this.turnRunning = true;
      if (!this.turnOpenAt) { this.turnOpenAt = Date.now(); this.persist(); }
      this.turnIndex = (this.turnIndex || 0) + 1;
      // No message on its way in: it started by itself (a background job finished). What folds in later joins it only.
      this.turnSelf = !this.turnFrom && !this.pendingUser.size && !this.expiredUser.size;
      if (msg.session_id && msg.session_id !== this.sessionId) {
        // A session the CLI replaced keeps the agent's identity (hermes.js keptIdentity); a fork's first session is new on purpose.
        if (!this.identity && this.sessionId && !this.forkPending()) this.identity = this.sessionId;
        this.sessionId = msg.session_id;
        this.persist();
      }
      this.effectivePermissionMode = msg.permissionMode;
      this.modeRemembered = false;
      this.setStatus(STATUS.WORKING, 'turn started');
    }
    if (msg.type === 'user' && msg.isReplay) this.onReplay(msg);
    // Usage (accounts.js): every rate_limit_event fills its account's windows; a refusal for usage is remembered for
    // the end of the turn. Only usage_limit_reached / model_requires_usage_credits count: never a 529 or the network.
    if (msg.type === 'rate_limit_event' && this.accountId) this.hub.recordRateLimit?.(this.accountId, msg.rate_limit_info);
    const limit = limitFrom(msg);
    if (limit?.kind === MODEL_LIMIT && msg.parent_tool_use_id) {
      // The helper may spend a different model. Consume only a pending reset, never a
      // confirmed main refusal. A synthetic helper error cannot identify a family.
      const pending = this.limitHit?.rejectedOnly ? this.limitHit : null;
      if (pending) this.limitHit = null;
      if (limit.model && this.accountId) this.hub.onHelperLimit?.(this.accountId, {
        ...limit, resetsAt: pending?.resetsAt ?? null, window: pending?.window ?? null,
      });
      if (msg.type === 'result') return; // the main turn is still running
    } else if (limit && this.turnRunning) {
      const prev = this.limitHit;
      if (limit.kind === MODEL_LIMIT) this.creditFamily = modelFamily(limit.model) || this.creditFamily || modelFamily(this.norm.model) || this.accountModel;
      if (limit.kind || prev) this.limitHit = { kind: limit.kind || prev?.kind || null, resetsAt: limit.resetsAt || prev?.resetsAt || null, window: limit.window || prev?.window || null };
      else this.limitHit = { kind: null, resetsAt: limit.resetsAt, window: limit.window, rejectedOnly: true };
    }
    // The network (network.js): a turn that dies on a dead line is told to the engine at its end, which checks the line.
    const net = networkFailureFrom(msg);
    if (net && this.turnRunning) this.netHit = net;
    // Not signed in (signin.js): the turn's end says so in one plain sentence, not the CLI's '/login'.
    const auth = authFailureFrom(msg);
    if (auth) this.authHit = auth;
    this.norm.handleStream(msg);
    if (msg.type === 'result') this.afterResult();
  }

  onControlResponse(r) {
    const c = this.control.get(r.request_id);
    if (!c) return;
    clearTimeout(c.timer);
    this.control.delete(r.request_id);
    if (r.subtype === 'success') c.resolve({ ok: true, data: r.response || {} });
    else c.resolve({ ok: false, error: r.error || 'error' });
  }

  /**
   * What the engine judges a kept agent's call by: its own list, plus READING its own memory folder (both spellings, as
   * buildArgs allows them), because its card tells it to read MEMORY.md at its start (Anorak 8 Dec, Hustler's ninth
   * release test: the summoned Tyler was told to read its index and its list forbade it; the card and the list must
   * agree). Reading only: writing there stays off its list. A folder that does not exist holds nothing (insideReal).
   */
  judgedRules() {
    if (!this.allowedOnly || !this.cwd) return this.allowRules;
    const dirs = [memoryDirFor(this.cwd)];
    const cliDir = this.configDirInUse || process.env.CLAUDE_CONFIG_DIR || null;
    if (cliDir) dirs.push(path.join(cliDir, 'projects', projectKey(this.cwd), 'memory'));
    const r = this.allowRules || { commands: [], read: [], write: [], readUnder: [], writeUnder: [], tools: [] };
    return { ...r, readUnder: [...(r.readUnder || []), ...dirs] };
  }

  /**
   * Whether it may run this command line: always for an agent not kept to a list; a kept one only where its list allows
   * it (Anorak 8 Dec, the sweep: every text the engine puts into a kept agent's turn names only what its list allows).
   */
  mayRun(command) {
    if (!this.allowedOnly) return true;
    return allowedByRules(this.judgedRules(), 'Bash', { command }, this.cwd);
  }

  /** Whether its list lets it run voice.mjs list and set (always, for an agent not kept to a list). */
  mayPickVoice() {
    return ['list', 'set george'].every((verb) => this.mayRun(`node "${VOICE_SCRIPT}" ${verb}`));
  }

  onControlRequest(msg) {
    const req = msg.request || {};
    if (req.subtype === 'can_use_tool') {
      // An agent kept to its allowed list asks nobody: whatever reaches here is outside the list. Refused at once, the
      // agent told why, and one plain line in its thread (never a card a newcomer can't read, never a silent stall).
      if ((this.allowedOnly || this.keptBuild) && req.tool_name !== 'AskUserQuestion' && (this.building?.onlineMission || req.tool_name !== 'ExitPlanMode')) {
        // A build's thread: only its build list (passed as --allowedTools); nothing else, no card, and the build stops.
        // Its own rules, if the profile has any (folders, world tools on its ids): allowed at once; the rest is refused.
        if (this.keptBuild) {
          const b = this.building;
          if (b.onlineMission) {
            const missionProblem = onlineMissionToolRefusal(req.tool_name, req.input, b.cwd || this.cwd);
            if (missionProblem) {
              this.hub.log(`[${this.name}] online mission "${b.title}": refused ${req.tool_name} (${missionProblem})`);
              return this.refuseInBuild(msg, req);
            }
          }
          // ... and nothing it places may act when pressed or reach outside (build.js buildWorldCallProblem).
          const problem = b.rules ? buildWorldCallProblem(b.rules, req.tool_name, req.input, objectIdsOf) : null;
          if (problem) this.hub.log(`[${this.name}] build "${b.title}": ${problem}`);
          // A file into its own thread from a folder it may read (sendFilesAllowed), as for any agent kept to a list.
          // Online-mission builders never send files out via SendUserFile.
          const sends = !b.onlineMission && req.tool_name === 'SendUserFile' && sendFilesAllowed(b.rules, b.allow, req.input, b.cwd || this.cwd);
          if (!problem && (sends || (b.rules && allowedByRules(b.rules, req.tool_name, req.input, b.cwd || this.cwd)))) {
            try { this.write({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { behavior: 'allow', updatedInput: req.input || {} } } }); } catch { /* the process is gone */ }
            return;
          }
          return this.refuseInBuild(msg, req);
        }
        // Inside its rules: allowed at once, no card (the person's summon was the yes).
        // Inside its rules, or an ask-class tool the person already said yes to in this turn: allowed at once.
        const asks = askByRules(this.allowRules, req.tool_name);
        // SendUserFile: every file inside a folder its Read rules or its engine rules let it read (allow-rules.js).
        const sends = req.tool_name === 'SendUserFile' && sendFilesAllowed(this.allowRules, this.allowedTools, req.input, this.cwd);
        if (sends || allowedByRules(this.judgedRules(), req.tool_name, req.input, this.cwd) || (asks && this.askCovers(req.input))) {
          try { this.write({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { behavior: 'allow', updatedInput: req.input || {} } } }); } catch { /* the process is gone */ }
          return;
        }
        // A world call on an object its rules don't name (Debugger, 2 Dec: an id replaces whatever has it): one card,
        // for this one call.
        const otherId = idAsk(this.allowRules, req.tool_name, req.input);
        if (otherId !== null) {
          const entry = { requestId: msg.request_id, ...req, receivedAt: Date.now(), askClass: 'object', description: `${this.name} wants to change the object "${otherId}" in your world (${summarizeTool(req.tool_name, req.input)}). It isn't one of its own results. Allow it this once?` };
          this.permissions.set(msg.request_id, entry);
          this.emit('permission.request', this.describePermission(entry));
          this.setStatus(STATUS.DECISION, 'permission');
          return;
        }
        // Ask class (Anorak 2 Dec 00:18): one card for the person, in plain words; their yes covers the rest of this job.
        if (asks) {
          const entry = { requestId: msg.request_id, ...req, receivedAt: Date.now(), askClass: 'browser', description: this.allowRules.ask.say || `${this.name} wants to use your browser for this one job (${summarizeTool(req.tool_name, req.input)}). Your yes covers the rest of this job.` };
          this.permissions.set(msg.request_id, entry);
          this.emit('permission.request', this.describePermission(entry));
          this.setStatus(STATUS.DECISION, 'permission');
          return;
        }
        const what = summarizeTool(req.tool_name, req.input);
        try {
          this.write({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { behavior: 'deny', message: `Not on your list (the person can't change it, so don't ask them to). ${[this.allowRules ? rulesText(this.allowRules) : null, this.allowedTools?.length ? `also ${this.allowedTools.join(', ')}` : null].filter(Boolean).join('; ') || 'Nothing is allowed'}. Do the job with exactly these. If one of these exact forms is itself refused, say in one line that it is a fault in the Oasis and stop.` } } });
        } catch { /* the process is gone */ }
        if (req.tool_use_id) this.hostDenied.add(req.tool_use_id);
        this.emit('notice', { subtype: 'permissions', text: `${this.name} tried something outside its allowed list and it was refused: ${what}` });
        this.hub.log(`[${this.name}] refused outside its allowed list: ${what}`);
        return;
      }
      // Strict permissions off: the Oasis's own server never asks, spending tools included (the owner, 9 Dec). Read on every
      // call, so switching Strict on takes effect for an agent already running (Merge Goat on 740a2f53).
      if (this.hub.strictOn?.() === false && isOasisWorldTool(req.tool_name)) {
        try { this.write({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { behavior: 'allow', updatedInput: req.input || {} } } }); } catch { /* the process is gone */ }
        return;
      }
      const entry = { requestId: msg.request_id, ...req, receivedAt: Date.now() };
      this.permissions.set(msg.request_id, entry);
      this.emit('permission.request', this.describePermission(entry));
      this.setStatus(STATUS.DECISION, req.tool_name === 'AskUserQuestion' ? 'question' : req.tool_name === 'ExitPlanMode' ? 'plan' : 'permission');
      return;
    }
    // Anything else the CLI might ask a host (hook callbacks, MCP, dialogs) is unsupported here.
    try {
      this.write({ type: 'control_response', response: { subtype: 'error', request_id: msg.request_id, error: `Oasis host does not handle ${req.subtype}` } });
    } catch { /* process gone */ }
  }

  onControlCancel(requestId) {
    if (this.permissions.delete(requestId)) {
      this.emit('permission.resolved', { requestId, behavior: 'cancelled' });
      this.recomputeStatus();
    }
  }

  describePermission(r) {
    const requestKind = r.tool_name === 'AskUserQuestion' ? 'question' : r.tool_name === 'ExitPlanMode' ? 'plan' : 'permission';
    return {
      requestId: r.requestId, requestKind, toolName: r.tool_name, toolUseId: r.tool_use_id,
      // When the CLI asked (the engine's clock): a page reload must not restart "waiting for a minute" (Companion, 26 Nov).
      askedAt: r.receivedAt || null,
      input: reviewInput(r.input), summary: summarizeTool(r.tool_name, r.input), description: r.description || null,
      suggestions: r.permission_suggestions || [], blockedPath: r.blocked_path || null,
      decisionReason: r.decision_reason || null, decisionReasonType: r.decision_reason_type || null,
      // Claude Code's own checks (a delete it cannot name) ask even in bypass: their reason first, in plain words.
      headline: permissionHeadline(r.tool_name, r.input, r.decision_reason, r.decision_reason_type),
    };
  }

  onReplay(msg) {
    // Match the echo to the message(s) we sent: same uuid, else every pending text it contains
    // (the CLI can merge queued messages). No match = a CLI-generated echo (e.g. set_model's).
    const keys = matchReplay(this.pendingUser, { uuid: msg.uuid, text: echoText(msg.message?.content) });
    // Given up at the last turn's end, and taken after all: whose turn it is still counts.
    const late = keys.length ? null : this.expiredUser.get(msg.uuid);
    if (late) this.takeMessage(late, { creditAt: this.creditStart(late) });
    for (const key of keys) {
      const p = this.pendingUser.get(key);
      p.endRecall?.();
      this.pendingUser.delete(key);
      this.takeMessage(p, { creditAt: this.creditStart(p) });
      this.hub.journal?.done(this.id, key); // it is in the transcript now
      if (key === this.scheduledPending) { this.scheduledPending = null; this.scheduledRun = true; }
      // folded = taken into the turn that was already running when we sent it (not a new turn).
      const folded = p.turnWasRunning && p.turnIndex === this.turnIndex;
      this.emit('user.consumed', { uuid: key, folded, waitedMs: Date.now() - p.sentAt, ...(folded && this.turnSelf ? { startedItself: true } : {}) });
    }
  }

  /**
   * The turn took this message: whose turn it is (turn-origin.js). His open question is kept over a restart. Its credit
   * intent (mission-credit.js take) counts from `creditAt`; `creditLater` holds it back for the caller to apply.
   */
  takeMessage(p, { creditAt = Date.now(), creditLater = null } = {}) {
    const was = this.ownerOpen;
    takeIntoTurn(this, p.from, { command: p.command });
    if (!creditLater) {
      const newTurn = !p.turnWasRunning || p.turnIndex !== this.turnIndex;
      this.hub.takeOwnerTab?.(this.id, { from: p.from, ownerTab: p.ownerTab || null, newTurn });
    }
    if (this.ownerOpen !== was) this.persist();
    if (p.credit && !p.creditTaken) {
      p.creditTaken = true;
      if (creditLater) creditLater.push(p.credit);
      else this.hub.takeCredit?.(this.id, p.credit, creditAt);
    }
  }

  /**
   * From when a message taken in now counts for the credit: taken into the turn that ran when it was sent, now (the
   * running turn splits there); else the start of the turn it began, which is after it was sent and after the last turn
   * ended (one that waited behind a running turn never relabels that turn).
   */
  creditStart(p) {
    const folded = p.turnWasRunning && p.turnIndex === this.turnIndex;
    if (folded) return Date.now();
    return Math.max(p.sentAt || 0, (this.turnEndedAt || 0) + 1);
  }

  /**
   * Forget a pending message that will never be echoed, so the agent cannot stay `working` forever. byOwner: he dropped it
   * himself. A carry-on note stands for a job that had begun: its ask stays in the thread, so the drop is written down as
   * the end of that job, as at the other apps (hermes.js dropWaiting); the next move handed the ask over with "Carry on".
   */
  dropPending(key, reason, { byOwner = false } = {}) {
    const p = this.pendingUser.get(key);
    if (!p) return;
    p.endRecall?.();
    this.pendingUser.delete(key);
    const back = reason !== 'expired' && this.noteBack(p);
    const job = byOwner && reason === 'cancelled' && p.from?.kind === 'resume' ? [] : null;
    if (job) {
      // It names no message: it is about what was asked since the last finished turn (thread-brief.js withDroppedJobs).
      this.droppedJobs = cleanDrops([...this.droppedJobs, Date.now()]);
      // The job came along with the last move: the brief of that move and the note that still waits tell of it too.
      if (this.moveNote || p.text === MOVED_RESUME_TEXT) this.lastMoveNote = droppedBrief(this.lastMoveNote);
      this.moveNote = droppedNote(this.moveNote);
    }
    if (back || job) this.persist();
    this.hub.journal?.done(this.id, key);
    if (key === this.scheduledPending) this.scheduledPending = null;
    this.emit('user.consumed', { uuid: key, folded: false, waitedMs: Date.now() - p.sentAt, dropped: reason, ...(job ? { job } : {}) });
  }

  /** The move note that went with a message the CLI never took: it goes with the next one, or the agent knows nothing of its thread. */
  noteBack(p) {
    if (!p?.moveNote || this.moveNote) return false;
    this.moveNote = p.moveNote;
    p.moveNote = null;
    return true;
  }

  /**
   * The person's yes to an ask-class card covers the rest of this turn for the same site only (Merge Goat on 52004e04:
   * the card names one job; a later call that names another host asks again). Calls that name no URL act on the page
   * already open and pass under the yes.
   */
  grantAsk(input) {
    const host = hostOf(input);
    this.askGranted = { hosts: new Set(host ? [host] : []) };
  }

  askCovers(input) {
    if (!this.askGranted) return false;
    const host = hostOf(input);
    if (!host) return true;
    if (!this.askGranted.hosts.size) { this.askGranted.hosts.add(host); return true; }
    return this.askGranted.hosts.has(host);
  }

  afterResult() {
    this.turnRunning = false;
    // An ask-class yes covers one job: the turn it was given in (allowRules.ask).
    this.askGranted = null;
    this.turnOpenAt = null;
    // When its prompt cache was last warm: an agent idle an hour moves between accounts for free (accounts.js choose).
    this.lastTurnAt = this.hub.now ? this.hub.now() : Date.now();
    this.resumedAt = null;
    this.scheduledRun = false;
    this.scheduledMixed = false;
    if (this.lastOutcome && typeof this.lastOutcome.at !== 'number') this.lastOutcome = { ...this.lastOutcome, at: Date.now() };
    this.persist();
    this.expiredUser.clear();
    for (const key of expiredAtResult(this.pendingUser, this.turnIndex || 0)) {
      if (this.pendingUser.get(key)?.endRecall) continue;
      this.expiredUser.set(key, this.pendingUser.get(key));
      this.dropPending(key, 'expired');
    }
    this.interruptTurn = null;
    this.hostDenied.clear();
    // Not signed in: its status and one line in its thread say what to do (a newcomer has no terminal open, and the
    // CLI's own words name a command of a program he never ran). Nothing is retried: the next message tries again.
    const hadAuth = Boolean(this.authHit);
    if (this.authHit) {
      this.hub.log(`[${this.name}] not signed in (${this.authHit.text || 'authentication_failed'})`);
      // The login it ran on is marked, so the next agents are not sent there one by one (Anorak 6 Dec 19:08). Not when
      // the key paid: a refused key is the key, not the login.
      if (this.accountId && this.payer !== 'key') this.hub.accountSignedOut?.(this.accountId, this.authHit.text || 'authentication_failed');
      const sentence = authSentence({ payer: this.payer, key: hasApiKey(process.env) }) || SIGN_IN_SENTENCE;
      this.lastOutcome = { outcome: 'error', reason: sentence, at: Date.now() };
      // An expired login beside an unused key: the thread offers his one press (Anorak 6 Dec: a newcomer should not
      // have to find Settings to get his first agent). The press sets the choice and retries this message.
      const offerKey = sentence === EXPIRED_WITH_KEY_SENTENCE;
      this.authRetry = offerKey ? this.lastAsked || null : null;
      this.emit('notice', { subtype: 'signin', text: sentence, ...(offerKey ? { action: 'use-api-key' } : {}) });
      this.authHit = null;
      this.netHit = null; // an auth failure is not the network
      this.persist();
    } else if (this.accountId && this.payer !== 'key' && !this.netHit) {
      // A turn that ended without a sign-in failure: its login works (clears a mark from an earlier failure).
      this.hub.accountSignedIn?.(this.accountId);
    }
    // Zero-cost context meter after each turn.
    this.refreshContext();
    this.recomputeStatus();
    const wasTrial = this.lineTrial;
    // Chrome was switched during the turn: restart now that it is over (unless more messages wait).
    if (this.restartPending && !this.pendingUser.size) this.kill();
    // Refused for usage: the engine marks the account out and moves this agent on (accounts.js, index.js).
    else if (this.limitHit?.kind) { const limit = this.limitHit; this.limitHit = null; this.hub.onLimit?.(this, limit); }
    // Died on the network: the engine checks the line; offline, this agent waits and is carried on when it is back.
    else if (this.netHit && this.hub.onNetworkFailure) { const net = this.netHit; this.netHit = null; this.hub.onNetworkFailure(this, net); }
    // A trial only sent one queued item; once it succeeded, flush anything else still waiting in the journal.
    else if (wasTrial && !hadAuth && !this.offline && !this.parked && this.hub.journal?.queuedFor(this.id).length) {
      this.sendChain = this.sendChain.then(() => this.flushLeftovers()).catch(() => {});
    }
    // A wake-up that came due while it worked goes out now (schedule.js).
    else if (this.hub.scheduleCheck) setTimeout(() => this.hub.scheduleCheck(this), 1500).unref?.();
    this.limitHit = null;
    this.netHit = null;
    this.lineTrial = false;
  }

  onEvent(kind, payload) {
    /** Credit intents of messages this turn ends with (takeMessage creditLater), applied after the turn is booked. */
    const endCredits = [];
    // After a compaction the who-you-are note may be gone from the context: it rides with the next message again.
    if (kind === 'notice' && payload?.subtype === 'compact') {
      this.youDue = true;
      if (this.compactWatch) Object.assign(this.compactWatch, { boundary: true, ...(payload.preTokens ? { before: payload.preTokens } : {}) });
    }
    // A resumed session whose last turn was cut off makes the CLI close that turn by itself at start
    // (init + turn.end, no API call): that must not hide "stopped mid-turn" before anyone wrote to it.
    if (kind === 'turn.end' && (this.sentSinceStart || !this.lastOutcome)) this.lastOutcome = payload;
    // Refused for usage: the turn says so (the page and Telegram treat it as a pause, not the end of the work).
    if (kind === 'turn.end' && this.limitHit?.kind) payload = { ...payload, limit: { kind: this.limitHit.kind, resetsAt: this.limitHit.resetsAt, window: this.limitHit.window, account: this.accountId } };
    // A turn the schedule started: the page does not mark it "finished, unseen" or walk the agent up to the owner.
    if (kind === 'turn.end' && this.scheduledRun && !this.scheduledMixed) payload = { ...payload, scheduled: true };
    // Whose turn it was (Anorak 3 Dec 11:28): the page folds village talk and keeps his. A reply marked <for-owner/> by
    // the agent is his too (the marker stays in the text; the page hides it).
    if (kind === 'text' && !payload?.parentToolUseId) noteWords(this, payload?.text);
    if (kind === 'turn.end') {
      // A message this turn had every chance to take and never echoed (merged, or a CLI without echoes) counts as taken:
      // better his answer open once too often than folded.
      const now = this.turnIndex || 0;
      // Their credit counts from after this turn is booked (a turn is never relabelled by a message it ends with).
      for (const p of this.pendingUser.values()) if (!p.booked && (!p.turnWasRunning || (p.turnIndex ?? 0) < now)) { p.booked = true; this.takeMessage(p, { creditLater: endCredits }); }
      const marked = payload?.forOwnerMarked === true || /<for-owner\s*\/>/i.test(String(payload?.result ?? ''));
      payload = { ...payload, ...closeTurn(this, payload, marked) };
    }
    this.emit(kind, payload);
    if (kind === 'turn.end') this.turnEndedAt = Date.now();
    for (const c of endCredits) this.hub.takeCredit?.(this.id, c, this.turnEndedAt + 1);
    // A compaction waits for the end of the turn it was asked in (or the warning's turn): then '/compact'.
    if (kind === 'turn.end' && this.compactPending) setTimeout(() => this.fireCompact(), 300);
    // The turn of a '/compact' is over: did the conversation really get smaller? (After afterResult has dropped a message
    // the CLI never echoed, so "still queued" is true only of one that really waits.)
    if (kind === 'turn.end' && this.compactWatch) setTimeout(() => void this.checkCompacted(), 600);
  }

  /**
   * Compact its conversation at its next pause (index.js compact; Anorak 3 Dec 11:41). warn: first one line saying so,
   * so it writes down what it must keep; the compaction waits for that turn to end. Without warn (it asked itself,
   * having written its notes): at once when it is between turns, else when this turn ends.
   */
  askCompact({ keep = '', warn = false, warnText = '', origin = null, from = null, warm = false } = {}) {
    const what = String(keep || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    this.compactPending = { keep: what, at: Date.now(), warm };
    this.emit('notice', { subtype: 'compact', text: warn ? 'It will be compacted at its next pause, after writing down what it must keep.' : 'It will be compacted at its next pause.' });
    if (warn) return this.send(warnText, { ...(origin ? { origin } : {}), ...(from ? { from } : {}) }).then(() => ({ ok: true, data: { pending: true, warned: true } }));
    if (this.isIdle()) this.fireCompact();
    return Promise.resolve({ ok: true, data: { pending: !this.isIdle() } });
  }

  /** '/compact [what to keep]' as plain text (the CLI runs a slash command only as a plain-text message). */
  fireCompact() {
    const c = this.compactPending;
    if (!c || !this.isIdle()) return;
    this.compactPending = null;
    const watch = { at: c.at, warm: c.warm === true, before: this.lastContext?.usedTokens ?? null, boundary: false, uuid: null };
    this.compactWatch = watch;
    const drop = () => { if (this.compactWatch === watch) this.compactWatch = null; };
    this.send(`/compact${c.keep ? ` ${c.keep}` : ''}`).then(
      // Parked (offline, every account out): it goes out later by itself, and nothing is held or checked for it.
      (r) => { if (r?.parked) drop(); else watch.uuid = r?.uuid ?? null; },
      (e) => { drop(); this.emit('notice', { subtype: 'compact', text: `The compaction could not go out: ${e.message}` }); },
    );
  }

  /**
   * After the turn of a '/compact': the size before and after, in the log. One that did not shrink the conversation is
   * said in its thread, and an agent on warm compaction is taken off it: asking again at every pause costs a full read
   * and a summary each time (Conrad, 9 Dec: seven asks, none compacted, and nothing had noticed).
   */
  async checkCompacted() {
    const watch = this.compactWatch;
    if (!watch || watch.checking) return;
    // Another message's turn ended first: its own is still to come.
    if (!watch.boundary && (!watch.uuid || this.pendingUser.has(watch.uuid))) return;
    watch.checking = true;
    const read = await this.refreshContext().catch(() => null);
    if (this.compactWatch !== watch) return; // its process ended meanwhile (onExit)
    this.compactWatch = null;
    const r = compactResult({ boundary: watch.boundary, before: watch.before, after: read?.usedTokens ?? null });
    this.hub.log(`[${this.name}] ${r.line}${!r.ok && watch.warm ? '; warm compaction is off for it now' : ''}`);
    if (r.ok) return;
    if (watch.warm) this.setWarmCompact(false);
    this.emit('notice', { subtype: 'compact-failed', text: `The compaction did not make its conversation smaller.${watch.warm ? ' Warm compaction is off for it until someone switches it on again.' : ''}` });
  }

  /**
   * The account it must stay on while a compaction is asked and not finished, or null: a move would write the whole
   * conversation again on the other account just before it is cut down (Conrad, 9 Dec, twice: 833k and 868k). For half
   * an hour at most, and the engine still moves it when that account is out (index.js accountAsk).
   */
  compactAccount(now = Date.now()) {
    const c = this.compactPending || this.compactWatch;
    return c && now - c.at < COMPACT_HOLD_MS ? this.accountId || null : null;
  }

  /** Warm compaction on or off for this agent (warm-compact.js). Kept in the roster. */
  setWarmCompact(on) {
    this.warmCompact = on === true;
    this.persist();
    return { warmCompact: this.warmCompact };
  }

  /** Its auto-compact window: 'auto', 100000..1000000 tokens, or null (the CLI's default). Applied by a restart of its process. */
  setAutocompact(value) {
    const next = value === null || value === undefined || value === '' ? null : autocompactValue(value);
    if (value !== null && value !== undefined && value !== '' && next === null) throw new Error("autocompact: 'auto' or a number of tokens from 100000 to 1000000 (or null for the CLI's default)");
    this.autocompact = next;
    this.persist();
    let applied = 'on next start';
    if (this.proc) {
      this.restartPending = true;
      if (this.turnRunning || this.pendingUser.size) applied = 'after this turn';
      else { applied = 'now'; this.lastContext = null; this.kill(); }
    }
    this.emit('contextWindow', { contextWindow: this.autocompact, applied });
    return { autocompact: this.autocompact, contextWindow: this.autocompact, applied };
  }

  async refreshContext() {
    const r = await this.request('get_context_usage', {}, 10000);
    if (!r.ok) return null;
    const d = r.data;
    return this.setContext({ usedTokens: d.totalTokens, maxTokens: d.maxTokens, percent: d.percentage, model: d.model });
  }

  /** While the note of a move has not gone out, it counts on top of what Claude Code reports (thread-brief.js contextWithNote). */
  withNote(c) { return this.moveNote ? contextWithNote(c, this.moveNote, this.model) : c; }

  setContext(c) {
    this.lastContext = this.withNote(c);
    this.emit('context', this.lastContext);
    return this.lastContext;
  }

  // ------------------------------------------------------------------ status
  setStatus(status, reason) {
    if (status === this.status && reason === this.statusReason) return;
    this.status = status;
    this.statusReason = reason;
    this.emit('status', { status, reason });
  }

  recomputeStatus() {
    if (!this.proc && !this.resting) return;
    if (this.permissions.size) return this.setStatus(STATUS.DECISION, [...this.permissions.values()][0].tool_name === 'AskUserQuestion' ? 'question' : 'permission');
    if (this.turnRunning) return this.setStatus(STATUS.WORKING, 'turn running');
    if (this.pendingUser.size) return this.setStatus(STATUS.WORKING, `${this.pendingUser.size} queued message(s)`);
    const o = this.lastOutcome;
    if (!o) return this.setStatus(STATUS.IDLE, 'ready');
    if (o.outcome === 'error') return this.setStatus(STATUS.ERROR, o.reason);
    if (o.outcome === 'needs-decision') return this.setStatus(STATUS.DECISION, o.reason);
    return this.setStatus(STATUS.WAITING, o.reason);
  }

  // ------------------------------------------------------------------ commands
  /**
   * A message from the owner. With eyes on, the Oasis page is first asked for a picture from this agent's avatar
   * (hub.eyes: about 1.5 s at most, null when no page answers) and it rides in the same user message as an image
   * block. The text always goes out, with or without the picture, and in the order it was sent.
   */
  /** voice: a voice message's recording ({ fileId, mime, durationMs }, scribe.js): its transcript is `text`. */
  /** images: pictures the owner pasted or dropped (pictures.js takePictures): image blocks after the text. */
  /**
   * source: where it came from when not the Oasis page ("tg:<update id>"), kept with it in the journal.
   * From here until the CLI takes it in, the message is in the journal (journal.js): an engine restart, a crash or
   * this agent's process dying in between delivers it again at the next start, under the same uuid.
   */
  /** scheduled: { note, label } for a wake-up from the schedule (wakeUp): not the owner speaking. */
  /** credit: what the message means for the mission credit (mission-credit.js creditIntent), taken when it is taken in. */
  send(text, { priority, voice, images, source, scheduled, origin, from, credit, ownerTab = null } = {}) {
    const pictures = Array.isArray(images) ? images : [];
    if ((!text || !text.trim()) && !pictures.length) return Promise.reject(new Error('empty message'));
    // Kept for one retry after a failed sign-in ('Use my API key', retryWithKey); text only, before its origin stamp.
    if (!scheduled) this.lastAsked = { text: text || '', opts: { priority, voice, source, origin, from, ...(credit ? { credit } : {}) } };
    // Who it comes from, said by the engine (origin.js): the first line it reads, kept in the journal and the transcript.
    if (origin) text = stampText(text || '', origin);
    const uuid = randomUUID();
    const kept = pictures.filter((p) => p.path).map((p) => ({ path: p.path, mediaType: p.mediaType, name: p.name }));
    this.hub.journal?.queue(this.id, { uuid, text: text || '', ...(priority ? { priority } : {}), ...(source ? { source } : {}), ...(kept.length ? { images: kept } : {}), ...(scheduled ? { scheduled } : {}), ...(from ? { from } : {}), ...(voice ? { voice } : {}), ...(credit ? { credit } : {}) });
    if (scheduled) this.scheduledPending = uuid;
    // The owner (or Telegram, or another agent) joins a scheduled turn: from then on it is not the schedule's alone.
    else if (this.scheduledRun || this.scheduledPending) this.scheduledMixed = true;
    if (!this.proc && this.hub.restoreSessionHeld?.(this.id)) {
      sayWaiting(this, text, { uuid, priority, voice, images: pictures, scheduled, from }, WAIT_WHY.restore);
      return Promise.resolve({ uuid, parked: true });
    }
    this.inFlight.add(uuid);
    const run = this.sendChain.then(() => this.sendNow(text || '', { uuid, priority, voice, images: pictures, scheduled, from, ownerTab, ...(credit ? { credit } : {}) }));
    this.sendChain = run.then(() => { this.inFlight.delete(uuid); }, () => {
      this.inFlight.delete(uuid);
      // The sender was told it failed: it is theirs to send again, not ours. Unless the engine is closing: then
      // nobody may be left to hear that, and the next start delivers it.
      if (!this.hub.stopping?.()) this.hub.journal?.done(this.id, uuid);
    });
    return run;
  }

  async sendNow(text, opts = {}) {
    const stopping = this.hub.stopping?.();
    // Not the owner's: a start for it waits its turn, and then everything below is asked again.
    const waits = !opts.myTurn && opts.from?.kind !== 'owner' && this.hub.claudeStarts;
    if (stopping || (!this.proc && this.hub.restoreSessionHeld?.(this.id))) {
      sayWaiting(this, text, opts, stopping ? WAIT_WHY.restart : WAIT_WHY.restore);
      return { uuid: opts.uuid, parked: true };
    }
    // Moving: the message is in the journal, and the harness it moves to sends it.
    if (this.isGone() || this.hub.holdForMove?.(this)) {
      if (this.hub.isCurrent?.(this) !== false && (this.switchingNow || this.hub.holdForMove?.(this))) sayWaiting(this, text, opts, WAIT_WHY.move);
      return { uuid: opts.uuid, parked: true };
    }
    // Every account out (accounts.js): the message waits in the journal; the engine delivers it when one comes back.
    if (this.hub.allAccountsOut?.(this)) {
      this.park(this.hub.firstAccountReset?.(this) || null, false);
      // In his thread at once, marked as waiting for fuel (waiting.js), not gone until it goes out.
      sayWaiting(this, text, opts, WAIT_WHY.fuel, this.parked?.until ?? null);
      // Its reset time is only a forecast: someone wants this agent now, so ask the accounts (it goes on if one is back).
      this.hub.checkAccountsNow?.();
      return { uuid: opts.uuid, parked: true };
    }
    // The internet is down (network.js): nothing goes into the dead line; the message waits in the journal and goes
    // out when the line is back. Someone wants this agent now, so the line is checked again (at most every 15 s).
    // A restart he asked for 'when everyone is idle' (index.js restartWhenIdle; the owner 6 Dec 14:27: it never fired, a
    // busy village is never idle all at once): a message that would start a NEW turn for this idle agent, from anyone but
    // him, waits in the journal and goes out after the restart (or at once when the wait ends some other way).
    if (!this.turnRunning && this.hub.drainHolds?.(this, opts)) {
      if (!this.drainHeld) this.hub.log(`[${this.name}] a message waits for the engine restart he asked for`);
      this.drainHeld = true;
      sayWaiting(this, text, opts, WAIT_WHY.restart, null);
      return { uuid: opts.uuid, parked: true };
    }
    if (this.hub.isOffline?.()) {
      this.goOffline(this.hub.offlineSince?.() || Date.now(), false, this.hub.offlineReason?.());
      sayWaiting(this, text, opts, WAIT_WHY.offline, null);
      this.hub.checkNetworkNow?.();
      return { uuid: opts.uuid, parked: true };
    }
    // Its process runs on an account it should no longer use (out, or the village went back to the first): switch first.
    // A move restarts its process, and its helpers (subagents, a render, an encode) die with it (27 Nov: Tyler's final
    // encode was cut off by an account move). While its account still has room it stays until they are done; when the
    // account is out, the move waits for them up to MOVE_WAIT_MS, says so, and names what it had to stop.
    if (this.proc && this.hub.chooseAccount) {
      const want = this.hub.chooseAccount(this);
      if (want && want.id !== this.accountId) {
        let busy = await this.helpers();
        if (busy.length && this.hub.accountUsable?.(this.accountId, this)) {
          if (this.helpersHeldFor !== want.id) {
            this.helpersHeldFor = want.id;
            this.hub.log(`[${this.name}] stays on ${this.hub.accountLabel?.(this.accountId) || this.accountId} while its helpers finish (${busy.join(', ')}); it moves to ${want.label} after them`);
            this.emit('notice', { subtype: 'account-held', text: `Stays on its account while its helpers finish (${busy.join(', ')}); it moves to ${want.label} after them.` });
          }
        } else {
          if (busy.length) {
            const minutes = Math.round(MOVE_WAIT_MS / 60_000);
            // After its turn in the line of starts it does not wait for them a second time (helpersWaited, below).
            if (!opts.helpersWaited) this.emit('notice', { subtype: 'account-wait', text: `Its account is out. Moving to ${want.label} waits up to ${minutes} min for its helpers to finish: ${busy.join(', ')}.` });
            if (!opts.helpersWaited) this.hub.log(`[${this.name}] account out: waiting up to ${minutes} min for ${busy.join(', ')} before moving to ${want.label}`);
            const until = opts.helpersWaited ? 0 : Date.now() + MOVE_WAIT_MS;
            while (busy.length && Date.now() < until && this.proc) { await new Promise((r) => setTimeout(r, 20_000)); busy = await this.helpers(); }
            if (busy.length && !waits) { // said right before the switch: until then nothing was stopped
              const lost = `${this.name} moved to ${want.label}${opts.helpersWaited ? '' : ` after ${minutes} min`}; these were still running and stopped: ${busy.join(', ')}`;
              this.emit('notice', { subtype: 'account-lost', text: lost });
              this.hub.log(`[${this.name}] ${lost}`);
              this.hub.tellOwner?.(`⚠️ ${lost}`);
            }
          }
          this.helpersHeldFor = null;
          // A start as well (a message to 29 agents whose account was nearly full: 29 at once): its process stays until then.
          if (waits) return this.inTurn(() => this.sendNow(text, { ...opts, myTurn: true, helpersWaited: true }));
          await this.switchAccount(want.why ? `moving to ${want.label}: ${want.why}` : `moving to ${want.label}`);
        }
      }
    }
    if (this.isGone() || this.hub.holdForMove?.(this)) return { uuid: opts.uuid, parked: true }; // moved while it waited for its helpers
    if (!this.proc) {
      if (waits) return this.inTurn(() => this.sendNow(text, { ...opts, myTurn: true }));
      this.start();
      if (!this.proc) throw new Error(this.statusReason);
      // The process was down (it crashed, or was stopped): what it never took in goes first.
      await this.flushLeftovers();
    }
    return this.deliver(text, opts);
  }

  /** What still runs under it that a restart would end: its open subagents and the work processes under its claude. */
  async helpers() {
    if (!this.proc) return [];
    const subs = (this.norm.openSubagents?.() || []).map((d) => `subagent "${String(d).slice(0, 60)}"`);
    const procs = this.proc.pid && this.hub.helpersOf ? await this.hub.helpersOf(this.proc.pid).catch(() => []) : [];
    return [...subs, ...procs];
  }

  /**
   * Its own allowed tools (index.js setAllowedTools: a widening only by the owner's click, narrowing by anyone). They
   * reach the CLI at its next start: the process restarts now, or after the running turn (same session, as Chrome).
   */
  /**
   * Kept to its allowed list (allowed-only: default mode, no user settings, anything off the list refused with a plain
   * line instead of a card), switched on or off for an agent that runs (index.js setAllowedOnly). Applied by a restart of
   * its process, at once when it is idle, else after this turn.
   */
  setAllowedOnly(on) {
    this.allowedOnly = on === true;
    this.persist();
    let applied = 'on next start';
    if (this.proc) {
      this.restartPending = true;
      if (this.turnRunning || this.pendingUser.size) applied = 'after this turn';
      else { applied = 'now'; this.kill(); }
    }
    this.emit('notice', { subtype: 'permissions', text: this.allowedOnly ? `Runs only its allowed list now (${applied}): anything else is refused without a card.` : `No longer kept to its allowed list (${applied}).` });
    return { allowedOnly: this.allowedOnly, applied };
  }

  setAllowedTools(list) {
    this.allowedTools = cleanAllowedTools(list);
    this.persist();
    let applied = 'on next start';
    if (this.proc) {
      this.restartPending = true;
      if (this.turnRunning || this.pendingUser.size) applied = 'after this turn';
      else { applied = 'now'; this.kill(); }
    }
    this.emit('notice', { subtype: 'permissions', text: this.allowedTools ? `Always allowed now (${applied}): ${this.allowedTools.join(' · ')}` : `No commands are always allowed any more (${applied}).` });
    return { allowedTools: this.allowedTools, applied };
  }

  /**
   * The agent asks the owner, once, to always allow these rules (index.js askAllowedTools; Anorak, 1 Dec: standing
   * permission is his to give, like 'always allow' on his permission card). The ask is a card like any permission
   * request, made by the engine (no CLI behind it): his Allow on his page applies the list (respond), Deny drops it.
   */
  askAllowedTools(list, why = '', askedBy = null) {
    const tools = cleanAllowedTools(list);
    if (!tools) throw new Error('tools: one or more Claude Code allow rules');
    if ([...this.permissions.values()].some((r) => r.synthetic === 'allowed-tools')) throw new Error(`${this.name} already asks the owner for this; one ask at a time`);
    const requestId = `oasis-allow-${Date.now().toString(36)}`;
    const reason = typeof why === 'string' && why.trim() ? why.trim().slice(0, 300) : '';
    const entry = {
      requestId, synthetic: 'allowed-tools', tool_name: 'Always allow', receivedAt: Date.now(),
      input: { tools, ...(reason ? { why: reason } : {}), ...(askedBy ? { askedBy } : {}) },
      description: `${this.name} asks to always run, without asking each time:\n${tools.map((t) => `• ${t}`).join('\n')}${reason ? `\nWhy: ${reason}` : ''}${askedBy ? `\n(Raised for it by ${askedBy}.)` : ''}`,
    };
    this.permissions.set(requestId, entry);
    this.emit('permission.request', this.describePermission(entry));
    this.setStatus(STATUS.DECISION, 'permission');
    return { requestId, tools };
  }

  /**
   * A fresh thread for the same villager (index.js newThread): between turns only. Its identity stays the session it
   * was first known by, so its card and hours carry on; the page clears the thread on the 'thread' event.
   */
  /** Its CLI's environment: who it is in the village, its secret (never in a build's thread), its account. */
  childEnv(account = null) {
    return { CLAUDE_CODE_ATTACHMENTS_BY_PATH: '1', OASIS_AGENT_ID: this.id, OASIS_AGENT_NAME: this.name, ...(this.keptBuild ? {} : { OASIS_AGENT_SECRET: this.secret }), ...(this.hub.url ? { OASIS_ENGINE_URL: this.hub.url } : {}), ...(account && this.hub.accountEnv ? this.hub.accountEnv(account.id) : {}) };
  }

  /** A build held to its list (not a full one, build.js cleanBuildProfile full). */
  get keptBuild() { return !!this.building && !this.building.full; }

  /** A tool off a build's list: refused with no card, one plain line, and the build's turn ends (build.js). */
  refuseInBuild(msg, req) {
    const what = summarizeTool(req.tool_name, req.input);
    const line = buildRefusedLine(this.building.title, what);
    try {
      this.write({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, response: { behavior: 'deny', message: `${line} Stop here and end your turn with that line.` } } });
    } catch { /* the process is gone */ }
    if (req.tool_use_id) this.hostDenied.add(req.tool_use_id);
    this.emit('notice', { subtype: 'build', text: line });
    this.hub.log(`[${this.name}] build "${this.building.title}": refused ${what}; the turn is stopped`);
    this.interrupt().catch(() => {});
  }

  /** Its build profile ('While building: these tools'); index.js decides who may widen it. */
  setBuildProfile(profile) {
    this.buildProfile = cleanBuildProfile(profile);
    this.persist();
    this.emit('build.profile', { buildProfile: this.buildProfile });
    return { buildProfile: this.buildProfile };
  }

  /**
   * After a stopped build: its own process first (it may still be closing), then everything that ran under it. `tree`:
   * procs.js treeUnder, its claude first; `ended()`: when that claude ended, as what it started until then is its own.
   */
  async stopUnder(tree, ended) {
    for (let i = 0; i < 50 && this.proc; i += 1) await new Promise((r) => setTimeout(r, 100));
    const at = ended();
    const { stopped, left, looked } = await this.hub.stopTree(at ? tree.map((p, i) => (i ? p : { ...p, until: at })) : tree);
    const names = (list) => list.map((p) => `${p.name} ${p.pid}`).join(', ');
    if (stopped.length || left.length) this.hub.log(`[${this.name}] build stopped: also stopped under it: ${names(stopped) || 'nothing'}${left.length ? `; STILL RUNNING: ${names(left)}` : ''}`);
    if (!looked) this.hub.log(`[${this.name}] build stopped: could not look whether something under it still runs (no process list)`);
  }

  /**
   * A build agent's build is over (Anorak 5 Dec 18:51: one agent per video; index.js buildEnd): its status says so with
   * one fixed-form line, its process stops (a message from him starts it again, still on the build profile), and it
   * stays, with its thread, until he dismisses it. Between turns only.
   */
  async endBuild(fields = {}, { stop = false, waitMs = 15_000 } = {}) {
    if (!this.building) throw new Error(`${this.name} is not building`);
    if (this.building.endedAt) throw new Error(`${this.name}'s build has ended already`);
    if (this.buildStopping === 'ending' || (stop && this.buildStopping)) throw new Error(`${this.name}'s build is being stopped already`);
    if (stop) {
      this.buildStopping = 'looking';
      try { return await this.stopBuild(fields, waitMs); } finally { this.buildStopping = null; }
    }
    if (!this.isIdle()) throw new Error(`${this.name} is still in a build turn: end it after the turn`);
    return this.buildOver(fields);
  }

  /**
   * endBuild's stop (buildStop: its time ran out, ASI Piller 7 Dec): a turn in progress is ended first, its process stopped.
   * What runs under it is noted before it ends and stopped after: on Windows a command outlives the claude that started
   * it (ASI Piller 10 Dec: a stopped build's bash and its program ran on; a render there would keep the heavy line).
   */
  async stopBuild(fields, waitMs) {
    const proc = this.proc;
    let under = null;
    let endedAt = null;
    if (proc?.pid) {
      proc.once?.('exit', () => { endedAt = Date.now(); });
      under = await this.hub.treeUnder(proc.pid).catch(() => null);
      if (!under) this.hub.log(`[${this.name}] build stopped: could not look at what runs under it, so nothing of it was stopped but its claude`);
      // It may have ended by itself while the list was taken (Merge Goat, 10 Dec): that end stands, nothing is stopped.
      if (!this.building || this.building.endedAt) throw new Error(`${this.name}'s build has ended already`);
    }
    this.buildStopping = 'ending';
    if (!this.isIdle()) {
      if (this.proc) this.kill();
      const until = Date.now() + waitMs;
      while (this.proc && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
      if (this.proc) { this.kill({ now: true }); const last = Date.now() + 3000; while (this.proc && Date.now() < last) await new Promise((r) => setTimeout(r, 100)); }
      if (this.proc) throw new Error(`${this.name}'s build process did not stop`);
      this.killing = false; // start() would reset it; a stopped build does not start again until he writes to it
    }
    const over = this.buildOver(fields);
    if (under) await this.stopUnder(under, () => endedAt); // answered only once it is true
    return over;
  }

  /** Its end, said once: the status line, the thread's line, its process stopped. */
  buildOver(fields) {
    const line = buildEndLine({ title: this.building.title, ...fields });
    this.building = { ...this.building, endedAt: Date.now(), state: fields.failing ? 'failed' : 'built', line };
    this.lastOutcome = { outcome: 'done-waiting', reason: line, at: Date.now() };
    if (this.proc) this.kill();
    this.emit('build.body', { building: this.snapshot().building });
    this.emit('notice', { subtype: 'build', text: line });
    this.recomputeStatus();
    this.persist();
    return { line, building: this.snapshot().building };
  }

  async newThread(why = '') {
    if (!this.isIdle()) throw new Error(`${this.name} is busy (a turn, a queued message or an open decision): a new thread starts between turns`);
    if (!this.sessionId) throw new Error(`${this.name} has no thread yet`);
    if (!this.identity) this.identity = this.sessionId;
    const from = this.sessionId;
    if (this.proc) {
      this.switching = true;
      const gone = new Promise((resolve) => this.exitWaiters.push(resolve));
      this.kill();
      await gone;
      this.switching = false;
    }
    this.sessionId = null;
    this.freshSince = Date.now();
    if (!this.moveNote) this.lastMoveNote = null; // the brief of the thread it leaves
    this.forkedFrom = null;
    this.historyShown = true; // nothing to replay: the new session has no history
    this.lastContext = null;
    this.emit('thread', { from, why: why || null });
    this.start(); // buildArgs claims a new session id
    this.persist();
    return this.sessionId;
  }

  /**
   * Stop this agent's process and start it again (same session, --resume) on the account the engine chooses now.
   * One process per session: the old one is gone before the new one starts. Never while a turn runs.
   */
  async switchAccount(why = '') {
    const from = this.accountId;
    if (this.proc) {
      this.switching = true;
      const gone = new Promise((resolve) => this.exitWaiters.push(resolve));
      this.kill();
      await gone;
      this.switching = false;
    }
    this.start();
    this.saidAccount(from, why);
    return this.accountId;
  }

  /**
   * Claude in Chrome on, but this session runs on a token account, where Chrome tools do not exist (tested 19 Nov,
   * account-failover.md): it happens only while the full login is out (accounts.js keeps Chrome agents there). The
   * agent and the owner are told once, and again when it is back on the full login, instead of the tools just vanishing.
   */
  noteChrome(account) {
    // Off only on a token account: a full login (the CLI's own, or an account's own Claude folder) has Chrome tools.
    const full = account && (account.id === CLI || this.hub.isFullLogin?.(account.id));
    const off = Boolean(this.chrome && account && !full);
    if (off && this.chromeOffOn !== account.id) {
      this.chromeOffOn = account.id;
      const label = this.hub.accountLabel ? this.hub.accountLabel(account.id) : account.id;
      const back = this.hub.accountBackAt ? this.hub.accountBackAt(CLI, this) : null;
      const when = back ? ` until about ${new Date(back).toTimeString().slice(0, 5)}` : '';
      this.chromeNote = `[Oasis account: Claude in Chrome is not available in this session for now. It runs on ${label}, a token account, and Chrome tools only exist on the full login, which is out of usage${when}. Leave the browser work for later or say what you need from it; Chrome comes back by itself when the full login has usage again.]`;
      this.emit('notice', { subtype: 'accounts', text: `Claude in Chrome is off while this agent runs on ${label}: Chrome tools only exist on the full login, which is out of usage${when}. It moves back by itself when that login has usage again.` });
    } else if (!off && this.chromeOffOn) {
      this.chromeOffOn = null;
      this.chromeNote = this.chrome ? '[Oasis account: Claude in Chrome is available again: this session runs on the full login.]' : null;
      if (this.chrome) this.emit('notice', { subtype: 'accounts', text: 'Claude in Chrome is back: this agent runs on the full login again.' });
    }
  }

  /** Moving to another harness, or no longer the one in the village: this object starts nothing and sends nothing. */
  isGone() { return Boolean(this.switchingNow) || this.hub.isCurrent?.(this) === false; }

  /**
   * The carry-on note into the journal, once: always before a wait (its turn to start, the line, an account), so a move or
   * an engine stop meanwhile keeps it. An earlier note the CLI took in, whose turn was cut off again, does not count.
   */
  oweCarryOn(text) {
    const journal = this.hub.journal;
    if (!journal) return;
    const notes = journal.queuedFor(this.id).filter((e) => e.resume);
    const tail = notes.length ? this.transcriptTail() : '';
    const taken = notes.filter((e) => tail.includes(`"uuid":"${e.uuid}"`));
    for (const e of taken) journal.done(this.id, e.uuid);
    if (notes.length === taken.length) journal.queue(this.id, { uuid: randomUUID(), text, resume: true }, { first: true });
  }

  /** Its cut-off turn is not carried on after all. */
  dropCarryOn() {
    for (const e of this.hub.journal?.queuedFor(this.id) || []) if (e.resume) this.hub.journal.done(this.id, e.uuid);
  }

  /** Every account is out: wait (status error with the time), and go on when the engine says one is back. */
  park(until, resume) {
    const was = this.parked;
    this.parked = { until, resume: Boolean(resume || was?.resume) };
    if (resume) this.oweCarryOn(LIMIT_RESUME_TEXT);
    const when = until ? new Date(until).toTimeString().slice(0, 5) : 'later';
    const modelWait = this.hub.modelWait?.(this, until);
    if (modelWait) {
      if (!was) this.emit('notice', { subtype: 'accounts', text: modelWait });
      return this.setStatus(STATUS.ERROR, modelWait);
    }
    if (!was) this.emit('notice', { subtype: 'accounts', text: `Every Claude account is out of usage. Messages are queued. Another runtime can take over before Claude refills ${until ? 'at ' : ''}${when}.` });
    this.setStatus(STATUS.ERROR, `every account is out of usage until ${when}`);
  }

  /** Its turn died on the network and the line is being checked: carried on after that, whatever comes out. Nobody is told yet. */
  netUnsure(since) {
    if (!this.offline) this.offline = { since, resume: true, unsure: true };
    else this.offline.resume = true;
    this.oweCarryOn(NET_RESUME_TEXT);
  }

  /** Turns cannot run (network.js says why): wait, saying since when, and go on when the engine says the line is back. */
  goOffline(since, resume, reason = 'offline') {
    const was = this.offline;
    const quiet = this.lineTrial;
    this.lineTrial = false;
    this.offline = { since: was && !was.unsure ? was.since : since, resume: Boolean(resume || was?.resume), reason };
    if (resume) this.oweCarryOn(NET_RESUME_TEXT);
    const words = waitWords(reason, this.offline.since);
    if ((!was || was.unsure) && !quiet) this.emit('notice', { subtype: 'network', text: words.text }); // a trial that died: said already
    this.setStatus(STATUS.ERROR, words.status);
  }

  /** The line is back: carry on if a turn died on it, deliver what waited. trial: not sure yet (network.js). -> { resumed, delivered } */
  async backOnline({ trial = false } = {}) {
    const offline = this.offline;
    if (!offline || this.isGone()) { this.lineTrial = false; return { resumed: false, delivered: 0 }; }
    this.lineTrial = trial;
    this.offline = null;
    if (!this.proc) await this.inTurn(() => this.start());
    const out = await this.flushLeftovers({ resume: offline.resume, resumeText: NET_RESUME_TEXT, limit: trial ? 1 : Infinity });
    this.recomputeStatus();
    return out;
  }

  /** An account is back: resume on it, carry on if a turn was cut off, deliver what waited. */
  async unpark() {
    const parked = this.parked;
    if (!parked || this.isGone() || this.hub.allAccountsOut?.(this)) return { resumed: false, delivered: 0 };
    this.parked = null;
    if (parked.resume) this.oweCarryOn(LIMIT_RESUME_TEXT); // parked in the roster of an engine that wrote no note yet
    else if (!this.hub.journal?.queuedFor(this.id).length) { await this.restElsewhere('an account is back'); return { resumed: false, delivered: 0 }; }
    await this.inTurn(() => this.switchAccount('an account is back'));
    return this.flushLeftovers({ resume: parked.resume, resumeText: LIMIT_RESUME_TEXT });
  }

  /**
   * After a start: the journal's messages for this agent that its CLI never took in, oldest first, each under its
   * old uuid. One whose uuid is already in the transcript was taken in after all and is only crossed off.
   * resume: the last run was cut off mid-turn; it is told to carry on first, once (the note is a journal entry
   * like any other, so a second restart before it is taken in sends that same one, not another).
   * -> { resumed, delivered }
   */
  async flushLeftovers({ resume = false, resumeText = RESUME_TEXT, limit = Infinity } = {}) {
    const journal = this.hub.journal;
    if (!journal || this.isGone() || this.hub.holdForMove?.(this)) return { resumed: false, delivered: 0 };
    // What the CLI took in after all (its uuid is in the transcript) is crossed off first. That goes for an earlier
    // carry-on note too: taken in and then cut off again, the agent gets a new one.
    const waiting = journal.queuedFor(this.id);
    if (waiting.length) {
      const tail = this.transcriptTail();
      for (const e of waiting) if (tail.includes(`"uuid":"${e.uuid}"`)) journal.done(this.id, e.uuid);
    }
    if (resume) this.oweCarryOn(resumeText);
    const left = journal.queuedFor(this.id).filter((e) => !this.inFlight.has(e.uuid) && !this.pendingUser.has(e.uuid)).slice(0, limit);
    if (left.length && this.hub.allAccountsOut?.(this)) {
      this.park(this.hub.firstAccountReset?.(this) || null, resume);
      return { resumed: false, delivered: 0 };
    }
    let resumed = false;
    let delivered = 0;
    let wrote = 0;
    const turnBeforeReplay = this.turnIndex;
    for (const e of left) {
      if (this.isGone() || this.hub.holdForMove?.(this) || this.offline) break; // a move began or the line went down again: the rest waits
      try {
        // The second one waits until the first has started its turn: written to an idle CLI together, the later
        // ones would count as "sent before this turn" and be given up on when that turn ends (pending.js).
        if (wrote === 1) {
          await this.untilTurnRuns(turnBeforeReplay);
          if (this.isGone() || this.hub.holdForMove?.(this)) break;
        }
        if (e.scheduled) this.scheduledPending = e.uuid;
        await this.deliver(e.text, { uuid: e.uuid, priority: e.priority, voice: e.voice, images: loadPictures(e.images), resume: e.resume === true, scheduled: e.scheduled || null, from: e.from || null, credit: e.credit || null, seenAt: e.seenAt ?? null });
        wrote += 1;
        if (e.resume) resumed = true; else delivered += 1;
      } catch (err) {
        this.hub.log(`[${this.name}] a queued message could not go out again (${err.message}); it stays for the next start`);
        break; // keep the order: nothing later overtakes it
      }
    }
    return { resumed, delivered };
  }

  /** Resolves when a turn starts, already finished between polls, or the wait expires. */
  untilTurnRuns(turnBeforeReplay, ms = 20000) {
    return new Promise((resolve) => {
      const until = Date.now() + ms;
      const tick = () => (this.turnRunning || this.turnIndex !== turnBeforeReplay || !this.proc || Date.now() > until ? resolve() : setTimeout(tick, 100));
      tick();
    });
  }

  /** The end of the session's transcript as text (to see which message uuids the CLI already has). */
  transcriptTail(bytes = 1024 * 1024) {
    try {
      const file = this.sessionId ? findSessionFile(this.sessionId, this.cwd) : null;
      if (!file) return '';
      const size = fs.statSync(file).size;
      const n = Math.min(size, bytes);
      const buf = Buffer.alloc(n);
      const fd = fs.openSync(file, 'r');
      try { fs.readSync(fd, buf, 0, n, size - n); } finally { fs.closeSync(fd); }
      return buf.toString('utf8');
    } catch { return ''; }
  }

  async deliver(text, { uuid = randomUUID(), priority, voice, images = [], resume = false, scheduled = null, from: given = null, credit = null, ownerTab = null, seenAt = null } = {}) {
    if (!this.proc) throw new Error(this.statusReason || 'agent process not running');
    let picture = null;
    // A slash command (/compact, /clear): the CLI only takes those as plain text, so nothing of ours rides along.
    const command = /^\s*\/[a-z]/i.test(text);
    // No eyes picture for the engine's own messages: the owner is not speaking, maybe not even there. Nor on a command:
    // with a picture beside it the CLI read '/compact' as chat (9 Dec, every agent with eyes on).
    if (this.eyes && this.hub.eyes && !resume && !scheduled && !command) {
      try { picture = await this.hub.eyes(this.id); } catch { picture = null; }
      if (!this.proc) throw new Error(this.statusReason || 'agent process not running');
    }
    if (this.isGone() || this.hub.holdForMove?.(this)) {
      sayWaiting(this, text, { uuid, priority, voice, images, scheduled, from: given }, WAIT_WHY.move);
      return { uuid, parked: true };
    }
    this.sentSinceStart = true;
    const turnWasRunning = this.turnRunning;
    this.pendingUser.set(uuid, { text, sentAt: Date.now(), turnWasRunning, turnIndex: this.turnIndex || 0, ...(credit ? { credit } : {}) });
    // The text, the owner's pictures, then the eyes picture with its caption. Text alone stays a plain string.
    const blocks = [
      ...(text ? [{ type: 'text', text }] : []),
      ...images.map((p) => ({ type: 'image', source: { type: 'base64', media_type: p.mediaType, data: p.data } })),
      ...(picture?.data ? [
        { type: 'image', source: { type: 'base64', media_type: picture.mediaType || 'image/jpeg', data: picture.data } },
        { type: 'text', text: EYES_CAPTION },
      ] : []),
    ];
    let content = blocks.length === 1 && blocks[0].type === 'text' ? text : blocks;
    // A wake-up says first that it comes from the schedule (schedule.js); the thread hides the note and shows a tag.
    if (scheduled?.note) content = [{ type: 'text', text: scheduled.note }, ...(Array.isArray(content) ? content : [{ type: 'text', text }])];
    // Read with me.mjs inbox on the harness it was moved from (inbox.js): said in front, so it is not done twice.
    if (typeof seenAt === 'number' && !command && !resume) content = [{ type: 'text', text: seenNote(seenAt) }, ...(Array.isArray(content) ? content : [{ type: 'text', text }])];
    // Voice on: the note that asks for a <spoken> line rides along (voice.js); the thread never shows it.
    // Not on a slash command.
    // Who it is from (origin.js fromWords, the engine's own stamp; Anorak 3 Dec 11:28): the owner's turns are read aloud
    // to him; anyone else's are village talk, not spoken unless the agent marks its reply for him.
    const stampedFrom = scheduled ? null : readOriginLine(text); // a wake-up's words name nobody
    // The channel's own answer when the engine gave one (index.js send: originFrom), else the stamp (a redelivery from an
    // older journal). Never a name anything supplied (Anorak 3 Dec 11:52).
    const from = resume ? { kind: 'resume' } : scheduled ? { kind: 'schedule', name: scheduled.label || 'scheduled' } : given || (stampedFrom ? fromWords(stampedFrom.words) : { kind: 'owner', via: 'page' });
    const forOwner = from.kind === 'owner';
    Object.assign(this.pendingUser.get(uuid) || {}, { from, command, ownerTab });
    if (!turnWasRunning && !command && !resume) {
      this.hub.takeOwnerTab?.(this.id, { from, ownerTab, newTurn: true });
    }
    // His message is still to be answered: taken and unanswered, or on its way in. The note for another's must say so.
    const ownerWaits = this.ownerOpen || [...this.pendingUser.values()].some((p) => p.from?.kind === 'owner' && !p.command);
    // Say.mjs only for an agent that may run it: not one kept to its list without it, not a build agent (Tyler, 6 Dec).
    const canSay = !this.keptBuild && (!this.buildFor || !!this.building?.full) && (!this.allowedOnly || (this.allowedTools || []).some((r) => String(r).includes('say.mjs')));
    const voiceNote = command || resume ? null : !forOwner ? (this.speak ? villageNoteFor(from, canSay, ownerWaits, turnWasRunning && this.turnSelf) : null) : this.speak ? VOICE_NOTE : this.speakWentOff ? VOICE_OFF_NOTE : null;
    if (!command && !resume && forOwner) this.speakWentOff = false;
    if (voiceNote) content = [...(Array.isArray(content) ? content : [{ type: 'text', text }]), { type: 'text', text: voiceNote }];
    // Who it is (character.js): with the first message after a start, after a compaction, and when its card changed.
    if (!command && !resume && this.hub.character) {
      let you = null;
      try { you = this.hub.character(this); } catch { you = null; }
      if (you?.note && !this.keptBuild && (this.youDue || you.stamp !== this.youStamp)) {
        content = [...(Array.isArray(content) ? content : [{ type: 'text', text }]), { type: 'text', text: you.note }];
        this.youDue = false;
        this.youStamp = you.stamp;
      }
    }
    // Claude in Chrome off or back because of its account (noteChrome): said once, with the next message.
    if (!command && !resume && this.chromeNote) {
      content = [...(Array.isArray(content) ? content : [{ type: 'text', text }]), { type: 'text', text: this.chromeNote }];
      this.chromeNote = null;
    }
    // A process under it that has held a core for 20 minutes (procs.js): said once, with the next message.
    if (!command && !resume && this.processNote) {
      content = [...(Array.isArray(content) ? content : [{ type: 'text', text }]), { type: 'text', text: this.processNote }];
      this.processNote = null;
    }
    // It moved here from another runtime (runtime-note.js): who it talks to, his last words, what was in work. Once.
    if (!command && (!resume || text === MOVED_RESUME_TEXT) && this.moveNote) {
      content = [...(Array.isArray(content) ? content : [{ type: 'text', text }]), { type: 'text', text: this.moveNote }];
      Object.assign(this.pendingUser.get(uuid) || {}, { moveNote: this.moveNote }); // until the CLI has taken it (dropPending)
      this.moveNote = null;
      this.persist();
    }
    const late = !command && !resume ? takeLateNote(this) : null;
    if (late) content = [...(Array.isArray(content) ? content : [{ type: 'text', text }]), { type: 'text', text: late }];
    // Once: a voiced agent that has no voice of its own yet learns how to pick one. Not a kept agent whose list refuses
    // voice.mjs (Hustler on d183c573, the ninth's test: the summoned Tyler, who has no shell, was told to run it; the
    // same kind as say.mjs and MEMORY.md): it speaks with the voice it was dealt, and the owner can still change it.
    if (voiceNote === VOICE_NOTE && !this.voiceChoice && !this.voiceOffered && this.mayPickVoice()) {
      this.voiceOffered = true;
      this.persist();
      content.push({ type: 'text', text: voicePickNote(VOICE_SCRIPT) });
    }
    const msg = { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, session_id: '', uuid };
    if (priority === 'now' || priority === 'later') msg.priority = priority;
    try { this.write(msg); } catch (e) { if (this.noteBack(this.pendingUser.get(uuid))) this.persist(); this.pendingUser.delete(uuid); throw e; }
    this.norm.openTurn();
    const shown = images.map((p) => ({ fileId: p.fileId, name: p.name, mediaType: p.mediaType }));
    const stamped = stampedFrom;
    this.emit('user.sent', { uuid, text: stamped ? stamped.text : text, ...(stamped ? { origin: stamped.words } : {}), from, midTurn: turnWasRunning, priority: msg.priority || 'next', ...(picture?.data ? { eyes: true } : {}), ...(voice ? { voice } : {}), ...(shown.length ? { images: shown } : {}), ...(resume ? { auto: 'resume' } : {}), ...(scheduled ? { auto: 'schedule', scheduled: scheduled.label || 'scheduled' } : {}) });
    if (resume) {
      this.resumedAt = Date.now();
      this.resumedReason = text === MOVED_RESUME_TEXT ? MOVED_REASON : RESUMED_REASON;
      const label = this.hub.accountLabel ? this.hub.accountLabel(this.accountId) : this.accountId;
      this.emit('notice', { subtype: 'resumed', text: text === LIMIT_RESUME_TEXT ? `Its Claude account ran out of usage: it goes on on ${label || 'another account'}, told to carry on.` : text === NET_RESUME_TEXT ? 'The internet is back: it was told to carry on.' : text === MOVED_RESUME_TEXT ? MOVED_RESUME_LINE : 'The engine restarted while this agent was working: it was told to carry on.' });
    }
    // An open permission / question / plan still blocks the CLI: talking to it doesn't resolve that.
    if (this.permissions.size) this.recomputeStatus();
    else this.setStatus(STATUS.WORKING, resume || this.resumedAt ? this.resumedReason || RESUMED_REASON : scheduled ? 'woke up on its schedule' : turnWasRunning ? 'message queued mid-turn' : 'message sent');
    return { uuid, midTurn: turnWasRunning };
  }

  /** Withdraw only pending follow-ups, without interrupting Claude's turn.
   * A folded or already-started prompt belongs to that turn. Only an explicit
   * cancellation receipt releases the local copy. Its journal UUID stays. */
  async recallForMove() {
    const child = this.proc;
    if (!child || !this.turnRunning) return;
    const pending = [...this.pendingUser].filter(([, p]) =>
      !p.booked && p.turnWasRunning && p.turnIndex === this.turnIndex);
    await Promise.all(pending.map(async ([uuid, p]) => {
      const r = await this.request('cancel_async_message', { message_uuid: uuid }, undefined, p);
      delete p.endRecall;
      if (r.ok && r.data?.cancelled === true && child === this.proc && this.pendingUser.get(uuid) === p) {
        this.pendingUser.delete(uuid);
        this.withdrawnForMove = true;
        if (this.noteBack(p)) this.persist();
        this.recomputeStatus();
      }
    }));
  }

  /** byOwner: he pressed Stop himself: he waits for no answer to what he stopped (a message still queued asks again when taken). */
  async interrupt({ cancelQueued = false, byOwner = false, forMove = false } = {}) {
    if (!this.proc) return { ok: false, error: 'not running' };
    // Flag the running turn only: a turn that starts after this one is not interrupted by it.
    this.interruptTurn = this.turnRunning ? (this.turnIndex || 0) : null;
    const r = await this.request('interrupt', cancelQueued || forMove ? { cancel_queued: true } : {});
    if (r.ok) {
      if (byOwner && !forMove && this.ownerOpen) { this.ownerOpen = false; this.persist(); }
      // Stop Claude's private queue together with the turn. The journal
      // still owns these UUIDs. Only the destination may take them in.
      if (forMove) {
        for (const p of this.pendingUser.values()) p.endRecall?.();
        this.pendingUser.clear();
      }
      const drop = cancelQueued ? [...this.pendingUser.keys()] : droppedAfterInterrupt(this.pendingUser, r.data?.still_queued);
      // First the move note, whichever of them holds it: a job dropped with them is dropped in the note too.
      let back = false;
      for (const key of drop) back = this.noteBack(this.pendingUser.get(key)) || back;
      if (back) this.persist();
      for (const key of drop) this.dropPending(key, cancelQueued ? 'cancelled' : 'dropped by interrupt', { byOwner });
      this.recomputeStatus();
    }
    this.emit('notice', { subtype: 'interrupt', text: r.ok ? `Interrupt sent${r.data?.still_queued?.length ? `, ${r.data.still_queued.length} message(s) still queued` : ''}` : `Interrupt failed: ${r.error}` });
    return r;
  }

  async setModel(model) {
    // Only Claude models in a Claude Code villager (models.js; the owner, 2 Dec 07:4x).
    const fit = modelFitsHarness('claude', model, this.meta?.models);
    if (!fit.ok) return { ok: false, error: fit.why };
    if (!this.proc) { this.creditFamily = null; this.model = model; this.persist(); this.emit('model', { model, applied: 'on next start' }); return { ok: true, data: { model } }; }
    const r = await this.request('set_model', { model });
    if (r.ok) {
      this.creditFamily = null;
      this.model = model;
      this.persist();
      // Another model can run the same effort setting at another level (or none): report what it runs with now.
      await this.readEffort();
      this.emit('model', { model, resolved: r.data?.model, resolvedEffort: this.resolvedEffort });
    }
    return r;
  }

  /**
   * Thinking effort: low | medium | high | xhigh | max, or null / 'default' for the CLI's default.
   * Live through apply_flag_settings (no restart, no turn), also while a turn runs: the next model
   * request uses it. The CLI acknowledges levels it ignores, so the result is read back.
   */
  async setEffort(effort) {
    const level = effort && effort !== 'default' ? String(effort) : null;
    if (level && !EFFORT_LEVELS.includes(level)) return { ok: false, error: `unknown effort "${level}" (use ${EFFORT_LEVELS.join(', ')} or default)` };
    if (!this.proc) {
      this.effort = level;
      this.persist();
      this.emit('effort', { effort: level, applied: 'on next start' });
      return { ok: true, data: { effort: level } };
    }
    const r = await this.request('apply_flag_settings', { settings: { effortLevel: level } });
    if (!r.ok) return r;
    const resolved = await this.readEffort();
    if (level && resolved !== undefined && resolved !== level) {
      return { ok: false, error: `the CLI kept effort ${resolved || 'default'}: ${this.norm.model || this.model || 'this model'} may not take "${level}"` };
    }
    this.effort = level;
    this.persist();
    this.emit('effort', { effort: level, resolvedEffort: this.resolvedEffort });
    return { ok: true, data: { effort: level, resolvedEffort: this.resolvedEffort } };
  }

  /**
   * Claude in Chrome on or off (kept in the roster). The CLI only reads --chrome at start, so the
   * process restarts with the same session: now when idle, after the turn when one runs, and on the
   * next start when it is not running.
   */
  setChrome(on) {
    const chrome = !!on;
    if (chrome === this.chrome && !this.restartPending) return { ok: true, data: { chrome, applied: 'unchanged' } };
    this.chrome = chrome;
    this.persist();
    let applied = 'on next start';
    if (this.proc) {
      this.restartPending = true;
      if (this.turnRunning || this.pendingUser.size) applied = 'after this turn';
      else { applied = 'now'; this.kill(); }
    }
    this.emit('chrome', { chrome, applied });
    return { ok: true, data: { chrome, applied } };
  }

  /** The agent's own voice (a key of the village's list), kept in the roster; null: none, back to the dealt one. */
  setVoiceChoice(voice) {
    if (voice != null && !isVoiceKey(voice)) return { ok: false, error: `unknown voice "${voice}" (run scripts/voice.mjs list)` };
    this.voiceChoice = voice || null;
    this.voiceOffered = true;
    this.persist();
    this.emit('voice', { voiceChoice: this.voiceChoice });
    return { ok: true, data: { voiceChoice: this.voiceChoice } };
  }

  /** Voice on or off (kept in the roster). Applies to the next message: no restart, the note rides with it (voice.js). */
  setSpeak(on) {
    // Switched off after being on: the next message says so once (the agent has the habit by then).
    this.speakWentOff = this.speak && !on;
    this.speak = !!on;
    this.speakSet = true;
    this.persist();
    this.emit('speak', { speak: this.speak });
    return { ok: true, data: { speak: this.speak } };
  }

  /** Eyes on or off (kept in the roster). Applies to the next message. */
  setEyes(on) {
    this.eyes = !!on;
    this.persist();
    this.emit('eyes', { eyes: this.eyes });
    return { ok: true, data: { eyes: this.eyes } };
  }

  /**
   * restart: the owner confirmed (index.js only passes it from an Oasis page's socket). A running CLI refuses some
   * switches (bypassPermissions when it was not started with it: "the session was not launched with dangerously
   * skip permissions"); then it is restarted in that mode with the same session, like the Chrome switch: now when
   * idle, else after this turn. Without restart a refusal comes back with needsRestart, so the page can ask first.
   */
  async setPermissionMode(mode, { restart = false } = {}) {
    // Kept to its allowed list: its mode is not changed (it would skip the list).
    if (this.allowedOnly) return { ok: false, error: `${this.name} runs only its allowed list, in default mode: its permission mode can't be changed` };
    // `mode` events trigger a snapshot (index.js), so every client's picker follows the change.
    if (!this.proc) { this.permissionMode = mode; this.persist(); this.emit('mode', { permissionMode: mode, applied: 'on next start' }); return { ok: true }; }
    const r = await this.request('set_permission_mode', { mode });
    if (r.ok) {
      this.permissionMode = mode;
      this.effectivePermissionMode = mode;
      this.modeRemembered = false;
      this.persist();
      this.emit('mode', { permissionMode: mode });
      return r;
    }
    if (!restart) return { ...r, needsRestart: true };
    this.permissionMode = mode;
    this.persist();
    this.restartPending = true;
    let applied = 'after this turn';
    if (!(this.turnRunning || this.pendingUser.size)) { applied = 'now'; this.kill(); }
    this.hub.log(`[${this.name}] mode ${mode}: restarting with the same session (${applied}); the running CLI said: ${r.error || 'no'}`);
    this.emit('mode', { permissionMode: mode, applied });
    return { ok: true, data: { permissionMode: mode, applied, restarted: true } };
  }

  /**
   * Answer a can_use_tool request.
   * behavior: 'allow' | 'deny'. answers: {questionText: label} for AskUserQuestion.
   * always: apply the CLI's permission_suggestions (e.g. acceptEdits for the session).
   */
  respond(requestId, { behavior, message, answers, always, updatedInput } = {}) {
    const req = this.permissions.get(requestId);
    if (!req) throw new Error(`no pending request ${requestId}`);
    // The engine's own ask (askAllowedTools): nothing goes to the CLI; Allow applies the list. (index.js lets only the
    // owner's page answer it.)
    if (req.synthetic === 'allowed-tools') {
      this.permissions.delete(requestId);
      this.emit('permission.resolved', { requestId, behavior, toolName: req.tool_name });
      if (behavior === 'allow') {
        const next = [...(this.allowedTools || []), ...req.input.tools.filter((t) => !(this.allowedTools || []).includes(t))];
        // His Allow on the card asks for his YES on Telegram (or the engine's dialog) before anything is applied
        // (confirm.js; index.js hub.requestWidening). Without that hook (tests) it applies at once.
        if (this.hub.requestWidening) {
          try { this.hub.requestWidening({ key: `${this.id}:allowed-tools`, what: `${this.name} would always run, without asking each time:`, lines: req.input.tools, apply: () => this.setAllowedTools(next) }); } catch (e) { this.hub.log?.(`[${this.name}] always-allow not asked: ${e.message}`); }
        }
        else this.setAllowedTools(next);
      }
      this.recomputeStatus();
      return { ok: true };
    }
    let response;
    if (behavior === 'allow') {
      const input = { ...(updatedInput || req.input || {}) };
      if (answers && req.tool_name === 'AskUserQuestion') input.answers = answers;
      response = { behavior: 'allow', updatedInput: input };
      // A browser yes covers the rest of this job (this turn); an object yes only this call. Neither becomes a standing rule.
      if (req.askClass === 'browser') this.grantAsk(req.input);
      else if (req.askClass) { /* this call only */ }
      else if (always && req.permission_suggestions?.length) response.updatedPermissions = req.permission_suggestions;
    } else {
      response = { behavior: 'deny', message: message || 'Denied by the owner in the Oasis.' };
      if (req.tool_use_id) this.hostDenied.add(req.tool_use_id);
    }
    this.write({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
    this.permissions.delete(requestId);
    this.emit('permission.resolved', { requestId, behavior, toolName: req.tool_name });
    this.recomputeStatus();
    return { ok: true };
  }

  /** A fork that hasn't had its first turn yet still carries the original session id: someone else may hold that one. */
  forkPending() { return !!this.forkedFrom && this.forkedFrom === this.sessionId; }

  /** now: stop at once (letting go of a session someone else opened), instead of closing stdin and waiting 3 s. */
  /**
   * After 'Use my API key' (index.js claudePays): the process restarts so its environment carries the key, and the
   * message the failed sign-in ate goes again. Between turns only (a failed sign-in ends the turn).
   */
  async retryWithKey() {
    const again = this.authRetry; this.authRetry = null;
    if (this.proc) { const gone = new Promise((done) => this.exitWaiters.push(done)); this.kill(); await gone; }
    if (!again?.text) { this.start(); return { retried: false }; }
    this.send(again.text, again.opts).catch(() => {});
    return { retried: true };
  }

  kill({ now = false } = {}) {
    this.resting = false;
    if (!this.proc) { this.setStatus(STATUS.IDLE, 'stopped'); return; }
    this.killing = true;
    const proc = this.proc;
    if (now) { proc.kill(); return; }
    try { proc.stdin.end(); } catch { /* ignore */ }
    setTimeout(() => { if (this.proc === proc) proc.kill(); }, 3000);
  }

  persist() { this.hub.persist(); }
}

/** Pictures of a journal entry, read back from the files the page's upload left (pictures.js). A missing file is skipped. */
function loadPictures(images) {
  const out = [];
  for (const p of Array.isArray(images) ? images : []) {
    try {
      const data = fs.readFileSync(p.path).toString('base64');
      out.push({ data, mediaType: p.mediaType, name: p.name, path: p.path, fileId: registerAttachment(p.path, p.mediaType, true) });
    } catch { /* gone */ }
  }
  return out;
}
