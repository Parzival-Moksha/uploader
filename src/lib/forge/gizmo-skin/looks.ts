// ░▒▓ GIZMO SKINS, THE FOUR MATERIALS — one look per menu style (Battlemage, 24 Dec) ▓▒░
//   forged     wrought iron, gold collars, cut gems         terminal   obsidian chassis, phosphor-green CAD lines & amber markers
//   parchment  turned wood, brass, painted enamel           glass  clear crystal with a light inside
// Red, green and blue stay in all four: they say which way is which, so they fill at least a third of each handle.
// Two rules for every piece on a handle: it stays inside the library's unseen grab shape, and it carries no letters or
// single marks (the library mirrors handles to face you). The ring on the ground is ours alone, so it may have runes.
// Colours are linear light; above 1 a piece shines by itself (and glows where bloom is on).

import * as THREE from 'three'
import type { MenuStyleId } from '../../ui-kit/menu-look'
import { at, bright, cage, clear, collar, corners, frame, groundBand, halfTube, pointedGem, turned, twistedSides, HALF_PI, type Axis, type Forge, type Tint } from './forge-kit'

export type PaneName = 'XY' | 'YZ' | 'XZ'

/** What one material makes of each kind of handle. Everything is built along +Y (panes in XY, rings as the X ring). */
export interface GizmoLook {
  axis: Record<Axis, Tint>
  /** Two-way handles: yellow between X and Y, turquoise between Y and Z, violet between X and Z. */
  pane: Record<PaneName, Tint>
  /** The bar from the middle to y1, with its foot. */
  bar: (forge: Forge, tint: Tint, y1: number) => void
  /** An arrow head: its base at y 0, its point at 0.3. */
  head: (forge: Forge, tint: Tint, place: THREE.Matrix4) => void
  /** A cube at height y; `whole` is the pale one that scales all sides at once. */
  cube: (forge: Forge, tint: Tint, y: number, whole: boolean) => void
  square: (forge: Forge, tint: Tint, size: number, middle: number) => void
  ring: (forge: Forge, tint: Tint) => void
  outerRing: (forge: Forge) => void
  middle: (forge: Forge) => void
  /** The ring on the ground under a selected thing, between 1.5 and 1.8 m. */
  ground: (forge: Forge) => void
}

const ball = (radius: number) => new THREE.SphereGeometry(radius, 12, 8)
/** A nail head: too small to need more. */
const nail = (radius: number) => new THREE.SphereGeometry(radius, 8, 5)
const around = (count: number, each: (angle: number, index: number) => void) => { for (let i = 0; i < count; i++) each((i / count) * Math.PI * 2, i) }
/** Lying on the ground at `angle`, `radius` out, its +X pointing outwards. */
const onGround = (angle: number, radius: number, y: number, size?: [number, number, number], turn = 0) => at(Math.cos(angle) * radius, y, Math.sin(angle) * radius, [0, -angle + turn, 0], size)

// ── Forged ──────────────────────────────────────────────────────────────────────────────────────────

export const IRON: Tint = [0.5, 0.53, 0.6]
export const GOLD: Tint = [2.1, 1.2, 0.34]
export const SAPPHIRE: Tint = [0.12, 0.75, 4]

