// Made-up receipts for an empty book, so that a newcomer sees what the screen does before the first real one.
// Shown in the page only, never saved. Shops and people do not exist.
import { addDays, type BookEntry } from './books'

const SHOPS: Array<[shop: string, category: string, from: number, to: number, vat: number, every: number, note?: string]> = [
  ['Green Corner Market', 'Groceries', 900, 6400, 10, 4],
  ['Café Halfmoon', 'Coffee', 380, 1150, 10, 3],
  ['Noodle Harbour', 'Eating out', 1290, 3980, 10, 8],
  ['Nordlicht Rail', 'Travel', 1900, 8900, 10, 17, 'Return ticket'],
  ['Cloudbench', 'Software', 1900, 1900, 20, 30, 'Monthly plan'],
  ['Pixel & Plug', 'Hardware', 2490, 24900, 20, 41],
  ['Paper Fox', 'Office', 450, 3800, 20, 23],
  ['Lampenhaus', 'Home', 1900, 15900, 20, 47],
  ['Atelier Mira', 'Clothes', 3900, 14900, 20, 52],
  ['Linden Pharmacy', 'Health', 590, 2890, 10, 29],
  ['Orion Cinema', 'Fun', 1150, 2600, 13, 19],
]

export function sampleEntries(today: string): BookEntry[] {
  let seed = 451
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const out: BookEntry[] = []
  const add = (day: string, e: Omit<BookEntry, 'id' | 'addedAt' | 'date' | 'by'>) => out.push({ id: `sample-${out.length}`, date: day, addedAt: `${day}T12:00:00.000Z`, by: 'Sample', ...e })
  for (let back = 200; back >= 0; back--) {
    const day = addDays(today, -back)
    for (const [shop, category, from, to, vat, every, note] of SHOPS) {
      if (every === 30 ? !day.endsWith('-03') : random() > 1 / every) continue
      const cents = Math.round((from + (to - from) * random() ** 1.7) / 10) * 10
      add(day, { kind: 'out', shop, category, cents, vatCents: Math.round(cents * vat / (100 + vat)), ...(note ? { note } : {}) })
    }
    if (day.endsWith('-15')) add(day, { kind: 'in', shop: 'Studio Kestrel', category: 'Work', cents: 168000, vatCents: 28000, note: 'Invoice, website care' })
    if (random() < 0.1) { const cents = 4900 + Math.floor(random() * 4) * 2500; add(day, { kind: 'in', shop: 'Print shop, online', category: 'Sales', cents, vatCents: Math.round(cents / 6) }) }
  }
  return out
}
