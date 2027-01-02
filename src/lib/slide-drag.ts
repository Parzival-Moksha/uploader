// Dragging a slide in the presenter's strip. Every picture is the same width, so the place under the finger is arithmetic.

/** The index a dragged slide lands on when its middle is at `x` in the strip's own (scrolled) pixels. */
export function dropIndex(x: number, step: number, count: number): number {
  if (!(step > 0) || count <= 0) return 0
  return Math.min(count - 1, Math.max(0, Math.floor(x / step)))
}

/** How far slide `index` steps aside (in places: -1, 0, 1) while slide `from` hovers over `to`. */
export function stepAside(index: number, from: number, to: number): -1 | 0 | 1 {
  if (index === from) return 0
  if (from < index && index <= to) return -1
  if (to <= index && index < from) return 1
  return 0
}

/** Pixels to scroll this frame when the pointer is near an edge of the strip. */
export function edgeScroll(x: number, width: number, edge = 48, most = 14): number {
  if (x < edge) return -Math.round(most * Math.min(1, (edge - x) / edge))
  if (x > width - edge) return Math.round(most * Math.min(1, (x - (width - edge)) / edge))
  return 0
}
