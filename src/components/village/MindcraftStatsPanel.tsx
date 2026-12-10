'use client'

// ░▒▓ MINDCRAFT STATS SURFACE — Chart + Selected Day/Hour Drill-Down behind the timer click ▓▒░
// Spec: docs/missions/mindcraft-stats-surface.md
//       docs/research/2026-12-07_mission-credit-ledger.md
//
// - Opens on Today with HoursChart immediately visible beside the selected-period drill-down
//   (side by side ~50/50 on desktop, stacked on narrow viewports; chart stays visible on drill-down).
// - Carbon & Silicon switches filter both the chart and the selected-period / all-time breakdown.
// - Day clicks (7/28d) and hour clicks (24h) update the period label and contents.
// - Surfaces Carbon as plain H:MM:SS + XP (no gross/infer/tokens), and Silicon as compact
//   MM:SS ◇ MM:SS (gross ◇ inference with hover tooltips, no non-infer) plus XP and tokens.
// - Compact content-width agent summary rows; Today-by-agent and All-time sections open by default
//   so agent rows stay visible, with a short smooth transition respecting prefers-reduced-motion.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

import { HoursChart, type ChartSeries, type HourBar, type RebuiltDays } from './MindcraftChart'
import { addDays, formatClock, localDay, type MindcraftBook } from '../../lib/village/work-vow'
import {
  filterAgentsByScope,
  filterPeriodStats,
  formatLedgerInference,
  formatLedgerTokensCompact,
  formatLedgerXp,
  formatMissionLabel,
  LEDGER_REFRESH,
  type CreditTotals,
  type LedgerAgentStats,
  type TokenTotals,
} from '../../lib/village/ledger-stats'
import type { LedgerStatsResponse } from '../../lib/village/ledger-stats-server'
import { runtimeWord } from '../../lib/agent-engine-types'
import { useLedgerPush } from '../../lib/village/ledger-push'

const CARBON = '#f1dca8'
const SILICON = '#d8b4fe'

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
    infer.tag === 'missing' ? 'Inference work: missing sample' : `Inference work: ${infer.text}`,
    `Gross work: ${formatStatsClock(totals.ms)}`,
  ]
  if (totals.inferEstimatedLines > 0) parts.push(`${totals.inferEstimatedLines} span(s) estimated`)
  if (totals.inferMissingLines > 0) parts.push(`${totals.inferMissingLines} model span(s) missing inference sample`)
  return parts.join(' · ')
}

/** Smooth collapsible body with short transition that respects prefers-reduced-motion. */
function SmoothDisclosure({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      data-smooth-disclosure={open ? 'open' : 'closed'}
      className={`grid transition-[grid-template-rows] duration-[280ms] ease-out motion-reduce:transition-none ${
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      }`}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  )
}

function PeriodMetricStrip({
  totals,
  tone = 'neutral',
  carbonOnly = false,
}: {
  totals: CreditTotals
  tone?: 'carbon' | 'silicon' | 'neutral'
  carbonOnly?: boolean
}) {
  const xpColor = tone === 'carbon' ? CARBON : tone === 'silicon' ? SILICON : '#fff3cf'
  if (carbonOnly) {
    return (
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[12px] tabular-nums">
        <span className="font-bold" data-ledger-xp="1" style={{ color: CARBON }}>
          {formatLedgerXp(totals.xp)}
        </span>
        <span className="text-white/85" data-ledger-duration="work" title="Your time">
          {formatCarbonClock(totals.ms)}
        </span>
      </div>
    )
  }
  const infer = formatStatsInferClock(totals)
  return (
    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[12px] tabular-nums">
      <span className="font-bold" data-ledger-xp="1" style={{ color: xpColor }}>
        {formatLedgerXp(totals.xp)}
      </span>
      <span className="inline-flex items-baseline gap-1">
        <span
          className="text-white/85"
          data-ledger-duration="work"
          title={`Gross work: ${formatStatsClock(totals.ms)} (elapsed credited work including tool waits, excluding owner approval waits)`}
        >
          {formatStatsClock(totals.ms)}
        </span>
        <span className="text-white/35" aria-hidden="true">◇</span>
        <span
          className={infer.tag === 'missing' ? 'italic text-amber-200/80' : 'text-violet-200/85'}
          data-ledger-duration="infer"
          data-infer-tag={infer.tag}
          title={inferTitle(totals)}
        >
          {infer.text}
        </span>
      </span>
      <span
        className={totals.tokens.reported ? 'text-white/65' : 'text-white/45'}
        data-ledger-tokens="1"
        title={tokenTitle(totals.tokens)}
      >
        {formatLedgerTokensCompact(totals.tokens)}
      </span>
      {totals.chainXp > 0 && (
        <span className="text-[11px] text-sky-200/75" title="Portion inherited via agent-to-agent message chain (how: chain)">
          chain {formatLedgerXp(totals.chainXp)}
        </span>
      )}
    </div>
  )
}

