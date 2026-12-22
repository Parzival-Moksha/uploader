'use client'

/**
 * Collab 8B, the page's side of a pasted picture (Hacker's spec, 19 Dec, section 8B "JPEG paste").
 *
 * Out: the pasted file is decoded here (createImageBitmap), drawn on a canvas that fits 1600x1600 and encoded again as
 * a JPEG at quality 0.82, stepping down to 0.5 until it is at most 400 KB; past that it is refused. The pasted bytes
 * themselves never leave the page (no EXIF, no GPS, no colour profile, nothing the file carried).
 * In: a picture is fetched only from this page's own room server, by the id the room line named, with this seat's
 * token in a header; at most 512 KiB, checked again with the server's own JPEG walk, and shown only through a blob:
 * URL this page made from the checked bytes. Nothing fetches an address a peer supplied. Pictures are never saved,
 * never in a world snapshot, and never reach an agent: they live in the world chat line on screen only.
 */
import { COLLAB_IMAGE_LIMITS, cleanCollabJpeg } from '../../../packages/oasis-room-server/src/collab-jpeg'
import { readCapped } from './collab-avatar-client'

export const COLLAB_IMAGE_ID = /^[A-Za-z0-9_-]{22}$/
const FETCH_TIMEOUT_MS = 10_000
/** The spec's re-encode: fit inside this square, start at 0.82, step down to 0.5, at most 400 KB. */
export const PASTE_MAX_SIDE = COLLAB_IMAGE_LIMITS.maxSide
export const PASTE_QUALITIES = [0.82, 0.74, 0.66, 0.58, 0.5] as const
export const PASTE_MAX_BYTES = 400 * 1000

interface Access { base: string; seat: string }
let access: Access | null = null

