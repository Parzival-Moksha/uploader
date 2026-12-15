// three-stdlib binds move and up on the document without testing the pointer id.
// Route just this control's listeners, leaving other fingers free to use the HUD.
export interface TouchGizmo {
  domElement: HTMLElement
  dragging: boolean
  onPointerDown: (event: PointerEvent) => void
  onPointerMove: (event: PointerEvent) => void
  onPointerUp: (event: PointerEvent) => void
  onPointerHover: (event: PointerEvent) => void
}

export function bindTouchGizmo(control: TouchGizmo): () => void {
  const surface = control.domElement
  const doc = surface.ownerDocument
  let owner: number | null = null
  const down = (event: PointerEvent) => {
    if (owner !== null || event.button !== 0) return
    control.onPointerDown(event)
    // The native handler adds its unfiltered listener even when no axis was hit.
    doc.removeEventListener('pointermove', control.onPointerMove)
    if (control.dragging) owner = event.pointerId
  }
  const move = (event: PointerEvent) => {
    if (owner === event.pointerId) control.onPointerMove(event)
  }
  const end = (event: PointerEvent) => {
    if (owner !== event.pointerId) return
    owner = null
    // TransformControls only releases on button 0. Cancellation/lost capture use -1.
    control.onPointerUp(event.button === 0 ? event : new PointerEvent('pointerup', { button: 0, pointerId: event.pointerId }))
  }
  surface.removeEventListener('pointerdown', control.onPointerDown)
  doc.removeEventListener('pointerup', control.onPointerUp)
  surface.addEventListener('pointerdown', down)
  doc.addEventListener('pointermove', move, true)
  doc.addEventListener('pointerup', end, true)
  doc.addEventListener('pointercancel', end, true)
  surface.addEventListener('lostpointercapture', end)
  return () => {
    if (owner !== null) end(new PointerEvent('pointerup', { button: 0, pointerId: owner }))
    surface.removeEventListener('pointerdown', down)
    surface.removeEventListener('pointermove', control.onPointerHover)
    doc.removeEventListener('pointermove', move, true)
    doc.removeEventListener('pointerup', end, true)
    doc.removeEventListener('pointercancel', end, true)
    surface.removeEventListener('lostpointercapture', end)
  }
}
