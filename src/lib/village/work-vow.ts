// ░▒▓ WORK VOW — the Mindcraft counter: time worked in the Oasis, per day, turned into XP ▓▒░
// Pure: no fs, no DOM. The server keeps the file (work-vow-server.ts), the page reports in small
// steps (work-vow-client.ts).
//
// The rule (updated 2026-12-10, owner):
//   the owner earns minutes × valor × missionMultiplier(priority) on missions (10× priority, at least 1×),
//   minutes × 1 with an agent or in Mindcraft, and minutes × 0.7 just being in the Oasis;
//   an agent earns its working minutes at 1 XP a minute.

import { missionMultiplier } from './mission-xp'
import { commitInWindow, commitStateAt, endRun, runElapsed, runIsDue, type Commitment, type RunResult, type RunState } from './own-mission'
import { awakeIntervals, awakeMsBetween, mergeSleepSpans, SLEEP_KEEP_MS, SLEEP_MAX_SPANS, type SleepSpan } from './sleep-clock'

export const WORK_VALOR = { mission: 1, agent: 1, mindcraft: 1, free: 0.7 }
/** No key, mouse, walking or dictation for this long: the counter stops. */
export const WORK_IDLE_MS = 3 * 60 * 1000
/** The page reports this often. */
export const WORK_BEAT_MS = 15_000
/** A tab that hasn't reported for this long has gone: another tab may count. */
export const WORK_HOLDER_STALE_MS = 50_000
export const WORK_RULE = 'Your time on a mission counts at its multiplier (10× priority, at least 1×), with an agent or in Mindcraft at 1×, and in the Oasis with nothing in focus at 0.7×. A committed day that is hit counts double; a committed day that is missed costs 7 XP for every missing minute.'
/** The same rule for someone who made no vow: no stakes. */
export const WORK_RULE_NO_VOW = 'Your time on a mission counts at its multiplier (10× priority, at least 1×), with an agent or in Mindcraft at 1×, and in the Oasis with nothing in focus at 0.7×.'

/**
 * A commitment, the first Mindcraft's way (v0.1, 2025): what you commit to counts double, and what
 * you don't deliver costs ten times the missing minutes. Here: so many seconds a day, from a day to
 * a day, of any time in the Oasis or of one mission's time.
 */
export interface WorkVow {
  /** First and last day, local dates. */
  from: string
  to: string
  dailySeconds: number
  /** A day that is hit earns its XP times this (the counted time's XP). Default 2. */
  multiplier?: number
  /** A day that is missed costs the missing minutes times this, at the free-time rate (0.7 XP a minute). Default 10. */
  penaltyFactor?: number
  /** Only this mission's time counts (a commitment to a mission); none: all time in the Oasis. */
  mission?: string
  label?: string
}

export const COMMIT_MULTIPLIER = 2
export const COMMIT_PENALTY_FACTOR = 10

/** The owner's vow of 2026-11-16: three hours a day until the move to Vienna. */
export const DEFAULT_VOW: WorkVow = { from: '2026-11-16', to: '2026-11-22', dailySeconds: 3 * 3600, multiplier: COMMIT_MULTIPLIER, penaltyFactor: COMMIT_PENALTY_FACTOR, label: 'At least three hours a day in the Oasis' }

export interface WorkMissionTime {
  title: string
  /** The mission's priority while it was worked on (the latest). */
  priority: number
  seconds: number
  xp: number
  /** Of those seconds, the ones counted while he had pressed Start on this lane's mission. `seconds` is by file name, so two
   *  same-named files share it; what was counted with no lane is in neither. */
  lanes?: { carbon?: number; silicon?: number }
}

/** The owner's time with one agent open (whatever it earned: mission time or agent time). */
export interface WorkAgentTime {
  name: string
  seconds: number
  xp: number
}

/** An agent's own working hours on a day: its turns minus the waiting on helpers, and its helpers' time. */
export interface AgentHours {
  name: string
  ownSeconds: number
  helperSeconds: number
  turns: number
  helpers: number
  /**
   * Machine hours (Anorak, 1 Dec: "count the job's own minutes under the foreman, marked as such"): jobs this agent
   * started and watched (detach.mjs: a render, the Daily Pill's pipeline) ran this long. Shown apart; no XP.
   */
  machineSeconds?: number
  machineJobs?: number
  /** Working minutes × the priority of the mission it was on. */
  xp: number
  /** The mission its latest minutes counted on, and that mission's priority (its XP rate per minute). */
  mission?: string
  priority?: number
  /** Its seconds per mission this day, by mission file. */
  missions?: Record<string, number>
  /** When its latest work on each mission ended (ms), by mission file (Mindcraft's "in hand" = the last 48 hours, 9 Dec). */
  missionsAt?: Record<string, number>
}

export interface WorkDay {
  freeSeconds: number
  freeXp: number
  /** Time with an agent open and no mission: valor 1, no priority. */
  agentSeconds?: number
  agentXp?: number
  /** By mission file. */
  missions: Record<string, WorkMissionTime>
  /** The owner's time by agent (a second view of the same seconds, not added to the total). */
  agents?: Record<string, WorkAgentTime>
  /** The agents' own working hours, by agent. */
  hours?: Record<string, AgentHours>
  /** Time added by hand (the counter was broken, work away from the Oasis), each with its reason. */
  manual?: WorkManualEntry[]
  /** Which page the counted seconds came from: the tab id, its seconds, first and last report, the browser. */
  tabs?: Record<string, WorkTabRecord>
  /** His own missions that ended this day (started from Mindcraft's small panel). */
  runs?: WorkRunRecord[]
  /** XP from committed missions kept this day (their bonus on top of their minutes). */
  commitBonusXp?: number
  /** XP for the first quests finished this day (a newcomer's chain, src/lib/first-quests): each quest once, ever. */
  questXp?: WorkQuestXp[]
  /**
   * Time put back after the book was lost (24 Nov: a test run overwrote it), from the figures recorded elsewhere: his
   * seconds and XP, and the agents' seconds (also in `hours` as "Agents, rebuilt"), each with where it came from.
   */
  rebuilt?: { seconds: number; xp: number; agentSeconds: number; source: string }
}

export interface WorkTabRecord {
  seconds: number
  /** First and last report that put seconds in (ms). */
  from: number
  to: number
  /** The browser, from its user agent: "Edge 131", "Chrome 131 headless". */
  client?: string
}

export interface WorkQuestXp { id: string; title: string; xp: number; at: number }

/**
 * XP granted by the owner's key for a landed pull request on an Online Mission.
 * Stored separately from `days` (counted work time) so counted time stays pure while this XP still
 * raises the player's own level and appears as its own line in CharacterMenu.
 * Numbers + mission ID only — never stranger-authored text.
 */
export interface WorkOnlineMissionXp {
  id: string
  num: number
  prNumber: number
  xp: number
  awardedAt: number
  at: number
  date: string
}

/** Local anti-inflation caps: an online server's word alone cannot raise a player's level unchecked. */
export const ONLINE_MISSION_XP_PER_MISSION_MAX = 1000
export const ONLINE_MISSION_XP_DAILY_MAX = 1000
export const ONLINE_MISSION_XP_WEEKLY_MAX = 3000
export const ONLINE_MISSION_XP_ID_SHAPE = /^[A-Za-z0-9_-]{8,64}$/

export type OnlineMissionXpStatus = 'awarded' | 'duplicate' | 'capped-day' | 'capped-week' | 'invalid'
export type OnlineMissionXpOutcome =
  | { file: WorkFile; status: 'awarded'; awarded: true }
  | { file: WorkFile; status: Exclude<OnlineMissionXpStatus, 'awarded'>; awarded: false }

export interface WorkManualEntry {
  seconds: number
  xp: number
  reason: string
  /** When it was entered (ms). */
  at: number
}

/** Which list a mission is in: a question for him (docs/questions) or the agents' (docs/missions). Two files may share a name. */
export type WorkLane = 'carbon' | 'silicon'
/** The owner's seconds on each mission over every day; `carbon` / `silicon` are the ones a Start counted for that list. */
export type MissionSpent = Record<string, { seconds: number; carbon?: number; silicon?: number }>
export function missionSpent(file: WorkFile, twins: ReadonlySet<string> = new Set()): MissionSpent {
  const out: MissionSpent = {}
  for (const day of Object.values(file.days)) {
    for (const [key, mission] of Object.entries(day.missions)) {
      const total = out[key] || (out[key] = { seconds: 0 })
      total.seconds += mission.seconds
      if (mission.lanes?.carbon) total.carbon = (total.carbon || 0) + mission.lanes.carbon
      if (mission.lanes?.silicon) total.silicon = (total.silicon || 0) + mission.lanes.silicon
    }
  }
  // A name that is a mission in both lists keeps only what is marked: unmarked old time cannot be told apart.
  for (const [key, total] of Object.entries(out)) if (twins.has(key)) total.seconds = (total.carbon || 0) + (total.silicon || 0)
  return out
}
/** One list's mission. The total by file name, unless time is marked for a same-named one of the other list: then only
 *  this list's marked time, so unmarked time is never counted twice (Merge Goat on c6c3f07d). Old unmarked time cannot
 *  be assigned: for a name the server knows is in both lists (missionSpent's `twins`) neither list shows it. */
export function spentOn(spent: MissionSpent | undefined, file: string, lane: WorkLane): number {
  const entry = spent?.[file]
  if (!entry) return 0
  return (lane === 'carbon' ? entry.silicon : entry.carbon) ? entry[lane] || 0 : entry.seconds
}
/** The lane of the mission being counted: its own, an own run's (always a question for him), else not known. */
export function activeLane(active: WorkActive | null | undefined): WorkLane | null {
  return active?.lane ?? (active?.run ? 'carbon' : null)
}
/** Do his seconds go to a mission other than this one? (A paused own run takes none, so then they do not.) */
export function creditedElsewhere(active: WorkActive | null | undefined, file: string, lane: WorkLane): boolean {
  return Boolean(active && !active.run?.pausedAt && !activeIsMission(active, file, lane))
}
/** Is this the mission being counted? An own run is always a question for him; a record with no lane is taken as asked. */
export function activeIsMission(active: WorkActive | null | undefined, file: string, lane: WorkLane): boolean {
  if (!active || active.file !== file) return false
  return (active.lane ?? (active.run ? 'carbon' : lane)) === lane
}

export interface WorkActive {
  lane?: WorkLane
  file: string
  title: string
  priority: number
  /** ms */
  startedAt: number
  /** His own mission from Mindcraft's small panel: a timer (own-mission.ts). Absent: "work on this" on a card. */
  run?: RunState
}

/** A run of his own mission, as the day keeps it. */
export type WorkRunRecord = Omit<RunResult, 'line'>

