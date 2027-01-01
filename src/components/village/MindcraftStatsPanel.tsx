'use client'

// ░▒▓ MINDCRAFT STATS SURFACE — Hourly Chart + Split Carbon/Silicon Today + Columnar Agent Tables ▓▒░
// Spec: docs/missions/mindcraft-stats-surface.md
//       docs/research/2026-12-07_mission-credit-ledger.md
//       docs/questions/2026-12-09_try-it-mindcraft-stats-layout.md (owner, 10 Dec 13:59)
//
// - Opens on the hourly (24 h) full-width chart first, with 7 days / 28 days one click away.
// - Keeps ONE authoritative Today total per lane (Carbon and Silicon cleanly separated with matching
//   time + XP provenance; ledger-only gross/net/tokens subtotals clearly labeled inside the ledger table).
// - Right under the chart on Today: "Carbon" (With agents, On missions, In the Oasis, Total) and
//   "Silicon" (Total + currently working agents at a glance).
// - "Today by agent" and "All-time by agent" use right-aligned 5-column tabular layout on desktop
//   (Name + harness left; Gross, Net, Tokens, XP right) and wrap cleanly into two non-overflowing
//   lines on narrow/phone viewports (< 560px) so names and XP never clip.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { HoursChart, type ChartSeries, type EndedSplit, type HourBar, type RebuiltDays, type SiliconLedgerBucket } from './MindcraftChart'
import { addDays, formatClock, localDay, type MindcraftBook, type WorkSnapshot } from '../../lib/village/work-vow'
import {
  filterAgentsByScope,
  filterPeriodStats,
  formatLedgerInference,
  formatLedgerTokensCompact,
  formatMissionLabel,
  LEDGER_REFRESH,
  type CreditTotals,
  type LedgerAgentStats,
  type TokenTotals,
} from '../../lib/village/ledger-stats'
import type { LedgerStatsResponse } from '../../lib/village/ledger-stats-server'
import { useLedgerPush } from '../../lib/village/ledger-push'
import { useLiveWork } from './useLiveWork'
import { carbonRows, siliconRows, useSecond, WorkRowList } from './WorkRows'
import { StatsAgentName, StatsHarness } from './StatsAgentName'

const CARBON = '#f1dca8'
const SILICON = '#d8b4fe'

/**
 * Container-query responsive 5-column ledger layout keyed on actual `[data-stats-pane="detail"]` width
 * (never viewport width, so a 560px viewport with a 96px rail leaving a 432px popup stays in clean 2-line mode):
 * - Container >= 500px (e.g. 680px desktop popup -> ~614px pane): 5 columns [Name+harness | Gross | Net | Tokens | XP].
 * - Container < 500px (e.g. 432px rail-open popup or 366px phone popup): 2 clean lines with full Name+harness & zero clipping.
 */
const LEDGER_CONTAINER_CSS = `
.mc-stats-detail { container-type: inline-size; }
.mc-ledger-header { display: none; }
.mc-ledger-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  column-gap: 0.5rem;
  row-gap: 0.125rem;
  font-variant-numeric: tabular-nums;
}
.mc-ledger-metrics {
  grid-column: 1 / -1;
  grid-row: 2;
  display: flex;
  align-items: baseline;
  justify-content: flex-end;
  column-gap: 0.5rem;
  font-size: 11.5px;
}
.mc-ledger-xp {
  grid-column: 2;
  grid-row: 1;
  white-space: nowrap;
  text-align: right;
}
.mc-ledger-spacer { display: none; }
/* On phones give the agent the full first line. Keep XP beside the figures when it fits. */
@container (max-width: 319px) {
  [data-ledger-agent] [data-stats-columns="row"] { display: flex; flex-wrap: wrap; }
  [data-ledger-agent] [data-agent-name] { flex-basis: 100%; flex-wrap: wrap; }
  [data-ledger-agent] [data-stats-agent] { max-width: calc(100% - 1.5rem); white-space: normal; overflow-wrap: anywhere; }
  [data-ledger-agent] .mc-ledger-xp { margin-left: auto; }
}
@container (min-width: 500px) {
  .mc-ledger-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 5rem 5.25rem 5.25rem 4.75rem;
    align-items: baseline;
    column-gap: 0.625rem;
    font-variant-numeric: tabular-nums;
  }
  .mc-ledger-row {
    grid-template-columns: minmax(0, 1fr) 5rem 5.25rem 5.25rem 4.75rem;
    column-gap: 0.625rem;
    row-gap: 0;
  }
  .mc-ledger-metrics {
    display: contents;
    font-size: inherit;
  }
  .mc-ledger-xp { grid-column: 5; }
  .mc-ledger-sep { display: none; }
  .mc-ledger-spacer { display: inline; }
  .mc-ledger-tok-unit { display: none; }
}
`

const DAY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
})

export type StatsPeriodSelection =
  | { kind: 'day'; key: string }
  | { kind: 'hour'; key: string }

export function formatDayHeading(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? date : DAY_FORMAT.format(parsed)
}

export function formatHourHeading(hour: string): string {
  const datePart = hour.slice(0, 10)
  const hh = Number(hour.slice(11, 13))
  if (!Number.isFinite(hh)) return hour
  const next = String((hh + 1) % 24).padStart(2, '0')
  return `${formatDayHeading(datePart)} · ${String(hh).padStart(2, '0')}:00–${next}:00`
}