const forged: GizmoLook = {
  axis: { X: [3, 0.06, 0.1], Y: [0.07, 1.9, 0.26], Z: [0.1, 0.55, 3.6] },
  pane: { XY: [8, 4.8, 0.2], YZ: [0.16, 4.2, 5], XZ: [1.5, 0.14, 2.2] },
  bar(forge, tint, y1) {
    forge.add(twistedSides(0, 0.2, y1, 0.0175, 2.5), IRON).add(twistedSides(1, 0.2, y1, 0.0175, 2.5), tint, { polished: true })
    forge.add(collar(0.215, 0.03, 0.035), GOLD, { flat: false, polished: true })
  },
  head(forge, tint, place) {
    forge.add(collar(0, 0.046, 0.05), GOLD, { flat: false, polished: true, move: place })
    forge.add(pointedGem(0.015, 0.065, 0.3, 0.066), tint, { polished: true, move: place })
  },
  cube(forge, tint, y, whole) {
    const size = whole ? 0.115 : 0.135
    if (!whole) forge.add(collar(y - 0.085, 0.042, 0.04), GOLD, { flat: false, polished: true })
    forge.add(new THREE.BoxGeometry(size * 0.9, size * 0.9, size * 0.9), tint, { polished: true, move: at(0, y, 0) })
    cage(forge, size, size * 0.17, y, whole ? GOLD : IRON)
    corners(forge, size, size * 0.17, y, () => new THREE.BoxGeometry(size * 0.19, size * 0.19, size * 0.19), GOLD)
  },
  square(forge, tint, size, middle) {
    const bar = size * 0.1
    frame(forge, size, bar, 0.03, middle, IRON)
    for (const a of [-1, 1]) for (const b of [-1, 1]) forge.add(new THREE.OctahedronGeometry(bar * 0.8, 1), GOLD, { polished: true, move: at(middle + a * (size - bar) / 2, middle + b * (size - bar) / 2, 0) })
    forge.add(new THREE.BoxGeometry(size - bar * 2, size - bar * 2, 0.012), clear(tint, 0.8), { polished: true, move: at(middle, middle, 0) })
  },
  ring(forge, tint) {
    const radii = Array.from({ length: 16 }, (_, k) => 0.03 * (k % 4 === 2 ? 1.12 : 0.94))
    const iron = (k: number) => k % 4 === 1 || k % 4 === 2
    forge.add(halfTube(radii, iron), IRON).add(halfTube(radii, k => !iron(k)), tint, { polished: true })
    for (const end of [-1, 1]) forge.add(ball(0.046), GOLD, { flat: false, polished: true, move: at(0, end, 0) })
    forge.add(collar(0, 0.05, 0.13), GOLD, { flat: false, polished: true, move: at(0, 0, 1) })
    forge.add(new THREE.OctahedronGeometry(0.05, 0), tint, { polished: true, move: at(0, 0, 1.02, [0, 0, 0], [1, 1.1, 1]) })
  },
  outerRing(forge) {
    forge.add(new THREE.TorusGeometry(1.25, 0.013, 8, 96), GOLD, { flat: false, polished: true })
    around(4, a => forge.add(new THREE.OctahedronGeometry(0.04, 0), GOLD, { polished: true, move: at(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0) }))
  },
  middle(forge) { forge.add(new THREE.OctahedronGeometry(0.095, 0), [2, 2.1, 2.35], { polished: true }) },
  ground(forge) {
    forge.add(groundBand(1.55, 1.75, 0.035, 0.014), IRON)
    forge.add(groundBand(1.625, 1.675, 0.039, 0.004), SAPPHIRE, { polished: true })
    for (const r of [1.552, 1.748]) forge.add(new THREE.TorusGeometry(r, 0.015, 6, 96), GOLD, { flat: false, polished: true, move: at(0, 0.032, 0, [HALF_PI, 0, 0]) })
    around(24, (a, i) => {
      if (i % 3) { forge.add(new THREE.OctahedronGeometry(0.02, 1), GOLD, { polished: true, move: onGround(a, 1.65, 0.04) }); return }
      // A cut sapphire in a gold setting, its long side along the ring.
      forge.add(new THREE.CylinderGeometry(0.075, 0.085, 0.05, 8), GOLD, { polished: true, move: onGround(a, 1.65, 0.028, [0.95, 1, 1.45]) })
      forge.add(new THREE.CylinderGeometry(0.03, 0.062, 0.03, 8), SAPPHIRE, { polished: true, move: onGround(a, 1.65, 0.064, [0.95, 1, 1.45]) })
    })
  },
}

// ── Terminal ────────────────────────────────────────────────────────────────────────────────────────

export const STONE: Tint = [0.12, 0.2, 0.14]
export const BRONZE: Tint = [0.22, 1.35, 0.52]
export const RUNE_BLUE: Tint = [0.45, 3.8, 1.45]

/** Glowing cuts down each of the four sides of a square stone bar: a line, broken by diamonds. */
function cuts(forge: Forge, tint: Tint, y0: number, y1: number, half: number): void {
  const count = Math.max(1, Math.round((y1 - y0) / 0.1))
  for (let side = 0; side < 4; side++) {
    const turn = at(0, 0, 0, [0, side * HALF_PI, 0])
    forge.add(new THREE.BoxGeometry(half * 0.42, y1 - y0, 0.004), tint, { polished: true, move: turn.clone().multiply(at(0, (y0 + y1) / 2, half)) })
    for (let i = 0; i < count; i++) forge.add(new THREE.BoxGeometry(half * 1.05, half * 1.05, 0.006), tint, { polished: true, move: turn.clone().multiply(at(0, y0 + ((i + 0.5) / count) * (y1 - y0), half, [0, 0, 0], [1, 1, 1])).multiply(at(0, 0, 0, [0, 0, Math.PI / 4])) })
  }
}

