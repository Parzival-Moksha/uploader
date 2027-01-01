import { useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useOasisStore } from '@/store/oasisStore'
import { cameraWrapperChanged } from '@/lib/forge/room-camera'
import { mountBoardFace, type BoardAction } from '@/lib/studio/board-surfaces'
import { PANEL_PX_PER_M, PANEL_WIDTH_PX } from '@/lib/studio/station-panel'
import type { SpatialWebObject } from '@/lib/spatial-web'

/** Keep the saved transform without registering a selectable, draggable world object. */
export function StudioBoard({ object, children }: { object: SpatialWebObject; children: ReactNode }) {
  const scene = useThree(s => s.scene)
  const t = useOasisStore(s => s.transforms[object.id])
  const visible = useOasisStore(s => s.behaviors[object.id]?.visible !== false)
  const position = t?.position ?? object.position
  const rotation = t?.rotation ?? object.rotation
  const scale = t?.scale ?? object.scale
  useLayoutEffect(() => { cameraWrapperChanged(scene) }, [scene, position, rotation, scale, visible])
  return <group position={position} rotation={rotation} scale={scale} visible={visible}
    userData={{ fixedStudioBoard: true }}
    onPointerDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
    {children}
  </group>
}

/** Rebuild the collision index only when the mounted face changes size or moves, never for a hover. */
export function useBoardFace(ref: RefObject<THREE.Mesh>, action: BoardAction, height: number | undefined, slab = true) {
  const scene = useThree(s => s.scene)
  const latest = useRef(action)
  useLayoutEffect(() => { latest.current = action })
  useLayoutEffect(() => {
    const mesh = ref.current
    if (!mesh || !height) return
    return mountBoardFace(scene, mesh, (hit, event) => latest.current(hit, event), slab)
  }, [ref, scene, height, slab])
}

type Rect = { x: number; y: number; w: number; h: number }
const noPick = () => {}

/** A thin frame over a button. It cannot intercept the face's UV or cast through a wall. */
export function BoardHover({ hit, height }: { hit: Rect; height: number }) {
  const frame = useMemo(() => {
    const x = hit.w / 2, y = hit.h / 2
    const path = new THREE.Shape()
    path.moveTo(-x, -y); path.lineTo(x, -y); path.lineTo(x, y); path.lineTo(-x, y); path.closePath()
    const hole = new THREE.Path()
    hole.moveTo(3-x, 3-y); hole.lineTo(3-x, y-3); hole.lineTo(x-3, y-3); hole.lineTo(x-3, 3-y); hole.closePath()
    path.holes.push(hole)
    return path
  }, [hit.w, hit.h])
  return <mesh position={[(hit.x + hit.w / 2 - PANEL_WIDTH_PX / 2) / PANEL_PX_PER_M,
    (height / 2 - hit.y - hit.h / 2) / PANEL_PX_PER_M, 0.003]} scale={1 / PANEL_PX_PER_M} raycast={noPick}>
    <shapeGeometry args={[frame]} />
    <meshBasicMaterial color="#ffe8c2" toneMapped={false} transparent depthWrite={false} />
  </mesh>
}
