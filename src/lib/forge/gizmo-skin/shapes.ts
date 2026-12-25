// ░▒▓ GIZMO SKINS, THE HANDLES — which shapes there are, in three-stdlib's own handle space (Battlemage, 24 Dec) ▓▒░
// Spec: C:/7c_oasis/docs/architecture/2026-12-24_bespoke-gizmo.md. The library places, sizes, mirrors, hides and lights
// them up; looks.ts says what they are made of.

import * as THREE from 'three'
import type { MenuStyleId } from '../../ui-kit/menu-look'
import { ALONG, Forge, HALF_PI, at, type Tint, type Turn } from './forge-kit'
import { GIZMO_LOOKS, type PaneName } from './looks'

export type GizmoMode = 'translate' | 'rotate' | 'scale'
/** 'fwd' and 'bwd' are the library's own marks for an arrow head seen from its front or its back. */
export interface GizmoPart { mode: GizmoMode; name: string; tag?: 'fwd' | 'bwd'; geometry: THREE.BufferGeometry }

const PALE: Tint = [2, 2.1, 2.35]
/** The half ring is built as the library's X ring; these turn it into the other two. */
const RING_TURN: Record<'X' | 'Y' | 'Z', Turn> = { X: [0, 0, 0], Y: [0, 0, -HALF_PI], Z: [0, HALF_PI, 0] }
const PANE_TURN: Record<PaneName, Turn> = { XY: [0, 0, 0], YZ: [0, -HALF_PI, 0], XZ: [HALF_PI, 0, 0] }

/**
 * How to build every handle of the gizmo in one menu style, one by one (a few milliseconds each). Panes come last in
 * each mode: they are see-through, over the rest.
 */
export function gizmoPartBuilders(style: MenuStyleId): Array<() => GizmoPart> {
  const look = GIZMO_LOOKS[style]
  const builders: Array<() => GizmoPart> = []
  const add = (mode: GizmoMode, name: string, turn: Turn, build: (forge: Forge) => void, tag?: 'fwd' | 'bwd') => {
    builders.push(() => {
      const forge = new Forge()
      build(forge)
      return { mode, name, tag, geometry: forge.done(turn) }
    })
  }
  for (const axis of ['X', 'Y', 'Z'] as const) {
    const tint = look.axis[axis]
    add('translate', axis, ALONG[axis], forge => { look.bar(forge, tint, 0.8); look.head(forge, tint, at(0, 0.8, 0)) }, 'fwd')
    // Seen from behind, the library mirrors the arrow to the near side: its head there points back at the middle.
    add('translate', axis, ALONG[axis], forge => { look.bar(forge, tint, 0.8); look.head(forge, tint, at(0, 1.08, 0, [Math.PI, 0, 0])) }, 'bwd')
    add('rotate', axis, RING_TURN[axis], forge => look.ring(forge, tint))
    add('scale', axis, ALONG[axis], forge => { look.bar(forge, tint, 0.735); look.cube(forge, tint, 0.8, false) })
    add('scale', `XYZ${axis}`, ALONG[axis], forge => look.cube(forge, PALE, 1.1, true))
  }
  add('rotate', 'E', [0, 0, 0], forge => look.outerRing(forge))
  add('translate', 'XYZ', [0, 0, 0], forge => look.middle(forge))
  for (const name of ['XY', 'YZ', 'XZ'] as const) {
    add('translate', name, PANE_TURN[name], forge => look.square(forge, look.pane[name], 0.24, 0.235))
    add('scale', name, PANE_TURN[name], forge => look.square(forge, look.pane[name], 0.2, 0.85))
  }
  return builders
}

export const gizmoParts = (style: MenuStyleId): GizmoPart[] => gizmoPartBuilders(style).map(build => build())

/** The ring on the ground under a selected thing. */
export function groundRing(style: MenuStyleId): THREE.BufferGeometry {
  const forge = new Forge()
  GIZMO_LOOKS[style].ground(forge)
  return forge.done()
}
