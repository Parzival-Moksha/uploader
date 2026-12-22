/**
 * Collab 4B: a seat's own avatar (a GLB) relayed to the room it is in (Hacker's spec, 19 Dec:
 * docs/research/2026-12-19_collab-4b-8b-security-spec.md, section 4B). Every number here is his; a change needs his yes.
 *
 * stripCollabGlb (collab-glb.ts, shared with the page) runs the spec's seven checks in order, stops at the first that fails,
 * and keeps only the stripped file (no extras, no maker's meta, clean names, no image metadata; Hacker's read of 4B).
 * It decodes nothing (no mesh, no image): it reads the GLB's header, its two chunks, the JSON and the images' chunks.
 * CollabAvatarStore holds the files in memory only, tied to a room and a seat, with the spec's size caps, its rate
 * limits and its 2 h ceiling. Nothing here touches the disk, a world, a save or an agent.
 */
import { createHash, randomBytes } from 'node:crypto'

import { COLLAB_AVATAR_LIMITS, stripCollabGlb } from './collab-glb.js'

export { COLLAB_AVATAR_LIMITS, extensionAllowed, jsonDepth, stripCollabGlb, validateCollabGlb, type CollabGlbCheck } from './collab-glb.js'

/** The first 8 hex characters of the file's SHA-256: what a log may carry of it. */
export function shortHash(bytes: Uint8Array): string {
  // A log line never throws, whatever the bytes turned out to be.
  try { return createHash('sha256').update(bytes).digest('hex').slice(0, 8) } catch { return '?' }
}

interface StoredAvatar { id: string; room: object; sid: string; bytes: Uint8Array; at: number }

export type AvatarPutResult =
  | { status: 200; id: string; replaced: string | null }
  | { status: 413 | 422; error: string }

/**
 * The avatars of every room, in memory. A room is named by a stable key (the hub's room object, not its id, which a
 * rotation changes), a seat by its sid.
 */
export class CollabAvatarStore {
  private readonly byId = new Map<string, StoredAvatar>()
  private readonly bySeat = new Map<string, string>() // sid -> id
  private readonly seatUploads = new Map<string, { count: number; at: number }>() // sid -> uploads in this room
  private readonly ipUploads = new Map<string, number[]>()
  private readonly ipDownloads = new Map<string, number[]>()
  private total = 0

  constructor(private readonly now: () => number = Date.now, readonly limits = COLLAB_AVATAR_LIMITS) {}

  get bytes(): number { return this.total }
  get count(): number { return this.byId.size }

  private roomBytes(room: object): number {
    let sum = 0
    for (const a of this.byId.values()) if (a.room === room) sum += a.bytes.length
    return sum
  }

  private recent(map: Map<string, number[]>, key: string, windowMs: number): number[] {
    const now = this.now()
    const kept = (map.get(key) || []).filter(t => now - t < windowMs)
    if (kept.length) map.set(key, kept)
    else map.delete(key)
    return kept
  }

  /**
   * May this seat (and its address) upload now? Asked before the body is read, and it counts the attempt whatever
   * comes of it (too big, invalid, the seat gone): a seat cannot probe the validator faster than the limits, and a
   * second upload from one seat while the first is still coming in is refused by the 60 s gap.
   */
  beginUpload(sid: string, ip: string): boolean {
    const now = this.now()
    const seat = this.seatUploads.get(sid)
    if (seat && (seat.count >= this.limits.seatMaxUploads || now - seat.at < this.limits.seatGapMs)) return false
    const fromIp = this.recent(this.ipUploads, ip, 60 * 60 * 1000)
    if (fromIp.length >= this.limits.ipUploadsPerHour) return false
    this.seatUploads.set(sid, { count: (seat?.count || 0) + 1, at: now })
    this.ipUploads.set(ip, [...fromIp, now])
    return true
  }

