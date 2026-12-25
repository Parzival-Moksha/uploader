'use client'

import { useEffect, useRef, useState } from 'react'
import { addAfterEffect, useThree } from '@react-three/fiber'
import { collabRoomInView, isCollabGuest, isCollabSite, useCollabSession } from '@/lib/collab/collab-session'
import { captureOnlineWorldId, captureWorldId, cropPreview, MAX_PREVIEW_LENGTH, onlineWorldPreviewKey, previewHasDetail, worldPreviewKey, worldPreviews } from '@/lib/forge/world-preview'
import { getViewerUserIdClient, VIEWER_FALLBACK } from '@/lib/viewer-identity-client'
import { VIEWER_IDENTITY_EVENT } from '@/lib/viewer-identity-bootstrap'
import { isWorldTravelActive } from '@/lib/world-travel-exit'
import { useOasisStore } from '@/store/oasisStore'

function postcard(source: HTMLCanvasElement): string | null {
  if (source.width < 32 || source.height < 18) return null
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 144
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(source, ...cropPreview(source.width, source.height), 0, 0, canvas.width, canvas.height)
  if (!previewHasDetail(ctx.getImageData(0, 0, canvas.width, canvas.height).data)) return null
  const image = canvas.toDataURL('image/jpeg', 0.76)
  return image.length < MAX_PREVIEW_LENGTH ? image : canvas.toDataURL('image/jpeg', 0.44)
}

/** A single small copy of a settled canvas frame. No second render, camera
 * movement, preserved WebGL buffer, DOM screenshot, upload or world save. */
export function WorldPreviewCapture({ hosted }: { hosted: boolean }) {
  const gl = useThree(s => s.gl)
  const localWorldId = useOasisStore(captureWorldId)
  const onlineWorldId = useCollabSession(captureOnlineWorldId)
  const room = useCollabSession(s => !!s.role || ('restoringLocal' in s && !!s.restoringLocal)
    || ('missionsVisible' in s && !!s.missionsVisible))
  const focused = useOasisStore(s => Boolean(s.agentEngine.focusedAgentId))
  const captured = useRef<string>()
  const [viewer, setViewer] = useState(getViewerUserIdClient)
  useEffect(() => {
    const sync = () => setViewer(getViewerUserIdClient())
    window.addEventListener(VIEWER_IDENTITY_EVENT, sync)
    sync()
    return () => window.removeEventListener(VIEWER_IDENTITY_EVENT, sync)
  }, [])

  const targetOnline = !hosted ? onlineWorldId : null
  const targetKey = targetOnline
    ? onlineWorldPreviewKey(viewer, targetOnline)
    : (!room && localWorldId ? worldPreviewKey(hosted, viewer, localWorldId) : null)

  useEffect(() => {
    captured.current = undefined
  }, [targetKey, viewer, hosted])

  useEffect(() => {
    if (!targetKey || focused || isCollabSite() || isCollabGuest() || (hosted && viewer === VIEWER_FALLBACK)) return
    if (captured.current === targetKey) return
    let stop: (() => void) | undefined
    let attempts = 0

    function arm() {
      const frame = gl.info.render.frame
      // R3F's after-effects are global. Wait for this renderer, including
      // when the frame cap is driving it or the tab has been resting.
      stop = addAfterEffect(() => {
        if (gl.info.render.frame === frame || document.hidden) return
        stop?.()
        const state = useOasisStore.getState()
        const session = useCollabSession.getState()
        if (getViewerUserIdClient() !== viewer || isCollabSite() || isCollabGuest() || gl.xr.isPresenting) return
        if (targetOnline) {
          if (hosted || captureOnlineWorldId(session) !== targetOnline) return
        } else {
          if (captureWorldId(state) !== localWorldId || session.role || collabRoomInView()) return
        }
        if (!isWorldTravelActive() && !state.agentEngine.focusedAgentId) {
          try {
            const image = postcard(gl.domElement)
            if (image) {
              worldPreviews.set(targetKey!, image)
              captured.current = targetKey!
              return
            }
          } catch { return } // A protected canvas must stay protected.
        }
        if (++attempts < 5) timer = window.setTimeout(arm, 1200)
      })
    }
    let timer = window.setTimeout(arm, 2400)
    return () => { window.clearTimeout(timer); stop?.() }
  }, [gl, hosted, localWorldId, targetOnline, targetKey, focused, viewer])
  return null
}
