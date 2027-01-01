'use client'

// ═══════════════════════════════════════════════════════════════════════════════
// SKY PANEL — Standalone draggable/resizable sky picker
// ─═̷─ Replaces the "open WizCon" path for the Sky button in WorldMenu. Visitors
// (owner or FFA/sandbox) need sky control without the whole forge surface, so
// this panel lifts only the sky-section from WizardConsole. Chrome mimics
// TerrainBrushPanel: title bar with drag handle, resize handle, scrollable
// content, X-button + Escape to close. ─═̷─
// ═══════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'

import { KitCloseButton, KitPickTile, useKitStyle } from '@/components/ui-kit'
import { useSpellWindow } from './use-spell-window'
import { useUILayer } from '@/lib/input-manager'
import { SKY_PANEL, usePhoneFullPanel } from '@/lib/phone-panel-lock'
import { useOasisStore } from '@/store/oasisStore'
import { useAudioManager } from '@/lib/audio-manager'
import { SKY_BACKGROUNDS } from '@/components/scene-lib/constants'
import { SKY_GROUPS, skyThumbPath } from '@/lib/sky-backgrounds'
import { PHONE_TOP_RIGHT_CLEAR_VAR } from '@/lib/map/phone-top-clear'

const PANEL_MIN_WIDTH = 280
const PANEL_MIN_HEIGHT = 320
const UPRIGHT_PHONE_FALLBACK_TOP_CLEAR = 112
const UPRIGHT_PHONE_BOTTOM_CLEAR = 148
const DEFAULT_PANEL_WIDTH = 360
const DEFAULT_PANEL_HEIGHT = 540
const PANEL_MARGIN = 12
const PANEL_POSITION_KEY = 'oasis-sky-panel-position'
const PANEL_SIZE_KEY = 'oasis-sky-panel-size'

interface PanelPosition { x: number; y: number }
interface PanelSize { width: number; height: number }

export interface SkyPanelBounds {
  uprightPhone: boolean
  topMin: number
  bottomReserve: number
  minHeight: number
  maxHeight: number
}

/** Pure viewport bounds for SkyPanel: desktop/landscape unchanged; upright narrow phones stay between Map and stick/ESC/Dash. */
export function computeSkyPanelBounds(
  viewportW: number,
  viewportH: number,
  topClearPx = 0,
  dockHeightPx = 0,
): SkyPanelBounds {
  const uprightPhone = viewportW <= 700 && viewportH > viewportW
  if (!uprightPhone) {
    return {
      uprightPhone: false,
      topMin: PANEL_MARGIN,
      bottomReserve: PANEL_MARGIN,
      minHeight: PANEL_MIN_HEIGHT,
      maxHeight: Math.max(PANEL_MIN_HEIGHT, viewportH - 2 * PANEL_MARGIN),
    }
  }
  const topMin = Math.max(PANEL_MARGIN, Math.ceil(topClearPx > 0 ? topClearPx : UPRIGHT_PHONE_FALLBACK_TOP_CLEAR))
  const bottomReserve = UPRIGHT_PHONE_BOTTOM_CLEAR + Math.max(0, Math.ceil(dockHeightPx))
  const availH = Math.max(0, viewportH - topMin - bottomReserve)
  return {
    uprightPhone: true,
    topMin,
    bottomReserve,
    minHeight: Math.min(240, availH),
    maxHeight: availH,
  }
}

function readViewportSafeVars(): { topClearPx: number; dockHeightPx: number } {
  if (typeof window === 'undefined' || typeof document === 'undefined') return { topClearPx: 0, dockHeightPx: 0 }
  const cs = getComputedStyle(document.documentElement)
  const topClearPx = parseFloat(cs.getPropertyValue(PHONE_TOP_RIGHT_CLEAR_VAR)) || 0
  const dockHeightPx = parseFloat(cs.getPropertyValue('--oasis-dock-h')) || 0
  return { topClearPx, dockHeightPx }
}

function currentBounds(): SkyPanelBounds {
  const { topClearPx, dockHeightPx } = readViewportSafeVars()
  return computeSkyPanelBounds(window.innerWidth, window.innerHeight, topClearPx, dockHeightPx)
}

function clampPanelPosition(position: PanelPosition, size: PanelSize): PanelPosition {
  if (typeof window === 'undefined') return position
  const bounds = currentBounds()
  const maxY = bounds.uprightPhone
    ? Math.max(bounds.topMin, window.innerHeight - bounds.bottomReserve - size.height)
    : Math.max(bounds.topMin, window.innerHeight - 96)
  return {
    x: Math.max(PANEL_MARGIN, Math.min(window.innerWidth - size.width - PANEL_MARGIN, position.x)),
    y: Math.max(bounds.topMin, Math.min(maxY, position.y)),
  }
}

