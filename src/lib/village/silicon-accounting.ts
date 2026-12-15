// ░▒▓ SILICON MISSION ACCOUNTING — pure ledger rollup & formatters per Silicon mission ▓▒░
// Spec: C:/7c_oasis/docs/missions/mindcraft-silicon-agent-accounting.md
//
// Reads append-only data/work-ledger/YYYY-MM-DD.jsonl spans by mission identity (never title or
// ambiguous bare filename):
//   - Excludes owner reading/voice (`who === 'owner'`, `kind === 'look' | 'voice'`) and `carbon:` spans.
//   - Sums credited agent elapsed work (`kind === 'turn' | 'helper'`) and reported tokens across agents.
//   - Keeps machine job time (`kind === 'machine'`) strictly separate from agent elapsed work.
//   - Distinguishes explicit measured zero tokens (`{ total: 0 }` / `{ in: 0, out: 0 }`) from missing
//     (`tokens: null`), marks estimated split spans (`~`) and partial coverage (`*`), and never
//     fabricates usage or silently clears read failures.

import { isNamedIn } from './mission-dispatch'
import type { LedgerLine, LedgerTokens } from './ledger-stats'

export interface SiliconMissionTokens {
  in: number
  out: number
  cacheRead: number
  cacheWrite: number
  /** Tokens from spans that reported `{ total }` only without an in/out split. */
  totalOnly: number
  /** True when at least one span reported breakdown fields (`in`/`out`/`cacheRead`/`cacheWrite`). */
  hasBreakdown: boolean
  /** Total reported tokens (0 with `reported: true` is an explicit measured zero, never missing). */
  total: number
  /** True when at least one credited agent span carried a non-null tokens object (including measured 0). */
  reported: boolean
  /** Number of credited agent spans with `tokens: null` (missing usage). */
  unreportedCount: number
  /** Number of credited agent spans with `tokensEstimated: true` (split turns shared by wall time). */
  estimatedCount: number
  /** Total credited agent work spans (`turn` + `helper`) counted on this mission. */
  spanCount: number
}

export interface SiliconMissionAgentBreakdown {
  who: string
  name: string
  agentMs: number
  machineMs: number
  tokens: SiliconMissionTokens
}

export type SiliconAccountingStatus = 'ok' | 'ambiguous' | 'unknown'

export interface SiliconMissionAccounting {
  /** `ok`: reconciled cleanly; `ambiguous`: same-basename Carbon mission exists & only bare legacy lines exist; `unknown`: ledger read unavailable. */
  status: SiliconAccountingStatus
  /** Sum of credited agent elapsed work (`turn` + `helper`) in ms; excludes owner/look/voice/carbon/machine. */
  agentMs: number
  /** Sum of machine job time (`kind === 'machine'`) in ms; kept distinct from `agentMs`. */
  machineMs: number
  /** Number of credited agent work spans (`turn` + `helper`). */
  spanCount: number
  /** Number of machine spans (`kind === 'machine'`). */
  machineSpanCount: number
  /** Aggregated reported token totals across credited agent work spans. */
  tokens: SiliconMissionTokens
  /** Per-agent breakdown sorted by `agentMs` desc, then `machineMs` desc, then name. */
  agents: SiliconMissionAgentBreakdown[]
  /** Count of legacy bare-stem lines skipped because a same-basename Carbon mission exists. */
  skippedAmbiguousCount?: number
}

export function emptySiliconTokens(): SiliconMissionTokens {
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
    spanCount: 0,
  }
}

export function emptySiliconAccounting(): SiliconMissionAccounting {
  return {
    status: 'ok',
    agentMs: 0,
    machineMs: 0,
    spanCount: 0,
    machineSpanCount: 0,
    tokens: emptySiliconTokens(),
    agents: [],
  }
}

export function unknownSiliconAccounting(): SiliconMissionAccounting {
  return {
    status: 'unknown',
    agentMs: 0,
    machineMs: 0,
    spanCount: 0,
    machineSpanCount: 0,
    tokens: emptySiliconTokens(),
    agents: [],
  }
}

const UNASSIGNED_PLACEHOLDERS = new Set(['', 'unassigned', 'nobody', 'nobody yet', 'none', 'tbd', 'n/a', '—', '-'])

/** Strip balanced parenthetical role notes like `"Gina (the Stats page); Hipster (look)"`. */
function stripParentheticals(text: string): string {
  let out = ''
  let depth = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '(') depth += 1
    else if (ch === ')' && depth > 0) depth -= 1
    else if (depth === 0) out += ch
  }
  return out
}

