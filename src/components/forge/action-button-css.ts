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
[data-kit-style="forged"] .mab { border: 0; border-radius: 4px; background: var(--mab-plate) center / 100% 100% no-repeat; color: #f1dca8; font-family: var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif; font-weight: 700; text-shadow: 0 1px 0 rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.8); filter: drop-shadow(0 4px 6px rgba(0,0,0,0.55)); }
[data-kit-style="forged"] .mab::after { border-radius: 6px; }
[data-kit-style="forged"] .mab[data-mab-big] { font-size: 13px; }
@media (max-height: 480px) and (pointer: coarse) { .mab[data-mab-big] { height: 52px; } }
@media (prefers-reduced-motion: reduce) { .mab { transition: none; animation: none !important; } .mab:active:not(:disabled) { scale: none; } .mab[data-flash]::after { animation: none; } }
`
