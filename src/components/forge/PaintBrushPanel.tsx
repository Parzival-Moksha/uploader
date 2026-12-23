'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'

import { KitChip, KitStyleOverride } from '@/components/ui-kit'
import { useOasisStore } from '@/store/oasisStore'
import { useSpellWindow } from './use-spell-window'

const PANEL_WIDTH = 310
const PANEL_MARGIN = 12
const PANEL_POSITION_KEY = 'oasis-wand-strip-position'

interface PanelPosition { x: number; y: number }

function clampPanelPosition(position: PanelPosition): PanelPosition {
  if (typeof window === 'undefined') return position
  return {
    x: Math.max(PANEL_MARGIN, Math.min(window.innerWidth - PANEL_WIDTH - PANEL_MARGIN, position.x)),
    y: Math.max(PANEL_MARGIN, Math.min(window.innerHeight - 54, position.y)),
  }
}

function getInitialPanelPosition(): PanelPosition {
  if (typeof window === 'undefined') return { x: 0, y: 96 }
  try {
    const stored = JSON.parse(localStorage.getItem(PANEL_POSITION_KEY) || 'null') as PanelPosition | null
    if (stored && Number.isFinite(stored.x) && Number.isFinite(stored.y)) return clampPanelPosition(stored)
  } catch {}
  // Between the rails in landscape, below the left rail when the phone is upright.
  return clampPanelPosition({ x: (window.innerWidth - PANEL_WIDTH) / 2, y: window.innerWidth < 570 ? 214 : 72 })
}

export function PaintBrushPanel() {
  const isOpen = useOasisStore(s => s.paintBrushPanelOpen)
  const setOpen = useOasisStore(s => s.setPaintBrushPanelOpen)
  const settings = useOasisStore(s => s.paintBrushSettings)
  const updateSettings = useOasisStore(s => s.updatePaintBrushSettings)
  const setPaintHeldActive = useOasisStore(s => s.setPaintHeldActive)
  const strokes = useOasisStore(s => s.paintStrokes)
  const world = useOasisStore(s => s.activeWorldId)
  // Limit Undo and Clear to strokes made by this wand session, even in a shared world.
  const [mine, setMine] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    setMine(new Set())
    if (!isOpen) return
    const keep = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id
      if (id) setMine(previous => new Set(previous).add(id))
    }
    window.addEventListener('oasis:own-stroke', keep)
    return () => window.removeEventListener('oasis:own-stroke', keep)
  }, [world, isOpen])
  const drawn = strokes.filter(stroke => mine.has(stroke.id))
  const erase = (all: boolean) => {
    const store = useOasisStore.getState()
    const targets = all ? drawn : drawn.slice(-1)
    if (!targets.length) return
    if (targets.length > 1) store.beginUndoBatch('Clear my strokes', 'paint')
    try {
      for (const stroke of targets) store.removePaintStroke(stroke.id)
    } finally {
      if (targets.length > 1) store.commitUndoBatch()
    }
  }

  const [panelPosition, setPanelPosition] = useState<PanelPosition>(getInitialPanelPosition)
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)
  const bringPanelToFront = useOasisStore(s => s.bringPanelToFront)

  // Recompute the default on rotation. Only an intentional drag pins a position.
  useEffect(() => {
    if (!isOpen) return
    const onResize = () => setPanelPosition(getInitialPanelPosition())
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [isOpen])

  // Auto-arm paint mode when the panel opens; release on close OR unmount.
  // Unmount-release matters: if hideEditTools flips true (visibility change,
  // portal jump to a read-only world), Scene.tsx unmounts the panel without
  // firing the close handler. Without the cleanup, paintHeldActive stays true
  // and PaintCursor silently captures canvas pointers in a world the user
  // can't actually paint in.
  // Effect skips entirely when isOpen is false so we don't flicker the
  // store state by setting then immediately cleaning up.
  useEffect(() => {
    if (!isOpen) return
    setPaintHeldActive(true)
    return () => setPaintHeldActive(false)
  }, [isOpen, setPaintHeldActive])

  const close = useCallback(() => setOpen(false), [setOpen])
  const panelZIndex = useSpellWindow('paint-brush-panel', 'panel', isOpen, close)

  const persistPanelPosition = useCallback((position: PanelPosition) => {
    try { localStorage.setItem(PANEL_POSITION_KEY, JSON.stringify(position)) } catch {}
  }, [])

  const beginPanelDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const panel = event.currentTarget.closest('[data-menu-portal="paint-brush-panel"]') as HTMLElement | null
    const rect = panel?.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - (rect?.left ?? panelPosition.x),
      offsetY: event.clientY - (rect?.top ?? panelPosition.y),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    event.stopPropagation()
  }, [panelPosition.x, panelPosition.y])

  const dragPanel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setPanelPosition(clampPanelPosition({ x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY }))
    event.preventDefault()
    event.stopPropagation()
  }, [])

  const endPanelDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
    setPanelPosition(current => {
      const clamped = clampPanelPosition(current)
      persistPanelPosition(clamped)
      return clamped
    })
  }, [persistPanelPosition])

  if (!isOpen || typeof document === 'undefined') return null

  const chip = { height: 36, padding: '0 7px', justifyContent: 'center', fontSize: 12 }
  return createPortal(
    <KitStyleOverride.Provider value="forged">
      <div
        data-ui-panel
        data-menu-portal="paint-brush-panel"
        data-mobile-brush-strip=""
        role="toolbar"
        aria-label="Brush Wand"
        className="fixed flex touch-none select-none items-center gap-1 rounded-lg border border-amber-200/50 bg-stone-950/95 p-1 text-amber-100 shadow-xl"
        style={{ left: panelPosition.x, top: panelPosition.y, width: PANEL_WIDTH, maxWidth: 'calc(100vw - 24px)', zIndex: panelZIndex }}
        onPointerDown={event => { bringPanelToFront('paint-brush-panel'); event.stopPropagation() }}
        onClick={event => event.stopPropagation()}
      >
        <div
          title="Move brush controls" className="flex h-9 w-6 shrink-0 cursor-move items-center justify-center text-xl"
          onPointerDown={beginPanelDrag} onPointerMove={dragPanel} onPointerUp={endPanelDrag}
          onPointerCancel={endPanelDrag} onLostPointerCapture={endPanelDrag}
        >&#x283F;</div>
        <input aria-label="Brush color" type="color" value={settings.color}
          onChange={event => updateSettings({ color: event.target.value })}
          className="h-9 w-9 shrink-0 cursor-pointer rounded border border-amber-200/50 bg-transparent p-0.5" />
        <input aria-label="Brush size" type="range" min={0.005} max={0.2} step={0.005}
          value={settings.thickness} onChange={event => updateSettings({ thickness: Number(event.target.value) })}
          className="h-9 min-w-0 flex-1 accent-amber-300" />
        <KitChip style={chip} disabled={!drawn.length} onClick={() => erase(false)}>Undo</KitChip>
        <KitChip style={chip} disabled={!drawn.length} title="Clear my strokes from this session" onClick={() => erase(true)}>Clear</KitChip>
        <KitChip style={{ ...chip, width: 36, fontSize: 19 }} aria-label="Close brush" onClick={close}>&#xD7;</KitChip>
      </div>
    </KitStyleOverride.Provider>,
    document.body,
  )
}
