// What a room did, minute by minute: counts only, nothing personal (Anorak, 29 Nov, mission demo-first-minute: on the
// first real room, Hacker could not see whether anyone moved or cast a free bolt). One JSON line per room-minute:
//   {"t":"2026-11-29T18:01:00Z","world":"copy-3","room":1,"players":14,"peak":15,"movers":9,
//    "casts":{"firebolt":12,"machine-gun":40},"added":3,"removed":1}
// Written to <OASIS_ROOM_STATS_DIR>/room-<UTC day>.jsonl when the doorman gives that folder, else logged as one
// '[roomstats] {...}' line. No session ids, names or addresses; a world is named only when it is a commons copy
// ("copy-<n>"), any other world is "other". A minute in which nobody was here writes nothing.

import fs from 'node:fs'
import path from 'node:path'

/** Moved more than this from where they were at the minute's start (or where they joined): a mover. */
export const MOVER_METRES = 2

export interface RoomMinuteLine {
  t: string
  world: string
  room: number
  players: number
  peak: number
  movers: number
  casts: Record<string, number>
  added: number
  removed: number
}

type Pos = { x: number; z: number }

export class RoomMinuteStats {
  private starts = new Map<string, Pos>()
  private moved = new Set<string>()
  private casts: Record<string, number> = {}
  private added = 0
  private removed = 0
  private peak = 0

  /** Someone is here at this place (on join, and for everyone at the minute's start). */
  seen(sessionId: string, pos: Pos): void {
    if (!this.starts.has(sessionId)) this.starts.set(sessionId, { x: pos.x, z: pos.z })
  }

  /** Where they are now (each input); far enough from their start, they count as a mover this minute. */
  at(sessionId: string, pos: Pos): void {
    const start = this.starts.get(sessionId)
    if (!start) { this.seen(sessionId, pos); return }
    if (!this.moved.has(sessionId) && Math.hypot(pos.x - start.x, pos.z - start.z) > MOVER_METRES) this.moved.add(sessionId)
  }

  players(count: number): void {
    if (count > this.peak) this.peak = count
  }

  cast(kind: string): void {
    const key = /^[a-z][a-z0-9-]{0,31}$/.test(kind) ? kind : 'other'
    this.casts[key] = (this.casts[key] || 0) + 1
  }

  /** A world change that was accepted: an add or a remove of something in the world counts. */
  change(kind: string): void {
    if (/\.add$|^stroke\.end$|_added$/.test(kind)) this.added += 1
    else if (/\.remove$|_removed$/.test(kind)) this.removed += 1
  }

  /** The minute's line (null when nobody was here all minute), and a fresh minute starting from where everyone is. */
  flush(
    minuteStart: Date,
    world: string,
    room: number,
    present: Array<{ sessionId: string; x: number; z: number }>,
  ): RoomMinuteLine | null {
    const peak = Math.max(this.peak, present.length)
    const line: RoomMinuteLine | null = peak === 0 ? null : {
      t: minuteStart.toISOString().replace(/\.\d{3}Z$/, 'Z'),
      world,
      room,
      players: present.length,
      peak,
      movers: this.moved.size,
      casts: this.casts,
      added: this.added,
      removed: this.removed,
    }
    this.starts = new Map(present.map(p => [p.sessionId, { x: p.x, z: p.z }]))
    this.moved = new Set()
    this.casts = {}
    this.added = 0
    this.removed = 0
    this.peak = present.length
    return line
  }
}

/** "copy-3" for a commons copy, else "other" (a visitor's own world is nobody else's business). */
export function statsWorldName(copyNumber: number): string {
  return copyNumber > 0 ? `copy-${copyNumber}` : 'other'
}

/** The start of the minute this moment is in. */
export function minuteStartOf(now: number): Date {
  return new Date(Math.floor(now / 60_000) * 60_000)
}

let madeDir = ''

/** Append the line to <dir>/room-<UTC day>.jsonl, or log it when no folder is given. Never throws. */
export function writeRoomMinute(line: RoomMinuteLine, dir = process.env.OASIS_ROOM_STATS_DIR || ''): void {
  const json = JSON.stringify(line)
  if (!dir) {
    console.log(`[roomstats] ${json}`)
    return
  }
  try {
    if (madeDir !== dir) { fs.mkdirSync(dir, { recursive: true }); madeDir = dir }
    fs.appendFile(path.join(dir, `room-${line.t.slice(0, 10)}.jsonl`), `${json}\n`, () => {})
  } catch {
    console.log(`[roomstats] ${json}`)
  }
}
