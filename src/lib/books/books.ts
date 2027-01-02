// ░▒▓ RECEIPTS & BOOKS: one list of money in and money out, and everything counted from it ▓▒░
// Pure and shared by the page, the server and the tests. Money is whole cents, a date is 'YYYY-MM-DD' as written on the
// receipt (no time zone can move it to another day).

export type EntryKind = 'out' | 'in'
/** The line the owner copies for an agent. No folder in it: every agent's card names its me.mjs, and receipt.mjs is beside it. */
export const RECEIPTS_ASK = 'Keep my receipts from now on. Your tool for it is receipt.mjs, beside your me.mjs.'

/** Where the screen in the world stands, seen from the front of its agent. */
export const SCREEN_SIDES = ['right', 'left', 'behind'] as const
export type ScreenSide = (typeof SCREEN_SIDES)[number]
export type PictureExt = 'jpg' | 'png' | 'webp'

export interface BookEntry {
  id: string
  kind: EntryKind
  date: string
  shop: string
  cents: number
  /** VAT inside the amount; null: the receipt does not say. */
  vatCents: number | null
  category: string
  note?: string
  /** Who wrote it down. */
  by?: string
  picture?: PictureExt
  addedAt: string
}

export interface BooksData { rev: string; currency: string; entries: BookEntry[] }

export interface BookCategory { id: string; /** Its painting: /ui/books/<icon>.webp, all from one sheet. */ icon: string; /** Two colours for the picture of a slip without a photo. */ tint: [string, string] }

/** The known ones have a painting and colours of their own. Any other word an agent writes is fine too. */
export const BOOK_CATEGORIES: BookCategory[] = [
  { id: 'Groceries', icon: 'groceries', tint: ['#3f8f4f', '#b7d968'] },
  { id: 'Eating out', icon: 'eating-out', tint: ['#c2452d', '#f6a04d'] },
  { id: 'Coffee', icon: 'coffee', tint: ['#6b4226', '#d9a066'] },
  { id: 'Travel', icon: 'travel', tint: ['#1f6f9f', '#7fd0e8'] },
  { id: 'Software', icon: 'software', tint: ['#4b3fb5', '#a58bff'] },
  { id: 'Hardware', icon: 'hardware', tint: ['#37474f', '#8fb0bd'] },
  { id: 'Office', icon: 'office', tint: ['#b57d12', '#ffd76a'] },
  { id: 'Home', icon: 'home', tint: ['#8a4a6b', '#e9a3b9'] },
  { id: 'Clothes', icon: 'clothes', tint: ['#7a2f8f', '#e08bd6'] },
  { id: 'Health', icon: 'health', tint: ['#0f7f78', '#7fe0cf'] },
  { id: 'Rent', icon: 'rent', tint: ['#7a5a14', '#e6c15a'] },
  { id: 'Phone', icon: 'phone', tint: ['#256a8a', '#9be0f2'] },
  { id: 'Fun', icon: 'fun', tint: ['#b3206b', '#ff8bb0'] },
  { id: 'Sales', icon: 'sales', tint: ['#1b5fb8', '#8cc4ff'] },
  { id: 'Work', icon: 'work', tint: ['#1a4f8f', '#79b4f0'] },
]
const OTHER: BookCategory = { id: 'Other', icon: 'other', tint: ['#5a5148', '#c9b79a'] }

export function categoryOf(name: string): BookCategory {
  const key = name.trim().toLowerCase()
  return BOOK_CATEGORIES.find(c => c.id.toLowerCase() === key) ?? { ...OTHER, id: name.trim() || OTHER.id }
}

// ── reading what an agent (or a person) wrote ─────────────────────────────────

const CURRENCY_MARKERS: Array<[RegExp, string]> = [[/€|EUR/i, 'EUR'], [ /\$|USD/i, 'USD'], [/£|GBP/i, 'GBP'], [/CHF/i, 'CHF']]

/** Currencies explicitly written inside an amount or VAT string, unique. */
export function currenciesIn(raw: unknown): string[] {
  if (typeof raw !== 'string') return []
  const found: string[] = []
  for (const [pattern, code] of CURRENCY_MARKERS) {
    if (pattern.test(raw)) found.push(code)
  }
  return found
}

