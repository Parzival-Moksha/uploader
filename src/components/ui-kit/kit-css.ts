// The UI kit's stylesheet: one set of rules per menu style. Every kit element carries data-kit-style="<style>",
// so a sample can show another style than the one in use, and the one big switch restyles everything at once.
// Textures: public/ui/rail (cut from the painted atlases), public/ui/spellbook (page backgrounds).

import { forgedPlateBgCss, GLASS_DISPLAY_STACK, GLASS_FONT_FACES_CSS, GLASS_FONT_STACK, PARCHMENT_BTN_URLS, PARCHMENT_SHEET_URL } from './theme-tokens'

const GOLD_TEXT = 'background: linear-gradient(180deg, #fff3cf 0%, #ecc978 58%, #b98a3a 100%); -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;'
const SERIF = "var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif"
const BODY_SERIF = "var(--font-cormorant), 'Palatino Linotype', Palatino, Georgia, serif"
const MONO = "var(--font-jetbrains-mono), ui-monospace, 'Cascadia Mono', 'SF Mono', Menlo, Consolas, monospace"

const PLAIN_FACE = "var(--font-space-grotesk), 'Space Grotesk', 'Segoe UI', system-ui, sans-serif, 'Apple Color Emoji', 'Oasis Emoji', 'Segoe UI Emoji', 'Noto Color Emoji'"

