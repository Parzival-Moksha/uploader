import type { Object3D } from 'three'
import type { PortalGateVariant } from './portal-gates'

/** Maximum width of a centred, extruded portal sign in metres. */
export const PORTAL_LABEL_WIDTH = 2.45
/** Default base height of an extruded portal sign in metres, clearing lower arches (~3.05..3.7 m). */
export const PORTAL_LABEL_HEIGHT = 4
/** Taller variants whose stone/pediment crowns rise above 4 m (exact mesh maxY + half-line + margin). */
export const PORTAL_LABEL_HEIGHT_BY_VARIANT: Partial<Record<PortalGateVariant, number>> = {
  'hologram-gate': 4.4,  // GreekTempleGate acroterion maxY 4.08 m
  'mirror-pool': 4.5,    // MoonCavernPool cave mouth maxY 4.17 m
  'crystal-cavern': 4.9, // CrystalCavern rock crown maxY 4.60 m
}

export function portalLabelHeight(variant?: PortalGateVariant): number {
  return (variant && PORTAL_LABEL_HEIGHT_BY_VARIANT[variant]) ?? PORTAL_LABEL_HEIGHT
}
type FontMetrics = { resolution: number; glyphs: Record<string, { ha: number }> }
type PortalLine = { text: string; size: number }

// TransformControls changes the wrapper directly during a drag. Cancel enlargement
// per axis so pulling a gate wider doesn't squash the lettering vertically.
export function fitPortalSign(sign: Object3D): void {
  const gate = sign.parent
  if (!gate) return
  gate.updateWorldMatrix(true, false)
  const { x, y, z } = sign.scale.setFromMatrixScale(gate.matrixWorld)
  sign.scale.set(1 / Math.max(1, x), 1 / Math.max(1, y), 1 / Math.max(1, z))
}

// Use the same advances and missing-glyph fallback as Text3D. Reserve room for
// the bevel, then let the renderer check the final outline including overhangs.
export function layoutPortalLabel(label: string, font: FontMetrics): PortalLine[] {
  const width = PORTAL_LABEL_WIDTH - 0.02
  const advance = (char: string) => (font.glyphs[char] ?? font.glyphs['?']).ha / font.resolution
  const measure = (text: string) => Array.from(text).reduce((sum, char) => sum + advance(char), 0)
  const lines: PortalLine[] = []

  for (const [index, section] of label.split(/\s+·\s+/).entries()) {
    // The title can occupy several lines. A credit gets its own, quieter line.
    const limit = width / (index === 0 ? 0.24 : 0.21)
    const rows: string[] = []
    for (const paragraph of section.split(/[\r\n]+/)) {
      let row = ''
      for (const word of paragraph.match(/\S+/g) ?? []) {
        if (row && measure(row + ' ' + word) <= limit) {
          row += ' ' + word
          continue
        }
        if (row) rows.push(row)
        row = ''
        // Split a single overlong name only when it cannot fit on a line by itself.
        let used = 0
        for (const char of word) {
          const step = advance(char)
          if (row && used + step > limit) {
            rows.push(row)
            row = ''
            used = 0
          }
          row += char
          used += step
        }
      }
      if (row) rows.push(row)
    }
    const size = rows.reduce((s, row) => Math.min(s, width / measure(row)), index === 0 ? 0.32 : 0.21)
    for (const text of rows) lines.push({ text, size })
  }
  return lines
}
