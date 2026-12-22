// ░▒▓ LEDGER STATS — pure folds over data/work-ledger/YYYY-MM-DD.jsonl ▓▒░
// Spec: C:/7c_oasis/docs/research/2026-12-07_mission-credit-ledger.md
//       C:/7c_oasis/docs/missions/mindcraft-stats-surface.md
//
// Each line is one append-only credit span with XP fixed at write time.
// Folds compute Days -> Agents -> Missions, Hours -> Agents -> Missions,
// and per-mission rollups with:
//   - Gross work (`ms`): elapsed credited work including tool waits, excluding owner approval waits.
//   - Net inference (`inferMs`): model time, with estimate & missing-sample counts preserved.
//   - Non-inference work (`nonInferMs = max(0, ms - inferMs)`): never falsely labeled "tool wait".
//   - Agents keyed by `who` (never by `name`, so renames stay unified).
//   - `mission: null` preserved so totals always reconcile.
//   - `tokens: null` (e.g. Grok, machine jobs) stays unreported (`reported: false`), never coerced to 0.
//   - Lines with `how: 'chain'` tracked apart (`chainMs`, `chainXp`, `chainLines`) while included in totals.

import { hourKey, localDay, localOffsetMinutes } from './work-vow'

export type LedgerKind = 'turn' | 'helper' | 'machine' | 'look' | 'voice'

export type LedgerHow = 'message' | 'chain' | 'said' | 'who' | 'look' | 'none'

export interface LedgerTokens {
  in?: number
  out?: number
  cacheRead?: number
  cacheWrite?: number
  /** Reported aggregate total when breakdown fields are absent (e.g. Claude helper notices, Pi ACP). */
  total?: number
}

export interface LedgerLine {
  v: number
  end: number
  who: string
  name: string
  runtime: string | null
  kind: LedgerKind
  mission: string | null
  how: LedgerHow
  ms: number
  inferMs: number
  inferEstimated?: boolean
  tokens: LedgerTokens | null
  tokensEstimated?: boolean
  part?: string
  mult: number
  valor: number
  rate: number
  xp: number
}

export interface TokenTotals {
  in: number
  out: number
  cacheRead: number
  cacheWrite: number
  /** Tokens from spans that reported `{ total }` only without an in/out split. */
  totalOnly: number
  /** True when at least one span reported breakdown fields (`in`/`out`/`cacheRead`/`cacheWrite`). */
  hasBreakdown: boolean
  /** Sum of all reported tokens (`in + out + cacheRead + cacheWrite + totalOnly`). */
  total: number
  /** False when every span in this bucket had `tokens: null` (show "not reported", never 0). */
  reported: boolean
  /** Number of spans in this bucket that carried `tokens: null`. */
  unreportedCount: number
  /** Number of spans in this bucket with `tokensEstimated: true` (split turns shared by wall time). */
  estimatedCount: number
}

export interface CreditTotals {
  xp: number
  /** Gross work: elapsed credited work (includes tool waits, excludes owner approval waits). */
  ms: number
  /** Net inference: model time. */
  inferMs: number
  /** Non-inference work: `max(0, ms - inferMs)` (includes tool waits and other non-model work). */
  nonInferMs: number
  /** Portion of `inferMs` coming from estimated inference spans (`inferEstimated: true`). */
  inferEstimatedMs: number
  /** Number of spans whose inference time was estimated (`inferEstimated: true`). */
  inferEstimatedLines: number
  /** Number of model spans (`turn`/`helper`, non-owner, `ms > 0`) with missing inference sample (`inferMs === 0`). */
  inferMissingLines: number
  /** Number of model spans with an exact measured inference sample (`inferMs > 0 && !inferEstimated`). */
  inferMeasuredLines: number
  tokens: TokenTotals
  chainMs: number
  chainXp: number
  chainLines: number
  lineCount: number
}

export interface LedgerAgentMissionStats extends CreditTotals {
  mission: string | null
}

export interface LedgerAgentStats extends CreditTotals {
  who: string
  name: string
  runtime: string | null
  missions: LedgerAgentMissionStats[]
}

export interface LedgerMissionAgentStats extends CreditTotals {
  who: string
  name: string
  runtime: string | null
}

export interface LedgerMissionStats extends CreditTotals {
  mission: string | null
  agents: LedgerMissionAgentStats[]
}

export interface LedgerHourStats extends CreditTotals {
  /** Local clock hour key matching HoursChart's `HourBar.hour`: "YYYY-MM-DDTHH". */
  hour: string
  date: string
  agents: LedgerAgentStats[]
  missions: LedgerMissionStats[]
}

