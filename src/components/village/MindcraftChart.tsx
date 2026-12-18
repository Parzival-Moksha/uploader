'use client'

// ░▒▓ MINDCRAFT CHART — hours per day: his (carbon), the agents' (silicon), or both ▓▒░
// The owner, 2026-11-23: "I just wanna see the chart... the last seven days, selectable to the past 28 days... one for
// carbon, one for silicon, and a combined one... draw that number on the chart as a barrier, the 24 hours per day...
// that will give us a carbon to silicon ratio." One axis (hours), grouped bars, a dashed line at 24 agent-hours,
// the ratio under each day (agent hours per hour of his). Colors checked with the dataviz validator on the
// Mindcraft surface (#0d0f16): carbon #c98500, silicon #9d7bf0 (lightness, chroma, colour-blind pairs: pass).

import { useLayoutEffect, useRef, useState } from 'react'
import { addDays, type MindcraftDay } from '../../lib/village/work-vow'

// Formatters made once: toLocaleDateString builds one per call, and the chart re-renders every second (Perf, 25 Nov).
const WEEKDAY_DAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })
const DAY_ONLY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', timeZone: 'UTC' })

export const CARBON_COLOR = '#c98500'
export const SILICON_COLOR = '#9d7bf0'
const ALIVE_HOURS = 24

export type ChartSeries = 'carbon' | 'silicon' | 'both'
type Series = ChartSeries

/** Single-provenance Silicon ledger bucket for a day (`YYYY-MM-DD`) or clock hour (`YYYY-MM-DDTHH`). */
export interface SiliconLedgerBucket {
  /** Ledger gross seconds for this exact bucket (paired provenance with `netSeconds`). */
  grossSeconds: number
  /** Ledger net inference seconds for this exact bucket. */
  netSeconds: number
  /** True when any span in this bucket had estimated inference (`inferEstimated: true`). */
  estimated?: boolean
  /** True when any model span in this bucket missed an inference sample (`inferMissingLines > 0`). */
  incomplete?: boolean
}

export interface ChartDay {
  date: string
  carbon: number
  silicon: number
  /** Ledger-provenance net inference hours for this bucket (undefined when gross-only / no ledger sample). */
  siliconNet?: number
  /** Ledger-provenance gross hours when strictly smaller than booked gross (partial ledger coverage). */
  siliconLedgerGross?: number
  siliconNetEstimated?: boolean
  siliconNetIncomplete?: boolean
  rebuilt?: boolean
}

/** The last 24 clock hours (seconds), from the book's hourly record or rebuilt before it began. */
export type HourBar = { hour: string; carbon: number; silicon: number; rebuilt: boolean }

/** Days before the counter began, rebuilt from the transcripts (seconds). */
export type RebuiltDays = { firstBookDay: string; rule: string; days: Record<string, { carbon: number; silicon: number }> } | null

/** The last `count` days up to today, oldest first, hours (missing days are 0). */
export function chartDays(owner: MindcraftDay[], oasis: MindcraftDay[], today: string, count: number, rebuilt: RebuiltDays = null): ChartDay[] {
  const mine = new Map(owner.map(day => [day.date, day.seconds]))
  const theirs = new Map(oasis.map(day => [day.date, day.seconds]))
  const out: ChartDay[] = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = addDays(today, -i)
    const old = rebuilt && date < rebuilt.firstBookDay ? rebuilt.days[date] : undefined
    if (old && !mine.has(date) && !theirs.has(date)) out.push({ date, carbon: old.carbon / 3600, silicon: old.silicon / 3600, rebuilt: true })
    else out.push({ date, carbon: (mine.get(date) || 0) / 3600, silicon: (theirs.get(date) || 0) / 3600 })
  }
  return out
}

/** Agent hours per hour of his, as "1 : 12" (or compact "1:12" in narrow bars); "—" when he did not work that day. */
export function ratioLabel(carbon: number, silicon: number, compact = false): string {
  if (carbon < 1 / 60) return silicon > 0 ? '—' : ''
  const r = silicon / carbon
  const n = r >= 10 ? Math.round(r) : Math.round(r * 10) / 10
  return compact ? `1:${n}` : `1 : ${n}`
}

