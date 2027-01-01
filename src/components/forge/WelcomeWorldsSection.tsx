'use client'

import { useState } from 'react'
import { KitCard, KitChip } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'
import type { WorldMeta } from '@/lib/forge/world-persistence'
import type { CommonsCopyInfo, WorldRoomInfo } from '@/lib/room-chip'
import { WELCOME_HUB_WORLD_ID, portalDisplayLabel, resolvePortalGateAction, type PortalGate } from '@/lib/portal-gates'

/** Primary welcome world id on the hosted demo (Oasis 1). */
export const COMMONS_WORLD_ID = 'world-demo-commons'

const COLLAPSED_COPY_LIMIT = 4
const DEMO_DOOR_GATE_PREFIX = 'portal-demo-'
const DEMO_WORLD_PREFIX = 'world-demo-'
const DEMO_PREVIEW_WORLD_ID = 'world-demo-first-minute'
const FIRST_WORLD_DOORS_STORAGE_KEY = 'oasis:first-world-doors:v1'
const DEFAULT_DOOR_ICON = '🌍'

export function isWelcomeCopyId(worldId: string | null | undefined, copies?: readonly CommonsCopyInfo[] | null): boolean {
  if (!worldId) return false
  if (copies && copies.some(copy => copy.worldId === worldId)) return true
  return worldId === COMMONS_WORLD_ID || /^world-demo-commons-\d+$/.test(worldId)
}

export function demoDoorThumbnailUrl(worldId: string): string {
  return `/thumbs/worlds/${worldId}.webp`
}

/**
 * Only seeded demo worlds behind the first world's doors may be surfaced in the World menu.
 * Visitor-created worlds (`world-<timestamp>-...`), welcome copies, and the internal preview world are excluded
 * so no private or other visitors' unlisted worlds can ever appear.
 */
export function isDemoDoorTargetId(worldId: string | null | undefined, copies?: readonly CommonsCopyInfo[] | null): boolean {
  if (!worldId || !worldId.startsWith(DEMO_WORLD_PREFIX)) return false
  if (worldId === DEMO_PREVIEW_WORLD_ID) return false
  return !isWelcomeCopyId(worldId, copies)
}

/**
 * Derive browseable world cards directly from the first world's seeded doors (`portalGates`) without hardcoding
 * a second world list or asking the server for unlisted worlds.
 */
export function doorWorldsFromGates(
  gates: readonly PortalGate[],
  sourceWorldId: string | null | undefined,
  copies?: readonly CommonsCopyInfo[] | null,
): WorldMeta[] {
  if (!isWelcomeCopyId(sourceWorldId, copies)) return []
  const seen = new Set<string>()
  const worlds: WorldMeta[] = []
  for (const gate of gates) {
    if (!gate || gate.hidden || gate.inert) continue
    if (!gate.id || !gate.id.startsWith(DEMO_DOOR_GATE_PREFIX)) continue
    const action = resolvePortalGateAction(gate)
    if (action.type !== 'load_world' || !action.worldId) continue
    const targetId = action.worldId
    if (seen.has(targetId) || !isDemoDoorTargetId(targetId, copies)) continue
    seen.add(targetId)
    const rawName = portalDisplayLabel(gate, undefined).trim()
    const name = (rawName || action.worldName || gate.targetWorldName || gate.label || targetId).trim().slice(0, 120)
    worlds.push({
      id: targetId,
      name,
      icon: DEFAULT_DOOR_ICON,
      thumbnailUrl: demoDoorThumbnailUrl(targetId),
      visibility: 'unlisted',
      createdAt: '',
      lastSavedAt: '',
    })
  }
  return worlds
}

/**
 * Put the first world's door worlds first in the browse list (keeping server metadata when present, never
 * duplicating), and when the visitor is currently standing in one of them, pin it to the very top so the
 * `Here` mark is visible at once without scrolling. Visitors' worlds follow right below.
 */
export function mergeDoorWorlds(
  worlds: readonly WorldMeta[],
  doorWorlds: readonly WorldMeta[],
  currentWorldId?: string | null,
): WorldMeta[] {
  if (doorWorlds.length === 0) return [...worlds]
  const serverById = new Map(worlds.map(world => [world.id, world]))
  const doorIds = new Set<string>()
  const featured: WorldMeta[] = []
  for (const door of doorWorlds) {
    if (doorIds.has(door.id)) continue
    doorIds.add(door.id)
    featured.push(serverById.get(door.id) ?? door)
  }
  if (currentWorldId && doorIds.has(currentWorldId)) {
    const idx = featured.findIndex(world => world.id === currentWorldId)
    if (idx > 0) {
      const [here] = featured.splice(idx, 1)
      featured.unshift(here)
    }
  }
  const rest = worlds.filter(world => !doorIds.has(world.id))
  return [...featured, ...rest]
}

function getDoorStorage(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (storage !== undefined) return storage
  if (typeof window === 'undefined') return null
  try { return window.sessionStorage } catch { return null }
}

