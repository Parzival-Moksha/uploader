import { GLASS_DISPLAY_STACK, PARCHMENT_SHEET_URL } from '@/components/ui-kit/theme-tokens'

/** Shared action plates. MobileOasisControls adds the touch flash. Desktop Emote also
 * mounts these styles because the other action buttons only exist on touch screens. */
export const ACTION_BUTTON_CSS = `
.mab { position: relative; display: inline-flex; align-items: center; justify-content: center; border: 2px solid var(--mab-accent); border-radius: 10px; background: rgba(8,8,12,0.72); color: var(--mab-accent); font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; -webkit-tap-highlight-color: transparent; transition: scale 160ms cubic-bezier(0.2, 0.9, 0.3, 1.5), filter 140ms ease-out; }
.mab:active:not(:disabled) { scale: 0.9; transition-duration: 70ms; }
.mab:disabled { opacity: 0.45; filter: grayscale(0.7); }
.mab::after { content: ''; position: absolute; inset: -3px; border: 2px solid #ffe08a; border-radius: 12px; opacity: 0; pointer-events: none; }
.mab[data-flash]::after { animation: oasisMabRim 420ms ease-out; }
@keyframes oasisMabRim { 0% { opacity: 0.95; transform: scale(0.97); box-shadow: 0 0 12px 2px rgba(255,224,138,0.8); } 100% { opacity: 0; transform: scale(1.32, 1.5); box-shadow: 0 0 0 0 rgba(255,224,138,0); } }
[data-mab="gold"] { --mab-accent: #f5c96a; --mab-plate: url(/ui/rail/plate-gold.png); }
[data-mab="ember"] { --mab-accent: #fb923c; --mab-plate: url(/ui/rail/plate-ember.png); }
[data-mab="green"] { --mab-accent: #6ee7b7; --mab-plate: url(/ui/rail/plate-green.png); }
[data-mab="red"] { --mab-accent: #fda4af; --mab-plate: url(/ui/rail/plate-red.png); }
[data-mab="blue"] { --mab-accent: #7dd3fc; --mab-plate: url(/ui/rail/plate-blue.png); }
[data-mab="violet"] { --mab-accent: #c4b5fd; --mab-plate: url(/ui/rail/plate-violet.png); }
[data-mab="silver"] { --mab-accent: #e2e8f0; --mab-plate: url(/ui/rail/plate-silver.png); }
[data-kit-style="glass"] .mab { border: 1px solid rgba(210,236,255,0.38); border-radius: 10px; padding-inline: 14px; letter-spacing: 0.06em; background: linear-gradient(155deg, rgba(255,255,255,0.18) 0%, rgba(12,22,38,0.62) 100%), rgba(10,18,30,0.64); -webkit-backdrop-filter: var(--kit-glass-blur, blur(4px)); backdrop-filter: var(--kit-glass-blur, blur(4px)); color: #f8fcff; font-family: ${GLASS_DISPLAY_STACK}; font-weight: 700; text-shadow: 0 1px 2px rgba(0,0,0,0.88); box-shadow: inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 12px rgba(0,0,0,0.35); }
[data-kit-style="glass"] .mab[data-mab="gold"] { border-color: rgba(143,211,255,0.85); background: linear-gradient(155deg, rgba(255,255,255,0.22) 0%, rgba(38,130,210,0.52) 100%), rgba(24,96,170,0.54); color: #ffffff; box-shadow: inset 0 1px 0 rgba(255,255,255,0.55), 0 0 14px rgba(125,211,252,0.42); }
[data-kit-style="glass"] .mab[data-mab="red"] { border-color: rgba(253,164,175,0.75); background: rgba(185,28,28,0.56); color: #fff1f2; }
[data-kit-style="forged"] .mab { border: 0; border-radius: 4px; padding-inline: 18px; letter-spacing: 0.07em; background: var(--mab-plate) center / 100% 100% no-repeat; color: #f1dca8; font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif; font-weight: 700; text-shadow: 0 1px 0 rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.8); filter: drop-shadow(0 4px 6px rgba(0,0,0,0.55)); }
[data-kit-style="forged"] .mab::after { border-radius: 6px; }
[data-kit-style="forged"] .mab[data-mab-big] { font-size: 13px; }
[data-kit-style="parchment"] .mab { border: 0; border-top: 2.5px solid #5c3818; border-bottom: 2.5px solid #5c3818; border-radius: 4px; padding-inline: 14px; letter-spacing: 0.08em; background: url(${PARCHMENT_SHEET_URL}) center / 100% 100% no-repeat; color: #241205; font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif; font-weight: 800; box-shadow: inset 0 1px 0 rgba(255,250,232,0.65), 0 3px 8px rgba(42,24,6,0.45); }
[data-kit-style="parchment"] .mab[data-mab="gold"] { border-top-color: #3d2108; border-bottom-color: #3d2108; background: linear-gradient(180deg, #8a5620 0%, #633b12 100%); color: #fff4da; }
[data-kit-style="parchment"] .mab[data-mab="red"] { border-top-color: #5c130c; border-bottom-color: #5c130c; background: linear-gradient(180deg, #9f2d21 0%, #7b1d14 100%); color: #fff0ea; }
[data-kit-style="parchment"] [data-mobile-esc] .mab[data-mab="red"] { border-top-color: #7b1d14; border-bottom-color: #7b1d14; background: linear-gradient(180deg, rgba(255,248,230,0.88) 0%, rgba(232,212,172,0.92) 100%); color: #7b1d14; }
[data-kit-style="terminal"] .mab { border: 1px solid #22c55e; border-radius: 0; padding-inline: 14px; letter-spacing: 0.08em; background: #050b07; color: #9bf6b8; font-family: var(--font-jetbrains-mono), ui-monospace, 'Cascadia Mono', Consolas, monospace; font-weight: 700; box-shadow: inset 0 0 0 1px rgba(34,197,94,0.24), 0 3px 10px rgba(0,0,0,0.7); }
[data-kit-style="terminal"] .mab[data-mab="gold"] { border-color: #fbbf24; background: #1e1605; color: #fde68a; box-shadow: inset 0 0 0 1px rgba(251,191,36,0.3), 0 0 12px rgba(251,191,36,0.28); }
[data-kit-style="terminal"] .mab[data-mab="red"] { border-color: #f87171; background: #1f0909; color: #fecaca; box-shadow: inset 0 0 0 1px rgba(248,113,113,0.3), 0 0 12px rgba(248,113,113,0.28); }
@media (max-height: 480px) and (pointer: coarse) { .mab[data-mab-big] { height: 52px; } }
@media (prefers-reduced-motion: reduce) { .mab { transition: none; animation: none !important; } .mab:active:not(:disabled) { scale: none; } .mab[data-flash]::after { animation: none; } }
`