/** The room server's picture address from the room's own WebSocket endpoint (ws -> http, wss -> https). */
export function collabImageBase(endpoint: string): string | null {
  let url: URL
  try { url = new URL(endpoint) } catch { return null }
  if (url.protocol === 'wss:') url.protocol = 'https:'
  else if (url.protocol === 'ws:') url.protocol = 'http:'
  else return null
  url.search = ''
  url.hash = ''
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/image`
  return url.toString()
}

/** At the welcome (never for a peer): where this page's room server takes and gives pictures, and this seat's token. */
export function setCollabImageAccess(endpoint: string, seat: unknown): void {
  const base = collabImageBase(endpoint)
  access = base && typeof seat === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(seat) ? { base, seat } : null
}

/** When the seat leaves (only the seat that set it clears it). */
export function clearCollabImageAccess(seat?: unknown): void {
  if (seat !== undefined && access?.seat !== seat) return
  access = null
}

export function collabImageAccessOpen(): boolean {
  return access !== null
}

/** The size that fits `w` x `h` inside `max` x `max`, never larger than it was. */
export function fitInside(w: number, h: number, max = PASTE_MAX_SIDE): { w: number; h: number } | null {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1) return null
  const scale = Math.min(1, max / w, max / h)
  return { w: Math.max(1, Math.min(max, Math.round(w * scale))), h: Math.max(1, Math.min(max, Math.round(h * scale))) }
}

/** The first encode at the spec's qualities that is at most `maxBytes`, or null. */
export async function encodeStepping(
  encode: (quality: number) => Promise<Blob | null>,
  maxBytes = PASTE_MAX_BYTES,
): Promise<Blob | null> {
  for (const quality of PASTE_QUALITIES) {
    const blob = await encode(quality)
    if (blob && blob.type === 'image/jpeg' && blob.size > 0 && blob.size <= maxBytes) return blob
  }
  return null
}

/** The pasted picture drawn again as a fresh JPEG (nothing of the pasted file's bytes), or null when it cannot be. */
export async function reencodePastedImage(file: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { return null }
  try {
    const size = fitInside(bitmap.width, bitmap.height)
    if (!size) return null
    const canvas = document.createElement('canvas')
    canvas.width = size.w
    canvas.height = size.h
    const context = canvas.getContext('2d')
    if (!context) return null
    // A JPEG has no transparency: a see-through paste goes on white, not black.
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, size.w, size.h)
    context.drawImage(bitmap, 0, 0, size.w, size.h)
    return await encodeStepping(quality => new Promise<Blob | null>(resolve => {
      try { canvas.toBlob(blob => resolve(blob), 'image/jpeg', quality) } catch { resolve(null) }
    }))
  } finally {
    try { bitmap.close() } catch { /* already closed */ }
  }
}

const REFUSALS: Record<number, string> = {
  403: 'This seat cannot send pictures here.',
  413: 'The room has no space for that picture.',
  422: 'The room did not take that picture.',
  429: 'One picture every 10 seconds (20 an hour).',
}

function withTimeout(): { signal: AbortSignal; done: () => void } {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  return { signal: controller.signal, done: () => clearTimeout(timer) }
}

/** What sendCollabImage answers when the seat it was pasted in is gone before the picture could go (never sent). */
export const PASTE_ROOM_CHANGED = 'The room changed before the picture went.'

/**
 * Re-encodes a pasted picture and sends it to the room and seat it was pasted in: both are taken at the paste, and
 * when this page's seat has changed by the time the picture is ready (left, another room, another world), or
 * stillCurrent says the paste's room is gone, it is not sent (Merge Kid's page check, 19 Dec: a paste encoding in
 * room A went to room B under B's seat). Null when it went, else a line for the person.
 */
export async function sendCollabImage(file: Blob, stillCurrent: () => boolean = () => true): Promise<string | null> {
  const target = access
  if (!target) return 'Pictures go to a room only.'
  if (!file || typeof file.type !== 'string' || !file.type.startsWith('image/')) return 'That is not a picture.'
  const jpeg = await reencodePastedImage(file)
  if (access !== target || !stillCurrent()) return PASTE_ROOM_CHANGED
  if (!jpeg) return 'That picture could not be made small enough to send.'
  const timer = withTimeout()
  try {
    const res = await fetch(target.base, {
      method: 'POST',
      headers: { 'content-type': 'image/jpeg', 'x-collab-seat': target.seat },
      body: jpeg,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: timer.signal,
    })
    if (res.ok) return null
    return REFUSALS[res.status] || 'The picture did not go.'
  } catch {
    return 'The picture did not go.'
  } finally {
    timer.done()
  }
}

/**
 * One picture of this room by its id: fetched from this page's room server only, checked again, and returned as a
 * blob: URL this page made (the caller revokes it). Null for anything else.
 */
export async function loadCollabImage(id: string, signal?: AbortSignal): Promise<string | null> {
  if (typeof id !== 'string' || !COLLAB_IMAGE_ID.test(id) || !access) return null
  const target = access
  const timer = withTimeout()
  const onAbort = () => timer.done()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const res = await fetch(`${target.base}/${id}`, {
      headers: { 'x-collab-seat': target.seat },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: signal ? anySignal(signal, timer.signal) : timer.signal,
    })
    if (!res.ok || (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() !== 'image/jpeg') return null
    const bytes = await readCapped(res, COLLAB_IMAGE_LIMITS.maxFileBytes)
    if (!bytes || signal?.aborted) return null
    const check = cleanCollabJpeg(bytes)
    if (!check.ok) return null
    return URL.createObjectURL(new Blob([check.bytes as BlobPart], { type: 'image/jpeg' }))
  } catch {
    return null
  } finally {
    timer.done()
    signal?.removeEventListener('abort', onAbort)
  }
}

function anySignal(a: AbortSignal, b: AbortSignal): AbortSignal {
  const controller = new AbortController()
  const stop = () => controller.abort()
  if (a.aborted || b.aborted) stop()
  a.addEventListener('abort', stop, { once: true })
  b.addEventListener('abort', stop, { once: true })
  return controller.signal
}
