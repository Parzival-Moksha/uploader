import type { VrAgentPanelRect } from './vr-agent-panel-draw'

/** Same pixels as the last panel render. Y increases down the canvas. */
export interface ThreadBounds {
  thread: VrAgentPanelRect | null
  track: VrAgentPanelRect | null
  thumb: VrAgentPanelRect | null
  maxScroll: number
}

export interface ThreadDrag {
  kind: 'body' | 'thumb'
  lastY: number
  moved: boolean
}

function inside(rect: VrAgentPanelRect | null, x: number, y: number) {
  return rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h
}

export function startThreadDrag(bounds: ThreadBounds, x: number, y: number): ThreadDrag | null {
  const { thread, track, thumb, maxScroll } = bounds
  if (maxScroll <= 0) return null
  if (thumb && track && track.h > thumb.h && thumb.h > 0 && inside(thumb, x, y)) {
    return { kind: 'thumb', lastY: y, moved: false }
  }
  return inside(thread, x, y) ? { kind: 'body', lastY: y, moved: false } : null
}

/** The offset counts up from the newest message. A pull down moves the page down,
 * but a thumb pulled down takes you to the bottom. Keep the point originally grabbed. */
export function moveThreadDrag(drag: ThreadDrag, bounds: ThreadBounds, scroll: number, y: number) {
  if (!Number.isFinite(y)) return scroll
  const dy = y - drag.lastY
  // About 8 mm on the 2.2 m panel. Once engaged, even a one-pixel reversal follows the hand.
  if (dy === 0 || (!drag.moved && Math.abs(dy) < 8)) return scroll
  drag.moved = true
  drag.lastY = y
  const { track, thumb, maxScroll } = bounds
  if (drag.kind === 'body') return Math.max(0, Math.min(maxScroll, scroll + dy))
  if (!track || !thumb || track.h <= thumb.h) return scroll
  // A history page can move and resize the thumb under a stationary hand. Start each
  // delta at the reading offset the renderer anchored, with the current track's scale.
  return Math.max(0, Math.min(maxScroll, scroll - dy * maxScroll / (track.h - thumb.h)))
}
