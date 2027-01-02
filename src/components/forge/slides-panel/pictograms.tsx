'use client'

// The pictograms of the PowerPoint panel (the owner, 1 Jan: "don't give me text, bro. Give me a pictogram").
// One line weight, the kit's own colour (currentColor) and its accent. A line-up is drawn from above: small boards, the walker as a dot.

import type { ReactNode } from 'react'

import { layoutSlide, type AlignmentId } from '@/lib/powerpoint-presets'

const ACCENT = 'var(--kit-accent, #f5c96a)'

function Svg({ children, label, box = '0 0 64 40' }: { children: ReactNode; label?: string; box?: string }) {
  return (
    <svg viewBox={box} className="block h-full w-full" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {children}
    </svg>
  )
}

/** From above, with the real numbers of the line-up: what the picture shows is what the world does. */
export function LineupIcon({ id }: { id: AlignmentId }) {
  const count = id === 'straight-gallery' || id === 'alley-45' ? 5 : 8
  const poses = Array.from({ length: count }, (_, index) => layoutSlide(id, index, count))
  if (id === 'places' || poses.some(pose => !pose)) {
    // Places: one room per slide, a doorway to the next.
    return (
      <Svg>
        {[4, 25, 46].map((x, index) => (
          <g key={x}>
            <rect x={x} y={11} width={14} height={18} rx={2} opacity={0.55} />
            <line x1={x + 3} x2={x + 11} y1={15} y2={15} stroke={ACCENT} strokeWidth={3} />
            {index < 2 && <path d={`M${x + 15.5} 20h4`} strokeDasharray="1 3" />}
          </g>
        ))}
        <circle cx={11} cy={24} r={1.8} fill="currentColor" stroke="none" />
      </Svg>
    )
  }
  const points = poses.map(pose => ({ x: pose!.board[0], z: pose!.board[2], yaw: pose!.boardYaw }))
  const turned = id === 'straight-gallery' || id === 'alley-45' // a long row reads better lying down
  const flat = points.map(point => turned ? { x: -point.z, y: point.x, dx: Math.sin(point.yaw), dy: Math.cos(point.yaw) } : { x: point.x, y: -point.z, dx: Math.cos(point.yaw), dy: Math.sin(point.yaw) })
  const xs = flat.map(p => p.x)
  const ys = flat.map(p => p.y)
  const wide = Math.max(1, Math.max(...xs) - Math.min(...xs))
  const tall = Math.max(1, Math.max(...ys) - Math.min(...ys))
  const scale = Math.min(50 / wide, 26 / tall)
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2
  const half = id === 'straight-gallery' ? 4 : 3.6
  return (
    <Svg>
      {flat.map((p, index) => {
        const x = 32 + (p.x - cx) * scale
        const y = (id === 'straight-gallery' ? 14 : 20) + (p.y - cy) * scale
        return <line key={index} x1={x - p.dx * half} y1={y - p.dy * half} x2={x + p.dx * half} y2={y + p.dy * half} stroke={index === 0 ? ACCENT : 'currentColor'} strokeWidth={3} />
      })}
      {id === 'straight-gallery' && <path d="M8 27h46" strokeDasharray="1 4" opacity={0.6} />}
      {id === 'carousel' ? <path d="M32 20m-5 0a5 5 0 1 1 2 4M27 21l0-4.6M27 20.6l4 0" strokeWidth={1.6} opacity={0.8} /> : id !== 'straight-gallery' && <circle cx={id === 'alley-45' ? 32 : 32} cy={id === 'amphitheater-arc' ? 29 : 20} r={1.8} fill="currentColor" stroke="none" />}
    </Svg>
  )
}