/** '12.90', '12,90', '1.234,56', '1,234.56', '€ 12' or 12.9 → cents. Null: not an amount. Never negative. */
export function parseCents(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 && raw < 1e9 ? Math.round(raw * 100) : null
  if (typeof raw !== 'string') return null
  const text = raw.replace(/[\s\u00a0']|EUR|USD|GBP|CHF|[€$£]/gi, '')
  if (!/^\d[\d.,]*$/.test(text)) return null
  const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','))
  const mark = last < 0 ? '' : text[last]
  const after = last < 0 ? '' : text.slice(last + 1)
  // One kind of mark, three digits after it: '1.234' is a thousand, as people write it.
  const other = mark === '.' ? ',' : '.'
  const decimal = last >= 0 && after.length <= 2 && (text.split(mark).length === 2)
  if (last >= 0 && !decimal && (after.length !== 3 || text.includes(other) && text.lastIndexOf(other) > text.indexOf(mark))) return null
  const whole = (decimal ? text.slice(0, last) : text).replace(/[.,]/g, '')
  const cents = Number(whole || '0') * 100 + (decimal ? Number((after + '00').slice(0, 2)) : 0)
  return Number.isSafeInteger(cents) && cents < 1e11 ? cents : null
}

/** '20%' is the rate inside the amount; anything else is the VAT itself. Undefined: unreadable. */
export function parseVat(raw: unknown, cents: number): number | null | undefined {
  if (raw === undefined || raw === null || raw === '') return null
  const rate = typeof raw === 'string' ? /^\s*(\d{1,2}(?:[.,]\d+)?)\s*%\s*$/.exec(raw) : null
  if (rate) { const r = Number(rate[1].replace(',', '.')); return Math.round(cents * r / (100 + r)) }
  const vat = parseCents(raw)
  return vat === null || vat > cents ? undefined : vat
}

export function isBookDate(text: unknown): text is string {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const [y, m, d] = text.split('-').map(Number)
  return y >= 1970 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)
}

const line = (raw: unknown, max: number) => (typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max) : '')

export type EntryDraft = Omit<BookEntry, 'id' | 'addedAt' | 'picture'>

/** What came in, as an entry; or one plain sentence on what is wrong, for the agent that sent it. */
export function readEntryDraft(raw: unknown, today: string): { ok: true; draft: EntryDraft } | { ok: false; error: string } {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const no = (error: string) => ({ ok: false as const, error })
  const kind = body.kind === undefined ? 'out' : body.kind
  if (kind !== 'out' && kind !== 'in') return no('kind is "out" (you paid) or "in" (you were paid).')
  const date = body.date === undefined || body.date === '' ? today : body.date
  if (!isBookDate(date)) return no('date is the day on the receipt, as YYYY-MM-DD.')
  const shop = line(body.shop, 80)
  if (!shop) return no('shop is missing: who was paid, or who paid you.')
  const cents = parseCents(body.amount)
  if (!cents) return no('amount is missing or unreadable: the total with VAT, for example 12.90.')
  const vatCents = parseVat(body.vat, cents)
  if (vatCents === undefined) return no('vat is the VAT inside the amount (2.15) or its rate (20%). Leave it out when the receipt does not say.')
  const note = line(body.note, 300), by = line(body.by, 60)
  const typed = line(body.category, 40)
  return { ok: true, draft: { kind, date, shop, cents, vatCents, category: typed ? categoryOf(typed).id : kind === 'in' ? 'Sales' : 'Other', ...(note ? { note } : {}), ...(by ? { by } : {}) } }
}

/** The same receipt twice is the classic mistake in any book. */
export function findSame(entries: readonly BookEntry[], draft: EntryDraft): BookEntry | undefined {
  const shop = draft.shop.toLowerCase()
  return entries.find(e => e.kind === draft.kind && e.date === draft.date && e.cents === draft.cents && e.shop.toLowerCase() === shop)
}

// ── filter, sort, group ───────────────────────────────────────────────────────

export type SortKey = 'date' | 'amount' | 'shop' | 'category' | 'vat'
export type GroupKey = 'none' | 'day' | 'month' | 'category' | 'shop'

