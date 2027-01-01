'use client'

// Tooltips in the Oasis's own material instead of the browser's grey box.
//
// One listener for the whole page: when the pointer rests on anything that carries a `title`, the
// title is taken off the element (so the browser shows nothing), kept as `data-game-tip`, and
// drawn here as a small dark plate with a bronze edge and the Oasis's serif. Nothing runs while
// the pointer is not over such an element, and nothing runs per frame.

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { startUiSounds } from '@/lib/ui-sounds'
import { useKitStyle } from '@/components/ui-kit'
import { GLASS_FONT_STACK } from '@/components/ui-kit/theme-tokens'
import type { MenuStyleId } from '@/lib/ui-kit/menu-look'

interface Tip { text: string; x: number; y: number; below: boolean }

const DELAY_MS = 380
const MAX_WIDTH = 300
/** The mouse events a finger leaves behind (mouseover after a tap) come within this long of the touch. */
const TOUCH_ECHO_MS = 1200

function tipHost(target: EventTarget | null): HTMLElement | null {
  let el = target as HTMLElement | null
  for (let depth = 0; el && el.nodeType === 1 && depth < 12; depth++, el = el.parentElement) {
    if (el.hasAttribute('title') || el.hasAttribute('data-game-tip')) return el
  }
  return null
}

function tooltipThemeStyle(kit: MenuStyleId): CSSProperties {
  if (kit === 'parchment') {
    return {
      borderRadius: 4,
      border: '1.5px solid #6b4423',
      background: 'linear-gradient(180deg, rgba(252,243,218,0.98) 0%, rgba(235,216,178,0.98) 100%)',
      boxShadow: 'inset 0 1px 0 rgba(255,252,242,0.9), 0 8px 20px rgba(42,24,6,0.42)',
      color: '#241508',
      fontFamily: "var(--font-cormorant), 'Palatino Linotype', Palatino, Georgia, 'Apple Color Emoji', 'Oasis Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', serif",
      fontSize: 15,
      fontWeight: 600,
    }
  }
  if (kit === 'glass') {
    return {
      borderRadius: 10,
      border: '1px solid rgba(210,236,255,0.42)',
      background: 'rgba(12,20,34,0.82)',
      WebkitBackdropFilter: 'blur(8px)',
      backdropFilter: 'blur(8px)',
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.34), 0 10px 26px rgba(0,0,0,0.48)',
      color: '#f8fcff',
      textShadow: '0 1px 2px rgba(0,0,0,0.85)',
      fontFamily: GLASS_FONT_STACK,
      fontSize: 14,
    }
  }
  if (kit === 'terminal') {
    return {
      borderRadius: 0,
      border: '1px solid #22c55e',
      background: '#050b07',
      boxShadow: 'inset 0 0 0 1px rgba(34,197,94,0.22), 0 8px 22px rgba(0,0,0,0.78)',
      color: '#b8f8c8',
      fontFamily: "var(--font-jetbrains-mono), ui-monospace, 'Cascadia Mono', Consolas, monospace",
      fontSize: 12.5,
    }
  }
  return {
    borderRadius: 5,
    border: '1px solid rgba(201,162,86,0.75)',
    background: 'linear-gradient(180deg, rgba(40,33,23,0.98) 0%, rgba(16,13,9,0.98) 100%)',
    boxShadow: 'inset 0 1px 0 rgba(255,225,160,0.18), inset 0 0 0 1px rgba(0,0,0,0.6), 0 8px 22px rgba(0,0,0,0.6)',
    color: '#efe6d2',
    fontFamily: "var(--font-cormorant), 'Palatino Linotype', Palatino, Georgia, 'Apple Color Emoji', 'Oasis Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', serif",
    fontSize: 15,
  }
}

