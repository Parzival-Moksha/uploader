'use client'
// The room you are in, and the move to another room of the same world (the owner, 28 Nov: two friends who landed in
// different rooms of the commons must be able to meet). MultiplayerPresenceLayer publishes its room here; RoomChip
// shows "Room 2 of 5 · 14 here" and its list; a move remembers the chosen room (the join tries a remembered room
// first, joinSameRoomFirst) and asks the presence layer to rejoin. Your body and your place stay: they live on the page.

import { create } from 'zustand'
import { rememberRoom } from './multiplayer-room-client'

export interface WorldRoomInfo {
  roomId: string
  number: number
  here: number
  seats: number
}

interface RoomChipState {
  worldId: string | null
  roomId: string | null
  /** This page's live session in that room (the room list answers only for a world its session is in). */
  sessionId: string | null
  /** Bumped by a move: the presence layer rejoins when it changes. */
  moveTick: number
  setRoom(worldId: string | null, roomId: string | null, sessionId?: string | null): void
  /** Join this room of the current world (it must have a free seat; if not, the join lands in any room). */
  requestMove(roomId: string): void
}

export const useRoomChip = create<RoomChipState>((set, get) => ({
  worldId: null,
  roomId: null,
  sessionId: null,
  moveTick: 0,
  setRoom: (worldId, roomId, sessionId = null) => set({ worldId, roomId, sessionId }),
  requestMove: roomId => {
    const { worldId, roomId: current } = get()
    if (!worldId || roomId === current) return
    rememberRoom(worldId, { roomId })
    set(state => ({ moveTick: state.moveTick + 1 }))
  },
}))

// ─═̷─ The commons copies (the owner, 28 Nov: a hall gets copies of the commons, each with its own objects, not rooms
// of one world). The deployed Oasis's doorman lists them at /api/demo/copies; elsewhere that answers 404 and the chip
// stays a room chip. A copy holds one room, so inside a copy the chip lists the copies, and a move is a world change.

export interface CommonsCopyInfo {
  n: number
  worldId: string
  here: number
  seats: number
}

export const COPIES_URL = '/api/demo/copies'
const COPY_SEATS_DEFAULT = 16
/** The room server refuses a join that would open a second room of a copy (commons-copies.ts). */
export const COPY_FULL = 'copyFull'
const COPY_FULL_CODE = 4409

/** The doorman's list, made safe: plain ids, numbers, by copy number. Seats default to 16 when it does not say. */
export function parseCopies(raw: unknown): CommonsCopyInfo[] {
  const list = Array.isArray(raw) ? raw : Array.isArray((raw as { copies?: unknown })?.copies) ? (raw as { copies: unknown[] }).copies : []
  const copies: CommonsCopyInfo[] = []
  for (const item of list) {
    const c = item as Partial<CommonsCopyInfo>
    if (typeof c?.worldId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(c.worldId)) continue
    const n = Math.floor(Number(c.n))
    if (!Number.isFinite(n) || n < 1) continue
    const seats = Math.floor(Number(c.seats))
    copies.push({ n, worldId: c.worldId, here: Math.max(0, Math.floor(Number(c.here)) || 0), seats: Number.isFinite(seats) && seats > 0 ? seats : COPY_SEATS_DEFAULT })
  }
  return copies.sort((a, b) => a.n - b.n)
}

/** "Oasis 3 · 14 here", or null when this world is not one of the copies. */
export function copyChipLabel(copies: CommonsCopyInfo[], worldId: string | null): string | null {
  const mine = copies.find(copy => copy.worldId === worldId)
  return mine ? `Oasis ${mine.n} · ${mine.here} here` : null
}

/** The first copy with a free seat, never the one that just refused us. */
export function copyWithSeat(copies: CommonsCopyInfo[], notWorldId: string | null): CommonsCopyInfo | null {
  return copies.find(copy => copy.worldId !== notWorldId && copy.here < copy.seats) ?? null
}

export function isCopyFullError(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null
  return Boolean(e && (e.code === COPY_FULL_CODE || (typeof e.message === 'string' && e.message.includes(COPY_FULL))))
}

export async function fetchCopies(fetcher: typeof fetch = fetch): Promise<CommonsCopyInfo[] | null> {
  try {
    const res = await fetcher(COPIES_URL, { cache: 'no-store' })
    if (!res.ok) return null
    return parseCopies(await res.json())
  } catch {
    return null
  }
}

const HOP_KEY = 'oasis-copy-hops'
const HOP_WINDOW_MS = 60_000
const HOP_MAX = 3

/** Hops from full copies this last minute (a guard: stale head counts must never bounce a page around forever). */
export function takeCopyHop(storage: Pick<Storage, 'getItem' | 'setItem'> | null, now = Date.now()): boolean {
  if (!storage) return false
  let hops: number[] = []
  try { hops = (JSON.parse(storage.getItem(HOP_KEY) || '[]') as number[]).filter(t => typeof t === 'number' && now - t < HOP_WINDOW_MS) } catch { hops = [] }
  if (hops.length >= HOP_MAX) return false
  hops.push(now)
  try { storage.setItem(HOP_KEY, JSON.stringify(hops)) } catch { return false }
  return true
}

/**
 * This copy is full (its one room is, and no seat was held for us). Go to the first copy with a seat; when none has
 * one, or the page has hopped three times this minute, stay: the caller says so, and the room keeps retrying, so a
 * seat that frees here lets us in. Returns where it went, or null.
 */
export async function hopFromFullCopy(
  worldId: string,
  deps: { fetcher?: typeof fetch; storage?: Pick<Storage, 'getItem' | 'setItem'> | null; go?: (path: string) => void } = {},
): Promise<string | null> {
  const copies = await fetchCopies(deps.fetcher)
  const next = copies ? copyWithSeat(copies, worldId) : null
  if (!next) return null
  const storage = deps.storage !== undefined ? deps.storage : (typeof window !== 'undefined' ? window.sessionStorage : null)
  if (!takeCopyHop(storage)) return null
  const path = `/w/${encodeURIComponent(next.worldId)}`
  ;(deps.go ?? (p => window.location.assign(p)))(path)
  return next.worldId
}

/** "Room 2 of 5 · 14 here" (or "Room 1 · 3 here" when it is the world's only room). */
export function roomChipLabel(rooms: WorldRoomInfo[], roomId: string | null): string | null {
  const mine = rooms.find(room => room.roomId === roomId)
  if (!mine) return null
  return `Room ${mine.number}${rooms.length > 1 ? ` of ${rooms.length}` : ''} · ${mine.here} here`
}
