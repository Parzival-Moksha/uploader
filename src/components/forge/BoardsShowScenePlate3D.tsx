'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { SHOW_PLATE_WIDTH as WIDTH, SHOW_PLATE_PPM as PPM, SHOW_PLATE_PX as PX, showPlateLayout, showPlateHitAt, paintShowPlate, type ShowPlateModel } from '@/lib/studio/studio-show-plate'
import { BoardHover, useBoardFace } from './StudioBoard'
import { sceneEditorOwnsRay } from '@/lib/studio/studio-scene-pointer'
import { boardPressRouted } from '@/lib/studio/board-press'
import { useThree } from '@react-three/fiber'
import { useStudioSceneFont } from './studio-scene-font'

/** Display and hit testing only: the controller keeps show persistence and name creation authoritative. */
export function BoardsShowScenePlate3D({ model, pick, add, onHeight }: { model: ShowPlateModel; pick: (key: string) => void; add: () => void; onHeight?: (height: number) => void }) {
  const face = useRef<THREE.Mesh>(null)
  const fontReady = useStudioSceneFont()
  const get = useThree(s => s.get)
  const [hover, setHover] = useState<string | null>(null)
  const surface = useMemo(() => {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
    if (!ctx) return null
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace
    return { canvas, ctx, texture }
  }, [])
  const layout = useMemo(() => surface ? showPlateLayout(surface.ctx, model) : null, [surface, model, fontReady])
  const height = layout?.height
  useLayoutEffect(() => { if (height !== undefined) onHeight?.(height) }, [height, onHeight])
  useLayoutEffect(() => {
    if (!surface || !layout) return
    if (surface.canvas.width !== WIDTH * PX || surface.canvas.height !== layout.height * PX) {
      surface.texture.dispose()
      surface.canvas.width = WIDTH * PX; surface.canvas.height = layout.height * PX
    }
    paintShowPlate(surface.ctx, model, null)
    surface.texture.needsUpdate = true
  }, [surface, layout, model])
  useEffect(() => () => surface?.texture.dispose(), [surface])
  useEffect(() => {
    if (!hover) return
    const previous = document.body.style.cursor; document.body.style.cursor = 'pointer'
    return () => { if (document.body.style.cursor === 'pointer') document.body.style.cursor = previous }
  }, [hover])
  const hit = (uv: THREE.Vector2 | undefined) => layout && showPlateHitAt(layout, uv)
  const press = (uv: THREE.Vector2 | undefined) => {
    const found = hit(uv)
    if (found?.id === 'new') add()
    else if (found?.id.startsWith('show:')) pick(found.id.slice(5))
  }
  useBoardFace(face, intersection => press(intersection.uv), height)
  if (!surface || !layout) return null
  const hovered = layout.hits.find(h => h.id === hover)
  return <group>
    <mesh ref={face} onPointerMove={event => { event.stopPropagation(); setHover(hit(event.uv)?.id ?? null) }}
      onPointerOut={() => setHover(null)} onPointerDown={event => event.stopPropagation()}
      onClick={event => {
        if (!face.current || boardPressRouted(event.nativeEvent)) return
        const ray = new THREE.Raycaster()
        ray.ray.copy(event.ray)
        ray.layers.mask = get().raycaster.layers.mask
        if (!sceneEditorOwnsRay(get().scene, face.current, ray)) return
        event.stopPropagation()
        press(event.uv)
      }}>
      <planeGeometry args={[WIDTH / PPM, layout.height / PPM]} />
      <meshBasicMaterial map={surface.texture} toneMapped={false} side={THREE.FrontSide} />
    </mesh>
    {hovered && <BoardHover hit={hovered} height={layout.height} />}
  </group>
}
