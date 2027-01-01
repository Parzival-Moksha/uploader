'use client'

import type { ReactNode } from 'react'
import { forgedPlateBgCss, GLASS_DISPLAY_STACK, GLASS_FONT_STACK, PARCHMENT_SHEET_URL } from '@/components/ui-kit/theme-tokens'

// The LOOK of Mindcraft and the work counter (Hipster). Content and logic are the Mission Wall
// agent's, in MindcraftView.tsx and WorkVowHud.tsx; those files only carry the class names below.
//
// Materials are the spell book's: painted stone plates in gem-set iron and a jewelled frame
// (public/ui/rail, cut from the atlases in public/ui/wizard-textures), the dark page, gold
// lettering. Cinzel is for titles only. Body text is Space Grotesk, the plain face the Oasis
// already ships, at 16px so the panel can be read. No 3D, nothing animated at rest.

export const MC_DISPLAY = "var(--font-cinzel), 'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, 'Apple Color Emoji', 'Oasis Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', serif"
export const MC_BODY = "var(--font-space-grotesk), 'Space Grotesk', 'Segoe UI', system-ui, sans-serif"
/** Stats popup text size (owner, 9 Dec: 20-30% smaller than 24px -> 18px). */
export const STATS_FONT_SIZE_PX = 18

const CSS = `
.mc-scope { font-family: ${MC_BODY}; font-size: 16px; line-height: 1.45; color: #f6f1e6; font-variant-numeric: lining-nums tabular-nums; }
.mc-scope .mc-eyebrow { font-family: ${MC_BODY}; font-size: 16px; font-weight: 650; letter-spacing: 0.08em; text-transform: uppercase; color: #f0d78a; text-shadow: 0 1px 0 #000; }
.mc-scope .mc-title { font-family: ${MC_DISPLAY}; font-weight: 700; letter-spacing: 0.03em; color: #f1dca8; background: linear-gradient(180deg, #fff3cf 0%, #ecc978 58%, #b98a3a 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; filter: drop-shadow(0 1px 0 rgba(0,0,0,0.9)); }
.mc-scope .mc-title span { -webkit-text-fill-color: rgba(246,241,230,0.82); }
.mc-scope .mc-note { font-size: 16px; color: rgba(246,241,230,0.92); }
.mc-scope .mc-label { font-family: ${MC_BODY}; font-size: 16px; font-weight: 650; letter-spacing: 0.06em; text-transform: uppercase; color: #f0d78a; }
.mc-scope [class*="text-[10"],
.mc-scope [class*="text-[11px]"],
.mc-scope [class*="text-[12"],
.mc-scope [class*="text-[13px]"],
.mc-scope [class*="text-[14px]"],
.mc-scope [class*="text-[15px]"],
.mc-scope [class*="text-[15."] { font-size: 16px; line-height: 1.45; }
.mc-scope [class*="text-white/45"],
.mc-scope [class*="text-white/50"],
.mc-scope [class*="text-white/55"],
.mc-scope [class*="text-white/60"] { color: rgba(246, 241, 230, 0.9); }
/* The stats window uses the same Space Grotesk face at 18px (25% smaller than 24px; owner 9 Dec).
   data-work-detail covers the wider Stats popup. This does not set its width. */
.mc-scope.mc-stats-type,
.mc-scope[data-work-detail] { font-size: ${STATS_FONT_SIZE_PX}px; line-height: 1.4; }
.mc-scope.mc-stats-type [class*="text-[10"],
.mc-scope[data-work-detail] [class*="text-[10"],
.mc-scope.mc-stats-type [class*="text-[11"],
.mc-scope[data-work-detail] [class*="text-[11"],
.mc-scope.mc-stats-type [class*="text-[12"],
.mc-scope[data-work-detail] [class*="text-[12"],
.mc-scope.mc-stats-type [class*="text-[13"],
.mc-scope[data-work-detail] [class*="text-[13"],
.mc-scope.mc-stats-type [class*="text-[14"],
.mc-scope[data-work-detail] [class*="text-[14"],
.mc-scope.mc-stats-type [class*="text-[15"],
.mc-scope[data-work-detail] [class*="text-[15"],
.mc-scope.mc-stats-type [class*="text-[17px"],
.mc-scope[data-work-detail] [class*="text-[17px]"] { font-size: ${STATS_FONT_SIZE_PX}px; line-height: 1.4; }

/* Tabs and buttons: a painted plate each. They light up on hover and never change size: a plate grown at the edge of a
   scrolling panel made scrollbars, which moved it off the pointer, over and over (the owner, 10 Dec, on Send). */
.mc-scope .mc-tab, .mc-scope .mc-btn { border: 0; border-radius: 0; ${forgedPlateBgCss('silver')} color: #efe6d2; text-align: center; cursor: pointer; filter: drop-shadow(0 4px 5px rgba(0,0,0,0.5)); transition: filter 150ms ease-out; }
.mc-scope .mc-tab { min-width: 128px; padding: 13px 24px 12px; }
.mc-scope .mc-tab > :first-child { font-family: ${MC_BODY}; font-size: 16px; font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; color: #f6e7b8; text-shadow: 0 1px 0 #000; white-space: nowrap; }
.mc-scope .mc-tab > :last-child { font-family: ${MC_BODY}; font-size: 16px; color: rgba(246,241,230,0.9); white-space: nowrap; }
.mc-scope .mc-chip { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border: 0; border-radius: 0; background: url(/ui/rail/plate-silver.png) center / 100% 100% no-repeat; color: rgba(239,230,210,0.78); font-family: ${MC_BODY}; font-size: 16px; font-weight: 650; letter-spacing: 0.02em; line-height: 1.2; padding: 8px 18px 7px; text-shadow: 0 1px 0 #000; white-space: nowrap; cursor: pointer; filter: drop-shadow(0 3px 4px rgba(0,0,0,0.5)); transition: filter 150ms ease-out; }
.mc-scope .mc-chip:hover { filter: drop-shadow(0 3px 4px rgba(0,0,0,0.5)) drop-shadow(0 0 7px rgba(245,201,106,0.85)) brightness(1.25); }
.mc-scope .mc-chip:active { filter: brightness(0.9); }
.mc-scope .mc-chip[data-on="1"] { background-image: url(/ui/rail/plate-gold.png); color: #fff3cf; filter: drop-shadow(0 4px 5px rgba(0,0,0,0.55)) drop-shadow(0 0 8px rgba(245,201,106,0.6)) brightness(1.1); }
.mc-scope .mc-chip:focus-visible { outline: 2px solid #f0d78a; outline-offset: 2px; }
.mc-scope .mc-chip > i { width: 9px; height: 9px; border-radius: 999px; background: rgba(255,255,255,0.3); flex: none; }
.mc-scope .mc-chip[data-on="1"] > i { background: var(--chip-dot, #f1dca8); box-shadow: 0 0 6px var(--chip-dot, #f1dca8); }
@media (prefers-reduced-motion: reduce) { .mc-scope .mc-chip { transition: none; } }
.mc-scope .mc-tab:hover, .mc-scope .mc-btn:hover:not(:disabled) { filter: drop-shadow(0 4px 5px rgba(0,0,0,0.5)) drop-shadow(0 0 8px rgba(245,201,106,0.85)) brightness(1.28); }
.mc-scope .mc-tab:active, .mc-scope .mc-btn:active:not(:disabled) { filter: brightness(0.9); }
.mc-scope .mc-tab[data-on="1"] { ${forgedPlateBgCss('gold')} filter: drop-shadow(0 5px 7px rgba(0,0,0,0.55)) drop-shadow(0 0 9px rgba(245,201,106,0.75)) brightness(1.18); }
.mc-scope .mc-btn { display: block; width: 100%; padding: 13px 26px 12px; font-family: ${MC_BODY}; font-size: 16px; font-weight: 650; letter-spacing: 0.04em; color: #f6e7b8; text-shadow: 0 1px 0 #000; }
.mc-scope .mc-btn[data-tone="go"] { ${forgedPlateBgCss('green')} }
.mc-scope .mc-btn[data-tone="stop"] { ${forgedPlateBgCss('ember')} }
.mc-scope .mc-close { width: 40px; height: 32px; padding: 0; border: 0; border-radius: 0; ${forgedPlateBgCss('red')} font-family: ${MC_DISPLAY}; font-size: 12px; font-weight: 700; color: #ffe2c2; text-shadow: 0 1px 0 #000; cursor: pointer; transition: filter 150ms ease-out; }
.mc-scope .mc-close:hover { filter: drop-shadow(0 0 7px rgba(255,170,120,0.9)) brightness(1.3); background-color: transparent; }

/* Rows and boxes: an inlaid panel, bronze hairline, a lit top edge. */
.mc-scope .mc-card { border: 1px solid rgba(201,162,86,0.4); border-radius: 5px; background: linear-gradient(180deg, rgba(52,43,29,0.62) 0%, rgba(22,18,13,0.66) 100%); box-shadow: inset 0 1px 0 rgba(255,225,160,0.14), inset 0 0 0 1px rgba(0,0,0,0.55), 0 2px 6px rgba(0,0,0,0.4); }
.mc-scope .mc-card > button:hover { background: rgba(255,225,160,0.06); }
.mc-scope .mc-card strong, .mc-scope .mc-strong { font-family: ${MC_BODY}; font-weight: 700; letter-spacing: 0; }
.mc-scope .mc-track { height: 10px; border-radius: 3px; background: #0b0907; box-shadow: inset 0 1px 3px #000, 0 0 0 1px rgba(201,162,86,0.5); overflow: hidden; }
.mc-scope .mc-track > * { position: relative; border-radius: 2px; }
.mc-scope .mc-track > *::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0) 45%, rgba(0,0,0,0.3) 100%); }
.mc-scope .mc-field { border: 1px solid rgba(201,162,86,0.45); border-radius: 5px; background: rgba(12,10,7,0.6); box-shadow: inset 0 1px 0 rgba(255,225,160,0.1); color: #f6f1e6; font-size: 16px; }
.mc-scope .mc-field select { border: 1px solid rgba(201,162,86,0.6); border-radius: 3px; background: #15110b; color: #f6e7b8; font-family: ${MC_BODY}; font-size: 16px; font-weight: 650; }
/* The chat boxes: dark gray with light letters, inside Mindcraft or not (the owner, 10 Dec: a white box with butter text). */
textarea.mc-input, .mc-scope textarea.mc-input.mc-field { background: #2b2b31; color: #f7f7f9; caret-color: #f7f7f9; }
textarea.mc-input::placeholder { color: rgba(247,247,249,0.62); }
.mc-scope .mc-foot { border-top: 1px solid rgba(201,162,86,0.3); font-style: normal; font-size: 16px; line-height: 1.45; color: rgba(246,241,230,0.9); }

/* The counter in the HUD: follows the four kit styles so it pairs with the mission counter beside it. */
.mc-hud, .mc-counter { --mc-plate-h: 49px; box-sizing: border-box; }
@media (max-width: 700px) { .mc-hud, .mc-counter { --mc-plate-h: 44px; } }
.mc-hud { border-radius: 0; min-height: var(--mc-plate-h); transition: transform 150ms cubic-bezier(0.2, 0.9, 0.3, 1.3), filter 150ms ease-out; transform-origin: center center; font-family: ${MC_DISPLAY}; }
.mc-hud:not([data-kit-style]),
.mc-hud[data-kit-style="forged"] { border: 5px solid transparent !important; border-image: url(/ui/rail/plate-silver.png) 46 fill / 5px 10px / 2px round !important; background: none !important; border-radius: 0 !important; box-shadow: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; padding: 1px 10px !important; filter: drop-shadow(0 5px 7px rgba(0,0,0,0.55)); color: #f6f1e6; font-family: ${MC_DISPLAY}; }
.mc-hud:not([data-kit-style]):hover,
.mc-hud[data-kit-style="forged"]:hover { transform: scale(1.06); filter: drop-shadow(0 7px 10px rgba(0,0,0,0.6)) brightness(1.18); }
.mc-hud[data-kit-style="glass"] { color: #f4fbff; background: rgba(10, 18, 30, 0.70) !important; border: 1px solid rgba(210, 236, 255, 0.38) !important; border-image: none !important; border-radius: 10px !important; box-shadow: 0 10px 24px rgba(0,0,0,0.42), inset 0 1.5px 0 rgba(255,255,255,0.46) !important; -webkit-backdrop-filter: var(--kit-glass-blur, blur(4px)) !important; backdrop-filter: var(--kit-glass-blur, blur(4px)) !important; padding: 4px 12px !important; filter: none; font-family: ${GLASS_DISPLAY_STACK}; text-shadow: 0 1px 2px rgba(0,0,0,0.88); }
.mc-hud[data-kit-style="glass"]:hover { transform: scale(1.06); filter: brightness(1.12); }
.mc-hud[data-kit-style="glass"][data-done="1"] { border-color: rgba(52, 211, 153, 0.72) !important; box-shadow: 0 10px 24px rgba(0,0,0,0.45), 0 0 16px rgba(52,211,153,0.32), inset 0 1px 0 rgba(255,255,255,0.34) !important; }
.mc-hud[data-kit-style="parchment"] { color: #241205; background: url(${PARCHMENT_SHEET_URL}) center / 100% 100% no-repeat !important; border: 0 !important; border-image: none !important; border-radius: 0 !important; box-shadow: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; padding: 4px 14px !important; filter: drop-shadow(0 4px 7px rgba(24,12,4,0.55)); text-shadow: none; font-family: ${MC_DISPLAY}; }
.mc-hud[data-kit-style="parchment"]:hover { transform: scale(1.06); filter: drop-shadow(0 5px 9px rgba(24,12,4,0.65)) brightness(1.04); }
.mc-hud[data-kit-style="parchment"][data-done="1"] { filter: drop-shadow(0 4px 7px rgba(24,12,4,0.55)) drop-shadow(0 0 10px rgba(22,101,52,0.35)); }
.mc-hud[data-kit-style="terminal"] { color: #b8f8c8; background: #050b07 !important; border: 1px solid #22c55e !important; border-image: none !important; border-radius: 0 !important; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.2), 0 8px 20px rgba(0,0,0,0.68) !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; padding: 4px 12px !important; filter: none; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
.mc-hud[data-kit-style="terminal"]:hover { transform: scale(1.06); filter: brightness(1.12); border-color: #86efac !important; }
.mc-hud[data-kit-style="terminal"][data-done="1"] { border-color: #4ade80 !important; box-shadow: inset 0 0 0 1px rgba(74,222,128,0.38), 0 0 14px rgba(34,197,94,0.34), 0 8px 20px rgba(0,0,0,0.68) !important; }
.mc-hud > span { gap: 1px !important; }
.mc-hud .mc-hud-label-carbon,
.mc-hud .mc-hud-label-silicon { font-size: 8.5px; font-weight: 700; line-height: 1; letter-spacing: 0.12em; text-transform: uppercase; }
.mc-hud .mc-hud-label-carbon { color: rgba(253, 230, 138, 0.78); }
.mc-hud .mc-hud-label-silicon { color: rgba(221, 214, 254, 0.78); }
.mc-hud .mc-hud-clock-day { color: #f1dca8; }
.mc-hud[data-done="1"] .mc-hud-clock-day { color: #34d399; }
.mc-hud .mc-hud-clock-silicon { color: #d8b4fe; }
.mc-hud .mc-hud-working { color: #ede9fe; }
.mc-hud-divider { height: 22px; background: rgba(255,255,255,0.16); }
.mc-hud .mc-hud-goal { color: #fde68a; }
.mc-hud[data-done="1"] .mc-hud-goal { color: #34d399; }
.mc-hud .mc-hud-mission-title { color: #ffffff; }
.mc-hud[data-kit-style="glass"] .mc-hud-clock-day { color: #d7f3ff; text-shadow: 0 0 12px rgba(143,211,255,0.38); }
.mc-hud[data-kit-style="glass"][data-done="1"] .mc-hud-clock-day { color: #6ee7b7; }
.mc-hud[data-kit-style="glass"] .mc-hud-label-carbon { color: rgba(186, 230, 253, 0.85); font-family: ${GLASS_DISPLAY_STACK}; }
.mc-hud[data-kit-style="glass"] .mc-hud-label-silicon { color: rgba(221, 214, 254, 0.85); font-family: ${GLASS_DISPLAY_STACK}; }
.mc-hud[data-kit-style="parchment"] .mc-hud-label-carbon,
.mc-hud[data-kit-style="parchment"] .mc-hud-label-silicon { color: #5d3a10; font-family: ${MC_DISPLAY}; }
.mc-hud[data-kit-style="parchment"] .mc-hud-clock-day { color: #4a2406; }
.mc-hud[data-kit-style="parchment"][data-done="1"] .mc-hud-clock-day { color: #14532d; }
.mc-hud[data-kit-style="parchment"] .mc-hud-clock-silicon { color: #4c1d95; }
.mc-hud[data-kit-style="parchment"] .mc-hud-working { color: #3b0764; }
.mc-hud[data-kit-style="parchment"] .mc-hud-divider { background: rgba(110, 74, 34, 0.35); }
.mc-hud[data-kit-style="parchment"] .mc-hud-goal { color: #5d3a10; }
.mc-hud[data-kit-style="parchment"][data-done="1"] .mc-hud-goal { color: #14532d; }
.mc-hud[data-kit-style="parchment"] .mc-hud-mission-title { color: #241205; }
.mc-hud[data-kit-style="parchment"] .mc-status { text-shadow: none !important; color: #5d3a10 !important; }
.mc-hud[data-kit-style="parchment"] .mc-status[data-unsaved="1"] { color: #9b2a1c !important; }
.mc-hud[data-kit-style="terminal"] .mc-hud-label-carbon { color: #fbbf24; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
.mc-hud[data-kit-style="terminal"] .mc-hud-label-silicon { color: #86efac; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
.mc-hud[data-kit-style="terminal"] .mc-hud-clock-day { color: #dcfce7; }
.mc-hud[data-kit-style="terminal"] .mc-hud-clock-silicon { color: #67e8f9; }
.mc-hud[data-kit-style="terminal"][data-done="1"] .mc-hud-clock-day { color: #4ade80; }
.mc-hud[data-kit-style="terminal"] .mc-hud-divider { background: rgba(34, 197, 94, 0.38); }
.mc-hud-reading { display: flex; align-items: center; min-height: var(--mc-plate-h); box-sizing: border-box; }
.mc-hud-reading[data-kit-style="forged"] { border: 10px solid transparent; border-image: url(/ui/rail/plate-silver.png) 46 fill / 10px 12px / 2px round; background: none; border-radius: 0; color: #e9cf8f; padding: 1px 10px; filter: drop-shadow(0 5px 7px rgba(0,0,0,0.55)); font-family: ${MC_DISPLAY}; }
.mc-hud-reading[data-kit-style="glass"] { color: #f4fbff; background: rgba(10, 18, 30, 0.70); border: 1px solid rgba(210, 236, 255, 0.38); border-radius: 10px; box-shadow: 0 10px 24px rgba(0,0,0,0.42), inset 0 1.5px 0 rgba(255,255,255,0.46); -webkit-backdrop-filter: var(--kit-glass-blur, blur(4px)); backdrop-filter: var(--kit-glass-blur, blur(4px)); padding: 5px 12px; font-family: ${GLASS_DISPLAY_STACK}; }
.mc-hud-reading[data-kit-style="parchment"] { color: #241205; background: url(${PARCHMENT_SHEET_URL}) center / 100% 100% no-repeat; border: 0; border-radius: 0; filter: drop-shadow(0 4px 7px rgba(24,12,4,0.52)); padding: 5px 14px; text-shadow: none !important; font-family: ${MC_DISPLAY}; }
.mc-hud-reading[data-kit-style="terminal"] { color: #b8f8c8; background: #050b07; border: 1px solid #22c55e; border-radius: 0; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.2), 0 8px 20px rgba(0,0,0,0.68); padding: 5px 12px; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
@media (max-width: 700px) {
  .mc-hud { left: 18px !important; }
}
/* WorkVowDetail (Mindcraft · Stats) header, action button, and tabs follow the active kit style while keeping exact control heights. */
.mc-work-head { border-bottom: 1px solid rgba(255,255,255,0.1); background: rgba(11,12,18,0.95); }
[data-kit-style="glass"] .mc-work-head { border-bottom-color: rgba(255,255,255,0.14); background: rgba(16,22,32,0.82); }
[data-kit-style="forged"] .mc-work-head { border-bottom-color: rgba(201,162,86,0.28); background: rgba(11,12,18,0.95); }
[data-kit-style="parchment"] .mc-work-head { border-bottom-color: rgba(180,136,74,0.42); background: rgba(34,24,12,0.96); }
.kit-panel[data-kit-style="parchment"] .mc-work-head .kit-close { color: #fbecc8; }
[data-work-detail] .mc-work-head .kit-close { width: 40px; height: 32px; }
[data-kit-style="terminal"] .mc-work-head { border-bottom-color: rgba(34,197,94,0.52); background: #050b07; }
.mc-work-open { border-radius: 4px; padding: 4px 10px; font-size: ${STATS_FONT_SIZE_PX}px; line-height: 1.4; font-weight: 700; cursor: pointer; transition: filter 140ms ease-out, background 140ms ease-out, border-color 140ms ease-out; }
[data-kit-style="glass"] .mc-work-open { border: 1px solid rgba(143,211,255,0.55); background: rgba(143,211,255,0.16); color: #e0f2fe; border-radius: 6px; }
[data-kit-style="glass"] .mc-work-open:hover { background: rgba(143,211,255,0.26); }
[data-kit-style="forged"] .mc-work-open { border: 1px solid rgba(110,231,183,0.45); background: rgba(16,185,129,0.16); color: #d1fae5; }
[data-kit-style="forged"] .mc-work-open:hover { background: rgba(16,185,129,0.26); }
[data-kit-style="parchment"] .mc-work-open { border: 1px solid rgba(214,178,116,0.65); background: linear-gradient(180deg, #6e4418 0%, #4e2f0e 100%); color: #fbecc8; border-radius: 3px; }
[data-kit-style="parchment"] .mc-work-open:hover { filter: brightness(1.12); }
[data-kit-style="terminal"] .mc-work-open { border: 1px solid #22c55e; background: #07140c; color: #b8f8c8; border-radius: 0; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
[data-kit-style="terminal"] .mc-work-open:hover { background: #22c55e; color: #041108; }
[data-work-detail][data-kit-style="glass"] .mc-chip { background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.16); border-radius: 8px; padding: 7px 17px 6px; color: rgba(255,255,255,0.78); filter: none; }
[data-work-detail][data-kit-style="glass"] .mc-chip[data-on="1"] { background: rgba(143,211,255,0.2); border-color: rgba(143,211,255,0.65); color: #ffffff; filter: none; }
[data-work-detail][data-kit-style="parchment"] .mc-chip { background: rgba(68,46,20,0.65); border: 1px solid rgba(180,136,74,0.52); border-radius: 4px; padding: 7px 17px 6px; color: #ead8b2; filter: none; }
[data-work-detail][data-kit-style="parchment"] .mc-chip[data-on="1"] { background: linear-gradient(180deg, #7c4d1a 0%, #563410 100%); border-color: #e4b968; color: #fff4d6; filter: none; }
[data-work-detail][data-kit-style="terminal"] .mc-chip { background: #07140c; border: 1px solid rgba(34,197,94,0.55); border-radius: 0; padding: 7px 17px 6px; color: #86efac; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; filter: none; }
[data-work-detail][data-kit-style="terminal"] .mc-chip[data-on="1"] { background: #22c55e; border-color: #86efac; color: #041108; box-shadow: 0 0 10px rgba(34,197,94,0.4); filter: none; }
.mc-chart-btn { display: inline-block; padding: 2px 9px; border-radius: 4px; font-size: 12.5px; font-weight: 700; cursor: pointer; border: 1px solid rgba(201,162,86,0.45); background: transparent; color: rgba(255,255,255,0.68); transition: background 140ms ease-out, border-color 140ms ease-out, color 140ms ease-out; }
.mc-chart-btn[data-on="1"] { background: rgba(201,162,86,0.28); color: #f1dca8; }
[data-kit-style="glass"] .mc-chart-btn { border-radius: 6px; border-color: rgba(255,255,255,0.18); background: rgba(255,255,255,0.05); color: rgba(235,245,255,0.75); }
[data-kit-style="glass"] .mc-chart-btn[data-on="1"] { border-color: rgba(143,211,255,0.68); background: rgba(143,211,255,0.22); color: #ffffff; }
[data-kit-style="parchment"] .mc-chart-btn { border-radius: 3px; border-color: rgba(180,136,74,0.52); background: rgba(68,46,20,0.45); color: #ead8b2; }
[data-kit-style="parchment"] .mc-chart-btn[data-on="1"] { border-color: #e4b968; background: linear-gradient(180deg, #7c4d1a 0%, #563410 100%); color: #fff4d6; }
[data-kit-style="terminal"] .mc-chart-btn { border-radius: 0; border-color: rgba(34,197,94,0.55); background: #07140c; color: #86efac; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
[data-kit-style="terminal"] .mc-chart-btn[data-on="1"] { border-color: #86efac; background: #22c55e; color: #041108; }
[data-kit-style="glass"] .mc-work-title { background: none; -webkit-text-fill-color: #f4fbff; color: #f4fbff; filter: none; font-family: ${MC_BODY}; }
[data-kit-style="terminal"] .mc-work-title { background: none; -webkit-text-fill-color: #4ade80; color: #4ade80; filter: none; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
/* The kit's styles (Settings: Glass, Forged, Parchment, Rune) dress Mindcraft's frame and background; its inside keeps its own
   look. On Parchment's light page that inside sits on a dark sheet, so its light text stays readable (2026-11-25). */
.kit-panel[data-kit-style="parchment"] > div.mc-scope { background: linear-gradient(180deg, rgba(34,24,12,0.92) 0%, rgba(24,17,9,0.94) 100%); border-radius: 6px; padding: 0 10px 6px; box-shadow: inset 0 0 0 1px rgba(110,74,34,0.6); }

/* The two plates bottom left match the left rail button bar height (49 px desktop, 44 px phone), with identical number sizes and each theme's real display font. */
.mc-counter { position: fixed; left: 260px; bottom: 12px; z-index: calc(var(--z-hud) + 10); display: flex; flex-direction: row; align-items: center; gap: 8px; min-width: 144px; min-height: var(--mc-plate-h); padding: 5px 12px; border: 0; cursor: pointer; text-align: left; transform-origin: center center; transition: transform 150ms cubic-bezier(0.2, 0.9, 0.3, 1.3), filter 150ms ease-out; }
.mc-counter:hover { transform: scale(1.06); }
.mc-counter:active { transform: scale(0.98); }
.mc-counter-copy { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; min-width: 0; }
/* The mission he pressed Start on, named on the counter, on a green plate while it counts. */
.mc-counter-active { display: block; max-width: 184px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-family: ${MC_BODY}; font-size: 11px; font-weight: 700; line-height: 1.15; color: #8ff0b8; }
.mc-counter[data-active="1"] { filter: drop-shadow(0 0 10px rgba(110,231,168,0.7)); }
.mc-counter[data-kit-style="forged"][data-active="1"] { border-image-source: url(/ui/rail/plate-green.png); filter: drop-shadow(0 5px 7px rgba(0,0,0,0.55)) drop-shadow(0 0 9px rgba(110,231,168,0.75)); }
.mc-counter[data-kit-style="parchment"] .mc-counter-active { color: #14532d; }
.mc-counter-icon { display: none; width: 24px; height: 24px; flex: none; }
.mc-counter-icon .mc-icon { display: none; width: 24px; height: 24px; }
.mc-counter-open { font-family: ${MC_DISPLAY}; font-size: 9px; font-weight: 700; line-height: 1.05; letter-spacing: 0.12em; text-transform: uppercase; }
.mc-counter-xp { font-family: ${MC_DISPLAY}; font-size: 16px; font-weight: 700; line-height: 1; letter-spacing: 0.04em; font-variant-numeric: lining-nums tabular-nums; }
.mc-counter[data-kit-style="glass"] { color: #f4fbff; background: rgba(10, 18, 30, 0.70); border: 1px solid rgba(210, 236, 255, 0.38); border-radius: 10px; box-shadow: 0 10px 24px rgba(0,0,0,0.42), inset 0 1.5px 0 rgba(255,255,255,0.46); -webkit-backdrop-filter: var(--kit-glass-blur, blur(4px)); backdrop-filter: var(--kit-glass-blur, blur(4px)); min-width: 144px; min-height: var(--mc-plate-h); gap: 8px; padding: 5px 12px; font-family: ${GLASS_DISPLAY_STACK}; text-shadow: 0 1px 2px rgba(0,0,0,0.88); }
.mc-counter[data-kit-style="glass"] .mc-counter-icon { display: none; }
.mc-counter[data-kit-style="glass"] .mc-counter-copy { gap: 2px; }
.mc-counter[data-kit-style="glass"] .mc-counter-open { font-family: ${GLASS_DISPLAY_STACK}; font-size: 9px; letter-spacing: 0.1em; line-height: 1.05; color: rgba(186, 230, 253, 0.85); }
.mc-counter[data-kit-style="glass"] .mc-counter-xp { color: #e0f2fe; font-family: ${GLASS_DISPLAY_STACK}; font-size: 16px; line-height: 1; letter-spacing: 0.04em; text-shadow: 0 1px 3px rgba(0,0,0,0.88); }
.mc-counter[data-kit-style="forged"] { color: #e9cf8f; background: none; border: 5px solid transparent; border-image: url(/ui/rail/plate-silver.png) 46 fill / 5px 10px / 2px round; border-radius: 0; box-shadow: none; min-width: 144px; min-height: var(--mc-plate-h); gap: 8px; padding: 1px 10px; filter: drop-shadow(0 5px 7px rgba(0,0,0,0.55)); text-shadow: 0 1px 0 #000; font-family: ${MC_DISPLAY}; }
.mc-counter[data-kit-style="forged"]:hover { filter: drop-shadow(0 7px 10px rgba(0,0,0,0.6)) brightness(1.18); }
.mc-counter[data-kit-style="forged"] .mc-counter-copy { gap: 2px; }
.mc-counter[data-kit-style="forged"] .mc-counter-icon { display: none; }
.mc-counter[data-kit-style="forged"] .mc-counter-open { font-family: ${MC_DISPLAY}; font-size: 9px; letter-spacing: 0.12em; line-height: 1.05; color: rgba(253, 230, 138, 0.78); }
.mc-counter[data-kit-style="forged"] .mc-counter-xp { color: #fff3cf; font-family: ${MC_DISPLAY}; font-size: 16px; line-height: 1; letter-spacing: 0.04em; }
/* Equal height, always (Merge Kid, 12 Dec: a tracked mission, a daily goal, a save warning or a countdown can each add a row to one plate): the two
   plates stand in one row and the row stretches them to the taller one, so whichever grows, both grow together. Desktop only: on a phone the row
   dissolves and each plate keeps its own place. */
@media (min-width: 701px) {
  .mc-plates { position: fixed; left: 12px; bottom: 12px; z-index: calc(var(--z-hud) + 10); display: flex; flex-direction: row; align-items: stretch; gap: 10px; pointer-events: none; }
  .mc-plates > .mc-hud, .mc-plates > .mc-counter, .mc-plates > [data-work-vow] { position: static; pointer-events: auto; }
}
/* A phone or any touch screen has no room for them (Citizens' iPhone shots, 13 Dec: stacked unreadably under the rail in portrait, over the move joystick
   and Esc in landscape): the clock plate and the open/XP plate are not shown there (the same check as the spell dock and the room chip). */
@media (max-width: 700px), (pointer: coarse) { .mc-plates { display: none; } }
.mc-counter[data-kit-style="parchment"] { color: #241205; background: url(${PARCHMENT_SHEET_URL}) center / 100% 100% no-repeat; border: 0; border-radius: 0; filter: drop-shadow(0 4px 7px rgba(24,12,4,0.55)); text-shadow: none; min-width: 144px; min-height: var(--mc-plate-h); gap: 8px; padding: 5px 14px; font-family: ${MC_DISPLAY}; }
.mc-counter[data-kit-style="parchment"] .mc-counter-icon { display: none; }
.mc-counter[data-kit-style="parchment"] .mc-counter-copy { gap: 2px; }
.mc-counter[data-kit-style="parchment"] .mc-counter-open { font-family: ${MC_DISPLAY}; font-size: 9px; letter-spacing: 0.12em; line-height: 1.05; color: #5d3a10; }
.mc-counter[data-kit-style="parchment"] .mc-counter-xp { color: #4a2406; font-family: ${MC_DISPLAY}; font-size: 16px; line-height: 1; letter-spacing: 0.04em; }
.mc-counter[data-kit-style="terminal"] { color: #b8f8c8; background: #050b07; border: 1px solid #22c55e; border-radius: 0; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.2), 0 8px 20px rgba(0,0,0,0.68); font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; min-width: 144px; min-height: var(--mc-plate-h); gap: 8px; padding: 5px 12px; }
.mc-counter[data-kit-style="terminal"] .mc-counter-icon { display: none; }
.mc-counter[data-kit-style="terminal"] .mc-counter-copy { gap: 2px; }
.mc-counter[data-kit-style="terminal"] .mc-counter-open { font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; font-size: 9px; letter-spacing: 0.1em; line-height: 1.05; color: #fbbf24; }
.mc-counter[data-kit-style="terminal"] .mc-counter-xp { color: #4ade80; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; font-size: 16px; line-height: 1; letter-spacing: 0.03em; }

/* Where he clicks a mission open: a ring at that spot, then it is gone. */
.mc-click { position: fixed; width: 22px; height: 22px; margin-left: -11px; margin-top: -11px; border-radius: 999px; border: 2px solid #f6e7b2; box-shadow: 0 0 0 6px rgba(241,220,168,0.35), 0 0 18px rgba(241,220,168,0.9); background: transparent; pointer-events: none; z-index: 8900; animation: mc-click 420ms ease-out forwards; }
@keyframes mc-click { 0% { transform: scale(0.35); opacity: 1; } 100% { transform: scale(2.6); opacity: 0; } }

/* Expanded mission: expected XP is the headline. */
.mc-xp { display: flex; align-items: baseline; gap: 10px; }
.mc-xp-num { font-family: ${MC_DISPLAY}; font-size: 48px; font-weight: 700; line-height: 0.9; letter-spacing: 0.02em; color: #fff3cf; text-shadow: 0 2px 0 rgba(0,0,0,0.65); }
.mc-xp-unit { font-family: ${MC_DISPLAY}; font-size: 18px; font-weight: 700; letter-spacing: 0.14em; color: #e3c27a; }

/* Morrow's score editor, placed under the headline. His markup keeps the word, the big number, and the small arrows. */
.mc-score { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 22px; margin: 2px 0 6px; }
.mc-stats { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 18px; }
.mc-stat { font-family: ${MC_DISPLAY}; font-size: 22px; font-weight: 700; letter-spacing: 0.04em; color: #efe6d2; }
.mc-timer { display: flex; align-items: center; gap: 16px; padding: 10px 14px; border-radius: 8px; background: linear-gradient(180deg, rgba(42,32,18,0.72), rgba(12,10,8,0.82)); box-shadow: inset 0 0 0 1px rgba(227,194,122,0.45), 0 8px 18px rgba(0,0,0,0.35); }
.mc-valor { display: flex; align-items: center; gap: 12px; }

/* The window's header folds by its own width, not the screen's (Citizens, 25 Dec: with Stats open beside it the clock ran
   under the Carbon tab). Wide: one row. Narrower: the tabs get a row of their own, and who is working stands under them, so
   the tabs keep their place when he switches or an agent starts. A phone: the title and the valor box get a row too. */
.mc-scope .mc-head { container-type: inline-size; }
@container (max-width: 1099px) {
  .mc-scope .mc-head-grid { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); grid-template-areas: "time title valor" "vow vow vow" "tabs tabs tabs" "working working working"; row-gap: 0; }
  .mc-scope .mc-head-middle, .mc-scope .mc-head-grid > [data-mindcraft="today-box"] { display: contents; }
  .mc-scope .mc-head-time { grid-area: time; padding-left: 4px; }
  .mc-scope .mc-head-label { letter-spacing: 0.06em; }
  .mc-scope .mc-head-middle > .mc-title { grid-area: title; }
  .mc-scope .mc-head-valor { grid-area: valor; }
  .mc-scope .mc-head-vow { grid-area: vow; margin-top: 6px; }
  .mc-scope .mc-head-tabs { grid-area: tabs; margin-top: 8px; }
  .mc-scope .mc-head-working { grid-area: working; margin-top: 8px; padding-left: 4px; }
}
@container (max-width: 759px) {
  .mc-scope .mc-head-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-areas: "title title" "vow vow" "time valor" "tabs tabs" "working working"; }
  .mc-scope .mc-head-time, .mc-scope .mc-head-valor { margin-top: 8px; }
  .mc-scope .mc-head-tabs .mc-tab { min-width: 0 !important; padding-inline: 16px; }
}
@container (max-width: 479px) {
  .mc-scope .mc-head-grid { grid-template-columns: minmax(0, 1fr); grid-template-areas: "title" "vow" "time" "valor" "tabs" "working"; }
  .mc-scope .mc-head-middle > .mc-title { font-size: min(38px, 12cqw); }
  /* Only the title's row stands beside the X; the rows below it may use the full width. */
  .mc-scope .mc-head-valor, .mc-scope .mc-head-tabs, .mc-scope .mc-head-working { margin-right: -48px; }
  .mc-scope .mc-head-valor { justify-self: start; }
  .mc-scope .mc-head-tabs { gap: 6px; }
  .mc-scope .mc-head-tabs .mc-tab { padding-inline: 9px; }
  .mc-scope .mc-head-tabs .mc-tab > :first-child { font-size: 13px; }
}

/* In a narrow box (an agent's panel, the divider pulled in) the rows and the open mission are the same, folded: the
   title gets its own line with the numbers under their headings, the timer and Close shrink, the message box takes a row. */
.mc-scope [data-mindcraft="mission-list"], .mc-scope [data-mindcraft="carbon-mission"], .mc-scope [data-mindcraft="silicon-detail"], .mc-scope [data-mindcraft="gallery-sheet"] { container-type: inline-size; }
@container (max-width: 560px) {
  .mc-scope [data-mindcraft="mission-list-header"], .mc-scope [data-mindcraft="mission-row"] { grid-template-columns: repeat(5, minmax(0, 1fr)) !important; }
  .mc-scope [data-mindcraft="mission-list-header"] > :first-child { display: none; }
  .mc-scope [data-mindcraft="mission-row"] > :first-child { grid-column: 1 / -1; }
  .mc-scope [data-mindcraft="mission-row-title"] { display: -webkit-box; white-space: normal; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
  .mc-scope .mc-timer { gap: 8px; padding: 8px 10px; }
  .mc-scope .mc-timer [data-mindcraft="multiplier"] { font-size: 26px; }
  .mc-scope .mc-timer [data-mindcraft="timer"] { font-size: 20px; }
  .mc-scope [data-mindcraft="mission-close"] { padding: 9px 14px !important; font-size: 16px !important; }
  .mc-scope [data-mindcraft="mission-thread"] textarea.mc-input { flex-basis: 100%; }
}
.mc-valor input[type="range"] { -webkit-appearance: none; appearance: none; width: 11rem; height: 28px; margin: 0; background: transparent; cursor: pointer; }
.mc-valor input[type="range"]:focus { outline: none; }
.mc-valor input[type="range"]:focus-visible { outline: 2px solid #f0d78a; outline-offset: 3px; }
.mc-valor input[type="range"]::-webkit-slider-runnable-track { height: 10px; border-radius: 5px; background: linear-gradient(180deg, #2a2116 0%, #100e0c 100%); box-shadow: inset 0 2px 3px #000, 0 0 0 1px rgba(233,207,143,0.75); }
.mc-valor input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 22px; height: 22px; margin-top: -6px; border-radius: 5px; border: 1px solid #6b4a1e; background: linear-gradient(180deg, #fff6d8 0%, #e0b15a 55%, #8a5a1c 100%); box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), 0 2px 4px rgba(0,0,0,0.55); }
.mc-valor input[type="range"]::-moz-range-track { height: 10px; border-radius: 5px; background: linear-gradient(180deg, #2a2116 0%, #100e0c 100%); box-shadow: inset 0 2px 3px #000, 0 0 0 1px rgba(233,207,143,0.75); }
.mc-valor input[type="range"]::-moz-range-thumb { width: 22px; height: 22px; border: none; border-radius: 5px; background: linear-gradient(180deg, #fff6d8 0%, #e0b15a 55%, #8a5a1c 100%); box-shadow: inset 0 1px 0 rgba(255,255,255,0.7), 0 2px 4px rgba(0,0,0,0.55); }
.mc-done { font-family: ${MC_DISPLAY}; font-size: 28px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; padding: 14px 28px 12px; min-width: 148px; }
.mc-quick { font-family: ${MC_BODY}; font-size: 16px; letter-spacing: 0; text-transform: none; padding: 2px 8px; min-width: 0; opacity: 1; }

/* Timer button colours. Morrow's MissionTimerBar adds the class. Purple pulse is thinking. Copper is waiting on a tool, a helper, or a job. */
.mc-phase-thinking { background: #6d28d9; color: #f5f3ff; animation: mc-phase-pulse 1.2s ease-in-out infinite; }
.mc-phase-waiting { background: #9a3412; color: #ffedd5; }
.mc-phase-idle { background: rgba(255,255,255,0.08); color: rgba(239,230,210,0.7); }
@keyframes mc-phase-pulse { 0%, 100% { filter: brightness(1); box-shadow: 0 0 0 rgba(167,139,250,0); } 50% { filter: brightness(1.35); box-shadow: 0 0 16px rgba(167,139,250,0.85); } }
.mc-hud:not([data-kit-style])[data-done="1"],
.mc-hud[data-kit-style="forged"][data-done="1"] { border-image-source: url(/ui/rail/plate-green.png) !important; }
.mc-hud .mc-clock { font-family: ${MC_DISPLAY}; font-size: 16px !important; line-height: 1 !important; font-weight: 700; letter-spacing: 0.04em; font-variant-numeric: lining-nums tabular-nums; }
.mc-hud [data-work-clock="mission"] { font-size: 11px !important; line-height: 1 !important; }
.mc-hud[data-kit-style="glass"] .mc-clock { font-family: ${GLASS_DISPLAY_STACK}; }
.mc-hud[data-kit-style="parchment"] .mc-clock { font-family: ${MC_DISPLAY}; }
.mc-hud[data-kit-style="terminal"] .mc-clock { font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; letter-spacing: 0.03em; }
.mc-hud .mc-status { font-family: inherit; font-size: 8.5px !important; letter-spacing: 0.1em; }
@media (max-width: 700px) {
  .mc-counter { left: 18px; top: 168px; bottom: auto; min-width: 132px; min-height: var(--mc-plate-h); padding: 4px 10px; }
  .mc-hud .mc-clock, .mc-counter .mc-counter-xp, .mc-counter[data-kit-style] .mc-counter-xp { font-size: 14px !important; }
  .mc-hud [data-work-clock="mission"] { font-size: 11px !important; }
  .mc-counter-open, .mc-hud .mc-hud-label-carbon, .mc-hud .mc-hud-label-silicon { font-size: 8.5px !important; }
}

/* The jewelled iron frame, nine-sliced (public/ui/rail/frame-9.png): the four corners keep their size and shape,
   and what runs between them is a plain length of the bar, which can stretch along its own axis without showing it.
   The jewels of the long sides are separate pieces of fixed size (frame-ornament-*.png). --frame-k scales the lot. */
.oasis-frame { --frame-k: 0.4; border-style: solid; border-color: transparent; border-width: calc(165px * var(--frame-k)) calc(125px * var(--frame-k)) calc(115px * var(--frame-k)) calc(125px * var(--frame-k)); border-image: url(/ui/rail/frame-9.png) 165 125 115 125 / calc(165px * var(--frame-k)) calc(125px * var(--frame-k)) calc(115px * var(--frame-k)) calc(125px * var(--frame-k)) / 4px stretch; border-radius: 10px; /* The frame's line sits 53 px down its 165 px top slice (the image starts 4 px out): the panel starts there, not above it (the owner, 2026-11-20: the texture overflowed the top edge). */ --frame-top-gap: calc(53px * var(--frame-k) - 4px); background: linear-gradient(180deg, rgba(13,15,22,0.9) 0%, rgba(9,10,15,0.95) 100%) bottom / 100% calc(100% - var(--frame-top-gap)) no-repeat border-box, url(/ui/spellbook/frame/page-bg-agent.jpg) bottom / 100% calc(100% - var(--frame-top-gap)) no-repeat border-box; box-shadow: 0 24px 70px rgba(0,0,0,0.6); }
.oasis-frame[data-jewels="1"]::before, .oasis-frame[data-jewels="1"]::after { content: ''; position: absolute; left: 50%; pointer-events: none; background: center / 100% 100% no-repeat; }
.oasis-frame[data-jewels="1"]::before { width: calc(234px * var(--frame-k) * 1.5); height: calc(125px * var(--frame-k) * 1.5); top: calc(-165px * var(--frame-k) - 4px - 18px * var(--frame-k)); transform: translateX(-50%); background-image: url(/ui/rail/frame-ornament-top.png); }
.oasis-frame[data-jewels="1"]::after { width: calc(110px * var(--frame-k) * 1.5); height: calc(62px * var(--frame-k) * 1.5); bottom: calc(-115px * var(--frame-k) - 4px - 10px * var(--frame-k)); transform: translateX(-50%); background-image: url(/ui/rail/frame-ornament-bottom.png); }

/* The counter's detail: the same frame, smaller. It scrolls, so it carries no jewels on its long sides. */
.mc-popup.oasis-frame { --frame-k: 0.27; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; padding: 0 2px 2px !important; width: 400px !important; border-radius: 8px !important; }

/* Sections roll open. One grid row, no per-frame measurement. Still when he asks for less motion. */
.mc-roll { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 280ms cubic-bezier(0.16, 1, 0.3, 1); }
.mc-roll[data-open="1"] { grid-template-rows: 1fr; }
.mc-roll-clip { overflow: hidden; min-height: 0; }
@media (prefers-reduced-motion: reduce) {
  .mc-roll { transition: none; }
}

/* The agent side panel: the same plain face, and its small lines at the Mindcraft body size.
   The thread zoom still scales the thread. Settings keeps its own size control. Code stays monospace. */
[data-ui-panel="village-session"] { font-family: ${MC_BODY}; font-size: 16px; line-height: 1.45; }
[data-ui-panel="village-session"] .uppercase { font-family: ${MC_BODY} !important; font-stretch: normal !important; }
[data-ui-panel="village-session"] :is([class*="text-[10"], [class*="text-[11"], [class*="text-[12"], [class*="text-[13"]):not([data-agent-settings-tab], [data-agent-settings-tab] *) { font-size: 16px; line-height: 1.45; }
[data-ui-panel="village-session"] .font-mono,
[data-ui-panel="village-session"] .font-mono * { font-family: var(--font-jetbrains-mono), Consolas, monospace !important; }

/* ── 4-THEME MINDCRAFT WINDOW (Forged stays pixel-for-pixel; Terminal, Parchment, Glass wear the UI kit) ── */
/* Keyboard focus visible on all interactive Mindcraft controls in every theme including Forged. */
[data-ui-panel="mindcraft"] :is(.mc-tab, .mc-btn, .mc-close, [data-mindcraft="pause"], [data-mindcraft="mission-row"]):focus-visible,
[data-ui-panel="mindcraft"] > button:focus-visible .mc-close { outline: 2px solid #f0d78a; outline-offset: 2px; }
[data-ui-panel="mindcraft"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, select):is(:focus, :focus-visible) { border-color: #f0d78a; box-shadow: 0 0 0 2px rgba(240,215,138,0.34); outline: none; }

/* ── TERMINAL: obsidian & phosphor green TUI ── */
[data-ui-panel="mindcraft"][data-kit-style="terminal"] { padding: 12px 18px 12px !important; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] > button.mc-scope { top: 12px !important; right: 14px !important; }
@media (max-width: 700px) {
  [data-ui-panel="mindcraft"][data-kit-style="terminal"] { padding: 10px 14px 10px !important; }
  [data-ui-panel="mindcraft"][data-kit-style="terminal"] > button.mc-scope { top: 10px !important; right: 12px !important; }
}
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-scope { color: #b8f8c8; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] [data-online-scope="missions"] .kit-tab { background: #07140c !important; border: 0 !important; border-radius: 0 !important; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.55), 0 2px 6px rgba(0,0,0,0.45) !important; color: #86efac !important; text-shadow: none !important; transition: filter 150ms ease-out !important; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] [data-online-scope="missions"] .kit-tab[aria-selected="true"] { background: #22c55e !important; box-shadow: inset 0 0 0 1px #86efac, 0 0 12px rgba(34,197,94,0.38) !important; color: #041108 !important; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-title { background: none; -webkit-text-fill-color: #4ade80; color: #4ade80; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; filter: drop-shadow(0 0 8px rgba(74,222,128,0.28)); }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-eyebrow,
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-label { color: #fbbf24; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] :is(.mc-tab, .mc-btn) { background: #07140c; border-radius: 0; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.6), 0 3px 8px rgba(0,0,0,0.5); color: #b8f8c8; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; text-shadow: none; filter: none; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-tab > :first-child { color: #86efac; font-family: var(--font-jetbrains-mono), ui-monospace, Consolas, monospace; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-tab[data-on="1"] { background: #22c55e; box-shadow: inset 0 0 0 1px #86efac, 0 0 14px rgba(34,197,94,0.38); filter: none; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-tab[data-on="1"] > :first-child { color: #041108; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] :is(.mc-tab, .mc-btn):hover:not(:disabled) { filter: brightness(1.16); }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-btn[data-tone="go"] { background: #22c55e; box-shadow: inset 0 0 0 1px #86efac; color: #041108; font-weight: 800; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-btn[data-tone="stop"],
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-close { background: #240a0a; border-radius: 0; box-shadow: inset 0 0 0 1px #f87171; color: #fecaca; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-card { background: #07120a; border-radius: 0; border-color: rgba(34,197,94,0.48); box-shadow: inset 0 0 0 1px rgba(34,197,94,0.12), 0 4px 12px rgba(0,0,0,0.45); }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] .mc-timer { background: #07140c; border-radius: 0; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.58), 0 6px 16px rgba(0,0,0,0.45); }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] [data-mindcraft="mission-list-scroll"] > .sticky { background: #050b07 !important; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] [data-mindcraft="mission-list-header"] { background: rgba(34,197,94,0.1); border-color: rgba(34,197,94,0.38); color: #fbbf24; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] [data-mindcraft="mission-row"] { border-color: rgba(34,197,94,0.22); }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] [data-mindcraft="mission-row"][aria-current="true"] { background: rgba(34,197,94,0.16) !important; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] :is(.mc-field, textarea.mc-input, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), select) { background: #030805 !important; border-color: #22c55e !important; border-radius: 0 !important; color: #dcfce7 !important; caret-color: #4ade80 !important; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] :is(input, textarea)::placeholder { color: rgba(134,239,172,0.58) !important; opacity: 1 !important; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] select option { background: #050b07; color: #dcfce7; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, select):is(:focus, :focus-visible) { border-color: #fbbf24 !important; box-shadow: 0 0 0 2px rgba(251,191,36,0.36) !important; outline: none; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] [data-mindcraft="pause"],
[data-ui-panel="mindcraft"][data-kit-style="terminal"] [data-mindcraft="mission-thread"] button:not(.mc-btn) { border-color: rgba(34,197,94,0.58); border-radius: 0; background: #07140c; color: #86efac; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] :is(.mc-tab, .mc-btn, .mc-close, [data-mindcraft="pause"], [data-mindcraft="mission-row"]):focus-visible,
[data-ui-panel="mindcraft"][data-kit-style="terminal"] > button:focus-visible .mc-close { outline: 2px solid #fbbf24; outline-offset: 2px; }

/* ── PARCHMENT: illuminated vellum & crisp dark oak ink ── */
[data-ui-panel="mindcraft"][data-kit-style="parchment"] > div.mc-scope,
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-scope { background: transparent !important; box-shadow: none !important; padding: 0 !important; color: #241608; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-online-scope="missions"] .kit-tab { background: linear-gradient(180deg, #faf0d8 0%, #e4cb96 100%) !important; border: 0 !important; border-radius: 4px !important; box-shadow: inset 0 0 0 1px #7c5424, inset 0 1px 0 rgba(255,252,240,0.85), 0 2px 5px rgba(60,35,10,0.16) !important; color: #3f270c !important; text-shadow: none !important; transition: filter 150ms ease-out !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-online-scope="missions"] .kit-tab[aria-selected="true"] { background: linear-gradient(180deg, #6e4418 0%, #52310f 100%) !important; box-shadow: inset 0 0 0 1px #3d2309, 0 3px 9px rgba(60,35,10,0.28) !important; color: #fbecc8 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-title { background: none; -webkit-text-fill-color: #241608; color: #241608; filter: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-title span { -webkit-text-fill-color: #4a3216; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-clock { color: #52310f !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-eyebrow,
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-label { color: #6e4418; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-note,
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-foot,
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-stat { color: #241608; border-color: rgba(110,74,34,0.35); }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-xp-num { color: #241608; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-xp-unit { color: #6e4418; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is([class*="text-white"], [class*="text-gray-"]) { color: #241608 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is([class*="text-white/4"], [class*="text-white/5"], [class*="text-white/6"], [class*="text-white/7"], [class*="text-gray-400"], [class*="text-gray-500"]) { color: #4a3216 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is([class*="text-amber-"], [class*="text-yellow-"]) { color: #7c2d12 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [class*="text-emerald-"] { color: #065f46 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is([class*="text-sky-"], [class*="text-blue-"], [class*="text-cyan-"]) { color: #1e3a8a !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [class*="text-violet-"] { color: #5b21b6 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is([class*="text-rose-"], [class*="text-red-"]) { color: #9f1239 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is([class*="border-white/"]) { border-color: rgba(110,74,34,0.3) !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is(.mc-tab, .mc-btn) { background: linear-gradient(180deg, #faf0d8 0%, #e4cb96 100%); border-radius: 4px; box-shadow: inset 0 0 0 1px #7c5424, inset 0 1px 0 rgba(255,252,240,0.85), 0 2px 5px rgba(60,35,10,0.16); color: #241608; text-shadow: none; filter: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-tab > :first-child,
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-tab > :last-child { color: #3f270c; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-tab[data-on="1"] { background: linear-gradient(180deg, #6e4418 0%, #52310f 100%); box-shadow: inset 0 0 0 1px #3d2309, 0 3px 9px rgba(60,35,10,0.28); filter: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-tab[data-on="1"] > :first-child,
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-tab[data-on="1"] > :last-child { color: #fbecc8; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is(.mc-tab, .mc-btn):hover:not(:disabled) { filter: brightness(0.95); }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-btn[data-tone="go"] { background: linear-gradient(180deg, #166534 0%, #14532d 100%); box-shadow: inset 0 0 0 1px #0f3d21, 0 2px 5px rgba(20,50,30,0.25); color: #f0fdf4 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-btn[data-tone="stop"] { background: linear-gradient(180deg, #8e2419 0%, #6b170f 100%); border-radius: 4px; box-shadow: inset 0 0 0 1px #59140d, 0 2px 5px rgba(60,15,10,0.25); color: #fbecc8 !important; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-close { background: rgba(255,248,230,0.72); border: 1px solid rgba(123,29,20,0.48); border-radius: 4px; box-shadow: none; color: #7b1d14 !important; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-close:hover { background: rgba(123,29,20,0.14); border-color: #7b1d14; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-valor { background: rgba(255,250,236,0.58) !important; border-color: rgba(107,68,35,0.45) !important; border-radius: 4px; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is(.mc-tab, .mc-btn) { padding-block: 7px; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] :is(.mc-tab, .mc-btn) { padding-block: 7px; }
[data-ui-panel="mindcraft"][data-kit-style="terminal"] :is(.mc-tab, .mc-btn) { padding-block: 7px; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-card { background: rgba(255,250,236,0.9); border-color: #8a612d; box-shadow: inset 0 1px 0 rgba(255,255,255,0.75), 0 2px 6px rgba(60,35,10,0.12); color: #241608; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-card > button:hover { background: rgba(110,74,34,0.08); }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-timer { background: linear-gradient(180deg, #fff7e2 0%, #ebd2a0 100%); box-shadow: inset 0 0 0 1px #7c5424, 0 3px 8px rgba(60,35,10,0.14); color: #241608; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-list-scroll"] > .sticky { background: #ebd5a8 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-list-header"] { background: transparent; border-color: rgba(110,74,34,0.36) !important; color: #3f270c !important; font-weight: 700; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-row"],
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="done-row"] { border-color: rgba(110,74,34,0.24) !important; color: #241608; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-row"]:hover,
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="done-row"]:hover { background: rgba(110,74,34,0.1) !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-row"][aria-current="true"],
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="done-row"][aria-current="true"] { background: rgba(22,101,52,0.14) !important; box-shadow: inset 3px 0 0 #166534; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="done-section-header"] { background: rgba(22,101,52,0.12) !important; border-color: rgba(22,101,52,0.35) !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="done-section-header"] .mc-strong { color: #14532d !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="done-row-date"] { background: rgba(22,101,52,0.12) !important; border-color: rgba(22,101,52,0.38) !important; color: #14532d !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-row-status"][data-status="Doing"] { color: #047857 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-row-status"][data-status="Next"] { color: #92400e !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-row-status"][data-status="Open"] { color: #1d4ed8 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-row-status"][data-status="Waiting"] { color: #9f1239 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-row-status"][data-status="Done"] { color: #4b5563 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="command"] { background: rgba(110,74,34,0.1); border-color: rgba(110,74,34,0.4); color: #1e3a8a; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-work-row="live"] > span { color: #5b21b6 !important; text-shadow: none !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is(.mc-field, textarea.mc-input, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), select) { background: rgba(255,252,242,0.96) !important; border-color: #6e4a22 !important; color: #241608 !important; caret-color: #241608 !important; box-shadow: inset 0 1px 2px rgba(60,35,10,0.08); }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is(input, textarea)::placeholder { color: #6e5232 !important; opacity: 1 !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] select option { background: #f3e4c2; color: #241608; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, select):is(:focus, :focus-visible) { border-color: #9a3412 !important; box-shadow: 0 0 0 2px rgba(154,52,18,0.34) !important; outline: none; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="pause"],
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-thread"] button:not(.mc-btn) { border-color: #6e4a22 !important; background: linear-gradient(180deg, #faf0d8 0%, #e4cb96 100%) !important; color: #241608 !important; transition: filter 150ms ease-out !important; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] [data-mindcraft="mission-thread"] > div:first-child button { background: transparent !important; border: 0 !important; color: #52310f !important; font-weight: 700; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-valor input[type="range"]::-webkit-slider-runnable-track { background: linear-gradient(180deg, #b8955e 0%, #9b7843 100%); box-shadow: inset 0 1px 2px rgba(60,35,10,0.45), 0 0 0 1px #6e4a22; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] .mc-valor input[type="range"]:focus-visible { outline: 2px solid #9a3412; outline-offset: 3px; }
[data-ui-panel="mindcraft"][data-kit-style="parchment"] :is(.mc-tab, .mc-btn, .mc-close, [data-mindcraft="pause"], [data-mindcraft="mission-row"], [data-mindcraft="done-row"]):focus-visible,
[data-ui-panel="mindcraft"][data-kit-style="parchment"] > button:focus-visible .mc-close { outline: 2px solid #9a3412; outline-offset: 2px; }

/* ── GLASS: frosted translucent midnight & sky highlights ── */
[data-ui-panel="mindcraft"][data-kit-style="glass"] { padding: 12px 18px 12px !important; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] > button.mc-scope { top: 12px !important; right: 14px !important; }
@media (max-width: 700px) {
  [data-ui-panel="mindcraft"][data-kit-style="glass"] { padding: 10px 14px 10px !important; }
  [data-ui-panel="mindcraft"][data-kit-style="glass"] > button.mc-scope { top: 10px !important; right: 12px !important; }
}
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-scope { color: #f4fbff; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] [data-online-scope="missions"] .kit-tab { background: rgba(255,255,255,0.1) !important; border: 0 !important; border-radius: 9px !important; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.22), 0 3px 10px rgba(0,0,0,0.26) !important; color: #e0f2fe !important; text-shadow: none !important; transition: filter 150ms ease-out !important; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] [data-online-scope="missions"] .kit-tab[aria-selected="true"] { background: rgba(143,211,255,0.26) !important; box-shadow: inset 0 0 0 1px rgba(143,211,255,0.84), 0 0 16px rgba(143,211,255,0.28) !important; color: #ffffff !important; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-title { background: none; -webkit-text-fill-color: #ffffff; color: #ffffff; filter: drop-shadow(0 2px 8px rgba(0,0,0,0.5)); }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-eyebrow,
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-label { color: #bae6fd; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] :is(.mc-tab, .mc-btn) { background: rgba(255,255,255,0.09); border-radius: 9px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.22), 0 4px 12px rgba(0,0,0,0.28); color: #e0f2fe; text-shadow: none; filter: none; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-tab > :first-child { color: #e0f2fe; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-tab[data-on="1"] { background: rgba(143,211,255,0.24); box-shadow: inset 0 0 0 1px rgba(143,211,255,0.84), 0 0 18px rgba(143,211,255,0.28); filter: none; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-tab[data-on="1"] > :first-child { color: #ffffff; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] :is(.mc-tab, .mc-btn):hover:not(:disabled) { filter: brightness(1.16); }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-btn[data-tone="go"] { background: rgba(16,185,129,0.3); box-shadow: inset 0 0 0 1px rgba(110,231,183,0.72); color: #ecfdf5; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-btn[data-tone="stop"],
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-close { background: linear-gradient(180deg, rgba(185,28,28,0.62) 0%, rgba(153,27,27,0.74) 100%); border-radius: 8px; box-shadow: inset 0 0 0 1px rgba(252,165,165,0.6); color: #ffffff; text-shadow: none; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-card { background: rgba(12,20,32,0.58); border-color: rgba(255,255,255,0.18); box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 6px 20px rgba(0,0,0,0.32); }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-timer { background: rgba(14,24,38,0.7); box-shadow: inset 0 0 0 1px rgba(143,211,255,0.44), 0 8px 20px rgba(0,0,0,0.35); }
[data-ui-panel="mindcraft"][data-kit-style="glass"] [data-mindcraft="mission-list-scroll"] > .sticky { background: rgba(14,24,38,0.92) !important; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] [data-mindcraft="mission-list-header"] { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.16); color: #bae6fd; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] [data-mindcraft="mission-row"] { border-color: rgba(255,255,255,0.1); }
[data-ui-panel="mindcraft"][data-kit-style="glass"] [data-mindcraft="mission-row"][aria-current="true"] { background: rgba(143,211,255,0.18) !important; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] :is(.mc-field, textarea.mc-input, input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), select) { background: rgba(8,14,24,0.72) !important; border-color: rgba(255,255,255,0.28) !important; color: #ffffff !important; caret-color: #8fd3ff !important; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] :is(input, textarea)::placeholder { color: rgba(215,243,255,0.62) !important; opacity: 1 !important; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] select option { background: #101824; color: #f4fbff; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] :is(input:not([type="range"]):not([type="checkbox"]):not([type="radio"]), textarea, select):is(:focus, :focus-visible) { border-color: rgba(143,211,255,0.92) !important; box-shadow: 0 0 0 2px rgba(143,211,255,0.36) !important; outline: none; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] [data-mindcraft="pause"],
[data-ui-panel="mindcraft"][data-kit-style="glass"] [data-mindcraft="mission-thread"] button:not(.mc-btn) { border-color: rgba(143,211,255,0.42); background: rgba(143,211,255,0.14); color: #f4fbff; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-valor input[type="range"]::-webkit-slider-runnable-track { background: rgba(8,14,24,0.75); box-shadow: inset 0 1px 2px rgba(0,0,0,0.6), 0 0 0 1px rgba(143,211,255,0.45); }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-valor input[type="range"]::-webkit-slider-thumb { border-color: rgba(143,211,255,0.8); background: linear-gradient(180deg, #e0f2fe 0%, #38bdf8 100%); }
[data-ui-panel="mindcraft"][data-kit-style="glass"] .mc-valor input[type="range"]:focus-visible { outline: 2px solid #8fd3ff; outline-offset: 3px; }
[data-ui-panel="mindcraft"][data-kit-style="glass"] :is(.mc-tab, .mc-btn, .mc-close, [data-mindcraft="pause"], [data-mindcraft="mission-row"]):focus-visible,
[data-ui-panel="mindcraft"][data-kit-style="glass"] > button:focus-visible .mc-close { outline: 2px solid #8fd3ff; outline-offset: 2px; }
`