export interface LedgerDayStats extends CreditTotals {
  date: string
  agents: LedgerAgentStats[]
  missions: LedgerMissionStats[]
  hours: LedgerHourStats[]
}

export interface LedgerStatsBook extends CreditTotals {
  days: LedgerDayStats[]
  hours: LedgerHourStats[]
  byAgent: LedgerAgentStats[]
  byMission: LedgerMissionStats[]
}

export interface LedgerScopeFilter {
  carbon: boolean
  silicon: boolean
}

export interface FilteredPeriodStats extends CreditTotals {
  agents: LedgerAgentStats[]
  owner: LedgerAgentStats | null
  siliconAgents: LedgerAgentStats[]
  missions: LedgerMissionStats[]
}

export interface LedgerRefreshInfo {
  engineFlushSeconds: number
  ownerBeatSeconds: number
  pagePollSeconds: number
}

export const LEDGER_REFRESH: LedgerRefreshInfo = {
  engineFlushSeconds: 3,
  ownerBeatSeconds: 60,
  pagePollSeconds: 60,
}

const VALID_KINDS = new Set<LedgerKind>(['turn', 'helper', 'machine', 'look', 'voice'])
const VALID_HOWS = new Set<LedgerHow>(['message', 'chain', 'said', 'who', 'look', 'none'])
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/
/** Safe epoch-ms bounds well inside JS Date (±8.64e15) with headroom for timezone offsets and 04:20 shift. */
export const MIN_LEDGER_END_MS = 86_400_000
export const MAX_LEDGER_END_MS = 8_639_999_000_000_000
const HOUR_MS = 3_600_000
const MAX_SPLIT_HOURS = 48

function nonNegNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback
}

function roundXp(xp: number): number {
  return Math.round(xp * 100) / 100
}

/** Local Mindcraft day key (`YYYY-MM-DD`, 04:20 boundary) matching work-vow `localDay` and `snapshot.date`. */
export function mindcraftDayOfLine(endMs: number, offsetMinutes?: number): string {
  return offsetMinutes === undefined ? localDay(endMs) : localDay(endMs, offsetMinutes)
}

/** Local clock hour bucket key for a moment (`"YYYY-MM-DDTHH"`), matching work-vow `hourKey(end - 1)`. */
export function hourBucketKey(endMs: number, offsetMinutes?: number): string {
  const probe = Math.max(0, endMs - 1)
  return offsetMinutes === undefined ? hourKey(probe) : hourKey(probe, offsetMinutes)
}

function shareInt(total: number, fraction: number, left: number, last: boolean): number {
  if (last) return left
  return Math.max(0, Math.min(left, Math.round(total * fraction)))
}

/**
 * Split a ledger line backwards across local clock hours in exact proportion to elapsed time,
 * matching `work-vow.ts addHourly` so a 50 min turn ending at 10:10 credits 40 min to 09 and 10 min to 10.
 * The sum of `ms`, `inferMs`, `xp`, and `tokens` across returned slices equals the original line exactly.
 */
