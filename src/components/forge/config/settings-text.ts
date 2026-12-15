// Settings' TEXT half again as large, the layout as it was (the owner, 3 Dec 16:38: "I didn't want everything to be
// bigger. I just wanted text to be bigger"; the 1.5 zoom of eb1b8704 made the boxes and tabs bigger too and pushed things
// off his screen). Inside a scope (the Settings menu, an agent's Settings tab), every text size the page and the kit set
// is multiplied: Tailwind's text-[Npx], text-xs / -sm / -base, and the kit's own labels, hints, chips, buttons,
// toggles, sliders, tabs, fields and titles, in every menu style (forged, glass, parchment, rune). Boxes, padding and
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
  ['[data-kit-style="rune"].kit-toggle .kit-toggle-text', 15],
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
  const pale = ['.text-white', '[class*="text-white/"]', '.text-gray-300', '.text-gray-400', '.text-gray-500', '[class*="text-slate-"]', '[class*="text-zinc-"]', '.text-purple-400', '.text-purple-300']
  // 'A background of its own' means a filled one (a chosen option's bg-purple-600), not bg-transparent or a hover tint.
  // Dark boxes (a dark dropdown, the header's pickers) keep their light text too: dark ink on them could not be read
  // (the 3 Dec still: Camera Mode's dropdown went dark on dark). Form fields keep theirs always.
  const own = [
    'bg-purple', 'bg-violet', 'bg-emerald', 'bg-rose', 'bg-amber', 'bg-sky', 'bg-cyan',
    'bg-black', 'bg-slate', 'bg-gray-', 'bg-zinc', 'bg-neutral', 'bg-stone', 'bg-[#',
  ].map(c => `:not([class*="${c}"])`).join('') + ':not(select):not(option):not(input):not(textarea)'
  return `${pale.map(c => `[data-kit-style="parchment"] ${scope} ${c}${own}`).join(', ')} { color: #3b2410 !important; opacity: 1 !important; }`
}

/**
 * A dropdown the settings dress with a dark Tailwind background (Camera Mode's bg-gray-900) is drawn dark in WebKit too
 * (Citizens, 14 Dec, iPhone: the native control painted it white under pale grey text, unreadable). `appearance: none`
 * hands the box to our own background and colour, `color-scheme: dark` makes the open list dark, and a small caret
 * stands in for the native arrow. The kit's own fields (.kit-field) keep their per-style look.
 */
export function settingsSelectCss(scope: string): string {
  const caret = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%23d1d5db' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")"
  return `${scope} select[class*="bg-"] { -webkit-appearance: none; appearance: none; color-scheme: dark; background-color: #111827; color: #d1d5db; background-image: ${caret}; background-repeat: no-repeat; background-position: right 10px center; background-size: 12px 8px; padding-right: 30px; }`
}
