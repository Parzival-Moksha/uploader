'use client'

import { useEffect, useRef, useState } from 'react'
import { addAfterEffect, useThree } from '@react-three/fiber'
import { collabRoomInView, isCollabGuest, isCollabSite, useCollabSession } from '@/lib/collab/collab-session'
import { askIsFor, captureOnlineWorldId, captureWorldId, cropPreview, MAX_PREVIEW_LENGTH, onlineWorldPreviewKey, onWorldPictureAsked, pictureNeed, previewHasDetail, savePictureInTurn, type PictureAsk, worldPreviewKey, worldPreviews } from '@/lib/forge/world-preview'
import { safeWorldThumbnail } from '@/lib/forge/world-thumbnail'
import { localWorldThumbUrl } from '@/lib/forge/world-thumbnail-file'
import { getViewerUserIdClient, VIEWER_FALLBACK } from '@/lib/viewer-identity-client'
import { VIEWER_IDENTITY_EVENT } from '@/lib/viewer-identity-bootstrap'
import { isWorldTravelActive } from '@/lib/world-travel-exit'
import { useOasisStore } from '@/store/oasisStore'

function postcard(source: HTMLCanvasElement, width = 256, height = 144): string | null {
  if (source.width < 32 || source.height < 18) return null
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(source, ...cropPreview(source.width, source.height), 0, 0, canvas.width, canvas.height)
  if (!previewHasDetail(ctx.getImageData(0, 0, canvas.width, canvas.height).data)) return null
  const image = canvas.toDataURL('image/jpeg', 0.76)
  if (width > 256) return image
  return image.length < MAX_PREVIEW_LENGTH ? image : canvas.toDataURL('image/jpeg', 0.44)
}

/** True: this PC has the file. False: it has none. Null: not this player's world, or no answer. */
async function pictureFile(url: string): Promise<boolean | null> {
  const status = await fetch(url, { method: 'HEAD', credentials: 'same-origin', cache: 'no-store' }).then(r => r.status, () => 0)
  return status === 200 ? true : status === 404 ? false : null
}

/** A save that hangs gives up after this long, so the next picture of that world gets its turn. */
const SAVE_LIMIT_MS = 20_000

/**
 * Keeps the picture as a file on this PC (local only, owner only; never alters world JSON). One that nobody asked for
 * goes only where there is none: however late it arrives, it never replaces a picture the player took meanwhile.
 */
function savePictureFile(url: string, worldId: string, dataUrl: string, askId: number) {
  void savePictureInTurn(worldId, () => fetch(url, {
    method: 'PUT',
    signal: AbortSignal.timeout(SAVE_LIMIT_MS),
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...(askId ? {} : { 'if-none-match': '*' }) },
    body: JSON.stringify({ dataUrl }),
  }).then(r => { if (r.ok) worldPreviews.fileSaved(worldId, askId) }))
}

/** A single small copy of a settled canvas frame, for a world that has no picture yet or when the player asks for a
 * new one. No second render, camera movement, preserved WebGL buffer, DOM screenshot, upload or world save. */
export function WorldPreviewCapture({ hosted }: { hosted: boolean }) {
  const gl = useThree(s => s.gl)
  const localWorldId = useOasisStore(captureWorldId)
  const onlineWorldId = useCollabSession(captureOnlineWorldId)
  const room = useCollabSession(s => !!s.role || ('restoringLocal' in s && !!s.restoringLocal)
    || ('missionsVisible' in s && !!s.missionsVisible))
  const focused = useOasisStore(s => Boolean(s.agentEngine.focusedAgentId))
  const captured = useRef<string>()
  const asked = useRef<PictureAsk | null>(null)
  const [asks, setAsks] = useState(0)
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

  useEffect(() => onWorldPictureAsked(ask => { asked.current = ask; setAsks(n => n + 1) }), [])

  useEffect(() => {
    captured.current = undefined
  }, [targetKey, viewer, hosted])

  useEffect(() => {
    // Kept until it is taken: the menu can ask while its world is still arriving.
    const ask = asked.current
    const fresh = !targetOnline && askIsFor(ask, localWorldId)
    if (!targetKey || focused || isCollabSite() || isCollabGuest() || (hosted && viewer === VIEWER_FALLBACK)) return
    if (captured.current === targetKey && !fresh) return
    const fileUrl = !hosted && !targetOnline && localWorldId ? localWorldThumbUrl(localWorldId, process.env.NEXT_PUBLIC_BASE_PATH || '') : null
    let file: boolean | null = null
    let gone = false
    let stop: (() => void) | undefined
    let attempts = 0

    function arm() {
      const frame = gl.info.render.frame
      // R3F's after-effects are global. Wait for this renderer, including
      // when the frame cap is driving it or the tab has been resting.
      stop = addAfterEffect(() => {
        if (gl.info.render.frame === frame || document.hidden) return
        stop?.()
        // The page can rest between the request and this frame: one that ran out meanwhile takes nothing.
        if (fresh && !askIsFor(ask, localWorldId)) {
          if (asked.current === ask) asked.current = null
          setAsks(n => n + 1)
          return
        }
        const state = useOasisStore.getState()
        const session = useCollabSession.getState()
        if (getViewerUserIdClient() !== viewer || isCollabSite() || isCollabGuest() || gl.xr.isPresenting) return
        if (targetOnline) {
          if (hosted || captureOnlineWorldId(session) !== targetOnline) return
        } else {
          if (captureWorldId(state) !== localWorldId || session.role || collabRoomInView()) return
        }
        const meta = targetOnline ? {} : state.isViewMode ? state.viewingWorldMeta : state.worldRegistry.find(w => w.id === localWorldId)
        if (meta && !isWorldTravelActive() && !state.agentEngine.focusedAgentId) {
          const known = worldPreviews.get(targetKey!)
          const need = pictureNeed({ asked: fresh, file, cover: 'thumbnailUrl' in meta && !!safeWorldThumbnail(meta.thumbnailUrl), capture: !!known })
          if (need !== 'take') {
            captured.current = targetKey!
            if (need === 'save' && known && fileUrl && localWorldId) savePictureFile(fileUrl, localWorldId, known, 0)
            return
          }
          try {
            const image = postcard(gl.domElement)
            if (image) {
              worldPreviews.set(targetKey!, image)
              captured.current = targetKey!
              if (fresh && asked.current === ask) asked.current = null
              if (fileUrl && localWorldId && (fresh || file === false)) savePictureFile(fileUrl, localWorldId, postcard(gl.domElement, 640, 360) ?? image, fresh && ask ? ask.id : 0)
              return
            }
          } catch { return } // A protected canvas must stay protected.
        }
        if (++attempts < 5) timer = window.setTimeout(arm, 1200)
      })
    }
    let timer = window.setTimeout(async () => {
      if (fileUrl && !fresh) file = await pictureFile(fileUrl)
      if (!gone) arm()
    }, fresh ? 0 : 2400)
    return () => { gone = true; window.clearTimeout(timer); stop?.() }
  }, [gl, hosted, localWorldId, targetOnline, targetKey, focused, viewer, asks])
  return null
}
