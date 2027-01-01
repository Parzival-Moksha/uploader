import * as THREE from 'three'
import type { Solid, SolidQuery } from './solids'

type Feet = readonly [number, number, number]

/** Upright bodies: fixed human size, with their base at their rendered feet. */
export function bodyCylinder(feet: Feet): Solid {
  return { shape: 'cylinder', cx: feet[0], cy: feet[1] + 0.85, cz: feet[2], hx: 0.3, hy: 0.85, hz: 0.3, cos: 1, sin: 0, blockingOnly: true }
}

// Renderers own the registrations. No network snapshots or React re-renders in the walking loop: a remote's
// interpolated group, a placed agent's walking wrapper. The local player is never registered here.
const bodies = new Map<symbol, { world: string; group: THREE.Object3D }>()
const feet = new THREE.Vector3()

export function registerBody(world: string, group: THREE.Object3D): () => void {
  const key = Symbol()
  bodies.set(key, { world, group })
  return () => { bodies.delete(key) }
}

function visible(group: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = group; node; node = node.parent) if (!node.visible) return false
  return true
}

/** A fresh, tiny list each frame; never put moving bodies in worldSolidIndex's cached structure grid. */
export function bodySolids(world: string, anchors: Iterable<Feet> = []): Solid[] {
  const out: Solid[] = []
  for (const anchor of anchors) if (anchor.every(Number.isFinite)) out.push(bodyCylinder(anchor))
  for (const body of bodies.values()) {
    if (body.world !== world || !visible(body.group)) continue
    body.group.getWorldPosition(feet)
    if (Number.isFinite(feet.x) && Number.isFinite(feet.y) && Number.isFinite(feet.z)) out.push(bodyCylinder([feet.x, feet.y, feet.z]))
  }
  return out
}

/** Test both lists in each substep, so a slide round a body still meets the wall beside it. */
export function withBodySolids(world: SolidQuery, moving: readonly Solid[]): SolidQuery {
  return moving.length ? {
    at: (x, z) => [...world.at(x, z), ...moving],
    surfaces: world.surfaces,
    groundless: world.groundless,
    loading: world.loading,
    hasAuthoredFloors: world.hasAuthoredFloors,
    groundTiles: world.groundTiles,
    terrainRelief: world.terrainRelief,
    renderedGroundPresets: world.renderedGroundPresets,
  } : world
}