  /** Checks the file and the caps and keeps the stripped file as that seat's avatar (it replaces the seat's last one). */
  put(room: object, sid: string, upload: Uint8Array): AvatarPutResult {
    const now = this.now()
    if (upload.length > this.limits.maxFileBytes) return { status: 413, error: 'Over 16 MiB.' }
    // The strip is parsing code fed by strangers: a throw in it is a refusal, never a dead room server (Hacker, read of 05f11def).
    let check: ReturnType<typeof stripCollabGlb>
    try {
      check = stripCollabGlb(upload, this.limits)
    } catch {
      console.log(`[collab] avatar refused ${upload.length} ${shortHash(upload)} (the strip threw)`)
      return { status: 422, error: 'Not an avatar this room takes.' }
    }
    if (!check.ok) return { status: 422, error: `Not an avatar this room takes (check ${check.step}).` }
    const bytes = check.bytes // a new array: nothing outside keeps a handle on what is stored
    const old = this.bySeat.get(sid)
    const oldBytes = old ? this.byId.get(old)?.bytes.length || 0 : 0
    if (this.roomBytes(room) - oldBytes + bytes.length > this.limits.maxRoomBytes) return { status: 413, error: 'The room is full of avatars.' }
    if (this.total - oldBytes + bytes.length > this.limits.maxServerBytes) return { status: 413, error: 'The server is full of avatars.' }
    if (old) this.delete(old)
    const id = randomBytes(16).toString('base64url')
    this.byId.set(id, { id, room, sid, bytes, at: now })
    this.bySeat.set(sid, id)
    this.total += bytes.length
    return { status: 200, id, replaced: old || null }
  }

  /** The address may download now (30 a minute)? Counts the attempt. */
  mayDownload(ip: string): boolean {
    const kept = this.recent(this.ipDownloads, ip, 60_000)
    if (kept.length >= this.limits.ipDownloadsPerMinute) return false
    this.ipDownloads.set(ip, [...kept, this.now()])
    return true
  }

  get(id: string): { room: object; sid: string; bytes: Uint8Array } | null {
    const a = this.byId.get(id)
    if (!a) return null
    if (this.now() - a.at >= this.limits.keepMs) { this.delete(id); return null }
    return { room: a.room, sid: a.sid, bytes: a.bytes }
  }

  idOfSeat(sid: string): string | null { return this.bySeat.get(sid) || null }

  delete(id: string): void {
    const a = this.byId.get(id)
    if (!a) return
    this.byId.delete(id)
    if (this.bySeat.get(a.sid) === id) this.bySeat.delete(a.sid)
    this.total -= a.bytes.length
  }

  /** The seat left: its avatar goes, and its upload count with it (a seat id is never reused). keepCount: the seat
   *  is still here and only chose another body (its uploads so far still count). */
  dropSeat(sid: string, keepCount = false): string | null {
    const id = this.bySeat.get(sid) || null
    if (id) this.delete(id)
    if (!keepCount) this.seatUploads.delete(sid)
    return id
  }

  /** The room ended: every avatar in it goes. */
  dropRoom(room: object): void {
    for (const a of [...this.byId.values()]) if (a.room === room) { this.delete(a.id); this.seatUploads.delete(a.sid) }
  }

  /** Past 2 h: gone. Returns the seats whose avatar went, so the room can stop naming them. */
  sweep(): string[] {
    const now = this.now()
    const gone: string[] = []
    for (const a of [...this.byId.values()]) if (now - a.at >= this.limits.keepMs) { gone.push(a.sid); this.delete(a.id) }
    for (const [key] of this.ipUploads) this.recent(this.ipUploads, key, 60 * 60 * 1000)
    for (const [key] of this.ipDownloads) this.recent(this.ipDownloads, key, 60_000)
    return gone
  }

  clear(): void {
    this.byId.clear(); this.bySeat.clear(); this.seatUploads.clear(); this.ipUploads.clear(); this.ipDownloads.clear(); this.total = 0
  }
}
