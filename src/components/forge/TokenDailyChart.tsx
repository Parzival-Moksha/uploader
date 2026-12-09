'use client'

// ░▒▓ TOKEN DAILY CHART — the daily token burn, split by model family ▓▒░
// One bar a day: ALL tokens that day, every part once (fresh input, cache written, cache read, output: the owner,
// 2 Dec, "people who token max speak in billions"), stacked Opus / Fable / Sonnet / Haiku / other so the balance
// between them shows, and a grey part for what was never split by model (transcripts deleted before the split was
// kept). A day runs 04:20 to 04:20 like the work counter. Hover a bar for its four parts and each family. Twice as
// tall as before with larger text (the owner: "ridiculously small"); the monthly one flips back through the months.
// Colours: the validated dark categorical palette in fixed order (blue, orange, aqua, yellow, magenta), 2 px surface
// gaps between segments, the top rounded at the data end.

import { useState } from 'react'

// Claude's models, then the other agents on this machine (Codex, Grok, Hermes), each one colour (the owner, 6 Dec:
// one bar of every runtime and model).
export type Family = 'opus' | 'fable' | 'sonnet' | 'haiku' | 'other' | 'codex' | 'grok' | 'hermes' | 'gemini'
export interface Counts { input: number; cacheWrite: number; cacheRead: number; output: number }
export interface ChartDay {
  day: string
  families: Partial<Record<Family, Counts>>
  /** What no family holds (deleted transcripts from before the split by model): shown grey, never guessed. */
  unsplit?: Counts
  counts?: Counts
  total: number
  future?: boolean
}

export const FAMILY_ORDER: Family[] = ['opus', 'fable', 'sonnet', 'haiku', 'other', 'codex', 'grok', 'hermes', 'gemini']
export const FAMILY_COLOR: Record<Family, string> = { opus: '#3987e5', fable: '#d95926', sonnet: '#199e70', haiku: '#c98500', other: '#d55181', codex: '#8b6fd6', grok: '#6fa8b8', hermes: '#9aa04a', gemini: '#3fd0f0' }
export const FAMILY_LABEL: Record<Family, string> = { opus: 'Opus', fable: 'Fable', sonnet: 'Sonnet', haiku: 'Haiku', other: 'Other', codex: 'Codex', grok: 'Grok', hermes: 'Hermes', gemini: 'Gemini' }
const UNSPLIT_COLOR = '#6b6b66'

const all = (c: Counts | undefined) => (c ? c.input + c.cacheWrite + c.cacheRead + c.output : 0)