export function splitLineAcrossHours(
  line: LedgerLine,
  offsetMinutes?: number,
): Array<{ hour: string; line: LedgerLine }> {
  const offset = offsetMinutes === undefined ? localOffsetMinutes(line.end) : offsetMinutes
  if (!(line.ms > 0)) {
    return [{ hour: hourBucketKey(line.end, offset), line }]
  }

  const slices: Array<{ hour: string; end: number; ms: number }> = []
  let remaining = line.ms
  let curEnd = line.end
  for (let guard = 0; remaining > 0 && guard < MAX_SPLIT_HOURS; guard += 1) {
    const local = curEnd + offset * 60_000
    const hourStart = Math.floor((local - 1) / HOUR_MS) * HOUR_MS - offset * 60_000
    const spanInHour = Math.max(1, curEnd - hourStart)
    const hitFloor = guard === MAX_SPLIT_HOURS - 1 || hourStart <= MIN_LEDGER_END_MS
    const partMs = hitFloor ? remaining : Math.min(remaining, spanInHour)
    slices.push({ hour: hourKey(curEnd - 1, offset), end: curEnd, ms: partMs })
    remaining -= partMs
    curEnd = hourStart
    if (hitFloor) break
  }

  if (slices.length <= 1) {
    const only = slices[0]
    return [{ hour: only ? only.hour : hourBucketKey(line.end, offset), line }]
  }

  const totalMs = slices.reduce((sum, s) => sum + s.ms, 0)
  let inferLeft = line.inferMs
  let xpLeft = line.xp
  const tok = line.tokens
  const tokLeft = tok
    ? {
        in: tok.in !== undefined ? tok.in : undefined,
        out: tok.out !== undefined ? tok.out : undefined,
        cacheRead: tok.cacheRead !== undefined ? tok.cacheRead : undefined,
        cacheWrite: tok.cacheWrite !== undefined ? tok.cacheWrite : undefined,
        total: tok.total !== undefined ? tok.total : undefined,
      }
    : null

  return slices.map((slice, idx) => {
    const last = idx === slices.length - 1
    const f = totalMs > 0 ? slice.ms / totalMs : 0
    const inferMs = shareInt(line.inferMs, f, inferLeft, last)
    inferLeft -= inferMs
    const xp = last ? roundXp(xpLeft) : roundXp(line.xp * f)
    xpLeft = roundXp(xpLeft - xp)

    let tokens: LedgerTokens | null = null
    if (tok && tokLeft) {
      tokens = {}
      for (const k of ['in', 'out', 'cacheRead', 'cacheWrite', 'total'] as const) {
        const orig = tok[k]
        const leftVal = tokLeft[k]
        if (orig !== undefined && leftVal !== undefined) {
          const v = shareInt(orig, f, leftVal, last)
          tokens[k] = v
          tokLeft[k] = leftVal - v
        }
      }
    }

    return {
      hour: slice.hour,
      line: {
        ...line,
        end: slice.end,
        ms: slice.ms,
        inferMs,
        xp,
        tokens,
        ...(tokens ? { tokensEstimated: true } : {}),
      },
    }
  })
}

export function emptyTokenTotals(): TokenTotals {
  return {
    in: 0,
    out: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalOnly: 0,
    hasBreakdown: false,
    total: 0,
    reported: false,
    unreportedCount: 0,
    estimatedCount: 0,
  }
}

export function emptyCreditTotals(): CreditTotals {
  return {
    xp: 0,
    ms: 0,
    inferMs: 0,
    nonInferMs: 0,
    inferEstimatedMs: 0,
    inferEstimatedLines: 0,
    inferMissingLines: 0,
    inferMeasuredLines: 0,
    tokens: emptyTokenTotals(),
    chainMs: 0,
    chainXp: 0,
    chainLines: 0,
    lineCount: 0,
  }
}

function parseTokens(raw: unknown): LedgerTokens | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const hasBreakdown = ['in', 'out', 'cacheRead', 'cacheWrite'].some(
    k => typeof obj[k] === 'number' && Number.isFinite(obj[k] as number),
  )
  const hasTotal = typeof obj.total === 'number' && Number.isFinite(obj.total) && obj.total >= 0
  if (!hasBreakdown && !hasTotal) return null
  if (!hasBreakdown) {
    return { total: nonNegNumber(obj.total) }
  }
  return {
    in: nonNegNumber(obj.in),
    out: nonNegNumber(obj.out),
    cacheRead: nonNegNumber(obj.cacheRead),
    cacheWrite: nonNegNumber(obj.cacheWrite),
    ...(hasTotal ? { total: nonNegNumber(obj.total) } : {}),
  }
}

/** Parse one JSONL line into a validated LedgerLine; returns null on blank or malformed input. */
export function parseLedgerLine(raw: string): LedgerLine | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>

  const end = typeof obj.end === 'number' && Number.isFinite(obj.end) ? obj.end : NaN
  const who = typeof obj.who === 'string' ? obj.who.trim() : ''
  if (!Number.isFinite(end) || end < MIN_LEDGER_END_MS || end > MAX_LEDGER_END_MS || !who) return null

  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : who
  const runtime = typeof obj.runtime === 'string' && obj.runtime.trim() ? obj.runtime.trim() : null
  const kind: LedgerKind = typeof obj.kind === 'string' && VALID_KINDS.has(obj.kind as LedgerKind) ? (obj.kind as LedgerKind) : 'turn'
  const mission = typeof obj.mission === 'string' && obj.mission.trim() ? obj.mission.trim() : null
  const how: LedgerHow = typeof obj.how === 'string' && VALID_HOWS.has(obj.how as LedgerHow) ? (obj.how as LedgerHow) : 'none'

  const ms = nonNegNumber(obj.ms)
  const inferMs = Math.min(ms, nonNegNumber(obj.inferMs))
  const tokens = parseTokens(obj.tokens)
  const mult = nonNegNumber(obj.mult, 1)
  const valor = nonNegNumber(obj.valor, 1)
  const rate = nonNegNumber(obj.rate, 1)
  const xp = nonNegNumber(obj.xp)
  const part = typeof obj.part === 'string' && obj.part.trim() ? obj.part.trim() : undefined

  return {
    v: typeof obj.v === 'number' && Number.isFinite(obj.v) ? obj.v : 1,
    end,
    who,
    name,
    runtime,
    kind,
    mission,
    how,
    ms,
    inferMs,
    ...(obj.inferEstimated === true ? { inferEstimated: true } : {}),
    tokens,
    ...(obj.tokensEstimated === true ? { tokensEstimated: true } : {}),
    ...(part ? { part } : {}),
    mult,
    valor,
    rate,
    xp,
  }
}

