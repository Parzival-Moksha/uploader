'use client'

// ░▒▓ RECEIPTS & BOOKS ▓▒░  Fills whatever holds it: the window (BooksWindow) or the screen beside an agent (BooksScreen3D).
// An agent writes the receipts down (POST /api/books, or its script receipt.mjs); this shows them and counts.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { KitButton, KitCopyLine, KitTabs, useKitStyle } from '@/components/ui-kit'
import { localDay, money, NO_FILTER, type BookEntry, type BookFilter } from '@/lib/books/books'
import { bringBack, sampleBook, showSample, useBooks } from './books-client'
import { BOOKS_CSS } from './books-css'
import { useMoves, useWidth } from './books-motion'
import { BooksPage } from './BooksPage'
import { ReceiptsPage } from './ReceiptsPage'

let dressed = false
function useBooksCss() {
  if (dressed || typeof document === 'undefined') return
  dressed = true
  const el = document.getElementById('oasis-books-css') ?? document.head.appendChild(document.createElement('style'))
  el.id = 'oasis-books-css'
  el.textContent = BOOKS_CSS
}

export type BooksTab = 'receipts' | 'books'

export function BooksView({ start = 'receipts', headExtra }: { start?: BooksTab; headExtra?: ReactNode }) {
  useBooksCss()
  const kit = useKitStyle(), book = useBooks(), moves = useMoves()
  const [tab, setTab] = useState<BooksTab>(start)
  const [filter, setFilter] = useState<BookFilter>({ ...NO_FILTER })
  const root = useRef<HTMLDivElement>(null), width = useWidth(root)
  const [today, setToday] = useState(() => localDay())
  const [gone, setGone] = useState<BookEntry | null>(null)
  useEffect(() => { const t = window.setInterval(() => setToday(localDay()), 60_000); return () => window.clearInterval(t) }, [])
  useEffect(() => {
    if (!gone) return
    const timer = window.setTimeout(() => setGone(null), 9000)
    return () => window.clearTimeout(timer)
  }, [gone])
  useEffect(() => { if (book.sample) setGone(null) }, [book.sample])
  const entries = book.sample ? sampleBook() : book.entries
  const empty = book.status === 'ready' && !entries.length

  return (
    <div ref={root} className="bk" data-kit-style={kit} data-moves={moves ? '1' : '0'} data-size={width < 620 ? 'phone' : width < 980 ? 'mid' : 'wide'} data-books-view={tab}>
      <div className="bk-head">
        <KitTabs tabs={[{ id: 'receipts' as const, label: 'Receipts' }, { id: 'books' as const, label: 'Books' }]} active={tab} onChange={setTab} />
        {book.sample && <span className="bk-sample">Made-up receipts, to look around. <button type="button" className="bk-link" onClick={() => showSample(false)}>Put them away</button></span>}
        {book.error && <span className="bk-trouble" role="alert">{book.error}</span>}
        {headExtra}
      </div>
      {book.status === 'loading' ? null : empty ? <FirstReceipt script={book.script} /> : book.status === 'failed' ? null : tab === 'receipts'
        ? <ReceiptsPage entries={entries} arrivals={book.arrivals} currency={book.currency} today={today} moves={moves} wide={width >= 980} phone={width < 620} sample={book.sample} filter={filter} onFilter={setFilter} onRemoved={setGone} />
        : <BooksPage key={book.sample ? 'sample' : 'mine'} entries={entries} currency={book.currency} today={today} moves={moves} onSee={next => { setFilter(next); setTab('receipts') }} />}
      {gone && !book.sample && <div className="bk-undo" role="status"><span>{gone.shop}, {money(gone.cents, book.currency)} is out of the book.</span><KitButton onClick={() => { void bringBack(gone.id); setGone(null) }}>Undo</KitButton></div>}
    </div>
  )
}

function FirstReceipt({ script }: { script: string }) {
  return (
    <div className="bk-start">
      <span className="bk-start-slip" aria-hidden><span className="bk-paper"><span className="bk-shop">Your first receipt</span><span className="bk-cut" /><span className="bk-total"><span>Total</span><b>€ ?</b></span></span></span>
      <h2>Give any agent a receipt.</h2>
      <p>A photo, a PDF or just “12.90 at the market”. The agent writes it down and it prints here. Everything stays on this PC.</p>
      <KitCopyLine line={script ? `Keep my receipts from now on. How: node "${script}" --help` : 'Keep my receipts from now on.'} />
      <KitButton variant="primary" onClick={() => showSample(true)}>Look around with made-up ones</KitButton>
    </div>
  )
}