export interface WorkFile {
  v: 1
  /** His commitment (the owner's vow); null for anyone who made none: no target, no week, no stakes. */
  vow: WorkVow | null
  /** More commitments, e.g. to one mission (`mission` set). */
  commitments?: WorkVow[]
  /** By local date, `2026-11-16`. */
  days: Record<string, WorkDay>
  /** The mission being worked on (survives a reload). */
  active: WorkActive | null
  /** The one tab that counts, and the moment up to which its time is in the book. */
  holder: { tab: string; seq: number; at: number; client?: string } | null
  /** The tab that last let go (it was closing): a late report from it must not take the place back. */
  released?: string
  /** The last report number that tab had sent when it let go: anything newer proves the page is still there. */
  releasedSeq?: number
  /** What the owner can change in Mindcraft. */
  settings?: { freeValor?: number }
  /**
   * The owner's old Profile XP (from building, quests, logins), taken once when his XP became Mindcraft XP
   * (2026-11-19, "fold in"). His Profile level from then on = this balance + his Mindcraft XP.
   */
  profileFold?: { oldXp: number; at: number }
  /** When the agent engine last reported agent work (or its heartbeat): while recent, pages don't relay. */
  engineReportAt?: number
  /** The mission an agent said it is working on, by agent name (lower case): wins over the missions' `who`. */
  agentMissions?: Record<string, string>
  /** The last own mission that ended: the counter shows its result for a while. */
  lastRun?: RunResult
  /**
   * Seconds per clock hour (local, "2026-11-24T14"), his (c) and the agents' (s), for Mindcraft's 24-hour chart
   * (the owner, 2026-11-24: "an hourly graph... the last twenty-four hours"). Kept for HOURLY_KEEP_DAYS days.
   */
  hourly?: Record<string, { c: number; s: number }>
  /** When the hourly record began (ms): the hours before it come from the transcripts, marked rebuilt. */
  hourlySince?: number
  /** His missions committed for a day and a time (own-mission.ts). */
  commits?: Commitment[]
  /** Agent hours: the latest event booked per agent and kind, so a replayed or doubled event is not booked twice. */
  marks?: Record<string, number>
  /** Landed online-mission PR XP: separate from counted work time, capped locally, once ever per mission ID. */
  onlineMissionXp?: WorkOnlineMissionXp[]
  /** Recent PC sleep / hibernation spans detected from wall-clock jumps: never counted as work or XP. */
  sleeps?: SleepSpan[]
}

export function emptyWorkFile(): WorkFile {
  // Nobody has a vow until he makes one (a new Oasis counts time, no stakes).
  return { v: 1, vow: null, days: {}, active: null, holder: null }
}

function parseRun(value: unknown): WorkRunRecord | null {
  const r = value as Partial<WorkRunRecord> | null
  if (!r || typeof r !== 'object' || typeof r.file !== 'string' || typeof r.title !== 'string') return null
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)
  return { file: r.file, title: r.title, plannedSeconds: n(r.plannedSeconds) || null, seconds: n(r.seconds), counted: n(r.counted), away: n(r.away), kept: r.kept === true, xp: n(r.xp), startedAt: n(r.startedAt), endedAt: n(r.endedAt), told: typeof r.told === 'string' ? r.told : '', ...(n(r.bonusXp) ? { bonusXp: n(r.bonusXp), bonusPct: n(r.bonusPct) } : {}), ...(r.done === true ? { done: true } : {}) }
}

/** A file from disk, made safe: anything missing or odd is dropped, never the days that are fine. */
export function parseWorkFile(value: unknown): WorkFile {
  const file = emptyWorkFile()
  if (!value || typeof value !== 'object') return file
  const raw = value as Partial<WorkFile>
  const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0)
  const vow = (v: unknown): WorkVow | null => {
    const c = v as Partial<WorkVow> | null
    if (!c || typeof c !== 'object' || typeof c.from !== 'string' || typeof c.to !== 'string' || !num(c.dailySeconds)) return null
    return {
      from: c.from,
      to: c.to,
      dailySeconds: c.dailySeconds as number,
      multiplier: typeof c.multiplier === 'number' && c.multiplier >= 1 ? c.multiplier : COMMIT_MULTIPLIER,
      penaltyFactor: typeof c.penaltyFactor === 'number' && c.penaltyFactor >= 0 ? c.penaltyFactor : COMMIT_PENALTY_FACTOR,
      ...(typeof c.mission === 'string' && c.mission ? { mission: c.mission } : {}),
      ...(typeof c.label === 'string' && c.label ? { label: c.label } : {}),
    }
  }
  file.vow = vow(raw.vow)
  if (file.vow && !file.vow.label) file.vow.label = DEFAULT_VOW.label
  const more = (Array.isArray(raw.commitments) ? raw.commitments : []).map(vow).filter((c): c is WorkVow => c !== null)
  if (more.length) file.commitments = more
  for (const [date, day] of Object.entries(raw.days || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !day || typeof day !== 'object') continue
    const missions: Record<string, WorkMissionTime> = {}
    for (const [key, m] of Object.entries(day.missions || {})) {
      if (m && typeof m === 'object') missions[key] = { title: String(m.title || key), priority: num(m.priority), seconds: num(m.seconds), xp: num(m.xp) }
      if (m?.lanes && typeof m.lanes === 'object') missions[key].lanes = { carbon: num(m.lanes.carbon), silicon: num(m.lanes.silicon) }
    }
    const parsed: WorkDay = { freeSeconds: num(day.freeSeconds), freeXp: num(day.freeXp), missions }
    if (num(day.agentSeconds)) {
      parsed.agentSeconds = num(day.agentSeconds)
      parsed.agentXp = num(day.agentXp)
    }
    for (const [key, a] of Object.entries(day.agents || {})) {
      if (a && typeof a === 'object') (parsed.agents ||= {})[key] = { name: String(a.name || key), seconds: num(a.seconds), xp: num(a.xp) }
    }
    for (const [key, h] of Object.entries(day.hours || {})) {
      if (h && typeof h === 'object') (parsed.hours ||= {})[key] = { name: String(h.name || key), ownSeconds: num(h.ownSeconds), helperSeconds: num(h.helperSeconds), turns: num(h.turns), helpers: num(h.helpers), xp: num(h.xp), ...(num(h.machineSeconds) ? { machineSeconds: num(h.machineSeconds), machineJobs: num(h.machineJobs) } : {}), ...(typeof h.mission === 'string' && h.mission ? { mission: h.mission } : {}), ...(typeof h.priority === 'number' ? { priority: num(h.priority) } : {}), ...(h.missions && typeof h.missions === 'object' ? { missions: Object.fromEntries(Object.entries(h.missions).filter(([, v]) => num(v)).map(([k, v]) => [k, num(v)])) } : {}), ...(h.missionsAt && typeof h.missionsAt === 'object' ? { missionsAt: Object.fromEntries(Object.entries(h.missionsAt).filter(([, v]) => num(v)).map(([k, v]) => [k, num(v)])) } : {}) }
    }
    for (const m of Array.isArray(day.manual) ? day.manual : []) {
      if (m && typeof m === 'object' && num(m.seconds)) (parsed.manual ||= []).push({ seconds: num(m.seconds), xp: num(m.xp), reason: String(m.reason || ''), at: num(m.at) })
    }
    for (const [tab, t] of Object.entries(day.tabs || {})) {
      if (t && typeof t === 'object' && num(t.seconds)) (parsed.tabs ||= {})[tab] = { seconds: num(t.seconds), from: num(t.from), to: num(t.to), ...(typeof t.client === 'string' && t.client ? { client: t.client } : {}) }
    }
    if (num(day.commitBonusXp)) parsed.commitBonusXp = num(day.commitBonusXp)
    // The first quests' XP (addQuestXp). Without this every read of the book dropped it, and the next write lost it:
    // the profile showed 0 and only the last booked quest survived (Hustler's 0.7.3 gate, 30 Nov).
    for (const q of Array.isArray(day.questXp) ? day.questXp : []) {
      if (q && typeof q === 'object' && typeof q.id === 'string' && q.id && num(q.xp)) (parsed.questXp ||= []).push({ id: q.id, title: String(q.title || q.id), xp: num(q.xp), at: num(q.at) })
    }
    if (day.rebuilt && typeof day.rebuilt === 'object') parsed.rebuilt = { seconds: num(day.rebuilt.seconds), xp: num(day.rebuilt.xp), agentSeconds: num(day.rebuilt.agentSeconds), source: String(day.rebuilt.source || 'rebuilt') }
    for (const r of Array.isArray(day.runs) ? day.runs : []) {
      const run = parseRun(r)
      if (run) (parsed.runs ||= []).push(run)
    }
    file.days[date] = parsed
  }
  if (raw.active && typeof raw.active.file === 'string') {
    file.active = { file: raw.active.file, title: String(raw.active.title || raw.active.file), priority: num(raw.active.priority), startedAt: num(raw.active.startedAt) }
    if (raw.active.lane === 'carbon' || raw.active.lane === 'silicon') file.active.lane = raw.active.lane
    const run = raw.active.run as Partial<RunState> | undefined
    if (run && typeof run === 'object') {
      file.active.run = {
        plannedSeconds: num(run.plannedSeconds) || null,
        notify: typeof run.notify === 'string' && run.notify ? run.notify : null,
        pausedAt: num(run.pausedAt) || null,
        pausedMs: num(run.pausedMs),
        counted: num(run.counted),
        ...(run.commit && typeof run.commit.id === 'string' ? { commit: { id: run.commit.id, bonusPct: num(run.commit.bonusPct) } } : {}),
        ...(typeof run.forFile === 'string' && run.forFile ? { forFile: run.forFile } : {}),
        ...(num(run.nowBonusPct) ? { nowBonusPct: num(run.nowBonusPct) } : {}),
      }
    }
  }
  for (const [hour, h] of Object.entries(raw.hourly || {})) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}$/.test(hour) && h && typeof h === 'object') (file.hourly ||= {})[hour] = { c: num(h.c), s: num(h.s) }
  }
  if (num(raw.hourlySince)) file.hourlySince = num(raw.hourlySince)
  for (const c of Array.isArray(raw.commits) ? raw.commits : []) {
    if (!c || typeof c.id !== 'string' || typeof c.file !== 'string' || !num(c.at) || !num(c.minutes)) continue
    const state = (['pending', 'started', 'kept', 'missed', 'cancelled'] as const).find(s => s === c.state) || 'pending'
    ;(file.commits ||= []).push({ id: c.id, file: c.file, title: String(c.title || c.file), at: num(c.at), minutes: num(c.minutes), madeAt: num(c.madeAt), bonusPct: num(c.bonusPct), notify: typeof c.notify === 'string' && c.notify ? c.notify : null, state, ...(num(c.startedAt) ? { startedAt: num(c.startedAt) } : {}), ...(num(c.remindedAt) ? { remindedAt: num(c.remindedAt) } : {}), ...(num(c.bonusXp) ? { bonusXp: num(c.bonusXp) } : {}) })
  }
  const last = raw.lastRun ? parseRun(raw.lastRun) : null
  if (last) file.lastRun = { ...last, line: typeof raw.lastRun?.line === 'string' ? raw.lastRun.line : '' }
  if (typeof raw.released === 'string') file.released = raw.released
  if (typeof raw.engineReportAt === 'number' && raw.engineReportAt > 0) file.engineReportAt = raw.engineReportAt
  if (typeof raw.releasedSeq === 'number') file.releasedSeq = raw.releasedSeq
  if (raw.profileFold && typeof raw.profileFold === 'object' && typeof raw.profileFold.oldXp === 'number' && raw.profileFold.oldXp >= 0) file.profileFold = { oldXp: Math.floor(raw.profileFold.oldXp), at: num(raw.profileFold.at) }
  if (raw.settings && typeof raw.settings.freeValor === 'number' && raw.settings.freeValor >= 0 && raw.settings.freeValor <= 1) file.settings = { freeValor: raw.settings.freeValor }
  if (raw.agentMissions && typeof raw.agentMissions === 'object') {
    for (const [name, mission] of Object.entries(raw.agentMissions)) if (typeof mission === 'string' && mission) (file.agentMissions ||= {})[name] = mission
  }
  if (raw.marks && typeof raw.marks === 'object') {
    for (const [key, ts] of Object.entries(raw.marks)) if (num(ts)) (file.marks ||= {})[key] = ts as number
  }
  if (Array.isArray(raw.onlineMissionXp)) {
    const seen = new Set<string>()
    for (const entry of raw.onlineMissionXp) {
      if (!entry || typeof entry !== 'object') continue
      const id = typeof entry.id === 'string' ? entry.id : ''
      const date = typeof entry.date === 'string' ? entry.date : ''
      const mNum = typeof entry.num === 'number' && Number.isSafeInteger(entry.num) && entry.num >= 1 ? entry.num : 0
      const pr = typeof entry.prNumber === 'number' && Number.isSafeInteger(entry.prNumber) && entry.prNumber >= 1 ? entry.prNumber : 0
      const xp = typeof entry.xp === 'number' && Number.isSafeInteger(entry.xp) && entry.xp >= 1 && entry.xp <= ONLINE_MISSION_XP_PER_MISSION_MAX ? entry.xp : 0
      const awardedAt = num(entry.awardedAt)
      if (!ONLINE_MISSION_XP_ID_SHAPE.test(id) || seen.has(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !mNum || !pr || !xp || !awardedAt) continue
      seen.add(id)
      ;(file.onlineMissionXp ||= []).push({ id, num: mNum, prNumber: pr, xp, awardedAt, at: num(entry.at), date })
    }
  }
  if (Array.isArray(raw.sleeps)) {
    const merged = mergeSleepSpans(raw.sleeps)
    if (merged.length) file.sleeps = merged.slice(-SLEEP_MAX_SPANS)
  }
  if (raw.holder && typeof raw.holder.tab === 'string') file.holder = { tab: raw.holder.tab, seq: num(raw.holder.seq), at: num(raw.holder.at), ...(typeof raw.holder.client === 'string' ? { client: raw.holder.client } : {}) }
  return file
}

