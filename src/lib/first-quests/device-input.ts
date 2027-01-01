// ░▒▓ NEWCOMER FIRST STEPS — device detection (phone / trackpad / mouse / unknown) & copy ▓▒░
// Three kinds of player: phone, mouse, trackpad.
// - Phone: touch-first (isProbablyMobileDevice / coarse pointer).
// - Trackpad: detected on macOS laptops or continuous pixel-mode / horizontal two-finger wheel gestures.
// - Mouse: detected on right-button drag or discrete line-mode wheel scroll.
// - Unknown: desktop browser where neither mouse nor trackpad has been observed yet -> show BOTH ways!

import { isProbablyMobileDevice } from '@/lib/mobile-controls'

export type PointerDeviceKind = 'phone' | 'trackpad' | 'mouse' | 'unknown'

let observedKind: PointerDeviceKind | null = null
const listeners = new Set<() => void>()

function emit(): void {
  for (const fn of listeners) fn()
}

export function inferInitialPointerDevice(env?: {
  touch?: boolean
  platform?: string
  userAgent?: string
  maxTouchPoints?: number
}): PointerDeviceKind {
  if (env?.touch) return 'phone'
  if (env === undefined && typeof window !== 'undefined' && isProbablyMobileDevice()) return 'phone'
  const ua = (env?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '')).toLowerCase()
  const plat = (env?.platform ?? (typeof navigator !== 'undefined' ? navigator.platform : '')).toLowerCase()
  if (/iphone|ipad|ipod|android|mobile/.test(ua)) return 'phone'
  // On macOS, many users are on MacBook trackpads, though desktop Macs use mice — stay 'unknown' until a gesture
  // confirms trackpad vs mouse so we show BOTH drag empty ground and right-drag when uncertain.
  void plat
  return 'unknown'
}

/** Classify a wheel event as trackpad vs mouse wheel (standard heuristic: smooth pixel deltas / 2-axis scroll). */
export function classifyWheelDevice(event: {
  deltaMode: number
  deltaX: number
  deltaY: number
  ctrlKey?: boolean
}): 'trackpad' | 'mouse' | null {
  if (event.deltaMode === 1 || event.deltaMode === 2) return 'mouse' // DOM_DELTA_LINE / PAGE -> discrete wheel
  if (event.ctrlKey) return 'trackpad' // pinch-zoom on trackpad
  if (Math.abs(event.deltaX) > 0 && Math.abs(event.deltaX) < 60) return 'trackpad'
  const absY = Math.abs(event.deltaY)
  if (absY > 0 && absY < 48 && !Number.isInteger(absY / 100)) return 'trackpad'
  if (absY >= 100 && absY % 50 === 0) return 'mouse'
  return null
}

export function getPointerDeviceKind(): PointerDeviceKind {
  if (observedKind) return observedKind
  return inferInitialPointerDevice()
}

export function notePointerDeviceKind(kind: PointerDeviceKind): void {
  if (kind === 'unknown' || observedKind === kind) return
  if (observedKind === 'phone') return
  observedKind = kind
  emit()
}

export function subscribePointerDeviceKind(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Install lightweight window listeners to refine 'unknown' desktop into 'trackpad' or 'mouse'. */
export function installPointerDeviceObserver(): () => void {
  if (typeof window === 'undefined') return () => {}
  if (inferInitialPointerDevice() === 'phone') {
    notePointerDeviceKind('phone')
    return () => {}
  }
  const onWheel = (event: WheelEvent) => {
    const kind = classifyWheelDevice(event)
    if (kind) notePointerDeviceKind(kind)
  }
  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch') notePointerDeviceKind('phone')
    else if (event.pointerType === 'mouse' && event.button === 2) notePointerDeviceKind('mouse')
  }
  window.addEventListener('wheel', onWheel, { passive: true, capture: true })
  window.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true })
  return () => {
    window.removeEventListener('wheel', onWheel, true)
    window.removeEventListener('pointerdown', onPointerDown, true)
  }
}

export function resetPointerDeviceForTests(): void {
  observedKind = null
}

export interface MissionKeyLabels {
  forward: string
  left: string
  back: string
  right: string
  run: string | null
  jump: string | null
  use: string | null
}

/** Device-tailored, key-accurate hint text for each of the 5 newcomer mission boxes. */
export function missionHintText(
  id: 'move' | 'look' | 'dash' | 'jump' | 'talk-anorak',
  device: PointerDeviceKind,
  keys: MissionKeyLabels,
): string {
  const isPhone = device === 'phone'
  if (id === 'move') {
    if (isPhone) return 'Use the bottom-left stick'
    const combo = `${keys.forward}${keys.left}${keys.back}${keys.right}`
    return `Press ${combo} to walk`
  }
  if (id === 'look') {
    if (isPhone) return 'Drag the screen to look'
    if (device === 'trackpad') return 'Drag empty ground to look'
    if (device === 'mouse') return 'Right-drag or drag ground'
    // Unknown desktop: show both mouse and trackpad ways clearly.
    return 'Drag ground or right-drag'
  }
  if (id === 'dash') {
    if (isPhone) return 'Hold Run while walking'
    return keys.run ? `Hold ${keys.run} while moving` : 'Set a Run key in Controls'
  }
  if (id === 'jump') {
    if (isPhone) return 'Tap Jump on the right'
    return keys.jump ? `Press ${keys.jump} to jump` : 'Set a Jump key in Controls'
  }
  if (isPhone) return 'Walk near Anorak & tap Talk'
  return keys.use ? `Walk close & press ${keys.use}` : 'Walk close & click Anorak'
}
