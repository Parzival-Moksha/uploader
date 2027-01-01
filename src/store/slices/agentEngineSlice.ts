// ░▒▓ AGENT ENGINE SLICE — Claude Code agents from packages/oasis-agent-engine ▓▒░
//
// One pure reducer folds the engine's WebSocket messages (hello / agents / event, schema v1)
// into per-agent state: status, todos, subagents, pending decisions, usage, context and a
// bounded log of UI-ready entries. Side effects (socket, input manager, camera) live outside:
// src/lib/agent-engine-client.ts and src/components/village/.

import type {
  EngineAgentBuild,
  EngineAgentBuildItem,
  EngineBuildingInfo,
  EnginePastBuild,
  EngineAccountsView,
  EngineNetworkView,
  EngineOwnerAsk,
  EngineServicesView,
  EngineAppointment,
  EngineSchedule,
  EngineAgentKind,
  EngineAgentSnapshot,
  EngineAttachment,
  EngineAgentStatus,
  EngineContextUsage,
  EngineEvent,
  EngineModelInfo,
  EnginePermissionRequest,
  EngineRateLimit,
  EngineRuntime,
  EngineServerInfo,
  EngineSessionMeta,
  EngineTodo,
  EngineTurnUsage,
  KnownEngineEvent,
} from '../../lib/agent-engine-types'
import { ENGINE_RUNTIMES, isAcpRuntime } from '../../lib/agent-engine-types'
import type { MazedResident } from '../../lib/village/mazed-residents'
import { guideHello } from '../../lib/village/guide'
import { isOasisNoteOnly } from '../../lib/village/oasis-notes'
import { withoutRawData } from '../../lib/village/raw-data'
import { mergeRunningSubagents } from '../../lib/village/running-subagents'
import { isOwnerTurn } from '../../lib/village/village-talk'
import { cleanWatch, type WatchRecord } from '../../lib/village/watch-video'

export const AGENT_LOG_LIMIT = 300
/** Once the owner scrolled back for older history, the log may grow this far before the oldest goes again. */
export const AGENT_LOG_HISTORY_LIMIT = 6000
export const AGENT_SUBAGENT_LIMIT = 24
/** An observer replays the transcript tail when it attaches; turns ending in that burst are old news. */
export const OBSERVER_REPLAY_GRACE_MS = 4000

/** Tools shown as todo / subagent panels instead of tool cards. */
const TODO_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet'])
const SUBAGENT_TOOLS = new Set(['Agent', 'Task'])

// ─── state ──────────────────────────────────────────────────────────────────

export type EngineConnectionStatus = 'disabled' | 'connecting' | 'open' | 'offline'

export interface EngineConnectionState {
  status: EngineConnectionStatus
  error: string | null
  /** Consecutive failed connection attempts (0 once connected). */
  attempts: number
  nextRetryAt: number | null
  connectedAt: number | null
  server: EngineServerInfo | null
}

interface LogBase {
  key: string
  ts: number
  /** Its place in the event stream (EngineAgentState.order): which of two came first when their times are the same. */
  order?: number
  history?: boolean
  /** Byte offset of the transcript line it came from, when known: older history loads from before the oldest. */
  at?: number
}

export type AgentLogEntry =
  | (LogBase & { type: 'session'; model: string | null; permissionMode: string | null; observed: boolean })
  | (LogBase & {
      type: 'user'
      text: string
      state: 'waiting' | 'sent' | 'queued' | 'folded' | 'taken' | 'seen'
      /** Held back by the engine until fuel, the internet or the restart he asked for is back (state 'waiting'). */
      waits?: { why: string; until: number | null }
      midTurn?: boolean
      /** When a turn took it in (state 'taken' or 'folded'): which turn it belongs to, wherever its row stands. */
      takenAt?: number
      /** The take's place in the event stream (as `order`). */
      takenOrder?: number
      /** Folded into a turn that had started by itself (a background job finished): that turn is not this sender's. */
      intoOwnTurn?: boolean
      /** It left the queue unread (cancelled, or dropped by a stop). */
      dropped?: boolean
      priority?: string
      /** A voice message: its recording (play widget); `text` is the transcript. */
      voice?: { fileId: string; mime?: string; durationMs?: number }
      /** Pictures pasted or dropped with the message. */
      images?: Array<{ fileId: string; name?: string; mediaType?: string }>
      /** A wake-up from the agent's schedule, not the owner: what woke it ("hourly wake-up"). */
      scheduled?: string
      /** The engine's own carry-on note (engine resume.js / accounts.js), not the owner's words. */
      engineNote?: boolean
      /** Who it came from, as the engine says it (engine origin.js): "the owner, in the Oasis", "Hustler (an agent of this village)", "Anorak", "an unverified sender". */
      origin?: string
      /** Who it came from, structured (Citizens, 3 Dec): owner | agent | sender | schedule | resume | unverified. */
      from?: { kind: string; name?: string | null; via?: string | null }
    })
  | (LogBase & { type: 'text'; text: string; parentToolUseId: string | null; fileLinks?: Record<string, EngineAttachment> })
  | (LogBase & {
      type: 'tool'
      toolUseId: string | null
      name: string
      summary: string
      status: 'running' | 'done' | 'error'
      /** The tool's input, clipped by the engine (shown when the card is expanded). */
      input?: Record<string, unknown>
      output?: string
      /** SendUserFile: the files it delivered (shown as a picture card). */
      attachments?: EngineAttachment[]
      parentToolUseId: string | null
    })
  | (LogBase & {
      type: 'subagent'
      toolUseId: string | null
      description: string
      subagentType: string | null
      status: string
      summary?: string
      lastToolName?: string
    })
  | (LogBase & EnginePermissionRequest & { type: 'decision'; resolved: string | null })
  | (LogBase & {
      type: 'turn'
      outcome: string
      reason: string | null
      isError: boolean
      costUsd: number | null
      durationMs: number | null
      numTurns: number | null
      contextTokens: number | null
      contextWindow: number | null
      model: string | null
      /** The tokens it wrote in this turn (the engine's usage.output). */
      outputTokens?: number | null
      /** Who started the turn, and whether it was for him (Citizens' c9b30e6e: turn.end from / forOwner / mixed). */
      from?: { kind: string; name?: string | null; via?: string | null }
      forOwner?: boolean
      mixed?: boolean
      /** No message started it: a background job finished. It keeps that, whoever's message folds in (Anorak, 9 Dec). */
      startedItself?: boolean
      /** The one line an agent wrote for him in a turn another agent started (Citizens' 350cb8bc). */
      forOwnerLine?: string
      result?: string
      observed?: boolean
    })
  | (LogBase & { type: 'notice'; level: 'info' | 'warn' | 'error'; text: string; /** 'use-api-key': an expired login beside an unused key; the thread offers his one press (engine api-key.js). */ action?: 'use-api-key'; agentId?: string; /** 'runtime-move': the line between two stretches of one thread (engine stretches.js). */ subtype?: string; /** The engine's own words behind a plain sentence: shown on a click. */ details?: string })

export type AgentLogEntryType = AgentLogEntry['type']

export interface EngineSubagentState {
  key: string
  toolUseId: string | null
  taskId: string | null
  description: string
  subagentType: string | null
  status: string
  lastToolName?: string
  summary?: string
  startedAt: number
  endedAt?: number
}

export interface EngineDecisionState extends EnginePermissionRequest {
  requestId: string
  receivedAt: number
}

export interface EngineTurnSummary {
  ts: number
  outcome: string
  reason: string | null
  isError: boolean
  costUsd: number | null
  totalCostUsd: number | null
  durationMs: number | null
  numTurns: number | null
  usage: EngineTurnUsage | null
  contextTokens: number | null
  contextWindow: number | null
  model: string | null
  result?: string
  /** The turn was his or its reply marked for him (turn.end from/forOwner); undefined when the engine does not say. */
  forOwner?: boolean
}

export interface EngineAgentUsage {
  /** Sum of per-turn `costUsd` seen live in this browser session. */
  sessionCostUsd: number
  /** Process total reported by the CLI (`total_cost_usd`). */
  totalCostUsd: number | null
  turns: number
  lastTurn: EngineTurnUsage | null
}

export interface EngineLiveText {
  messageId: string | null
  text: string
}

export interface EngineAgentState {
  id: string
  kind: EngineAgentKind
  /** Owned = the Oasis drives this Claude Code process. Everything else is read-only. */
  owned: boolean
  readOnly: boolean
  /** Watched, but its session runs the Oasis plugin's mod: you can talk to it (send goes through the bridge). */
  bridged: boolean
  name: string
  title: string | null
  cwd: string | null
  sessionId: string | null
  /** Who it is across threads (engine newThread): the session it was first known by; else its session. */
  identity: string | null
  sessionPath: string | null
  model: string | null
  resolvedModel: string | null
  permissionMode: string | null
  effectivePermissionMode: string | null
  /** What the panel says when "it asks" would not be true (an engine older than it sends none). */
  asksNote: string | null
  effort: string | null
  /** The effort the process runs with (the CLI default when `effort` is null). */
  resolvedEffort: string | null
  /** Configured per-agent context window (Claude --autocompact, Codex CODEX_CONFIG, Grok _meta.contextWindow). */
  contextWindow: number | 'auto' | null
  /** Last context window size reported back by the app itself (tokens). */
  resolvedContextWindow: number | null
  /** True while a context size change waits for the current turn to end. */
  contextWindowPending: boolean
  /** Queued context window waiting to apply after the current turn ('default' = queued reset to model default). */
  pendingContextWindow: number | 'auto' | 'default' | null
  /** Eyes: each message you send carries a picture from this agent's avatar. null = the engine is older than eyes. */
  eyes: boolean | null
  /** Claude in Chrome on (engine chrome.js). null = the engine is older than the switch. */
  chrome: boolean | null
  /** What runs it: a Claude Code session or a Hermes agent (engine hermes.js); 'claude' for engines older than runtimes. */
  runtime: EngineRuntime
  /** An ACP agent's own permission modes, as it said at its start (null: none known, e.g. Claude). */
  modes: string[] | null
  /** A Hermes on another machine: the ssh host it is reached on. */
  remoteHost: string | null
  /** Voice: its avatar says the <spoken> line of each reply out loud. null = the engine is older than the switch. */
  speak: boolean | null
  /** The voice it picked for itself (engine roster); the owner's pick in its settings menu wins over it. */
  voiceChoice: string | null
  /** When its last turn ended (engine snapshot): after a reload, unseen if after your last look (village-seen.ts). */
  lastOutcomeAt: number | null
  /** The engine restarted mid-turn and told it to carry on: set while that turn runs (its sign says "resumed"). */
  resumedAt: number | null
  /** The Claude account its process runs on, its pin, and whether it waits for an account to come back. */
  account: { id: string; label: string } | null
  accountPin: string | null
  parked: NonNullable<EngineAgentSnapshot['parked']> | null
  /** A foreman's build, shown on it (its sign reads "building", its panel a read-only Build tab). */
  build: EngineAgentBuild | null
  /** A hidden observer of a foreman's build: the foreman's id. Kept for the Build tab, never in the order. */
  buildOf: string | null
  /** Every build it runs (and ended ones for a minute): small figures behind it, each with its own read-only view. */
  builds: EngineAgentBuildItem[]
  /** One agent per video: the show agent this build agent builds for, its build, and a show agent's past builds. */
  buildFor: string | null
  building: EngineBuildingInfo | null
  pastBuilds: EnginePastBuild[]
  /** Its video waiting for the owner (watch-video.ts): its sign says WATCH, and it follows him while chosen. */
  watch: WatchRecord | null
  /** It comes to him by its role (engine snapshot 'comes'); null on an engine without the field (come-standing.ts). */
  comes: boolean | null
  /** Locked by the owner: its settings say so in one word, and only his page changes them or unlocks it. */
  locked: boolean
  /** It could not be built at the engine's start; statusReason says why. */
  unbuilt: boolean
  /** Only its allowed list: anything else refused with one line, no card. */
  allowedOnly: boolean
  /** Its build profile ('While building: these tools') and the build in its body now (engine build.js). */
  buildProfile: { model: string | null; allow: string[] } | null
  buildBody: { title: string; startedAt: number; by: string | null; model: string | null } | null
  /** It waits for the internet (engine network.js), since then. */
  offline: { since: number } | null
  /** Requests standing on it that only his Yes or No answers (engine confirm.js asks). It works on meanwhile. */
  asks: EngineOwnerAsk[]
  /** A runtime move booked while it worked: it moves at its next pause (engine booked-move.js). */
  runtimeMovingTo?: string | null
  bookedMove: { runtime: string; model?: string; mode?: string; promised?: string; asker?: 'person' | 'other'; waitingForHelper?: boolean; at: number } | null
  beforeStanding?: { mode: string | null } | null
  /** When it wakes up on its own (engine schedule.js). undefined fields stay null on engines older than schedules. */
  schedule: EngineSchedule | null
  appointments: EngineAppointment[]
  nextWake: { at: number; label: string } | null
  wakesToday: number
  /** The running turn was started by its schedule. */
  scheduledRun: boolean
  status: EngineAgentStatus
  statusReason: string | null
  statusSince: number
  /** Since when its running turn counts, null when none runs (useLiveWork adds it to the book). */
  turnSince: number | null
  alive: boolean
  pendingUser: number
  /** Messages kept after Stop while the app was opening (hermes.js stopHeld). */
  heldWaiting: number
  models: EngineModelInfo[] | null
  todos: EngineTodo[]
  todoSource: string | null
  subagents: EngineSubagentState[]
  /** Open can_use_tool requests (permission / question / plan), oldest first. */
  decisions: EngineDecisionState[]
  pendingDecision: EngineDecisionState | null
  usage: EngineAgentUsage
  context: EngineContextUsage | null
  lastTurn: EngineTurnSummary | null
  log: AgentLogEntry[]
  live: EngineLiveText | null
  /** Finished (or failed) while the owner was not looking at it. */
  unseen: boolean
  attentionSince: number | null
  /** Its open carbon missions (docs/questions files with its name in `by:`, state open): decisions it waits on. */
  openMissions: number
  firstSeenAt: number
  lastEventAt: number
  /** Per-agent counter for unique log keys (keeps the reducer deterministic). */
  seq: number
  /** Events folded so far: the stream order its log entries carry. */
  order: number
  /** Metadata came from an engine snapshot (not only from events). */
  hydrated: boolean
  /** Transcript offset the loaded older history starts at (null: none loaded yet). */
  historyFrom: number | null
  /** The thread reaches back to the session's first line. */
  historyStart: boolean
  /** Counts this agent's threads on the page (a 'thread' event begins the next): an older page asked for under another one is not this thread's. */
  threadSeq: number
}

