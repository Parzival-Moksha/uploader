// Three's bundled fonts omit the common arrows used in mission titles. Their outlines use the same 1,000-unit grid.
const rightArrow = [[90, 410], [645, 410], [645, 260], [920, 480], [645, 700], [645, 550], [90, 550]] as const

export const galleryArrowGlyphs = Object.fromEntries(
  ['\u2192', '\u2197', '\u2191', '\u2196', '\u2190', '\u2199', '\u2193', '\u2198'].map((glyph, turn) => {
    const angle = turn * Math.PI / 4
    const points = rightArrow.map(([x, y]) => {
      const dx = x - 500
      const dy = y - 480
      return [Math.round(dx * Math.cos(angle) - dy * Math.sin(angle) + 500), Math.round(dx * Math.sin(angle) + dy * Math.cos(angle) + 480)]
    })
    const outline = [...points, points[0]].map(([x, y], i) => (i ? 'l' : 'm') + ' ' + x + ' ' + y).join(' ')
    const xs = points.map(([x]) => x)
    return [glyph, { ha: 1_000, x_min: Math.min(...xs), x_max: Math.max(...xs), o: outline }]
  }),
)
