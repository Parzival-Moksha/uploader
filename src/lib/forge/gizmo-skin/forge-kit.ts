// ░▒▓ GIZMO SKINS, THE WORKBENCH — pieces of coloured metal, stone, wood and glass, merged into one shape ▓▒░
// Used by looks.ts (what each menu style is made of) and shapes.ts (which handles there are).

import * as THREE from 'three'

export type Tint = readonly [r: number, g: number, b: number, a?: number]
export type Axis = 'X' | 'Y' | 'Z'
export type Turn = [number, number, number]

export const HALF_PI = Math.PI / 2
/** From "along +Y" to along each axis. */
export const ALONG: Record<Axis, Turn> = { X: [0, 0, -HALF_PI], Y: [0, 0, 0], Z: [HALF_PI, 0, 0] }

export const at = (x: number, y: number, z: number, turn: Turn = [0, 0, 0], size: [number, number, number] = [1, 1, 1]) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size))

/** The same colour, see-through. */
export const clear = (tint: Tint, alpha: number): Tint => [tint[0], tint[1], tint[2], alpha]
export const bright = (tint: Tint, by: number): Tint => [tint[0] * by, tint[1] * by, tint[2] * by, tint[3] ?? 1]

interface Finish {
  move?: THREE.Matrix4
  /** Facets (the default) or a rounded surface. */
  flat?: boolean
  /** No brush marks, grain or pits from the style's detail picture. */
  polished?: boolean
}

/** Collects pieces and merges them into one shape. The colours sit in the vertices; alpha is below 1 only in glass. */
export class Forge {
  private position: number[] = []
  private normal: number[] = []
  private uv: number[] = []
  private color: number[] = []

  add(source: THREE.BufferGeometry, tint: Tint, { move, flat = true, polished = false }: Finish = {}): this {
    const geometry = source.index ? source.toNonIndexed() : source
    if (move) geometry.applyMatrix4(move)
    if (flat) geometry.computeVertexNormals()
    const push = (to: number[], from: ArrayLike<number>) => { for (let i = 0; i < from.length; i++) to.push(from[i]) }
    push(this.position, geometry.getAttribute('position').array)
    push(this.normal, geometry.getAttribute('normal').array)
    const count = geometry.getAttribute('position').count
    // The first corner of every detail picture is plain white (materials.ts).
    if (polished) for (let i = 0; i < count; i++) this.uv.push(0.02, 0.02)
    else push(this.uv, geometry.getAttribute('uv').array)
    for (let i = 0; i < count; i++) this.color.push(tint[0], tint[1], tint[2], tint[3] ?? 1)
    if (geometry !== source) source.dispose()
    geometry.dispose()
    return this
  }

  done(turn?: Turn): THREE.BufferGeometry {
    const out = new THREE.BufferGeometry()
    out.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    out.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3))
    out.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    out.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 4))
    if (turn) out.applyMatrix4(at(0, 0, 0, turn))
    return out
  }
}

/** A lathe-turned piece around Y. Points run from the bottom up; `turnBy` is where its first side starts. */
export function turned(points: Array<[radius: number, y: number]>, sides = 16, turnBy = 0): THREE.BufferGeometry {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), sides, turnBy)
}

/** A turned ring around the bar: thick in the middle, a lip at each end. */
export function collar(y: number, radius: number, height: number, sides = 16): THREE.BufferGeometry {
  const h = height / 2
  return turned([[0.004, y - h], [radius * 0.82, y - h], [radius * 0.92, y - h * 0.55], [radius * 0.8, y - h * 0.4], [radius, y], [radius * 0.8, y + h * 0.4], [radius * 0.92, y + h * 0.55], [radius * 0.82, y + h], [0.004, y + h]], sides)
}

/** A cut stone: a short pavilion below the girdle, a long point above it. */
export function pointedGem(y0: number, girdle: number, y1: number, radius: number, sides = 8): THREE.BufferGeometry {
  return turned([[0, y0], [radius * 0.62, y0], [radius, girdle], [radius * 0.72, girdle + (y1 - girdle) * 0.4], [0, y1]], sides)
}