/** Parse a full JSONL ledger file (skipping blank/malformed lines). */
export function parseLedgerJsonl(text: string): LedgerLine[] {
  const out: LedgerLine[] = []
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = parseLedgerLine(raw)
    if (line) out.push(line)
  }
  return out
}

function addTokens(target: TokenTotals, tokens: LedgerTokens | null, estimated?: boolean): void {
  if (!tokens) {
    target.unreportedCount += 1
    return
  }
  const hasBreakdown =
    tokens.in !== undefined ||
    tokens.out !== undefined ||
    tokens.cacheRead !== undefined ||
    tokens.cacheWrite !== undefined
  target.reported = true
  if (estimated) target.estimatedCount += 1
  if (hasBreakdown) {
    target.hasBreakdown = true
    target.in += nonNegNumber(tokens.in)
    target.out += nonNegNumber(tokens.out)
    target.cacheRead += nonNegNumber(tokens.cacheRead)
    target.cacheWrite += nonNegNumber(tokens.cacheWrite)
  } else if (tokens.total !== undefined) {
    target.totalOnly += nonNegNumber(tokens.total)
  }
  target.total = target.in + target.out + target.cacheRead + target.cacheWrite + target.totalOnly
}

function mergeTokenTotals(target: TokenTotals, src: TokenTotals): void {
  if (src.reported) {
    target.reported = true
    if (src.hasBreakdown) target.hasBreakdown = true
    target.in += src.in
    target.out += src.out
    target.cacheRead += src.cacheRead
    target.cacheWrite += src.cacheWrite
    target.totalOnly += src.totalOnly
    target.total = target.in + target.out + target.cacheRead + target.cacheWrite + target.totalOnly
  }
  target.unreportedCount += src.unreportedCount
  target.estimatedCount += src.estimatedCount
}

function isModelSpan(line: LedgerLine): boolean {
  return line.who !== 'owner' && (line.kind === 'turn' || line.kind === 'helper')
}

export type SiliconNet = { date: string } & Pick<CreditTotals,
  'inferMs' | 'inferEstimatedLines' | 'inferMissingLines' | 'inferMeasuredLines'>

/** Same inference samples as the Silicon rows in Stats, without building any hour, token or mission tables. */
export function siliconNet(date: string, lines: readonly LedgerLine[]): SiliconNet {
  const totals = emptyCreditTotals()
  for (const line of lines) if (isModelSpan(line)) addLineToTotals(totals, line)
  const { inferMs, inferEstimatedLines, inferMissingLines, inferMeasuredLines } = totals
  return { date, inferMs, inferEstimatedLines, inferMissingLines, inferMeasuredLines }
}

function addLineToTotals(target: CreditTotals, line: LedgerLine): void {
  target.xp = roundXp(target.xp + line.xp)
  target.ms += line.ms
  target.inferMs += line.inferMs
  target.nonInferMs = Math.max(0, target.ms - target.inferMs)
  if (isModelSpan(line)) {
    if (line.inferEstimated === true) {
      target.inferEstimatedMs += line.inferMs
      target.inferEstimatedLines += 1
    } else if (line.inferMs > 0) {
      target.inferMeasuredLines += 1
    } else if (line.ms > 0) {
      target.inferMissingLines += 1
    }
  }
  addTokens(target.tokens, line.tokens, line.tokensEstimated)
  if (line.how === 'chain') {
    target.chainMs += line.ms
    target.chainXp = roundXp(target.chainXp + line.xp)
    target.chainLines += 1
  }
  target.lineCount += 1
}