/** Sixteen marks from the old futhark, as strokes in a box 1 wide and 1.6 high. */
const RUNES: number[][][] = [
  [[0.2, 0, 0.2, 1.6], [0.2, 0.9, 0.8, 1.5], [0.2, 0.5, 0.8, 1.1]], [[0.2, 0, 0.2, 1.6], [0.2, 1.6, 0.8, 1], [0.8, 1, 0.8, 0]],
  [[0.3, 0, 0.3, 1.6], [0.3, 1.2, 0.8, 0.8], [0.8, 0.8, 0.3, 0.4]], [[0.2, 0, 0.2, 1.6], [0.2, 1.6, 0.8, 1.2], [0.2, 1.1, 0.8, 0.7]],
  [[0.2, 0, 0.2, 1.6], [0.2, 1.6, 0.8, 1.2], [0.8, 1.2, 0.2, 0.8], [0.2, 0.8, 0.8, 0]], [[0.8, 1.5, 0.2, 0.8], [0.2, 0.8, 0.8, 0.1]],
  [[0.1, 0, 0.9, 1.6], [0.9, 0, 0.1, 1.6]], [[0.2, 0, 0.2, 1.6], [0.2, 1.6, 0.8, 1.2], [0.8, 1.2, 0.2, 0.8]],
  [[0.1, 0, 0.1, 1.6], [0.9, 0, 0.9, 1.6], [0.1, 1.1, 0.9, 0.6]], [[0.5, 0, 0.5, 1.6], [0.2, 1, 0.8, 0.6]],
  [[0.5, 0, 0.5, 1.6], [0.5, 0.9, 0.1, 1.5], [0.5, 0.9, 0.9, 1.5]], [[0.8, 1.6, 0.2, 1], [0.2, 1, 0.8, 0.6], [0.8, 0.6, 0.2, 0]],
  [[0.5, 0, 0.5, 1.6], [0.5, 1.6, 0.1, 1.1], [0.5, 1.6, 0.9, 1.1]], [[0.1, 0, 0.1, 1.6], [0.9, 0, 0.9, 1.6], [0.1, 1.6, 0.9, 0.9], [0.9, 1.6, 0.1, 0.9]],
  [[0.2, 0, 0.2, 1.6], [0.2, 1.6, 0.8, 1.1]], [[0.5, 1.6, 0.1, 1], [0.1, 1, 0.5, 0.5], [0.5, 0.5, 0.9, 1], [0.9, 1, 0.5, 1.6], [0.5, 0.5, 0.1, 0], [0.5, 0.5, 0.9, 0]],
]

