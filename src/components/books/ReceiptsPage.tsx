'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { KitButton, KitSelectField, KitTextField } from '@/components/ui-kit'
import { Roll } from '@/components/ui-kit/Roll'
import { filterCount, filterEntries, groupEntries, money, NO_FILTER, sortEntries, totalsOf, type BookEntry, type BookFilter, type GroupKey, type SortKey } from '@/lib/books/books'
import { printed, removeEntry } from './books-client'
import { useCount, useGlide } from './books-motion'
import { bookSound } from './books-sounds'
import { BookFilters } from './BookFilters'
import { OpenReceipt } from './OpenReceipt'
import { CategoryIcon, ReceiptRow, ReceiptSlip, SlipFace } from './ReceiptSlip'

const PAGE = 60
const SORTS: Array<{ value: SortKey; label: string; up: string; down: string }> = [
  { value: 'date', label: 'Date', up: 'Oldest first', down: 'Newest first' },
  { value: 'amount', label: 'Amount', up: 'Smallest first', down: 'Largest first' },
  { value: 'shop', label: 'Shop', up: 'A to Z', down: 'Z to A' },
  { value: 'category', label: 'Category', up: 'A to Z', down: 'Z to A' },
  { value: 'vat', label: 'VAT', up: 'Least first', down: 'Most first' },
]
const GROUPS: Array<{ value: GroupKey; label: string }> = [{ value: 'none', label: 'No groups' }, { value: 'day', label: 'By day' }, { value: 'month', label: 'By month' }, { value: 'category', label: 'By category' }, { value: 'shop', label: 'By shop' }]

