// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░
// SPELL TAB FRAME — Shared chrome for all premium spelltab popups
// ─═̷─ Each premium spelltab (text-to-3D, text-to-pic, text-to-music, text-to-video)
// opens as a draggable medium panel on desktop and a top-right strip on mobile.
// The strip lives in the top-right so it never blocks the world target where the
// player is aiming. ─═̷─
// ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░

'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { useUILayer } from '@/lib/input-manager'
import { useAudioManager } from '@/lib/audio-manager'
import { useFeatureKey } from '@/lib/feature-keys-client'
import { openKeychain } from '@/components/village/keychain-store'
import { KitButton, KitCloseButton, useKitStyle } from '@/components/ui-kit'
import { Roll } from '@/components/ui-kit/Roll'

const PANEL_MIN_WIDTH = 320
const PANEL_MIN_HEIGHT = 420
const DEFAULT_PANEL_WIDTH = 480
const DEFAULT_PANEL_HEIGHT = 600
const PANEL_MARGIN = 12
const MOBILE_BREAKPOINT = 700

interface PanelPosition { x: number; y: number }
interface PanelSize { width: number; height: number }

/** Phones: narrow screens, and any touch screen too short for a floating window (a phone on its side). */
export function isMobileViewport(): boolean {
  if (typeof window === 'undefined') return false
  if (window.innerWidth <= MOBILE_BREAKPOINT) return true
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  return coarse && window.innerHeight <= 500
}

/**
 * The whole window stays on screen, its resize corner too (Merge Kid on 1bd448f4: at 1280x360 a window at y 80 with a
 * fitted height of 336 ended at 416). `size` is the fitted size (clampPanelSize), so it always fits between the margins.
 */
export function clampPanelPosition(position: PanelPosition, size: PanelSize): PanelPosition {
  if (typeof window === 'undefined') return position
  return {
    x: Math.max(PANEL_MARGIN, Math.min(window.innerWidth - size.width - PANEL_MARGIN, position.x)),
    y: Math.max(PANEL_MARGIN, Math.min(window.innerHeight - size.height - PANEL_MARGIN, position.y)),
  }
}

export function clampPanelSize(size: PanelSize): PanelSize {
  if (typeof window === 'undefined') return size
  return {
    // The minimums never exceed the screen, so a short window keeps its resize corner on screen.
    width: Math.max(Math.min(PANEL_MIN_WIDTH, window.innerWidth - 2 * PANEL_MARGIN), Math.min(window.innerWidth - 2 * PANEL_MARGIN, size.width)),
    height: Math.max(Math.min(PANEL_MIN_HEIGHT, window.innerHeight - 2 * PANEL_MARGIN), Math.min(window.innerHeight - 2 * PANEL_MARGIN, size.height)),
  }
}

/** A window's own first place and size (when nothing was saved for it); otherwise the shared default. */
export type DefaultLayout = () => { x: number; y: number; width: number; height: number }

export function readPanelSize(spellId: string, defaultLayout?: DefaultLayout): PanelSize {
  if (typeof window === 'undefined') return { width: DEFAULT_PANEL_WIDTH, height: DEFAULT_PANEL_HEIGHT }
  try {
    const raw = localStorage.getItem(`oasis-spelltab-size-${spellId}`)
    if (raw) {
      const parsed = JSON.parse(raw) as PanelSize
      if (Number.isFinite(parsed.width) && Number.isFinite(parsed.height)) {
        return clampPanelSize(parsed)
      }
    }
  } catch {}
  if (defaultLayout) { const d = defaultLayout(); return clampPanelSize({ width: d.width, height: d.height }) }
  return clampPanelSize({ width: DEFAULT_PANEL_WIDTH, height: DEFAULT_PANEL_HEIGHT })
}

export function readPanelPosition(spellId: string, size: PanelSize, defaultLayout?: DefaultLayout): PanelPosition {
  if (typeof window === 'undefined') return { x: 80, y: 96 }
  try {
    const raw = localStorage.getItem(`oasis-spelltab-pos-${spellId}`)
    if (raw) {
      const parsed = JSON.parse(raw) as PanelPosition
      if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
        return clampPanelPosition(parsed, size)
      }
    }
  } catch {}
  if (defaultLayout) { const d = defaultLayout(); return clampPanelPosition({ x: d.x, y: d.y }, size) }
  // Default desktop position: right side, leaving room for world view on the left
  const x = Math.max(PANEL_MARGIN, window.innerWidth - size.width - 48)
  const y = 80
  return clampPanelPosition({ x, y }, size)
}

