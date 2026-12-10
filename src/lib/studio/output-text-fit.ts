// ░▒▓ AN OUTPUT PANEL'S TEXT SIZE — Merge Kid's hold on 609d3744 (9 Dec): fitting the panel's type to its newline count
// is not enough, because a long chapter line wraps into a second row and the rows then run off the face. This sizes the
// type to the wrapped rows, estimated from the line lengths: Inter Bold averages about 0.5 em a character on chapter text
// (0.474 to 0.55 measured from the font file), so 0.55 em with an 8% word-break margin errs large. The panel still measures
// the laid-out block when the font has loaded and shrinks once if the estimate was short, and clips at the face. ▓▒░

/** Average character width in em, on the generous side (Inter Bold, 700). */
export const OUTPUT_CHAR_EM = 0.55
/** A wrapped row loses room at the word break: a row holds this share of maxWidth on average. */
const ROW_FILL = 0.92
export const OUTPUT_LINE_HEIGHT = 1.3
export const OUTPUT_FONT_MAX = 0.075
export const OUTPUT_FONT_MIN = 0.02

/** Rows the lines take at this font size, each wrapped at maxWidth. */
export function wrappedRows(lines: readonly string[], fontSize: number, maxWidth: number): number {
  const perRow = (maxWidth * ROW_FILL) / (OUTPUT_CHAR_EM * fontSize)
  return lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perRow)), 0)
}

/** The largest font (at most OUTPUT_FONT_MAX, never under OUTPUT_FONT_MIN) whose wrapped rows fit `height`. */
export function fitOutputFont(lines: readonly string[], maxWidth: number, height: number): number {
  let font = OUTPUT_FONT_MAX
  // At least six rows' worth, as before: two short lines do not set at poster size.
  const fits = (f: number) => Math.max(6, wrappedRows(lines, f, maxWidth)) * OUTPUT_LINE_HEIGHT * f <= height
  while (font > OUTPUT_FONT_MIN && !fits(font)) font *= 0.96
  return Math.max(OUTPUT_FONT_MIN, font)
}
