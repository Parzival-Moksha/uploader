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

/** The map's viewport rectangle. The Three plane and the pointer use the same fit. */
export function mapScreenRect(width: number, height: number) {
  const scale = Math.min(width * 0.88 / MAP_SIZE.width, height * 0.86 / MAP_SIZE.height)
  const w = MAP_SIZE.width * scale
  const h = MAP_SIZE.height * scale
  return { left: (width - w) / 2, top: (height - h) / 2, width: w, height: h }
}

export function mapHitOnScreen(hits: readonly MapHit[], width: number, height: number, x: number, y: number): string | null {
  const rect = mapScreenRect(width, height)
  const u = (x - rect.left) / rect.width
  const v = (y - rect.top) / rect.height
  if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return null
  return mapHitAt(hits, u * MAP_SIZE.width, v * MAP_SIZE.height)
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
