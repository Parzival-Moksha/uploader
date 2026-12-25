import { useCallback, useLayoutEffect, useState } from 'react'
import { bindTouchGizmo, type TouchGizmo } from '../../touch-gizmo'
import type { MenuStyleId } from '../../ui-kit/menu-look'
import { applyGizmoSkin, type SkinnableGizmo } from './apply'

type Gizmo = SkinnableGizmo & TouchGizmo & { connect: (element: HTMLElement) => void; dispose: () => void }

/**
 * Looks after the gizmo of a selected thing: its look, its graphics memory and its touch. Give what comes back the
 * controls from drei's ref. The order of the three effects matters: React sets up and cleans up in the order written.
 */
export function useGizmo(style: MenuStyleId, touchSurface: HTMLElement | null): (controls: Gizmo | null) => void {
  const [gizmo, setGizmo] = useState<Gizmo | null>(null)
  // Our shapes are shared, so they come off before the gizmo is disposed.
  useLayoutEffect(() => {
    if (gizmo) return applyGizmoSkin(gizmo, style)
  }, [gizmo, style])
  // drei never disposes its controls: each selection left about 20 shapes behind in graphics memory. Suspense hides and
  // shows again the same controls, and dispose takes their listeners off, so they are connected each time. (Connecting
  // twice adds nothing.)
  useLayoutEffect(() => {
    if (!gizmo) return
    gizmo.connect(gizmo.domElement)
    return () => {
      // Gone in the middle of a drag (Escape, Delete, an agent took the thing away): the release would no longer be
      // heard, and the camera and the undo step wait for the end of the drag.
      gizmo.dragging = false
      gizmo.dispose()
    }
  }, [gizmo])
  // After connect: on a phone this takes the library's own listeners off again and routes the one finger itself.
  useLayoutEffect(() => {
    if (gizmo && touchSurface === gizmo.domElement && touchSurface.hasAttribute('data-look-surface')) return bindTouchGizmo(gizmo)
  }, [gizmo, touchSurface])
  return useCallback((controls: Gizmo | null) => setGizmo(controls), [])
}
