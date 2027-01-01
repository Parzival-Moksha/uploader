// ░▒▓ RECEIPTS & BOOKS, ON THIS PC'S DISK ▓▒░
// data/books/books.json and data/books/pictures/<id>.<ext>: gitignored, outside what the package ships, read by nothing
// that goes online. One writer at a time. A book that cannot be read is never written over.
import 'server-only'

import { randomBytes } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { writeFileCrashSafe } from '@/lib/atomic-write'
import { currenciesIn, findSame, localDay, readEntryDraft, type ScreenSide, type BookEntry, type BooksData, type PictureExt } from './books'

/** Removed ones stay in the file, so that Undo brings them back with their picture. */
interface StoredEntry extends BookEntry { removedAt?: string }
interface BooksFile { version: 1; currency: string; screenAgentId?: string; screenSide?: ScreenSide; entries: StoredEntry[] }

export const PICTURE_MAX_BYTES = 8 * 1024 * 1024
export const ENTRY_ID = /^r-[a-z0-9]{6,12}-[a-f0-9]{8}$/

export function booksDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.OASIS_BOOKS_DIR || path.join(process.cwd(), 'data', 'books'))
}
const bookFile = () => path.join(booksDir(), 'books.json')

const held = globalThis as typeof globalThis & { __oasisBooksQueue?: Promise<unknown> }
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const next = (held.__oasisBooksQueue ?? Promise.resolve()).catch(() => {}).then(task)
  held.__oasisBooksQueue = next
  return next
}

