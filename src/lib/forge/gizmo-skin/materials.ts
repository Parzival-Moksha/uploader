// ░▒▓ GIZMO SKINS, THE SURFACES — one shader, two small pictures per style, made here (Battlemage, 24 Dec) ▓▒░
// A matcap (a picture of a lit ball) gives the shine, so the gizmo looks the same by day, by night and in a world
// without a sky to mirror. The pictures are worked out in code: nothing to download, nothing that can fail to load.

import * as THREE from 'three'
import type { MenuStyleId } from '../../ui-kit/menu-look'

const SIZE = 128
type Rgb = [number, number, number]

const smooth = (from: number, to: number, x: number) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t) }

function picture(tiled: boolean, shade: (u: number, v: number) => Rgb): THREE.DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const colour = shade((x + 0.5) / SIZE, (y + 0.5) / SIZE)
    for (let k = 0; k < 3; k++) data[(y * SIZE + x) * 4 + k] = Math.round(Math.min(1, Math.max(0, colour[k])) * 255)
    data[(y * SIZE + x) * 4 + 3] = 255
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = tiled ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter
  texture.generateMipmaps = tiled
  if (tiled) { texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.anisotropy = 4 }
  texture.needsUpdate = true
  return texture
}

/** The lit ball: x to the right, y up, z towards you; `key` is how squarely it faces the main light, up on the left. */
const litBall = (shade: (x: number, y: number, z: number, key: number) => Rgb) => picture(false, (u, v) => {
  const x = u * 2 - 1
  const y = v * 2 - 1
  const z = Math.sqrt(Math.max(0, 1 - x * x - y * y))
  return shade(x, y, z, Math.max(0, x * -0.45 + y * 0.68 + z * 0.58))
})

/** Repeatable noise: 0..1 on a lattice of `across` by `along` cells that joins up at the edges. */
function noise(seed: number): (u: number, v: number, across: number, along: number) => number {
  const at = (x: number, y: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s) }
  return (u, v, across, along) => {
    const [x, y] = [u * across, v * along]
    const [x0, y0] = [Math.floor(x), Math.floor(y)]
    const [fx, fy] = [smooth(0, 1, x - x0), smooth(0, 1, y - y0)]
    const cell = (dx: number, dy: number) => at((x0 + dx) % across, (y0 + dy) % along)
    return (cell(0, 0) * (1 - fx) + cell(1, 0) * fx) * (1 - fy) + (cell(0, 1) * (1 - fx) + cell(1, 1) * fx) * fy
  }
}

/** A tiling detail picture. Its first corner stays white, for the pieces that carry no detail. */
const detail = (seed: number, shade: (u: number, v: number, n: ReturnType<typeof noise>) => number) => {
  const n = noise(seed)
  return picture(true, (u, v) => { if (u < 0.08 && v < 0.08) return [1, 1, 1]; const s = shade(u, v, n); return [s, s, s] })
}

const SURFACES: Record<MenuStyleId, { ball: () => THREE.DataTexture; detail: () => THREE.DataTexture }> = {
  // Polished metal in a forge: a window up on the left, a warm glow from below right. File marks across the bar.
  forged: {
    ball: () => litBall((x, y, z, key) => {
      const fire = smooth(0.35, 1, x * 0.55 - y * 0.62 + (1 - z) * 0.45) * 0.42
      const light = 0.16 + key * 0.34 + smooth(-0.15, 0.95, y) * 0.34 + smooth(0.72, 1, 1 - z) * 0.16 + smooth(0.66, 0.95, key) * 0.4
      return [light + fire, light * 0.985 + fire * 0.6, light * 0.98 + fire * 0.25]
    }),
    detail: () => detail(3, (u, v, n) => 0.7 + 0.22 * n(0, v, 1, SIZE) + 0.08 * n(u, v, SIZE, SIZE)),
  },
  // Dry stone under an open sky: soft light, no shine. Pits and pale worn patches.
  rune: {
    ball: () => litBall((_x, y, z, key) => {
      const light = 0.3 + key * 0.5 + smooth(-0.4, 1, y) * 0.16 - smooth(0.6, 1, 1 - z) * 0.1
      return [light * 0.98, light * 0.99, light * 1.03]
    }),
    detail: () => detail(11, (u, v, n) => 0.6 + 0.24 * n(u, v, 6, 6) + 0.16 * n(u, v, 24, 24) + 0.1 * n(u, v, 64, 64) - 0.42 * smooth(0.76, 0.95, n(u, v, 32, 32))),
  },
  // Waxed wood by candlelight: warm, a broad soft shine. Grain along the piece.
  parchment: {
    ball: () => litBall((x, y, z, key) => {
      const light = 0.24 + key * 0.46 + smooth(-0.3, 1, y) * 0.16 + smooth(0.8, 0.99, key) * 0.22
      const warm = smooth(0.4, 1, x * 0.5 - y * 0.5 + (1 - z) * 0.5) * 0.16
      return [light * 1.03 + warm, light * 0.985 + warm * 0.55, light * 0.92 + warm * 0.2]
    }),
    detail: () => detail(23, (u, v, n) => {
      const wave = u * 9 + 1.6 * n(u, v, 4, 2)
      return 0.62 + 0.26 * (0.5 + 0.5 * Math.sin(wave * Math.PI * 2)) * (0.6 + 0.4 * n(u, v, 24, 2)) + 0.14 * n(u, v, 64, 4)
    }),
  },
  // Crystal: dark in the middle, bright where it turns away, two hard lights. No detail.
  glass: {
    ball: () => litBall((x, y, z, key) => {
      const light = 0.5 + smooth(0.25, 1, 1 - z) * 0.4 + smooth(0.8, 0.9, key) * 0.6 + smooth(0.86, 0.96, x * 0.6 - y * 0.6 + z * 0.5) * 0.4 + smooth(-0.2, 1, y) * 0.16
      return [light * 0.97, light, light * 1.03]
    }),
    detail: () => detail(0, () => 1),
  },
}

const pictures = new Map<MenuStyleId, { matcap: THREE.DataTexture; map: THREE.DataTexture }>()

function surface(style: MenuStyleId): THREE.MeshMatcapMaterial {
  let own = pictures.get(style)
  if (!own) pictures.set(style, own = { matcap: SURFACES[style].ball(), map: SURFACES[style].detail() })
  return new THREE.MeshMatcapMaterial({ ...own, vertexColors: true, transparent: true, side: THREE.FrontSide, fog: false, toneMapped: false })
}

/**
 * One material per handle: three-stdlib lights a handle up by changing its material's colour, so two handles that
 * share one would light up together. All of them, in every style, share one shader.
 */
export function gizmoMaterial(style: MenuStyleId): THREE.MeshMatcapMaterial {
  const material = surface(style)
  // The library mixes a lit handle towards white: from full white there would be nothing to see.
  material.color.setScalar(0.62)
  return drawnInFront(material)
}

/**
 * Its own depth, always in front: the thing sorts within itself (a solid ring must hide its own back) and still shows
 * through walls, because it is squeezed into the nearest hundredth of the depth range.
 */
export function drawnInFront<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  gl_Position.z = gl_Position.z * 0.01 - gl_Position.w * 0.99;')
  }
  material.customProgramCacheKey = () => 'oasis-gizmo-skin'
  return material
}

/** The ring on the ground: the same surface, standing in the world like anything else. */
export function groundRingMaterial(style: MenuStyleId): THREE.MeshMatcapMaterial {
  const material = surface(style)
  material.color.setScalar(0.62)
  return material
}
