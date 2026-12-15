// Where the main menu's Feedback and Invite sheets sit (Hipster, 14 Dec, from the owner's phone playtest). On a desktop they stay centred in the menu's
// band; on a phone they take 80% of the width, hang from the top so Send, Back and the answer stay in view, never use more than about half the
// screen (the visible part above the keyboard when it is up), and the body scrolls inside the frame if it must. Plain maths.

import type { MenuRect } from './menu-layout'

export interface SheetFrame { left: number; top: number; width: number; maxHeight: number }

export interface SheetFrameInput {
  viewW: number
  viewH: number
  region: MenuRect
  /** A phone: narrow, or short on a touch screen. */
  compact: boolean
  /** A phone held sideways. */
  short: boolean
  keyboardOpen: boolean
  /** The height of the visible rectangle (visualViewport.height) when the keyboard is up. */
  visibleHeight: number
  /** Where that rectangle starts (visualViewport.offsetTop): iOS pans the page, so it may start below y 0. */
  offsetTop?: number
  /** A sheet that is only buttons and words (Invite): on a phone it may use the whole height, not half of it. */
  full?: boolean
}

export function sheetFrame(input: SheetFrameInput): SheetFrame {
  const { viewW, viewH, region, compact, short, keyboardOpen, visibleHeight, full } = input
  const offsetTop = keyboardOpen ? Math.max(0, input.offsetTop ?? 0) : 0
  if (!compact) {
    const width = Math.min(440, region.w)
    return { left: region.x + (region.w - width) / 2, top: region.y, width, maxHeight: region.h }
  }
  const width = Math.max(240, Math.min(440, Math.round(viewW * 0.8), viewW - 16))
  const inset = short ? 8 : 12
  const top = inset + offsetTop
  const maxHeight = keyboardOpen
    ? Math.max(0, visibleHeight - inset - 8) // the whole visible rectangle, never below it; the body scrolls
    : short
      ? Math.max(160, viewH - inset - 8)
      : full
        ? viewH - inset - 12
        : Math.min(viewH - inset - 12, Math.max(Math.round(viewH * 0.5), 360))
  return { left: Math.round((viewW - width) / 2), top, width, maxHeight }
}
