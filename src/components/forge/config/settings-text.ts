// Settings' TEXT half again as large, the layout as it was (the owner, 3 Dec 16:38: "I didn't want everything to be
// bigger. I just wanted text to be bigger"; the 1.5 zoom of eb1b8704 made the boxes and tabs bigger too and pushed things
// off his screen). Inside a scope (the Settings menu, an agent's Settings tab), every text size the page and the kit set
// is multiplied: Tailwind's text-[Npx], text-xs / -sm / -base, and the kit's own labels, hints, chips, buttons,
// toggles, sliders, tabs, fields and titles, in every menu style (forged, glass, parchment, terminal). Boxes, padding and
// widths stay. Pure: returns a CSS string.

/** Every text-[Npx] size the settings use (8 to 18 px in half steps covers them all). */
const TW_SIZES = Array.from({ length: 21 }, (_, i) => 8 + i * 0.5)

/** The kit's text, with each class's own size (src/components/ui-kit/kit-css.ts), by selector inside the scope. */
const KIT_TEXT: Array<[string, number]> = [
  ['.kit-label', 11],
  ['.kit-hint', 11],
  ['.kit-chip', 10.5],
  ['.kit-btn', 12],
  ['.kit-toggle-text', 13],
  ['[data-kit-style="forged"].kit-toggle .kit-toggle-text', 15],
  ['[data-kit-style="parchment"].kit-toggle .kit-toggle-text', 15],
  ['[data-kit-style="terminal"].kit-toggle .kit-toggle-text', 12.5],
  ['.kit-slider-row', 12.5],
  ['.kit-tab', 11.5],
  ['.kit-field input', 13], ['.kit-field textarea', 13], ['.kit-field select', 13],
  ['.kit-card-title', 12],
  ['.kit-pick-label', 11],
  ['.kit-progress-row', 12],
  ['.kit-tile-label', 12.5],
  ['.kit-tile-sub', 11],
]

const px = (n: number) => `${Math.round(n * 10) / 10}px`
const twClass = (n: number) => `.text-\\[${String(n)}px\\]`

export function settingsTextCss(scope: string, factor: number): string {
  if (!(factor > 1.001)) return ''
  const rules: string[] = []
  for (const n of TW_SIZES) rules.push(`${scope} ${twClass(n)} { font-size: ${px(n * factor)} !important; }`)
  for (const [cls, n] of [['.text-xs', 12], ['.text-sm', 14], ['.text-base', 16]] as Array<[string, number]>) {
    rules.push(`${scope} ${cls} { font-size: ${px(n * factor)} !important; }`)
  }
  for (const [sel, n] of KIT_TEXT) rules.push(`${scope} ${sel} { font-size: ${px(n * factor)} !important; }`)
  // Plain text that sets no size of its own grows with the scope.
  rules.push(`${scope} { font-size: ${px(13 * factor)}; }`)
  // Nothing sits off the screen: the tab row wraps (two rows, as before; never sideways scrolling), and so do the
  // header's controls (the glass blur, see-through and colour went past the right edge).
  rules.push(`${scope} .oasis-settings-tabs { flex-wrap: wrap; overflow-x: visible !important; }`)
  rules.push(`${scope} .oasis-settings-tabs > button { flex: 1 1 auto !important; }`)
  rules.push(`${scope} [data-kit-look-controls] { flex-wrap: wrap; flex-shrink: 1 !important; min-width: 0; justify-content: flex-end; }`)
  return rules.join('\n')
}

/**
 * On Parchment the settings' grey and white text (written for a dark panel) is pale on the paper; it becomes dark ink
 * (Anorak, 3 Dec: 'text he cannot read is the thing he complained about'). Anything with its own background (a chosen
 * option, a badge) keeps its colours.
 */
