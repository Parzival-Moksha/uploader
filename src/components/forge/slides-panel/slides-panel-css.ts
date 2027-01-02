// The PowerPoint panel's own rules; the plates, colours and type come from the UI kit, so it follows the chosen theme.

export const SLIDES_PANEL_CSS = `
.slides-panel { position: relative; display: flex; flex-direction: column; gap: 8px; padding: 10px; background: rgba(12,10,8,0.62); border-radius: 12px; -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(3px); color: var(--kit-fg, #f3ead6); touch-action: pan-y; }
.slides-panel[data-kit-style="forged"] { border: 1px solid #6b4a1e; border-radius: 5px; box-shadow: inset 0 0 0 1px rgba(236,201,120,0.18), 0 14px 34px rgba(0,0,0,0.5); --kit-accent: #f5c96a; }
.slides-panel[data-kit-style="glass"] { border: 1px solid rgba(210,236,255,0.34); background: rgba(8,15,28,0.56); --kit-accent: #8fd3ff; }
.slides-panel[data-kit-style="parchment"] { border: 1.5px solid #6b4423; border-radius: 4px; background: rgba(240,222,184,0.88); --kit-fg: #2c1505; color: #2c1505; --kit-accent: #9a3a0a; }
.slides-panel[data-kit-style="terminal"] { border: 1px solid #22c55e; border-radius: 0; background: rgba(5,11,7,0.8); color: #9bf6b8; --kit-accent: #86efac; }
.slides-panel button:focus-visible { outline: 2px solid var(--kit-accent); outline-offset: 2px; }
.slide-strip { flex: 1; min-width: 0; overflow-x: auto; overflow-y: hidden; padding: 5px 4px 9px; scrollbar-width: thin; touch-action: pan-x; overscroll-behavior: contain; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.slide-strip[data-dragging] { cursor: grabbing; }
.slide-thumb { position: relative; flex: none; }
.slide-thumb-pick { display: block; width: 100%; height: 100%; padding: 0; overflow: hidden; background: #0b0a09; border-radius: 4px; box-shadow: 0 0 0 1px rgba(255,255,255,0.22), 0 3px 8px rgba(0,0,0,0.45); cursor: grab; }
.slide-strip[data-dragging] .slide-thumb-pick { cursor: grabbing; }
.slide-thumb:hover .slide-thumb-pick { box-shadow: 0 0 0 2px rgba(255,255,255,0.5), 0 3px 8px rgba(0,0,0,0.45); }
.slide-thumb[data-current] .slide-thumb-pick { box-shadow: 0 0 0 3px var(--kit-accent), 0 0 14px -2px var(--kit-accent); }
.slide-thumb-pick img { pointer-events: none; }
.slide-thumb-play { position: absolute; left: 4px; bottom: 4px; width: 18px; height: 18px; pointer-events: none; }
.slide-thumb-bin { position: absolute; top: 3px; right: 3px; width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; border-radius: 5px; background: rgba(10,8,6,0.82); color: #f6e7cf; opacity: 0; transition: opacity 120ms ease-out, background 120ms ease-out; cursor: pointer; }
.slide-thumb:hover .slide-thumb-bin, .slide-thumb[data-current] .slide-thumb-bin, .slide-thumb-bin:focus-visible { opacity: 1; }
.slide-thumb-bin:hover { background: #a3271b; color: #fff; }
.slide-plus { flex: none; width: 44px; align-self: stretch; margin: 5px 0 9px; justify-content: center; padding: 0 !important; }
.slide-kind { flex: none; width: 56px; align-self: stretch; margin: 5px 0 9px; justify-content: center; padding: 0 !important; }
.slide-note { position: absolute; left: 50%; top: -38px; transform: translateX(-50%); max-width: 92%; padding: 6px 12px; border-radius: 6px; background: rgba(10,8,6,0.9); color: #fbeed3; font-size: 13px; font-weight: 600; white-space: normal; text-align: center; }
[data-dropping] .slide-strip { outline: 2px dashed var(--kit-accent); outline-offset: -2px; border-radius: 6px; }
.slides-tabs { display: flex; gap: 6px; align-items: center; }
.slides-tab { width: 44px; height: 36px; justify-content: center; padding: 0 !important; }
.slides-name { margin-left: 8px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; color: var(--kit-accent); }
.slides-name[data-peek] { color: inherit; }
.slides-body { display: flex; gap: 14px; align-items: flex-start; min-height: 0; }
.slides-grid { flex: 1; min-width: 0; max-height: min(190px, 30vh); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 8px; padding: 4px; touch-action: pan-y; }
.slides-grid-group { grid-column: 1 / -1; height: 1px; margin: 1px 4px; background: currentColor; opacity: 0.22; }
.pick { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; position: relative; display: block; height: 58px; padding: 0; overflow: hidden; border-radius: 5px; background: rgba(0,0,0,0.42); color: inherit; box-shadow: 0 0 0 1px rgba(255,255,255,0.2); cursor: pointer; transition: box-shadow 120ms ease-out, filter 120ms ease-out; }
.slides-panel[data-kit-style="parchment"] .pick { background: rgba(255,250,236,0.6); box-shadow: 0 0 0 1px rgba(107,68,35,0.55); }
.pick:hover { box-shadow: 0 0 0 2px rgba(255,255,255,0.55); filter: brightness(1.12); }
.pick[aria-pressed="true"] { box-shadow: 0 0 0 3px var(--kit-accent), 0 0 14px -2px var(--kit-accent); }
.pick-pic { position: absolute; inset: 0; background-size: cover; background-position: center; }
.pick-icon { position: absolute; inset: 6px 8px; }
.pick-frame { position: absolute; inset: 7px 14px; padding: 6px; border-radius: 1px; }
.pick-frame > i { display: block; height: 100%; background: linear-gradient(160deg, #2b3a55, #121826); }
.slides-side { flex: none; width: 190px; display: flex; flex-direction: column; gap: 6px; padding: 2px 4px; }
@media (max-width: 700px) {
  .slides-panel { padding: 8px; gap: 6px; }
  .slides-body { flex-direction: column; gap: 6px; align-items: stretch; }
  .slides-side { width: auto; flex-direction: row; gap: 14px; }
  .slides-side > * { flex: 1; min-width: 0; }
  .slides-grid { grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); max-height: 138px; }
  .slides-tabs { flex-wrap: wrap; row-gap: 2px; }
  .slides-tab { flex: 1; height: 40px; }
  .slides-name { flex-basis: 100%; margin-left: 2px; font-size: 12px; }
  .slide-thumb-bin { width: 28px; height: 28px; opacity: 0; pointer-events: none; }
  .slide-thumb[data-current] .slide-thumb-bin { pointer-events: auto; }
}
@media (max-height: 520px) { .slides-grid { max-height: 68px; } .slides-panel { gap: 4px; padding: 6px 8px; } }
@media (hover: none) { .slide-thumb:not([data-current]) .slide-thumb-bin { opacity: 0; pointer-events: none; } }
@media (max-width: 480px) {
  [data-presentation-mobile-walk] { bottom: calc(9rem + var(--oasis-dock-h, 0px)); }
}
.deck-keys { position: fixed; right: 12px; bottom: 16px; display: inline-flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 4px 11px; max-width: calc(50vw - 235px); padding: 5px 10px; border-radius: 6px; background: rgba(12,10,8,0.5); }
/* No room beside the buttons in a narrow window: the strip goes up, under the top row. */
@media (max-width: 999px) { .deck-keys { top: 64px; bottom: auto; max-width: calc(100vw - 24px); } }
@media (width < 900px) { .deck-keys { display: none; } }
.deck-keys > span { display: inline-flex; align-items: center; gap: 4px; }
`