function hm(hours: number): string {
  const minutes = Math.round(hours * 60)
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
}

function niceStep(max: number): number {
  for (const step of [1, 2, 4, 6, 8, 12, 24, 48]) if (max / step <= 6) return step
  return 96
}

/** A bar with its 4 px rounded end away from the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  if (h <= 0 || w <= 0) return ''
  const r = Math.min(4, w / 2, h)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

/** Which of an agent's book entries a run lands in: a turn in its own seconds, a helper in its helpers' seconds. */
export type BookKind = 'own' | 'helpers'

/** One entry of the book: a day, own or helpers, an agent's name (as the book labels its hours). */
export function bookKey(date: string, kind: BookKind, name: string): string {
  return `${date}|${kind}|${name}`
}

/** The chart's book by entry (bookKey), from its Oasis days: each agent's unit, its own and helpers' seconds. */
export function chartBookEntries(days: MindcraftDay[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const day of days) {
    for (const unit of day.units) {
      if (unit.kind !== 'agent') continue
      const own = unit.split ? unit.split.own : unit.seconds
      const helpers = unit.split ? unit.split.helpers : 0
      out[bookKey(day.date, 'own', unit.label)] = (out[bookKey(day.date, 'own', unit.label)] || 0) + own
      out[bookKey(day.date, 'helpers', unit.label)] = (out[bookKey(day.date, 'helpers', unit.label)] || 0) + helpers
    }
  }
  return out
}

/** A run's entry in the live figure's book (on book day `date`) when the page first saw the run going on that day. */
export type RunMark = { date: string; booked: number }

/**
 * A run that just ended: the agent's name, which entry it lands in, when it ended, its split by clock hour, and its marks:
 * the book day it was seen going on, and any later day its end may have been booked to (a turn ending across 04:20,
 * first read idle on the new day), that one at 0: the new day's entry was empty when the run, still going, crossed into it.
 */
export type EndedSplit = { name: string; kind: BookKind; at: number; marks: RunMark[]; byHour: Record<string, number> }

/**
 * Today's live figures from the page. `siliconByHour`: the agents' running time not booked yet, by clock hour;
 * `siliconRunning`: the part of `silicon` that is that running time (from 04:20); `siliconEnded`: runs that just ended.
 */
export type LiveToday = { carbon: number; silicon: number; siliconByHour?: Record<string, number>; siliconRunning?: number; siliconEnded?: EndedSplit[] }

/**
 * The ended runs the chart's book does not hold yet. Each entry apart (a book day, an agent's own or helpers' seconds):
 * a run is in the chart's book once one of its marked entries there has grown past the mark, which never holds the run
 * itself. Oldest run first; a run's share of the growth is capped by the next run's mark when that is higher (that later
 * run was first seen after this one was booked), so runs of one entry are told apart too. Never a day total: with Ada and
 * Bo ending together and one booked, each keeps its own span (Merge Kid, 17 Dec). Entries are read oldest book day first,
 * and a run found in one takes no growth in another: a turn booked on the old day across 04:20 leaves the new day's growth
 * to the turn after it (Merge Kid, 17 Dec: 10/25, not 10/30).
 */
