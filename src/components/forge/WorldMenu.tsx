'use client'

import { PartyTile } from './PartyTile'
import { isCollabSite, isCollabWorldFenced, useCollabSession } from '@/lib/collab/collab-session'
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { KitButton, KitCard, KitChip, KitTabs, KitToggle, useKitStyle } from '@/components/ui-kit'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { useMindcraftLook } from '@/components/village/mindcraft-look'

import { useOasisStore } from '@/store/oasisStore'
import { useAudioManager } from '@/lib/audio-manager'
import { useUILayer } from '@/lib/input-manager'
import { usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { exportWorld, getWorldRegistry, importWorld, noteWorldCode, setWorldVisibility, type WorldMeta } from '@/lib/forge/world-persistence'
import { normalizeWorldKind, visibilityBothAllow } from '@/lib/forge/world-access'
import { addressBarCode } from '@/lib/world-code-format'
import { worldQrImage } from '@/lib/collab/qr'
import { newestWorldsFirst } from '@/lib/forge/world-list-order'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { ensureViewerCookie, VIEWER_IDENTITY_EVENT } from '@/lib/viewer-identity-bootstrap'
import { useClientOasisMode, useIsHostedOasis, useOasisCapabilities } from '@/lib/oasis-mode-client'
import { WELCOME_HUB_WORLD_ID } from '@/lib/portal-gates'
import { settledWorldId } from '@/lib/village/agent-selection'
import { travelToWorld } from '@/lib/world-travel-exit'
import { getPlayerAvatarPose, requestPlayerAvatarTeleport } from '@/lib/player-avatar-runtime'
import { applyArrivalSpotFromPose, formatWorldSpawn, spawnPose, type WorldSpawn } from '@/lib/world-spawn'

import { GameMenuButton } from './GameMenuButton'
import { showNotice } from './GlobalNotice'
import { GoOnlinePanel } from './GoOnlinePanel'
import { ONLINE_WORLDS_EVENT, useOnlineUI } from '../online/online-ui'
import { WorldMenuContents, usePutThisWorldOnline } from '../online/OnlineWorlds'
import { WorldGrid, WorldThumbnail, WORLD_MENU_CSS } from './WorldCard'
import {
  MyWorldCardGrid,
  OasisPlacesColumn,
  findStudioWorldId,
  matchOasisPlaces,
  WorldPictureLightbox,
  WORLD_MENU_B_CSS,
  filterAndSortWorlds,
  type OasisPlace,
  type WorldSortMode,
} from './OasisWorldsPanel'
import {
  WelcomeWorldsSection,
  doorWorldsFromGates,
  isDemoDoorTargetId,
  mergeDoorWorlds,
  orderPublicWorldsWithHomeFirst,
  pickNonEmptyWorldFilter,
  readRememberedDoorWorlds,
  rememberDoorWorlds,
} from './WelcomeWorldsSection'
import { fetchCopies, useRoomChip, type CommonsCopyInfo, type WorldRoomInfo } from '@/lib/room-chip'
import { roomHttpBase } from '@/lib/multiplayer-room-client'
import { useLayer } from '@/lib/ui-kit/layers'
import { Roll } from '@/components/ui-kit/Roll'

// A new world's picture is an emoji, never a letter: a plain 'O' read as the digit 0 on a phone (the owner's playtest, 14 Dec).
const DEFAULT_WORLD_ICON = '🌍'
const EMPTY_DOOR_WORLDS: WorldMeta[] = []

const OASIS_BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

/** Multiplayer's Worlds tab: which worlds it lists (the owner, 27 Nov: public, free for all, unlisted, mine). */
// The owner, 28 Nov: "free-for-all is the first tab. Second tab, mine."
const WORLD_PILLS: Array<{ key: 'public' | 'sandbox' | 'unlisted' | 'mine'; label: string; tip: string }> = [
  { key: 'sandbox', label: 'Free for all', tip: 'Anyone can build.' },
  { key: 'mine', label: 'Mine', tip: 'Your own worlds.' },
  { key: 'public', label: 'Public', tip: 'Visit and look around. Owner edits.' },
  { key: 'unlisted', label: 'Unlisted', tip: 'Link-only. Not in browse.' },
]

const SHAREABLE_VISIBILITIES = new Set([
  'public',
  'public_edit',
  'ffa',
  'only-with-link',
  'unlisted',
  'unlisted_edit',
  'core',
  'template',
])

const BASE_VISIBILITY_OPTIONS: Array<{ value: WorldMeta['visibility']; label: string; note: string }> = [
  { value: 'private', label: 'Private', note: 'owner only' },
  { value: 'unlisted', label: 'Unlisted', note: 'anyone with link can enter' },
  { value: 'public', label: 'Public', note: 'discoverable, owner edits' },
  { value: 'public_edit', label: 'Sandbox', note: 'anyone can build' },
]

const CORE_VISIBILITY_OPTION: { value: WorldMeta['visibility']; label: string; note: string } = {
  value: 'core',
  label: 'Core',
  note: 'seed-backed system world',
}

interface SnapshotMeta {
  id: string
  world_id: string
  object_count: number
  source: 'auto' | 'manual'
  created_at: string
}

interface WorldWizardEntry {
  playerId: string
  sessionId: string
  displayName: string
  avatarUrl?: string
  profileAvatarUrl?: string
  color: string
  position?: [number, number, number]
  yaw?: number
  animState?: string
  updatedAt: number
}

function OptionBPutOnlineButton() {
  const putAction = usePutThisWorldOnline()
  if (!putAction || !putAction.canPutOnline) return null
  const onPutOnline = putAction.onPutOnline
  return (
    <KitButton
      variant="plain"
      className="world-b-put-online"
      data-online-put-this=""
      data-world-put-online=""
      disabled={putAction.busy}
      onClick={() => onPutOnline()}
      title="Put this world online so friends can join"
    >
      Put this world online
    </KitButton>
  )
}

function formatVisibility(visibility?: string): string {
  switch (visibility) {
    case 'public_edit':
    case 'ffa':
      return 'Sandbox'
    case 'public':
      return 'Public'
    case 'only-with-link':
    case 'unlisted':
      return 'Unlisted'
    case 'link-ffa':
    case 'unlisted_edit':
      return 'Full-access link'
    case 'core':
      return 'Core'
    case 'template':
      return 'Template'
    case 'private':
    default:
      return 'Private'
  }
}

function countLiveObjects(state: {
  worldConjuredAssetIds: string[]
  placedCatalogAssets: unknown[]
  craftedScenes: unknown[]
  portalGates: unknown[]
  spatialWebObjects: unknown[]
  placedAgentWindows: unknown[]
  placedAgentAvatars: unknown[]
}): number {
  return state.worldConjuredAssetIds.length +
    state.placedCatalogAssets.length +
    state.craftedScenes.length +
    state.portalGates.length +
    state.spatialWebObjects.length +
    state.placedAgentWindows.length +
    state.placedAgentAvatars.length
}

async function copyText(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }

  const textarea = document.createElement('textarea')
  textarea.value = value
  textarea.setAttribute('readonly', 'true')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  document.body.appendChild(textarea)
  textarea.select()
  document.execCommand('copy')
  document.body.removeChild(textarea)
}

function filenameSafeWorldName(value: string): string {
  const safe = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return safe || 'oasis-world'
}

function resolveRoomHttpPath(path: string): string | null {
  if (typeof window === 'undefined') return null
  const explicit = process.env.NEXT_PUBLIC_OASIS_ROOM_URL?.trim()
  if (explicit) {
    try {
      const url = new URL(explicit, window.location.origin)
      const [pathPart, queryPart = ''] = path.replace(/^\/+/, '').split('?', 2)
      url.protocol = url.protocol === 'wss:' ? 'https:' : 'http:'
      url.pathname = `${url.pathname.replace(/\/+$/, '')}/${pathPart}`
      url.search = queryPart ? `?${queryPart}` : ''
      return url.toString()
    } catch {
      return null
    }
  }

  const host = window.location.hostname || 'localhost'
  const isLocal = host === 'localhost' || host === '127.0.0.1'
  if (isLocal) return null
  return `${window.location.origin}/rooms/${path.replace(/^\/+/, '')}`
}

function formatWizardSeenAt(updatedAt: number): string {
  const ageSeconds = Math.max(0, Math.round((Date.now() - updatedAt) / 1000))
  if (ageSeconds < 5) return 'now'
  if (ageSeconds < 60) return `${ageSeconds}s ago`
  return `${Math.round(ageSeconds / 60)}m ago`
}

/**
 * What the menu says after a visibility change: always how the world stands now (`held`), never only what was wished for.
 * `held` undefined: that could not be read either. `tone`: also shown as a notice, red while the world is more open than wanted.
 */
export function visibilityMessage(wish: string, held: string | undefined, answered: boolean): { text: string; tone?: 'warn' | 'error' } {
  if (!held) return { text: 'No answer to the visibility change, and who can open this world now could not be checked. Reload the page to see it.', tone: 'error' }
  const kind = normalizeWorldKind(held)
  if (kind === normalizeWorldKind(wish)) return { text: `Visibility set to ${formatVisibility(held)}.` }
  if (visibilityBothAllow(wish, held)) {
    const link = kind === 'only-with-link' || kind === 'link-ffa'
    const build = kind === 'ffa' || kind === 'link-ffa'
    const still = normalizeWorldKind(wish) === 'private' ? 'open' : 'more open than you wanted'
    return { text: `This world is still ${still}. It is ${formatVisibility(held)}, not ${formatVisibility(wish)}: ${link ? 'everyone with the link' : 'everyone'} can come in${build ? ' and build' : ''}. Press ${formatVisibility(wish)} again.`, tone: 'error' }
  }
  return {
    text: answered
      ? `This world changed just now. It is ${formatVisibility(held)} now. Press ${formatVisibility(wish)} again if you still want it.`
      : `Could not change visibility. This world is ${formatVisibility(held)} now.`,
    tone: 'warn',
  }
}

