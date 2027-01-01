'use client'

import { memo, type CSSProperties } from 'react'
import { categoryOf, money, shortDay, type BookEntry } from '@/lib/books/books'
import { pictureUrl } from './books-client'

export const tintOf = (category: string) => { const c = categoryOf(category); return { '--a': c.tint[0], '--b': c.tint[1] } as CSSProperties }

/** A category's painting. All of them come from one sheet, so they belong together. */
export function CategoryIcon({ category }: { category: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="bk-icon" src={`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/ui/books/${categoryOf(category).icon}.webp`} alt="" decoding="async" draggable={false} />
}

/** The bars under a slip: drawn from its id, so each receipt keeps its own. */
function bars(id: string): string {
  let n = 7
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0
  const stops: string[] = []
  let x = 0
  while (x < 100) {
    n = (n * 1103515245 + 12345) >>> 0
    const ink = 0.8 + (n >>> 16) % 3 * 0.8, gap = 0.9 + (n >>> 20) % 3 * 0.7
    stops.push(`currentColor ${x.toFixed(1)}% ${(x + ink).toFixed(1)}%`, `transparent ${(x + ink).toFixed(1)}% ${(x + ink + gap).toFixed(1)}%`)
    x += ink + gap
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`
}

export function SlipFace({ entry, currency, big }: { entry: BookEntry; currency: string; big?: boolean }) {
  const picture = pictureUrl(entry)
  return (
    <span className="bk-paper" data-kind={entry.kind} data-big={big ? '1' : undefined} style={tintOf(entry.category)}>
      {!big && (
        <span className="bk-pic" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {picture ? <img src={picture} alt="" loading="lazy" decoding="async" draggable={false} /> : <span className="bk-art"><CategoryIcon category={entry.category} /></span>}
        </span>
      )}
      <span className="bk-shop">{entry.shop}</span>
      <span className="bk-when"><span>{shortDay(entry.date)}</span><span>{entry.category}</span></span>
      {big && entry.note && <span className="bk-note">{entry.note}</span>}
      <span className="bk-cut" aria-hidden />
      {big && entry.vatCents !== null && <span className="bk-line"><span>Without VAT</span><i /><span>{money(entry.cents - entry.vatCents, currency)}</span></span>}
      <span className="bk-line"><span>VAT</span><i /><span>{entry.vatCents === null ? 'not given' : money(entry.vatCents, currency)}</span></span>
      <span className="bk-total"><span>{entry.kind === 'in' ? 'Received' : 'Total'}</span><b>{entry.kind === 'in' ? '+' : ''}{money(entry.cents, currency)}</b></span>
      {big && entry.by && <span className="bk-by">Written down by {entry.by}</span>}
      <span className="bk-bars" style={{ backgroundImage: bars(entry.id) }} aria-hidden />
    </span>
  )
}

export const ReceiptSlip = memo(function ReceiptSlip({ entry, currency, hidden, onOpen }: { entry: BookEntry; currency: string; /** It is still in the printer. */ hidden: boolean; onOpen: (id: string) => void }) {
  return (
    <button type="button" className="bk-slip" data-entry={entry.id} data-waiting={hidden ? '1' : undefined} onClick={() => onOpen(entry.id)}
      aria-label={`${entry.shop}, ${shortDay(entry.date)}, ${entry.kind === 'in' ? 'received' : 'paid'} ${money(entry.cents, currency)}, ${entry.category}`}>
      <SlipFace entry={entry} currency={currency} />
    </button>
  )
})

export const ReceiptRow = memo(function ReceiptRow({ entry, currency, hidden, onOpen }: { entry: BookEntry; currency: string; hidden: boolean; onOpen: (id: string) => void }) {
  const picture = pictureUrl(entry)
  return (
    <button type="button" className="bk-tr" data-entry={entry.id} data-kind={entry.kind} data-waiting={hidden ? '1' : undefined} onClick={() => onOpen(entry.id)} style={tintOf(entry.category)}>
      <span className="bk-td-pic" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {picture ? <img src={picture} alt="" loading="lazy" decoding="async" /> : <CategoryIcon category={entry.category} />}
      </span>
      <span className="bk-td-date">{shortDay(entry.date)}</span>
      <span className="bk-td-shop">{entry.shop}{entry.note && <small>{entry.note}</small>}</span>
      <span className="bk-td-cat">{entry.category}</span>
      <span className="bk-td-vat">{entry.vatCents === null ? '–' : money(entry.vatCents, currency)}</span>
      <span className="bk-td-sum">{entry.kind === 'in' ? '+' : ''}{money(entry.cents, currency)}</span>
    </button>
  )
})
