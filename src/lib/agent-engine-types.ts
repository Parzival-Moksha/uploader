// Types for the Oasis agent engine (packages/oasis-agent-engine), event schema v1.
// The engine is the source of truth: see packages/oasis-agent-engine/README.md and src/index.js
// for the exact WebSocket messages. These types describe what the browser receives and sends.

export type EngineAgentStatus = 'working' | 'waiting' | 'needs-decision' | 'error' | 'idle'
export type EngineAgentKind = 'owned' | 'observer' | 'hook'
export type EngineRequestKind = 'permission' | 'question' | 'plan'

export const ENGINE_AGENT_STATUSES: readonly EngineAgentStatus[] = ['working', 'waiting', 'needs-decision', 'error', 'idle']

export interface EngineModelInfo {
  value: string
  resolvedModel?: string | null
  displayName?: string | null
  /** From the CLI's initialize: whether this model takes a thinking effort, and which levels. */
  supportsEffort?: boolean
  supportedEffortLevels?: EngineEffortLevel[]
  /** An ACP agent's model (Codex, Grok): the efforts it really takes, as its own tool listed them, and its default. */
  efforts?: string[]
  defaultEffort?: string | null
  /** Selectable context window sizes reported by the tool itself (Grok _meta.contextWindows). */
  contextWindows?: number[]
  defaultContextWindow?: number | null
}

/** `claude --effort` levels (Claude Code 2.1.318). A model may take only some (initialize models[].supportedEffortLevels). */
export const ENGINE_EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type EngineEffortLevel = (typeof ENGINE_EFFORT_LEVELS)[number]

export interface EngineContextUsage {
  usedTokens: number | null
  maxTokens: number | null
  percent: number | null
  model?: string | null
  /** Counted by the engine, not reported by the app: an agent that just moved, before its first model call. */
  estimate?: boolean
}

export interface EngineQuestionOption {
  label: string
  description?: string
}

export interface EngineQuestion {
  question: string
  header?: string
  options?: EngineQuestionOption[]
  multiSelect?: boolean
}

/** A can_use_tool request the CLI routed to the host (or one seen read-only via a hook). */
export interface EnginePermissionRequest {
  requestId: string | null
  requestKind: EngineRequestKind
  toolName: string
  toolUseId?: string | null
  input?: unknown
  summary?: string
  description?: string | null
  suggestions?: unknown[]
  blockedPath?: string | null
  decisionReason?: unknown
  /** Claude Code's kind of reason: "safetyCheck" for its own checks that ask even in bypass (a delete it cannot name). */
  decisionReasonType?: string | null
  /** The engine's plain first line for such a check (permission-reason.js); the page computes the same when absent. */
  headline?: string | null
  /** When the CLI asked, on the engine's clock (ms); the page's waiting time counts from it, across reloads. */
  askedAt?: number | null
  readOnly?: boolean
}

/** Agent snapshot as broadcast in `hello` and `agents` messages (Agent / Observer / HookObserver.snapshot()). */
/**
 * What runs an owned agent: a Claude Code session (agent.js), or an agent the engine drives over ACP (hermes.js
 * ACP_RUNTIMES): Hermes, Codex (through the codex-acp adapter), Grok, Gemini, Pi, OpenCode.
 * `mazed` is not a process. The page keeps those residents itself and merges them into the same village list,
 * so they get the same panel, desk and menu. The engine never spawns one.
 */
export type EngineRuntime = 'claude' | 'hermes' | 'codex' | 'grok' | 'gemini' | 'pi' | 'opencode' | 'mazed'
export const ENGINE_RUNTIMES: readonly EngineRuntime[] = ['claude', 'hermes', 'codex', 'grok', 'gemini', 'pi', 'opencode', 'mazed']
/** Not a Claude Code session: no effort, no Chrome, no Claude account. Mazed is in this set so its name tag says
 *  "Mazed"; its settings page is its own, and never the ACP controls. */
export function isAcpRuntime(runtime: EngineRuntime | null | undefined): boolean {
  return Boolean(runtime) && runtime !== 'claude'
}
export const RUNTIME_LABEL: Record<EngineRuntime, string> = { claude: 'Claude Code', hermes: 'Hermes', codex: 'Codex', grok: 'Grok', gemini: 'Gemini', pi: 'Pi', opencode: 'OpenCode', mazed: 'Mazed' }

/** The short word for an agent's runtime wherever the page shows one (the owner, 9 Dec: "Pi", the harness, not "any model"). Unknown ids pass through. */
export function runtimeWord(runtime: string | null | undefined): string {
  if (!runtime) return ''
  if (runtime === 'claude') return 'Claude'
  // The ledger's runtime is an open string: only an OWN label counts, never 'constructor' or 'toString' off the prototype.
  return Object.prototype.hasOwnProperty.call(RUNTIME_LABEL, runtime) ? RUNTIME_LABEL[runtime as EngineRuntime] : runtime
}
/** One runtime as the engine's `runtimes` command reports it (Hermes builder, 28 Nov). */
export interface EngineRuntimeState {
  found: boolean
  version?: string | null
  /** true / false, or null when it cannot tell (Claude on a Mac keychain). */
  loggedIn?: boolean | null
  /** Grok: its first answer about the sign-in is still on its way (runtimes.js askGrok). */
  checking?: boolean
  /** Codex: logged in and the Oasis's Codex adapter present. */
  ready?: boolean
  /** Codex's bridge: bytes so far while it downloads (null once found), expected about 540e6, the last setup error. */
  adapter?: { found: boolean; version?: string | null; installing?: boolean; bytes?: number | null; expected?: number | null; error?: string | null }
  /** The one line to tell the person when it is missing. */
  install?: string
  login?: string
  /** Claude: the sentence around `install` (the line to paste, shown with a Copy button), and, when a summon would be
   *  refused for want of a sign-in, that sentence (engine signin.js; the owner's first install, 4 Dec). */
  installText?: string
  signIn?: string | null
  /** Any model (Pi, Hermes builder): its pinned version, whether this Node runs it, and the line when not. */
  pinned?: string
  nodeOk?: boolean
  nodeVersion?: string | null
  nodeNeeds?: string
  nodeLine?: string
  /** Any model: Pi being set up now (the first summon), or why that failed. */
  installing?: boolean
  error?: string | null
  bytes?: number | null
  expected?: number | null
  /** Any model: the true one-time download in bytes (Pi, plus its own Node.js where the machine's is older than 22.19). */
  download?: number | null
  ownNode?: { needed: boolean; found: boolean; version: string }
  /** Claude: who pays for an agent started now (engine api-key.js, Citizens); older engines send none. */
  pays?: ClaudePaysView
  /** Codex: the hint while its adapter is missing (the first summon downloads it). */
  setup?: string
  home?: string
  /** Codex: null until a Codex villager has started once in this engine. */
  models?: { current?: string | null; list?: Array<{ id: string; name?: string }> } | Array<{ id: string; name?: string; default?: boolean }> | null
  /** Codex's own permission modes. */
  modes?: Array<{ id: string; name?: string; default?: boolean }> | null
  /** Hermes: each home and whether it can start (ready null: a local endpoint it cannot judge; fix: what to run). */
  profiles?: EngineHermesProfileState[]
}
export interface EngineHermesProfileState { name: string; path: string; model?: string | null; provider?: string | null; ready: boolean | null; fix?: string | null }
export type EngineRuntimeReport = Partial<Record<EngineRuntime, EngineRuntimeState>>

