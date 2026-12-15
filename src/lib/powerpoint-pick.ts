// What a pick on /powerpoint does to the maker (Architect, 14 Dec 2026). Pure, so the sequence "build A, pick a .pptx, pick B"
// is pinned by a test: a pick that is turned away changes nothing (album, finished link, retry), and photos picked after a
// finished build start a fresh album instead of joining the built one.

export const MAX_SLIDES = 40
export const MAX_PDF_BYTES = 80 * 1024 * 1024
export const MAX_PHOTO_BYTES = 40 * 1024 * 1024
const PHOTO_TYPES = /\.(png|jpe?g|webp)$/i

export interface PickedFile { name: string; type: string; size: number }

export type PickPlan<T extends PickedFile> =
  | { kind: 'clear' }
  | { kind: 'pdf'; file: T }
  | { kind: 'turned-away'; message: string }
  | { kind: 'photos'; fresh: boolean; add: T[]; skipped: number }

const LEFT_OUT = `only .png, .jpg, .webp under 40 MB, up to ${MAX_SLIDES} slides`

export function planPick<T extends PickedFile>(picked: ReadonlyArray<T>, state: { finished: boolean; albumSize: number }): PickPlan<T> {
  if (picked.length === 0) return { kind: 'clear' }
  const pdf = picked.find(next => /\.pdf$/i.test(next.name) || next.type === 'application/pdf')
  if (pdf) {
    if (pdf.size > MAX_PDF_BYTES) return { kind: 'turned-away', message: 'That PDF is over 80 MB. Export a smaller one.' }
    return { kind: 'pdf', file: pdf }
  }
  const images = picked.filter(next => PHOTO_TYPES.test(next.name) || /^image\/(png|jpeg|webp)$/.test(next.type))
  if (images.length === 0) {
    if (picked.some(next => /\.(pptx?|key|odp)$/i.test(next.name))) return { kind: 'turned-away', message: 'Have a .pptx or Google Slides? File \u2192 Export as PDF and drop it here.' }
    return { kind: 'turned-away', message: 'Choose a PDF of your slides, or photos (.png, .jpg, .webp).' }
  }
  const fresh = state.finished
  const room = Math.max(0, MAX_SLIDES - (fresh ? 0 : state.albumSize))
  const add = images.filter(next => next.size <= MAX_PHOTO_BYTES).slice(0, room)
  if (add.length === 0) return { kind: 'turned-away', message: `Those photos were left out (${LEFT_OUT}).` }
  return { kind: 'photos', fresh, add, skipped: picked.length - add.length }
}

export function leftOutMessage(skipped: number): string {
  return `${skipped} file${skipped === 1 ? ' was' : 's were'} left out (${LEFT_OUT}).`
}