// ─── days ───────────────────────────────────────────────────────────────────

/** Minutes to add to UTC for local time (Vienna in November: 60). Default: this machine's. */
export function localOffsetMinutes(ms: number): number {
  return -new Date(ms).getTimezoneOffset()
}

/** A day ends at 04:20 local, not at midnight (the owner: "I usually work past midnight"). */
export const DAY_START_MS = (4 * 60 + 20) * 60_000

/** The day a moment belongs to: `2026-11-16` runs from 04:20 on the 16th to 04:20 on the 17th, local time. */
export function localDay(ms: number, offsetMinutes = localOffsetMinutes(ms)): string {
  return new Date(ms + offsetMinutes * 60_000 - DAY_START_MS).toISOString().slice(0, 10)
}

/** The first moment of the day that `ms` falls in (04:20 local). */
export function localMidnight(ms: number, offsetMinutes = localOffsetMinutes(ms)): number {
  const shifted = ms + offsetMinutes * 60_000 - DAY_START_MS
  return shifted - (((shifted % 86_400_000) + 86_400_000) % 86_400_000) - offsetMinutes * 60_000 + DAY_START_MS
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

function manualSeconds(day: WorkDay | undefined): number {
  return (day?.manual || []).reduce((sum, m) => sum + m.seconds, 0)
}

/**
 * Add time to a day by hand, with a reason; it counts like counted time (valor 1 unless given) and
 * stays marked as manual everywhere it shows. At most a day's worth per entry.
 */
/** A first quest's XP, once ever (a replay of the chain pays nothing again). */
export function addQuestXp(input: WorkFile, entry: { date: string; id: string; title: string; xp: number }, now: number): { file: WorkFile; awarded: boolean } {
  const xp = Math.floor(entry.xp)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || !entry.id || !(xp > 0) || xp > 1000) return { file: input, awarded: false }
  if (Object.values(input.days).some(day => (day.questXp || []).some(q => q.id === entry.id))) return { file: input, awarded: false }
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  const day = file.days[entry.date] || (file.days[entry.date] = { freeSeconds: 0, freeXp: 0, missions: {} })
  ;(day.questXp ||= []).push({ id: entry.id, title: entry.title.replace(/\s+/g, ' ').trim().slice(0, 120), xp, at: now })
  return { file, awarded: true }
}

/**
 * Book landed online-mission PR XP into the local work book, separate from counted work time.
 * Enforces once-ever per mission ID, per-mission cap (<= 1000), local-day cap (<= 1000), and rolling
 * 7-day cap (<= 3000) so an online server's word alone cannot inflate a player's level.
 */
export function addOnlineMissionXp(
  input: WorkFile,
  entry: { date: string; id: string; num: number; prNumber: number; xp: number; awardedAt: number },
  now: number,
): OnlineMissionXpOutcome {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    || typeof entry.id !== 'string'
    || !ONLINE_MISSION_XP_ID_SHAPE.test(entry.id)
    || !Number.isSafeInteger(entry.num) || entry.num < 1
    || !Number.isSafeInteger(entry.prNumber) || entry.prNumber < 1
    || !Number.isSafeInteger(entry.xp) || entry.xp < 1 || entry.xp > ONLINE_MISSION_XP_PER_MISSION_MAX
    || typeof entry.awardedAt !== 'number' || !Number.isFinite(entry.awardedAt) || entry.awardedAt <= 0
  ) {
    return { file: input, status: 'invalid', awarded: false }
  }
  const existing = input.onlineMissionXp || []
  if (existing.some(item => item.id === entry.id)) {
    return { file: input, status: 'duplicate', awarded: false }
  }
  const dayTotal = existing.reduce((sum, item) => (item.date === entry.date ? sum + item.xp : sum), 0)
  if (dayTotal + entry.xp > ONLINE_MISSION_XP_DAILY_MAX) {
    return { file: input, status: 'capped-day', awarded: false }
  }
  const weekStart = addDays(entry.date, -6)
  const weekTotal = existing.reduce((sum, item) => (item.date >= weekStart && item.date <= entry.date ? sum + item.xp : sum), 0)
  if (weekTotal + entry.xp > ONLINE_MISSION_XP_WEEKLY_MAX) {
    return { file: input, status: 'capped-week', awarded: false }
  }
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  ;(file.onlineMissionXp ||= []).push({
    id: entry.id,
    num: entry.num,
    prNumber: entry.prNumber,
    xp: entry.xp,
    awardedAt: entry.awardedAt,
    at: now,
    date: entry.date,
  })
  return { file, status: 'awarded', awarded: true }
}

/** Total landed online-mission PR XP and mission count (separate from counted work time). */
export function onlineMissionXpSummary(file: Pick<WorkFile, 'onlineMissionXp'>): { xp: number; count: number } {
  const list = file.onlineMissionXp || []
  let xp = 0
  for (const item of list) xp += item.xp
  return { xp, count: list.length }
}

export function addManualTime(input: WorkFile, entry: { date: string; seconds: number; reason: string; valor?: number; multiplier?: number }, now: number): WorkFile {
  const seconds = Math.floor(entry.seconds)
  const reason = entry.reason.replace(/\s+/g, ' ').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.date) || !(seconds > 0) || seconds > 86_400 || !reason) return input
  const valor = typeof entry.valor === 'number' && entry.valor >= 0 && entry.valor <= 2 ? entry.valor : 1
  const mult = typeof entry.multiplier === 'number' && Number.isFinite(entry.multiplier) && entry.multiplier >= 1 && entry.multiplier <= 100 ? entry.multiplier : 1
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  const day = file.days[entry.date] || (file.days[entry.date] = { freeSeconds: 0, freeXp: 0, missions: {} })
  ;(day.manual ||= []).push({ seconds, xp: xpFor(seconds, valor, 0) * mult, reason: reason.slice(0, 200), at: now })
  return file
}

/** Take a manual entry back (by its place in the day's list). */
export function removeManualTime(input: WorkFile, date: string, index: number): WorkFile {
  if (!input.days[date]?.manual?.[index]) return input
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  file.days[date].manual?.splice(index, 1)
  if (!file.days[date].manual?.length) delete file.days[date].manual
  return file
}

export function daySeconds(day: WorkDay | undefined): number {
  if (!day) return 0
  return day.freeSeconds + (day.agentSeconds || 0) + manualSeconds(day) + (day.rebuilt?.seconds || 0) + Object.values(day.missions).reduce((sum, mission) => sum + mission.seconds, 0)
}

function rawDayXp(day: WorkDay | undefined): number {
  if (!day) return 0
  return day.freeXp + (day.agentXp || 0) + (day.commitBonusXp || 0) + (day.rebuilt?.xp || 0) + (day.manual || []).reduce((sum, m) => sum + m.xp, 0) + (day.questXp || []).reduce((sum, q) => sum + q.xp, 0) + Object.values(day.missions).reduce((sum, mission) => sum + mission.xp, 0)
}

export function dayXp(day: WorkDay | undefined): number {
  return Math.round(rawDayXp(day) * 10) / 10
}

/** Valor for time with nothing in focus: 0.7 unless the owner set another (Mindcraft setting). */
export function freeValor(file: Pick<WorkFile, 'settings'>): number {
  const value = file.settings?.freeValor
  return typeof value === 'number' && value >= 0 && value <= 1 ? value : WORK_VALOR.free
}

/** XP for seconds of one kind of time. */
export function xpFor(seconds: number, valor: number, priority: number): number {
  return (seconds / 60) * valor * (1 + Math.max(0, priority))
}

// ─── counting on the page ───────────────────────────────────────────────────

/**
 * How much of [from, to] counts: only while the tab is visible, and only up to WORK_IDLE_MS after
 * the last input. Whole milliseconds; the caller keeps the remainder.
 */
export function activeMsBetween(from: number, to: number, lastInputAt: number | null, visible: boolean, idleMs = WORK_IDLE_MS): number {
  if (!visible || lastInputAt === null || to <= from) return 0
  return Math.max(0, Math.min(to, lastInputAt + idleMs) - from)
}

// ─── the book (server) ──────────────────────────────────────────────────────

export interface WorkBeat {
  /** One id per page load. */
  tab: string
  /** Counts up with every report of this tab: a repeated report is not counted twice. */
  seq: number
  /** Active seconds since this tab's last report. */
  seconds: number
  /** This tab let go while hidden and is in front again: it may take the place back. */
  back?: boolean
  /** The browser it runs in (the server sets it from the user agent). */
  client?: string
  /** What the owner had open while these seconds ran: an agent, a mission card, or neither. */
  focus?: WorkFocus
}

export interface WorkFocus {
  agent?: { key: string; name: string } | null
  mission?: { file: string; title: string; priority: number; lane?: WorkLane } | null
  /** Mindcraft is open in front of him (answering missions, planning): full work, valor 1. */
  mindcraft?: boolean
}

/** Time with Mindcraft open is booked as its own unit of work. */
export const MINDCRAFT_UNIT = { file: 'mindcraft', title: 'In Mindcraft', priority: 0 }

export interface WorkBeatResult {
  file: WorkFile
  /** This tab is the one that counts. */
  counting: boolean
  /** Seconds that went into the book. */
  credited: number
  /** Turned away because a different tab reported within the last 50 s (the only case to call "another tab"). */
  otherTab?: boolean
  /** That other tab: its browser, and when it started counting today. */
  other?: { client?: string; since: number }
}

/** Is this card the paused own run's own mission? Same file and the run's list; a card with no known list, by name. */
export function pausedRunCard(active: WorkActive | null | undefined, file: string, lane?: WorkLane): boolean {
  if (!active?.run?.pausedAt || active.file !== file) return false
  return lane ? activeIsMission(active, file, lane) : true
}
/** The open card his seconds may land on: not the mission of his own run while that run is paused. */
export function lookedMission(active: WorkActive | null | undefined, focus: WorkFocus | undefined): NonNullable<WorkFocus['mission']> | null {
  const looked = focus?.mission || null
  return looked && !pausedRunCard(active, looked.file, looked.lane) ? looked : null
}