/**
 * A foreman's build (Anorak, 2 Dec 08:33: "the build shows on its villager"): its bodiless build while it runs and for a
 * while after it ends. observerId: the engine's hidden read-only observer of the build's running session (its snapshot
 * carries buildOf), null once dropped.
 */
export interface EngineAgentBuild {
  state: 'building' | 'done' | 'failed'
  title?: string | null
  step?: string | null
  since?: number | null
  observerId?: string | null
}

/**
 * One of an agent's builds (Anorak, 3 Dec 08:10: "helpers get small bodies, not names"): every running one, and ended
 * ones for a minute. id: the build file's name part ('' for the main one). 'ended': it said running, its process is gone.
 */
export interface EngineAgentBuildItem {
  id: string
  label?: string | null
  state: 'building' | 'done' | 'failed' | 'ended'
  step?: string | null
  since?: number | null
  endedAt?: number | null
  observerId?: string | null
  /** The build session's own open subagents, by name (Citizens' 0fa9b390): small figures too. */
  helpers?: string[]
}

/** A build agent's build: what it builds, when it started and ended, on which model. */
export interface EngineBuildingInfo { title?: string | null; startedAt?: number | null; endedAt?: number | null; model?: string | null; state?: 'building' | 'built' | 'failed' | null; line?: string | null; by?: string | null }
/** A dismissed build, kept on its show agent. */
export interface EnginePastBuild { name: string; sessionId: string; endedAt?: number | null; state?: string | null }

/** A request only the owner answers, on his own page: e.g. what an agent's builders may do (engine build.js buildAskWords). */
/** first: how many of the lines stand before his click, when there are more (none given: all of them). */
export interface EngineOwnerAsk { id: string; what: string; lines: string[]; first?: number; at: number }

export interface EngineAgentSnapshot {
  id: string
  kind: EngineAgentKind
  /** A foreman's build (engine logs/builds/<agentId>.json); null when none. */
  build?: EngineAgentBuild | null
  /** All its builds (small figures behind it; the Build tab picks one). */
  builds?: EngineAgentBuildItem[] | null
  /** A build agent (one agent per video, Citizens 5 Dec): the show agent it builds for, and its build. */
  buildFor?: string | null
  building?: EngineBuildingInfo | null
  /** A show agent's builds that were dismissed, newest last (last 20): their threads open read-only (openBuild). */
  pastBuilds?: EnginePastBuild[] | null
  /** A hidden observer of a foreman's build session: the foreman's id. Never on the ring, never in a menu. */
  buildOf?: string | null
  /** Locked by the owner (Citizens' a82d764e): only his page changes its mode, Chrome or allowed tools, or unlocks it. */
  locked?: boolean
  /** Saved, but it could not be built at the engine's start (unbuilt.js): it stands there with its reason and takes no message. */
  unbuilt?: boolean
  /** Only its allowed list, nothing asked: anything else is refused with one line (no card). */
  allowedOnly?: boolean
  /** What waits for the owner's Yes or No on this agent (engine confirm.js asks): the first line, then the rest. */
  asks?: EngineOwnerAsk[]
  /** 'While building: these tools' (engine build.js): its build profile, and the build in its body now. */
  buildProfile?: { model: string | null; allow: string[] } | null
  /** Its video waiting for the owner (Anorak, 2 Dec 08:44: 'a video to watch'; lib/village/watch-video.ts). */
  watch?: import('./village/watch-video').WatchRecord | null
  /** It comes to the owner by its role (a video agent; Citizens 9318a381; absent = false on that engine): its 'come to me when done' is on while it is with him. */
  comes?: boolean
  /** Missing on engines older than runtimes: Claude Code. */
  runtime?: EngineRuntime
  /** A Hermes on another machine (ssh). */
  remote?: { host: string } | null
  /** The Hermes Agent version (hermes agents). */
  hermesVersion?: string | null
  /** An ACP agent's own permission modes (Codex: read-only, workspace-write, agent, agent-full-access). */
  modes?: string[] | null
  name: string
  title?: string | null
  cwd?: string | null
  sessionId?: string | null
  /** Who it is across threads (newThread): the session it was first known by; else its session. */
  identity?: string | null
  sessionPath?: string | null
  model?: string | null
  resolvedModel?: string | null
  permissionMode?: string | null
  effectivePermissionMode?: string | null
  /** What the panel says when "it asks" would not be true (engine hermes.js settleAsks), else null. */
  asksNote?: string | null
  effort?: string | null
  /** The effort the process runs with (the CLI default when `effort` is null); from get_settings. */
  resolvedEffort?: string | null
  /** Claude's saved auto-compact window (legacy field name, mirrored by contextWindow). */
  autocompact?: number | 'auto' | null
  /** Configured per-agent context window (Claude --autocompact, Codex CODEX_CONFIG, Grok _meta.contextWindow). */
  contextWindow?: number | 'auto' | null
  /** Last context window size confirmed by the running app itself (tokens). */
  resolvedContextWindow?: number | null
  /** True while a context size change waits for the running turn to finish. */
  contextWindowPending?: boolean
  /** Queued context window size waiting to apply after the running turn ('default' = queued reset to model default). */
  pendingContextWindow?: number | 'auto' | 'default' | null
  /** Eyes: each message the owner sends carries a picture from this agent's avatar. Missing on older engines. */
  eyes?: boolean
  /** Claude in Chrome: the owner's real browser, under the session's permission mode (engine chrome.js). */
  chrome?: boolean
  /** Voice: its replies end with a <spoken> line that its avatar says out loud (engine agent.js VOICE_NOTE). Missing on older engines. */
  speak?: boolean
  /** The voice the agent picked for itself (a key of village-voices.json); the owner's pick on the page wins. */
  voiceChoice?: string | null
  /** What the last turn came to, kept across engine restarts (engine outcome.js). */
  lastOutcome?: { outcome: string; reason?: string | null; at?: number | null } | null
  /** Told to carry on after an engine restart cut its turn; set until that turn ends. */
  resumedAt?: number | null
  /** The Claude account its process runs on (engine accounts.js), its pin (null: the village's choice), and whether it
   *  waits because every account is out of usage (until the first comes back). Missing on older engines. */
  account?: { id: string; label: string } | null
  accountPin?: string | null
  parked?: { until: number | null; movingTo?: string | null } | null
  /** It waits for the internet (engine network.js): offline since then. Missing on older engines. */
  offline?: { since: number } | null
  /** A runtime move booked while it worked: it moves at its next pause (engine booked-move.js). */
  bookedMove?: { runtime: string; model?: string; mode?: string; promised?: string; at: number } | null
  /** It moved here because its own app's plan ran out, and goes back to `runtime` when that refills (about `until`, ms). */
  planHome?: { runtime: string; until: number } | null
  /** On Gemini by his standing pick: the mode before it, which a move away starts from. */
  beforeStanding?: { mode: string | null } | null
  /** When it wakes up on its own (engine schedule.js); null: off. Missing on engines older than schedules. */
  schedule?: EngineSchedule | null
  appointments?: EngineAppointment[]
  /** What wakes it next: its next recurring slot or appointment. */
  nextWake?: { at: number; label: string } | null
  /** Scheduled turns today (recurring and appointments). */
  wakesToday?: number
  /** The running turn was started by its schedule. */
  scheduledRun?: boolean
  status: EngineAgentStatus
  statusReason?: string | null
  alive?: boolean
  pid?: number | null
  pendingUser?: number
  /** Messages kept in the journal after the owner pressed Stop while the app was opening (cleared on next word, move, or drop). */
  heldWaiting?: number
  /** When the running turn began (null between turns; absent from an engine started before 10 Dec). */
  turnSince?: number | null
  permissions?: EnginePermissionRequest[]
  /** Its subagents still running (normalize.js runningSubagents): a page that reloads sees helpers started before it. */
  runningSubagents?: Array<{ toolUseId: string; taskId: string | null; description: string | null; subagentType: string; startedAt: number | null; background: boolean }>
  context?: EngineContextUsage | null
  models?: EngineModelInfo[] | null
  readOnly?: boolean
  /** A watched session running the Oasis plugin's mod (plugins/oasis): `send` reaches it through the bridge. */
  bridged?: boolean
  lastWriteAt?: number
}

