import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { sceneEditorOwnsRay } from '@/lib/studio/studio-scene-pointer'
import { boardPressRouted } from '@/lib/studio/board-press'
import { useInputManager } from '@/lib/input-manager'
import { stationPanelOpen, subscribeStationPanelSession } from './station-panel-control'

/** Route owned clicks before CameraController's native canvas listener can dismiss the input layer. */
export function useStudioSceneEvents(id: string, editor: RefObject<THREE.Group>, cancelDrag: () => void) {
  const gl = useThree(state => state.gl), get = useThree(state => state.get)
  const cancel = useRef(cancelDrag); cancel.current = cancelDrag
  const ownsRay = useCallback((ray: THREE.Ray) => {
    const state = get(), group = editor.current
    if (!group || !state.events.enabled) return false
    const raycaster = new THREE.Raycaster()
    raycaster.layers.mask = state.raycaster.layers.mask
    raycaster.ray.copy(ray)
    return sceneEditorOwnsRay(state.scene, group, raycaster)
  }, [editor, get])
  useEffect(() => {
    const canvas = gl.domElement, raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2()
    const click = (event: MouseEvent) => {
      if (boardPressRouted(event, id) || stationPanelOpen() !== id) return
      const state = get(), group = editor.current
      if (!group || !state.events.enabled || !state.events.handlers?.onClick) return
      const rect = canvas.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
      raycaster.layers.mask = state.raycaster.layers.mask
      raycaster.setFromCamera(pointer, state.camera)
      if (!sceneEditorOwnsRay(state.scene, group, raycaster)) return
      // Fiber normally handles click on the parent div, after CameraController's canvas target listener.
      // Deliver that same event once here, then prevent both the native dismiss and duplicate Fiber delivery.
      event.stopImmediatePropagation()
      state.events.handlers.onClick(event)
    }
    const cancelled = () => cancel.current()
    canvas.addEventListener('click', click, true)
    canvas.addEventListener('pointercancel', cancelled, true)
    canvas.addEventListener('lostpointercapture', cancelled, true)
    window.addEventListener('blur', cancelled)
    const unwatch = subscribeStationPanelSession(cancelled)
    const unwatchInput = useInputManager.subscribe(state => {
      const layers = state._uiLayerStack
      if (layers[layers.length - 1] !== 'studio-station-panel') cancelled()
    })
    return () => {
      canvas.removeEventListener('click', click, true)
      canvas.removeEventListener('pointercancel', cancelled, true)
      canvas.removeEventListener('lostpointercapture', cancelled, true)
      window.removeEventListener('blur', cancelled)
      unwatch(); unwatchInput()
    }
  }, [id, editor, get, gl])
  return ownsRay
}
