'use client'

// ░▒▓ LIGHTS — the window's parts (Hipster; the owner, 1 Dec: "it should look like a game... conform to the lore") ▓▒░
// Each light type has its own small picture (no emoji: the ambient one "looks like white noise"), a tile to add it, a
// card to tune it on the map with a big colour swatch, a red REMOVE, kit sliders, and a pictogram for azimuth and for
// elevation. Tooltips are drawn on the page, kept inside the screen, flipped below when there is no room above, and
// never laid over the card being adjusted (they sit beside the window instead).

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { WorldLightType } from '@/lib/conjure/types'

export type LightKind = WorldLightType

export const LIGHT_INFO: Record<string, { name: string; tagline: string; details: string[]; color: string }> = {
  directional: { name: 'Sun', tagline: 'Parallel rays from far away', details: ['Casts real shadows', 'Azimuth and elevation set where it shines from', 'The main outdoor light'], color: '#fbbf24' },
  ambient: { name: 'Ambient', tagline: 'The same soft light everywhere', details: ['No shadows, no direction', 'Lifts the dark so nothing is pure black', 'Start low: 0.3 to 1'], color: '#e9d5ff' },
  hemisphere: { name: 'Hemisphere', tagline: 'Sky colour above, ground colour below', details: ['A natural gradient', 'Feels like being outdoors', 'Good for nature scenes'], color: '#7dd3fc' },
  environment: { name: 'Environment', tagline: 'The sky itself lights the world', details: ['Real reflections on shiny things', 'Makes metal shine', 'One per world is enough'], color: '#5eead4' },
  point: { name: 'Point', tagline: 'Shines the same way all round', details: ['Like a light bulb', 'Place it near things for a local glow', 'Stands in the world where you put it'], color: '#fde68a' },
  spot: { name: 'Spot', tagline: 'A cone of light aimed at something', details: ['Angle sets how wide the cone is', 'Azimuth and elevation aim it', 'Dramatic: it can go very bright'], color: '#fb923c' },
}

/** Each light type's own small picture. */
export function LightPicture({ type, size = 28 }: { type: string; size?: number }) {
  const c = LIGHT_INFO[type]?.color ?? '#fde68a'
  const common = { width: size, height: size, viewBox: '0 0 32 32', 'aria-hidden': true } as const
  switch (type) {
    case 'directional': return (
      <svg {...common}><circle cx="16" cy="16" r="6.5" fill={c} />
        {Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4; return <line key={i} x1={16 + Math.cos(a) * 9.5} y1={16 + Math.sin(a) * 9.5} x2={16 + Math.cos(a) * 14} y2={16 + Math.sin(a) * 14} stroke={c} strokeWidth="2.4" strokeLinecap="round" /> })}
      </svg>
    )
    case 'ambient': return (
      <svg {...common}><defs><radialGradient id="lp-amb"><stop offset="0" stopColor={c} stopOpacity="0.95" /><stop offset="0.6" stopColor={c} stopOpacity="0.45" /><stop offset="1" stopColor={c} stopOpacity="0" /></radialGradient></defs>
        <circle cx="16" cy="16" r="15" fill="url(#lp-amb)" /><circle cx="16" cy="16" r="5" fill="#fff" opacity="0.8" />
      </svg>
    )
    case 'hemisphere': return (
      <svg {...common}><clipPath id="lp-hemi"><circle cx="16" cy="16" r="12" /></clipPath>
        <g clipPath="url(#lp-hemi)"><rect x="0" y="0" width="32" height="16" fill={c} /><rect x="0" y="16" width="32" height="16" fill="#65a30d" /></g>
        <circle cx="16" cy="16" r="12" fill="none" stroke="#fff" strokeOpacity="0.5" strokeWidth="1.2" />
      </svg>
    )
    case 'environment': return (
      <svg {...common}><circle cx="16" cy="16" r="12" fill="#0f766e" stroke={c} strokeWidth="2" />
        <ellipse cx="16" cy="16" rx="12" ry="4.5" fill="none" stroke={c} strokeWidth="1.3" /><ellipse cx="16" cy="16" rx="4.5" ry="12" fill="none" stroke={c} strokeWidth="1.3" />
        <circle cx="11.5" cy="11" r="2.6" fill="#fff" opacity="0.85" />
      </svg>
    )
    case 'point': return (
      <svg {...common}><circle cx="16" cy="13" r="8" fill={c} /><rect x="12.5" y="20" width="7" height="5" rx="1" fill="#9ca3af" /><rect x="13.5" y="25.5" width="5" height="2.5" rx="1" fill="#6b7280" />
        <circle cx="16" cy="13" r="11.5" fill="none" stroke={c} strokeOpacity="0.4" strokeWidth="1.5" />
      </svg>
    )
    case 'spot': return (
      <svg {...common}><path d="M11 4 h10 l-2 7 h-6 z" fill="#9ca3af" /><path d="M13 11 L5 29 H27 L19 11 Z" fill={c} opacity="0.75" /><ellipse cx="16" cy="29" rx="11" ry="2" fill={c} />
      </svg>
    )
    default: return <svg {...common}><circle cx="16" cy="16" r="10" fill={c} /></svg>
  }
}