export interface EngineTodo {
  content: string
  status: 'pending' | 'in_progress' | 'completed' | string
  activeForm?: string
}

export interface EngineTurnUsage {
  input?: number
  output?: number
  cacheRead?: number
  cacheCreation?: number
}

export interface EngineRateLimit {
  status?: string
  utilization?: number
  resetsAt?: number | string
  window?: string
}

interface EngineEventEnvelope<K extends string> {
  v: 1
  agentId: string
  ts: number
  kind: K
  /** Replayed from a resumed transcript (owned agents) rather than seen live. */
  history?: boolean
  /** Byte offset of the transcript line this came from (observers, replayed or older history). */
  at?: number
}

export type EngineInitEvent = EngineEventEnvelope<'init'> & {
  sessionId?: string
  model?: string
  permissionMode?: string | null
  /** Grok, or an app whose asking mode does not hold: the words for the panel. With it, permissionMode null is "not known". */
  asksNote?: string | null
  cwd?: string
  tools?: string[]
  observed?: boolean
  sessionPath?: string
  viaHook?: boolean
}
export type EngineMetaEvent = EngineEventEnvelope<'meta'> & {
  models?: EngineModelInfo[]
  subscription?: string | null
  claudeCodeVersion?: string
  permissionMode?: string | null
  asksNote?: string | null
  title?: string
  resolvedEffort?: string | null
  /** An ACP agent's own permission modes. */
  modes?: string[] | null
}
export type EngineStatusEvent = EngineEventEnvelope<'status'> & { status: EngineAgentStatus; reason?: string | null }
/** A voice message's recording: the engine serves it at GET /file/<fileId>; the message text is its Scribe transcript. */
export interface EngineVoiceClip { fileId: string; mime?: string; durationMs?: number }
/** A picture pasted or dropped into an agent chat, on its way to the engine (base64, no data: prefix). */
export interface EngineSendPicture { data: string; mediaType: string; name?: string }
/** A picture the owner sent, as the thread shows it (GET /file/<fileId>). */
export interface EngineUserPicture { fileId: string; name?: string; mediaType?: string }
export type EngineUserSentEvent = EngineEventEnvelope<'user.sent'> & { uuid: string; text: string; midTurn?: boolean; priority?: string; voice?: EngineVoiceClip; images?: EngineUserPicture[]; auto?: 'resume' | 'schedule'; scheduled?: string; origin?: string }
/** A message the engine holds back (engine waiting.js): every account out ('fuel'), no internet, or the restart he
 *  asked for. Shown at once; the `user.sent` with the same uuid follows when it goes out. */
export type EngineUserWaitingEvent = EngineEventEnvelope<'user.waiting'> & { uuid: string; text: string; why: 'fuel' | 'offline' | 'restart' | string; until?: number | null; priority?: string; voice?: EngineVoiceClip; images?: EngineUserPicture[]; auto?: 'schedule'; scheduled?: string; origin?: string; from?: unknown }
export type EngineUserConsumedEvent = EngineEventEnvelope<'user.consumed'> & { uuid: string; folded?: boolean; waitedMs?: number; /** Never taken in: 'cancelled', 'dropped by interrupt'; 'expired': no echo, most likely merged. */ dropped?: string; /** Folded into a turn that had started by itself (a background job finished). */ startedItself?: boolean }
export type EngineUserEvent = EngineEventEnvelope<'user'> & { text: string; uuid?: string | null; replay?: boolean; images?: EngineUserPicture[]; scheduled?: string; origin?: string }
export type EngineTextDeltaEvent = EngineEventEnvelope<'text.delta'> & {
  messageId?: string | null
  index?: number
  text: string
  parentToolUseId?: string | null
}
export type EngineTextEvent = EngineEventEnvelope<'text'> & {
  messageId?: string | null
  text: string
  parentToolUseId?: string | null
  model?: string
  /** Files the text's Markdown points at, keyed by the trimmed link target, registered by the engine. */
  fileLinks?: Record<string, EngineAttachment>
}
export type EngineToolStartEvent = EngineEventEnvelope<'tool.start'> & {
  toolUseId?: string | null
  name: string
  input?: unknown
  summary?: string
  parentToolUseId?: string | null
}
/** A file an agent sent with SendUserFile; the engine serves it at GET /file/<id>. */
export interface EngineAttachment {
  id: string
  name: string
  size: number | null
  isImage: boolean
  mediaType: string | null
}
export type EngineToolEndEvent = EngineEventEnvelope<'tool.end'> & {
  toolUseId?: string | null
  name?: string | null
  isError?: boolean
  output?: string
  /** SendUserFile only: the files the agent showed you. */
  attachments?: EngineAttachment[]
  parentToolUseId?: string | null
}
export type EngineTodoEvent = EngineEventEnvelope<'todo'> & { source?: 'TodoWrite' | 'Task' | string; todos: EngineTodo[] }
export type EngineSubagentStartEvent = EngineEventEnvelope<'subagent.start'> & {
  toolUseId?: string | null
  taskId?: string | null
  description?: string
  subagentType?: string | null
  prompt?: string
  /** SendMessage woke a finished subagent up: the same subagent runs again. */
  resumed?: boolean
}
export type EngineSubagentProgressEvent = EngineEventEnvelope<'subagent.progress'> & {
  toolUseId?: string | null
  taskId?: string | null
  description?: string
  lastToolName?: string
}
export type EngineSubagentEndEvent = EngineEventEnvelope<'subagent.end'> & {
  toolUseId?: string | null
  taskId?: string | null
  status?: string
  summary?: string
}
export type EnginePermissionRequestEvent = EngineEventEnvelope<'permission.request'> & EnginePermissionRequest
export type EnginePermissionResolvedEvent = EngineEventEnvelope<'permission.resolved'> & {
  requestId: string | null
  behavior: 'allow' | 'deny' | 'cancelled' | string
  toolName?: string
}
export type EnginePermissionDeniedEvent = EngineEventEnvelope<'permission.denied'> & {
  toolName?: string
  toolUseId?: string | null
  message?: string
}
export type EngineTurnEndEvent = EngineEventEnvelope<'turn.end'> & {
  /** A turn its schedule started (nobody else joined it): not "finished, unseen", no walk to the owner. */
  scheduled?: boolean
  subtype?: string
  isError?: boolean
  outcome: 'done-waiting' | 'needs-decision' | 'error' | string
  reason?: string
  result?: string
  durationMs?: number | null
  durationApiMs?: number | null
  numTurns?: number | null
  usage?: EngineTurnUsage | null
  costUsd?: number | null
  totalCostUsd?: number | null
  contextTokens?: number | null
  contextWindow?: number | null
  model?: string | null
  permissionDenials?: Array<{ toolName?: string; toolUseId?: string | null }>
  terminalReason?: string | null
  observed?: boolean
}
export type EngineContextEvent = EngineEventEnvelope<'context'> & EngineContextUsage
export type EngineRateLimitEvent = EngineEventEnvelope<'rate_limit'> & EngineRateLimit
/** The same villager on a fresh thread (engine newThread): the page clears the old thread. */
export type EngineThreadEvent = EngineEventEnvelope<'thread'> & { from?: string | null; why?: string | null }
export type ClaudePaysChoice = 'auto' | 'key' | 'subscription'
/** Who pays for a Claude agent started now: line is the one sentence the circle and Settings show. */
export type ClaudePaysView = { choice: ClaudePaysChoice; key: boolean; payer: 'key' | 'subscription'; line: string; forged?: boolean }
export type EngineNoticeEvent = EngineEventEnvelope<'notice'> & { subtype?: string; text?: string; model?: string; action?: string }
export type EngineErrorEvent = EngineEventEnvelope<'error'> & { message?: string; retrying?: boolean }
export type EngineExitEvent = EngineEventEnvelope<'exit'> & { code?: number | null; signal?: string | null; stderr?: string[]; /** A planned stop to move to another Claude account: the session starts again at once. */ switching?: boolean; /** He stopped it while its app was opening, and its thread already says so. */ stopped?: boolean; /** A far agent at rest lost its line and reconnects by itself: no news. */ quiet?: boolean }
export type EngineModelEvent = EngineEventEnvelope<'model'> & { model?: string; resolved?: string; applied?: string; resolvedEffort?: string | null }
/** Thinking effort switched for an owned agent (setEffort): live, or `applied: 'on next start'` when its process is down. */
/** Its video to watch changed (made, following, later, watched): the record, or null. */
export type EngineWatchEvent = EngineEventEnvelope<'watch'> & { watch: unknown }
/** One agent per video (Citizens a5ae46dc): a build agent's build changed; a show agent's past builds changed. */
export type EngineBuildBodyEvent = EngineEventEnvelope<'build.body'> & { building: unknown }
export type EngineBuildPastEvent = EngineEventEnvelope<'build.past'> & { pastBuilds: unknown }
/** A foreman's build changed (started, a step, ended, its session moved): the whole build, or null. */
export type EngineBuildEvent = EngineEventEnvelope<'build'> & { build: EngineAgentBuild | null }
export type EngineEffortEvent = EngineEventEnvelope<'effort'> & { effort: string | null; resolvedEffort?: string | null; applied?: string }
export type EngineContextWindowEvent = EngineEventEnvelope<'contextWindow'> & { contextWindow: number | 'auto' | null; resolvedContextWindow?: number | null; applied?: string }
/** Permission mode switched for an owned agent (setPermissionMode). */
export type EngineModeEvent = EngineEventEnvelope<'mode'> & { permissionMode: string; applied?: string; effective?: string | null; asksNote?: string | null }
export type EngineHookEvent = EngineEventEnvelope<'hook'> & { event?: string; toolName?: string | null }
export type EngineRemovedEvent = EngineEventEnvelope<'removed'>

