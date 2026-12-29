'use client'

import type { ReactNode } from 'react'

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
.mc-scope .mc-tab, .mc-scope .mc-btn { border: 0; border-radius: 0; background: url(/ui/rail/plate-silver.png) center / 100% 100% no-repeat; color: #efe6d2; text-align: center; cursor: pointer; filter: drop-shadow(0 4px 5px rgba(0,0,0,0.5)); transition: filter 150ms ease-out; }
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
.mc-scope .mc-tab[data-on="1"] { background-image: url(/ui/rail/plate-gold.png); filter: drop-shadow(0 5px 7px rgba(0,0,0,0.55)) drop-shadow(0 0 9px rgba(245,201,106,0.75)) brightness(1.18); }
.mc-scope .mc-btn { display: block; width: 100%; padding: 12px 22px 11px; font-family: ${MC_BODY}; font-size: 16px; font-weight: 650; letter-spacing: 0.04em; color: #f6e7b8; text-shadow: 0 1px 0 #000; }
.mc-scope .mc-btn[data-tone="go"] { background-image: url(/ui/rail/plate-green.png); }
.mc-scope .mc-btn[data-tone="stop"] { background-image: url(/ui/rail/plate-ember.png); }
.mc-scope .mc-close { width: 40px; height: 32px; padding: 0; border: 0; border-radius: 0; background: url(/ui/rail/plate-red.png) center / 100% 100% no-repeat; font-family: ${MC_DISPLAY}; font-size: 12px; font-weight: 700; color: #ffe2c2; text-shadow: 0 1px 0 #000; cursor: pointer; transition: filter 150ms ease-out; }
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

/* The counter in the HUD: a stone plate, studded along its edges (the plate's edge is tiled, not stretched). */
.mc-hud { border: 14px solid transparent !important; border-image: url(/ui/rail/plate-silver.png) 46 fill / 14px / 3px round !important; background: none !important; border-radius: 0 !important; box-shadow: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; padding: 0 6px 0 2px !important; min-height: var(--mc-plate-h); filter: drop-shadow(0 6px 9px rgba(0,0,0,0.55)); transition: transform 150ms cubic-bezier(0.2, 0.9, 0.3, 1.3), filter 150ms ease-out; transform-origin: center center; font-family: ${MC_BODY}; }
@media (max-width: 700px) {
  .mc-hud { left: 18px !important; }
}
.mc-hud:hover { transform: scale(1.06); filter: drop-shadow(0 8px 12px rgba(0,0,0,0.6)) brightness(1.18); }
/* The kit's styles (Settings: Glass, Forged, Parchment, Rune) dress Mindcraft's frame and background; its inside keeps its own
   look. On Parchment's light page that inside sits on a dark sheet, so its light text stays readable (2026-11-25). */
.kit-panel[data-kit-style="parchment"] > div.mc-scope { background: linear-gradient(180deg, rgba(34,24,12,0.92) 0%, rgba(24,17,9,0.94) 100%); border-radius: 6px; padding: 0 10px 6px; box-shadow: inset 0 0 0 1px rgba(110,74,34,0.6); }

/* The mission counter: bigger than the work plate, one plate per kit style, one icon on that plate. The XP is the number that stands out. */
/* The two plates bottom left stand the same height and sit close (the owner, 12 Dec: a few pixels apart, a fifth of each empty). */
.mc-hud, .mc-counter { --mc-plate-h: 58px; }
.mc-counter { position: fixed; left: 260px; bottom: 12px; z-index: calc(var(--z-hud) + 10); display: flex; flex-direction: row; align-items: center; gap: 14px; min-width: 260px; min-height: 96px; padding: 14px 20px 12px; border: 0; cursor: pointer; text-align: left; transform-origin: center center; transition: transform 150ms cubic-bezier(0.2, 0.9, 0.3, 1.3), filter 150ms ease-out; }
.mc-counter:hover { transform: scale(1.06); }
.mc-counter:active { transform: scale(0.98); }
.mc-counter-copy { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 2px; min-width: 0; }
/* The mission he pressed Start on, named on the counter, on a green plate while it counts. */
.mc-counter-active { display: block; max-width: 184px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-family: ${MC_BODY}; font-size: 13px; font-weight: 700; line-height: 1.25; color: #8ff0b8; }
.mc-counter[data-active="1"] { filter: drop-shadow(0 0 10px rgba(110,231,168,0.7)); }
.mc-counter[data-kit-style="forged"][data-active="1"] { border-image-source: url(/ui/rail/plate-green.png); filter: drop-shadow(0 6px 9px rgba(0,0,0,0.55)) drop-shadow(0 0 9px rgba(110,231,168,0.75)); }
.mc-counter[data-kit-style="parchment"] .mc-counter-active { color: #14532d; }
.mc-counter-icon { width: 52px; height: 52px; flex: none; }
.mc-counter-icon .mc-icon { display: none; width: 52px; height: 52px; }
.mc-counter[data-kit-style="glass"] .mc-icon-glass,
.mc-counter[data-kit-style="forged"] .mc-icon-forged,
.mc-counter[data-kit-style="parchment"] .mc-icon-parchment,
.mc-counter[data-kit-style="rune"] .mc-icon-rune { display: block; }
.mc-counter-open { font-family: ${MC_DISPLAY}; font-size: 15px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; }
.mc-counter-xp { font-family: ${MC_DISPLAY}; font-size: 40px; font-weight: 700; line-height: 0.95; letter-spacing: 0.02em; }
.mc-counter[data-kit-style="glass"] { color: #f4fbff; background: rgba(18, 28, 40, 0.42); border: 1px solid rgba(143, 211, 255, 0.55); border-radius: 16px; box-shadow: 0 16px 40px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.28); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.mc-counter[data-kit-style="glass"] .mc-counter-xp { color: #d7f3ff; text-shadow: 0 0 18px rgba(143,211,255,0.45); }
.mc-counter[data-kit-style="forged"] { color: #e9cf8f; background: none; border: 14px solid transparent; border-image: url(/ui/rail/plate-silver.png) 46 fill / 14px / 3px round; border-radius: 0; box-shadow: none; min-width: 160px; min-height: var(--mc-plate-h); gap: 8px; padding: 0 10px 0 6px; filter: drop-shadow(0 6px 9px rgba(0,0,0,0.55)); text-shadow: 0 1px 0 #000; }
.mc-counter[data-kit-style="forged"]:hover { filter: drop-shadow(0 8px 12px rgba(0,0,0,0.6)) brightness(1.18); }
.mc-counter[data-kit-style="forged"] .mc-counter-copy { gap: 1px; }
.mc-counter[data-kit-style="forged"] .mc-counter-icon { display: none; }
.mc-counter[data-kit-style="forged"] .mc-counter-open { font-family: ${MC_BODY}; font-size: 11px; letter-spacing: 0.12em; line-height: 1; }
.mc-counter[data-kit-style="forged"] .mc-counter-xp { color: #fff3cf; font-family: ${MC_BODY}; font-size: 18px; line-height: 1; }
/* Equal height, always (Merge Kid, 12 Dec: a tracked mission, a daily goal, a save warning or a countdown can each add a row to one plate): the two
   plates stand in one row and the row stretches them to the taller one, so whichever grows, both grow together. Desktop only: on a phone the row
   dissolves and each plate keeps its own place. */
@media (min-width: 701px) {
  .mc-plates { position: fixed; left: 12px; bottom: 12px; z-index: calc(var(--z-hud) + 10); display: flex; flex-direction: row; align-items: stretch; gap: 12px; pointer-events: none; }
  .mc-plates > .mc-hud, .mc-plates > .mc-counter, .mc-plates > [data-work-vow] { position: static; pointer-events: auto; }
}
/* A phone or any touch screen has no room for them (Citizens' iPhone shots, 13 Dec: stacked unreadably under the rail in portrait, over the move joystick
   and Esc in landscape): the clock plate and the open/XP plate are not shown there (the same check as the spell dock and the room chip). */
@media (max-width: 700px), (pointer: coarse) { .mc-plates { display: none; } }
.mc-counter[data-kit-style="parchment"] { color: #3f270c; background: linear-gradient(180deg, #f3e4c2 0%, #d8bc86 100%); border: 1px solid #6e4a22; border-radius: 4px; box-shadow: inset 0 1px 0 rgba(255,248,224,0.8), 0 8px 18px rgba(60,35,10,0.35); text-shadow: none; }
.mc-counter[data-kit-style="parchment"] .mc-counter-xp { color: #6b3a08; }
.mc-counter[data-kit-style="rune"] { color: #f0d199; background: #1b130b; border: 1px solid #b89358; border-radius: 6px; box-shadow: inset 0 0 0 1px rgba(214,178,116,0.22), 0 10px 24px rgba(0,0,0,0.55); font-variant: small-caps; }
.mc-counter[data-kit-style="rune"] .mc-counter-xp { color: #fff0cc; letter-spacing: 0.04em; }
@media (max-width: 700px) {
  .mc-counter { left: 18px; top: 168px; bottom: auto; min-width: 200px; min-height: 84px; }
  .mc-counter-xp { font-size: 32px; }
  .mc-counter-icon, .mc-counter-icon .mc-icon { width: 40px; height: 40px; }
}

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
.mc-hud[data-done="1"] { border-image-source: url(/ui/rail/plate-green.png) !important; }
.mc-hud .mc-clock { font-family: ${MC_DISPLAY} !important; font-weight: 700; letter-spacing: 0.04em; }
.mc-hud .mc-status { font-family: ${MC_DISPLAY} !important; font-size: 8.5px !important; letter-spacing: 0.12em; }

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