/** Class Morrow's timer button adds. Purple pulse is thinking. Copper is waiting. */
export const PHASE_LOOK = {
  thinking: 'mc-phase-thinking',
  waiting: 'mc-phase-waiting',
  idle: 'mc-phase-idle',
} as const

/** Words on the mission counter. The numbers come from mission-xp; this only writes them. */
export function counterCopy(count: number, xp: number): { openLabel: string; xpLabel: string } {
  const n = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0
  const shown = Number.isFinite(xp) ? xp : 0
  return {
    openLabel: n === 1 ? '1 open' : `${n} open`,
    xpLabel: `${shown} XP`,
  }
}

/** A ring at the pointer, for the click that opens a mission. Quiet when the stylesheet is missing: the timeout still clears it. */
export function showMissionClick(x: number, y: number): void {
  if (typeof document === 'undefined') return
  const mark = document.createElement('span')
  mark.className = 'mc-click'
  mark.dataset.mindcraft = 'click'
  mark.style.left = `${x}px`
  mark.style.top = `${y}px`
  const done = () => { mark.remove() }
  mark.addEventListener('animationend', done)
  window.setTimeout(done, 500)
  document.body.appendChild(mark)
}

/** Closed clips leave the tab order. React 18's types omit inert, so the attribute is set on the node. */
export function markRollClip(node: HTMLElement | null, open: boolean): void {
  if (!node) return
  if (open) node.removeAttribute('inert')
  else node.setAttribute('inert', '')
}

/** A section body that rolls down. Cheap: one CSS grid row, nothing measured per frame.
 *  Closed content is inert: overflow clips it, and inert takes its controls out of the tab order and the accessibility tree. */
export function MindcraftRoll({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className="mc-roll" data-open={open ? '1' : '0'} data-mindcraft="roll">
      <div className="mc-roll-clip" aria-hidden={open ? undefined : true} ref={node => markRollClip(node, open)}>
        {children}
      </div>
    </div>
  )
}

let injected = false
/** Call from a component that uses the classes: the stylesheet goes into the page once. */
export function useMindcraftLook(): void {
  if (injected || typeof document === 'undefined') return
  injected = true
  const style = document.getElementById('oasis-mindcraft-look') ?? document.head.appendChild(document.createElement('style'))
  style.id = 'oasis-mindcraft-look'
  style.textContent = CSS
}