export type KnownEngineEvent =
  | EngineInitEvent
  | EngineMetaEvent
  | EngineStatusEvent
  | EngineUserSentEvent
  | EngineUserWaitingEvent
  | EngineUserConsumedEvent
  | EngineUserEvent
  | EngineTextDeltaEvent
  | EngineTextEvent
  | EngineToolStartEvent
  | EngineToolEndEvent
  | EngineTodoEvent
  | EngineSubagentStartEvent
  | EngineSubagentProgressEvent
  | EngineSubagentEndEvent
  | EnginePermissionRequestEvent
  | EnginePermissionResolvedEvent
  | EnginePermissionDeniedEvent
  | EngineTurnEndEvent
  | EngineContextEvent
  | EngineRateLimitEvent
  | EngineNoticeEvent
  | EngineThreadEvent
  | EngineErrorEvent
  | EngineExitEvent
  | EngineModelEvent
  | EngineModeEvent
  | EngineEffortEvent
  | EngineContextWindowEvent
  | EngineBuildEvent
  | EngineWatchEvent
  | EngineBuildBodyEvent
  | EngineBuildPastEvent
  | EngineHookEvent
  | EngineRemovedEvent

export type EngineEventKind = KnownEngineEvent['kind']

/** Anything the engine emits. Unknown kinds are tolerated and ignored by the reducer. */
export type EngineEvent = KnownEngineEvent | (EngineEventEnvelope<string> & Record<string, unknown>)

export interface EngineLiveRegistryEntry {
  pid: number
  status?: string
  kind?: string
  entrypoint?: string
  name?: string
  cwd?: string
  statusUpdatedAt?: number
}

/** One row of `listSessions` (metadata only, read from a transcript's head and tail). */
export interface EngineSessionMeta {
  sessionId: string
  path: string
  projectDir?: string
  cwd: string | null
  title: string
  titleSource?: string | null
  firstPrompt?: string | null
  lastPrompt?: string | null
  entrypoint?: string | null
  version?: string | null
  gitBranch?: string | null
  size: number
  mtime: number
  recentlyActive?: boolean
  live: EngineLiveRegistryEntry | null
  ownedBy: string | null
  observedBy: string | null
}

/** An agent's recurring wake-up (engine schedule.js). */
export const ENGINE_SCHEDULE_EVERY = ['off', 'hourly', '3h', '6h', 'daily', 'weekly'] as const
export type EngineScheduleEvery = (typeof ENGINE_SCHEDULE_EVERY)[number]
export interface EngineSchedule {
  every: EngineScheduleEvery
  /** "HH:MM": daily and weekly; for the intervals the first slot of the day. */
  at?: string
  /** Weekly: 0 = Sunday. */
  day?: number
  /** Its own standing prompt; null: the default. */
  prompt?: string | null
  since?: number
}
export interface EngineAppointment {
  id: string
  at: number
  repeat: 'daily' | 'weekly' | null
  note: string
  prompt: string | null
  by: string | null
  label?: string
}
export interface EngineScheduleSettings {
  /** No recurring wake-ups between these times; null: none. */
  quiet: { from: string; to: string } | null
  /** Recurring wake-ups per agent per day at most (appointments always fire). */
  dailyCap: number
}
export interface EngineScheduleView {
  agentId: string
  name: string
  schedule: EngineSchedule | null
  label: string
  appointments: EngineAppointment[]
  nextWake: { at: number; label: string } | null
  wakesToday: number
}

/** One agent as the page sees it, reported to the engine for its card. */
export interface EnginePresence {
  agentId: string
  /** The avatar file it wears, its gallery name and thumbnail path. */
  avatar?: string
  avatarName?: string
  thumb?: string
  /** "Brian (brian): deep, calm"; '' when it has no voice. */
  voice?: string
  /** The world the page is in. */
  world?: string
  /** Where its desk is and what is around it (village-place.ts). */
  place?: string
}

