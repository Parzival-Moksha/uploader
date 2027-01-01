// Slide pictures from strangers (Architect, 13 Dec 2026; /powerpoint).
// The page turns a PDF into JPEGs in the browser and uploads them one at a time (each small enough for nginx's 2 MB
// body limit). The server never opens a PDF or a PowerPoint: it only accepts a JPEG, checks it is one, and
// re-encodes it, so what lands on disk is a picture we made, not bytes the visitor chose.
//
// Where: <slidesRoot()>/<deck>/NNN.jpg, NOT public/ (a built copy serves only what public/ held at start, and the demo
// swaps its release folder on every deploy). slidesRoot() is OASIS_SLIDES_DIR, else OASIS_DATA_DIR/slides, else
// <cwd>/data/slides; /api/slides/img/<deck>/NNN.jpg serves them.
// Who: the SERVER issues the deck id (startDeck) and writes <deck>/meta.json with a hash of the owner (the browser
// session when hosted, the client address otherwise). Only that owner may add pictures, and only until a world is built
// from the deck (markDeckUsed), so nobody can overwrite the slides of a finished talk.
// How much: a per-deck size, a per-owner count of open decks, a total deck count and a total disk budget; sweepSlides
// removes decks that never became a world and, where a limit is set (OASIS_SLIDES_USED_MAX_AGE_HOURS; the demo sets 24), built ones that grew old.

import { createHash, randomBytes } from 'crypto'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'fs/promises'
import { join } from 'path'

import sharp from 'sharp'

import { SLIDE_USED_MAX_AGE_MS, usedMaxAgeMs } from './slide-retention'
import { isDeckId, slidesRoot } from './slide-paths'
import { sweepWorldAudiencePlans } from './slide-audience-plan'
import type { AppliedSlideStudio } from './powerpoint-studio-contract'

export const SLIDE_UPLOAD_MAX_BYTES = 1_900_000
export const SLIDE_WEB_MAX = 40
export const SLIDE_MAX_PIXELS = 25_000_000
export const SLIDE_MAX_EDGE = 1920
export const SLIDE_DECK_MAX_BYTES = 30_000_000
export const SLIDE_OPEN_DECKS_PER_OWNER = 4
export const SLIDE_MAX_DECKS = 400
export const SLIDE_UNUSED_MAX_AGE_MS = 3 * 3_600_000

export { SLIDE_USED_MAX_AGE_MS, usedMaxAgeMs, isDeckId, slidesRoot }

const SLIDE_FILE = /^\d{3}\.jpg$/

export function isSlideFile(value: unknown): value is string {
  return typeof value === 'string' && SLIDE_FILE.test(value)
}

/** Total disk the slide decks may use; refuse new pictures past it. */
export function slidesBudgetBytes(): number {
  const mb = Number(process.env.OASIS_SLIDES_BUDGET_MB)
  return (Number.isFinite(mb) && mb > 0 ? mb : 1500) * 1_000_000
}

export function slideFileName(n: number): string {
  return `${String(n).padStart(3, '0')}.jpg`
}

export function slideUrl(deckId: string, n: number): string {
  return `/api/slides/img/${deckId}/${slideFileName(n)}`
}

/** True only for bytes that start like a JPEG; the real check is sharp decoding them. */
export function looksLikeJpeg(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
}

function ownerHash(owner: string): string {
  return createHash('sha256').update(`slides:${owner}`).digest('hex').slice(0, 32)
}

export type DeckResult = { worldId?: string; worldUrl: string; qrUrl?: string; worldName: string; slideCount: number; appliedStudio?: AppliedSlideStudio }
type DeckMeta = { owner: string; created: number; used: boolean; usedAt?: number; result?: DeckResult }

async function readMeta(deckId: string): Promise<DeckMeta | null> {
  try {
    const meta = JSON.parse(await readFile(join(slidesRoot(), deckId, 'meta.json'), 'utf8')) as Partial<DeckMeta>
    if (typeof meta.owner !== 'string' || typeof meta.created !== 'number') return null
    return { owner: meta.owner, created: meta.created, used: meta.used === true, usedAt: typeof meta.usedAt === 'number' ? meta.usedAt : undefined, result: meta.result }
  } catch {
    return null
  }
}

async function writeMeta(deckId: string, meta: DeckMeta): Promise<void> {
  await writeFile(join(slidesRoot(), deckId, 'meta.json'), JSON.stringify(meta))
}

async function dirBytes(dir: string): Promise<number> {
  let total = 0
  try {
    for (const name of await readdir(dir)) {
      try { total += (await stat(join(dir, name))).size } catch { /* gone meanwhile */ }
    }
  } catch { /* no such deck */ }
  return total
}

