import { matchesControl } from '../controls/keybindings'
import { MAP_SIZE, mapHitAt, type MapHit } from './map-draw'

interface MapKeyInput {
  code: string
  open: boolean
  repeat?: boolean
  modified?: boolean
  typing?: boolean
  defaultPrevented?: boolean
}

export function mapKeyAction(key: MapKeyInput): 'open' | 'close' | null {
  if (key.repeat || key.modified || key.typing || key.defaultPrevented) return null
  if (matchesControl(key.code, 'map')) return key.open ? 'close' : 'open'
  return key.open && (key.code === 'Escape' || matchesControl(key.code, 'use')) ? 'close' : null
}

/** Minimum accessible tap target size on touch screens (CSS pixels). */
export const MAP_MIN_TAP_PX = 44

export interface MapSafeInsets {
  top?: number
  bottom?: number
  left?: number
  right?: number
}

export interface MapScreenOptions {
  /** Touch phone layout (upright tall or sideways full-height). Desktop/omitted stays 4:3 unchanged. */
  touch?: boolean
  /** Device safe-area insets (notch, Dynamic Island, home bar) in CSS pixels. */
  safeInsets?: MapSafeInsets
}

/** Read current CSS safe-area insets published on `:root` (`--oasis-sat/sab/sal/sar`). */
export function readMapSafeInsets(): Required<MapSafeInsets> {
  if (typeof document === 'undefined' || !document.documentElement || typeof getComputedStyle !== 'function') {
    return { top: 0, bottom: 0, left: 0, right: 0 }
  }
  const cs = getComputedStyle(document.documentElement)
  const px = (prop: string) => Math.max(0, Math.round(parseFloat(cs.getPropertyValue(prop)) || 0))
  return {
    top: px('--oasis-sat'),
    bottom: px('--oasis-sab'),
    left: px('--oasis-sal'),
    right: px('--oasis-sar'),
  }
}

/** Classifies a touch phone viewport into upright or sideways map layout; desktop and tablets return null. */
export function phoneMapMode(width: number, height: number, touch?: boolean): 'upright' | 'sideways' | null {
  if (!touch) return null
  if (width <= 700 && height > width) return 'upright'
  if (width > height && height <= 480) return 'sideways'
  return null
}

/** The map's viewport rectangle. The Three plane and the pointer use the same fit. */
export function mapScreenRect(width: number, height: number, opts?: MapScreenOptions) {
  const mode = phoneMapMode(width, height, opts?.touch)
  if (mode) {
    const safeTop = Math.max(0, Math.round(opts?.safeInsets?.top ?? 0))
    const safeBottom = Math.max(0, Math.round(opts?.safeInsets?.bottom ?? 0))
    const safeLeft = Math.max(0, Math.round(opts?.safeInsets?.left ?? 0))
    const safeRight = Math.max(0, Math.round(opts?.safeInsets?.right ?? 0))
    const freeW = Math.max(220, width - safeLeft - safeRight)
    const freeH = Math.max(200, height - safeTop - safeBottom)
    if (mode === 'upright') {
      const padX = 10
      const w = Math.max(200, freeW - padX * 2)
      const h = Math.max(200, Math.min(freeH - 20, Math.round(freeH * 0.75)))
      return {
        left: safeLeft + Math.round((freeW - w) / 2),
        top: safeTop + Math.round((freeH - h) / 2),
        width: w,
        height: h,
      }
    }
    // Sideways phone: fill available height (leaving a crisp 10 px margin inside safe areas) and generous width.
    const padY = 10
    const padX = 12
    const h = Math.max(180, freeH - padY * 2)
    const w = Math.max(240, Math.min(freeW - padX * 2, Math.round(h * 2.15)))
    return {
      left: safeLeft + Math.round((freeW - w) / 2),
      top: safeTop + Math.round((freeH - h) / 2),
      width: w,
      height: h,
    }
  }
  const widthShare = width <= 700 ? 0.94 : 0.88
  const scale = Math.min(width * widthShare / MAP_SIZE.width, height * 0.86 / MAP_SIZE.height)
  const w = MAP_SIZE.width * scale
  const h = MAP_SIZE.height * scale
  return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h }
}

