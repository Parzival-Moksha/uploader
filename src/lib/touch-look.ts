const LOOK_MULTIPLIER = 2.1
const LOOK_DEADZONE_PX = 4
const PINCH_ZOOM_SENSITIVITY = 0.0028

type Point = { x: number; y: number }
type LookPointer = { id: number; start: Point; last: Point; dragged: boolean; downAt: number }
type ClickOrigin = MouseEvent & { pointerType?: string; sourceCapabilities?: { firesTouchEvents: boolean } | null }

export function isTouchInput(event: ClickOrigin): boolean {
  if (event.pointerType) return event.pointerType === 'touch' || event.pointerType === 'pen'
  return event.sourceCapabilities?.firesTouchEvents === true
}

/** Let a person's card claim the tap before selecting anything in the world. */
export function selectAtTouchPoint(point: Point, allowWorldSelection: boolean): void {
  const detail = { clientX: point.x, clientY: point.y }
  const unclaimed = window.dispatchEvent(new CustomEvent('oasis:person-tap', { detail, cancelable: true }))
  if (unclaimed && allowWorldSelection) window.dispatchEvent(new CustomEvent('oasis:select-at-crosshair', { detail }))
}

function pinchDistance(touches: Map<number, Point>): number | null {
  if (touches.size < 2) return null
  const [a, b] = touches.values()
  return Math.hypot(a.x - b.x, a.y - b.y)
}

interface TouchLook {
  canLook: () => boolean
  onStart: () => void
  onActive: (active: boolean) => void
  onTurn: (dx: number, dy: number, timeStamp: number) => void
  onZoom: (delta: number) => void
  onTap: (point: Point, heldMs: number) => void
}

/** Route touch from the world canvas. The gizmo on the canvas gets the first press before it bubbles here. */
export function bindTouchLook(canvas: HTMLCanvasElement, look: TouchLook): () => void {
  const surface = canvas.parentElement
  if (!surface) return () => {}

  const touches = new Map<number, Point>()
  const captures = new Set<number>()
  let pointer: LookPointer | null = null
  let pinch: number | null = null
  let gizmoPointerId: number | null = null
  let touchClick = false

  function capture(id: number) {
    try {
      canvas.setPointerCapture(id)
      captures.add(id)
    } catch { /* The pointer has already ended. */ }
  }

  function begin(event: PointerEvent) {
    event.stopPropagation()
    if (canvas.dataset.transforming) {
      gizmoPointerId = event.pointerId
      capture(event.pointerId)
      return
    }
    if (!look.canLook()) return
    event.preventDefault()
    capture(event.pointerId)
    const point = { x: event.clientX, y: event.clientY }
    if (event.pointerType === 'touch') {
      touches.set(event.pointerId, point)
      pinch = pinchDistance(touches)
      if (pinch !== null) {
        pointer = null
        look.onActive(false)
        return
      }
    }
    if (pointer) return
    look.onStart()
    pointer = { id: event.pointerId, start: point, last: point, dragged: false, downAt: event.timeStamp }
    look.onActive(true)
  }

  const captureDown = (event: PointerEvent) => {
    if (event.target !== canvas) return
    touchClick = isTouchInput(event)
    if (!touchClick) return
    if (gizmoPointerId !== null) event.stopPropagation()
    // A second camera finger pinches even if it lands on a transform handle.
    else if (touches.size > 0) begin(event)
  }
  const down = (event: PointerEvent) => {
    if (event.target === canvas && isTouchInput(event)) begin(event)
  }
  const move = (event: PointerEvent) => {
    if (event.target !== canvas || !isTouchInput(event)) return
    event.stopPropagation()
    const point = { x: event.clientX, y: event.clientY }
    if (touches.has(event.pointerId)) {
      touches.set(event.pointerId, point)
      if (pinch !== null) {
        event.preventDefault()
        const next = pinchDistance(touches)
        if (next !== null) {
          look.onZoom((pinch - next) * PINCH_ZOOM_SENSITIVITY)
          pinch = next
        }
        return
      }
    }
    if (!pointer || pointer.id !== event.pointerId) return
    event.preventDefault()
    if (!look.canLook()) {
      pointer = null
      look.onActive(false)
      return
    }
    pointer.dragged ||= Math.hypot(point.x - pointer.start.x, point.y - pointer.start.y) > LOOK_DEADZONE_PX
    if (pointer.dragged) {
      look.onTurn((point.x - pointer.last.x) * LOOK_MULTIPLIER, (point.y - pointer.last.y) * LOOK_MULTIPLIER, event.timeStamp)
      pointer.last = point
    }
  }
  const end = (event: PointerEvent) => {
    if (event.target !== canvas || (!isTouchInput(event) && !captures.has(event.pointerId))) return
    event.stopPropagation()
    captures.delete(event.pointerId)
    if (gizmoPointerId === event.pointerId) {
      gizmoPointerId = null
      return
    }
    const wasTracked = touches.delete(event.pointerId)
    if (touches.size < 2) pinch = null
    const active = pointer?.id === event.pointerId ? pointer : null
    if (!active && !wasTracked) return
    event.preventDefault()
    if (!active) return
    pointer = null
    look.onActive(false)
    if (event.type !== 'pointerup' || active.dragged || !look.canLook()) return
    if (Math.hypot(event.clientX - active.start.x, event.clientY - active.start.y) > LOOK_DEADZONE_PX) return
    look.onTap({ x: event.clientX, y: event.clientY }, event.timeStamp - active.downAt)
  }
  const click = (event: ClickOrigin) => {
    if (event.target !== canvas) return
    const compatibilityClick = !event.pointerType && event.isTrusted && event.detail > 0 && touchClick
    touchClick = false
    if (!isTouchInput(event) && !compatibilityClick) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  const reset = () => {
    pointer = null
    pinch = null
    gizmoPointerId = null
    touches.clear()
    for (const id of captures) {
      try { canvas.releasePointerCapture(id) } catch { /* Already released. */ }
    }
    captures.clear()
    touchClick = false
    look.onActive(false)
  }
  surface.addEventListener('pointerdown', captureDown, true)
  surface.addEventListener('pointerdown', down)
  surface.addEventListener('pointermove', move)
  surface.addEventListener('pointerup', end)
  surface.addEventListener('pointercancel', end)
  surface.addEventListener('lostpointercapture', end)
  surface.addEventListener('click', click, true)
  const win = canvas.ownerDocument.defaultView
  win?.addEventListener('blur', reset)
  return () => {
    surface.removeEventListener('pointerdown', captureDown, true)
    surface.removeEventListener('pointerdown', down)
    surface.removeEventListener('pointermove', move)
    surface.removeEventListener('pointerup', end)
    surface.removeEventListener('pointercancel', end)
    surface.removeEventListener('lostpointercapture', end)
    surface.removeEventListener('click', click, true)
    win?.removeEventListener('blur', reset)
    reset()
  }
}