function clampPanelSize(size: PanelSize): PanelSize {
  if (typeof window === 'undefined') return size
  const bounds = currentBounds()
  return {
    width: Math.max(PANEL_MIN_WIDTH, Math.min(window.innerWidth - 2 * PANEL_MARGIN, size.width)),
    height: Math.max(bounds.minHeight, Math.min(bounds.maxHeight, size.height)),
  }
}

function getInitialPanelPosition(size: PanelSize): PanelPosition {
  if (typeof window === 'undefined') return { x: 0, y: 96 }
  try {
    const stored = JSON.parse(localStorage.getItem(PANEL_POSITION_KEY) || 'null') as PanelPosition | null
    if (stored && Number.isFinite(stored.x) && Number.isFinite(stored.y)) {
      return clampPanelPosition(stored, size)
    }
  } catch {}
  const bounds = currentBounds()
  const safeTop = bounds.topMin
  const safeHeight = Math.max(size.height, window.innerHeight - bounds.topMin - bounds.bottomReserve)
  return clampPanelPosition({
    x: Math.round((window.innerWidth - size.width) / 2),
    y: Math.round(safeTop + (safeHeight - size.height) / 2),
  }, size)
}

function getInitialPanelSize(): PanelSize {
  if (typeof window === 'undefined') return { width: DEFAULT_PANEL_WIDTH, height: DEFAULT_PANEL_HEIGHT }
  try {
    const stored = JSON.parse(localStorage.getItem(PANEL_SIZE_KEY) || 'null') as PanelSize | null
    if (stored && Number.isFinite(stored.width) && Number.isFinite(stored.height)) {
      return clampPanelSize(stored)
    }
  } catch {}
  return clampPanelSize({ width: DEFAULT_PANEL_WIDTH, height: DEFAULT_PANEL_HEIGHT })
}

interface SkyPanelProps {
  isOpen: boolean
  onClose: () => void
}