let usageCache: { at: number; bytes: number } | null = null

async function totalBytes(fresh = false): Promise<number> {
  if (!fresh && usageCache && Date.now() - usageCache.at < 20_000) return usageCache.bytes
  let total = 0
  try {
    for (const name of await readdir(slidesRoot())) if (isDeckId(name)) total += await dirBytes(join(slidesRoot(), name))
  } catch { /* nothing yet */ }
  usageCache = { at: Date.now(), bytes: total }
  return total
}

/** True when a built deck is past the keep limit (counted from the build; decks built before usedAt existed count from their start). */
function usedExpired(meta: DeckMeta, now: number): boolean {
  const max = usedMaxAgeMs()
  return max > 0 && now - (meta.usedAt ?? meta.created) > max
}

/** Removes decks that never became a world (and any older than the limit that were abandoned half-way), built ones past the keep limit if one is set, and expired presenter audience plans under slides/plans/. */
export async function sweepSlides(now = Date.now()): Promise<number> {
  let removed = 0
  let names: string[] = []
  const root = slidesRoot()
  try { names = await readdir(root) } catch { return 0 }
  const activeWorldIds = new Set<string>()
  const activeDeckIds = new Set<string>()
  const expiredWorldIds = new Set<string>()
  const expiredDeckIds = new Set<string>()
  for (const name of names) {
    if (!isDeckId(name)) continue
    const meta = await readMeta(name)
    const created = meta?.created ?? (await stat(join(root, name)).then(s => s.mtimeMs).catch(() => now))
    if (meta?.used && !usedExpired(meta, now)) {
      activeDeckIds.add(name)
      if (meta.result?.worldId) activeWorldIds.add(meta.result.worldId)
      continue
    }
    if (meta?.used || now - created > SLIDE_UNUSED_MAX_AGE_MS) {
      await rm(join(root, name), { recursive: true, force: true }).catch(() => {})
      removed += 1
      expiredDeckIds.add(name)
      if (meta?.result?.worldId) expiredWorldIds.add(meta.result.worldId)
    } else {
      activeDeckIds.add(name)
    }
  }
  const removedPlans = await sweepWorldAudiencePlans({
    now,
    activeWorldIds,
    activeDeckIds,
    expiredWorldIds,
    expiredDeckIds,
  })
  if (removed) usageCache = null
  return removed + removedPlans
}

let lastSweep = 0

/** The sweep, at most once every 5 minutes; called from the start, upload and create routes so cleanup runs while the site is used. */
export async function maybeSweepSlides(now = Date.now()): Promise<void> {
  if (now - lastSweep < 5 * 60_000) return
  lastSweep = now
  await sweepSlides(now).catch(() => 0)
}

/** True while a slide picture may be shown: its deck is built into a world, or is still young. Unused old decks answer 404 at once. */
/** 'used' = a world was built from it (kept, until the optional keep limit), 'open' = still waiting for its world (hidden after 3 h), 'gone' = not served. */
export async function deckStatus(deckId: string, now = Date.now()): Promise<'used' | 'open' | 'gone'> {
  const meta = await readMeta(deckId)
  if (!meta) return 'gone'
  if (meta.used) return usedExpired(meta, now) ? 'gone' : 'used'
  return now - meta.created <= SLIDE_UNUSED_MAX_AGE_MS ? 'open' : 'gone'
}

export async function deckServable(deckId: string, now = Date.now()): Promise<boolean> {
  return (await deckStatus(deckId, now)) !== 'gone'
}

export type StartedDeck = { ok: true; deck: string } | { ok: false; message: string; status: number }

/** Issues a new deck id owned by `owner`, within the caps. */
export async function startDeck(owner: string): Promise<StartedDeck> {
  lastSweep = Date.now()
  await sweepSlides()
  const root = slidesRoot()
  await mkdir(root, { recursive: true })
  const mine = ownerHash(owner)
  let decks = 0
  let open = 0
  for (const name of await readdir(root)) {
    if (!isDeckId(name)) continue
    decks += 1
    const meta = await readMeta(name)
    if (meta && meta.owner === mine && !meta.used) open += 1
  }
  if (open >= SLIDE_OPEN_DECKS_PER_OWNER) return { ok: false, status: 429, message: 'You have presentations still uploading. Finish one or wait a little.' }
  if (decks >= SLIDE_MAX_DECKS || (await totalBytes(true)) >= slidesBudgetBytes()) {
    return { ok: false, status: 507, message: 'The slide shelf is full right now. Try again later.' }
  }
  const deck = randomBytes(8).toString('hex')
  await mkdir(join(root, deck), { recursive: true })
  await writeMeta(deck, { owner: mine, created: Date.now(), used: false })
  return { ok: true, deck }
}

