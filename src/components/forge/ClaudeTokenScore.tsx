'use client'

// ░▒▓ CLAUDE TOKEN SCORE — the profile's real token counter (for tokenmaxxers) ▓▒░
// Every token Claude Code spent on this machine, read from its own transcripts (GET /api/claude-usage), both of
// the owner's accounts (the second account's sessions live in the same folder through a link, since 23 Nov).
// The main number is ALL tokens, every part once, as people who count tokens count them (the owner, 2 Dec:
// "people who token max speak in billions"): fresh input + cache written + cache read + output. Its four parts
// stand beside it so nobody can say it is inflated: written (output, thinking included), read fresh (new input),
// read from cache (the conversation read again each turn: nearly all of it) and cache written (input stored for
// reuse). Each label sits next to its value (the owner: they were at opposite sides of the screen).

import { useEffect, useState } from 'react'
import { loadCachedJson, persistCachedJson, useCachedJson } from '@/lib/cached-json'

import { ClaudePlanLimits, USAGE_URL, useAgyPlanLimits } from './ClaudePlanLimits'
import type { PlanLimits as RuntimeLimits } from '@/lib/agent-usage'
import { FAMILY_COLOR, FAMILY_LABEL, FAMILY_ORDER, TokenDailyChart, type ChartDay } from './TokenDailyChart'

interface Counts { input: number; cacheWrite: number; cacheRead: number; output: number }
/** A runtime's parts: null where it does not record that part (a dash, never a guess: lib/agent-usage.ts). */
interface Parts { input: number | null; cacheWrite: number | null; cacheRead: number | null; output: number | null }
interface Runtime { runtime: string; label: string; source: string; today: Parts; week: Parts; allTime: Parts; firstDay: string | null; note?: string; limits?: RuntimeLimits; absent?: boolean; counting?: { done: number; total: number }; unread?: number; days?: Record<string, Parts> }

/** Codex, Grok and Hermes added into Claude's chart days, each as its own colour: one bar of every agent per day. */
function withRuntimes(days: ChartDay[], runtimes: Runtime[]): ChartDay[] {
  const others = runtimes.filter(r => (r.runtime === 'codex' || r.runtime === 'grok' || r.runtime === 'hermes' || r.runtime === 'gemini') && r.days)
  if (!others.length) return days
  return days.map(d => {
    let out = d
    for (const r of others) {
      const p = r.days?.[d.day]
      if (!p || !partsAll(p)) continue
      const c: Counts = { input: p.input || 0, cacheWrite: p.cacheWrite || 0, cacheRead: p.cacheRead || 0, output: p.output || 0 }
      const was = out.counts || { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }
      out = { ...out, families: { ...out.families, [r.runtime]: c }, counts: { input: was.input + c.input, cacheWrite: was.cacheWrite + c.cacheWrite, cacheRead: was.cacheRead + c.cacheRead, output: was.output + c.output }, total: out.total + partsAll(p) }
    }
    return out
  })
}

interface Summary {
  today: Counts
  week: Counts
  allTime: Counts
  /** The last 7 days and every month counted (the last is this one), split by model family (days end at 04:20). */
  days7?: ChartDay[]
  month?: { key?: string; label: string; days: ChartDay[] }
  months?: Array<{ key: string; label: string; days: ChartDay[] }>
  firstDay: string | null
  indexing: boolean
  progress: { done: number; total: number }
  /** Every agent on this machine (Claude Code, Codex, Grok, Hermes), each from its own record. */
  runtimes?: Runtime[]
}

const partsAll = (p: Parts) => (p.input || 0) + (p.cacheWrite || 0) + (p.cacheRead || 0) + (p.output || 0)
const sumParts = (list: Parts[]): Counts => list.reduce<Counts>((a, p) => ({ input: a.input + (p.input || 0), cacheWrite: a.cacheWrite + (p.cacheWrite || 0), cacheRead: a.cacheRead + (p.cacheRead || 0), output: a.output + (p.output || 0) }), { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 })
const part = (v: number | null) => (v === null ? '—' : formatTokenCount(v))

