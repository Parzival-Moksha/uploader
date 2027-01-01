import { runtimeWord, type EngineAgentStatus } from '../../lib/agent-engine-types'
import { effectiveStatus, hasOpenDecision, isClaudeParked, runningSubagentCount, type EngineAgentState } from '../../store/slices/agentEngineSlice'
import { permissionSign } from '../../lib/village/village-decisions'
import { watchSign } from '../../lib/village/watch-video'
import { buildAgentStatusWord } from '../../lib/village/build-agents'

/** Ring / pill colours: green working, blue finished-waiting, amber needs-decision, red error, gray idle. */
export const VILLAGE_STATUS_COLOR: Record<EngineAgentStatus, string> = {
  working: '#22c55e',
  waiting: '#3b82f6',
  'needs-decision': '#f59e0b',
  error: '#ef4444',
  idle: '#9ca3af',
}

export const VILLAGE_OBSERVED_COLOR = '#22d3ee'

export const VILLAGE_STATUS_LABEL: Record<EngineAgentStatus, string> = {
  working: 'working',
  waiting: 'idle',
  'needs-decision': 'needs you',
  error: 'stopped',
  idle: 'idle',
}

export function statusColor(status: string | null | undefined): string {
  if (status === 'helpers') return VILLAGE_HELPERS_COLOR
  // One idle colour (Hipster, 17 Dec): 'waiting' is idle with an unread reply or a question in text, and the label already says
  // idle for both; the quiet unread tick marks what is new. Blue and gray read as two states that were one.
  if (status === 'waiting') return VILLAGE_STATUS_COLOR.idle
  return VILLAGE_STATUS_COLOR[(status || 'idle') as EngineAgentStatus] || VILLAGE_STATUS_COLOR.idle
}

/**
 * Three words, the same for every agent (the owner, 5 Dec, mission agents-log): working (a turn runs), needs you (a
 * card for him, or a question in a reply to him), idle (nothing runs, nothing asked); 'stopped' when it broke. A turn
 * that ended normally is idle, read or not (the quiet tick over its head says it is new); a question in a reply to
 * another agent is not his, so idle too. Was 'finished' / 'waiting', which never meant waiting for him.
 */
export function statusLabel(agent: Pick<EngineAgentState, 'status' | 'unseen'> & { parked?: EngineAgentState['parked']; offline?: EngineAgentState['offline']; runtime?: EngineAgentState['runtime']; statusReason?: string | null; decisions?: EngineAgentState['decisions']; lastTurn?: { forOwner?: boolean } | null }): string {
  if (agent.offline) return 'waiting for the internet'
  if (isClaudeParked(agent)) return agent.parked?.movingTo ? `moving to ${runtimeWord(agent.parked.movingTo)}` : 'waiting for usage'
  if (agent.status === 'needs-decision' && agent.statusReason === 'question-text' && !(agent.decisions || []).length && agent.lastTurn?.forOwner === false) return 'idle'
  return VILLAGE_STATUS_LABEL[agent.status] || agent.status
}

/**
 * Why it needs the owner, in a few words (after "needs you" over its head and in the Agents menu), or null when it
 * doesn't: a card (permission, question, plan), a turn that ended on one, an error, or the missions it wrote.
 */
export function needsReason(agent: Pick<EngineAgentState, 'status' | 'decisions'> & { asks?: EngineAgentState['asks']; statusReason?: string | null; openMissions?: number; parked?: EngineAgentState['parked']; offline?: EngineAgentState['offline']; runtime?: EngineAgentState['runtime'] }): string | null {
  if (hasOpenDecision(agent)) {
    const card = agent.decisions[0]
    return card?.requestKind === 'question' ? 'a question' : card?.requestKind === 'plan' ? 'a plan to approve' : `permission${card?.toolName ? ` for ${card.toolName}` : ''}`
  }
  if (agent.asks?.length) return 'your Yes or No'
  if (agent.status === 'error' && !isClaudeParked(agent) && !agent.offline) return agent.statusReason ? tagReason(agent.statusReason) : 'stopped'
  return null
}

