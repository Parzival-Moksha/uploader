/**
 * Collab 8B: a pasted picture (a JPEG the page re-encoded) relayed to the people in its room (Hacker's spec, 19 Dec:
 * docs/research/2026-12-19_collab-4b-8b-security-spec.md, section 8B "JPEG paste", and his answers of 19 Dec on the
 * numbers the spec left open). Every number here is his; a change needs his yes.
 *
 * The check of the file itself (cleanCollabJpeg) is in collab-jpeg.ts, which the page imports too.
 * CollabImageStore keeps the cleaned files in memory only (never on disk, never in a snapshot, never for an agent),
 * per room in a 32 MiB ring (that room's oldest go first), 128 MiB across the server (full: refused, no other room
 * loses one), 2 h at most, with the per-seat and per-address limits.
 */
import { createHash, randomBytes } from 'node:crypto'

import { COLLAB_IMAGE_LIMITS, cleanCollabJpeg, type CollabJpegCheck } from './collab-jpeg.js'

export { COLLAB_IMAGE_LIMITS, cleanCollabJpeg, type CollabJpegCheck } from './collab-jpeg.js'

/** `key`: the hash of the key that pasted it in an Online World. It stays in here: no page is ever sent it. */
interface StoredImage { id: string; room: object; sid: string; key: string | null; fromHost: boolean; bytes: Uint8Array; width: number; height: number; at: number }

export type ImagePutResult =
  | { status: 200; id: string; width: number; height: number; dropped: string[] }
  | { status: 413 | 422; error: string }

/** The first 8 hex of the SHA-256, or '?' when the bytes cannot be hashed (a log line never throws). */
function shortHash(bytes: Uint8Array): string {
  try { return createHash('sha256').update(bytes).digest('hex').slice(0, 8) } catch { return '?' }
}

/** The pictures of every room, in memory, oldest first. A room is the hub's room object, a seat its sid. */
export class CollabImageStore {
  private readonly byId = new Map<string, StoredImage>() // insertion order = age
  private readonly seatUploads = new Map<string, number[]>()
  private readonly ipUploads = new Map<string, number[]>()
  private readonly ipDownloads = new Map<string, number[]>()
  private total = 0

  constructor(private readonly now: () => number = Date.now, readonly limits = COLLAB_IMAGE_LIMITS) {}

  get bytes(): number { return this.total }
  get count(): number { return this.byId.size }

  private recent(map: Map<string, number[]>, key: string, windowMs: number): number[] {
    const now = this.now()
    const kept = (map.get(key) || []).filter(t => now - t < windowMs)
    if (kept.length) map.set(key, kept)
    else map.delete(key)
    return kept
  }

  /** May this seat upload now (1 every 10 s, 20 an hour; 60 an hour its address)? Asked before the body is read;
   *  counts the attempt. The address's count outlives the seat (a rejoin is a new seat, not a new hour). */
  beginUpload(sid: string, ip: string): boolean {
    const hour = this.recent(this.seatUploads, sid, 60 * 60 * 1000)
    const fromIp = this.recent(this.ipUploads, ip, 60 * 60 * 1000)
    const now = this.now()
    if (hour.length >= this.limits.seatPerHour || fromIp.length >= this.limits.ipPerHour) return false
    if (hour.length && now - hour[hour.length - 1] < this.limits.seatGapMs) return false
    this.seatUploads.set(sid, [...hour, now])
    this.ipUploads.set(ip, [...fromIp, now])
    return true
  }