function mergeCreditTotals(target: CreditTotals, src: CreditTotals): void {
  target.xp = roundXp(target.xp + src.xp)
  target.ms += src.ms
  target.inferMs += src.inferMs
  target.nonInferMs = Math.max(0, target.ms - target.inferMs)
  target.inferEstimatedMs += src.inferEstimatedMs
  target.inferEstimatedLines += src.inferEstimatedLines
  target.inferMissingLines += src.inferMissingLines
  target.inferMeasuredLines += src.inferMeasuredLines
  mergeTokenTotals(target.tokens, src.tokens)
  target.chainMs += src.chainMs
  target.chainXp = roundXp(target.chainXp + src.chainXp)
  target.chainLines += src.chainLines
  target.lineCount += src.lineCount
}

function compareCredit(a: CreditTotals, b: CreditTotals): number {
  return b.xp - a.xp || b.ms - a.ms
}

function missionKey(mission: string | null): string {
  return mission === null ? '\0none' : mission
}

interface AgentAcc {
  who: string
  name: string
  runtime: string | null
  latestEnd: number
  totals: CreditTotals
  missions: Map<string, LedgerAgentMissionStats>
}

interface MissionAcc {
  mission: string | null
  totals: CreditTotals
  agents: Map<string, { stats: LedgerMissionAgentStats; latestEnd: number }>
}