export interface BookFilter {
  text: string
  kind: EntryKind | 'all'
  from: string
  to: string
  categories: string[]
  shops: string[]
  minCents: number | null
  maxCents: number | null
  picture: 'all' | 'with' | 'without'
  vat: 'all' | 'with' | 'without'
}
export const NO_FILTER: BookFilter = { text: '', kind: 'all', from: '', to: '', categories: [], shops: [], minCents: null, maxCents: null, picture: 'all', vat: 'all' }

const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Every word must be found somewhere: shop, category, note, who wrote it, the month's name, or the amount (12.90 or 12,90). */
export function matches(entry: BookEntry, filter: BookFilter, skip?: keyof BookFilter): boolean {
  const on = (key: keyof BookFilter) => key !== skip
  if (on('kind') && filter.kind !== 'all' && entry.kind !== filter.kind) return false
  if (on('from') && filter.from && entry.date < filter.from) return false
  if (on('to') && filter.to && entry.date > filter.to) return false
  if (on('categories') && filter.categories.length && !filter.categories.includes(entry.category)) return false
  if (on('shops') && filter.shops.length && !filter.shops.includes(entry.shop)) return false
  if (on('minCents') && filter.minCents !== null && entry.cents < filter.minCents) return false
  if (on('maxCents') && filter.maxCents !== null && entry.cents > filter.maxCents) return false
  if (on('picture') && filter.picture !== 'all' && !!entry.picture !== (filter.picture === 'with')) return false
  if (on('vat') && filter.vat !== 'all' && (entry.vatCents !== null) !== (filter.vat === 'with')) return false
  if (on('text') && filter.text.trim()) {
    const amount = (entry.cents / 100).toFixed(2)
    const hay = fold(`${entry.shop} ${entry.category} ${entry.note ?? ''} ${entry.by ?? ''} ${entry.date} ${monthName(entry.date.slice(0, 7))} ${amount} ${amount.replace('.', ',')}`)
    if (!fold(filter.text).split(/\s+/).filter(Boolean).every(word => hay.includes(word))) return false
  }
  return true
}

export function filterEntries(entries: readonly BookEntry[], filter: BookFilter): BookEntry[] {
  return entries.filter(e => matches(e, filter))
}

/** How many narrowing choices are on (the number on the Filters button). */
export function filterCount(f: BookFilter): number {
  return [f.kind !== 'all', !!(f.from || f.to), f.categories.length > 0, f.shops.length > 0, f.minCents !== null || f.maxCents !== null, f.picture !== 'all', f.vat !== 'all', !!f.text.trim()].filter(Boolean).length
}

/** Ties go to the newest, then the last written down, so the order never jumps between two looks. */
export function sortEntries(entries: readonly BookEntry[], key: SortKey, desc: boolean): BookEntry[] {
  const words = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' })
  const by: Record<SortKey, (a: BookEntry, b: BookEntry) => number> = {
    date: (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0),
    amount: (a, b) => a.cents - b.cents,
    shop: (a, b) => words(a.shop, b.shop),
    category: (a, b) => words(a.category, b.category),
    vat: (a, b) => (a.vatCents ?? -1) - (b.vatCents ?? -1),
  }
  const newest = (a: BookEntry, b: BookEntry) => by.date(b, a) || (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0)
  return [...entries].sort((a, b) => (desc ? by[key](b, a) : by[key](a, b)) || newest(a, b))
}

export interface EntryGroup { key: string; label: string; entries: BookEntry[]; inCents: number; outCents: number }

/** In the order the sorted list meets them. */
export function groupEntries(entries: readonly BookEntry[], group: GroupKey): EntryGroup[] {
  const groups = new Map<string, EntryGroup>()
  for (const entry of entries) {
    const key = group === 'none' ? '' : group === 'day' ? entry.date : group === 'month' ? entry.date.slice(0, 7) : entry[group]
    let g = groups.get(key)
    if (!g) groups.set(key, g = { key, label: group === 'day' ? dayName(key) : group === 'month' ? monthName(key) : key, entries: [], inCents: 0, outCents: 0 })
    g.entries.push(entry)
    if (entry.kind === 'in') g.inCents += entry.cents; else g.outCents += entry.cents
  }
  return [...groups.values()]
}

// ── the books ─────────────────────────────────────────────────────────────────

export interface Totals { inCents: number; outCents: number; netCents: number; vatInCents: number; vatOutCents: number; /** Costs whose VAT nobody wrote down: unknown, not zero. */ vatOutUnknown: number; outCount: number; count: number }