export interface EngineSessionsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  items: EngineSessionMeta[]
  error: string | null
  loadedAt: number | null
}

export interface AgentEngineState {
  connection: EngineConnectionState
  agents: Record<string, EngineAgentState>
  /** Stable order of appearance; drives desk slots. */
  order: string[]
  /** Agents removed by the engine (late events for them are dropped). */
  removed: Record<string, number>
  focusedAgentId: string | null
  nearbyAgentId: string | null
  pickerOpen: boolean
  rateLimit: EngineRateLimit | null
  sessions: EngineSessionsState
  /** Decisions answered from this page and not yet resolved by the engine (requestId -> sent at). */
  inflightDecisions: Record<string, number>
  /** A subagent whose work the open panel shows alone (its mini avatar was clicked); `key` is its key in `subagents`. */
  focusedSubagent: { agentId: string; key: string } | null
  /** Mazed characters this page keeps (no engine process). Merged into `agents` after every engine snapshot. */
  mazedResidents: MazedResident[]
}

export type AgentEngineAction =
  | {
      type: 'connection'
      status: EngineConnectionStatus
      error?: string | null
      attempts?: number
      nextRetryAt?: number | null
      at?: number
    }
  | {
      type: 'hello'
      agents: EngineAgentSnapshot[]
      backlog?: Record<string, EngineEvent[]>
      server?: EngineServerInfo
      at: number
    }
  | { type: 'agents'; agents: EngineAgentSnapshot[]; at: number }
  /** The Claude accounts changed (engine accounts.js): kept with the server info, for the HUD and Settings. */
  | { type: 'accounts'; accounts: EngineAccountsView }
  /** The internet line (engine network.js): kept with the server info, for the HUD and the agents' banners. */
  | { type: 'network'; network: EngineNetworkView }
  /** The Oasis services (the supervisor's status, relayed by the engine). */
  | { type: 'services'; view: EngineServicesView | null }
  /** Recent PC sleep / hibernation spans detected by the engine's clock-jump detector. */
  | { type: 'sleeps'; sleeps: Array<{ from: number; to: number }> }
  | { type: 'event'; event: EngineEvent }
  | { type: 'focus'; agentId: string | null }
  /** After a reload: these agents finished while you weren't looking (village-seen.ts). */
  | { type: 'unseen/restore'; agentIds: string[]; at: number }
  /** Open carbon missions per agent id (agents missing from the map have none). */
  | { type: 'missions/set'; counts: Record<string, number>; at: number }
  | { type: 'nearby'; agentId: string | null }
  | { type: 'picker'; open: boolean }
  | { type: 'sessions/loading' }
  | { type: 'sessions/loaded'; items: EngineSessionMeta[]; at: number }
  | { type: 'sessions/error'; error: string }
  | { type: 'decision/pending'; requestId: string; pending: boolean; at?: number }
  /** Show one subagent's work in its parent's panel (agentId and key set), or the whole thread again (null). */
  | { type: 'subagent/focus'; agentId: string | null; key?: string | null }
  /** Older history the owner scrolled back for (olderHistory): prepended to the agent's log. */
  | { type: 'history/older'; agentId: string; events: EngineEvent[]; from: number; done: boolean; anchor?: string | null }
  /** Replace the page's Mazed residents and rebuild their rows in `agents`. */
  | { type: 'mazed/sync'; residents: MazedResident[] }
  | { type: 'reset' }

export function createInitialAgentEngineState(): AgentEngineState {
  return {
    connection: { status: 'disabled', error: null, attempts: 0, nextRetryAt: null, connectedAt: null, server: null },
    agents: {},
    order: [],
    removed: {},
    focusedAgentId: null,
    nearbyAgentId: null,
    pickerOpen: false,
    rateLimit: null,
    sessions: { status: 'idle', items: [], error: null, loadedAt: null },
    inflightDecisions: {},
    focusedSubagent: null,
    mazedResidents: [],
  }
}

// ─── helpers ────────────────────────────────────────────────────────────────

function kindFromAgentId(agentId: string): EngineAgentKind {
  if (agentId.startsWith('obs-')) return 'observer'
  if (agentId.startsWith('hook-')) return 'hook'
  return 'owned'
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function toDecision(request: EnginePermissionRequest, receivedAt: number): EngineDecisionState | null {
  if (!request.requestId || request.readOnly) return null
  // The engine's asked-at time when it sent one: a reload doesn't restart how long it has waited.
  return { ...request, requestId: request.requestId, receivedAt: num(request.askedAt) ?? receivedAt }
}

/**
 * Thread generations never repeat, across every agent and every rebuild of one (a hello after a reconnect, an agent
 * removed and added again): a page request holding an old number can never match a new thread's. Process-wide counter.
 */
let threadSeqCounter = 0
const nextThreadSeq = () => ++threadSeqCounter

export function createAgentState(
  id: string,
  at: number,
  snapshot?: EngineAgentSnapshot | null,
): EngineAgentState {
  const kind = snapshot?.kind || kindFromAgentId(id)
  const base: EngineAgentState = {
    id,
    kind,
    owned: kind === 'owned',
    readOnly: kind !== 'owned',
    bridged: false,
    name: id,
    title: null,
    cwd: null,
    sessionId: null,
    identity: null,
    sessionPath: null,
    model: null,
    resolvedModel: null,
    permissionMode: null,
    effectivePermissionMode: null,
    asksNote: null,
    effort: null,
    resolvedEffort: null,
    contextWindow: null,
    resolvedContextWindow: null,
    contextWindowPending: false,
    pendingContextWindow: null,
    eyes: null,
    chrome: null,
    runtime: 'claude',
    modes: null,
    remoteHost: null,
    speak: null,
    voiceChoice: null,
    lastOutcomeAt: null,
    resumedAt: null,
    account: null,
    accountPin: null,
    parked: null,
    build: null,
    buildOf: null,
    builds: [],
    buildFor: null,
    building: null,
    pastBuilds: [],
    watch: null,
    comes: null,
    locked: false,
    unbuilt: false,
    allowedOnly: false,
    buildProfile: null,
    buildBody: null,
    offline: null,
    asks: [],
    bookedMove: null,
    schedule: null,
    appointments: [],
    nextWake: null,
    wakesToday: 0,
    scheduledRun: false,
    status: 'idle',
    statusReason: null,
    statusSince: at,
    turnSince: null,
    alive: kind !== 'owned',
    pendingUser: 0,
    heldWaiting: 0,
    models: null,
    todos: [],
    todoSource: null,
    subagents: [],
    decisions: [],
    pendingDecision: null,
    usage: { sessionCostUsd: 0, totalCostUsd: null, turns: 0, lastTurn: null },
    context: null,
    lastTurn: null,
    log: [],
    live: null,
    unseen: false,
    attentionSince: null,
    openMissions: 0,
    firstSeenAt: at,
    lastEventAt: at,
    seq: 0,
    order: 0,
    hydrated: false,
    historyFrom: null,
    historyStart: false,
    threadSeq: nextThreadSeq(),
  }
  return snapshot ? applySnapshot(base, snapshot, at) : base
}

/** The engine's requests for his Yes or No, only the shape his page shows. */
function cleanAsks(raw: unknown): EngineOwnerAsk[] {
  if (!Array.isArray(raw)) return []
  return raw.filter(a => a && typeof a.id === 'string' && typeof a.what === 'string')
    .map(a => ({ id: a.id, what: a.what, lines: Array.isArray(a.lines) ? a.lines.filter((l: unknown): l is string => typeof l === 'string') : [], ...(Number.isInteger(a.first) && a.first >= 0 ? { first: a.first } : {}), at: Number(a.at) || 0 }))
}

/** Merge engine snapshot metadata into an agent. The snapshot is authoritative for status and decisions. */
/** A build as the page keeps it: a known state, short texts; anything else is none. */
export function cleanBuild(build: unknown): EngineAgentBuild | null {
  if (!build || typeof build !== 'object') return null
  const b = build as Record<string, unknown>
  if (b.state !== 'building' && b.state !== 'done' && b.state !== 'failed') return null
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null)
  return { state: b.state, title: text(b.title), step: text(b.step), since: typeof b.since === 'number' ? b.since : null, observerId: text(b.observerId) }
}

/** Who started a turn and whether it was for him, from its end (Citizens' c9b30e6e, 350cb8bc). */
function turnEndFields(event: unknown): { from?: { kind: string; name?: string | null; via?: string | null }; forOwner?: boolean; mixed?: boolean; startedItself?: boolean; forOwnerLine?: string } {
  const e = (event || {}) as { from?: unknown; forOwner?: unknown; mixed?: unknown; startedItself?: unknown; forOwnerLine?: unknown }
  const from = cleanFrom(e.from)
  const line = typeof e.forOwnerLine === 'string' ? e.forOwnerLine.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
  return { ...(from ? { from } : {}), ...(typeof e.forOwner === 'boolean' ? { forOwner: e.forOwner } : {}), ...(e.mixed === true ? { mixed: true } : {}), ...(e.startedItself === true ? { startedItself: true } : {}), ...(line ? { forOwnerLine: line } : {}) }
}