/** Asks for the change and says how the world stands afterwards. No answer: it may have gone through all the same, so look again. */
export async function changeVisibility(id: string, wish: WorldMeta['visibility'], shown?: WorldMeta['visibility'], shownRevision?: string) {
  const answer = await setWorldVisibility(id, wish, shown, shownRevision)
  const held = answer ?? (await getWorldRegistry({ failures: 'throw' }).catch(() => [])).find(world => world.id === id)
  return { held, ...visibilityMessage(wish, held?.visibility, Boolean(answer)) }
}

// Other tabs, devices and agents can all change access. The store discards out-of-order reads.
export function watchWorldMenu(read: () => Promise<void>) {
  let pending = 0
  const refresh = () => {
    pending++
    void read().finally(() => { pending-- })
  }
  const visible = () => { if (document.visibilityState === 'visible') refresh() }
  refresh()
  window.addEventListener('focus', refresh)
  document.addEventListener('visibilitychange', visible)
  const timer = setInterval(() => { if (!pending) refresh() }, 1500)
  return () => {
    clearInterval(timer)
    window.removeEventListener('focus', refresh)
    document.removeEventListener('visibilitychange', visible)
  }
}

type VisibilityFeedback = Pick<WorldMeta, 'id' | 'visibility' | 'shortCode'> & { text: string }

export function currentMenuMessage(message: VisibilityFeedback | string | null, world?: Pick<WorldMeta, 'id' | 'visibility' | 'shortCode'>) {
  if (!message || typeof message === 'string') return message
  if (message.id !== world?.id) return null
  if (message.visibility !== world.visibility || message.shortCode !== world.shortCode) {
    return `Visibility is now ${formatVisibility(world.visibility)}.`
  }
  return message.text
}

export function worldDeleteWarning(isCurrentWorld: boolean): string {
  return isCurrentWorld
    ? 'You are standing in this world. Deleting it removes it for everyone who has the link, its snapshots too, and there is no way back.'
    : 'Deleting this world removes it for everyone who has the link, its snapshots too, and there is no way back.'
}

function WorldArrivalCard({
  worldSpawn,
  saving,
  disabled,
  onSetHere,
  onGoThere,
  onReset,
}: {
  worldSpawn: WorldSpawn | null
  saving: boolean
  disabled: boolean
  onSetHere: () => void
  onGoThere: () => void
  onReset: () => void
}) {
  const controlsDisabled = disabled || saving
  return (
    <KitCard className="mt-2 !p-2.5" data-world-arrival="" data-world-arrival-saving={saving ? '1' : '0'}>
      <div className="flex items-center justify-between gap-2">
        <span className="kit-label !mb-0">Arrival spot</span>
        <span className="text-[11px] font-medium opacity-85" data-world-arrival-value="">
          {saving ? 'Saving...' : formatWorldSpawn(worldSpawn)}
        </span>
      </div>
      <div className="kit-hint !mt-0.5 text-[10px] leading-snug">
        Where visitors land when they enter this world.
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <KitButton
          variant="primary"
          onClick={onSetHere}
          disabled={controlsDisabled}
          data-world-set-arrival=""
        >
          {saving ? 'Saving...' : 'Set arrival here'}
        </KitButton>
        {worldSpawn && (
          <>
            <KitChip
              onClick={onGoThere}
              disabled={controlsDisabled}
              title="Teleport to the saved arrival spot"
              data-world-go-arrival=""
            >
              Go there
            </KitChip>
            <KitChip
              onClick={onReset}
              disabled={controlsDisabled}
              title="Clear the custom arrival spot back to default"
              data-world-reset-arrival=""
            >
              Reset
            </KitChip>
          </>
        )}
      </div>
    </KitCard>
  )
}

/**
 * The World menu (the owner, 27 Nov). Local Oasis: a world selector at the top of the screen: New World big, Import
 * and Export (this world) small beside it, the list of his worlds; no stats, visibility, wizards or PvP (it is just
 * him). Multiplayer (the deployed Oasis, the Innkeeper's): two tabs, World info (what This World showed) and Worlds
 * (Public, Free for all, Unlisted, Mine). One component; `variant` forces one, else the Oasis mode decides.
 */