function foldLinesBucket(lines: readonly LedgerLine[]): {
  totals: CreditTotals
  agents: LedgerAgentStats[]
  missions: LedgerMissionStats[]
} {
  const totals = emptyCreditTotals()
  const agentMap = new Map<string, AgentAcc>()
  const missionMap = new Map<string, MissionAcc>()

  for (const line of lines) {
    addLineToTotals(totals, line)

    let agentAcc = agentMap.get(line.who)
    if (!agentAcc) {
      agentAcc = {
        who: line.who,
        name: line.name,
        runtime: line.runtime,
        latestEnd: line.end,
        totals: emptyCreditTotals(),
        missions: new Map(),
      }
      agentMap.set(line.who, agentAcc)
    } else if (line.end >= agentAcc.latestEnd) {
      agentAcc.name = line.name
      if (line.runtime) agentAcc.runtime = line.runtime
      agentAcc.latestEnd = line.end
    } else if (!agentAcc.runtime && line.runtime) {
      agentAcc.runtime = line.runtime
    }
    addLineToTotals(agentAcc.totals, line)

    const mKey = missionKey(line.mission)
    let am = agentAcc.missions.get(mKey)
    if (!am) {
      am = { mission: line.mission, ...emptyCreditTotals() }
      agentAcc.missions.set(mKey, am)
    }
    addLineToTotals(am, line)

    let mAcc = missionMap.get(mKey)
    if (!mAcc) {
      mAcc = { mission: line.mission, totals: emptyCreditTotals(), agents: new Map() }
      missionMap.set(mKey, mAcc)
    }
    addLineToTotals(mAcc.totals, line)

    let ma = mAcc.agents.get(line.who)
    if (!ma) {
      ma = {
        stats: { who: line.who, name: line.name, runtime: line.runtime, ...emptyCreditTotals() },
        latestEnd: line.end,
      }
      mAcc.agents.set(line.who, ma)
    } else if (line.end >= ma.latestEnd) {
      ma.stats.name = line.name
      if (line.runtime) ma.stats.runtime = line.runtime
      ma.latestEnd = line.end
    }
    addLineToTotals(ma.stats, line)
  }

  const agents: LedgerAgentStats[] = Array.from(agentMap.values())
    .map(acc => ({
      who: acc.who,
      name: acc.name,
      runtime: acc.runtime,
      ...acc.totals,
      missions: Array.from(acc.missions.values()).sort(
        (a, b) => compareCredit(a, b) || (a.mission ?? '\uffff').localeCompare(b.mission ?? '\uffff'),
      ),
    }))
    .sort((a, b) => compareCredit(a, b) || a.name.localeCompare(b.name))

  const missions: LedgerMissionStats[] = Array.from(missionMap.values())
    .map(acc => ({
      mission: acc.mission,
      ...acc.totals,
      agents: Array.from(acc.agents.values())
        .map(entry => entry.stats)
        .sort((a, b) => compareCredit(a, b) || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => compareCredit(a, b) || (a.mission ?? '\uffff').localeCompare(b.mission ?? '\uffff'))

  return { totals, agents, missions }
}

/** Fold ledger lines into per-hour buckets (`"YYYY-MM-DDTHH"`), splitting spans backwards across hours like addHourly. */
export function foldLedgerHours(
  date: string,
  lines: readonly LedgerLine[],
  offsetMinutes?: number,
): LedgerHourStats[] {
  const byHour = new Map<string, LedgerLine[]>()
  for (const line of lines) {
    for (const piece of splitLineAcrossHours(line, offsetMinutes)) {
      const bucket = byHour.get(piece.hour)
      if (bucket) bucket.push(piece.line)
      else byHour.set(piece.hour, [piece.line])
    }
  }
  return Array.from(byHour.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([hour, bucketLines]) => {
      const folded = foldLinesBucket(bucketLines)
      return {
        hour,
        date,
        ...folded.totals,
        agents: folded.agents,
        missions: folded.missions,
      }
    })
}

/** Group raw ledger lines by Mindcraft day (04:20 local boundary) and fold into a LedgerStatsBook. */
export function foldLinesByMindcraftDay(
  lines: readonly LedgerLine[],
  offsetMinutes?: number,
): LedgerStatsBook {
  const byDay = new Map<string, LedgerLine[]>()
  for (const line of lines) {
    const dayKey = mindcraftDayOfLine(line.end, offsetMinutes)
    const bucket = byDay.get(dayKey)
    if (bucket) bucket.push(line)
    else byDay.set(dayKey, [line])
  }
  const foldedDays = Array.from(byDay.entries()).map(([date, dayLines]) =>
    foldDayLedger(date, dayLines, offsetMinutes),
  )
  return combineFoldedDays(foldedDays)
}

/** Fold one day's ledger lines into per-day, per-agent (with missions), per-mission, and per-hour stats. */
export function foldDayLedger(
  date: string,
  lines: readonly LedgerLine[],
  offsetMinutes?: number,
): LedgerDayStats {
  const folded = foldLinesBucket(lines)
  const hours = foldLedgerHours(date, lines, offsetMinutes)
  return {
    date,
    ...folded.totals,
    agents: folded.agents,
    missions: folded.missions,
    hours,
  }
}

function mergeHourBucket(target: LedgerHourStats, src: LedgerHourStats): void {
  mergeCreditTotals(target, src)

  const agentByWho = new Map(target.agents.map(a => [a.who, a]))
  for (const srcAgent of src.agents) {
    let dst = agentByWho.get(srcAgent.who)
    if (!dst) {
      dst = {
        who: srcAgent.who,
        name: srcAgent.name,
        runtime: srcAgent.runtime,
        ...emptyCreditTotals(),
        missions: [],
      }
      agentByWho.set(srcAgent.who, dst)
      target.agents.push(dst)
    }
    mergeCreditTotals(dst, srcAgent)
    const dstMissions = new Map(dst.missions.map(m => [missionKey(m.mission), m]))
    for (const sm of srcAgent.missions) {
      const mk = missionKey(sm.mission)
      let dm = dstMissions.get(mk)
      if (!dm) {
        dm = { mission: sm.mission, ...emptyCreditTotals() }
        dstMissions.set(mk, dm)
        dst.missions.push(dm)
      }
      mergeCreditTotals(dm, sm)
    }
    dst.missions.sort((a, b) => compareCredit(a, b) || (a.mission ?? '\uffff').localeCompare(b.mission ?? '\uffff'))
  }
  target.agents.sort((a, b) => compareCredit(a, b) || a.name.localeCompare(b.name))

  const missionByKey = new Map(target.missions.map(m => [missionKey(m.mission), m]))
  for (const srcMission of src.missions) {
    const mk = missionKey(srcMission.mission)
    let dm = missionByKey.get(mk)
    if (!dm) {
      dm = { mission: srcMission.mission, ...emptyCreditTotals(), agents: [] }
      missionByKey.set(mk, dm)
      target.missions.push(dm)
    }
    mergeCreditTotals(dm, srcMission)
    const dstAgents = new Map(dm.agents.map(a => [a.who, a]))
    for (const sa of srcMission.agents) {
      let da = dstAgents.get(sa.who)
      if (!da) {
        da = { who: sa.who, name: sa.name, runtime: sa.runtime, ...emptyCreditTotals() }
        dstAgents.set(sa.who, da)
        dm.agents.push(da)
      }
      mergeCreditTotals(da, sa)
    }
    dm.agents.sort((a, b) => compareCredit(a, b) || a.name.localeCompare(b.name))
  }
  target.missions.sort((a, b) => compareCredit(a, b) || (a.mission ?? '\uffff').localeCompare(b.mission ?? '\uffff'))
}

/** Combine already-folded day stats into a multi-day book (newest day first) plus hourly, agent, and mission rollups. */
export function combineFoldedDays(foldedDays: readonly LedgerDayStats[]): LedgerStatsBook {
  const days = [...foldedDays].sort((a, b) => b.date.localeCompare(a.date))
  const bookTotals = emptyCreditTotals()

  const agentMap = new Map<string, { who: string; name: string; runtime: string | null; totals: CreditTotals; missions: Map<string, LedgerAgentMissionStats> }>()
  const missionMap = new Map<string, { mission: string | null; totals: CreditTotals; agents: Map<string, LedgerMissionAgentStats> }>()
  const hourMap = new Map<string, LedgerHourStats>()

  for (const day of days) {
    mergeCreditTotals(bookTotals, day)

    for (const h of day.hours || []) {
      let dst = hourMap.get(h.hour)
      if (!dst) {
        dst = { hour: h.hour, date: h.date, ...emptyCreditTotals(), agents: [], missions: [] }
        hourMap.set(h.hour, dst)
      }
      mergeHourBucket(dst, h)
    }

    for (const agent of day.agents) {
      let aAcc = agentMap.get(agent.who)
      if (!aAcc) {
        aAcc = { who: agent.who, name: agent.name, runtime: agent.runtime, totals: emptyCreditTotals(), missions: new Map() }
        agentMap.set(agent.who, aAcc)
      } else if (!aAcc.runtime && agent.runtime) {
        aAcc.runtime = agent.runtime
      }
      mergeCreditTotals(aAcc.totals, agent)

      for (const m of agent.missions) {
        const mKey = missionKey(m.mission)
        let am = aAcc.missions.get(mKey)
        if (!am) {
          am = { mission: m.mission, ...emptyCreditTotals() }
          aAcc.missions.set(mKey, am)
        }
        mergeCreditTotals(am, m)
      }
    }

    for (const mission of day.missions) {
      const mKey = missionKey(mission.mission)
      let mAcc = missionMap.get(mKey)
      if (!mAcc) {
        mAcc = { mission: mission.mission, totals: emptyCreditTotals(), agents: new Map() }
        missionMap.set(mKey, mAcc)
      }
      mergeCreditTotals(mAcc.totals, mission)

      for (const agent of mission.agents) {
        let ma = mAcc.agents.get(agent.who)
        if (!ma) {
          ma = { who: agent.who, name: agent.name, runtime: agent.runtime, ...emptyCreditTotals() }
          mAcc.agents.set(agent.who, ma)
        }
        mergeCreditTotals(ma, agent)
      }
    }
  }

  const byAgent: LedgerAgentStats[] = Array.from(agentMap.values())
    .map(acc => ({
      who: acc.who,
      name: acc.name,
      runtime: acc.runtime,
      ...acc.totals,
      missions: Array.from(acc.missions.values()).sort(
        (a, b) => compareCredit(a, b) || (a.mission ?? '\uffff').localeCompare(b.mission ?? '\uffff'),
      ),
    }))
    .sort((a, b) => compareCredit(a, b) || a.name.localeCompare(b.name))

  const byMission: LedgerMissionStats[] = Array.from(missionMap.values())
    .map(acc => ({
      mission: acc.mission,
      ...acc.totals,
      agents: Array.from(acc.agents.values()).sort((a, b) => compareCredit(a, b) || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => compareCredit(a, b) || (a.mission ?? '\uffff').localeCompare(b.mission ?? '\uffff'))

  const hours = Array.from(hourMap.values()).sort((a, b) => b.hour.localeCompare(a.hour))

  return {
    ...bookTotals,
    days,
    hours,
    byAgent,
    byMission,
  }
}

/** Pure convenience fold from raw `{ date, lines }` day inputs to a full LedgerStatsBook. */
export function foldLedgerDays(
  dayInputs: ReadonlyArray<{ date: string; lines: readonly LedgerLine[] }>,
  offsetMinutes?: number,
): LedgerStatsBook {
  const valid = dayInputs.filter(d => DATE_KEY_RE.test(d.date))
  return combineFoldedDays(valid.map(d => foldDayLedger(d.date, d.lines, offsetMinutes)))
}

/** Filter an agent list by Carbon (`who === 'owner'`) and Silicon (`who !== 'owner'`) switches. */
export function filterAgentsByScope(
  agents: readonly LedgerAgentStats[],
  scope: LedgerScopeFilter,
): LedgerAgentStats[] {
  return agents.filter(agent => (agent.who === 'owner' ? scope.carbon : scope.silicon))
}

/**
 * Pure filter over any folded period (`LedgerDayStats`, `LedgerHourStats`, or `{ agents }`)
 * returning exact recomputed totals, owner row, silicon agent rows, and mission rollups for the
 * active Carbon / Silicon switches.
 */
export function filterPeriodStats(
  period: { agents: readonly LedgerAgentStats[] } | null | undefined,
  scope: LedgerScopeFilter,
): FilteredPeriodStats {
  const totals = emptyCreditTotals()
  if (!period) {
    return { ...totals, agents: [], owner: null, siliconAgents: [], missions: [] }
  }
  const agents = filterAgentsByScope(period.agents, scope)
  const missionMap = new Map<string, { mission: string | null; totals: CreditTotals; agents: LedgerMissionAgentStats[] }>()

  for (const agent of agents) {
    mergeCreditTotals(totals, agent)
    for (const m of agent.missions) {
      const mKey = missionKey(m.mission)
      let acc = missionMap.get(mKey)
      if (!acc) {
        acc = { mission: m.mission, totals: emptyCreditTotals(), agents: [] }
        missionMap.set(mKey, acc)
      }
      mergeCreditTotals(acc.totals, m)
      acc.agents.push({
        who: agent.who,
        name: agent.name,
        runtime: agent.runtime,
        xp: m.xp,
        ms: m.ms,
        inferMs: m.inferMs,
        nonInferMs: m.nonInferMs,
        inferEstimatedMs: m.inferEstimatedMs,
        inferEstimatedLines: m.inferEstimatedLines,
        inferMissingLines: m.inferMissingLines,
        inferMeasuredLines: m.inferMeasuredLines,
        tokens: { ...m.tokens },
        chainMs: m.chainMs,
        chainXp: m.chainXp,
        chainLines: m.chainLines,
        lineCount: m.lineCount,
      })
    }
  }

  const owner = agents.find(a => a.who === 'owner') ?? null
  const siliconAgents = agents.filter(a => a.who !== 'owner')
  const missions: LedgerMissionStats[] = Array.from(missionMap.values())
    .map(acc => ({
      mission: acc.mission,
      ...acc.totals,
      agents: acc.agents.sort((a, b) => compareCredit(a, b) || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => compareCredit(a, b) || (a.mission ?? '\uffff').localeCompare(b.mission ?? '\uffff'))

  return {
    ...totals,
    agents,
    owner,
    siliconAgents,
    missions,
  }
}

/** Format milliseconds as compact human time (`1:05:12`, `14m 20s`, `42s`, `0s`). */
export function formatLedgerDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, '0')}s`
  return `${seconds}s`
}

/** Format XP to at most one decimal place (`12.5 XP`, `42 XP`). */
export function formatLedgerXp(xp: number): string {
  const rounded = Math.round(xp * 10) / 10
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)} XP`
}

/** Format compact token counts. Unreported buckets always show "not reported", never "0". */
export function formatLedgerTokens(tokens: TokenTotals): string {
  if (!tokens.reported) return 'not reported'
  const n = tokens.total
  const compact = n >= 1_000_000
    ? `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`
    : n >= 1_000
      ? `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}k`
      : String(Math.round(n))
  const prefix = tokens.estimatedCount > 0 ? '~' : ''
  return tokens.unreportedCount > 0 ? `${prefix}${compact} tok*` : `${prefix}${compact} tok`
}

/** Ultra-compact token badge for tight total strips (shows "— tok" when no agent reported tokens). */
export function formatLedgerTokensCompact(tokens: TokenTotals): string {
  if (!tokens.reported) return '— tok'
  return formatLedgerTokens(tokens)
}

/** Format net inference time with honest estimate / missing-sample markers. */
export function formatLedgerInference(
  totals: Pick<CreditTotals, 'inferMs' | 'inferEstimatedLines' | 'inferMissingLines' | 'inferMeasuredLines'>,
): { text: string; tag: 'exact' | 'estimated' | 'missing' | 'none' } {
  const hasModelSamples = totals.inferMeasuredLines > 0 || totals.inferEstimatedLines > 0
  if (totals.inferMs > 0) {
    if (totals.inferEstimatedLines > 0) {
      return { text: `~${formatLedgerDuration(totals.inferMs)} infer`, tag: 'estimated' }
    }
    return { text: `${formatLedgerDuration(totals.inferMs)} infer`, tag: 'exact' }
  }
  if (totals.inferMissingLines > 0 && !hasModelSamples) {
    return { text: '0s infer (no sample)', tag: 'missing' }
  }
  return { text: '0s infer', tag: 'none' }
}

/** Display label for a mission stem (`null` -> "No mission"). */
export function formatMissionLabel(mission: string | null): string {
  if (!mission) return 'No mission'
  return mission.replace(/^\d{4}-\d{2}-\d{2}_/, '').replace(/[-_]+/g, ' ')
}
