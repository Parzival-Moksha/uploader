// Little pictures of the three /powerpoint layouts in the two looks (Architect, 15 Dec 2026).
// They are drawn from the REAL layout: slidesToGalleryWorld places seven slides exactly as the builder would, and this projects
// those boards through a small pinhole camera into an SVG. So the picture on the card is the gallery you will get, not an artist's guess.

import { slidesToGalleryWorld, type SlideLayoutKind, type SlideStyle } from '@/lib/slide-gallery'

type Vec = [number, number, number]

const W = 320
const H = 190
const FOCAL = 250
const ASPECT = 16 / 9

/** Where the little camera stands for each layout, and where it looks (pitch down in radians). */
const CAMERAS: Record<SlideLayoutKind, { at: Vec; pitch: number; focal: number; slides: number }> = {
  circle: { at: [0, 10, 18], pitch: 0.36, focal: 140, slides: 9 },
  alley: { at: [0, 3.6, 12], pitch: 0.16, focal: 150, slides: 12 },
  zigzag: { at: [0, 6, 11], pitch: 0.26, focal: 150, slides: 9 },
}

function project(point: Vec, camera: { at: Vec; pitch: number; focal: number }): [number, number, number] | null {
  const dx = point[0] - camera.at[0]
  const dy = point[1] - camera.at[1]
  const dz = point[2] - camera.at[2]
  const sin = Math.sin(camera.pitch)
  const cos = Math.cos(camera.pitch)
  const depth = -dy * sin - dz * cos
  if (depth < 0.4) return null
  const up = dy * cos - dz * sin
  return [W / 2 + (camera.focal * dx) / depth, H * 0.5 - (camera.focal * up) / depth, depth]
}

function turn(local: Vec, yaw: number): Vec {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return [local[0] * c + local[2] * s, local[1], -local[0] * s + local[2] * c]
}

function points(list: Array<[number, number] | null>): string {
  return list.filter((p): p is [number, number] => p !== null).map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
}

/** A deterministic scatter of stars (no Math.random: the picture must be the same on the server and in the browser). */
function starDots(): Array<{ x: number; y: number; r: number }> {
  let seed = 7
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  return Array.from({ length: 46 }, () => ({ x: next() * W, y: next() * H * 0.62, r: 0.4 + next() * 1.1 }))
}
const STARS = starDots()

