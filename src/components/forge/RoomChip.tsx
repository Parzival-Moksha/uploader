'use client'
// ░▒▓ ROOM CHIP — which room of this world you are in, and a way to the others ▓▒░
// The owner, 28 Nov, thinking of a hall of people on the deployed Oasis: two friends land in different rooms of the
// commons and never meet. The chip says "Room 2 of 5 · 14 here"; a tap lists the world's rooms with their head counts,
// and "Move here" joins one with space (your body and place stay). A room's number is short enough to say out loud:
// "come to room 3". Shown only while connected to a room server (the deployed Oasis, a party); placement on a phone:
// top-right below the camera hints, 44 px (Hipster).
// Not on a phone (touch screen or under 700 px): the owner, 13 Dec, on the demo: it sat there by default, got in the selection bar's
// way, could not be tapped and jumped a frame on object taps; the World button is where worlds live. Desktop keeps it.
// On the deployed Oasis's commons copies (the owner, 28 Nov: copies of the commons, each its own objects; a copy holds
// one room) the chip lists the copies instead: "Oasis 3 · 14 here", and a move goes to that copy (a world change).

import { useCallback, useEffect, useRef, useState } from 'react'
import { KitChip } from '@/components/ui-kit'
import { useIsHostedOasis } from '@/lib/oasis-mode-client'
import { roomHttpBase } from '@/lib/multiplayer-room-client'
import { copyChipLabel, fetchCopies, roomChipLabel, useRoomChip, type CommonsCopyInfo, type WorldRoomInfo } from '@/lib/room-chip'

const REFRESH_MS = 15_000

export function RoomChip() {
  // On the hosted demo, welcome worlds and head counts live inside the single World menu — no top-middle chip.
  const hosted = useIsHostedOasis()
  const worldId = useRoomChip(s => s.worldId)
  const roomId = useRoomChip(s => s.roomId)
  const sessionId = useRoomChip(s => s.sessionId)
  const requestMove = useRoomChip(s => s.requestMove)
  const [rooms, setRooms] = useState<WorldRoomInfo[]>([])
  // The commons copies, when this world is one of them (null: not asked yet, or this is no copy).
  const [copies, setCopies] = useState<CommonsCopyInfo[] | null>(null)
  // The world found to be no copy (the copy list answered without it, or not at all): asked once per world, not every 15 s.
  const notCopyRef = useRef<string | null>(null)
  const [open, setOpen] = useState(false)

  const refresh = useCallback(async () => {
    if (hosted || !worldId) return
    if (notCopyRef.current !== worldId) {
      const list = await fetchCopies()
      if (list && list.some(copy => copy.worldId === worldId)) { setCopies(list); return }
      notCopyRef.current = worldId
      setCopies(null)
    }
    const base = roomHttpBase()
    if (!base || !worldId || !sessionId) return
    try {
      // The room server answers only for a world this page's live session is in.
      const res = await fetch(`${base}/world-rooms?worldId=${encodeURIComponent(worldId)}&sessionId=${encodeURIComponent(sessionId)}`, { cache: 'no-store' })
      if (!res.ok) return
      const data = await res.json() as { rooms?: WorldRoomInfo[] }
      if (Array.isArray(data.rooms)) setRooms(data.rooms)
    } catch { /* keep the last list */ }
  }, [worldId, sessionId])

  useEffect(() => {
    if (hosted || !worldId || !roomId) { setRooms([]); setCopies(null); setOpen(false); return }
    void refresh()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [hosted, worldId, roomId, refresh])

  if (hosted) return null

  const label = copies ? copyChipLabel(copies, worldId) : roomChipLabel(rooms, roomId)
  if (!roomId || !label) return null

  return (
    <div
      data-room-chip
      // Desktop: top centre (the top right holds the key hints). Phone: top right under the hints' place, never over the
      // rail or the vitals, 44 px (Hipster, 28 Nov).
      className="pointer-events-auto fixed left-1/2 top-3 z-[var(--z-hud,40)] flex -translate-x-1/2 flex-col items-center gap-1 max-[700px]:hidden [@media(pointer:coarse)]:hidden"
    >
      <KitChip pressed={open} onClick={() => { setOpen(o => !o); if (!open) void refresh() }} style={{ minHeight: 44 }} title={copies ? 'The copies of the Oasis' : 'The rooms of this world'}>
        {label}
      </KitChip>
      {open && copies && (
        <div className="flex max-h-[60vh] flex-col items-end gap-1 overflow-y-auto" role="listbox" aria-label="Copies of the Oasis">
          {copies.map(copy => {
            const mine = copy.worldId === worldId
            const full = copy.here >= copy.seats
            return (
              <KitChip
                key={copy.worldId}
                role="option"
                aria-selected={mine}
                pressed={mine}
                disabled={mine || full}
                style={{ minHeight: 44 }}
                onClick={() => { setOpen(false); window.location.assign(`/w/${encodeURIComponent(copy.worldId)}`) }}
                title={mine ? 'You are here' : full ? 'This one is full' : `Go to Oasis ${copy.n}`}
              >
                Oasis {copy.n} · {copy.here}/{copy.seats}{mine ? ' · you' : full ? ' · full' : ' · go here'}
              </KitChip>
            )
          })}
        </div>
      )}
      {open && !copies && (
        <div className="flex flex-col items-end gap-1" role="listbox" aria-label="Rooms of this world">
          {rooms.map(room => {
            const mine = room.roomId === roomId
            const full = room.here >= room.seats
            return (
              <KitChip
                key={room.roomId}
                role="option"
                aria-selected={mine}
                pressed={mine}
                disabled={mine || full}
                style={{ minHeight: 44 }}
                onClick={() => { requestMove(room.roomId); setOpen(false) }}
                title={mine ? 'You are here' : full ? 'This room is full' : `Move to room ${room.number}`}
              >
                Room {room.number} · {room.here}/{room.seats}{mine ? ' · you' : full ? ' · full' : ' · move here'}
              </KitChip>
            )
          })}
        </div>
      )}
    </div>
  )
}