/** Azimuth: a compass with its needle. */
export function AzimuthPicture() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden><circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10 3 L12 10 L10 17 L8 10 Z" fill="currentColor" opacity="0.9" /><circle cx="10" cy="10" r="1.3" fill="#000" /></svg>
  )
}

/** Elevation: the angle of the light over the ground. */
export function ElevationPicture() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden><line x1="2" y1="17" x2="18" y2="17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <line x1="3" y1="17" x2="15" y2="5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><path d="M8.5 17 A 5.5 5.5 0 0 0 7 13" fill="none" stroke="currentColor" strokeWidth="1.3" /><circle cx="16" cy="4" r="2" fill="currentColor" /></svg>
  )
}

/**
 * A tooltip drawn on the page (so no window clips it), kept inside the screen: above the anchor when there is room,
 * else below; when `beside` is given (the window's box), it sits to the side of the window instead, so it never covers
 * what is being adjusted.
 */
export function LightTip({ type, anchor, beside }: { type: string; anchor: DOMRect; beside?: DOMRect | null }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const info = LIGHT_INFO[type]
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof window === 'undefined') return
    const w = el.offsetWidth, h = el.offsetHeight, vw = window.innerWidth, vh = window.innerHeight, m = 8
    const clampX = (x: number) => Math.max(m, Math.min(vw - w - m, x))
    const clampY = (y: number) => Math.max(m, Math.min(vh - h - m, y))
    if (beside) {
      const right = beside.right + m, left = beside.left - w - m
      const x = right + w <= vw - m ? right : left >= m ? left : clampX(right)
      setPos({ left: x, top: clampY(anchor.top) })
      return
    }
    const above = anchor.top - h - m
    setPos({ left: clampX(anchor.left + anchor.width / 2 - w / 2), top: above >= m ? above : clampY(anchor.bottom + m) })
  }, [anchor, beside])
  if (!info || typeof document === 'undefined') return null
  return createPortal(
    <div ref={ref} role="tooltip" className="pointer-events-none fixed w-56 rounded-lg border p-2.5 text-[12px] leading-snug shadow-xl"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, zIndex: 'calc(var(--z-tip) + 5)', background: 'rgba(8,8,12,0.95)', borderColor: `${info.color}55` }} data-light-tip={type}>
      <div className="mb-1 flex items-center gap-2"><LightPicture type={type} size={20} /><span className="text-[13px] font-bold" style={{ color: info.color }}>{info.name}</span></div>
      <div className="mb-1 text-white/85">{info.tagline}</div>
      {info.details.map(d => <div key={d} className="text-white/60">· {d}</div>)}
    </div>,
    document.body,
  )
}

/** Hovering shows the tip (on the page, inside the screen). */
export function WithTip({ type, beside, children, className }: { type: string; beside?: () => DOMRect | null; children: ReactNode; className?: string }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  return (
    <div className={className} onMouseEnter={event => setAnchor(event.currentTarget.getBoundingClientRect())} onMouseLeave={() => setAnchor(null)}>
      {children}
      {anchor && <LightTip type={type} anchor={anchor} beside={beside?.() ?? null} />}
    </div>
  )
}

/** The big colour swatch: the whole square is the colour picker. */
export function Swatch({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <label className="flex cursor-pointer flex-col items-center gap-1" title={`${label}: ${value}`}>
      <span className="relative block h-12 w-12 overflow-hidden rounded-md border-2 border-white/30 shadow-inner" style={{ background: value }}>
        <input type="color" value={value} onChange={event => onChange(event.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={label} />
      </span>
      <span className="text-[10.5px] text-white/60">{label}</span>
    </label>
  )
}
