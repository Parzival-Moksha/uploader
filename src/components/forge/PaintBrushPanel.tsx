'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'

import { KitChip, useKitStyle } from '@/components/ui-kit'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'
import { subscribePhoneFullPanels } from '@/lib/phone-panel-lock'
import { useOasisStore } from '@/store/oasisStore'
import { useSpellWindow } from './use-spell-window'

const PANEL_WIDTH = 310
const PANEL_HEIGHT = 46
const PANEL_MARGIN = 12
const UPRIGHT_PHONE_GAP = 10
const PANEL_POSITION_KEY = 'oasis-wand-strip-position'

/** Compact floating toolbar styling matching each of the four Oasis UI kit themes. */
const TOOLBAR_LOOK: Record<MenuStyleId, { bar: CSSProperties; swatchBorder: string; gripOpacity: number }> = {
  glass: {
    bar: {
      background: 'linear-gradient(180deg, rgba(16, 18, 24, 0.56), rgba(16, 18, 24, 0.44)), var(--kit-glass-bg, rgba(31, 33, 37, 0.45))',
      WebkitBackdropFilter: 'var(--kit-glass-blur, blur(8px))',
      backdropFilter: 'var(--kit-glass-blur, blur(8px))',
      border: '1px solid rgba(255, 255, 255, 0.22)',
      borderRadius: 12,
      color: '#eef1f5',
      textShadow: '0 1px 2px rgba(0, 0, 0, 0.85), 0 0 8px rgba(0, 0, 0, 0.45)',
      boxShadow: '0 14px 36px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.14)',
    },
    swatchBorder: 'rgba(255, 255, 255, 0.36)',
    gripOpacity: 0.78,
  },
  forged: {
    bar: {
      background: 'linear-gradient(180deg, rgba(28, 24, 18, 0.96), rgba(11, 9, 7, 0.98))',
      border: '1.5px solid rgba(201, 162, 86, 0.72)',
      borderRadius: 6,
      color: '#f1dca8',
      boxShadow: '0 12px 30px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(255, 225, 160, 0.2), inset 0 0 0 1px rgba(0, 0, 0, 0.6)',
    },
    swatchBorder: 'rgba(201, 162, 86, 0.72)',
    gripOpacity: 0.85,
  },
  parchment: {
    bar: {
      background: 'linear-gradient(180deg, #f3e4c3, #e3cea0)',
      border: '1.5px solid #6b4a1e',
      borderRadius: 4,
      color: '#34230f',
      boxShadow: '0 10px 26px rgba(34, 20, 6, 0.38), inset 0 1px 0 rgba(255, 248, 226, 0.75)',
    },
    swatchBorder: '#6b4a1e',
    gripOpacity: 0.78,
  },
  terminal: {
    bar: {
      background: '#050b07',
      border: '1px solid #22c55e',
      borderRadius: 0,
      color: '#b8f8c8',
      fontFamily: "var(--font-jetbrains-mono), ui-monospace, Consolas, monospace",
      boxShadow: '0 12px 30px rgba(0, 0, 0, 0.72), inset 0 0 0 1px rgba(34, 197, 94, 0.24)',
    },
    swatchBorder: '#22c55e',
    gripOpacity: 0.85,
  },
}

interface PanelPosition { x: number; y: number }

function clampPanelPosition(position: PanelPosition): PanelPosition {
  if (typeof window === 'undefined') return position
  return {
    x: Math.max(PANEL_MARGIN, Math.min(window.innerWidth - PANEL_WIDTH - PANEL_MARGIN, position.x)),
    y: Math.max(PANEL_MARGIN, Math.min(window.innerHeight - 54, position.y)),
  }
}

/** Pure layout calculation for the Brush bar default position (exported for unit tests). */
export function computePaintBrushDefaultPosition(
  viewport: { width: number; height: number },
  bounds?: { railBottom?: number | null; floorTop?: number | null },
): PanelPosition {
  const x = Math.max(PANEL_MARGIN, Math.min(viewport.width - PANEL_WIDTH - PANEL_MARGIN, (viewport.width - PANEL_WIDTH) / 2))
  const isUprightPhone = viewport.width < 570 && viewport.height > viewport.width
  if (!isUprightPhone) {
    const y = viewport.width < 570 ? 214 : 72
    return { x, y: Math.max(PANEL_MARGIN, Math.min(viewport.height - 54, y)) }
  }
  const railBottom = bounds?.railBottom ?? 292
  const floorTop = bounds?.floorTop ?? (viewport.height - 236)
  const desiredY = Math.ceil(railBottom + UPRIGHT_PHONE_GAP)
  const maxFloorY = Math.floor(floorTop - PANEL_HEIGHT - UPRIGHT_PHONE_GAP)
  const y = maxFloorY >= PANEL_MARGIN ? Math.min(desiredY, maxFloorY) : desiredY
  return {
    x,
    y: Math.max(PANEL_MARGIN, Math.min(viewport.height - 54, y)),
  }
}