  /** Cleans the file and keeps it in its room's ring. dropped: that room's oldest, gone to make room. */
  put(room: object, sid: string, fromHost: boolean, upload: Uint8Array, key: string | null = null): ImagePutResult {
    if (upload.length > this.limits.maxFileBytes) return { status: 413, error: 'Over 512 KiB.' }
    // The cleaner is parsing code fed by strangers: a throw in it is a refusal, never a dead room server.
    let check: CollabJpegCheck
    try {
      check = cleanCollabJpeg(upload, this.limits)
    } catch {
      console.log(`[collab] image refused ${Number(upload.length) || 0} ${shortHash(upload)} (the check threw)`)
      return { status: 422, error: 'Not a picture this room takes.' }
    }
    if (!check.ok) return { status: 422, error: `Not a picture this room takes (${check.why})` }
    const size = check.bytes.length
    // The room's oldest that must go for this one to fit its ring; the server cap counts what is left after them.
    const inRoom = [...this.byId.values()].filter(i => i.room === room)
    let roomBytes = inRoom.reduce((sum, i) => sum + i.bytes.length, 0)
    const evict: StoredImage[] = []
    for (const old of inRoom) {
      if (roomBytes + size <= this.limits.roomRingBytes) break
      evict.push(old)
      roomBytes -= old.bytes.length
    }
    const freed = evict.reduce((sum, i) => sum + i.bytes.length, 0)
    if (this.total - freed + size > this.limits.serverBytes) return { status: 413, error: 'The server is full of pictures.' }
    for (const old of evict) this.delete(old.id)
    const id = randomBytes(16).toString('base64url')
    this.byId.set(id, { id, room, sid, key, fromHost, bytes: check.bytes, width: check.width, height: check.height, at: this.now() })
    this.total += size
    return { status: 200, id, width: check.width, height: check.height, dropped: evict.map(i => i.id) }
  }

  /** The address may download now (120 a minute)? Counts the attempt. */
  mayDownload(ip: string): boolean {
    const kept = this.recent(this.ipDownloads, ip, 60_000)
    if (kept.length >= this.limits.ipDownloadsPerMinute) return false
    this.ipDownloads.set(ip, [...kept, this.now()])
    return true
  }

  get(id: string): { room: object; sid: string; fromHost: boolean; bytes: Uint8Array } | null {
    const i = this.byId.get(id)
    if (!i) return null
    if (this.now() - i.at >= this.limits.keepMs) { this.delete(id); return null }
    return { room: i.room, sid: i.sid, fromHost: i.fromHost, bytes: i.bytes }
  }

  delete(id: string): void {
    const i = this.byId.get(id)
    if (!i) return
    this.byId.delete(id)
    this.total -= i.bytes.length
  }

  /** A kick in an Online World: every picture of that key in the room, whatever became of the seat that pasted it. */
  dropKeyImages(key: string, room: object): string[] {
    const ids = [...this.byId.values()].filter(i => i.key === key && i.room === room).map(i => i.id)
    for (const id of ids) this.delete(id)
    return ids
  }

  /** A kick: every picture that seat pasted goes (Hacker, 19 Dec). Returns their ids so the room's pages drop them. */
  dropSeatImages(sid: string, room?: object): string[] {
    const ids = [...this.byId.values()].filter(i => i.sid === sid && (!room || i.room === room)).map(i => i.id)
    for (const id of ids) this.delete(id)
    return ids
  }

  /** The seat left (a plain leave keeps its pictures): only its upload count goes (a sid is never reused). */
  forgetSeat(sid: string): void { this.seatUploads.delete(sid) }

  /** The room ended: every picture in it goes. */
  dropRoom(room: object): void {
    for (const i of [...this.byId.values()]) if (i.room === room) { this.delete(i.id); this.seatUploads.delete(i.sid) }
  }

  /** Past 2 h: gone. */
  sweep(): void {
    const now = this.now()
    for (const i of [...this.byId.values()]) if (now - i.at >= this.limits.keepMs) this.delete(i.id)
    for (const [key] of this.seatUploads) this.recent(this.seatUploads, key, 60 * 60 * 1000)
    for (const [key] of this.ipUploads) this.recent(this.ipUploads, key, 60 * 60 * 1000)
    for (const [key] of this.ipDownloads) this.recent(this.ipDownloads, key, 60_000)
  }

  clear(): void {
    this.byId.clear(); this.seatUploads.clear(); this.ipUploads.clear(); this.ipDownloads.clear(); this.total = 0
  }
}