/**
 * Where seconds go. A mission wins (the one started with "work on this", else the card that is open):
 * valor 1 and its priority. Else an open agent: valor 1. Else free time at 0.7. Time with an agent
 * open is also tallied under that agent, whichever of the three it earned as.
 */
function addSeconds(file: WorkFile, date: string, seconds: number, focus?: WorkFocus): void {
  if (seconds <= 0) return
  const day = file.days[date] || (file.days[date] = { freeSeconds: 0, freeXp: 0, missions: {} })
  // A paused own mission takes no seconds (he stepped away from it); a running one counts what the Oasis saw.
  const active = file.active && !file.active.run?.pausedAt ? file.active : null
  if (active?.run) active.run.counted += seconds
  const looked = lookedMission(file.active, focus)
  const on = active || looked || (focus?.mindcraft ? MINDCRAFT_UNIT : null)
  let xp: number
  if (on) {
    const mission = day.missions[on.file] || (day.missions[on.file] = { title: on.title, priority: on.priority, seconds: 0, xp: 0 })
    // Carbon mission minutes multiply by the mission's multiplier (10× priority, min 1×; owner, 10 Dec).
    xp = (seconds / 60) * WORK_VALOR.mission * missionMultiplier(on.priority)
    mission.title = on.title
    mission.priority = on.priority
    mission.seconds += seconds
    mission.xp += xp
    const lane = active ? activeLane(active) : looked?.lane
    if (lane) mission.lanes = { ...mission.lanes, [lane]: (mission.lanes?.[lane] || 0) + seconds }
  } else if (focus?.agent) {
    xp = xpFor(seconds, WORK_VALOR.agent, 0)
    day.agentSeconds = (day.agentSeconds || 0) + seconds
    day.agentXp = (day.agentXp || 0) + xp
  } else {
    xp = xpFor(seconds, freeValor(file), 0)
    day.freeSeconds += seconds
    day.freeXp += xp
  }
  if (focus?.agent?.key) {
    const agents = day.agents || (day.agents = {})
    const agent = agents[focus.agent.key] || (agents[focus.agent.key] = { name: focus.agent.name, seconds: 0, xp: 0 })
    agent.name = focus.agent.name || agent.name
    agent.seconds += seconds
    agent.xp += xp
  }
}

/**
 * One report from a page. One tab counts at a time: another tab is turned away until the counting
 * one has been silent for WORK_HOLDER_STALE_MS. A tab can never put more seconds in the book than
 * the clock moved since its last report, so a reload, a retry or a second tab cannot double-count.
 * Seconds that straddle the day's end (04:20 local) are split between the two days.
 */
/** Record a detected PC sleep span into the book (merged and bounded). */
export function recordSleepInBook(input: WorkFile, span: SleepSpan, now = span.to): WorkFile {
  if (!(span.to > span.from)) return input
  const cutoff = now - SLEEP_KEEP_MS
  const next = mergeSleepSpans([...(input.sleeps || []), span]).filter(s => s.to > cutoff).slice(-SLEEP_MAX_SPANS)
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  file.sleeps = next
  return file
}

export function applyWorkBeat(input: WorkFile, beat: WorkBeat, now: number, offsetMinutes = localOffsetMinutes(now), sleeps: ReadonlyArray<SleepSpan> = []): WorkBeatResult {
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  const allSleeps = mergeSleepSpans([...(input.sleeps || []), ...sleeps])
  const holder = file.holder
  const mine = holder?.tab === beat.tab
  if (holder && !mine && now - holder.at < WORK_HOLDER_STALE_MS) {
    const seen = input.days[localDay(now, offsetMinutes)]?.tabs?.[holder.tab]
    return { file: input, counting: false, credited: 0, otherTab: true, other: { ...(holder.client ? { client: holder.client } : {}), since: seen?.from || holder.at } }
  }
  // A report that was still on its way when its page let go: too late, the page is gone. A report numbered after
  // the letting-go comes from a page that is still there (it was only hidden, or its HUD remounted): it counts again.
  // Without this, a tab that let go and stayed was turned away for good ("another tab is counting", with no other tab).
  if (!holder && file.released === beat.tab && !beat.back && beat.seq <= (file.releasedSeq ?? 0)) return { file: input, counting: false, credited: 0 }
  if (!holder || !mine) {
    delete file.released
    delete file.releasedSeq
    // Taking over (or the first tab ever): the clock starts now, nothing reported before counts.
    file.holder = { tab: beat.tab, seq: beat.seq, at: now, ...(beat.client ? { client: beat.client } : {}) }
    return { file, counting: true, credited: 0 }
  }
  if (beat.seq <= holder.seq) return { file: input, counting: true, credited: 0 }
  // Rounded up: reports arrive a few ms early or late, and a second must not be lost on each.
  // PC sleep / hibernation between holder.at and now never counts toward the wall cap.
  const wall = Math.max(0, Math.ceil(awakeMsBetween(holder.at, now, allSleeps) / 1000))
  const credited = Math.max(0, Math.min(Math.floor(beat.seconds) || 0, wall))
  if (credited > 0) {
    // The credited seconds end now: only when this beat actually straddles 04:20 with awake time before it
    // does any share go to yesterday; a same-day beat (even 1 ms early) keeps all credited seconds on today.
    const midnight = localMidnight(now, offsetMinutes)
    const awakeBefore = holder.at < midnight ? Math.floor(awakeMsBetween(holder.at, midnight, allSleeps) / 1000) : 0
    const today = holder.at >= midnight || awakeBefore === 0
      ? credited
      : Math.min(credited, Math.max(0, Math.floor(awakeMsBetween(midnight, now, allSleeps) / 1000)))
    addSeconds(file, localDay(now, offsetMinutes), today, beat.focus)
    addSeconds(file, localDay(midnight - 1, offsetMinutes), credited - today, beat.focus)
    addHourly(file, now, credited, 'c', offsetMinutes, allSleeps)
    noteTab(file, localDay(now, offsetMinutes), beat, today, now)
    noteTab(file, localDay(midnight - 1, offsetMinutes), beat, credited - today, now)
  }
  // An older request may have queued behind Done. Never reopen seconds already paid by a run.
  file.holder = { tab: beat.tab, seq: beat.seq, at: Math.max(holder.at, now), ...(beat.client ? { client: beat.client } : {}) }
  return { file, counting: true, credited }
}

/** The day keeps, per tab, how many of its seconds that tab put in (so "whose time was this?" has an answer). */
function noteTab(file: WorkFile, date: string, beat: WorkBeat, seconds: number, now: number): void {
  if (seconds <= 0 || !file.days[date]) return
  const tabs = (file.days[date].tabs ||= {})
  const tab = tabs[beat.tab] || (tabs[beat.tab] = { seconds: 0, from: now - seconds * 1000, to: now })
  tab.seconds += seconds
  tab.to = now
  if (beat.client) tab.client = beat.client
  const keys = Object.keys(tabs)
  if (keys.length > 40) keys.sort((a, b) => tabs[a].to - tabs[b].to).slice(0, keys.length - 40).forEach(key => { delete tabs[key] })
}

// ─── automation never counts ────────────────────────────────────────────────
// Agents' test browsers load the Oasis too, and press keys and move the mouse. Their time is not the
// owner's work: a page driven by automation never reports, and the server ignores what such a page sends.