export function ReceiptsPage({ entries, arrivals, currency, today, moves, wide, phone, sample, filter, onFilter, onRemoved }: {
  entries: readonly BookEntry[]; arrivals: readonly BookEntry[]; currency: string; today: string; moves: boolean; wide: boolean; phone: boolean; sample: boolean; filter: BookFilter; onFilter: (next: BookFilter) => void; onRemoved: (entry: BookEntry) => void
}) {
  const [sort, setSort] = useState<SortKey>('date')
  const [desc, setDesc] = useState(true)
  const [group, setGroup] = useState<GroupKey>('none')
  const [layout, setLayout] = useState<'slips' | 'lines'>('slips')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set())
  const [limit, setLimit] = useState(PAGE)
  const [openId, setOpenId] = useState<string | null>(null)

  const shown = useMemo(() => sortEntries(filterEntries(entries, filter), sort, desc), [entries, filter, sort, desc])
  const totals = useMemo(() => totalsOf(shown), [shown])
  const groups = useMemo(() => groupEntries(shown, group), [shown, group])
  const waiting = useMemo(() => new Set(arrivals.map(e => e.id)), [arrivals])
  const count = filterCount(filter)
  const nCount = useCount(totals.count, moves), nOut = useCount(totals.outCents, moves), nIn = useCount(totals.inCents, moves)

  // Another list: from its top, and the slips glide.
  const list = useRef<HTMLDivElement>(null), scroller = useRef<HTMLDivElement>(null)
  const order = `${layout}|${group}|${[...shut].join()}|${limit}|${shown.map(e => e.id).join()}`
  useGlide(list, order, moves)
  const change = useCallback((next: BookFilter) => { onFilter(next); setLimit(PAGE); bookSound('shuffle') }, [onFilter])

  const open = useCallback((id: string) => { bookSound('open'); setOpenId(id) }, [])
  const at = openId ? shown.findIndex(e => e.id === openId) : -1
  const opened = openId ? entries.find(e => e.id === openId) ?? null : null
  useEffect(() => { if (openId && !opened) setOpenId(null) }, [openId, opened])

  let left = limit
  const Item = layout === 'slips' ? ReceiptSlip : ReceiptRow
  const direction = SORTS.find(s => s.value === sort)![desc ? 'down' : 'up']
  const arrange = <>
    <KitSelectField aria-label="Sort by" value={sort} options={SORTS} onChange={e => { const key = e.target.value as SortKey; setSort(key); setDesc(key === 'date' || key === 'amount' || key === 'vat'); bookSound('shuffle') }} />
    <KitButton onClick={() => { setDesc(!desc); bookSound('shuffle') }} className="bk-dir" aria-label={`Order: ${direction}`}><svg viewBox="0 0 14 14" aria-hidden data-up={desc ? '0' : '1'}><path d="M7 2v10M3 8l4 4 4-4" /></svg>{direction}</KitButton>
    <KitSelectField aria-label="Group" value={group} options={GROUPS} onChange={e => { setGroup(e.target.value as GroupKey); setShut(new Set()); bookSound('shuffle') }} />
    <KitButton aria-pressed={layout === 'lines'} onClick={() => setLayout(layout === 'slips' ? 'lines' : 'slips')}>{layout === 'slips' ? 'As a list' : 'As slips'}</KitButton>
  </>
  const filters = <BookFilters entries={entries} filter={filter} onChange={change} currency={currency} today={today} />
  return (
    <div className="bk-receipts">
      {wide && <aside className="bk-side">{filters}</aside>}
      <div className="bk-main" ref={scroller}>
        <div className="bk-tools">
          <div className="bk-search"><KitTextField type="search" size="large" placeholder="Search a shop, a note, 12.90…" aria-label="Search the receipts" value={filter.text} onChange={e => { onFilter({ ...filter, text: e.target.value }); setLimit(PAGE) }} onKeyDown={e => e.stopPropagation()} /></div>
          {!wide && <KitButton variant={count ? 'primary' : 'plain'} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>Filters{count ? ` (${count})` : ''}</KitButton>}
          {!phone && arrange}
        </div>
        {!wide && <Roll open={filtersOpen}>{() => <div className="bk-under">{phone && <div className="bk-more-tools">{arrange}</div>}{filters}</div>}</Roll>}

        <div className="bk-sum" aria-live="polite">
          <span><b>{nCount}</b> {totals.count === 1 ? 'receipt' : 'receipts'}</span>
          {totals.outCents > 0 && <span><i className="bk-key" data-kind="out" /><b>{money(nOut, currency)}</b> out</span>}
          {totals.inCents > 0 && <span><i className="bk-key" data-kind="in" /><b>{money(nIn, currency)}</b> in</span>}
          {count > 0 && <button type="button" className="bk-link" onClick={() => change({ ...NO_FILTER })}>Show everything</button>}
        </div>

        {arrivals.length > 0 && !sample && <Printer key={arrivals[0].id} entry={arrivals[0]} currency={currency} moves={moves} list={list} />}

        <div ref={list} className="bk-list" data-layout={layout}>
          {groups.map(g => {
            const isShut = shut.has(g.key)
            const items = isShut ? [] : g.entries.slice(0, Math.max(0, left))
            left -= items.length
            if (group !== 'none' && !items.length && !isShut) return null
            return (
              <section key={g.key} className="bk-group">
                {group !== 'none' && (
                  <button type="button" className="bk-group-head" aria-expanded={!isShut} onClick={() => setShut(old => { const next = new Set(old); if (!next.delete(g.key)) next.add(g.key); return next })}>
                    <svg viewBox="0 0 12 12" aria-hidden><path d="M4 2l4 4-4 4" /></svg>
                    <b>{g.label}</b><span>{g.entries.length}</span><i />
                    {g.inCents > 0 && <span><i className="bk-key" data-kind="in" />{money(g.inCents, currency)}</span>}{g.outCents > 0 && <span><i className="bk-key" data-kind="out" />{money(g.outCents, currency)}</span>}
                  </button>
                )}
                <Roll open={!isShut}><div className="bk-items">{items.map(e => <Item key={e.id} entry={e} currency={currency} hidden={waiting.has(e.id)} onOpen={open} />)}</div></Roll>
              </section>
            )
          })}
        </div>
        {!shown.length && <div className="bk-none"><CategoryIcon category="Other" /><b>No receipt fits all of this.</b><KitButton onClick={() => change({ ...NO_FILTER })}>Show everything</KitButton></div>}
        {shown.length > limit && <More onSeen={() => setLimit(n => n + PAGE)} left={shown.length - limit} />}
      </div>
      {opened && <OpenReceipt entry={opened} currency={currency} moves={moves} sample={sample} onClose={() => setOpenId(null)}
        onStep={by => { if (!shown.length) return; bookSound('shuffle'); setOpenId(shown[(at + by + shown.length) % shown.length].id) }}
        onRemove={entry => { setOpenId(null); onRemoved(entry); bookSound('tear'); void removeEntry(entry.id) }} />}
    </div>
  )
}