/** An agent's card (engine character.js): the engine's facts and the owner's or agent's own words. */
export interface EngineCharacter {
  agentId: string
  file: string | null
  name?: string
  role?: string
  who: string
  voice?: string
  look?: string
  avatar?: string
  world?: string
  home?: string
  place?: string
  /** The note the agent reads. */
  note: string
}

/** How the engine's current run began (engine resume.js): the HUD's engine pill shows `line` for a while. */
export interface EngineRestartInfo {
  startedAt: number
  /** How the run before ended; null on a first start. planned: the shutdown command, Ctrl+C or the window closing. */
  stop: { at: number; planned: boolean; reason?: string | null } | null
  /** Agents that were mid-turn and were told to carry on. */
  resumed: Array<{ id: string; name: string }>
  /** Messages that were on their way to an agent and went out again. */
  redelivered: number
  /** "restarted at 18:02, 1 agent resumed"; null on a first start. */
  line: string | null
  /** The saved list of agents was there but could not be used (cut off, damaged): what is wrong and where it is kept. */
  listBroken?: string | null
}

/** The Claude accounts the agents run on (engine accounts.js). Never a token. */
export interface EngineAccount {
  id: string
  label: string
  email: string | null
  plan: string | null
  priority: number
  /** The CLI's own login (no token). */
  cli: boolean
  /** Another account here that this one is the same login as (one quota, offered once as that one). */
  sameAs: string | null
  /** What the accounts file names it as (email is who it is really signed in to, when that was seen). */
  declaredEmail?: string | null
  /** Signed in to another account already here instead of its own (a folder logged in to the wrong account): that id. */
  duplicateOf?: string | null
  /** Out of usage until then (ms), with why ("five_hour limit"). */
  exhaustedUntil: number | null
  why: string | null
  /** From its own rate_limit_events: five_hour, seven_day, … */
  /** Each window as the CLI last reported it. utilization null: no figure was sent (unknown, never guessed). */
  windows: Record<string, { utilization: number | null; resetsAt: number | null; status: string | null; at: number; source?: 'unified' | 'status-only' }>
  /** A full login (the CLI's own, or a Claude folder of its own): Chrome tools exist there. */
  fullLogin?: boolean
  /** Which permission mode its agents run in when they have none of their own, and where that comes from. */
  permissions?: string
  /** Whether a Chrome is connected to it (a full login only): { count } or { count: null, reason }, and the card's line. */
  browser?: { count: number | null; reason?: string; at: number } | null
  browserLine?: string | null
  /** The engine's pace for its week (Citizens): used, per hour, when it runs dry at this pace and whether that is before
   *  its reset. dryAt null: not running dry (or already out: see exhaustedUntil). */
  pace?: { used: number; elapsed?: number; perHour: number; dryAt: number | null; dryBeforeReset: boolean; resetsAt: number | null; at: number } | null
}
export interface EngineAccountsView {
  /** "auto" (the account whose week ends first) or an account id. */
  villageDefault: string
  firstReset: number | null
  allExhausted: boolean
  /** auto's rule in one line: "spending Yahoo first: it resets Tue 21:00". */
  strategy?: string | null
  /** The command that adds an account, with this install's add-account.mjs (Settings shows it for PowerShell). */
  addCommand?: string
  accounts: EngineAccount[]
}

/** The internet line as the engine sees it (network.js; GET /network). */
export interface EngineNetworkView {
  online: boolean
  offlineSince: number | null
  checkedAt: number | null
  why: string | null
}

/** The Oasis services as the supervisor sees them, relayed by the engine (null: no supervisor). */
export interface EngineServicesView {
  supervisor: boolean
  services: Array<{ name: 'engine' | 'world'; label: string; state: string; managed: boolean; since?: number | null; startedAt?: number; bytes?: number; restarts?: number; tired?: string | null; log?: string }>
  /** When the engine read it from the supervisor (ms). */
  at: number
}

export interface EngineServerInfo {
  port?: number
  claude?: string
  restart?: EngineRestartInfo
  accounts?: EngineAccountsView
  network?: EngineNetworkView
  services?: EngineServicesView | null
  sleeps?: Array<{ from: number; to: number }>
}

export type EngineServerMessage =
  | { type: 'hello'; agents: EngineAgentSnapshot[]; backlog?: Record<string, EngineEvent[]>; server?: EngineServerInfo; show?: string; security?: Array<{ id: string; at: number; text: string }> }
  /** Widened permissions to show in the page (no Telegram; engine confirm.js): the whole list each time. */
  | { type: 'security'; lines: Array<{ id: string; at: number; text: string }> }
  /** /oasis was typed in that agent's Claude Code session: walk the camera to it (VillageShow.tsx). */
  | { type: 'show'; agentId: string }
  | { type: 'agents'; agents: EngineAgentSnapshot[] }
  | { type: 'event'; event: EngineEvent }
  /** A new line of his log (engine owner-log.js; the Agents menu's 'For you'). */
  | { type: 'ownerlog'; entry: unknown }
  /** A line was booked in the mission ledger (engine mission-credit.js): the stats re-read (delta push, ledger-push.ts). */
  | { type: 'ledger'; line: { end: number; who: string; name: string; kind: string; mission: string | null; ms: number; xp: number } }
  /** The Claude accounts changed: usage learnt, one ran out or came back, the village default moved. */
  | ({ type: 'accounts' } & EngineAccountsView)
  /** The internet line went down or came back (engine network.js). */
  | ({ type: 'network' } & EngineNetworkView)
  /** The Oasis services changed (the supervisor's status, relayed by the engine). */
  | { type: 'services'; view: EngineServicesView | null }
  /** PC sleep / hibernation spans detected by the engine's clock-jump detector. */
  | { type: 'sleeps'; sleeps: Array<{ from: number; to: number }> }
  /** The engine wants a picture from this agent's avatar for a message being sent (answer with the eyesFrame command). */
  | { type: 'eyes.request'; requestId: string; agentId: string }
  /** An agent asked for pictures (scripts/me.mjs): its own avatar from the front, or what is around it (answer with viewFrames). */
  | { type: 'view.request'; requestId: string; agentId: string; view: 'look' | 'around' }
  /** A step of the Council's scene for this page to do (engine stage.js); answer with the stageResult command. */
  | { type: 'stage.request'; requestId: string; request: { action: string } & Record<string, unknown> }
  /** Online Worlds travel request bound to this installed tab and agent (engine online-travel.js); answer with onlineTravelResult. */
  | { type: 'onlineTravel.request'; requestId: string; agentId: string; tabId?: string; request: { action: 'enter' | 'list'; worldId?: string; query?: string; newest?: boolean } }
  /** Cancel an in-flight online travel request on this tab (e.g. engine timeout before arrival). */
  | { type: 'onlineTravel.cancel'; requestId: string; agentId?: string; tabId?: string }
  | { type: 'reply'; id: number | string | null; cmd?: string; ok: boolean; data?: unknown; error?: string }

// ─── commands (browser → engine) ────────────────────────────────────────────

/** Voice typing's local helper being set up (engine ears.js): packages, then the speech model. */
export interface EarsSetupState {
  cloudReady?: boolean
  state: 'idle' | 'installing' | 'ready' | 'failed' | 'off' | 'unsupported'
  step?: '' | 'packages' | 'model'
  text?: string
  error?: string
  startedAt?: number
  auto?: boolean
}