const FAINT = 0.5
const STEP_ICONS: Record<string, ReactNode> = {
  // Camera
  'fly-through': <><rect x={26} y={8} width={30} height={24} rx={2} opacity={FAINT} /><path d="M5 20h31M30 14l7 6-7 6" stroke={ACCENT} /></>,
  'orbit-swoop': <><rect x={42} y={8} width={17} height={13} rx={2} opacity={FAINT} /><path d="M5 11c5 22 28 24 41 15M39 24l8 1.500-3 7.500" stroke={ACCENT} /></>,
  'rise-reveal': <><rect x={18} y={5} width={28} height={17} rx={2} opacity={FAINT} /><path d="M32 36V26M26 31l6-6 6 6" stroke={ACCENT} /></>,
  crane: <><rect x={44} y={20} width={15} height={12} rx={2} opacity={FAINT} /><path d="M5 34C12 2 40 0 50 15M43 12.500l7.500 3.500 2-8" stroke={ACCENT} /></>,
  orbit: <><rect x={24} y={14} width={16} height={12} rx={2} opacity={FAINT} /><path d="M46 30A20 14 0 1 1 51 15M45 12l6.500 3.500 3-6.500" stroke={ACCENT} /></>,
  dive: <><rect x={6} y={5} width={52} height={30} rx={2} opacity={FAINT} /><rect x={20} y={13} width={24} height={14} rx={1.500} opacity={FAINT} /><path d="M10 9l12 7M54 9l-12 7M10 31l12-7M54 31l-12-7" stroke={ACCENT} /></>,
  atlas: <><path d="M6 10l17-4 18 5 17-4v23l-17 4-18-5-17 4z" opacity={FAINT} /><path d="M23 6v23M41 11v23" opacity={FAINT} /><path d="M32 15v-9M28 9l4-4 4 4M32 25v9M28 31l4 4 4-4" stroke={ACCENT} /></>,
  turntable: <><ellipse cx={32} cy={27} rx={24} ry={8} opacity={FAINT} /><rect x={23} y={7} width={18} height={15} rx={2} /><path d="M12 33c8 5 24 6 34 2.500M40 32l6.500 3.200-4 4.800" stroke={ACCENT} /></>,
  whip: <><rect x={44} y={9} width={15} height={22} rx={2} opacity={FAINT} /><path d="M4 20h36M33 13l7 7-7 7" stroke={ACCENT} strokeWidth={3} /><path d="M8 12h14M12 28h14" stroke={ACCENT} strokeWidth={1.400} /></>,
  truck: <><rect x={4} y={6} width={13} height={17} rx={2} opacity={FAINT} /><rect x={25} y={6} width={13} height={17} rx={2} opacity={FAINT} /><rect x={46} y={6} width={13} height={17} rx={2} opacity={FAINT} /><path d="M8 32h44M46 27l6 5-6 5" stroke={ACCENT} /></>,
  // Lens
  vertigo: <><rect x={25} y={12} width={14} height={16} rx={2} /><path d="M4 20h14M9 15l-5 5 5 5M60 20H46M55 15l5 5-5 5" stroke={ACCENT} /></>,
  'rack-focus': <><circle cx={32} cy={20} r={15} opacity={0.3} /><circle cx={32} cy={20} r={9.500} opacity={0.6} /><circle cx={32} cy={20} r={4} stroke={ACCENT} /><path d="M32 2v5M32 33v5M14 20H9M55 20h-5" stroke={ACCENT} /></>,
  'speed-streak': <><path d="M5 8h34M14 15h42M5 22h28M20 29h38M8 35h20" stroke={ACCENT} /><path d="M44 8h14M39 22h16" opacity={FAINT} /></>,
  prism: <><path d="M31 6l15 26H16z" /><path d="M3 22l17-3" /><path d="M41 21l20-5" stroke="#f87171" /><path d="M42.500 24l18.500 0" stroke="#4ade80" /><path d="M44 27l17 5" stroke="#60a5fa" /></>,
  // Film
  cut: <><circle cx={17} cy={11} r={5} /><circle cx={17} cy={29} r={5} /><path d="M21 14l30 16M21 26L51 10" stroke={ACCENT} /></>,
  flare: <><rect x={8} y={6} width={48} height={28} rx={2} opacity={FAINT} /><path d="M8 32C22 30 40 24 54 7c-2 15-20 27-46 27z" fill={ACCENT} fillOpacity={0.55} stroke="none" /><path d="M50 12l6-6M44 9l2-6M53 18l7-2" stroke={ACCENT} /></>,
  shutter: <><circle cx={32} cy={20} r={16} opacity={FAINT} /><path d="M32 4l7 12M48 20H34M40 34l-8-11M24 34l6-12M16 20h13M24 6l7 11" stroke={ACCENT} /></>,
  cyanotype: <><rect x={8} y={6} width={48} height={28} rx={2} fill="#1d4f91" stroke="#9cc7f5" /><path d="M14 30c8-2 14-10 17-20M23 24l-6-5M26 19l-6-6M25 22l8-1M28 16l8-2" stroke="#e6f2ff" /><circle cx={45} cy={15} r={4} stroke="#e6f2ff" /></>,
  iris: <><path d="M6 5h52v30H6z" fill="currentColor" fillOpacity={0.22} opacity={0.8} /><circle cx={32} cy={20} r={9} fill={ACCENT} fillOpacity={0.35} stroke={ACCENT} /></>,
}