/**
 * Extract assigned agent names from a mission's `who:` header in order of appearance.
 * Handles multi-agent headers (`"Gina (Stats); Hipster (look)"`, `"Wizard, Academy"`, `"Citizens + Gina"`),
 * preserves live roster casing when `names` is provided, and returns `[]` for unassigned headers.
 */
export function assignedMissionAgents(who: string, names: string[] = []): string[] {
  const raw = String(who || '').trim()
  if (!raw || UNASSIGNED_PLACEHOLDERS.has(raw.toLowerCase())) return []

  const stripped = stripParentheticals(raw)
  const seen = new Set<string>()
  const out: Array<{ name: string; pos: number }> = []

  const add = (candidate: string, pos: number) => {
    const clean = candidate.replace(/\s+/g, ' ').trim()
    const lower = clean.toLowerCase()
    if (!clean || UNASSIGNED_PLACEHOLDERS.has(lower) || seen.has(lower)) return
    seen.add(lower)
    out.push({ name: clean, pos })
  }

  // First match known roster names (handles multi-word names like "Merge Kid", "Mindcraft Editor").
  const lowerStripped = stripped.toLowerCase()
  for (const rosterName of names) {
    const trimmed = rosterName.trim()
    if (!trimmed) continue
    if (isNamedIn(stripped, trimmed)) {
      const pos = lowerStripped.indexOf(trimmed.toLowerCase())
      add(trimmed, pos >= 0 ? pos : Number.MAX_SAFE_INTEGER)
    }
  }

  // Also parse explicit delimiter-separated segments so unassigned-to-live-roster names or offline tests stay visible.
  let cursor = 0
  for (const part of stripped.split(/\s*(?:[,;+&/]|\band\b)\s*/i)) {
    const clean = part.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9._-]+$/g, '').trim()
    const pos = clean ? lowerStripped.indexOf(clean.toLowerCase(), cursor) : -1
    if (pos >= 0) cursor = pos + clean.length
    if (!clean) continue
    // Skip if a matched roster name already covers this segment.
    const alreadyCovered = out.some(item => isNamedIn(clean, item.name))
    if (!alreadyCovered) add(clean, pos >= 0 ? pos : Number.MAX_SAFE_INTEGER)
  }

  out.sort((a, b) => a.pos - b.pos)
  return out.map(item => item.name)
}

/** Readable owner label for a Silicon mission row: `"Gina, Hipster"` or `"Unassigned"`. */
export function formatAssignedAgents(who: string, names: string[] = []): string {
  const list = assignedMissionAgents(who, names)
  return list.length > 0 ? list.join(', ') : 'Unassigned'
}

function nonNeg(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

function foldTokens(target: SiliconMissionTokens, tokens: LedgerTokens | null, estimated?: boolean): void {
  target.spanCount += 1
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
    target.in += nonNeg(tokens.in)
    target.out += nonNeg(tokens.out)
    target.cacheRead += nonNeg(tokens.cacheRead)
    target.cacheWrite += nonNeg(tokens.cacheWrite)
  } else if (tokens.total !== undefined) {
    target.totalOnly += nonNeg(tokens.total)
  }
  target.total = target.in + target.out + target.cacheRead + target.cacheWrite + target.totalOnly
}

/**
 * Pure fold of ledger lines into per-mission Silicon accounting keyed by lowercase mission stem
 * (matching `mission.file.replace(/\.md$/i, '').toLowerCase()`).
 *
 * Isolation rules:
 * - Owner lines (`who === 'owner'`) and owner interaction kinds (`look`, `voice`) are excluded.
 * - `carbon:`-prefixed mission ids are excluded.
 * - `silicon:`-prefixed mission ids always credit that Silicon mission stem.
 * - Legacy bare stems credit only when not present in `ambiguousBareStems` (the set of lowercase
 *   Carbon stems in `docs/questions/`); skipped ambiguous lines are counted honestly.
 * - `kind === 'machine'` is accumulated separately into `machineMs`, never into `agentMs`.
 */
