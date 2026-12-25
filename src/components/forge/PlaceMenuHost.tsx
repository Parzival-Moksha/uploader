'use client'

// ░▒▓ PLACE MENU HOST — Lazy-loads PlaceMenu + PlacementPalette on first `oasis:open-place-menu` ▓▒░
// Keeps the event listener active until PlaceMenu actually mounts so rapid tab changes during chunk
// load (e.g., catalog -> portal) land on the latest requested tab, and retries cleanly on chunk error.

import { useCallback, useEffect, useState } from 'react'
import { createLazyPanel } from './lazy-panels'
import type { PaletteTab } from './PlacementPalette'

const LazyPlaceMenu = createLazyPanel(
  () => import('./PlaceMenu').then((m) => m.PlaceMenu),
  { label: 'Object gallery' },
)

const PLACE_MENU_TABS = new Set<PaletteTab>(['catalog', 'portal', 'spatial', 'conjured', 'crafted', 'media'])

export function PlaceMenuHost() {
  const [requested, setRequested] = useState(false)
  const [childMounted, setChildMounted] = useState(false)
  const [pendingTab, setPendingTab] = useState<PaletteTab>('catalog')

  useEffect(() => {
    if (childMounted) return
    const onOpen = (event: Event) => {
      const tab = (event as CustomEvent<{ tab?: PaletteTab }>).detail?.tab
      setPendingTab(tab && PLACE_MENU_TABS.has(tab) ? tab : 'catalog')
      setRequested(true)
    }
    window.addEventListener('oasis:open-place-menu', onOpen)
    return () => window.removeEventListener('oasis:open-place-menu', onOpen)
  }, [childMounted])

  const handleLazyLoaded = useCallback(() => {
    setChildMounted(true)
  }, [])

  const handleLazyError = useCallback(() => {
    setRequested(false)
    setChildMounted(false)
  }, [])

  return requested ? (
    <LazyPlaceMenu
      initialOpen
      initialTab={pendingTab}
      onLazyLoaded={handleLazyLoaded}
      onLazyError={handleLazyError}
    />
  ) : null
}