export function LayoutPreview({ layout, style }: { layout: SlideLayoutKind; style: SlideStyle }) {
  const camera = CAMERAS[layout]
  const world = slidesToGalleryWorld(Array.from({ length: camera.slides }, (_, index) => ({ url: `/${index}`, width: 1600, height: 900 })), style, 'preview', layout)
  const stars = style === 'stars'
  const horizon = project([0, camera.at[1], -4000], camera)
  const horizonY = horizon ? Math.min(H * 0.8, Math.max(H * 0.2, horizon[1])) : H * 0.4

  const boards = world.catalogPlacements.map((placement, index) => {
    const height = typeof placement.scale === 'number' ? placement.scale : world.layout.boardHeight
    const width = height * ASPECT
    const yaw = placement.rotation?.[1] ?? 0
    const base = placement.position
    const corner = (lx: number, ly: number): [number, number, number] | null => {
      const offset = turn([lx, ly, 0], yaw)
      return project([base[0] + offset[0], base[1] + offset[1], base[2] + offset[2]], camera)
    }
    // Four corners and the points inside them (bilinear), so the title bar and text lines sit ON the board in perspective.
    const c = [corner(-width / 2, 0), corner(width / 2, 0), corner(width / 2, height), corner(-width / 2, height)]
    if (c.some(p => p === null)) return null
    const [bl3, br3, tr3, tl3] = c as Array<[number, number, number]>
    const bl: [number, number] = [bl3[0], bl3[1]], br: [number, number] = [br3[0], br3[1]], tr: [number, number] = [tr3[0], tr3[1]], tl: [number, number] = [tl3[0], tl3[1]]
    const at = (u: number, v: number): [number, number] => [
      (bl[0] * (1 - u) + br[0] * u) * (1 - v) + (tl[0] * (1 - u) + tr[0] * u) * v,
      (bl[1] * (1 - u) + br[1] * u) * (1 - v) + (tl[1] * (1 - u) + tr[1] * u) * v,
    ]
    const depth = (bl3[2] + br3[2] + tr3[2] + tl3[2]) / 4
    return { index, depth, bl, br, tr, tl, at }
  }).filter((board): board is NonNullable<typeof board> => board !== null).sort((a, b) => Math.round(b.depth * 20) - Math.round(a.depth * 20) || a.index - b.index)

  // The ground under it: a daylight lawn, or the glowing platform of the starry look.
  const platform = (() => {
    const ring = world.craftedScenes.find(scene => scene.id === 'slides-platform')
    if (!ring) return null
    const first = ring.objects[0]
    const centre = ring.position
    if (first.type === 'cylinder') {
      const radius = (first.scale as Vec)[0]
      return Array.from({ length: 48 }, (_, i) => {
        const a = (i / 48) * Math.PI * 2
        const p = project([centre[0] + Math.cos(a) * radius, 0, centre[2] + Math.sin(a) * radius], camera)
        return p ? [p[0], p[1]] as [number, number] : null
      })
    }
    const [width, , length] = first.scale as Vec
    return [[-width / 2, -length / 2], [width / 2, -length / 2], [width / 2, length / 2], [-width / 2, length / 2]].map(([x, z]) => {
      const p = project([centre[0] + x, 0, centre[2] + z], camera)
      return p ? [p[0], p[1]] as [number, number] : null
    })
  })()

  const id = `lp-${layout}-${style}`
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${layout} layout preview`} style={{ display: 'block', width: '100%', height: 'auto', borderRadius: 10 }}>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          {stars ? <><stop offset="0" stopColor="#05060f" /><stop offset="1" stopColor="#1a1448" /></> : <><stop offset="0" stopColor="#5aa9f0" /><stop offset="1" stopColor="#cfe9ff" /></>}
        </linearGradient>
        <linearGradient id={`${id}-ground`} x1="0" y1="0" x2="0" y2="1">
          {stars ? <><stop offset="0" stopColor="#0d0f2a" /><stop offset="1" stopColor="#05060f" /></> : <><stop offset="0" stopColor="#7cc065" /><stop offset="1" stopColor="#3f8a4a" /></>}
        </linearGradient>
        <linearGradient id={`${id}-title`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#22d3ee" /><stop offset="1" stopColor="#a78bfa" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${id}-sky)`} />
      {stars && STARS.map((star, i) => <circle key={i} cx={star.x} cy={star.y} r={star.r} fill="#e8edff" opacity={0.35 + (i % 4) * 0.15} />)}
      <rect y={horizonY} width={W} height={H - horizonY} fill={`url(#${id}-ground)`} />
      {platform && <polygon points={points(platform)} fill={stars ? "#0b1020" : "#d8d2c4"} stroke={stars ? "#7dd3fc" : "#a39a86"} strokeWidth={1.6} opacity={0.95} />}
      {boards.map(board => {
        const rail = board.at
        return (
          <g key={board.index}>
            {/* soft shadow / glow under it */}
            <polygon points={points([board.bl, board.br, [board.br[0], board.br[1] + 3], [board.bl[0], board.bl[1] + 3]])} fill={stars ? '#7dd3fc' : '#1d3b22'} opacity={stars ? 0.7 : 0.35} />
            <polygon points={points([board.bl, board.br, board.tr, board.tl])} fill="#f8fafc" stroke={stars ? '#7dd3fc' : '#6b4a2b'} strokeWidth={stars ? 1 : 1.6} />
            <polygon points={points([rail(0.07, 0.9), rail(0.93, 0.9), rail(0.93, 0.7), rail(0.07, 0.7)])} fill={`url(#${id}-title)`} />
            <polygon points={points([rail(0.07, 0.56), rail(0.7, 0.56), rail(0.7, 0.49), rail(0.07, 0.49)])} fill="#94a3b8" />
            <polygon points={points([rail(0.07, 0.38), rail(0.82, 0.38), rail(0.82, 0.31), rail(0.07, 0.31)])} fill="#cbd5e1" />
            <polygon points={points([rail(0.07, 0.2), rail(0.5, 0.2), rail(0.5, 0.13), rail(0.07, 0.13)])} fill="#cbd5e1" />
          </g>
        )
      })}
    </svg>
  )
}