/** Was this turn his (he started it, or its reply was marked for him)? Nothing when the engine does not say. */
function turnForOwner(event: unknown): { forOwner?: boolean } {
  const f = turnEndFields(event)
  if (f.forOwner === true || f.from?.kind === 'owner') return { forOwner: true }
  if (f.forOwner === false || f.from) return { forOwner: false }
  return {}
}

/** A build agent's build as the page keeps it, or null. */
export function cleanBuilding(value: unknown): EngineBuildingInfo | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)
  const state = v.state === 'building' || v.state === 'built' || v.state === 'failed' ? v.state : null
  const text = (x: unknown, n: number) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, n) : null)
  return { title: text(v.title, 120), startedAt: num(v.startedAt), endedAt: num(v.endedAt), model: text(v.model, 60), state, line: text(v.line, 200), by: text(v.by, 60) }
}

/** A show agent's past builds, newest last, at most 20. */
export function cleanPastBuilds(value: unknown): EnginePastBuild[] {
  if (!Array.isArray(value)) return []
  return value.filter((b): b is Record<string, unknown> => Boolean(b) && typeof b === 'object')
    .filter(b => typeof b.sessionId === 'string' && b.sessionId && typeof b.name === 'string')
    .map(b => ({ name: String(b.name).slice(0, 60), sessionId: String(b.sessionId).slice(0, 80), endedAt: typeof b.endedAt === 'number' ? b.endedAt : null, state: typeof b.state === 'string' ? b.state.slice(0, 20) : null }))
    .slice(-20)
}

/** A user row as the thread shows it: the guide's first message is one human line, never our instruction (guide.ts). */
function asShown<T extends Extract<AgentLogEntry, { type: 'user' }>>(row: T, cwd: string | null): T {
  const hello = guideHello(row.text, cwd)
  return hello && isOwnerTurn(row) ? { ...row, text: hello } : row
}

/** The log once the agent's folder is known: rows that came before it are looked at again (a page load reads the old
 *  messages first, then who the agent is). */
function logWithFolder(agent: EngineAgentState, cwd: string | null | undefined): AgentLogEntry[] {
  if (agent.cwd || !cwd || !agent.log.some(row => row.type === 'user')) return agent.log
  return agent.log.map(row => (row.type === 'user' ? asShown(row, cwd) : row))
}

/** A turn's sender as the page keeps it, or null. */
export function cleanFrom(value: unknown): { kind: string; name?: string | null; via?: string | null } | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.kind !== 'string' || !v.kind) return null
  return { kind: v.kind.slice(0, 20), name: typeof v.name === 'string' ? v.name.slice(0, 60) : null, via: typeof v.via === 'string' ? v.via.slice(0, 20) : null }
}