export function SkyPanel({ isOpen, onClose }: SkyPanelProps) {
  const worldSkyBackground = useOasisStore(s => s.worldSkyBackground)
  const setWorldSkyBackground = useOasisStore(s => s.setWorldSkyBackground)
  const bringPanelToFront = useOasisStore(s => s.bringPanelToFront)
  const panelZIndex = useSpellWindow('sky-panel', 'panel', isOpen, onClose)
  const kit = useKitStyle()

  const [panelSize, setPanelSize] = useState<PanelSize>(getInitialPanelSize)
  const [panelPosition, setPanelPosition] = useState<PanelPosition>(() => getInitialPanelPosition(getInitialPanelSize()))

  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)
  const resizeRef = useRef<{ pointerId: number; startX: number; startY: number; startWidth: number; startHeight: number } | null>(null)

  useUILayer('sky-panel', isOpen)
  usePhoneFullPanel(isOpen, SKY_PANEL)

  const persistPanelPosition = useCallback((position: PanelPosition) => {
    try { localStorage.setItem(PANEL_POSITION_KEY, JSON.stringify(position)) } catch {}
  }, [])
  const persistPanelSize = useCallback((size: PanelSize) => {
    try { localStorage.setItem(PANEL_SIZE_KEY, JSON.stringify(size)) } catch {}
  }, [])

  // Play audio on open/close transitions.
  const prevOpenRef = useRef(isOpen)
  useEffect(() => {
    if (isOpen && !prevOpenRef.current) {
      useAudioManager.getState().play('panelOpen')
    } else if (!isOpen && prevOpenRef.current) {
      useAudioManager.getState().play('panelClose')
    }
    prevOpenRef.current = isOpen
  }, [isOpen])

  const close = useCallback(() => onClose(), [onClose])

  // ── Drag (title bar)
  const beginPanelDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const panel = event.currentTarget.closest('[data-menu-portal="sky-panel"]') as HTMLElement | null
    const rect = panel?.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - (rect?.left ?? panelPosition.x),
      offsetY: event.clientY - (rect?.top ?? panelPosition.y),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    bringPanelToFront('sky-panel')
    event.preventDefault()
    event.stopPropagation()
  }, [bringPanelToFront, panelPosition.x, panelPosition.y])

  const dragPanel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setPanelPosition(clampPanelPosition({ x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY }, panelSize))
    event.preventDefault()
    event.stopPropagation()
  }, [panelSize])

  const endPanelDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
    setPanelPosition(current => {
      const clamped = clampPanelPosition(current, panelSize)
      persistPanelPosition(clamped)
      return clamped
    })
    event.preventDefault()
    event.stopPropagation()
  }, [panelSize, persistPanelPosition])

  // ── Resize (bottom-right handle)
  const beginPanelResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    resizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: panelSize.width,
      startHeight: panelSize.height,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    bringPanelToFront('sky-panel')
    event.preventDefault()
    event.stopPropagation()
  }, [bringPanelToFront, panelSize.height, panelSize.width])

  const resizePanel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current
    if (!r || r.pointerId !== event.pointerId) return
    const next = clampPanelSize({
      width: r.startWidth + (event.clientX - r.startX),
      height: r.startHeight + (event.clientY - r.startY),
    })
    setPanelSize(next)
    event.preventDefault()
    event.stopPropagation()
  }, [])

  const endPanelResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current
    if (!r || r.pointerId !== event.pointerId) return
    resizeRef.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
    setPanelSize(current => {
      const clamped = clampPanelSize(current)
      persistPanelSize(clamped)
      return clamped
    })
    setPanelPosition(current => clampPanelPosition(current, panelSize))
    event.preventDefault()
    event.stopPropagation()
  }, [panelSize, persistPanelSize])

  // ── Open & window resize: keep panel on-screen (and inside upright-phone safe band)
  useEffect(() => {
    if (!isOpen) return
    const clampNow = () => {
      setPanelSize(current => {
        const clampedSize = clampPanelSize(current)
        setPanelPosition(currentPos => clampPanelPosition(currentPos, clampedSize))
        return clampedSize
      })
    }
    clampNow()
    const onResize = () => {
      setPanelSize(current => {
        const clampedSize = clampPanelSize(current)
        persistPanelSize(clampedSize)
        setPanelPosition(currentPos => {
          const clampedPos = clampPanelPosition(currentPos, clampedSize)
          persistPanelPosition(clampedPos)
          return clampedPos
        })
        return clampedSize
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [isOpen, persistPanelPosition, persistPanelSize])

  if (!isOpen || typeof document === 'undefined') return null

  const activeSkyName = SKY_BACKGROUNDS.find(s => s.id === worldSkyBackground)?.name || 'Procedural Stars'

  return createPortal(
    <div
      data-ui-panel
      data-menu-portal="sky-panel"
      data-kit-style={kit}
      className="kit-panel flex flex-col overflow-hidden"
      style={{
        position: 'fixed',
        left: panelPosition.x,
        top: panelPosition.y,
        width: panelSize.width,
        height: panelSize.height,
        zIndex: panelZIndex,
      }}
      onMouseDown={() => bringPanelToFront('sky-panel')}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
    >
      {/* ─═̷─ Title bar / drag handle ─═̷─ */}
      <div
        className="kit-panel-head cursor-move select-none"
        onPointerDown={beginPanelDrag}
        onPointerMove={dragPanel}
        onPointerUp={endPanelDrag}
        onPointerCancel={endPanelDrag}
      >
        <div className="kit-panel-title">Sky</div>
        <span
          data-sky-current=""
          className="mr-2 max-w-[160px] truncate text-[12.5px] font-semibold leading-tight max-[700px]:order-3 max-[700px]:-mt-1 max-[700px]:max-w-full max-[700px]:basis-full"
          style={{ color: 'var(--kit-fg)' }}
          title={activeSkyName}
        >
          {activeSkyName}
        </span>
        <KitCloseButton onClick={close} title="Close sky panel" />
      </div>

      {/* ─═̷─ Scrollable content ─═̷─ */}
      <div className="kit-panel-body min-h-0 flex-1 overflow-y-auto space-y-3 p-3 max-[700px]:p-2">
        {SKY_GROUPS.map(group => (
          <section key={group.title} data-sky-group={group.title}>
            <div className="kit-label mb-1.5">{group.title}</div>
            <div className="grid grid-cols-2 gap-2">
              {group.ids.map(id => {
                const sky = SKY_BACKGROUNDS.find(entry => entry.id === id)
                if (!sky) return null
                const isActive = worldSkyBackground === sky.id
                return (
                  <KitPickTile
                    key={sky.id}
                    data-sky-id={sky.id}
                    picture={skyThumbPath(sky.id)}
                    label={sky.name}
                    selected={isActive}
                    accent="#818cf8"
                    onClick={() => setWorldSkyBackground(sky.id)}
                    className="w-full"
                  />
                )
              })}
            </div>
          </section>
        ))}
      </div>

      {/* ─═̷─ Resize handle (bottom-right) ─═̷─ */}
      <div
        className="absolute bottom-0 right-0 flex h-4 w-4 cursor-nwse-resize items-end justify-end opacity-50 hover:opacity-90"
        onPointerDown={beginPanelResize}
        onPointerMove={resizePanel}
        onPointerUp={endPanelResize}
        onPointerCancel={endPanelResize}
        aria-label="Resize sky panel"
        title="Drag to resize"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M0 10 L10 0 M3 10 L10 3 M6 10 L10 6" stroke="currentColor" strokeWidth="1" fill="none" />
        </svg>
      </div>
    </div>,
    document.body,
  )
}