function More({ onSeen, left }: { onSeen: () => void; left: number }) {
  const ref = useRef<HTMLButtonElement>(null), seen = useRef(onSeen)
  seen.current = onSeen
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const watch = new IntersectionObserver(found => { if (found.some(f => f.isIntersecting)) seen.current() }, { rootMargin: '300px' })
    watch.observe(el)
    return () => watch.disconnect()
  }, [left])
  return <button ref={ref} type="button" className="bk-link bk-more" onClick={onSeen}>{left} more</button>
}

/** A new receipt comes out of the printer, is torn off and flies to its place in the list. */
function Printer({ entry, currency, moves, list }: { entry: BookEntry; currency: string; moves: boolean; list: React.RefObject<HTMLDivElement | null> }) {
  const slip = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null)
  const last = useRef({ list, moves })
  last.current = { list, moves }
  useLayoutEffect(() => {
    const el = slip.current, root = stage.current
    if (!moves || !el?.animate || !root) { const t = window.setTimeout(() => printed(entry.id), 1500); return () => window.clearTimeout(t) }
    let over = false
    const run = async () => {
      bookSound('print')
      const height = el.offsetHeight
      root.animate([{ height: '0px' }, { height: `${height + 34}px` }], { duration: 260, easing: 'ease-out', fill: 'forwards' })
      await el.animate([{ transform: `translateY(-${height}px)` }, { transform: 'translateY(0)' }], { duration: 1080, easing: 'steps(15, end)', fill: 'both' }).finished
      if (entry.kind === 'in') bookSound('till')
      await new Promise(r => setTimeout(r, 1300))
      if (over) return
      bookSound('tear')
      // The list may have changed while it printed: where is its place now?
      const place = last.current.list.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entry.id)}"]`)
      const from = el.getBoundingClientRect(), to = place?.getBoundingClientRect(), scale = el.offsetWidth ? from.width / el.offsetWidth : 1
      const tall = root.offsetHeight + 12
      root.dataset.torn = '1'
      root.animate([{ height: `${tall - 12}px`, marginBottom: '12px' }, { height: '0px', marginBottom: '0px' }], { duration: 560, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' })
      await el.animate([{ transform: 'none' }, { transform: 'translateY(10px) rotate(-3deg)', offset: 0.25 },
        to && to.width ? { transform: `translate(${(to.left - from.left) / scale}px, ${(to.top - from.top) / scale - tall}px) rotate(0deg)`, opacity: 1 } : { transform: 'translateY(90px) scale(0.8)', opacity: 0 }], { duration: 560, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' }).finished
      if (!over) printed(entry.id)
    }
    run().catch(() => { if (!over) printed(entry.id) })
    return () => { over = true }
  // Once for each receipt (it is keyed by it).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id])
  return (
    <div ref={stage} className="bk-printer" data-books-printer={entry.id} data-moves={moves ? '1' : '0'}>
      <div className="bk-slot"><i /><span>{entry.by ? `${entry.by} wrote this down` : 'A new receipt'}</span></div>
      <div className="bk-feed"><div ref={slip} className="bk-fresh"><SlipFace entry={entry} currency={currency} /></div></div>
    </div>
  )
}