export function GameTooltip() {
  const kit = useKitStyle()
  const [tip, setTip] = useState<Tip | null>(null)
  // The other half of the Oasis's page-wide chrome: one hover tick and one click for every button (ui-sounds.ts).
  useEffect(() => startUiSounds(), [])
  const hostRef = useRef<HTMLElement | null>(null)
  const timerRef = useRef<number | null>(null)
  const lastTouchRef = useRef(0)

  useEffect(() => {
    const clear = () => {
      if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null }
      hostRef.current = null
      setTip(current => (current ? null : current))
    }
    // A finger does not hover (Citizens, 14 Dec, WebKit iPhone: the Character tip stayed over the Spells plate after a tap, because the
    // mouse events a tap leaves behind started it). A touch ends any tip, and the mouse echo of a touch starts none; a phone (hover: none) has none.
    const onTouch = () => { lastTouchRef.current = Date.now(); clear() }
    const fingerOnly = () => window.matchMedia?.('(hover: none)').matches === true || Date.now() - lastTouchRef.current < TOUCH_ECHO_MS
    const onOver = (event: MouseEvent) => {
      if (fingerOnly()) return
      const host = tipHost(event.target)
      if (host === hostRef.current) return
      clear()
      if (!host) return
      // Take the title away so the browser's own tooltip never appears; keep it for screen readers.
      const title = host.getAttribute('title')
      if (title !== null) {
        host.removeAttribute('title')
        if (title) host.setAttribute('data-game-tip', title)
        if (title && !host.getAttribute('aria-label') && !host.textContent?.trim()) host.setAttribute('aria-label', title)
      }
      const text = host.getAttribute('data-game-tip')
      if (!text) return
      hostRef.current = host
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        if (hostRef.current !== host || !host.isConnected) return
        const rect = host.getBoundingClientRect()
        const below = rect.top < 90
        const x = Math.max(MAX_WIDTH / 2 + 8, Math.min(window.innerWidth - MAX_WIDTH / 2 - 8, rect.left + rect.width / 2))
        setTip({ text, x, y: below ? rect.bottom + 10 : rect.top - 10, below })
      }, DELAY_MS)
    }
    const onOut = (event: MouseEvent) => {
      const host = hostRef.current
      if (!host) return
      const to = event.relatedTarget as Node | null
      if (to && host.contains(to)) return
      clear()
    }
    document.addEventListener('touchstart', onTouch, { capture: true, passive: true })
    const onPointerDown = (event: PointerEvent) => { if (event.pointerType === 'touch' || event.pointerType === 'pen') onTouch() }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('click', clear, true)
    document.addEventListener('mouseover', onOver, true)
    document.addEventListener('mouseout', onOut, true)
    document.addEventListener('mousedown', clear, true)
    document.addEventListener('keydown', clear, true)
    window.addEventListener('wheel', clear, { capture: true, passive: true })
    window.addEventListener('blur', clear)
    return () => {
      clear()
      document.removeEventListener('touchstart', onTouch, { capture: true })
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('click', clear, true)
      document.removeEventListener('mouseover', onOver, true)
      document.removeEventListener('mouseout', onOut, true)
      document.removeEventListener('mousedown', clear, true)
      document.removeEventListener('keydown', clear, true)
      window.removeEventListener('wheel', clear, { capture: true })
      window.removeEventListener('blur', clear)
    }
  }, [])

  if (!tip) return null
  return (
    <div
      role="tooltip"
      data-game-tooltip
      data-kit-style={kit}
      style={{
        position: 'fixed',
        left: tip.x,
        top: tip.y,
        transform: `translate(-50%, ${tip.below ? '0' : '-100%'})`,
        zIndex: 'var(--z-tip)',
        maxWidth: MAX_WIDTH,
        pointerEvents: 'none',
        padding: '7px 12px 8px',
        lineHeight: 1.25,
        textAlign: 'left',
        whiteSpace: 'pre-line',
        animation: 'oasisTipIn 120ms ease-out both',
        ...tooltipThemeStyle(kit),
      }}
    >
      <style>{'@keyframes oasisTipIn{from{opacity:0;transform:translate(-50%,' + (tip.below ? '-4px' : 'calc(-100% + 4px)') + ')}}'}</style>
      {tip.text}
    </div>
  )
}