export function unbookedEnded(ended: EndedSplit[], chartBook: Record<string, number>): EndedSplit[] {
  const booked = new Set<EndedSplit>()
  const byEntry = new Map<string, Array<{ run: EndedSplit; mark: number }>>()
  for (const run of ended) {
    for (const mark of run.marks) {
      const key = bookKey(mark.date, run.kind, run.name)
      byEntry.set(key, [...(byEntry.get(key) || []), { run, mark: mark.booked }])
    }
  }
  for (const [key, all] of Array.from(byEntry.entries()).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    // Ended in the same read: a run that can only be in this entry goes before one marked on two days.
    const runs = all.filter(({ run }) => !booked.has(run)).sort((a, b) => a.run.at - b.run.at || a.run.marks.length - b.run.marks.length)
    const inBook = chartBook[key] || 0
    let level = -Infinity
    runs.forEach(({ run, mark }, i) => {
      level = Math.max(level, mark)
      const gain = inBook - level
      if (gain < 1) return
      booked.add(run)
      const total = Object.values(run.byHour).reduce((sum, seconds) => sum + seconds, 0)
      const next = runs[i + 1]?.mark
      const share = Math.min(gain, total, next !== undefined && next > level ? next - level : Infinity)
      level += share
    })
  }
  return ended.filter(run => !booked.has(run))
}

/**
 * Agent seconds the page adds to each hour bar on top of the chart's book. With the page's split: each hour's own
 * running time, and each ended run the chart's book does not hold yet, on its own hours (unbookedEnded). Without the
 * split, the old rule: all unbooked time on the hour running now. `chartBook`: the chart's book by entry (chartBookEntries).
 */
export function liveSiliconHours(hourKeys: string[], liveToday: LiveToday | undefined, bookTodaySilicon: number, chartBook: Record<string, number> = {}): Record<string, number> {
  const out: Record<string, number> = {}
  const current = hourKeys[hourKeys.length - 1]
  if (!liveToday || !current) return out
  const add = (hour: string, seconds: number) => { if (seconds > 0) out[hour] = (out[hour] || 0) + seconds }
  if (!liveToday.siliconByHour) {
    add(current, liveToday.silicon - bookTodaySilicon)
    return out
  }
  for (const hour of hourKeys) add(hour, liveToday.siliconByHour[hour] || 0)
  for (const run of unbookedEnded(liveToday.siliconEnded || [], chartBook)) {
    for (const [hour, seconds] of Object.entries(run.byHour)) add(hourKeys.includes(hour) ? hour : current, seconds)
  }
  return out
}