export function formatPeriodLabel(selection: StatsPeriodSelection, today: string): string {
  if (selection.kind === 'hour') return formatHourHeading(selection.key)
  return selection.key === today ? `Today · ${formatDayHeading(selection.key)}` : formatDayHeading(selection.key)
}

function tokenTitle(tokens: TokenTotals): string {
  if (!tokens.reported) return 'Tokens not reported by this runtime or span kind'
  const parts: string[] = []
  if (tokens.hasBreakdown) {
    parts.push(`in ${tokens.in.toLocaleString()}`, `out ${tokens.out.toLocaleString()}`)
    if (tokens.cacheRead > 0) parts.push(`cache read ${tokens.cacheRead.toLocaleString()}`)
    if (tokens.cacheWrite > 0) parts.push(`cache write ${tokens.cacheWrite.toLocaleString()}`)
  }
  if (tokens.totalOnly > 0) parts.push(`total-only ${tokens.totalOnly.toLocaleString()}`)
  if (tokens.estimatedCount > 0) parts.push(`${tokens.estimatedCount} split span(s) estimated`)
  if (tokens.unreportedCount > 0) parts.push(`${tokens.unreportedCount} span(s) unreported`)
  return parts.join(' · ')
}

/** Whole-integer XP display across Stats (no decimals: "98 XP", never "98.4 XP"; owner, 10 Dec). */
export function formatWholeXp(xp: number): string {
  return `${Math.round(xp)} XP`
}

/**
 * Compact token cell: omits the redundant "tok" unit on desktop 5-column layout where the column header
 * already says "Tokens", while preserving "tok" on narrow <500px 2-line rows where headers are hidden.
 */
function TokensCell({ tokens }: { tokens: TokenTotals }) {
  const full = formatLedgerTokensCompact(tokens)
  const match = full.match(/^(.*?)(\s+tok)(\*?)$/)
  if (!match) return <>{full}</>
  const [, value, unit, star] = match
  return (
    <>
      {value}
      <span className="mc-ledger-tok-unit">{unit}</span>
      {star}
    </>
  )
}