/** Any model: an OpenAI-style (or Anthropic-style) address, the model as it names it, and the key's name if it needs one. */
export interface AnyModelEndpoint { baseUrl: string; model: string; api: 'openai' | 'anthropic'; keyName?: string }
export type PlanMoveMode = 'most' | 'app' | 'wait'
export type PlanMoveApp = 'claude' | 'codex' | 'gemini' | 'grok' | 'hermes'
export type NewAgentRuntime = PlanMoveApp | 'opencode'
export interface PlanMoveView {
  mode: PlanMoveMode
  app: PlanMoveApp
  model: string | null
  /** problem: why it cannot take an agent now, in words to show (null: it can). left: 0..1 of its plan, null: it does not say. perToken: it bills by use, so 'most' never picks it. */
  apps: Array<{ id: PlanMoveApp; label: string; problem: string | null; left: number | null; perToken: boolean }>
}
export interface NewAgentDefaultView {
  runtime: NewAgentRuntime
  model: string | null
  /** True once the owner explicitly saved a default in Settings; false when unset so Summon keeps its last used harness. */
  chosen: boolean
  runtimes: Array<{ id: NewAgentRuntime; label: string }>
}

export interface SpawnAgentArgs {
  name?: string
  cwd: string
  sessionId?: string
  model?: string
  permissionMode?: string
  effort?: string
  /** Resume as a copy (`--fork-session`), leaving the original where it is open. */
  fork?: boolean
  /** Same session, moved here: the engine stops the other (idle) process that has it open, then resumes it.
   *  When it is opened there again, the engine lets go and watches it instead. */
  move?: boolean
  /** New agents only: create the working folder if it does not exist yet. */
  createCwd?: boolean
  /** Start with Claude in Chrome (off by default). */
  chrome?: boolean
  /** 'hermes': a Hermes agent (engine hermes.js) instead of a Claude Code session. */
  /** 'default': his choice in Settings > Agents (newAgentDefault); not for a resumed session. */
  runtime?: EngineRuntime | 'default'
  /** Any model (runtime pi): where its model answers; the key itself is kept by setModelKey, the agent holds only its name. */
  endpoint?: AnyModelEndpoint
  /** Hermes here: its home folder (a profile), HERMES_HOME. Without it, Hermes's own default profile. */
  hermesHome?: string
  /** Hermes on another machine over ssh: host (an ssh alias like `og`), and optionally its hermes binary, HERMES_HOME and folder there. */
  remote?: { host: string; address?: string; hermes?: string; home?: string; cwd?: string; worldPort?: number }
  /** Only its allowed list, nothing asked: anything else refused with one line (Anorak, 2 Dec: Summon Tyler). */
  allowedOnly?: true
  /** Rules the engine judges itself (allow-rules.js): anchored command regexes, read/write globs, Oasis tool names, ask. */
  allowRules?: { commands?: string[]; read?: string[]; write?: string[]; readUnder?: string[]; writeUnder?: string[]; tools: Array<string | { tool: string; ids: string }>; ask?: { tools: string[]; say?: string } }
}

export type RespondBehavior = 'allow' | 'deny'

export interface RespondArgs {
  agentId: string
  requestId: string
  behavior: RespondBehavior
  message?: string
  answers?: Record<string, string>
  always?: boolean
  updatedInput?: unknown
}

export type HeldOutsideMessage = {
  id: string
  agent: string
  at: number
  channel: 'mail' | 'agent' | 'telegram'
  sender: string
  reason: string
}
export type HeldOutsidePage = { items: HeldOutsideMessage[]; next: string | null }

