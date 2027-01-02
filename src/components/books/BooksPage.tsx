'use client'

// What came in, what went out and what stayed: every figure is counted from the same receipts as the other page.

import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { KitButton, KitTabs } from '@/components/ui-kit'
import { addMonths, axisMoney, axisSteps, byCategory, byDay, byMonth, dayName, money, monthName, monthPace, monthsInPlus, NO_FILTER, periodOf, totalsOf, type BookBar, type BookEntry, type BookFilter, type BookSpan, type EntryKind, type Totals } from '@/lib/books/books'
import { useCount, useWidth } from './books-motion'
import { bookSound } from './books-sounds'
import { CategoryIcon } from './ReceiptSlip'

export function BooksPage({ entries, currency, today, moves, onSee }: { entries: readonly BookEntry[]; currency: string; today: string; moves: boolean; /** To the receipts behind a figure. */ onSee: (filter: BookFilter) => void }) {
  // The last 30 days first: a month that began yesterday shows nothing yet.
  const [span, setSpan] = useState<BookSpan>('days')
  const [back, setBack] = useState(0)
  const [month, setMonth] = useState(() => today.slice(0, 7))
  const [table, setTable] = useState(false)
  const [kind, setKind] = useState<EntryKind>('out')
  /** One big invoice flattens every small bar: either side can stand alone, on a scale of its own. */
  const [only, setOnly] = useState<EntryKind | null>(null)
  const { from, to, name, was } = periodOf(span, { back, month }, today)
  const mine = useMemo(() => entries.filter(e => e.date >= from && e.date <= to), [entries, from, to])
  const before = useMemo(() => totalsOf(entries.filter(e => e.date >= was.from && e.date <= was.to)), [entries, was.from, was.to])
  const t = useMemo(() => totalsOf(mine), [mine])
  const bars = useMemo(() => (monthly(span) ? byMonth(mine, from.slice(0, 7), to.slice(0, 7)) : byDay(mine, from, to)), [mine, span, from, to])
  const cats = useMemo(() => byCategory(mine, kind), [mine, kind])
  const plus = useMemo(() => monthsInPlus(entries, today), [entries, today])
  const pace = span === 'month' ? monthPace(mine, month, today) : null
  const step = (by: number) => { if (rolling(span)) setBack(Math.max(0, back - by)); else setMonth(addMonths(month, span === 'month' ? by : by * 12)); bookSound('shuffle') }
  const seeBar = (bar: BookBar) => (monthly(span) ? (setMonth(bar.key), setSpan('month')) : onSee({ ...NO_FILTER, from: bar.key, to: bar.key }))
  const net = useCount(t.netCents, moves)

  return (
    <div className="bk-books">
      <div className="bk-period">
        <KitButton onClick={() => step(-1)} aria-label="The one before">←</KitButton>
        <h2>{name}</h2>
        <KitButton onClick={() => step(1)} disabled={rolling(span) && !back} aria-label="The next one">→</KitButton>
        <span className="bk-gap" />
        <KitTabs tabs={[{ id: 'days' as const, label: '30 days' }, { id: 'month' as const, label: 'Month' }, { id: 'months' as const, label: '12 months' }, { id: 'year' as const, label: 'Year' }]} active={span} onChange={next => { setSpan(next); setBack(0) }} />
        <KitButton aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'As charts' : 'As a table'}</KitButton>
      </div>

      <div className="bk-hero">
        <div className="bk-net" data-sign={t.netCents < 0 ? 'minus' : 'plus'}>
          <span>{t.netCents < 0 ? 'More went out than came in' : 'What stayed'}</span>
          <b>{money(net, currency)}</b>
          {plus && <small>In plus in {plus.plus} of the last {plus.of} months</small>}
        </div>
        <Tile kind="in" label="Came in" cents={t.inCents} was={before.inCents} lastName={was.name} currency={currency} moves={moves} />
        <Tile kind="out" label="Went out" cents={t.outCents} was={before.outCents} lastName={was.name} currency={currency} moves={moves} extra={pace ? `At this pace ${money(pace, currency, 'round')} by the end of the month` : undefined} />
        <Tile label="VAT you paid" cents={t.vatOutCents} unknown={t.outCount > 0 && t.vatOutUnknown === t.outCount} currency={currency} moves={moves} extra={vatNote(t, currency)} />
      </div>

      {table ? <BookTable bars={bars} currency={currency} span={span} /> : (
        <>
          <Card title={monthly(span) ? 'In and out, month by month' : 'In and out, day by day'} side={(
            <span className="bk-legend">{(['in', 'out'] as const).map(k => (
              <button key={k} type="button" aria-pressed={only !== (k === 'in' ? 'out' : 'in')} title={only === null ? `Without this: only ${k === 'in' ? 'out' : 'in'}` : 'Show or hide'} onClick={() => setOnly(only === null ? (k === 'in' ? 'out' : 'in') : null)}><i className="bk-key" data-kind={k} />{k === 'in' ? 'In' : 'Out'}</button>
            ))}</span>
          )}>
            <InOutChart bars={only ? bars.map(b => (only === 'in' ? { ...b, outCents: 0 } : { ...b, inCents: 0 })) : bars} currency={currency} span={span} today={today} onPick={seeBar} />
          </Card>
          <div className="bk-pair">
            <Card title="What stayed, adding up"><RunningChart bars={bars} currency={currency} span={span} today={today} /></Card>
            <Card title={kind === 'out' ? 'Where it went' : 'Where it came from'} side={<KitTabs tabs={[{ id: 'out' as const, label: 'Out' }, { id: 'in' as const, label: 'In' }]} active={kind} onChange={setKind} />}>
              {cats.length ? <div className="bk-ranks" data-kind={kind}>{cats.map(c => (
                <button key={c.category} type="button" className="bk-rank" onClick={() => onSee({ ...NO_FILTER, from, to, kind, categories: [c.category] })} aria-label={`${c.category}: ${money(c.cents, currency)}, ${Math.round(c.share * 100)} percent. Show its receipts`}>
                  <span className="bk-rank-name"><CategoryIcon category={c.category} />{c.category}</span>
                  <span className="bk-rank-sum">{money(c.cents, currency)}</span>
                  <span className="bk-rank-track"><span style={{ width: `${Math.max(0.6, c.cents / cats[0].cents * 100)}%` }} /></span>
                  <span className="bk-rank-more">{Math.round(c.share * 100)}% · {c.count} {c.count === 1 ? 'receipt' : 'receipts'}</span>
                </button>
              ))}</div> : <p className="bk-empty">{kind === 'out' ? 'Nothing went out.' : 'Nothing came in.'}</p>}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

function Card({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section className="bk-card">
      <header><h3>{title}</h3>{side}</header>
      {children}
    </section>
  )
}

/** What the VAT tile adds in small: receipts without a VAT, and VAT that came in. */
export function vatNote(t: Totals, currency: string): string | undefined {
  const missing = t.vatOutUnknown && t.vatOutUnknown < t.outCount ? `Not given on ${t.vatOutUnknown} of ${t.outCount} ${t.outCount === 1 ? 'receipt' : 'receipts'}` : ''
  const came = t.vatInCents ? `VAT you were paid: ${money(t.vatInCents, currency)}` : ''
  return [missing, came].filter(Boolean).join(' · ') || undefined
}

function Tile({ label, kind, cents, unknown, was, lastName, currency, moves, extra }: { label: string; kind?: EntryKind; cents: number; /** No receipt says it: the words "Not given" instead of a zero. */ unknown?: boolean; was?: number; lastName?: string; currency: string; moves: boolean; extra?: string }) {
  const n = useCount(cents, moves)
  const by = was ? Math.round((cents - was) / was * 100) : null
  return (
    <div className="bk-tile">
      <span>{kind && <i className="bk-key" data-kind={kind} />}{label}</span>
      <b>{unknown ? 'Not given' : money(n, currency)}</b>
      {by !== null && <small>{by === 0 ? `The same as ${lastName}` : `${Math.abs(by)}% ${by > 0 ? 'more' : 'less'} than ${lastName}`}</small>}
      {extra && <small>{extra}</small>}
    </div>
  )
}

/** One bar is a month. */
const monthly = (span: BookSpan) => span === 'months' || span === 'year'
/** Ends today, and steps back by its own length. */
const rolling = (span: BookSpan) => span === 'days' || span === 'months'

const PAD = { left: 52, right: 10, top: 12, bottom: 24 }

/** The bar under the pointer or the arrow keys, and its reading beside it. */
function useReading(count: number) {
  const [at, setAt] = useState<number | null>(null)
  return {
    at, setAt,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
      e.preventDefault(); e.stopPropagation()
      setAt(now => Math.max(0, Math.min(count - 1, (now ?? (e.key === 'ArrowRight' ? -1 : count)) + (e.key === 'ArrowRight' ? 1 : -1))))
    },
  }
}

function Reading({ bar, x, width, span, currency, running }: { bar: BookBar; x: number; width: number; span: BookSpan; currency: string; running?: boolean }) {
  return (
    <div className="bk-tip" style={x > width / 2 ? { right: width - x + 14 } : { left: x + 14 }} role="status">
      <small>{monthly(span) ? monthName(bar.key) : dayName(bar.key)}</small>
      {running ? <span><b>{money(bar.runningCents, currency)}</b> so far</span> : <>
        <span><i className="bk-key" data-kind="in" /><b>{money(bar.inCents, currency)}</b> in</span>
        <span><i className="bk-key" data-kind="out" /><b>{money(bar.outCents, currency)}</b> out</span></>}
    </div>
  )
}

const ticksOf = (bars: BookBar[], slot: number) => bars.filter((_, i) => slot >= 26 || (bars.length > 20 ? (i === 0 || (i + 1) % 5 === 0) : i % 2 === 0))

function InOutChart({ bars, currency, span, today, onPick }: { bars: BookBar[]; currency: string; span: BookSpan; today: string; onPick: (bar: BookBar) => void }) {
  const box = useRef<HTMLDivElement>(null), width = useWidth(box), height = 250
  const read = useReading(bars.length)
  const up = Math.max(...bars.map(b => b.inCents)), down = Math.max(...bars.map(b => b.outCents))
  // One scale for both directions: a euro is as tall going out as coming in.
  const steps = axisSteps(Math.max(up, down), up && down ? 3 : 4), step = steps[1] ?? 0
  const top = step ? Math.ceil(up / step) * step : 0, bottom = step ? Math.ceil(down / step) * step : 0
  const plot = height - PAD.top - PAD.bottom, all = top + bottom || 1
  const y = (cents: number) => PAD.top + (top - cents) / all * plot
  const slot = (width - PAD.left - PAD.right) / bars.length, bar = Math.max(3, Math.min(24, slot - (slot > 14 ? 6 : 2)))
  const lines: number[] = []
  if (step) for (let c = -bottom; c <= top; c += step) lines.push(c)
  const column = (i: number, cents: number, kind: EntryKind) => {
    if (!cents) return null
    const x = PAD.left + slot * i + (slot - bar) / 2, h = Math.max(2, Math.abs(y(cents) - y(0))), r = Math.min(4, bar / 2, h)
    return kind === 'in'
      ? <path className="bk-col" data-kind="in" style={{ animationDelay: `${i * 9}ms`, transformOrigin: `0 ${y(0)}px` }} d={`M${x} ${y(0) - 1}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} />
      : <path className="bk-col" data-kind="out" style={{ animationDelay: `${i * 9}ms`, transformOrigin: `0 ${y(0)}px` }} d={`M${x} ${y(0) + 1}v${h - r}q0 ${r} ${r} ${r}h${bar - 2 * r}q${r} 0 ${r} ${-r}v${-(h - r)}z`} />
  }
  return (
    <div ref={box} className="bk-chart" style={{ height }} tabIndex={0} role="group" aria-label={`In and out. Left and right arrows read each ${monthly(span) ? 'month' : 'day'}, Enter shows its receipts.`} onPointerLeave={() => read.setAt(null)} onBlur={() => read.setAt(null)}
      onKeyDown={e => { read.onKeyDown(e); if (e.key === 'Enter' && read.at !== null && bars[read.at].count) onPick(bars[read.at]) }}>
      {width > 0 && <svg width={width} height={height} aria-hidden>
        {lines.map(c => <g key={c}><line className={c === 0 ? 'bk-base' : 'bk-grid'} x1={PAD.left} x2={width - PAD.right} y1={y(c)} y2={y(c)} /><text x={PAD.left - 8} y={y(c) + 4} textAnchor="end">{axisMoney(Math.abs(c), currency)}</text></g>)}
        {read.at !== null && <rect className="bk-lit" x={PAD.left + slot * read.at} y={PAD.top} width={slot} height={plot} rx={4} />}
        {bars.map((b, i) => <g key={b.key} data-dim={read.at !== null && read.at !== i ? '1' : undefined}>{column(i, b.inCents, 'in')}{column(i, b.outCents, 'out')}</g>)}
        {ticksOf(bars, slot).map(b => { const i = bars.indexOf(b); return <text key={b.key} data-now={b.key === today || b.key === today.slice(0, 7) ? '1' : undefined} x={PAD.left + slot * (i + 0.5)} y={height - 6} textAnchor="middle">{b.label}</text> })}
        {bars.map((b, i) => <rect key={b.key} className="bk-hit" data-bar={b.key} data-live={b.count ? '1' : undefined} x={PAD.left + slot * i} y={0} width={slot} height={height} onPointerMove={() => read.setAt(i)} onPointerDown={() => read.setAt(i)} onClick={() => { if (b.count) onPick(b) }} />)}
      </svg>}
      {read.at !== null && <Reading bar={bars[read.at]} x={PAD.left + slot * (read.at + 0.5)} width={width} span={span} currency={currency} />}
      {!up && !down && <p className="bk-empty bk-mid">Nothing in the book for this time.</p>}
    </div>
  )
}

function RunningChart({ bars, currency, span, today }: { bars: BookBar[]; currency: string; span: BookSpan; today: string }) {
  const box = useRef<HTMLDivElement>(null), width = useWidth(box), height = 230
  const read = useReading(bars.length)
  const now = monthly(span) ? today.slice(0, 7) : today
  // Days to come have no balance yet.
  const past = bars.filter(b => b.key <= now), points = past.length ? past : bars
  const high = Math.max(0, ...points.map(b => b.runningCents)), low = Math.min(0, ...points.map(b => b.runningCents))
  const step = axisSteps(high - low, 4)[1] ?? 1, top = Math.ceil(high / step) * step, bottom = Math.floor(low / step) * step
  const plot = height - PAD.top - PAD.bottom, y = (c: number) => PAD.top + (top - c) / (top - bottom || 1) * plot
  const slot = (width - PAD.left - PAD.right) / bars.length, x = (i: number) => PAD.left + slot * (i + 0.5)
  const lines: number[] = []
  for (let c = bottom; c <= top; c += step) lines.push(c)
  const path = points.map((b, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(b.runningCents).toFixed(1)}`).join('')
  const end = points.length - 1, at = read.at === null ? null : Math.min(read.at, end)
  return (
    <div ref={box} className="bk-chart" style={{ height }} tabIndex={0} role="group" aria-label={`What stayed, adding up to ${money(points[end].runningCents, currency)}. Left and right arrows read each ${monthly(span) ? 'month' : 'day'}.`} onKeyDown={read.onKeyDown} onPointerLeave={() => read.setAt(null)} onBlur={() => read.setAt(null)}
      onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * width; read.setAt(Math.max(0, Math.min(bars.length - 1, Math.floor((px - PAD.left) / slot)))) }}>
      {width > 0 && <svg width={width} height={height} aria-hidden>
        {lines.map(c => <g key={c}><line className={c === 0 ? 'bk-base' : 'bk-grid'} x1={PAD.left} x2={width - PAD.right} y1={y(c)} y2={y(c)} /><text x={PAD.left - 8} y={y(c) + 4} textAnchor="end">{axisMoney(c, currency)}</text></g>)}
        <path className="bk-area" d={`${path}L${x(end)} ${y(0)}L${x(0)} ${y(0)}Z`} />
        <path className="bk-run" pathLength={1} d={path} key={points[0].key} />
        {at !== null && <line className="bk-cross" x1={x(at)} x2={x(at)} y1={PAD.top} y2={height - PAD.bottom} />}
        <circle className="bk-dot" cx={x(at ?? end)} cy={y(points[at ?? end].runningCents)} r={5} />
        {at === null && <text className="bk-end" x={Math.min(x(end), width - PAD.right)} y={Math.max(14, y(points[end].runningCents) - 12)} textAnchor={x(end) > width - 70 ? 'end' : 'middle'}>{money(points[end].runningCents, currency, 'round')}</text>}
        {ticksOf(bars, slot).map(b => <text key={b.key} x={x(bars.indexOf(b))} y={height - 6} textAnchor="middle">{b.label}</text>)}
      </svg>}
      {at !== null && <Reading bar={points[at]} x={x(at)} width={width} span={span} currency={currency} running />}
    </div>
  )
}

function BookTable({ bars, currency, span }: { bars: BookBar[]; currency: string; span: BookSpan }) {
  const rows = bars.filter(b => b.count)
  return (
    <section className="bk-card"><table className="bk-table">
      <thead><tr><th>{monthly(span) ? 'Month' : 'Day'}</th><th>Receipts</th><th>In</th><th>Out</th><th>Stayed</th><th>Adding up</th></tr></thead>
      <tbody>{rows.map(b => <tr key={b.key}><th scope="row">{monthly(span) ? monthName(b.key) : dayName(b.key)}</th><td>{b.count}</td><td>{money(b.inCents, currency)}</td><td>{money(b.outCents, currency)}</td><td>{money(b.inCents - b.outCents, currency)}</td><td>{money(b.runningCents, currency)}</td></tr>)}</tbody>
    </table>{!rows.length && <p className="bk-empty">Nothing in the book for this time.</p>}</section>
  )
}