export function foldSiliconMissionAccounting(
  lines: readonly LedgerLine[],
  ambiguousBareStems: ReadonlySet<string> = new Set(),
): Record<string, SiliconMissionAccounting> {
  interface MutableBucket {
    agentMs: number
    machineMs: number
    spanCount: number
    machineSpanCount: number
    tokens: SiliconMissionTokens
    skippedAmbiguousCount: number
    agents: Map<string, SiliconMissionAgentBreakdown>
  }

  const buckets = new Map<string, MutableBucket>()
  const getBucket = (key: string): MutableBucket => {
    let b = buckets.get(key)
    if (!b) {
      b = {
        agentMs: 0,
        machineMs: 0,
        spanCount: 0,
        machineSpanCount: 0,
        tokens: emptySiliconTokens(),
        skippedAmbiguousCount: 0,
        agents: new Map(),
      }
      buckets.set(key, b)
    }
    return b
  }

  for (const line of lines) {
    if (!line.mission) continue
    if (line.who.toLowerCase() === 'owner') continue
    if (line.kind === 'look' || line.kind === 'voice') continue
    if (line.kind !== 'turn' && line.kind !== 'helper' && line.kind !== 'machine') continue

    const rawMission = line.mission.trim()
    if (/^carbon:/i.test(rawMission)) continue
    const explicitSilicon = /^silicon:/i.test(rawMission)
    const stem = rawMission.replace(/^silicon:/i, '').replace(/\.md$/i, '').trim()
    if (!stem) continue
    const key = stem.toLowerCase()

    if (!explicitSilicon && ambiguousBareStems.has(key)) {
      getBucket(key).skippedAmbiguousCount += 1
      continue
    }

    const bucket = getBucket(key)
    const ms = nonNeg(line.ms)
    let agent = bucket.agents.get(line.who)
    if (!agent) {
      agent = { who: line.who, name: line.name || line.who, agentMs: 0, machineMs: 0, tokens: emptySiliconTokens() }
      bucket.agents.set(line.who, agent)
    } else if (line.name) {
      agent.name = line.name
    }

    if (line.kind === 'machine') {
      bucket.machineMs += ms
      bucket.machineSpanCount += 1
      agent.machineMs += ms
      continue
    }

    bucket.agentMs += ms
    bucket.spanCount += 1
    foldTokens(bucket.tokens, line.tokens, line.tokensEstimated)
    agent.agentMs += ms
    foldTokens(agent.tokens, line.tokens, line.tokensEstimated)
  }

  const out: Record<string, SiliconMissionAccounting> = Object.create(null)
  for (const [key, b] of buckets) {
    const status: SiliconAccountingStatus =
      b.spanCount === 0 && b.machineSpanCount === 0 && b.skippedAmbiguousCount > 0 ? 'ambiguous' : 'ok'
    const agents = Array.from(b.agents.values()).sort(
      (a, c) => c.agentMs - a.agentMs || c.machineMs - a.machineMs || a.name.localeCompare(c.name),
    )
    out[key] = {
      status,
      agentMs: b.agentMs,
      machineMs: b.machineMs,
      spanCount: b.spanCount,
      machineSpanCount: b.machineSpanCount,
      tokens: b.tokens,
      agents,
      ...(b.skippedAmbiguousCount > 0 ? { skippedAmbiguousCount: b.skippedAmbiguousCount } : {}),
    }
  }
  return out
}

/** Compact duration for Silicon mission Spent column (`<1m`, `12m`, `1h05`, `12h30`). */
export function formatCompactAgentDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  if (totalSeconds < 1) return '—'
  if (totalSeconds < 60) return '<1m'
  const totalMinutes = Math.floor(totalSeconds / 60)
  if (totalMinutes < 60) return `${totalMinutes}m`
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  return `${hours}h${String(mins).padStart(2, '0')}`
}