/** Two opposite sides of a square bar from y0 to y1, twisted while it was hot. `first` 0 or 1 picks the pair. */
export function twistedSides(first: 0 | 1, y0: number, y1: number, half: number, turns: number): THREE.BufferGeometry {
  const steps = Math.max(8, Math.round(turns * 20))
  const position: number[] = []
  const uv: number[] = []
  const point = (corner: number, step: number) => {
    const angle = Math.PI / 4 + corner * HALF_PI + (step / steps) * turns * Math.PI * 2
    return [Math.cos(angle) * half * Math.SQRT2, y0 + ((y1 - y0) * step) / steps, -Math.sin(angle) * half * Math.SQRT2]
  }
  for (const corner of [first, first + 2]) for (let s = 0; s < steps; s++) {
    const [a, b, c, d] = [point(corner, s), point(corner + 1, s), point(corner + 1, s + 1), point(corner, s + 1)]
    position.push(...a, ...b, ...c, ...a, ...c, ...d)
    const [v0, v1] = [(s / steps) * 4, ((s + 1) / steps) * 4]
    uv.push(0, v0, 1, v0, 1, v1, 0, v0, 1, v1, 0, v1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return g
}

/**
 * Part of a tube bent into the half ring of the library's X handle (the Y-Z plane, on the +Z side). `radii` is its
 * cross-section, side by side; `keep` says which sides this piece covers. The same all the way round: the library
 * turns the half ring with the camera, and a figure on it would slide.
 */
export function halfTube(radii: number[], keep: (side: number) => boolean, steps = 56): THREE.BufferGeometry {
  const sides = radii.length
  const position: number[] = []
  const uv: number[] = []
  const point = (step: number, k: number) => {
    const along = (step / steps) * Math.PI
    const around = ((k % sides) / sides) * Math.PI * 2
    const r = 1 + Math.cos(around) * radii[k % sides]
    return [Math.sin(around) * radii[k % sides], Math.cos(along) * r, Math.sin(along) * r]
  }
  for (let s = 0; s < steps; s++) for (let k = 0; k < sides; k++) {
    if (!keep(k)) continue
    const [a, b, c, d] = [point(s, k), point(s, k + 1), point(s + 1, k + 1), point(s + 1, k)]
    position.push(...a, ...c, ...b, ...a, ...d, ...c)
    const [u0, u1, v0, v1] = [k / 4, (k + 1) / 4, (s / steps) * 12, ((s + 1) / steps) * 12]
    uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return g
}

/** The twelve bars of a cube's edges. */
export function cage(forge: Forge, size: number, bar: number, y: number, tint: Tint, finish: Finish = {}): void {
  const edge = size / 2 - bar / 2
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    forge.add(new THREE.BoxGeometry(size - bar, bar, bar), tint, { ...finish, move: at(0, y + a * edge, b * edge) })
    forge.add(new THREE.BoxGeometry(bar, size - bar, bar), tint, { ...finish, move: at(a * edge, y, b * edge) })
    forge.add(new THREE.BoxGeometry(bar, bar, size - bar), tint, { ...finish, move: at(a * edge, y + b * edge, 0) })
  }
}

export function corners(forge: Forge, size: number, bar: number, y: number, piece: () => THREE.BufferGeometry, tint: Tint): void {
  const edge = (size / 2 - bar / 2) * 1.01
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) forge.add(piece(), tint, { polished: true, move: at(a * edge, y + b * edge, c * edge) })
}

/** The four bars of a square frame in the XY plane around `middle`. */
export function frame(forge: Forge, size: number, bar: number, depth: number, middle: number, tint: Tint, finish: Finish = {}): void {
  const edge = size / 2 - bar / 2
  for (const side of [-1, 1]) {
    forge.add(new THREE.BoxGeometry(size, bar, depth), tint, { ...finish, move: at(middle, middle + side * edge, 0) })
    forge.add(new THREE.BoxGeometry(bar, size - bar * 2, depth), tint, { ...finish, move: at(middle + side * edge, middle, 0) })
  }
}

/** A flat band lying on the ground, seen from above: bevelled edges, `sides` pieces round. */
export function groundBand(inner: number, outer: number, height: number, bevel: number, sides = 96): THREE.BufferGeometry {
  return turned([[outer, 0], [outer, height - bevel], [outer - bevel, height], [inner + bevel, height], [inner, height - bevel], [inner, 0]], sides)
}