/** A picked day, opened below the charts: its tokens, its four parts and each Claude model (Hipster's day click). */
function DayPanel({ d, onClose }: { d: ChartDay; onClose: () => void }) {
  const c = d.counts || { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 }
  const fam = (f: (typeof FAMILY_ORDER)[number]) => { const x = d.families[f]; return x ? x.input + x.cacheWrite + x.cacheRead + x.output : 0 }
  const unsplit = d.unsplit ? d.unsplit.input + d.unsplit.cacheWrite + d.unsplit.cacheRead + d.unsplit.output : 0
  return (
    <div className="mt-2 rounded-md border border-white/15 bg-white/[0.04] px-3 py-2" data-token-day={d.day}>
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] font-bold text-amber-200/90">{new Date(`${d.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</span>
        <span className="font-mono text-[15px] font-bold text-white">{formatTokenCount(d.total)}</span>
        <span className="text-[12px] text-white/50">tokens</span>
        <button type="button" onClick={onClose} className="ml-auto text-[13px] text-white/50 hover:text-white" aria-label="close the day">×</button>
      </div>
      <Breakdown c={c} />
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-white/70">
        {FAMILY_ORDER.filter(f => fam(f) > 0).map(f => (
          <span key={f} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: FAMILY_COLOR[f] }} />
            {FAMILY_LABEL[f]} <b className="font-mono text-white/90">{formatTokenCount(fam(f))}</b>
            <span className="text-white/45">written {formatTokenCount(d.families[f]?.output ?? 0)}</span>
          </span>
        ))}
        {unsplit > 0 && <span className="text-white/55">not split by model <b className="font-mono text-white/85">{formatTokenCount(unsplit)}</b></span>}
      </div>
    </div>
  )
}

/** One agent: its all-time tokens beside its name, today's, and its four parts (a dash where it records none). */
function RuntimeRow({ r, hideFallbackLimit = false }: { r: Runtime; hideFallbackLimit?: boolean }) {
  if (r.counting) return <div className="text-[12px] text-white/50" data-token-counting={r.runtime}><span className="text-[13px] text-cyan-200/85">{r.label}</span> · counting{r.counting.total ? ` ${r.counting.done}/${r.counting.total}` : ''}…</div>
  if (r.absent) return <div className="text-[12px] text-white/40"><span className="text-white/60">{r.label}</span> · not on this machine</div>
  return (
    <div title={`From ${r.source}${r.unread ? `. ${r.unread} of its files could not be read, so the count may be short` : ''}`}>
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] text-cyan-200/85">{r.label}</span>
        <span className="font-mono text-[15px] font-bold text-white">{formatTokenCount(partsAll(r.allTime))}</span>
        <span className="text-[12px] text-white/50">today <b className="font-mono text-white/80">{formatTokenCount(partsAll(r.today))}</b></span>
      </div>
      <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-white/55">
        <span>written <b className="font-mono text-white/85">{part(r.allTime.output)}</b></span>
        <span>read fresh <b className="font-mono text-white/85">{part(r.allTime.input)}</b></span>
        <span>read from cache <b className="font-mono text-white/85">{part(r.allTime.cacheRead)}</b></span>
        <span>cache written <b className="font-mono text-white/85">{part(r.allTime.cacheWrite)}</b></span>
      </div>
      {!hideFallbackLimit && r.runtime !== 'codex' && r.limits?.told === false && <div className="mt-1 text-[12px] text-amber-200/80" data-plan-told="false">{r.limits.why}</div>}
    </div>
  )
}

/** The score: all tokens, every part once (lib/claude-usage-index headlineTokens). */
const headline = (c: Counts) => c.input + c.cacheWrite + c.cacheRead + c.output
const anything = headline

export function formatTokenCount(value: number): string {
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)}T`
  if (value >= 1e9) return `${(value / 1e9).toFixed(value >= 1e10 ? 1 : 2)}B`
  if (value >= 1e6) return `${(value / 1e6).toFixed(value >= 1e7 ? 1 : 2)}M`
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`
  return String(Math.round(value))
}

/** The four parts, each label next to its value. */
function Breakdown({ c }: { c: Counts }) {
  return (
    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-white/60">
      <span title="Tokens the models wrote: replies, tool calls and thinking">written <b className="font-mono text-white/90">{formatTokenCount(c.output)}</b></span>
      <span title="New input the models read for the first time (not from the prompt cache)">read fresh <b className="font-mono text-white/90">{formatTokenCount(c.input)}</b></span>
      <span title="The conversation read again from the prompt cache on every turn: nearly all of the total">read from cache <b className="font-mono text-white/90">{formatTokenCount(c.cacheRead)}</b></span>
      <span title="Input stored in the prompt cache for reuse (cache write)">cache written <b className="font-mono text-white/90">{formatTokenCount(c.cacheWrite)}</b></span>
    </div>
  )
}

persistCachedJson(USAGE_URL)

