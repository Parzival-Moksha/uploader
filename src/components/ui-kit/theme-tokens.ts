/**
 * Single source of truth for Parchment sheet art (Parchment 2: clean bright antique paper)
 * and Glass typography (Orbitron epic display lettering for buttons/headings + Space Grotesk body).
 */
export const PARCHMENT_SHEET_URL = '/ui/rail/parchment-sheet.webp'

export const PARCHMENT_BTN_URLS = [
  '/ui/rail/parchment-btn-1.webp',
  '/ui/rail/parchment-btn-2.webp',
  '/ui/rail/parchment-btn-3.webp',
  '/ui/rail/parchment-btn-4.webp',
  '/ui/rail/parchment-btn-5.webp',
] as const

export const GLASS_DISPLAY_NAME = 'Orbitron'
export const GLASS_FONT_NAME = 'Space Grotesk'

export const GLASS_DISPLAY_STACK = `var(--font-orbitron), '${GLASS_DISPLAY_NAME}', var(--font-space-grotesk), '${GLASS_FONT_NAME}', system-ui, sans-serif, 'Apple Color Emoji', 'Oasis Emoji', 'Segoe UI Emoji', 'Noto Color Emoji'`

export const GLASS_FONT_STACK = `var(--font-space-grotesk), '${GLASS_FONT_NAME}', 'Segoe UI', system-ui, sans-serif, 'Apple Color Emoji', 'Oasis Emoji', 'Segoe UI Emoji', 'Noto Color Emoji'`

export const GLASS_FONT_FACES_CSS = `
@font-face { font-family: 'Orbitron'; src: url('/fonts/ui/orbitron-latin.woff2') format('woff2'); font-weight: 600 900; font-style: normal; font-display: swap; }
@font-face { font-family: 'Space Grotesk'; src: url('/fonts/ui/space-grotesk-latin.woff2') format('woff2'); font-weight: 400 700; font-style: normal; font-display: swap; }
`

/**
 * Scale-preserving 4-layer Forged plate slices derived directly from the original 303x139 plate-*.png art:
 * - mid:   centered north & south diamond medallions (auto 100%, always 1:1 scale)
 * - cap-l: left rounded bevel corners + west diamond (auto 100%, always 1:1 scale)
 * - cap-r: right rounded bevel corners + east diamond (auto 100%, always 1:1 scale)
 * - span:  seamless straight iron top/bottom rails + obsidian slate (spans calc(100% - 22px) 100%)
 * Prevents horizontal stretching of diamonds/corners at any button width (narrow, 2x, 4x, full-width).
 */
export const FORGED_PLATE_COLORS = ['silver', 'gold', 'red', 'green', 'ember'] as const
export type ForgedPlateColor = (typeof FORGED_PLATE_COLORS)[number]
export const FORGED_PLATE_PARTS = ['mid', 'cap-l', 'cap-r', 'span'] as const

export const FORGED_PLATE_SLICE_URLS = FORGED_PLATE_COLORS.flatMap(color =>
  FORGED_PLATE_PARTS.map(part => `/ui/rail/plate-${color}-${part}.png`),
)

export function forgedPlateBgCss(color: ForgedPlateColor): string {
  return `background-color: transparent; background-image: url(/ui/rail/plate-${color}-mid.png), url(/ui/rail/plate-${color}-cap-l.png), url(/ui/rail/plate-${color}-cap-r.png), url(/ui/rail/plate-${color}-span.png); background-position: center center, left center, right center, center center; background-size: auto 100%, auto 100%, auto 100%, calc(100% - 22px) 100%; background-repeat: no-repeat;`
}