const terminal: GizmoLook = {
  axis: { X: [5, 0.22, 0.12], Y: [0.2, 3.6, 0.5], Z: [0.25, 1.05, 6] },
  pane: { XY: [6, 3.4, 0.25], YZ: [0.2, 3.4, 4], XZ: [2.8, 0.3, 4.2] },
  bar(forge, tint, y1) {
    forge.add(new THREE.BoxGeometry(0.042, y1 - 0.2, 0.042), STONE, { move: at(0, (y1 + 0.2) / 2, 0) })
    cuts(forge, tint, 0.26, y1 - 0.03, 0.021)
    forge.add(new THREE.BoxGeometry(0.05, 0.03, 0.05), BRONZE, { polished: true, move: at(0, 0.225, 0) })
  },
  head(forge, tint, place) {
    const side = place.clone().multiply(at(0, 0, 0, [0, Math.PI / 4, 0]))
    forge.add(turned([[0, -0.03], [0.05, -0.03], [0.074, 0.01], [0.074, 0.05], [0.066, 0.065], [0, 0.065]], 4), STONE, { move: side })
    forge.add(turned([[0, 0.06], [0.071, 0.06], [0.071, 0.08], [0, 0.08]], 4), BRONZE, { polished: true, move: side })
    forge.add(turned([[0, 0.078], [0.062, 0.078], [0.052, 0.13], [0, 0.3]], 4), tint, { polished: true, move: side })
  },
  cube(forge, tint, y, whole) {
    const size = whole ? 0.115 : 0.14
    forge.add(new THREE.BoxGeometry(size * 0.93, size * 0.93, size * 0.93), tint, { polished: true, move: at(0, y, 0) })
    cage(forge, size, size * 0.22, y, whole ? BRONZE : STONE)
    if (!whole) corners(forge, size, size * 0.22, y, () => new THREE.BoxGeometry(size * 0.25, size * 0.25, size * 0.25), BRONZE)
  },
  square(forge, tint, size, middle) {
    const bar = size * 0.15
    frame(forge, size, bar, 0.04, middle, STONE)
    for (const a of [-1, 1]) for (const b of [-1, 1]) forge.add(new THREE.BoxGeometry(bar * 1.05, bar * 1.05, 0.046), BRONZE, { polished: true, move: at(middle + a * (size - bar) / 2, middle + b * (size - bar) / 2, 0) })
    forge.add(new THREE.BoxGeometry(size - bar * 2, size - bar * 2, 0.012), clear(tint, 0.85), { polished: true, move: at(middle, middle, 0) })
  },
  ring(forge, tint) {
    // Square stone, a glowing groove down the middle of each side.
    const radii = Array.from({ length: 16 }, (_, k) => 0.03 / Math.max(Math.abs(Math.cos((k / 16) * Math.PI * 2)), Math.abs(Math.sin((k / 16) * Math.PI * 2))))
    const glow = (k: number) => k % 4 === 0 || k % 4 === 3
    forge.add(halfTube(radii, k => !glow(k)), STONE).add(halfTube(radii, glow), tint, { polished: true })
    for (const end of [-1, 1]) forge.add(new THREE.BoxGeometry(0.075, 0.075, 0.075), BRONZE, { polished: true, move: at(0, end, 0) })
    forge.add(new THREE.BoxGeometry(0.085, 0.13, 0.085), STONE, { move: at(0, 0, 1) })
    for (const y of [-0.055, 0.055]) forge.add(new THREE.BoxGeometry(0.093, 0.022, 0.093), BRONZE, { polished: true, move: at(0, y, 1) })
    forge.add(new THREE.OctahedronGeometry(0.05, 0), tint, { polished: true, move: at(0, 0, 1, [0, 0, 0], [1.15, 0.8, 1.15]) })
  },
  outerRing(forge) {
    forge.add(new THREE.TorusGeometry(1.25, 0.015, 4, 96), BRONZE, { polished: true })
    around(4, a => forge.add(new THREE.BoxGeometry(0.07, 0.07, 0.05), STONE, { move: at(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0, [0, 0, a]) }))
  },
  middle(forge) {
    forge.add(new THREE.OctahedronGeometry(0.09, 0), [2.4, 2.2, 1.7], { polished: true })
    for (const turn of [[0, 0, 0], [HALF_PI, 0, 0]] as const) forge.add(new THREE.TorusGeometry(0.066, 0.01, 4, 4), BRONZE, { polished: true, move: at(0, 0, 0, [turn[0], turn[1], turn[2]]) })
  },
  ground(forge) {
    // Sixteen worn stones, none quite like its neighbour, each with its own rune.
    let seed = 45154
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    forge.add(new THREE.TorusGeometry(1.65, 0.02, 4, 96), BRONZE, { polished: true, move: at(0, 0.012, 0, [HALF_PI, 0, 0]) })
    around(16, (a, i) => {
      const stone = new THREE.BoxGeometry(0.26, 0.055, 0.53, 2, 1, 5)
      const p = stone.getAttribute('position')
      const worn = new Map<string, [number, number, number]>()
      for (let v = 0; v < p.count; v++) {
        const key = [p.getX(v), p.getY(v), p.getZ(v)].map(n => n.toFixed(3)).join()
        const rim = Math.abs(p.getX(v)) > 0.12 || Math.abs(p.getZ(v)) > 0.26
        if (!worn.has(key)) worn.set(key, [(random() - 0.5) * 0.03, rim && p.getY(v) > 0 ? -random() * 0.022 : 0, (random() - 0.5) * 0.03])
        const [dx, dy, dz] = worn.get(key)!
        // Bent to the ring: the outer side is longer than the inner one.
        p.setXYZ(v, p.getX(v) + dx - (p.getZ(v) ** 2) / 3.3, p.getY(v) + dy, p.getZ(v) * (1 + p.getX(v) / 1.65) + dz)
      }
      const shade = 0.82 + random() * 0.36
      forge.add(stone, bright(STONE, shade), { move: onGround(a, 1.65, 0.02 + random() * 0.008) })
      const place = onGround(a, 1.65, 0.0525).multiply(at(0, 0, 0, [0, -HALF_PI, 0]))
      for (const [x0, y0, x1, y1] of RUNES[i % RUNES.length]) {
        const [dx, dz] = [(x1 - x0) * 0.105, (y0 - y1) * 0.105]
        forge.add(new THREE.BoxGeometry(Math.hypot(dx, dz) + 0.012, 0.012, 0.016), RUNE_BLUE, { polished: true, move: place.clone().multiply(at(((x0 + x1) / 2 - 0.5) * 0.105, 0, (0.8 - (y0 + y1) / 2) * 0.105, [0, -Math.atan2(dz, dx), 0])) })
      }
    })
  },
}

