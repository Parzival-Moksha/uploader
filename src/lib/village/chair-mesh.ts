// The chair itself, built for one body (seat-fit.ts): a padded seat and a padded, wrapping, slightly leaning back in a
// walnut shell, on tapered splayed legs with brass feet. Each piece is made at its own size, so a wide chair has a wide
// cushion and not a stretched one. Three meshes (cloth, wood, brass), about 800 triangles, no files to load.

import * as THREE from 'three'
import { BACK_LEAN, BACK_WRAP, type SeatFit } from './seat-fit'

/** Corners around a cushion or a shell. */
const SEGMENTS = 20

type Bend = (p: THREE.Vector3) => void

/** One material's triangles while they are being made. */
class Solid {
  readonly positions: number[] = []
  readonly index: number[] = []

  /**
   * A closed solid from a stack of rounded-rectangle rings: `rings` go from bottom to top as [height, inset]. `roundness`
   * 2 is an ellipse, higher is squarer. `bend` places a point of the flat pad where it belongs.
   */
  pad(halfX: number, halfZ: number, rings: readonly (readonly [number, number])[], segments: number, roundness: number, bend: Bend) {
    const start = this.positions.length / 3
    const p = new THREE.Vector3()
    const push = () => { bend(p); this.positions.push(p.x, p.y, p.z) }
    for (const [y, inset] of rings) {
      const hx = Math.max(0.002, halfX - inset), hz = Math.max(0.002, halfZ - inset)
      for (let s = 0; s < segments; s++) {
        const a = ((s + 0.5) / segments) * Math.PI * 2
        const c = Math.cos(a), d = Math.sin(a)
        p.set(Math.sign(c) * Math.abs(c) ** (2 / roundness) * hx, y, Math.sign(d) * Math.abs(d) ** (2 / roundness) * hz)
        push()
      }
    }
    for (let r = 0; r < rings.length - 1; r++) {
      for (let s = 0; s < segments; s++) {
        const a = start + r * segments + s, b = start + r * segments + ((s + 1) % segments)
        this.index.push(a, a + segments, b, b, a + segments, b + segments)
      }
    }
    const caps: [number, number, boolean][] = [[0, rings[0][0], true], [rings.length - 1, rings[rings.length - 1][0], false]]
    for (const [r, y, down] of caps) {
      const centre = this.positions.length / 3
      p.set(0, y, 0)
      push()
      for (let s = 0; s < segments; s++) {
        const a = start + r * segments + s, b = start + r * segments + ((s + 1) % segments)
        if (down) this.index.push(centre, a, b)
        else this.index.push(centre, b, a)
      }
    }
  }

  /** A closed, tapered round bar from `a` to `b`. */
  bar(a: THREE.Vector3, b: THREE.Vector3, radiusA: number, radiusB: number, sides: number) {
    const axis = b.clone().sub(a)
    const length = axis.length()
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize())
    this.pad(1, 1, [[0, 1 - radiusA], [length, 1 - radiusB]], sides, 2, p => { p.applyQuaternion(turn).add(a) })
  }

  geometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geometry.setIndex(this.index)
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return geometry
  }
}

export interface ChairGeometry { cloth: THREE.BufferGeometry; wood: THREE.BufferGeometry; brass: THREE.BufferGeometry }

/** In the body's own frame, standing on y = 0. */
export function buildChairGeometry(fit: SeatFit): ChairGeometry {
  const { x, top, front, back, halfWidth, backrest, size: s } = fit
  const cloth = new Solid(), wood = new Solid(), brass = new Solid()
  const cushion = 0.058 * s, shell = 0.02 * s, round = 0.02 * s
  const centreZ = (front + back) / 2, halfDepth = (front - back) / 2
  const under = top - cushion

  // Seat cushion, softly domed at its rim; the shell it lies in shows as a thin lip around it.
  cloth.pad(halfWidth, halfDepth, [[0, round * 0.7], [cushion * 0.3, 0], [cushion * 0.68, 0], [cushion * 0.92, round * 0.5], [cushion, round * 1.5]], SEGMENTS, 4.5,
    p => p.set(x + p.x, under + p.y, centreZ + p.z))
  wood.pad(halfWidth + 0.006 * s, halfDepth + 0.006 * s, [[0, 0.03 * s], [shell * 0.6, 0.003 * s], [shell * 1.6, 0]], SEGMENTS, 4.5,
    p => p.set(x + p.x, under - shell + p.y, centreZ + p.z))

  if (backrest) {
    const { height, halfWidth: w } = backrest
    // Flat pad (x across, z along its height, y through its thickness, 0 = the face), then stood up, leant and wrapped.
    const stand = (from: number): Bend => p => {
      const across = Math.min(1.1, Math.abs(p.x) / w)
      const up = from + p.z
      p.set(x + p.x, top + up, back - BACK_LEAN * Math.max(0, up) + BACK_WRAP * s * across * across - p.y)
    }
    const pad = 0.036 * s, rim = 0.016 * s
    const low = 0.02 * s
    const half = (height - low) / 2
    cloth.pad(w, half, [[0, rim * 1.3], [pad * 0.12, rim * 0.4], [pad * 0.5, 0], [pad, 0.004 * s]], SEGMENTS, 3.6, stand(low + half))
    const foot = -(cushion + shell * 0.6)
    const shellHalf = (height + 0.012 * s - foot) / 2
    wood.pad(w + 0.008 * s, shellHalf, [[pad * 0.8, 0], [pad + shell * 0.5, 0.001 * s], [pad + shell, 0.014 * s]], SEGMENTS, 3.6, stand(foot + shellHalf))
  }

  // Legs: from under the shell out to the corners, never further than the seat's own edge plus a little splay.
  const legTop = under - shell * 0.6
  const inX = halfWidth * 0.72, inZ = halfDepth * 0.72
  const splay = Math.min(0.05 * s, legTop * 0.16)
  const capHeight = Math.min(0.035 * s, legTop * 0.18)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const a = new THREE.Vector3(x + sx * inX, legTop, centreZ + sz * inZ)
    // Front legs stand straight in z, clear of the heels; the back ones reach out behind.
    const b = new THREE.Vector3(x + sx * (inX + splay), 0, centreZ + sz * inZ - (sz < 0 ? splay : 0))
    const cap = b.clone().lerp(a, capHeight / legTop)
    wood.bar(cap, a, 0.012 * s, 0.021 * s, 6)
    brass.bar(b, cap, 0.01 * s, 0.0135 * s, 6)
  }
  return { cloth: cloth.geometry(), wood: wood.geometry(), brass: brass.geometry() }
}

export function disposeChairGeometry(chair: ChairGeometry): void {
  chair.cloth.dispose()
  chair.wood.dispose()
  chair.brass.dispose()
}

export function chairTriangles(chair: ChairGeometry): number {
  return (chair.cloth.index!.count + chair.wood.index!.count + chair.brass.index!.count) / 3
}