export interface SpellTabFrameProps {
  /** True when the spelltab should render. */
  isOpen: boolean
  /** Title shown in the frame header. */
  title: string
  /** Spell id — used as the localStorage namespace and the UI-layer id. */
  spellId: string
  /** Optional accent color for the header text/border (defaults to amber). */
  accentColor?: string
  /** Close callback — fired by the X button, Escape key, or programmatic close. */
  onClose: () => void
  /** Body content rendered in the scrollable region. */
  children: ReactNode
  /** Where its place and size are saved (default: the spell id). A new key gives a window its new default once. */
  layoutKey?: string
  /** Its first place and size on a desktop when nothing is saved (default: right side, 480 x 600). */
  defaultLayout?: DefaultLayout
}

/**
 * Shared draggable / resizable frame used by every premium spelltab.
 *
 * Desktop: medium draggable panel (~480x600) anchored top-right by default.
 * Mobile (<= 700px width): fixed strip in the top-right corner so it never
 * occludes the world target zone where the user is aiming.
 *
 * Registers a UI layer while open (`spelltab-{spellId}`) so 3D world input
 * is correctly suppressed. Plays the `buttonClick` audio on close.
 */
export function SpellTabFrame({
  isOpen,
  title,
  spellId,
  accentColor = '#FBBF24',
  onClose,
  children,
  layoutKey,
  defaultLayout,
}: SpellTabFrameProps) {
  const store = layoutKey ?? spellId
  useUILayer(`spelltab-${spellId}`, isOpen)
  // The window wears the menu style chosen in Settings (the owner, 27 Nov: the music panel "needs to look like a game").
  const kit = useKitStyle()
  // Generation spells need the user's own key for their service (src/lib/feature-keys.ts).
  const keyState = useFeatureKey(spellId, isOpen)
  const keyMissing = keyState !== null && !keyState.ready

  const [mobile, setMobile] = useState<boolean>(() => isMobileViewport())
  // Phone strip width: narrow (top-right corner) or wide (whole screen width); remembered per spell.
  const [mobileWide, setMobileWide] = useState<boolean>(() => {
    try { return typeof window !== 'undefined' && localStorage.getItem(`oasis-spelltab-wide-${store}`) === '1' } catch { return false }
  })
  const toggleMobileWide = useCallback(() => {
    setMobileWide(current => {
      const next = !current
      try { localStorage.setItem(`oasis-spelltab-wide-${store}`, next ? '1' : '0') } catch {}
      return next
    })
  }, [store])
  const [size, setSize] = useState<PanelSize>(() => readPanelSize(store, defaultLayout))
  const [position, setPosition] = useState<PanelPosition>(() => readPanelPosition(store, readPanelSize(store, defaultLayout), defaultLayout))

  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null)
  const resizeRef = useRef<{ pointerId: number; startX: number; startY: number; startWidth: number; startHeight: number } | null>(null)
  const prevOpenRef = useRef(isOpen)

  const persistPosition = useCallback((next: PanelPosition) => {
    try { localStorage.setItem(`oasis-spelltab-pos-${store}`, JSON.stringify(next)) } catch {}
  }, [store])
  const persistSize = useCallback((next: PanelSize) => {
    try { localStorage.setItem(`oasis-spelltab-size-${store}`, JSON.stringify(next)) } catch {}
  }, [store])

  // ── Audio on open / close transition
  useEffect(() => {
    if (spellId === 'text-to-pic') { prevOpenRef.current = isOpen; return } // no sound at all for Text to Pic (the owner, 14 Dec)
    if (isOpen && !prevOpenRef.current) {
      useAudioManager.getState().play('panelOpen')
    } else if (!isOpen && prevOpenRef.current) {
      useAudioManager.getState().play('buttonClick')
    }
    prevOpenRef.current = isOpen
  }, [isOpen, spellId])

  // ── Track mobile viewport
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onResize = () => {
      setMobile(isMobileViewport())
      // Keep desktop panel on-screen after window resize
      setSize(current => {
        const clamped = clampPanelSize(current)
        persistSize(clamped)
        setPosition(currentPos => {
          const clampedPos = clampPanelPosition(currentPos, clamped)
          persistPosition(clampedPos)
          return clampedPos
        })
        return clamped
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [persistPosition, persistSize])

  // ── Escape closes
  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  // ── Drag (title bar — desktop only)
  const beginDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (mobile || event.button !== 0) return
    const panel = event.currentTarget.closest('[data-menu-portal]') as HTMLElement | null
    const rect = panel?.getBoundingClientRect()
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - (rect?.left ?? position.x),
      offsetY: event.clientY - (rect?.top ?? position.y),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    event.stopPropagation()
  }, [mobile, position.x, position.y])

  const handleDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setPosition(clampPanelPosition({ x: event.clientX - drag.offsetX, y: event.clientY - drag.offsetY }, size))
    event.preventDefault()
    event.stopPropagation()
  }, [size])

  const endDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
    setPosition(current => {
      const clamped = clampPanelPosition(current, size)
      persistPosition(clamped)
      return clamped
    })
    event.preventDefault()
    event.stopPropagation()
  }, [persistPosition, size])

  // ── Resize handle (desktop only)
  const beginResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (mobile || event.button !== 0) return
    resizeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startWidth: size.width,
      startHeight: size.height,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    event.stopPropagation()
  }, [mobile, size.height, size.width])

  const handleResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current
    if (!r || r.pointerId !== event.pointerId) return
    const fitted = clampPanelSize({
      width: r.startWidth + (event.clientX - r.startX),
      height: r.startHeight + (event.clientY - r.startY),
    })
    // Grown no further than the screen's edge from where the window stands (its corner stays under the pointer).
    const next = {
      width: Math.max(Math.min(PANEL_MIN_WIDTH, fitted.width), Math.min(fitted.width, window.innerWidth - PANEL_MARGIN - position.x)),
      height: Math.max(Math.min(PANEL_MIN_HEIGHT, fitted.height), Math.min(fitted.height, window.innerHeight - PANEL_MARGIN - position.y)),
    }
    setSize(next)
    event.preventDefault()
    event.stopPropagation()
  }, [position.x, position.y])

  const endResize = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const r = resizeRef.current
    if (!r || r.pointerId !== event.pointerId) return
    resizeRef.current = null
    try { event.currentTarget.releasePointerCapture(event.pointerId) } catch {}
    setSize(current => {
      const clamped = clampPanelSize(current)
      persistSize(clamped)
      return clamped
    })
    setPosition(current => {
      const clamped = clampPanelPosition(current, size)
      persistPosition(clamped)
      return clamped
    })
    event.preventDefault()
    event.stopPropagation()
  }, [persistPosition, persistSize, size])

  if (!isOpen || typeof document === 'undefined') return null

  // ── Compute layout: mobile is a fixed top-right strip, desktop is positioned
  const panelStyle: React.CSSProperties = mobile
    ? {
        position: 'fixed',
        top: 8,
        right: 8,
        width: mobileWide ? 'calc(100vw - 16px)' : 'min(320px, calc(100vw - 16px))',
        maxHeight: 'calc(100dvh - 16px)',
        display: 'flex',
        flexDirection: 'column',
        zIndex: 'calc(var(--z-place) + 50)',
        boxShadow: '0 18px 60px rgba(0,0,0,0.45)',
      }
    : {
        position: 'fixed',
        left: position.x,
        top: position.y,
        width: size.width,
        height: size.height,
        zIndex: 'calc(var(--z-place) + 50)',
        boxShadow: '0 18px 60px rgba(0,0,0,0.45)',
      }

  return createPortal(
    <div
      data-ui-panel
      data-menu-portal={`spelltab-${spellId}`}
      {...(spellId === 'text-to-pic' ? { 'data-ui-sound': 'off' } : {})}
      data-kit-style={kit}
      data-compact
      className="kit-panel"
      style={panelStyle}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
    >
      {/* ── Title bar (drag handle on desktop) */}
      <div
        className={`kit-panel-head select-none ${mobile ? '' : 'cursor-move'}`}
        onPointerDown={beginDrag}
        onPointerMove={handleDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <span className="text-base" aria-hidden>{accentColorIcon(spellId)}</span>
        <div className="kit-panel-title">{title}</div>
        {mobile && (
          <button
            type="button"
            data-spelltab-wide
            data-kit-style={kit}
            className="kit-close mr-1"
            onPointerDown={event => event.stopPropagation()}
            onClick={toggleMobileWide}
            aria-pressed={mobileWide}
            aria-label={mobileWide ? `Narrow ${title}` : `Widen ${title}`}
            title={mobileWide ? 'Narrow' : 'Widen'}
          >{mobileWide ? '⇥' : '⇤'}</button>
        )}
        <span onPointerDown={event => event.stopPropagation()}><KitCloseButton onClick={onClose} title={`Close ${title}`} /></span>
      </div>

      {/* ── Scrollable body */}
      <div className="kit-panel-body" style={mobile ? { minHeight: 0, overflowY: 'auto', flex: '1 1 auto' } : undefined}>
        {/* No key for this feature on this machine: one plain line, and the controls greyed out. */}
        {keyMissing && (
          <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300/40 bg-amber-500/10 px-3 py-2 text-[12px] leading-5 text-amber-100">
            <span>{keyState?.line}</span>
            <KitButton variant="primary" data-spelltab-add-key onClick={() => openKeychain(keyState?.keychainKey || null)}>Add the key</KitButton>
          </div>
        )}
        <div className={keyMissing ? 'pointer-events-none select-none opacity-40 grayscale' : undefined} aria-disabled={keyMissing || undefined}>
          {children}
        </div>
      </div>

      {/* ── Desktop resize handle */}
      {!mobile && (
        <div
          className="absolute bottom-0 right-0 flex h-4 w-4 cursor-nwse-resize items-end justify-end"
          style={{ color: `${accentColor}aa` }}
          onPointerDown={beginResize}
          onPointerMove={handleResize}
          onPointerUp={endResize}
          onPointerCancel={endResize}
          aria-label="Resize spelltab"
          title="Drag to resize"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
            <path d="M0 10 L10 0 M3 10 L10 3 M6 10 L10 6" stroke="currentColor" strokeWidth="1" fill="none" />
          </svg>
        </div>
      )}
    </div>,
    document.body,
  )
}