// ── Parchment ───────────────────────────────────────────────────────────────────────────────────────

export const WOOD: Tint = [1.25, 0.62, 0.25]
export const DARK_WOOD: Tint = [0.62, 0.27, 0.1]
export const BRASS: Tint = [1.95, 1.3, 0.42]
export const WOAD: Tint = [0.12, 0.55, 1.7]

const parchment: GizmoLook = {
  axis: { X: [2.4, 0.13, 0.08], Y: [0.2, 1.25, 0.2], Z: [0.12, 0.5, 2.3] },
  pane: { XY: [4.2, 2.4, 0.25], YZ: [0.2, 1.9, 2.2], XZ: [1.5, 0.2, 1.6] },
  bar(forge, tint, y1) {
    // A turned spindle: wooden beads at both ends, the painted part between them.
    const [a, b] = [0.34, y1 - 0.13]
    forge.add(turned([[0.004, 0.2], [0.018, 0.2], [0.028, 0.222], [0.018, 0.246], [0.014, 0.252], [0.024, 0.275], [0.026, 0.29], [0.016, 0.32], [0.014, a]], 14), WOOD, { flat: false })
    forge.add(turned([[0.014, a], [0.0205, a + 0.012], [0.024, (a + b) / 2], [0.0205, b - 0.012], [0.014, b]], 14), tint, { flat: false, polished: true })
    forge.add(turned([[0.014, b], [0.016, b + 0.02], [0.026, b + 0.05], [0.024, b + 0.065], [0.014, b + 0.085], [0.02, b + 0.1], [0.02, y1]], 14), WOOD, { flat: false })
    for (const y of [a, b]) forge.add(collar(y, 0.022, 0.018, 14), BRASS, { flat: false, polished: true })
  },
  head(forge, tint, place) {
    forge.add(turned([[0.004, -0.03], [0.03, -0.03], [0.055, 0], [0.066, 0.022], [0.066, 0.034], [0.05, 0.045], [0.004, 0.045]], 16), WOOD, { flat: false, move: place })
    forge.add(turned([[0.004, 0.04], [0.062, 0.043], [0.056, 0.09], [0.02, 0.222]], 16), tint, { flat: false, polished: true, move: place })
    forge.add(turned([[0.004, 0.214], [0.026, 0.214], [0.024, 0.226], [0.018, 0.236], [0, 0.3]], 16), BRASS, { flat: false, polished: true, move: place })
  },
  cube(forge, tint, y, whole) {
    const size = whole ? 0.112 : 0.135
    forge.add(new THREE.BoxGeometry(size * 0.9, size * 0.9, size * 0.9), tint, { polished: true, move: at(0, y, 0) })
    cage(forge, size, size * 0.18, y, whole ? DARK_WOOD : WOOD)
    corners(forge, size, size * 0.18, y, () => nail(size * 0.115), BRASS)
  },
  square(forge, tint, size, middle) {
    const bar = size * 0.13
    frame(forge, size, bar, 0.034, middle, WOOD)
    for (const a of [-1, 1]) for (const b of [-1, 1]) forge.add(ball(bar * 0.42), BRASS, { flat: false, polished: true, move: at(middle + a * (size - bar) / 2, middle + b * (size - bar) / 2, 0, [0, 0, 0], [1, 1, 1.3]) })
    forge.add(new THREE.BoxGeometry(size - bar * 2, size - bar * 2, 0.012), clear(tint, 0.85), { polished: true, move: at(middle, middle, 0) })
  },
  ring(forge, tint) {
    // A bent hoop: painted along its four sides, bare wood between.
    const radii = Array.from({ length: 16 }, () => 0.032)
    const paint = (k: number) => k % 4 === 0 || k % 4 === 3
    forge.add(halfTube(radii, k => !paint(k)), WOOD).add(halfTube(radii.map(r => r * 1.02), paint), tint, { polished: true })
    for (const end of [-1, 1]) forge.add(ball(0.045), BRASS, { flat: false, polished: true, move: at(0, end, 0) })
    forge.add(turned([[0.004, -0.07], [0.04, -0.07], [0.05, -0.045], [0.056, 0], [0.05, 0.045], [0.04, 0.07], [0.004, 0.07]], 16), WOOD, { flat: false, move: at(0, 0, 1) })
    for (const y of [-0.05, 0.05]) forge.add(collar(y, 0.054, 0.02), BRASS, { flat: false, polished: true, move: at(0, 0, 1) })
    forge.add(ball(0.03), tint, { flat: false, polished: true, move: at(0, 0, 1.045) })
  },
  outerRing(forge) {
    forge.add(new THREE.TorusGeometry(1.25, 0.015, 8, 96), WOOD, { flat: false })
    around(4, a => forge.add(ball(0.034), BRASS, { flat: false, polished: true, move: at(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0) }))
  },
  middle(forge) {
    forge.add(ball(0.066), [2.1, 1.75, 1.15], { flat: false, polished: true })
    for (const turn of [[HALF_PI, 0, 0], [0, 0, 0], [0, HALF_PI, 0]] as const) forge.add(new THREE.TorusGeometry(0.067, 0.008, 6, 24), BRASS, { flat: false, polished: true, move: at(0, 0, 0, [turn[0], turn[1], turn[2]]) })
  },
  ground(forge) {
    // A barrel hoop laid flat: eight staves of wood with dark joints, a woad-blue line, brass nails.
    forge.add(groundBand(1.53, 1.77, 0.034, 0.012), WOOD)
    forge.add(groundBand(1.62, 1.68, 0.038, 0.003), WOAD, { polished: true })
    for (const [r0, r1] of [[1.606, 1.618], [1.682, 1.694]]) forge.add(groundBand(r0, r1, 0.04, 0.003), BRASS, { polished: true })
    around(8, a => {
      const joint = a + Math.PI / 8
      forge.add(new THREE.BoxGeometry(0.245, 0.01, 0.075), DARK_WOOD, { move: onGround(joint, 1.65, 0.0405) })
      for (const r of [1.565, 1.735]) forge.add(nail(0.017), BRASS, { flat: false, polished: true, move: onGround(joint, r, 0.046) })
      forge.add(ball(0.04), BRASS, { flat: false, polished: true, move: onGround(a, 1.65, 0.036, [1, 0.7, 1]) })
      forge.add(ball(0.026), WOAD, { flat: false, polished: true, move: onGround(a, 1.65, 0.054, [1, 0.8, 1]) })
      for (const step of [-1, 1]) forge.add(nail(0.012), BRASS, { flat: false, polished: true, move: onGround(a + step * 0.19, 1.735, 0.036) }).add(nail(0.012), BRASS, { flat: false, polished: true, move: onGround(a + step * 0.19, 1.565, 0.036) })
    })
  },
}

