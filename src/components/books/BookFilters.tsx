'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { KitButton, KitTextField } from '@/components/ui-kit'
import { Roll } from '@/components/ui-kit/Roll'
import { addDays, addMonths, matches, money, monthEnd, NO_FILTER, type BookEntry, type BookFilter } from '@/lib/books/books'
import { CategoryIcon, tintOf } from './ReceiptSlip'

export function datePresets(today: string): Array<{ label: string; from: string; to: string }> {
  const month = today.slice(0, 7), last = addMonths(month, -1)
  return [
    { label: 'Any time', from: '', to: '' },
    { label: 'Today', from: today, to: today },
    { label: 'Last 7 days', from: addDays(today, -6), to: today },
    { label: 'Last 30 days', from: addDays(today, -29), to: today },
    { label: 'This month', from: `${month}-01`, to: monthEnd(month) },
    { label: 'Last month', from: `${last}-01`, to: monthEnd(last) },
    { label: 'This year', from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` },
  ]
}

function Fold({ title, on, children, start = true }: { title: string; /** What is chosen in it, in short. */ on?: string; children: ReactNode | (() => ReactNode); start?: boolean }) {
  const [open, setOpen] = useState(start)
  return (
    <section className="bk-fold" data-open={open ? '1' : '0'}>
      <button type="button" className="bk-fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 12 12" aria-hidden><path d="M4 2l4 4-4 4" /></svg><span>{title}</span>{on && <em>{on}</em>}
      </button>
      <Roll open={open}>{children}</Roll>
    </section>
  )
}

const Choice = ({ on, children, onClick }: { on: boolean; children: ReactNode; onClick: () => void }) => <button type="button" className="bk-choice" aria-pressed={on} onClick={onClick}>{children}</button>

/** Steps of the amount slider: fine below 50, coarse above, as prices are. */
const STEPS = [0, 5, 10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 2000, 5000, 10000, 50000].map(n => n * 100)

export function BookFilters({ entries, filter, onChange, currency, today }: { entries: readonly BookEntry[]; filter: BookFilter; onChange: (next: BookFilter) => void; currency: string; today: string }) {
  const set = (patch: Partial<BookFilter>) => onChange({ ...filter, ...patch })
  const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter(x => x !== item) : [...list, item])
  const presets = datePresets(today), preset = presets.find(p => p.from === filter.from && p.to === filter.to)
  const [shopText, setShopText] = useState('')

  // Each list counts what its choices would show with everything else left as it is.
  const categories = useMemo(() => countOf(entries.filter(e => matches(e, filter, 'categories')), 'category', filter.categories), [entries, filter])
  const shops = useMemo(() => countOf(entries.filter(e => matches(e, filter, 'shops')), 'shop', filter.shops), [entries, filter])
  const heights = useMemo(() => {
    const at = entries.filter(e => matches(e, { ...filter, minCents: null, maxCents: null }))
    const n = STEPS.slice(0, -1).map((from, i) => at.filter(e => e.cents >= from && e.cents < STEPS[i + 1]).length), top = Math.max(1, ...n)
    return n.map(x => x / top)
  }, [entries, filter])
  const last = Math.max(4, STEPS.findIndex(s => s > Math.max(0, ...entries.map(e => e.cents)))) || STEPS.length - 1
  const low = filter.minCents === null ? 0 : Math.max(0, STEPS.indexOf(filter.minCents)), high = filter.maxCents === null ? last : Math.min(last, STEPS.indexOf(filter.maxCents))
  const most = Math.max(1, ...categories.map(c => c.count))
  const seen = shops.filter(s => filter.shops.includes(s.name) || s.name.toLowerCase().includes(shopText.trim().toLowerCase())).slice(0, 10)

  return (
    <div className="bk-filters" data-books-filters="">
      <Fold title="When" on={filter.from || filter.to ? preset?.label ?? 'Your dates' : undefined}>
        <div className="bk-choices">{presets.map(p => <Choice key={p.label} on={p === preset} onClick={() => set({ from: p.from, to: p.to })}>{p.label}</Choice>)}</div>
        <div className="bk-two">
          <KitTextField type="date" label="From" value={filter.from} max={filter.to || undefined} onChange={e => set({ from: e.target.value })} />
          <KitTextField type="date" label="To" value={filter.to} min={filter.from || undefined} onChange={e => set({ to: e.target.value })} />
        </div>
      </Fold>
      <Fold title="Money" on={filter.kind === 'all' ? undefined : filter.kind === 'in' ? 'In' : 'Out'}>
        <div className="bk-choices">
          <Choice on={filter.kind === 'all'} onClick={() => set({ kind: 'all' })}>Both</Choice>
          <Choice on={filter.kind === 'out'} onClick={() => set({ kind: 'out' })}>Out</Choice>
          <Choice on={filter.kind === 'in'} onClick={() => set({ kind: 'in' })}>In</Choice>
        </div>
      </Fold>
      <Fold title="Category" on={filter.categories.length ? String(filter.categories.length) : undefined}>
        <div className="bk-cats">
          {categories.map(c => (
            <button key={c.name} type="button" className="bk-cat" aria-pressed={filter.categories.includes(c.name)} style={tintOf(c.name)} onClick={() => set({ categories: toggle(filter.categories, c.name) })}>
              <span className="bk-cat-icon" aria-hidden><CategoryIcon category={c.name} /></span><span className="bk-cat-name">{c.name}</span><span className="bk-cat-count">{c.count}</span>
              <span className="bk-cat-bar" aria-hidden><span style={{ width: `${c.count / most * 100}%` }} /></span>
            </button>
          ))}
        </div>
      </Fold>
      <Fold title="Amount" on={filter.minCents !== null || filter.maxCents !== null ? `${money(STEPS[low], currency, 'round')} to ${filter.maxCents === null ? 'any' : money(STEPS[high], currency, 'round')}` : undefined}>
        <div className="bk-range">
          <div className="bk-hist" aria-hidden>{heights.slice(0, last).map((h, i) => <span key={i} data-on={i >= low && i < high ? '1' : '0'} style={{ height: `${h ? 8 + h * 92 : 0}%` }} />)}</div>
          <div className="bk-slide" style={{ '--from': `${low / last * 100}%`, '--to': `${high / last * 100}%` } as React.CSSProperties}>
            <input type="range" min={0} max={last} value={low} aria-label="From this amount" aria-valuetext={money(STEPS[low], currency, 'round')} onChange={e => { const n = Math.min(Number(e.target.value), high - 1); set({ minCents: n <= 0 ? null : STEPS[n] }) }} />
            <input type="range" min={0} max={last} value={high} aria-label="Up to this amount" aria-valuetext={high === last ? 'any amount' : money(STEPS[high], currency, 'round')} onChange={e => { const n = Math.max(Number(e.target.value), low + 1); set({ maxCents: n >= last ? null : STEPS[n] }) }} />
          </div>
          <div className="bk-ends"><span>{money(STEPS[low], currency, 'round')}</span><span>{high === last ? 'any amount' : money(STEPS[high], currency, 'round')}</span></div>
        </div>
      </Fold>
      <Fold title="Shop" on={filter.shops.length ? String(filter.shops.length) : undefined} start={false}>
        {shops.length > 10 && <KitTextField placeholder="Find a shop" aria-label="Find a shop" value={shopText} onChange={e => setShopText(e.target.value)} />}
        <div className="bk-cats">{seen.map(s => (
          <button key={s.name} type="button" className="bk-cat" data-plain="1" aria-pressed={filter.shops.includes(s.name)} onClick={() => set({ shops: toggle(filter.shops, s.name) })}><span className="bk-cat-name">{s.name}</span><span className="bk-cat-count">{s.count}</span></button>
        ))}</div>
      </Fold>
      <Fold title="Picture and VAT" on={filter.picture !== 'all' || filter.vat !== 'all' ? 'on' : undefined} start={false}>
        <div className="bk-choices">{([['all', 'Any'], ['with', 'With picture'], ['without', 'No picture']] as const).map(([id, label]) => <Choice key={id} on={filter.picture === id} onClick={() => set({ picture: id })}>{label}</Choice>)}</div>
        <div className="bk-choices">{([['all', 'Any'], ['with', 'With VAT'], ['without', 'No VAT given']] as const).map(([id, label]) => <Choice key={id} on={filter.vat === id} onClick={() => set({ vat: id })}>{label}</Choice>)}</div>
      </Fold>
      <KitButton onClick={() => onChange({ ...NO_FILTER })} className="bk-clear">Show everything</KitButton>
    </div>
  )
}

function countOf(entries: readonly BookEntry[], key: 'category' | 'shop', chosen: string[]): Array<{ name: string; count: number }> {
  const n = new Map<string, number>(chosen.map(name => [name, 0]))
  for (const e of entries) n.set(e[key], (n.get(e[key]) ?? 0) + 1)
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}