export function parchmentInkCss(scope: string): string {
  const pale = [
    '.text-white', '[class*="text-white/"]',
    '.text-gray-100', '.text-gray-200', '.text-gray-300', '.text-gray-400', '.text-gray-500',
    '[class*="text-slate-"]', '[class*="text-zinc-"]',
    '.text-purple-400', '.text-purple-300',
  ]
  const own = [
    'bg-purple', 'bg-violet', 'bg-emerald-6', 'bg-emerald-7', 'bg-rose-6', 'bg-rose-7',
    'bg-gray-8', 'bg-gray-9', 'bg-slate-8', 'bg-slate-9', 'bg-zinc-8', 'bg-zinc-9', 'bg-[#',
  ].map(c => `:not([class*="${c}"])`).join('') + ':not(select):not(option):not(input):not(textarea)'
  const p = `[data-kit-style="parchment"] ${scope}`
  return [
    `${pale.map(c => `${p} ${c}${own}`).join(', ')} { color: #2b1808 !important; opacity: 1 !important; }`,
    /* Coloured accents written for dark themes (emerald/sky/teal/amber/orange/yellow/fuchsia/red) become rich dark inks on Parchment. */
    `${p} :is(.text-emerald-100, .text-emerald-200, .text-emerald-300, .text-emerald-400, .text-teal-300, .text-teal-400) { color: #065f46 !important; }`,
    `${p} :is(.text-sky-50, .text-sky-100, .text-sky-200, .text-sky-300, .text-cyan-300, .text-cyan-400) { color: #172554 !important; }`,
    `${p} :is(.text-amber-50, .text-amber-100, .text-amber-200, .text-amber-300, .text-orange-300, .text-orange-400, .text-yellow-300, .text-yellow-400) { color: #7c2d12 !important; }`,
    `${p} :is(.text-fuchsia-100, .text-fuchsia-200, .text-fuchsia-300) { color: #5b21b6 !important; }`,
    `${p} :is(.text-red-200, .text-red-300, .text-rose-200, .text-rose-300) { color: #9f1239 !important; }`,
    /* Dark translucent cards/buttons written for Forged (bg-black/30, bg-black/40, bg-white/5, bg-amber-400/10, bg-orange-500/10, bg-yellow-500/10, bg-sky-400/25, bg-fuchsia-300/10) become crisp warm parchment surfaces with dark walnut ink. */
    `${p} :is([class*="bg-black/30"], [class*="bg-black/40"], [class*="bg-black/20"], [class*="bg-white/5"], [class*="bg-white/10"], [style*="rgba(0,0,0,0.35)"]) { background: rgba(255,250,236,0.68) !important; border-color: rgba(107,68,35,0.45) !important; color: #2b1808 !important; }`,
    `${p} :is([data-flop-status], [data-flop-held], [data-update-engine], [class*="bg-amber-"], [class*="bg-orange-"], [class*="bg-yellow-"]) { background: rgba(180,83,9,0.14) !important; border-color: rgba(124,45,18,0.48) !important; color: #7c2d12 !important; }`,
    `${p} [data-update-build] { background: linear-gradient(180deg, rgba(255,250,236,0.92), rgba(232,212,172,0.95)) !important; border-color: #4d2c0d !important; color: #241508 !important; box-shadow: none !important; }`,
    `${p} [data-update-build][aria-disabled="true"] { opacity: 0.78 !important; }`,
    `${p} [data-update-switch] { background: linear-gradient(180deg, #166534, #14532d) !important; border-color: #052e16 !important; color: #f0fdf4 !important; }`,
    `${p} [data-settings-section="app-window"] button { background: rgba(255,250,236,0.88) !important; border-color: #6b4423 !important; color: #2b1808 !important; }`,
    `${p} [data-settings-section="app-window"] button:disabled { opacity: 0.72 !important; }`,
    /* Sound VoiceSwitch & active chips on Parchment: crisp walnut active fill with cream text instead of neon green/blue on tan. */
    `${p} [role="radiogroup"] button[aria-checked="true"] { background: linear-gradient(180deg, #6e4418, #52310f) !important; color: #fff6df !important; border-color: #3d2108 !important; }`,
    `${p} [role="radiogroup"] button[aria-checked="false"] { background: rgba(255,250,236,0.68) !important; color: #3b2410 !important; }`,
    `${p} [role="radiogroup"] { border-color: rgba(107,68,35,0.5) !important; }`,
    /* Volume slider percentage spans (which carry inline bright pastel style colors) darken to walnut ink on Parchment. */
    `${p} label[style*="rgba(0,0,0,0.35)"] span[style*="color"] { color: #5c3312 !important; }`,
    `${p} [class*="border-white/"] { border-color: rgba(107,68,35,0.34) !important; }`,
  ].join('\n')
}

/**
 * A dropdown the settings dress with a dark Tailwind background (Camera Mode's bg-gray-900) is drawn dark in WebKit too
 * (Citizens, 14 Dec, iPhone: the native control painted it white under pale grey text, unreadable). `appearance: none`
 * hands the box to our own background and colour, `color-scheme: dark` makes the open list dark, and a small caret
 * stands in for the native arrow. The kit's own fields (.kit-field) keep their per-style look.
 */