function measureUprightPhoneBounds(): { railBottom: number | null; floorTop: number | null } {
  if (typeof window === 'undefined' || typeof document === 'undefined') return { railBottom: null, floorTop: null }
  const vh = window.innerHeight
  let railBottom: number | null = null
  for (const el of document.querySelectorAll<HTMLElement>('[data-rail], [data-demo-credits], [data-ui-panel="village-agents"]')) {
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0 || r.bottom > vh * 0.75) continue
    railBottom = railBottom === null ? r.bottom : Math.max(railBottom, r.bottom)
  }
  let floorTop: number | null = null
  for (const el of document.querySelectorAll<HTMLElement>('[data-mobile-joystick], [data-mobile-stack], [data-mobile-esc], [data-phone-dock-box]')) {
    const style = window.getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') continue
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0 || r.top < vh * 0.35) continue
    floorTop = floorTop === null ? r.top : Math.min(floorTop, r.top)
  }
  return { railBottom, floorTop }
}

function getInitialPanelPosition(): PanelPosition {
  if (typeof window === 'undefined') return { x: 0, y: 96 }
  try {
    const stored = JSON.parse(localStorage.getItem(PANEL_POSITION_KEY) || 'null') as PanelPosition | null
    if (stored && Number.isFinite(stored.x) && Number.isFinite(stored.y)) return clampPanelPosition(stored)
  } catch {}
  return computePaintBrushDefaultPosition(
    { width: window.innerWidth, height: window.innerHeight },
    measureUprightPhoneBounds(),
  )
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

  // Recompute the default on rotation, panel-lock release (e.g. Spellbook closing), and rail/credits resize.
  // Only an intentional drag pins a position.
  useEffect(() => {
    if (!isOpen) return
    const onResize = () => setPanelPosition(getInitialPanelPosition())
    onResize()
    const raf = window.requestAnimationFrame(onResize)
    const timer = window.setTimeout(onResize, 80)
    window.addEventListener('resize', onResize)
    const unsubPanels = subscribePhoneFullPanels(() => {
      window.requestAnimationFrame(onResize)
    })
    const railNodes = Array.from(document.querySelectorAll<HTMLElement>('[data-rail], [data-ui-panel="village-agents"]'))
    const observer = typeof ResizeObserver !== 'undefined' && railNodes.length > 0
      ? new ResizeObserver(onResize)
      : null
    if (observer) for (const node of railNodes) observer.observe(node)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      window.removeEventListener('resize', onResize)
      unsubPanels()
      observer?.disconnect()
    }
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
  const kit = useKitStyle()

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

  const look = TOOLBAR_LOOK[kit]
  const chip = { height: 36, padding: '0 7px', justifyContent: 'center', fontSize: 12 }
  return createPortal(
    <div
      data-ui-panel
      data-menu-portal="paint-brush-panel"
      data-mobile-brush-strip=""
      data-kit-style={kit}
      role="toolbar"
      aria-label="Brush Wand"
      className="fixed flex touch-none select-none items-center gap-1 p-1"
      style={{
        ...look.bar,
        left: panelPosition.x,
        top: panelPosition.y,
        width: PANEL_WIDTH,
        maxWidth: 'calc(100vw - 24px)',
        zIndex: panelZIndex,
      }}
      onPointerDown={event => { bringPanelToFront('paint-brush-panel'); event.stopPropagation() }}
      onClick={event => event.stopPropagation()}
    >
      <div
        title="Move brush controls"
        className="flex h-9 w-6 shrink-0 cursor-move items-center justify-center text-xl"
        style={{ opacity: look.gripOpacity }}
        onPointerDown={beginPanelDrag} onPointerMove={dragPanel} onPointerUp={endPanelDrag}
        onPointerCancel={endPanelDrag} onLostPointerCapture={endPanelDrag}
      >&#x283F;</div>
      <input
        aria-label="Brush color"
        type="color"
        value={settings.color}
        onChange={event => updateSettings({ color: event.target.value })}
        className="h-9 w-9 shrink-0 cursor-pointer rounded bg-transparent p-0.5"
        style={{ border: `1px solid ${look.swatchBorder}` }}
      />
      <span data-kit-style={kit} className="kit-slider flex h-9 min-w-0 flex-1 items-center !py-0">
        <input
          aria-label="Brush size"
          type="range"
          min={0.005}
          max={0.2}
          step={0.005}
          value={settings.thickness}
          onChange={event => updateSettings({ thickness: Number(event.target.value) })}
          className="h-9"
          style={{ height: 36 }}
        />
      </span>
      <KitChip style={chip} disabled={!drawn.length} onClick={() => erase(false)}>Undo</KitChip>
      <KitChip style={chip} disabled={!drawn.length} title="Clear my strokes from this session" onClick={() => erase(true)}>Clear</KitChip>
      <KitChip tone="danger" style={{ ...chip, width: 36, padding: 0, fontSize: 19 }} aria-label="Close brush" onClick={close}>&#xD7;</KitChip>
    </div>,
    document.body,
  )
}
