'use client'

import { useEffect, useMemo, useRef } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

import { useAudioManager } from '@/lib/audio-manager'
import { holdUIFocusForMenuTransition } from '@/lib/input-manager'
import { railIconFor, railPlateFor, useRailLook, type RailIcon, type RailLookId } from '@/lib/rail-look'
import { GLASS_DISPLAY_STACK, GLASS_FONT_STACK, PARCHMENT_BTN_URLS } from '@/components/ui-kit/theme-tokens'
import { cellsPath, textCells, textWidth } from '@/components/forge/splash/intro-overlay'

const PARCHMENT_STRIP_BY_ICON: Partial<Record<RailIcon, string>> = {
  menu: PARCHMENT_BTN_URLS[0],
  world: PARCHMENT_BTN_URLS[1],
  spells: PARCHMENT_BTN_URLS[2],
  profile: PARCHMENT_BTN_URLS[3],
  agents: PARCHMENT_BTN_URLS[4],
}

function parchmentStripFor(icon: RailIcon, label: string): string {
  const mapped = PARCHMENT_STRIP_BY_ICON[icon]
  if (mapped) return mapped
  let h = 0
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0
  return PARCHMENT_BTN_URLS[h % PARCHMENT_BTN_URLS.length]
}

export const GAME_MENU_FONT ='"Arial Black", Impact, "Segoe UI Black", "Trebuchet MS", system-ui, "Apple Color Emoji", "Oasis Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'

interface GameMenuButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  sublabel?: string
  marker?: ReactNode
  accent?: string
  active?: boolean
  widthClassName?: string
  showCaret?: boolean
  /** Colour of the sublabel (an agent needing attention, say). */
  sublabelColor?: string
  /** Force a look (the picker's previews). Otherwise the owner's pick in Settings > Experiments. */
  look?: RailLookId
}

// ── The rail looks other than Classic: one structure, one stylesheet per look ──────────────────

const ICON_PATHS: Record<Exclude<RailIcon, 'none'>, string> = {
  menu: 'M4 7h16M4 12h16M4 17h10',
  world: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3.2 3 3.2 15 0 18M12 3c-3.2 3-3.2 15 0 18',
  spells: 'M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  agents: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 19c0-3 2.7-5 6-5s6 2 6 5M16.5 11a2.5 2.5 0 1 0 0-5M17.5 14c2.2.4 3.5 2 3.5 4.5',
  chat: 'M4 5h16v11H9l-5 4zM8 9.5h8M8 12.5h5',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c0-3.6 3.6-6 8-6s8 2.4 8 6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1',
  help: 'M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 17.5v.5',
}