/**
 * Backing canvas pixel dimensions matching `mapScreenRect`'s exact aspect ratio so the drawn map,
 * markers, and text keep true 1:1 proportions (zero stretching). Desktop stays 1600x1200 unchanged.
 */
export function mapCanvasSize(width: number, height: number, opts?: MapScreenOptions): { width: number; height: number } {
  if (!phoneMapMode(width, height, opts?.touch)) {
    return { width: MAP_SIZE.width, height: MAP_SIZE.height }
  }
  const rect = mapScreenRect(width, height, opts)
  const longSide = MAP_SIZE.width
  const s = longSide / Math.max(1, rect.width, rect.height)
  return {
    width: Math.max(320, Math.round(rect.width * s)),
    height: Math.max(320, Math.round(rect.height * s)),
  }
}

/** True when a viewport point falls inside the drawn map rectangle. */
export function isPointInMapRect(width: number, height: number, x: number, y: number, opts?: MapScreenOptions): boolean {
  const rect = mapScreenRect(width, height, opts)
  return x >= rect.left && x <= rect.left + rect.width && y >= rect.top && y <= rect.top + rect.height
}

/** Convert a CSS pixel minimum tap target into the equivalent canvas pixels at the current viewport size. */
export function mapMinTapCanvasPx(width: number, height: number, minTargetPx = MAP_MIN_TAP_PX, opts?: MapScreenOptions): number {
  const rect = mapScreenRect(width, height, opts)
  const canvas = mapCanvasSize(width, height, opts)
  if (!(rect.width > 0)) return 0
  return (minTargetPx * canvas.width) / rect.width
}

/**
 * Pick the interactive marker at viewport coordinates (x, y).
 * Enforces a minimum screen-space hit target of `minTargetPx` (default 44 CSS px) and breaks ties
 * by nearest center so close markers remain individually tappable.
 */
export function mapHitOnScreen(
  hits: readonly MapHit[],
  width: number,
  height: number,
  x: number,
  y: number,
  minTargetPx = MAP_MIN_TAP_PX,
  opts?: MapScreenOptions,
): string | null {
  const rect = mapScreenRect(width, height, opts)
  const canvas = mapCanvasSize(width, height, opts)
  if (!(x >= rect.left && x < rect.left + rect.width && y >= rect.top && y < rect.top + rect.height)) return null
  if (!(minTargetPx > 0)) {
    const u = (x - rect.left) / rect.width
    const v = (y - rect.top) / rect.height
    return mapHitAt(hits, u * canvas.width, v * canvas.height)
  }
  const scaleX = rect.width / canvas.width
  const scaleY = rect.height / canvas.height
  const minHalf = minTargetPx / 2
  let bestId: string | null = null
  let bestDistSq = Infinity
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i]
    const cx = rect.left + (hit.x + hit.w / 2) * scaleX
    const cy = rect.top + (hit.y + hit.h / 2) * scaleY
    const hw = Math.max((hit.w * scaleX) / 2, minHalf)
    const hh = Math.max((hit.h * scaleY) / 2, minHalf)
    if (x < cx - hw || x > cx + hw || y < cy - hh || y > cy + hh) continue
    const distSq = (x - cx) * (x - cx) + (y - cy) * (y - cy)
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      bestId = hit.id
    }
  }
  return bestId
}

export interface MapDestination {
  x: number
  z: number
  stopWithin: number
}

export interface MapWalkProgress {
  nearest: number
  lastProgressAt: number
  deadline: number
}

export function mapWalkProgress(progress: MapWalkProgress, destination: MapDestination, x: number, z: number, now: number): 'walking' | 'arrived' | 'blocked' {
  const distance = Math.hypot(x - destination.x, z - destination.z)
  if (distance <= destination.stopWithin) return 'arrived'
  if (distance < progress.nearest - 0.08) {
    progress.nearest = distance
    progress.lastProgressAt = now
  }
  return now >= progress.deadline || now - progress.lastProgressAt >= 1800 ? 'blocked' : 'walking'
}
