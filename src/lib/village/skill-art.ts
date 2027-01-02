// Every skill's own painted picture: one sheet of square cells, in the order of skill-art.json.
// scripts/build-skill-art.mjs writes both. A skill without a cell (one of your own) keeps its line icon or its number.

import sheet from './skill-art.json'

export const SKILL_ART_URL: string = sheet.url
const CELL: number = sheet.cell
const COLS: number = sheet.cols
/** Starter skills that are the same thing as a skill of the full tree under another id. */
const SAME: Record<string, string> = {
  imagegen: 'draw', soundfx: 'sfx', diarization: 'whospeaks', thumbnails: 'thumbs', videogen: 'films', prompt: 'vidprompt',
}
const at = new Map(sheet.ids.map((id, index) => [id, index]))

/** Where a skill's picture is on the sheet, in sheet pixels. */
export function skillArtCell(id: string): { x: number; y: number; size: number } | null {
  const index = at.get(id) ?? at.get(SAME[id])
  return index === undefined ? null : { x: (index % COLS) * CELL, y: Math.floor(index / COLS) * CELL, size: CELL }
}

/** The same cell as a CSS background for an element of any size. */
export function skillArtStyle(id: string): { backgroundImage: string; backgroundSize: string; backgroundPosition: string } | null {
  const cell = skillArtCell(id)
  if (!cell) return null
  const rows = Math.ceil(sheet.ids.length / COLS)
  const share = (value: number, count: number) => (count > 1 ? (value / CELL / (count - 1)) * 100 : 0)
  return {
    backgroundImage: `url(${SKILL_ART_URL})`,
    backgroundSize: `${COLS * 100}% ${rows * 100}%`,
    backgroundPosition: `${share(cell.x, COLS)}% ${share(cell.y, rows)}%`,
  }
}

let loading: Promise<HTMLImageElement | null> | null = null

/** The sheet, loaded once for the page. Null when it cannot be had: the map keeps its line icons, and the next map asks again. */
export function loadSkillArt(): Promise<HTMLImageElement | null> {
  return loading ??= new Promise(resolve => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => { loading = null; resolve(null) }
    image.src = SKILL_ART_URL
  })
}