export function settingsSelectCss(scope: string): string {
  const caret = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%23d1d5db' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")"
  const parchmentCaret = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%233b2410' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")"
  const terminalCaret = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%234ade80' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")"
  return [
    `${scope} select[class*="bg-"] { -webkit-appearance: none; appearance: none; color-scheme: dark; background-color: #111827; color: #d1d5db; background-image: ${caret}; background-repeat: no-repeat; background-position: right 10px center; background-size: 12px 8px; padding-right: 30px; }`,
    /* Parchment: warm paper dropdowns, tabs, segmented pills and sliders instead of navy/purple/olive. */
    `[data-kit-style="parchment"] ${scope} select[class*="bg-"] { color-scheme: light; background-color: rgba(255,250,236,0.92) !important; color: #241508 !important; border-color: #6b4423 !important; background-image: ${parchmentCaret} !important; }`,
    `[data-kit-style="parchment"] ${scope} select option { background-color: #faf1db; color: #241508; }`,
    `[data-kit-style="parchment"] ${scope} .oasis-settings-head { background: rgba(110,68,24,0.08) !important; border-bottom-color: rgba(107,68,35,0.38) !important; }`,
    `[data-kit-style="parchment"] ${scope} .oasis-settings-tabs > button { background: rgba(255,250,236,0.62) !important; border-color: rgba(107,68,35,0.45) !important; color: #3b2410 !important; box-shadow: none !important; }`,
    `[data-kit-style="parchment"] ${scope} .oasis-settings-tabs > button:hover { background: rgba(255,250,236,0.92) !important; color: #241508 !important; }`,
    `[data-kit-style="parchment"] ${scope} .oasis-settings-tabs > button[class*="border-amber-300"] { background: linear-gradient(180deg, #6e4418, #52310f) !important; border-color: #3d2108 !important; color: #fff6df !important; }`,
    `[data-kit-style="parchment"] ${scope} input[type="range"] { accent-color: #8c2317 !important; background-color: #cbb282 !important; }`,
    `[data-kit-style="parchment"] ${scope} [data-settings-close] { border-color: rgba(123,29,20,0.45) !important; background: rgba(255,248,230,0.75) !important; color: #7b1d14 !important; }`,
    /* Glass: translucent frosted dropdowns, ice-blue active tabs/pills/sliders (zero electric purple or gold). */
    `[data-kit-style="glass"] ${scope} select[class*="bg-"] { background-color: rgba(12,22,38,0.62) !important; color: #f8fcff !important; border-color: rgba(210,236,255,0.36) !important; }`,
    `[data-kit-style="glass"] ${scope} .oasis-settings-tabs > button { background: rgba(12,20,34,0.48) !important; border-color: rgba(210,236,255,0.22) !important; color: rgba(235,246,255,0.88) !important; }`,
    `[data-kit-style="glass"] ${scope} .oasis-settings-tabs > button[class*="border-amber-300"] { background: rgba(42,136,220,0.46) !important; border-color: rgba(143,211,255,0.86) !important; color: #ffffff !important; box-shadow: 0 0 12px rgba(143,211,255,0.34) !important; }`,
    `[data-kit-style="glass"] ${scope} [role="radiogroup"] button[aria-checked="true"] { background: rgba(42,136,220,0.58) !important; color: #ffffff !important; }`,
    `[data-kit-style="glass"] ${scope} input[type="range"] { accent-color: #7dd3fc !important; }`,
    /* Terminal: obsidian dropdowns, phosphor green tabs/pills/sliders, sharp corners. */
    `[data-kit-style="terminal"] ${scope} select[class*="bg-"] { background-color: #030805 !important; color: #dcfce7 !important; border-color: #22c55e !important; border-radius: 0 !important; background-image: ${terminalCaret} !important; }`,
    `[data-kit-style="terminal"] ${scope} .oasis-settings-tabs > button { background: #07140c !important; border-color: rgba(34,197,94,0.48) !important; border-radius: 0 !important; color: #86efac !important; }`,
    `[data-kit-style="terminal"] ${scope} .oasis-settings-tabs > button[class*="border-amber-300"] { background: #22c55e !important; border-color: #86efac !important; color: #041108 !important; box-shadow: 0 0 10px rgba(34,197,94,0.4) !important; }`,
    `[data-kit-style="terminal"] ${scope} [role="radiogroup"] button[aria-checked="true"] { background: #22c55e !important; color: #041108 !important; }`,
    `[data-kit-style="terminal"] ${scope} input[type="range"] { accent-color: #4ade80 !important; }`,
  ].join('\n')
}