/** Its open missions, as a quiet note after its status ("· 2 missions"): they wait in Mindcraft, not on him. */
export function missionsNote(agent: { openMissions?: number }): string {
  const missions = agent.openMissions || 0
  return missions ? ` · ${missions === 1 ? '1 mission' : `${missions} missions`}` : ''
}

function tagReason(reason: string): string {
  const one = reason.replace(/\s+/g, ' ').trim()
  return one.length > 36 ? `${one.slice(0, 35)}…` : one
}

/** Gold: a video waits for him (its sign says WATCH). */
export const VILLAGE_WATCH_COLOR = '#facc15'

/** Violet: the agent itself waits or idles, but its helpers (subagents) are still working. */
export const VILLAGE_HELPERS_COLOR = '#a855f7'

export interface VillageAgentLook {
  /** An engine status, or 'helpers' (its own turn is over, its subagents still work). */
  status: string
  color: string
  label: string
  /** Subagents working right now: "×3" on a working agent's sign, the count in "helpers working (3)". */
  helpers: number
}

/** What an agent's sign, desk and menu row show: its own status, unless only its helpers are still at it. */
/** A foreman's sign while its bodiless build runs (Anorak, 2 Dec 08:33): "building", and the step when there is one. */
export function buildLabel(build: EngineAgentState['build'] | null | undefined): string | null {
  if (build?.state !== 'building') return null
  return build.step ? `building · ${build.step.length > 40 ? `${build.step.slice(0, 39)}…` : build.step}` : 'building'
}

export function villageAgentLook(agent: Pick<EngineAgentState, 'status' | 'unseen' | 'decisions' | 'subagents' | 'lastEventAt'> & { asks?: EngineAgentState['asks']; statusReason?: string | null; openMissions?: number; resumedAt?: number | null; parked?: EngineAgentState['parked']; offline?: EngineAgentState['offline']; runtime?: EngineAgentState['runtime']; build?: EngineAgentState['build']; watch?: EngineAgentState['watch']; building?: EngineAgentState['building']; lastTurn?: { forOwner?: boolean; ts?: number } | null; lastOutcomeAt?: number | null }, now?: number): VillageAgentLook {
  const status = effectiveStatus(agent)
  const helpers = runningSubagentCount(agent, now)
  // Its build runs: the sign says so for the whole build (a card for him still wins, below).
  const building = buildLabel(agent.build)
  if (building && !(agent.decisions || []).length) return { status: 'working', color: VILLAGE_STATUS_COLOR.working, label: `${building}${missionsNote(agent)}`, helpers }
  // A build agent whose build ended (one agent per video, 5 Dec): 'built', until he dismisses it.
  const built = buildAgentStatusWord({
    building: agent.building, status,
    // A live turn.end updates lastTurn. The reconnect snapshot carries lastOutcomeAt instead.
    lastTurnAt: Math.max(agent.lastTurn?.ts ?? 0, agent.lastOutcomeAt ?? 0),
  })
  if (built && status !== 'needs-decision') return built === 'failed' ? { status: 'error', color: VILLAGE_STATUS_COLOR.error, label: built, helpers } : { status: 'waiting', color: VILLAGE_STATUS_COLOR.waiting, label: built, helpers }
  // A video waiting for him (Anorak, 2 Dec 08:44): 'WATCH: <title> · until <day>', lit at home too while it waits.
  const watching = watchSign(agent.watch, now ? new Date(now) : new Date())
  if (watching && !(agent.decisions || []).length) return { status: 'waiting', color: VILLAGE_WATCH_COLOR, label: watching, helpers }
  if (helpers > 0 && (status === 'waiting' || status === 'idle')) {
    return { status: 'helpers', color: VILLAGE_HELPERS_COLOR, label: `helpers working (${helpers})`, helpers }
  }
  // Waiting on his click: the sign says what it needs, in a few plain words ("needs your yes: delete files"), from its
  // oldest open card (the owner, 26 Nov: blocked agents walk to him with it; blocked-walk.ts).
  const oldest = (agent.decisions || []).reduce<EngineAgentState['decisions'][number] | null>((first, card) => (!first || card.receivedAt < first.receivedAt ? card : first), null)
  // A request standing on it that only his Yes or No answers: said as plainly, after a card that stops it.
  if (!oldest && agent.asks?.length) return { status, color: statusColor(status), label: `needs your Yes or No${missionsNote(agent)}`, helpers }
  if (oldest) return { status, color: statusColor(status), label: `${permissionSign(oldest)}${missionsNote(agent)}`, helpers }
  // The engine restarted while it worked and told it to carry on: say so while that turn runs.
  const resumed = status === 'working' && agent.resumedAt ? ' · resumed' : ''
  // Needs you: why, in a few words. Working with a mission out: it says so too.
  const reason = needsReason(agent)
  const why = reason ? ` · ${reason}` : ''
  return { status, color: statusColor(status), label: `${statusLabel({ status, unseen: agent.unseen, parked: agent.parked, offline: agent.offline, runtime: agent.runtime, statusReason: agent.statusReason, decisions: agent.decisions, lastTurn: agent.lastTurn })}${resumed}${why}${missionsNote(agent)}`, helpers }
}

