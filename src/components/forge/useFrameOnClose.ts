'use client'

import { useCallback, useEffect, useRef } from 'react'
import { requestPlayerTurnToSee } from '@/lib/player-avatar-runtime'
import { useInputManager } from '@/lib/input-manager'
import { useOasisStore } from '@/store/oasisStore'
import { shownWorldOf } from '@/lib/realtime/call-visit'

type Point = [number, number, number]

export function useFrameOnClose(isOpen: boolean, source: 'craft' | 'words') {
  const pending = useRef<{ world: string | null; target: Point } | null>(null)
  // The menu can hold focus briefly after the frame disappears. Wait for the
  // walking/flying view to own the camera, and discard a stale request.
  useEffect(() => {
    const placement = pending.current
    if (isOpen || !placement) return
    const deadline = performance.now() + 1200
    const aim = () => {
      if (pending.current !== placement) return
      const input = useInputManager.getState()
      if (input.inputState === 'ui-focused' && !input._uiLayerStack.length && performance.now() < deadline) {
        frame = requestAnimationFrame(aim)
        return
      }
      pending.current = null
      if (input._uiLayerStack.length || placement.world !== shownWorldOf(useOasisStore.getState())) return
      requestPlayerTurnToSee(placement.target, 520, source)
    }
    let frame = requestAnimationFrame(aim)
    return () => {
      cancelAnimationFrame(frame)
      if (pending.current === placement) pending.current = null
    }
  }, [isOpen, source])

  return useCallback((target: Point | null) => {
    pending.current = target ? { world: shownWorldOf(useOasisStore.getState()), target } : null
  }, [])
}