function accentColorIcon(spellId: string): string {
  if (spellId === 'text-to-3d') return '⚙️'
  if (spellId === 'text-to-pic') return '\u{1F3A8}'
  if (spellId === 'text-to-music') return '\u{1F3B5}'
  if (spellId === 'text-to-video') return '\u{1F3AC}'
  return '✨'
}

// ═══════════════════════════════════════════════════════════════════════════════
// Collapsible section header — reused inside every spelltab body
// ═══════════════════════════════════════════════════════════════════════════════

interface CollapsibleSectionProps {
  label: string
  expanded: boolean
  onToggle: () => void
  accentColor?: string
  rightSlot?: ReactNode
  children: ReactNode
}

export function CollapsibleSection({
  label,
  expanded,
  onToggle,
  accentColor = '#FBBF24',
  rightSlot,
  children,
}: CollapsibleSectionProps) {
  return (
    <div className="border border-gray-700/30 rounded-md overflow-hidden mb-2" style={{ borderColor: `${accentColor}33` }}>
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center justify-between px-2.5 py-1.5 transition-colors cursor-pointer"
        style={{ background: expanded ? `${accentColor}10` : 'rgba(20, 20, 20, 0.5)' }}
      >
        <span
          className="text-[11px] uppercase tracking-wider font-mono font-medium flex items-center gap-1.5"
          style={{ color: accentColor }}
        >
          <span
            className="text-xs transition-transform duration-150 inline-block"
            style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)' }}
          >
            &#9654;
          </span>
          {label}
        </span>
        {rightSlot ? (
          <span className="text-[9px] text-gray-400 font-mono">{rightSlot}</span>
        ) : null}
      </button>
      {/* A press rolls the section down and up (Roll), it never snaps (the owner, 14 Dec: New Image / Gallery). */}
      <Roll open={expanded}>
        <div className="px-2.5 py-2 space-y-2" style={{ background: 'rgba(20, 20, 20, 0.3)' }}>
          {children}
        </div>
      </Roll>
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════════
// Mobile soft-keyboard helper — scrolls focused input into view
// ═══════════════════════════════════════════════════════════════════════════════

/** Attach to onFocus on inputs/textareas inside spelltabs. */
export function scrollIntoViewOnFocus(event: React.FocusEvent<HTMLElement>) {
  const target = event.currentTarget
  // Defer so the soft keyboard has a chance to push the viewport first.
  window.setTimeout(() => {
    try { target.scrollIntoView({ block: 'center', behavior: 'smooth' }) } catch {}
  }, 120)
}
