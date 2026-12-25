'use client'

// ░▒▓ WORLD MAP HOST — Listens for the desktop Map hotkey (M) and lazy-loads WorldMapLayer ▓▒░
// Keeps WorldMapLayer (map-draw, forged-canvas) off the initial Scene chunk until opened, cancels
// pending open on Esc / second M while loading, and retries cleanly after chunk-load failures.

import { useCallback, useEffect, useState } from 'react'
import { matchesControl } from '@/lib/controls/keybindings'
import { useInputManager } from '@/lib/input-manager'
import { mapKeyAction } from '@/lib/map/map-controls'
import { isTypingTarget } from '../village/village-actions'
import { createLazyPanel } from './lazy-panels'

const LazyWorldMapLayer = createLazyPanel(
  () => import('./WorldMapLayer').then((m) => m.WorldMapLayer),
  { label: 'World map' },
)

export function WorldMapHost() {
  const [requested, setRequested] = useState(false)
  const [childMounted, setChildMounted] = useState(false)
  const [pendingOpen, setPendingOpen] = useState(false)

  useEffect(() => {
    if (childMounted) return
    let pendingKey: KeyboardEvent | null = null
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = isTypingTarget(event.target) || isTypingTarget(document.activeElement)
      const action = mapKeyAction({
        code: event.code,
        open: pendingOpen,
        repeat: event.repeat,
        typing,
        modified: event.ctrlKey || event.altKey || event.metaKey || event.shiftKey,
        defaultPrevented: event.defaultPrevented,
      })
      if (action === 'close' && pendingOpen) {
        setPendingOpen(false)
        event.preventDefault()
        event.stopImmediatePropagation()
        return
      }
      if (action === 'open' && !useInputManager.getState().hasActiveUILayer()) {
        pendingKey = event
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      const down = pendingKey
      if (!down || down.code !== event.code) return
      pendingKey = null
      if (!down.defaultPrevented && !isTypingTarget(document.activeElement) && matchesControl(event.code, 'map')) {
        setPendingOpen(true)
        setRequested(true)
      }
    }
    const onBlur = () => { pendingKey = null }
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [childMounted, pendingOpen])

  const handleLazyLoaded = useCallback(() => {
    setChildMounted(true)
  }, [])

  const handleLazyError = useCallback(() => {
    setRequested(false)
    setChildMounted(false)
    setPendingOpen(false)
  }, [])

  return requested ? (
    <LazyWorldMapLayer
      initialOpen={pendingOpen}
      onLazyLoaded={handleLazyLoaded}
      onLazyError={handleLazyError}
    />
  ) : null
}