async function load(): Promise<{ file: BooksFile; rev: string }> {
  let text: string, rev: string
  try {
    text = await fs.readFile(bookFile(), 'utf8')
    const st = await fs.stat(bookFile())
    rev = `${Math.round(st.mtimeMs)}-${st.size}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return { file: { version: 1, currency: 'EUR', entries: [] }, rev: 'empty' }
  }
  let file: BooksFile
  try { file = JSON.parse(text) as BooksFile } catch { throw new Error('data/books/books.json is not valid JSON: fix it or move it away (nothing was written)') }
  if (!file || file.version !== 1 || !Array.isArray(file.entries)) throw new Error('data/books/books.json is not a book of this Oasis (nothing was written)')
  return { file, rev }
}
const save = (file: BooksFile) => writeFileCrashSafe(bookFile(), JSON.stringify(file, null, 1))
const shown = ({ removedAt: _gone, ...entry }: StoredEntry): BookEntry => entry

export async function readBooks(): Promise<BooksData & { screenAgentId: string | null; screenSide: ScreenSide }> {
  const { file, rev } = await load()
  return { rev, currency: file.currency, screenAgentId: file.screenAgentId ?? null, screenSide: file.screenSide ?? 'right', entries: file.entries.filter(e => !e.removedAt).map(shown) }
}

// ── pictures ──────────────────────────────────────────────────────────────────

export function pictureExtOf(b: Uint8Array): PictureExt | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png'
  if (String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'webp'
  return null
}

/** A data URL of a JPEG, PNG or WebP. What the file is comes from its bytes, never from what the sender calls it. */
export function decodePicture(raw: unknown): { ok: true; bytes: Buffer; ext: PictureExt } | { ok: false; error: string } {
  const found = typeof raw === 'string' ? /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/]+=*)$/i.exec(raw) : null
  if (!found) return { ok: false, error: 'picture is a JPEG, PNG or WebP as a data URL.' }
  if (found[1].length > PICTURE_MAX_BYTES * 4 / 3 + 4) return { ok: false, error: 'The picture is larger than 8 MB.' }
  const bytes = Buffer.from(found[1], 'base64'), ext = pictureExtOf(bytes)
  return ext ? { ok: true, bytes, ext } : { ok: false, error: 'picture is a JPEG, PNG or WebP as a data URL.' }
}

const pictureFile = (id: string, ext: PictureExt) => path.join(booksDir(), 'pictures', `${id}.${ext}`)

export async function readPicture(id: string): Promise<{ bytes: Buffer; ext: PictureExt } | null> {
  if (!ENTRY_ID.test(id)) return null
  const entry = (await load()).file.entries.find(e => e.id === id)
  if (!entry?.picture) return null
  const bytes = await fs.readFile(pictureFile(id, entry.picture)).catch(() => null)
  const ext = bytes && pictureExtOf(bytes)
  return bytes && ext ? { bytes, ext } : null
}

async function writePicture(id: string, bytes: Buffer, ext: PictureExt) {
  await fs.mkdir(path.join(booksDir(), 'pictures'), { recursive: true })
  await fs.writeFile(pictureFile(id, ext), bytes, { mode: 0o600 })
}

// ── changes ───────────────────────────────────────────────────────────────────

export type BooksAnswer = { ok: true; entry: BookEntry } | { ok: false; status: number; error: string; same?: BookEntry }
const no = (status: number, error: string, same?: BookEntry): BooksAnswer => ({ ok: false, status, error, ...(same ? { same } : {}) })

function requestedCurrency(body: Record<string, unknown>): { ok: true; currency: string | null } | { ok: false; error: string } {
  const seen = new Set<string>()
  if (body.currency !== undefined && body.currency !== null && body.currency !== '') {
    if (typeof body.currency !== 'string') return { ok: false, error: 'currency is a three-letter code such as EUR or USD.' }
    const code = body.currency.trim().toUpperCase()
    if (!/^[A-Z]{3}$/.test(code)) return { ok: false, error: 'currency is a three-letter code such as EUR or USD.' }
    seen.add(code)
  }
  for (const code of [...currenciesIn(body.amount), ...currenciesIn(body.vat)]) seen.add(code)
  if (seen.size > 1) return { ok: false, error: `More than one currency in the same receipt (${[...seen].join(', ')}).` }
  return { ok: true, currency: seen.size ? [...seen][0] : null }
}

export function addEntry(raw: unknown, now = new Date()): Promise<BooksAnswer> {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const wanted = requestedCurrency(body)
  if (!wanted.ok) return Promise.resolve(no(400, wanted.error))
  const read = readEntryDraft(body, localDay(now))
  if (!read.ok) return Promise.resolve(no(400, read.error))
  const picture = body.picture === undefined || body.picture === null ? null : decodePicture(body.picture)
  if (picture && !picture.ok) return Promise.resolve(no(400, picture.error))
  return oneAtATime(async () => {
    const { file } = await load()
    if (wanted.currency && wanted.currency !== file.currency) {
      // One book, one currency: sums over two would be wrong. An empty book takes the first one it is given.
      if (file.entries.length) return no(400, `This book is in ${file.currency}. Write the amount in ${file.currency}, and the original in the note.`)
      file.currency = wanted.currency
    }
    const same = body.again === true ? undefined : findSame(file.entries.filter(e => !e.removedAt), read.draft)
    if (same) return no(409, 'This receipt is in the book already (same shop, day and amount). If it really is a second one, send it with "again": true.', shown(same as StoredEntry))
    const id = `r-${now.getTime().toString(36)}-${randomBytes(4).toString('hex')}`
    if (picture) await writePicture(id, picture.bytes, picture.ext)
    const entry: StoredEntry = { id, ...read.draft, ...(picture ? { picture: picture.ext } : {}), addedAt: now.toISOString() }
    file.entries.push(entry)
    await save(file)
    return { ok: true, entry: shown(entry) }
  })
}

/** Corrects an entry (only the fields that are sent), adds its picture, removes it, or brings it back. */
export function changeEntry(id: string, raw: unknown, now = new Date()): Promise<BooksAnswer> {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const wanted = requestedCurrency(body)
  if (!wanted.ok) return Promise.resolve(no(400, wanted.error))
  const picture = body.picture === undefined || body.picture === null ? null : decodePicture(body.picture)
  if (picture && !picture.ok) return Promise.resolve(no(400, picture.error))
  return oneAtATime(async () => {
    const { file } = await load()
    const entry = file.entries.find(e => e.id === id)
    if (!entry) return no(404, 'No such receipt.')
    if (wanted.currency && wanted.currency !== file.currency) {
      return no(400, `This book is in ${file.currency}. Write the amount in ${file.currency}, and the original in the note.`)
    }
    const old = { kind: entry.kind, date: entry.date, shop: entry.shop, amount: entry.cents / 100, vat: entry.vatCents === null ? undefined : entry.vatCents / 100, category: entry.category, note: entry.note, by: entry.by }
    const read = readEntryDraft({ ...old, ...body }, localDay(now))
    if (!read.ok) return no(400, read.error)
    if (picture) await writePicture(id, picture.bytes, picture.ext)
    const next: StoredEntry = { ...read.draft, id, addedAt: entry.addedAt, ...(picture || entry.picture ? { picture: picture ? picture.ext : entry.picture } : {}) }
    const removed = body.removed === true ? now.toISOString() : body.removed === false ? undefined : entry.removedAt
    if (removed) next.removedAt = removed
    file.entries[file.entries.indexOf(entry)] = next
    await save(file)
    return { ok: true, entry: shown(next) }
  })
}

/** Whose screen in the world shows the book (null: nobody's), and on which side of them it stands. */
export function setScreen({ agentId, side }: { agentId?: string | null; side?: ScreenSide }): Promise<void> {
  return oneAtATime(async () => {
    const { file } = await load()
    if (agentId) file.screenAgentId = agentId; else if (agentId === null) delete file.screenAgentId
    if (side) file.screenSide = side
    await save(file)
  })
}
