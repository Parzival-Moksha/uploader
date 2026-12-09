// ░▒▓ THE DESKTOP'S FONTS FOR uikit TEXT IN VR (Hipster, 6 Dec) ▓▒░
// uikit draws text from MSDF fonts. These are the desktop's own Cinzel and Cormorant Garamond
// (public/fonts/ui/*-latin.woff2, the files every forged panel uses), turned into one static TTF per weight with the
// Python already on this PC (fontTools + brotli; instanced at the weight; overlaps NOT removed, there being no pathops
// here, so uikit's runtime generator fixes them: its fixOverlaps defaults to true). Files: public/fonts/ui/static/,
// under the same SIL OFL 1.1 (public/fonts/ui/OFL.txt). No install was needed to make them.
//
// uikit's useTTF turns a TTF into MSDF in a worker at runtime. It keys its result by the family name and weight it
// reads from the file, which differ by file (Cormorant's instances keep odd names), so each file is loaded on its own
// and its single font is picked out (pickTTFFont), then placed under OUR family and weight keys (VR_FONT_KEYS), the
// uikit fontFamilies prop shape: { cinzel: { normal, bold }, cormorant: { medium, 'semi-bold', bold } }.

const BASE = process.env.NEXT_PUBLIC_BASE_PATH || ''

/** The characters the Oasis's panels write: ASCII plus the typographic marks the desktop uses (· • — – … ‘ ’ “ ” ‹ ›). */
export const VR_FONT_CHARSET = ' \t' + Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('').slice(1) +
  '·•—–…‘’“”‹›«»°×éèêàâçôöüñ'

export const VR_FONT_FILES = {
  cinzel: { normal: `${BASE}/fonts/ui/static/cinzel-400.ttf`, bold: `${BASE}/fonts/ui/static/cinzel-700.ttf` },
  cormorant: {
    medium: `${BASE}/fonts/ui/static/cormorant-garamond-500.ttf`,
    'semi-bold': `${BASE}/fonts/ui/static/cormorant-garamond-600.ttf`,
    bold: `${BASE}/fonts/ui/static/cormorant-garamond-700.ttf`,
  },
} as const

/** Titles in Cinzel (bold), body text in Cormorant (medium), as the desktop's forged kit. */
export const VR_FONT_ROLES = { title: { family: 'cinzel', weight: 'bold' }, body: { family: 'cormorant', weight: 'medium' } } as const

/** Each file as one useTTF input: an array of one item, with the charset above. */
export function vrTTFInputs(): Array<{ family: keyof typeof VR_FONT_FILES; weight: string; input: Array<{ url: string; charset: string }> }> {
  const out: Array<{ family: keyof typeof VR_FONT_FILES; weight: string; input: Array<{ url: string; charset: string }> }> = []
  for (const [family, weights] of Object.entries(VR_FONT_FILES) as Array<[keyof typeof VR_FONT_FILES, Record<string, string>]>) {
    for (const [weight, url] of Object.entries(weights)) out.push({ family, weight, input: [{ url, charset: VR_FONT_CHARSET }] })
  }
  return out
}

/** The one font in a single-file useTTF result ({ [name]: { [weight]: font } }), whatever name and weight it read. */
export function pickTTFFont<T>(result: Record<string, Record<string | number, T>>): T | undefined {
  const family = Object.values(result)[0]
  return family ? Object.values(family)[0] : undefined
}

/** uikit's fontFamilies from the loaded fonts, in vrTTFInputs order. */
export function vrFontFamilies<T>(results: Array<Record<string, Record<string | number, T>>>): Record<string, Record<string, T>> {
  const families: Record<string, Record<string, T>> = {}
  vrTTFInputs().forEach(({ family, weight }, i) => {
    const font = results[i] ? pickTTFFont(results[i]) : undefined
    if (!font) return
    ;(families[family] ??= {})[weight] = font
  })
  return families
}