export function ClaudeTokenScore() {
  // Kept for the page's life (src/lib/cached-json.ts): the Character menu opens on the last count at once.
  const summary = useCachedJson<Summary>(USAGE_URL, 60_000) || null
  // The first count on a new machine reads all transcripts: show it grow.
  const counting = Boolean(summary?.runtimes?.some(r => r.counting))
  useEffect(() => {
    if (!summary?.indexing && !counting) return
    const timer = setTimeout(() => { void loadCachedJson(USAGE_URL) }, 2500)
    return () => clearTimeout(timer)
  }, [summary, counting])

  // The monthly chart flips back through the months counted (the owner, 2 Dec: "back to November"); null: this month.
  const [monthAt, setMonthAt] = useState<number | null>(null)
  // A day picked in either chart opens below them (Hipster's shape: the same day again closes it).
  const [pickedDay, setPickedDay] = useState<string | null>(null)

  // Show plan readings even with no Claude transcript history.
  const runtimes = summary?.runtimes || []
  const agyPlan = useAgyPlanLimits()
  const agyPlanSettled = agyPlan !== undefined
  const plans = <ClaudePlanLimits runtimes={runtimes} />
  if (!summary || (!anything(summary.allTime) && !summary.indexing && !counting && !runtimes.some(r => partsAll(r.allTime)))) return plans
  const everyAgent = runtimes.length > 1
  const totals = everyAgent
    ? { today: sumParts(runtimes.map(r => r.today)), week: sumParts(runtimes.map(r => r.week)), allTime: sumParts(runtimes.map(r => r.allTime)) }
    : { today: summary.today, week: summary.week, allTime: summary.allTime }
  const firstOfAll = runtimes.map(r => r.firstDay).filter((d): d is string => Boolean(d)).sort()[0] || summary.firstDay
  const since = firstOfAll ? new Date(`${firstOfAll}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : null

  return (
    <>
    {plans}
    <div className="border-b border-white/10 px-4 py-3">
      <div className="flex items-baseline justify-between">
        <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">{everyAgent ? 'Tokens · every agent' : 'Tokens · Claude Code'}</p>
        {summary.indexing && <span className="text-[10px] text-white/45">counting {summary.progress.done}/{summary.progress.total}…</span>}
      </div>
      {/* An agent whose first count still runs is missing from every sum: no sum is shown until it is in. */}
      <div className="mt-1 flex items-baseline gap-2" title={counting ? 'The first count of every agent is still running' : `${headline(totals.allTime).toLocaleString()} tokens, every part once`}>
        <span data-token-score className={`${counting ? 'text-[22px]' : 'text-[34px]'} font-black leading-none text-white`} style={{ textShadow: '0 0 18px rgba(251,191,36,0.45)' }}>
          {counting ? 'counting…' : formatTokenCount(headline(totals.allTime))}
        </span>
        {!counting && <span className="text-[13px] text-white/60">tokens{since ? ` since ${since}` : ''}</span>}
      </div>
      {!counting && <div className="mt-3 space-y-2">
        {([['Today', totals.today], ['7 days', totals.week], ['All time', totals.allTime]] as const).map(([label, c]) => (
          <div key={label}>
            <div className="flex items-baseline gap-2">
              <span className="text-[13px] text-amber-200/85">{label}</span>
              <span className="font-mono text-[15px] font-bold text-white">{formatTokenCount(headline(c))}</span>
            </div>
            <Breakdown c={c} />
          </div>
        ))}
      </div>}
      {everyAgent && (
        <div className="mt-3 space-y-2 border-t border-white/10 pt-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-cyan-300/80">By agent, all time</p>
          {runtimes.map(r => <RuntimeRow key={r.runtime} r={r} hideFallbackLimit={r.runtime === 'gemini' && agyPlanSettled} />)}
        </div>
      )}
      {!counting && summary.days7 && <TokenDailyChart title={everyAgent ? 'Every agent · last 7 days' : 'Last 7 days'} days={withRuntimes(summary.days7, runtimes)} style="week" onPickDay={setPickedDay} picked={pickedDay} />}
      {(() => {
        const months = summary.months && summary.months.length ? summary.months : summary.month ? [{ key: summary.month.key || 'this', label: summary.month.label, days: summary.month.days }] : []
        if (counting || !months.length) return null
        const at = monthAt === null ? months.length - 1 : Math.max(0, Math.min(months.length - 1, monthAt))
        const shown = months[at]
        return (
          <TokenDailyChart
            title={shown.label}
            days={withRuntimes(shown.days, runtimes)}
            style="month"
            onPrev={at > 0 ? () => setMonthAt(at - 1) : undefined}
            onNext={at < months.length - 1 ? () => setMonthAt(at + 1) : undefined}
            onPickDay={setPickedDay}
            picked={pickedDay}
          />
        )
      })()}
      {(() => {
        if (counting || !pickedDay) return null
        const all = [...(summary.days7 || []), ...(summary.months || []).flatMap(m => m.days), ...(summary.month?.days || [])]
        const found = all.find(x => x.day === pickedDay && !x.future)
        const d = found ? withRuntimes([found], runtimes)[0] : null
        return d ? <DayPanel d={d} onClose={() => setPickedDay(null)} /> : null
      })()}
    </div>
    </>
  )
}