export function totalsOf(entries: readonly BookEntry[]): Totals {
  const t: Totals = { inCents: 0, outCents: 0, netCents: 0, vatInCents: 0, vatOutCents: 0, vatOutUnknown: 0, outCount: 0, count: entries.length }
  for (const e of entries) {
    if (e.kind === 'in') { t.inCents += e.cents; t.vatInCents += e.vatCents ?? 0 } else { t.outCents += e.cents; t.vatOutCents += e.vatCents ?? 0; t.outCount++; if (e.vatCents === null) t.vatOutUnknown++ }
  }
  t.netCents = t.inCents - t.outCents
  return t
}

export interface BookBar { key: string; label: string; inCents: number; outCents: number; /** In minus out, from the first bar to this one. */ runningCents: number; count: number }

const bars = (keys: Array<[string, string]>, entries: readonly BookEntry[], keyOf: (e: BookEntry) => string): BookBar[] => {
  const out = keys.map(([key, label]) => ({ key, label, inCents: 0, outCents: 0, runningCents: 0, count: 0 }))
  const at = new Map(out.map(b => [b.key, b]))
  for (const e of entries) {
    const bar = at.get(keyOf(e))
    if (!bar) continue
    bar.count++
    if (e.kind === 'in') bar.inCents += e.cents; else bar.outCents += e.cents
  }
  let running = 0
  for (const bar of out) bar.runningCents = running += bar.inCents - bar.outCents
  return out
}

export const monthEnd = (month: string) => `${month}-${String(daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5)))).padStart(2, '0')}`

/** One bar for every day from one to another, empty days too. Where a new month begins inside, its name stands for the 1. */
export function byDay(entries: readonly BookEntry[], from: string, to: string): BookBar[] {
  const keys: Array<[string, string]> = []
  for (let day = from; day <= to && keys.length < 400; day = addDays(day, 1)) keys.push([day, day.endsWith('-01') && day !== from ? MONTHS[Number(day.slice(5, 7)) - 1].slice(0, 3) : String(Number(day.slice(8)))])
  return bars(keys, entries, e => e.date)
}

export type BookSpan = 'days' | 'month' | 'months' | 'year'
export interface BookPeriod { from: string; to: string; name: string; /** What it is compared with: as many days, when it is not over yet. */ was: { from: string; to: string; name: string } }

/** `at`: how many times 30 days or 12 months back, or the month, or any month of the year. */
export function periodOf(span: BookSpan, at: { back: number; month: string }, today: string): BookPeriod {
  if (span === 'days') {
    const to = addDays(today, -30 * at.back), from = addDays(to, -29)
    return { from, to, name: at.back ? `${shortDay(from)} to ${shortDay(to)}` : 'Last 30 days', was: { from: addDays(from, -30), to: addDays(from, -1), name: 'the 30 days before' } }
  }
  const now = today.slice(0, 7)
  if (span === 'months') {
    const to = addMonths(now, -12 * at.back), from = addMonths(to, -11)
    return { from: `${from}-01`, to: monthEnd(to), name: at.back ? `${MONTHS[Number(from.slice(5)) - 1].slice(0, 3)} ${from.slice(0, 4)} to ${MONTHS[Number(to.slice(5)) - 1].slice(0, 3)} ${to.slice(0, 4)}` : 'Last 12 months', was: { from: `${addMonths(from, -12)}-01`, to: monthEnd(addMonths(from, -1)), name: 'the 12 months before' } }
  }
  if (span === 'month') {
    const last = addMonths(at.month, -1), lastName = monthName(last).split(' ')[0], end = monthEnd(last), same = `${last}-${today.slice(8)}`
    const open = at.month === now && same < end
    return { from: `${at.month}-01`, to: monthEnd(at.month), name: monthName(at.month), was: { from: `${last}-01`, to: open ? same : end, name: open ? `${lastName} up to this day` : lastName } }
  }
  const year = at.month.slice(0, 4), last = String(Number(year) - 1), open = year === now.slice(0, 4) && today.slice(5) < '12-31'
  return { from: `${year}-01-01`, to: `${year}-12-31`, name: year, was: { from: `${last}-01-01`, to: open ? `${last}${today.slice(4)}` : `${last}-12-31`, name: open ? `${last} up to this day` : last } }
}