// ── Glass ───────────────────────────────────────────────────────────────────────────────────────────
// The light inside comes first in each shape, the clear shell after it: pieces of one shape are drawn in this order.

export const CLEAR: Tint = [2.1, 2.4, 2.7]
export const ICE: Tint = [1, 4.2, 8]

export const shell = (tint: Tint, alpha: number): Tint => [tint[0] * 0.42 + 0.45, tint[1] * 0.42 + 0.5, tint[2] * 0.42 + 0.55, alpha]

const glass: GizmoLook = {
  axis: { X: [10, 0.5, 0.75], Y: [0.45, 7, 1.3], Z: [0.5, 2.6, 12] },
  pane: { XY: [10, 7, 0.8], YZ: [0.5, 7, 8.5], XZ: [6, 0.8, 9] },
  bar(forge, tint, y1) {
    forge.add(new THREE.CylinderGeometry(0.0125, 0.0125, y1 - 0.21, 6), tint, { polished: true, move: at(0, (y1 + 0.21) / 2, 0) })
    forge.add(turned([[0, 0.2], [0.016, 0.21], [0.023, 0.235], [0.023, y1 - 0.02], [0.016, y1], [0, y1]], 6), shell(tint, 0.5), { polished: true })
  },
  head(forge, tint, place) {
    forge.add(pointedGem(0.04, 0.075, 0.24, 0.034, 6), tint, { polished: true, move: place })
    forge.add(pointedGem(-0.01, 0.065, 0.3, 0.068, 6), shell(tint, 0.5), { polished: true, move: place })
    forge.add(turned([[0.02, -0.02], [0.046, -0.012], [0.046, 0.006], [0.02, 0.014]], 6), clear(CLEAR, 0.85), { polished: true, move: place })
  },
  cube(forge, tint, y, whole) {
    const size = whole ? 0.115 : 0.138
    forge.add(new THREE.BoxGeometry(size * 0.52, size * 0.52, size * 0.52), tint, { polished: true, move: at(0, y, 0) })
    forge.add(new THREE.BoxGeometry(size * 0.96, size * 0.96, size * 0.96), shell(tint, whole ? 0.3 : 0.45), { polished: true, move: at(0, y, 0) })
    cage(forge, size, size * 0.07, y, clear(CLEAR, 0.9), { polished: true })
  },
  square(forge, tint, size, middle) {
    const bar = size * 0.05
    frame(forge, size, bar, 0.022, middle, clear(CLEAR, 0.95), { polished: true })
    forge.add(new THREE.BoxGeometry(size * 0.42, size * 0.42, 0.014), tint, { polished: true, move: at(middle, middle, 0, [0, 0, Math.PI / 4]) })
    forge.add(new THREE.BoxGeometry(size - bar * 2, size - bar * 2, 0.018), shell(tint, 0.45), { polished: true, move: at(middle, middle, 0) })
  },
  ring(forge, tint) {
    forge.add(halfTube(Array.from({ length: 6 }, () => 0.017), () => true), tint, { polished: true })
    for (const end of [-1, 1]) forge.add(new THREE.OctahedronGeometry(0.05, 0), clear(CLEAR, 0.95), { polished: true, move: at(0, end, 0) })
    forge.add(new THREE.OctahedronGeometry(0.036, 0), tint, { polished: true, move: at(0, 0, 1, [0, 0, 0], [1, 1.5, 1]) })
    forge.add(halfTube(Array.from({ length: 8 }, () => 0.031), () => true), shell(tint, 0.4), { polished: true })
    forge.add(new THREE.OctahedronGeometry(0.068, 0), shell(tint, 0.5), { polished: true, move: at(0, 0, 1, [0, 0, 0], [1, 1.5, 1]) })
  },
  outerRing(forge) {
    forge.add(new THREE.TorusGeometry(1.25, 0.01, 6, 96), clear(CLEAR, 0.8), { flat: false, polished: true })
    around(4, a => forge.add(new THREE.OctahedronGeometry(0.045, 0), clear(CLEAR, 0.95), { polished: true, move: at(Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0) }))
  },
  middle(forge) {
    forge.add(new THREE.OctahedronGeometry(0.045, 0), [3, 3.3, 3.6], { polished: true })
    forge.add(new THREE.OctahedronGeometry(0.098, 0), clear(CLEAR, 0.45), { polished: true })
  },
  ground(forge) {
    forge.add(new THREE.TorusGeometry(1.65, 0.014, 6, 96), ICE, { flat: false, polished: true, move: at(0, 0.02, 0, [HALF_PI, 0, 0]) })
    around(24, (a, i) => {
      const big = i % 6 === 0
      forge.add(new THREE.OctahedronGeometry(big ? 0.045 : 0.02, 0), ICE, { polished: true, move: onGround(a, 1.65, big ? 0.05 : 0.03, [1, 1, big ? 2 : 1.6]) })
    })
    forge.add(groundBand(1.56, 1.74, 0.04, 0.02), shell(ICE, 0.32), { polished: true })
    for (const r of [1.56, 1.74]) forge.add(new THREE.TorusGeometry(r, 0.007, 6, 96), clear(CLEAR, 0.9), { flat: false, polished: true, move: at(0, 0.022, 0, [HALF_PI, 0, 0]) })
    around(4, a => forge.add(new THREE.OctahedronGeometry(0.085, 0), shell(ICE, 0.5), { polished: true, move: onGround(a, 1.65, 0.05, [1, 0.9, 1.9]) }))
  },
}

export const GIZMO_LOOKS: Record<MenuStyleId, GizmoLook> = { forged, terminal, parchment, glass }
