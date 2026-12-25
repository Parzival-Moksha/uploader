// The ring on the ground under a selected thing, in the active menu style (Battlemage, 24 Dec; the owner: "plz forge
// that flat blue ground ring too"). The old flat ring stays, undrawn: it takes the clicks, exactly as before.

import { useEffect } from 'react'
import { prepareGizmoSkin, selectionRing } from '../../lib/forge/gizmo-skin/apply'
import { useMenuLook, type MenuStyleId } from '../../lib/ui-kit/menu-look'

const noRays = () => {}

/** Mounted once with the world: has the gizmo and the ring of the menu style ready before the first click. */
export function GizmoSkinReady() {
  const { style } = useMenuLook()
  useEffect(() => prepareGizmoSkin(style), [style])
  return null
}

export function SelectionRing({ style }: { style: MenuStyleId }) {
  const { geometry, material } = selectionRing(style)
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} userData={{ noPlacementSurface: true }}>
        <ringGeometry args={[1.5, 1.8, 32]} />
        <meshBasicMaterial visible={false} />
      </mesh>
      <mesh geometry={geometry} material={material} raycast={noRays} userData={{ noPlacementSurface: true }} dispose={null} />
    </>
  )
}