export const KIT_CSS = `
${GLASS_FONT_FACES_CSS}
/* ── shared ──────────────────────────────────────────────────────────────── */
/* No position here: the menu that uses the kit places the panel (fixed, absolute…); the kit only dresses it. */
.kit-panel { display: flex; flex-direction: column; min-height: 0; color: var(--kit-fg, #eef1f5); }
.kit-panel-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px 8px; }
.kit-panel-title { flex: 1; min-width: 0; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; font-size: 13px; }
.kit-panel-body { min-height: 0; flex: 1; overflow-y: auto; padding: 4px 12px 12px; scrollbar-width: thin; }
.kit-label { display: block; font-size: 11px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; opacity: 0.6; margin-bottom: 4px; }
.kit-hint { display: block; font-size: 11px; opacity: 0.55; margin-top: 2px; line-height: 1.3; }
.kit-chip { flex: none; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; padding: 4px 9px; font-size: 10.5px; font-weight: 700; line-height: 1.2; white-space: nowrap; transition: filter 140ms ease-out, background 140ms ease-out, border-color 140ms ease-out, box-shadow 140ms ease-out, color 140ms ease-out; }
.kit-chip:disabled { opacity: 0.45; cursor: default; }
/* Glass: readable frosted pane over bright skies & dark nights alike, with crisp dark text-edge shadow and epic Orbitron display lettering. */
[data-kit-style="glass"].kit-chip { border-radius: 7px; border: 1px solid rgba(210,236,255,0.34); background: rgba(10,18,30,0.64); -webkit-backdrop-filter: blur(4px); backdrop-filter: blur(4px); color: #f6fbff; font-family: ${GLASS_DISPLAY_STACK}; font-size: 11px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; text-shadow: 0 1px 2px rgba(0,0,0,0.88); box-shadow: inset 0 1px 0 rgba(255,255,255,0.28); }
[data-kit-style="glass"].kit-chip:hover:not(:disabled):not([data-pressed]) { background: rgba(24,42,68,0.72); border-color: rgba(143,211,255,0.68); color: #fff; }
[data-kit-style="glass"].kit-chip[data-pressed], [data-kit-style="glass"].kit-chip[data-pressed]:hover:not(:disabled) { border-color: rgba(143,211,255,0.85); background: rgba(38,128,210,0.52); color: #fff; box-shadow: inset 0 1px 0 rgba(255,255,255,0.42), 0 0 12px rgba(125,211,252,0.32); }
[data-kit-style="glass"].kit-chip[data-tone="danger"]:hover:not(:disabled) { background: rgba(190,34,54,0.55); border-color: rgba(253,164,175,0.75); color: #ffe4e6; }
/* Forged: an iron plate with a bronze rim and gold capitals; pressed, the rim lights and the plate warms. */
[data-kit-style="forged"].kit-chip { border-radius: 3px; border: 1px solid #6b4a1e; background: linear-gradient(180deg, #2b2a2e 0%, #17161a 55%, #0e0d10 100%); box-shadow: inset 0 1px 0 rgba(255,236,190,0.14), inset 0 -1px 0 rgba(0,0,0,0.6), 0 1px 2px rgba(0,0,0,0.6); color: #e9cf8f; font-family: ${SERIF}; font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; text-shadow: 0 1px 0 rgba(0,0,0,0.8); }
[data-kit-style="forged"].kit-chip:hover:not(:disabled):not([data-pressed]) { border-color: #b98a3a; color: #fff3cf; filter: brightness(1.15); }
[data-kit-style="forged"].kit-chip[data-pressed], [data-kit-style="forged"].kit-chip[data-pressed]:hover:not(:disabled) { border-color: #ecc978; background: linear-gradient(180deg, #4a3a1c 0%, #2a1f0e 60%, #1a1309 100%); color: #fff3cf; box-shadow: inset 0 1px 0 rgba(255,236,190,0.3), 0 0 10px rgba(236,201,120,0.35); }
[data-kit-style="forged"].kit-chip[data-tone="danger"]:hover:not(:disabled) { border-color: #b8432f; color: #ffd2c4; background: linear-gradient(180deg, #4a1e18 0%, #2a0f0b 100%); }
/* Parchment: warm old-paper tab with dark walnut ink; pressed stays deep walnut even while hovered (Citizens 43760ff5 nit). */
[data-kit-style="parchment"].kit-chip { border-radius: 3px; border: 1px solid #6b4423; background: linear-gradient(180deg, rgba(255,250,236,0.85) 0%, rgba(232,212,172,0.88) 100%); box-shadow: inset 0 1px 0 rgba(255,252,240,0.85), 0 1px 2px rgba(60,35,10,0.32); color: #2b1808; font-family: ${SERIF}; font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; text-shadow: none; }
[data-kit-style="parchment"].kit-chip:hover:not(:disabled):not([data-pressed]) { background: linear-gradient(180deg, #fff8e8 0%, #ead5a8 100%); color: #241205; border-color: #4f2e10; }
[data-kit-style="parchment"].kit-chip[data-pressed], [data-kit-style="parchment"].kit-chip[data-pressed]:hover:not(:disabled) { background: linear-gradient(180deg, #6e4418 0%, #52310f 100%); color: #fbecc8; border-color: #3d2309; }
[data-kit-style="parchment"].kit-chip[data-tone="danger"]:hover:not(:disabled) { color: #7b1d14; border-color: #7b1d14; background: rgba(155,42,28,0.14); }
[data-kit-style="parchment"].kit-chip .text-amber-300 { color: #9a3a0a !important; }
[data-kit-style="parchment"].kit-chip[data-pressed] .text-amber-300 { color: #ffe59e !important; }
/* Terminal: crisp TUI command chip, JetBrains Mono, phosphor green on obsidian, inverted on press. */
[data-kit-style="terminal"].kit-chip { border-radius: 0; border: 1px solid rgba(34,197,94,0.65); background: #07140c; color: #9bf6b8; font-family: ${MONO}; font-size: 10.5px; letter-spacing: 0.05em; text-transform: uppercase; }
[data-kit-style="terminal"].kit-chip:hover:not(:disabled):not([data-pressed]) { border-color: #86efac; background: #0e2617; color: #dcfce7; }
[data-kit-style="terminal"].kit-chip[data-pressed], [data-kit-style="terminal"].kit-chip[data-pressed]:hover:not(:disabled) { background: #22c55e; border-color: #86efac; color: #041108; box-shadow: 0 0 10px rgba(34,197,94,0.4); }
[data-kit-style="terminal"].kit-chip[data-tone="danger"]:hover:not(:disabled) { color: #fecaca; border-color: #f87171; background: #240a0a; }
.kit-btn, .kit-tile, .kit-tab, .kit-close, .kit-toggle { transition: filter 140ms ease-out, background 140ms ease-out, border-color 140ms ease-out, box-shadow 140ms ease-out; }
/* Hover lights a button up and never changes its size: one grown at the edge of a scrolling panel makes scrollbars,
   which move it off the pointer, over and over (the owner, 10 Dec). A style's own hover rule outranks this glow. */
.kit-chip:hover:not(:disabled), .kit-btn:hover:not(:disabled), .kit-tile:hover:not(:disabled), .kit-pick:hover:not(:disabled), .kit-tab:hover, .kit-close:hover { filter: brightness(1.2) drop-shadow(0 0 7px var(--kit-accent, #f5c96a)); }
.kit-btn:active:not(:disabled), .kit-tile:active:not(:disabled) { opacity: 0.8; }
.kit-btn { cursor: pointer; padding: 8px 16px; font-size: 12px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; }
.kit-btn:disabled, .kit-tile:disabled { cursor: default; opacity: 0.45; filter: grayscale(0.7); }
.kit-tile { position: relative; cursor: pointer; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; min-height: 120px; padding: 0; text-align: left; }
.kit-tile-pic { position: absolute; inset: 0; background-size: cover; background-position: center; }
.kit-tile-pic::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 35%, rgba(0,0,0,0.78) 100%); }
.kit-tile-text { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 10px 12px; }
.kit-tile-icon { flex: none; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; border-radius: 50%; background: var(--kit-accent, #8fd3ff); color: #0b0c10; font-size: 15px; box-shadow: 0 0 12px var(--kit-accent, #8fd3ff); }
.kit-tile-label { display: block; font-weight: 900; letter-spacing: 0.06em; text-transform: uppercase; font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; color: #fff; text-shadow: 0 2px 6px #000; }
.kit-tile-sub { display: block; font-size: 11px; color: rgba(255,255,255,0.75); text-shadow: 0 1px 4px #000; }
.kit-tile-badge { position: absolute; top: 8px; right: 8px; padding: 2px 7px; border-radius: 99px; font-size: 9.5px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; background: rgba(0,0,0,0.65); color: #fff; border: 1px solid rgba(255,255,255,0.35); }
/* position: relative keeps the hidden checkbox (sr-only, absolute) inside its own row: without it, clicking a switch in a
   scrolled box focused a checkbox far away and the box jumped to it (Companion, 27 Nov: Settings lost its tabs). */
.kit-toggle { position: relative; display: flex; align-items: center; gap: 10px; cursor: pointer; padding: 6px 0; user-select: none; }
.kit-toggle-track { position: relative; flex: none; width: 46px; height: 24px; border-radius: 99px; }
.kit-toggle-knob { position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; transition: transform 180ms cubic-bezier(0.3, 1.4, 0.5, 1); }
.kit-toggle[data-on="1"] .kit-toggle-knob { transform: translateX(22px); }
.kit-toggle-text { min-width: 0; font-size: 13px; }
.kit-slider { display: block; padding: 4px 0; }
.kit-slider-row { display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 4px; }
.kit-slider input[type=range] { -webkit-appearance: none; appearance: none; width: 100%; height: 18px; background: transparent; cursor: pointer; }
.kit-slider input[type=range]::-webkit-slider-runnable-track { height: 6px; border-radius: 99px; }
.kit-slider input[type=range]::-moz-range-track { height: 6px; border-radius: 99px; }
.kit-slider input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; margin-top: -5px; border-radius: 50%; }
.kit-slider input[type=range]::-moz-range-thumb { width: 16px; height: 16px; border-radius: 50%; border: 0; }
.kit-tabs { display: flex; gap: 4px; flex-wrap: wrap; }
.kit-tab { flex: 1 1 auto; cursor: pointer; padding: 7px 12px; font-size: 11.5px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; white-space: nowrap; }
.kit-field { display: block; }
.kit-field input, .kit-field textarea, .kit-field select { width: 100%; padding: 8px 10px; font-size: 13px; outline: none; font-family: inherit; }
.kit-close { flex: none; cursor: pointer; width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; font-size: 15px; font-weight: 800; }
.kit-dialog-backdrop { position: fixed; inset: 0; z-index: var(--z-dialog); display: flex; align-items: center; justify-content: center; background: radial-gradient(ellipse at center, rgba(4,6,14,0.45), rgba(4,6,14,0.82)); -webkit-backdrop-filter: blur(5px); backdrop-filter: blur(5px); animation: kitFade 160ms ease-out both; }
.kit-dialog { width: min(460px, calc(100vw - 32px)); animation: kitPop 260ms cubic-bezier(0.2, 1.3, 0.4, 1) both; }
.kit-dialog-body { font-size: 14px; line-height: 1.45; padding: 4px 16px 6px; }
.kit-dialog-actions { display: flex; justify-content: flex-end; gap: 8px; padding: 10px 16px 14px; }
.kit-dialog[data-wide="1"] { width: min(600px, calc(100vw - 32px)); max-height: calc(100dvh - 32px); }
.kit-dialog[data-wide="1"] > .kit-dialog-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; }
.kit-dialog[data-wide="1"] > .kit-dialog-actions { flex: none; flex-wrap: wrap; align-items: center; }
@keyframes kitFade { from { opacity: 0; } to { opacity: 1; } }
@keyframes kitPop { from { opacity: 0; transform: scale(0.86) translateY(10px); } to { opacity: 1; transform: none; } }
.kit-dialog[data-danger="1"] { animation: kitPop 260ms cubic-bezier(0.2, 1.3, 0.4, 1) both, kitDangerPulse 2.4s ease-in-out 300ms infinite; }
@keyframes kitDangerPulse { 0%, 100% { filter: drop-shadow(0 0 0 rgba(255,70,70,0)); } 50% { filter: drop-shadow(0 0 18px rgba(255,70,70,0.45)); } }
@media (prefers-reduced-motion: reduce) { .kit-dialog, .kit-dialog-backdrop { animation: none !important; } }
/* Phones (P0, 28 Nov, people at the event stuck in panels): a panel's header wraps instead of pushing its ✕ off the
   screen (the Character menu's tabs pushed it 12 px past a 390 px screen's edge), and the ✕ is 44 px for a finger. */
@media (max-width: 700px) {
  .kit-panel-head { flex-wrap: wrap; }
  .kit-panel-head > .kit-close { margin-left: auto; min-width: 44px; min-height: 44px; order: 2; }
  /* The title and the ✕ share the top row; whatever else the header holds (tabs, look controls) takes a full row under
     them, so the ✕ never ends up alone on a line below the tabs. */
  .kit-panel-head > .kit-panel-title { order: 1; flex: 1 1 0; }
  .kit-panel-head > :not(.kit-panel-title):not(.kit-close):not(span) { order: 3; flex: 1 1 100%; min-width: 0 !important; }
  .kit-panel-head > span:has(> .kit-close) { order: 2; margin-left: auto; }
  .kit-panel-head > span:has(> .kit-close) > .kit-close { min-width: 44px; min-height: 44px; }
}

/* ── GLASS: 70% default dark frosted glass, blur 4 px, specular top rim, epic Orbitron display headings/buttons + Space Grotesk body ── */
.kit-panel[data-kit-style="glass"], .kit-dialog[data-kit-style="glass"] { background-image: linear-gradient(160deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.02) 32%, rgba(4,8,18,0.16) 100%); background-color: var(--kit-glass-bg, rgba(10,18,30,0.70)); -webkit-backdrop-filter: var(--kit-glass-blur, blur(4px)) saturate(1.22); backdrop-filter: var(--kit-glass-blur, blur(4px)) saturate(1.22); border: 1px solid rgba(210,236,255,0.36); border-radius: 14px; box-shadow: 0 18px 46px rgba(0,0,0,0.46), inset 0 1.5px 0 rgba(255,255,255,0.52); font-family: ${GLASS_FONT_STACK}; font-size: 15.5px; line-height: 1.45; color: #f8fcff; }
.kit-panel[data-kit-style="glass"] .kit-panel-title, .kit-dialog[data-kit-style="glass"] .kit-panel-title { font-family: ${GLASS_DISPLAY_STACK}; font-size: 16px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #f8fcff; text-shadow: 0 0 14px rgba(125,211,252,0.42), 0 1px 2px rgba(0,0,0,0.9); }
[data-kit-style="glass"] .kit-label, .kit-panel[data-kit-style="glass"] .kit-label { font-family: ${GLASS_DISPLAY_STACK}; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; color: #bae6fd; opacity: 0.94; }
/* Slide-deck worlds (PowerPoint studio) keep blur 2 px so slides stay sharp behind panels, while preserving the 70% Glass tint (>=4.5:1 over white slides). */
html[data-slide-deck="1"] .kit-panel[data-kit-style="glass"], html[data-slide-deck="1"] .kit-dialog[data-kit-style="glass"] { -webkit-backdrop-filter: blur(2px); backdrop-filter: blur(2px); }
.kit-dialog[data-kit-style="glass"][data-danger="1"] { border-color: rgba(255,110,110,0.55); }
[data-kit-style="glass"].kit-btn { border-radius: 9px; border: 1px solid rgba(210,236,255,0.36); background: rgba(10,18,30,0.64); -webkit-backdrop-filter: var(--kit-glass-blur, blur(4px)); backdrop-filter: var(--kit-glass-blur, blur(4px)); color: #fff; font-family: ${GLASS_DISPLAY_STACK}; font-size: 13px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; justify-content: center; text-align: center; text-shadow: 0 1px 2px rgba(0,0,0,0.88); box-shadow: inset 0 1px 0 rgba(255,255,255,0.38); }
[data-kit-style="glass"].kit-btn:hover:not(:disabled) { background: rgba(24,44,72,0.74); border-color: rgba(143,211,255,0.76); }
[data-kit-style="glass"].kit-btn[data-variant="primary"] { border-color: rgba(125,211,252,0.92); background: rgba(36,134,220,0.58); }
[data-kit-style="glass"].kit-btn[data-variant="danger"] { border-color: rgba(255,120,120,0.85); background: rgba(185,34,44,0.58); }
[data-kit-style="glass"].kit-tile { border-radius: 12px; border: 1px solid rgba(255,255,255,0.2); background: #0b0f1a; box-shadow: 0 8px 22px rgba(0,0,0,0.45); }
[data-kit-style="glass"].kit-tile .kit-tile-label { font-family: ${GLASS_DISPLAY_STACK}; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; }
[data-kit-style="glass"].kit-tile:hover:not(:disabled) { border-color: var(--kit-accent, #8fd3ff); box-shadow: 0 12px 30px rgba(0,0,0,0.5), 0 0 26px -6px var(--kit-accent, #8fd3ff); }
[data-kit-style="glass"] .kit-toggle-track, [data-kit-style="glass"].kit-toggle .kit-toggle-track { background: rgba(255,255,255,0.14); box-shadow: inset 0 0 0 1px rgba(255,255,255,0.18); }
[data-kit-style="glass"].kit-toggle[data-on="1"] .kit-toggle-track { background: var(--kit-accent, #8fd3ff); }
[data-kit-style="glass"].kit-toggle .kit-toggle-knob { background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.5); }
[data-kit-style="glass"].kit-slider input::-webkit-slider-runnable-track { background: rgba(255,255,255,0.18); }
[data-kit-style="glass"].kit-slider input::-moz-range-track { background: rgba(255,255,255,0.18); }
[data-kit-style="glass"].kit-slider input::-webkit-slider-thumb { background: #fff; box-shadow: 0 0 0 3px var(--kit-accent, #8fd3ff); }
[data-kit-style="glass"].kit-slider input::-moz-range-thumb { background: #fff; box-shadow: 0 0 0 3px var(--kit-accent, #8fd3ff); }
[data-kit-style="glass"].kit-tab { border-radius: 9px; border: 1px solid rgba(255,255,255,0.22); background: rgba(8,14,26,0.44); color: #e2f0ff; font-family: ${GLASS_DISPLAY_STACK}; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; text-align: center; }
[data-kit-style="glass"].kit-tab[data-on="1"] { border-color: rgba(125,211,252,0.92); background: rgba(42,144,232,0.48); color: #ffffff; box-shadow: inset 0 1px 0 rgba(255,255,255,0.48), 0 0 14px rgba(56,189,248,0.36); }
[data-kit-style="glass"]:is(.kit-chip, .kit-btn, .kit-tab, .kit-close):hover:not(:disabled) { --kit-accent: #8fd3ff; }
[data-kit-style="glass"].kit-field input, [data-kit-style="glass"].kit-field textarea, [data-kit-style="glass"].kit-field select { border-radius: 9px; border: 1px solid rgba(210,236,255,0.4); background: rgba(6,12,24,0.56); color: #f8fcff; font-family: ${GLASS_FONT_STACK}; font-size: 15.5px; box-shadow: inset 0 1px 0 rgba(255,255,255,0.16); }
[data-kit-style="glass"].kit-field input::placeholder, [data-kit-style="glass"].kit-field textarea::placeholder { color: rgba(215,238,255,0.74); }
[data-kit-style="glass"].kit-field input:focus, [data-kit-style="glass"].kit-field textarea:focus { border-color: rgba(143,211,255,0.9); }
[data-kit-style="glass"].kit-close { border-radius: 9px; border: 1px solid rgba(255,255,255,0.34); background: rgba(10,18,30,0.52); color: #fff; box-shadow: inset 0 1px 0 rgba(255,255,255,0.36); }

/* ── FORGED: jewelled iron, stone plates, gold letters ──────────────────── */
.kit-panel[data-kit-style="forged"], .kit-dialog[data-kit-style="forged"] { border-style: solid; border-color: transparent; border-width: 40px 30px 28px 30px; border-image: url(/ui/rail/frame-9.png) 165 125 115 125 / 40px 30px 28px 30px / 0 stretch; background: linear-gradient(180deg, rgba(14,15,20,0.94), rgba(8,9,13,0.97)) 6px 15px / calc(100% - 12.5px) calc(100% - 22px) no-repeat border-box, url(/ui/spellbook/frame/page-bg-agent.jpg) 6px 15px / calc(100% - 12.5px) calc(100% - 22px) no-repeat border-box; background-clip: border-box; border-radius: 0; font-family: ${BODY_SERIF}; --kit-fg: #efe6d2; }
.kit-panel[data-kit-style="forged"] .kit-panel-head, .kit-dialog[data-kit-style="forged"] .kit-panel-head { padding-top: 0; }
.kit-panel[data-kit-style="forged"] .kit-panel-title, .kit-dialog[data-kit-style="forged"] .kit-panel-title { font-family: ${SERIF}; font-size: 15px; ${GOLD_TEXT} }
[data-kit-style="forged"] .kit-label, .kit-panel[data-kit-style="forged"] .kit-label { font-family: ${SERIF}; color: #e3c27a; opacity: 0.9; }
/* Scale-preserving 4-layer Forged plates keep N/S/E/W diamonds & bevel corners 1:1 undistorted at any button width, with generous inner breathing room. */
[data-kit-style="forged"].kit-btn { border: 0; padding: 13px 28px 12px; ${forgedPlateBgCss('silver')} color: #f1dca8; font-family: ${SERIF}; text-shadow: 0 1px 0 #000; filter: drop-shadow(0 4px 5px rgba(0,0,0,0.5)); }
[data-kit-style="forged"].kit-btn[data-variant="primary"] { ${forgedPlateBgCss('gold')} }
[data-kit-style="forged"].kit-btn[data-variant="danger"] { ${forgedPlateBgCss('red')} color: #ffc9b4; filter: drop-shadow(0 4px 5px rgba(0,0,0,0.5)) drop-shadow(0 0 6px rgba(255,90,60,0.45)); }
[data-kit-style="forged"].kit-btn:hover:not(:disabled) { filter: drop-shadow(0 6px 8px rgba(0,0,0,0.55)) brightness(1.22); }
[data-kit-style="forged"].kit-tile { border: 3px solid transparent; border-image: url(/ui/rail/plate-gold.png) 46 / 14px / 2px stretch; background: #0b0f1a; border-radius: 0; }
[data-kit-style="forged"].kit-tile .kit-tile-label { font-family: ${SERIF}; ${GOLD_TEXT} filter: drop-shadow(0 2px 3px #000); }
[data-kit-style="forged"].kit-tile:hover:not(:disabled) { filter: brightness(1.15) drop-shadow(0 0 12px rgba(245,201,106,0.6)); }
[data-kit-style="forged"].kit-toggle .kit-toggle-track { background: #0b0907; box-shadow: inset 0 1px 3px #000, 0 0 0 1px rgba(201,162,86,0.7), 0 0 0 3px rgba(40,30,18,0.9); }
[data-kit-style="forged"].kit-toggle .kit-toggle-knob { background: radial-gradient(circle at 35% 30%, #fff3cf 0%, #e2b85e 45%, #7a5216 100%); box-shadow: 0 1px 2px #000; }
[data-kit-style="forged"].kit-toggle[data-on="1"] .kit-toggle-knob { background: radial-gradient(circle at 35% 30%, #d9ffe9 0%, #36d68a 45%, #0d5a34 100%); box-shadow: 0 0 10px #36d68a; }
[data-kit-style="forged"].kit-toggle .kit-toggle-text { font-family: ${BODY_SERIF}; font-size: 15px; }
[data-kit-style="forged"].kit-slider { font-family: ${BODY_SERIF}; }
[data-kit-style="forged"].kit-slider input::-webkit-slider-runnable-track { background: #0b0907; box-shadow: inset 0 1px 2px #000, 0 0 0 1px rgba(201,162,86,0.6); }
[data-kit-style="forged"].kit-slider input::-moz-range-track { background: #0b0907; box-shadow: 0 0 0 1px rgba(201,162,86,0.6); }
[data-kit-style="forged"].kit-slider input::-webkit-slider-thumb { background: radial-gradient(circle at 35% 30%, #fff3cf, #e2b85e 45%, #7a5216); transform: rotate(45deg); border-radius: 3px; }
[data-kit-style="forged"].kit-slider input::-moz-range-thumb { background: #e2b85e; border-radius: 3px; }
[data-kit-style="forged"].kit-tab { border: 0; padding: 11px 22px 10px; ${forgedPlateBgCss('silver')} color: #d9cba9; font-family: ${SERIF}; text-shadow: 0 1px 0 #000; }
[data-kit-style="forged"].kit-tab[data-on="1"] { ${forgedPlateBgCss('gold')} color: #fff3cf; filter: drop-shadow(0 0 8px rgba(245,201,106,0.6)); }
[data-kit-style="forged"].kit-field input, [data-kit-style="forged"].kit-field textarea, [data-kit-style="forged"].kit-field select { border: 1px solid rgba(201,162,86,0.6); border-radius: 4px; background: rgba(10,8,6,0.75); color: #f1dca8; font-family: ${BODY_SERIF}; font-size: 15px; box-shadow: inset 0 1px 3px #000; }
[data-kit-style="forged"].kit-close { border: 0; ${forgedPlateBgCss('red')} color: #ffe2c2; width: 40px; }

/* ── PARCHMENT: real antique burnt-edge papyrus sheet with organic torn edges, worn translucent fields, dark walnut ink (zero green side bars) ── */
:root { --kit-parchment-strip: url(${PARCHMENT_BTN_URLS[0]}) center / 100% 100% no-repeat; }
.kit-panel[data-kit-style="parchment"], .kit-dialog[data-kit-style="parchment"] { border: 0; border-radius: 0; background: url(${PARCHMENT_SHEET_URL}) center / 100% 100% no-repeat transparent; padding: 14px 16px 14px; box-shadow: none; filter: drop-shadow(0 16px 26px rgba(18,10,4,0.68)); font-family: ${BODY_SERIF}; --kit-fg: #241508; color: #241508; text-shadow: 0 1px 0 rgba(255,248,230,0.45); }
.kit-panel[data-kit-style="parchment"] .kit-panel-head, .kit-dialog[data-kit-style="parchment"] .kit-panel-head { border-bottom: 1.5px solid rgba(84,46,16,0.42); }
.kit-panel[data-kit-style="parchment"] .kit-panel-title, .kit-dialog[data-kit-style="parchment"] .kit-panel-title { font-family: ${SERIF}; font-size: 15.5px; color: #2c1505; text-shadow: 0 1px 0 rgba(255,246,222,0.65); }
[data-kit-style="parchment"] .kit-label, .kit-panel[data-kit-style="parchment"] .kit-label { font-family: ${SERIF}; color: #4a2a0b; opacity: 0.94; }
[data-kit-style="parchment"] .kit-hint, .kit-panel[data-kit-style="parchment"] .kit-hint { color: #4e2b0d; opacity: 0.94; }
[data-kit-style="parchment"].kit-btn { border: 1.5px solid #5c3312; border-radius: 3px; background: rgba(255,246,222,0.48); box-shadow: inset 0 1px 0 rgba(255,252,242,0.72), 0 1px 3px rgba(58,34,10,0.28); padding: 7px 14px; color: #241205; font-family: ${SERIF}; text-shadow: none; }
[data-kit-style="parchment"].kit-btn:hover:not(:disabled) { background: rgba(255,250,236,0.76); border-color: #4c2b0d; color: #1c0e04; }
[data-kit-style="parchment"].kit-btn[data-variant="primary"] { border-color: #3a1d06; background: linear-gradient(180deg, #6e3d14 0%, #49260a 100%); color: #fff4d8; box-shadow: inset 0 1px 0 rgba(255,235,190,0.35), 0 2px 5px rgba(42,20,6,0.38); }
[data-kit-style="parchment"].kit-btn[data-variant="danger"] { border-color: #5c130c; background: linear-gradient(180deg, #8e2318 0%, #69160e 100%); color: #fff0ea; box-shadow: inset 0 1px 0 rgba(255,215,205,0.28), 0 2px 5px rgba(68,14,8,0.38); }
[data-kit-style="parchment"].kit-tile { border: 2px solid #7a4c20; border-radius: 4px; background: #2a1d10; box-shadow: inset 0 0 0 1px rgba(218,178,96,0.45), 0 4px 12px rgba(36,20,6,0.38); }
[data-kit-style="parchment"].kit-tile .kit-tile-label { font-family: ${SERIF}; }
[data-kit-style="parchment"].kit-toggle .kit-toggle-track { background: #d6be90; box-shadow: inset 0 1px 3px rgba(60,35,10,0.55), 0 0 0 1px #6b4423; }
[data-kit-style="parchment"].kit-toggle .kit-toggle-knob { background: radial-gradient(circle at 35% 30%, #a93224, #6c1810); box-shadow: 0 1px 2px rgba(0,0,0,0.55); }
[data-kit-style="parchment"].kit-toggle[data-on="1"] .kit-toggle-track { background: #7da362; }
[data-kit-style="parchment"].kit-toggle .kit-toggle-text { font-size: 15px; color: #241508; }
[data-kit-style="parchment"].kit-slider input::-webkit-slider-runnable-track { background: #c5aa78; box-shadow: inset 0 1px 2px rgba(60,35,10,0.55); }
[data-kit-style="parchment"].kit-slider input::-moz-range-track { background: #c5aa78; }
[data-kit-style="parchment"].kit-slider input::-webkit-slider-thumb { background: radial-gradient(circle at 35% 30%, #a93224, #6c1810); }
[data-kit-style="parchment"].kit-slider input::-moz-range-thumb { background: #8c2317; }
[data-kit-style="parchment"].kit-tab { border: 1px solid rgba(84,46,16,0.45); border-radius: 3px; background: rgba(255,246,222,0.36); color: #4a280a; font-family: ${SERIF}; }
[data-kit-style="parchment"].kit-tab[data-on="1"] { border-color: #3a1d06; background: linear-gradient(180deg, #6e3d14 0%, #49260a 100%); color: #fff4d8; }
/* Worn translucent lighter paper patch for text fields (not flat cream boxes — antique paper grain breathes through!). */
[data-kit-style="parchment"].kit-field input, [data-kit-style="parchment"].kit-field textarea, [data-kit-style="parchment"].kit-field select { border: 1.5px solid rgba(84,46,16,0.55); border-bottom-width: 2px; border-radius: 3px; background: rgba(255,249,232,0.38); box-shadow: inset 0 2px 6px rgba(72,38,12,0.14); color: #1c0e04; font-family: ${BODY_SERIF}; font-size: 16px; font-weight: 600; }
[data-kit-style="parchment"].kit-field input::placeholder, [data-kit-style="parchment"].kit-field textarea::placeholder { color: #5c3a18; opacity: 0.88; }
[data-kit-style="parchment"].kit-close { border: 1.5px solid rgba(112,28,18,0.55); border-radius: 3px; background: rgba(255,244,218,0.38); color: #7a1b12; font-size: 16px; }
[data-kit-style="parchment"].kit-close:hover { background: rgba(123,29,20,0.16); border-color: #7b1d14; }
[data-kit-style="parchment"]:is(.kit-btn, .kit-chip, .kit-tab, .kit-close, .kit-tile, .kit-pick):focus-visible,
[data-kit-style="parchment"].kit-field :is(input, textarea, select):focus-visible { outline: 2px solid #7c2d12; outline-offset: 1px; }

/* ── TERMINAL: TUI ASCII box, JetBrains Mono, phosphor green & amber on obsidian, scanline & header-only matrix rain ── */
@keyframes kitMatrixDrift { 0% { opacity: 0.22; transform: translateY(0); } 50% { opacity: 0.34; transform: translateY(-2px); } 100% { opacity: 0.22; transform: translateY(0); } }
.kit-panel[data-kit-style="terminal"], .kit-dialog[data-kit-style="terminal"] { border-radius: 0; border: 1px solid #22c55e; background: #050b07; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.2), 0 0 0 1px #020503, 0 16px 42px rgba(0,0,0,0.78); font-family: ${MONO}; --kit-fg: #b8f8c8; color: #b8f8c8; }
.kit-dialog[data-kit-style="terminal"][data-danger="1"] { border-color: #f87171; box-shadow: inset 0 0 0 1px rgba(248,113,113,0.32), 0 0 24px rgba(248,113,113,0.25), 0 16px 42px rgba(0,0,0,0.8); }
.kit-panel[data-kit-style="terminal"] .kit-panel-head, .kit-dialog[data-kit-style="terminal"] .kit-panel-head { position: relative; overflow: hidden; border-bottom: 1px solid rgba(34,197,94,0.52); background: repeating-linear-gradient(0deg, transparent 0px, transparent 2px, rgba(0,0,0,0.16) 2px, rgba(0,0,0,0.16) 4px), linear-gradient(90deg, #050b07 0%, #050b07 34%, rgba(6,28,14,0.72) 100%); }
[data-kit-style="terminal"]:is(.kit-chip, .kit-btn, .kit-tab, .kit-close):hover:not(:disabled) { --kit-accent: #4ade80; }
.kit-panel[data-kit-style="terminal"] .kit-panel-head > :not(.kit-panel-rain), .kit-dialog[data-kit-style="terminal"] .kit-panel-head > :not(.kit-panel-rain) { position: relative; z-index: 1; }
.kit-panel-rain { position: absolute; right: 40px; top: 1px; bottom: 1px; width: 46%; overflow: hidden; pointer-events: none; z-index: 0; font-family: ${MONO}; font-size: 9px; line-height: 1.1; letter-spacing: 3px; color: rgba(74,222,128,0.28); text-align: right; white-space: pre; mask-image: linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.85) 35%, rgba(0,0,0,0.6) 85%, transparent 100%); -webkit-mask-image: linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.85) 35%, rgba(0,0,0,0.6) 85%, transparent 100%); animation: kitMatrixDrift 14s linear infinite; }
@media (prefers-reduced-motion: reduce) { .kit-panel-rain { animation: none !important; } }
.kit-panel[data-kit-style="terminal"] .kit-panel-title, .kit-dialog[data-kit-style="terminal"] .kit-panel-title { font-family: ${MONO}; text-transform: uppercase; letter-spacing: 0.08em; font-size: 13px; color: #4ade80; text-shadow: 0 0 8px rgba(74,222,128,0.28); }
.kit-panel[data-kit-style="terminal"] .kit-panel-title::before, .kit-dialog[data-kit-style="terminal"] .kit-panel-title::before { content: '┌─[ '; color: rgba(74,222,128,0.72); }
.kit-panel[data-kit-style="terminal"] .kit-panel-title::after, .kit-dialog[data-kit-style="terminal"] .kit-panel-title::after { content: ' ]'; color: rgba(74,222,128,0.72); }
[data-kit-style="terminal"] .kit-label, .kit-panel[data-kit-style="terminal"] .kit-label { font-family: ${MONO}; color: #fbbf24; opacity: 0.95; }
[data-kit-style="terminal"] .kit-hint, .kit-panel[data-kit-style="terminal"] .kit-hint { color: #86efac; opacity: 0.8; }
[data-kit-style="terminal"].kit-btn { border-radius: 0; border: 1px solid #22c55e; background: #07140c; color: #b8f8c8; font-family: ${MONO}; letter-spacing: 0.07em; font-size: 12px; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.18); }
[data-kit-style="terminal"].kit-btn[data-variant="primary"] { border-color: #86efac; background: #22c55e; color: #041108; font-weight: 800; box-shadow: 0 0 12px rgba(34,197,94,0.38); }
[data-kit-style="terminal"].kit-btn[data-variant="danger"] { border-color: #f87171; background: #230909; color: #fecaca; }
[data-kit-style="terminal"].kit-btn:hover:not(:disabled) { filter: brightness(1.18); border-color: #86efac; }
[data-kit-style="terminal"].kit-btn[data-variant="danger"]:hover:not(:disabled) { border-color: #fca5a5; background: #350f0f; }
[data-kit-style="terminal"].kit-tile { border-radius: 0; border: 1px solid rgba(34,197,94,0.65); box-shadow: inset 0 0 0 1px rgba(34,197,94,0.18); background: #040a06; }
[data-kit-style="terminal"].kit-tile .kit-tile-label { font-family: ${MONO}; color: #dcfce7; }
[data-kit-style="terminal"].kit-toggle .kit-toggle-track { border-radius: 0; background: #040a06; box-shadow: inset 0 0 0 1px #22c55e; }
[data-kit-style="terminal"].kit-toggle .kit-toggle-knob { border-radius: 0; background: rgba(74,222,128,0.55); }
[data-kit-style="terminal"].kit-toggle[data-on="1"] .kit-toggle-knob { transform: translateX(22px); background: #4ade80; box-shadow: 0 0 10px rgba(74,222,128,0.75); }
[data-kit-style="terminal"].kit-toggle .kit-toggle-text { font-family: ${MONO}; font-size: 12.5px; color: #b8f8c8; }
[data-kit-style="terminal"].kit-slider { font-family: ${MONO}; color: #b8f8c8; }
[data-kit-style="terminal"].kit-slider input::-webkit-slider-runnable-track { border-radius: 0; background: #040a06; box-shadow: inset 0 0 0 1px #22c55e; }
[data-kit-style="terminal"].kit-slider input::-moz-range-track { border-radius: 0; background: #040a06; box-shadow: inset 0 0 0 1px #22c55e; }
[data-kit-style="terminal"].kit-slider input::-webkit-slider-thumb { background: #4ade80; border-radius: 0; box-shadow: 0 0 8px rgba(74,222,128,0.6); }
[data-kit-style="terminal"].kit-slider input::-moz-range-thumb { background: #4ade80; border-radius: 0; }
[data-kit-style="terminal"].kit-tab { border-radius: 0; border: 1px solid rgba(34,197,94,0.45); background: #07140c; color: #86efac; font-family: ${MONO}; font-size: 11.5px; letter-spacing: 0.06em; }
[data-kit-style="terminal"].kit-tab[data-on="1"] { border-color: #86efac; background: #22c55e; color: #041108; font-weight: 800; box-shadow: 0 0 10px rgba(34,197,94,0.4); }
[data-kit-style="terminal"].kit-field input, [data-kit-style="terminal"].kit-field textarea, [data-kit-style="terminal"].kit-field select { border-radius: 0; border: 1px solid rgba(34,197,94,0.72); background: #030805; color: #dcfce7; font-family: ${MONO}; font-size: 12.5px; }
[data-kit-style="terminal"].kit-field input::placeholder, [data-kit-style="terminal"].kit-field textarea::placeholder { color: rgba(134,239,172,0.55); }
[data-kit-style="terminal"].kit-close { border-radius: 0; border: 1px solid rgba(34,197,94,0.7); background: #07140c; color: #4ade80; font-family: ${MONO}; }
[data-kit-style="terminal"].kit-close:hover { border-color: #fbbf24; color: #fbbf24; background: #191406; }
[data-kit-style="terminal"]:is(.kit-btn, .kit-chip, .kit-tab, .kit-close, .kit-tile, .kit-pick):focus-visible,
[data-kit-style="terminal"].kit-field :is(input, textarea, select):focus-visible { outline: 2px solid #fbbf24; outline-offset: 1px; }
[data-kit-style="glass"]:is(.kit-btn, .kit-chip, .kit-tab, .kit-close, .kit-tile, .kit-pick):focus-visible,
[data-kit-style="glass"].kit-field :is(input, textarea, select):focus-visible { outline: 2px solid #93c5fd; outline-offset: 1px; }
[data-kit-style="forged"]:is(.kit-btn, .kit-chip, .kit-tab, .kit-close, .kit-tile, .kit-pick):focus-visible,
[data-kit-style="forged"].kit-field :is(input, textarea, select):focus-visible { outline: 2px solid #fde68a; outline-offset: 1px; }
/* ── card and progress bar (all styles) ─────────────────────────────────── */
.kit-card { display: block; padding: 10px 12px; }
.kit-card-title { display: block; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; font-size: 12px; margin-bottom: 4px; }
.kit-progress { display: block; }
.kit-progress-row { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; }
.kit-progress-track { position: relative; height: 10px; overflow: hidden; }
.kit-progress-fill { position: absolute; inset: 0 auto 0 0; transition: width 400ms ease-out; }
.kit-progress-fill::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 50%, rgba(0,0,0,0.25) 100%); }
[data-kit-style="glass"].kit-card { border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.05); }
[data-kit-style="glass"].kit-progress .kit-progress-track { border-radius: 99px; background: rgba(255,255,255,0.14); }
[data-kit-style="glass"].kit-progress .kit-progress-fill { border-radius: 99px; background: var(--kit-accent, #8fd3ff); }
[data-kit-style="forged"].kit-card { border: 1px solid rgba(201,162,86,0.45); border-radius: 5px; background: linear-gradient(180deg, rgba(52,43,29,0.62), rgba(22,18,13,0.7)); box-shadow: inset 0 1px 0 rgba(255,225,160,0.14), inset 0 0 0 1px rgba(0,0,0,0.55); }
[data-kit-style="forged"].kit-card .kit-card-title { font-family: var(--font-cinzel), Georgia, serif; color: #e3c27a; }
[data-kit-style="forged"].kit-progress .kit-progress-track { border-radius: 3px; background: #0b0907; box-shadow: inset 0 1px 3px #000, 0 0 0 1px rgba(201,162,86,0.55); }
[data-kit-style="forged"].kit-progress .kit-progress-fill { background: linear-gradient(90deg, #9a6a24, #f5c96a); }
[data-kit-style="parchment"].kit-card { border: 1px solid rgba(107,68,35,0.46); border-radius: 4px; background: rgba(255,250,235,0.54); box-shadow: inset 0 1px 0 rgba(255,252,242,0.75); }
[data-kit-style="parchment"].kit-card .kit-card-title { font-family: var(--font-cinzel), Georgia, serif; color: #3b2007; }
[data-kit-style="parchment"].kit-progress .kit-progress-track { border-radius: 2px; background: #cbb282; box-shadow: inset 0 1px 2px rgba(60,35,10,0.55); }
[data-kit-style="parchment"].kit-progress .kit-progress-fill { background: #8c2317; }
[data-kit-style="terminal"].kit-card { border: 1px solid rgba(34,197,94,0.48); border-radius: 0; background: #07120a; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.12); }
[data-kit-style="terminal"].kit-card .kit-card-title { font-family: ${MONO}; color: #4ade80; }
[data-kit-style="terminal"].kit-progress .kit-progress-track { border-radius: 0; background: #030805; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.65); }
[data-kit-style="terminal"].kit-progress .kit-progress-fill { background: repeating-linear-gradient(90deg, #22c55e 0 8px, #050b07 8px 10px); }
[data-kit-style="terminal"].kit-progress .kit-progress-fill::after { display: none; }
/* A bar given its own colour wears it in every style (the owner, 26 Nov: health red, mana blue), deepening to the left. */
[data-kit-style].kit-progress[data-accent] .kit-progress-fill { background: linear-gradient(90deg, color-mix(in srgb, var(--kit-accent) 55%, #000), var(--kit-accent)); }

/* ── chosen tiles, and the small picture-pick tile (skies, grounds) ─────── */
.kit-pick { position: relative; display: flex; flex-direction: column; cursor: pointer; padding: 0; overflow: hidden; text-align: left; transition: filter 140ms ease-out, box-shadow 140ms ease-out; }
.kit-pick:hover:not(:disabled) { z-index: 1; }
.kit-pick-pic { display: block; width: 100%; aspect-ratio: 16 / 10; background-size: cover; background-position: center; }
.kit-pick-label { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; box-sizing: content-box; height: 2.4em; padding: 4px 6px; font-size: 11px; line-height: 1.2; font-weight: 700; overflow: hidden; overflow-wrap: anywhere; }
[data-kit-style="glass"].kit-pick { border-radius: 8px; border: 1px solid rgba(255,255,255,0.18); background: rgba(0,0,0,0.35); color: #fff; }
[data-kit-style="forged"].kit-pick { border: 1px solid rgba(201,162,86,0.55); border-radius: 4px; background: #0b0907; color: #e9d6a8; font-family: var(--font-cinzel), Georgia, serif; }
[data-kit-style="parchment"].kit-pick { border: 1px solid #6b4423; border-radius: 3px; background: rgba(255,250,235,0.68); color: #2b1808; }
[data-kit-style="terminal"].kit-pick { border: 1px solid rgba(34,197,94,0.65); border-radius: 0; background: #07120a; color: #b8f8c8; font-family: ${MONO}; }
[data-kit-style="glass"].kit-tile[data-selected="1"], [data-kit-style="glass"].kit-pick[data-selected="1"] { border-color: var(--kit-accent, #8fd3ff); box-shadow: 0 0 0 2px var(--kit-accent, #8fd3ff), 0 0 22px -4px var(--kit-accent, #8fd3ff); }
[data-kit-style="forged"].kit-tile[data-selected="1"], [data-kit-style="forged"].kit-pick[data-selected="1"] { filter: brightness(1.18) drop-shadow(0 0 10px rgba(245,201,106,0.85)); border-color: #f5c96a; }
[data-kit-style="parchment"].kit-tile[data-selected="1"], [data-kit-style="parchment"].kit-pick[data-selected="1"] { box-shadow: 0 0 0 2.5px #8c2317; border-color: #8c2317; }
[data-kit-style="terminal"].kit-tile[data-selected="1"], [data-kit-style="terminal"].kit-pick[data-selected="1"] { border-color: #fbbf24; box-shadow: 0 0 0 1px #fbbf24, 0 0 14px -2px rgba(251,191,36,0.55); }

/* ── large fields ── */
.kit-field[data-size="large"] input, .kit-field[data-size="large"] textarea, .kit-field[data-size="large"] select { padding: 12px 14px; font-size: 16px; }
.kit-field[data-size="large"] .kit-label { font-size: 12px; }
.kit-field select option { color: #111; background: #fff; }

/* ── readable text inside every kit panel, also in menus written before the kit ── */
.kit-panel[data-kit-style="glass"], .kit-dialog[data-kit-style="glass"] { text-shadow: 0 1px 2px rgba(0,0,0,0.9), 0 0 2px rgba(0,0,0,0.72); font-family: ${GLASS_FONT_STACK}; }
.kit-panel .font-mono { font-family: inherit; }
/* A line to paste into a terminal: a real typewriter face and its own case in every style (.font-mono above is not one). */
.kit-copy { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.kit-copy-line { flex: 1 1 auto; min-width: 0; display: block; margin: 0; padding: 5px 8px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.14); background: rgba(0,0,0,0.42); color: #f2ede2; font-family: ui-monospace, 'Cascadia Mono', 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace !important; font-size: 12px; font-weight: 400; font-variant: normal; font-variant-ligatures: none; line-height: 1.45; letter-spacing: 0; text-transform: none; text-shadow: none; white-space: pre-wrap; word-break: break-all; user-select: all; -webkit-user-select: all; }
.kit-copy > .kit-chip { min-width: 62px; min-height: 28px; justify-content: center; }
[data-kit-style="parchment"].kit-copy .kit-copy-line { border-color: rgba(107,68,35,0.55); background: rgba(255,250,234,0.82); color: #241508; }
[data-kit-style="terminal"].kit-copy .kit-copy-line { border-radius: 0; border-color: rgba(34,197,94,0.55); background: #030805; color: #86efac; }
@media (max-width: 700px) { .kit-copy > .kit-chip { min-width: 68px; min-height: 44px; } }
.kit-panel:not([data-kit-style="parchment"]) :is(.text-gray-400, .text-gray-500, .text-gray-600, .text-white\/35, .text-white\/40, .text-white\/42, .text-white\/45, .text-white\/50, .text-white\/55, .text-white\/60) { color: rgba(236, 232, 224, 0.8) !important; }
.kit-panel:not([data-kit-style="parchment"]) :is(.text-gray-300, .text-white\/65, .text-white\/70, .text-white\/75) { color: rgba(246, 243, 236, 0.92) !important; }
.kit-panel[data-kit-style="terminal"] :is(.text-gray-400, .text-gray-500, .text-gray-600, .text-white\/35, .text-white\/40, .text-white\/42, .text-white\/45, .text-white\/50, .text-white\/55, .text-white\/60) { color: rgba(134, 239, 172, 0.82) !important; }
.kit-panel[data-kit-style="terminal"] :is(.text-gray-300, .text-white\/65, .text-white\/70, .text-white\/75) { color: #b8f8c8 !important; }
.kit-panel[data-kit-style="forged"] .text-sm { font-size: 15px; }

/* ══ SWITCH DESIGNS (data-toggle): win over every style's slide switch ══ */
.kit-toggle[data-toggle]:not([data-toggle="slide"]) .kit-toggle-track { background: none; box-shadow: none; border-radius: 0; }
.kit-toggle[data-toggle]:not([data-toggle="slide"]) .kit-toggle-knob { transform: none; }
.kit-toggle input:focus-visible + .kit-toggle-track { outline: 2px solid #fde68a; outline-offset: 3px; }

/* Gem socket: an octagonal iron socket; on, a faceted emerald glows in it */
.kit-toggle.kit-toggle[data-toggle="gem"] .kit-toggle-track { width: 30px; height: 30px; clip-path: polygon(30% 0, 70% 0, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0 70%, 0 30%); background: linear-gradient(145deg, #b89358 0%, #5a4220 45%, #2a1d10 100%); }
.kit-toggle.kit-toggle[data-toggle="gem"] .kit-toggle-knob { top: 4px; left: 4px; width: 22px; height: 22px; border-radius: 0; clip-path: polygon(30% 0, 70% 0, 100% 30%, 100% 70%, 70% 100%, 30% 100%, 0 70%, 0 30%); background: radial-gradient(circle at 40% 35%, #2b2b2e 0%, #0c0c0e 70%); box-shadow: inset 0 2px 4px #000; transition: background 160ms ease-out, filter 200ms ease-out; }
.kit-toggle.kit-toggle[data-toggle="gem"][data-on="1"] .kit-toggle-knob { background: conic-gradient(from 20deg at 50% 50%, #b9ffd9, #2fd384, #0f7a47, #63f0a8, #0b5c35, #b9ffd9); filter: drop-shadow(0 0 6px #36d68a) brightness(1.15); }
.kit-toggle.kit-toggle[data-toggle="gem"][data-on="1"] .kit-toggle-track { filter: drop-shadow(0 0 8px rgba(54, 214, 138, 0.65)); }

/* Rune lever: a brass lever on a dark slot; thrown right for on, and the rune at its foot lights */
.kit-toggle.kit-toggle[data-toggle="lever"] .kit-toggle-track { width: 40px; height: 30px; background: linear-gradient(180deg, #1b130b, #0c0805); border-radius: 4px; box-shadow: inset 0 0 0 1px #b89358, inset 0 2px 4px #000; }
.kit-toggle.kit-toggle[data-toggle="lever"] .kit-toggle-track::after { content: 'ᚱ'; position: absolute; left: 50%; bottom: 1px; transform: translateX(-50%); font-size: 11px; line-height: 1; color: #4a3a22; transition: color 160ms, text-shadow 160ms; }
.kit-toggle.kit-toggle[data-toggle="lever"][data-on="1"] .kit-toggle-track::after { color: #9cf3ff; text-shadow: 0 0 6px #4fd8ff, 0 0 12px #4fd8ff; }
.kit-toggle.kit-toggle[data-toggle="lever"] .kit-toggle-knob { top: 3px; left: calc(50% - 3px); width: 6px; height: 20px; border-radius: 3px 3px 1px 1px; background: linear-gradient(90deg, #7a5216, #f5d488 45%, #9a6a24); transform-origin: 50% 100%; transform: rotate(-38deg); transition: transform 220ms cubic-bezier(0.3, 1.6, 0.5, 1); box-shadow: 0 1px 2px #000; }
.kit-toggle.kit-toggle[data-toggle="lever"] .kit-toggle-knob::before { content: ''; position: absolute; top: -4px; left: -2px; width: 10px; height: 10px; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #fff3cf, #c9952f 55%, #6b4a12); }
.kit-toggle.kit-toggle[data-toggle="lever"][data-on="1"] .kit-toggle-knob { transform: rotate(38deg); }

/* Flip switch: a machine toggle on a riveted plate; up for on, with a lamp beside it */
.kit-toggle.kit-toggle[data-toggle="flip"] .kit-toggle-track { width: 44px; height: 30px; border-radius: 4px; background: linear-gradient(180deg, #4a4f58, #23262c); box-shadow: inset 0 1px 0 rgba(255,255,255,0.25), inset 0 0 0 1px #0d0f12, 0 2px 3px rgba(0,0,0,0.5); }
.kit-toggle.kit-toggle[data-toggle="flip"] .kit-toggle-track::before { content: ''; position: absolute; left: 7px; top: 9px; width: 12px; height: 12px; border-radius: 50%; background: radial-gradient(circle at 50% 40%, #3a1a14, #1a0a08); box-shadow: inset 0 1px 2px #000, 0 0 0 1px #0d0f12; transition: background 120ms, box-shadow 160ms; }
.kit-toggle.kit-toggle[data-toggle="flip"][data-on="1"] .kit-toggle-track::before { background: radial-gradient(circle at 45% 35%, #fff2c2, #ffb23a 50%, #c55a00); box-shadow: 0 0 8px #ffb23a, 0 0 0 1px #0d0f12; }
.kit-toggle.kit-toggle[data-toggle="flip"] .kit-toggle-knob { left: auto; right: 8px; top: 13px; width: 10px; height: 14px; border-radius: 2px 2px 5px 5px; background: linear-gradient(90deg, #8a9099, #e7ebf0 50%, #7b818a); box-shadow: 0 2px 2px rgba(0,0,0,0.6); transition: top 120ms ease-out, height 120ms ease-out, border-radius 120ms; }
.kit-toggle.kit-toggle[data-toggle="flip"][data-on="1"] .kit-toggle-knob { top: 3px; border-radius: 5px 5px 2px 2px; box-shadow: 0 -1px 2px rgba(0,0,0,0.5); }

/* Check plate: a small framed stone; on, a gold check is set into it */
.kit-toggle.kit-toggle[data-toggle="plate"] .kit-toggle-track { width: 28px; height: 28px; border-radius: 3px; background: linear-gradient(160deg, #3a3d44, #1b1d21); box-shadow: inset 0 0 0 1px #b89358, inset 0 0 0 3px #15110b, inset 0 0 0 4px rgba(184,147,88,0.45), inset 0 3px 6px rgba(0,0,0,0.8); }
.kit-toggle.kit-toggle[data-toggle="plate"] .kit-toggle-knob { top: 0; left: 0; width: 28px; height: 28px; background: none; display: flex; align-items: center; justify-content: center; }
.kit-toggle.kit-toggle[data-toggle="plate"] .kit-toggle-knob::after { content: '✓'; font-size: 20px; font-weight: 900; line-height: 1; color: #f5c96a; text-shadow: 0 1px 0 #6b4a12, 0 0 8px rgba(245,201,106,0.8); transform: scale(0.2); opacity: 0; transition: transform 200ms cubic-bezier(0.3, 1.8, 0.5, 1), opacity 120ms; }
.kit-toggle.kit-toggle[data-toggle="plate"][data-on="1"] .kit-toggle-knob::after { transform: scale(1); opacity: 1; }
.kit-toggle[data-toggle]:hover .kit-toggle-track { filter: brightness(1.15); }
/* Theme-matched housings for non-slide switches on Parchment, Terminal, and Glass (Forged stays untouched above). */
.kit-toggle[data-kit-style="parchment"][data-toggle="gem"] .kit-toggle-track { background: linear-gradient(145deg, #8c5a28 0%, #5c3612 100%); }
.kit-toggle[data-kit-style="parchment"][data-toggle="gem"] .kit-toggle-knob { background: radial-gradient(circle at 40% 35%, #f5e6c8 0%, #cbb07e 72%); box-shadow: inset 0 1px 3px rgba(60,35,10,0.55); }
.kit-toggle[data-kit-style="parchment"][data-toggle="gem"][data-on="1"] .kit-toggle-knob { background: conic-gradient(from 20deg at 50% 50%, #a7f3d0, #15803d, #065f46, #34d399, #064e3b, #a7f3d0); filter: drop-shadow(0 0 4px rgba(6,95,70,0.5)); }
.kit-toggle[data-kit-style="parchment"][data-toggle="lever"] .kit-toggle-track { background: linear-gradient(180deg, #e5d1aa, #cbb07e); box-shadow: inset 0 0 0 1.5px #6b4423, inset 0 2px 4px rgba(60,35,10,0.35); }
.kit-toggle[data-kit-style="parchment"][data-toggle="lever"] .kit-toggle-track::after { color: #7a5228; }
.kit-toggle[data-kit-style="parchment"][data-toggle="lever"][data-on="1"] .kit-toggle-track::after { color: #065f46; text-shadow: none; }
.kit-toggle[data-kit-style="parchment"][data-toggle="flip"] .kit-toggle-track { background: linear-gradient(180deg, #e8d6b2, #cbb07e); box-shadow: inset 0 1px 0 rgba(255,250,236,0.85), inset 0 0 0 1.5px #6b4423; }
.kit-toggle[data-kit-style="parchment"][data-toggle="plate"] .kit-toggle-track { background: linear-gradient(160deg, #f8ecd2, #dfc79a); box-shadow: inset 0 0 0 1.5px #6b4423, inset 0 2px 4px rgba(60,35,10,0.28); }
.kit-toggle[data-kit-style="parchment"][data-toggle="plate"] .kit-toggle-knob::after { color: #5c3312; text-shadow: none; }
.kit-toggle[data-kit-style="terminal"][data-toggle]:not([data-toggle="slide"]) .kit-toggle-track { clip-path: none; border-radius: 0; width: 26px; height: 26px; background: #030805; box-shadow: inset 0 0 0 1px #22c55e; }
.kit-toggle[data-kit-style="terminal"][data-toggle]:not([data-toggle="slide"]) .kit-toggle-knob { clip-path: none; border-radius: 0; top: 4px; left: 4px; width: 18px; height: 18px; transform: none; background: rgba(34,197,94,0.16); box-shadow: none; }
.kit-toggle[data-kit-style="terminal"][data-toggle]:not([data-toggle="slide"])[data-on="1"] .kit-toggle-knob { background: #22c55e; filter: drop-shadow(0 0 6px rgba(74,222,128,0.65)); }
.kit-toggle[data-kit-style="terminal"][data-toggle]:not([data-toggle="slide"]) .kit-toggle-track::after,
.kit-toggle[data-kit-style="terminal"][data-toggle]:not([data-toggle="slide"]) .kit-toggle-track::before,
.kit-toggle[data-kit-style="terminal"][data-toggle]:not([data-toggle="slide"]) .kit-toggle-knob::before,
.kit-toggle[data-kit-style="terminal"][data-toggle]:not([data-toggle="slide"]) .kit-toggle-knob::after { display: none; }
.kit-toggle[data-kit-style="glass"][data-toggle="gem"] .kit-toggle-track { background: linear-gradient(145deg, rgba(165,220,255,0.65), rgba(30,60,96,0.75)); }
.kit-toggle[data-kit-style="glass"][data-toggle="gem"] .kit-toggle-knob { background: rgba(10,18,32,0.72); }
.kit-toggle[data-kit-style="glass"][data-toggle="gem"][data-on="1"] .kit-toggle-knob { background: radial-gradient(circle at 38% 32%, #e0f2fe 0%, #38bdf8 52%, #0284c7 100%); filter: drop-shadow(0 0 6px #7dd3fc); }
.kit-toggle[data-kit-style="glass"][data-toggle="plate"] .kit-toggle-track { border-radius: 6px; background: rgba(12,22,38,0.58); box-shadow: inset 0 0 0 1px rgba(210,236,255,0.45); }
.kit-toggle[data-kit-style="glass"][data-toggle="plate"] .kit-toggle-knob::after { color: #8fd3ff; text-shadow: 0 0 8px rgba(143,211,255,0.75); }

/* ── Credits and prices (the deployed demo): a gold coin and a number ── */
.kit-coin { flex: none; display: inline-block; width: 1em; height: 1em; border-radius: 50%; background: radial-gradient(circle at 35% 30%, #fff3c4 0%, #f5c96a 38%, #b07a22 78%, #7a4f12 100%); box-shadow: inset 0 0 0 0.09em rgba(122,79,18,0.8), 0 0.05em 0.15em rgba(0,0,0,0.5); }
.kit-credits { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; font-size: 13px; font-weight: 800; line-height: 1.2; white-space: nowrap; font-variant-numeric: tabular-nums; }
.kit-credits .kit-coin { font-size: 15px; }
.kit-credits-label { font-size: 10px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; opacity: 0.7; }
.kit-price { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 99px; font-size: 10.5px; font-weight: 800; line-height: 1.4; white-space: nowrap; font-variant-numeric: tabular-nums; }
.kit-price .kit-coin { font-size: 10px; }
[data-kit-style="glass"].kit-credits, [data-kit-style="glass"].kit-price { background: rgba(0,0,0,0.5); border: 1px solid rgba(255,255,255,0.22); color: #fff; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
[data-kit-style="glass"].kit-credits { border-radius: 99px; }
[data-kit-style="forged"].kit-credits, [data-kit-style="forged"].kit-price { background: linear-gradient(180deg, #2b2a2e 0%, #17161a 55%, #0e0d10 100%); border: 1px solid #c9a256; color: #f5d68a; box-shadow: inset 0 1px 0 rgba(255,236,190,0.14), 0 1px 3px rgba(0,0,0,0.6); text-shadow: 0 1px 0 rgba(0,0,0,0.8); }
[data-kit-style="forged"].kit-credits { border-radius: 4px; font-family: var(--font-cinzel), Georgia, serif; }
[data-kit-style="parchment"].kit-credits, [data-kit-style="parchment"].kit-price { background: linear-gradient(180deg, rgba(255,250,236,0.92) 0%, rgba(232,212,172,0.95) 100%); border: 1px solid #6b4423; color: #2b1808; }
[data-kit-style="parchment"].kit-credits { border-radius: 3px; font-family: var(--font-cinzel), Georgia, serif; }
[data-kit-style="terminal"].kit-credits, [data-kit-style="terminal"].kit-price { background: #050b07; border: 1px solid #22c55e; color: #86efac; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.18); font-family: ${MONO}; }
[data-kit-style="terminal"].kit-credits { border-radius: 0; }

/* ── Phones: a thinner frame and tighter padding on every FORGED panel and dialog (the owner's phone playtest, 14 Dec: "excessive panel margins ...
   the 30px Forged frame border padding"). About two thirds of the desktop frame (28/20/20/20 for 40/30/28/30), the background plate scaled with it.
   Written to lose every tie: the frame rule is exactly as specific as the base forged rule (it wins by coming after it) and as a panel's own slim
   frame (QuestTracker .kq-card, whose style tag comes later), and the padding rules use :where() so a panel's own padding, a compact panel and
   the Joystick's slim frame all outrank them. Glass, Parchment and Rune are untouched (Merge Kid's read). */
@media (max-width: 700px), (max-height: 480px) and (pointer: coarse) {
  .kit-panel[data-kit-style="forged"], .kit-dialog[data-kit-style="forged"] { border-width: 28px 20px 20px 20px; border-image-width: 28px 20px 20px 20px; background: linear-gradient(180deg, rgba(14,15,20,0.94), rgba(8,9,13,0.97)) 4px 10.5px / calc(100% - 8.5px) calc(100% - 15px) no-repeat border-box, url(/ui/spellbook/frame/page-bg-agent.jpg) 4px 10.5px / calc(100% - 8.5px) calc(100% - 15px) no-repeat border-box; }
  :where(.kit-panel[data-kit-style="forged"], .kit-dialog[data-kit-style="forged"]) .kit-panel-head { padding: 6px 8px 6px; gap: 8px; }
  :where(.kit-panel[data-kit-style="forged"], .kit-dialog[data-kit-style="forged"]) .kit-panel-body { padding: 2px 8px 8px; }
}

/* ── Compact panels: the spell windows (SpellTabFrame), half the frame and half the padding (the owner, 27 Nov:
   "way too wide margin... 2x less margin, because we are losing all of space"). The forged frame art and the
   background under it scale together, so the plate still sits inside the frame. */
.kit-panel[data-compact] .kit-panel-head { padding: 5px 6px 4px; gap: 6px; }
.kit-panel[data-compact] .kit-panel-body { padding: 2px 6px 6px; }
.kit-panel[data-compact][data-kit-style="forged"] { border-width: 20px 15px 14px 15px; border-image-width: 20px 15px 14px 15px; background: linear-gradient(180deg, rgba(14,15,20,0.94), rgba(8,9,13,0.97)) 3px 7.5px / calc(100% - 6.25px) calc(100% - 11px) no-repeat border-box, url(/ui/spellbook/frame/page-bg-agent.jpg) 3px 7.5px / calc(100% - 6.25px) calc(100% - 11px) no-repeat border-box; }
.kit-panel[data-compact][data-kit-style="forged"] .kit-close { width: 30px; height: 26px; }
.kit-panel[data-compact][data-kit-style="parchment"] { padding: 8px 10px 8px; }

/* ── Hipster's tries (src/lib/ui-kit/tries.ts): switched in Settings > Experiments, kept or deleted by the owner ── */
/* Cinematic frame: a vignette and a fine grain over the world, under the HUD and every menu. */
html[data-try-cinematic-frame] body::after { content: ''; position: fixed; inset: 0; pointer-events: none; z-index: 999; background: radial-gradient(ellipse 74% 68% at 50% 46%, rgba(0,0,0,0) 44%, rgba(6,4,10,0.58) 100%), url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0.09 0'/></filter><rect width='160' height='160' filter='url(%23n)'/></svg>\"); background-size: 100% 100%, 160px 160px; mix-blend-mode: normal; }
/* Warm grade: the 3D view a touch richer and warmer. */
html[data-try-warm-grade] #uploader-canvas, html[data-try-warm-grade] #uploader-canvas canvas { filter: saturate(1.14) contrast(1.06) sepia(0.06) brightness(1.02); }
/* Menus glide in: kit panels and dialogs rise and fade in (backwards: nothing stays applied after the 200 ms). */
@keyframes kitTryGlide { from { opacity: 0; transform: translateY(10px) scale(0.985); } to { opacity: 1; transform: none; } }
html[data-try-menus-glide] .kit-panel, html[data-try-menus-glide] .kit-dialog { animation: kitTryGlide 200ms cubic-bezier(0.2, 0.9, 0.3, 1) backwards; }

/* ── The character window reads in the plain face (the owner, 9 Dec: unreadable from his chair). ──
   Same face as Mindcraft (Space Grotesk), the same sizes: the face alone reads bigger. Only the family and the wide letter spacing change;
   the window title stays Cinzel like Mindcraft's, code stays mono. Scoped to the window, so every other kit panel keeps its style. */
[data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) { font-family: ${PLAIN_FACE}; }
[data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) *:not(.kit-panel-title):not(.font-mono):not(.font-mono *) { font-family: ${PLAIN_FACE} !important; font-variant: normal !important; }
[data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) .kit-label, [data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) .kit-tab, [data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) .kit-btn, [data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) .kit-tile-label { letter-spacing: 0.05em !important; }
[data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) .kit-label, [data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) .kit-tab, [data-ui-panel="character-menu"]:not([data-kit-style="terminal"]) .kit-btn { font-weight: 650; }
[data-ui-panel="character-menu"] .kit-hint { opacity: 0.85; }
`