export function WorldMenu({
  actionLogControl,
  variant,
  initialOpen = false,
  initialOnline = false,
}: {
  actionLogControl?: ReactNode
  variant?: 'local' | 'multiplayer'
  initialOpen?: boolean
  initialOnline?: boolean
}) {
  useMindcraftLook() // the frame's stylesheet
  const menuStyle = useKitStyle()
  const [isOpen, setIsOpen] = useState(initialOpen)
  const [copied, setCopied] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editName, setEditName] = useState('')
  const [editIcon, setEditIcon] = useState('')
  const [busyLabel, setBusyLabel] = useState<string | null>(null)
  const [feedback, setMenuMessage] = useState<VisibilityFeedback | string | null>(null)
  const [snapshotsOpen, setSnapshotsOpen] = useState(false)
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([])
  const [snapshotsLoading, setSnapshotsLoading] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [newWorldOpen, setNewWorldOpen] = useState(false)
  const [newWorldName, setNewWorldName] = useState('')
  const [newWorldIcon, setNewWorldIcon] = useState(DEFAULT_WORLD_ICON)
  const [worldSearch, setWorldSearch] = useState('')
  const [worldSort, setWorldSort] = useState<WorldSortMode>('recent')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [lightboxWorld, setLightboxWorld] = useState<Pick<WorldMeta, 'id' | 'name' | 'icon' | 'thumbnailUrl' | 'objectCount'> | null>(null)
  const [likeOverride, setLikeOverride] = useState<{ worldId: string; liked: boolean; likeCount: number } | null>(null)
  const [worldWizards, setWorldWizards] = useState<WorldWizardEntry[]>([])
  const [wizardsLoading, setWizardsLoading] = useState(false)
  const [wizardsError, setWizardsError] = useState<string | null>(null)
  const [expandedWizardSessionId, setExpandedWizardSessionId] = useState<string | null>(null)
  const [demoCopies, setDemoCopies] = useState<CommonsCopyInfo[] | null>(null)
  const [worldRooms, setWorldRooms] = useState<WorldRoomInfo[]>([])
  const roomChipWorldId = useRoomChip(s => s.worldId)
  const roomChipRoomId = useRoomChip(s => s.roomId)
  const roomChipSessionId = useRoomChip(s => s.sessionId)
  const requestRoomMove = useRoomChip(s => s.requestMove)
  const [qrExpanded, setQrExpanded] = useState(false)
  // ░▒▓ 3-tab world menu: This World / My Worlds / Public Worlds ▓▒░
  // Multiplayer opens on Worlds (the owner, 28 Nov: World info "is not the one we need to show by default"); local ignores it.
  const [worldTab, setWorldTab] = useState<'this' | 'my' | 'public'>('public')
  // Within Public Worlds, filter pills for visibility tier. Null means auto-pick the first non-empty tab.
  const [pickedFilter, setPickedFilter] = useState<'public' | 'sandbox' | 'unlisted' | 'mine' | null>(null)
  const choosePublicFilter = useCallback((next: 'public' | 'sandbox' | 'unlisted' | 'mine') => {
    setPickedFilter(next)
  }, [])
  const [rememberedDoorWorlds, setRememberedDoorWorlds] = useState<WorldMeta[]>(EMPTY_DOOR_WORLDS)
  // Viewer identity may be corrected by /api/viewer/me after mount.
  // In local mode, stale viewer-* cookies collapse back to local-user.
  const [viewerUserId, setViewerUserId] = useState(() => getViewerUserIdClient())
  const oasisMode = useClientOasisMode()
  const hostedOasis = useIsHostedOasis()
  const multiplayer = variant ? variant === 'multiplayer' : hostedOasis
  const collabSite = isCollabSite()
  const roomRole = useCollabSession(s => s.role)
  /** Came by a visitor link: the registry only knows the site's empty lobby, the room box below names the world. */
  const visitor = useCollabSession(s => s.visitor)
  const adapter = useOnlineUI()
  const onlineUI = !multiplayer && !collabSite && !hostedOasis ? adapter : null
  const [online, chooseOnline] = useState(initialOnline)
  const canOpenOnline = Boolean(onlineUI)
  useEffect(() => {
    if (!canOpenOnline) return
    const open = () => { chooseOnline(true); setIsOpen(true) }
    window.addEventListener(ONLINE_WORLDS_EVENT, open)
    return () => window.removeEventListener(ONLINE_WORLDS_EVENT, open)
  }, [canOpenOnline])
  useEffect(() => {
    if (!isOpen || !canOpenOnline) chooseOnline(false)
  }, [isOpen, canOpenOnline])
  // Local: only the world list. Multiplayer: World info ('this') or Worlds ('public', its pills include Mine).
  const tab: 'this' | 'my' | 'public' = multiplayer ? (worldTab === 'my' ? 'public' : worldTab) : 'my'
  const capabilities = useOasisCapabilities()
  const menuRef = useRef<HTMLDivElement>(null)
  const importInputRef = useRef<HTMLInputElement>(null)
  useUILayer('world-menu', isOpen)
  usePhoneFullPanel(isOpen, 'world-menu')
  const closeWorldMenu = useCallback(() => setIsOpen(false), [])
  useRailMenuExclusion('world', isOpen, closeWorldMenu)
  // The place layer (src/lib/ui-kit/layers.ts): Esc closes World when it is the topmost thing.
  useLayer('world-menu', 'place', isOpen, closeWorldMenu)
  const playClick = () => useAudioManager.getState().play('buttonClick')

  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  const settledWorld = useOasisStore(s => settledWorldId(s))
  const portalGates = useOasisStore(s => s.portalGates)
  const isViewMode = useOasisStore(s => s.isViewMode)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  const viewingWorldMeta = useOasisStore(s => s.viewingWorldMeta)
  const refreshWorldRegistry = useOasisStore(s => s.refreshWorldRegistry)
  const deleteWorldById = useOasisStore(s => s.deleteWorldById)
  const loadWorldState = useOasisStore(s => s.loadWorldState)
  const switchWorld = useOasisStore(s => s.switchWorld)
  const createNewWorld = useOasisStore(s => s.createNewWorld)
  const worldSpawn = useOasisStore(s => s.worldSpawn)
  const worldSpawnPending = useOasisStore(s => s.worldSpawnPending)
  const setWorldSpawn = useOasisStore(s => s.setWorldSpawn)
  const liveObjectCount = useOasisStore(s => countLiveObjects({
    worldConjuredAssetIds: s.worldConjuredAssetIds,
    placedCatalogAssets: s.placedCatalogAssets,
    craftedScenes: s.craftedScenes,
    portalGates: s.portalGates,
    spatialWebObjects: s.spatialWebObjects,
    placedAgentWindows: s.placedAgentWindows,
    placedAgentAvatars: s.placedAgentAvatars,
  }))

  const worldId = isViewMode && viewingWorldId ? viewingWorldId : activeWorldId
  const prevWorldIdRef = useRef<string | null>(worldId || null)
  useEffect(() => {
    if (prevWorldIdRef.current && worldId && prevWorldIdRef.current !== worldId) {
      setIsOpen(false)
    }
    if (worldId) prevWorldIdRef.current = worldId
  }, [worldId])
  const activeCopy = useMemo(
    () => (demoCopies && worldId ? demoCopies.find(copy => copy.worldId === worldId) ?? null : null),
    [demoCopies, worldId],
  )

  // Remember the first world's seeded doors in this tab so they stay browsable after stepping through a door.
  useEffect(() => {
    if (!multiplayer || collabSite) return
    const saved = readRememberedDoorWorlds()
    if (saved.length > 0) {
      setRememberedDoorWorlds(prev => (prev.length > 0 ? prev : saved))
    }
  }, [multiplayer, collabSite])

  const liveDoorWorlds = useMemo(
    () => (multiplayer && !collabSite && settledWorld === worldId ? doorWorldsFromGates(portalGates, worldId, demoCopies) : EMPTY_DOOR_WORLDS),
    [multiplayer, collabSite, settledWorld, portalGates, worldId, demoCopies],
  )

  useEffect(() => {
    if (liveDoorWorlds.length === 0) return
    rememberDoorWorlds(liveDoorWorlds)
    setRememberedDoorWorlds(prev => (
      prev.length === liveDoorWorlds.length && prev.every((w, i) => w.id === liveDoorWorlds[i].id && w.name === liveDoorWorlds[i].name)
        ? prev
        : liveDoorWorlds
    ))
  }, [liveDoorWorlds])

  const firstWorldDoorWorlds = multiplayer && !collabSite
    ? (liveDoorWorlds.length > 0 ? liveDoorWorlds : rememberedDoorWorlds)
    : EMPTY_DOOR_WORLDS

  const preferredPublicFilter = useMemo(
    () => (multiplayer && !collabSite ? pickNonEmptyWorldFilter(worldRegistry, viewerUserId, demoCopies, firstWorldDoorWorlds) : 'sandbox'),
    [multiplayer, collabSite, worldRegistry, viewerUserId, demoCopies, firstWorldDoorWorlds],
  )
  const publicFilter = pickedFilter ?? preferredPublicFilter

  // Welcome worlds & live head counts inside the World menu (replaces top-middle RoomChip on the hosted demo).
  useEffect(() => {
    if (!multiplayer || collabSite || !isOpen) return
    let cancelled = false
    const loadCopies = async () => {
      const list = await fetchCopies()
      if (!cancelled) setDemoCopies(list && list.length > 0 ? list : null)
    }
    void loadCopies()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadCopies()
    }, 15_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [multiplayer, collabSite, isOpen])

  // Extra rooms for a non-copy world (only shown when > 1 room exists; cleared immediately on world change).
  useEffect(() => {
    setWorldRooms([])
    if (!multiplayer || collabSite || !isOpen || activeCopy) return
    if (!worldId || roomChipWorldId !== worldId || !roomChipRoomId || !roomChipSessionId) return
    const base = roomHttpBase()
    if (!base) return
    let cancelled = false
    const loadRooms = async () => {
      try {
        const res = await fetch(
          `${base}/world-rooms?worldId=${encodeURIComponent(worldId)}&sessionId=${encodeURIComponent(roomChipSessionId)}`,
          { cache: 'no-store' },
        )
        if (!res.ok || cancelled) return
        const data = await res.json() as { rooms?: WorldRoomInfo[] }
        if (!cancelled && Array.isArray(data.rooms)) setWorldRooms(data.rooms)
      } catch { /* keep empty on transient error */ }
    }
    void loadRooms()
    return () => { cancelled = true }
  }, [multiplayer, collabSite, isOpen, activeCopy, worldId, roomChipWorldId, roomChipRoomId, roomChipSessionId])
  const ownedMeta = worldRegistry.find(world => world.id === activeWorldId)
  const doorMeta = multiplayer && !collabSite ? firstWorldDoorWorlds.find(world => world.id === activeWorldId) : undefined
  const meta = isViewMode && viewingWorldMeta ? viewingWorldMeta : (ownedMeta ?? doorMeta)
  const menuMessage = currentMenuMessage(feedback, isViewMode ? undefined : ownedMeta)
  const worldName = meta?.name || 'Current world'
  const displayWorldName = worldName.length > 100 ? `${worldName.slice(0, 100).trimEnd()}...` : worldName
  const worldIcon = meta?.icon || DEFAULT_WORLD_ICON
  const visibility = meta?.visibility
  const visibilityLabel = formatVisibility(visibility)
  const isUnlistedVisibility = visibility === 'unlisted' || visibility === 'only-with-link' || visibility === 'unlisted_edit'
  const unlistedFullAccess = visibility === 'unlisted_edit'
  const pvpEnabled = Boolean(meta?.pvpEnabled)
  const ownerName = meta?.ownerName || meta?.creatorName || meta?.creator_name || 'Player 1'
  const ownerAvatar = meta?.ownerAvatar || meta?.creatorAvatar || meta?.creator_avatar || null
  const ownerLevel = meta?.ownerLevel || 1
  const ownerAura = meta?.ownerAura || 0
  const objectCount = liveObjectCount
  const visitCount = meta?.visitCount || 0
  const likeCount = likeOverride?.worldId === worldId ? likeOverride.likeCount : (meta?.likeCount || 0)
  const likedByViewer = likeOverride?.worldId === worldId ? likeOverride.liked : Boolean(meta?.likedByViewer)
  const canEditSettings = Boolean(meta?.canEditSettings && !isViewMode && !collabSite)
  const canUseCoreVisibility = capabilities.mode === 'local' || capabilities.admin
  const visibilityOptions = useMemo(
    () => canUseCoreVisibility ? [...BASE_VISIBILITY_OPTIONS, CORE_VISIBILITY_OPTION] : BASE_VISIBILITY_OPTIONS,
    [canUseCoreVisibility],
  )
  const canCopyLink = Boolean(worldId && (SHAREABLE_VISIBILITIES.has(visibility || '') || meta?.canEditSettings || meta?.canWrite))
  const shortCode = meta?.shortCode
  // Show the code returned by the server everywhere. Only local mode mints missing codes just by opening the menu.
  const requestMissingCode = Boolean(worldId && visibility && SHAREABLE_VISIBILITIES.has(visibility) && capabilities.mode === 'local')

  const linkCode = addressBarCode({ visibility, shortCode })
  const worldUrl = useMemo(() => {
    if (typeof window === 'undefined' || !worldId) return ''
    if (linkCode) return `${window.location.origin}${OASIS_BASE}/${encodeURIComponent(linkCode)}`
    return `${window.location.origin}${OASIS_BASE}/w/${encodeURIComponent(worldId)}`
  }, [linkCode, worldId])
  const qrCodeUrl = useMemo(() => isOpen && canCopyLink ? worldQrImage(worldUrl) : undefined, [isOpen, canCopyLink, worldUrl])

  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return
      setIsOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  useEffect(() => {
    if (isOpen) {
      return watchWorldMenu(refreshWorldRegistry)
    } else {
      setQrExpanded(false)
      setDeleteTarget(null)
      setPickedFilter(null)
      setWorldSearch('') // the next open shows every world again, not the one he searched for last time
    }
  }, [isOpen, refreshWorldRegistry])

  useEffect(() => {
    if (isOpen && !isViewMode && ownedMeta && worldId && visibility) noteWorldCode({ id: worldId, visibility, shortCode })
  }, [isOpen, isViewMode, ownedMeta, worldId, visibility, shortCode])

  useEffect(() => {
    if (!isOpen || tab !== 'this' || !worldId || !requestMissingCode || shortCode) return
    let cancelled = false
    void fetch(`${OASIS_BASE}/api/worlds/${encodeURIComponent(worldId)}/short-code`, {
      method: 'POST',
      credentials: 'same-origin',
    })
      .then(async response => {
        if (!response.ok) return null
        return await response.json() as { shortCode?: string }
      })
      .then(json => {
        if (cancelled || !json?.shortCode) return
        if (visibility) noteWorldCode({ id: worldId, visibility, shortCode: json.shortCode })
        refreshWorldRegistry()
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isOpen, refreshWorldRegistry, shortCode, requestMissingCode, visibility, worldId, worldTab])

  useEffect(() => {
    let cancelled = false
    const applyViewerId = (viewerId: unknown) => {
      if (!cancelled && typeof viewerId === 'string' && viewerId.length > 0) {
        setViewerUserId(viewerId)
      }
    }
    const handleViewerIdentity = (event: Event) => {
      applyViewerId((event as CustomEvent<{ viewerId?: string | null }>).detail?.viewerId)
    }
    window.addEventListener(VIEWER_IDENTITY_EVENT, handleViewerIdentity)
    void ensureViewerCookie().then(applyViewerId)
    return () => {
      cancelled = true
      window.removeEventListener(VIEWER_IDENTITY_EVENT, handleViewerIdentity)
    }
  }, [])

  useEffect(() => {
    if (!isOpen || tab !== 'this' || !worldId) return
    let cancelled = false
    let firstLoad = true

    const loadWizards = async () => {
      const url = resolveRoomHttpPath(`world-players?worldId=${encodeURIComponent(worldId)}`)
      if (!url) {
        if (!cancelled) {
          setWorldWizards([])
          setWizardsError('offline')
          setWizardsLoading(false)
        }
        return
      }

      if (firstLoad) setWizardsLoading(true)
      try {
        const res = await fetch(url, { cache: 'no-store' })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json() as { players?: WorldWizardEntry[] }
        if (cancelled) return
        setWorldWizards(Array.isArray(data.players) ? data.players : [])
        setWizardsError(null)
      } catch (error) {
        if (!cancelled) {
          setWizardsError(error instanceof Error ? error.message : 'unavailable')
        }
      } finally {
        firstLoad = false
        if (!cancelled) setWizardsLoading(false)
      }
    }

    void loadWizards()
    const timer = window.setInterval(loadWizards, 5000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [isOpen, worldId, worldTab])

  useEffect(() => {
    if (!meta) return
    setEditName(meta.name || '')
    setEditIcon(meta.icon || '')
  }, [meta?.id, meta?.name, meta?.icon])

  const fetchSnapshots = async () => {
    if (!worldId || !canEditSettings) return
    setSnapshotsLoading(true)
    setMenuMessage(null)
    try {
      const response = await fetch(`${OASIS_BASE}/api/worlds/${encodeURIComponent(worldId)}/snapshots`, {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      setSnapshots(await response.json() as SnapshotMeta[])
    } catch {
      setMenuMessage('Could not load snapshots.')
    } finally {
      setSnapshotsLoading(false)
    }
  }

  const handleCopy = async () => {
    if (!worldUrl || !canCopyLink) return
    await copyText(worldUrl)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  const handleSaveMetadata = async () => {
    if (!worldId || !canEditSettings || !editName.trim()) return
    setBusyLabel('Saving')
    setMenuMessage(null)
    try {
      const response = await fetch(`${OASIS_BASE}/api/worlds/${encodeURIComponent(worldId)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editName.trim(), icon: editIcon.trim() || DEFAULT_WORLD_ICON }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      refreshWorldRegistry()
      setEditOpen(false)
      setMenuMessage('World renamed.')
    } catch {
      setMenuMessage('Could not rename world.')
    } finally {
      setBusyLabel(null)
    }
  }

  const handleVisibility = async (nextVisibility: WorldMeta['visibility']) => {
    if (!worldId || !canEditSettings) return
    setBusyLabel('Sharing')
    setMenuMessage(null)
    try {
      const { held, text, tone } = await changeVisibility(worldId, nextVisibility, visibility, meta?.visibilityRevision ?? '')
      if (held) {
        // Change the link, its QR and the address bar together, even before the registry refresh finishes.
        const updated = { id: worldId, visibility: held.visibility, shortCode: held.shortCode }
        noteWorldCode(updated)
        useOasisStore.setState(state => ({
          worldRegistry: state.worldRegistry.map(world => world.id === worldId ? { ...world, ...updated } : world),
        }))
        setMenuMessage({ ...updated, text: !tone && shortCode && held.shortCode && shortCode !== held.shortCode
          ? 'The old short link has stopped working. Share the new link.'
          : text })
      } else setMenuMessage(text)
      if (tone) showNotice(text, tone)
      await refreshWorldRegistry()
    } finally {
      setBusyLabel(null)
    }
  }

  const handleSetArrivalHere = () => {
    if (!canEditSettings || worldSpawnPending) return
    playClick()
    const res = applyArrivalSpotFromPose(getPlayerAvatarPose(), next => setWorldSpawn(next, { notify: true }))
    setMenuMessage(null)
    if (!res.ok) showNotice(res.notice, res.tone)
  }

  const handleGoToArrival = () => {
    if (!worldSpawn || worldSpawnPending) return
    playClick()
    setIsOpen(false)
    requestPlayerAvatarTeleport(spawnPose(worldSpawn))
  }

  const handleResetArrival = () => {
    if (!canEditSettings || !worldSpawn || worldSpawnPending) return
    playClick()
    setMenuMessage(null)
    if (!setWorldSpawn(null, { notify: true })) {
      showNotice('Could not set arrival spot here. Try again.', 'warn')
    }
  }

  const handlePvpToggle = async (enabled: boolean) => {
    if (!worldId || !canEditSettings) return
    setBusyLabel(enabled ? 'Enabling PvP' : 'Disabling PvP')
    setMenuMessage(null)
    try {
      const response = await fetch(`${OASIS_BASE}/api/worlds/${encodeURIComponent(worldId)}/pvp`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      refreshWorldRegistry()
      setMenuMessage(enabled ? 'PvP enabled — combat bolts will damage other players in this world.' : 'PvP disabled — bolts pass through players.')
    } catch {
      setMenuMessage('Could not change PvP setting.')
    } finally {
      setBusyLabel(null)
    }
  }

  const handleLikeToggle = async () => {
    if (!worldId) return
    const nextLiked = !likedByViewer
    const optimisticCount = Math.max(0, likeCount + (nextLiked ? 1 : -1))
    setLikeOverride({ worldId, liked: nextLiked, likeCount: optimisticCount })
    setMenuMessage(null)
    try {
      const response = await fetch(`${OASIS_BASE}/api/worlds/${encodeURIComponent(worldId)}/like`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liked: nextLiked }),
      })
      const data = await response.json().catch(() => null) as { liked?: boolean; likeCount?: number; error?: string } | null
      if (!response.ok || !data) throw new Error(data?.error || `HTTP ${response.status}`)
      setLikeOverride({
        worldId,
        liked: data.liked === true,
        likeCount: typeof data.likeCount === 'number' ? data.likeCount : optimisticCount,
      })
      refreshWorldRegistry()
      setMenuMessage(data.liked ? 'World liked.' : 'World unliked.')
    } catch {
      setLikeOverride(null)
      setMenuMessage('Could not update like.')
    }
  }

  const handleCreateSnapshot = async () => {
    if (isCollabWorldFenced() || !worldId || !canEditSettings) return
    setBusyLabel('Snapshot')
    setMenuMessage(null)
    try {
      const response = await fetch(`${OASIS_BASE}/api/worlds/${encodeURIComponent(worldId)}/snapshots`, {
        method: 'PUT',
        credentials: 'same-origin',
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      await fetchSnapshots()
      setMenuMessage('Snapshot created.')
    } catch {
      setMenuMessage('Could not create snapshot.')
    } finally {
      setBusyLabel(null)
    }
  }

  const handleRestoreSnapshot = async (snapshotId: string) => {
    if (isCollabWorldFenced() || !worldId || !canEditSettings) return
    setBusyLabel('Restoring')
    setMenuMessage(null)
    try {
      const response = await fetch(`${OASIS_BASE}/api/worlds/${encodeURIComponent(worldId)}/snapshots`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshotId }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      refreshWorldRegistry()
      loadWorldState({ silent: true })
      setMenuMessage('Snapshot restored.')
    } catch {
      setMenuMessage('Could not restore snapshot.')
    } finally {
      setBusyLabel(null)
    }
  }

  const handleDeleteWorld = async () => {
    if (deleting || !worldId || worldId !== deleteTarget || !canEditSettings) return
    setDeleting(true)
    setMenuMessage(null)
    let why = 'Could not delete the world. Please try again.'
    const deleted = await deleteWorldById(worldId, said => { why = said })
    setDeleting(false)
    setDeleteTarget(null)
    if (deleted) setIsOpen(false)
    else setMenuMessage(why)
  }

  const handleSwitchWorld = (nextWorldId: string) => {
    if (!nextWorldId || nextWorldId === worldId) return
    playClick()
    if (isViewMode && nextWorldId === activeWorldId) useOasisStore.getState().exitViewMode()
    else {
      const nextName = worldRegistry.find(world => world.id === nextWorldId)?.name
        ?? firstWorldDoorWorlds.find(world => world.id === nextWorldId)?.name
      travelToWorld(nextWorldId, nextName)
    }
    setIsOpen(false)
  }

  const handleCreateWorld = () => {
    const name = newWorldName.trim()
    if (!name) return
    playClick()
    createNewWorld(name, newWorldIcon.trim() || DEFAULT_WORLD_ICON)
    setNewWorldName('')
    setNewWorldIcon(DEFAULT_WORLD_ICON)
    setNewWorldOpen(false)
    setIsOpen(false)
  }

  const handleExportWorld = async (world: WorldMeta) => {
    playClick()
    setBusyLabel('Exporting')
    setMenuMessage(null)
    try {
      const json = await exportWorld(world.id)
      if (!json) throw new Error('empty export')
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${filenameSafeWorldName(world.name || world.id)}.oasis-world.json`
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      URL.revokeObjectURL(url)
      setMenuMessage('World JSON exported.')
    } catch {
      setMenuMessage('Could not export world.')
    } finally {
      setBusyLabel(null)
    }
  }

  const handleGoOasisPlace = (place: OasisPlace) => {
    if (place.soon) return
    playClick()
    if (place.id === 'studio') {
      const studioId = findStudioWorldId(worldRegistry)
      if (studioId) {
        handleSwitchWorld(studioId)
      } else {
        setIsOpen(false)
        window.dispatchEvent(new CustomEvent('oasis:open-wizard'))
      }
      return
    }
    if (place.id === 'powerpoint') {
      setIsOpen(false)
      window.location.assign(`${OASIS_BASE}/powerpoint`)
      return
    }
    if (place.id === 'forms') {
      setIsOpen(false)
      window.location.assign(`${OASIS_BASE}/forms`)
      return
    }
    if (place.id === 'collab') {
      if (canOpenOnline) {
        chooseOnline(true)
      } else {
        showNotice('Online rooms are not available in this mode.', 'info')
      }
    }
  }

  const handleImportWorldFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    playClick()
    setBusyLabel('Importing')
    setMenuMessage(null)
    try {
      const imported = await importWorld(await file.text())
      if (!imported?.id) throw new Error('import failed')
      await refreshWorldRegistry()
      switchWorld(imported.id)
      setWorldTab('this')
      setIsOpen(false)
    } catch {
      setMenuMessage('Could not import world JSON.')
    } finally {
      setBusyLabel(null)
    }
  }

  return (
    <div ref={menuRef} className="relative select-none">
      <GameMenuButton
        onClick={() => {
          playClick()
          setIsOpen(open => !open)
        }}
        aria-label="World menu"
        data-rail-button="world"
        data-oasis-tooltip="World"
        className="oasis-tooltip"
        label="World"
        marker={worldIcon}
        accent="#22D3EE"
        active={isOpen}
      />

      {isOpen && (
        <div
          data-ui-panel="world-menu"
          data-kit-style={menuStyle}
          className={`kit-panel world-menu ${!multiplayer && !collabSite ? 'world-menu-b' : ''} z-[var(--z-place)]`}
          onMouseDown={event => event.stopPropagation()}
        >
          <style>{`
            ${WORLD_MENU_CSS}
            ${WORLD_MENU_B_CSS}
            @keyframes oasisLikedButtonPulse {
              0%, 100% { box-shadow: 0 0 10px rgba(244,114,182,0.20), inset 0 0 0 rgba(244,114,182,0); }
              50% { box-shadow: 0 0 24px rgba(244,114,182,0.72), inset 0 0 10px rgba(244,114,182,0.20); }
            }
          `}</style>
          {/* Keep the mobile exit outside the one scrolling surface (both portrait and short landscape phones). */}
          <div className="hidden shrink-0 items-center justify-between gap-2 px-2 py-1 max-[700px]:flex [@media(max-height:500px)_and_(orientation:landscape)]:flex [@media(max-height:500px)_and_(pointer:coarse)]:flex" data-world-mobile-header="">
            <div className="kit-panel-title">World</div>
            <KitButton onClick={closeWorldMenu} aria-label="Close the world menu" className="!min-h-[44px] !px-5 [@media(max-height:500px)]:!min-h-[34px] [@media(max-height:500px)]:!px-3">
              Close ✕
            </KitButton>
          </div>
          <div className="world-scroll" data-world-scroll="">
          <WorldMenuContents ui={onlineUI} online={online} choose={chooseOnline} choices={worldRegistry} putOnlineInHeader={!multiplayer && !collabSite}>
          {/* Parties on this Wi-Fi: join one in a click, or host one (PartyTile.tsx). Not on the collab site. */}
          {!collabSite && <PartyTile />}
          {!visitor && (!multiplayer && !collabSite ? (
            <KitCard className="world-b-current" data-world-current-header="">
              <button
                type="button"
                className="world-b-current-thumb"
                onClick={() => setLightboxWorld({
                  id: worldId,
                  name: displayWorldName,
                  icon: worldIcon,
                  thumbnailUrl: meta?.thumbnailUrl,
                  objectCount,
                })}
                aria-label={`View larger picture of ${displayWorldName}`}
                title="Click picture to view larger"
              >
                <WorldThumbnail id={worldId} icon={worldIcon} thumbnailUrl={meta?.thumbnailUrl} viewer={viewerUserId} hosted={hostedOasis} />
              </button>
              <div className="world-b-current-info">
                <div className="world-b-current-kicker">
                  Current world{canEditSettings ? ' · Click name to rename' : ''}
                </div>
                {editOpen && canEditSettings ? (
                  <div className="mt-1 flex items-center gap-1.5">
                    <div className="kit-field w-11 shrink-0" data-kit-style={menuStyle}>
                      <input
                        value={editIcon}
                        onChange={event => setEditIcon(event.target.value.slice(0, 4))}
                        className="!px-1 !py-1 text-center text-sm"
                        aria-label="World icon"
                      />
                    </div>
                    <div className="kit-field min-w-0 flex-1" data-kit-style={menuStyle}>
                      <input
                        value={editName}
                        autoFocus
                        onChange={event => setEditName(event.target.value)}
                        onKeyDown={event => {
                          if (event.key === 'Enter') void handleSaveMetadata()
                          if (event.key === 'Escape') setEditOpen(false)
                        }}
                        className="!py-1 text-[13px]"
                        aria-label="World name"
                      />
                    </div>
                    <KitButton
                      variant="primary"
                      className="!px-2.5 !py-1 !text-[11px]"
                      onClick={handleSaveMetadata}
                      disabled={Boolean(busyLabel) || !editName.trim()}
                    >
                      Save
                    </KitButton>
                    <KitChip onClick={() => setEditOpen(false)}>Cancel</KitChip>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <button
                      type="button"
                      disabled={!canEditSettings}
                      className="world-b-name-btn"
                      onClick={() => setEditOpen(true)}
                      title={canEditSettings ? 'Click to rename this world' : displayWorldName}
                      aria-label={canEditSettings ? `Rename ${displayWorldName}` : displayWorldName}
                    >
                      <span className="truncate">{displayWorldName}</span>
                      {canEditSettings && <span aria-hidden="true" className="text-[11px] opacity-65">✎</span>}
                    </button>
                    <span className="world-b-objects text-[12px] opacity-75">
                      {objectCount} {objectCount === 1 ? 'object' : 'objects'}
                    </span>
                  </div>
                )}
              </div>
              <div className="world-b-current-actions">
                <OptionBPutOnlineButton />
                <KitChip
                  pressed={detailsOpen}
                  data-world-more=""
                  onClick={() => setDetailsOpen(open => !open)}
                  aria-label="More options for current world"
                  title="Arrival spot, export, snapshots & delete"
                  className="!min-h-[36px] !min-w-[36px] justify-center !px-2.5"
                >
                  ···
                </KitChip>
              </div>
            </KitCard>
          ) : (
            <div className="flex flex-wrap items-center gap-3 border-b pb-3" style={{ borderColor: 'color-mix(in srgb, currentColor 20%, transparent)' }}>
              <button type="button" disabled={!canEditSettings} onClick={() => setEditOpen(open => !open)}
                aria-label={canEditSettings ? 'Edit world name' : worldName}
                className="w-[100px] shrink-0 rounded transition hover:brightness-110 disabled:cursor-default max-[700px]:hidden [&_.world-picture]:w-full"
                title={canEditSettings ? 'Edit world name' : undefined}>
                <WorldThumbnail id={worldId} icon={worldIcon} thumbnailUrl={meta?.thumbnailUrl} viewer={viewerUserId} hosted={hostedOasis} />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-[1_1_144px]">
                    <div className="kit-label">Current world</div>
                    <div className="kit-panel-title whitespace-normal [overflow-wrap:anywhere]" title={worldName}>{displayWorldName}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canEditSettings && (
                      <KitChip pressed={editOpen} onClick={() => setEditOpen(open => !open)}>
                        Edit
                      </KitChip>
                    )}
                  </div>
                </div>
                {multiplayer && (
                  <div className="kit-hint !mt-1 uppercase tracking-[0.14em]">
                    {visibilityLabel}
                    {activeCopy ? <span data-world-current-copy={String(activeCopy.n)}> · Oasis {activeCopy.n} · {activeCopy.here}/{activeCopy.seats} here</span> : null}
                  </div>
                )}
                {multiplayer && <div className="mt-2 flex items-center gap-2 text-[11px] opacity-85">
                  {ownerAvatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={ownerAvatar} alt="" className="h-6 w-6 rounded-full object-cover" referrerPolicy="no-referrer" />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[color-mix(in_srgb,currentColor_20%,transparent)] bg-[color-mix(in_srgb,currentColor_10%,transparent)] text-[10px]">
                      {(ownerName[0] || '?').toUpperCase()}
                    </span>
                  )}
                  <span className="shrink-0 opacity-60">Author:</span>
                  <span className="min-w-0 truncate">{ownerName}</span>
                  <span className="shrink-0 font-semibold opacity-80">Lv {ownerLevel}</span>
                </div>}
              </div>
            </div>
          ))}

          {(collabSite || roomRole) && <GoOnlinePanel worldName={worldName} />}
          {/* The collab site (a guest in a host's room): the world's name and the room box only. No New world, lists,
              share links, copies or snapshots there (Vibehacker + Anorakdev P0, 18 Dec): the site hosts no worlds of its own. */}
          {!collabSite && (<>

          {editOpen && canEditSettings && multiplayer && (
            <KitCard className="mt-3 !p-2">
              <div className="flex items-center gap-2">
                <div className="kit-field w-12 shrink-0" data-kit-style={menuStyle}>
                  <input
                    value={editIcon}
                    onChange={event => setEditIcon(event.target.value.slice(0, 4))}
                    className="!px-1 !py-1.5 text-center text-sm"
                    aria-label="World icon"
                  />
                </div>
                <div className="kit-field min-w-0 flex-1" data-kit-style={menuStyle}>
                  <input
                    value={editName}
                    onChange={event => setEditName(event.target.value)}
                    className="!py-1.5 text-[12px]"
                    aria-label="World name"
                  />
                </div>
                <KitButton
                  variant="primary"
                  onClick={handleSaveMetadata}
                  disabled={Boolean(busyLabel) || !editName.trim()}
                >
                  Save
                </KitButton>
              </div>
            </KitCard>
          )}

          {/* ░▒▓ TAB BAR — multiplayer only: World info / Worlds ▓▒░ */}
          {multiplayer && <div className="mt-3">
            <KitTabs<'public' | 'this'>
              tabs={[
                { id: 'public', label: 'Worlds' },
                { id: 'this', label: 'World info' },
              ]}
              active={worldTab === 'this' ? 'this' : 'public'}
              onChange={next => setWorldTab(next)}
            />
          </div>}

          {tab === 'this' && (
          <div className="grid grid-cols-4 gap-2 py-3 text-center">
            <KitCard className="!px-2 !py-2">
              <div className="text-sm font-black">{objectCount}</div>
              <div className="kit-hint !mt-0.5 text-[9px] uppercase tracking-[0.12em]">objects</div>
            </KitCard>
            <KitCard className="!px-2 !py-2">
              <div className="text-sm font-black">{visitCount}</div>
              <div className="kit-hint !mt-0.5 text-[9px] uppercase tracking-[0.12em]">visits</div>
            </KitCard>
            <KitCard className="!px-2 !py-2">
              <div className="text-sm font-black">{ownerAura}</div>
              <div className="kit-hint !mt-0.5 text-[9px] uppercase tracking-[0.12em]">aura</div>
            </KitCard>
            <button
              type="button"
              onClick={handleLikeToggle}
              disabled={!worldId || Boolean(busyLabel)}
              data-kit-style={menuStyle}
              className="kit-card !px-2 !py-2 text-center transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                borderColor: likedByViewer ? 'rgba(244,114,182,0.72)' : undefined,
                animation: likedByViewer ? undefined : 'oasisLikedButtonPulse 1.6s ease-in-out infinite',
              }}
            >
              <div className="text-sm font-black">{likeCount}</div>
              <div className="kit-hint !mt-0.5 text-[9px] uppercase tracking-[0.12em]">{likedByViewer ? 'liked' : 'likes'}</div>
            </button>
          </div>
          )}

          {/* ░▒▓ WIZARDS — live room roster for the current world ▓▒░ */}
          {tab === 'this' && (
            <KitCard className="mb-3 !p-2">
              <div className="mb-2 flex items-center gap-2">
                <div className="kit-label !mb-0 min-w-0 flex-1">
                  Wizards
                </div>
                <KitChip disabled className="!opacity-90">
                  {wizardsLoading ? '...' : worldWizards.length}
                </KitChip>
              </div>
              {wizardsError === 'offline' ? (
                <div className="kit-hint px-2 py-2">
                  Room roster appears when multiplayer is connected.
                </div>
              ) : worldWizards.length === 0 ? (
                <div className="kit-hint px-2 py-2">
                  {wizardsLoading ? 'Loading roster...' : 'No other wizards visible yet.'}
                </div>
              ) : (
                <div className="space-y-1">
                  {worldWizards.map(wizard => {
                    const expanded = expandedWizardSessionId === wizard.sessionId
                    const avatar = wizard.profileAvatarUrl || wizard.avatarUrl
                    return (
                      <button
                        key={wizard.sessionId}
                        type="button"
                        onClick={() => setExpandedWizardSessionId(expanded ? null : wizard.sessionId)}
                        className="w-full rounded-md border border-[color-mix(in_srgb,currentColor_15%,transparent)] bg-black/15 px-2 py-1.5 text-left transition hover:bg-black/25"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded border border-[color-mix(in_srgb,currentColor_15%,transparent)] bg-black/15 text-[10px] font-black uppercase"
                            style={{ borderColor: wizard.color || undefined }}
                          >
                            {avatar ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={avatar} alt="" className="h-full w-full object-cover" />
                            ) : (
                              wizard.displayName.slice(0, 1) || 'W'
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] font-black">{wizard.displayName}</span>
                            <span className="kit-hint !mt-0 block text-[9px] uppercase tracking-[0.1em]">
                              {wizard.animState || 'idle'} - {formatWizardSeenAt(wizard.updatedAt)}
                            </span>
                          </span>
                        </span>
                        <Roll open={expanded}>{() => (
                          <span className="mt-2 block rounded border border-[color-mix(in_srgb,currentColor_15%,transparent)] bg-black/15 px-2 py-1.5 font-mono text-[9px] leading-4 opacity-80">
                            <span className="block truncate">player {wizard.playerId}</span>
                            <span className="block truncate">session {wizard.sessionId}</span>
                            {wizard.position && (
                              <span className="block">pos {wizard.position.map(value => value.toFixed(1)).join(', ')}</span>
                            )}
                          </span>
                        )}</Roll>
                      </button>
                    )
                  })}
                </div>
              )}
            </KitCard>
          )}

          {/* ░▒▓ WELCOME WORLDS — first thing in Worlds on the hosted demo (replaces top-middle RoomChip) ▓▒░ */}
          {multiplayer && tab === 'public' && (
            <div className="mt-3">
              <WelcomeWorldsSection
                copies={demoCopies}
                currentWorldId={worldId || null}
                rooms={worldRooms}
                roomWorldId={roomChipWorldId}
                currentRoomId={roomChipRoomId}
                look={menuStyle}
                onVisitCopy={copy => {
                  playClick()
                  setIsOpen(false)
                  window.location.assign(`/w/${encodeURIComponent(copy.worldId)}`)
                }}
                onMoveRoom={nextRoomId => {
                  playClick()
                  requestRoomMove(nextRoomId)
                  setIsOpen(false)
                }}
              />
            </div>
          )}

          {/* ░▒▓ MY WORLDS TAB — worlds owned by the viewer ▓▒░ */}
          {/* In local mode, every world in the registry counts as "mine" —
              past identity churn (Google-OAuth → local-user collapse,
              browser-session ids, etc) left orphan owners on otherwise-yours
              worlds. Filtering by userId would hide them. Hosted still
              filters strictly so multi-user privacy holds. */}
          {(tab === 'my' || (tab === 'public' && publicFilter === 'mine')) && (() => {
            const isLocal = oasisMode === 'local'
            const myWorlds = newestWorldsFirst(worldRegistry.filter(w =>
              w.id !== WELCOME_HUB_WORLD_ID
              && (isLocal || w.ownedByViewer === true || w.userId === viewerUserId),
            ))
            if (!multiplayer) {
              const shownWorlds = filterAndSortWorlds(myWorlds, worldSearch, worldSort)
              return (
                <div className="mb-3">
                  <input ref={importInputRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImportWorldFile} />
                  {detailsOpen && (
                    <KitCard className="world-b-details" data-world-details-drawer="">
                      <div className="flex flex-wrap items-center gap-1.5" data-world-small-actions>
                        {ownedMeta && !isViewMode && (
                          <KitChip onClick={() => handleExportWorld(ownedMeta)} title={`Save ${worldName} as a .json file`}>
                            Export this world
                          </KitChip>
                        )}
                        {canEditSettings && (
                          <KitChip
                            pressed={snapshotsOpen}
                            onClick={() => { const next = !snapshotsOpen; setSnapshotsOpen(next); if (next) void fetchSnapshots() }}
                            title="Saved states of this world"
                          >
                            Snapshots
                          </KitChip>
                        )}
                        {canEditSettings && (
                          <KitChip tone="danger" onClick={() => setDeleteTarget(worldId)} title={`Delete ${worldName}`}>
                            Delete world
                          </KitChip>
                        )}
                        {busyLabel && <span className="kit-hint !mt-0">{busyLabel}…</span>}
                      </div>
                      {canEditSettings && (
                        <WorldArrivalCard
                          worldSpawn={worldSpawn}
                          saving={worldSpawnPending}
                          disabled={Boolean(busyLabel)}
                          onSetHere={handleSetArrivalHere}
                          onGoThere={handleGoToArrival}
                          onReset={handleResetArrival}
                        />
                      )}
                      {snapshotsOpen && (
                        <div className="mt-2 space-y-1">
                          <div className="flex justify-end"><KitChip onClick={handleCreateSnapshot} disabled={Boolean(busyLabel)}>Save a snapshot now</KitChip></div>
                          {snapshotsLoading ? <div className="kit-hint">Loading snapshots…</div>
                            : snapshots.length === 0 ? <div className="kit-hint">No snapshots yet.</div>
                            : snapshots.map(snapshot => (
                              <KitCard key={snapshot.id} className="!flex items-center gap-2 !px-2 !py-1.5">
                                <div className="min-w-0 flex-1 text-[11px]">{new Date(snapshot.created_at).toLocaleString()} · {snapshot.object_count} objects</div>
                                <KitChip onClick={() => handleRestoreSnapshot(snapshot.id)} disabled={Boolean(busyLabel)}>Restore</KitChip>
                              </KitCard>
                            ))}
                        </div>
                      )}
                    </KitCard>
                  )}
                  {menuMessage && <div className="kit-hint mb-2">{menuMessage}</div>}
                  <div className="world-b-columns" data-world-layout="option-b">
                    <OasisPlacesColumn look={menuStyle} onGo={handleGoOasisPlace} query={worldSearch} />
                    <section className="min-w-0" data-world-my-section="">
                      <div className="world-b-sec-head">
                        <div className="kit-label !mb-0">My worlds · {shownWorlds.length}{worldSearch.trim() ? ` / ${myWorlds.length}` : ''}</div>
                        {busyLabel && <span className="kit-hint !mt-0">{busyLabel}…</span>}
                      </div>
                      <div className="world-b-toolbar">
                        <div className="kit-field world-b-search" data-kit-style={menuStyle}>
                          <input
                            type="search"
                            value={worldSearch}
                            onChange={event => setWorldSearch(event.target.value)}
                            placeholder="Search worlds…"
                            aria-label="Search worlds"
                            data-world-search=""
                          />
                        </div>
                        <div className="kit-field world-b-sort" data-kit-style={menuStyle}>
                          <select
                            value={worldSort}
                            onChange={event => setWorldSort(event.target.value as WorldSortMode)}
                            aria-label="Sort worlds"
                            data-world-sort=""
                          >
                            <option value="recent">Recent</option>
                            <option value="name">Name A–Z</option>
                            <option value="objects">Most objects</option>
                          </select>
                        </div>
                        <KitChip onClick={() => importInputRef.current?.click()} title="Bring in a world from a .json file" data-world-import="">
                          Import
                        </KitChip>
                        {!isViewMode && (
                          <KitButton
                            variant="primary"
                            className="!px-3 !py-1.5 !text-[12px]"
                            data-world-new=""
                            onClick={() => setNewWorldOpen(open => !open)}
                          >
                            + New
                          </KitButton>
                        )}
                      </div>
                      {newWorldOpen && (
                        <div className="mb-2.5 flex items-center gap-2">
                          <div className="kit-field w-12 shrink-0" data-kit-style={menuStyle}>
                            <input
                              value={newWorldIcon}
                              onChange={event => setNewWorldIcon(event.target.value.slice(0, 4))}
                              className="!px-1 !py-1.5 text-center text-sm"
                              aria-label="New world icon"
                            />
                          </div>
                          <div className="kit-field min-w-0 flex-1" data-kit-style={menuStyle}>
                            <input
                              value={newWorldName}
                              autoFocus
                              onChange={event => setNewWorldName(event.target.value)}
                              onKeyDown={event => { if (event.key === 'Enter') handleCreateWorld() }}
                              className="!py-1.5 text-[12px]"
                              aria-label="New world name"
                              placeholder="Name your world"
                            />
                          </div>
                          <KitButton variant="primary" onClick={handleCreateWorld} disabled={!newWorldName.trim()}>Create</KitButton>
                        </div>
                      )}
                      {shownWorlds.length === 0 ? (
                        <div className="kit-hint py-6 text-center">
                          {worldSearch.trim() ? (matchOasisPlaces(worldSearch).length > 0 ? 'None of your own worlds match. Found under Oasis Worlds.' : `No worlds match "${worldSearch.trim()}".`) : 'No worlds yet. Press + New to start one.'}
                        </div>
                      ) : (
                        <MyWorldCardGrid
                          worlds={shownWorlds}
                          current={worldId}
                          viewer={viewerUserId}
                          hosted={hostedOasis}
                          look={menuStyle}
                          onVisit={handleSwitchWorld}
                          onExpandPicture={world => setLightboxWorld(world)}
                          onOpenDetails={() => setDetailsOpen(open => !open)}
                        />
                      )}
                    </section>
                  </div>
                </div>
              )
            }
            return (
              <div className="mb-3 mt-3">
                {multiplayer && publicFilter === 'mine' && (
                  <div className="mb-2 flex flex-wrap gap-1">
                    {WORLD_PILLS.map(p => <KitChip key={p.key} pressed={publicFilter === p.key} title={p.tip} onClick={() => choosePublicFilter(p.key)}>{p.label}</KitChip>)}
                  </div>
                )}
                <input ref={importInputRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImportWorldFile} />
                <div className="flex flex-wrap items-center gap-1.5" data-world-small-actions>
                  {!isViewMode && (
                    <KitButton variant="primary" className="mr-1 min-w-[164px] !py-2.5 !text-[14px] max-[700px]:mr-0 max-[700px]:w-full" data-world-new onClick={() => setNewWorldOpen(open => !open)}>
                      ✦ New World
                    </KitButton>
                  )}
                  <KitChip onClick={() => importInputRef.current?.click()} title="Bring in a world from a .json file">Import</KitChip>
                  {ownedMeta && !isViewMode && <KitChip onClick={() => handleExportWorld(ownedMeta)} title={`Save ${worldName} as a .json file`}>Export this world</KitChip>}
                  {busyLabel && <span className="kit-hint !mt-0">{busyLabel}…</span>}
                </div>
                {menuMessage && <div className="kit-hint mt-1">{menuMessage}</div>}
                {newWorldOpen && (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="kit-field w-12 shrink-0" data-kit-style={menuStyle}>
                      <input
                        value={newWorldIcon}
                        onChange={event => setNewWorldIcon(event.target.value.slice(0, 4))}
                        className="!px-1 !py-1.5 text-center text-sm"
                        aria-label="New world icon"
                      />
                    </div>
                    <div className="kit-field min-w-0 flex-1" data-kit-style={menuStyle}>
                      <input
                        value={newWorldName}
                        autoFocus
                        onChange={event => setNewWorldName(event.target.value)}
                        onKeyDown={event => { if (event.key === 'Enter') handleCreateWorld() }}
                        className="!py-1.5 text-[12px]"
                        aria-label="New world name"
                        placeholder="Name your world"
                      />
                    </div>
                    <KitButton variant="primary" onClick={handleCreateWorld} disabled={!newWorldName.trim()}>Create</KitButton>
                  </div>
                )}
                <div className="kit-label mb-1 mt-3">Mine · {myWorlds.length}</div>
                {myWorlds.length === 0 ? (
                  <div className="kit-hint py-4 text-center">No worlds yet. Press New World to start one.</div>
                ) : (
                  <WorldGrid worlds={myWorlds} current={worldId} viewer={viewerUserId} hosted={hostedOasis}
                    look={menuStyle} onVisit={handleSwitchWorld}
                    details={world => formatVisibility(world.visibility)} />
                )}
              </div>
            )
          })()}

          {/* ░▒▓ PUBLIC WORLDS TAB — other users' worlds, filtered by visibility ▓▒░ */}
          {tab === 'public' && publicFilter !== 'mine' && (() => {
            const filterVis = (world: WorldMeta): boolean => {
              const v = world.visibility
              if (world.id === WELCOME_HUB_WORLD_ID) return publicFilter === 'public'
              if (!v || v === 'private' || v === 'core' || v === 'template') return false
              if (publicFilter === 'public') return v === 'public'
              if (publicFilter === 'sandbox') return v === 'public_edit' || v === 'ffa'
              if (publicFilter === 'unlisted') return v === 'unlisted' || v === 'only-with-link' || v === 'unlisted_edit'
              return false
            }
            const publicWorlds = newestWorldsFirst(worldRegistry.filter(w => filterVis(w)))
            const orderedPublicWorlds = publicFilter === 'public' && multiplayer && !collabSite
              ? mergeDoorWorlds(orderPublicWorldsWithHomeFirst(publicWorlds, demoCopies), firstWorldDoorWorlds, worldId)
              : orderPublicWorldsWithHomeFirst(publicWorlds, demoCopies)
            const PILL = WORLD_PILLS
            return (
              <div className="mb-3 rounded-md border border-white/10 bg-white/5 p-2">
                <div className="mb-2 flex flex-wrap gap-1">
                  {PILL.map(p => <KitChip key={p.key} pressed={publicFilter === p.key} title={p.tip} onClick={() => choosePublicFilter(p.key)}>{p.label}</KitChip>)}
                  <div className="ml-auto text-[9px] uppercase tracking-[0.12em] text-white/40">{orderedPublicWorlds.length}</div>
                </div>
                {orderedPublicWorlds.length === 0 ? (
                  <div className="kit-hint py-4 text-center">No {(WORLD_PILLS.find(p => p.key === publicFilter)?.label || publicFilter).toLowerCase()} worlds to show.</div>
                ) : (
                  <WorldGrid worlds={orderedPublicWorlds} current={worldId} viewer={viewerUserId} hosted={hostedOasis}
                    look={menuStyle} onVisit={handleSwitchWorld}
                    details={world => {
                      if (multiplayer && !collabSite && isDemoDoorTargetId(world.id, demoCopies)) return ''
                      return (world.id === WELCOME_HUB_WORLD_ID ? 'Public' : formatVisibility(world.visibility))
                        + (world.ownerName ? ' · ' + world.ownerName : '')
                    }} />
                )}
              </div>
            )
          })()}

          {tab === 'this' && (
          <>
          {/* Scene controls (Sky / Ground / Lights / Paint / 3D Text) live in
              the Spellbook now — the rail's `Spells` button or `B`. */}

          {multiplayer && canEditSettings && (
          <div className="mb-3 rounded-md border border-white/10 bg-white/5 p-2" data-world-owner-settings="">
            <div className="mb-2 text-[10px] font-black uppercase tracking-[0.14em] text-white/55">Visibility</div>
            <div className="grid grid-cols-2 gap-1.5">
              {visibilityOptions.map(option => {
                const active = option.value === visibility || (option.value === 'unlisted' && isUnlistedVisibility)
                return (
                  <button
                    key={option.value}
                    onClick={() => handleVisibility(option.value)}
                    disabled={!canEditSettings || Boolean(busyLabel)}
                    className="rounded-md border px-2 py-2 text-left transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
                    style={{
                      borderColor: active ? 'rgba(103,232,249,0.62)' : 'rgba(255,255,255,0.10)',
                      background: active ? 'rgba(34,211,238,0.14)' : 'rgba(255,255,255,0.04)',
                    }}
                  >
                    <span className="block text-[10px] font-black uppercase tracking-[0.12em] text-white/85">{option.label}</span>
                    <span className="mt-0.5 block text-[9px] text-white/42">{option.note}</span>
                  </button>
                )
              })}
            </div>
            {isUnlistedVisibility && (
              <div
                className={`mt-2 rounded-md border px-2 py-1 ${!canEditSettings || busyLabel ? 'opacity-45' : ''}`}
                style={{ borderColor: unlistedFullAccess ? 'rgba(74,222,128,0.58)' : 'rgba(255,255,255,0.10)', background: unlistedFullAccess ? 'rgba(34,197,94,0.18)' : 'rgba(255,255,255,0.04)' }}
              >
                <KitToggle
                  checked={unlistedFullAccess}
                  onChange={next => handleVisibility(next ? 'unlisted_edit' : 'unlisted')}
                  disabled={!canEditSettings || Boolean(busyLabel)}
                  name="Full-access link"
                  label="Full-access link"
                  hint="anyone with this link can build"
                  accent="#4ade80"
                  data-world-full-access={unlistedFullAccess ? '1' : '0'}
                />
              </div>
            )}
            {/* ─═̷─ PvP toggle. Sandbox worlds default-on; others default-off. ─═̷─ */}
            <div
              className={`mt-2 rounded-md border px-2 py-1 ${!canEditSettings || busyLabel ? 'opacity-45' : ''}`}
              style={{ borderColor: pvpEnabled ? 'rgba(248,113,113,0.62)' : 'rgba(255,255,255,0.10)', background: pvpEnabled ? 'rgba(220,38,38,0.14)' : 'rgba(255,255,255,0.04)' }}
            >
              <KitToggle
                checked={pvpEnabled}
                onChange={next => { void handlePvpToggle(next) }}
                disabled={!canEditSettings || Boolean(busyLabel)}
                name="PvP combat"
                label="PvP combat"
                hint={pvpEnabled ? 'players can hit each other with bolts' : 'bolts pass through other players'}
                accent="#f87171"
                data-world-pvp={pvpEnabled ? '1' : '0'}
              />
            </div>
            <WorldArrivalCard
              worldSpawn={worldSpawn}
              saving={worldSpawnPending}
              disabled={!canEditSettings || Boolean(busyLabel)}
              onSetHere={handleSetArrivalHere}
              onGoThere={handleGoToArrival}
              onReset={handleResetArrival}
            />
          </div>
          )}

          <KitCard className="!p-2">
            <div className="flex gap-2">
              {qrCodeUrl && canCopyLink && (
                <button
                  type="button"
                  onClick={() => setQrExpanded(true)}
                  className="h-20 w-20 shrink-0 rounded-md border border-[color-mix(in_srgb,currentColor_15%,transparent)] bg-white p-1 transition hover:scale-[1.02]"
                  title="Fullscreen QR"
                >
                  <img
                    src={qrCodeUrl}
                    alt="World link QR code"
                    className="h-full w-full"
                  />
                </button>
              )}
              <div className="min-w-0 flex-1">
                <div className="break-all font-mono text-[10px] opacity-85">{worldUrl || 'World link unavailable'}</div>
                <div className="kit-hint mt-1 text-[9px] leading-3">Shareable when visibility is Unlisted, Public, or Sandbox.</div>
              </div>
            </div>
            <div className="mt-2 flex gap-2">
              <KitButton
                variant="primary"
                onClick={handleCopy}
                disabled={!canCopyLink}
                className="flex-1"
              >
                {copied ? 'Copied' : 'Copy link'}
              </KitButton>
              <KitButton
                onClick={() => worldUrl && window.open(worldUrl, '_blank', 'noopener,noreferrer')}
                disabled={!worldUrl}
              >
                Open
              </KitButton>
              <KitButton
                onClick={() => setQrExpanded(true)}
                disabled={!qrCodeUrl}
              >
                QR
              </KitButton>
            </div>
          </KitCard>

          {canEditSettings && (
          <KitCard className="mt-3 !p-2" data-world-owner-snapshots="">
            <div className="flex items-center gap-2">
              <KitChip
                pressed={snapshotsOpen}
                onClick={() => {
                  const next = !snapshotsOpen
                  setSnapshotsOpen(next)
                  if (next) void fetchSnapshots()
                }}
                disabled={!canEditSettings}
                className="flex-1 justify-start"
              >
                Snapshots
              </KitChip>
              <KitChip
                onClick={handleCreateSnapshot}
                disabled={!canEditSettings || Boolean(busyLabel)}
              >
                Save
              </KitChip>
            </div>
            {snapshotsOpen && (
              <div className="mt-2 space-y-1">
                {snapshotsLoading ? (
                  <div className="kit-hint">Loading snapshots...</div>
                ) : snapshots.length === 0 ? (
                  <div className="kit-hint">No snapshots yet.</div>
                ) : snapshots.map(snapshot => (
                  <KitCard key={snapshot.id} className="!flex items-center gap-2 !px-2 !py-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10px] opacity-85">
                        {new Date(snapshot.created_at).toLocaleString()}
                      </div>
                      <div className="kit-hint !mt-0 text-[9px] uppercase tracking-[0.1em]">
                        {snapshot.source} / {snapshot.object_count} obj
                      </div>
                    </div>
                    <KitChip
                      onClick={() => handleRestoreSnapshot(snapshot.id)}
                      disabled={Boolean(busyLabel)}
                    >
                      Restore
                    </KitChip>
                  </KitCard>
                ))}
              </div>
            )}
          </KitCard>
          )}

          {actionLogControl && (
            <div className="mt-3 rounded-md border border-amber-300/15 bg-amber-300/5 p-2">
              {actionLogControl}
            </div>
          )}

          {(canEditSettings || menuMessage || busyLabel) && (
          <div className="mt-3 flex items-center gap-2">
            {canEditSettings && (
              <KitChip
                tone="danger"
                onClick={() => setDeleteTarget(worldId)}
                disabled={!canEditSettings}
              >
                Delete world
              </KitChip>
            )}
            {menuMessage && <div className="kit-hint !mt-0 min-w-0 flex-1">{menuMessage}</div>}
            {busyLabel && <div className="kit-hint !mt-0 uppercase tracking-[0.12em]">{busyLabel}...</div>}
          </div>
          )}

          {!canCopyLink && (
            <div className="kit-hint mt-2 leading-relaxed">
              Private worlds need owner access. Public, Sandbox, and Unlisted worlds can be copied by visitors.
            </div>
          )}
          </>
          )}
          {!multiplayer && actionLogControl && (
            <div className="mt-1 rounded-md border border-amber-300/15 bg-amber-300/5 p-2">{actionLogControl}</div>
          )}
          </>)}
          </WorldMenuContents>
          </div>
        </div>
      )}

      <WorldPictureLightbox
        world={lightboxWorld}
        viewer={viewerUserId}
        hosted={hostedOasis}
        look={menuStyle}
        canRetake={!hostedOasis && canEditSettings && !multiplayer && lightboxWorld?.id === worldId}
        onClose={() => setLightboxWorld(null)}
      />

      {qrExpanded && qrCodeUrl && worldUrl && (
        <div
          className="fixed inset-0 z-[calc(var(--z-dialog)_+_20)] flex items-center justify-center bg-black/90 p-4 backdrop-blur-md"
          onClick={() => setQrExpanded(false)}
        >
          <div
            data-kit-style={menuStyle}
            className="kit-panel relative flex w-full max-w-[min(92vw,780px)] flex-col items-center p-4 shadow-2xl"
            onClick={event => event.stopPropagation()}
          >
            <button
              type="button"
              data-kit-style={menuStyle}
              onClick={() => setQrExpanded(false)}
              className="kit-close absolute right-3 top-3 flex h-10 w-10 items-center justify-center"
              aria-label="Close QR"
            >
              ✕
            </button>
            <img
              src={qrCodeUrl}
              alt="World link QR code"
              className="mt-10 aspect-square w-full max-w-[min(68vh,640px)] rounded-lg border border-[color-mix(in_srgb,currentColor_15%,transparent)] bg-white p-3"
            />
            <KitCard className="mt-4 w-full break-normal [overflow-wrap:anywhere] text-center font-mono text-2xl font-black leading-tight sm:text-4xl">
              {linkCode ? (
                <>{worldUrl.slice(0, -linkCode.length)}<wbr /><span className="inline-block whitespace-nowrap">{linkCode}</span></>
              ) : worldUrl}
            </KitCard>
            <div className="mt-3 flex w-full max-w-md gap-2">
              <KitButton
                variant="primary"
                onClick={() => { void handleCopy() }}
                className="flex-1 !py-3"
              >
                {copied ? 'Copied' : 'Copy'}
              </KitButton>
              <KitButton
                onClick={() => window.open(worldUrl, '_blank', 'noopener,noreferrer')}
                className="flex-1 !py-3"
              >
                Open
              </KitButton>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && deleteTarget === worldId && (
        <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div data-kit-style={menuStyle} className="kit-panel w-full max-w-sm p-5 shadow-2xl">
            <div className="kit-panel-title text-sm">Delete {worldName}?</div>
            <p className="kit-hint mt-2 text-xs leading-relaxed">
              {worldDeleteWarning(deleteTarget === worldId)}
            </p>
            <div className="mt-4 flex gap-2">
              <KitButton
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="flex-1"
              >
                Cancel
              </KitButton>
              <KitButton
                variant="danger"
                disabled={deleting}
                onClick={handleDeleteWorld}
                className="flex-1"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </KitButton>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