function RailIconSvg({ icon }: { icon: RailIcon }) {
  if (icon === 'none') return <svg viewBox="0 0 24 24" aria-hidden><path d="M12 5l7 7-7 7-7-7z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>
  return <svg viewBox="0 0 24 24" aria-hidden><path d={ICON_PATHS[icon]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

/** A label in the Oasis dot-matrix letters (the Arcade look): the same on every system, no font file. */
function PixelLabel({ text }: { text: string }) {
  const upper = text.toUpperCase()
  const d = useMemo(() => cellsPath(textCells(upper, 0, 0, 1).flat(), 1, 'square', 1), [upper])
  const width = Math.max(1, textWidth(upper, 1))
  return (
    <svg viewBox={`0 0 ${width} 7`} height="11" width={Math.min(78, width * (11 / 7))} preserveAspectRatio="xMinYMid meet" aria-hidden style={{ display: 'block', shapeRendering: 'crispEdges' }}>
      <path d={d} fill="currentColor" />
    </svg>
  )
}

export const RAIL_LOOK_CSS = `
.orb { position: relative; display: flex; align-items: center; gap: 7px; height: 44px; min-width: 142px; padding: 0 9px 0 7px; text-align: left; cursor: pointer; color: #fff; outline: none; -webkit-tap-highlight-color: transparent; transition: transform 140ms cubic-bezier(0.2, 0.9, 0.3, 1.2), box-shadow 140ms ease-out, border-color 140ms ease-out, background 140ms ease-out, filter 140ms ease-out; }
.orb:disabled { cursor: default; opacity: 0.5; }
/* Hover: towards you (a little larger, in place), not sideways. */
.orb:hover:not(:disabled) { transform: scale(1.08); z-index: 1; }
.orb:active:not(:disabled) { transform: scale(0.97); }
.orb:focus-visible { box-shadow: 0 0 0 2px #fff; }
.orb-icon { flex: none; display: flex; align-items: center; justify-content: center; width: 26px; height: 26px; }
.orb-icon svg { width: 17px; height: 17px; display: block; }
.orb-text { min-width: 0; flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 2px; }
.orb-label { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.05; }
.orb-sub { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 9px; line-height: 1; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(255,255,255,0.55); }
.orb-caret { flex: none; width: 0; height: 0; border-top: 4px solid transparent; border-bottom: 4px solid transparent; border-left: 6px solid var(--orb-accent); opacity: 0.75; transition: transform 140ms ease-out; }
.orb:hover .orb-caret { opacity: 1; }
/* Phones: 44 px tall at least, a finger's size (P0 28 Nov: at the event people could not hit the 30-36 px buttons). */
@media (max-width: 700px) { .orb { height: 44px; min-width: 96px; gap: 5px; padding: 0 7px 0 5px; } .orb-icon { width: 18px; height: 18px; } .orb-icon svg { width: 13px; height: 13px; } .orb-sub { display: none; } }

/* Forged: the spell book's material. A painted stone plate in gem-set iron (public/ui/rail/plate-*.png), the label carved in gold.
   Its painted iron bar is 49 px tall inside the 58 px PNG (4.5 px diamond tips top & bottom). Every sibling theme matches that 49 px bar height on desktop and 44 px on phone. */
.orb[data-look="forged"] { height: 58px; padding: 0 20px; justify-content: center; border: 0; background: var(--orb-plate) center / 100% 100% no-repeat; font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, 'Book Antiqua', 'URW Palladio L', 'Iowan Old Style', Georgia, serif; filter: drop-shadow(0 5px 7px rgba(0,0,0,0.55)); }
.orb[data-look="forged"] .orb-icon, .orb[data-look="forged"] .orb-caret { display: none; }
.orb[data-look="forged"] .orb-text { align-items: center; text-align: center; gap: 1px; }
.orb[data-look="forged"] .orb-label { font-size: 14.5px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #f1dca8; background: linear-gradient(180deg, #fff3cf 0%, #e9c877 55%, #b98a3a 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 1px 0 rgba(0,0,0,0.95)) drop-shadow(0 0 5px rgba(0,0,0,0.8)); }
.orb[data-look="forged"] .orb-sub { font-size: 8.5px; letter-spacing: 0.14em; color: rgba(236,222,190,0.72); text-shadow: 0 1px 2px #000; }
.orb[data-look="forged"]:hover:not(:disabled) { filter: drop-shadow(0 6px 9px rgba(0,0,0,0.6)) drop-shadow(0 0 9px var(--orb-accent)) brightness(1.22); }
.orb[data-look="forged"][data-active="1"] { filter: drop-shadow(0 6px 9px rgba(0,0,0,0.6)) drop-shadow(0 0 12px var(--orb-accent)) brightness(1.38) saturate(1.2); }
@media (max-width: 700px) { .orb[data-look="forged"] { height: 44px; padding: 0 18px; } .orb[data-look="forged"] .orb-label { font-size: 9.5px; letter-spacing: 0.06em; } }

/* Parchment: 5 separate distinct deckled torn antique paper strips (zero green bars, no identical repeats), exact Forged bar height (49 px desktop / 44 px phone). */
.orb[data-look="parchment"] { box-sizing: border-box; height: 49px; padding: 0 12px; justify-content: center; border: 0; border-radius: 0; background: var(--orb-parchment-strip) center / 100% 100% no-repeat transparent; box-shadow: none; filter: drop-shadow(0 4px 6px rgba(24,12,4,0.62)); font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif; color: #221104; }
.orb[data-look="parchment"] .orb-icon, .orb[data-look="parchment"] .orb-caret { display: none; }
.orb[data-look="parchment"] .orb-text { align-items: center; text-align: center; gap: 1px; }
.orb[data-look="parchment"] .orb-label { font-size: 13.5px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #221104; text-shadow: 0 1px 0 rgba(255,244,212,0.65); }
.orb[data-look="parchment"] .orb-sub { font-size: 9px; font-family: ${GLASS_FONT_STACK}; font-weight: 700; color: #5c2d0b !important; letter-spacing: 0.08em; }
.orb[data-look="parchment"]:hover:not(:disabled) { filter: drop-shadow(0 5px 8px rgba(24,12,4,0.72)) brightness(1.06); }
.orb[data-look="parchment"][data-active="1"] { filter: drop-shadow(0 4px 7px rgba(24,12,4,0.74)) drop-shadow(0 0 8px rgba(245,190,92,0.65)) sepia(0.24) brightness(0.86) contrast(1.14); }
.orb[data-look="parchment"][data-active="1"] .orb-label { color: #160902; }
.orb[data-look="parchment"][data-active="1"] .orb-sub { color: #4a2206 !important; }
.orb[data-look="parchment"]:focus-visible { outline: 2px solid #7c2d12; outline-offset: 1px; }
@media (max-width: 700px) { .orb[data-look="parchment"] { height: 44px; padding: 0 8px; } .orb[data-look="parchment"] .orb-label { font-size: 10px; letter-spacing: 0.06em; } }

/* Glass: whole-pane tinted translucent glass (NO vertical colour bar!), blur 4 px, specular top rim, centered epic Orbitron display lettering, exact Forged bar height (49 px desktop / 44 px phone). */
.orb[data-look="glass"] { box-sizing: border-box; height: 49px; padding: 0 6px; justify-content: center; border-radius: 11px; border: 1px solid color-mix(in srgb, var(--orb-accent) 62%, rgba(255,255,255,0.45)); background: linear-gradient(155deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.04) 44%, rgba(6,12,24,0.18) 100%), color-mix(in srgb, var(--orb-accent) 40%, rgba(16,26,42,0.34)); -webkit-backdrop-filter: var(--kit-glass-blur, blur(4px)) saturate(1.35); backdrop-filter: var(--kit-glass-blur, blur(4px)) saturate(1.35); box-shadow: inset 0 1.5px 0 rgba(255,255,255,0.54), inset 0 -1px 0 rgba(0,0,0,0.28), 0 6px 18px rgba(0,0,0,0.36); font-family: ${GLASS_DISPLAY_STACK}; color: #ffffff; }
.orb[data-look="glass"] .orb-icon, .orb[data-look="glass"] .orb-caret { display: none; }
.orb[data-look="glass"] .orb-text { align-items: center; text-align: center; gap: 1px; }
.orb[data-look="glass"] .orb-label { font-family: ${GLASS_DISPLAY_STACK}; font-size: 13.5px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; color: #ffffff; text-shadow: 0 1px 3px rgba(0,0,0,0.92), 0 0 10px rgba(125,211,252,0.42); }
.orb[data-look="glass"] .orb-sub { font-family: ${GLASS_DISPLAY_STACK}; font-size: 8.5px; font-weight: 700; letter-spacing: 0.08em; color: rgba(240,248,255,0.95); text-shadow: 0 1px 2px rgba(0,0,0,0.92); }
.orb[data-look="glass"]:hover:not(:disabled):not([data-active="1"]) { border-color: color-mix(in srgb, var(--orb-accent) 82%, #ffffff); background: linear-gradient(155deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.06) 46%, rgba(6,12,24,0.14) 100%), color-mix(in srgb, var(--orb-accent) 52%, rgba(16,26,42,0.32)); box-shadow: inset 0 1.5px 0 rgba(255,255,255,0.68), 0 6px 18px rgba(0,0,0,0.42), 0 0 16px -4px var(--orb-accent); }
.orb[data-look="glass"][data-active="1"] { border-color: rgba(125,224,255,0.88); background: linear-gradient(155deg, rgba(255,255,255,0.30) 0%, rgba(255,255,255,0.08) 46%, rgba(6,12,24,0.12) 100%), color-mix(in srgb, var(--orb-accent) 58%, rgba(18,38,64,0.38)); box-shadow: inset 0 1.5px 0 rgba(255,255,255,0.72), 0 0 18px rgba(125,211,252,0.45), 0 8px 20px rgba(0,0,0,0.4); }
.orb[data-look="glass"]:focus-visible { box-shadow: 0 0 0 2px #93c5fd, 0 0 0 4px rgba(10,16,28,0.9); }
@media (max-width: 700px) { .orb[data-look="glass"] { height: 44px; padding: 0 4px; border-radius: 9px; } .orb[data-look="glass"] .orb-label { font-size: 10px; letter-spacing: 0.02em; } }

/* Terminal: crisp ASCII TUI box, JetBrains Mono, phosphor green & amber on obsidian, exact Forged bar height (49 px desktop / 44 px phone). */
.orb[data-look="terminal"] { box-sizing: border-box; height: 49px; padding: 0 9px 0 11px; justify-content: flex-start; border-radius: 0; border: 1px solid #22c55e; background: #050b07; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.22), 0 4px 12px rgba(0,0,0,0.68); font-family: var(--font-jetbrains-mono), ui-monospace, 'Cascadia Mono', Consolas, monospace; color: #9bf6b8; }
.orb[data-look="terminal"] .orb-icon, .orb[data-look="terminal"] .orb-caret { display: none; }
.orb[data-look="terminal"] .orb-text { align-items: flex-start; gap: 1px; }
.orb[data-look="terminal"] .orb-label { font-size: 12.5px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #9bf6b8; text-shadow: 0 0 8px rgba(74,222,128,0.28); }
.orb[data-look="terminal"] .orb-label::before { content: '> '; color: #4ade80; font-weight: 800; }
.orb[data-look="terminal"] .orb-sub { font-size: 8.5px; letter-spacing: 0.06em; color: #fbbf24; padding-left: 14px; }
.orb[data-look="terminal"]:hover:not(:disabled):not([data-active="1"]) { border-color: #86efac; background: #0a1f12; box-shadow: inset 0 0 0 1px rgba(134,239,172,0.4), 0 0 14px rgba(34,197,94,0.38); }
.orb[data-look="terminal"][data-active="1"] { background: #22c55e; border-color: #86efac; color: #041108; box-shadow: 0 0 14px rgba(34,197,94,0.55); }
.orb[data-look="terminal"][data-active="1"]:hover:not(:disabled) { background: #4ade80; border-color: #bbf7d0; color: #041108; box-shadow: 0 0 18px rgba(74,222,128,0.65); }
.orb[data-look="terminal"][data-active="1"] .orb-label { color: #041108; text-shadow: none; }
.orb[data-look="terminal"][data-active="1"] .orb-label::before { color: #041108; }
.orb[data-look="terminal"][data-active="1"] .orb-sub { color: #041108 !important; font-weight: 800; }
.orb[data-look="terminal"]:focus-visible { box-shadow: 0 0 0 2px #fbbf24, 0 0 0 4px #050b07; }
@media (max-width: 700px) { .orb[data-look="terminal"] { height: 44px; padding: 0 7px 0 8px; } .orb[data-look="terminal"] .orb-label { font-size: 9.5px; letter-spacing: 0.03em; } .orb[data-look="terminal"] .orb-label::before { content: '>'; margin-right: 2px; } }

/* Arcade: pixel letters, hard edges, block shadow */
.orb[data-look="arcade"] { border-radius: 0; border: 2px solid #fff; background: #12121c; box-shadow: 4px 4px 0 var(--orb-accent); font-family: ui-monospace, 'Cascadia Mono', Consolas, Menlo, monospace; transition: transform 70ms steps(2), box-shadow 70ms steps(2), background 70ms steps(2); }
.orb[data-look="arcade"] .orb-icon { color: var(--orb-accent); }
.orb[data-look="arcade"] .orb-icon svg { stroke-linecap: square; stroke-linejoin: miter; }
.orb[data-look="arcade"] .orb-sub { font-size: 8.5px; font-weight: 700; }
.orb[data-look="arcade"] .orb-caret { border-left-color: #fff; }
.orb[data-look="arcade"]:hover:not(:disabled) { transform: scale(1.08); box-shadow: 6px 6px 0 var(--orb-accent); }
.orb[data-look="arcade"]:active:not(:disabled) { transform: scale(0.97); box-shadow: 1px 1px 0 var(--orb-accent); }
.orb[data-look="arcade"][data-active="1"] { background: var(--orb-accent); color: #0b0b12; }
.orb[data-look="arcade"][data-active="1"] .orb-icon, .orb[data-look="arcade"][data-active="1"] .orb-sub { color: #0b0b12; }
.orb[data-look="arcade"][data-active="1"] .orb-caret { border-left-color: #0b0b12; }

/* One size for every plate of the always-on rail (Menu, World, Spells, Character, Upgrade, Agents), whatever sits around the button: World and Agents are
   wrapped in a div, and a button in a div takes its text's width (World was visibly narrower than Menu on a phone held sideways; Hipster, 14 Dec). The
   rail container (Scene.tsx, data-rail) sets --rail-w; heights come from the rules above and below. */
[data-rail] { --rail-w: 142px; }
@media (max-width: 700px) { [data-rail] { --rail-w: 106px; } }
@media (max-height: 480px) and (pointer: coarse) { [data-rail] { --rail-w: 112px; } }
[data-rail][data-rail-rows] { display: grid; grid-auto-flow: column; grid-template-rows: repeat(var(--rail-rows), auto); column-gap: 4px; align-items: start; pointer-events: none; }
[data-rail][data-rail-rows] .orb, [data-rail][data-rail-rows] button, [data-rail][data-rail-rows] a, [data-rail][data-rail-rows] input, [data-rail][data-rail-rows] select, [data-rail][data-rail-rows] textarea, [data-rail][data-rail-rows] [role="button"], [data-rail][data-rail-rows] [data-ui-panel], [data-rail][data-rail-rows] [data-rail-menu] { pointer-events: auto; }
[data-rail] > .orb.orb[data-look], [data-rail] > div > .orb.orb[data-look] { box-sizing: border-box; width: var(--rail-w); min-width: var(--rail-w); max-width: var(--rail-w); flex: none; }
/* A phone on its side (short and touch): the rail is 34 px plates, no second line, so four of them end above the joystick (Hipster, 13 Dec: the 58 px plates covered it). */
@media (max-height: 480px) and (pointer: coarse) { .orb.orb, .orb.orb[data-look] { height: var(--rail-plate-h, min(34px, max(26px, calc((100dvh - 164px) / 5)))); min-width: 92px; padding: 0 10px; gap: 4px; } .orb.orb .orb-sub { display: none; } .orb.orb[data-look="forged"] { padding: 0 18px; } .orb.orb[data-look="forged"] .orb-label { font-size: 9.5px; letter-spacing: 0.06em; } .orb.orb[data-look="terminal"] .orb-label, .orb.orb[data-look="parchment"] .orb-label, .orb.orb[data-look="glass"] .orb-label { font-size: 10px; } .orb.orb[data-look="parchment"] { border-top-width: 2px; border-bottom-width: 2px; } }
/* These buttons carry their name: the hover bubble of .oasis-tooltip (which the old cut-corner shape clipped away) stays off. */
.orb.oasis-tooltip::before, .orb.oasis-tooltip::after { content: none; display: none; }
.orb-line, .orb-gem { display: none; pointer-events: none; }
@media (prefers-reduced-motion: reduce) { .orb, .orb-line, .orb-caret { transition: none; } }
`

let railCssInjected = false
function ensureRailCss() {
  if (railCssInjected || typeof document === 'undefined') return
  railCssInjected = true
  const style = document.getElementById('oasis-rail-look-css') ?? document.head.appendChild(document.createElement('style'))
  style.id = 'oasis-rail-look-css'
  style.textContent = RAIL_LOOK_CSS
}

export function GameMenuButton({
  label,
  sublabel,
  marker: _marker,
  accent = '#22D3EE',
  active = false,
  widthClassName = 'min-w-[110px] max-w-[142px] max-[700px]:min-w-[70px] max-[700px]:max-w-[82px]',
  showCaret = true,
  sublabelColor,
  look: forcedLook,
  className = '',
  onMouseEnter: _legacyMouseEnter,
  onPointerDown,
  onPointerEnter,
  onPointerLeave,
  ...buttonProps
}: GameMenuButtonProps) {
  const hoverActiveRef = useRef(false)
  const pickedLook = useRailLook()
  const look = forcedLook ?? pickedLook

  // The rail's shared layout rules (the second column of a very short screen, the plate sizes) belong to every look: Classic installs them on a cold load too (Merge Kid, 6e2ecc9b).
  ensureRailCss()
  if (look !== 'classic') {
    const icon = railIconFor(label)
    const plates = railPlateFor(icon)
    const stripUrl = parchmentStripFor(icon, label)
    return (
      <button
        {...buttonProps}
        onPointerDown={(event) => {
          if (!event.currentTarget.disabled) holdUIFocusForMenuTransition()
          onPointerDown?.(event)
        }}
        onPointerEnter={(event) => {
          if (!hoverActiveRef.current) {
            useAudioManager.getState().play('buttonHover')
            hoverActiveRef.current = true
          }
          onPointerEnter?.(event)
        }}
        onPointerLeave={(event) => {
          hoverActiveRef.current = false
          onPointerLeave?.(event)
        }}
        aria-label={buttonProps['aria-label'] ?? label}
        data-look={look}
        data-active={active ? '1' : '0'}
        className={`orb ${widthClassName} ${className}`}
        style={{
          ['--orb-accent' as string]: accent,
          ['--orb-plate' as string]: `url(/ui/rail/plate-${plates.plate}.png)`,
          ['--orb-plaque' as string]: `url(/ui/rail/parchment-${plates.plaque}.png)`,
          ['--orb-parchment-strip' as string]: `url(${stripUrl})`,
          ...(buttonProps.style || {}),
        }}
      >
        <span className="orb-icon"><RailIconSvg icon={railIconFor(label)} /></span>
        <span className="orb-text">
          <span className="orb-label">{look === 'arcade' ? <PixelLabel text={label} /> : label}</span>
          {sublabel && <span className="orb-sub" style={sublabelColor ? { color: sublabelColor } : undefined}>{sublabel}</span>}
        </span>
        {showCaret && <span className="orb-caret" />}
        <span className="orb-line" /><span className="orb-gem" />
      </button>
    )
  }

  return (
    <button
      {...buttonProps}
      data-rail-plate=""
      onPointerDown={(event) => {
        if (!event.currentTarget.disabled) holdUIFocusForMenuTransition()
        onPointerDown?.(event)
      }}
      onPointerEnter={(event) => {
        if (!hoverActiveRef.current) {
          useAudioManager.getState().play('buttonHover')
          hoverActiveRef.current = true
        }
        onPointerEnter?.(event)
      }}
      onPointerLeave={(event) => {
        hoverActiveRef.current = false
        onPointerLeave?.(event)
      }}
      className={`group relative h-11 max-[700px]:h-7 [@media(max-height:480px)_and_(pointer:coarse)]:!h-[var(--rail-plate-h,28px)] ${widthClassName} overflow-hidden rounded-lg border bg-black/80 px-3 max-[700px]:px-1.5 text-left text-white shadow-[0_0_28px_rgba(34,211,238,0.16)] transition hover:border-white/70 hover:shadow-[0_0_44px_rgba(34,211,238,0.24)] ${className}`}
      style={{
        borderColor: active ? `${accent}aa` : `${accent}4d`,
        clipPath: 'polygon(0 0, calc(100% - 13px) 0, 100% 13px, 100% 100%, 0 100%)',
        fontFamily: GAME_MENU_FONT,
        boxShadow: active
          ? `0 0 36px ${accent}44, inset 0 0 0 1px rgba(255,255,255,0.08)`
          : `0 0 24px ${accent}22, inset 0 0 0 1px rgba(255,255,255,0.05)`,
        textShadow: '0 1px 0 rgba(0,0,0,0.95), 0 0 10px rgba(255,255,255,0.18)',
        ...(buttonProps.style || {}),
      }}
    >
      <span
        className="absolute inset-0 opacity-90"
        style={{
          background: `linear-gradient(105deg, ${accent}28, rgba(255,255,255,0.045) 48%, rgba(250,204,21,0.10))`,
        }}
      />
      <span
        className="absolute inset-x-0 top-0 h-px"
        style={{ background: `linear-gradient(90deg, transparent, ${accent}, transparent)` }}
      />
      <span
        className="absolute bottom-0 left-0 top-0 w-1"
        style={{ background: `linear-gradient(180deg, ${accent}, rgba(255,255,255,0.18))` }}
      />
      <span className="absolute inset-0 opacity-0 transition group-hover:opacity-100" style={{ background: `radial-gradient(circle at 18% 22%, ${accent}66, transparent 35%)` }} />
      <span className="relative flex h-full items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-black uppercase tracking-[0.12em] max-[700px]:text-[8px] max-[700px]:tracking-[0.08em]">{label}</span>
          {sublabel && (
            <span className="mt-0.5 block truncate text-[10px] uppercase tracking-[0.12em] text-white/55" style={sublabelColor ? { color: sublabelColor } : undefined}>
              {sublabel}
            </span>
          )}
        </span>
        {showCaret && (
          <span
            className="h-0 w-0 shrink-0 border-b-[4px] border-l-[6px] border-t-[4px] border-b-transparent border-t-transparent"
            style={{ borderLeftColor: `${accent}aa` }}
          />
        )}
      </span>
    </button>
  )
}

/** (The Classic look's plates carry data-rail-plate and take the same height from --rail-plate-h, so the fit counts and sizes them too.)
 *  In a short landscape on a touch screen the rail's plates share the height above the joystick (its top is 136 px above the bottom edge): the more plates,
 *  the shorter each (22 to 34 px). It sets --rail-plate-h on the page, which the plates and the Fullscreen chip (the rail's mirror) both read, so they stay equal.
 *  If even 22 px plates would not fit (six of them under about 290 px), the rail takes a second column (data-rail-rows) so nothing reaches the joystick.
 *  Elsewhere the variable is removed and the plates keep their usual height (Merge Kid, 14 Dec: five plates reached the joystick at 300 px, six at 360 px). */
export function railPlateLayoutFor(viewportHeight: number, plates: number, reserve = 0): { height: number; rows: number } {
  const n = Math.max(1, plates)
  // `reserve`: px the plates need besides their own height (the village's Agents plate stands 12 px under the rail, 8 more than a rail gap).
  const room = viewportHeight - 150 - reserve
  const whole = Math.floor((room - (n - 1) * 4) / n)
  if (whole >= 22) return { height: Math.min(34, whole), rows: n }
  const rows = Math.max(1, Math.min(n, Math.floor((room + 4) / 26)))
  return { height: Math.max(22, Math.min(34, Math.floor((room - (rows - 1) * 4) / rows))), rows }
}

export function railPlateHeightFor(viewportHeight: number, plates: number): number {
  return railPlateLayoutFor(viewportHeight, plates).height
}

export function RailPlateFit() {
  useEffect(() => {
    const mq = window.matchMedia('(max-height: 480px) and (pointer: coarse)')
    const root = document.documentElement
    const fit = () => {
      const rail = document.querySelector('[data-rail]') as HTMLElement | null
      if (!mq.matches) { root.style.removeProperty('--rail-plate-h'); rail?.removeAttribute('data-rail-rows'); return }
      const plates = rail ? [...rail.querySelectorAll('.orb, [data-rail-plate]')].filter(plate => plate.getClientRects().length > 0).length : 5
      // The village profile's Agents plate is its own box under the rail (VillageAgentsMenu): it takes a plate's height of the same room (Citizens, 14 Dec: at 540x320 it stood on the stick).
      const below = document.querySelector('[data-ui-panel="village-agents"]') ? 1 : 0
      const layout = railPlateLayoutFor(window.innerHeight, (plates || 5) + below, below * 8)
      root.style.setProperty('--rail-plate-h', layout.height + 'px')
      if (rail) {
        if (layout.rows < plates + below) { const railRows = Math.max(1, layout.rows - below); rail.setAttribute('data-rail-rows', String(railRows)); rail.style.setProperty('--rail-rows', String(railRows)) }
        else { rail.removeAttribute('data-rail-rows'); rail.style.removeProperty('--rail-rows') }
      }
    }
    fit()
    const rail = document.querySelector('[data-rail]')
    const watcher = rail ? new MutationObserver(fit) : null
    if (rail) watcher?.observe(rail, { childList: true, subtree: true })
    window.addEventListener('resize', fit)
    window.addEventListener('oasis:rail-changed', fit)
    mq.addEventListener('change', fit)
    return () => {
      watcher?.disconnect(); window.removeEventListener('resize', fit); window.removeEventListener('oasis:rail-changed', fit); mq.removeEventListener('change', fit)
      root.style.removeProperty('--rail-plate-h'); rail?.removeAttribute('data-rail-rows')
    }
  }, [])
  return null
}