/** An agent's builds as the page keeps them: known states, short texts, at most 12. */
export function cleanBuilds(builds: unknown): EngineAgentBuildItem[] {
  if (!Array.isArray(builds)) return []
  const text = (value: unknown, max: number) => (typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ').slice(0, max) : null)
  const out: EngineAgentBuildItem[] = []
  for (const b of builds) {
    if (!b || typeof b !== 'object') continue
    const r = b as Record<string, unknown>
    if (r.state !== 'building' && r.state !== 'done' && r.state !== 'failed' && r.state !== 'ended') continue
    out.push({
      id: typeof r.id === 'string' ? r.id.slice(0, 40) : '',
      label: text(r.label, 20),
      state: r.state,
      step: text(r.step, 120),
      since: typeof r.since === 'number' ? r.since : null,
      endedAt: typeof r.endedAt === 'number' ? r.endedAt : null,
      observerId: text(r.observerId, 80),
      helpers: Array.isArray(r.helpers) ? r.helpers.map(h => text(h, 30)).filter((h): h is string => Boolean(h)).slice(0, 6) : [],
    })
    if (out.length >= 12) break
  }
  return out
}

/** The engine's reasons for "working" that mean a turn runs; the others (queued messages, opening a session, getting a runtime ready) wait for one. */
const TURN_RUNS = new Set(['turn started', 'turn running', 'message queued mid-turn', 'message queued for the next turn', 'urgent: stopping its turn to read this'])

/**
 * Since when the turn running now counts; null when none runs, also while a queued message waits for its turn to begin.
 * Not statusSince: one turn can follow another with the status "working" all along, and the turns that ended are in the
 * book already (Gina, 10 Dec: an agent showed 9 h for 7:18). Back at work after a question, it counts from the answer:
 * the book cuts the wait too.
 */
function turnSinceOf(agent: EngineAgentState, status: string, snap: EngineAgentSnapshot, at: number): number | null {
  if (status !== 'working' || snap.turnSince === null) return null
  // Missing is not null: an agent the engine only watches counts from its status, and an engine started before it said so
  // leaves it to the events (a page opened mid-turn with none kept starts here, if the reason says a turn runs).
  if (typeof snap.turnSince !== 'number') {
    if (agent.turnSince !== null) return agent.turnSince
    if ((snap.kind || agent.kind) !== 'owned') return at
    return status !== agent.status && TURN_RUNS.has(snap.statusReason || '') ? at : null
  }
  if (agent.turnSince !== null) return Math.max(agent.turnSince, snap.turnSince)
  return agent.hydrated && agent.status === 'needs-decision' ? at : snap.turnSince
}

/** The same, from a status event. */
function turnSinceAt(agent: EngineAgentState, status: string, reason: string | null | undefined, ts: number): number | null {
  if (status !== 'working') return null
  if (reason === 'turn started') return ts
  return agent.kind !== 'owned' || reason === 'turn running' ? agent.turnSince ?? ts : agent.turnSince
}

export function applySnapshot(agent: EngineAgentState, snap: EngineAgentSnapshot, at: number): EngineAgentState {
  const kind = snap.kind || agent.kind
  const status = snap.status || agent.status
  // Each snapshot describes the whole harness. An omitted runtime means Claude, even after a move.
  const runtime = snap.runtime && ENGINE_RUNTIMES.includes(snap.runtime) ? snap.runtime : 'claude'
  const moved = runtime !== agent.runtime
  const clearClaudeOnly = moved || runtime !== 'claude'
  // buildOver records the failure line as an outcome immediately after stamping endedAt. These are
  // the same event, even when the clock ticks between the two writes. Only a later reply supersedes it.
  const failedBuild = snap.building?.state === 'failed' && snap.building.line && snap.lastOutcome?.reason === snap.building.line
  const outcomeAt = failedBuild ? snap.building?.endedAt : snap.lastOutcome?.at
  const decisions = kind === 'owned' && Array.isArray(snap.permissions)
    ? snap.permissions
        .map(request => {
          const existing = agent.decisions.find(d => d.requestId === request.requestId)
          return existing ? { ...existing, ...request, requestId: existing.requestId } : toDecision(request, at)
        })
        .filter((d): d is EngineDecisionState => Boolean(d))
    : agent.decisions
  const next: EngineAgentState = {
    ...agent,
    kind,
    owned: kind === 'owned',
    // Every snapshot says whether the bridge is alive right now; a quiet one makes it read-only again.
    bridged: kind !== 'owned' && snap.bridged === true,
    readOnly: kind !== 'owned' ? snap.bridged !== true : Boolean(snap.readOnly),
    name: snap.name || agent.name,
    title: snap.title ?? agent.title,
    cwd: snap.cwd ?? agent.cwd,
    log: logWithFolder(agent, snap.cwd),
    sessionId: snap.sessionId ?? agent.sessionId,
    identity: snap.identity ?? agent.identity,
    sessionPath: snap.sessionPath ?? agent.sessionPath,
    model: snap.model !== undefined ? snap.model : moved ? null : agent.model,
    // Model events are fresher than a last-turn snapshot only within the same harness.
    resolvedModel: moved ? snap.resolvedModel ?? null : agent.resolvedModel ?? snap.resolvedModel ?? null,
    permissionMode: snap.permissionMode !== undefined ? snap.permissionMode : agent.permissionMode,
    effectivePermissionMode: (snap.runtime === 'gemini' || snap.runtime === 'grok' || snap.runtime === 'hermes' || snap.runtime === 'pi') && Object.prototype.hasOwnProperty.call(snap, 'effectivePermissionMode') ? snap.effectivePermissionMode ?? null : snap.effectivePermissionMode ?? agent.effectivePermissionMode,
    asksNote: snap.asksNote !== undefined ? snap.asksNote : moved ? null : agent.asksNote,
    // null is a real value ("back to the default"); only a missing field keeps the old one.
    effort: snap.effort !== undefined ? snap.effort : agent.effort,
    resolvedEffort: snap.resolvedEffort !== undefined ? snap.resolvedEffort : agent.resolvedEffort,
    contextWindow: snap.contextWindow !== undefined ? snap.contextWindow : snap.autocompact !== undefined ? snap.autocompact : moved ? null : agent.contextWindow,
    resolvedContextWindow: snap.resolvedContextWindow !== undefined ? snap.resolvedContextWindow : moved ? null : agent.resolvedContextWindow,
    contextWindowPending: snap.contextWindowPending !== undefined ? Boolean(snap.contextWindowPending) : moved ? false : agent.contextWindowPending,
    pendingContextWindow: (() => {
      const pending = snap.contextWindowPending !== undefined ? Boolean(snap.contextWindowPending) : moved ? false : agent.contextWindowPending
      if (!pending) return null
      if (snap.pendingContextWindow !== undefined) return snap.pendingContextWindow
      return moved ? null : agent.pendingContextWindow
    })(),
    eyes: typeof snap.eyes === 'boolean' ? snap.eyes : agent.eyes,
    chrome: typeof snap.chrome === 'boolean' ? snap.chrome : agent.chrome,
    runtime,
    modes: Array.isArray(snap.modes) ? snap.modes : moved ? null : agent.modes,
    remoteHost: snap.remote !== undefined ? snap.remote?.host || null : moved ? null : agent.remoteHost,
    speak: typeof snap.speak === 'boolean' ? snap.speak : agent.speak,
    // Its helpers at work, as the engine knows them (a reload does not take a replayed start as running).
    subagents: kind === 'owned' && Array.isArray(snap.runningSubagents) ? mergeRunningSubagents(agent.subagents, snap.runningSubagents, at) : agent.subagents,
    voiceChoice: snap.voiceChoice !== undefined ? snap.voiceChoice || null : agent.voiceChoice,
    lastOutcomeAt: typeof outcomeAt === 'number' ? outcomeAt : agent.lastOutcomeAt,
    resumedAt: snap.resumedAt !== undefined ? snap.resumedAt ?? null : agent.resumedAt,
    account: snap.account !== undefined ? snap.account ?? null : clearClaudeOnly ? null : agent.account,
    accountPin: snap.accountPin !== undefined ? snap.accountPin ?? null : clearClaudeOnly ? null : agent.accountPin,
    parked: snap.parked !== undefined ? snap.parked ?? null : clearClaudeOnly ? null : agent.parked,
    build: snap.build !== undefined ? cleanBuild(snap.build) : agent.build,
    buildOf: snap.buildOf !== undefined ? snap.buildOf || null : agent.buildOf,
    builds: snap.builds !== undefined ? cleanBuilds(snap.builds) : agent.builds,
    buildFor: snap.buildFor !== undefined ? (typeof snap.buildFor === 'string' && snap.buildFor ? snap.buildFor : null) : agent.buildFor,
    building: snap.building !== undefined ? cleanBuilding(snap.building) : agent.building,
    pastBuilds: snap.pastBuilds !== undefined ? cleanPastBuilds(snap.pastBuilds) : agent.pastBuilds,
    watch: snap.watch !== undefined ? cleanWatch(snap.watch) : agent.watch,
    comes: typeof snap.comes === 'boolean' ? snap.comes : null,
    // A snapshot leaves these out when false (agent.js snapshot): a missing field on a fresh snapshot is false.
    locked: snap.locked === true,
    unbuilt: snap.unbuilt === true,
    allowedOnly: snap.allowedOnly === true,
    buildProfile: snap.buildProfile !== undefined ? snap.buildProfile ?? null : clearClaudeOnly ? null : agent.buildProfile,
    buildBody: snap.building !== undefined ? (snap.building && snap.building.title && typeof snap.building.startedAt === 'number' ? { title: snap.building.title, startedAt: snap.building.startedAt, by: snap.building.by ?? null, model: snap.building.model ?? null } : null) : agent.buildBody,
    offline: snap.offline !== undefined ? snap.offline ?? null : agent.offline,
    asks: snap.asks !== undefined ? cleanAsks(snap.asks) : agent.asks,
    runtimeMovingTo: snap.runtimeMovingTo,
    bookedMove: snap.bookedMove !== undefined ? snap.bookedMove ?? null : agent.bookedMove,
    beforeStanding: snap.beforeStanding !== undefined ? snap.beforeStanding ?? null : moved ? null : agent.beforeStanding,
    schedule: snap.schedule !== undefined ? snap.schedule ?? null : agent.schedule,
    appointments: Array.isArray(snap.appointments) ? snap.appointments : agent.appointments,
    nextWake: snap.nextWake !== undefined ? snap.nextWake ?? null : agent.nextWake,
    wakesToday: typeof snap.wakesToday === 'number' ? snap.wakesToday : agent.wakesToday,
    scheduledRun: typeof snap.scheduledRun === 'boolean' ? snap.scheduledRun : agent.scheduledRun,
    status,
    statusReason: snap.statusReason ?? (status === agent.status ? agent.statusReason : null),
    statusSince: status === agent.status ? agent.statusSince : at,
    turnSince: turnSinceOf(agent, status, snap, at),
    alive: typeof snap.alive === 'boolean' ? snap.alive : agent.alive,
    pendingUser: typeof snap.pendingUser === 'number' ? snap.pendingUser : agent.pendingUser,
    heldWaiting: typeof snap.heldWaiting === 'number' ? snap.heldWaiting : moved ? 0 : agent.heldWaiting,
    models: snap.models && snap.models.length ? snap.models : moved ? null : agent.models,
    context: snap.context ? normalizeContext(snap.context) : (snap.context === null || moved) ? null : agent.context,
    decisions,
    pendingDecision: decisions[0] || null,
    hydrated: true,
  }
  return withAttention(next, at)
}

function normalizeContext(ctx: Partial<EngineContextUsage>): EngineContextUsage {
  const usedTokens = num(ctx.usedTokens)
  const maxTokens = num(ctx.maxTokens)
  const percent = num(ctx.percent) ?? (usedTokens !== null && maxTokens ? Math.round((100 * usedTokens) / maxTokens) : null)
  return { usedTokens, maxTokens, percent, model: str(ctx.model), ...(ctx.estimate === true ? { estimate: true } : {}) }
}

/** A subagent with no end counts as running for this long at most, so a lost notification can't hold an agent forever. */
export const SUBAGENT_STALE_MS = 12 * 3600 * 1000

/** Subagents (helpers) still working, judged at `now` (default: the agent's last event, which keeps reducers pure). */
export function runningSubagentCount(agent: { subagents?: EngineSubagentState[]; lastEventAt?: number }, now = agent.lastEventAt ?? 0): number {
  let count = 0
  for (const sub of agent.subagents || []) if (sub.status === 'running' && !(now - sub.startedAt > SUBAGENT_STALE_MS)) count += 1
  return count
}

/**
 * A decision only the owner can make, open right now: a permission, question or plan card the agent is stopped on.
 * Not a turn that ended on a question in its text (`question-text`), nor one a built-in safety check refused
 * (`permission-denied`: the agent is not waiting on him), nor a mission it wrote (those wait in Mindcraft).
 * The owner, 2026-11-22: "I'm followed by this huge throng of agents... just a random report."
 */
export function hasOpenDecision(agent: Pick<EngineAgentState, 'decisions'> & { status?: EngineAgentState['status']; statusReason?: string | null }): boolean {
  if (agent.decisions.length > 0) return true
  // The engine's word for a card it holds (a page that has not seen the card yet, an engine restarted with one open).
  // An engine before 8ea9e94 also says needs-decision for a refused tool (permission-denied): not a card (Citizens).
  return agent.status === 'needs-decision' && OPEN_CARD_REASONS.has(agent.statusReason || '')
}

const OPEN_CARD_REASONS = new Set(['permission', 'question', 'plan'])

/** Claude usage parking (engine accounts.js) applies only to Claude agents, never to another runtime. */
export function isClaudeParked(agent: { parked?: EngineAgentState['parked']; runtime?: EngineRuntime | null }): boolean {
  return Boolean(agent.parked && (!agent.runtime || agent.runtime === 'claude'))
}

/**
 * Who is loud (the "?" or "!", "needs you", the chime, the tab title's count, N, walking up when "Come to me" is
 * on): 0 = an open decision card, 1 = an error. null: no. Missions (openMissions) are a quiet number over its head;
 * a finished turn is a quiet tick (finishedQuietly).
 */
export function attentionRank(agent: Pick<EngineAgentState, 'status' | 'unseen' | 'decisions'> & { asks?: EngineOwnerAsk[]; statusReason?: string | null; openMissions?: number; subagents?: EngineSubagentState[]; lastEventAt?: number; parked?: EngineAgentState['parked']; offline?: EngineAgentState['offline']; runtime?: EngineRuntime }): number | null {
  if (hasOpenDecision(agent) || agent.asks?.length) return 0
  // Waiting for an account's usage (engine accounts.js) is not stuck: it goes on by itself; no one walks up for it.
  if (!isClaudeParked(agent) && !agent.offline && agent.status === 'error') return 1
  return null
}

/**
 * Does it walk up to him ("Come to me")? Only when it is stopped on him: an open card. A request standing on it (asks)
 * does not stop it, so it stays where it is. A stopped agent (rank 1:
 * an error, most often a turn cut by an empty account) shows it at its own place: red, "stopped", the chime and N still
 * find it (the owner, 8 Dec 12:00: seven agents stopped on the day before's fuel stood in a line at him with "!" and
 * "stopped" after an engine restart; he pressed E, closed, and they walked back).
 */
export function comesToOwner(agent: Parameters<typeof attentionRank>[0]): boolean {
  return hasOpenDecision(agent)
}

/** How long a finished agent's quiet tick stays when the owner doesn't open it. */
export const FINISHED_TICK_MS = 3600_000

/**
 * It finished a turn the owner hasn't opened, and asks nothing: the quiet tick over its head, for an hour at most.
 * No chime, no walking up, not in N's round, not in the tab's count.
 */
export function finishedQuietly(agent: Pick<EngineAgentState, 'status' | 'unseen' | 'decisions' | 'lastOutcomeAt' | 'lastTurn'> & { statusReason?: string | null; openMissions?: number; subagents?: EngineSubagentState[]; lastEventAt?: number; parked?: EngineAgentState['parked']; offline?: EngineAgentState['offline'] }, now = Date.now()): boolean {
  if (!agent.unseen || attentionRank(agent) !== null) return false
  const done = agent.status === 'waiting' || agent.status === 'idle' || (agent.status === 'needs-decision' && !hasOpenDecision(agent))
  if (!done || runningSubagentCount(agent) > 0) return false
  const at = agent.lastTurn?.ts ?? agent.lastOutcomeAt
  return at === null || at === undefined || now - at < FINISHED_TICK_MS
}

/**
 * The status to show (ring, label, chips): an open decision always reads as needs-decision, and
 * a finished agent the owner hasn't seen reads as waiting even after an engine restart (idle).
 */
export function effectiveStatus(agent: Pick<EngineAgentState, 'status' | 'decisions' | 'unseen'> & { asks?: EngineOwnerAsk[]; statusReason?: string | null; openMissions?: number; parked?: EngineAgentState['parked']; offline?: EngineAgentState['offline']; runtime?: EngineRuntime }): EngineAgentStatus {
  if (agent.decisions.length > 0 || agent.asks?.length) return 'needs-decision'
  // A turn that ended on a question in its text, or on a refusal by a safety check, is finished: no card waits.
  if (agent.status === 'needs-decision' && !hasOpenDecision(agent)) return 'waiting'
  // Waiting for usage: calm, not an error (the engine reports it as one so the agent's turn reads as cut off).
  if (isClaudeParked(agent) || agent.offline) return 'waiting'
  if (agent.status === 'idle' && agent.unseen) return 'waiting'
  return agent.status
}

/** Keep `attentionSince` consistent with the agent's attention rank. */
function withAttention(agent: EngineAgentState, at: number): EngineAgentState {
  const rank = attentionRank(agent)
  if (rank === null) return agent.attentionSince === null ? agent : { ...agent, attentionSince: null }
  return agent.attentionSince === null ? { ...agent, attentionSince: at } : agent
}

function pushLog(agent: EngineAgentState, pushed: AgentLogEntry): EngineAgentState {
  const entry: AgentLogEntry = { ...pushed, order: agent.order }
  // History the owner scrolled back for stays; the plain cap only bounds what came in live.
  const limit = agent.historyFrom === null ? AGENT_LOG_LIMIT : AGENT_LOG_HISTORY_LIMIT
  if (agent.log.length < limit) return { ...agent, log: [...agent.log, entry] }
  const log = [...agent.log.slice(agent.log.length - limit + 1), entry]
  // The oldest entries went: the loaded range no longer reaches `historyFrom`.
  return agent.historyFrom === null ? { ...agent, log } : { ...agent, log, historyFrom: null, historyStart: false, threadSeq: nextThreadSeq() }
}

function updateLog(
  agent: EngineAgentState,
  key: string,
  patch: (entry: AgentLogEntry) => AgentLogEntry,
): EngineAgentState {
  for (let i = agent.log.length - 1; i >= 0; i -= 1) {
    if (agent.log[i].key !== key) continue
    const log = agent.log.slice()
    log[i] = patch(log[i])
    return { ...agent, log }
  }
  return agent
}

function hasLog(agent: EngineAgentState, key: string): boolean {
  for (let i = agent.log.length - 1; i >= 0; i -= 1) if (agent.log[i].key === key) return true
  return false
}

function nextKey(agent: EngineAgentState, prefix: string): [string, EngineAgentState] {
  const seq = agent.seq + 1
  return [`${prefix}:${seq}`, { ...agent, seq }]
}

function subagentId(toolUseId: string | null | undefined, taskId: string | null | undefined): string | null {
  return toolUseId || taskId || null
}

function upsertSubagent(
  agent: EngineAgentState,
  id: string,
  patch: Partial<EngineSubagentState>,
  create?: () => EngineSubagentState,
): EngineAgentState {
  const index = agent.subagents.findIndex(s => s.key === id || (patch.taskId && s.taskId === patch.taskId))
  if (index >= 0) {
    const subagents = agent.subagents.slice()
    subagents[index] = { ...subagents[index], ...patch }
    return { ...agent, subagents }
  }
  if (!create) return agent
  const subagents = [...agent.subagents, { ...create(), ...patch }]
  return { ...agent, subagents: subagents.slice(-AGENT_SUBAGENT_LIMIT) }
}

interface FoldContext {
  /** The owner is looking at this agent right now. */
  focused: boolean
  /** Event arrives live (false while folding a backlog on connect). */
  live: boolean
}

// ─── the fold ───────────────────────────────────────────────────────────────

const FOLDED_KINDS = new Set<string>([
  'init', 'meta', 'status', 'user.sent', 'user.waiting', 'user.consumed', 'user', 'text.delta', 'text', 'tool.start', 'tool.end',
  'todo', 'subagent.start', 'subagent.progress', 'subagent.end', 'permission.request', 'permission.resolved',
  'permission.denied', 'turn.end', 'context', 'notice', 'error', 'exit', 'model', 'mode', 'effort', 'contextWindow', 'thread', 'build', 'watch', 'build.body', 'build.past',
])

/** Fold one engine event into one agent. Pure; returns the same object for kinds it ignores. */
export function foldAgentEvent(agent: EngineAgentState, event: EngineEvent, ctx: FoldContext): EngineAgentState {
  const next = foldAgentEventInner(agent, event, ctx)
  // An entry made from a transcript record remembers where that record is (`at`).
  const at = (event as { at?: unknown }).at
  if (typeof at !== 'number' || next === agent || !next.log.length) return next
  const last = next.log[next.log.length - 1]
  if (last === agent.log[agent.log.length - 1] || last.at !== undefined) return next
  return { ...next, log: [...next.log.slice(0, -1), { ...last, at }] }
}

/** "Codex could not load session 18b98f88 (no rollout found ...): a new one starts" (engine hermes.js) in plain words. */
function threadNotLoaded(raw: string): { text: string; details: string } | null {
  if (!/^.{1,60} could not load session /.test(raw)) return null
  // Some apps are handed the end of the lost thread with the next message; the engine says so when it is true.
  const carried = /your next message takes the newest part/.test(raw) ? ' Your next message brings the newest part of the old one along.' : ''
  return { text: `The earlier conversation could not be loaded, so this one starts fresh.${carried}`, details: raw }
}

function foldAgentEventInner(agent: EngineAgentState, event: EngineEvent, ctx: FoldContext): EngineAgentState {
  if (!FOLDED_KINDS.has(event.kind)) return agent
  const e = event as KnownEngineEvent
  const ts = typeof e.ts === 'number' ? e.ts : agent.lastEventAt
  const history = Boolean(e.history)
  let a: EngineAgentState = { ...agent, lastEventAt: Math.max(agent.lastEventAt, ts), order: agent.order + 1 }
  let key: string

  switch (e.kind) {
    case 'init': {
      a = {
        ...a,
        sessionId: e.sessionId || a.sessionId,
        resolvedModel: e.model || a.resolvedModel,
        effectivePermissionMode: e.asksNote !== undefined ? e.permissionMode ?? null : e.permissionMode || a.effectivePermissionMode,
        asksNote: e.asksNote !== undefined ? e.asksNote : a.asksNote,
        cwd: a.cwd || e.cwd || null,
        log: logWithFolder(a, e.cwd),
        sessionPath: a.sessionPath || e.sessionPath || null,
      }
      if (!a.log.some(entry => entry.type === 'session')) {
        ;[key, a] = nextKey(a, 'i')
        a = pushLog(a, {
          type: 'session',
          key,
          ts,
          model: e.model || null,
          permissionMode: e.permissionMode || null,
          observed: Boolean(e.observed) || a.kind !== 'owned',
        })
      }
      return a
    }

    case 'meta':
      return {
        ...a,
        models: e.models && e.models.length ? e.models : a.models,
        title: e.title || a.title,
        resolvedEffort: e.resolvedEffort !== undefined ? e.resolvedEffort : a.resolvedEffort,
        effectivePermissionMode: e.asksNote !== undefined ? e.permissionMode ?? null : a.effectivePermissionMode || e.permissionMode || null,
        asksNote: e.asksNote !== undefined ? e.asksNote : a.asksNote,
        modes: Array.isArray(e.modes) && e.modes.length ? e.modes : a.modes,
      }

    case 'status': {
      if (history) return a
      const changed = e.status !== a.status
      a = {
        ...a,
        status: e.status,
        statusReason: e.reason ?? null,
        statusSince: changed ? ts : a.statusSince,
        turnSince: turnSinceAt(a, e.status, e.reason, ts),
        live: e.status === 'working' ? a.live : null,
      }
      if (e.status === 'working' || e.status === 'idle') a = { ...a, unseen: false }
      if (e.status === 'error' && ctx.live && !ctx.focused) a = { ...a, unseen: true }
      return withAttention(a, ts)
    }

    case 'user.waiting': {
      // Held back by the engine (waiting.js; the owner, 8 Dec: what he sent while fuel was out vanished): in the thread
      // at once, marked as waiting. Its user.sent (same uuid) turns this entry into the sent message.
      const waits = { why: String(e.why || 'fuel'), until: typeof e.until === 'number' && Number.isFinite(e.until) ? e.until : null }
      if (hasLog(a, `u:${e.uuid}`)) return updateLog(a, `u:${e.uuid}`, entry => (entry.type === 'user' && entry.state === 'waiting' ? { ...entry, waits } : entry))
      return pushLog(a, asShown({
        type: 'user',
        key: `u:${e.uuid}`,
        ts,
        text: withoutRawData(e.text || ''),
        state: 'waiting',
        waits,
        priority: e.priority,
        ...(e.voice?.fileId ? { voice: e.voice } : {}),
        ...(e.images?.length ? { images: e.images } : {}),
        ...(e.auto === 'schedule' ? { scheduled: e.scheduled || 'scheduled' } : {}),
        ...(typeof e.origin === 'string' ? { origin: e.origin } : {}),
        ...(cleanFrom((e as { from?: unknown }).from) ? { from: cleanFrom((e as { from?: unknown }).from)! } : {}),
      }, a.cwd))
    }

    case 'user.sent': {
      const key = `u:${e.uuid}`
      const sent = asShown({
        type: 'user' as const,
        key,
        ts,
        text: withoutRawData(e.text || ''),
        state: e.midTurn ? 'queued' as const : 'sent' as const,
        midTurn: Boolean(e.midTurn),
        priority: e.priority,
        ...(e.voice?.fileId ? { voice: e.voice } : {}),
        ...(e.images?.length ? { images: e.images } : {}),
        ...(e.auto === 'schedule' ? { scheduled: e.scheduled || 'scheduled' } : {}),
        // The engine's carry-on note (after a restart, or on another account): not the owner's words.
        ...(e.auto === 'resume' ? { engineNote: true } : {}),
        ...(typeof e.origin === 'string' ? { origin: e.origin } : {}),
        ...(cleanFrom((e as { from?: unknown }).from) ? { from: cleanFrom((e as { from?: unknown }).from)! } : {}),
      }, a.cwd)
      let existing: AgentLogEntry | null = null
      for (let i = a.log.length - 1; i >= 0; i -= 1) if (a.log[i].key === key) { existing = a.log[i]; break }
      if (existing?.type === 'user') {
        // It waited (user.waiting): this word sends it, where it stands in the thread, with what the engine sent.
        // Its place stays: its time, and its transcript place (`at`, which the tail-only stamp in foldAgentEvent cannot
        // give a row that is no longer last; Merge Kid on 875519cd), else this word's own.
        if (existing.state === 'waiting') {
          const was = existing
          const at = typeof was.at === 'number' ? was.at : typeof (e as { at?: unknown }).at === 'number' ? (e as { at: number }).at : undefined
          a = { ...a, pendingUser: a.pendingUser + 1 }
          return updateLog(a, key, () => ({ ...sent, ts: was.ts, ...(at !== undefined ? { at } : {}), ...(was.history ? { history: true } : {}) }))
        }
        // Already in the thread (a late second word for it after a restart, or its echo came first; Merge Kid on
        // 6fc35591): never back to sent; only what this word carries that the row lacks. Counted only when its
        // consumption is still to come (its echo came first, state 'seen'), as a fresh send would be: a row already
        // sent, taken or folded was counted (or consumed) before (Merge Kid on 875519cd).
        // Its first send also moves it on from 'seen' (to sent or queued), so a second send of it cannot count it
        // again (Merge Kid on 5bc73b0b).
        const first = existing.state === 'seen'
        if (first) a = { ...a, pendingUser: a.pendingUser + 1 }
        return updateLog(a, key, entry => (entry.type === 'user' ? {
          ...entry,
          ...(first ? { state: sent.state, midTurn: sent.midTurn, ...(sent.priority !== undefined ? { priority: sent.priority } : {}) } : {}),
          ...(!entry.voice && sent.voice ? { voice: sent.voice } : {}),
          ...(!entry.images?.length && sent.images ? { images: sent.images } : {}),
          ...(!entry.origin && sent.origin ? { origin: sent.origin } : {}),
          ...(!entry.from && sent.from ? { from: sent.from } : {}),
        } : entry))
      }
      a = { ...a, pendingUser: a.pendingUser + 1 }
      return pushLog(a, sent)
    }

    case 'user.consumed': {
      a = { ...a, pendingUser: Math.max(0, a.pendingUser - 1) }
      return updateLog(a, `u:${e.uuid}`, entry => (entry.type === 'user' ? { ...entry, waits: undefined, state: e.folded ? 'folded' : 'taken', ...(e.dropped && e.dropped !== 'expired' ? { dropped: true } : { takenAt: ts, takenOrder: a.order }), ...(e.startedItself === true ? { intoOwnTurn: true } : {}) } : entry))
    }

    case 'user': {
      if (e.uuid && hasLog(a, `u:${e.uuid}`)) return a // our own message, echoed back
      // An ACP agent's replay gives each engine note as a user message of its own, right after the message it rode
      // with: not shown (oasis-notes.ts). Only on replay, only straight after a user message (a message sent on its
      // own follows the agent's reply), so the shape alone never hides anything (Merge Goat on 800487e6).
      if (e.replay && isAcpRuntime(a.runtime) && a.log[a.log.length - 1]?.type === 'user' && isOasisNoteOnly(e.text)) return a
      if (e.uuid) key = `u:${e.uuid}`
      else [key, a] = nextKey(a, 'u')
      return pushLog(a, asShown({ type: 'user', key, ts, text: withoutRawData(e.text || ''), state: 'seen', history, ...(e.images?.length ? { images: e.images } : {}), ...(e.scheduled ? { scheduled: e.scheduled } : {}), ...(typeof e.origin === 'string' ? { origin: e.origin } : {}), ...(cleanFrom((e as { from?: unknown }).from) ? { from: cleanFrom((e as { from?: unknown }).from)! } : {}) }, a.cwd))
    }

    case 'text.delta': {
      if (history || e.parentToolUseId) return a
      const messageId = e.messageId ?? null
      const live = a.live && a.live.messageId === messageId
        ? { messageId, text: a.live.text + (e.text || '') }
        : { messageId, text: e.text || '' }
      return { ...a, live }
    }

    case 'text': {
      if (!history && a.live && (a.live.messageId === (e.messageId ?? null) || !e.parentToolUseId)) a = { ...a, live: null }
      ;[key, a] = nextKey(a, 'x')
      return pushLog(a, { type: 'text', key, ts, text: withoutRawData(e.text || ''), parentToolUseId: e.parentToolUseId || null, history, ...(e.fileLinks ? { fileLinks: e.fileLinks } : {}) })
    }

    case 'tool.start': {
      if (TODO_TOOLS.has(e.name) || SUBAGENT_TOOLS.has(e.name)) return a
      if (e.toolUseId) key = `t:${e.toolUseId}`
      else [key, a] = nextKey(a, 't')
      if (hasLog(a, key)) return a
      return pushLog(a, {
        type: 'tool',
        key,
        ts,
        toolUseId: e.toolUseId || null,
        name: e.name,
        summary: e.summary || e.name,
        input: e.input && typeof e.input === 'object' && !Array.isArray(e.input) ? e.input as Record<string, unknown> : undefined,
        status: history ? 'done' : 'running',
        parentToolUseId: e.parentToolUseId || null,
        history,
      })
    }

    case 'tool.end': {
      if (!e.toolUseId) return a
      return updateLog(a, `t:${e.toolUseId}`, entry => (entry.type === 'tool'
        ? {
            ...entry,
            status: e.isError ? 'error' : 'done',
            output: e.output || entry.output,
            ...(Array.isArray(e.attachments) && e.attachments.length ? { attachments: e.attachments } : {}),
          }
        : entry))
    }

    case 'todo':
      if (history) return a
      return { ...a, todos: Array.isArray(e.todos) ? e.todos : [], todoSource: e.source || null }

    case 'subagent.start': {
      const id = subagentId(e.toolUseId, e.taskId)
      if (!id || history) return a
      const known = a.subagents.find(s => s.key === id || (e.taskId && s.taskId === e.taskId))
      if (known && known.status !== 'running') {
        // Resumed (SendMessage): the same subagent works again, so it shows as running from now on.
        a = upsertSubagent(a, known.key, { status: 'running', startedAt: ts, endedAt: undefined, summary: undefined, lastToolName: undefined })
        a = updateLog(a, `s:${known.key}`, entry => (entry.type === 'subagent' ? { ...entry, status: 'running', summary: undefined } : entry))
        return withAttention(a, ts)
      }
      a = upsertSubagent(a, id, { taskId: e.taskId ?? null }, () => ({
        key: id,
        toolUseId: e.toolUseId || null,
        taskId: e.taskId || null,
        description: e.description || 'subagent',
        subagentType: e.subagentType || null,
        status: 'running',
        startedAt: ts,
      }))
      key = `s:${id}`
      // Helpers working change what the agent's own waiting means (attentionRank).
      if (hasLog(a, key)) return withAttention(a, ts)
      return withAttention(pushLog(a, {
        type: 'subagent',
        key,
        ts,
        toolUseId: e.toolUseId || null,
        description: e.description || 'subagent',
        subagentType: e.subagentType || null,
        status: 'running',
      }), ts)
    }

    case 'subagent.progress': {
      const id = subagentId(e.toolUseId, e.taskId)
      if (!id || history) return a
      const lastToolName = e.lastToolName || e.description
      a = upsertSubagent(a, id, { lastToolName })
      return updateLog(a, `s:${id}`, entry => (entry.type === 'subagent' ? { ...entry, lastToolName } : entry))
    }

    case 'subagent.end': {
      if (history) return a
      const byTask = e.taskId ? a.subagents.find(s => s.taskId === e.taskId) : undefined
      const id = e.toolUseId || byTask?.key || e.taskId || null
      if (!id) return a
      const status = e.status || 'completed'
      a = upsertSubagent(a, id, { status, summary: e.summary, endedAt: ts })
      return withAttention(updateLog(a, `s:${id}`, entry => (entry.type === 'subagent' ? { ...entry, status, summary: e.summary } : entry)), ts)
    }

    case 'permission.request': {
      if (history) return a
      const decision = toDecision(e, ts)
      if (decision && !a.decisions.some(d => d.requestId === decision.requestId)) {
        const decisions = [...a.decisions, decision]
        a = withAttention({ ...a, decisions, pendingDecision: decisions[0] }, ts)
      }
      if (e.requestId) key = `p:${e.requestId}`
      else [key, a] = nextKey(a, 'p')
      if (hasLog(a, key)) return a
      const { v: _v, agentId: _agentId, ts: _ts, kind: _kind, history: _history, ...request } = e
      return pushLog(a, { ...request, type: 'decision', key, ts, resolved: null })
    }

    case 'permission.resolved': {
      if (!e.requestId) return a
      const decisions = a.decisions.filter(d => d.requestId !== e.requestId)
      a = withAttention({ ...a, decisions, pendingDecision: decisions[0] || null }, ts)
      return updateLog(a, `p:${e.requestId}`, entry => (entry.type === 'decision' ? { ...entry, resolved: e.behavior || 'resolved' } : entry))
    }

    case 'permission.denied': {
      ;[key, a] = nextKey(a, 'd')
      return pushLog(a, {
        type: 'notice',
        key,
        ts,
        level: 'warn',
        text: `Denied: ${e.toolName || 'tool'}${e.message ? ` (${e.message})` : ''}`,
        history,
      })
    }

    case 'turn.end': {
      const costUsd = num(e.costUsd)
      const summary: EngineTurnSummary = {
        ts,
        outcome: e.outcome || 'done-waiting',
        reason: e.reason ?? null,
        isError: Boolean(e.isError),
        costUsd,
        totalCostUsd: num(e.totalCostUsd),
        durationMs: num(e.durationMs),
        numTurns: num(e.numTurns),
        usage: e.usage || null,
        contextTokens: num(e.contextTokens),
        contextWindow: num(e.contextWindow),
        model: e.model || null,
        result: e.result,
        ...turnForOwner(e),
      }
      if (!history) {
        a = {
          ...a,
          live: null,
          // The book has this turn from here on; nothing runs until the next one starts.
          turnSince: null,
          lastTurn: summary,
          usage: {
            sessionCostUsd: a.usage.sessionCostUsd + (ctx.live && costUsd ? costUsd : 0),
            totalCostUsd: summary.totalCostUsd ?? a.usage.totalCostUsd,
            turns: a.usage.turns + 1,
            lastTurn: summary.usage,
          },
        }
        if (summary.contextTokens !== null && (!a.context || a.context.usedTokens === null || a.context.estimate)) {
          a = { ...a, context: normalizeContext({ usedTokens: summary.contextTokens, maxTokens: summary.contextWindow, model: summary.model }) }
        }
        const replayBurst = a.kind !== 'owned' && ts - a.firstSeenAt < OBSERVER_REPLAY_GRACE_MS
        // A turn its schedule started is not news for the owner: no "finished" sign, no walk up to him. It still
        // counts when it ended needing him (its status says so) or erred.
        // Village talk is not news for him either (Anorak, 3 Dec 11:28): a turn the engine says was not for him
        // (turn.end forOwner false) sets no "finished" sign; an engine that does not say keeps the old way.
        const forHim = (e as { forOwner?: boolean }).forOwner !== false
        if (ctx.live && !ctx.focused && !replayBurst && !e.scheduled && forHim) a = { ...a, unseen: true }
      }
      ;[key, a] = nextKey(a, 'e')
      a = pushLog(a, {
        type: 'turn',
        key,
        ts,
        outcome: summary.outcome,
        reason: summary.reason,
        isError: summary.isError,
        costUsd,
        durationMs: summary.durationMs,
        numTurns: summary.numTurns,
        contextTokens: summary.contextTokens,
        contextWindow: summary.contextWindow,
        model: summary.model,
        outputTokens: typeof summary.usage?.output === 'number' ? summary.usage.output : null,
        ...turnEndFields(e),
        result: summary.result,
        observed: Boolean(e.observed),
        history,
      })
      return withAttention(a, ts)
    }

    case 'context':
      if (history) return a
      return { ...a, context: normalizeContext(e) }

    case 'notice': {
      // After a restart the engine says "resumed 18b98f88: history above is from the transcript". No news for a reader
      // (Degen's walk, 27 Dec). Its other line of this subtype, a thread that could not be loaded, is news and stays.
      if (e.subtype === 'history' && /^resumed\b/.test(e.text || '')) return a
      const lost = e.subtype === 'history' ? threadNotLoaded(e.text || '') : null
      ;[key, a] = nextKey(a, 'n')
      return pushLog(a, { type: 'notice', key, ts, level: 'info', text: e.text || e.subtype || 'notice', history, ...lost, ...(e.subtype === 'runtime-move' ? { subtype: 'runtime-move' } : {}), ...(e.action === 'use-api-key' && !history ? { action: 'use-api-key' as const, agentId: a.id } : {}) })
    }

    case 'error': {
      ;[key, a] = nextKey(a, 'r')
      return pushLog(a, {
        type: 'notice',
        key,
        ts,
        level: e.retrying ? 'warn' : 'error',
        text: `${e.retrying ? 'Retrying: ' : ''}${e.message || 'error'}`,
        history,
      })
    }

    case 'thread': {
      // The same villager on a fresh thread (engine newThread): the old thread's lines go, its name, body and hours stay.
      a = { ...a, log: [], todos: [], todoSource: null, subagents: [], context: null, lastTurn: null, live: null, historyFrom: null, historyStart: false, threadSeq: nextThreadSeq() }
      ;[key, a] = nextKey(a, 'q')
      const whyText = typeof (e as { why?: unknown }).why === 'string' ? (e as { why: string }).why : ''
      const why = whyText ? `: ${whyText}` : ''
      // A move to another runtime keeps the thread: the stretch before it (the engine's stretches) is one scroll above this
      // line. Cursor 0 = "before the start of this store", which the engine answers with the marker and the earlier stretch.
      if (/^runtime \S+ -> \S+/.test(whyText)) a = { ...a, historyFrom: 0 }
      return pushLog(a, { type: 'notice', key, ts, level: 'info', text: `A new thread${why}` })
    }

    case 'exit': {
      // Moving to another Claude account (engine accounts.js): the same session starts again at once, no news.
      // His Stop while its app was opening: the line above it says so, and a red one would read like a fault (Citizens, 25 Dec).
      if (e.switching || e.stopped || e.quiet) return { ...a, alive: false, live: null, pendingUser: 0 }
      ;[key, a] = nextKey(a, 'q')
      const stderr = Array.isArray(e.stderr) && e.stderr.length ? `: ${e.stderr.join(' | ')}` : ''
      a = { ...a, alive: false, live: null, pendingUser: 0 }
      return pushLog(a, {
        type: 'notice',
        key,
        ts,
        level: e.code ? 'error' : 'info',
        text: `Process exited (code ${e.code ?? 'none'})${stderr}`,
      })
    }

    case 'model': {
      a = {
        ...a,
        model: e.model || a.model,
        resolvedModel: e.resolved || a.resolvedModel,
        resolvedEffort: e.resolvedEffort !== undefined ? e.resolvedEffort : a.resolvedEffort,
      }
      ;[key, a] = nextKey(a, 'm')
      return pushLog(a, {
        type: 'notice',
        key,
        ts,
        level: 'info',
        text: `Model -> ${e.resolved || e.model}${e.applied ? ` (${e.applied})` : ''}`,
      })
    }

    case 'mode': {
      if (!e.permissionMode) return a
      a = { ...a, permissionMode: e.permissionMode, effectivePermissionMode: e.effective !== undefined ? e.effective : e.permissionMode, asksNote: e.asksNote ?? null }
      ;[key, a] = nextKey(a, 'o')
      return pushLog(a, {
        type: 'notice',
        key,
        ts,
        level: 'info',
        text: `Permission mode -> ${e.permissionMode}${e.applied ? ` (${e.applied})` : ''}`,
      })
    }

    // One agent per video (Citizens a5ae46dc): a build agent's build changed; a show agent's past builds changed.
    case 'build.body': {
      const body = (e as { building?: unknown }).building
      return body !== undefined ? { ...a, building: cleanBuilding(body) } : a
    }
    case 'build.past': {
      return { ...a, pastBuilds: cleanPastBuilds((e as { pastBuilds?: unknown }).pastBuilds) }
    }

    case 'watch': {
      // No line in its thread: its sign and its walk say it.
      return { ...a, watch: cleanWatch(e.watch) }
    }

    case 'build': {
      // No line in its thread: the sign and the Build tab show it. An engine that sends the list with it: that too.
      const withList = (e as { builds?: unknown }).builds
      return { ...a, build: cleanBuild(e.build), ...(withList !== undefined ? { builds: cleanBuilds(withList) } : {}) }
    }

    case 'effort': {
      a = { ...a, effort: e.effort ?? null, resolvedEffort: e.resolvedEffort !== undefined ? e.resolvedEffort : a.resolvedEffort }
      ;[key, a] = nextKey(a, 'f')
      const shown = e.effort || `default${e.resolvedEffort ? ` (${e.resolvedEffort})` : ''}`
      return pushLog(a, {
        type: 'notice',
        key,
        ts,
        level: 'info',
        text: `Thinking effort -> ${shown}${e.applied ? ` (${e.applied})` : ''}`,
      })
    }

    case 'contextWindow': {
      const cw = e.contextWindow ?? null
      const pending = e.applied === 'after this turn'
      const restartingNow = e.applied === 'now' && (a.runtime === 'claude' || a.runtime === 'codex')
      const resolved = e.resolvedContextWindow !== undefined
        ? e.resolvedContextWindow
        : restartingNow
          ? null
          : a.resolvedContextWindow
      // For Grok mid-turn queueing or in-flight overlap, keep committed contextWindow live and hold the queued size in pendingContextWindow.
      const keepCommitted = pending && a.runtime === 'grok'
      // Keep cached context.maxTokens aligned when the app explicitly reports a new resolvedContextWindow.
      const nextContext = restartingNow
        ? null
        : typeof resolved === 'number' && resolved > 0 && a.context && a.context.maxTokens !== resolved
          ? {
              ...a.context,
              maxTokens: resolved,
              percent: a.context.usedTokens !== null ? Math.round((a.context.usedTokens / resolved) * 1000) / 10 : a.context.percent,
            }
          : a.context
      a = {
        ...a,
        contextWindow: keepCommitted ? a.contextWindow : cw,
        resolvedContextWindow: resolved,
        context: nextContext,
        contextWindowPending: pending,
        pendingContextWindow: pending ? (cw === null ? 'default' : cw) : null,
      }
      ;[key, a] = nextKey(a, 'c')
      const shown = cw === null ? 'default' : cw === 'auto' ? 'auto' : cw >= 1_000_000 && cw % 1_000_000 === 0 ? `${cw / 1_000_000}M` : `${Math.round(cw / 1000)}k`
      return pushLog(a, {
        type: 'notice',
        key,
        ts,
        level: 'info',
        text: `Context size -> ${shown}${e.applied ? ` (${e.applied})` : ''}`,
      })
    }

    default:
      return a
  }
}

// ─── the reducer ────────────────────────────────────────────────────────────

function removeAgent(state: AgentEngineState, agentId: string, at: number): AgentEngineState {
  if (!state.agents[agentId]) return { ...state, removed: { ...state.removed, [agentId]: at } }
  const agents = { ...state.agents }
  delete agents[agentId]
  return {
    ...state,
    agents,
    order: state.order.filter(id => id !== agentId),
    removed: { ...state.removed, [agentId]: at },
    focusedAgentId: state.focusedAgentId === agentId ? null : state.focusedAgentId,
    nearbyAgentId: state.nearbyAgentId === agentId ? null : state.nearbyAgentId,
  }
}

function applyEvent(state: AgentEngineState, event: EngineEvent, live: boolean): AgentEngineState {
  if (!event || typeof event.agentId !== 'string' || typeof event.kind !== 'string') return state
  const at = typeof event.ts === 'number' ? event.ts : 0
  if (event.kind === 'removed') return removeAgent(state, event.agentId, at)
  if (state.removed[event.agentId]) return state // e.g. the `exit` of an agent that was just removed

  let next = state
  if (event.kind === 'permission.resolved') {
    const requestId = (event as KnownEngineEvent & { requestId?: string | null }).requestId
    if (requestId && next.inflightDecisions[requestId]) {
      const inflightDecisions = { ...next.inflightDecisions }
      delete inflightDecisions[requestId]
      next = { ...next, inflightDecisions }
    }
  }
  if (event.kind === 'rate_limit') {
    const { v: _v, agentId: _agentId, ts: _ts, kind: _kind, ...rate } = event as KnownEngineEvent & EngineRateLimit
    next = { ...state, rateLimit: rate as EngineRateLimit }
  }
  const existing = next.agents[event.agentId]
  if (!existing && !FOLDED_KINDS.has(event.kind)) return next
  const agent = existing || createAgentState(event.agentId, at)
  const folded = foldAgentEvent(agent, event, { focused: next.focusedAgentId === event.agentId, live })
  if (folded === agent && existing) return next
  return {
    ...next,
    agents: { ...next.agents, [event.agentId]: folded },
    order: existing || folded.buildOf ? next.order : [...next.order, event.agentId],
  }
}

function sameResidents(a: MazedResident[] | undefined, b: MazedResident[]): boolean {
  const left = a || []
  if (left.length !== b.length) return false
  for (let i = 0; i < left.length; i += 1) {
    const x = left[i]
    const y = b[i]
    if (x.id !== y.id || x.name !== y.name || x.voice !== y.voice || x.role !== y.role || x.avatarUrl !== y.avatarUrl || x.status !== y.status || x.createdAt !== y.createdAt) return false
  }
  return true
}

/**
 * Put the page's Mazed residents back into the agent map. `hello` and `agents` replace the map with the engine's
 * processes; a resident has no process, so without this a reconnect would dismiss them and close their panel.
 */
function mergeMazed(state: AgentEngineState): AgentEngineState {
  const residents = state.mazedResidents || []
  const keep = new Set<string>()
  for (const resident of residents) if (resident?.id) keep.add(resident.id)

  let agents = state.agents
  let order = state.order
  const drop: string[] = []
  for (const id of Object.keys(agents)) {
    const agent = agents[id]
    if (agent?.runtime === 'mazed' && !keep.has(id)) drop.push(id)
  }
  if (drop.length) {
    agents = { ...agents }
    for (const id of drop) delete agents[id]
    const gone = new Set(drop)
    order = order.filter(id => !gone.has(id))
  }

  for (const resident of residents) {
    if (!resident?.id) continue
    const name = resident.name.trim() || 'Mazed'
    const status: EngineAgentStatus = resident.status === 'working' ? 'working' : 'idle'
    const prev = agents[resident.id]
    const same = Boolean(
      prev &&
      prev.runtime === 'mazed' &&
      prev.name === name &&
      prev.status === status &&
      prev.sessionId === resident.id &&
      prev.identity === resident.id &&
      prev.owned &&
      prev.alive &&
      prev.kind === 'owned' &&
      !prev.readOnly
    )
    if (!same) {
      if (agents === state.agents) agents = { ...agents }
      const base = prev && prev.runtime === 'mazed' ? prev : createAgentState(resident.id, resident.createdAt || Date.now())
      agents[resident.id] = {
        ...base,
        kind: 'owned',
        owned: true,
        readOnly: false,
        bridged: false,
        name,
        cwd: null,
        sessionId: resident.id,
        identity: resident.id,
        runtime: 'mazed',
        status,
        statusReason: status === 'working' ? 'on a call' : null,
        alive: true,
        hydrated: true,
      }
    }
    if (!order.includes(resident.id)) order = [...order, resident.id]
  }

  const focusedAgentId = state.focusedAgentId && agents[state.focusedAgentId] ? state.focusedAgentId : null
  const nearbyAgentId = state.nearbyAgentId && agents[state.nearbyAgentId] ? state.nearbyAgentId : null
  if (agents === state.agents && order === state.order && focusedAgentId === state.focusedAgentId && nearbyAgentId === state.nearbyAgentId) return state
  return { ...state, agents, order, focusedAgentId, nearbyAgentId }
}

export function agentEngineReducer(state: AgentEngineState, action: AgentEngineAction): AgentEngineState {
  switch (action.type) {
    case 'connection': {
      const at = action.at ?? Date.now()
      const prev = state.connection
      return {
        ...state,
        connection: {
          ...prev,
          status: action.status,
          error: action.error !== undefined ? action.error : action.status === 'open' ? null : prev.error,
          attempts: action.attempts ?? (action.status === 'open' ? 0 : prev.attempts),
          nextRetryAt: action.nextRetryAt !== undefined ? action.nextRetryAt : action.status === 'offline' ? prev.nextRetryAt : null,
          connectedAt: action.status === 'open' ? at : prev.connectedAt,
        },
      }
    }

    case 'hello': {
      const agents: Record<string, EngineAgentState> = {}
      const order: string[] = []
      for (const snap of action.agents || []) {
        if (!snap?.id) continue
        const prev = state.agents[snap.id]
        // Keep the first-seen time across reconnects so slots and attention order stay stable.
        let agent = createAgentState(snap.id, prev?.firstSeenAt ?? action.at)
        let newestTurnEnd = 0
        for (const event of action.backlog?.[snap.id] || []) {
          agent = foldAgentEvent(agent, event, { focused: false, live: false })
          if (event.kind === 'turn.end' && !event.history && typeof event.ts === 'number') newestTurnEnd = Math.max(newestTurnEnd, event.ts)
        }
        agent = applySnapshot(agent, snap, action.at)
        // A reconnect (sleep, engine restart, HMR) keeps "finished while unseen", and a turn that
        // ended while we were disconnected counts as unseen too. A fresh page load starts clean.
        const focused = state.focusedAgentId === snap.id
        const unseen = Boolean(prev) && !focused && (prev.unseen || newestTurnEnd > prev.lastEventAt)
        agent = { ...agent, unseen, attentionSince: prev && unseen ? prev.attentionSince : agent.attentionSince }
        agents[snap.id] = withAttention(agent, action.at)
        // A build's hidden observer: kept for its foreman's Build tab, never a body or a menu row.
        if (!agents[snap.id].buildOf) order.push(snap.id)
      }
      // Keep the previous slot order for agents that survived a reconnect. Mazed residents are not in this
      // snapshot (they have no process); they keep their place and mergeMazed fills their rows back in.
      const residentIds = new Set((state.mazedResidents || []).map(resident => resident.id))
      const kept = state.order.filter(id => residentIds.has(id) || (agents[id] && !agents[id].buildOf))
      const fresh = order.filter(id => !kept.includes(id))
      return mergeMazed({
        ...state,
        connection: {
          ...state.connection,
          status: 'open',
          error: null,
          attempts: 0,
          nextRetryAt: null,
          connectedAt: action.at,
          server: action.server || state.connection.server,
        },
        agents,
        order: [...kept, ...fresh],
        removed: {},
        inflightDecisions: {},
      })
    }

    case 'accounts': {
      const server = state.connection.server || {}
      return { ...state, connection: { ...state.connection, server: { ...server, accounts: action.accounts } } }
    }

    case 'network': {
      const server = state.connection.server || {}
      return { ...state, connection: { ...state.connection, server: { ...server, network: action.network } } }
    }

    case 'services': {
      const server = state.connection.server || {}
      return { ...state, connection: { ...state.connection, server: { ...server, services: action.view } } }
    }

    case 'sleeps': {
      const server = state.connection.server || {}
      return { ...state, connection: { ...state.connection, server: { ...server, sleeps: action.sleeps } } }
    }

    case 'agents': {
      const agents: Record<string, EngineAgentState> = {}
      const seen = new Set<string>()
      let removed = state.removed
      for (const snap of action.agents || []) {
        if (!snap?.id) continue
        if (removed[snap.id]) {
          // Snapshots go out after the `removed` event, so one listing the id again means the
          // engine re-created it (a hook agent whose session fired again): stop ignoring it.
          removed = { ...removed }
          delete removed[snap.id]
        }
        seen.add(snap.id)
        const prev = state.agents[snap.id]
        agents[snap.id] = prev ? applySnapshot(prev, snap, action.at) : createAgentState(snap.id, action.at, snap)
      }
      const residentIds = new Set((state.mazedResidents || []).map(resident => resident.id))
      const shown = (id: string) => residentIds.has(id) || (seen.has(id) && !agents[id]?.buildOf)
      const order = [...state.order.filter(shown), ...[...seen].filter(id => shown(id) && !state.order.includes(id))]
      return mergeMazed({
        ...state,
        agents,
        order,
        removed,
      })
    }

    case 'event':
      // A Mazed resident has no engine transcript. An event with its id must not turn the row into a Claude session.
      if ((state.mazedResidents || []).some(resident => resident.id === action.event.agentId)) return state
      return applyEvent(state, action.event, true)

    case 'subagent/focus': {
      const next = action.agentId && action.key ? { agentId: action.agentId, key: action.key } : null
      const prev = state.focusedSubagent
      if (prev === next || (prev && next && prev.agentId === next.agentId && prev.key === next.key)) return state
      return { ...state, focusedSubagent: next }
    }

    case 'history/older': {
      const agent = state.agents[action.agentId]
      if (!agent) return state
      const next = prependHistory(agent, action.events, action.from, action.done, action.anchor ?? null)
      return { ...state, agents: { ...state.agents, [agent.id]: next } }
    }

    case 'focus': {
      const id = action.agentId && state.agents[action.agentId] ? action.agentId : null
      if (id === state.focusedAgentId && (!id || !state.agents[id].unseen)) return state
      // A subagent view belongs to its parent's panel: it ends when that panel closes or another agent opens.
      const focusedSubagent = state.focusedSubagent && state.focusedSubagent.agentId === id ? state.focusedSubagent : null
      if (!id) return { ...state, focusedAgentId: null, focusedSubagent }
      const agent = state.agents[id]
      const seen = withAttention({ ...agent, unseen: false }, agent.lastEventAt)
      return { ...state, focusedAgentId: id, focusedSubagent, agents: { ...state.agents, [id]: seen } }
    }

    case 'unseen/restore': {
      let agents = state.agents
      for (const id of action.agentIds) {
        const agent = agents[id]
        if (!agent || agent.unseen || id === state.focusedAgentId) continue
        agents = { ...agents, [id]: withAttention({ ...agent, unseen: true }, action.at) }
      }
      return agents === state.agents ? state : { ...state, agents }
    }

    case 'missions/set': {
      let agents = state.agents
      for (const id of state.order) {
        const agent = agents[id]
        if (!agent) continue
        const count = Math.max(0, Math.floor(action.counts[id] || 0))
        if (count === agent.openMissions) continue
        agents = { ...agents, [id]: withAttention({ ...agent, openMissions: count }, action.at) }
      }
      return agents === state.agents ? state : { ...state, agents }
    }

    case 'nearby': {
      const id = action.agentId && state.agents[action.agentId] ? action.agentId : null
      return id === state.nearbyAgentId ? state : { ...state, nearbyAgentId: id }
    }

    case 'picker':
      return action.open === state.pickerOpen ? state : { ...state, pickerOpen: action.open }

    case 'sessions/loading':
      return { ...state, sessions: { ...state.sessions, status: 'loading', error: null } }

    case 'sessions/loaded':
      return { ...state, sessions: { status: 'ready', items: action.items, error: null, loadedAt: action.at } }

    case 'sessions/error':
      return { ...state, sessions: { ...state.sessions, status: 'error', error: action.error } }

    case 'decision/pending': {
      const has = Boolean(state.inflightDecisions[action.requestId])
      if (action.pending === has) return state
      const inflightDecisions = { ...state.inflightDecisions }
      if (action.pending) inflightDecisions[action.requestId] = action.at ?? Date.now()
      else delete inflightDecisions[action.requestId]
      return { ...state, inflightDecisions }
    }

    case 'mazed/sync':
      if (sameResidents(state.mazedResidents, action.residents)) return state
      return mergeMazed({ ...state, mazedResidents: action.residents })

    case 'reset':
      return mergeMazed({ ...createInitialAgentEngineState(), connection: state.connection, mazedResidents: state.mazedResidents || [] })

    default:
      return state
  }
}

// ─── older history (scrolling up in the thread) ──────────────────────────────

/** Where the next piece of older history ends: a transcript offset, or the line of a tool call. null: nothing older. */
export interface HistoryCursor {
  /** Transcript byte offset (null: the end of the file, for an empty thread). */
  before: number | null
  /** Tool use id of the oldest tool call, when the oldest entries have no offset (an owned agent's live turns). */
  anchor?: string
}

export function selectHistoryCursor(agent: Pick<EngineAgentState, 'log' | 'historyFrom' | 'historyStart'>): HistoryCursor | null {
  if (agent.historyStart) return null
  if (agent.historyFrom !== null) return { before: agent.historyFrom }
  const body = agent.log.filter(entry => entry.type !== 'session')
  if (!body.length) return { before: null }
  if (typeof body[0].at === 'number') {
    let min = body[0].at
    for (const entry of body) if (typeof entry.at === 'number' && entry.at < min) min = entry.at
    return { before: min }
  }
  // Not a call made inside a subagent: those are in the subagent's own transcript, not the session's, and the engine
  // would answer "that tool call is not in the transcript" every time (the owner, 28 Nov: threads that stopped at the top).
  for (const entry of body) {
    if ((entry.type === 'tool' || entry.type === 'subagent') && entry.toolUseId && !('parentToolUseId' in entry && entry.parentToolUseId)) return { before: null, anchor: entry.toolUseId }
  }
  return null
}

/**
 * Put an older piece of history above the agent's log. The piece is folded on its own (tool calls find their results
 * inside it); tool cards keep their `t:<id>` keys so one already shown is not shown twice, other keys get the piece's
 * offset as a prefix. With an anchor, the entries above the anchor's tool card are dropped first: the piece re-reads
 * them from the transcript. The session line stays on top.
 */
export function prependHistory(
  agent: EngineAgentState,
  events: EngineEvent[],
  from: number,
  done: boolean,
  anchor: string | null = null,
): EngineAgentState {
  let piece = createAgentState(agent.id, agent.firstSeenAt)
  // historyFrom set: the piece folds under the history cap, not the live one.
  piece = { ...piece, kind: agent.kind, owned: agent.owned, cwd: agent.cwd, historyFrom: from }
  for (const event of events) piece = foldAgentEvent(piece, { ...event, history: true } as EngineEvent, { focused: false, live: false })
  let log = agent.log
  if (anchor) {
    const index = log.findIndex(entry => (entry.type === 'tool' || entry.type === 'subagent') && entry.toolUseId === anchor)
    if (index > 0) log = [...log.slice(0, index).filter(entry => entry.type === 'session'), ...log.slice(index)]
  }
  let head = 0
  while (head < log.length && log[head].type === 'session') head++
  const shown = new Set(log.map(entry => entry.key))
  const older: AgentLogEntry[] = []
  // The piece counted its events from 1; all of it came before what the thread holds: its places go below the lowest
  // there (negative, and lower with each older piece), so any two entries of the thread compare (Merge Kid, 9 Dec).
  const lowest = log.reduce((min, entry) => Math.min(min, entry.order ?? min), agent.order + 1)
  const shift = lowest - 1 - piece.order
  for (const entry of piece.log) {
    if (entry.type === 'session') continue
    const key = entry.key.startsWith('t:') ? entry.key : `h${from}:${entry.key}`
    if (shown.has(key)) continue
    shown.add(key)
    // The past is finished: a call whose result lies in a newer piece is done, not running.
    const settled = entry.type === 'tool' && entry.status === 'running' ? { ...entry, status: 'done' as const } : entry
    older.push({
      ...settled,
      key,
      history: true,
      ...(settled.order !== undefined ? { order: settled.order + shift } : {}),
      ...(settled.type === 'user' && settled.takenOrder !== undefined ? { takenOrder: settled.takenOrder + shift } : {}),
    } as AgentLogEntry)
  }
  // The marker between the two stretches says the move already: the page's own "A new thread: runtime X -> Y" line goes.
  const last = older[older.length - 1]
  if (last && last.type === 'notice' && last.subtype === 'runtime-move') {
    const dup = log.findIndex((entry, i) => i >= head && entry.type === 'notice' && /^A new thread: runtime \S+ -> \S+/.test(entry.text))
    if (dup >= 0) log = [...log.slice(0, dup), ...log.slice(dup + 1)]
  }
  return {
    ...agent,
    log: [...log.slice(0, head), ...older, ...log.slice(head)],
    historyFrom: from,
    historyStart: done,
  }
}

// ─── selectors ──────────────────────────────────────────────────────────────

/** Agents that need the owner: open decision cards first, then errors. Oldest first within a group. */
export function selectAttentionQueue(state: Pick<AgentEngineState, 'agents' | 'order'>): string[] {
  const ranked: Array<{ id: string; rank: number; since: number; index: number }> = []
  state.order.forEach((id, index) => {
    const agent = state.agents[id]
    if (!agent) return
    const rank = attentionRank(agent)
    if (rank === null) return
    ranked.push({ id, rank, since: agent.attentionSince ?? agent.statusSince, index })
  })
  ranked.sort((x, y) => x.rank - y.rank || x.since - y.since || x.index - y.index)
  return ranked.map(entry => entry.id)
}

/**
 * Target for the N key: the first agent in the attention queue that is not the focused one.
 * Falls back to cycling through every agent in slot order when nobody needs attention.
 */
export function selectNextAgentForN(state: Pick<AgentEngineState, 'agents' | 'order' | 'focusedAgentId'>): string | null {
  const queue = selectAttentionQueue(state)
  const current = state.focusedAgentId
  // Round the queue: the one after the open agent (a mission stays open after he looked, so "the first one that
  // isn't open" would bounce between two).
  const at = current ? queue.indexOf(current) : -1
  const candidate = at < 0 ? queue[0] : queue[(at + 1) % queue.length]
  if (candidate && candidate !== current) return candidate
  if (queue.length) return null // only the focused agent needs attention
  const ids = state.order.filter(id => state.agents[id])
  if (!ids.length) return null
  if (!current) return ids[0]
  const index = ids.indexOf(current)
  const next = ids[(index + 1) % ids.length]
  return next === current ? null : next
}

export function isDecisionInFlight(state: Pick<AgentEngineState, 'inflightDecisions'>, requestId: string | null | undefined): boolean {
  return Boolean(requestId && state.inflightDecisions[requestId])
}

// ─── slice ──────────────────────────────────────────────────────────────────

export interface AgentEngineSlice {
  agentEngine: AgentEngineState
  agentEngineDispatch: (action: AgentEngineAction) => void
}

interface AgentEngineSliceState {
  agentEngine: AgentEngineState
}

type AgentEngineSet<TState extends AgentEngineSliceState> = (
  partial: Partial<TState> | ((state: TState) => Partial<TState>),
) => void

interface CreateAgentEngineSliceDeps<TState extends AgentEngineSliceState> {
  set: AgentEngineSet<TState>
  get: () => TState
}

export function createAgentEngineSlice<TState extends AgentEngineSliceState>({
  set,
  get,
}: CreateAgentEngineSliceDeps<TState>): AgentEngineSlice {
  return {
    agentEngine: createInitialAgentEngineState(),
    agentEngineDispatch: (action) => {
      const prev = get().agentEngine
      const next = agentEngineReducer(prev, action)
      if (next !== prev) set({ agentEngine: next } as Partial<TState>)
    },
  }
}