/** Read the first world's door worlds remembered in this browser tab, strictly re-validated as demo door targets. */
export function readRememberedDoorWorlds(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): WorldMeta[] {
  const store = getDoorStorage(storage)
  if (!store) return []
  try {
    const raw = store.getItem(FIRST_WORLD_DOORS_STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const result: WorldMeta[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue
      const id = typeof (item as { id?: unknown }).id === 'string' ? (item as { id: string }).id.trim() : ''
      const name = typeof (item as { name?: unknown }).name === 'string' ? (item as { name: string }).name.trim().slice(0, 120) : ''
      if (!id || !name || seen.has(id) || !isDemoDoorTargetId(id)) continue
      seen.add(id)
      result.push({
        id,
        name,
        icon: DEFAULT_DOOR_ICON,
        thumbnailUrl: demoDoorThumbnailUrl(id),
        visibility: 'unlisted',
        createdAt: '',
        lastSavedAt: '',
      })
    }
    return result
  } catch {
    return []
  }
}

/** Remember the first world's door worlds in this tab so they remain visible after stepping through a door. */
export function rememberDoorWorlds(
  worlds: readonly WorldMeta[],
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): void {
  const store = getDoorStorage(storage)
  if (!store || worlds.length === 0) return
  const payload = worlds
    .filter(world => isDemoDoorTargetId(world.id) && Boolean(world.name?.trim()))
    .map(world => ({ id: world.id, name: world.name.trim().slice(0, 120) }))
  if (payload.length === 0) return
  try {
    store.setItem(FIRST_WORLD_DOORS_STORAGE_KEY, JSON.stringify(payload))
  } catch { /* private mode or quota */ }
}

/**
 * Welcome copies to show in the World menu: always sorted by Oasis number so Home (Oasis 1) is first.
 * Collapsed shows Oasis 1..4 (so friends can always spot Home and "Oasis 3" at a glance) plus the
 * visitor's current copy and any copy that currently has people in it.
 */
export function visibleWelcomeCopies(
  copies: readonly CommonsCopyInfo[],
  currentWorldId: string | null,
  expanded: boolean,
): CommonsCopyInfo[] {
  const sorted = [...copies].sort((a, b) => a.n - b.n)
  if (expanded || sorted.length <= COLLAPSED_COPY_LIMIT) return sorted
  return sorted.filter(
    copy => copy.n <= COLLAPSED_COPY_LIMIT || copy.worldId === currentWorldId || copy.here > 0,
  )
}

/**
 * Keeps Home at the top of the World menu:
 * - When Welcome Worlds copies are shown above, remove duplicate copy rows from the browse grid below.
 * - Otherwise (non-demo hosted worlds), pin Home / Portal Zero to the top instead of leaving it last.
 */
export function orderPublicWorldsWithHomeFirst(
  worlds: readonly WorldMeta[],
  copies: readonly CommonsCopyInfo[] | null,
): WorldMeta[] {
  if (copies && copies.length > 0) {
    const copyIds = new Set(copies.map(copy => copy.worldId))
    return worlds.filter(world => !copyIds.has(world.id))
  }
  const home: WorldMeta[] = []
  const rest: WorldMeta[] = []
  for (const world of worlds) {
    if (world.id === COMMONS_WORLD_ID || world.id === WELCOME_HUB_WORLD_ID) home.push(world)
    else rest.push(world)
  }
  return [...home, ...rest]
}

export type PublicWorldFilterKey = 'sandbox' | 'mine' | 'public' | 'unlisted'

/**
 * Pick the default filter tab when the World menu opens:
 * - On the hosted demo, whenever the first world's door worlds (`extraPublicWorlds`) are present,
 *   open directly on `Public` so our four worlds with their pictures are the first thing a visitor
 *   sees regardless of how many Free for all worlds visitors have created.
 * - Otherwise, pick the first non-empty filter tab (Free for all -> Public -> Mine -> Unlisted),
 *   accounting for welcome copies deduplicated out of Free for all.
 */
export function pickNonEmptyWorldFilter(
  worlds: readonly WorldMeta[],
  viewerUserId: string,
  copies: readonly CommonsCopyInfo[] | null,
  extraPublicWorlds: readonly WorldMeta[] = [],
): PublicWorldFilterKey {
  if (extraPublicWorlds.length > 0) return 'public'
  const hasCopies = Boolean(copies && copies.length > 0)
  const hasSandbox = worlds.some(w => {
    if (w.id === WELCOME_HUB_WORLD_ID) return false
    if (hasCopies && isWelcomeCopyId(w.id, copies)) return false
    return w.visibility === 'public_edit' || w.visibility === 'ffa'
  })
  if (hasSandbox) return 'sandbox'
  const hasPublic = worlds.some(w => {
    if (w.id === WELCOME_HUB_WORLD_ID) return !hasCopies
    if (hasCopies && isWelcomeCopyId(w.id, copies)) return false
    return w.visibility === 'public'
  })
  if (hasPublic) return 'public'
  const hasMine = worlds.some(w =>
    w.id !== WELCOME_HUB_WORLD_ID && (w.ownedByViewer === true || w.userId === viewerUserId),
  )
  if (hasMine) return 'mine'
  const hasUnlisted = worlds.some(w =>
    w.visibility === 'unlisted' || w.visibility === 'only-with-link' || w.visibility === 'unlisted_edit',
  )
  if (hasUnlisted) return 'unlisted'
  return 'sandbox'
}

export function WelcomeWorldsSection({
  copies,
  currentWorldId,
  rooms,
  roomWorldId,
  currentRoomId,
  onVisitCopy,
  onMoveRoom,
  look,
}: {
  copies: readonly CommonsCopyInfo[] | null
  currentWorldId: string | null
  rooms: readonly WorldRoomInfo[]
  roomWorldId: string | null
  currentRoomId: string | null
  onVisitCopy: (copy: CommonsCopyInfo) => void
  onMoveRoom: (roomId: string) => void
  look: MenuStyleId
}) {
  const [expanded, setExpanded] = useState(false)

  const hasCopies = Boolean(copies && copies.length > 0)
  const activeCopy = hasCopies && currentWorldId ? copies!.find(copy => copy.worldId === currentWorldId) ?? null : null
  const shownCopies = hasCopies ? visibleWelcomeCopies(copies!, currentWorldId, expanded) : []
  const totalOnline = hasCopies ? copies!.reduce((sum, copy) => sum + copy.here, 0) : 0
  const canToggleMore = hasCopies && (expanded || shownCopies.length < copies!.length)

  // Only show extra rooms when this non-copy world genuinely has > 1 room (never show "Room 1" after a portal).
  const showRooms = !activeCopy && Boolean(currentWorldId) && roomWorldId === currentWorldId && rooms.length > 1

  if (!hasCopies && !showRooms) return null

  return (
    <div className="mb-3 space-y-2">
      {hasCopies && (
        <KitCard className="!p-2.5" data-world-welcome-copies="">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="kit-label !mb-0">Welcome Worlds</div>
              <div className="kit-hint !mt-0.5">
                {activeCopy
                  ? `You are in Oasis ${activeCopy.n} · ${totalOnline} ${totalOnline === 1 ? 'person' : 'people'} across welcome worlds`
                  : `Home is Oasis 1 · ${totalOnline} ${totalOnline === 1 ? 'person' : 'people'} online`}
              </div>
            </div>
            {canToggleMore && (
              <KitChip
                pressed={expanded}
                data-world-copies-toggle=""
                onClick={() => setExpanded(open => !open)}
              >
                {expanded ? 'Show fewer' : `All ${copies!.length} Oases`}
              </KitChip>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="listbox" aria-label="Welcome Worlds">
            {shownCopies.map(copy => {
              const mine = copy.worldId === currentWorldId
              const full = !mine && copy.here >= copy.seats
              const isHome = copy.n === 1
              return (
                <button
                  key={copy.worldId}
                  type="button"
                  role="option"
                  aria-selected={mine}
                  aria-current={mine ? 'location' : undefined}
                  disabled={mine || full}
                  data-kit-style={look}
                  data-welcome-copy={String(copy.n)}
                  onClick={() => onVisitCopy(copy)}
                  className="kit-card world-card !flex !flex-col !items-start !gap-0.5 !px-2.5 !py-2 !font-[inherit] text-left transition disabled:cursor-default disabled:opacity-65"
                  title={mine ? `You are in Oasis ${copy.n}` : full ? `Oasis ${copy.n} is full` : `Go to Oasis ${copy.n}`}
                >
                  <span className="flex w-full items-center justify-between gap-1">
                    <span className="kit-card-title !text-[13px] font-bold leading-tight">Oasis {copy.n}</span>
                    {mine ? (
                      <span className="world-here !static !bg-transparent !p-0 !text-[10px]">Here</span>
                    ) : isHome ? (
                      <span className="text-[9px] font-bold uppercase tracking-[0.1em] opacity-70">Home</span>
                    ) : full ? (
                      <span className="text-[9px] font-bold uppercase tracking-[0.1em] opacity-65">Full</span>
                    ) : null}
                  </span>
                  <span className="text-[11px] leading-tight opacity-75">
                    {copy.here}/{copy.seats} here
                  </span>
                </button>
              )
            })}
          </div>
        </KitCard>
      )}

      {showRooms && (
        <KitCard className="!p-2.5" data-world-extra-rooms="">
          <div className="kit-label mb-1.5">Rooms in this world</div>
          <div className="flex flex-wrap gap-1.5" role="listbox" aria-label="Rooms of this world">
            {rooms.map(room => {
              const mine = room.roomId === currentRoomId
              const full = !mine && room.here >= room.seats
              return (
                <KitChip
                  key={room.roomId}
                  role="option"
                  aria-selected={mine}
                  pressed={mine}
                  disabled={mine || full}
                  data-world-room={String(room.number)}
                  onClick={() => onMoveRoom(room.roomId)}
                  title={mine ? 'You are here' : full ? 'This room is full' : `Move to room ${room.number}`}
                >
                  Room {room.number} · {room.here}/{room.seats}{mine ? ' · you' : full ? ' · full' : ''}
                </KitChip>
              )
            })}
          </div>
        </KitCard>
      )}
    </div>
  )
}