/** Colon duration for Silicon rows: `28:19` under an hour, `1:05:12` at an hour or above. */
export function formatStatsClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const mins = Math.floor((totalSeconds % 3600) / 60)
  const secs = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`
}

/** Plain H:MM:SS duration for Carbon (owner) time. */
export function formatCarbonClock(ms: number): string {
  return formatClock(Math.max(0, Math.round(ms / 1000)))
}

export function formatStatsInferClock(totals: CreditTotals): ReturnType<typeof formatLedgerInference> {
  const { tag } = formatLedgerInference(totals)
  if (tag === 'missing') return { text: '—', tag }
  const clock = formatStatsClock(totals.inferMs)
  return { text: tag === 'estimated' ? `~${clock}` : clock, tag }
}

function inferTitle(totals: CreditTotals): string {
  const infer = formatStatsInferClock(totals)
  const parts = [
    infer.tag === 'missing' ? 'Net inference: missing sample' : `Net inference: ${infer.text}`,
    `Gross work: ${formatStatsClock(totals.ms)}`,
  ]
  if (totals.inferEstimatedLines > 0) parts.push(`${totals.inferEstimatedLines} span(s) estimated`)
  if (totals.inferMissingLines > 0) parts.push(`${totals.inferMissingLines} model span(s) missing inference sample`)
  return parts.join(' · ')
}

/** Smooth collapsible body with short transition that keeps closed controls out of Tab order and respects reduced motion. */
function SmoothDisclosure({ open, children }: { open: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current as (HTMLDivElement & { inert?: boolean }) | null
    if (el) el.inert = !open
  }, [open])
  return (
    <div
      ref={ref}
      data-smooth-disclosure={open ? 'open' : 'closed'}
      aria-hidden={!open}
      className={`grid transition-[grid-template-rows,opacity,visibility] duration-[240ms] ease-out motion-reduce:transition-none ${
        open ? 'grid-rows-[1fr] opacity-100 visible' : 'grid-rows-[0fr] opacity-0 invisible pointer-events-none'
      }`}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  )
}

function ColumnHeaderRow({
  leftLabel,
  siliconColumns = true,
}: {
  leftLabel: string
  siliconColumns?: boolean
}) {
  return (
    <div
      data-stats-columns="header"
      className="mc-ledger-header border-b border-white/10 px-1.5 pb-1 pt-0.5 text-[10.5px] font-bold uppercase tracking-[0.12em] text-white/45"
    >
      <span className="truncate text-left">{leftLabel}</span>
      <span className="text-right" title={siliconColumns ? 'Gross elapsed work (including tool waits)' : 'Your time'}>
        {siliconColumns ? 'Gross' : 'Time'}
      </span>
      <span className="text-right" title={siliconColumns ? 'Net model inference time' : undefined}>
        {siliconColumns ? 'Net' : ''}
      </span>
      <span className="text-right">{siliconColumns ? 'Tokens' : ''}</span>
      <span className="text-right">XP</span>
    </div>
  )
}

/**
 * At-a-glance Today section right below the hourly chart:
 * ONE authoritative Today total per lane (matching time + XP provenance from snapshot.summary + live clock).
 * Carbon shows With agents / On missions / In the Oasis + Total; Silicon shows Total + Working now agents.
 */
function TodayAtAGlance({
  periodKey,
  periodLabel,
  snapshot,
  liveToday,
  carbonOn,
  siliconOn,
}: {
  periodKey: string
  periodLabel: string
  snapshot: WorkSnapshot
  liveToday?: { carbon: number; silicon: number; siliconByHour?: Record<string, number>; siliconRunning?: number; siliconEnded?: EndedSplit[] }
  carbonOn: boolean
  siliconOn: boolean
}) {
  const live = useLiveWork()
  const now = useSecond()
  const day = snapshot.summary
  if (!day) return null

  const carbonTotalSeconds = Math.max(day.seconds, liveToday?.carbon ?? 0)
  const siliconTotalSeconds = Math.max(day.agentHours.totalSeconds, liveToday?.silicon ?? 0, live.agents)
  const agents = day.agentHours.agents.map(a => ({ key: a.key, name: a.name, seconds: a.totalSeconds, xp: a.xp }))
  const workingOnly = siliconRows(agents, live.working, now, undefined, live.sleeps).filter(r => r.live)

  return (
    <div className="flex flex-col gap-2" data-stats-today-cards="1" data-stats-period={periodKey} data-stats-split="1">
      <div className="flex items-baseline justify-between gap-2 px-1">
        <div className="mc-strong text-[14px] text-white" data-stats-period-label="1">
          {periodLabel}
        </div>
        <span className="text-[11px] uppercase tracking-[0.14em] text-white/45">today</span>
      </div>

      {!carbonOn && !siliconOn && (
        <div className="mc-card px-2.5 py-2 text-[12.5px] text-white/50">Turn on Carbon or Silicon to see work.</div>
      )}

      {carbonOn && (
        <div className="mc-card px-2.5 py-2" data-stats-section="carbon-today" data-stats-summary="carbon">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="mc-label" style={{ color: CARBON }}>Carbon</span>
            <span className="text-[12.5px] font-bold tabular-nums" data-stats-total="carbon" style={{ color: CARBON }}>
              <span data-ledger-duration="work" title="Carbon total today">Total {formatClock(carbonTotalSeconds)}</span>
              <span className="text-white/50" data-ledger-xp="1"> · {formatWholeXp(day.xp)}</span>
            </span>
          </div>
          <WorkRowList rows={carbonRows(day)} tone="carbon" empty="Nothing counted yet today." />
        </div>
      )}

      {siliconOn && (
        <div className="mc-card px-2.5 py-2" data-stats-section="silicon-today" data-stats-summary="silicon">
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="mc-label" style={{ color: SILICON }}>Silicon</span>
            <span className="text-[12.5px] font-bold tabular-nums" data-stats-total="silicon" style={{ color: SILICON }}>
              <span data-ledger-duration="work" title="Silicon total today">Total {formatClock(siliconTotalSeconds)}</span>
              <span className="text-white/50" data-ledger-xp="1"> · {formatWholeXp(day.agentHours.xp)}</span>
            </span>
          </div>
          <div data-stats-working="1">
            {workingOnly.length > 0 ? (
              <>
                <div className="mb-0.5 text-[11px] uppercase tracking-[0.12em] text-violet-200/60">
                  Working now ({workingOnly.length})
                </div>
                <WorkRowList rows={workingOnly} tone="silicon" empty="No agents working right now." />
              </>
            ) : (
              <div className="py-0.5 text-[12px] text-white/45">No agents working right now.</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** Column-aligned agent row (desktop: 5 columns; narrow < 560px: clean 2-line wrap with zero clipping). */
function CompactAgentRow({
  agent,
  scopeId,
  defaultOpen = false,
  shade = false,
}: {
  agent: LedgerAgentStats
  scopeId: string
  defaultOpen?: boolean
  shade?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const isOwner = agent.who === 'owner'
  const canOpen = agent.missions.length > 0
  const infer = formatStatsInferClock(agent)

  return (
    <div className="flex flex-col" data-ledger-agent={`${scopeId}:${agent.who}`}>
      <div
        onClick={canOpen ? event => {
          // The arrow and the agent's name are independent native buttons. The figures also toggle the breakdown.
          if (event.target instanceof Element && !event.target.closest('button, [data-stats-agent]')) setOpen(v => !v)
        } : undefined}
        data-stats-columns="row"
        style={shade ? { background: 'rgba(255,255,255,0.035)' } : undefined}
        className={`mc-ledger-row w-full rounded px-1.5 py-1 text-left text-[12.5px] ${
          canOpen ? 'cursor-pointer hover:bg-white/10' : ''
        }`}
      >
        <span
          className="col-start-1 row-start-1 flex min-w-0 items-baseline overflow-hidden font-bold"
          data-agent-name="1"
          style={{ color: isOwner ? CARBON : SILICON }}
        >
          {canOpen && (
            <button type="button" aria-label={`Missions for ${agent.name}`} aria-expanded={open}
              onClick={() => setOpen(v => !v)}
              className="min-h-6 w-6 shrink-0 cursor-pointer touch-manipulation rounded-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-amber-200">
              {open ? '▾' : '▸'}
            </button>
          )}
          {isOwner ? agent.name : <StatsAgentName id={agent.who} name={agent.name} />}
          <StatsHarness runtime={agent.runtime} />
        </span>

        <span
          className="mc-ledger-metrics"
          data-stats-metrics="1"
        >
          {isOwner ? (
            <>
              <span className="text-right text-white/85" data-ledger-duration="work" title="Your time">
                {formatCarbonClock(agent.ms)}
              </span>
              <span className="mc-ledger-spacer text-right" aria-hidden="true" />
              <span className="mc-ledger-spacer text-right" aria-hidden="true" />
            </>
          ) : (
            <>
              <span
                className="text-right text-white/85"
                data-ledger-duration="work"
                title={`Gross work: ${formatStatsClock(agent.ms)} (elapsed credited work including tool waits, excluding owner approval waits)`}
              >
                {formatStatsClock(agent.ms)}
              </span>
              <span className="mc-ledger-sep text-white/30" aria-hidden="true">◇</span>
              <span
                className={`text-right ${infer.tag === 'missing' ? 'italic text-amber-200/80' : 'text-violet-200/85'}`}
                data-ledger-duration="infer"
                data-infer-tag={infer.tag}
                title={inferTitle(agent)}
              >
                {infer.text}
              </span>
              <span
                className={`text-right ${agent.tokens.reported ? 'text-white/65' : 'text-white/40'}`}
                data-ledger-tokens="1"
                title={tokenTitle(agent.tokens)}
              >
                <TokensCell tokens={agent.tokens} />
              </span>
            </>
          )}
        </span>

        <span
          className="mc-ledger-xp font-bold"
          data-ledger-xp="1"
          style={{ color: isOwner ? CARBON : '#f5f3ff' }}
        >
          {formatWholeXp(agent.xp)}
        </span>
      </div>

      {canOpen && (
        <SmoothDisclosure open={open}>
          <div className="mb-1 flex flex-col gap-0.5 border-l border-white/15 py-0.5 pl-2">
            {agent.missions.map(m => {
              const mInfer = formatStatsInferClock(m)
              const label = !isOwner && !m.mission ? 'No mission named' : formatMissionLabel(m.mission)
              return (
                <div
                  key={m.mission ?? '__none__'}
                  data-ledger-mission={`${scopeId}:${agent.who}:${m.mission ?? 'none'}`}
                  data-stats-columns="mission"
                  className="mc-ledger-row px-1.5 py-0.5 text-[12px]"
                >
                  <span
                    className={`col-start-1 row-start-1 min-w-0 truncate pl-1.5 ${m.mission ? 'text-white/85' : 'italic text-white/50'}`}
                    title={label}
                  >
                    {label}
                    {!isOwner && m.chainXp > 0 && (
                      <span
                        className="ml-1.5 text-[10.5px] text-sky-200/75"
                        title="Inherited via chain (how: chain)"
                      >
                        chain {formatWholeXp(m.chainXp)}
                      </span>
                    )}
                  </span>

                  <span data-stats-metrics="1" className="mc-ledger-metrics">
                    {isOwner ? (
                      <>
                        <span className="text-right text-white/75" data-ledger-duration="work" title="Your time">
                          {formatCarbonClock(m.ms)}
                        </span>
                        <span className="mc-ledger-spacer text-right" aria-hidden="true" />
                        <span className="mc-ledger-spacer text-right" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        <span
                          className="text-right text-white/70"
                          data-ledger-duration="work"
                          title={`Gross work: ${formatStatsClock(m.ms)}`}
                        >
                          {formatStatsClock(m.ms)}
                        </span>
                        <span className="mc-ledger-sep text-white/30" aria-hidden="true">◇</span>
                        <span
                          className={`text-right ${mInfer.tag === 'missing' ? 'italic text-amber-200/80' : 'text-violet-200/80'}`}
                          data-ledger-duration="infer"
                          data-infer-tag={mInfer.tag}
                          title={inferTitle(m)}
                        >
                          {mInfer.text}
                        </span>
                        <span
                          className={`text-right ${m.tokens.reported ? 'text-white/60' : 'text-white/40'}`}
                          title={tokenTitle(m.tokens)}
                        >
                          <TokensCell tokens={m.tokens} />
                        </span>
                      </>
                    )}
                  </span>

                  <span className="mc-ledger-xp font-bold text-white/85">
                    {formatWholeXp(m.xp)}
                  </span>
                </div>
              )
            })}
          </div>
        </SmoothDisclosure>
      )}
    </div>
  )
}

/** Collapsible column-aligned agent ledger table with optional clearly-labeled ledger subtotal footer. */
function CollapsibleAgentSection({
  id,
  title,
  agents,
  emptyText,
  defaultOpen = true,
  siliconColumns = true,
  ledgerTotals,
}: {
  id: string
  title: string
  agents: LedgerAgentStats[]
  emptyText: string
  defaultOpen?: boolean
  siliconColumns?: boolean
  /** Optional ledger-only subtotal row clearly labeled as ledger provenance. */
  ledgerTotals?: CreditTotals | null
}) {
  const [open, setOpen] = useState(defaultOpen)
  const subtotalInfer = ledgerTotals && ledgerTotals.lineCount > 0 ? formatStatsInferClock(ledgerTotals) : null
  return (
    <div className="mc-card overflow-hidden" data-stats-section={id}>
      <button
        type="button"
        data-stats-toggle={id}
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        className="flex w-full flex-wrap items-baseline justify-between gap-x-2 px-2.5 py-1.5 text-left hover:bg-white/5"
      >
        <span className="mc-strong text-[13px] text-white">
          {open ? '▾ ' : '▸ '}
          {title}
        </span>
        <span className="shrink-0 text-[11.5px] tabular-nums text-white/50">
          ledger · {agents.length} {agents.length === 1 ? 'agent' : 'agents'}
        </span>
      </button>
      <SmoothDisclosure open={open}>
        <div className="border-t border-white/10 bg-black/20 px-1.5 py-1">
          {agents.length === 0 ? (
            <div className="px-1.5 py-1 text-[12px] text-white/45">{emptyText}</div>
          ) : (
            <div className="flex flex-col gap-0.5">
              <ColumnHeaderRow leftLabel="Name · harness" siliconColumns={siliconColumns} />
              {agents.map((agent, index) => (
                <CompactAgentRow key={agent.who} agent={agent} scopeId={id} shade={index % 2 === 1} />
              ))}
              {ledgerTotals && ledgerTotals.lineCount > 0 && siliconColumns && (
                <div
                  data-ledger-subtotal={id}
                  data-stats-columns="subtotal"
                  className="mc-ledger-row mt-0.5 border-t border-white/10 px-1.5 pt-1 text-[12px] text-white/75"
                >
                  <span className="col-start-1 row-start-1 min-w-0 truncate text-[11px] uppercase tracking-[0.1em] text-white/50">
                    Ledger subtotal
                  </span>
                  <span data-stats-metrics="1" className="mc-ledger-metrics">
                    <span className="text-right" title={`Ledger gross work: ${formatStatsClock(ledgerTotals.ms)}`}>
                      {formatStatsClock(ledgerTotals.ms)}
                    </span>
                    <span className="mc-ledger-sep text-white/30" aria-hidden="true">◇</span>
                    <span
                      className={`text-right ${subtotalInfer?.tag === 'missing' ? 'italic text-amber-200/80' : 'text-violet-200/80'}`}
                      title={inferTitle(ledgerTotals)}
                    >
                      {subtotalInfer ? subtotalInfer.text : '—'}
                    </span>
                    <span
                      className={`text-right ${ledgerTotals.tokens.reported ? 'text-white/60' : 'text-white/40'}`}
                      title={tokenTitle(ledgerTotals.tokens)}
                    >
                      <TokensCell tokens={ledgerTotals.tokens} />
                    </span>
                  </span>
                  <span className="mc-ledger-xp font-bold" style={{ color: SILICON }}>
                    {formatWholeXp(ledgerTotals.xp)}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </SmoothDisclosure>
    </div>
  )
}

export interface MindcraftStatsPanelProps {
  /** Local Mindcraft day key (`YYYY-MM-DD`); defaults to newest ledger day or UTC today. */
  today?: string
  /** Live ticking Carbon & Silicon seconds for today's chart bar and Today totals. */
  liveToday?: { carbon: number; silicon: number; siliconByHour?: Record<string, number>; siliconRunning?: number; siliconEnded?: EndedSplit[] }
  /** Optional live work snapshot for Today's Carbon breakdown and Silicon working-now card. */
  snapshot?: WorkSnapshot | null
  /** Optional preloaded ledger data (used in tests or SSR). */
  initialData?: LedgerStatsResponse | null
  /** Optional preloaded work book data for the chart (used in tests or SSR). */
  initialBook?: (MindcraftBook & { rebuilt?: RebuiltDays; hours?: HourBar[] }) | null
}

export function MindcraftStatsPanel({
  today: todayProp,
  liveToday,
  snapshot,
  initialData,
  initialBook,
}: MindcraftStatsPanelProps = {}) {
  const fallbackToday = todayProp || initialData?.days[0]?.date || localDay(Date.now())
  const [ledger, setLedger] = useState<LedgerStatsResponse | null>(initialData ?? null)
  const [book, setBook] = useState<(MindcraftBook & { rebuilt?: RebuiltDays; hours?: HourBar[] }) | null>(initialBook ?? null)
  const [ledgerError, setLedgerError] = useState<string | null>(null)
  const [bookError, setBookError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!initialData)

  // Always opens on Today with the hourly (24 h) chart first (owner, 10 Dec).
  const [selection, setSelection] = useState<StatsPeriodSelection>({ kind: 'day', key: fallbackToday })
  const [chartRange, setChartRange] = useState<24 | 7 | 28>(24)
  const [carbonOn, setCarbonOn] = useState(true)
  const [siliconOn, setSiliconOn] = useState(true)

  const loadLedger = useCallback(async () => {
    try {
      const response = await fetch('/api/village/ledger?days=28', { cache: 'no-store' })
      if (!response.ok) throw new Error(`ledger answered ${response.status}`)
      const json = (await response.json()) as LedgerStatsResponse
      setLedger(json)
      setLedgerError(null)
    } catch (err) {
      setLedgerError(err instanceof Error ? err.message : 'Could not read the ledger')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadBook = useCallback(async () => {
    try {
      const response = await fetch('/api/village/work?mindcraft=1', { cache: 'no-store' })
      if (!response.ok) throw new Error(`work book answered ${response.status}`)
      setBook((await response.json()) as MindcraftBook & { rebuilt?: RebuiltDays; hours?: HourBar[] })
      setBookError(null)
    } catch (err) {
      setBookError(err instanceof Error ? err.message : 'Could not load the hours chart')
    }
  }, [])

  useEffect(() => {
    if (!initialData) {
      void loadLedger()
      const timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') void loadLedger()
      }, LEDGER_REFRESH.pagePollSeconds * 1000)
      return () => window.clearInterval(timer)
    }
    return undefined
  }, [initialData, loadLedger])

  useEffect(() => {
    if (!initialBook) {
      void loadBook()
      const timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') void loadBook()
      }, LEDGER_REFRESH.pagePollSeconds * 1000)
      return () => window.clearInterval(timer)
    }
    return undefined
  }, [initialBook, loadBook])

  // Keep both delta-push listeners (ledger updates within seconds; work book settles after flush).
  useLedgerPush(loadLedger, !initialData)
  useLedgerPush(loadBook, !initialBook, (LEDGER_REFRESH.engineFlushSeconds + 1.5) * 1000)

  const chartSeries: ChartSeries = carbonOn && siliconOn ? 'both' : carbonOn ? 'carbon' : 'silicon'
  const neitherSelected = !carbonOn && !siliconOn

  const handlePickDay = (date: string | null) => {
    setSelection({ kind: 'day', key: date ?? fallbackToday })
  }

  const handlePickHour = (hour: string | null) => {
    if (!hour) setSelection({ kind: 'day', key: fallbackToday })
    else setSelection({ kind: 'hour', key: hour })
  }

  const isToday = selection.kind === 'day' && selection.key === fallbackToday
  const hasTodayCards = isToday && Boolean(snapshot?.summary)
  const periodLabel = formatPeriodLabel(selection, fallbackToday)

  const rawPeriod = useMemo(() => {
    if (!ledger) return null
    if (selection.kind === 'hour') {
      return ledger.hours.find(h => h.hour === selection.key) ?? null
    }
    return ledger.days.find(d => d.date === selection.key) ?? null
  }, [ledger, selection])

  // Always tease apart Carbon and Silicon totals — never show a single blended Carbon+Silicon line.
  const carbonPeriod = useMemo(
    () => filterPeriodStats(rawPeriod, { carbon: true, silicon: false }),
    [rawPeriod],
  )
  const siliconPeriod = useMemo(
    () => filterPeriodStats(rawPeriod, { carbon: false, silicon: true }),
    [rawPeriod],
  )

  const allTimeAgents = useMemo(
    () => filterAgentsByScope(ledger?.byAgent ?? [], { carbon: carbonOn, silicon: siliconOn }),
    [ledger, carbonOn, siliconOn],
  )

  // Single-provenance Silicon ledger buckets keyed by day (`YYYY-MM-DD`) and hour (`YYYY-MM-DDTHH`) so Gross & Net stay paired.
  const siliconLedger = useMemo(() => {
    if (!ledger) return undefined
    const out: Record<string, SiliconLedgerBucket> = {}
    for (const d of ledger.days) {
      const s = filterPeriodStats(d, { carbon: false, silicon: true })
      if (s.inferMeasuredLines > 0 || s.inferEstimatedLines > 0) {
        out[d.date] = {
          grossSeconds: s.ms / 1000,
          netSeconds: s.inferMs / 1000,
          ...(s.inferEstimatedLines > 0 ? { estimated: true } : {}),
          ...(s.inferMissingLines > 0 ? { incomplete: true } : {}),
        }
      }
    }
    for (const h of ledger.hours) {
      const s = filterPeriodStats(h, { carbon: false, silicon: true })
      if (s.inferMeasuredLines > 0 || s.inferEstimatedLines > 0) {
        out[h.hour] = {
          grossSeconds: s.ms / 1000,
          netSeconds: s.inferMs / 1000,
          ...(s.inferEstimatedLines > 0 ? { estimated: true } : {}),
          ...(s.inferMissingLines > 0 ? { incomplete: true } : {}),
        }
      }
    }
    return Object.keys(out).length ? out : undefined
  }, [ledger])

  // Work-book fallback numbers for periods when the ledger has no lines for a lane.
  const bookPeriodSeconds = useMemo(() => {
    if (!book) return null
    if (selection.kind === 'hour') {
      const h = book.hours?.find(item => item.hour === selection.key)
      if (!h) return null
      return { carbon: h.carbon, silicon: h.silicon, carbonXp: null as number | null, siliconXp: null as number | null }
    }
    const ownerDay = book.owner.find(d => d.date === selection.key)
    const oasisDay = book.oasis.find(d => d.date === selection.key)
    const carbonSec = selection.key === fallbackToday && liveToday ? Math.max(ownerDay?.seconds ?? 0, liveToday.carbon) : (ownerDay?.seconds ?? 0)
    const siliconSec = selection.key === fallbackToday && liveToday ? Math.max(oasisDay?.seconds ?? 0, liveToday.silicon) : (oasisDay?.seconds ?? 0)
    return {
      carbon: carbonSec,
      silicon: siliconSec,
      carbonXp: ownerDay?.xp ?? null,
      siliconXp: oasisDay?.xp ?? null,
    }
  }, [book, selection, fallbackToday, liveToday])

  // Strict single-provenance pairing per lane for the period summary card (never mix book time with partial ledger XP).
  const carbonFromLedger = carbonPeriod.lineCount > 0
  const periodCarbonMs = carbonFromLedger ? carbonPeriod.ms : (bookPeriodSeconds?.carbon ?? 0) * 1000
  const periodCarbonXp = carbonFromLedger ? carbonPeriod.xp : (bookPeriodSeconds?.carbonXp ?? null)

  const siliconFromLedger = siliconPeriod.lineCount > 0
  const periodSiliconMs = siliconFromLedger ? siliconPeriod.ms : (bookPeriodSeconds?.silicon ?? 0) * 1000
  const periodSiliconXp = siliconFromLedger ? siliconPeriod.xp : (bookPeriodSeconds?.siliconXp ?? null)
  const periodSiliconInfer = siliconFromLedger ? formatStatsInferClock(siliconPeriod) : null

  const hasAnyPeriodData =
    carbonFromLedger ||
    siliconFromLedger ||
    periodCarbonMs > 0 ||
    periodSiliconMs > 0

  const refresh = ledger?.refresh ?? LEDGER_REFRESH

  return (
    <div className="mt-2 flex flex-col gap-2" data-mindcraft="ledger-stats">
      <style dangerouslySetInnerHTML={{ __html: LEDGER_CONTAINER_CSS }} />
      {/* Top control bar: Carbon & Silicon switches, Today reset, manual reload */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            role="switch"
            aria-checked={carbonOn}
            data-stats-switch="carbon"
            onClick={() => setCarbonOn(v => !v)}
            data-on={carbonOn ? '1' : '0'}
            className="mc-chip"
            style={{ ['--chip-dot' as string]: CARBON }}
          >
            <i aria-hidden />
            Carbon
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={siliconOn}
            data-stats-switch="silicon"
            onClick={() => setSiliconOn(v => !v)}
            data-on={siliconOn ? '1' : '0'}
            className="mc-chip"
            style={{ ['--chip-dot' as string]: SILICON }}
          >
            <i aria-hidden />
            Silicon
          </button>
          {!isToday && (
            <button
              type="button"
              data-stats-reset-today="1"
              onClick={() => setSelection({ kind: 'day', key: fallbackToday })}
              className="rounded border border-amber-300/45 bg-amber-400/15 px-2 py-0.5 text-[11.5px] font-bold text-amber-100 hover:bg-amber-400/25"
            >
              Today
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            setLoading(true)
            void loadLedger()
            void loadBook()
          }}
          className="rounded border border-white/15 px-1.5 py-0.5 text-[11px] text-white/65 hover:border-white/35 hover:text-white"
          title="Reload chart and ledger now"
        >
          {loading ? '…' : '↻'}
        </button>
      </div>

      {/* Full-width HoursChart on top (default hourly), separated Carbon/Silicon breakdown below */}
      <div className="flex flex-col gap-2.5" data-stats-layout="stacked">
        <div className="w-full min-w-0" data-stats-pane="chart">
          {bookError && (
            <div className="mb-1.5 rounded border border-rose-400/40 bg-rose-500/10 px-2 py-1 text-[12px] text-rose-100">
              {bookError}
            </div>
          )}
          {neitherSelected ? (
            <div className="mc-card px-3 py-6 text-center text-[13px] text-white/55">
              Turn on Carbon or Silicon to plot hours.
            </div>
          ) : !book && !bookError ? (
            <div className="mc-card px-3 py-6 text-center text-[13px] text-white/50">Loading hours chart…</div>
          ) : book ? (
            <HoursChart
              owner={book.owner}
              oasis={book.oasis}
              today={fallbackToday}
              series={chartSeries}
              range={chartRange}
              onRangeChange={next => {
                setChartRange(next)
                if (next !== 24 && selection.kind === 'hour') {
                  const matchedDay = ledger?.hours.find(h => h.hour === selection.key)?.date
                  const calDay = selection.key.slice(0, 10)
                  const hr = Number(selection.key.slice(11, 13))
                  setSelection({ kind: 'day', key: matchedDay ?? (hr < 4 ? addDays(calDay, -1) : calDay) })
                }
              }}
              hideSeriesButtons
              liveToday={liveToday}
              rebuilt={book.rebuilt ?? null}
              hours={book.hours ?? []}
              siliconLedger={siliconLedger}
              onPickDay={handlePickDay}
              picked={selection.kind === 'day' ? selection.key : null}
              onPickHour={handlePickHour}
              pickedHour={selection.kind === 'hour' ? selection.key : null}
            />
          ) : null}
        </div>

        {/* Bottom: Either ONE authoritative Today section (Carbon + Silicon cards) OR a clicked period's single-provenance summary */}
        <div className="mc-stats-detail flex w-full min-w-0 flex-col gap-2" data-stats-pane="detail">
          {hasTodayCards && snapshot ? (
            <TodayAtAGlance
              periodKey={selection.key}
              periodLabel={periodLabel}
              snapshot={snapshot}
              liveToday={liveToday}
              carbonOn={carbonOn}
              siliconOn={siliconOn}
            />
          ) : (
            <div className="mc-card px-2.5 py-2" data-stats-period={selection.key}>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <div className="mc-strong text-[14px] text-white" data-stats-period-label="1">
                  {periodLabel}
                </div>
                <span className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                  {selection.kind === 'hour' ? 'hour · ledger' : 'day · ledger'}
                </span>
              </div>

              {neitherSelected ? (
                <div className="mt-1 text-[12.5px] text-white/50">Turn on Carbon or Silicon to see work.</div>
              ) : ledgerError && !hasAnyPeriodData ? (
                <div className="mt-1 text-[12px] text-rose-200">{ledgerError}</div>
              ) : !ledger && loading && !hasAnyPeriodData ? (
                <div className="mt-1 text-[12.5px] text-white/50">Reading mission credit ledger…</div>
              ) : hasAnyPeriodData ? (
                <div className="flex flex-col gap-0.5" data-stats-split="1">
                  <ColumnHeaderRow leftLabel="Lane" siliconColumns={siliconOn} />
                  {carbonOn && (
                    <div
                      data-stats-summary="carbon"
                      data-stats-provenance={carbonFromLedger ? 'ledger' : 'book'}
                      className="mc-ledger-row px-1.5 py-0.5 text-[12.5px]"
                    >
                      <span className="col-start-1 row-start-1 min-w-0 truncate font-bold" style={{ color: CARBON }}>
                        Carbon
                        {!carbonFromLedger && <span className="ml-1.5 text-[10.5px] font-normal text-white/45">book</span>}
                      </span>
                      <span className="mc-ledger-metrics">
                        <span className="text-right text-white/90" data-ledger-duration="work" title="Your time">
                          {formatCarbonClock(periodCarbonMs)}
                        </span>
                        <span className="mc-ledger-spacer text-right" aria-hidden="true" />
                        <span className="mc-ledger-spacer text-right" aria-hidden="true" />
                      </span>
                      <span
                        className="mc-ledger-xp font-bold"
                        data-ledger-xp="1"
                        style={{ color: CARBON }}
                      >
                        {periodCarbonXp !== null ? formatWholeXp(periodCarbonXp) : '—'}
                      </span>
                    </div>
                  )}
                  {siliconOn && (
                    <div
                      data-stats-summary="silicon"
                      data-stats-provenance={siliconFromLedger ? 'ledger' : 'book'}
                      className="mc-ledger-row px-1.5 py-0.5 text-[12.5px]"
                    >
                      <span className="col-start-1 row-start-1 min-w-0 truncate font-bold" style={{ color: SILICON }}>
                        Silicon
                        {!siliconFromLedger && <span className="ml-1.5 text-[10.5px] font-normal text-white/45">book</span>}
                      </span>
                      <span className="mc-ledger-metrics">
                        <span
                          className="text-right text-white/90"
                          data-ledger-duration="work"
                          title={`Gross work: ${formatStatsClock(periodSiliconMs)} (elapsed credited work including tool waits, excluding owner approval waits)`}
                        >
                          {formatStatsClock(periodSiliconMs)}
                        </span>
                        <span className="mc-ledger-sep text-white/30" aria-hidden="true">◇</span>
                        <span
                          className={`text-right ${
                            !periodSiliconInfer
                              ? 'text-white/40'
                              : periodSiliconInfer.tag === 'missing'
                                ? 'italic text-amber-200/80'
                                : 'text-violet-200/85'
                          }`}
                          data-ledger-duration="infer"
                          data-infer-tag={periodSiliconInfer?.tag ?? 'missing'}
                          title={siliconFromLedger ? inferTitle(siliconPeriod) : 'Net inference time'}
                        >
                          {periodSiliconInfer ? periodSiliconInfer.text : '—'}
                        </span>
                        <span
                          className={`text-right ${siliconPeriod.tokens.reported ? 'text-white/65' : 'text-white/40'}`}
                          data-ledger-tokens="1"
                          title={tokenTitle(siliconPeriod.tokens)}
                        >
                          <TokensCell tokens={siliconPeriod.tokens} />
                        </span>
                      </span>
                      <span
                        className="mc-ledger-xp font-bold"
                        data-ledger-xp="1"
                        style={{ color: SILICON }}
                      >
                        {periodSiliconXp !== null ? formatWholeXp(periodSiliconXp) : '—'}
                      </span>
                    </div>
                  )}
                  {ledgerError && <div className="mt-1 text-[11.5px] text-rose-200">{ledgerError}</div>}
                </div>
              ) : (
                <div className="mt-1 text-[12.5px] text-white/60" data-ledger-empty="1">
                  {ledger && ledger.days.length === 0
                    ? "No ledger yet: agents' time per mission starts at the engine restart."
                    : 'No work recorded for this period under the active filter.'}
                </div>
              )}
            </div>
          )}

          {/* Past period owner missions (Today uses the cleaner Carbon card above instead of a flat mission dump) */}
          {!isToday && carbonOn && carbonPeriod.owner && (
            <CollapsibleAgentSection
              key={`carbon-${selection.kind}-${selection.key}`}
              id="carbon-owner"
              title="Carbon · missions in period"
              agents={[carbonPeriod.owner]}
              emptyText="No Carbon missions in this period."
              defaultOpen={false}
              siliconColumns={false}
            />
          )}

          {/* Column-aligned per-agent ledger tables (clearly marked ledger provenance; collapsed on Today quick view) */}
          {siliconOn && (
            <CollapsibleAgentSection
              key={`period-${selection.kind}-${selection.key}-${hasTodayCards ? 'quick' : 'full'}`}
              id="period-agents"
              title={isToday ? 'Today by agent' : 'Agents in period'}
              agents={siliconPeriod.siliconAgents}
              emptyText="No agent ledger credits in this period."
              defaultOpen={!hasTodayCards}
              ledgerTotals={hasTodayCards ? siliconPeriod : null}
            />
          )}

          {!neitherSelected && (
            <CollapsibleAgentSection
              key={`all-time-${hasTodayCards ? 'quick' : 'full'}`}
              id="all-time-agents"
              title="All-time by agent"
              agents={allTimeAgents}
              emptyText="No ledger credits recorded yet."
              defaultOpen={!hasTodayCards}
              siliconColumns={siliconOn}
            />
          )}
        </div>
      </div>

      <div
        data-ledger-refresh="cadence"
        className="border-t border-white/10 pt-1.5 text-[11px] leading-snug text-white/50"
      >
        Ledger columns: Gross (elapsed work) · Net (model thinking; <span className="italic">~</span> estimated) · Tokens · XP.
        {' '}Refresh: agent turns push ~{refresh.engineFlushSeconds}s after end · your timer within {refresh.ownerBeatSeconds}s · poll every {refresh.pagePollSeconds}s.
      </div>
    </div>
  )
}

/**
 * Legacy standalone Past chart export kept for backwards compatibility.
 */
export function MindcraftPastChart({
  today,
  liveToday,
}: {
  today: string
  liveToday: { carbon: number; silicon: number }
}) {
  return <MindcraftStatsPanel today={today} liveToday={liveToday} />
}