export interface EngineCommandMap {
  listHeldOutsideText: { args: { before?: string }; result: HeldOutsidePage }
  readHeldOutsideText: { args: { messageId: string }; result: HeldOutsideMessage & { text: string } }
  listAgents: { args: Record<string, never>; result: EngineAgentSnapshot[] }
  /** Which runtimes this machine can summon, and the one line to tell the person for each one missing. */
  runtimes: { args: Record<string, never>; result: EngineRuntimeReport }
  /** A runtime's one-time setup (Codex: the Oasis's codex-acp adapter, about 540 MB). */
  setupRuntime: { args: { runtime: EngineRuntime }; result: unknown }
  listSessions: { args: { limit?: number }; result: EngineSessionMeta[] }
  /** Load the dictation model ahead of the first mic press (never installs or downloads). */
  warmEars: { args: { engine?: 'elevenlabs' | 'local'; model?: string }; result: { warming: boolean; ready?: boolean; model?: string } }
  warmVoiceMessage: { args: { transcriber?: 'elevenlabs' | 'local'; localModel?: string }; result: { warming: boolean; ready: boolean; early?: boolean } }
  voicePiece: { args: { take: string; seq?: number; audio?: string; cancelled?: boolean; transcriber?: 'elevenlabs' | 'local'; localModel?: string }; result: { early: boolean } }
  /** Whisper on the graphics card (voice messages, local): its add-on's state, or install it (once). */
  earsGpuAddon: { args: { install: boolean }; result: { state: 'ready' | 'installing' | 'failed' | 'idle' | 'unavailable'; text: string } }
  /** Cohere Nano (voice messages, local): its add-on's state, or install it (once). */
  earsCohereAddon: { args: { install: boolean }; result: { state: 'ready' | 'installing' | 'failed' | 'idle' | 'unavailable'; text: string; device?: 'cpu' | 'cuda' } }
  /** This machine's voice message defaults, for a browser that picked nothing (engine scribe.js / ears.js); setAt: when
   *  they were last set through the engine's /voice-settings (a browser pick older than that takes them once). */
  voiceDefaults: { args: Record<string, never>; result: { messageEngine: 'local' | 'elevenlabs'; messageModel: string; setAt?: string | null } }
  /** Settings > Sound: install the local voice-typing helper now; asked again, how far it is (engine ears.js). */
  installEars: { args: Record<string, never>; result: EarsSetupState }
  /** The helper's setup as it stands, read-only (the line while it sets itself up). */
  earsSetup: { args: Record<string, never>; result: EarsSetupState }
  conversation: {
    args: { action: 'start'; jobId: string; speakers: -1 | 2 | 3 | 4; model: 'moonshine-medium' | 'parakeet-v3'; bytes: number }
      | { action: 'chunk'; jobId: string; offset: number; pcm: string }
      | { action: 'attach'; jobId: string; labels: string[] }
      | { action: 'status' | 'cancel'; jobId: string }
    result: { phase: 'upload' | 'running' | 'done' | 'error' | 'missing'; offset?: number; text?: string; error?: string; file?: string
      turns?: Array<{ speaker: number; start: number; text: string; unsure?: boolean }> }
  }
  listLive: { args: Record<string, never>; result: Array<EngineLiveRegistryEntry & { sessionId: string }> }
  spawnAgent: { args: SpawnAgentArgs; result: EngineAgentSnapshot }
  /** Any model (Hermes builder): a key kept on this machine, set from his page only, never read back (an empty key removes it). */
  setModelKey: { args: { keyName: string; key: string; baseUrl: string }; result: { name: string; set: boolean; keys: Array<{ name: string; set: boolean; baseUrl?: string }> } }
  modelKeys: { args: Record<string, never>; result: { keys: Array<{ name: string; set: boolean; baseUrl?: string }> } }
  /** The models an address offers (the engine asks it: the page never calls a foreign address), or a plain error. */
  listModels: { args: { baseUrl: string; keyName?: string }; result: { models: string[] } }
  /** source, mission: only for a Mindcraft note the page hands over itself (mindcraft-deliver.ts). */
  send: { args: { agentId: string; text: string; priority?: 'now' | 'later'; images?: EngineSendPicture[]; source?: 'Mindcraft'; mission?: string }; result: { uuid: string; midTurn: boolean } }
  interrupt: { args: { agentId: string; cancelQueued?: boolean }; result: { ok: boolean; data?: unknown; error?: string } }
  setModel: { args: { agentId: string; model: string }; result: { ok: boolean; data?: { model?: string }; error?: string } }
  setPermissionMode: { args: { agentId: string; mode: string; restart?: boolean }; result: { ok: boolean; error?: string; needsRestart?: boolean; data?: { permissionMode: string; applied: string; restarted: boolean } } }
  /** Same agent, fresh session on another runtime (runtime.mjs / index.js changeRuntime). Between turns, from his page. A move to pi carries the endpoint a summon would. */
  changeRuntime: { args: { agentId: string; runtime: string; model?: string; endpoint?: AnyModelEndpoint; /** his pick, from the target's own modes, when the agent's mode has no equivalent there */ mode?: string; /** keep the move for the agent's next pause when it is working */ book?: boolean; /** what the menu's line said it does there: a move that would land otherwise is not made */ promised?: string }; result: { ok: boolean; booked?: boolean; from?: string; to?: string; oldSession?: string | null; error?: string } }
  /** What a move to each app does now, by the function that makes the move; moves nothing. */
  moveOffers: { args: { agentId: string }; result: { ok: boolean; data: { strict: boolean; offers: Record<string, { mode?: string | null; lands?: string; words?: string; refused?: string; pick?: boolean; choices: Array<{ mode: string; lands: string; words: string }> }> } } }
  /** Takes a booked runtime move back. */
  cancelRuntimeMove: { args: { agentId: string }; result: { ok: boolean } }
  /** effort: a level, or null / 'default' for the CLI default. Live, no restart and no turn. */
  /** A video to watch: 'later' (home for three hours) and 'watched' (it walks home); the owner's page only. */
  /** One agent per video: a build agent leaves (its session goes to its show agent's pastBuilds); a past build reopens read-only. */
  dismissBuild: { args: { agentId: string }; result: { ok: boolean; error?: string } }
  /** One agent per video (Citizens): a build agent of its own beside its show agent (id or name), named title, with this prompt. */
  buildAgent: { args: { agentId: string; title: string; prompt: string; job: string }; result: { agentId: string; name: string; buildFor: string } }
  /** Fresh isolated Claude builder in a clean git-archive copy of the Oasis repo (Hacker rules 1-4). */
  runOnlineMission: { args: { num: number; title: string; notes: string; author: string; confirmedPrompt: string }; result: { agentId: string; name: string; cwd: string; commit: string } }
  /** Its 'While building' list (build.js): from his page it applies at once; from anyone else it waits for his YES ({pending: true}). */
  setBuildProfile: { args: { agentId: string; profile: Record<string, unknown> | null }; result: unknown }
  /** His Yes or No to a request standing on an agent (EngineOwnerAsk); his page's socket only. */
  answerAsk: { args: { askId: string; yes: boolean }; result: { yes: boolean } }
  /** A sent .html opens in his default browser from where it is (files.js sentPageOpener); his page only. */
  openSentPage: { args: { fileId: string }; result: { ok: boolean; path?: string } }
  /** Opens an http(s) address in the default system browser; the owner's page only. */
  openExternalUrl: { args: { url: string }; result: { ok: boolean; url?: string } }
  /** His log, newest first (Citizens' owner-log.js, 51171984): entries {id, at, kind, agentId, agentName, text, ref}. */
  ownerLog: { args: { limit?: number; since?: number }; result: unknown[] }
  openBuild: { args: { agentId: string; sessionId: string }; result: { ok?: boolean; agentId?: string; id?: string; observerId?: string; error?: string } }
  /** The owner's page only: unlock (locked false), and allowed-only off (on false). */
  setLocked: { args: { agentId: string; locked: boolean }; result: { ok: boolean; error?: string } }
  setAllowedOnly: { args: { agentId: string; on: boolean }; result: { ok: boolean; error?: string } }
  watchLater: { args: { agentId: string; videoId: string; minutes?: number }; result: { ok: boolean; error?: string } }
  watchSeen: { args: { agentId: string; videoId: string }; result: { ok: boolean; error?: string } }
  /** Send home (Citizens' 4cb93649): the record goes 'dismissed'; its file is never offered again. */
  watchDismiss: { args: { agentId: string; videoId: string }; result: { ok: boolean; error?: string } }
  /** He let a follower go (switch off, panel closed; Citizens 6 Dec): it goes home, its video closed, never back for it. */
  watchRelease: { args: { agentId?: string; videoId?: string }; result: { released?: string[]; ok?: boolean; error?: string } }
  /** Whether it comes to him by its role (null: back to the engine's default). */
  setComes: { args: { agentId: string; on: boolean | null }; result: { ok?: boolean; error?: string } }
  setEffort: { args: { agentId: string; effort: string | null }; result: { ok: boolean; data?: { effort: string | null; resolvedEffort?: string | null }; error?: string } }
  /** Per-agent context window (Claude --autocompact, Codex CODEX_CONFIG, Grok _meta.contextWindow). */
  setContextWindow: { args: { agentId: string; tokens: number | 'auto' | null }; result: { ok: boolean; data?: { contextWindow?: number | 'auto' | null; resolvedContextWindow?: number | null; applied?: string }; error?: string } }
  /** Eyes on or off for an owned agent; kept in the roster. */
  setEyes: { args: { agentId: string; on: boolean }; result: { ok: boolean; data?: { eyes: boolean } } }
  /** Claude in Chrome on or off: the agent's process restarts with the same session (now, after the turn, or at its next start). */
  setChrome: { args: { agentId: string; chrome: boolean }; result: { ok: boolean; data?: { chrome: boolean; applied: string } } }
  /** Voice on or off for an owned agent (a spoken line at the end of each reply); kept in the roster, applies to the next message. */
  setSpeak: { args: { agentId: string; on: boolean }; result: { ok: boolean; data?: { speak: boolean } } }
  /** This page can stage the Council (walk and speak the agents on request); the last page to say so does it. */
  canStage: { args: { on: boolean }; result: { ok: boolean } }
  /** The answer to a stage.request. */
  stageResult: { args: { requestId: string; ok: boolean; data?: unknown; error?: string }; result: { ok: boolean } }
  /** This installed Oasis tab can handle online travel requests bound to the owner's conversation. */
  canOnlineTravel: { args: { on: boolean; tabId?: string }; result: { ok: boolean; tabId?: string | null } }
  /** Bound answer to an onlineTravel.request (strictly sanitized outcomes + own-world labels only). */
  onlineTravelResult: {
    args: {
      requestId: string
      agentId: string
      tabId?: string
      ok: boolean
      outcome: string
      world?: { id: string; name: string; visibility: 'private' | 'unlisted' | 'public'; createdAt: number }
      candidates?: Array<{ id: string; name: string; visibility: 'private' | 'unlisted' | 'public'; createdAt: number }>
      visitEpoch?: number
      brought?: { arrived: string[]; stayedHome: string[] }
    }
    result: { ok: boolean; late?: boolean }
  }
  /** A recorded voice message (base64 audio): kept, transcribed by ElevenLabs Scribe, the transcript sent to the agent. */
  rename: { args: { agentId: string; name: string }; result: EngineAgentSnapshot }
  readFile: { args: { fileId: string }; result: { name: string; text: string; mtimeMs: number; size: number } }
  writeFile: { args: { fileId: string; text: string; expectedMtimeMs: number | null; force?: boolean }; result: { name: string; mtimeMs: number; size: number } }
  voiceMessage: { args: { agentId: string; audio: string; mime: string; durationMs?: number; priority?: 'now' | 'later'; transcriber?: 'elevenlabs' | 'local' }; result: { ok: boolean; data?: { transcript: string; fileId: string; uuid?: string }; error?: string } }
  /** A voice note for a mission's answer box: kept and transcribed, the words given back (no agent gets it). */
  voiceNote: { args: { audio: string; mime: string; durationMs?: number; transcriber?: 'elevenlabs' | 'local'; localModel?: string; label?: string; mic?: { label: string; sampleRate: number | null; channelCount: number | null; processed: boolean } }; result: { ok: boolean; data?: { transcript: string; fileId: string }; error?: string } }
  keepVoiceTyping: { args: { agentId: string; audio: string; mime: string; text: string; durationMs?: number }; result: { file: string } }
  /** What is kept of his voice (scribe.js voiceKeptStats): recordings, bytes and length per kind and in all. */
  voiceKeptStats: { args: Record<string, never>; result: VoiceKeptStats }
  openVoiceFolder: { args: Record<string, never>; result: { ok: boolean; dir?: string; error?: string } }
  /** This page can take eyes pictures (once per connection). */
  canSee: { args: { on: boolean }; result: { ok: boolean } }
  /** The answer to a view.request: the pictures, or none when this page has no view of that agent. */
  viewFrames: { args: { requestId: string; pictures?: Array<{ data: string; mediaType: string; label?: string }> }; result: { ok: boolean } }
  /** What this page knows about agents (their body, voice, world and place), for their cards (engine character.js). */
  presence: { args: { agents: EnginePresence[] }; result: { ok: boolean; data?: { agents: number } } }
  /** An agent's card: who it is. */
  getCharacter: { args: { agentId: string }; result: { ok: boolean; data: EngineCharacter } }
  /** The owner's (or the agent's) own words on the card. */
  setCharacter: { args: { agentId: string; role?: string; who?: string }; result: { ok: boolean; data: EngineCharacter } }
  /** Claude accounts (engine accounts.js). */
  listAccounts: { args: Record<string, never>; result: { ok: boolean; data: EngineAccountsView } }
  setDefaultAccount: { args: { account: string }; result: { ok: boolean; data: EngineAccountsView } }
  setAccount: { args: { agentId: string; account: string | null }; result: { ok: boolean; data: { agentId: string; accountPin: string | null } } }
  /** Schedules (engine schedule.js). */
  setSchedule: { args: { agentId: string; every?: EngineScheduleEvery; at?: string; day?: number; prompt?: string }; result: { ok: boolean; data: EngineScheduleView } }
  addAppointment: { args: { agentId: string; at: string | number; repeat?: 'daily' | 'weekly'; note?: string; prompt?: string; by?: string }; result: { ok: boolean; data: EngineScheduleView & { appointment: EngineAppointment } } }
  removeAppointment: { args: { agentId: string; appointmentId: string }; result: { ok: boolean; data: EngineScheduleView } }
  wakeNow: { args: { agentId: string; by?: string }; result: { ok: boolean; data: EngineScheduleView & { result: string } } }
  listSchedules: { args: Record<string, never>; result: { ok: boolean; data: { settings: EngineScheduleSettings; defaultPrompt: string; now: number; agents: EngineScheduleView[] } } }
  scheduleSettings: { args: { quiet?: EngineScheduleSettings['quiet']; dailyCap?: number }; result: { ok: boolean; data: { settings: EngineScheduleSettings; defaultPrompt: string } } }
  /** Strict permissions (engine index.js): off by default; on, widenings take the owner's YES. */
  moveSummary: { args: { on?: boolean }; result: { ok: boolean; data: { on: boolean; envOff?: boolean } } }
  strictPermissions: { args: { on?: boolean }; result: { ok: boolean; data: { on: boolean; pending?: boolean; via?: string } } }
  /** "Claude may reach my Brave (the wallets' browser)" (engine brave-link.js): read by anyone, flipped only from his page. */
  braveLink: { args: { on?: boolean; again?: boolean }; result: { ok: boolean; data: { on: boolean; restored?: boolean } } }
  /** What pays for Claude agents (engine api-key.js): read by anyone (whether a key is there, never the key); chosen only on his page. */
  claudePays: { args: { choice?: ClaudePaysChoice; retryAgentId?: string }; result: { ok: boolean; data: ClaudePaysView & { retried?: boolean } } }
  /**
   * When a plan runs out (engine plan-move.js), agents with work waiting carry on in another app and go back after the
   * refill. 'most': the app with the most usage left; 'app': the chosen one, on `model` (null: its own default); 'wait':
   * nobody moves. Read by anyone; changed only on his page. Changing `app` without `model` clears the model.
   */
  planMove: { args: { mode?: PlanMoveMode; app?: PlanMoveApp; model?: string | null }; result: { ok: boolean; data: PlanMoveView } }
  /** What a summon with runtime 'default' starts. Read by anyone; changed only on his page. */
  newAgentDefault: { args: { runtime?: NewAgentRuntime; model?: string | null }; result: { ok: boolean; data: NewAgentDefaultView } }
  /** The answer to an eyes.request: the picture, or no data when this page has no view of that agent. */
  eyesFrame: { args: { requestId: string; data?: string; mediaType?: string }; result: { ok: boolean } }
  respond: { args: RespondArgs; result: { ok: boolean } }
  contextUsage: { args: { agentId: string }; result: unknown }
  kill: { args: { agentId: string; keep?: boolean }; result: { ok: boolean } }
  restart: { args: { agentId: string }; result: EngineAgentSnapshot }
  observe: { args: { sessionPath: string; name?: string }; result: EngineAgentSnapshot }
  unobserve: { args: { agentId: string }; result: { ok: boolean } }
  history: { args: { agentId: string }; result: EngineEvent[] }
  /** The session's past before a transcript offset (or before tool use `anchor`), read from its transcript. */
  olderHistory: {
    args: { agentId: string; before?: number | null; anchor?: string | null; minEvents?: number; maxBytes?: number }
    result: { events: EngineEvent[]; from: number; done: boolean }
  }
}

export type EngineCommandName = keyof EngineCommandMap

/** Kept recordings of one kind (voice typing, voice messages), or all of them. */
export interface VoiceKeptCount { count: number; bytes: number; ms: number }
export interface VoiceKeptStats { dir: string; total: VoiceKeptCount; typing: VoiceKeptCount; messages: VoiceKeptCount }