/** How many of the last six months with something in them ended in plus. Not before there are two. */
export function monthsInPlus(entries: readonly BookEntry[], today: string): { plus: number; of: number } | null {
  const nets = new Map<string, number>()
  for (const e of entries) if (e.date <= today) { const m = e.date.slice(0, 7); nets.set(m, (nets.get(m) ?? 0) + (e.kind === 'in' ? e.cents : -e.cents)) }
  const last = [...nets].sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 6)
  return last.length < 2 ? null : { plus: last.filter(([, n]) => n >= 0).length, of: last.length }
}

/** One bar for every month from one to another ('2026-02' to '2027-01'). */
export function byMonth(entries: readonly BookEntry[], from: string, to: string): BookBar[] {
  const keys: Array<[string, string]> = []
  for (let month = from; month <= to && keys.length < 120; month = addMonths(month, 1)) keys.push([month, MONTHS[Number(month.slice(5)) - 1].slice(0, 3)])
  return bars(keys, entries, e => e.date.slice(0, 7))
}

export interface CategorySum { category: string; cents: number; count: number; share: number }

/** Largest first; the names, not the ranks, are what stays put when a filter changes. */
export function byCategory(entries: readonly BookEntry[], kind: EntryKind): CategorySum[] {
  const sums = new Map<string, CategorySum>()
  let total = 0
  for (const e of entries) {
    if (e.kind !== kind) continue
    const s = sums.get(e.category) ?? { category: e.category, cents: 0, count: 0, share: 0 }
    s.cents += e.cents; s.count++; total += e.cents
    sums.set(e.category, s)
  }
  return [...sums.values()].map(s => ({ ...s, share: total ? s.cents / total : 0 })).sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category))
}

/** What this month will have cost if the days to come cost as much as the days so far. Null before day 3, and for any other month. */
export function monthPace(entries: readonly BookEntry[], month: string, today: string): number | null {
  if (today.slice(0, 7) !== month) return null
  const gone = Number(today.slice(8))
  if (gone < 3) return null
  const [y, m] = month.split('-').map(Number)
  const spent = entries.reduce((sum, e) => (e.kind === 'out' && e.date.startsWith(month) && e.date <= today ? sum + e.cents : sum), 0)
  return spent ? Math.round(spent / gone * daysInMonth(y, m)) : null
}

// ── words ─────────────────────────────────────────────────────────────────────

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function daysInMonth(year: number, month: number): number { return new Date(Date.UTC(year, month, 0)).getUTCDate() }
export function monthName(month: string): string { const [y, m] = month.split('-').map(Number); return `${MONTHS[m - 1] ?? month} ${y}` }
export function dayName(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d} ${MONTHS[m - 1]} ${y}`
}
export function shortDay(date: string): string { const [, m, d] = date.split('-').map(Number); return `${d} ${MONTHS[m - 1].slice(0, 3)}` }
export function addMonths(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number), n = y * 12 + m - 1 + by
  return `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, '0')}`
}
export function addDays(date: string, by: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10)
}
/** The day where the player is, not in Greenwich. */
export function localDay(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const moneyFormats = new Map<string, Intl.NumberFormat>()
export function money(cents: number, currency: string, style: 'full' | 'round' = 'full'): string {
  const key = currency + style
  let format = moneyFormats.get(key)
  if (!format) moneyFormats.set(key, format = new Intl.NumberFormat('en-GB', { style: 'currency', currency, ...(style === 'round' ? { maximumFractionDigits: 0 } : {}) }))
  return format.format(cents / 100).replace('-', '−')
}
/** For an axis: €0, €500, €1.5K. */
export function axisMoney(cents: number, currency: string): string {
  const n = Math.abs(cents) / 100
  const sign = money(0, currency, 'round').replace(/[\d.,\s]/g, '')
  return (cents < 0 ? '−' : '') + sign + (n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString('en-GB'))
}
/** Round steps that reach `max`, at most `ticks` of them. */
export function axisSteps(maxCents: number, ticks = 4): number[] {
  if (maxCents <= 0) return [0]
  const raw = maxCents / ticks, ten = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(n => n * ten).find(n => n >= raw) ?? raw
  return Array.from({ length: Math.ceil(maxCents / step) + 1 }, (_, i) => i * step)
}
