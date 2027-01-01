'use client'

// ░▒▓ WORLD MENU HOST — Renders the World rail button eagerly, lazy-loads WorldMenu on first open ▓▒░
// Keeps WorldMenu (OnlineWorlds, GoOnlinePanel, PartyTile, WorldCard, snapshot/export code) off the
// initial Scene chunk while preserving identical rail appearance, rail-menu exclusion during chunk
// load, cancel-on-second-click, gated `oasis:open-online-worlds` handling, and retry after load error.

import React, { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useRailMenuExclusion } from '@/hooks/useRailMenuExclusion'
import { useAudioManager } from '@/lib/audio-manager'
import { isCollabSite } from '@/lib/collab/collab-session'
import { useClientOasisMode } from '@/lib/oasis-mode-client'
import { useOasisStore } from '@/store/oasisStore'
import { ONLINE_WORLDS_EVENT, useOnlineUI } from '../online/online-ui'
import { GameMenuButton } from './GameMenuButton'
import { createLazyPanel } from './lazy-panels'

const DEFAULT_WORLD_ICON = '🌍'

const LazyWorldMenu = createLazyPanel(
  () => import('./WorldMenu').then((m) => m.WorldMenu),
  { label: 'World menu' },
)

export function WorldMenuHost({ actionLogControl, variant }: { actionLogControl?: ReactNode; variant?: 'local' | 'multiplayer' }) {
  const [requested, setRequested] = useState(false)
  const [childMounted, setChildMounted] = useState(false)
  const [pendingOpen, setPendingOpen] = useState(false)
  const [pendingOnline, setPendingOnline] = useState(false)

  const oasisMode = useClientOasisMode()
  const multiplayer = variant ? variant === 'multiplayer' : oasisMode !== 'local'
  const collabSite = isCollabSite()
  const adapter = useOnlineUI()
  const canOpenOnline = Boolean(!multiplayer && !collabSite && oasisMode === 'local' && adapter)

  const worldIcon = useOasisStore((s) => {
    const meta = s.isViewMode && s.viewingWorldMeta
      ? s.viewingWorldMeta
      : s.worldRegistry.find((world) => world.id === s.activeWorldId)
    return meta?.icon || DEFAULT_WORLD_ICON
  })

  const cancelPendingOpen = useCallback(() => {
    setPendingOpen(false)
    setPendingOnline(false)
  }, [])

  // Keep rail-menu exclusion active while the chunk is still loading so opening another rail
  // menu (e.g., Character) cancels pendingOpen instead of getting hijacked when WorldMenu arrives.
  // Do NOT engage usePhoneFullPanel while pending: the World rail button stays visible as a touch
  // cancel until WorldMenu actually mounts with its own Close button.
  useRailMenuExclusion('world', !childMounted && pendingOpen, cancelPendingOpen)

  // Keep listening for `oasis:open-online-worlds` until WorldMenu actually mounts its own listener,
  // gated to local non-collab non-multiplayer mode identically to WorldMenu.
  useEffect(() => {
    if (childMounted || !canOpenOnline) return
    const openOnline = () => {
      setPendingOnline(true)
      setPendingOpen(true)
      setRequested(true)
    }
    window.addEventListener(ONLINE_WORLDS_EVENT, openOnline)
    return () => window.removeEventListener(ONLINE_WORLDS_EVENT, openOnline)
  }, [childMounted, canOpenOnline])

  const handleLazyLoaded = useCallback(() => {
    setChildMounted(true)
  }, [])

  const handleLazyError = useCallback(() => {
    setRequested(false)
    setChildMounted(false)
    setPendingOpen(false)
    setPendingOnline(false)
  }, [])

  const railButton = (active: boolean) => (
    <div className="relative select-none">
      <GameMenuButton
        onClick={() => {
          useAudioManager.getState().play('buttonClick')
          if (requested && pendingOpen) {
            setPendingOpen(false)
            setPendingOnline(false)
          } else {
            setPendingOnline(false)
            setPendingOpen(true)
            setRequested(true)
          }
        }}
        aria-label="World menu"
        data-rail-button="world"
        data-oasis-tooltip="World"
        className="oasis-tooltip"
        label="World"
        marker={worldIcon}
        accent="#22D3EE"
        active={active}
      />
    </div>
  )

  if (!requested) return railButton(false)

  return (
    <LazyWorldMenu
      actionLogControl={actionLogControl}
      variant={variant}
      initialOpen={pendingOpen}
      initialOnline={pendingOnline}
      lazyFallback={railButton(pendingOpen)}
      onLazyLoaded={handleLazyLoaded}
      onLazyError={handleLazyError}
    />
  )
}