const AUTOMATION_UA = /HeadlessChrome|\bPlaywright\b|puppeteer|PhantomJS/i
const AUTOMATION_URL = /[?&#](playtest|oasis-test|automation|webdriver)(=[^&#]*)?(?=[&#]|$)/i

/** In the page: a webdriver (Playwright, Selenium), a headless browser, or a test flag in the URL. */
export function isAutomationClient(page: { webdriver?: boolean; userAgent?: string; href?: string }): boolean {
  return page.webdriver === true || AUTOMATION_UA.test(page.userAgent || '') || AUTOMATION_URL.test(page.href || '')
}

/** On the server: a headless browser's user agent, or a report the page itself marked as automation. */
export function isAutomationRequest(userAgent: string | null | undefined, body: unknown): boolean {
  if (AUTOMATION_UA.test(userAgent || '')) return true
  return Boolean(body && typeof body === 'object' && (body as { automation?: unknown }).automation === true)
}

/** A short name for the browser a report came from: "Edge 131", "Chrome 131 headless", "Firefox 132". */
export function clientLabel(userAgent: string | null | undefined): string {
  const ua = userAgent || ''
  if (!ua) return 'unknown'
  const version = (re: RegExp) => re.exec(ua)?.[1] || ''
  let name = /node|undici/i.test(ua) && !/Mozilla/.test(ua) ? 'node' : 'browser'
  if (/Edg\//.test(ua)) name = `Edge ${version(/Edg\/(\d+)/)}`
  else if (/OPR\//.test(ua)) name = `Opera ${version(/OPR\/(\d+)/)}`
  else if (/Firefox\//.test(ua)) name = `Firefox ${version(/Firefox\/(\d+)/)}`
  else if (/Electron\//.test(ua)) name = `Electron ${version(/Electron\/(\d+)/)}`
  else if (/HeadlessChrome\//.test(ua)) name = `Chrome ${version(/HeadlessChrome\/(\d+)/)} headless`
  else if (/Chrome\//.test(ua)) name = `Chrome ${version(/Chrome\/(\d+)/)}`
  else if (/Safari\//.test(ua)) name = 'Safari'
  if (/Android|iPhone|iPad|Mobile/.test(ua)) name += ' (phone)'
  return name.trim()
}

/** A page that is closing lets go, so the next one (a reload) counts at once. */
export function releaseWorkHolder(input: WorkFile, tab: string): WorkFile {
  if (input.holder?.tab !== tab) return input
  return { ...input, holder: null, released: tab, releasedSeq: input.holder.seq }
}

/** Start working on a mission (stops the one before), or stop: `mission` null. */
export function setWorkMission(input: WorkFile, mission: { file: string; title: string; priority: number; lane?: WorkLane; run?: RunState } | null, now: number): WorkFile {
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  file.active = mission ? { ...mission, startedAt: now } : null
  return file
}

/** Pause or go on with the running own mission (nothing running: unchanged). */
export function setRunPaused(input: WorkFile, paused: boolean, now: number, sleeps: ReadonlyArray<SleepSpan> = []): WorkFile {
  const run = input.active?.run
  if (!run || (run.pausedAt !== null) === paused) return input
  const allSleeps = mergeSleepSpans([...(input.sleeps || []), ...sleeps])
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  const next = file.active!.run!
  if (paused) next.pausedAt = now
  else {
    next.pausedMs += awakeMsBetween(next.pausedAt || now, now, allSleeps)
    next.pausedAt = null
  }
  return file
}

/**
 * More time on the running timed mission (the owner, 2026-11-23, from the old Mindcraft: "+5, +15" when it runs out):
 * from now if its time is already up, else on top of what is left. Open-ended or nothing running: unchanged.
 */
export function extendRunInBook(input: WorkFile, seconds: number, now: number, sleeps: ReadonlyArray<SleepSpan> = []): WorkFile {
  const run = input.active?.run
  if (!run || run.plannedSeconds === null || !(seconds > 0)) return input
  const allSleeps = mergeSleepSpans([...(input.sleeps || []), ...sleeps])
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  const next = file.active!.run!
  const elapsed = runElapsed(file.active!.startedAt, next, now, allSleeps)
  next.plannedSeconds = Math.round(Math.max(next.plannedSeconds!, elapsed) + Math.min(seconds, 8 * 3600))
  return file
}

/**
 * End the running own mission: the day keeps the run, the time outside the Oasis tab is booked as a manual entry
 * (marked, so he can take it back), and the mission stops being worked on. `startedAt` must match the running one
 * (a second page ending the same run at the same moment changes nothing). Null: nothing to end.
 */
export function finishRunInBook(input: WorkFile, now: number, startedAt?: number, onlyIfDue = false, done?: boolean, sleeps: ReadonlyArray<SleepSpan> = []): { file: WorkFile; result: Omit<RunResult, 'told' | 'line'> } | null {
  // (a committed mission's bonus: see below)
  const active = input.active
  if (!active?.run || (startedAt !== undefined && active.startedAt !== startedAt)) return null
  const allSleeps = mergeSleepSpans([...(input.sleeps || []), ...sleeps])
  // A page's own clock asked for the end: only if the book agrees the time is up (a stale page must not end a paused run).
  if (onlyIfDue && !runIsDue(active.startedAt, active.run, now, allSleeps)) return null
  const ended = endRun({ file: active.file, title: active.title, priority: active.priority, startedAt: active.startedAt, run: active.run }, now, done, allSleeps)
  let file = setWorkMission(input, null, now)
  // A committed mission: kept, it earns its bonus on its day; ended early, it is missed (what that costs is his to say).
  const commit = active.run.commit
  // Committed ahead: +60%; started now on a timer: +30% (own-mission.ts). Kept only; a miss costs just the bonus.
  const pct = commit?.bonusPct ?? active.run.nowBonusPct ?? 0
  const bonusXp = pct && ended.kept && ended.plannedSeconds !== null ? Math.round(ended.xp * pct / 100) : 0
  const result = bonusXp ? { ...ended, bonusXp, bonusPct: pct } : ended
  if (commit) {
    file.commits = (file.commits || []).map(c => (c.id === commit.id ? { ...c, state: ended.kept ? 'kept' as const : 'missed' as const, ...(bonusXp ? { bonusXp } : {}) } : c))
  }
  if (bonusXp) {
    const date = localDay(ended.endedAt, localOffsetMinutes(ended.endedAt))
    const day = file.days[date] || (file.days[date] = { freeSeconds: 0, freeXp: 0, missions: {} })
    day.commitBonusXp = (day.commitBonusXp || 0) + bonusXp
  }
  if (result.away >= 60) {
    // The outside time, spread over the run's awake time: a run across 04:20 gives each day its awake share, at the mission's multiplier.
    const reason = `${active.title}: time outside the Oasis tab (your own mission's timer)`
    const mult = missionMultiplier(active.priority)
    const boundary = localMidnight(result.endedAt, localOffsetMinutes(result.endedAt))
    const totalAwake = Math.max(1, awakeMsBetween(result.startedAt, result.endedAt, allSleeps))
    const beforeAwake = result.startedAt < boundary ? awakeMsBetween(result.startedAt, Math.min(boundary, result.endedAt), allSleeps) : 0
    const before = result.startedAt < boundary ? Math.round(result.away * Math.min(1, beforeAwake / totalAwake)) : 0
    if (before >= 60) file = addManualTime(file, { date: localDay(boundary - 1, localOffsetMinutes(boundary - 1)), seconds: before, reason, multiplier: mult }, now)
    if (result.away - before >= 60) file = addManualTime(file, { date: localDay(result.endedAt, localOffsetMinutes(result.endedAt)), seconds: result.away - before, reason, multiplier: mult }, now)
  }
  return { file, result }
}

/** A mission committed for a day and a time. */
export function addCommitInBook(input: WorkFile, c: Commitment): WorkFile {
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  file.commits = [...(file.commits || []).filter(x => x.id !== c.id), c].sort((a, b) => a.at - b.at)
  return file
}

/** Called off (by him): it leaves the list; nothing is lost or earned. */
export function cancelCommitInBook(input: WorkFile, id: string): WorkFile {
  if (!input.commits?.some(c => c.id === id && c.state === 'pending')) return input
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  file.commits = file.commits!.map(c => (c.id === id ? { ...c, state: 'cancelled' as const } : c))
  return file
}

/** Starting a committed mission: inside its window it carries its bonus; outside, it runs as a plain mission. */
export function commitForStart(input: WorkFile, id: string, now: number): { commit: Commitment; onTime: boolean } | null {
  const commit = input.commits?.find(c => c.id === id)
  const state = commit ? commitStateAt(commit, now) : null
  // Late (missed) or early, it still runs, as a plain mission; done or called off, it does not.
  if (!commit || (state !== 'pending' && state !== 'missed')) return null
  return { commit, onTime: state === 'pending' && commitInWindow(commit, now) }
}

/** The commitments to show: today's and the coming days', with their state now (missed once the window passed). */
export function commitsToShow(file: WorkFile, now: number, offsetMinutes = localOffsetMinutes(now)): Commitment[] {
  const today = localDay(now, offsetMinutes)
  return (file.commits || [])
    .map(c => ({ ...c, state: commitStateAt(c, now) }))
    .filter(c => c.state !== 'cancelled' && localDay(c.at, localOffsetMinutes(c.at)) >= today)
    .sort((a, b) => a.at - b.at)
}

/**
 * The commitments he has been through, newest first (kept with their bonus, missed): their place in Mindcraft (the owner,
 * 2026-11-25: "the glory of the committed mission"). A bonus not stored on an older one is read from its run.
 */
export function commitsDone(file: WorkFile, now: number, max = 30): Commitment[] {
  const runs = Object.values(file.days).flatMap(day => day.runs || [])
  return (file.commits || [])
    .map(c => ({ ...c, state: commitStateAt(c, now) }))
    .filter(c => c.state === 'kept' || c.state === 'missed')
    .map(c => (c.state === 'kept' && c.bonusXp === undefined ? { ...c, bonusXp: runs.find(r => r.file === c.file && r.startedAt === c.startedAt)?.bonusXp } : c))
    .sort((a, b) => b.at - a.at)
    .slice(0, max)
}

/** The day keeps the ended run, and the counter shows its line for a while. */
export function recordRun(input: WorkFile, result: RunResult, offsetMinutes = localOffsetMinutes(result.endedAt)): WorkFile {
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  const date = localDay(result.endedAt, offsetMinutes)
  const day = file.days[date] || (file.days[date] = { freeSeconds: 0, freeXp: 0, missions: {} })
  const { line: _line, ...record } = result
  ;(day.runs ||= []).push(record)
  file.lastRun = result
  return file
}

/** Per agent mission: the last day agents worked on it, and who, with their seconds (from the agents' hours). */
export function missionActivity(file: WorkFile): Record<string, { last: string; lastAt: number | null; seconds: number; agents: Record<string, number> }> {
  const out: Record<string, { last: string; lastAt: number | null; seconds: number; agents: Record<string, number> }> = {}
  for (const [date, day] of Object.entries(file.days)) {
    for (const hours of Object.values(day.hours || {})) {
      for (const [key, seconds] of Object.entries(hours.missions || {})) {
        if (!(seconds > 0)) continue
        const item = out[key] || (out[key] = { last: date, lastAt: null, seconds: 0, agents: {} })
        if (date > item.last) item.last = date
        // When the latest work ended, in ms; null for days booked before 9 Dec (only their date is known).
        const at = hours.missionsAt?.[key]
        if (at && at > (item.lastAt || 0)) item.lastAt = at
        item.seconds += seconds
        item.agents[hours.name] = (item.agents[hours.name] || 0) + seconds
      }
    }
  }
  return out
}

/** Per day: the agents' hours, and how many of them went to no named mission. */
export function unnamedAgentHours(file: WorkFile): Array<{ date: string; seconds: number; unnamed: number; agents: Record<string, number> }> {
  return Object.entries(file.days).sort(([a], [b]) => a.localeCompare(b)).flatMap(([date, day]) => {
    const all = Object.values(day.hours || {})
    if (!all.length) return []
    let seconds = 0
    let unnamed = 0
    const agents: Record<string, number> = {}
    for (const h of all) {
      const total = h.ownSeconds + h.helperSeconds
      const named = Object.values(h.missions || {}).reduce((sum, n) => sum + n, 0)
      const loose = Math.max(0, total - named)
      seconds += total
      unnamed += loose
      if (loose >= 60) agents[h.name] = (agents[h.name] || 0) + loose
    }
    return [{ date, seconds, unnamed, agents }]
  })
}

// ─── hours of the day ───────────────────────────────────────────────────────

export const HOURLY_KEEP_DAYS = 8

/** The local clock hour of a moment: "2026-11-24T14". */
export function hourKey(ms: number, offsetMinutes = localOffsetMinutes(ms)): string {
  return new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 13)
}

/**
 * `seconds` of work that ended at `endMs`, into the clock hours it fell in (backwards from its end, so a beat or a
 * turn across the hour gives each hour its part), skipping any recorded PC sleep intervals. c: his, s: the agents'.
 */
export function addHourly(file: WorkFile, endMs: number, seconds: number, kind: 'c' | 's', offsetMinutes = localOffsetMinutes(endMs), sleeps: ReadonlyArray<SleepSpan> = []): void {
  if (!(seconds > 0)) return
  const hourly = (file.hourly ||= {})
  if (!file.hourlySince) file.hourlySince = endMs - seconds * 1000
  const merged = mergeSleepSpans(sleeps)
  let left = seconds
  let end = endMs
  for (let guard = 0; left > 0 && guard < 96; guard += 1) {
    // If `end` sits inside or right at the wake edge of a sleep span, jump over the sleep before crediting.
    let jumped = false
    for (let i = merged.length - 1; i >= 0; i -= 1) {
      const s = merged[i]
      if (end > s.from && end <= s.to) {
        end = s.from
        jumped = true
        break
      }
    }
    if (jumped) continue
    const local = end + offsetMinutes * 60_000
    let floor = Math.floor((local - 1) / 3600_000) * 3600_000 - offsetMinutes * 60_000
    // Never walk backwards into a sleep window inside this hour.
    for (let i = merged.length - 1; i >= 0; i -= 1) {
      const s = merged[i]
      if (s.to <= end && s.to > floor) {
        floor = s.to
        break
      }
    }
    const available = (end - floor) / 1000
    if (!(available > 0)) { end = floor; continue }
    const part = Math.min(left, available)
    const key = hourKey(end - 1, offsetMinutes)
    const bucket = hourly[key] || (hourly[key] = { c: 0, s: 0 })
    bucket[kind] += part
    left -= part
    end = floor
  }
  const oldest = hourKey(endMs - HOURLY_KEEP_DAYS * 86_400_000, offsetMinutes)
  for (const key of Object.keys(hourly)) if (key < oldest) delete hourly[key]
}

/** The last `count` clock hours up to now, oldest first, in seconds (an hour with nothing: 0). */
export function lastHours(file: WorkFile, now: number, count = 24, offsetMinutes = localOffsetMinutes(now)): Array<{ hour: string; carbon: number; silicon: number; recorded: boolean }> {
  const out: Array<{ hour: string; carbon: number; silicon: number; recorded: boolean }> = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const at = now - i * 3600_000
    const key = hourKey(at, offsetMinutes)
    const h = file.hourly?.[key]
    // An hour counts as recorded once the record had begun by its end.
    const hourEnd = Math.floor((at + offsetMinutes * 60_000) / 3600_000 + 1) * 3600_000 - offsetMinutes * 60_000
    out.push({ hour: key, carbon: Math.round(h?.c || 0), silicon: Math.round(h?.s || 0), recorded: Boolean(file.hourlySince && file.hourlySince < hourEnd - 3600_000 + 1) })
  }
  return out
}

// ─── agent hours ────────────────────────────────────────────────────────────

/**
 * An agent's own working time in a turn: the turn's length minus the time it only waited on helpers
 * (the union of the helpers' intervals inside the turn; two helpers at once are one wait).
 */
export function ownTurnMs(durationMs: number, endTs: number, helpers: Array<{ start: number; end: number | null }>): number {
  const from = endTs - durationMs
  const spans = helpers
    .map(h => [Math.max(from, h.start), Math.min(endTs, h.end ?? endTs)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0])
  let waited = 0
  let cursor = from
  for (const [a, b] of spans) {
    if (b <= cursor) continue
    waited += b - Math.max(a, cursor)
    cursor = b
  }
  return Math.max(0, durationMs - waited)
}

export interface AgentWorkReport {
  /** The agent (its session id), and its name. A helper's time is reported under its parent. */
  key: string
  name: string
  /** When the turn or the helper ended (the engine's clock). */
  ts: number
  kind: 'turn' | 'helper' | 'machine'
  /** turn: the agent's own time (ownTurnMs). helper: how long the helper ran. machine: how long its job ran. */
  ms: number
  /** When a turn or helper spanned PC sleep, its awake sub-spans `[{ end, ms }]` so hours and days never bleed into sleep. */
  segments?: Array<{ end: number; ms: number }>
  /** machine: the job's id (its status file), so each job is booked once. */
  job?: string
  /** The mission these minutes count on (the server looks it up from the missions' `who`). */
  mission?: { file?: string; title: string; priority: number } | null
}

/** Book one finished turn or helper. The same event again (a second tab, a replay after a reload) is ignored. */
export function applyAgentWork(input: WorkFile, report: AgentWorkReport, offsetMinutes = localOffsetMinutes(report.ts)): WorkFile {
  // A machine job is booked once by its id (jobs end out of order); turns and helpers by time, as before.
  const mark = report.kind === 'machine' ? `${report.key}|machine|${report.job || ''}` : `${report.key}|${report.kind}`
  if (report.kind === 'machine' && (!report.job || input.marks?.[mark])) return input
  if (!report.key || !(report.ms >= 0) || !(report.ts > (input.marks?.[mark] || 0))) return input
  const file: WorkFile = JSON.parse(JSON.stringify(input))
  ;(file.marks ||= {})[mark] = report.ts
  // A day at most: an event with a broken clock must not book a week.
  const seconds = Math.min(86_400, report.ms / 1000)
  const ensureHours = (endTs: number) => {
    const off = offsetMinutes ?? localOffsetMinutes(endTs)
    const date = localDay(endTs, off)
    const day = file.days[date] || (file.days[date] = { freeSeconds: 0, freeXp: 0, missions: {} })
    const hours = (day.hours ||= {})[report.key] || (day.hours[report.key] = { name: report.name, ownSeconds: 0, helperSeconds: 0, turns: 0, helpers: 0, xp: 0 })
    hours.name = report.name || hours.name
    return { hours, off }
  }
  if (report.kind === 'machine') {
    const { hours } = ensureHours(report.ts)
    // Machine hours: shown apart, no XP and not in the hour chart (it counts minds at work).
    hours.machineSeconds = (hours.machineSeconds || 0) + seconds
    hours.machineJobs = (hours.machineJobs || 0) + 1
    return file
  }
  const rawSegments = Array.isArray(report.segments)
    ? report.segments.filter(s => s && typeof s.end === 'number' && Number.isFinite(s.end) && typeof s.ms === 'number' && Number.isFinite(s.ms) && s.ms > 0)
    : []
  const pieces = rawSegments.length
    ? (() => {
        let capLeft = 86_400
        const out: Array<{ end: number; seconds: number }> = []
        for (const s of rawSegments) {
          const sec = Math.min(capLeft, s.ms / 1000)
          if (sec > 0) { out.push({ end: s.end, seconds: sec }); capLeft -= sec }
        }
        return out
      })()
    : [{ end: report.ts, seconds }]
  // Count the turn / helper once on the day it finished; distribute awake seconds, XP, missions, and hourly buckets to each awake segment's own day/hour.
  const endHours = ensureHours(report.ts).hours
  if (report.kind === 'turn') endHours.turns += 1
  else endHours.helpers += 1
  for (const piece of pieces) {
    const { hours, off } = ensureHours(piece.end)
    // XP is time (the owner, 2026-11-20): 1 XP a minute, mission or not; the mission only says what the time went to.
    hours.xp = (hours.xp || 0) + piece.seconds / 60
    if (report.mission) {
      hours.mission = report.mission.title
      hours.priority = Math.max(0, report.mission.priority)
      if (report.mission.file) (hours.missions ||= {})[report.mission.file] = (hours.missions?.[report.mission.file] || 0) + piece.seconds
      if (report.mission.file) (hours.missionsAt ||= {})[report.mission.file] = Math.max(hours.missionsAt?.[report.mission.file] || 0, piece.end)
    }
    addHourly(file, piece.end, piece.seconds, 's', off)
    if (report.kind === 'turn') hours.ownSeconds += piece.seconds
    else hours.helperSeconds += piece.seconds
  }
  return file
}

// ─── commitments ────────────────────────────────────────────────────────────

export interface CommitmentDay {
  date: string
  /** The seconds that count for this commitment. */
  seconds: number
  status: WorkDayStatus
  /** Hit: the extra XP the multiplier gave. Open: what it will give if the day is finished at this pace. */
  bonusXp: number
  /** Missed: the XP it cost (a positive number). Open: what stopping now would cost. */
  penaltyXp: number
}

export interface CommitmentView {
  label: string
  from: string
  to: string
  dailySeconds: number
  multiplier: number
  penaltyFactor: number
  mission: string | null
  /** XP a missing minute costs. */
  penaltyPerMinute: number
  days: CommitmentDay[]
  /** Earned and lost so far (days that are over or already hit). */
  bonusXp: number
  penaltyXp: number
  /** Today, while it is still open: what is at stake. Null outside the commitment or once today is hit. */
  today: { remainingSeconds: number; bonusIfHit: number; penaltyIfStopped: number } | null
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/**
 * One commitment against the book. A day that reached its seconds is hit: the XP of the counted time
 * is multiplied (the bonus is the extra). A past day that fell short is missed: every missing minute
 * costs penaltyFactor × the free-time rate. Today is open until it is hit or over.
 */
export function evaluateCommitment(file: WorkFile, commitment: WorkVow, today: string): CommitmentView {
  const multiplier = commitment.multiplier ?? COMMIT_MULTIPLIER
  const penaltyFactor = commitment.penaltyFactor ?? COMMIT_PENALTY_FACTOR
  const perMinute = penaltyFactor * freeValor(file)
  const days: CommitmentDay[] = []
  let bonusXp = 0
  let penaltyXp = 0
  let stake: CommitmentView['today'] = null
  for (let d = commitment.from, guard = 0; d <= commitment.to && guard < 400; d = addDays(d, 1), guard += 1) {
    const day = file.days[d]
    const counted = commitment.mission ? day?.missions[commitment.mission] : null
    const seconds = commitment.mission ? counted?.seconds || 0 : daySeconds(day)
    const xp = commitment.mission ? counted?.xp || 0 : rawDayXp(day)
    const status: WorkDayStatus = seconds >= commitment.dailySeconds ? 'hit' : d < today ? 'missed' : d === today ? 'open' : 'ahead'
    const missing = Math.max(0, commitment.dailySeconds - seconds) / 60
    const bonus = status === 'hit' ? xp * (multiplier - 1) : 0
    const penalty = status === 'missed' ? missing * perMinute : 0
    bonusXp += bonus
    penaltyXp += penalty
    if (status === 'open') {
      // Finishing at the rate of the time so far (free rate when nothing is counted yet).
      const rate = seconds > 0 ? xp / seconds : xpFor(1, freeValor(file), 0)
      stake = { remainingSeconds: commitment.dailySeconds - seconds, bonusIfHit: round1((xp + rate * (commitment.dailySeconds - seconds)) * (multiplier - 1)), penaltyIfStopped: round1(missing * perMinute) }
    }
    days.push({ date: d, seconds, status, bonusXp: round1(status === 'open' && stake ? stake.bonusIfHit : bonus), penaltyXp: round1(status === 'open' && stake ? stake.penaltyIfStopped : penalty) })
  }
  return {
    label: commitment.label || (commitment.mission ? `${formatClock(commitment.dailySeconds)} a day on ${commitment.mission}` : `${formatClock(commitment.dailySeconds)} a day in the Oasis`),
    from: commitment.from,
    to: commitment.to,
    dailySeconds: commitment.dailySeconds,
    multiplier,
    penaltyFactor,
    mission: commitment.mission || null,
    penaltyPerMinute: round1(perMinute),
    days,
    bonusXp: round1(bonusXp),
    penaltyXp: round1(penaltyXp),
    today: stake,
  }
}

/** An agent's XP for a day: its working minutes (own time plus helpers), 1 XP each. Days booked before
 *  2026-11-20 stored minutes × mission priority; reading from the seconds puts every day on the same rule. */
export function agentXp(h: Pick<AgentHours, 'ownSeconds' | 'helperSeconds'>): number {
  return (h.ownSeconds + h.helperSeconds) / 60
}

// ─── agent hours: how much the Oasis itself worked ──────────────────────────
// The owner (2026-11-20): "when that number goes to 24h, the 04515 can be considered alive, at 72 hours
// superalive and at 168h per 24h, uploaded". An agent-hour is time inside an agent's turns (from the
// engine's turn ends: the turn's length minus the time it only waited on its helpers), plus its helpers'
// running time in full. Time between turns (waiting for the owner, idle) is not counted. Helpers that run
// at once each count, so a day can hold more than 24 agent-hours.

export const AGENT_HOUR_MARKS = [
  { hours: 24, label: 'alive' },
  { hours: 72, label: 'superalive' },
  { hours: 168, label: 'uploaded' },
] as const

export interface AgentHoursDay {
  date: string
  seconds: number
  ownSeconds: number
  helperSeconds: number
  agents: number
  turns: number
  helpers: number
  /** The highest mark this day reached, or null. */
  mark: string | null
}

/** The highest mark reached, and the next one (null after "uploaded"). */
export function agentHoursMark(seconds: number): { reached: string | null; next: { hours: number; label: string } | null } {
  let reached: string | null = null
  let next: { hours: number; label: string } | null = null
  for (const mark of AGENT_HOUR_MARKS) {
    if (seconds >= mark.hours * 3600) reached = mark.label
    else if (!next) next = { hours: mark.hours, label: mark.label }
  }
  return { reached, next }
}

/** One line per day, oldest first: the curve of the Oasis's own working hours. */
export function agentHoursHistory(file: WorkFile): AgentHoursDay[] {
  return Object.keys(file.days).sort().flatMap(date => {
    const hours = Object.values(file.days[date].hours || {})
    if (!hours.length) return []
    const own = hours.reduce((sum, h) => sum + h.ownSeconds, 0)
    const helpers = hours.reduce((sum, h) => sum + h.helperSeconds, 0)
    const seconds = Math.round(own + helpers)
    return [{
      date,
      seconds,
      ownSeconds: Math.round(own),
      helperSeconds: Math.round(helpers),
      agents: hours.filter(h => h.ownSeconds + h.helperSeconds > 0).length,
      turns: hours.reduce((sum, h) => sum + h.turns, 0),
      helpers: hours.reduce((sum, h) => sum + h.helpers, 0),
      mark: agentHoursMark(seconds).reached,
    }]
  })
}

// ─── Mindcraft: the list of days ────────────────────────────────────────────

/** One unit of work: one per mission, per agent, and one for "in the Oasis", each day. Never a single turn. */
export interface WorkUnit {
  kind: 'mission' | 'agent' | 'free' | 'manual'
  label: string
  seconds: number
  xp: number
  /** A mission the unit's minutes counted on (agents). */
  mission?: string
  /** That mission's priority: the agent's XP per minute. Absent with no mission (no XP). */
  priority?: number
  /** An agent's own time and its helpers' (seconds), when it had helpers. */
  split?: { own: number; helpers: number }
  /** Machine hours (seconds): jobs the agent started and watched. Not in `seconds`, no XP. */
  machine?: number
  /** "With agents": each agent and the owner's seconds with it, most first. */
  parts?: Array<{ label: string; seconds: number }>
  /** A manual entry's place in the day's list (for taking it back). */
  manualIndex?: number
}

export interface MindcraftDay {
  date: string
  seconds: number
  /** The one XP number of the day: what the time earned, plus the commitment's bonus, minus its penalty. */
  xp: number
  /** What is inside `xp` from the commitment (owner days only). */
  bonusXp?: number
  penaltyXp?: number
  units: WorkUnit[]
}

export interface MindcraftBook {
  /** The owner's days, newest first: units are his missions, his time with agents, and in the Oasis. */
  owner: MindcraftDay[]
  /** Each agent's days: one unit a day (own time plus helpers, XP on its mission). */
  agents: Array<{ key: string; name: string; seconds: number; xp: number; days: MindcraftDay[]; mission?: string; priority?: number }>
  /** All agents together, per day: one unit per agent. */
  oasis: MindcraftDay[]
  totals: { owner: { seconds: number; xp: number }; oasis: { seconds: number; xp: number } }
}

/** Everything in the book as day lists: the owner's Mindcraft, each agent's, and the whole Oasis'. */
export function mindcraftBook(
  file: WorkFile,
  today = localDay(Date.now()),
  aliases?: Readonly<Record<string, string>>,
): MindcraftBook {
  const dates = Object.keys(file.days).sort().reverse()
  const vowDays = new Map(file.vow ? evaluateCommitment(file, file.vow, today).days.map(day => [day.date, day]) : [])
  const owner: MindcraftDay[] = []
  const oasis: MindcraftDay[] = []
  const byAgent = new Map<string, MindcraftBook['agents'][number]>()
  const agentRawXp = new Map<string, number>()
  const dayRawXp = new Map<string, number>()
  const unitRawXp = new Map<string, number>()
  const valor = freeValor(file)
  for (const date of dates) {
    const day = file.days[date]
    const units: WorkUnit[] = [
      ...Object.values(day.missions).map(m => ({ kind: 'mission' as const, label: m.title, seconds: m.seconds, xp: round1(m.xp), ...(m.priority > 0 ? { priority: m.priority } : {}) })),
      // Time with agents and no mission, one unit per agent would double the seconds: the agents' split is in the summary.
      ...(day.agentSeconds ? [{ kind: 'agent' as const, label: 'With agents', seconds: day.agentSeconds, xp: round1(day.agentXp || 0), parts: Object.values(day.agents || {}).sort((a, b) => b.seconds - a.seconds).map(agent => ({ label: agent.name, seconds: agent.seconds })) }] : []),
      ...(day.freeSeconds ? [{ kind: 'free' as const, label: `In the Oasis ×${valor}`, seconds: day.freeSeconds, xp: round1(day.freeXp) }] : []),
      ...(day.manual || []).map((m, manualIndex) => ({ kind: 'manual' as const, label: `Added by hand: ${m.reason}`, seconds: m.seconds, xp: round1(m.xp), manualIndex })),
      // Put back after the 24 Nov loss: not removable, and says where it came from.
      ...(day.rebuilt?.seconds ? [{ kind: 'manual' as const, label: `Rebuilt: ${day.rebuilt.source}`, seconds: day.rebuilt.seconds, xp: round1(day.rebuilt.xp) }] : []),
      // The first quests' XP: no time, not removable.
      ...(day.questXp || []).map(q => ({ kind: 'manual' as const, label: `Quest: ${q.title}`, seconds: 0, xp: round1(q.xp) })),
    ].sort((a, b) => b.seconds - a.seconds)
    const stake = vowDays.get(date)
    const bonusXp = stake?.status === 'hit' ? stake.bonusXp : 0
    const penaltyXp = stake?.status === 'missed' ? stake.penaltyXp : 0
    if (units.length || penaltyXp) owner.push({ date, seconds: daySeconds(day), xp: round1(dayXp(day) + bonusXp - penaltyXp), ...(bonusXp ? { bonusXp } : {}), ...(penaltyXp ? { penaltyXp } : {}), units })
    const agentUnits: WorkUnit[] = []
    for (const [key, h] of Object.entries(day.hours || {})) {
      const seconds = Math.round(h.ownSeconds + h.helperSeconds)
      const machine = Math.round(h.machineSeconds || 0)
      if (!seconds && !machine) continue
      const xpRaw = agentXp(h)
      const unit: WorkUnit = { kind: 'agent', label: h.name, seconds, xp: round1(xpRaw), ...(h.mission ? { mission: h.mission } : {}), ...(typeof h.priority === 'number' ? { priority: h.priority } : {}), ...(h.helperSeconds ? { split: { own: Math.round(h.ownSeconds), helpers: Math.round(h.helperSeconds) } } : {}), ...(machine ? { machine } : {}) }
      agentUnits.push(unit)
      // The days put back after the 24 Nov loss count in their day, but are not an agent in "who worked longest".
      if (key === 'rebuilt') continue
      const mapped = aliases && Object.prototype.hasOwnProperty.call(aliases, key) ? aliases[key] : undefined
      const canonical = typeof mapped === 'string' && mapped.trim() ? mapped.trim() : key
      let agent = byAgent.get(canonical)
      if (!agent) {
        agent = { key: canonical, name: h.name, seconds: 0, xp: 0, days: [] }
        byAgent.set(canonical, agent)
      }
      // Dates run newest first: the first day seen is the latest name, mission and rate.
      // When an old key and the live key both appear on that newest date, the live key's metadata wins.
      if (!agent.days.length || (agent.days[0].date === date && key === canonical)) {
        agent.name = h.name
        if (h.mission) agent.mission = h.mission
        if (typeof h.priority === 'number') agent.priority = h.priority
      }
      agent.seconds += seconds
      const totalRawXp = (agentRawXp.get(canonical) || 0) + xpRaw
      agentRawXp.set(canonical, totalRawXp)
      agent.xp = round1(totalRawXp)
      const dayUnit: WorkUnit = { ...unit, label: h.mission || 'No mission' }
      const dayKey = `${canonical}\0${date}`
      const nextDayRawXp = (dayRawXp.get(dayKey) || 0) + xpRaw
      dayRawXp.set(dayKey, nextDayRawXp)
      const unitKey = `${dayKey}\0${dayUnit.label}`
      const nextUnitRawXp = (unitRawXp.get(unitKey) || 0) + xpRaw
      unitRawXp.set(unitKey, nextUnitRawXp)
      const existingDay = agent.days[agent.days.length - 1]
      if (existingDay && existingDay.date === date) {
        existingDay.seconds += seconds
        existingDay.xp = round1(nextDayRawXp)
        const existingUnit = existingDay.units.find(u => u.label === dayUnit.label)
        if (existingUnit) {
          const prevSeconds = existingUnit.seconds
          existingUnit.seconds += dayUnit.seconds
          existingUnit.xp = round1(nextUnitRawXp)
          if (existingUnit.split || dayUnit.split) {
            const prevOwn = existingUnit.split ? existingUnit.split.own : prevSeconds
            const prevHelpers = existingUnit.split ? existingUnit.split.helpers : 0
            const addOwn = dayUnit.split ? dayUnit.split.own : dayUnit.seconds
            const addHelpers = dayUnit.split ? dayUnit.split.helpers : 0
            existingUnit.split = { own: prevOwn + addOwn, helpers: prevHelpers + addHelpers }
          }
          if (dayUnit.machine) existingUnit.machine = (existingUnit.machine || 0) + dayUnit.machine
          if (typeof dayUnit.priority === 'number' && typeof existingUnit.priority !== 'number') existingUnit.priority = dayUnit.priority
        } else {
          existingDay.units.push(dayUnit)
        }
        existingDay.units.sort((a, b) => b.seconds - a.seconds)
      } else {
        agent.days.push({ date, seconds, xp: round1(nextDayRawXp), units: [dayUnit] })
      }
    }
    if (agentUnits.length) {
      agentUnits.sort((a, b) => b.seconds - a.seconds)
      oasis.push({ date, seconds: agentUnits.reduce((sum, u) => sum + u.seconds, 0), xp: round1(agentUnits.reduce((sum, u) => sum + u.xp, 0)), units: agentUnits })
    }
  }
  const sum = (days: MindcraftDay[]) => ({ seconds: days.reduce((t, d) => t + d.seconds, 0), xp: round1(days.reduce((t, d) => t + d.xp, 0)) })
  // A missed day of the vow with nothing counted at all still costs: it gets a row.
  for (const [date, stake] of vowDays) {
    if (stake.status === 'missed' && !owner.some(day => day.date === date)) owner.push({ date, seconds: 0, xp: round1(-stake.penaltyXp), penaltyXp: stake.penaltyXp, units: [] })
  }
  owner.sort((a, b) => (a.date < b.date ? 1 : -1))
  return { owner, agents: [...byAgent.values()].sort((a, b) => b.seconds - a.seconds), oasis, totals: { owner: sum(owner), oasis: sum(oasis) } }
}

/** Per mission, over every day: the owner's time on it and the agents' time on it. */
export function missionTimers(file: WorkFile): Record<string, { ownerSeconds: number; agentSeconds: number }> {
  const out: Record<string, { ownerSeconds: number; agentSeconds: number }> = {}
  const at = (key: string) => out[key] || (out[key] = { ownerSeconds: 0, agentSeconds: 0 })
  for (const day of Object.values(file.days)) {
    for (const [key, mission] of Object.entries(day.missions)) at(key).ownerSeconds += mission.seconds
    for (const hours of Object.values(day.hours || {})) {
      for (const [key, seconds] of Object.entries(hours.missions || {})) at(key).agentSeconds += Math.round(seconds)
    }
  }
  return out
}

// ─── what the HUD and Anorak read ───────────────────────────────────────────

export type WorkDayStatus = 'hit' | 'missed' | 'open' | 'ahead'

export interface WorkDayView {
  date: string
  seconds: number
  xp: number
  /** hit: the day's hours are done. missed: a past day that fell short. open: today, still running. ahead: not here yet. */
  status: WorkDayStatus
}

export interface WorkDaySummary {
  date: string
  seconds: number
  /** The day's goal, from his vow; null without one. */
  targetSeconds: number | null
  remainingSeconds: number | null
  xp: number
  /** The commitment for this day: kept, not kept, or the day is still running (`open`). */
  kept: boolean
  open: boolean
  /** What the commitment added (kept) or cost (a past day not kept). */
  bonusXp: number
  penaltyXp: number
  netXp: number
  freeSeconds: number
  /** Time with an agent open and no mission. */
  agentSeconds: number
  missionSeconds: number
  missions: Array<WorkMissionTime & { file: string }>
  /** The owner's time by agent, most first; `share` of all time with agents. */
  agents: Array<WorkAgentTime & { key: string; share: number }>
  /** Where the XP came from, most first: each mission, "With agents", "In the Oasis". */
  topXp: Array<{ label: string; xp: number; seconds: number; kind: 'mission' | 'agents' | 'free' | 'manual'; priority?: number }>
  /** Time added by hand this day (already inside `seconds` and `xp`), with each reason. */
  manualSeconds: number
  manual: WorkManualEntry[]
  /** Which pages the counted seconds came from (recorded from 2026-11-17 evening on). */
  tabs: Array<WorkTabRecord & { tab: string }>
  /** The agents' own working hours this day, and the whole Oasis. */
  agentHours: { totalSeconds: number; xp: number; agents: Array<AgentHours & { key: string; totalSeconds: number }> }
}

/** One day, ready to tell: for the detail view and for the 21:00 message. */
export function daySummary(file: WorkFile, date: string, today: string): WorkDaySummary {
  const day = file.days[date]
  const seconds = daySeconds(day)
  const vow = file.vow
  const inVow = Boolean(vow && date >= vow.from && date <= vow.to)
  // A day outside the vow (after it ended, before it began) has no goal.
  const target = vow && inVow ? vow.dailySeconds : null
  const commitment = vow && inVow ? evaluateCommitment(file, vow, today).days.find(item => item.date === date) : undefined
  const kept = target !== null && seconds >= target
  const open = !kept && date >= today
  const bonusXp = commitment?.status === 'hit' ? commitment.bonusXp : 0
  const penaltyXp = commitment?.status === 'missed' ? commitment.penaltyXp : 0
  const missions = Object.entries(day?.missions || {}).map(([key, mission]) => ({ file: key, ...mission, xp: round1(mission.xp) })).sort((a, b) => b.seconds - a.seconds)
  const withAgents = Object.values(day?.agents || {}).reduce((sum, agent) => sum + agent.seconds, 0)
  const agents = Object.entries(day?.agents || {})
    .map(([key, agent]) => ({ key, name: agent.name, seconds: agent.seconds, xp: round1(agent.xp), share: withAgents ? Math.round((agent.seconds / withAgents) * 1000) / 1000 : 0 }))
    .sort((a, b) => b.seconds - a.seconds)
  const topXp: WorkDaySummary['topXp'] = [
    ...missions.map(mission => ({ label: mission.title, xp: mission.xp, seconds: mission.seconds, kind: 'mission' as const, priority: mission.priority })),
    { label: 'With agents', xp: round1(day?.agentXp || 0), seconds: day?.agentSeconds || 0, kind: 'agents' as const },
    { label: 'In the Oasis', xp: round1(day?.freeXp || 0), seconds: day?.freeSeconds || 0, kind: 'free' as const },
    ...(day?.manual || []).map(m => ({ label: `Added by hand: ${m.reason}`, xp: round1(m.xp), seconds: m.seconds, kind: 'manual' as const })),
  ].filter(item => item.seconds > 0).sort((a, b) => b.xp - a.xp)
  const hours = Object.entries(day?.hours || {})
    .map(([key, h]) => ({ key, ...h, xp: round1(agentXp(h)), ownSeconds: Math.round(h.ownSeconds), helperSeconds: Math.round(h.helperSeconds), ...(h.machineSeconds ? { machineSeconds: Math.round(h.machineSeconds) } : {}), totalSeconds: Math.round(h.ownSeconds + h.helperSeconds) }))
    .sort((a, b) => b.totalSeconds - a.totalSeconds)
  const xp = dayXp(day)
  return {
    date,
    seconds,
    targetSeconds: target,
    remainingSeconds: target === null ? null : Math.max(0, target - seconds),
    xp,
    kept,
    open,
    bonusXp,
    penaltyXp,
    netXp: round1(xp + bonusXp - penaltyXp),
    freeSeconds: day?.freeSeconds || 0,
    agentSeconds: day?.agentSeconds || 0,
    missionSeconds: missions.reduce((sum, mission) => sum + mission.seconds, 0),
    missions,
    agents,
    topXp,
    manualSeconds: manualSeconds(day),
    tabs: Object.entries(day?.tabs || {}).map(([tab, t]) => ({ tab, ...t })).sort((a, b) => b.seconds - a.seconds),
    manual: (day?.manual || []).map(m => ({ ...m, xp: round1(m.xp) })),
    agentHours: { totalSeconds: hours.reduce((sum, h) => sum + h.totalSeconds, 0), xp: round1(hours.reduce((sum, h) => sum + h.xp, 0)), agents: hours },
  }
}

export interface WorkSnapshot {
  now: number
  date: string
  /** The day's goal from his vow; null without a vow (then there is no countdown, week or stakes). */
  targetSeconds: number | null
  today: { seconds: number; freeSeconds: number; agentSeconds: number; missionSeconds: number; xp: number; done: boolean; remainingSeconds: number | null; missions: Array<WorkMissionTime & { file: string }>; agents: WorkDaySummary['agents']; topXp: WorkDaySummary['topXp'] }
  /** Today, ready to tell (the same shape `?day=` returns for any day). */
  summary: WorkDaySummary
  /** Every day of the vow (empty without one). */
  week: WorkDayView[]
  vow: WorkVow | null
  /** The vow first, then any others: multiplier, penalty, each day's bonus or cost, what is at stake today. */
  commitments: CommitmentView[]
  /** Over the vow's days: XP from time, plus bonuses, minus penalties. */
  totals: { xp: number; bonusXp: number; penaltyXp: number; netXp: number }
  /** Owner's all-time Mindcraft XP (counted work + quest XP + landed online missions): one truth with the level bar. */
  ownerTotalXp?: number
  /** His time on every mission so far: the one number every screen shows for it. */
  spent?: MissionSpent
  /** The mission being worked on; null: just being in the Oasis. */
  active: WorkActive | null
  /** A page reported within the last minute. */
  counting: boolean
  /** His own missions that ended today, and the last one if it ended within the last 3 hours (the counter shows it). */
  runs: WorkRunRecord[]
  lastRun: RunResult | null
  /** His committed missions: today's and the coming days'. */
  commits: Commitment[]
  /** The ones he has been through: kept (with their bonus) or missed, newest first. */
  commitsDone: Commitment[]
  /** The agents' working hours: today, yesterday, the mark reached today and the next one. History: ?agentHours=1. */
  agentHours: { today: number; yesterday: number; best: { date: string; seconds: number } | null; mark: string | null; next: { hours: number; label: string } | null }
  /** Who books the agents' hours: the engine (it reported in the last 15 min), or open pages. */
  agentHoursFrom: 'engine' | 'page'
  /** Valor with nothing in focus (the owner's setting, 0.7 by default) and when a day ends. */
  settings: { freeValor: number; dayStartsAt: string }
  /** Recent PC sleep / hibernation spans so browser live timers exclude them too. */
  sleeps?: SleepSpan[]
  /** One-time sticky notice when the work book on disk is damaged and needs manual restore. */
  recoveryNote?: { id: string; text: string; tone: 'warn' | 'error'; at: number }
  rule: string
}

export function workSnapshot(file: WorkFile, now: number, offsetMinutes = localOffsetMinutes(now), twins?: ReadonlySet<string>, extraSleeps: ReadonlyArray<SleepSpan> = []): WorkSnapshot {
  const date = localDay(now, offsetMinutes)
  // Only a vow that covers today sets a goal: once it has ended (or before it begins) the counter shows the time
  // with no goal, countdown or stakes, as for someone who made none. Its days keep their record in Mindcraft.
  const vow = file.vow && date >= file.vow.from && date <= file.vow.to ? file.vow : null
  const target = vow ? vow.dailySeconds : null
  const day = file.days[date]
  const seconds = daySeconds(day)
  const week: WorkDayView[] = []
  for (let d = vow?.from || '', guard = 0; vow && target !== null && d <= vow.to && guard < 60; d = addDays(d, 1), guard += 1) {
    const worked = daySeconds(file.days[d])
    const status: WorkDayStatus = worked >= target ? 'hit' : d < date ? 'missed' : d === date ? 'open' : 'ahead'
    week.push({ date: d, seconds: worked, xp: dayXp(file.days[d]), status })
  }
  const summary = daySummary(file, date, date)
  const commitments = [...(vow ? [vow] : []), ...(file.commitments || [])].map(c => evaluateCommitment(file, c, date))
  const baseXp = round1(week.reduce((sum, d) => sum + d.xp, 0))
  const bonusXp = round1(commitments.reduce((sum, c) => sum + c.bonusXp, 0))
  const penaltyXp = round1(commitments.reduce((sum, c) => sum + c.penaltyXp, 0))
  const ownerTotalXp = Math.max(0, Math.round(mindcraftBook(file, date).totals.owner.xp + onlineMissionXpSummary(file).xp))
  return {
    now,
    date,
    targetSeconds: target,
    today: {
      seconds,
      freeSeconds: summary.freeSeconds,
      agentSeconds: summary.agentSeconds,
      missionSeconds: summary.missionSeconds,
      xp: summary.xp,
      done: target !== null && seconds >= target,
      remainingSeconds: summary.remainingSeconds,
      missions: summary.missions,
      agents: summary.agents,
      topXp: summary.topXp,
    },
    summary,
    week,
    vow,
    commitments,
    totals: { xp: baseXp, bonusXp, penaltyXp, netXp: round1(baseXp + bonusXp - penaltyXp) },
    ownerTotalXp,
    spent: missionSpent(file, twins),
    active: file.active,
    counting: Boolean(file.holder && now - file.holder.at < 60_000),
    runs: day?.runs || [],
    commits: commitsToShow(file, now, offsetMinutes),
    commitsDone: commitsDone(file, now),
    lastRun: file.lastRun && now - file.lastRun.endedAt < 3 * 3600_000 ? file.lastRun : null,
    settings: { freeValor: freeValor(file), dayStartsAt: '04:20' },
    agentHoursFrom: file.engineReportAt && now - file.engineReportAt < 15 * 60_000 ? 'engine' : 'page',
    agentHours: (() => {
      const history = agentHoursHistory(file)
      const at = (d: string) => history.find(day => day.date === d)?.seconds || 0
      const today = at(date)
      const best = history.reduce<{ date: string; seconds: number } | null>((top, day) => (!top || day.seconds > top.seconds ? { date: day.date, seconds: day.seconds } : top), null)
      const mark = agentHoursMark(today)
      return { today, yesterday: at(addDays(date, -1)), best, mark: mark.reached, next: mark.next }
    })(),
    ...(mergeSleepSpans([...(file.sleeps || []), ...extraSleeps]).length ? { sleeps: mergeSleepSpans([...(file.sleeps || []), ...extraSleeps]).filter(s => s.to > now - 48 * 3600_000) } : {}),
    rule: vow ? WORK_RULE : WORK_RULE_NO_VOW,
  }
}

/**
 * What is left of the day's goal, in words: "27 min to go", "2 h 14 min to go", "goal reached".
 * Minutes round up, so it never says "0 min to go" while the day is not done.
 */
export function timeToGo(seconds: number, targetSeconds: number): string {
  const left = Math.max(0, Math.ceil(targetSeconds - seconds))
  if (left <= 0) return 'goal reached'
  const minutes = Math.ceil(left / 60)
  if (minutes < 60) return `${minutes} min to go`
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''} to go`
}

/** `1:23:45`. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const two = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`
}