export function fmt(value: number): string {
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)}T`
  if (value >= 1e9) return `${(value / 1e9).toFixed(value >= 1e10 ? 1 : 2)}B`
  if (value >= 1e6) return `${(value / 1e6).toFixed(value >= 1e7 ? 1 : 2)}M`
  if (value >= 1e3) return `${(value / 1e3).toFixed(value >= 1e4 ? 0 : 1)}K`
  return String(Math.round(value))
}

function dayLabel(day: string, style: 'week' | 'month'): string {
  const d = new Date(`${day}T12:00:00`)
  return style === 'week' ? d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2) : String(d.getDate())
}

/** The segments of a day's bar, bottom up: each family with tokens, then the unsplit rest. */
function segments(d: ChartDay): Array<{ key: Family | 'unsplit'; value: number; color: string }> {
  const out: Array<{ key: Family | 'unsplit'; value: number; color: string }> = FAMILY_ORDER.filter(f => all(d.families[f]) > 0).map(f => ({ key: f, value: all(d.families[f]), color: FAMILY_COLOR[f] }))
  if (all(d.unsplit) > 0) out.push({ key: 'unsplit', value: all(d.unsplit), color: UNSPLIT_COLOR })
  return out
}

export function TokenDailyChart({ title, days, style, height = style === 'week' ? 128 : 112, onPrev, onNext, onPickDay, picked = null }: {
  title: string
  days: ChartDay[]
  style: 'week' | 'month'
  height?: number
  /** The monthly chart: the month before / after (absent: no arrow). */
  onPrev?: () => void
  onNext?: () => void
  /** A click on a day: that day opens below (Hipster's shape in MindcraftChart: the same day again closes it). */
  onPickDay?: (day: string | null) => void
  picked?: string | null
}) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...days.map(d => d.total))
  const totals = Object.fromEntries(FAMILY_ORDER.map(f => [f, days.reduce((sum, d) => sum + all(d.families[f]), 0)])) as Record<Family, number>
  const unsplitTotal = days.reduce((sum, d) => sum + all(d.unsplit), 0)
  const families = FAMILY_ORDER.filter(f => totals[f] > 0)
  const periodTotal = days.reduce((sum, d) => sum + d.total, 0)
  const gap = style === 'week' ? 8 : 3
  const hovered = hover !== null ? days[hover] : null
  const arrow = 'rounded px-1.5 text-[15px] leading-none text-amber-200/80 hover:bg-white/10 disabled:opacity-25'

  return (
    <div className="mt-4" data-token-chart={style}>
      <div className="flex items-baseline gap-2">
        {onPrev !== undefined || onNext !== undefined ? (
          <>
            <button type="button" className={arrow} onClick={onPrev} disabled={!onPrev} aria-label="previous month">◀</button>
            <span className="text-[13px] font-bold text-amber-200/90">{title}</span>
            <button type="button" className={arrow} onClick={onNext} disabled={!onNext} aria-label="next month">▶</button>
          </>
        ) : <span className="text-[13px] font-bold text-amber-200/90">{title}</span>}
        <span className="font-mono text-[14px] font-bold text-white/90">{fmt(periodTotal)}</span>
        <span className="text-[12px] text-white/50">· peak {fmt(max)}/day</span>
      </div>
      <div className="relative mt-2" onMouseLeave={() => setHover(null)}>
        {/* hairline at the peak, baseline below: recessive chrome */}
        <div className="pointer-events-none absolute inset-x-0 top-0 border-t" style={{ borderColor: '#2c2c2a' }} />
        <div className="flex items-end" style={{ height, gap }}>
          {days.map((d, i) => {
            const parts = segments(d)
            return (
              <div
                key={d.day}
                className="flex h-full min-w-0 flex-1 flex-col-reverse"
                // The picked day: a marked band, as the hours chart marks it (Hipster).
                style={{ gap: 2, ...(picked === d.day ? { background: 'rgba(255,255,255,0.07)', outline: '1px solid rgba(255,255,255,0.35)', borderRadius: 3 } : {}), ...(onPickDay && !d.future ? { cursor: 'pointer' } : {}) }}
                onClick={onPickDay && !d.future ? () => onPickDay(picked === d.day ? null : d.day) : undefined}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                tabIndex={d.future ? -1 : 0}
                aria-label={`${d.day}: ${fmt(d.total)} tokens${parts.map(p => `, ${p.key === 'unsplit' ? 'not split by model' : FAMILY_LABEL[p.key as Family]} ${fmt(p.value)}`).join('')}`}
              >
                {d.future
                  ? <div className="w-full rounded-sm border border-dashed" style={{ height: 8, borderColor: '#383835' }} />
                  : parts.map((p, j) => (
                    <div
                      key={p.key}
                      style={{
                        height: Math.max(1, (p.value / max) * (height - 2 * (parts.length - 1))),
                        background: p.color,
                        borderRadius: j === parts.length - 1 ? (style === 'week' ? '5px 5px 0 0' : '3px 3px 0 0') : 0,
                        opacity: hover === null || hover === i ? 1 : 0.55,
                      }}
                    />
                  ))}
              </div>
            )
          })}
        </div>
        <div className="border-t" style={{ borderColor: '#383835' }} />
        <div className="mt-1 flex" style={{ gap }}>
          {days.map((d, i) => (
            <span key={d.day} className="min-w-0 flex-1 text-center font-mono text-[11px] text-white/55">
              {style === 'week' || [0, 4, 9, 14, 19, 24, 29].includes(i) ? dayLabel(d.day, style) : ''}
            </span>
          ))}
        </div>
        {hovered && !hovered.future && (
          <div
            className="pointer-events-none absolute z-10 rounded-md border border-white/15 bg-black/95 px-2.5 py-2 text-[12px] text-white shadow-lg"
            style={{ bottom: height + 24, left: `${Math.min(30, Math.max(0, ((hover as number) / days.length) * 100 - 20))}%`, minWidth: 250 }}
            data-token-tooltip
          >
            <div className="font-bold">{new Date(`${hovered.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {fmt(hovered.total)} tokens</div>
            {hovered.counts && hovered.total > 0 && (
              <div className="mt-0.5 text-white/70">
                written <b className="text-white/95">{fmt(hovered.counts.output)}</b> · read fresh <b className="text-white/95">{fmt(hovered.counts.input)}</b> · from cache <b className="text-white/95">{fmt(hovered.counts.cacheRead)}</b> · cached <b className="text-white/95">{fmt(hovered.counts.cacheWrite)}</b>
              </div>
            )}
            {FAMILY_ORDER.filter(f => all(hovered.families[f]) > 0).map(f => (
              <div key={f} className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: FAMILY_COLOR[f] }} />
                <span className="w-12 text-white/80">{FAMILY_LABEL[f]}</span>
                <span className="font-mono text-white/95">{fmt(all(hovered.families[f]))}</span>
                <span className="text-white/50">· written {fmt(hovered.families[f]?.output ?? 0)}</span>
              </div>
            ))}
            {all(hovered.unsplit) > 0 && (
              <div className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: UNSPLIT_COLOR }} />
                <span className="text-white/80">not split by model</span>
                <span className="font-mono text-white/95">{fmt(all(hovered.unsplit))}</span>
              </div>
            )}
            {hovered.total === 0 && <div className="mt-0.5 text-white/55">nothing that day</div>}
          </div>
        )}
      </div>
      {/* legend: always there for two or more families; the text in ink, the swatch carries the colour */}
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-white/75">
        {families.map(f => (
          <span key={f} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: FAMILY_COLOR[f] }} />
            {FAMILY_LABEL[f]} <span className="font-mono text-white/95">{fmt(totals[f])}</span>
          </span>
        ))}
        {unsplitTotal > 0 && (
          <span className="flex items-center gap-1.5" title="Transcripts Claude Code deleted before the split by model was kept: their tokens count, their model is not known">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: UNSPLIT_COLOR }} />
            not split by model <span className="font-mono text-white/95">{fmt(unsplitTotal)}</span>
          </span>
        )}
        {!families.length && !unsplitTotal && <span className="text-white/45">no tokens in this period</span>}
      </div>
    </div>
  )
}
