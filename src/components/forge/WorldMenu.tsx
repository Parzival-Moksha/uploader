'use client'

import { PartyTile } from './PartyTile'
import { useContext, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { KitButton, KitChip, useKitStyle } from '@/components/ui-kit'
import { useMindcraftLook } from '@/components/village/mindcraft-look'

import { useOasisStore } from '@/store/oasisStore'
import { useAudioManager } from '@/lib/audio-manager'
import { useUILayer } from '@/lib/input-manager'
import { exportWorld, importWorld, type WorldMeta } from '@/lib/forge/world-persistence'
import { SettingsContext } from '@/components/scene-lib'
import { getViewerUserIdClient } from '@/lib/viewer-identity-client'
import { ensureViewerCookie, VIEWER_IDENTITY_EVENT } from '@/lib/viewer-identity-bootstrap'
import { useClientOasisMode, useOasisCapabilities } from '@/lib/oasis-mode-client'
import { WELCOME_HUB_WORLD_ID } from '@/lib/portal-gates'
import { travelToWorld } from '@/lib/world-travel-exit'

import { GameMenuButton } from './GameMenuButton'
import { useLayer } from '@/lib/ui-kit/layers'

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
    case 'unlisted_edit':
      return 'Unlisted Sandbox'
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
 * The World menu (the owner, 27 Nov). Local Oasis: a world selector at the top of the screen: New World big, Import
 * and Export (this world) small beside it, the list of his worlds; no stats, visibility, wizards or PvP (it is just
 * him). Multiplayer (the deployed Oasis, the Innkeeper's): two tabs, World info (what This World showed) and Worlds
 * (Public, Free for all, Unlisted, Mine). One component; `variant` forces one, else the Oasis mode decides.
 */
export function WorldMenu({ actionLogControl, variant }: { actionLogControl?: ReactNode; variant?: 'local' | 'multiplayer' }) {
  useMindcraftLook() // the frame's stylesheet
  const menuStyle = useKitStyle()
  const [isOpen, setIsOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editName, setEditName] = useState('')
  const [editIcon, setEditIcon] = useState('')
  const [busyLabel, setBusyLabel] = useState<string | null>(null)
  const [menuMessage, setMenuMessage] = useState<string | null>(null)
  const [snapshotsOpen, setSnapshotsOpen] = useState(false)
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([])
  const [snapshotsLoading, setSnapshotsLoading] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [newWorldOpen, setNewWorldOpen] = useState(false)
  const [newWorldName, setNewWorldName] = useState('')
  const [newWorldIcon, setNewWorldIcon] = useState('O')
  const [likeOverride, setLikeOverride] = useState<{ worldId: string; liked: boolean; likeCount: number } | null>(null)
  const [worldWizards, setWorldWizards] = useState<WorldWizardEntry[]>([])
  const [wizardsLoading, setWizardsLoading] = useState(false)
  const [wizardsError, setWizardsError] = useState<string | null>(null)
  const [expandedWizardSessionId, setExpandedWizardSessionId] = useState<string | null>(null)
  const [shortCodeOverride, setShortCodeOverride] = useState<{ worldId: string; shortCode: string } | null>(null)
  const [qrExpanded, setQrExpanded] = useState(false)
  // ░▒▓ 3-tab world menu: This World / My Worlds / Public Worlds ▓▒░
  // Multiplayer opens on Worlds (the owner, 28 Nov: World info "is not the one we need to show by default"); local ignores it.
  const [worldTab, setWorldTab] = useState<'this' | 'my' | 'public'>('public')
  // Within Public Worlds, filter pills for visibility tier.
  const [publicFilter, setPublicFilter] = useState<'public' | 'sandbox' | 'unlisted' | 'mine'>('sandbox')
  // Viewer identity may be corrected by /api/viewer/me after mount.
  // In local mode, stale viewer-* cookies collapse back to local-user.
  const [viewerUserId, setViewerUserId] = useState(() => getViewerUserIdClient())
  const oasisMode = useClientOasisMode()
  const multiplayer = variant ? variant === 'multiplayer' : oasisMode !== 'local'
  // Local: only the world list. Multiplayer: World info ('this') or Worlds ('public', its pills include Mine).
  const tab: 'this' | 'my' | 'public' = multiplayer ? (worldTab === 'my' ? 'public' : worldTab) : 'my'
  const capabilities = useOasisCapabilities()
  const menuRef = useRef<HTMLDivElement>(null)
  const importInputRef = useRef<HTMLInputElement>(null)
  useUILayer('world-menu', isOpen)
  // The place layer (src/lib/ui-kit/layers.ts): Esc closes World when it is the topmost thing.
  useLayer('world-menu', 'place', isOpen, () => setIsOpen(false))
  const { settings, updateSetting, rp1Locked } = useContext(SettingsContext)
  const playClick = () => useAudioManager.getState().play('buttonClick')

  const activeWorldId = useOasisStore(s => s.activeWorldId)
  const worldRegistry = useOasisStore(s => s.worldRegistry)
  const isViewMode = useOasisStore(s => s.isViewMode)
  const viewingWorldId = useOasisStore(s => s.viewingWorldId)
  const viewingWorldMeta = useOasisStore(s => s.viewingWorldMeta)
  const refreshWorldRegistry = useOasisStore(s => s.refreshWorldRegistry)
  const deleteWorldById = useOasisStore(s => s.deleteWorldById)
  const loadWorldState = useOasisStore(s => s.loadWorldState)
  const switchWorld = useOasisStore(s => s.switchWorld)
  const createNewWorld = useOasisStore(s => s.createNewWorld)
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
  const ownedMeta = worldRegistry.find(world => world.id === activeWorldId)
  const meta = isViewMode && viewingWorldMeta ? viewingWorldMeta : ownedMeta
  const worldName = meta?.name || 'Current world'
  const displayWorldName = worldName.length > 100 ? `${worldName.slice(0, 100).trimEnd()}...` : worldName
  const worldIcon = meta?.icon || 'O'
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
  const canEditSettings = Boolean(meta?.canEditSettings && !isViewMode)
  const canUseCoreVisibility = capabilities.mode === 'local' || capabilities.admin
  const visibilityOptions = useMemo(
    () => canUseCoreVisibility ? [...BASE_VISIBILITY_OPTIONS, CORE_VISIBILITY_OPTION] : BASE_VISIBILITY_OPTIONS,
    [canUseCoreVisibility],
  )
  const canCopyLink = Boolean(worldId && (SHAREABLE_VISIBILITIES.has(visibility || '') || meta?.canEditSettings || meta?.canWrite))
  const shortCode = shortCodeOverride?.worldId === worldId ? shortCodeOverride.shortCode : meta?.shortCode
  // Not on the hosted Oasis for now: its short codes redirect through the page server's origin, which is being fixed
  // (Merge Goat, 28 Nov: /2776 went to 127.0.0.1, and /demo loops). The direct /w/<id> link and its QR land fine.
  const shortLinkEligible = Boolean(worldId && visibility && SHAREABLE_VISIBILITIES.has(visibility) && capabilities.mode === 'local')

  const worldUrl = useMemo(() => {
    if (typeof window === 'undefined' || !worldId) return ''
    if (shortLinkEligible && shortCode) return `${window.location.origin}${OASIS_BASE}/${encodeURIComponent(shortCode)}`
    return `${window.location.origin}${OASIS_BASE}/w/${encodeURIComponent(worldId)}`
  }, [shortCode, shortLinkEligible, worldId])
  const qrCodeUrl = useMemo(() => {
    if (!worldUrl) return ''
    return `https://api.qrserver.com/v1/create-qr-code/?size=132x132&margin=10&data=${encodeURIComponent(worldUrl)}`
  }, [worldUrl])
  const qrCodeLargeUrl = useMemo(() => {
    if (!worldUrl) return ''
    return `https://api.qrserver.com/v1/create-qr-code/?size=720x720&margin=18&data=${encodeURIComponent(worldUrl)}`
  }, [worldUrl])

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
    if (!isOpen) setQrExpanded(false)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen || tab !== 'this' || !worldId || !shortLinkEligible || shortCode) return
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
        setShortCodeOverride({ worldId, shortCode: json.shortCode })
        window.__oasisWorldShortCodes = { ...(window.__oasisWorldShortCodes || {}), [worldId]: json.shortCode }
        const longPath = `${OASIS_BASE}/w/${encodeURIComponent(worldId)}`
        const shortPath = `${OASIS_BASE}/${encodeURIComponent(json.shortCode)}`
        if (window.location.pathname === longPath && typeof window.history?.replaceState === 'function') {
          try { window.history.replaceState({}, '', shortPath + window.location.search + window.location.hash) } catch {}
        }
        refreshWorldRegistry()
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isOpen, refreshWorldRegistry, shortCode, shortLinkEligible, worldId, worldTab])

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
        body: JSON.stringify({ name: editName.trim(), icon: editIcon.trim() || 'O' }),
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
      const response = await fetch(`${OASIS_BASE}/api/worlds/${encodeURIComponent(worldId)}/visibility`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visibility: nextVisibility }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      refreshWorldRegistry()
      setMenuMessage(`Visibility set to ${formatVisibility(nextVisibility)}.`)
    } catch {
      setMenuMessage('Could not change visibility.')
    } finally {
      setBusyLabel(null)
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
    if (!worldId || !canEditSettings) return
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
    if (!worldId || !canEditSettings) return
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

  const handleDeleteWorld = () => {
    if (!worldId || !canEditSettings) return
    deleteWorldById(worldId)
    setDeleteOpen(false)
    setIsOpen(false)
  }

  const handleSwitchWorld = (nextWorldId: string) => {
    if (!nextWorldId || nextWorldId === activeWorldId) return
    playClick()
    // Through a portal he walks into (WorldTravelDirector), or the plain switch when that is off or can't run.
    travelToWorld(nextWorldId, worldRegistry.find(world => world.id === nextWorldId)?.name)
    setIsOpen(false)
  }

  const handleCreateWorld = () => {
    const name = newWorldName.trim()
    if (!name) return
    playClick()
    createNewWorld(name, newWorldIcon.trim() || 'O')
    setNewWorldName('')
    setNewWorldIcon('O')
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
        data-oasis-tooltip="World"
        className="oasis-tooltip"
        label="World"
        marker={worldIcon}
        accent="#22D3EE"
        active={isOpen}
      />

      {isOpen && (
        <div
          data-ui-panel
          // A kit panel: it wears the one menu style (Settings' top right), like every menu (ui-kit).
          data-kit-style={menuStyle}
          style={{ display: 'block' }}
          className="kit-panel fixed left-[166px] top-4 z-[var(--z-place)] max-h-[calc(100vh-32px)] w-[410px] overflow-y-auto px-1 pb-1 pt-0 font-mono text-white max-[700px]:fixed max-[700px]:left-2 max-[700px]:right-2 max-[700px]:top-[58px] max-[700px]:ml-0 max-[700px]:max-h-[calc(100vh-70px)] max-[700px]:w-auto max-[700px]:p-2"
          onMouseDown={event => event.stopPropagation()}
        >
          <style>{`
            @keyframes oasisLikedButtonPulse {
              0%, 100% { box-shadow: 0 0 10px rgba(244,114,182,0.20), inset 0 0 0 rgba(244,114,182,0); }
              50% { box-shadow: 0 0 24px rgba(244,114,182,0.72), inset 0 0 10px rgba(244,114,182,0.20); }
            }
          `}</style>
          {/* A way out on a phone (P0, 28 Nov, people handed phones at the event were stuck): there this panel covers the
              screen from just under the Menu button and every rail button below it, a phone has no Esc, and "click
              outside" leaves only the Menu button. Checked on the deployed Oasis as an iPhone: no close control in view.
              Sticky, so scrolling the panel never hides it; 44 px for a finger. Desktop keeps Esc and click-outside. */}
          <div className="sticky top-0 z-10 -mx-2 -mt-2 mb-2 hidden justify-end px-2 py-1.5 max-[700px]:flex" style={{ background: 'linear-gradient(180deg, rgba(8,8,12,0.92) 70%, rgba(8,8,12,0))' }}>
            <KitButton onClick={() => setIsOpen(false)} aria-label="Close the world menu" className="!min-h-[44px] !px-5">
              Close ✕
            </KitButton>
          </div>
          {/* Parties on this Wi-Fi: join one in a click, or host one (PartyTile.tsx). */}
          <PartyTile />
          <div className="flex items-start gap-3 border-b border-white/10 pb-3">
            <button
              type="button"
              disabled={!canEditSettings}
              onClick={() => setEditOpen(open => !open)}
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-cyan-300/25 bg-cyan-300/10 text-2xl transition hover:bg-cyan-300/15 disabled:cursor-default"
              title={canEditSettings ? 'Edit world name' : undefined}
            >
              {worldIcon}
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 whitespace-normal break-words text-sm font-black uppercase leading-5 tracking-[0.12em]" title={worldName}>{displayWorldName}</div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {canEditSettings && (
                    <button
                      onClick={() => setEditOpen(open => !open)}
                      className="rounded border border-white/10 bg-white/5 px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-white/60 transition hover:bg-white/10 hover:text-white"
                    >
                      Edit
                    </button>
                  )}
                  <label className={`flex items-center gap-2 text-[15px] font-black uppercase tracking-[0.08em] ${rp1Locked ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'}`}>
                    <span className={!settings.rp1Mode ? 'text-emerald-200 drop-shadow-[0_0_8px_rgba(16,185,129,0.95)]' : 'text-white/30'}>
                      Build
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.rp1Mode}
                      disabled={rp1Locked}
                      onChange={event => updateSetting('rp1Mode', event.target.checked)}
                      className="sr-only"
                    />
                    <span className={`relative h-5 w-10 rounded-full border shadow-inner transition ${settings.rp1Mode ? 'border-emerald-200/65 bg-emerald-950/70 shadow-[0_0_14px_rgba(16,185,129,0.34)]' : 'border-emerald-200/45 bg-stone-950'}`}>
                      <span
                        className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full border border-emerald-100/40 bg-stone-700 transition"
                        style={{
                          transform: settings.rp1Mode ? 'translateX(20px)' : 'translateX(0)',
                          background: settings.rp1Mode ? '#6ee7b7' : undefined,
                        }}
                      />
                    </span>
                    <span className={settings.rp1Mode ? 'text-emerald-200 drop-shadow-[0_0_8px_rgba(16,185,129,0.95)]' : 'text-white/30'}>
                      Play
                    </span>
                  </label>
                </div>
              </div>
              {multiplayer && <div className="mt-1 text-[10px] uppercase tracking-[0.14em] text-cyan-100/60">{visibilityLabel}</div>}
              {multiplayer && <div className="mt-2 flex items-center gap-2 text-[11px] text-white/75">
                {ownerAvatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={ownerAvatar} alt="" className="h-6 w-6 rounded-full object-cover" referrerPolicy="no-referrer" />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white/10 bg-white/10 text-[10px]">
                    {(ownerName[0] || '?').toUpperCase()}
                  </span>
                )}
                <span className="shrink-0 text-white/45">Author:</span>
                <span className="min-w-0 truncate">{ownerName}</span>
                <span className="shrink-0 text-cyan-200/75">Lv {ownerLevel}</span>
              </div>}
            </div>
          </div>

          {editOpen && canEditSettings && (
            <div className="mt-3 rounded-md border border-white/10 bg-white/5 p-2">
              <div className="flex gap-2">
                <input
                  value={editIcon}
                  onChange={event => setEditIcon(event.target.value.slice(0, 4))}
                  className="w-12 rounded border border-white/10 bg-black/40 px-2 py-2 text-center text-sm text-white outline-none focus:border-cyan-300/50"
                  aria-label="World icon"
                />
                <input
                  value={editName}
                  onChange={event => setEditName(event.target.value)}
                  className="min-w-0 flex-1 rounded border border-white/10 bg-black/40 px-2 py-2 text-[11px] text-white outline-none focus:border-cyan-300/50"
                  aria-label="World name"
                />
                <button
                  onClick={handleSaveMetadata}
                  disabled={Boolean(busyLabel) || !editName.trim()}
                  className="rounded border border-cyan-300/25 bg-cyan-300/10 px-3 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-cyan-100 transition hover:bg-cyan-300/20 disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {/* ░▒▓ TAB BAR — multiplayer only: World info / Worlds ▓▒░ */}
          {multiplayer && <div className="mt-3 flex gap-1 border-b border-white/10 pb-2 text-[10px] font-black uppercase tracking-[0.12em]">
            {([
              { key: 'public' as const, label: 'Worlds' },
              { key: 'this' as const, label: 'World info' },
            ]).map(tab => {
              const active = worldTab === tab.key || (tab.key === 'public' && worldTab === 'my')
              return (
                <button
                  key={tab.key}
                  onClick={() => setWorldTab(tab.key)}
                  className="flex-1 rounded-t-md border-b px-2 py-1.5 transition-colors"
                  style={{
                    borderColor: active ? 'rgba(103,232,249,0.7)' : 'transparent',
                    color: active ? 'rgba(207,250,254,0.95)' : 'rgba(255,255,255,0.45)',
                    background: active ? 'rgba(34,211,238,0.10)' : 'transparent',
                  }}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>}

          {tab === 'this' && (
          <div className="grid grid-cols-4 gap-2 py-3 text-center">
            <div className="rounded-md border border-white/10 bg-white/5 px-2 py-2">
              <div className="text-sm font-black text-cyan-100">{objectCount}</div>
              <div className="mt-0.5 text-[9px] uppercase tracking-[0.12em] text-white/45">objects</div>
            </div>
            <div className="rounded-md border border-white/10 bg-white/5 px-2 py-2">
              <div className="text-sm font-black text-cyan-100">{visitCount}</div>
              <div className="mt-0.5 text-[9px] uppercase tracking-[0.12em] text-white/45">visits</div>
            </div>
            <div className="rounded-md border border-white/10 bg-white/5 px-2 py-2">
              <div className="text-sm font-black text-cyan-100">{ownerAura}</div>
              <div className="mt-0.5 text-[9px] uppercase tracking-[0.12em] text-white/45">aura</div>
            </div>
            <button
              type="button"
              onClick={handleLikeToggle}
              disabled={!worldId || Boolean(busyLabel)}
              className="rounded-md border px-2 py-2 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                borderColor: likedByViewer ? 'rgba(244,114,182,0.62)' : 'rgba(255,255,255,0.10)',
                background: likedByViewer ? 'rgba(219,39,119,0.16)' : 'rgba(255,255,255,0.05)',
                animation: likedByViewer ? undefined : 'oasisLikedButtonPulse 1.6s ease-in-out infinite',
              }}
            >
              <div className="text-sm font-black text-cyan-100">{likeCount}</div>
              <div className="mt-0.5 text-[9px] uppercase tracking-[0.12em] text-white/45">{likedByViewer ? 'liked' : 'likes'}</div>
            </button>
          </div>
          )}

          {/* ░▒▓ WIZARDS — live room roster for the current world ▓▒░ */}
          {tab === 'this' && (
            <div className="mb-3 rounded-md border border-white/10 bg-white/5 p-2">
              <div className="mb-2 flex items-center gap-2">
                <div className="min-w-0 flex-1 text-[10px] font-black uppercase tracking-[0.14em] text-white/55">
                  Wizards
                </div>
                <div className="rounded border border-cyan-300/20 bg-cyan-300/10 px-2 py-0.5 text-[9px] font-black text-cyan-100">
                  {wizardsLoading ? '...' : worldWizards.length}
                </div>
              </div>
              {wizardsError === 'offline' ? (
                <div className="rounded border border-white/10 bg-black/25 px-2 py-2 text-[10px] text-white/40">
                  Room roster appears when multiplayer is connected.
                </div>
              ) : worldWizards.length === 0 ? (
                <div className="rounded border border-white/10 bg-black/25 px-2 py-2 text-[10px] text-white/40">
                  {wizardsLoading ? 'Loading roster...' : 'No other wizards visible yet.'}
                </div>
              ) : (
                <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                  {worldWizards.map(wizard => {
                    const expanded = expandedWizardSessionId === wizard.sessionId
                    const avatar = wizard.profileAvatarUrl || wizard.avatarUrl
                    return (
                      <button
                        key={wizard.sessionId}
                        type="button"
                        onClick={() => setExpandedWizardSessionId(expanded ? null : wizard.sessionId)}
                        className="w-full rounded-md border border-white/10 bg-black/25 px-2 py-1.5 text-left transition hover:bg-white/10"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded border border-white/10 bg-white/10 text-[10px] font-black uppercase text-white"
                            style={{ borderColor: wizard.color || 'rgba(255,255,255,0.10)' }}
                          >
                            {avatar ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={avatar} alt="" className="h-full w-full object-cover" />
                            ) : (
                              wizard.displayName.slice(0, 1) || 'W'
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] font-black text-white/80">{wizard.displayName}</span>
                            <span className="block text-[9px] uppercase tracking-[0.1em] text-white/35">
                              {wizard.animState || 'idle'} - {formatWizardSeenAt(wizard.updatedAt)}
                            </span>
                          </span>
                        </span>
                        {expanded && (
                          <span className="mt-2 block rounded border border-cyan-300/10 bg-cyan-300/5 px-2 py-1.5 text-[9px] leading-4 text-cyan-50/65">
                            <span className="block truncate">player {wizard.playerId}</span>
                            <span className="block truncate">session {wizard.sessionId}</span>
                            {wizard.position && (
                              <span className="block">pos {wizard.position.map(value => value.toFixed(1)).join(', ')}</span>
                            )}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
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
            const myWorlds = worldRegistry.filter(w =>
              w.id !== WELCOME_HUB_WORLD_ID
              && (isLocal || w.ownedByViewer === true || w.userId === viewerUserId),
            )
            return (
              <div className="mb-3 mt-3">
                {multiplayer && publicFilter === 'mine' && (
                  <div className="mb-2 flex flex-wrap gap-1">
                    {WORLD_PILLS.map(p => <KitChip key={p.key} pressed={publicFilter === p.key} title={p.tip} onClick={() => setPublicFilter(p.key)}>{p.label}</KitChip>)}
                  </div>
                )}
                <input ref={importInputRef} type="file" accept=".json,application/json" className="hidden" onChange={handleImportWorldFile} />
                {!isViewMode && (
                  <KitButton variant="primary" className="w-full !py-3 !text-[15px]" data-world-new onClick={() => setNewWorldOpen(open => !open)}>
                    ✦ New World
                  </KitButton>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5" data-world-small-actions>
                  <KitChip onClick={() => importInputRef.current?.click()} title="Bring in a world from a .json file">Import</KitChip>
                  {ownedMeta && !isViewMode && <KitChip onClick={() => handleExportWorld(ownedMeta)} title={`Save ${worldName} as a .json file`}>Export this world</KitChip>}
                  {!multiplayer && canEditSettings && (
                    <KitChip pressed={snapshotsOpen} onClick={() => { const next = !snapshotsOpen; setSnapshotsOpen(next); if (next) void fetchSnapshots() }} title="Saved states of this world">Snapshots</KitChip>
                  )}
                  {!multiplayer && canEditSettings && <KitChip tone="danger" onClick={() => setDeleteOpen(true)} title={`Delete ${worldName}`}>Delete</KitChip>}
                  {busyLabel && <span className="kit-hint !mt-0">{busyLabel}…</span>}
                </div>
                {menuMessage && <div className="kit-hint mt-1">{menuMessage}</div>}
                {!multiplayer && snapshotsOpen && (
                  <div className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
                    <div className="flex justify-end"><KitChip onClick={handleCreateSnapshot} disabled={Boolean(busyLabel)}>Save a snapshot now</KitChip></div>
                    {snapshotsLoading ? <div className="kit-hint">Loading snapshots…</div>
                      : snapshots.length === 0 ? <div className="kit-hint">No snapshots yet.</div>
                      : snapshots.map(snapshot => (
                        <div key={snapshot.id} className="flex items-center gap-2 rounded border border-white/10 bg-black/30 px-2 py-1.5">
                          <div className="min-w-0 flex-1 text-[11px]">{new Date(snapshot.created_at).toLocaleString()} · {snapshot.object_count} objects</div>
                          <KitChip onClick={() => handleRestoreSnapshot(snapshot.id)} disabled={Boolean(busyLabel)}>Restore</KitChip>
                        </div>
                      ))}
                  </div>
                )}
                {newWorldOpen && (
                  <div className="mt-2 flex gap-2">
                    <input
                      value={newWorldIcon}
                      onChange={event => setNewWorldIcon(event.target.value.slice(0, 4))}
                      className="w-12 rounded border border-white/10 bg-black/40 px-2 py-2 text-center text-sm text-white outline-none focus:border-cyan-300/50"
                      aria-label="New world icon"
                    />
                    <input
                      value={newWorldName}
                      autoFocus
                      onChange={event => setNewWorldName(event.target.value)}
                      onKeyDown={event => { if (event.key === 'Enter') handleCreateWorld() }}
                      className="min-w-0 flex-1 rounded border border-white/10 bg-black/40 px-2 py-2 text-[12px] text-white outline-none focus:border-cyan-300/50"
                      aria-label="New world name"
                      placeholder="Name your world"
                    />
                    <KitButton variant="primary" onClick={handleCreateWorld} disabled={!newWorldName.trim()}>Create</KitButton>
                  </div>
                )}
                <div className="kit-label mb-1 mt-3">{multiplayer ? 'Mine' : 'My worlds'} · {myWorlds.length}</div>
                <div className="max-h-[44vh] space-y-1 overflow-y-auto pr-1">
                  {myWorlds.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-white/50">No worlds yet. Press New World to start one.</div>
                  ) : myWorlds.map(world => {
                    const active = world.id === activeWorldId
                    return (
                      <div key={world.id} className="flex items-stretch gap-1">
                        <button
                          onClick={() => handleSwitchWorld(world.id)}
                          disabled={active}
                          className="flex min-w-0 flex-1 items-center gap-2 rounded-md border px-2 py-1.5 text-left transition hover:bg-white/10 disabled:cursor-default"
                          style={{
                            borderColor: active ? 'rgba(103,232,249,0.46)' : 'rgba(255,255,255,0.08)',
                            background: active ? 'rgba(34,211,238,0.12)' : 'rgba(0,0,0,0.22)',
                          }}
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/10 bg-white/10 text-sm">{world.icon || 'O'}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] font-black uppercase tracking-[0.1em] text-white/85">{world.name}</span>
                            {multiplayer && <span className="mt-0.5 block text-[9px] uppercase tracking-[0.1em] text-white/35">{formatVisibility(world.visibility)}</span>}
                          </span>
                          {active && <span className="text-[9px] font-black uppercase tracking-[0.12em] text-cyan-100/70">here</span>}
                        </button>
                      </div>
                    )
                  })}
                </div>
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
            const publicWorlds = worldRegistry.filter(w => filterVis(w))
            const PILL = WORLD_PILLS
            return (
              <div className="mb-3 rounded-md border border-white/10 bg-white/5 p-2">
                <div className="mb-2 flex flex-wrap gap-1">
                  {PILL.map(p => <KitChip key={p.key} pressed={publicFilter === p.key} title={p.tip} onClick={() => setPublicFilter(p.key)}>{p.label}</KitChip>)}
                  <div className="ml-auto text-[9px] uppercase tracking-[0.12em] text-white/40">{publicWorlds.length}</div>
                </div>
                <div className="max-h-[44vh] space-y-1 overflow-y-auto pr-1">
                  {publicWorlds.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-white/50">No {(WORLD_PILLS.find(p => p.key === publicFilter)?.label || publicFilter).toLowerCase()} worlds to show.</div>
                  ) : publicWorlds.map(world => {
                    const active = world.id === activeWorldId
                    return (
                      <button
                        key={world.id}
                        onClick={() => handleSwitchWorld(world.id)}
                        disabled={active}
                        className="flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left transition hover:bg-white/10 disabled:cursor-default"
                        style={{
                          borderColor: active ? 'rgba(103,232,249,0.46)' : 'rgba(255,255,255,0.08)',
                          background: active ? 'rgba(34,211,238,0.12)' : 'rgba(0,0,0,0.22)',
                        }}
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/10 bg-white/10 text-sm">{world.icon || 'O'}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11px] font-black uppercase tracking-[0.1em] text-white/80">{world.name}</span>
                          <span className="mt-0.5 block text-[9px] uppercase tracking-[0.1em] text-white/35">
                            {world.id === WELCOME_HUB_WORLD_ID ? 'Public' : formatVisibility(world.visibility)}{world.ownerName ? ` · ${world.ownerName}` : ''}
                          </span>
                        </span>
                        {active && <span className="text-[9px] font-black uppercase tracking-[0.12em] text-cyan-100/70">here</span>}
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })()}

          {tab === 'this' && (
          <>
          {/* Scene controls (Sky / Ground / Lights / Paint / 3D Text) live in
              the Spellbook now — the rail's `Spells` button or `B`. */}

          <div className="mb-3 rounded-md border border-white/10 bg-white/5 p-2">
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
              <button
                type="button"
                onClick={() => handleVisibility(unlistedFullAccess ? 'unlisted' : 'unlisted_edit')}
                disabled={!canEditSettings || Boolean(busyLabel)}
                className="mt-2 flex w-full items-center justify-between gap-3 rounded-md border px-2 py-2 text-left transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
                style={{
                  borderColor: unlistedFullAccess ? 'rgba(74,222,128,0.58)' : 'rgba(255,255,255,0.10)',
                  background: unlistedFullAccess ? 'rgba(34,197,94,0.35)' : 'rgba(255,255,255,0.08)',
                }}
              >
                <span className="min-w-0">
                  <span className="block text-[10px] font-black uppercase tracking-[0.12em] text-white/85">Full-access link</span>
                  <span className="mt-0.5 block text-[9px] text-white/42">anyone with this link can build</span>
                </span>
                <span
                  className="relative h-5 w-9 shrink-0 rounded-full border transition"
                  style={{
                    borderColor: unlistedFullAccess ? 'rgba(134,239,172,0.75)' : 'rgba(255,255,255,0.16)',
                    background: unlistedFullAccess ? 'rgba(34,197,94,0.35)' : 'rgba(255,255,255,0.08)',
                  }}
                >
                  <span
                    className="absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white transition"
                    style={{ left: unlistedFullAccess ? '18px' : '3px' }}
                  />
                </span>
              </button>
            )}
            {/* ─═̷─ PvP toggle. Sandbox worlds default-on; others default-off. ─═̷─ */}
            <button
              type="button"
              onClick={() => handlePvpToggle(!pvpEnabled)}
              disabled={!canEditSettings || Boolean(busyLabel)}
              className="mt-2 flex w-full items-center justify-between gap-3 rounded-md border px-2 py-2 text-left transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
              style={{
                borderColor: pvpEnabled ? 'rgba(248,113,113,0.62)' : 'rgba(255,255,255,0.10)',
                background: pvpEnabled ? 'rgba(220,38,38,0.16)' : 'rgba(255,255,255,0.04)',
              }}
            >
              <span className="min-w-0">
                <span className="block text-[10px] font-black uppercase tracking-[0.12em] text-white/85">PvP combat</span>
                <span className="mt-0.5 block text-[9px] text-white/42">{pvpEnabled ? 'players can hit each other with bolts' : 'bolts pass through other players'}</span>
              </span>
              <span
                className="relative h-5 w-9 shrink-0 rounded-full border transition"
                style={{
                  borderColor: pvpEnabled ? 'rgba(252,165,165,0.78)' : 'rgba(255,255,255,0.16)',
                  background: pvpEnabled ? 'rgba(220,38,38,0.42)' : 'rgba(255,255,255,0.08)',
                }}
              >
                <span
                  className="absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white transition"
                  style={{ left: pvpEnabled ? '18px' : '3px' }}
                />
              </span>
            </button>
          </div>

          <div className="rounded-md border border-cyan-300/15 bg-cyan-300/5 p-2">
            <div className="flex gap-2">
              {qrCodeUrl && canCopyLink && (
                <button
                  type="button"
                  onClick={() => setQrExpanded(true)}
                  className="h-20 w-20 shrink-0 rounded-md border border-white/10 bg-white p-1 transition hover:scale-[1.02]"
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
                <div className="break-all text-[10px] text-cyan-50/70">{worldUrl || 'World link unavailable'}</div>
                <div className="mt-1 text-[9px] leading-3 text-cyan-100/42">Shareable when visibility is Unlisted, Public, or Sandbox.</div>
              </div>
            </div>
            <div className="mt-2 flex gap-2">
              <button
                onClick={handleCopy}
                disabled={!canCopyLink}
                className="flex-1 rounded-md border border-cyan-300/25 bg-cyan-300/10 px-3 py-2 text-[10px] font-black uppercase tracking-[0.14em] text-cyan-100 transition hover:bg-cyan-300/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {copied ? 'Copied' : 'Copy link'}
              </button>
              <button
                onClick={() => worldUrl && window.open(worldUrl, '_blank', 'noopener,noreferrer')}
                disabled={!worldUrl}
                className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-black uppercase tracking-[0.14em] text-white/75 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Open
              </button>
              <button
                onClick={() => setQrExpanded(true)}
                disabled={!canCopyLink || !worldUrl}
                className="rounded-md border border-white/10 bg-white/5 px-3 py-2 text-[10px] font-black uppercase tracking-[0.14em] text-white/75 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                QR
              </button>
            </div>
          </div>

          <div className="mt-3 rounded-md border border-white/10 bg-white/5 p-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  const next = !snapshotsOpen
                  setSnapshotsOpen(next)
                  if (next) void fetchSnapshots()
                }}
                disabled={!canEditSettings}
                className="flex-1 rounded border border-white/10 bg-white/5 px-3 py-2 text-left text-[10px] font-black uppercase tracking-[0.14em] text-white/70 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Snapshots
              </button>
              <button
                onClick={handleCreateSnapshot}
                disabled={!canEditSettings || Boolean(busyLabel)}
                className="rounded border border-emerald-300/25 bg-emerald-300/10 px-3 py-2 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-100 transition hover:bg-emerald-300/20 disabled:opacity-40"
              >
                Save
              </button>
            </div>
            {snapshotsOpen && (
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto pr-1">
                {snapshotsLoading ? (
                  <div className="text-[10px] text-white/45">Loading snapshots...</div>
                ) : snapshots.length === 0 ? (
                  <div className="text-[10px] text-white/45">No snapshots yet.</div>
                ) : snapshots.map(snapshot => (
                  <div key={snapshot.id} className="flex items-center gap-2 rounded border border-white/10 bg-black/30 px-2 py-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10px] text-white/70">
                        {new Date(snapshot.created_at).toLocaleString()}
                      </div>
                      <div className="text-[9px] uppercase tracking-[0.1em] text-white/35">
                        {snapshot.source} / {snapshot.object_count} obj
                      </div>
                    </div>
                    <button
                      onClick={() => handleRestoreSnapshot(snapshot.id)}
                      disabled={Boolean(busyLabel)}
                      className="rounded border border-cyan-300/20 bg-cyan-300/10 px-2 py-1 text-[9px] font-black uppercase tracking-[0.1em] text-cyan-100 disabled:opacity-40"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {actionLogControl && (
            <div className="mt-3 rounded-md border border-amber-300/15 bg-amber-300/5 p-2">
              {actionLogControl}
            </div>
          )}

          <div className="mt-3 flex items-center gap-2">
            <button
              onClick={() => setDeleteOpen(true)}
              disabled={!canEditSettings}
              className="rounded border border-red-400/25 bg-red-500/10 px-3 py-2 text-[10px] font-black uppercase tracking-[0.14em] text-red-200 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Delete world
            </button>
            {menuMessage && <div className="min-w-0 flex-1 truncate text-[10px] text-cyan-100/65">{menuMessage}</div>}
            {busyLabel && <div className="text-[10px] uppercase tracking-[0.12em] text-white/35">{busyLabel}...</div>}
          </div>

          {!canCopyLink && (
            <div className="mt-2 text-[10px] leading-relaxed text-amber-200/75">
              Private worlds need owner access. Public, Sandbox, and Unlisted worlds can be copied by visitors.
            </div>
          )}
          </>
          )}
          {!multiplayer && actionLogControl && (
            <div className="mt-1 rounded-md border border-amber-300/15 bg-amber-300/5 p-2">{actionLogControl}</div>
          )}
        </div>
      )}

      {qrExpanded && worldUrl && (
        <div
          className="fixed inset-0 z-[calc(var(--z-dialog)_+_20)] flex items-center justify-center bg-black/90 p-4 backdrop-blur-md"
          onClick={() => setQrExpanded(false)}
        >
          <div
            className="relative flex w-full max-w-[min(92vw,780px)] flex-col items-center rounded-lg border border-cyan-200/30 bg-slate-950 p-4 shadow-2xl"
            onClick={event => event.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setQrExpanded(false)}
              className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-md border border-white/15 bg-white/10 text-lg font-black text-white transition hover:bg-white/20"
              aria-label="Close QR"
            >
              X
            </button>
            {qrCodeLargeUrl && (
              <img
                src={qrCodeLargeUrl}
                alt="World link QR code"
                className="mt-10 aspect-square w-full max-w-[min(68vh,640px)] rounded-lg border border-white/15 bg-white p-3"
              />
            )}
            <div className="mt-4 w-full break-all rounded-md border border-cyan-300/20 bg-cyan-300/10 px-3 py-2 text-center font-mono text-2xl font-black leading-tight text-cyan-50 sm:text-4xl">
              {worldUrl}
            </div>
            <div className="mt-3 flex w-full max-w-md gap-2">
              <button
                type="button"
                onClick={() => { void handleCopy() }}
                className="flex-1 rounded-md border border-cyan-300/25 bg-cyan-300/10 px-3 py-3 text-[11px] font-black uppercase tracking-[0.14em] text-cyan-100 transition hover:bg-cyan-300/20"
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => window.open(worldUrl, '_blank', 'noopener,noreferrer')}
                className="flex-1 rounded-md border border-white/10 bg-white/5 px-3 py-3 text-[11px] font-black uppercase tracking-[0.14em] text-white/75 transition hover:bg-white/10"
              >
                Open
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteOpen && (
        <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-lg border border-red-400/30 bg-gray-950 p-5 font-mono text-white shadow-2xl">
            <div className="text-sm font-black uppercase tracking-[0.12em] text-red-100">Delete {worldName}?</div>
            <p className="mt-2 text-xs leading-relaxed text-white/55">
              Are you sure you wanna delete this world? This removes its saved state and snapshots from this Oasis.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setDeleteOpen(false)}
                className="flex-1 rounded border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/70 transition hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteWorld}
                className="flex-1 rounded border border-red-400/35 bg-red-500/20 px-3 py-2 text-xs font-bold text-red-100 transition hover:bg-red-500/30"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