/** A step without a drawing of its own still gets a picture: one slide, an arrow, the next. */
export function StepIcon({ id }: { id: string }) {
  return <Svg>{STEP_ICONS[id] ?? <><rect x={5} y={12} width={20} height={16} rx={2} opacity={0.6} /><path d="M29 20h6M33 17l3 3-3 3" stroke={ACCENT} /><rect x={39} y={12} width={20} height={16} rx={2} /></>}</Svg>
}

const KIND_ICONS: Record<string, ReactNode> = {
  pdf: <><path d="M14 6h16l8 8v26a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z" /><path d="M30 6v8h8" opacity={0.6} /><path d="M17 23h15M17 29h15M17 35h9" stroke={ACCENT} /></>,
  picture: <><rect x={6} y={10} width={36} height={28} rx={3} /><circle cx={17} cy={19} r={3} stroke={ACCENT} /><path d="M8 35l11-10 7 6 7-8 8 9" /></>,
  video: <><rect x={6} y={10} width={36} height={28} rx={3} /><path d="M20 18l11 6-11 6z" fill={ACCENT} stroke={ACCENT} /></>,
}

export function KindIcon({ id }: { id: string }) {
  return <Svg box="0 0 48 48">{KIND_ICONS[id] ?? <path d="M24 12v24M12 24h24" stroke={ACCENT} />}</Svg>
}

export type PanelTab = 'magic' | 'world' | 'lineup' | 'step' | 'sky' | 'frame'

const TAB_ICONS: Record<PanelTab, ReactNode> = {
  magic: <><path d="M5 19L15 9" /><path d="M17 3v4M15 5h4M20 10v3M18.5 11.5h3M9 4v2M8 5h2" stroke={ACCENT} /></>,
  world: <><path d="M3 18l6-8 4 5 3-3 5 6z" /><circle cx={17} cy={6} r={2} stroke={ACCENT} /></>,
  lineup: <><path d="M4 9l4-3M20 9l-4-3M10 5h4" strokeWidth={2.6} /><circle cx={12} cy={17} r={1.6} fill={ACCENT} stroke={ACCENT} /></>,
  step: <><path d="M3 12h13M12 7l5 5-5 5" stroke={ACCENT} /><path d="M21 5v14" /></>,
  sky: <><path d="M7 18h10a4 4 0 0 0 .6-8A6 6 0 0 0 6 10.500 3.800 3.800 0 0 0 7 18z" /></>,
  frame: <><rect x={3} y={4} width={18} height={16} rx={1} strokeWidth={2.6} /><rect x={8} y={9} width={8} height={6} stroke={ACCENT} strokeWidth={1.4} /></>,
}

export function TabIcon({ id }: { id: PanelTab }) {
  return <svg viewBox="0 0 24 24" className="block h-[22px] w-[22px]" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{TAB_ICONS[id]}</svg>
}

export function TrashIcon() {
  return <svg viewBox="0 0 16 16" className="block h-[13px] w-[13px]" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2.500 4.500h11M6 4.500V3h4v1.500M4 4.500l.6 8.500h6.800l.6-8.500M6.700 7v3.700M9.300 7v3.700" /></svg>
}

/** Stand-ins until a frame has its own picture at /ui/frames/<id>.webp. */
export const FRAME_STANDIN: Record<string, string> = {
  gilded: 'linear-gradient(135deg,#7a5a14,#ffd75e 35%,#b8860b 60%,#fff0a8)',
  neon: 'linear-gradient(135deg,#ff2bd6,#22d3ee)',
  thin: '#1a1a1a',
  baroque: 'repeating-linear-gradient(45deg,#3e1c00 0 4px,#daa520 4px 7px,#6b3a08 7px 11px)',
  hologram: 'linear-gradient(135deg,#67e8f9,#a78bfa)',
  rustic: 'repeating-linear-gradient(90deg,#3e2723 0 6px,#5d4037 6px 9px)',
  ice: 'linear-gradient(135deg,#e1f5fe,#81d4fa)',
  void: 'linear-gradient(135deg,#050505,#14b8a6)',
  spaghetti: 'repeating-linear-gradient(60deg,#f97316 0 3px,#facc15 3px 6px)',
  fire: 'linear-gradient(0deg,#7f1d1d,#f97316,#fde047)',
  matrix: 'repeating-linear-gradient(0deg,#052e16 0 3px,#22c55e 3px 5px)',
  plasma: 'linear-gradient(135deg,#ef4444,#eab308,#22c55e,#3b82f6,#a855f7)',
  brutalist: 'linear-gradient(135deg,#9ca3af,#6b7280)',
}