export type StoredSlide = { ok: true; width: number; height: number; bytes: number } | { ok: false; message: string; status?: number }

/** Decode, bound and re-encode one slide, then write it as <deck>/<NNN>.jpg. Only the deck's owner, only before create. */
export async function storeSlideJpeg(deckId: string, n: number, input: Uint8Array, owner: string): Promise<StoredSlide> {
  if (!isDeckId(deckId)) return { ok: false, message: 'Bad deck id.' }
  if (!Number.isInteger(n) || n < 1 || n > SLIDE_WEB_MAX) return { ok: false, message: `Slide number must be 1-${SLIDE_WEB_MAX}.` }
  if (input.length > SLIDE_UPLOAD_MAX_BYTES) return { ok: false, message: 'That slide picture is too big.' }
  if (!looksLikeJpeg(input)) return { ok: false, message: 'Slides must be JPEG pictures.' }
  const meta = await readMeta(deckId)
  if (!meta || meta.owner !== ownerHash(owner)) return { ok: false, status: 403, message: 'This upload is not yours. Start again from the page.' }
  if (meta.used) return { ok: false, status: 409, message: 'This presentation is already built.' }
  try {
    const image = sharp(Buffer.from(input), { animated: false, limitInputPixels: SLIDE_MAX_PIXELS, failOn: 'error' })
    const out = await image
      .rotate()
      .resize({ width: SLIDE_MAX_EDGE, height: SLIDE_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer({ resolveWithObject: true })
    const dir = join(slidesRoot(), deckId)
    const file = join(dir, slideFileName(n))
    const replaced = await stat(file).then(s => s.size).catch(() => 0)
    if ((await dirBytes(dir)) - replaced + out.data.length > SLIDE_DECK_MAX_BYTES) return { ok: false, status: 413, message: 'That presentation is too big.' }
    const total = await totalBytes()
    if (total - replaced + out.data.length > slidesBudgetBytes()) return { ok: false, status: 507, message: 'The slide shelf is full right now. Try again later.' }
    await writeFile(file, out.data)
    if (usageCache) usageCache.bytes += out.data.length - replaced
    return { ok: true, width: out.info.width, height: out.info.height, bytes: out.data.length }
  } catch {
    return { ok: false, message: 'That file is not a readable JPEG.' }
  }
}

export type DeckRead =
  | { ok: true; slides: { url: string; width: number; height: number }[] }
  | { ok: false; reason: 'invalid' | 'incomplete' }

/** Reads back the sizes of slides 1..count of the owner's unused deck. 'invalid': not theirs, gone, used or bad input (start over); 'incomplete': a slide is missing (upload again). */
export async function readDeck(deckId: string, count: number, owner: string): Promise<DeckRead> {
  if (!isDeckId(deckId) || !Number.isInteger(count) || count < 1 || count > SLIDE_WEB_MAX) return { ok: false, reason: 'invalid' }
  const meta = await readMeta(deckId)
  if (!meta || meta.owner !== ownerHash(owner) || meta.used) return { ok: false, reason: 'invalid' }
  const dir = join(slidesRoot(), deckId)
  try {
    const present = new Set(await readdir(dir))
    const slides: { url: string; width: number; height: number }[] = []
    for (let n = 1; n <= count; n += 1) {
      const name = slideFileName(n)
      if (!present.has(name)) return { ok: false, reason: 'incomplete' }
      const info = await sharp(join(dir, name)).metadata()
      slides.push({ url: slideUrl(deckId, n), width: info.width || 1600, height: info.height || 900 })
    }
    return { ok: true, slides }
  } catch {
    return { ok: false, reason: 'incomplete' }
  }
}

/** The link a deck already produced, for the same owner (a retry after the answer was lost gets the same world, not a second one). */
export async function deckResult(deckId: string, owner: string): Promise<DeckResult | null> {
  if (!isDeckId(deckId)) return null
  const meta = await readMeta(deckId)
  return meta && meta.used && meta.result && meta.owner === ownerHash(owner) ? meta.result : null
}

/** After a world was built from the deck: no more pictures, and the sweep keeps it (until the optional keep limit). */
export async function markDeckUsed(deckId: string, result?: DeckResult): Promise<void> {
  const meta = await readMeta(deckId)
  if (meta) await writeMeta(deckId, { ...meta, used: true, usedAt: Date.now(), result })
}