export function HoursChart({
  owner,
  oasis,
  today,
  initial = 'both',
  series: controlledSeries,
  onSeriesChange,
  range: controlledRange,
  onRangeChange,
  hideSeriesButtons = false,
  liveToday,
  rebuilt = null,
  hours = [],
  siliconLedger,
  onPickDay,
  picked = null,
  onPickHour,
  pickedHour = null,
}: {
  owner: MindcraftDay[]
  oasis: MindcraftDay[]
  today: string
  initial?: Series
  series?: Series
  onSeriesChange?: (series: Series) => void
  range?: 24 | 7 | 28
  onRangeChange?: (range: 24 | 7 | 28) => void
  hideSeriesButtons?: boolean
  liveToday?: LiveToday
  rebuilt?: RebuiltDays
  hours?: HourBar[]
  /** Optional single-provenance Silicon ledger buckets keyed by day (`YYYY-MM-DD`) or clock hour (`YYYY-MM-DDTHH`). */
  siliconLedger?: Record<string, SiliconLedgerBucket>
  /** A click on a day bar (7/28d views). */
  onPickDay?: (date: string | null) => void
  picked?: string | null
  /** A click on an hour bar (24h view). */
  onPickHour?: (hour: string | null) => void
  pickedHour?: string | null
}) {
  // 24: the last 24 clock hours, one bar an hour (the owner, 2026-11-24: "an hourly graph"); 7 and 28: days.
  const [innerRange, setInnerRange] = useState<24 | 7 | 28>(7)
  const [innerSeries, setInnerSeries] = useState<Series>(initial)
  const range = controlledRange ?? innerRange
  const series = controlledSeries ?? innerSeries
  const setRange = (next: 24 | 7 | 28) => {
    setInnerRange(next)
    onRangeChange?.(next)
  }
  const setSeries = (next: Series) => {
    setInnerSeries(next)
    onSeriesChange?.(next)
  }
  const [hover, setHover] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setWidth(Math.max(200, Math.floor(el.clientWidth)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Today's bars run with the clock (seconds from the page, the book's when larger).
  const byHour = range === 24
  // The hour running now gets the seconds the page knows and the book has not booked yet.
  const bookToday = { carbon: owner.find(d => d.date === today)?.seconds || 0, silicon: oasis.find(d => d.date === today)?.seconds || 0 }
  // Pair Gross and Net from the same ledger bucket whenever available so independent book/ledger reads
  // never silently truncate ledger Net down to a smaller book Gross AND never drop booked Gross time
  // when a completed or live bucket has unledgered work beyond ledger Gross.
  const applySiliconLedger = (key: string, bookSiliconHours: number): Pick<ChartDay, 'silicon' | 'siliconNet' | 'siliconLedgerGross' | 'siliconNetEstimated' | 'siliconNetIncomplete'> => {
    if (!siliconLedger || !Object.prototype.hasOwnProperty.call(siliconLedger, key)) {
      return { silicon: bookSiliconHours }
    }
    const bucket = siliconLedger[key]
    if (!bucket || !Number.isFinite(bucket.grossSeconds) || !Number.isFinite(bucket.netSeconds) || bucket.grossSeconds < 0 || bucket.netSeconds < 0) {
      return { silicon: bookSiliconHours }
    }
    const ledgerGross = bucket.grossSeconds / 3600
    const ledgerNet = Math.min(ledgerGross, bucket.netSeconds / 3600)
    const hasBookedRemainder = bookSiliconHours > ledgerGross + 1 / 60
    const gross = Math.max(ledgerGross, bookSiliconHours)
    return {
      silicon: gross,
      siliconNet: ledgerNet,
      ...(hasBookedRemainder ? { siliconLedgerGross: ledgerGross } : {}),
      ...(bucket.estimated ? { siliconNetEstimated: true } : {}),
      ...(bucket.incomplete || hasBookedRemainder ? { siliconNetIncomplete: true } : {}),
    }
  }
  const liveHours = liveSiliconHours(hours.map(h => h.hour), liveToday, bookToday.silicon, chartBookEntries(oasis))
  const hourDays: ChartDay[] = hours.map((h, i) => {
    const isCurrentHour = i === hours.length - 1
    const bookSilicon = (h.silicon + (liveHours[h.hour] || 0)) / 3600
    return {
      date: h.hour,
      rebuilt: h.rebuilt,
      carbon: (h.carbon + (isCurrentHour && liveToday ? Math.max(0, liveToday.carbon - bookToday.carbon) : 0)) / 3600,
      ...applySiliconLedger(h.hour, bookSilicon),
    }
  })
  const days = byHour
    ? hourDays
    : chartDays(owner, oasis, today, range, rebuilt).map(d => {
        const isTodayBar = d.date === today
        const bookCarbon = isTodayBar && liveToday ? Math.max(d.carbon, liveToday.carbon / 3600) : d.carbon
        const bookSilicon = isTodayBar && liveToday ? Math.max(d.silicon, liveToday.silicon / 3600) : d.silicon
        return {
          ...d,
          carbon: bookCarbon,
          ...applySiliconLedger(d.date, bookSilicon),
        }
      })
  const showCarbon = series !== 'silicon'
  const showSilicon = series !== 'carbon'
  // The alive mark: 24 agent-hours a day, so 1 an hour.
  const alive = byHour ? 1 : ALIVE_HOURS
  const top = Math.max(showSilicon ? alive : byHour ? 0.25 : 1, ...days.map(d => Math.max(showCarbon ? d.carbon : 0, showSilicon ? d.silicon : 0)))
  const step = byHour ? ([0.25, 0.5, 1, 2, 4, 8, 16].find(s => (top * 1.08) / s <= 6) ?? 32) : niceStep(top * 1.08)
  const yMax = Math.ceil((top * 1.08) / step) * step
  const height = 300
  const pad = { left: 38, right: 10, top: 10, bottom: range === 7 ? 40 : 24 }
  const plotW = width - pad.left - pad.right
  const plotH = height - pad.top - pad.bottom
  const band = plotW / Math.max(1, days.length)
  const y = (hours: number) => pad.top + plotH - (hours / yMax) * plotH
  const groups = (showCarbon ? 1 : 0) + (showSilicon ? 1 : 0)
  const barW = Math.max(2, Math.min(28, (band * 0.72 - (groups - 1) * 2) / groups))
  const groupW = barW * groups + (groups - 1) * 2
  const totals = days.reduce(
    (sum, d) => ({
      carbon: sum.carbon + d.carbon,
      silicon: sum.silicon + d.silicon,
      siliconNet: sum.siliconNet + (d.siliconNet ?? 0),
      hasNet: sum.hasNet || d.siliconNet !== undefined,
      siliconBars: sum.siliconBars + (d.silicon > 0 ? 1 : 0),
      netBars: sum.netBars + (d.siliconNet !== undefined && d.silicon > 0 ? 1 : 0),
      netEstimated: sum.netEstimated || Boolean(d.siliconNetEstimated),
      netIncomplete: sum.netIncomplete || Boolean(d.siliconNetIncomplete) || (d.silicon > 0 && d.siliconNet === undefined),
    }),
    { carbon: 0, silicon: 0, siliconNet: 0, hasNet: false, siliconBars: 0, netBars: 0, netEstimated: false, netIncomplete: false },
  )
  const shown = hover !== null ? days[hover] : null
  const label = (date: string) => (byHour ? `${date.slice(11, 13)}h` : (range === 7 ? WEEKDAY_DAY : DAY_ONLY).format(new Date(`${date}T12:00:00Z`)))

  const toggle = (on: boolean) => ({ display: 'inline-block', padding: '2px 9px', borderRadius: 4, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', border: '1px solid rgba(201,162,86,0.45)', background: on ? 'rgba(201,162,86,0.28)' : 'transparent', color: on ? '#f1dca8' : 'rgba(255,255,255,0.6)' })
  return (
    <div className="mc-card flex flex-col gap-1.5 px-3 py-2" data-mindcraft="hours-chart">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="mc-strong text-[14px]">{byHour ? 'The last 24 hours, hour by hour' : 'Hours a day'}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          {([24, 7, 28] as const).map(n => <button key={n} type="button" data-chart-range={n} aria-pressed={range === n} style={toggle(range === n)} onClick={() => setRange(n)}>{n === 24 ? '24 h' : `${n} days`}</button>)}
          {!hideSeriesButtons && (
            <>
              <span className="w-1" />
              {(['carbon', 'silicon', 'both'] as const).map(s => <button key={s} type="button" data-chart-series={s} style={toggle(series === s)} onClick={() => setSeries(s)}>{s === 'carbon' ? 'you' : s === 'silicon' ? 'agents' : 'both'}</button>)}
            </>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[12.5px] text-white/75">
        {showCarbon && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: CARBON_COLOR }} />you (carbon) {hm(totals.carbon)}</span>}
        {showSilicon && !totals.hasNet && <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: SILICON_COLOR }} />agents (silicon) {hm(totals.silicon)}</span>}
        {showSilicon && totals.hasNet && (
          <>
            <span className="flex items-center gap-1.5" data-chart-legend="silicon-gross">
              <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: SILICON_COLOR, opacity: 0.42 }} />
              agents gross {hm(totals.silicon)}
            </span>
            <span
              className="flex items-center gap-1.5"
              data-chart-legend="silicon-net"
              data-net-coverage={totals.netIncomplete ? 'partial' : 'full'}
              data-net-estimated={totals.netEstimated ? '1' : '0'}
              title={
                totals.netIncomplete
                  ? `Net thinking covers ${totals.netBars}/${totals.siliconBars} active ${byHour ? 'hours' : 'days'} (translucent bars without solid fill are gross-only)`
                  : totals.netEstimated
                    ? 'Includes estimated inference spans'
                    : 'Measured net model thinking across all active bars'
              }
            >
              <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: SILICON_COLOR }} />
              net {totals.netEstimated ? '~' : ''}{hm(totals.siliconNet)}
              {totals.netIncomplete && (
                <span className="text-[11px] text-white/50">
                  {totals.netBars < totals.siliconBars
                    ? `(partial · ${totals.netBars}/${totals.siliconBars} ${byHour ? 'h' : 'd'})`
                    : '(partial)'}
                </span>
              )}
            </span>
          </>
        )}
        {series === 'both' && totals.carbon > 0 && <span title="Agent hours for every hour of yours">{ratioLabel(totals.carbon, totals.silicon)} over {byHour ? '24 hours' : `${range} days`}</span>}
      </div>
      <div ref={box} className="relative w-full" onMouseLeave={() => setHover(null)}>
        <svg width={width} height={height} role="img" aria-label={byHour ? 'Hours per hour, last 24 hours' : `Hours per day, last ${range} days`}>
          {Array.from({ length: Math.floor(yMax / step) + 1 }, (_, i) => i * step).map(h => (
            <g key={h}>
              <line x1={pad.left} x2={width - pad.right} y1={y(h)} y2={y(h)} stroke="rgba(255,255,255,0.08)" />
              <text x={pad.left - 6} y={y(h) + 4} textAnchor="end" fontSize={11} fill="rgba(255,255,255,0.5)">{byHour && h < 1 ? `${Math.round(h * 60)}m` : `${h}h`}</text>
            </g>
          ))}
          {days.map((d, i) => {
            const x0 = pad.left + band * i + (band - groupW) / 2
            const bars: Array<{ kind: 'carbon' | 'silicon'; hours: number; netHours?: number; color: string }> = [
              ...(showCarbon ? [{ kind: 'carbon' as const, hours: d.carbon, color: CARBON_COLOR }] : []),
              ...(showSilicon ? [{ kind: 'silicon' as const, hours: d.silicon, netHours: d.siliconNet, color: SILICON_COLOR }] : []),
            ]
            return (
              <g key={d.date} opacity={(hover === null || hover === i ? 1 : 0.55) * (d.rebuilt ? 0.5 : 1)}>
                {/* When any Silicon bar has ledger net data, EVERY Silicon Gross bar uses translucent fill (gross-only bars never masquerade as solid Net). */}
                {bars.map((bar, j) => {
                  const bx = x0 + j * (barW + 2)
                  const isSiliconSplitMode = bar.kind === 'silicon' && totals.hasNet
                  const hasNet = bar.kind === 'silicon' && bar.netHours !== undefined
                  return (
                    <g key={j}>
                      <path
                        data-chart-gross={bar.kind === 'silicon' ? d.date : undefined}
                        data-gross-only={isSiliconSplitMode && !hasNet && bar.hours > 0 ? '1' : undefined}
                        data-chart-minutes={bar.kind === 'silicon' ? Math.round(bar.hours * 60) : undefined}
                        d={barPath(bx, y(bar.hours), barW, y(0) - y(bar.hours))}
                        fill={bar.color}
                        fillOpacity={isSiliconSplitMode ? 0.38 : 1}
                        stroke={d.rebuilt ? '#fff' : 'none'}
                        strokeDasharray={d.rebuilt ? '3 2' : undefined}
                        strokeWidth={d.rebuilt ? 1 : 0}
                      />
                      {hasNet && bar.netHours! > 0 && (
                        <path
                          data-chart-net={d.date}
                          d={barPath(bx, y(bar.netHours!), barW, y(0) - y(bar.netHours!))}
                          fill={bar.color}
                        />
                      )}
                    </g>
                  )
                })}
                {(range === 7 || (byHour ? i % 3 === 2 : i % 4 === 3) || i === days.length - 1) && (
                  <text x={pad.left + band * i + band / 2} y={height - pad.bottom + 15} textAnchor="middle" fontSize={band < 52 ? 10 : 11.5} fill={(byHour ? i === days.length - 1 : d.date === today) ? '#fff' : 'rgba(255,255,255,0.55)'} fontWeight={(byHour ? i === days.length - 1 : d.date === today) ? 700 : 400}>{label(d.date)}</text>
                )}
                {range === 7 && series === 'both' && (
                  <text x={pad.left + band * i + band / 2} y={height - pad.bottom + 31} textAnchor="middle" fontSize={band < 52 ? 9.5 : 11} fill="rgba(255,255,255,0.45)">{ratioLabel(d.carbon, d.silicon, band < 52)}</text>
                )}
                {((!byHour && picked === d.date) || (byHour && pickedHour === d.date)) && (
                  <rect x={pad.left + band * i + 1} y={pad.top} width={band - 2} height={plotH} fill="rgba(255,255,255,0.09)" stroke="rgba(241,220,168,0.65)" rx={3} pointerEvents="none" />
                )}
                <rect
                  x={pad.left + band * i}
                  y={pad.top}
                  width={band}
                  height={plotH}
                  fill="transparent"
                  data-chart-bar={d.date}
                  onMouseEnter={() => setHover(i)}
                  style={((!byHour && onPickDay) || (byHour && onPickHour)) ? { cursor: 'pointer' } : undefined}
                  onClick={
                    byHour && onPickHour
                      ? () => onPickHour(pickedHour === d.date ? null : d.date)
                      : !byHour && onPickDay
                        ? () => onPickDay(picked === d.date ? null : d.date)
                        : undefined
                  }
                />
              </g>
            )
          })}
          {showSilicon && (
            <g pointerEvents="none">
              <line x1={pad.left} x2={width - pad.right} y1={y(alive)} y2={y(alive)} stroke={SILICON_COLOR} strokeDasharray="5 4" strokeWidth={1.5} opacity={0.8} />
              <text x={width - pad.right - 2} y={y(alive) - 5} textAnchor="end" fontSize={11.5} fill="rgba(255,255,255,0.75)">{byHour ? '1 agent-hour an hour: alive' : '24 agent-hours a day: alive'}</text>
            </g>
          )}
          <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.25)" />
        </svg>
        {shown && hover !== null && (
          <div className="pointer-events-none absolute top-1 rounded border border-white/15 bg-black/85 px-2 py-1 text-[12.5px] leading-snug text-white shadow-lg" style={{ left: Math.min(width - 170, Math.max(0, pad.left + band * hover + band / 2 - 80)), width: 165 }}>
            <div className="font-bold">{byHour ? `${new Date(`${shown.date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })}, ${shown.date.slice(11, 13)}:00 to ${String((Number(shown.date.slice(11, 13)) + 1) % 24).padStart(2, '0')}:00` : new Date(`${shown.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</div>
            <div><span style={{ color: CARBON_COLOR }}>■</span> you {hm(shown.carbon)}</div>
            <div>
              <span style={{ color: SILICON_COLOR }}>■</span> agents {hm(shown.silicon)}
              {shown.siliconNet !== undefined ? (
                <span className="text-violet-200/80">
                  {' '}(net {shown.siliconNetEstimated ? '~' : ''}{hm(shown.siliconNet)}
                  {shown.siliconLedgerGross !== undefined ? ` of ${hm(shown.siliconLedgerGross)} ledger` : ''}
                  {shown.siliconNetIncomplete ? ', partial' : ''})
                </span>
              ) : totals.hasNet && shown.silicon > 0 ? (
                <span className="text-white/55"> (gross only)</span>
              ) : null}
            </div>
            {shown.carbon > 0 && <div className="text-white/65">{ratioLabel(shown.carbon, shown.silicon)}</div>}
            {shown.rebuilt && <div className="text-white/55">rebuilt from the transcripts{byHour ? '' : ' (before the counter began)'}; yours is a lower bound</div>}
          </div>
        )}
      </div>
    </div>
  )
}