/** Agents the Oasis runs, and desktop-app sessions running the Oasis plugin (bridged), get a text box; one that could not be built takes no message. */
export function canTalkTo(agent: (Pick<EngineAgentState, 'owned' | 'bridged'> & Partial<Pick<EngineAgentState, 'unbuilt'>>) | null | undefined): boolean {
  return Boolean(agent && !agent.unbuilt && (agent.owned || agent.bridged))
}

export function agentDisplayName(agent: Pick<EngineAgentState, 'name' | 'title' | 'id'>): string {
  const name = (agent.name || '').trim()
  if (name && !/^observe [0-9a-f]{8}$/i.test(name) && !/^hook [0-9a-f]{8}$/i.test(name)) return name
  return (agent.title || name || agent.id).slice(0, 40)
}

export function modelLabel(agent: Pick<EngineAgentState, 'resolvedModel' | 'model'>): string {
  const raw = agent.resolvedModel || agent.model || ''
  if (!raw) return 'default model'
  return raw.replace(/^claude-/, '').replace(/-\d{8}$/, '')
}

export function formatAgo(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 90) return `${s}s ago`
  if (s < 5400) return `${Math.round(s / 60)}m ago`
  if (s < 129600) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

export function formatTokens(value: number | null | undefined): string {
  if (value === null || value === undefined) return '?'
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 ? 1 : 0)}M`
  // Under ten thousand one decimal (a turn's 1.8k tokens written), whole thousands above (a context's 124k).
  if (value >= 10_000) return `${Math.round(value / 1000)}k`
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return String(value)
}

export function formatCost(value: number | null | undefined): string {
  if (value === null || value === undefined) return ''
  return value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`
  return `${bytes} B`
}

/** Last path segment of a working directory, for compact labels. */
export function cwdLabel(cwd: string | null | undefined): string {
  if (!cwd) return ''
  const parts = cwd.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] || cwd
}

// ─── type: readable yet epic (the owner: the old Courier was "too wide, too lame") ─────────────────

/** Body text: Space Grotesk (self-hosted by next/font), a geometric sans with character that stays readable in long threads. */
export const VILLAGE_FONT_BODY = 'var(--font-space-grotesk), "Space Grotesk", "Segoe UI", system-ui, "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
/** Names and labels: Bahnschrift, the condensed DIN that ships with Windows (road signs, game HUDs). */
export const VILLAGE_FONT_DISPLAY = 'Bahnschrift, "Barlow Condensed", var(--font-space-grotesk), "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'

/**
 * On a panel's root: small caps labels (every `uppercase`) in the condensed display face, code in JetBrains Mono
 * (not the browser's Courier). Names get VILLAGE_FONT_DISPLAY directly.
 */
export const VILLAGE_TYPE_CLASS = [
  '[&_.uppercase]:[font-family:Bahnschrift,var(--font-space-grotesk),sans-serif]',
  '[&_.uppercase]:[font-stretch:semi-condensed]',
  '[&_.font-mono]:[font-family:var(--font-jetbrains-mono),Consolas,monospace]',
  '[&_code]:[font-family:var(--font-jetbrains-mono),Consolas,monospace]',
  '[&_pre]:[font-family:var(--font-jetbrains-mono),Consolas,monospace]',
].join(' ')