/** Compact content-width agent summary row expanding smoothly into individual missions. */
function CompactAgentRow({
  agent,
  scopeId,
  defaultOpen = false,
}: {
  agent: LedgerAgentStats
  scopeId: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const isOwner = agent.who === 'owner'
  const canOpen = agent.missions.length > 0
  const infer = formatStatsInferClock(agent)

  return (
    <div className="flex flex-col items-start" data-ledger-agent={`${scopeId}:${agent.who}`}>
      <button
        type="button"
        onClick={() => canOpen && setOpen(v => !v)}
        aria-expanded={open}
        className={`inline-flex w-fit max-w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded px-1.5 py-1 text-left text-[12.5px] tabular-nums ${
          canOpen ? 'cursor-pointer hover:bg-white/10' : ''
        }`}
      >
        <span className="font-bold" style={{ color: isOwner ? CARBON : SILICON }}>
          {canOpen ? (open ? '▾ ' : '▸ ') : ''}
          {agent.name}
          {agent.runtime && <span className="ml-1 text-[10.5px] font-normal text-white/45">{runtimeWord(agent.runtime)}</span>}
        </span>
        <span className="font-bold text-white/90">{formatLedgerXp(agent.xp)}</span>
        {isOwner ? (
          <span className="text-white/80" data-ledger-duration="work" title="Your time">
            {formatCarbonClock(agent.ms)}
          </span>
        ) : (
          <>
            <span className="inline-flex items-baseline gap-1">
              <span className="text-white/80" data-ledger-duration="work" title={`Gross work: ${formatStatsClock(agent.ms)}`}>
                {formatStatsClock(agent.ms)}
              </span>
              <span className="text-white/35" aria-hidden="true">◇</span>
              <span
                className={infer.tag === 'missing' ? 'italic text-amber-200/80' : 'text-violet-200/80'}
                data-ledger-duration="infer"
                data-infer-tag={infer.tag}
                title={inferTitle(agent)}
              >
                {infer.text}
              </span>
            </span>
            <span
              className={agent.tokens.reported ? 'text-white/60' : 'text-white/40'}
              title={tokenTitle(agent.tokens)}
            >
              {formatLedgerTokensCompact(agent.tokens)}
            </span>
          </>
        )}
      </button>

      {canOpen && (
        <SmoothDisclosure open={open}>
          <div className="mb-1 ml-3 flex flex-col gap-1 border-l border-white/15 pl-2.5 pt-0.5">
            {agent.missions.map(m => {
              const mInfer = formatStatsInferClock(m)
              return (
                <div
                  key={m.mission ?? '__none__'}
                  data-ledger-mission={`${scopeId}:${agent.who}:${m.mission ?? 'none'}`}
                  className="flex flex-col gap-0.5 py-0.5"
                >
                  <div className="flex flex-wrap items-baseline gap-x-2 text-[12.5px]">
                    <span className={m.mission ? 'text-white/90' : 'italic text-white/55'}>
                      {formatMissionLabel(m.mission)}
                    </span>
                    <span className="font-bold tabular-nums text-white/85">{formatLedgerXp(m.xp)}</span>
                    {isOwner && (
                      <span className="tabular-nums text-white/70" data-ledger-duration="work" title="Your time">
                        {formatCarbonClock(m.ms)}
                      </span>
                    )}
                  </div>
                  {!isOwner && (
                    <div className="flex flex-wrap items-baseline gap-x-2 text-[11.5px] tabular-nums text-white/65">
                      <span className="inline-flex items-baseline gap-1">
                        <span data-ledger-duration="work" title={`Gross work: ${formatStatsClock(m.ms)}`}>
                          {formatStatsClock(m.ms)}
                        </span>
                        <span className="text-white/35" aria-hidden="true">◇</span>
                        <span
                          className={mInfer.tag === 'missing' ? 'italic text-amber-200/80' : 'text-violet-200/80'}
                          data-ledger-duration="infer"
                          data-infer-tag={mInfer.tag}
                          title={inferTitle(m)}
                        >
                          {mInfer.text}
                        </span>
                      </span>
                      <span className={m.tokens.reported ? '' : 'text-white/40'} title={tokenTitle(m.tokens)}>
                        {formatLedgerTokensCompact(m.tokens)}
                      </span>
                      {m.chainXp > 0 && (
                        <span className="text-sky-200/75" title="Inherited via chain (how: chain)">
                          chain {formatLedgerXp(m.chainXp)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </SmoothDisclosure>
      )}
    </div>
  )
}

/** Agent section open by default so agent rows stay visible, with smooth reduced-motion toggle. */
function CollapsibleAgentSection({
  id,
  title,
  agents,
  emptyText,
  defaultOpen = true,
}: {
  id: string
  title: string
  agents: LedgerAgentStats[]
  emptyText: string
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="mc-card overflow-hidden" data-stats-section={id}>
      <button
        type="button"
        data-stats-toggle={id}
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-baseline justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-white/5"
      >
        <span className="mc-strong text-[13px] text-white">
          {open ? '▾ ' : '▸ '}
          {title}
        </span>
        <span className="shrink-0 text-[11.5px] tabular-nums text-white/50">
          {agents.length} {agents.length === 1 ? 'agent' : 'agents'}
        </span>
      </button>
      <SmoothDisclosure open={open}>
        <div className="border-t border-white/10 bg-black/20 px-1.5 py-1">
          {agents.length === 0 ? (
            <div className="px-1.5 py-1 text-[12px] text-white/45">{emptyText}</div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {agents.map(agent => (
                <CompactAgentRow key={agent.who} agent={agent} scopeId={id} />
              ))}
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
  /** Live ticking Carbon & Silicon seconds for today's chart bar. */
  liveToday?: { carbon: number; silicon: number }
  /** Optional preloaded ledger data (used in tests or SSR). */
  initialData?: LedgerStatsResponse | null
  /** Optional preloaded work book data for the chart (used in tests or SSR). */
  initialBook?: (MindcraftBook & { rebuilt?: RebuiltDays; hours?: HourBar[] }) | null
}

export function MindcraftStatsPanel({
  today: todayProp,
  liveToday,
  initialData,
  initialBook,
}: MindcraftStatsPanelProps = {}) {
  const fallbackToday = todayProp || initialData?.days[0]?.date || localDay(Date.now())
  const [ledger, setLedger] = useState<LedgerStatsResponse | null>(initialData ?? null)
  const [book, setBook] = useState<(MindcraftBook & { rebuilt?: RebuiltDays; hours?: HourBar[] }) | null>(initialBook ?? null)
  const [ledgerError, setLedgerError] = useState<string | null>(null)
  const [bookError, setBookError] = useState<string | null>(null)
  const [loading, setLoading] = useState(!initialData)

  // Always resets to Today on a fresh mount/opening.
  const [selection, setSelection] = useState<StatsPeriodSelection>({ kind: 'day', key: fallbackToday })
  const [chartRange, setChartRange] = useState<24 | 7 | 28>(7)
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
  const periodLabel = formatPeriodLabel(selection, fallbackToday)

  const rawPeriod = useMemo(() => {
    if (!ledger) return null
    if (selection.kind === 'hour') {
      return ledger.hours.find(h => h.hour === selection.key) ?? null
    }
    return ledger.days.find(d => d.date === selection.key) ?? null
  }, [ledger, selection])

  const filteredPeriod = useMemo(
    () => filterPeriodStats(rawPeriod, { carbon: carbonOn, silicon: siliconOn }),
    [rawPeriod, carbonOn, siliconOn],
  )

  const allTimeAgents = useMemo(
    () => filterAgentsByScope(ledger?.byAgent ?? [], { carbon: carbonOn, silicon: siliconOn }),
    [ledger, carbonOn, siliconOn],
  )

  // Work-book fallback numbers for the selected period when the ledger has no lines for it yet.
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

  const refresh = ledger?.refresh ?? LEDGER_REFRESH

  return (
    <div className="mt-2 flex flex-col gap-2" data-mindcraft="ledger-stats">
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

      {/* Full-width HoursChart on top, day breakdown full width below (owner, 9 Dec: 28d bars and day breakdown were crammed side by side). */}
      <div className="flex flex-col gap-3" data-stats-layout="stacked">
        {/* Top: Full-width always-visible HoursChart */}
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
              onPickDay={handlePickDay}
              picked={selection.kind === 'day' ? selection.key : null}
              onPickHour={handlePickHour}
              pickedHour={selection.kind === 'hour' ? selection.key : null}
            />
          ) : null}
        </div>

        {/* Bottom: Full-width selected period drill-down */}
        <div className="flex w-full min-w-0 flex-col gap-2" data-stats-pane="detail">
          <div className="mc-card px-2.5 py-2" data-stats-period={selection.key}>
            <div className="flex items-baseline justify-between gap-2">
              <div className="mc-strong text-[14px] text-white" data-stats-period-label="1">
                {periodLabel}
              </div>
              <span className="text-[11px] uppercase tracking-[0.14em] text-white/45">
                {selection.kind === 'hour' ? 'hour' : 'day'}
              </span>
            </div>

            {neitherSelected ? (
              <div className="mt-1 text-[12.5px] text-white/50">Turn on Carbon or Silicon to see work.</div>
            ) : ledgerError ? (
              <div className="mt-1 text-[12px] text-rose-200">{ledgerError}</div>
            ) : !ledger && loading ? (
              <div className="mt-1 text-[12.5px] text-white/50">Reading mission credit ledger…</div>
            ) : filteredPeriod.lineCount > 0 ? (
              <div className="mt-1">
                <PeriodMetricStrip
                  totals={filteredPeriod}
                  tone={carbonOn && !siliconOn ? 'carbon' : siliconOn && !carbonOn ? 'silicon' : 'neutral'}
                  carbonOnly={carbonOn && !siliconOn}
                />
              </div>
            ) : (
              <div className="mt-1 flex flex-col gap-1" data-ledger-empty="1">
                <div className="text-[12.5px] text-white/65">
                  {ledger && ledger.days.length === 0
                    ? "No ledger yet: agents' time per mission starts at the engine restart."
                    : 'No ledger lines for this period under the active filter.'}
                </div>
                {bookPeriodSeconds && (
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] tabular-nums text-white/75">
                    {carbonOn && (
                      <span style={{ color: CARBON }}>
                        you {formatClock(bookPeriodSeconds.carbon)}
                        {bookPeriodSeconds.carbonXp !== null ? ` · ${formatLedgerXp(bookPeriodSeconds.carbonXp)}` : ''}
                      </span>
                    )}
                    {siliconOn && (
                      <span style={{ color: SILICON }}>
                        agents {formatClock(bookPeriodSeconds.silicon)}
                        {bookPeriodSeconds.siliconXp !== null ? ` · ${formatLedgerXp(bookPeriodSeconds.siliconXp)}` : ''}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Carbon (owner) mission contributions for the selected period */}
          {carbonOn && filteredPeriod.owner && (
            <div className="mc-card px-2 py-1.5" data-stats-section="carbon-owner">
              <div className="mc-label mb-0.5 px-1">Carbon · your missions</div>
              <CompactAgentRow agent={filteredPeriod.owner} scopeId={`period-${selection.key}`} defaultOpen />
            </div>
          )}

          {/* Selected period agents — open by default so rows stay visible */}
          {siliconOn && (
            <CollapsibleAgentSection
              id="period-agents"
              title={isToday ? 'Today by agent' : 'Agents in period'}
              agents={filteredPeriod.siliconAgents}
              emptyText="No agent ledger credits in this period."
            />
          )}

          {/* All-time agents — open by default so rows stay visible */}
          {!neitherSelected && (
            <CollapsibleAgentSection
              id="all-time-agents"
              title="All-time by agent"
              agents={allTimeAgents}
              emptyText="No ledger credits recorded yet."
            />
          )}
        </div>
      </div>

      <div
        data-ledger-refresh="cadence"
        className="border-t border-white/10 pt-1.5 text-[11px] leading-snug text-white/50"
      >
        Agents: gross ◇ inference (hover for details; <span className="italic">~</span> estimated).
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