/** Exact H:MM:SS duration for tooltips and detail breakdowns. */
export function formatExactClockMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${h}:${pad(m)}:${pad(sec)}`
}

export interface FormattedSiliconSpent {
  text: string
  title: string
  tag: 'ok' | 'none' | 'unknown' | 'ambiguous'
}

export function formatSiliconSpent(accounting: SiliconMissionAccounting | undefined): FormattedSiliconSpent {
  if (!accounting || accounting.status === 'unknown') {
    return {
      text: '?',
      tag: 'unknown',
      title: 'Agent work unknown (mission ledger unavailable)',
    }
  }
  if (accounting.status === 'ambiguous') {
    return {
      text: '?',
      tag: 'ambiguous',
      title: `Ambiguous bare mission filename shared with Carbon (${accounting.skippedAmbiguousCount || 0} unprefixed ledger span(s) excluded)`,
    }
  }
  const extraParts: string[] = []
  if (accounting.agents.length > 0) {
    const active = accounting.agents.filter(a => a.agentMs > 0)
    if (active.length > 0) {
      extraParts.push(active.map(a => `${a.name} ${formatCompactAgentDuration(a.agentMs)}`).join(', '))
    }
  }
  if (accounting.machineMs > 0) {
    extraParts.push(`machine ${formatCompactAgentDuration(accounting.machineMs)} (kept separate)`)
  }
  if (accounting.skippedAmbiguousCount) {
    extraParts.push(`${accounting.skippedAmbiguousCount} bare legacy span(s) skipped (same-name Carbon file)`)
  }
  if (accounting.agentMs < 1000) {
    return {
      text: '—',
      tag: 'none',
      title: extraParts.length ? `No agent elapsed work recorded · ${extraParts.join(' · ')}` : 'No agent work recorded in ledger',
    }
  }
  return {
    text: formatCompactAgentDuration(accounting.agentMs),
    tag: 'ok',
    title: [
      `Agent elapsed work: ${formatExactClockMs(accounting.agentMs)} (${accounting.spanCount} ${accounting.spanCount === 1 ? 'span' : 'spans'})`,
      ...extraParts,
    ].join(' · '),
  }
}

export interface FormattedSiliconTokens {
  text: string
  title: string
  tag: 'exact' | 'zero' | 'estimated' | 'partial' | 'missing' | 'none' | 'unknown' | 'ambiguous'
}

function compactTokenNumber(n: number): string {
  if (n === 0) return '0'
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 1 : 2)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 100_000 ? 0 : 1)}k`
  return String(Math.round(n))
}

export function formatSiliconTokens(accounting: SiliconMissionAccounting | undefined): FormattedSiliconTokens {
  if (!accounting || accounting.status === 'unknown') {
    return {
      text: '?',
      tag: 'unknown',
      title: 'Tokens unknown (mission ledger unavailable)',
    }
  }
  if (accounting.status === 'ambiguous') {
    return {
      text: '?',
      tag: 'ambiguous',
      title: `Tokens ambiguous (bare filename shared with Carbon; ${accounting.skippedAmbiguousCount || 0} unprefixed span(s) excluded)`,
    }
  }
  const { tokens, spanCount } = accounting
  if (spanCount === 0) {
    return {
      text: '—',
      tag: 'none',
      title: 'No agent work recorded in ledger',
    }
  }
  if (!tokens.reported) {
    return {
      text: 'n/a',
      tag: 'missing',
      title: `Tokens not reported on ${tokens.unreportedCount} recorded agent ${tokens.unreportedCount === 1 ? 'span' : 'spans'}`,
    }
  }
  const compact = compactTokenNumber(tokens.total)
  const prefix = tokens.estimatedCount > 0 ? '~' : ''
  const suffix = tokens.unreportedCount > 0 ? '*' : ''
  const text = `${prefix}${compact}${suffix}`

  const detail: string[] = []
  if (tokens.total === 0) {
    detail.push('0 tokens reported (measured zero)')
  } else {
    if (tokens.hasBreakdown) {
      detail.push(`in ${tokens.in.toLocaleString()}`, `out ${tokens.out.toLocaleString()}`)
      if (tokens.cacheRead > 0) detail.push(`cache read ${tokens.cacheRead.toLocaleString()}`)
      if (tokens.cacheWrite > 0) detail.push(`cache write ${tokens.cacheWrite.toLocaleString()}`)
    }
    if (tokens.totalOnly > 0) detail.push(`total-only ${tokens.totalOnly.toLocaleString()}`)
  }
  if (tokens.estimatedCount > 0) detail.push(`${tokens.estimatedCount} split span(s) estimated`)
  if (tokens.unreportedCount > 0) detail.push(`partial: ${tokens.unreportedCount} of ${tokens.spanCount} span(s) unreported`)
  if (accounting.skippedAmbiguousCount) {
    detail.push(`${accounting.skippedAmbiguousCount} bare legacy span(s) skipped (same-name Carbon file)`)
  }

  const tag: FormattedSiliconTokens['tag'] =
    tokens.unreportedCount > 0
      ? 'partial'
      : tokens.estimatedCount > 0
        ? 'estimated'
        : tokens.total === 0
          ? 'zero'
          : 'exact'

  return { text, tag, title: detail.join(' · ') }
}
